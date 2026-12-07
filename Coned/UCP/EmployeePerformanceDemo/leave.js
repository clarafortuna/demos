/* Leave Request tab for the demo.
   Renders the same markup and class names as the portal's VacationShell, styled
   by the portal's own vacation.css (copied unchanged). Data is the in-memory
   DB.leaveDays list: one record per day, like the portal's LeaveRequestDetail rows.
   Nothing is saved and no e-mail is sent. */

const LV = {};
function lvReset(){
  LV.csr = { tab:'requests', showAll:false, cal:null, form:null, msg:null, cancelId:null };
  LV.sup = { top:'employees', pane:'scheduled', search:'', fn:'ALL', type:'ALL', pick:null, showAll:false,
             sel:new Set(), msg:null, cancelId:null, form:null, formMsg:null,
             ov:{ from:null, type:'ALL', fn:'Day CSR' },
             q:{ search:'', status:'Pending', fn:'ALL', type:'ALL', sort:'date', dir:1, sel:new Set(), detail:null, msg:null } };
}
lvReset();

/* ---------- helpers ---------- */
const LV_DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const LV_MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const lvActive = d => d.status==='Approved' || d.status==='Pending';
const lvName = c => lastFirst(c.name);
const lvTypeOrder = ['ALL','Vacation','Diversity','Carry Over'];
function lvDays(csrId){ return DB.leaveDays.filter(d=>d.csrId===csrId); }
function lvFmt(n){ return (Math.round(n*10)/10).toString(); }
function lvDayWord(n){ return lvFmt(n)+' '+(n===1?'day':'days'); }
function lvTakenOn(fn,date,excludeId){
  return DB.leaveDays.filter(d=>lvActive(d)&&d.date===date&&d.id!==excludeId&&csr(d.csrId).function===fn)
    .reduce((s,d)=>s+portionAmount(d.portion),0);
}
function lvBalance(csrId,year){
  const c=csr(csrId), o={};
  LEAVE_TYPES.forEach(t=>{ o[t]=c.ent[t]||0; });
  DB.leaveDays.forEach(d=>{ if(d.csrId===csrId&&lvActive(d)&&d.date.slice(0,4)===String(year)&&o[d.type]!=null) o[d.type]-=portionAmount(d.portion); });
  return o;
}
function lvListDates(keys,label){
  const f=keys.map(mdy);
  return keys.length<=10 ? label+': '+f.join(', ')+'.' : 'Example '+label.toLowerCase()+': '+f.slice(0,5).join(', ')+' + more.';
}
function lvChip(status){ return '<span class="vac-chip-status is-'+status.toLowerCase()+'">'+status+'</span>'; }
function lvTypeLabel(t){ return t==='ALL'?'All types':t; }
function lvNextType(t){ return lvTypeOrder[(lvTypeOrder.indexOf(t)+1)%lvTypeOrder.length]; }
function lvFunctions(){ return [...new Set(DB.csrs.map(c=>c.function))].sort(); }
function lvDefaultForm(){ const d=addDays(todayISO(),1); return {start:d,end:d,type:'Vacation',portion:'Full Day',sat:false,sun:false,exception:false,comment:''}; }
function lvSelect(cls,act,opts,val,extra){
  return '<select class="'+cls+'" data-lv-field="'+act+'"'+(extra||'')+'>'+opts.map(o=>{ const v=Array.isArray(o)?o[0]:o, l=Array.isArray(o)?o[1]:o;
    return '<option value="'+esc(v)+'"'+(String(v)===String(val)?' selected':'')+'>'+esc(l)+'</option>'; }).join('')+'</select>';
}

/* ---------- request rules (wording from the portal's validation / outcome rules) ---------- */
function lvEffective(f){
  const out={dates:[],holidays:[],weekend:[]};
  if(!f.start||!f.end||f.end<f.start) return out;
  eachDay(f.start,f.end).forEach(d=>{
    const g=fromISO(d).getDay();
    if((g===6&&!f.sat)||(g===0&&!f.sun)){ out.weekend.push(d); return; }
    if(holidayName(d)&&!f.exception){ out.holidays.push(d); return; }
    out.dates.push(d);
  });
  return out;
}
function lvValidate(f,c,role){
  const today=todayISO();
  if(!f.start||!f.end) return {msg:'Select a Start Date and an End Date.'};
  if(f.end<f.start) return {msg:'End date cannot be earlier than the Start date.',warn:true};
  if(f.start<today) return {msg:'Requests cannot be submitted for dates in the past.'};
  if(role==='csr'&&f.start===today) return {msg:'Leave must be requested at least one day in advance. The earliest date you can select is '+mdy(addDays(today,1))+'.'};
  if(f.start.slice(0,4)!==f.end.slice(0,4)) return {msg:'The selected range crosses calendar years ('+f.start.slice(0,4)+' → '+f.end.slice(0,4)+'). Submit one request for each year.'};
  const ef=lvEffective(f);
  if(!ef.dates.length){
    return {warn:true, msg: ef.holidays.length&&!ef.weekend.length
      ? 'Request not submitted. Your selected range has only public holidays ('+ef.holidays.map(mdy).join(', ')+'), so there are no days to request. Nothing was saved.'
      : 'There are no working days in your selected range. Adjust your dates, or include weekends.'};
  }
  const mine=lvDays(c.id).filter(lvActive);
  const conflicts=ef.dates.filter(d=>{ const on=mine.filter(x=>x.date===d); if(!on.length) return false;
    return f.portion==='Full Day' || on.some(x=>x.portion==='Full Day') || on.length>=2; });
  if(conflicts.length){
    return {msg: f.portion==='Half Day'
      ? 'Request denied. A Half Day request can only be submitted if there is no Full Day request on that date and fewer than two Half Day requests already exist. '+lvListDates(conflicts,'Conflicting dates')+' Please select different dates.'
      : 'Request denied. A Full Day request cannot be submitted when another leave request already exists on the same date. '+lvListDates(conflicts,'Conflicting dates')+' Please select different dates.'};
  }
  if(!f.exception){
    const amt=portionAmount(f.portion);
    const blocked=ef.dates.filter(d=>isCompanyClosed(d)||lvTakenOn(c.function,d)+amt>capacityFor(c.function,d));
    const short=ef.dates.length*amt > lvBalance(c.id,Number(f.start.slice(0,4)))[f.type];
    if(blocked.length||short){
      return {msg:'Request Denied: '+(blocked.length
        ? 'The calendar is closed for '+blocked.map(mdy).join(', ')+(short?', and you do not have enough available days for this request':'')
        : 'You do not have enough available days for this request')+'.'};
    }
  }
  return null;
}
function lvDerived(f,role){
  if(!f.start||!f.end||f.end<f.start) return '';
  const ef=lvEffective(f), out=[];
  if(ef.holidays.length) out.push('<div class="vac-form-hint">'+(ef.holidays.length===1?'A public holiday is':'Public holidays are')+' inside your selected dates and '+(ef.holidays.length===1?'is':'are')+' not counted: '+ef.holidays.map(d=>mdy(d)+' ('+holidayName(d)+')').join(', ')+'.</div>');
  if(role!=='csr'&&ef.weekend.length&&ef.dates.length) out.push('<div class="vac-form-hint">'+ef.weekend.length+' weekend '+(ef.weekend.length===1?'day is':'days are')+' not included. Turn on Saturday or Sunday to add them.</div>');
  const closed=ef.dates.filter(isCompanyClosed);
  if(closed.length&&!f.exception) out.push('<div class="vac-form-error">Request denied. Your selected range includes '+closed.length+' closed '+(closed.length===1?'day':'days')+'. '+lvListDates(closed,'Closed dates')+'</div>');
  return out.join('');
}
function lvSubmit(f,c,role){
  const v=lvValidate(f,c,role);
  if(v) return {html:'<div class="'+(v.warn?'vac-form-warn':'vac-form-error')+'" role="alert">'+esc(v.msg)+'</div>', ok:false};
  const ef=lvEffective(f), reqNo='LR-0000'+(DB.nextReq++), today=todayISO();
  const status= role==='csr' ? 'Pending' : 'Approved';   // CSR requests wait for management approval; on-behalf is approved
  ef.dates.forEach(d=>DB.leaveDays.push({id:'D'+(DB.nextDayId++),reqNo,csrId:c.id,type:f.type,date:d,portion:f.portion,status,
    submitted:today,decidedBy:status==='Approved'?DB.supervisor.name:null,decidedOn:status==='Approved'?today:null,
    comment:f.comment||'',reason:'',exception:!!f.exception,reqStart:ef.dates[0],reqEnd:ef.dates[ef.dates.length-1]}));
  const n=ef.dates.length;
  return {ok:true, html: role==='csr'
    ? '<div class="vac-form-ok"><strong>Your request has been submitted.</strong></div>'
    : '<div class="vac-form-ok"><strong>Your request has been approved.</strong><br>'+n+' '+(n===1?'day':'days')+' recorded under request '+reqNo+'. No further approval is needed.</div>'};
}

