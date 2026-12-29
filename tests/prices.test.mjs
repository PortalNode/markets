import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {normalize,saBar} from '../quote-worker/index.mjs';

const source=readFileSync('site/market-prices.js','utf8');
const time=Date.parse('2026-03-03T15:05:00Z')/1000;
function stream(market, closes, quotes) {
  const window={};
  const document={currentScript:{dataset:{market}},addEventListener(){}};
  const fetch=async url=>({ok:true,json:async()=>url==='chart-closes.json'?{market,closes}:{market,quotes}});
  vm.runInNewContext(source,{window,document,fetch,AbortSignal,console,setTimeout,clearTimeout});
  return window.MarketPrices;
}
test('worker rejects other listings, currencies, time zones and future trades',()=>{
  const meta={symbol:'^GSPC',currency:'USD',exchangeTimezoneName:'America/New_York',
    dataGranularity:'1d',regularMarketTime:time,regularMarketPrice:10.157};
  const quote=fields=>normalize({response:[{meta:{...meta,...fields}}]},'us','SPX',time);
  assert.equal(quote({}).price,10.16);
  for(const change of [{symbol:'SPY'},{currency:'SAR'},{exchangeTimezoneName:'Asia/Riyadh'},
    {regularMarketTime:time+120},{regularMarketPrice:null}]) assert.equal(quote(change),null);
});
test('Saudi supplemental quote requires a complete dated daily candle',async()=>{
  const row={s:'TADAWUL:1325',d:[time,10,12,9,11,25,'SAR','delayed_streaming_900',1]};
  const q=saBar(row,time+420);
  assert.equal(q.daily[4],q.price);
  const s=stream('sa',{},[q]), stock={symbol:'1325'};
  await s.quotes(['1325']);
  assert.ok(s.apply(stock));
  assert.equal(stock.price,11);
  assert.equal(stock.priceTimestamp,null);
  assert.match(s.label(stock),/TradingView/);
  row.d[2]=9;
  assert.equal(saBar(row,time),null);
});
for (const [market,ticker,index,other] of [['sa','2222','TASI','AAPL'],['us','AAPL','SPX','2222']]) {
  test(market+' generated closing prices come directly from daily charts',()=>{
    const root='site/'+market+'/';
    const {closes}=JSON.parse(readFileSync(root+'chart-closes.json'));
    assert.ok(Object.keys(closes).length>200);
    for(const [symbol,[date,price]] of Object.entries(closes)){
      const f=JSON.parse(readFileSync(root+'ohlc/'+symbol+'.json'));
      assert.ok(date<=f.officialThrough);
      assert.equal(f.c[f.d.indexOf(date)],price);
    }
    assert.ok(closes[index]);
    assert.equal(closes[other],undefined);
  });
  test(market+' delayed prices, session changes, stale results and the real index',async()=>{
    const asOf=market==='sa'?time-4*3600:time;
    const s=stream(market,{[ticker]:['2026-03-02',100,90]},[
      {symbol:ticker,asOf,price:104,prev:101},{symbol:index,asOf,price:202,prev:200},
      {symbol:other,asOf,price:12}
    ]);
    const stock={symbol:ticker,price:100,priceDate:'2026-03-02',eps:2};
    const data={sectors:[{stocks:[stock]}],marketSummary:{},priceSource:{}};
    await s.quotes([ticker,index]);
    s.applySnapshot(data);
    assert.equal(stock.price,104); assert.equal(stock.pe,52); assert.equal(stock.day,4);
    assert.equal(data.marketSummary.value,202); assert.equal(data.marketSummary.day,1);
    assert.equal(s.get(other),undefined);
    s.chart(ticker,{bars:[[asOf,100,106,100,106,30]],asOf:asOf+10},100);
    s.chart(ticker,{bars:[[asOf,100,105,100,105,22]],asOf},100);
    assert.equal(s.get(ticker).price,106);
    assert.equal(s.apply({...stock,suspended:true}),false);
    assert.equal(s.apply({...stock,priceDate:'2026-03-04'}),false);
  });
  test(market+' last-minute or extended-hours prints never replace a settled close',async()=>{
    const s=stream(market,{[ticker]:['2026-03-03',101,100]},[{symbol:ticker,asOf:time,price:105}]);
    await s.quotes([ticker]);
    assert.equal(s.get(ticker).price,101);
    assert.equal(s.get(ticker).status,'Closed');
    assert.equal(s.get(ticker).pct,1);
  });
}
