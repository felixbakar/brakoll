import test from 'node:test';
import assert from 'node:assert/strict';
import { occurrences, applyTerm, lastHandled, nextOpen, toAutoSettle } from '../../src/core/bills.ts';
import { forecast, summarize, billAccount, insights, yearReview, pace } from '../../src/core/economy.ts';
import { readData } from '../../src/core/validate.ts'; import { addDays, isISO } from '../../src/core/dates.ts';
import { makeBackup, openBackup } from '../../src/core/backup.ts'; import { packBills, unpackBills } from '../../src/core/share.ts';
let seed=7; const r=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff}; const ri=(a,b)=>a+Math.floor(r()*(b-a+1)); const pick=a=>a[ri(0,a.length-1)];
const problems = []; const fail = (m) => problems.push(m);

// Random economies: money must add up, months must not overlap, and history must never change.
test('150 random economies add up', async () => {
for (let k=0;k<150;k++) {
  const today=addDays('2026-01-01',ri(0,1200)); const bills=[];
  for (let i=0;i<ri(1,8);i++) { const share=pick([100,100,50,30]); bills.push({id:'b'+i,createdAt:1,updatedAt:1,kind:pick(['bill','bill','bill','income']),name:'N'+i,category:pick(['el','mat','boende']),method:pick(['manual','autogiro','card','swish','efaktura']),autoMark:r()<.4,variable:r()<.4,share,payer:share<100&&r()<.5?'other':'me',terms:[{start:addDays(today,ri(-500,100)),unit:pick(['month','month','week','once']),every:pick([1,1,2,3,6,12]),eom:r()<.1,amount:ri(0,900000)}],end:r()<.1?addDays(today,ri(-100,200)):null}); }
  let d=readData({bills,settings:{periodDay:ri(1,28),balance:{amount:ri(-1e5,3e6),date:addDays(today,-ri(0,40)),at:5},dailySpend:ri(0,30000)}}).data; let recs=new Map();
  for (const o of occurrences(d.bills,recs,addDays(today,-400),today,today)) if (r()<.7) recs.set(o.id,{id:o.id,billId:o.bill.id,nominal:o.nominal,createdAt:1,updatedAt:1,status:pick(['paid','paid','paid','skipped',null]),paidOn:addDays(o.due,ri(-5,5)),amount:r()<.9?o.amount:null,due:r()<.1?addDays(o.due,ri(-20,20)):null});
  recs=new Map(recs);
  // a price change in the middle of life
  const b=d.bills[0], h=lastHandled(b,recs), nx=nextOpen(b,recs,today); if (nx) { const before=[...recs.values()].filter(x=>x.billId===b.id&&x.status==='paid'&&x.amount!=null).map(x=>x.id+x.amount).sort().join(); d={...d,bills:[{...b,terms:applyTerm(b,{...b.terms.at(-1),start:nx.nominal,amount:12345},h)},...d.bills.slice(1)]}; const after=occurrences([d.bills[0]],recs,addDays(today,-900),addDays(today,900),today).filter(o=>o.status==='paid'&&o.rec.amount!=null).map(o=>o.id+o.amount).sort().join(); if(before!==after) fail('history changed '+k); }
  const months=[]; for(let m=-3;m<=3;m++){ const base=new Date(today+'T00:00:00Z'); base.setUTCDate(1); base.setUTCMonth(base.getUTCMonth()+m); months.push(base.toISOString().slice(0,7)); }
  const ids=new Set(); let prevTo=null;
  for (const key of months) { const s=summarize(d,recs,key,today); if (prevTo && addDays(prevTo,1)!==s.from) fail('gap between months'); prevTo=s.to; if (s.billPaid+s.billLeft!==s.billTotal||!Number.isInteger(s.left)) fail('sum '+key); for (const o of [...s.bills,...s.incomes]) { if (ids.has(o.id)) fail('twice '+o.id); ids.add(o.id); if(!isISO(o.due)||!isISO(o.payBy)) fail('date'); }}
  const f=forecast(d,recs,today,90); if (!f || f.points.some(p=>!Number.isInteger(p.balance)) || f.points.length!==91) fail('forecast '+k);
  const flow=f.points.reduce((a,p)=>a+p.events.reduce((x,e)=>x+e.amount,0),0)-90*d.settings.dailySpend; if (f.start+flow!==f.points.at(-1).balance) fail('forecast sum');
  const again=toAutoSettle(d.bills,recs,today); const r2=new Map(recs); for(const o of again) r2.set(o.id,{...(recs.get(o.id)??{id:o.id,billId:o.bill.id,nominal:o.nominal,createdAt:1,updatedAt:1}),status:'paid',paidOn:o.payBy,amount:o.amount,due:o.due}); if (toAutoSettle(d.bills,r2,today).length) fail('autosettle not stable');
  billAccount(d,recs,today); insights(d,recs,today,{kr:String,date:String}); yearReview(d,recs,today.slice(0,4),today); pace(d,today);
  if (k%40===0) { d.recs=[...recs.values()]; const t=await makeBackup(d,[],k%80?'x':'',new Date()); const o=await openBackup(t,k%80?'x':''); if (JSON.stringify(readData(o.data).data)!==JSON.stringify(readData(d).data)) fail('backup differs'); const c=await packBills(d.bills.map(b=>({bill:b,next:b.terms[0].start}))); if ((await unpackBills(c))?.length!==d.bills.length) fail('link'); }
}
assert.deepEqual(problems.slice(0, 5), []);
});