/* ---------- shared pieces ---------- */
function lvEntitlementHTML(c,year,withTitle){
  const bal=lvBalance(c.id,year);
  return '<div class="vac-ei">'+(withTitle?'<div class="vac-ei-title">Employee Information</div>':'')+
    '<div class="vac-ei-row vac-ei-row-2"><div class="vac-ei-box"><div class="vac-ei-label">Name</div><div class="vac-ei-value">'+esc(lvName(c))+'</div></div>'+
    '<div class="vac-ei-box"><div class="vac-ei-label">Function</div><div class="vac-ei-value">'+esc(c.function)+'</div></div></div>'+
    '<div class="vac-ei-year">Entitlement for '+year+(year===new Date().getFullYear()+1?' (next year)':'')+'</div>'+
    '<div class="vac-ei-row vac-ei-row-3">'+LEAVE_TYPES.map(t=>'<div class="vac-ei-box"><div class="vac-ei-label">'+LEAVE_LABEL[t]+'</div><div class="vac-ei-value">'+lvFmt(bal[t])+'</div></div>').join('')+'</div></div>';
}
function lvTypeOptions(c){ return LEAVE_TYPES.filter(t=>(c.ent[t]||0)>0); }
function lvDateInput(label,field,val,min,max){
  return '<label class="vac-lbl vac-lbl-req"><span class="vac-lbl-text">'+label+'</span><div class="vac-datefield" aria-required="true">'+
    '<input class="vac-input" aria-label="'+label+'" type="date" data-lv-field="'+field+'" value="'+val+'" min="'+min+'" max="'+max+'"></div></label>';
}
function lvFormFooter(){
  return '<div class="vac-form-footer"><div class="vac-form-previewnote">Availability is confirmed in real time after you click Submit.</div>'+
    '<div class="vac-form-actions"><button class="vac-submit" type="button" data-lv="submit"><span>Submit request</span></button></div></div>';
}

/* ---------- CSR view ---------- */
function lvCsrView(){
  const c=csr(S.user), st=LV.csr, today=todayISO();
  if(!st.form) st.form=lvDefaultForm();
  const f=st.form, year=Number((f.start||today).slice(0,4)), maxD=(new Date().getFullYear()+1)+'-12-31', minD=addDays(today,1);
  const types=lvTypeOptions(c); if(!types.includes(f.type)) f.type=types[0];
  let h='<div class="vac-cols"><div class="vac-col vac-col-wide vac-col-csrform"><div class="vac-card vac-form">'+lvEntitlementHTML(c,year,true)+
    '<div class="vac-rf-fields"><div class="vac-form-row vac-rf-dates">'+lvDateInput('Start Date','start',f.start,minD,maxD)+lvDateInput('End Date','end',f.end,minD,maxD)+'</div>'+
    '<div class="vac-form-row vac-rf-kind"><label class="vac-lbl vac-lbl-req"><span class="vac-lbl-text">Leave Type</span>'+lvSelect('vac-input','type',types,f.type,' aria-required="true"')+'</label>'+
    '<label class="vac-lbl vac-lbl-req"><span class="vac-lbl-text">Day Portion</span>'+lvSelect('vac-input','portion',DAY_PORTIONS,f.portion,' aria-required="true"')+'</label></div>'+
    '<div class="vac-form-row vac-rf-kind" role="group" aria-label="Weekend days"><label class="vac-lbl"><span class="vac-lbl-text">Include Saturday</span>'+lvSelect('vac-input','sat',['No','Yes'],f.sat?'Yes':'No')+'</label>'+
    '<label class="vac-lbl"><span class="vac-lbl-text">Include Sunday</span>'+lvSelect('vac-input','sun',['No','Yes'],f.sun?'Yes':'No')+'</label></div></div>'+
    '<div class="vac-form-derived">'+lvDerived(f,'csr')+'</div><div class="vac-live" aria-live="polite">'+(st.msg||'')+'</div>'+lvFormFooter()+'</div></div>';

  h+='<div class="vac-col vac-col-csrhist"><div class="vac-card vac-csr-hist"><div class="vac-tabs vac-tabs-sup" role="tablist">'+
    '<div class="vac-tab'+(st.tab==='requests'?' is-active':'')+'" role="tab" tabindex="0" data-lv="csrTab" data-id="requests">Requests</div>'+
    '<div class="vac-tab'+(st.tab==='available'?' is-active':'')+'" role="tab" tabindex="0" data-lv="csrTab" data-id="available">Available</div></div>';
  if(st.tab==='requests'){
    h+='<div class="vac-hint vac-banner-green">Below are your requested days. If a request shows Pending, it has been submitted but not yet approved. If a request shows Approved, it has been scheduled and approved.</div>'+
      '<div class="vac-csr-histbody"><label class="vac-lbl vac-lbl-inline vac-hist-toggle"><span class="vac-lbl-text">Show cancelled and denied</span><input type="checkbox" data-lv-field="csrShowAll"'+(st.showAll?' checked':'')+'></label>'+
      '<div class="vac-req-list vac-csr-reqlist">';
    const rows=lvDays(c.id).filter(d=>st.showAll||lvActive(d)).sort((a,b)=>a.date.localeCompare(b.date));
    if(!rows.length) h+='<div class="vac-emptystate"><div class="vac-emptystate-title">No requests yet</div><div class="vac-emptystate-detail">Use the form to request your first day off.</div></div>';
    rows.forEach(d=>{
      const can=lvActive(d)&&d.date>today;
      h+='<div class="vac-req-row vac-csr-req is-'+d.status.toLowerCase()+'"><span class="vac-req-date">'+mdyShort(d.date)+'</span><span class="vac-req-days">'+lvDayWord(portionAmount(d.portion))+'</span>'+lvChip(d.status)+
        '<span class="vac-req-type"><span class="vac-chip-type-cv">'+esc(d.type)+'</span></span>'+
        (can ? '<button class="vac-rowbtn vac-cancel-x" type="button" data-lv="csrAskCancel" data-id="'+d.id+'" aria-label="Cancel leave on '+mdy(d.date)+'" title="Cancel this day">×</button>'
             : '<button class="vac-rowbtn vac-cancel-x" type="button" disabled title="'+(lvActive(d)?'Past and same-day leave cannot be cancelled here.':'This day is already '+d.status.toLowerCase()+'.')+'">×</button>')+'</div>';
    });
    h+='</div></div>';
  } else {
    h+='<div class="vac-hint vac-banner-green">This calendar is for reference only. Availability is confirmed in real time after you click Submit.<br><br>Legend: Green = Available | Blue = Booked | Grey = Holiday | Red = Closed</div>'+
      '<div class="vac-csr-histbody vac-csr-avail">'+lvCalendarHTML(c)+'</div>';
  }
  h+='</div></div></div>';
  if(st.cancelId){
    const d=DB.leaveDays.find(x=>x.id===st.cancelId);
    h+='<div class="vac-modal"><div class="vac-modal-card" role="dialog" aria-modal="true"><div class="vac-section-title">Cancel Scheduled '+esc(d.type)+' Request?</div>'+
      '<div class="vac-form-hint vac-modal-body">Are you sure you want to cancel your '+esc(d.type)+' request for:</div><div class="vac-modal-date"><strong>'+mdy(d.date)+'</strong></div>'+
      '<div class="vac-form-hint">Please note that once cancelled, you may not be able to re-request the same day, as allotments are based on real-time availability.</div>'+
      '<div class="vac-form-actions"><button class="vac-submit vac-danger" type="button" data-lv="csrConfirmCancel">Cancel Scheduled Request</button><button class="vac-navbtn" type="button" data-lv="csrKeep">Keep Scheduled Request</button></div></div></div>';
  }
  return h;
}

