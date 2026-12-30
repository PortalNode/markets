import {test} from 'node:test';
import assert from 'node:assert/strict';
import service,{fromYahoo,fromTV} from '../worker/extended/index.mjs';
const {windows}=globalThis.WaslHours;
const utc=s=>Date.parse(s+'Z')/1000;
const dec29=hhmm=>utc('2026-12-29T'+hhmm);
const {pre,post}=windows(dec29('22:00'));
const t=post.from;
function sample(){
  return {meta:{symbol:'AAPL',currency:'USD',exchangeTimezoneName:'America/New_York',
    dataGranularity:'1m',regularMarketTime:t,regularMarketPrice:110,previousClose:100},
    timestamp:[pre.from,pre.to-60,pre.to,t,t+60,t+120,post.to],
    indicators:{quote:[{close:[101,102,105,110,115,null,555]}]}};
}

test('New York session transitions and overnight selection',()=>{
  const state=n=>{const w=windows(n);return [w.kind,w.active,w.regular,w.pre.date,w.post.date]};
  const today='2026-12-29',yesterday='2026-12-28';
  assert.deepEqual(state(dec29('08:59:59')),['post',false,false,yesterday,yesterday]);
  assert.deepEqual(state(dec29('09:00')),['pre',true,false,today,yesterday]);
  assert.deepEqual(state(dec29('14:30')),['pre',false,true,today,yesterday]);
  assert.deepEqual(state(dec29('21:00')),['post',true,false,today,today]);
  assert.deepEqual(state(utc('2026-12-30T01:00')),['post',false,false,today,today]);
  assert.equal(windows(utc('2026-07-01T20:00')).post.from,utc('2026-07-01T20:00'));
});
test('early close, holiday and weekend use the most recent trading date',()=>{
  const early=windows(utc('2026-12-24T18:00'));
  assert.equal(early.active,true);
  assert.equal(early.post.to,utc('2026-12-24T22:00'));
  for(const n of [25,26,27]){
    const w=windows(utc('2026-12-'+n+'T21:30'));
    assert.equal(w.active,false);
    assert.equal(w.post.date,'2026-12-24');
  }
  assert.equal(windows(utc('2026-12-28T10:00')).pre.baseDate,'2026-12-24');
});
test('pre uses previous close, post uses same-day close and skips empty bars',()=>{
  const a=sample();
  const p=fromYahoo(a,'AAPL',pre,t+120);
  assert.equal(p.price,102);
  assert.equal(p.base,100);
  assert.equal(p.at,pre.to-60);
  const q=fromYahoo(a,'AAPL',post,post.to+5);
  assert.equal(q.price,115);
  assert.equal(q.base,110);
  assert.equal(q.at,t+60);
  assert.ok(Math.abs(q.pct-100*5/110)<1e-9);
  assert.equal(fromYahoo(a,'AAPL',post,t+50),null);
});
test('pre before open uses most recent completed regular market price',()=>{
  const a=sample();
  a.meta.regularMarketTime=globalThis.USMarketTime.close(pre.baseDate);
  assert.equal(fromYahoo(a,'AAPL',pre,pre.from+10).base,110);
  assert.equal(fromYahoo(a,'AAPL',post,t+120),null);
});
test('previous evening can be recovered during next regular session without using new price',()=>{
  const a=sample();
  a.meta.regularMarketTime=utc('2026-12-30T15:00');
  a.meta.regularMarketPrice=200;
  const checked=a.meta.regularMarketTime;
  assert.equal(fromYahoo(a,'AAPL',post,checked),null);
  assert.equal(fromYahoo(a,'AAPL',post,checked,110).base,110);
  assert.equal(fromYahoo(a,'AAPL',post,checked,110).price,115);
});
test('reject mismatched symbol, zone, currency, data interval and future quotes',()=>{
  for(const diff of [{symbol:'MSFT'},{currency:'SAR'},{exchangeTimezoneName:'Asia/Riyadh'},
    {dataGranularity:'1d'},{regularMarketTime:t+600}]){
    const a=sample();Object.assign(a.meta,diff);
    assert.equal(fromYahoo(a,'AAPL',post,t+120),null);
  }
});
test('fallback timestamps identify a session, never the exact trade time',()=>{
  const d=['USD',t,110,pre.from,102,2,t,121,10];
  const q=fromTV({d},post,t+100);
  assert.equal(q.at,null);assert.equal(q.price,121);assert.equal(q.base,110);
  assert.equal(fromTV({d},pre,t+100).base,100);
  for(const i of [6,7,8])assert.equal(fromTV({d:d.with(i,null)},post,t+100),null);
  assert.equal(fromTV({d:d.with(6,t-86400)},post,t+100),null);
  assert.equal(fromTV({d:d.with(8,5)},post,t+100),null);
});
test('sessions service limits origins, routes, methods and parameters',async()=>{
  const request=(path,opts)=>service.fetch(new Request('https://example.org'+path,opts));
  assert.equal((await request('/sessions',{headers:{Origin:'https://example.org'}})).status,403);
  assert.equal((await request('/sessions?symbol=MSFT')).status,400);
  assert.equal((await request('/sessions',{method:'POST'})).status,400);
  assert.equal((await request('/other')).status,400);
});
