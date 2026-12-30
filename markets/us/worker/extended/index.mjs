import '../../market-time.js';
import '../../extended-time.js';
const site='https://portalnode.github.io';
const {windows}=globalThis.WaslHours;
const {day,close}=globalThis.USMarketTime;
const positive=n=>Number.isFinite(n)&&n>0;
const rounded=n=>Math.round(n*100)/100;
const now=()=>Math.floor(Date.now()/1000);
function quote(price,base,at,source){
  if(!positive(price)||!positive(base))return null;
  return {price,base,pct:(price/base-1)*100,at,source};
}

// The timestamp belongs to the last available intraday sample, not the poll.
export function fromYahoo(series,symbol,slot,checked,previousBase){
  const m=series?.meta,times=series?.timestamp,values=series?.indicators?.quote?.[0]?.close;
  if(!m||m.symbol!==symbol||m.currency!=='USD'||m.exchangeTimezoneName!=='America/New_York'||
     m.dataGranularity!=='1m'||!Array.isArray(times)||times.length!==values?.length||
     !Number.isInteger(m.regularMarketTime)||m.regularMarketTime<=0||m.regularMarketTime>checked+60)return null;
  const date=day(m.regularMarketTime);
  let base;
  if(date===slot.baseDate&&m.regularMarketTime>=close(date)-60)base=m.regularMarketPrice;
  else if(slot.kind==='post'&&date>slot.date)base=previousBase;
  else if(slot.kind==='pre'&&date===slot.date)base=m.previousClose??m.chartPreviousClose;
  if(!positive(base))return null;
  for(let i=times.length-1;i>=0;i--){
    const t=times[i];
    if(!Number.isInteger(t)||t>checked||t>=slot.to||t<slot.from||!positive(values[i]))continue;
    // A regular closing print alone cannot establish an extended session.
    if(slot.kind==='post'&&(t===slot.from||(date===slot.date&&t<=m.regularMarketTime)))continue;
    return quote(values[i],rounded(base),t,'Yahoo Finance');
  }
  return null;
}

