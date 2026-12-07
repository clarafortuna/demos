/* Unified CSR Portal demo app. All state lives in the DB object in memory.
   Views: Leave Request (leave.js), Individual, Team (supervisor only). */

let DB = buildDemoData();
const S = {
  user: 'sup1',            // 'sup1' or a CSR id
  tab: 'leave',            // every role lands on Leave Request, like the live portal
  indCsrId: null,
  period: 12,              // months shown
  cameFromTeam: false,
  teamRevTab: 'pending',
  intxType: 'All',
  form: null
};
const charts = {};

/* ---------- Small helpers ---------- */
const $ = id => document.getElementById(id);
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
const isSup = () => S.user === DB.supervisor.id;
const csr = id => DB.csrs.find(c=>c.id===id);
const teamSorted = () => DB.csrs.slice().sort((a,b)=>a.name.localeCompare(b.name));
const MONTHS_SHORT=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function fmtYM(ym){ return MONTHS_SHORT[(ym%100)-1]+' '+Math.floor(ym/100); }
function fmtDate(s){ if(!s) return ''; const d=fromISO(s); return MONTHS_SHORT[d.getMonth()]+' '+d.getDate()+', '+d.getFullYear(); }
function fmtDateShort(s){ const d=fromISO(s); return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()]+' '+MONTHS_SHORT[d.getMonth()]+' '+d.getDate(); }
function fmtRange(r){ return r.start===r.end ? fmtDate(r.start) : fmtDate(r.start)+' to '+fmtDate(r.end); }
function fmtVal(i,v){
  if(v==null) return 'N/A';
  const m=METRICS[i];
  if(m.unit==='%') return v.toFixed(1)+'%';
  if(m.key==='CPH') return v.toFixed(2);
  return String(Math.round(v));
}
function fmtDays(n){ return (Math.round(n*10)/10).toString(); }
function avg(a){ const v=a.filter(x=>x!=null); return v.length? v.reduce((s,x)=>s+x,0)/v.length : null; }
function periodMonths(){ return DB.months.slice(-S.period); }
function periodStartISO(){ const ym=periodMonths()[0]; return Math.floor(ym/100)+'-'+pad2(ym%100)+'-01'; }