function lvCalendarHTML(c){
  const st=LV.csr, today=todayISO();
  if(!st.cal) st.cal=today.slice(0,7);
  const y=Number(st.cal.slice(0,4)), m=Number(st.cal.slice(5,7))-1;
  const first=new Date(y,m,1), start=addDays(toISO(first),-first.getDay());
  const mine=new Set(lvDays(c.id).filter(lvActive).map(d=>d.date));
  let h='<div class="vac-cal-key"><div class="vac-cal-key-items">'+[['available','Available'],['booked','Booked'],['holiday','Holiday'],['closed','Closed or at capacity']]
    .map(([k,l])=>'<span class="vac-cal-key-item"><span class="vac-cal-dot is-'+k+'"></span><span>'+l+'</span></span>').join('')+'</div></div>'+
    '<div class="vac-cal-head"><button class="vac-cal-nav" type="button" data-lv="calNav" data-id="-1" aria-label="Previous month">❮</button><span class="vac-cal-title">'+LV_MONTHS[m]+' '+y+'</span>'+
    '<button class="vac-cal-nav" type="button" data-lv="calNav" data-id="1" aria-label="Next month">❯</button></div><div class="vac-cal-grid">'+
    LV_DOW.map(d=>'<div class="vac-cal-dow">'+d+'</div>').join('');
  for(let i=0;i<42;i++){
    const d=addDays(start,i), out=Number(d.slice(5,7))-1!==m;
    let dot='';
    if(d>today){
      const state= holidayName(d)?'holiday' : isCompanyClosed(d)?'closed' : mine.has(d)?'booked'
        : lvTakenOn(c.function,d)+1>capacityFor(c.function,d)?'closed' : 'available';
      dot='<span class="vac-cal-dot is-'+state+'" title="'+(holidayName(d)||'')+'"></span>';
    }
    h+='<div class="vac-cal-cell'+(out?' is-outside':'')+(d===today?' is-selected':'')+'"><span class="vac-cal-num">'+Number(d.slice(8,10))+'</span>'+dot+'</div>';
  }
  return h+'</div>';
}

