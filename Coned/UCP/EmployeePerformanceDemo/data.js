/* Fake in-memory data for the Unified CSR Portal demo.
   Every name, number and note here is fictional. Nothing is saved: a page
   reload (or the Reset demo button) regenerates the same starting data.
   Dates are generated relative to today so the demo always looks current. */

/* ---------- Date helpers (local dates as YYYY-MM-DD strings) ---------- */
function pad2(n){ return String(n).padStart(2,'0'); }
function toISO(d){ return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate()); }
function fromISO(s){ const [y,m,d]=s.split('-').map(Number); return new Date(y,m-1,d); }
function addDays(s,n){ const d=fromISO(s); d.setDate(d.getDate()+n); return toISO(d); }
function todayISO(){ return toISO(new Date()); }
function isWeekend(s){ const g=fromISO(s).getDay(); return g===0||g===6; }
function eachDay(start,end){ const out=[]; let d=start; while(d<=end){ out.push(d); d=addDays(d,1); } return out; }
function nextWeekday(s){ let d=s; while(isWeekend(d)||isClosedDay(d)||isCompanyClosed(d)) d=addDays(d,1); return d; }
function mdy(s){ return s.slice(5,7)+'/'+s.slice(8,10)+'/'+s.slice(0,4); }
function mdyShort(s){ return s.slice(5,7)+'/'+s.slice(8,10)+'/'+s.slice(2,4); }
function lastFirst(name){ const i=name.lastIndexOf(' '); return i<0?name:name.slice(i+1)+', '+name.slice(0,i); }
function ymOf(s){ return Number(s.slice(0,4))*100+Number(s.slice(5,7)); }

/* ---------- Scoring model (fictional thresholds) ---------- */
// dir 'up' = higher is better. cuts = [band2 start, band3 start, band4 start].
const METRICS=[
  {key:'Agreement Compliance', header:'Agreement Compliance', unit:'%',        card:'Percent',          dir:'up',   cuts:[85,90,95],    dec:1, mean:92,  sd:4,   weight:15},
  {key:'Call Obs',             header:'Call Obs',             unit:'%',        card:'Percent',          dir:'up',   cuts:[80,88,95],    dec:1, mean:90,  sd:5,   weight:15},
  {key:'Call Work',            header:'Call Work (sec/call)', unit:'sec/call', card:'Seconds per call', dir:'down', cuts:[60,45,30],    dec:0, mean:41,  sd:10,  weight:10},
  {key:'CPH',                  header:'CPH',                  unit:'calls/hr', card:'Calls per hour',   dir:'up',   cuts:[7,8.5,10],    dec:2, mean:9,   sd:1.1, weight:15},
  {key:'Hold',                 header:'Hold (sec/call)',      unit:'sec/call', card:'Seconds per call', dir:'down', cuts:[60,40,25],    dec:0, mean:34,  sd:11,  weight:10},
  {key:'Talk',                 header:'Talk (sec/call)',      unit:'sec/call', card:'Seconds per call', dir:'down', cuts:[480,400,330], dec:0, mean:385, sd:50,  weight:10},
  {key:'Unavailable',          header:'Unavailable (sec/call)',unit:'sec/call',card:'Seconds per call', dir:'down', cuts:[45,30,20],    dec:0, mean:27,  sd:9,   weight:10},
  {key:'FCR',                  header:'FCR',                  unit:'%',        card:'Percent',          dir:'up',   cuts:[70,78,85],    dec:1, mean:80,  sd:6,   weight:15}
];
const METRIC_BANDS=['','Unsatisfactory','Needs Improvement','Satisfactory','Exceeds'];
const OVERALL_BANDS=['','Unsatisfactory','Needs Improvement','Satisfactory','Exceeds','Superior'];
const EXCEPTIONS=['No Exception','Leave of absence','Training','Other'];

function metricScore(i,v){
  if(v==null) return null;
  const m=METRICS[i], c=m.cuts;
  if(m.dir==='up') return v>=c[2]?4:v>=c[1]?3:v>=c[0]?2:1;
  return v<=c[2]?4:v<=c[1]?3:v<=c[0]?2:1;
}
function overallFromScores(scores){
  let s=0,w=0;
  scores.forEach((x,i)=>{ if(x!=null){ s+=x*METRICS[i].weight; w+=METRICS[i].weight; } });
  return w? s/w : null;
}
function overallBand(v){
  if(v==null) return 0;
  return v>=3.5?5:v>=3.0?4:v>=2.5?3:v>=1.75?2:1;
}

