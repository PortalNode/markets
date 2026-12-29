// Refresh the independent five-minute fallback. Dividend events are refreshed once
// per session and kept separate from the Nasdaq / TradingView daily price archive.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {normalize} from '../worker/chart/index.mjs';
const root = new URL('../',import.meta.url);
const file = name => new URL(name,root);
const read = async name => JSON.parse(await readFile(file(name),'utf8'));
const data = await read('data.json');
const symbols = data.sectors.flatMap(s=>s.stocks.map(x=>x.symbol)).concat('SPX');
const {day, workday} = globalThis.USMarketTime;
const now = () => Math.floor(Date.now()/1000);
const wait = n => new Promise(resolve=>setTimeout(resolve,n));
let dividends;
try { dividends = await read('chart-dividends.json'); }
catch (err) { if(err.code!=='ENOENT') throw err; dividends={source:'Yahoo Finance',companies:{}}; }
await mkdir(file('intraday/'),{recursive:true});
async function request(symbol,query,parse) {
  for (const host of ['query1','query2']) {
    try {
      const ticker=encodeURIComponent(symbol==='SPX'?'^GSPC':symbol.replace('.','-'));
      const r=await fetch('https://'+host+'.finance.yahoo.com/v8/finance/chart/'+ticker+'?'+query,
        {headers:{'User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(12000)});
      if (!r.ok) throw Error('HTTP '+r.status);
      return parse(await r.json(),ticker);
    } catch(e) {
      if (host==='query2') throw e;
      await wait(500);
    }
  }
}
async function refresh(symbol) {
  const f='intraday/'+symbol+'.json';
  const series=await request(symbol,'interval=5m&range=5d&includePrePost=false',json=>normalize(json,symbol,'5m',now()));
  let old;
  try { old=await read(f); } catch(e) { if(e.code!=='ENOENT') throw e; }
  const {bars,asOf}=series;
  if (bars.length<2 || (old && (asOf<old.asOf || bars.at(-1)[0]<old.t.at(-1)))) throw Error('incomplete or older data');
  const out={symbol,source:'Yahoo Finance',timezone:'America/New_York',asOf};
  for(const [i,key] of ['t','o','h','l','c','v'].entries()) out[key]=bars.map(b=>b[i]);
  await writeFile(file(f),JSON.stringify(out)+'\n');
}
async function events(symbol) {
  const previous=dividends.companies[symbol];
  if(symbol==='SPX'||previous?.checked===data.asOf) return;
  const values=await request(symbol,'interval=1mo&range=20y&events=div',(json,ticker)=>{
    const r=json.chart?.result?.[0];
    if (r?.meta?.currency!=='USD'||r.meta.symbol!==decodeURIComponent(ticker)||!r.timestamp?.length) throw Error('invalid listing');
    const events=Object.values(r.events?.dividends||{}).filter(e=>Number.isSafeInteger(e.date)&&e.date<=now()&&Number.isFinite(e.amount)&&e.amount>0);
    const list=events.map(e=>[day(e.date),e.amount]).filter(([d])=>workday(d)).sort(([a],[b])=>a.localeCompare(b));
    if (previous?.values.length && !list.length) throw Error('empty dividend history');
    return list;
  });
  dividends.companies[symbol]={checked:data.asOf,values};
}
let count=0;
const queue=symbols.slice();
async function run(){
  while(queue.length){
    const sym=queue.shift();
    try {await refresh(sym);count++;}catch(e){console.warn(sym,'intraday:',e.message);}
    try {await events(sym);}catch(e){console.warn(sym,'distributions:',e.message);}
    await wait(200);
  }
}
await Promise.all(Array.from({length:4},run));
dividends.companies=Object.fromEntries(Object.entries(dividends.companies).sort(([a],[b])=>a.localeCompare(b)));
await writeFile(file('chart-dividends.json'),JSON.stringify(dividends,null,1)+'\n');
console.log('US intraday',count,'/',symbols.length,'dividend histories',Object.keys(dividends.companies).length);
if (!count) process.exitCode=1;