function toast(msg,kind){
  const el=document.createElement('div');
  el.className='toast '+(kind||'');
  el.textContent=msg;
  $('toasts').appendChild(el);
  setTimeout(()=>{ el.style.transition='opacity .3s'; el.style.opacity='0'; setTimeout(()=>el.remove(),300); },3600);
}
function openModal(html,size){ const b=$('modalBox'); b.className='modal'+(size?' '+size:''); b.innerHTML=html; $('modal').classList.add('open'); }
function closeModal(){ $('modal').classList.remove('open'); $('modalBox').innerHTML=''; }
$('modal').addEventListener('click',e=>{ if(e.target.id==='modal') closeModal(); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape') closeModal(); });

function legendHTML(){
  const items=[[1,'var(--ovr-1)'],[2,'var(--ovr-2)'],[3,'var(--ovr-3)'],[4,'var(--ovr-4)'],[5,'var(--ovr-5)']];
  return '<div class="legend-bar"><span class="legend-title">Rating Legend</span>'+items.map(([b,c])=>
    '<div class="legend-item"><div class="legend-swatch" style="background:'+(b===3?'#fff;border:1px solid var(--ovr-3-border)':c)+'"></div><span style="color:'+c+'">'+OVERALL_BANDS[b]+'</span></div>').join('')+'</div>';
}
function ratingPill(band,small){ return band? '<span class="val-cell ov'+band+'" style="font-size:'+(small?11:12)+'px;min-width:120px">'+OVERALL_BANDS[band]+'</span>' : '<span class="muted">N/A</span>'; }
function effectiveBand(t){ return (t.review && t.review.override) || t.band; }
function destroyCharts(){ Object.keys(charts).forEach(k=>{ try{ charts[k].destroy(); }catch(_){} delete charts[k]; }); }

/* ---------- Data selectors ---------- */
function tracksFor(csrId){
  const ms=new Set(periodMonths());
  let rows=DB.tracks.filter(t=>t.csrId===csrId && ms.has(t.ym));
  if(!isSup()) rows=rows.filter(t=>t.review.signed);   // CSRs only see signed tracks
  return rows.sort((a,b)=>a.ym-b.ym);
}
function teamTracks(){ const ms=new Set(periodMonths()); return DB.tracks.filter(t=>ms.has(t.ym)); }
function intxFor(csrId){ const s=periodStartISO(); return DB.interactions.filter(i=>(!csrId||i.csrId===csrId)&&i.date>=s).sort((a,b)=>b.date.localeCompare(a.date)); }
function aggregate(rows){
  const metricAvg=METRICS.map((_,i)=>avg(rows.map(r=>r.values[i])));
  const overall=avg(rows.map(r=>r.overall));
  return {metricAvg, overall, band:overallBand(overall)};
}
function kpiCardsHTML(rows,firstLabel,firstSub){
  const a=aggregate(rows);
  let h='<div class="cards"><div class="card '+(a.band?'s'+a.band:'overall')+'"><div class="label">'+firstLabel+'</div><div class="value">'+(a.overall!=null?a.overall.toFixed(2):'N/A')+'</div><div class="sub">'+(a.band?OVERALL_BANDS[a.band]+' · ':'')+firstSub+'</div></div>';
  METRICS.forEach((m,i)=>{
    const v=a.metricAvg[i], b=metricScore(i,v);
    h+='<div class="card '+(b?'m'+b:'')+'"><div class="label">Avg '+m.key+'</div><div class="value">'+fmtVal(i,v)+'</div><div class="sub">'+m.card+'</div></div>';
  });
  return h+'</div>';
}

/* ---------- Shell ---------- */
function renderRoleSelect(){
  const sel=$('roleSelect');
  sel.innerHTML='<optgroup label="Supervisor"><option value="'+DB.supervisor.id+'">'+esc(DB.supervisor.name)+' (supervisor)</option></optgroup>'+
    '<optgroup label="CSR">'+teamSorted().map(c=>'<option value="'+c.id+'">'+esc(c.name)+' (CSR)</option>').join('')+'</optgroup>';
  sel.value=S.user;
}
$('roleSelect').addEventListener('change',e=>{
  S.user=e.target.value; S.cameFromTeam=false; S.form=null; S.intxType='All';
  S.indCsrId = isSup()? null : S.user;
  if(S.tab==='team'&&!isSup()) S.tab='individual';
  lvReset();
  render();
  toast('Now viewing as '+(isSup()?DB.supervisor.name+' (supervisor)':csr(S.user).name+' (CSR)'));
});
$('resetBtn').addEventListener('click',()=>{
  DB=buildDemoData(); S.form=null; S.cameFromTeam=false; lvReset();
  if(!isSup()) S.indCsrId=S.user; else S.indCsrId=null;
  render(); toast('Demo data reset','success');
});

function render(){
  destroyCharts();
  const me=isSup()? DB.supervisor : csr(S.user);
  $('headerUser').innerHTML=esc(me.name)+'<small>'+(isSup()?'Supervisor · '+esc(DB.supervisor.section):esc(me.function)+' · '+esc(me.section))+'</small>';
  const tabs=[['leave','Leave Request'],['individual','Individual']];
  if(isSup()) tabs.push(['team','Team']);
  $('tabs').innerHTML=tabs.map(([k,l])=>'<div class="tab'+(S.tab===k?' active':'')+'" data-tab="'+k+'">'+l+'</div>').join('');
  $('tabs').querySelectorAll('.tab').forEach(t=>t.addEventListener('click',()=>{ S.tab=t.dataset.tab; if(S.tab!=='individual') S.cameFromTeam=false; render(); window.scrollTo(0,0); }));
  if(S.tab==='team') renderTeam();
  else if(S.tab==='leave') renderLeave();
  else renderIndividual();
}

function periodSelectHTML(id){
  return '<div class="filter-group"><label>Period</label><select id="'+id+'">'+
    [3,6,12].map(n=>'<option value="'+n+'"'+(S.period===n?' selected':'')+'>Last '+n+' months</option>').join('')+'</select></div>';
}
function bindPeriod(id){ $(id).addEventListener('change',e=>{ S.period=Number(e.target.value); render(); }); }

/* ---------- Individual tab ---------- */
function renderIndividual(){
  if(!isSup()) S.indCsrId=S.user;
  const opts=teamSorted().map(c=>'<option value="'+c.id+'"'+(S.indCsrId===c.id?' selected':'')+'>'+esc(c.name)+'</option>').join('');
  let h='<div class="filters">'+
    '<div class="filter-group"><label>Section</label><select disabled><option>'+esc(DB.supervisor.section)+'</option></select></div>'+
    '<div class="filter-group"><label>CSR</label><select id="fEmp" style="min-width:260px"'+(isSup()?'':' disabled')+'>'+(isSup()?'<option value="">Select CSR...</option>':'')+opts+'</select></div>'+
    periodSelectHTML('fPeriodI')+'</div><div class="content tab-fade-in" id="indContent">';
  if(!S.indCsrId){
    h+='<div style="text-align:center;padding:60px;color:var(--text-muted)"><div style="font-family:var(--font-display);font-size:15px;font-weight:600">Select a CSR to view their performance</div><div style="font-size:13px;margin-top:6px">Use the CSR filter above, or open Team and click a name</div></div></div>';
    $('view').innerHTML=h; bindIndividualFilters(); return;
  }
  const c=csr(S.indCsrId);
  const rows=tracksFor(c.id);
  if(S.cameFromTeam) h+='<button class="back-btn" id="backTeam">&larr; Back to Team</button>';
  h+='<h2 class="ind-page-title">Performance Tracks and Interactions: '+esc(c.name)+'</h2>';
  h+=legendHTML();
  if(rows.length) h+=kpiCardsHTML(rows,'Avg Overall Score',rows.length+' months');
  h+='<div class="grid-section"><div class="section-header"><h3>Monthly Performance Tracks</h3></div>';
  if(!rows.length){
    h+='<div class="info-box neutral" style="margin:0">No performance track has been reviewed for this period'+(isSup()?'':'. Your supervisor will sign it soon')+'.</div>';
  } else {
    h+='<div class="table-scroll"><table class="pending-table"><thead><tr><th>Month</th>'+METRICS.map(m=>'<th>'+m.header+'</th>').join('')+'<th>Overall Score</th><th>Overall Rating</th><th>Override Rating</th><th>Reviewed Date</th><th>Status</th><th>Action</th></tr></thead><tbody>';
    rows.slice().reverse().forEach(t=>{
      const rv=t.review;
      h+='<tr><td style="font-weight:600" class="nowrap">'+fmtYM(t.ym)+'</td>';
      t.values.forEach((v,i)=>{ h+='<td><span class="val-cell vc'+t.scores[i]+'">'+fmtVal(i,v)+'</span></td>'; });
      h+='<td style="font-weight:700">'+t.overall.toFixed(2)+'</td>';
      h+= rv.exception? '<td><span class="val-cell" style="font-size:11px;min-width:120px;background:var(--bg);color:var(--text-muted);border:1px solid var(--border)">Exception · '+esc(EXCEPTIONS[rv.exception])+'</span></td>' : '<td>'+ratingPill(t.band)+'</td>';
      h+='<td>'+(rv.override?ratingPill(rv.override):'<span class="muted">—</span>')+'</td>';
      h+='<td class="nowrap">'+(rv.date?fmtDate(rv.date):'<span class="muted">—</span>')+'</td>';
      h+='<td><span class="status-pill '+(rv.signed?'signed':'pending')+'">'+(rv.signed?'Signed':'Pending Review')+'</span></td>';
      h+='<td><button class="review-btn'+(rv.signed?' done':'')+'" data-review="'+t.id+'">'+(rv.signed||!isSup()?'View':'Review')+'</button></td></tr>';
    });
    h+='</tbody></table></div>';
  }
  h+='</div>';
  h+='<div class="grid-section"><div class="section-header"><h3>Employee Interactions</h3></div><div id="intxHost"></div></div>';
  h+='</div>';
  $('view').innerHTML=h;
  bindIndividualFilters();
  if($('backTeam')) $('backTeam').addEventListener('click',()=>{ S.tab='team'; S.cameFromTeam=false; render(); });
  document.querySelectorAll('[data-review]').forEach(b=>b.addEventListener('click',()=>openReview(b.dataset.review)));
  renderIntxPanel($('intxHost'),c.id);
}
function bindIndividualFilters(){
  $('fEmp').addEventListener('change',e=>{ S.indCsrId=e.target.value||null; S.cameFromTeam=false; S.intxType='All'; render(); });
  bindPeriod('fPeriodI');
}

const INTX_COLORS={'Late Slip':'#DC2626','Coaching':'#1D4ED8','Feedback':'#7C3AED','Compliment':'#047857','Customer Compass':'#B45309'};
function renderIntxPanel(host,csrId){
  const all=intxFor(csrId);
  const types=['All',...Object.keys(INTX_COLORS)];
  const count=t=>t==='All'?all.length:all.filter(i=>i.type===t).length;
  const list=S.intxType==='All'?all:all.filter(i=>i.type===S.intxType);
  let h='<div class="type-pills">'+types.map(t=>'<button class="type-pill'+(S.intxType===t?' active':'')+'" data-t="'+t+'">'+t+' '+count(t)+'</button>').join('')+'</div>';
  if(!list.length){ h+='<div class="info-box neutral" style="margin:0">No interactions in this period.</div>'; }
  else {
    h+='<div class="intx-list">'+list.map(i=>
      '<div class="intx-card"><div class="intx-card-row">'+
        '<span class="type-chip" style="background:'+INTX_COLORS[i.type]+'">'+i.type+'</span>'+
        '<span class="intx-field"><b>Date</b><span>'+fmtDate(i.date)+'</span></span>'+
        '<span class="intx-field"><b>From</b><span>'+esc(i.by)+'</span></span>'+
        (i.status?'<span class="status-pill '+(i.status==='Awaiting response'?'pending':'signed')+'">'+i.status+'</span>':'')+
      '</div><div class="intx-notes">'+esc(i.notes)+'</div></div>').join('')+'</div>';
  }
  host.innerHTML=h;
  host.querySelectorAll('[data-t]').forEach(b=>b.addEventListener('click',()=>{ S.intxType=b.dataset.t; renderIntxPanel(host,csrId); }));
}

/* ---------- Review modal ---------- */
function openReview(trackId){
  const t=DB.tracks.find(x=>x.id===trackId), c=csr(t.csrId), rv=t.review;
  const editable=isSup() && !rv.signed;
  let h='<div class="modal-header"><h2>Performance Review · '+esc(c.name)+' · '+fmtYM(t.ym)+'</h2><button class="modal-close" data-close>&times;</button></div><div class="modal-body">';
  h+='<div class="review-summary"><span><b>Overall Score</b> '+t.overall.toFixed(2)+'</span>'+ratingPill(t.band)+
     '<span class="status-pill '+(rv.signed?'signed':'pending')+'">'+(rv.signed?'Signed '+fmtDate(rv.date)+' by '+esc(rv.by):'Pending Review')+'</span></div>';
  h+='<div class="metric-grid">'+METRICS.map((m,i)=>'<div class="metric-tile"><div class="t">'+m.header+'</div><span class="val-cell vc'+t.scores[i]+'">'+fmtVal(i,t.values[i])+'</span><div class="muted" style="font-size:10.5px;margin-top:5px">'+METRIC_BANDS[t.scores[i]]+'</div></div>').join('')+'</div>';
  const dis=editable?'':' disabled';
  h+='<div class="form-row"><div class="field"><label for="rvOverride">Override Rating</label><select id="rvOverride"'+dis+'><option value="">No override</option>'+
     [1,2,3,4,5].map(b=>'<option value="'+b+'"'+(rv.override===b?' selected':'')+'>'+OVERALL_BANDS[b]+'</option>').join('')+'</select></div>'+
     '<div class="field"><label for="rvException">Exception</label><select id="rvException"'+dis+'>'+EXCEPTIONS.map((e,i)=>'<option value="'+i+'"'+(rv.exception===i?' selected':'')+'>'+e+'</option>').join('')+'</select></div></div>';
  h+='<div class="field"><label for="rvComments">Supervisor Comments</label><textarea id="rvComments"'+dis+' placeholder="Summary of the conversation with the CSR">'+esc(rv.comments)+'</textarea></div>';
  h+='</div><div class="modal-footer">'+(editable?'<button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-primary" id="rvSign">Sign review</button>':'<button class="btn btn-primary" data-close>Close</button>')+'</div>';
  openModal(h);
  document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',closeModal));
  if(editable) $('rvSign').addEventListener('click',()=>{
    rv.override=$('rvOverride').value?Number($('rvOverride').value):null;
    rv.exception=Number($('rvException').value);
    rv.comments=$('rvComments').value.trim();
    rv.signed=true; rv.date=todayISO(); rv.by=DB.supervisor.name;
    closeModal(); render(); toast('Review signed for '+c.name+' · '+fmtYM(t.ym)+'. '+c.name.split(' ')[0]+' can now see it.','success');
  });
}

/* ---------- My Team tab ---------- */
function renderTeam(){
  const rows=teamTracks();
  const sup=DB.supervisor;
  let h='<div class="filters">'+
    '<div class="filter-group"><label>Section</label><select disabled><option>'+esc(sup.section)+'</option></select></div>'+
    '<div class="filter-group"><label>Supervisor</label><select disabled style="min-width:240px"><option>'+esc(sup.name)+'</option></select></div>'+
    periodSelectHTML('fPeriodT')+'</div><div class="content tab-fade-in">';
  h+='<h2 class="ind-page-title">Performance Tracks and Interactions: '+esc(sup.name)+'</h2>';
  h+='<details class="roster-section" open><summary>CSR Profiles <span class="roster-count">'+DB.csrs.length+'</span></summary><div class="roster-buttons">'+
     teamSorted().map(c=>'<button class="roster-btn" data-open="'+c.id+'">'+esc(c.name)+'</button>').join('')+'</div></details>';
  h+=legendHTML();
  h+='<details class="section-group" open><summary><span>Average Performance Stats</span></summary>'+kpiCardsHTML(rows,'Team Avg Overall Score',DB.csrs.length+' CSRs · 1 section')+'</details>';

  const pending=rows.filter(t=>!t.review.signed).sort((a,b)=>a.ym-b.ym||csr(a.csrId).name.localeCompare(csr(b.csrId).name));
  const done=rows.filter(t=>t.review.signed).sort((a,b)=>(b.review.date||'').localeCompare(a.review.date||'')||b.ym-a.ym);
  const list=S.teamRevTab==='pending'?pending:done;
  h+='<details class="section-group" open><summary><span>Team Snapshot · Reviews and Interaction Insights</span></summary><div class="team-split">';
  h+='<div class="grid-section"><div class="section-header"><div class="subtabs"><h3 style="margin-right:6px">Reviews</h3>'+
     '<button class="subtab'+(S.teamRevTab==='pending'?' active':'')+'" data-rev="pending">Pending <span class="n">('+pending.length+')</span></button>'+
     '<button class="subtab'+(S.teamRevTab==='completed'?' active':'')+'" data-rev="completed">Completed <span class="n">('+done.length+')</span></button></div></div>';
  h+='<div class="table-scroll tall"><table class="pending-table"><thead><tr><th>CSR</th><th>Month</th><th>Status</th><th>Overall Score</th><th>Overall Rating</th><th>Action</th></tr></thead><tbody>';
  if(!list.length) h+='<tr class="empty-row"><td colspan="6">'+(S.teamRevTab==='pending'?'All caught up. No reviews pending.':'No completed reviews in this period.')+'</td></tr>';
  list.forEach(t=>{
    h+='<tr><td><span class="csr-link" data-open="'+t.csrId+'">'+esc(csr(t.csrId).name)+'</span></td><td class="nowrap">'+fmtYM(t.ym)+'</td>'+
       '<td><span class="status-pill '+(t.review.signed?'signed':'pending')+'">'+(t.review.signed?'Signed':'Pending Review')+'</span></td>'+
       '<td style="font-weight:700">'+t.overall.toFixed(2)+'</td><td>'+ratingPill(effectiveBand(t),true)+'</td>'+
       '<td><button class="review-btn'+(t.review.signed?' done':'')+'" data-review="'+t.id+'">'+(t.review.signed?'View':'Review')+'</button></td></tr>';
  });
  h+='</tbody></table></div></div>';

  // Interaction insights
  const ix=intxFor(null);
  const types=Object.keys(INTX_COLORS);
  h+='<div class="grid-section"><div class="section-header"><h3>Interaction Insights · Last '+S.period+' months</h3></div>';
  h+='<div class="insight-grid">'+types.map(t=>'<div class="insight-tile" style="border-left:4px solid '+INTX_COLORS[t]+'"><div class="n">'+ix.filter(i=>i.type===t).length+'</div><div class="l">'+t+'</div></div>').join('')+'</div>';
  h+='<div class="table-scroll tall" style="max-height:260px"><table class="pending-table"><thead><tr><th style="text-align:left">CSR</th>'+types.map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>';
  teamSorted().forEach(c=>{
    h+='<tr><td style="text-align:left"><span class="csr-link" data-open="'+c.id+'">'+esc(c.name)+'</span></td>'+types.map(t=>{ const n=ix.filter(i=>i.csrId===c.id&&i.type===t).length; return '<td'+(n?' style="font-weight:700"':' class="muted"')+'>'+n+'</td>'; }).join('')+'</tr>';
  });
  h+='</tbody></table></div></div></div></details>';

  // Charts
  h+='<details class="section-group" open><summary><span>Team Trends</span></summary><div class="charts charts-three">'+
     '<div class="chart-box"><h3>Team Overall Score Trend</h3><div class="chart-wrap"><canvas id="cTrend"></canvas></div></div>'+
     '<div class="chart-box"><h3>Performance Band Distribution</h3><div class="chart-wrap"><canvas id="cBands"></canvas></div></div>'+
     '<div class="chart-box"><h3>CSR Leaderboard (Team)</h3><div id="leaderboard"></div></div></div></details>';

  // Heatmap
  h+='<details class="section-group" open><summary><span>Team Metric Heatmap · average per CSR</span></summary><div class="grid-section"><div class="table-scroll"><table class="pending-table heatmap"><thead><tr><th>CSR</th>'+
     METRICS.map(m=>'<th>'+m.header+'</th>').join('')+'<th>Overall</th></tr></thead><tbody>';
  teamSorted().forEach(c=>{
    const a=aggregate(rows.filter(t=>t.csrId===c.id));
    h+='<tr><td><span class="csr-link" data-open="'+c.id+'">'+esc(c.name)+'</span></td>'+
       a.metricAvg.map((v,i)=>'<td class="hm-'+(metricScore(i,v)||3)+'">'+fmtVal(i,v)+'</td>').join('')+
       '<td>'+(a.overall!=null?'<span class="val-cell ov'+a.band+'">'+a.overall.toFixed(2)+'</span>':'N/A')+'</td></tr>';
  });
  h+='</tbody></table></div></div></details></div>';

  $('view').innerHTML=h;
  bindPeriod('fPeriodT');
  document.querySelectorAll('[data-open]').forEach(b=>b.addEventListener('click',()=>openIndividualForCSR(b.dataset.open)));
  document.querySelectorAll('[data-review]').forEach(b=>b.addEventListener('click',()=>openReview(b.dataset.review)));
  document.querySelectorAll('[data-rev]').forEach(b=>b.addEventListener('click',()=>{ S.teamRevTab=b.dataset.rev; render(); }));
  drawTeamCharts(rows);
}
function openIndividualForCSR(id){ S.indCsrId=id; S.tab='individual'; S.cameFromTeam=true; S.intxType='All'; render(); window.scrollTo(0,0); }

function drawTeamCharts(rows){
  const months=periodMonths();
  const leader=teamSorted().map(c=>({c,a:aggregate(rows.filter(t=>t.csrId===c.id))})).sort((x,y)=>(y.a.overall||0)-(x.a.overall||0));
  $('leaderboard').innerHTML=leader.map((x,i)=>{
    const pct=x.a.overall?Math.max(4,(x.a.overall-1)/3*100):0;
    const col=['','var(--ovr-1)','var(--ovr-2)','#94A3B8','var(--ovr-4)','var(--ovr-5)'][x.a.band||0];
    return '<div class="lb-row"><span class="lb-rank">'+(i+1)+'</span><span class="lb-name csr-link" data-lb="'+x.c.id+'">'+esc(x.c.name)+'</span><span class="lb-bar"><i style="width:'+pct+'%;background:'+col+'"></i></span><span class="lb-score">'+(x.a.overall?x.a.overall.toFixed(2):'N/A')+'</span></div>';
  }).join('');
  document.querySelectorAll('[data-lb]').forEach(b=>b.addEventListener('click',()=>openIndividualForCSR(b.dataset.lb)));
  if(typeof Chart==='undefined'){
    ['cTrend','cBands'].forEach(id=>{ $(id).parentNode.innerHTML='<div class="info-box neutral">Charts need an internet connection (Chart.js loads from a CDN).</div>'; });
    return;
  }
  Chart.defaults.font.family="'DM Sans',sans-serif"; Chart.defaults.font.size=11; Chart.defaults.animation=false;
  charts.trend=new Chart($('cTrend'),{type:'line',data:{labels:months.map(fmtYM),datasets:[{
    label:'Team avg overall',data:months.map(ym=>{ const v=avg(rows.filter(t=>t.ym===ym).map(t=>t.overall)); return v!=null?Number(v.toFixed(2)):null; }),
    borderColor:'#1F6FBA',backgroundColor:'rgba(31,111,186,.12)',fill:true,tension:.35,pointRadius:3}]},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{min:1,max:4,ticks:{stepSize:.5}},x:{grid:{display:false}}}}});
  const counts=[1,2,3,4,5].map(b=>rows.filter(t=>effectiveBand(t)===b).length);
  charts.bands=new Chart($('cBands'),{type:'bar',data:{labels:OVERALL_BANDS.slice(1),datasets:[{data:counts,
    backgroundColor:['#991B1B','#C2410C','#CBD5E1','#1E40AF','#047857'],borderRadius:4}]},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>c.raw+' CSR-months'}}},scales:{y:{beginAtZero:true,ticks:{precision:0}},x:{grid:{display:false}}}}});
}

/* ---------- Boot ---------- */
$('leaveBtn').addEventListener('click',()=>{ S.tab='leave'; S.cameFromTeam=false; render(); window.scrollTo(0,0); });
renderRoleSelect();
render();
