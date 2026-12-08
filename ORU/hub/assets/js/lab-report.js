/* ===========================================================================
   LAB: REPORT GENERATOR
   ---------------------------------------------------------------------------
   Upload a distribution operations workbook (Excel) and get a printable
   report with charts. Everything runs in the browser: the file is read with
   SheetJS, the figures are worked out here and the charts are inline SVG, so
   no data leaves the page.

   The workbook (see makeSample for a full example):
     Report Info     Field / Value: Title, Utility, Period, Prepared By
     Outages         Outage ID, Date, Start Time, Region, Substation, Feeder,
                     Cause, Type (Unplanned / Planned), Customers Affected,
                     Duration (min)
     Feeders         Feeder, Substation, Region, Customers Served,
                     Peak Load (MW), Rated Capacity (MW)
     Daily Load      Date, Peak Load (MW), Minimum Load (MW),
                     Solar Output (MWh), Avg Temp (F)
     Work Orders     WO ID, Type, Region, Planned Date, Completed Date,
                     Status, Crew Hours
     Targets         Metric / Target: SAIFI, SAIDI, CAIDI, Customers Served
     Monthly History Month, SAIFI, SAIDI, CAIDI, Outages

   Only Outages is required; every other sheet adds its own section. Columns
   are found by their heading, in any order and any case.

   Reliability follows the IEEE 1366 definitions, on unplanned outages only:
     SAIFI = customers interrupted / customers served
     SAIDI = customer minutes interrupted / customers served
     CAIDI = SAIDI / SAIFI (average minutes to restore a customer)

   Works in the browser (window.LabReport) and in Node (module.exports).
   =========================================================================== */
