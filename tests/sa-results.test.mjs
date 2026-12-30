import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {latestYearToDateColumns} from '../site/sa/latest-results.mjs';
import {validateQuarterly,sumQuarters,buildPeriodColumns,renderPeriodTable} from '../site/sa/quarterly-periods.mjs';
const root='site/sa/',read=f=>JSON.parse(readFileSync(root+f,'utf8'));
const find=(file,sym)=>read(file+'.json').companies.find(c=>c.symbol===sym);
test('Yamamah FY 2026, original FY 2025, official year to date and derived Q4 remain distinct',()=>{
  const a=find('industrial-financials','1304'),q=find('industrial-quarterly-financials','1304');
  const year=y=>a.years.find(r=>r.year===y).values;
  assert.equal(year(2025).grossIncome,201.01);
  if(a.annualReports?.[2026]?.correction)return;
  const row=read('earnings-calendar/1304.json').recs.find(r=>r.pe==='2026-09-30');
  assert.equal(row.np,202.32);
  assert.equal(row.yoy,238.97);
  assert.equal(a.annualReports[2026].previous.grossIncome,197.56);
  assert.equal(a.annualReports[2026].changes.netProfit,238.97);
  assert.equal(year(2026).revenue,2099.28);
  assert.equal(year(2026).netProfit,202.32);
  assert.equal(year(2026).eps,3.98);
  assert.equal(q.fiscalYearEnd,9);
  assert.equal(q.quarters['2026Q4'].netProfit,54.137);
  assert.equal(q.quarters['2026Q4'].eps,1.07);
  assert.equal(q.estimatedEps['2026Q4'].shares,50800000);
  assert.equal(q.quarters['2026Q4'].epsBeforeExceptional,undefined);
  for(const view of ['4','seq']){
    const columns=buildPeriodColumns(q,'q',view);
    assert.equal(columns.find(c=>c.id==='2026Q4').values.eps,1.07);
    const html=renderPeriodTable(a,columns,{sequential:view==='seq'});
    assert.match(html.split('data-metric="eps"')[1].split('</tr>')[0],/>1[.]07</);
  }
  assert.equal(sumQuarters(q,2026,3).eps,2.92);
  assert.equal(sumQuarters(q,2026,4).eps,3.98);
  if(q.filing.key==='2026Q4'){
    const last=latestYearToDateColumns(q,sumQuarters).at(-1);
    assert.equal(last.values.netProfit,202.32);
    assert.equal(read('financial-map.json').announced['1304'].eps,3.98);
  }
});
test('every Saudi page validates, every historic financial period is preserved',async()=>{
  const all=new Set(),index=read('market-index.json');
  for(const file of readdirSync(root).filter(f=>f.endsWith('-financials.json'))){
    const original=read('archive/'+file),data=read(file),quarterly=file.includes('-quarterly-');
    const slug=file.split('-financials')[0];
    if(quarterly)validateQuarterly(data);
    else{
      const m=await import('../site/sa/'+(slug==='banks'?'bank':slug)+'-metrics.mjs');
      m.validateDataset(data);
    }
    const companies=data.companies||data.banks;
    for(const before of original.companies||original.banks){
      const after=companies.find(c=>c.symbol===before.symbol);
      assert.ok(after,before.symbol);all.add(before.symbol);
      if(quarterly){
        for(const [k,v] of Object.entries(before.quarters)){
          assert.ok(after.quarters[k]);
          if(!after.filing?.correction&&v.netProfit!=null)assert.deepEqual(after.quarters[k],v);
        }
      }else for(const row of before.years){
        const saved=after.years.find(r=>r.year===row.year);
        assert.ok(saved);
        if(!after.annualReports?.[row.year]?.correction&&row.values.netProfit!=null)assert.deepEqual(saved,row);
      }
      if(after.filing)assert.equal(index.reports[after.symbol].period,after.filing.key);
    }
  }
  assert.ok(all.size>=272);
  assert.ok(index.disclosures.applied>=200);
});