/* ---------- Supervisor view ---------- */
function lvSupView(){
  const st=LV.sup;
  let h='<div class="vac-tabs vac-tabs-admin" role="tablist">'+[['employees','CSR'],['overview','Overview'],['requests','Pending Requests']]
    .map(([k,l])=>'<div class="vac-tab'+(st.top===k?' is-active':'')+'" role="tab" tabindex="0" data-lv="supTop" data-id="'+k+'">'+l+'</div>').join('')+'</div>';
  if(st.top==='overview') h+=lvOverviewHTML();
  else if(st.top==='requests') h+=lvQueueHTML();
  else h+=lvEmployeesHTML();
  return h;
}
function lvSupFilterSelects(fnVal,fnField){
  return '<label class="vac-lbl vac-filter"><span class="vac-lbl-text">Function</span>'+lvSelect('vac-input vac-filter-input',fnField,[['ALL','ALL'],...lvFunctions().map(f=>[f,f])],fnVal)+'</label>'+
    '<label class="vac-lbl vac-filter"><span class="vac-lbl-text">Section</span><select class="vac-input vac-filter-input" disabled><option>ALL</option></select></label>'+
    '<label class="vac-lbl vac-filter"><span class="vac-lbl-text">Supervisor</span><select class="vac-input vac-filter-input" disabled><option>ALL</option></select></label>';
}
function lvRoster(){
  const st=LV.sup, q=st.search.trim().toLowerCase();
  return DB.csrs.filter(c=>(st.fn==='ALL'||c.function===st.fn)&&(!q||lvName(c).toLowerCase().includes(q)||c.name.toLowerCase().includes(q))&&
      (st.type==='ALL'||(c.ent[st.type]||0)>0))
    .sort((a,b)=>lvName(a).localeCompare(lvName(b)));
}
function lvEmployeesHTML(){
  const st=LV.sup, roster=lvRoster(), today=todayISO();
  const filtersOn=st.search||st.fn!=='ALL'||st.type!=='ALL';
  let h='<div><div class="vac-filters"><div class="vac-filter vac-filter-scope" title="Only your direct reports are available to you."><label class="vac-lbl vac-switch"><span class="vac-lbl-text">Direct Report</span><input class="vac-switch-input" role="switch" type="checkbox" checked disabled></label></div>'+
    '<label class="vac-lbl vac-filter vac-filter-search"><span class="vac-lbl-text">Search</span><input class="vac-input vac-filter-input" type="text" placeholder="Filter by CSR name" data-lv-field="supSearch" value="'+esc(st.search)+'"></label>'+
    lvSupFilterSelects(st.fn,'supFn')+
    '<div class="vac-filter vac-filter-type"><span class="vac-lbl-text vac-multi-caption">Type</span><div class="vac-combo"><button class="vac-input vac-combo-trigger" type="button" data-lv="supTypeCycle" title="Click to change"><span class="vac-combo-value">'+lvTypeLabel(st.type)+'</span><span class="vac-combo-caret">▼</span></button></div></div>'+
    '<div class="vac-filter vac-filter-actions"><button class="vac-btn-quiet" type="button" data-lv="supClear"'+(filtersOn?'':' disabled')+'>Clear filters</button><span class="vac-count">'+roster.length+' employee'+(roster.length===1?'':'s')+'</span></div></div></div>';
  h+='<div class="vac-tabs vac-tabs-sup vac-tabs-panes" role="tablist"><div class="vac-tab'+(st.pane==='scheduled'?' is-active':'')+'" role="tab" tabindex="0" data-lv="supPane" data-id="scheduled">Scheduled Leave</div>'+
    '<div class="vac-tab'+(st.pane==='submit'?' is-active':'')+'" role="tab" tabindex="0" data-lv="supPane" data-id="submit">Submit Leave</div></div>';
  h+='<div class="vac-cols vac-cols-3 vac-cols-ws vac-panes-'+st.pane+'"><div class="vac-col vac-pane-roster"><div class="vac-card"><div class="vac-col-title">CSR List</div><div class="vac-ws-scroll"><div class="vac-req-list vac-roster" role="listbox" aria-label="Employees">'+
    roster.map(c=>'<div class="vac-req-row vac-pick'+(st.pick===c.id?' is-selected':'')+'" data-lv="pick" data-id="'+c.id+'" role="option" aria-selected="'+(st.pick===c.id)+'" tabindex="0"><span class="vac-roster-name" title="'+esc(lvName(c))+'">'+esc(lvName(c))+'</span><span class="vac-roster-fn" title="'+esc(c.function)+'">'+esc(c.function)+'</span></div>').join('')+
    (roster.length?'':'<div class="vac-emptystate"><div class="vac-emptystate-detail">No employees match these filters.</div></div>')+'</div></div></div></div>';
  const c=st.pick?csr(st.pick):null;
  // Scheduled Leave pane
  h+='<div class="vac-col vac-col-wide vac-pane-scheduled"><div class="vac-card"><div class="vac-pane-title">Scheduled Leave</div>';
  if(!c){
    h+='<div class="vac-emptystate"><div class="vac-emptystate-title">No CSR selected</div><div class="vac-emptystate-detail">Choose someone from the roster to see their scheduled leave and act on it.</div></div></div></div>';
  } else {
    const rows=lvDays(c.id).filter(d=>st.showAll||lvActive(d)).sort((a,b)=>a.date.localeCompare(b.date));
    h+='<div class="vac-pane-centre"><div class="vac-pane-flow"><div class="vac-ws-scroll"><div><div class="vac-sched-tools"><label class="vac-lbl vac-lbl-inline vac-hist-toggle"><span class="vac-lbl-text">Show cancelled and denied</span><input type="checkbox" data-lv-field="supShowAll"'+(st.showAll?' checked':'')+'></label></div>'+
      '<div class="vac-req-row vac-req-head vac-sched-row"><span class="vac-daypick-spacer"></span><span class="vac-req-portion">Portion</span><span class="vac-req-type">Type</span><span class="vac-req-date">Date</span><span class="vac-req-status">Status</span><span class="vac-req-x"></span></div><div class="vac-req-list vac-sched-list">';
    if(!rows.length) h+='<div class="vac-emptystate"><div class="vac-emptystate-detail">No scheduled leave.</div></div>';
    rows.forEach(d=>{
      const pend=d.status==='Pending', can=lvActive(d)&&d.date>today;
      h+='<div class="vac-req-row vac-sched-row is-'+d.status.toLowerCase()+(pend?'':' is-locked')+'">'+
        '<input class="vac-daypick" type="checkbox" data-lv-field="supPickDay" data-id="'+d.id+'"'+(pend?'':' disabled title="'+(d.status==='Approved'?'Already approved, so Approve and Deny do not apply. To take it back, use its cancel icon.':'This day is '+d.status.toLowerCase()+'.')+'"')+(st.sel.has(d.id)?' checked':'')+' aria-label="Select '+mdy(d.date)+', '+esc(d.type)+', '+d.status.toLowerCase()+'">'+
        '<span class="vac-req-portion">'+lvDayWord(portionAmount(d.portion))+'</span><span class="vac-req-type">'+esc(d.type)+'</span><span class="vac-req-date">'+mdyShort(d.date)+'</span><span class="vac-req-status">'+lvChip(d.status)+'</span>'+
        '<span class="vac-req-x"><button class="vac-rowbtn vac-cancel-x" type="button"'+(can?' data-lv="supAskCancel" data-id="'+d.id+'" title="Cancel this day"':' disabled title="Past, same-day and closed days cannot be cancelled here."')+' aria-label="Cancel leave on '+mdy(d.date)+'">×</button></span></div>';
    });
    const n=st.sel.size;
    h+='</div></div></div><div class="vac-ws-foot"><div class="vac-live" aria-live="polite">'+(st.msg||'')+'</div><div class="vac-actionbar-bulk'+(n?' is-armed':'')+'"><div class="vac-bulk-count">'+(n?n+' selected':'No records selected')+'</div>'+
      '<div class="vac-bulk-actions"><div><div class="vac-form-actions"><button class="vac-submit vac-btn-approve" type="button" data-lv="supApprove"'+(n?'':' disabled')+'><span>Approve</span></button>'+
      '<button class="vac-btn-danger vac-btn-deny" type="button" data-lv="supDeny"'+(n?'':' disabled')+'><span>Deny</span></button></div></div></div></div></div></div></div></div></div>';
  }
  // Submit Leave pane
  h+='<div class="vac-col vac-col-wide vac-pane-submit vac-ws-scrollcol">';
  if(!c){
    h+='<div class="vac-emptystate"><div class="vac-emptystate-title">No CSR selected</div><div class="vac-emptystate-detail">Choose someone from the roster to submit leave on their behalf.</div></div></div>';
  } else {
    if(!st.form) st.form=lvDefaultForm();
    const f=st.form, year=Number((f.start||today).slice(0,4)), maxD=(new Date().getFullYear()+1)+'-12-31';
    const types=lvTypeOptions(c); if(!types.includes(f.type)) f.type=types[0];
    h+='<div><div class="vac-card vac-form"><div class="vac-col-title vac-form-title">Submit Leave</div>'+lvEntitlementHTML(c,year,false)+
      '<div class="vac-rf-fields"><div class="vac-form-row vac-rf-dates vac-rf-dates-3">'+lvDateInput('Start Date','start',f.start,today,maxD)+lvDateInput('End Date','end',f.end,today,maxD)+
      '<label class="vac-lbl vac-lbl-req"><span class="vac-lbl-text">Day Portion</span>'+lvSelect('vac-input','portion',DAY_PORTIONS,f.portion,' aria-required="true"')+'</label></div>'+
      '<div class="vac-rf-options vac-rf-switches"><div class="vac-form-exception"><div class="vac-exception-head"><label class="vac-lbl vac-switch vac-switch-sm"><span class="vac-lbl-text">Exception</span><input class="vac-switch-input" role="switch" type="checkbox" data-lv-field="exception"'+(f.exception?' checked':'')+'></label></div></div>'+
      '<div class="vac-form-row vac-form-checks" role="group" aria-label="Weekend days"><label class="vac-lbl vac-switch vac-lbl-inline"><span class="vac-lbl-text">Saturday</span><input class="vac-switch-input" role="switch" type="checkbox" data-lv-field="satSw"'+(f.sat?' checked':'')+'></label>'+
      '<label class="vac-lbl vac-switch vac-lbl-inline"><span class="vac-lbl-text">Sunday</span><input class="vac-switch-input" role="switch" type="checkbox" data-lv-field="sunSw"'+(f.sun?' checked':'')+'></label></div></div>'+
      '<div class="vac-form-row vac-rf-kind"><label class="vac-lbl vac-lbl-req"><span class="vac-lbl-text">Leave Type</span>'+lvSelect('vac-input','type',types,f.type,' aria-required="true"')+'</label>'+
      '<label class="vac-lbl vac-form-comment"><span class="vac-lbl-text">Comment</span><textarea class="vac-input vac-textarea" aria-label="Optional comment" data-lv-field="comment">'+esc(f.comment)+'</textarea></label></div></div>'+
      (f.exception?'<div class="vac-form-hint">Exception is on: closed days, the entitlement balance and capacity are not checked for this request.</div>':'')+
      '<div class="vac-form-derived">'+lvDerived(f,'supervisor')+'</div><div class="vac-live" aria-live="polite">'+(st.formMsg||'')+'</div>'+lvFormFooter()+'</div></div></div>';
  }
  h+='</div>';
  if(st.cancelId) h+=lvStaffCancelModal(st.cancelId);
  return h;
}
function lvStaffCancelModal(id){
  const d=DB.leaveDays.find(x=>x.id===id);
  return '<div class="vac-modal" role="dialog" aria-modal="true"><div class="vac-modal-card vac-modal-staffcancel"><div class="vac-modal-head is-danger">Cancel Scheduled Leave?</div>'+
    '<div class="vac-modal-body">Are you sure you want to cancel '+esc(lvName(csr(d.csrId)))+'’s leave request for:</div><div class="vac-modal-date"><strong>'+mdy(d.date)+'?</strong></div>'+
    '<div class="vac-modal-body">Please note that once cancelled, you may not be able to re-request the same day, as allotments are based on real-time availability.</div>'+
    '<div class="vac-form-actions vac-modal-actions"><button class="vac-navbtn vac-keep" type="button" data-lv="staffKeep">Keep Scheduled Leave</button><button class="vac-submit vac-danger" type="button" data-lv="staffConfirmCancel">Cancel</button></div></div></div>';
}