/* ---------- Leave model (mirrors the portal's Leave Request tab) ----------
   Leave is stored per DAY, like the portal's LeaveRequestDetail rows: one
   record per date, each with its own status, grouped by a request number. */
const LEAVE_TYPES=['Vacation','Diversity','Carry Over'];
const LEAVE_LABEL={'Vacation':'Vacation (days)','Diversity':'Diversity (days)','Carry Over':'Carry-Over (days)'};
const DAY_PORTIONS=['Full Day','Half Day'];
// Function allotment: seats per day for each function (weekends have one seat).
const FUNCTION_CAPACITY={'Day CSR':3,'Walk In CSR':2};
const WEEKEND_CAPACITY=1;

function holidaysFor(year){
  const nov1=new Date(year,10,1), thu=1+((4-nov1.getDay()+7)%7);
  const may31=new Date(year,4,31), sep1=new Date(year,8,1);
  return [
    [year+'-01-01','New Year’s Day'],
    [year+'-05-'+pad2(31-((may31.getDay()+6)%7)),'Memorial Day'],
    [year+'-07-04','Independence Day'],
    [year+'-09-'+pad2(1+((8-sep1.getDay())%7)),'Labor Day'],
    [year+'-11-'+pad2(thu+21),'Thanksgiving Day'],
    [year+'-12-25','Christmas Day']
  ];
}
function holidayName(s){ const h=holidaysFor(Number(s.slice(0,4))).find(x=>x[0]===s); return h?h[1]:null; }
// Company Closed days: the calendar is closed and requests that include them are refused.
function companyClosedFor(year){ return [year+'-12-24']; }
function isCompanyClosed(s){ return companyClosedFor(Number(s.slice(0,4))).includes(s); }
// Kept for the performance side and older helpers.
function isClosedDay(s){ return !!holidayName(s); }

function capacityFor(fn,s){ return isWeekend(s)? WEEKEND_CAPACITY : (FUNCTION_CAPACITY[fn]||2); }
function portionAmount(p){ return p==='Full Day'?1:0.5; }

/* ---------- Seeded generator ---------- */
function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }

