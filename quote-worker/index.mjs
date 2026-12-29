// The batch feed uses the same regular-session metadata as the daily chart.
const site = 'https://portalnode.github.io';
const markets = {
  sa: { index:'TASI', currency:'SAR', zone:'Asia/Riyadh', pattern:/^\d{4}$/, listing:s => s==='TASI' ? '^TASI.SR' : s+'.SR' },
  us: { index:'SPX', currency:'USD', zone:'America/New_York', pattern:/^[A-Z]{1,6}$/, listing:s => s==='SPX' ? '^GSPC' : s }
};
const positive = n => Number.isFinite(n) && n>0;
const round = n => Math.round(n*100)/100;

export function normalize(row, market, symbol, now) {
  const cfg = markets[market], series = row?.response?.[0], meta = series?.meta;
  if (!meta || meta.symbol!==cfg.listing(symbol) || meta.currency!==cfg.currency ||
      meta.exchangeTimezoneName!==cfg.zone || meta.dataGranularity!=='1d' ||
      !Number.isInteger(meta.regularMarketTime) || meta.regularMarketTime<=0 ||
      meta.regularMarketTime>now+60 || !positive(meta.regularMarketPrice)) return null;
  const closes = series.indicators?.quote?.[0]?.close || [];
  const prev = closes.length>1 ? closes.at(-2) : meta.chartPreviousClose;
  const volume = meta.regularMarketVolume;
  return {symbol, price:round(meta.regularMarketPrice), asOf:meta.regularMarketTime,
    prev:positive(prev)?round(prev):null, volume:Number.isFinite(volume)&&volume>=0?volume:null};
}

async function batch(market, symbols) {
  const names = new Map(symbols.map(s=>[markets[market].listing(s),s]));
  const path = '/v7/finance/spark?range=5d&interval=1d&includePrePost=false&symbols=' +
    [...names.keys()].map(encodeURIComponent).join(',');
  for (const host of ['query1','query2']) {
    try {
      const res = await fetch('https://'+host+'.finance.yahoo.com'+path,{
        headers:{'User-Agent':'Mozilla/5.0', Accept:'application/json'}, signal:AbortSignal.timeout(4500)
      });
      if(!res.ok){await res.body?.cancel();continue;}
      const rows = (await res.json()).spark.result;
      const quotes = rows.filter(r=>names.has(r.symbol))
        .map(r=>normalize(r,market,names.get(r.symbol),Date.now()/1000)).filter(Boolean);
      if(quotes.length) return quotes;
    } catch { /* retry the alternate host */ }
  }
  return [];
}
// A few Saudi listings have no Yahoo series. Require a dated, complete daily bar
// from the same scanner used by the published Saudi snapshot.
export function saBar(row, checked) {
  const symbol = row.s?.split(':')[1];
  const [time,o,h,l,c,volume,currency,mode,change] = row.d || [];
  if (!/^TADAWUL:\d{4}$/.test(row.s) || !Number.isInteger(time) || time<=0 || time>checked ||
      currency!=='SAR' || !/^delayed_streaming|^streaming|^endofday/.test(mode) ||
      ![o,h,l,c].every(positive) || h<Math.max(o,c) || l>Math.min(o,c) ||
      !Number.isFinite(volume) || volume<0) return null;
  return {symbol,price:round(c),asOf:time,checked,volume,prev:Number.isFinite(change)?round(c-change):null,
    daily:[time,round(o),round(h),round(l),round(c),volume]};
}
async function supplemental(symbols) {
  const tickers = symbols.map(s=>'TADAWUL:'+s);
  try {
    const res=await fetch('https://scanner.tradingview.com/ksa/scan',{
      method:'POST',headers:{'Content-Type':'application/json','User-Agent':'Mozilla/5.0'},
      body:JSON.stringify({symbols:{tickers,query:{types:[]}},
        columns:['time','open','high','low','close','volume','currency','update_mode','change_abs']}),
      signal:AbortSignal.timeout(3500)
    });
    if(!res.ok) return [];
    const checked=Math.floor(Date.now()/1000);
    return (await res.json()).data.filter(r=>tickers.includes(r.s)).map(r=>saBar(r,checked)).filter(Boolean);
  } catch { return []; }
}
async function collect(market) {
  const res = await fetch(site+'/markets/'+market+'/data.json',{cf:{cacheTtl:300, cacheEverything:true}});
  if(!res.ok) throw Error('missing universe');
  const cfg=markets[market], data=await res.json();
  const symbols=[...new Set([cfg.index,...data.sectors.flatMap(s=>s.stocks)
    .filter(s=>!s.suspended).map(s=>String(s.symbol)).filter(s=>cfg.pattern.test(s))])];
  if(symbols.length<2 || symbols.length>400) throw Error('invalid universe');
  const groups=[];
  for(let i=0;i<symbols.length;i+=20) groups.push(symbols.slice(i,i+20));
  const quotes=(await Promise.all(groups.map(group=>batch(market,group)))).flat();
  if(market==='sa'){
    const seen=new Set(quotes.map(q=>q.symbol));
    const missing=symbols.filter(s=>cfg.pattern.test(s) && !seen.has(s));
    if(missing.length) quotes.push(...await supplemental(missing));
  }
  if(!quotes.length) throw Error('no quotes');
  return {market,expected:symbols.length,quotes};
}
const pending = new Map();
export default {
  async fetch(request, env, ctx) {
    const url=new URL(request.url), market=url.searchParams.get('market'), origin=request.headers.get('Origin');
    if(origin && origin!==site && !/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin)) return new Response(null,{status:403});
    const headers={'Access-Control-Allow-Origin':origin||site, Vary:'Origin','Cache-Control':'no-store','Content-Type':'application/json'};
    if(request.method!=='GET'||url.pathname!=='/quotes'||!Object.hasOwn(markets,market)) return new Response(null,{status:400,headers});
    const key=url.origin+'/v2/'+market;
    try {
      const cached=await caches.default.match(key);
      if(cached) return new Response(cached.body,{headers});
      if(!pending.has(market)) pending.set(market,collect(market).then(JSON.stringify).finally(()=>pending.delete(market)));
      const body=await pending.get(market);
      ctx.waitUntil(caches.default.put(key,new Response(body,{headers:{'Cache-Control':'public, max-age=14'}})));
      return new Response(body,{headers});
    } catch { return Response.json({market,error:'unavailable'},{status:503,headers}); }
  }
};