function lvOverviewHTML(){
  const ov=LV.sup.ov, today=todayISO();
  if(!ov.from) ov.from=today;
  const days=[...Array(7)].map((_,i)=>addDays(ov.from,i)), end=days[6];
  const fnOk=c=>ov.fn==='ALL'||c.function===ov.fn;
  const people=DB.leaveDays.filter(d=>lvActive(d)&&d.date>=ov.from&&d.date<=end&&(ov.type==='ALL'||d.type===ov.type)&&fnOk(csr(d.csrId)))
    .sort((a,b)=>a.date.localeCompare(b.date)||lvName(csr(a.csrId)).localeCompare(lvName(csr(b.csrId))));
  let h='<div class="vac-card"><div class="vac-overview-host"><div><div class="vac-ov-filters">'+
    '<label class="vac-lbl vac-filter"><span class="vac-lbl-text">Show 7 days from</span><div class="vac-datefield"><input class="vac-input" aria-label="Show 7 days from" type="date" data-lv-field="ovFrom" value="'+ov.from+'"></div></label>'+
    '<label class="vac-lbl vac-filter"><span class="vac-lbl-text">Leave Type</span>'+lvSelect('vac-input','ovType',[['ALL','All leave types'],...LEAVE_TYPES.map(t=>[t,t])],ov.type)+'</label>'+
    '<label class="vac-lbl vac-filter"><span class="vac-lbl-text">Function</span>'+lvSelect('vac-input','ovFn',[['ALL','All functions'],...lvFunctions().map(f=>[f,f])],ov.fn)+'</label>'+
    '<label class="vac-lbl vac-filter"><span class="vac-lbl-text">Section</span><select class="vac-input" disabled><option>All sections</option></select></label>'+
    '<label class="vac-lbl vac-filter"><span class="vac-lbl-text">Supervisor</span><select class="vac-input" disabled><option>All supervisors</option></select></label></div>';
  h+='<div class="vac-cols vac-cols-ws vac-ov-cols vac-ovp"><div class="vac-col vac-ov-people"><div class="vac-card vac-ovp-card"><div class="vac-col-title vac-ovp-title">CSR On Leave</div>'+
    '<div class="vac-ovp-thead" aria-hidden="true"><span>Name</span><span>Date</span><span>Portion</span><span>Function</span><span>Section</span><span>Type</span><span>Status</span></div>'+
    '<div class="vac-ws-scroll vac-ovp-body" tabindex="0" role="region" aria-label="CSR on leave"><div class="vac-ov-list">'+
    (people.length?'':'<div class="vac-emptystate"><div class="vac-emptystate-detail">Nobody is on leave in these 7 days.</div></div>')+
    people.map(d=>{ const c=csr(d.csrId); return '<div class="vac-ov-row is-'+d.status.toLowerCase()+'"><span class="vac-ovp-td vac-ov-name">'+esc(lvName(c))+'</span><span class="vac-ovp-td vac-ovp-date">'+mdy(d.date)+'</span><span class="vac-ovp-td vac-ovp-portion">'+d.portion+'</span><span class="vac-ovp-td vac-ovp-fn">'+esc(c.function)+'</span><span class="vac-ovp-td vac-ovp-sec" title="'+esc(c.section)+'">'+esc(c.section)+'</span><span class="vac-ovp-td vac-ov-type">'+esc(d.type)+'</span><span class="vac-ovp-td"><span class="vac-chip vac-chip-status is-'+d.status.toLowerCase()+'">'+d.status+'</span></span></div>'; }).join('')+
    '</div></div><div class="vac-ovp-total"><span>Total</span><span class="vac-ovp-total-n">'+people.length+'</span></div></div></div>';
  const fns= ov.fn==='ALL'? lvFunctions() : [ov.fn];
  h+='<div class="vac-col vac-ov-week"><div class="vac-card vac-ovp-card"><div class="vac-col-title vac-ovp-title">Allotment</div><div class="vac-ovp-subtitle">Taken / Remaining</div>'+
    '<div class="vac-ws-scroll vac-ovp-body" tabindex="0" role="region" aria-label="Allotment, day by day"><div class="vac-ov-weeklist"><div class="vac-ov-dayhead"><div class="vac-ov-day-when">Day</div><div class="vac-ov-day-metric">Taken</div><div class="vac-ov-day-util"></div><div class="vac-ov-day-metric vac-ov-day-pool">Remaining</div></div>';
  days.forEach(d=>{
    const g=fromISO(d).getDay(), closed=isCompanyClosed(d)||!!holidayName(d);
    const cap=closed?0:fns.reduce((s,f)=>s+capacityFor(f,d),0), taken=fns.reduce((s,f)=>s+lvTakenOn(f,d),0), rem=cap-taken;
    const pct=cap?Math.min(100,Math.round(taken/cap*10)*10):100, full=rem<=0;
    const label=LV_DOW[g]+', '+MONTHS_SHORT[fromISO(d).getMonth()]+' '+Number(d.slice(8,10))+', '+d.slice(0,4);
    h+='<div class="vac-ov-day'+(full?' is-full':'')+(g===0||g===6?' is-weekend':'')+'" title="'+(closed?(holidayName(d)||'Company closed'):'')+'"><div class="vac-ov-day-when"><span class="vac-ovp-cal" aria-hidden="true"></span><span class="vac-ov-day-date">'+label+'</span></div>'+
      '<div class="vac-ov-day-metric"><span class="vac-ov-day-num">'+lvFmt(taken)+'</span></div><div class="vac-ov-day-util"><div class="vac-ov-bar" title="'+lvFmt(taken)+' of '+cap+' seats taken"><div class="vac-ov-bar-fill is-p'+pct+(full?' is-full':'')+'"></div></div></div>'+
      '<div class="vac-ov-day-metric vac-ov-day-pool"><span class="vac-ov-day-num'+(rem<=0?' is-zero':'')+'">'+lvFmt(Math.max(rem,0))+'</span></div></div>';
  });
  h+='</div></div></div></div></div></div></div></div>';
  return h;
}

