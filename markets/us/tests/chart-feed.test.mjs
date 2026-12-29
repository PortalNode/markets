import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import vm from 'node:vm';
import worker,{normalize} from '../worker/chart/index.mjs';
const source=p=>read(new URL('../'+p,import.meta.url),'utf8');
const ctx=vm.createContext({window:{},structuredClone,localStorage:{getItem:()=>null},Date,AbortController,AbortSignal,Intl});
for(const file of ['market-time.js','chart-feed.js','company-chart.js'])vm.runInContext(source(file),ctx);
const f=ctx.window.ChartFeed,c=ctx.window.CompanyChart.calc;
const bar=(t,p=100,v=33)=>[t,p,p+1,p-1,p,v];
const unix=d=>Date.parse(d)/1000;
const start=f.start('2026-03-06');
test('US open and candle projection follow New York DST across a weekend',()=>{
  assert.equal(start,unix('2026-03-06T14:30Z'));
  const mon=unix('2026-03-09T13:30Z');
  assert.equal(f.start('2026-03-09'),mon);
  assert.equal(f.hm(mon),'09:30');
  for(const [id,step] of Object.entries(f.steps)){
    const count=Math.ceil(23400/step);
    assert.equal(c.addPeriods(start,count,id),mon);
    assert.equal(c.periodsBetween(start,mon,id),count);
  }
  assert.equal(c.addPeriods('2026-03-06',1,'w'),'2026-03-09');
  assert.equal(c.addPeriods('2026-11-25',1,'d'),'2026-11-27');
  assert.equal(f.day(unix('2026-03-09T03:59Z')),'2026-03-08');
  assert.match(c.crosshairDate(mon,'1m'),/09:30/);
});
test('regular session candles ignore extended hours, duplicate ticks and phantom closing rows',()=>{
  const rows=[bar(start-60),bar(start),bar(start,55),bar(start+300,103),bar(start+900),bar(start+23340),bar(start+23400),bar(start+86400)];
  const list=f.aggregate(rows,'15m');
  assert.deepEqual({...list[0]},{time:start,open:100,high:104,low:99,close:103,volume:66});
  assert.equal(list.length,3);
  assert.equal(f.aggregate(rows,'4h').length,2);
  assert.equal(f.hm(f.aggregate(rows,'1m').at(-1).time),'15:59');
});
test('early closes and US holidays are respected',()=>{
  const t=f.start('2026-11-27');
  assert.equal(f.countdown('1m',f.start('2026-11-26')),'');
  assert.match(f.countdown('4h',t+12530),/00:01:10/);
  assert.equal(f.countdown('d',t+12600),'');
  assert.equal(f.advance(t,210,60),f.start('2026-11-30'));
  assert.equal(f.countdown('1m',f.start('2027-01-01')),'');
});
test('daily settlement wins over provisional or invalid candles',()=>{
  const q={bars:[bar(start)],asOf:start+300};
  assert.equal(f.provisional(q,'2026-03-06'),null);
  assert.equal(f.provisional(q,'2026-03-05').time,'2026-03-06');
  assert.equal(f.provisional({...q,asOf:start+86400},'2026-03-05'),null);
  assert.equal(f.provisional({...q,bars:[[start,1,5,4,9,10]]},'2026-03-05'),null);
});
test('worker verifies exchange, ticker, currency and OHLC. SPX is the index, not SPY',async()=>{
  const result={meta:{symbol:'^GSPC',exchangeTimezoneName:'America/New_York',currency:'USD',regularMarketTime:start+23401,dataGranularity:'1m'},
    timestamp:[start,start+23400],indicators:{quote:[{open:[1,1],high:[3,3],low:[1,1],close:[2,2],volume:[20,0]}]}};
  const body={chart:{result:[result]}}, check=()=>normalize(body,'SPX','1m',start+23410);
  assert.deepEqual(check().bars,[[start,1,3,1,2,20]]);
  assert.throws(()=>normalize(body,'SPY','1m',start+23410));
  assert.throws(()=>normalize(body,'SPX','5m',start+23410));
  result.meta.currency='SAR';assert.throws(check);
  result.meta.currency='USD';result.meta.exchangeTimezoneName='Asia/Riyadh';assert.throws(check);
  for(const q of ['symbol=2222&interval=5m','symbol=NVDA&interval=bad','interval=1m']){
    assert.equal((await worker.fetch(new Request('https://example.org/bars?'+q))).status,400);
  }
});
test('the fallback is restricted to the requested US instrument and never fakes one-minute bars',async()=>{
  const list=[];
  ctx.fetch=async url=>{list.push(url);return url.startsWith('https:')?{ok:false}:{ok:true,json:()=>JSON.parse(source('intraday/AAPL.json'))};};
  const signal=new AbortController().signal;
  await assert.rejects(f.load('AAPL','1m',signal));
  assert.equal(list.length,2);
  assert.ok(list.every(url=>url.includes('markets-us-charts.')&&url.includes('interval=1m')));
  assert.ok((await f.load('AAPL','5m',signal)).fallback);
  await assert.rejects(f.load('MSFT','5m',signal));
});
test('all chart pages load the feed in order and English company search survives',()=>{
  for(const name of ['technical-analysis','company'])assert.match(source(name+'.html'),/market-time\.js[\s\S]*chart-feed\.js[\s\S]*company-chart\.js/);
  assert.equal(c.searchStocks([{symbol:'AAPL',name:'آبل',en:'Apple Inc.'}],'apple')[0].symbol,'AAPL');
  assert.equal(ctx.window.CompanyChart.indexEntry.symbol,'SPX');
});