(function (root) {
  'use strict';

  var DAY = 864e5;
  var MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  var MON = MONTHS.map(function (m) { return m.slice(0, 3); });
  /* The Orange & Rockland theme (PowerPoint template v2): Brand Orange,
     Energy Orange, White, Dark Gray, and the accents Dark Purple (the dark
     teal swatch), Purple, Teal (the violet swatch), Dark Orange and Grey-100. */
  var C = { brand:'#E77613', energy:'#FF8E2C', dark:'#2A2A2A', teal:'#00465A', violet:'#502D6E', purple:'#6A0DA0',
            darkOrange:'#D5640E', yellow:'#FEEC88', grey:'#E6E6E6',
            series:['#E77613','#00465A','#502D6E','#FF8E2C','#6A0DA0','#D5640E','#2A2A2A','#7A7A7A'] };

  /* ---- small helpers --------------------------------------------------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]; }); }
  function txt(v) { return v == null ? '' : String(v).replace(/\s+/g, ' ').trim(); }
  function key(s) { return txt(s).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = txt(v).replace(/[$,%\s]/g, '');
    if (s === '') return null;
    var n = Number(s); return isFinite(n) ? n : null;
  }
  function sum(a, f) { return a.reduce(function (t, x) { return t + (f ? f(x) : x); }, 0); }
  function fmt(n, d) { if (n == null || !isFinite(n)) return 'n/a'; return Number(n).toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function pct(n, d) { return n == null || !isFinite(n) ? 'n/a' : fmt(n * 100, d == null ? 0 : d) + '%'; }
  function utc(y, m, d) { return new Date(Date.UTC(y, m, d)); }
  /* Dates as Excel serials, Date objects or text (2026-11-03, 11/3/2026). Kept in UTC. */
  function toDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return isNaN(v) ? null : utc(v.getFullYear(), v.getMonth(), v.getDate());
    if (typeof v === 'number') { var ms = Math.round((v - 25569) * DAY); var d = new Date(ms); return utc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); }
    var s = txt(v), m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return utc(+m[1], +m[2] - 1, +m[3]);
    if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/))) return utc(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]);
    var p = new Date(s); return isNaN(p) ? null : utc(p.getFullYear(), p.getMonth(), p.getDate());
  }
  /* Hour of day from "14:35", "2:35 PM" or a day fraction. */
  function toHour(v) {
    if (typeof v === 'number') return Math.floor((v % 1) * 24 + 1e-6);
    if (v instanceof Date) return v.getHours();
    var m = txt(v).match(/^(\d{1,2}):(\d{2})\s*(am|pm)?/i); if (!m) return null;
    var h = +m[1] % 24; if (m[3]) h = (h % 12) + (/pm/i.test(m[3]) ? 12 : 0); return h;
  }
  function dStr(d) { return d ? MON[d.getUTCMonth()] + ' ' + d.getUTCDate() : ''; }
  function dLong(d) { return d ? MON[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear() : ''; }
  function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.floor(a.length / 2)] : null; }
  function groupBy(a, f) { var o = {}; a.forEach(function (x) { var k = f(x); (o[k] = o[k] || []).push(x); }); return o; }

  /* ---- reading the workbook --------------------------------------------- */
  var SHEETS = {
    info:     /^(report)?info|about|cover/,
    outages:  /^outage|interruption/,
    feeders:  /^feeder|circuit/,
    load:     /^(daily)?load|demand/,
    work:     /^work|wo$|maintenance/,
    targets:  /^target|goal/,
    history:  /^history|trend|monthly/
  };
  /* Column aliases, matched against the normalised heading. */
  var COLS = {
    id: ['outageid','id','eventid','incidentid'], date: ['date','outagedate','eventdate','day'],
    start: ['starttime','time','start'], region: ['region','area','district','county'],
    substation: ['substation','sub'], feeder: ['feeder','circuit','feederid'], cause: ['cause','causecode','reason'],
    type: ['type','outagetype','planned'], cust: ['customersaffected','customers','customersinterrupted','ci'],
    dur: ['durationmin','duration','minutes','durationminutes', 'restorationmin'],
    served: ['customersserved','customers','custserved'], peak: ['peakloadmw','peakmw','peakload','peak'],
    cap: ['ratedcapacitymw','capacitymw','capacity','rating'], min: ['minimumloadmw','minloadmw','minimumload','minload'],
    solar: ['solaroutputmwh','solarmwh','solar','dermwh'], temp: ['avgtempf','temperature','avgtemp','temp'],
    wo: ['woid','workorder','id','wonumber'], planned: ['planneddate','scheduled','scheduleddate','duedate'],
    done: ['completeddate','completed','completiondate'], status: ['status','state'], hours: ['crewhours','hours','labourhours','laborhours'],
    metric: ['metric','field','name','item'], target: ['target','value','goal'],
    month: ['month','period'], saifi: ['saifi'], saidi: ['saidi'], caidi: ['caidi'], outages: ['outages','events','count']
  };

  function sheetFor(wb, re) {
    var name = wb.SheetNames.filter(function (n) {
      var hidden = wb.Workbook && wb.Workbook.Sheets && (wb.Workbook.Sheets[wb.SheetNames.indexOf(n)] || {}).Hidden;
      return !hidden && re.test(key(n));
    })[0];
    return name ? { name: name, ws: wb.Sheets[name] } : null;
  }
  /* Rows as objects keyed by our field names. The heading row is the first
     row with at least two filled cells. */
  function rowsOf(XLSX, sheet, fields) {
    if (!sheet) return [];
    var aoa = XLSX.utils.sheet_to_json(sheet.ws, { header: 1, raw: true, defval: '' });
    var h = 0; while (h < aoa.length && aoa[h].filter(function (v) { return txt(v) !== ''; }).length < 2) h++;
    if (h >= aoa.length) return [];
    var heads = aoa[h].map(key), idx = {};
    fields.forEach(function (f) {
      var al = COLS[f], i = -1;
      for (var a = 0; a < al.length && i < 0; a++) i = heads.indexOf(al[a]);
      for (var b = 0; b < al.length && i < 0; b++) i = heads.findIndex(function (x) { return x && x.indexOf(al[b]) === 0; });
      idx[f] = i;
    });
    return aoa.slice(h + 1).filter(function (r) { return r.some(function (v) { return txt(v) !== ''; }); }).map(function (r) {
      var o = {}; fields.forEach(function (f) { o[f] = idx[f] >= 0 ? r[idx[f]] : ''; }); return o;
    });
  }

  function parseWorkbook(XLSX, wb) {
    var get = function (k) { return sheetFor(wb, SHEETS[k]); };
    var out = { warnings: [], found: [] };
    var sOut = get('outages');
    if (!sOut) throw new Error('No "Outages" sheet was found. The workbook needs at least an Outages sheet; download the sample to see the layout.');
    Object.keys(SHEETS).forEach(function (k) { var s = get(k); if (s) out.found.push(s.name); });

    var info = {};
    rowsOf(XLSX, get('info'), ['metric', 'target']).forEach(function (r) { if (txt(r.metric)) info[key(r.metric)] = txt(r.target); });
    out.info = info;

    out.outages = rowsOf(XLSX, sOut, ['id','date','start','region','substation','feeder','cause','type','cust','dur']).map(function (r) {
      return { id: txt(r.id), date: toDate(r.date), hour: toHour(r.start), region: txt(r.region) || 'Not stated',
               substation: txt(r.substation), feeder: txt(r.feeder) || 'Not stated', cause: txt(r.cause) || 'Unknown',
               planned: !/unplan|not|^no$/i.test(txt(r.type)) && /plan|sched|^yes$|^true$|^y$/i.test(txt(r.type)), cust: num(r.cust) || 0, dur: num(r.dur) || 0 };
    }).filter(function (o) { return o.date; });
    if (!out.outages.length) throw new Error('The Outages sheet has no rows with a date. Check the Date column.');

    out.feeders = rowsOf(XLSX, get('feeders'), ['feeder','substation','region','served','peak','cap']).map(function (r) {
      return { feeder: txt(r.feeder), substation: txt(r.substation), region: txt(r.region), served: num(r.served) || 0, peak: num(r.peak), cap: num(r.cap) };
    }).filter(function (f) { return f.feeder; });
    out.load = rowsOf(XLSX, get('load'), ['date','peak','min','solar','temp']).map(function (r) {
      return { date: toDate(r.date), peak: num(r.peak), min: num(r.min), solar: num(r.solar), temp: num(r.temp) };
    }).filter(function (d) { return d.date && d.peak != null; }).sort(function (a, b) { return a.date - b.date; });
    out.work = rowsOf(XLSX, get('work'), ['wo','type','region','planned','done','status','hours']).map(function (r) {
      return { id: txt(r.wo), type: txt(r.type) || 'Other', region: txt(r.region), planned: toDate(r.planned), done: toDate(r.done),
               status: txt(r.status), hours: num(r.hours) || 0 };
    }).filter(function (w) { return w.id || w.type; });
    var targets = {};
    rowsOf(XLSX, get('targets'), ['metric','target']).forEach(function (r) { var k = key(r.metric); if (k) targets[k] = num(r.target); });
    out.targets = targets;
    out.history = rowsOf(XLSX, get('history'), ['month','saifi','saidi','caidi','outages']).map(function (r) {
      var d = toDate(r.month), label = d ? MON[d.getUTCMonth()] + ' ' + String(d.getUTCFullYear()).slice(2) : txt(r.month);
      return { label: label, date: d, saifi: num(r.saifi), saidi: num(r.saidi), caidi: num(r.caidi), outages: num(r.outages) };
    }).filter(function (h) { return h.label; });
    return out;
  }

  /* ---- the figures ------------------------------------------------------- */
  function analyse(D) {
    var R = { D: D };
    var dates = D.outages.map(function (o) { return o.date.getTime(); });
    R.from = new Date(Math.min.apply(null, dates)); R.to = new Date(Math.max.apply(null, dates));
    if (D.load.length) { R.from = new Date(Math.min(R.from, D.load[0].date)); R.to = new Date(Math.max(R.to, D.load[D.load.length - 1].date)); }
    var sameMonth = R.from.getUTCMonth() === R.to.getUTCMonth() && R.from.getUTCFullYear() === R.to.getUTCFullYear();
    R.sameMonth = sameMonth;
    R.period = D.info.period || (sameMonth ? MONTHS[R.from.getUTCMonth()] + ' ' + R.from.getUTCFullYear() : dLong(R.from) + ' to ' + dLong(R.to));
    R.title = D.info.title || D.info.reporttitle || 'Distribution Operations Report';
    R.utility = D.info.utility || D.info.company || 'Orange & Rockland Utilities';
    R.preparedBy = D.info.preparedby || '';

    var un = D.outages.filter(function (o) { return !o.planned; });
    R.unplanned = un; R.planned = D.outages.filter(function (o) { return o.planned; });
    R.served = D.targets.customersserved || sum(D.feeders, function (f) { return f.served; }) || null;
    R.ci = sum(un, function (o) { return o.cust; });
    R.cmi = sum(un, function (o) { return o.cust * o.dur; });
    R.saifi = R.served ? R.ci / R.served : null;
    R.saidi = R.served ? R.cmi / R.served : null;
    R.caidi = R.ci ? R.cmi / R.ci : null;
    R.tSaifi = D.targets.saifi; R.tSaidi = D.targets.saidi; R.tCaidi = D.targets.caidi;
    R.medDur = median(un.map(function (o) { return o.dur; }));

    function rank(groups) {
      return Object.keys(groups).map(function (k) {
        var g = groups[k]; return { k: k, n: g.length, ci: sum(g, function (o) { return o.cust; }), cmi: sum(g, function (o) { return o.cust * o.dur; }) };
      }).sort(function (a, b) { return b.cmi - a.cmi; });
    }
    R.byCause = rank(groupBy(un, function (o) { return o.cause; }));
    R.byRegion = rank(groupBy(un, function (o) { return o.region; }));
    var fmap = {}; D.feeders.forEach(function (f) { fmap[f.feeder] = f; });
    R.byFeeder = rank(groupBy(un, function (o) { return o.feeder; })).map(function (r) {
      var f = fmap[r.k] || {}, g = un.filter(function (o) { return o.feeder === r.k; });
      r.substation = f.substation || (g[0] && g[0].substation) || ''; r.region = f.region || (g[0] && g[0].region) || '';
      r.served = f.served || null; r.load = f.peak && f.cap ? f.peak / f.cap : null;
      r.topCause = rank(groupBy(g, function (o) { return o.cause; }))[0].k;
      return r;
    });
    R.hours = []; for (var h = 0; h < 24; h++) R.hours.push(un.filter(function (o) { return o.hour === h; }).length);
    R.days = []; var span = Math.round((R.to - R.from) / DAY);
    for (var i = 0; i <= span; i++) {
      var d = new Date(R.from.getTime() + i * DAY);
      var dg = un.filter(function (o) { return o.date.getTime() === d.getTime(); });
      R.days.push({ d: d, n: dg.length, ci: sum(dg, function (o) { return o.cust; }) });
    }
    var busiest = R.days.slice().sort(function (a, b) { return b.ci - a.ci; })[0];
    R.busiest = busiest;
    R.durBuckets = [['Under 1 h', 0, 60], ['1 to 2 h', 60, 120], ['2 to 4 h', 120, 240], ['4 to 8 h', 240, 480], ['Over 8 h', 480, 1e9]].map(function (b) {
      return { k: b[0], v: un.filter(function (o) { return o.dur >= b[1] && o.dur < b[2]; }).length };
    });

    // Load and solar.
    if (D.load.length) {
      var pk = D.load.slice().sort(function (a, b) { return b.peak - a.peak; })[0];
      R.peak = pk; R.avgPeak = sum(D.load, function (d) { return d.peak; }) / D.load.length;
      R.solar = sum(D.load, function (d) { return d.solar || 0; });
      R.bestSolar = D.load.slice().sort(function (a, b) { return (b.solar || 0) - (a.solar || 0); })[0];
    }
    R.feederLoad = D.feeders.filter(function (f) { return f.peak && f.cap; }).map(function (f) {
      return { k: f.feeder, sub: f.substation, v: f.peak / f.cap, peak: f.peak, cap: f.cap };
    }).sort(function (a, b) { return b.v - a.v; });
    R.overloaded = R.feederLoad.filter(function (f) { return f.v >= 0.9; });

    // Work orders.
    if (D.work.length) {
      var isDone = function (w) { return !!w.done || /complete|closed|done/i.test(w.status); };
      var isLate = function (w) { return !isDone(w) && (/overdue|late/i.test(w.status) || (w.planned && w.planned < R.to)); };
      R.woDone = D.work.filter(isDone); R.woLate = D.work.filter(isLate);
      R.woRate = R.woDone.length / D.work.length;
      R.woHours = sum(D.work, function (w) { return w.hours; });
      R.woByType = Object.keys(groupBy(D.work, function (w) { return w.type; })).map(function (t) {
        var g = D.work.filter(function (w) { return w.type === t; });
        return { k: t, done: g.filter(isDone).length, late: g.filter(isLate).length, open: g.filter(function (w) { return !isDone(w) && !isLate(w); }).length, n: g.length };
      }).sort(function (a, b) { return b.n - a.n; });
      R.woIsDone = isDone;
    }

    // Findings, written from the figures.
    var F = [];
    var vs = function (v, t, unit, d) {
      if (v == null || t == null) return '';
      var gap = (v - t) / t;
      return gap > 0.02 ? ', ' + pct(gap) + ' above the target of ' + fmt(t, d) + unit : gap < -0.02 ? ', ' + pct(-gap) + ' better than the target of ' + fmt(t, d) + unit : ', on target';
    };
    if (R.saidi != null) F.push({ tone: R.tSaidi && R.saidi > R.tSaidi ? 'risk' : 'ok', t: 'SAIDI was <b>' + fmt(R.saidi, 1) + ' minutes</b>' + vs(R.saidi, R.tSaidi, ' min', 1) + '.' });
    if (R.saifi != null) F.push({ tone: R.tSaifi && R.saifi > R.tSaifi ? 'risk' : 'ok', t: 'SAIFI was <b>' + fmt(R.saifi, 3) + '</b>' + vs(R.saifi, R.tSaifi, '', 3) + '.' });
    var c0 = R.byCause[0];
    if (c0) F.push({ tone: 'watch', t: '<b>' + esc(c0.k) + '</b> was the leading cause, with ' + pct(c0.cmi / (R.cmi || 1)) + ' of customer minutes across ' + c0.n + ' outages.' });
    if (busiest && busiest.ci) F.push({ tone: busiest.ci / (R.ci || 1) > 0.2 ? 'risk' : 'watch', t: 'The worst day was <b>' + dLong(busiest.d) + '</b>: ' + busiest.n + ' outages and ' + fmt(busiest.ci) + ' customers interrupted (' + pct(busiest.ci / (R.ci || 1)) + ' of the period).' });
    var f0 = R.byFeeder[0];
    if (f0) F.push({ tone: 'watch', t: 'Feeder <b>' + esc(f0.k) + '</b>' + (f0.substation ? ' (' + esc(f0.substation) + ')' : '') + ' had the most customer minutes: ' + fmt(f0.cmi) + ' across ' + f0.n + ' outages, mostly ' + esc(f0.topCause.toLowerCase()) + '.' });
    if (R.overloaded && R.overloaded.length) F.push({ tone: 'risk', t: '<b>' + R.overloaded.length + ' feeder' + (R.overloaded.length > 1 ? 's' : '') + '</b> peaked at 90% of rating or more: ' + R.overloaded.slice(0, 6).map(function (f) { return esc(f.k) + ' (' + pct(f.v) + ')'; }).join(', ') + '.' });
    if (R.peak) F.push({ tone: 'ok', t: 'System peak was <b>' + fmt(R.peak.peak) + ' MW</b> on ' + dLong(R.peak.date) + (R.peak.temp != null ? ' at ' + fmt(R.peak.temp) + '°F' : '') + '. Solar delivered <b>' + fmt(R.solar) + ' MWh</b> over the period.' });
    if (R.woRate != null) F.push({ tone: R.woLate.length ? 'watch' : 'ok', t: '<b>' + pct(R.woRate) + '</b> of ' + D.work.length + ' work orders were completed' + (R.woLate.length ? '; <b>' + R.woLate.length + '</b> are overdue.' : ', none overdue.') });
    R.findings = F;
    return R;
  }

  /* ---- charts (inline SVG) -----------------------------------------------
     Drawn at the size they are shown on a 1280 x 720 slide, so the text in
     them comes out at its real size. Colours are the O&R theme only. */
  function hbars(rows, o) {
    o = o || {}; var max = o.max || Math.max.apply(null, rows.map(function (r) { return r.v; }).concat([1]));
    return '<div class="lr-hb">' + rows.map(function (r) {
      var w = Math.max(0.5, r.v / max * 100);
      return '<div class="lr-hbr"><span class="lr-hbk" title="' + esc(r.k) + '">' + esc(r.k) + '</span>' +
        '<span class="lr-hbt"><i style="width:' + w + '%;background:' + (r.color || o.color || C.teal) + '"></i>' +
        (o.mark != null ? '<b class="lr-mark" style="left:' + (o.mark / max * 100) + '%"></b>' : '') + '</span>' +
        '<span class="lr-hbv">' + esc(r.label != null ? r.label : fmt(r.v)) + '</span></div>';
    }).join('') + '</div>';
  }
  function axis(x2, H, pl, pt, pb, max, ticks, f) {
    var s = '';
    for (var t = 0; t <= ticks; t++) {
      var v = max * t / ticks, y = pt + (H - pt - pb) * (1 - t / ticks);
      s += '<line x1="' + pl + '" x2="' + x2 + '" y1="' + y + '" y2="' + y + '" stroke="' + C.grey + '"/>' +
        '<text x="' + (pl - 8) + '" y="' + (y + 5) + '" text-anchor="end" class="lr-ax">' + (f ? f(v) : fmt(v)) + '</text>';
    }
    return s;
  }
  function niceMax(v) { if (v <= 0) return 1; var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
  function legend(items) {
    return '<div class="lr-leg">' + items.map(function (l) { return '<span><i style="background:' + l[1] + (l[2] ? ';height:4px' : '') + '"></i>' + esc(l[0]) + '</span>'; }).join('') + '</div>';
  }
  /* Columns, one or more series; o.line adds a line on a second scale. */
  function columns(cats, series, o) {
    o = o || {}; var W = o.W || 1152, H = o.h || 300, pl = 58, pr = o.line ? 64 : 10, pt = 14, pb = 34, pw = W - pl - pr, ph = H - pt - pb;
    var max = niceMax(Math.max.apply(null, series.reduce(function (a, s) { return a.concat(s.v); }, [1])));
    var step = pw / cats.length, n = series.length, bw = Math.max(3, Math.min(o.bw || 34, (step - 6) / n));
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" class="lr-svg" role="img" aria-label="' + esc(o.aria || '') + '">' + axis(W - pr, H, pl, pt, pb, max, 4, o.fmt);
    var every = Math.ceil(cats.length / (o.labels || 16));
    cats.forEach(function (c, i) {
      var cx = pl + i * step + step / 2;
      if (i % every === 0) s += '<text x="' + cx + '" y="' + (H - 10) + '" text-anchor="middle" class="lr-ax">' + esc(c) + '</text>';
      series.forEach(function (se, j) {
        var v = se.v[i] || 0, bh = v / max * ph, x = cx - (n * bw + (n - 1) * 3) / 2 + j * (bw + 3);
        var col = se.colors ? se.colors[i] : se.color;
        if (bh > 0) s += '<rect x="' + x.toFixed(1) + '" y="' + (pt + ph - bh).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" fill="' + col + '"><title>' + esc(c + ': ' + se.k + ' ' + fmt(v, o.dec)) + '</title></rect>';
      });
    });
    if (o.line) {
      var lm = niceMax(Math.max.apply(null, o.line.v.concat([1]))), Y = function (v) { return pt + ph - v / lm * ph; };
      for (var t = 0; t <= 4; t++) s += '<text x="' + (W - pr + 8) + '" y="' + (pt + ph * (1 - t / 4) + 5) + '" class="lr-ax">' + fmt(lm * t / 4) + '</text>';
      s += '<polyline fill="none" stroke="' + o.line.color + '" stroke-width="3" stroke-linejoin="round" points="' + o.line.v.map(function (v, i) { return (pl + i * step + step / 2).toFixed(1) + ',' + Y(v).toFixed(1); }).join(' ') + '"/>';
      o.line.v.forEach(function (v, i) { s += '<circle cx="' + (pl + i * step + step / 2).toFixed(1) + '" cy="' + Y(v).toFixed(1) + '" r="4" fill="' + o.line.color + '"><title>' + esc(cats[i] + ': ' + o.line.k + ' ' + fmt(v)) + '</title></circle>'; });
    }
    s += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + (pt + ph) + '" y2="' + (pt + ph) + '" stroke="' + C.dark + '"/></svg>';
    var leg = series.map(function (se) { return [se.k, se.color]; }).concat(o.line ? [[o.line.k, o.line.color, 1]] : []).concat(o.extraLegend || []);
    if (leg.length > 1 || o.legend) s += legend(leg);
    return s;
  }
  function lineChart(cats, series, o) {
    o = o || {}; var W = o.W || 1152, H = o.h || 300, pl = 62, pt = 14, pb = 34, pw = W - pl - 30, ph = H - pt - pb;
    var vals = series.reduce(function (a, s) { return a.concat(s.v.filter(function (v) { return v != null; })); }, o.target != null ? [o.target] : []);
    var max = niceMax(Math.max.apply(null, vals.concat([0.001])) * 1.05), step = cats.length > 1 ? pw / (cats.length - 1) : pw;
    var X = function (i) { return pl + i * step; }, Y = function (v) { return pt + ph - v / max * ph; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" class="lr-svg" role="img" aria-label="' + esc(o.aria || '') + '">' + axis(W - 30, H, pl, pt, pb, max, 4, o.fmt);
    var every = Math.ceil(cats.length / (o.labels || 13));
    cats.forEach(function (c, i) { if (i % every === 0) s += '<text x="' + X(i) + '" y="' + (H - 10) + '" text-anchor="middle" class="lr-ax">' + esc(c) + '</text>'; });
    if (o.target != null) s += '<line x1="' + pl + '" x2="' + (W - 30) + '" y1="' + Y(o.target) + '" y2="' + Y(o.target) + '" stroke="' + C.dark + '" stroke-dasharray="7 5" stroke-width="2"/>' +
      '<text x="' + (pl + 8) + '" y="' + (Y(o.target) - 8) + '" class="lr-ax lr-axb">Target ' + (o.tfmt ? o.tfmt(o.target) : o.fmt ? o.fmt(o.target) : fmt(o.target, 1)) + '</text>';
    series.forEach(function (se) {
      var pts = se.v.map(function (v, i) { return v == null ? null : X(i).toFixed(1) + ',' + Y(v).toFixed(1); }).filter(Boolean);
      s += '<polyline fill="none" stroke="' + se.color + '" stroke-width="3" stroke-linejoin="round" points="' + pts.join(' ') + '"/>';
      se.v.forEach(function (v, i) {
        if (v == null) return;
        var last = se.highlightLast && i === se.v.length - 1;
        s += '<circle cx="' + X(i) + '" cy="' + Y(v) + '" r="' + (last ? 8 : 4.5) + '" fill="' + (last ? C.brand : se.color) + '" stroke="#fff" stroke-width="2"><title>' + esc(cats[i] + ': ' + (o.fmt ? o.fmt(v) : fmt(v, 2))) + '</title></circle>';
      });
    });
    return s + '</svg>';
  }
  function gauge(label, v, t, d, unit) {
    var over = t != null && v != null && v > t, max = Math.max(v || 0, t || 0) * 1.25 || 1;
    return '<div class="lr-g' + (t == null ? '' : over ? ' bad' : ' good') + '"><div class="lr-gk">' + label + '</div>' +
      '<div class="lr-gv">' + fmt(v, d) + '<small>' + (unit || '') + '</small></div>' +
      '<div class="lr-gt"><i style="width:' + ((v || 0) / max * 100) + '%;background:' + (over ? C.darkOrange : C.teal) + '"></i>' +
      (t != null ? '<b style="left:' + (t / max * 100) + '%"></b>' : '') + '</div>' +
      '<div class="lr-gs">' + (t == null ? 'No target set' : 'Target ' + fmt(t, d) + (unit || '') + ' · <b>' + (over ? pct((v - t) / t) + ' over target' : pct((t - v) / t) + ' under target') + '</b>') + '</div></div>';
  }

  /* ---- the report, as O&R slides ---------------------------------------------
     Built to the Orange & Rockland PowerPoint template: 16:9 pages, an orange
     opening slide with the logo, an orange title slide, orange chapter title
     slides to introduce each part, white content slides with the grey footer
     band (logo, INTERNAL, page number) and an orange Thank You to close.
     Arial only; Dark Gray text on light backgrounds, white on orange. */
  function kpi(v, l, s, tone) {
    return '<div class="lr-kpi' + (tone ? ' ' + tone : '') + '"><div class="lr-kv">' + v + '</div><div class="lr-kl">' + l + '</div>' + (s ? '<div class="lr-ks">' + s + '</div>' : '') + '</div>';
  }
  function card(title, sub, body, cls) { return '<div class="lr-card' + (cls ? ' ' + cls : '') + '"><h3>' + title + '</h3>' + (sub ? '<p class="lr-sub">' + sub + '</p>' : '') + body + '</div>'; }

  function renderSlides(R, opts) {
    opts = opts || {}; var D = R.D, slides = [], chapter = 0;
    var prepared = opts.preparedBy || R.preparedBy, logo = opts.logo || '';
    var today = new Date(), todayStr = dLong(utc(today.getFullYear(), today.getMonth(), today.getDate()));
    var mark = function (cls) { return logo ? '<img class="' + cls + '" src="' + esc(logo) + '" alt="">' : ''; };
    var eyebrow = esc(R.title) + ' · ' + esc(R.period);

    function orange(inner, cls) { slides.push({ dark: true, html: '<section class="lr-slide lr-orange' + (cls ? ' ' + cls : '') + '">' + inner + '</section>' }); }
    function content(title, body) { slides.push({ html: function (n) {
      return '<section class="lr-slide"><div class="lr-eb">' + eyebrow + '</div><h2 class="lr-t1">' + title + '</h2><span class="lr-bar"></span>' +
        '<div class="lr-body">' + body + '</div>' +
        '<footer class="lr-ft"><span class="lr-ftl">' + mark('lr-ftlogo') + '<b>Orange &amp; Rockland</b></span><span class="lr-int">INTERNAL</span><span class="lr-pg">' + n + '</span></footer></section>'; } }); }
    function chapterSlide(title, sub) {
      chapter++;
      orange('<div class="lr-ch"><div class="lr-chn">' + (chapter < 10 ? '0' : '') + chapter + '</div><h2>' + title + '</h2><span class="lr-wbar"></span>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>');
    }

    // Opening slide and title slide.
    orange('<div class="lr-cover">' + mark('lr-cvlogo') + '<div class="lr-cvname">Orange &amp; Rockland</div></div>', 'lr-c');
    orange('<div class="lr-title"><h1>' + esc(R.title) + '</h1><span class="lr-wbar"></span><p class="lr-tsub">' + esc(R.period) + '</p>' +
      '<div class="lr-tmeta"><div><span>Prepared</span><b>' + todayStr + '</b></div>' +
      (prepared ? '<div><span>Prepared by</span><b>' + esc(prepared) + '</b></div>' : '') +
      (opts.fileName ? '<div><span>Source</span><b>' + esc(opts.fileName) + '</b></div>' : '') + '</div></div>');

    // Executive summary.
    var k = [
      kpi(fmt(R.unplanned.length), 'Unplanned Outages', R.planned.length ? fmt(R.planned.length) + ' planned, not counted' : ''),
      kpi(fmt(R.ci), 'Customers Interrupted', R.served ? 'Of ' + fmt(R.served) + ' served' : ''),
      kpi(fmt(R.cmi), 'Customer Minutes', 'Median outage ' + fmt(R.medDur) + ' min'),
      kpi(fmt(R.saidi, 1), 'SAIDI (min)', R.tSaidi != null ? 'Target ' + fmt(R.tSaidi, 1) + (R.saidi > R.tSaidi ? ', over' : ', met') : '', R.tSaidi != null ? (R.saidi > R.tSaidi ? 'bad' : 'good') : ''),
      kpi(fmt(R.saifi, 3), 'SAIFI', R.tSaifi != null ? 'Target ' + fmt(R.tSaifi, 3) + (R.saifi > R.tSaifi ? ', over' : ', met') : '', R.tSaifi != null ? (R.saifi > R.tSaifi ? 'bad' : 'good') : ''),
      kpi(fmt(R.caidi, 0), 'CAIDI (min)', R.tCaidi != null ? 'Target ' + fmt(R.tCaidi) + (R.caidi > R.tCaidi ? ', over' : ', met') : '', R.tCaidi != null ? (R.caidi > R.tCaidi ? 'bad' : 'good') : '')
    ];
    if (R.peak) k.push(kpi(fmt(R.peak.peak), 'System Peak (MW)', dLong(R.peak.date)), kpi(fmt(R.solar), 'Solar Output (MWh)', 'Best day ' + dStr(R.bestSolar.date)));
    if (R.woRate != null) k.push(kpi(pct(R.woRate), 'Work Orders Completed', fmt(R.woDone.length) + ' of ' + fmt(D.work.length) + (R.woLate.length ? ', ' + R.woLate.length + ' overdue' : ''), R.woLate.length ? 'bad' : 'good'));
    content('Executive Summary', '<div class="lr-kpis k' + (k.length > 6 ? 3 : 3) + '">' + k.join('') + '</div>');
    content('Key Findings', '<ul class="lr-find">' + R.findings.map(function (f) { return '<li class="' + f.tone + '">' + f.t + '</li>'; }).join('') + '</ul>');

    // Reliability.
    chapterSlide('Reliability', 'SAIFI, SAIDI and CAIDI on unplanned outages, against target');
    if (R.saidi != null) {
      var rel = '<div class="lr-gauges">' + gauge('SAIDI', R.saidi, R.tSaidi, 1, ' min') + gauge('SAIFI', R.saifi, R.tSaifi, 3) + gauge('CAIDI', R.caidi, R.tCaidi, 0, ' min') + '</div>';
      if (D.history.length) {
        var hc = D.history.map(function (h) { return h.label.replace(/ \d\d$/, ''); }).concat([R.sameMonth ? MON[R.from.getUTCMonth()] : 'Now']);
        rel += '<div class="lr-g2">' +
          card('SAIDI, Last 13 Months', 'Minutes per customer. The large point is this report.', lineChart(hc, [{ v: D.history.map(function (h) { return h.saidi; }).concat([R.saidi]), color: C.teal, highlightLast: true }], { W: 552, h: 236, target: R.tSaidi, fmt: function (v) { return fmt(v, 1); }, aria: 'SAIDI trend' })) +
          card('SAIFI, Last 13 Months', 'Interruptions per customer.', lineChart(hc, [{ v: D.history.map(function (h) { return h.saifi; }).concat([R.saifi]), color: C.purple, highlightLast: true }], { W: 552, h: 236, target: R.tSaifi, fmt: function (v) { return fmt(v, 2); }, tfmt: function (v) { return fmt(v, 3); }, aria: 'SAIFI trend' })) + '</div>';
      }
      content('Reliability Against Target', rel);
    } else {
      content('Reliability Against Target', '<div class="lr-note">Add a <b>Customers Served</b> figure (Targets sheet) or a Feeders sheet to calculate SAIFI, SAIDI and CAIDI.</div>');
    }

    // Outages.
    chapterSlide('Outage Analysis', 'Where the interruptions came from, when they happened and how long they lasted');
    content('Causes and Regions', '<div class="lr-g2">' +
      card('Customer Minutes by Cause', 'Share of customer minutes · number of outages', hbars(R.byCause.slice(0, 8).map(function (r, i) {
        return { k: r.k, v: r.cmi, label: pct(r.cmi / (R.cmi || 1)) + ' · ' + r.n, color: C.series[i % C.series.length] }; }))) +
      card('Customers Interrupted by Region', 'Customers interrupted · number of outages', hbars(R.byRegion.slice().sort(function (a, b) { return b.ci - a.ci; }).map(function (r) {
        return { k: r.k, v: r.ci, label: fmt(r.ci) + ' · ' + r.n, color: C.teal }; }))) + '</div>');
    content('Outages by Day', card('', 'Unplanned outages per day (columns) and customers interrupted (line). The worst day, ' + (R.busiest ? dLong(R.busiest.d) : '') + ', is in dark orange.',
      columns(R.days.map(function (d) { return String(d.d.getUTCDate()); }), [{ k: 'Outages', v: R.days.map(function (d) { return d.n; }),
        color: C.energy, colors: R.days.map(function (d) { return d === R.busiest ? C.darkOrange : C.energy; }) }],
        { W: 1112, h: 360, line: { k: 'Customers interrupted', v: R.days.map(function (d) { return d.ci; }), color: C.teal }, aria: 'Outages by day', labels: 31 }), 'lr-flat'));
    content('When and How Long', '<div class="lr-g2">' +
      card('Time of Day', 'Unplanned outages by the hour they started', columns(R.hours.map(function (v, i) { return String(i); }), [{ k: 'Outages', v: R.hours, color: C.teal }], { W: 552, h: 300, aria: 'Outages by hour', labels: 12 })) +
      card('Restoration Time', 'How long customers waited for power to return', columns(R.durBuckets.map(function (b) { return b.k; }), [{ k: 'Outages', v: R.durBuckets.map(function (b) { return b.v; }), color: C.brand }], { W: 552, h: 300, aria: 'Outages by duration', bw: 60 })) + '</div>');

    // Feeders.
    chapterSlide('Worst Performing Feeders', 'Ranked by customer minutes interrupted');
    content('Top 10 Feeders by Customer Minutes', '<table class="lr-tb"><thead><tr><th>#</th><th>Feeder</th><th>Substation</th><th>Region</th><th class="n">Outages</th><th class="n">Customers Int.</th><th class="n">Customer Min.</th><th>Main Cause</th><th class="n">Loading</th></tr></thead><tbody>' +
      R.byFeeder.slice(0, 10).map(function (r, i) {
        return '<tr><td>' + (i + 1) + '</td><td><b>' + esc(r.k) + '</b></td><td>' + esc(r.substation) + '</td><td>' + esc(r.region) + '</td><td class="n">' + r.n + '</td><td class="n">' + fmt(r.ci) + '</td><td class="n">' + fmt(r.cmi) + '</td><td>' + esc(r.topCause) + '</td>' +
          '<td class="n">' + (r.load == null ? 'n/a' : '<span class="lr-pill ' + (r.load >= 0.9 ? 'bad' : r.load >= 0.8 ? 'warn' : 'good') + '">' + pct(r.load) + '</span>') + '</td></tr>';
      }).join('') + '</tbody></table>');

    // Load.
    if (D.load.length) {
      chapterSlide('System Load and Solar', 'Daily peak demand, distributed solar output and feeder loading');
      content('Daily Peak Load and Solar', '<div class="lr-kpis k4">' + kpi(fmt(R.peak.peak), 'Peak Load (MW)', dLong(R.peak.date)) + kpi(fmt(R.avgPeak), 'Average Daily Peak (MW)', D.load.length + ' days') +
          kpi(fmt(R.solar), 'Solar Output (MWh)', 'Average ' + fmt(R.solar / D.load.length, 1) + ' MWh a day') + kpi(R.overloaded.length, 'Feeders at 90%+ of Rating', R.feederLoad.length ? 'Of ' + R.feederLoad.length + ' with a rating' : '', R.overloaded.length ? 'bad' : 'good') + '</div>' +
        columns(D.load.map(function (d) { return String(d.date.getUTCDate()); }), [{ k: 'Solar output (MWh)', v: D.load.map(function (d) { return d.solar || 0; }), color: C.energy }],
          { W: 1152, h: 290, line: { k: 'Peak load (MW)', v: D.load.map(function (d) { return d.peak; }), color: C.teal }, aria: 'Daily peak load and solar', labels: 31 }));
      if (R.feederLoad.length) content('Most Loaded Feeders', card('', 'Peak load as a share of rated capacity. The vertical line marks 90%.', hbars(R.feederLoad.slice(0, 10).map(function (f) {
        return { k: f.k + (f.sub ? ' · ' + f.sub : ''), v: f.v, label: pct(f.v) + ' · ' + fmt(f.peak, 1) + ' of ' + fmt(f.cap, 1) + ' MW', color: f.v >= 0.9 ? C.darkOrange : f.v >= 0.8 ? C.energy : C.teal }; }), { max: 1, mark: 0.9 }), 'lr-flat') +
        legend([['90% or more', C.darkOrange], ['80 to 90%', C.energy], ['Under 80%', C.teal]]));
    }

    // Work orders.
    if (D.work.length) {
      chapterSlide('Work Orders', 'Field work planned for the period and how much of it was finished');
      content('Work Order Completion', '<div class="lr-kpis k4">' + kpi(fmt(D.work.length), 'Work Orders', fmt(R.woHours) + ' crew hours') + kpi(pct(R.woRate), 'Completed', fmt(R.woDone.length) + ' done', R.woRate >= 0.85 ? 'good' : 'bad') +
          kpi(fmt(D.work.length - R.woDone.length - R.woLate.length), 'Open, On Time', 'Scheduled or in progress') + kpi(fmt(R.woLate.length), 'Overdue', 'Past their planned date', R.woLate.length ? 'bad' : 'good') + '</div>' +
        card('Completion by Type', 'Completed, open and overdue work orders of each type', '<div class="lr-stk">' + R.woByType.map(function (t) {
          var seg = function (v, c, l) { return v ? '<i style="width:' + (v / t.n * 100) + '%;background:' + c + '" title="' + l + ' ' + v + '"></i>' : ''; };
          return '<div class="lr-hbr"><span class="lr-hbk">' + esc(t.k) + '</span><span class="lr-stkb">' + seg(t.done, C.teal, 'Completed') + seg(t.open, C.energy, 'Open') + seg(t.late, C.darkOrange, 'Overdue') + '</span><span class="lr-hbv">' + t.done + ' of ' + t.n + '</span></div>';
        }).join('') + '</div>' + legend([['Completed', C.teal], ['Open', C.energy], ['Overdue', C.darkOrange]]), 'lr-flat'));
      var lateRows = R.woLate.slice().sort(function (a, b) { return (a.planned || 0) - (b.planned || 0); }).slice(0, 10);
      if (lateRows.length) content('Overdue Work Orders', '<p class="lr-lead">Oldest planned date first' + (R.woLate.length > lateRows.length ? ', the first ' + lateRows.length + ' of ' + R.woLate.length : '') + '.</p>' +
        '<table class="lr-tb"><thead><tr><th>Work Order</th><th>Type</th><th>Region</th><th class="n">Planned</th><th class="n">Days Late</th></tr></thead><tbody>' +
        lateRows.map(function (w) { return '<tr><td><b>' + esc(w.id) + '</b></td><td>' + esc(w.type) + '</td><td>' + esc(w.region) + '</td><td class="n">' + dStr(w.planned) + '</td><td class="n"><span class="lr-pill bad">' + (w.planned ? Math.max(0, Math.round((R.to - w.planned) / DAY)) : 'n/a') + '</span></td></tr>'; }).join('') +
        '</tbody></table>');
    }

    // Close.
    orange('<div class="lr-thanks"><h2>Thank You</h2><p>Generated in the O&amp;R Innovation Hub Lab from ' + esc(opts.fileName || 'the uploaded workbook') + ' · ' + todayStr + '</p></div>');

    return '<div class="lr-deck">' + slides.map(function (s, i) { return typeof s.html === 'function' ? s.html(i + 1) : s.html; }).join('') + '</div>';
  }

  /* ---- the report (document) ----------------------------------------------
     The Report Generator's report: one scrolling document in sections that
     prints on letter paper, landscape. Dressed in the Orange & Rockland brand:
     Arial, the theme colours, the logo, line icons in Dark Gray on light
     backgrounds and the grey INTERNAL footer. The slide version of the same
     report (renderSlides) is what the Slide Builder and PowerPoint use. */
  var ICON = {
    summary: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    reliability: '<circle cx="12" cy="12" r="9"/><path d="M5.5 12h3l2-4 3 8 2-4h3"/>',
    outage: '<circle cx="12" cy="12" r="9"/><path d="M13 6l-4 6h4l-2 6M5.6 5.6l12.8 12.8"/>',
    feeder: '<path d="M8 21l4-18 4 18M6 8h12M5 13h14M9.3 16h5.4"/>',
    solar: '<path d="M4 13h16l-2 6H6zM10 13l-1 6M14 13l1 6M5 16h14M12 3v3M5.6 5.6l1.8 1.8M18.4 5.6l-1.8 1.8M3 10h2M19 10h2"/>',
    repairs: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>'
  };
  function icon(k) { return '<svg class="lr-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[k] + '</svg>'; }
  function dkpi(v, l, s, tone) {
    return '<div class="lr-kpi' + (tone ? ' ' + tone : '') + '"><div class="lr-kv">' + v + '</div><div class="lr-kl">' + l + '</div>' + (s ? '<div class="lr-ks">' + s + '</div>' : '') + '</div>';
  }
  function dsec(n, ic, title, sub, body) {
    return '<section class="lr-sec"><div class="lr-sh">' + icon(ic) + '<div><div class="lr-sn">' + (n < 10 ? '0' : '') + n + '</div><h2>' + title + '</h2><span class="lr-sbar"></span>' + (sub ? '<p>' + sub + '</p>' : '') + '</div></div>' + body + '</section>';
  }
  function dcard(title, sub, body, cls) { return '<div class="lr-card' + (cls ? ' ' + cls : '') + '"><h3>' + title + '</h3>' + (sub ? '<p class="lr-sub">' + sub + '</p>' : '') + body + '</div>'; }

  function renderReport(R, opts) {
    opts = opts || {}; var D = R.D, n = 0, out = [], logo = opts.logo || '';
    var prepared = opts.preparedBy || R.preparedBy;
    var mark = function (cls) { return logo ? '<img class="' + cls + '" src="' + esc(logo) + '" alt="">' : ''; };
    out.push('<header class="lr-head"><div class="lr-hl">' + mark('lr-hlogo') + '<div><div class="lr-eyebrow">Orange &amp; Rockland</div><h1>' + esc(R.title) + '</h1>' +
      '<div class="lr-period">' + esc(R.period) + '</div></div></div>' +
      '<div class="lr-meta"><div><span>Prepared</span><b>' + dLong(utc(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())) + '</b></div>' +
      (prepared ? '<div><span>Prepared by</span><b>' + esc(prepared) + '</b></div>' : '') +
      (opts.fileName ? '<div><span>Source</span><b>' + esc(opts.fileName) + '</b></div>' : '') + '</div></header>');

    // 1. Summary.
    var k = [
      dkpi(fmt(R.unplanned.length), 'Unplanned Outages', R.planned.length ? fmt(R.planned.length) + ' planned, not counted in reliability' : ''),
      dkpi(fmt(R.ci), 'Customers Interrupted', R.served ? 'Of ' + fmt(R.served) + ' served' : ''),
      dkpi(fmt(R.cmi), 'Customer Minutes', 'Median outage ' + fmt(R.medDur) + ' min'),
      dkpi(fmt(R.saidi, 1), 'SAIDI (min)', R.tSaidi != null ? 'Target ' + fmt(R.tSaidi, 1) + (R.saidi > R.tSaidi ? ', over' : ', met') : '', R.tSaidi != null ? (R.saidi > R.tSaidi ? 'bad' : 'good') : ''),
      dkpi(fmt(R.saifi, 3), 'SAIFI', R.tSaifi != null ? 'Target ' + fmt(R.tSaifi, 3) + (R.saifi > R.tSaifi ? ', over' : ', met') : '', R.tSaifi != null ? (R.saifi > R.tSaifi ? 'bad' : 'good') : ''),
      dkpi(fmt(R.caidi, 0), 'CAIDI (min)', R.tCaidi != null ? 'Target ' + fmt(R.tCaidi) + (R.caidi > R.tCaidi ? ', over' : ', met') : '', R.tCaidi != null ? (R.caidi > R.tCaidi ? 'bad' : 'good') : '')
    ];
    if (R.peak) k.push(dkpi(fmt(R.peak.peak), 'System Peak (MW)', dLong(R.peak.date)), dkpi(fmt(R.solar), 'Solar Output (MWh)', 'Best day ' + dStr(R.bestSolar.date)));
    if (R.woRate != null) k.push(dkpi(pct(R.woRate), 'Work Orders Completed', fmt(R.woDone.length) + ' of ' + fmt(D.work.length) + (R.woLate.length ? ', ' + R.woLate.length + ' overdue' : ''), R.woLate.length ? 'bad' : 'good'));
    out.push(dsec(++n, 'summary', 'Executive Summary', 'The period at a glance and what stands out.',
      '<div class="lr-kpis">' + k.join('') + '</div>' +
      dcard('Key Findings', 'Written from the figures in the workbook.', '<ul class="lr-find">' + R.findings.map(function (f) { return '<li class="' + f.tone + '">' + f.t + '</li>'; }).join('') + '</ul>')));

    // 2. Reliability.
    if (R.saidi != null) {
      var rel = '<div class="lr-gauges">' + gauge('SAIDI', R.saidi, R.tSaidi, 1, ' min') + gauge('SAIFI', R.saifi, R.tSaifi, 3) + gauge('CAIDI', R.caidi, R.tCaidi, 0, ' min') + '</div>';
      if (D.history.length) {
        var hc = D.history.map(function (h) { return h.label.replace(/ \d\d$/, ''); }).concat([R.sameMonth ? MON[R.from.getUTCMonth()] : 'Now']);
        rel += '<div class="lr-g2">' +
          dcard('SAIDI Trend', 'Minutes per customer, month by month. The large orange point is this report; the dashed line is the target.', lineChart(hc, [{ v: D.history.map(function (h) { return h.saidi; }).concat([R.saidi]), color: C.teal, highlightLast: true }], { W: 560, h: 250, target: R.tSaidi, fmt: function (v) { return fmt(v, 1); }, aria: 'SAIDI trend' })) +
          dcard('SAIFI Trend', 'Interruptions per customer, month by month.', lineChart(hc, [{ v: D.history.map(function (h) { return h.saifi; }).concat([R.saifi]), color: C.violet, highlightLast: true }], { W: 560, h: 250, target: R.tSaifi, fmt: function (v) { return fmt(v, 2); }, tfmt: function (v) { return fmt(v, 3); }, aria: 'SAIFI trend' })) + '</div>';
      }
      out.push(dsec(++n, 'reliability', 'Reliability', 'IEEE 1366 indices on unplanned outages, against the targets in the workbook.', rel));
    } else {
      out.push(dsec(++n, 'reliability', 'Reliability', '', '<div class="lr-note">Add a <b>Customers Served</b> figure (Targets sheet) or a Feeders sheet to calculate SAIFI, SAIDI and CAIDI.</div>'));
    }

    // 3. Outages.
    out.push(dsec(++n, 'outage', 'Outage Analysis', 'Where the interruptions came from, when they happened and how long they lasted.',
      '<div class="lr-g2">' +
        dcard('Customer Minutes by Cause', 'Share of the period’s customer minutes, with the number of outages.', hbars(R.byCause.slice(0, 8).map(function (r, i) {
          return { k: r.k, v: r.cmi, label: pct(r.cmi / (R.cmi || 1)) + ' · ' + r.n, color: C.series[i % C.series.length] }; }))) +
        dcard('Customers Interrupted by Region', 'Customers interrupted, with the number of outages.', hbars(R.byRegion.slice().sort(function (a, b) { return b.ci - a.ci; }).map(function (r) {
          return { k: r.k, v: r.ci, label: fmt(r.ci) + ' · ' + r.n, color: C.teal }; }))) +
      '</div>' +
      dcard('Outages by Day', 'Unplanned outages per day (columns) and customers interrupted (line). The worst day is in dark orange.',
        columns(R.days.map(function (d) { return String(d.d.getUTCDate()); }), [{ k: 'Outages', v: R.days.map(function (d) { return d.n; }),
          color: C.energy, colors: R.days.map(function (d) { return d === R.busiest ? C.darkOrange : C.energy; }) }],
          { W: 1100, h: 300, line: { k: 'Customers interrupted', v: R.days.map(function (d) { return d.ci; }), color: C.teal }, aria: 'Outages by day', labels: 31 })) +
      '<div class="lr-g2">' +
        dcard('Time of Day', 'Unplanned outages by the hour they started.', columns(R.hours.map(function (v, i) { return String(i); }), [{ k: 'Outages', v: R.hours, color: C.teal }], { W: 560, h: 260, aria: 'Outages by hour', labels: 12 })) +
        dcard('Restoration Time', 'How long customers waited for power to come back.', columns(R.durBuckets.map(function (b) { return b.k; }), [{ k: 'Outages', v: R.durBuckets.map(function (b) { return b.v; }), color: C.brand }], { W: 560, h: 260, aria: 'Outages by duration', bw: 60 })) +
      '</div>'));

    // 4. Feeders.
    out.push(dsec(++n, 'feeder', 'Worst Performing Feeders', 'Ranked by customer minutes interrupted. Loading is the feeder peak against its rating.',
      '<div class="lr-card"><table class="lr-t"><thead><tr><th>#</th><th>Feeder</th><th>Substation</th><th>Region</th><th class="n">Outages</th><th class="n">Customers Int.</th><th class="n">Customer Min.</th><th>Main Cause</th><th class="n">Loading</th></tr></thead><tbody>' +
      R.byFeeder.slice(0, 10).map(function (r, i) {
        return '<tr><td>' + (i + 1) + '</td><td><b>' + esc(r.k) + '</b></td><td>' + esc(r.substation) + '</td><td>' + esc(r.region) + '</td><td class="n">' + r.n + '</td><td class="n">' + fmt(r.ci) + '</td><td class="n">' + fmt(r.cmi) + '</td><td>' + esc(r.topCause) + '</td>' +
          '<td class="n">' + (r.load == null ? '<span class="lr-mute">n/a</span>' : '<span class="lr-pill ' + (r.load >= 0.9 ? 'bad' : r.load >= 0.8 ? 'warn' : 'good') + '">' + pct(r.load) + '</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>'));

    // 5. Load.
    if (D.load.length) {
      out.push(dsec(++n, 'solar', 'System Load and Solar', 'Daily peak demand and distributed solar output.',
        '<div class="lr-kpis k4">' + dkpi(fmt(R.peak.peak), 'Peak Load (MW)', dLong(R.peak.date)) + dkpi(fmt(R.avgPeak), 'Average Daily Peak (MW)', D.load.length + ' days') +
          dkpi(fmt(R.solar), 'Solar Output (MWh)', 'Average ' + fmt(R.solar / D.load.length, 1) + ' MWh a day') + dkpi(R.overloaded.length, 'Feeders at 90%+ of Rating', R.feederLoad.length ? 'Of ' + R.feederLoad.length + ' with a rating' : '', R.overloaded.length ? 'bad' : 'good') + '</div>' +
        dcard('Daily Peak Load and Solar', 'Solar output in MWh (columns) against the daily peak load in MW (line).',
          columns(D.load.map(function (d) { return String(d.date.getUTCDate()); }), [{ k: 'Solar output (MWh)', v: D.load.map(function (d) { return d.solar || 0; }), color: C.energy }],
            { W: 1100, h: 300, line: { k: 'Peak load (MW)', v: D.load.map(function (d) { return d.peak; }), color: C.teal }, aria: 'Daily peak load and solar', labels: 31 })) +
        (R.feederLoad.length ? dcard('Most Loaded Feeders', 'Peak load as a share of rated capacity. The line marks 90%.', hbars(R.feederLoad.slice(0, 10).map(function (f) {
          return { k: f.k, v: f.v, label: pct(f.v) + ' · ' + fmt(f.peak, 1) + '/' + fmt(f.cap, 1) + ' MW', color: f.v >= 0.9 ? C.darkOrange : f.v >= 0.8 ? C.energy : C.teal }; }), { max: 1, mark: 0.9 }) +
          legend([['90% or more', C.darkOrange], ['80 to 90%', C.energy], ['Under 80%', C.teal]])) : '')));
    }

    // 6. Work orders.
    if (D.work.length) {
      var lateRows = R.woLate.slice().sort(function (a, b) { return (a.planned || 0) - (b.planned || 0); }).slice(0, 15);
      out.push(dsec(++n, 'repairs', 'Work Orders', 'Field work planned for the period and how much of it was finished.',
        '<div class="lr-kpis k4">' + dkpi(fmt(D.work.length), 'Work Orders', fmt(R.woHours) + ' crew hours') + dkpi(pct(R.woRate), 'Completed', fmt(R.woDone.length) + ' done', R.woRate >= 0.85 ? 'good' : 'bad') +
          dkpi(fmt(D.work.length - R.woDone.length - R.woLate.length), 'Open, On Time', 'Scheduled or in progress') + dkpi(fmt(R.woLate.length), 'Overdue', 'Past their planned date', R.woLate.length ? 'bad' : 'good') + '</div>' +
        dcard('Completion by Type', 'Completed, open and overdue work orders of each type.', '<div class="lr-stk">' + R.woByType.map(function (t) {
            var seg = function (v, c, l) { return v ? '<i style="width:' + (v / t.n * 100) + '%;background:' + c + '" title="' + l + ' ' + v + '"></i>' : ''; };
            return '<div class="lr-stkr"><span class="lr-hbk">' + esc(t.k) + '</span><span class="lr-stkb">' + seg(t.done, C.teal, 'Completed') + seg(t.open, C.energy, 'Open') + seg(t.late, C.darkOrange, 'Overdue') + '</span><span class="lr-hbv">' + t.done + '/' + t.n + '</span></div>';
          }).join('') + '</div>' + legend([['Completed', C.teal], ['Open', C.energy], ['Overdue', C.darkOrange]]), 'lr-half') +
        dcard('Overdue Work Orders', lateRows.length ? 'Oldest planned date first' + (R.woLate.length > lateRows.length ? ', the first ' + lateRows.length + ' of ' + R.woLate.length : '') + '.' : '', lateRows.length ? '<table class="lr-t"><thead><tr><th>WO</th><th>Type</th><th>Region</th><th class="n">Planned</th><th class="n">Days Late</th></tr></thead><tbody>' +
          lateRows.map(function (w) { return '<tr><td><b>' + esc(w.id) + '</b></td><td>' + esc(w.type) + '</td><td>' + esc(w.region) + '</td><td class="n">' + dStr(w.planned) + '</td><td class="n"><span class="lr-pill bad">' + (w.planned ? Math.max(0, Math.round((R.to - w.planned) / DAY)) : 'n/a') + '</span></td></tr>'; }).join('') +
          '</tbody></table>' : '<div class="lr-note">Nothing is overdue.</div>')));
    }

    out.push('<footer class="lr-foot"><span class="lr-fl">' + mark('lr-flogo') + '<b>Orange &amp; Rockland</b></span><span class="lr-int">INTERNAL</span>' +
      '<span class="lr-fr">' + esc(R.title) + ' · ' + esc(R.period) + '<br>Generated in the O&amp;R Innovation Hub Lab from ' + esc(opts.fileName || 'the uploaded workbook') + '</span></footer>');
    return '<div class="lr-report">' + out.join('') + '</div>';
  }

  /* The report document's styles. Scoped to .lr-report; prints on letter
     paper, landscape. */
  var DOC_CSS = [
    '.lr-report{font-family:Arial,Helvetica,sans-serif;color:#2A2A2A;font-size:14px;line-height:1.5;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    '.lr-report *{box-sizing:border-box}',
    '.lr-report h1,.lr-report h2,.lr-report h3,.lr-report p{margin:0;font-family:inherit;color:inherit}',
    '.lr-report .lr-head{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;flex-wrap:wrap;padding:28px 32px;background:#E77613;color:#fff}',
    '.lr-report .lr-hl{display:flex;align-items:center;gap:20px}',
    '.lr-report .lr-hlogo{width:78px;height:78px;display:block;clip-path:inset(5%)}',
    '.lr-report .lr-eyebrow{font-size:13px;font-weight:700;letter-spacing:.04em;margin-bottom:4px}',
    '.lr-report .lr-head h1{font-size:30px;font-weight:700;line-height:1.15}',
    '.lr-report .lr-period{display:inline-block;margin-top:10px;padding:4px 12px;background:#fff;color:#2A2A2A;font-weight:700;font-size:14px}',
    '.lr-report .lr-meta{display:flex;gap:28px;flex-wrap:wrap}',
    '.lr-report .lr-meta span{display:block;font-size:11px;text-transform:uppercase;letter-spacing:.08em}',
    '.lr-report .lr-meta b{font-size:14px}',
    '.lr-report .lr-sec{padding:26px 32px 4px}',
    '.lr-report .lr-sh{display:flex;gap:14px;align-items:flex-start;margin-bottom:16px;break-inside:avoid;break-after:avoid}',
    '.lr-report .lr-ico{width:34px;height:34px;flex:none;color:#2A2A2A;margin-top:4px}',
    '.lr-report .lr-sn{font-size:12px;font-weight:700;color:#E77613;letter-spacing:.06em}',
    '.lr-report .lr-sh h2{font-size:22px;font-weight:700;line-height:1.2}',
    '.lr-report .lr-sbar{display:block;width:56px;height:4px;background:#00465A;margin:7px 0 7px}',
    '.lr-report .lr-sh p{font-size:14px}',
    '.lr-report .lr-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:14px}',
    '.lr-report .lr-kpis.k4{grid-template-columns:repeat(4,minmax(0,1fr))}',
    '.lr-report .lr-kpi{background:#fff;border:1px solid #D9D9D9;border-top:4px solid #E77613;padding:13px 15px}',
    '.lr-report .lr-kpi.good{border-top-color:#00465A}.lr-report .lr-kpi.bad{border-top-color:#D5640E}',
    '.lr-report .lr-kv{font-size:26px;font-weight:700;line-height:1.1}',
    '.lr-report .lr-kl{font-size:13px;font-weight:700;margin-top:5px}',
    '.lr-report .lr-ks{font-size:12px;margin-top:2px}',
    '.lr-report .lr-card{background:#fff;border:1px solid #D9D9D9;padding:16px 18px;margin-bottom:14px;break-inside:avoid}',
    '.lr-report .lr-card h3{font-size:16px;font-weight:700}',
    '.lr-report .lr-sub{font-size:13px;margin:3px 0 12px!important}',
    '.lr-report .lr-g2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}',
    '.lr-report .lr-card.lr-half{max-width:calc(50% - 7px)}',
    '.lr-report .lr-find{list-style:none;margin:0;padding:0;display:grid;gap:8px}',
    '.lr-report .lr-find li{position:relative;padding:9px 12px 9px 32px;background:#F1F1F1;font-size:14px}',
    '.lr-report .lr-find li::before{content:"";position:absolute;left:12px;top:15px;width:10px;height:10px;background:#00465A}',
    '.lr-report .lr-find li.watch::before{background:#E77613}.lr-report .lr-find li.risk::before{background:#D5640E}',
    '.lr-report .lr-svg{display:block;max-width:100%;height:auto}',
    '.lr-report .lr-ax{font-size:15px;fill:#2A2A2A;font-family:Arial,Helvetica,sans-serif}',
    '.lr-report .lr-axb{font-weight:700}',
    '.lr-report .lr-leg{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:10px;font-size:13px}',
    '.lr-report .lr-leg i{display:inline-block;width:12px;height:12px;margin-right:6px;vertical-align:middle}',
    '.lr-report .lr-hb,.lr-report .lr-stk{display:grid;gap:8px}',
    '.lr-report .lr-hbr,.lr-report .lr-stkr{display:grid;grid-template-columns:34% 1fr 22%;align-items:center;gap:10px;font-size:13px}',
    '.lr-report .lr-hbk{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.lr-report .lr-hbt{position:relative;height:16px;background:#E6E6E6}',
    '.lr-report .lr-hbt i{position:absolute;left:0;top:0;bottom:0}',
    '.lr-report .lr-mark{position:absolute;top:-4px;bottom:-4px;width:2px;background:#2A2A2A}',
    '.lr-report .lr-hbv{text-align:right;font-weight:700;white-space:nowrap}',
    '.lr-report .lr-stkb{display:flex;height:16px;background:#E6E6E6;gap:2px}',
    '.lr-report .lr-stkb i{display:block;height:100%}',
    '.lr-report .lr-gauges{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-bottom:14px}',
    '.lr-report .lr-g{border:1px solid #D9D9D9;border-top:4px solid #E77613;padding:13px 16px}',
    '.lr-report .lr-g.good{border-top-color:#00465A}.lr-report .lr-g.bad{border-top-color:#D5640E}',
    '.lr-report .lr-gk{font-size:13px;font-weight:700}',
    '.lr-report .lr-gv{font-size:28px;font-weight:700;margin:2px 0 8px}',
    '.lr-report .lr-gv small{font-size:14px;margin-left:3px}',
    '.lr-report .lr-gt{position:relative;height:10px;background:#E6E6E6}',
    '.lr-report .lr-gt i{position:absolute;left:0;top:0;bottom:0}',
    '.lr-report .lr-gt b{position:absolute;top:-4px;bottom:-4px;width:2px;background:#2A2A2A}',
    '.lr-report .lr-gs{font-size:12.5px;margin-top:7px}',
    '.lr-report .lr-t{width:100%;border-collapse:collapse;font-size:13px}',
    '.lr-report .lr-t th{text-align:left;font-size:12px;font-weight:700;color:#fff;background:#00465A;padding:8px 9px}',
    '.lr-report .lr-t td{padding:7px 9px;border-bottom:1px solid #E6E6E6}',
    '.lr-report .lr-t tr:nth-child(even) td{background:#F7F7F7}',
    '.lr-report .lr-t .n{text-align:right}',
    '.lr-report .lr-pill{display:inline-block;padding:1px 8px;font-weight:700}',
    '.lr-report .lr-pill.good{background:#CCDADE}.lr-report .lr-pill.warn{background:#FFE2C8}.lr-report .lr-pill.bad{background:#F6C9A6}',
    '.lr-report .lr-mute{opacity:.6}',
    '.lr-report .lr-note{padding:12px 14px;background:#F1F1F1;font-size:14px}',
    '.lr-report .lr-foot{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:16px;break-inside:avoid;margin-top:14px;padding:14px 24px;background:#F1F1F1;border-top:1px solid #9A9A9A;font-size:12px}',
    '.lr-report .lr-fl{display:flex;align-items:center;gap:8px;font-size:14px}',
    '.lr-report .lr-fl b{font-weight:400}',
    '.lr-report .lr-flogo{width:24px;height:24px;display:block;clip-path:inset(4%)}',
    '.lr-report .lr-int{font-size:24px;color:#6FA8DC}',
    '.lr-report .lr-fr{text-align:right;line-height:1.4}',
    '.lr-report[contenteditable=true]{outline:3px dashed #FF8E2C;outline-offset:4px}',
    '@media screen and (max-width:760px){.lr-report .lr-g2,.lr-report .lr-gauges,.lr-report .lr-kpis.k4{grid-template-columns:minmax(0,1fr)}.lr-report .lr-card.lr-half{max-width:none}.lr-report .lr-sec,.lr-report .lr-head{padding-left:16px;padding-right:16px}.lr-report .lr-foot{grid-template-columns:1fr}}',
    '@media print{@page{size:letter landscape;margin:10mm}html,body{margin:0;background:#fff}.lr-report .lr-sh{break-after:avoid}.lr-report[contenteditable]{outline:none}}'
  ].join('\n');

  /* ---- the slides' styles --------------------------------------------------
     One 1280 x 720 page per slide, the size of a 16:9 PowerPoint slide at
     96 dpi. Pages scale on screen with CSS zoom and print one slide a page.
     Arial only. Kept here so every page that shows the report, and the print
     frame, use exactly the same rules. */
  var CSS = [
    '.lr-deck{font-family:Arial,Helvetica,sans-serif;color:#2A2A2A;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    '.lr-deck *{box-sizing:border-box}',
    '.lr-deck h1,.lr-deck h2,.lr-deck h3,.lr-deck p{margin:0;font-family:inherit}',
    '.lr-slide{position:relative;width:1280px;height:720px;overflow:hidden;background:#fff;color:#2A2A2A;margin:0 auto 28px;box-shadow:0 10px 30px -14px rgba(0,0,0,.35)}',
    '.lr-orange{background:#E77613;color:#fff}',
    '.lr-cover{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px}',
    '.lr-cvlogo{width:250px;height:250px;display:block;clip-path:inset(5%)}',
    '.lr-cvname{font-size:60px;font-weight:400;letter-spacing:-.5px}',
    '.lr-title{position:absolute;left:184px;right:120px;top:230px}',
    '.lr-title h1{font-size:58px;line-height:1.08;font-weight:700;color:#fff}',
    '.lr-wbar{display:block;width:84px;height:6px;background:#fff;margin:26px 0 22px}',
    '.lr-tsub{font-size:32px}',
    '.lr-tmeta{display:flex;gap:56px;margin-top:70px}',
    '.lr-tmeta span{display:block;font-size:16px;text-transform:uppercase;letter-spacing:.08em;opacity:.9}',
    '.lr-tmeta b{font-size:22px;white-space:nowrap}',
    '.lr-ch{position:absolute;left:184px;right:160px;top:250px}',
    '.lr-chn{font-size:24px;font-weight:700;margin-bottom:10px;opacity:.9}',
    '.lr-ch h2{font-size:56px;font-weight:700;line-height:1.1;color:#fff}',
    '.lr-ch p{font-size:26px;max-width:820px;line-height:1.35}',
    '.lr-thanks{position:absolute;left:184px;right:120px;top:290px}',
    '.lr-thanks h2{font-size:60px;font-weight:700;color:#fff}',
    '.lr-thanks p{font-size:20px;margin-top:22px;opacity:.95}',
    '.lr-eb{position:absolute;left:64px;top:30px;font-size:16px;font-weight:700}',
    '.lr-t1{position:absolute;left:64px;right:64px;top:58px;font-size:42px;font-weight:700;line-height:1.1;color:#2A2A2A}',
    '.lr-bar{position:absolute;left:66px;top:116px;width:80px;height:6px;background:#00465A}',
    '.lr-body{position:absolute;left:64px;right:64px;top:146px;bottom:70px;overflow:hidden}',
    '.lr-ft{position:absolute;left:0;right:0;bottom:0;height:52px;display:flex;align-items:center;justify-content:space-between;padding:0 24px;background:#F1F1F1;border-top:1px solid #9A9A9A}',
    '.lr-ftl{display:flex;align-items:center;gap:8px;font-size:16px;color:#2A2A2A}',
    '.lr-ftl b{font-weight:400;letter-spacing:-.2px}',
    '.lr-ftlogo{width:26px;height:26px;display:block;clip-path:inset(4%)}',
    '.lr-int{position:absolute;left:50%;transform:translateX(-50%);font-size:30px;color:#6FA8DC;letter-spacing:.5px}',
    '.lr-pg{font-size:16px}',
    '.lr-kpis{display:grid;gap:16px}',
    '.lr-kpis.k3{grid-template-columns:repeat(3,1fr)}',
    '.lr-kpis.k4{grid-template-columns:repeat(4,1fr);margin-bottom:18px}',
    '.lr-kpi{background:#fff;border:1px solid #D9D9D9;border-top:6px solid #E77613;padding:14px 18px}',
    '.lr-kpi.good{border-top-color:#00465A}.lr-kpi.bad{border-top-color:#D5640E}',
    '.lr-kv{font-size:40px;font-weight:700;line-height:1.05}',
    '.lr-kl{font-size:18px;font-weight:700;margin-top:6px}',
    '.lr-ks{font-size:15px;margin-top:3px;color:#2A2A2A;opacity:.8}',
    '.lr-find{list-style:none;margin:0;padding:0;display:grid;gap:10px}',
    '.lr-find li{position:relative;font-size:21px;line-height:1.35;padding:10px 16px 10px 42px;background:#F1F1F1}',
    '.lr-find li::before{content:"";position:absolute;left:16px;top:18px;width:12px;height:12px;background:#00465A}',
    '.lr-find li.watch::before{background:#E77613}.lr-find li.risk::before{background:#D5640E}',
    '.lr-card{background:#fff;border:1px solid #D9D9D9;padding:16px 18px}',
    '.lr-card.lr-flat{border:0;padding:0}',
    '.lr-card h3{font-size:22px;font-weight:700;color:#2A2A2A}',
    '.lr-card h3:empty{display:none}',
    '.lr-sub{font-size:16px;margin:4px 0 12px!important;opacity:.85}',
    '.lr-lead{font-size:20px;margin-bottom:14px!important}',
    '.lr-g2{display:grid;grid-template-columns:1fr 1fr;gap:24px}',
    '.lr-svg{display:block;max-width:100%;height:auto}',
    '.lr-ax{font-size:15px;fill:#2A2A2A;font-family:Arial,Helvetica,sans-serif}',
    '.lr-axb{font-weight:700}',
    '.lr-leg{display:flex;flex-wrap:wrap;gap:6px 22px;margin-top:10px;font-size:16px}',
    '.lr-leg i{display:inline-block;width:14px;height:14px;margin-right:8px;vertical-align:middle}',
    '.lr-hb,.lr-stk{display:grid;gap:12px}',
    '.lr-hbr{display:grid;grid-template-columns:34% 1fr 24%;align-items:center;gap:12px;font-size:17px}',
    '.lr-hbk{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.lr-hbt{position:relative;height:22px;background:#E6E6E6}',
    '.lr-hbt i{position:absolute;left:0;top:0;bottom:0}',
    '.lr-mark{position:absolute;top:-5px;bottom:-5px;width:3px;background:#2A2A2A}',
    '.lr-hbv{text-align:right;font-weight:700;white-space:nowrap}',
    '.lr-stkb{display:flex;height:22px;background:#E6E6E6;gap:3px}',
    '.lr-stkb i{display:block;height:100%}',
    '.lr-gauges{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-bottom:18px}',
    '.lr-g{border:1px solid #D9D9D9;border-top:6px solid #E77613;padding:12px 18px}',
    '.lr-g.good{border-top-color:#00465A}.lr-g.bad{border-top-color:#D5640E}',
    '.lr-gk{font-size:18px;font-weight:700}',
    '.lr-gv{font-size:40px;font-weight:700;margin:2px 0 8px}',
    '.lr-gv small{font-size:20px;margin-left:4px}',
    '.lr-gt{position:relative;height:14px;background:#E6E6E6}',
    '.lr-gt i{position:absolute;left:0;top:0;bottom:0}',
    '.lr-gt b{position:absolute;top:-5px;bottom:-5px;width:3px;background:#2A2A2A}',
    '.lr-gs{font-size:16px;margin-top:8px}',
    '.lr-tb{width:100%;border-collapse:collapse;font-size:17px}',
    '.lr-tb th{text-align:left;font-size:15px;font-weight:700;color:#fff;background:#00465A;padding:9px 10px}',
    '.lr-tb td{padding:8px 10px;border-bottom:1px solid #D9D9D9}',
    '.lr-tb tr:nth-child(even) td{background:#F7F7F7}',
    '.lr-tb .n{text-align:right}',
    '.lr-pill{display:inline-block;padding:2px 10px;font-weight:700;color:#2A2A2A}',
    '.lr-pill.good{background:#CCDADE}.lr-pill.warn{background:#FFE2C8}.lr-pill.bad{background:#F6C9A6}',
    '.lr-note{font-size:22px;padding:18px 22px;background:#F1F1F1}',
    '.lr-deck[contenteditable=true] .lr-slide{outline:3px dashed #FF8E2C;outline-offset:-3px}',
    '@media print{@page{size:1280px 720px;margin:0}html,body{margin:0;background:#fff}.lr-deck{zoom:1!important}.lr-slide{margin:0;box-shadow:none;break-after:page;page-break-after:always}.lr-slide:last-child{break-after:auto}.lr-deck[contenteditable] .lr-slide{outline:none}}'
  ].map(function (rule) {
    /* Scoped to .lr-deck, so the slides never touch the report document. */
    if (rule.charAt(0) === '@' || rule.indexOf('.lr-deck') === 0) return rule;
    return rule.split('}').map(function (r) {
      var i = r.indexOf('{'); if (i < 0) return r;
      return r.slice(0, i).split(',').map(function (sel) { return '.lr-deck ' + sel.trim(); }).join(',') + r.slice(i);
    }).join('}');
  }).join('\n');
  /* Adds the report's and the slides' styles to a document once. The print
     rules stay out: each print frame takes the one it needs. */
  function ensureStyles(doc) {
    doc = doc || document;
    if (doc.getElementById('lr-css')) return;
    var noPrint = function (css) { return css.replace(/@media print\{[\s\S]*$/, ''); };
    var st = doc.createElement('style'); st.id = 'lr-css'; st.textContent = noPrint(DOC_CSS) + '\n' + noPrint(CSS); doc.head.appendChild(st);
  }

  /* ---- PowerPoint ---------------------------------------------------------
     The same report as a native .pptx (PptxGenJS), on the Orange & Rockland
     template, so it opens in PowerPoint and keeps being edited there: real
     text boxes, real tables and native charts whose data can be edited in
     PowerPoint. Widescreen 13.33 x 7.5 in, Arial, theme colours only, the
     grey footer with the logo, INTERNAL and the slide number, and a speaker
     note on every slide. */
  function buildPptx(PptxGenJS, R, opts) {
    opts = opts || {};
    var D = R.D, P = new PptxGenJS(), logo = opts.logo || '', chapter = 0;
    /* The logo arrives as a data URI (Power Apps) or as a URL (a plain web server). */
    var img = function (o) { o[/^data:/.test(logo) ? 'data' : 'path'] = logo; return o; };
    var H = function (c) { return c.replace('#', ''); };
    var A = 'Arial', DARK = '2A2A2A', ORANGE = 'E77613', TEAL = '00465A', WHITE = 'FFFFFF';
    var prepared = opts.preparedBy || R.preparedBy;
    var today = new Date(), todayStr = dLong(utc(today.getFullYear(), today.getMonth(), today.getDate()));
    P.layout = 'LAYOUT_WIDE';
    /* PptxGenJS writes these into docProps without escaping, and PowerPoint
       refuses a file with a bare ampersand there, so they never carry one. */
    var prop = function (v) { return String(v).replace(/&/g, 'and').replace(/[<>]/g, ''); };
    P.author = prop(prepared || 'O and R Innovation Hub Lab'); P.company = 'Orange and Rockland'; P.title = prop(R.title + ' - ' + R.period);
    P.theme = { headFontFace: A, bodyFontFace: A };

    var footer = [
      { rect: { x: 0, y: 6.96, w: 13.333, h: 0.54, fill: { color: 'F1F1F1' }, line: { color: 'F1F1F1' } } },
      { line: { x: 0, y: 6.96, w: 13.333, h: 0, line: { color: '9A9A9A', width: 0.75 } } },
      { text: { text: 'Orange & Rockland', options: { x: 0.55, y: 7.03, w: 2.6, h: 0.38, fontFace: A, fontSize: 12, color: DARK } } },
      { text: { text: 'INTERNAL', options: { x: 5.17, y: 7.0, w: 3, h: 0.44, align: 'center', fontFace: A, fontSize: 22, color: '6FA8DC' } } },
      { rect: { x: 0.69, y: 1.21, w: 0.83, h: 0.06, fill: { color: TEAL }, line: { color: TEAL } } },
      { text: { text: R.title + ' · ' + R.period, options: { x: 0.62, y: 0.22, w: 10, h: 0.3, fontFace: A, fontSize: 12, bold: true, color: DARK } } },
      { placeholder: { options: { name: 'title', type: 'title', x: 0.62, y: 0.5, w: 12.1, h: 0.68, fontFace: A, fontSize: 32, bold: true, color: DARK, align: 'left', valign: 'middle', margin: 0 }, text: '' } }
    ];
    if (logo) footer.splice(2, 0, { image: img({ x: 0.25, y: 7.09, w: 0.27, h: 0.27 }) });
    P.defineSlideMaster({ title: 'ORU_CONTENT', background: { color: WHITE }, objects: footer, slideNumber: { x: 12.55, y: 7.05, w: 0.6, h: 0.36, fontFace: A, fontSize: 12, color: DARK, align: 'right' } });
    P.defineSlideMaster({ title: 'ORU_ORANGE', background: { color: ORANGE }, objects: [] });

    function content(title, note) { var s = P.addSlide({ masterName: 'ORU_CONTENT' }); s.addText(title, { placeholder: 'title' }); if (note) s.addNotes(note); return s; }
    function orangeTitle(title, sub, num) {
      var s = P.addSlide({ masterName: 'ORU_ORANGE' });
      if (num) s.addText(num, { x: 1.9, y: 2.55, w: 3, h: 0.4, fontFace: A, fontSize: 18, bold: true, color: WHITE });
      s.addText(title, { x: 1.9, y: 2.95, w: 10, h: 0.9, fontFace: A, fontSize: 40, bold: true, color: WHITE, margin: 0 });
      s.addShape(P.ShapeType.rect, { x: 1.92, y: 3.98, w: 0.88, h: 0.06, fill: { color: WHITE }, line: { color: WHITE } });
      if (sub) s.addText(sub, { x: 1.9, y: 4.2, w: 9.5, h: 0.9, fontFace: A, fontSize: 20, color: WHITE, valign: 'top', margin: 0 });
      return s;
    }
    function chapterSlide(title, sub) { chapter++; var s = orangeTitle(title, sub, (chapter < 10 ? '0' : '') + chapter); s.addNotes('Introduces ' + title.toLowerCase() + '.'); }
    function kpiBox(s, x, y, w, h, v, l, sub, tone) {
      s.addShape(P.ShapeType.rect, { x: x, y: y, w: w, h: h, fill: { color: WHITE }, line: { color: 'D9D9D9', width: 0.75 } });
      s.addShape(P.ShapeType.rect, { x: x, y: y, w: w, h: 0.07, fill: { color: tone === 'good' ? TEAL : tone === 'bad' ? 'D5640E' : ORANGE }, line: { type: 'none' } });
      s.addText([{ text: String(v), options: { fontSize: 28, bold: true, breakLine: true } }, { text: l, options: { fontSize: 14, bold: true, breakLine: true } }, { text: sub || '', options: { fontSize: 11 } }],
        { x: x + 0.12, y: y + 0.12, w: w - 0.24, h: h - 0.18, fontFace: A, color: DARK, valign: 'top', margin: 2, paraSpaceAfter: 2 });
    }
    var axis = { catAxisLabelFontFace: A, catAxisLabelFontSize: 11, catAxisLabelColor: DARK, valAxisLabelFontFace: A, valAxisLabelFontSize: 11, valAxisLabelColor: DARK,
                 valGridLine: { color: 'E6E6E6', size: 0.75 }, catAxisLineShow: true, valAxisLineShow: false, legendFontFace: A, legendFontSize: 11, legendColor: DARK };
    function ext(o) { var r = {}; Object.keys(axis).forEach(function (k) { r[k] = axis[k]; }); Object.keys(o).forEach(function (k) { r[k] = o[k]; }); return r; }
    var tableHead = function (cells) { return cells.map(function (c) { return { text: c[0], options: { bold: true, color: WHITE, fill: { color: TEAL }, align: c[1] || 'left' } }; }); };

    // Opening and title.
    var cover = P.addSlide({ masterName: 'ORU_ORANGE' });
    if (logo) cover.addImage(img({ x: 5.37, y: 1.5, w: 2.6, h: 2.6 }));
    cover.addText('Orange & Rockland', { x: 2.67, y: 4.5, w: 8, h: 0.9, align: 'center', fontFace: A, fontSize: 40, color: WHITE });
    var t = orangeTitle(R.title, R.period);
    t.addText([['Prepared', todayStr], prepared ? ['Prepared by', prepared] : null, opts.fileName ? ['Source', opts.fileName] : null].filter(Boolean).map(function (m, i, a) {
      return { text: m[0].toUpperCase() + '   ' + m[1], options: { fontSize: 13, breakLine: i < a.length - 1 } }; }), { x: 1.9, y: 5.2, w: 11, h: 1.0, fontFace: A, color: WHITE, valign: 'top', paraSpaceAfter: 3 });
    t.addNotes('Distribution operations for ' + R.period + '. Built in the O&R Innovation Hub Lab from ' + (opts.fileName || 'the workbook') + '.');

    // Summary.
    var k = [[fmt(R.unplanned.length), 'Unplanned Outages', R.planned.length ? fmt(R.planned.length) + ' planned, not counted' : ''],
      [fmt(R.ci), 'Customers Interrupted', R.served ? 'Of ' + fmt(R.served) + ' served' : ''],
      [fmt(R.cmi), 'Customer Minutes', 'Median outage ' + fmt(R.medDur) + ' min'],
      [fmt(R.saidi, 1), 'SAIDI (min)', R.tSaidi != null ? 'Target ' + fmt(R.tSaidi, 1) : '', R.tSaidi != null ? (R.saidi > R.tSaidi ? 'bad' : 'good') : ''],
      [fmt(R.saifi, 3), 'SAIFI', R.tSaifi != null ? 'Target ' + fmt(R.tSaifi, 3) : '', R.tSaifi != null ? (R.saifi > R.tSaifi ? 'bad' : 'good') : ''],
      [fmt(R.caidi, 0), 'CAIDI (min)', R.tCaidi != null ? 'Target ' + fmt(R.tCaidi) : '', R.tCaidi != null ? (R.caidi > R.tCaidi ? 'bad' : 'good') : '']];
    if (R.peak) k.push([fmt(R.peak.peak), 'System Peak (MW)', dLong(R.peak.date)], [fmt(R.solar), 'Solar Output (MWh)', 'Best day ' + dStr(R.bestSolar.date)]);
    if (R.woRate != null) k.push([pct(R.woRate), 'Work Orders Completed', fmt(R.woDone.length) + ' of ' + fmt(D.work.length), R.woLate.length ? 'bad' : 'good']);
    var s = content('Executive Summary', 'The period at a glance.');
    k.forEach(function (x, i) { kpiBox(s, 0.69 + (i % 3) * 4.07, 1.55 + Math.floor(i / 3) * 1.72, 3.9, 1.55, x[0], x[1], x[2], x[3]); });
    s = content('Key Findings', R.findings.map(function (f) { return f.t.replace(/<[^>]+>/g, ''); }).join('\n'));
    s.addText(R.findings.map(function (f) { return { text: f.t.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&'), options: { bullet: { code: '25A0' }, breakLine: true } }; }),
      { x: 0.69, y: 1.5, w: 11.95, h: 5.25, fontFace: A, fontSize: 18, color: DARK, valign: 'top', paraSpaceAfter: 8 });

    // Reliability.
    chapterSlide('Reliability', 'SAIFI, SAIDI and CAIDI on unplanned outages, against target');
    s = content('Reliability Against Target', 'SAIDI ' + fmt(R.saidi, 1) + ' min, SAIFI ' + fmt(R.saifi, 3) + ', CAIDI ' + fmt(R.caidi) + ' min.');
    [['SAIDI', R.saidi, R.tSaidi, 1, ' min'], ['SAIFI', R.saifi, R.tSaifi, 3, ''], ['CAIDI', R.caidi, R.tCaidi, 0, ' min']].forEach(function (g, i) {
      var over = g[2] != null && g[1] > g[2];
      kpiBox(s, 0.69 + i * 4.07, 1.5, 3.9, 1.3, fmt(g[1], g[3]) + g[4], g[0], g[2] == null ? 'No target set' : 'Target ' + fmt(g[2], g[3]) + g[4] + ' · ' + (over ? pct((g[1] - g[2]) / g[2]) + ' over' : pct((g[2] - g[1]) / g[2]) + ' under'), g[2] == null ? '' : over ? 'bad' : 'good');
    });
    if (D.history.length) {
      var hc = D.history.map(function (h) { return h.label.replace(/ \d\d$/, ''); }).concat([R.sameMonth ? MON[R.from.getUTCMonth()] : 'Now']);
      [['SAIDI, Last 13 Months', D.history.map(function (h) { return h.saidi; }).concat([R.saidi]), R.tSaidi, TEAL, '0.0'],
       ['SAIFI, Last 13 Months', D.history.map(function (h) { return h.saifi; }).concat([R.saifi]), R.tSaifi, '502D6E', '0.000']].forEach(function (c, i) {
        var data = [{ name: c[0].split(',')[0], labels: hc, values: c[1].map(function (v) { return v || 0; }) }];
        if (c[2] != null) data.push({ name: 'Target', labels: hc, values: hc.map(function () { return c[2]; }) });
        s.addChart(P.ChartType.line, data, ext({ x: 0.69 + i * 6.1, y: 3.0, w: 5.9, h: 3.8, chartColors: [c[3], DARK], lineSize: 2, lineDataSymbolSize: 6,
          showTitle: true, title: c[0], titleFontFace: A, titleFontSize: 14, titleColor: DARK, showLegend: true, legendPos: 'b', valAxisLabelFormatCode: c[4] }));
      });
    }

    // Outages.
    chapterSlide('Outage Analysis', 'Where the interruptions came from, when they happened and how long they lasted');
    s = content('Causes and Regions', 'Leading cause: ' + (R.byCause[0] ? R.byCause[0].k : 'n/a') + '.');
    var causes = R.byCause.slice(0, 8).reverse(), regions = R.byRegion.slice().sort(function (a, b) { return a.ci - b.ci; });
    s.addChart(P.ChartType.bar, [{ name: 'Share of customer minutes', labels: causes.map(function (r) { return r.k; }), values: causes.map(function (r) { return Math.round(r.cmi / (R.cmi || 1) * 1000) / 10; }) }],
      ext({ x: 0.69, y: 1.45, w: 5.9, h: 5.35, barDir: 'bar', chartColors: [ORANGE], showValue: true, dataLabelFormatCode: '0.0"%"', dataLabelFontFace: A, dataLabelFontSize: 11, dataLabelColor: DARK,
        showTitle: true, title: 'Customer Minutes by Cause (%)', titleFontFace: A, titleFontSize: 14, titleColor: DARK, valAxisHidden: true, valGridLine: { style: 'none' } }));
    s.addChart(P.ChartType.bar, [{ name: 'Customers interrupted', labels: regions.map(function (r) { return r.k; }), values: regions.map(function (r) { return r.ci; }) }],
      ext({ x: 6.79, y: 1.45, w: 5.9, h: 5.35, barDir: 'bar', chartColors: [TEAL], showValue: true, dataLabelFormatCode: '#,##0', dataLabelFontFace: A, dataLabelFontSize: 11, dataLabelColor: DARK,
        showTitle: true, title: 'Customers Interrupted by Region', titleFontFace: A, titleFontSize: 14, titleColor: DARK, valAxisHidden: true, valGridLine: { style: 'none' } }));
    s = content('Outages by Day', 'The worst day was ' + (R.busiest ? dLong(R.busiest.d) : 'n/a') + '.');
    var days = R.days.map(function (d) { return String(d.d.getUTCDate()); });
    s.addChart([{ type: P.ChartType.bar, data: [{ name: 'Outages', labels: days, values: R.days.map(function (d) { return d.n; }) }], options: { chartColors: ['FF8E2C'], barGapWidthPct: 40 } },
                { type: P.ChartType.line, data: [{ name: 'Customers interrupted', labels: days, values: R.days.map(function (d) { return d.ci; }) }], options: { chartColors: [TEAL], lineSize: 2, lineDataSymbolSize: 5, secondaryValAxis: true, secondaryCatAxis: true } }],
      ext({ x: 0.69, y: 1.45, w: 11.95, h: 5.35, showLegend: true, legendPos: 'b', valAxes: [{ showValAxisTitle: true, valAxisTitle: 'Outages', valAxisTitleFontSize: 11 }, { showValAxisTitle: true, valAxisTitle: 'Customers interrupted', valAxisTitleFontSize: 11, valGridLine: { style: 'none' } }],
        catAxes: [{ catAxisTitle: 'Day' }, { catAxisHidden: true }] }));
    s = content('When and How Long', 'Median outage ' + fmt(R.medDur) + ' minutes.');
    s.addChart(P.ChartType.bar, [{ name: 'Outages', labels: R.hours.map(function (v, i) { return String(i); }), values: R.hours }],
      ext({ x: 0.69, y: 1.45, w: 5.9, h: 5.35, chartColors: [TEAL], barGapWidthPct: 30, showTitle: true, title: 'Time of Day (hour started)', titleFontFace: A, titleFontSize: 14, titleColor: DARK }));
    s.addChart(P.ChartType.bar, [{ name: 'Outages', labels: R.durBuckets.map(function (b) { return b.k; }), values: R.durBuckets.map(function (b) { return b.v; }) }],
      ext({ x: 6.79, y: 1.45, w: 5.9, h: 5.35, chartColors: [ORANGE], barGapWidthPct: 60, showValue: true, dataLabelFontFace: A, dataLabelFontSize: 11, showTitle: true, title: 'Restoration Time', titleFontFace: A, titleFontSize: 14, titleColor: DARK }));

    // Feeders.
    chapterSlide('Worst Performing Feeders', 'Ranked by customer minutes interrupted');
    s = content('Top 10 Feeders by Customer Minutes', R.byFeeder[0] ? R.byFeeder[0].k + ' had the most customer minutes.' : '');
    s.addTable([tableHead([['#'], ['Feeder'], ['Substation'], ['Region'], ['Outages', 'right'], ['Customers Int.', 'right'], ['Customer Min.', 'right'], ['Main Cause'], ['Loading', 'right']])].concat(
      R.byFeeder.slice(0, 10).map(function (r, i) {
        var fill = i % 2 ? { color: 'F7F7F7' } : { color: WHITE };
        return [String(i + 1), r.k, r.substation, r.region, String(r.n), fmt(r.ci), fmt(r.cmi), r.topCause, r.load == null ? 'n/a' : pct(r.load)].map(function (c, j) {
          return { text: c, options: { fill: j === 8 && r.load != null ? { color: r.load >= 0.9 ? 'F6C9A6' : r.load >= 0.8 ? 'FFE2C8' : 'CCDADE' } : fill, bold: j === 1 || j === 8, align: j >= 4 && j <= 6 || j === 8 ? 'right' : 'left' } };
        });
      })), { x: 0.69, y: 1.45, w: 11.95, fontFace: A, fontSize: 12, color: DARK, border: { type: 'solid', pt: 0.5, color: 'D9D9D9' }, rowH: 0.42, colW: [0.4, 0.95, 1.4, 2.0, 0.95, 1.35, 1.45, 2.15, 1.3] });

    // Load.
    if (D.load.length) {
      chapterSlide('System Load and Solar', 'Daily peak demand, distributed solar output and feeder loading');
      s = content('Daily Peak Load and Solar', 'Peak ' + fmt(R.peak.peak) + ' MW on ' + dLong(R.peak.date) + '.');
      [[fmt(R.peak.peak), 'Peak Load (MW)', dLong(R.peak.date)], [fmt(R.avgPeak), 'Average Daily Peak (MW)', D.load.length + ' days'],
       [fmt(R.solar), 'Solar Output (MWh)', 'Average ' + fmt(R.solar / D.load.length, 1) + ' MWh a day'], [String(R.overloaded.length), 'Feeders at 90%+ of Rating', 'Of ' + R.feederLoad.length + ' with a rating', R.overloaded.length ? 'bad' : 'good']]
        .forEach(function (x, i) { kpiBox(s, 0.69 + i * 3.04, 1.45, 2.88, 1.25, x[0], x[1], x[2], x[3]); });
      var ld = D.load.map(function (d) { return String(d.date.getUTCDate()); });
      s.addChart([{ type: P.ChartType.bar, data: [{ name: 'Solar output (MWh)', labels: ld, values: D.load.map(function (d) { return d.solar || 0; }) }], options: { chartColors: ['FF8E2C'], barGapWidthPct: 40 } },
                  { type: P.ChartType.line, data: [{ name: 'Peak load (MW)', labels: ld, values: D.load.map(function (d) { return d.peak; }) }], options: { chartColors: [TEAL], lineSize: 2, lineDataSymbolSize: 5, secondaryValAxis: true, secondaryCatAxis: true } }],
        ext({ x: 0.69, y: 2.85, w: 11.95, h: 4.0, showLegend: true, legendPos: 'b', valAxes: [{ showValAxisTitle: true, valAxisTitle: 'MWh', valAxisTitleFontSize: 11 }, { showValAxisTitle: true, valAxisTitle: 'MW', valAxisTitleFontSize: 11, valGridLine: { style: 'none' } }],
          catAxes: [{ catAxisTitle: 'Day' }, { catAxisHidden: true }] }));
      if (R.feederLoad.length) {
        s = content('Most Loaded Feeders', 'Feeders at or above 90% of their rating need attention first.');
        var fl = R.feederLoad.slice(0, 10).reverse();
        s.addChart(P.ChartType.bar, [{ name: 'Peak as % of rating', labels: fl.map(function (f) { return f.k + (f.sub ? ' · ' + f.sub : ''); }), values: fl.map(function (f) { return Math.round(f.v * 1000) / 10; }) }],
          ext({ x: 0.69, y: 1.45, w: 11.95, h: 5.35, barDir: 'bar', chartColors: ['D5640E'], showValue: true, dataLabelFormatCode: '0.0"%"', dataLabelFontFace: A, dataLabelFontSize: 11, valAxisMinVal: 0, valAxisMaxVal: 100, valAxisLabelFormatCode: '0"%"' }));
      }
    }

    // Work orders.
    if (D.work.length) {
      chapterSlide('Work Orders', 'Field work planned for the period and how much of it was finished');
      s = content('Work Order Completion', pct(R.woRate) + ' completed, ' + R.woLate.length + ' overdue.');
      [[fmt(D.work.length), 'Work Orders', fmt(R.woHours) + ' crew hours'], [pct(R.woRate), 'Completed', fmt(R.woDone.length) + ' done', R.woRate >= 0.85 ? 'good' : 'bad'],
       [fmt(D.work.length - R.woDone.length - R.woLate.length), 'Open, On Time', 'Scheduled or in progress'], [fmt(R.woLate.length), 'Overdue', 'Past their planned date', R.woLate.length ? 'bad' : 'good']]
        .forEach(function (x, i) { kpiBox(s, 0.69 + i * 3.04, 1.45, 2.88, 1.25, x[0], x[1], x[2], x[3]); });
      var wt = R.woByType.slice().reverse(), wl = wt.map(function (x) { return x.k; });
      s.addChart(P.ChartType.bar, [{ name: 'Completed', labels: wl, values: wt.map(function (x) { return x.done; }) }, { name: 'Open', labels: wl, values: wt.map(function (x) { return x.open; }) }, { name: 'Overdue', labels: wl, values: wt.map(function (x) { return x.late; }) }],
        ext({ x: 0.69, y: 2.85, w: 11.95, h: 4.0, barDir: 'bar', barGrouping: 'stacked', chartColors: [TEAL, 'FF8E2C', 'D5640E'], showLegend: true, legendPos: 'b', showValue: true, dataLabelColor: WHITE, dataLabelFontSize: 10, dataLabelFormatCode: '#,##0;;;' }));
      var lateRows = R.woLate.slice().sort(function (a, b) { return (a.planned || 0) - (b.planned || 0); }).slice(0, 10);
      if (lateRows.length) {
        s = content('Overdue Work Orders', 'Oldest planned date first.');
        s.addTable([tableHead([['Work Order'], ['Type'], ['Region'], ['Planned', 'right'], ['Days Late', 'right']])].concat(lateRows.map(function (w, i) {
          var fill = i % 2 ? { color: 'F7F7F7' } : { color: WHITE };
          return [w.id, w.type, w.region, dStr(w.planned), String(w.planned ? Math.max(0, Math.round((R.to - w.planned) / DAY)) : 'n/a')].map(function (c, j) {
            return { text: c, options: { fill: j === 4 ? { color: 'F6C9A6' } : fill, bold: j === 0 || j === 4, align: j >= 3 ? 'right' : 'left' } }; });
        })), { x: 0.69, y: 1.45, w: 11.95, fontFace: A, fontSize: 13, color: DARK, border: { type: 'solid', pt: 0.5, color: 'D9D9D9' }, rowH: 0.44, colW: [2.0, 3.6, 3.15, 1.6, 1.6] });
      }
    }

    var end = P.addSlide({ masterName: 'ORU_ORANGE' });
    end.addText('Thank You', { x: 1.9, y: 3.0, w: 9, h: 0.9, fontFace: A, fontSize: 44, bold: true, color: WHITE, margin: 0 });
    end.addText('Generated in the O&R Innovation Hub Lab from ' + (opts.fileName || 'the uploaded workbook') + ' · ' + todayStr, { x: 1.9, y: 4.0, w: 10, h: 0.5, fontFace: A, fontSize: 14, color: WHITE, margin: 0 });
    return P;
  }
  function pptxName(R) { return (R.title + ' - ' + R.period).replace(/[\\/:*?"<>|]/g, '') + '.pptx'; }

  /* ---- the sample workbook --------------------------------------------------- */
  /* Invented data for a month of distribution operations, deterministic so the
     sample is the same every time. */
  function makeSample(XLSX, year, month) {
    year = year || 2026; month = month == null ? 10 : month;   // November 2026
    var seed = 20261101; function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
    function pick(a) { return a[Math.floor(rnd() * a.length)]; }
    function wpick(a) { var t = sum(a, function (x) { return x[1]; }), r = rnd() * t; for (var i = 0; i < a.length; i++) { r -= a[i][1]; if (r <= 0) return a[i][0]; } return a[0][0]; }
    var serial = function (y, m, d) { return Date.UTC(y, m, d) / DAY + 25569; };
    var days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

    var SUBS = [
      ['Orange County, NY', ['Middletown', 'Monroe', 'Harriman', 'Port Jervis']],
      ['Rockland County, NY', ['Nanuet', 'Spring Valley', 'New City', 'Stony Point']],
      ['Sullivan County, NY', ['Monticello', 'Liberty']],
      ['Bergen County, NJ', ['Mahwah', 'Ramsey']],
      ['Passaic County, NJ', ['Ringwood', 'West Milford']],
      ['Sussex County, NJ', ['Franklin', 'Vernon']]
    ];
    var feeders = [];
    SUBS.forEach(function (r) { r[1].forEach(function (s) {
      var nF = 1 + Math.floor(rnd() * 2) + (r[0].indexOf('Rockland') === 0 || r[0].indexOf('Orange') === 0 ? 1 : 0);
      for (var i = 0; i < nF; i++) {
        var cap = [10, 12, 14, 16][Math.floor(rnd() * 4)], served = Math.round((4200 + rnd() * 9000) / 10) * 10;
        var ld = 0.52 + rnd() * 0.36; if (rnd() < 0.12) ld = 0.9 + rnd() * 0.08;
        feeders.push([s.slice(0, 3).toUpperCase() + '-' + (11 + i * 3 + Math.floor(rnd() * 2)), s, r[0], served, Math.round(cap * ld * 10) / 10, cap]);
      }
    }); });
    var served = sum(feeders, function (f) { return f[3]; });

    var CAUSES = [['Tree Contact', 30], ['Equipment Failure', 22], ['Weather (Wind/Ice)', 14], ['Animal Contact', 12], ['Underground Cable Fault', 8], ['Vehicle Accident', 5], ['Lightning', 3], ['Unknown', 6]];
    var outages = [['Outage ID', 'Date', 'Start Time', 'Region', 'Substation', 'Feeder', 'Cause', 'Type', 'Customers Affected', 'Duration (min)']];
    var oid = 4100, storm = 18;
    for (var d = 1; d <= days; d++) {
      var nOut = d === storm ? 19 : d === storm + 1 ? 9 : Math.floor(rnd() * 6) + 1;
      for (var k = 0; k < nOut; k++) {
        var f = pick(feeders), stormy = d === storm || d === storm + 1;
        var cause = stormy && rnd() < 0.7 ? pick(['Weather (Wind/Ice)', 'Tree Contact', 'Tree Contact']) : wpick(CAUSES);
        var big = rnd() < 0.1 || (stormy && rnd() < 0.4);
        var cust = Math.round(big ? 150 + rnd() * 900 : 5 + rnd() * 150);
        var dur = Math.round(stormy ? 110 + rnd() * 300 : cause === 'Underground Cable Fault' ? 150 + rnd() * 200 : 30 + rnd() * 150);
        var hour = stormy ? 4 + Math.floor(rnd() * 14) : wpick([[6, 2], [8, 3], [10, 3], [13, 4], [15, 5], [17, 5], [19, 3], [22, 2], [2, 1]]) + Math.floor(rnd() * 2);
        outages.push(['OUT-' + (oid++), serial(year, month, d), (hour < 10 ? '0' : '') + hour + ':' + String(Math.floor(rnd() * 60)).padStart(2, '0'), f[2], f[1], f[0], cause, 'Unplanned', Math.min(cust, f[3]), dur]);
      }
      if (rnd() < 0.25) { var pf = pick(feeders); outages.push(['OUT-' + (oid++), serial(year, month, d), '09:' + String(Math.floor(rnd() * 60)).padStart(2, '0'), pf[2], pf[1], pf[0], 'Planned Maintenance', 'Planned', Math.round(20 + rnd() * 160), Math.round(60 + rnd() * 180)]); }
    }

    var load = [['Date', 'Peak Load (MW)', 'Minimum Load (MW)', 'Solar Output (MWh)', 'Avg Temp (F)']];
    for (var d2 = 1; d2 <= days; d2++) {
      var temp = Math.round(52 - d2 * 0.45 + (rnd() - 0.5) * 12), dow = new Date(Date.UTC(year, month, d2)).getUTCDay();
      var pk = Math.round(820 + (55 - temp) * 6.5 + (dow === 0 || dow === 6 ? -60 : 0) + rnd() * 50);
      var cloudy = d2 === storm || rnd() < 0.3;
      load.push([serial(year, month, d2), pk, Math.round(pk * (0.52 + rnd() * 0.06)), Math.round((cloudy ? 80 + rnd() * 120 : 260 + rnd() * 160) * (1 - d2 / 120)), temp]);
    }

    var WT = [['Preventive Maintenance', 26], ['Corrective Repair', 18], ['Vegetation Management', 16], ['Equipment Inspection', 20], ['New Service Connection', 14], ['Pole Replacement', 6]];
    var work = [['WO ID', 'Type', 'Region', 'Planned Date', 'Completed Date', 'Status', 'Crew Hours']];
    for (var w = 0; w < 96; w++) {
      var pd = 1 + Math.floor(rnd() * days), r2 = rnd(), type = wpick(WT), reg = pick(SUBS)[0], status, cd = '';
      if (r2 < 0.78 || pd < 8 && r2 < 0.9) { status = 'Completed'; cd = serial(year, month, Math.min(days, pd + Math.floor(rnd() * 4))); }
      else if (pd >= days - 4) status = rnd() < 0.5 ? 'Scheduled' : 'In Progress';
      else status = 'Overdue';
      work.push(['WO-' + (26110 + w * 7), type, reg, serial(year, month, pd), cd, status, Math.round((2 + rnd() * 14) * 2) / 2]);
    }

    var targets = [['Metric', 'Target'], ['SAIFI', 0.075], ['SAIDI', 9.5], ['CAIDI', 125], ['Customers Served', served]];
    var history = [['Month', 'SAIFI', 'SAIDI', 'CAIDI', 'Outages']];
    for (var h = 12; h >= 1; h--) {
      var m = month - h, y = year; while (m < 0) { m += 12; y--; }
      var summer = m >= 5 && m <= 8, saifi = Math.round((0.05 + rnd() * 0.035 + (summer ? 0.025 : 0)) * 1000) / 1000;
      var caidi = Math.round(105 + rnd() * 40 + (summer ? 12 : 0));
      history.push([serial(y, m, 1), saifi, Math.round(saifi * caidi * 10) / 10, caidi, Math.round(95 + rnd() * 60 + (summer ? 40 : 0))]);
    }
    var info = [['Field', 'Value'], ['Title', 'Distribution Operations Report'], ['Utility', 'Orange & Rockland Utilities'],
      ['Period', MONTHS[month] + ' ' + year], ['Prepared By', 'Distribution Operations'],
      ['Note', 'Sample data invented for the Lab. Not real operating figures.']];

    var wb = XLSX.utils.book_new();
    function add(name, aoa, dateCols, widths) {
      var ws = XLSX.utils.aoa_to_sheet(aoa);
      (dateCols || []).forEach(function (c) { for (var r = 1; r < aoa.length; r++) { var a = XLSX.utils.encode_cell({ r: r, c: c }); if (ws[a] && ws[a].t === 'n') ws[a].z = 'yyyy-mm-dd'; } });
      ws['!cols'] = (widths || aoa[0].map(function (hd) { return Math.max(12, String(hd).length + 2); })).map(function (w2) { return { wch: w2 }; });
      XLSX.utils.book_append_sheet(wb, ws, name);
    }
    add('Report Info', info, [], [16, 60]);
    add('Outages', outages, [1], [11, 12, 10, 20, 15, 10, 26, 11, 19, 15]);
    add('Feeders', [['Feeder', 'Substation', 'Region', 'Customers Served', 'Peak Load (MW)', 'Rated Capacity (MW)']].concat(feeders), [], [10, 15, 20, 17, 15, 20]);
    add('Daily Load', load, [0]);
    add('Work Orders', work, [3, 4], [11, 26, 20, 13, 15, 12, 12]);
    add('Targets', targets, [], [18, 12]);
    add('Monthly History', history, [0], [12, 9, 9, 9, 9]);
    return wb;
  }

  var api = { parseWorkbook: parseWorkbook, analyse: analyse, renderReport: renderReport, renderSlides: renderSlides, makeSample: makeSample, CSS: CSS, DOC_CSS: DOC_CSS, ensureStyles: ensureStyles, buildPptx: buildPptx, pptxName: pptxName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LabReport = api;
})(this);