function lvQueueRows(){
  const q=LV.sup.q, s=q.search.trim().toLowerCase();
  const rows=DB.leaveDays.filter(d=>{ const c=csr(d.csrId);
    return (q.status==='All statuses'||d.status===q.status)&&(q.fn==='ALL'||c.function===q.fn)&&(q.type==='ALL'||d.type===q.type)&&
      (!s||lvName(c).toLowerCase().includes(s)||c.name.toLowerCase().includes(s)); });
  const key={employee:d=>lvName(csr(d.csrId)),type:d=>d.type,date:d=>d.date,status:d=>d.status};
  return rows.sort((a,b)=>{ const x=key[q.sort](a), y=key[q.sort](b); return (x<y?-1:x>y?1:a.date.localeCompare(b.date))*q.dir; });
}
function lvQueueSelectable(d){ return d.status==='Pending' || (d.status==='Approved'&&d.date>todayISO()); }
function lvQueueHTML(){
  const q=LV.sup.q, rows=lvQueueRows();
  [...q.sel].forEach(id=>{ if(!rows.some(r=>r.id===id)) q.sel.delete(id); });
  const n=q.sel.size, filtersOn=q.search||q.status!=='Pending'||q.fn!=='ALL'||q.type!=='ALL';
  const selRows=rows.filter(r=>q.sel.has(r.id)), anyPend=selRows.some(r=>r.status==='Pending');
  const sortTh=(k,l,cls)=>'<th class="vac-qth '+cls+(q.sort===k?' is-sorted':'')+'" scope="col"><button class="vac-qsort" type="button" data-lv="qSort" data-id="'+k+'"><span>'+l+'</span><span class="vac-qsort-mark'+(q.sort===k?' is-on':'')+'" aria-hidden="true">'+(q.sort===k?(q.dir>0?'▲':'▼'):'↕')+'</span></button></th>';
  let h='<div class="vac-card"><div class="vac-qpanel"><div class="vac-filters vac-filters-queue">'+
    '<label class="vac-lbl vac-filter vac-filter-search"><span class="vac-lbl-text">Search</span><input class="vac-input vac-filter-input" type="text" placeholder="Filter by CSR name" data-lv-field="qSearch" value="'+esc(q.search)+'"></label>'+
    '<label class="vac-lbl vac-filter"><span class="vac-lbl-text">Status</span>'+lvSelect('vac-input vac-filter-input','qStatus',['All statuses','Pending','Approved','Denied','Canceled'],q.status)+'</label>'+
    lvSupFilterSelects(q.fn,'qFn')+
    '<div class="vac-filter vac-filter-type"><span class="vac-lbl-text vac-multi-caption">Type</span><div class="vac-combo"><button class="vac-input vac-combo-trigger" type="button" data-lv="qTypeCycle" title="Click to change"><span class="vac-combo-value">'+lvTypeLabel(q.type)+'</span><span class="vac-combo-caret">▼</span></button></div></div>'+
    '<div class="vac-filters-end"><button class="vac-btn-quiet" type="button" data-lv="qClear"'+(filtersOn?'':' disabled')+'>Clear filters</button><span class="vac-filter-count">Total: '+rows.length+'</span></div></div>';
  h+='<div class="vac-qwork"><div class="vac-card vac-qcard"><div>'+(q.msg?'<div class="vac-live">'+q.msg+'</div>':'')+
    '<div class="vac-qbar'+(n?' is-armed':'')+'" role="region" aria-label="Selected days: bulk actions"><div class="vac-qbar-head"><span class="vac-qbar-title">Selected requests</span><span class="vac-qbar-count">'+(n?n+' selected':'No records selected')+'</span></div>'+
    '<div class="vac-qbar-acts"><button class="vac-submit" type="button" data-lv="qBulk" data-id="approve"'+(anyPend?'':' disabled')+'><span>Approve</span></button>'+
    '<button class="vac-btn-danger" type="button" data-lv="qBulk" data-id="deny"'+(anyPend?'':' disabled')+'><span>Deny</span></button>'+
    '<button class="vac-btn-danger" type="button" data-lv="qBulk" data-id="cancel"'+(n?'':' disabled')+'><span>Cancel days</span></button></div>'+
    '<div class="vac-qbar-tools"><button class="vac-btn-quiet" type="button" data-lv="qClearSel"'+(n?'':' disabled')+'>Clear selection</button></div>'+
    '<div class="vac-qwhy">'+(n?'Approve and Deny act on the Pending days in the selection. Cancel days acts on every selected day.':'Tick days to act on them.')+'</div></div></div>';
  const selectable=rows.filter(lvQueueSelectable);
  h+='<div><div class="vac-qscroll"><table class="vac-qtbl" aria-label="Request days"><thead><tr>'+
    '<th class="vac-qth qc-pick" scope="col"><input class="vac-qtick" type="checkbox" data-lv-field="qHead" aria-label="Select every selectable day"'+(selectable.length&&selectable.every(r=>q.sel.has(r.id))?' checked':'')+'></th>'+
    sortTh('employee','Name','qc-name')+'<th class="vac-qth qc-fn" scope="col">Function</th><th class="vac-qth qc-sec" scope="col">Section</th><th class="vac-qth qc-sup" scope="col">Supervisor</th>'+
    sortTh('type','Type','qc-type')+sortTh('date','Date','qc-date')+'<th class="vac-qth qc-portion" scope="col">Portion</th>'+sortTh('status','Status','qc-status')+'<th class="vac-qth qc-act" scope="col">Details</th></tr></thead><tbody>';
  if(!rows.length) h+='<tr><td class="vac-qc" colspan="10"><div class="vac-emptystate"><div class="vac-emptystate-detail">No request days match these filters.</div></div></td></tr>';
  rows.forEach(d=>{
    const c=csr(d.csrId), sel=lvQueueSelectable(d);
    h+='<tr class="vac-qr'+(q.sel.has(d.id)?' is-picked':'')+'"><td class="vac-qc qc-pick"><input class="vac-qtick" type="checkbox" data-lv-field="qTick" data-id="'+d.id+'"'+(sel?'':' disabled')+(q.sel.has(d.id)?' checked':'')+' aria-label="Select '+esc(lvName(c))+', '+mdy(d.date)+'"></td>'+
      '<td class="vac-qc qc-name"><button class="vac-qname" type="button" data-lv="qOpen" data-id="'+d.id+'"><span class="vac-qname-text" title="'+esc(lvName(c))+'">'+esc(lvName(c))+'</span><span class="vac-qname-num">#'+c.empNum+'</span></button></td>'+
      '<td class="vac-qc qc-fn">'+esc(c.function)+'</td><td class="vac-qc qc-sec" title="'+esc(c.section)+'">'+esc(c.section)+'</td><td class="vac-qc qc-sup">'+esc(lastFirst(DB.supervisor.name))+'</td>'+
      '<td class="vac-qc qc-type"><div class="vac-qtype"><span class="vac-qtype-name">'+esc(d.type)+'</span></div></td>'+
      '<td class="vac-qc qc-date"><span><span class="vac-qdow">'+LV_DOW[fromISO(d.date).getDay()]+'</span> '+mdy(d.date)+'</span></td><td class="vac-qc qc-portion">'+d.portion+'</td>'+
      '<td class="vac-qc qc-status">'+lvChip(d.status)+'</td><td class="vac-qc qc-act"><button class="vac-btn-quiet vac-qview" type="button" data-lv="qOpen" data-id="'+d.id+'">View</button></td></tr>';
  });
  h+='</tbody></table></div><nav class="vac-qpager" aria-label="Pages of request days"><span class="vac-qpager-range">Showing '+(rows.length?1:0)+' to '+rows.length+' of '+rows.length+'</span>'+
    '<div class="vac-qpager-ctl"><button class="vac-btn-quiet" type="button" disabled>Previous</button><span class="vac-qpager-page">Page 1 of 1</span><button class="vac-btn-quiet" type="button" disabled>Next</button>'+
    '<label class="vac-lbl vac-qpager-sizelbl"><span class="vac-lbl-text">Rows per page</span><select class="vac-input vac-qpager-size"><option>25</option><option selected>50</option><option>100</option></select></label></div></nav></div></div>';
  h+='<div class="vac-qdetailhost">'+(q.detail?lvQueueDetail(q.detail):'')+'</div></div></div></div>';
  return h;
}
function lvQueueDetail(id){
  const d=DB.leaveDays.find(x=>x.id===id), c=csr(d.csrId), pend=d.status==='Pending', can=lvActive(d)&&d.date>todayISO();
  const days=DB.leaveDays.filter(x=>x.reqNo===d.reqNo).length;
  const state= pend?'Waiting for a decision' : d.status==='Approved'?'Scheduled' : d.status==='Denied'?'Denied by '+(d.decidedBy||'') : 'Cancelled'+(d.decidedBy?' by '+d.decidedBy:'');
  const can2=[pend?'Approve':null,pend?'Deny':null,can?'Cancel':null].filter(Boolean);
  const dl=(pairs)=>'<dl class="vac-qdt-facts">'+pairs.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')+'</dl>';
  return '<div class="vac-qmodal vac-qdetail-modal"><div class="vac-qdetail" role="dialog" aria-modal="true"><div class="vac-qdt-head"><div class="vac-qdt-ident"><h3 class="vac-qdt-title"><span>'+esc(lvName(c))+'</span><span class="vac-qdt-num">#'+c.empNum+'</span></h3>'+
    '<div class="vac-qdt-sub">'+esc(d.type)+'  ·  '+mdy(d.date)+'  ·  '+d.reqNo+'</div></div><span class="vac-chip-status vac-qdt-status is-'+d.status.toLowerCase()+'">'+d.status+'</span>'+
    '<button class="vac-qdt-x" type="button" data-lv="qClose" aria-label="Close request details">×</button></div>'+
    '<div class="vac-qdt-body"><div class="vac-qdt-grid">'+
    '<section class="vac-qdt-sec"><h4 class="vac-qdt-h">Employee</h4>'+dl([['Name',esc(lvName(c))],['Employee number',c.empNum],['Function',esc(c.function)],['Section',esc(c.section)],['Supervisor',esc(lastFirst(DB.supervisor.name))]])+'</section>'+
    '<section class="vac-qdt-sec"><h4 class="vac-qdt-h">Request</h4>'+dl([['Request',d.reqNo],['Leave type',esc(d.type)],['Exception',d.exception?'Yes':'No'],['Submitted',mdy(d.submitted)]])+'</section>'+
    '<section class="vac-qdt-sec"><h4 class="vac-qdt-h">Scheduling</h4>'+dl([['This day',['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][fromISO(d.date).getDay()]+', '+mdy(d.date)],['Day portion',d.portion],['Days recorded',days+' '+(days===1?'day':'days')],['Whole request spans',mdy(d.reqStart)+' to '+mdy(d.reqEnd)]])+'</section>'+
    '<section class="vac-qdt-sec"><h4 class="vac-qdt-h">Approval</h4>'+dl([['Status',lvChip(d.status)],['State',esc(state)],['What you can do',can2.length?can2.join(', ').replace(/, ([^,]*)$/,' or $1')+' this day':'Nothing: this day is closed']])+'</section></div>'+
    '<section class="vac-qdt-sec"><h4 class="vac-qdt-h">Comments</h4><div class="vac-form-hint">'+(d.comment?esc(d.comment):'None given.')+(d.reason?'<br>'+esc(d.reason):'')+'</div></section></div>'+
    '<div class="vac-qdt-foot"><div class="vac-qdt-why vac-form-hint">Acts on '+mdy(d.date)+' for '+esc(lvName(c))+' and on nothing else.</div><div class="vac-qdt-acts">'+
    '<button class="vac-btn-quiet vac-qdt-close" type="button" data-lv="qClose">Close</button>'+
    (pend?'<button class="vac-btn-danger" type="button" data-lv="qDetailAct" data-id="deny"><span>Deny this day</span></button>':'')+
    (can?'<button class="vac-btn-danger" type="button" data-lv="qDetailAct" data-id="cancel"><span>Cancel this day</span></button>':'')+
    (pend?'<button class="vac-submit" type="button" data-lv="qDetailAct" data-id="approve"><span>Approve this day</span></button>':'')+'</div></div></div></div>';
}

/* ---------- decisions ---------- */
function lvDecide(ids,action){
  const today=todayISO(); let n=0;
  ids.forEach(id=>{
    const d=DB.leaveDays.find(x=>x.id===id); if(!d) return;
    if((action==='approve'||action==='deny')&&d.status!=='Pending') return;
    if(action==='cancel'&&!(lvActive(d)&&d.date>today)) return;
    d.status= action==='approve'?'Approved' : action==='deny'?'Denied' : 'Canceled';
    d.decidedBy=DB.supervisor.name; d.decidedOn=today;
    if(action==='deny') d.reason='Denied by '+DB.supervisor.name+'.';
    n++;
  });
  const verb= action==='approve'?'approved' : action==='deny'?'denied' : 'cancelled';
  return {n, html: n? '<div class="vac-form-ok"><strong>'+n+' '+(n===1?'day':'days')+' '+verb+'.</strong></div>'
                    : '<div class="vac-form-warn">Nothing was changed: none of the selected days can be '+verb+'.</div>'};
}

/* ---------- render + events ---------- */
function renderLeave(){
  const inner = isSup() ? lvSupView() : lvCsrView();
  $('view').innerHTML='<div id="tab11" class="tab-fade-in"><div class="vac-root" id="vacApp">'+inner+'</div></div>';
}
function lvRerender(){ const y=window.scrollY; render(); window.scrollTo(0,y); }

function lvFormFor(){ return isSup()? LV.sup.form : LV.csr.form; }
function lvClearMsgs(){ LV.csr.msg=null; LV.sup.formMsg=null; }

document.getElementById('view').addEventListener('click',e=>{
  if(S.tab!=='leave') return;
  const el=e.target.closest('[data-lv]'); if(!el||el.disabled) return;
  const act=el.dataset.lv, id=el.dataset.id, st=LV.sup, q=st.q;
  switch(act){
    case 'csrTab': LV.csr.tab=id; break;
    case 'calNav': { const [y,m]=LV.csr.cal.split('-').map(Number); const d=new Date(y,m-1+Number(id),1); LV.csr.cal=d.getFullYear()+'-'+pad2(d.getMonth()+1); break; }
    case 'csrAskCancel': LV.csr.cancelId=id; break;
    case 'csrKeep': LV.csr.cancelId=null; break;
    case 'csrConfirmCancel': {
      const d=DB.leaveDays.find(x=>x.id===LV.csr.cancelId);
      if(d){ d.status='Canceled'; d.decidedBy=csr(d.csrId).name; d.decidedOn=todayISO(); toast('Your '+d.type+' day on '+mdy(d.date)+' was cancelled.','success'); }
      LV.csr.cancelId=null; break;
    }
    case 'submit': {
      const role=isSup()?'supervisor':'csr', c=isSup()?csr(st.pick):csr(S.user), f=lvFormFor();
      const res=lvSubmit(f,c,role);
      if(isSup()){ st.formMsg=res.html; if(res.ok){ st.form=lvDefaultForm(); toast('Leave recorded and approved for '+c.name+'.','success'); } }
      else { LV.csr.msg=res.html; if(res.ok){ LV.csr.form=lvDefaultForm(); LV.csr.tab='requests'; toast('Request submitted. It is now waiting on '+DB.supervisor.name+'.','success'); } }
      break;
    }
    case 'supTop': st.top=id; q.msg=null; q.detail=null; break;
    case 'supPane': st.pane=id; break;
    case 'supTypeCycle': st.type=lvNextType(st.type); break;
    case 'supClear': st.search=''; st.fn='ALL'; st.type='ALL'; break;
    case 'pick': if(st.pick!==id){ st.pick=id; st.sel.clear(); st.msg=null; st.form=null; st.formMsg=null; } break;
    case 'supApprove': case 'supDeny': {
      const r=lvDecide([...st.sel], act==='supApprove'?'approve':'deny'); st.msg=r.html; st.sel.clear(); break;
    }
    case 'supAskCancel': st.cancelId=id; break;
    case 'staffKeep': st.cancelId=null; break;
    case 'staffConfirmCancel': { const r=lvDecide([st.cancelId],'cancel'); st.msg=r.html; st.cancelId=null; break; }
    case 'qSort': if(q.sort===id) q.dir=-q.dir; else { q.sort=id; q.dir=1; } break;
    case 'qTypeCycle': q.type=lvNextType(q.type); break;
    case 'qClear': q.search=''; q.status='Pending'; q.fn='ALL'; q.type='ALL'; break;
    case 'qClearSel': q.sel.clear(); q.msg=null; break;
    case 'qBulk': { const r=lvDecide([...q.sel],id); q.msg=r.html; q.sel.clear(); break; }
    case 'qOpen': q.detail=id; break;
    case 'qClose': q.detail=null; break;
    case 'qDetailAct': { const r=lvDecide([q.detail],id); q.msg=r.html; q.detail=null; break; }
    default: return;
  }
  lvRerender();
});

document.getElementById('view').addEventListener('keydown',e=>{
  if(S.tab!=='leave'||(e.key!=='Enter'&&e.key!==' ')) return;
  const el=e.target.closest('[data-lv][role="tab"],[data-lv][role="option"]'); if(!el) return;
  e.preventDefault(); el.click();
});

document.getElementById('view').addEventListener('input',e=>{
  if(S.tab!=='leave') return;
  const el=e.target, fld=el.dataset&&el.dataset.lvField; if(!fld) return;
  if(fld==='comment'){ const f=lvFormFor(); if(f) f.comment=el.value; return; }
  if(fld==='supSearch'||fld==='qSearch'){
    if(fld==='supSearch') LV.sup.search=el.value; else LV.sup.q.search=el.value;
    const pos=el.selectionStart; lvRerender();
    const again=document.querySelector('[data-lv-field="'+fld+'"]'); if(again){ again.focus(); try{ again.setSelectionRange(pos,pos); }catch(_){} }
  }
});

document.getElementById('view').addEventListener('change',e=>{
  if(S.tab!=='leave') return;
  const el=e.target, fld=el.dataset&&el.dataset.lvField; if(!fld) return;
  const st=LV.sup, q=st.q, f=lvFormFor();
  switch(fld){
    case 'start': f.start=el.value; if(f.start&&(!f.end||f.end<f.start)) f.end=f.start; lvClearMsgs(); break;
    case 'end': f.end=el.value; lvClearMsgs(); break;
    case 'type': f.type=el.value; lvClearMsgs(); break;
    case 'portion': f.portion=el.value; lvClearMsgs(); break;
    case 'sat': f.sat=el.value==='Yes'; lvClearMsgs(); break;
    case 'sun': f.sun=el.value==='Yes'; lvClearMsgs(); break;
    case 'satSw': f.sat=el.checked; lvClearMsgs(); break;
    case 'sunSw': f.sun=el.checked; lvClearMsgs(); break;
    case 'exception': f.exception=el.checked; lvClearMsgs(); break;
    case 'csrShowAll': LV.csr.showAll=el.checked; break;
    case 'supShowAll': st.showAll=el.checked; break;
    case 'supFn': st.fn=el.value; break;
    case 'supPickDay': if(el.checked) st.sel.add(el.dataset.id); else st.sel.delete(el.dataset.id); st.msg=null; break;
    case 'ovFrom': st.ov.from=el.value||todayISO(); break;
    case 'ovType': st.ov.type=el.value; break;
    case 'ovFn': st.ov.fn=el.value; break;
    case 'qStatus': q.status=el.value; q.sel.clear(); break;
    case 'qFn': q.fn=el.value; break;
    case 'qTick': if(el.checked) q.sel.add(el.dataset.id); else q.sel.delete(el.dataset.id); q.msg=null; break;
    case 'qHead': lvQueueRows().filter(lvQueueSelectable).forEach(r=>{ if(el.checked) q.sel.add(r.id); else q.sel.delete(r.id); }); q.msg=null; break;
    default: return;
  }
  lvRerender();
});