function buildDemoData(){
  const rnd=mulberry32(20261207);
  const r=(a,b)=>a+rnd()*(b-a);
  const ri=(a,b)=>Math.floor(r(a,b+1));
  const pick=arr=>arr[Math.floor(rnd()*arr.length)];
  const gauss=()=>{ let u=0,v=0; while(!u)u=rnd(); while(!v)v=rnd(); return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v); };
  const today=todayISO();
  const year=Number(today.slice(0,4));

  const supervisor={id:'sup1', name:'Daniel Brooks', title:'Supervisor', section:'Northern Call Center'};
  const people=[
    ['Maria Lopez','Day CSR',0.9],    ['James Carter','Day CSR',-0.4],   ['Aisha Patel','Walk In CSR',1.3],
    ['Kevin OBrien','Day CSR',-1.1],  ['Sofia Ramirez','Day CSR',0.4],   ['Marcus Johnson','Walk In CSR',0.1],
    ['Emily Chen','Day CSR',1.0],     ['Andre Williams','Day CSR',-0.7], ['Rachel Kim','Walk In CSR',0.6],
    ['Tyler Nguyen','Day CSR',-0.2]
  ];
  const csrs=people.map((p,i)=>({
    id:'csr'+(i+1), empNum:String(10001+i), name:p[0], function:p[1], skill:p[2], trend:r(-0.06,0.12),
    supervisorId:supervisor.id, section:supervisor.section,
    startYear: year-ri(1,14),
    ent:{Vacation: [15,15,20,15,20,15,25,15,20,15][i], Diversity:2, 'Carry Over':[3,0,5,0,2,0,5,1,0,2][i]}
  }));
  csrs[3].name='Kevin O’Brien';

  /* Monthly performance tracks: the 12 complete months before this one. */
  const months=[];
  for(let k=12;k>=1;k--){ const d=new Date(year,Number(today.slice(5,7))-1-k,1); months.push(d.getFullYear()*100+d.getMonth()+1); }
  const tracks=[];
  csrs.forEach(c=>{
    months.forEach((ym,mi)=>{
      const lift=c.skill+c.trend*mi*0.8;
      const values=METRICS.map(m=>{
        const sign=m.dir==='up'?1:-1;
        let v=m.mean+sign*lift*m.sd*0.75+gauss()*m.sd*0.45;
        if(m.unit==='%') v=Math.min(99.8,v);
        v=Math.max(m.dir==='up'?m.mean*0.6:m.mean*0.35,v);
        return Number(v.toFixed(m.dec));
      });
      const scores=values.map((v,i)=>metricScore(i,v));
      const overall=Number(overallFromScores(scores).toFixed(2));
      const recent=mi>=months.length-2;
      const signed= !recent || rnd()<0.35;
      const y=Math.floor(ym/100), mo=ym%100;
      const sDate=toISO(new Date(y,mo,ri(3,14)));
      tracks.push({
        id:'t-'+c.id+'-'+ym, csrId:c.id, ym, values, scores, overall, band:overallBand(overall),
        review:{
          signed, date: signed? (sDate>today?today:sDate):null, by: signed? supervisor.name:null,
          override: signed && rnd()<0.05 ? Math.min(5,overallBand(overall)+1) : null,
          exception: 0,
          comments: signed? pick(['Solid month. Keep the hold times down.','Great customer feedback this month.','Discussed call wrap-up and after-call work.','Consistent performance, on track for goals.','Reviewed call observations together; good progress.']) : ''
        }
      });
    });
  });
  // One exception month for realism
  const ex=tracks.find(t=>t.csrId==='csr8'&&t.ym===months[4]); if(ex){ ex.review.exception=1; }

  /* Employee interactions */
  const INTX_TYPES=['Late Slip','Coaching','Feedback','Compliment','Customer Compass'];
  const intxNotes={
    'Late Slip':['Logged in 9 minutes after shift start.','Late return from lunch break (12 min).','Logged in 6 minutes late, traffic delay.'],
    'Coaching':['Walked through the payment arrangement script and when to offer it.','Reviewed hold etiquette: ask permission, check back every 60 seconds.','Coached on reducing after-call work with better note templates.','Side-by-side on a high-bill complaint; practiced empathy statements.'],
    'Feedback':['Monthly one-on-one: discussed goals for next quarter.','Shared quality review results; strong opening and closing.','Talked about schedule adherence over the past two weeks.'],
    'Compliment':['Customer called back to thank them for resolving a billing issue in one call.','Recognized by a customer for patience on a long service request.','Customer survey: "Most helpful rep I have spoken with."'],
    'Customer Compass':['Helped a teammate with a tricky move-in, move-out request.','Always willing to take overflow calls when the queue spikes.','Shared a great tip on the new outage lookup screen.']
  };
  const interactions=[];
  let iid=1;
  const startDate=toISO(new Date(Math.floor(months[0]/100),(months[0]%100)-1,1));
  csrs.forEach(c=>{
    const n=ri(4,11);
    for(let k=0;k<n;k++){
      const type= c.skill<-0.5 && rnd()<0.35 ? pick(['Late Slip','Coaching']) : pick(INTX_TYPES);
      let date=addDays(startDate,ri(0,360)); if(date>today) date=addDays(today,-ri(1,20));
      const peer=pick(csrs.filter(x=>x.id!==c.id)).name;
      interactions.push({
        id:'i'+(iid++), csrId:c.id, type, date,
        by: type==='Customer Compass'? peer : type==='Compliment' && rnd()<0.5 ? 'Customer survey' : supervisor.name,
        notes: pick(intxNotes[type]),
        status: type==='Late Slip' ? (rnd()<0.7?'Response received':'Awaiting response') : null
      });
    }
  });

  /* Leave: one record per day, grouped under a request number (LR-...). */
  const leaveDays=[]; let reqSeq=4100, dayId=1;
  const addReq=(csrId,type,dates,portion,status,extra)=>{
    const ex=extra||{};
    const reqNo='LR-0000'+(reqSeq++);
    let submitted=ex.submitted||addDays(dates[0],-ri(7,30)); if(submitted>today) submitted=addDays(today,-ri(1,5));
    let decidedOn=null; if(status!=='Pending'){ decidedOn=addDays(submitted,ri(0,2)); if(decidedOn>today) decidedOn=today; }
    dates.forEach(d=>leaveDays.push({id:'D'+(dayId++),reqNo,csrId,type,date:d,portion:portion||'Full Day',status,
      submitted,decidedBy:status==='Pending'?null:(ex.decidedBy||supervisor.name),decidedOn,comment:ex.comment||'',reason:ex.reason||'',
      exception:false,reqStart:dates[0],reqEnd:dates[dates.length-1]}));
  };
  const weekdaysFrom=(start,n)=>{ const out=[]; let d=nextWeekday(start); while(out.length<n){ out.push(d); d=nextWeekday(addDays(d,1)); } return out; };
  const yearStart=year+'-01-02';
  csrs.forEach((c,i)=>{
    // Taken earlier this year
    const takenCount=ri(2,4);
    for(let k=0;k<takenCount;k++){
      const s=nextWeekday(addDays(yearStart,ri(10,300)));
      if(s>=today) continue;
      const type=k===0&&rnd()<0.4?'Diversity':(c.ent['Carry Over']&&k===1?'Carry Over':'Vacation');
      const n=type==='Vacation'?pick([1,1,2,3]):1;   // keeps every balance non-negative
      addReq(c.id,type,weekdaysFrom(s,n).filter(d=>d<today),n>1?'Full Day':pick(DAY_PORTIONS),'Approved');
    }
    // Scheduled (approved, upcoming)
    if(i%2===0) addReq(c.id,'Vacation',[nextWeekday(addDays(today,ri(18,45)))],'Full Day','Approved');
  });
  // A full day for Day CSRs (3 of 3 seats) and a day with one seat left, so the capacity rules show.
  const busy=nextWeekday(addDays(today,12));
  ['csr2','csr4','csr7'].forEach(id=>addReq(id,'Vacation',[busy],'Full Day','Approved'));
  const tight=nextWeekday(addDays(busy,3));
  ['csr2','csr10'].forEach(id=>addReq(id,'Vacation',[tight],'Full Day','Approved'));
  // This week, so the Overview's first seven days are not empty.
  const thisWeek=nextWeekday(today);
  addReq('csr6','Vacation',[thisWeek],'Full Day','Approved');
  addReq('csr7','Diversity',[nextWeekday(addDays(today,1))],'Full Day','Approved');
  addReq('csr8','Vacation',[nextWeekday(addDays(today,2))],'Half Day','Approved');
  addReq('csr9','Vacation',weekdaysFrom(addDays(today,2),2),'Full Day','Approved');
  const sat=addDays(today,(6-fromISO(today).getDay()+7)%7||7);
  addReq('csr4','Vacation',[sat],'Full Day','Approved');
  // Pending days waiting on the supervisor
  addReq('csr5','Vacation',weekdaysFrom(addDays(today,8),3),'Full Day','Pending',{submitted:addDays(today,-2),comment:'Family trip.'});
  addReq('csr10','Diversity',[nextWeekday(addDays(today,22))],'Full Day','Pending',{submitted:addDays(today,-1)});
  addReq('csr8','Vacation',[nextWeekday(addDays(tight,1))],'Full Day','Pending',{submitted:today});
  addReq('csr3','Carry Over',[nextWeekday(addDays(today,30))],'Half Day','Pending',{submitted:addDays(today,-3)});
  addReq('csr1','Vacation',[nextWeekday(addDays(today,26))],'Full Day','Pending',{submitted:addDays(today,-1)});
  // History: a denied day and a cancelled day
  addReq('csr10','Vacation',[busy],'Full Day','Denied',{reason:'The team is at capacity that day.'});
  addReq('csr1','Vacation',[nextWeekday(addDays(today,-40))],'Full Day','Canceled',{decidedBy:'Maria Lopez'});
  return {supervisor, csrs, months, tracks, interactions, leaveDays, nextReq:reqSeq, nextDayId:dayId, nextIntxId:iid};
}