// Scanner timestamps identify the session. Never present one as trade time.
export function fromTV(row,slot,checked){
  const [currency,regular,price,preTime,pre,preChange,postTime,post,postChange]=row?.d||[];
  const [time,last,change]=slot.kind==='pre'?[preTime,pre,preChange]:[postTime,post,postChange];
  if(currency!=='USD'||!Number.isInteger(regular)||regular<=0||regular>checked||
     !Number.isInteger(time)||time<slot.from||time>=slot.to||time>checked||
     !positive(last)||!Number.isFinite(change)||change<=-100)return null;
  const base=day(regular)===slot.baseDate?price:rounded(last/(1+change/100));
  if(!positive(base)||Math.abs((last/base-1)*100-change)>0.03)return null;
  return quote(last,base,null,'TradingView');
}
async function yahoo(symbols,range='1d'){
  const path='/v7/finance/spark?range='+range+'&interval=1m&includePrePost=true&symbols='+symbols.join(',');
  for(const host of ['query1','query2']){
    try{
      const res=await fetch('https://'+host+'.finance.yahoo.com'+path,{
        headers:{'User-Agent':'Mozilla/5.0',Accept:'application/json'},signal:AbortSignal.timeout(4200)});
      if(!res.ok){await res.body?.cancel();continue;}
      const rows=(await res.json()).spark.result;
      if(rows?.length)return rows;
    }catch{/* try the alternate provider host */}
  }
  return [];
}
async function tv(tickers){
  try{
    const res=await fetch('https://scanner.tradingview.com/america/scan',{
      method:'POST',headers:{'Content-Type':'application/json','User-Agent':'Mozilla/5.0'},
      body:JSON.stringify({symbols:{tickers,query:{types:[]}},
        columns:['currency','time','close','premarket_time','premarket_close','premarket_change','postmarket_time','postmarket_close','postmarket_change']}),
      signal:AbortSignal.timeout(5200)});
    if(res.ok)return (await res.json()).data||[];
  }catch{/* one provider may remain available */}
  return [];
}
// The one-day series rolls over at pre-market. Reuse the previous evening's
// finalized bars across polls, with the official baseline from the one-day feed.
async function previousEvening(w,symbols,prices,cacheRoot,ctx){
  if(w.pre.date===w.post.date)return new Map();
  const key=cacheRoot+'/v3/evening/'+w.post.date;
  try{
    const cached=await caches.default.match(key);
    if(cached)return new Map(await cached.json());
    const batches=[];
    for(let i=0;i<symbols.length;i+=20)batches.push(yahoo(symbols.slice(i,i+20),'2d'));
    const blocks=await Promise.all(batches),checked=now(),found=new Map();
    for(const r of blocks.flat()){
      const m=prices.get(r.symbol)?.meta;
      const base=m?.symbol===r.symbol&&m.currency==='USD'&&day(m.regularMarketTime)===w.pre.date
        ?m.previousClose??m.chartPreviousClose:null;
      const q=fromYahoo(r.response?.[0],r.symbol,w.post,checked,base);
      if(q)found.set(r.symbol,q);
    }
    if(found.size){
      const ttl=found.size>=symbols.length*.9?3600:120;
      ctx.waitUntil(caches.default.put(key,new Response(JSON.stringify([...found]),{headers:{'Cache-Control':'public, max-age='+ttl}})));
    }
    return found;
  }catch{return new Map();}
}
async function collect(w,cacheRoot,ctx){
  const response=await fetch(site+'/markets/us/data.json',{cf:{cacheTtl:300,cacheEverything:true},signal:AbortSignal.timeout(4200)});
  if(!response.ok)throw Error('universe offline');
  const stocks=(await response.json()).sectors.flatMap(s=>s.stocks).filter(s=>
    !s.suspended&&/^[A-Z]{1,6}$/.test(s.symbol)&&['NASDAQ','NYSE','AMEX'].some(x=>x+':'+s.symbol===s.tvSymbol));
  if(stocks.length<1||stocks.length>400)throw Error('invalid universe');
  const symbols=stocks.map(s=>s.symbol),tvList=stocks.map(s=>s.tvSymbol);
  const batches=[];
  for(let i=0;i<symbols.length;i+=20)batches.push(yahoo(symbols.slice(i,i+20)));
  const [raw,...blocks]=await Promise.all([tv(tvList),...batches]);
  const prices=new Map(blocks.flat().map(r=>[r.symbol,r.response?.[0]]));
  const evening=await previousEvening(w,symbols,prices,cacheRoot,ctx);
  const scan=new Map(raw.map(r=>[r.s,r]));
  const checked=now(),quotes=[];
  for(const {symbol,tvSymbol} of stocks){
    const one=kind=>fromYahoo(prices.get(symbol),symbol,w[kind],checked)||fromTV(scan.get(tvSymbol),w[kind],checked);
    const pre=one('pre'),post=evening.get(symbol)||one('post');
    if(pre||post)quotes.push({symbol,pre,post});
  }
  if(!quotes.length)throw Error('feed unavailable');
  return {market:'us',checked,pre:w.pre.date,post:w.post.date,quotes};
}
const pending=new Map();
export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url),origin=request.headers.get('Origin');
    if(origin&&origin!==site&&!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(origin))return new Response(null,{status:403});
    const headers={'Access-Control-Allow-Origin':origin||site,Vary:'Origin','Cache-Control':'no-store','Content-Type':'application/json'};
    if(request.method!=='GET'||url.pathname!=='/sessions'||url.search)return new Response(null,{headers,status:400});
    const w=windows(now()),key=url.origin+'/v3/'+w.pre.date+'/'+w.post.date+'/'+(w.active?'open':'ended');
    try{
      const cached=await caches.default.match(key);
      if(cached)return new Response(cached.body,{headers});
      if(!pending.has(key))pending.set(key,collect(w,url.origin,ctx).then(JSON.stringify).finally(()=>pending.delete(key)));
      const body=await pending.get(key);
      ctx.waitUntil(caches.default.put(key,new Response(body,{headers:{'Cache-Control':'public, max-age='+(w.active?14:90)}})));
      return new Response(body,{headers});
    }catch{return Response.json({error:'extended session unavailable'},{headers,status:503});}
  }
};
