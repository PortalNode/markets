// One per-page stream. Only regular-session prices can supersede a settled daily close.
(() => {
  const market = document.currentScript.dataset.market;
  if (!['sa','us'].includes(market)) return;
  const us = market === 'us', index = us ? 'SPX' : 'TASI';
  const timeZone = us ? 'America/New_York' : 'Asia/Riyadh';
  const dates = new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
  const times = new Intl.DateTimeFormat('en-GB',{timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const endpoint = 'https://portalnode-markets-quotes.aaltaleedi42.workers.dev/quotes?market='+market;
  const prices = new Map(), listeners = new Set();
  const iso = t => dates.format(new Date(t*1000));
  const dot = d => d?.split('-').reverse().join('.') || '';
  const valid = s => s===index || (us ? /^[A-Z]{1,6}$/ : /^\d{4}$/).test(s);
  const positive = n => Number.isFinite(n) && n>0;
  let lastSuccess=0;
  let archive = {}, lastArchive = 0, lastPoll = 0, pending, timer, offline = false;
  function session(date = new Date()){
    const day = new Date(dates.format(date)).getUTCDay(), t = times.format(date);
    return us ? day>=1 && day<=5 && t>='09:30' && t<'16:35'
              : day<=4 && t>='10:00' && t<'15:50';
  }
  const cadence = () => session() ? 15000 : 120000;
  function set(q){
    const old = prices.get(q.symbol);
    if (!valid(q.symbol) || !positive(q.price) || !q.date) return false;
    if (old && (old.date>q.date || (old.date===q.date && q.status!=='Closed' &&
        (old.status==='Closed' || old.asOf>q.asOf || (old.daily && q.daily && old.checked>q.checked))))) return false;
    q.change = positive(q.prev) ? q.price-q.prev : null;
    q.pct = q.change==null ? null : q.change/q.prev*100;
    if (old && ['date','asOf','status','price','prev','volume'].every(k=>old[k]===q[k])) return false;
    prices.set(q.symbol,q);
    return true;
  }
  function tick({symbol,price,asOf,prev,volume,daily,checked}){
    if (!Number.isInteger(asOf) || asOf<=0 || asOf>Date.now()/1000+60) return false;
    const date = iso(asOf), [through,close] = archive[symbol] || [];
    if (through>=date) return false;
    if(daily && (us || daily[0]!==asOf || daily[4]!==price || !Number.isInteger(checked))) return false;
    return set({symbol,price,asOf,date,prev:close ?? prev,volume,daily,checked,status:'Delayed',
      source:daily?'TradingView':'Yahoo Finance'});
  }
  function notify(){
    for (const fn of listeners) {
      try { fn(prices); } catch (err) { console.warn('Price view',err); }
    }
  }
  async function json(url){
    const res = await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(!res.ok) throw Error('HTTP '+res.status);
    const data = await res.json();
    if(data.market!==market) throw Error('wrong market');
    return data;
  }
  async function update(){
    const [history,feed] = await Promise.allSettled([
      Date.now()-lastArchive>=60000 ? json('chart-closes.json') : null,
      json(endpoint)
    ]);
    let changed = false;
    if(history.value?.closes){
      lastArchive = Date.now();
      for(const [symbol,row] of Object.entries(history.value.closes)){
        const [date,price,prev] = row;
        if(!valid(symbol) || !positive(price) || archive[symbol]?.[0]>date) continue;
        archive[symbol] = row;
        changed = set({symbol,price,date,prev,status:'Closed',source:'إغلاق الشارت'}) || changed;
      }
    }
    const failed = !feed.value?.quotes?.length;
    if(!failed) lastSuccess=Date.now();
    const updates=[];
    for(const q of feed.value?.quotes || []) if(tick(q)){ changed=true; updates.push(q); }
    if(updates.length) channel?.postMessage(updates);
    if(changed || failed!==offline){ offline = failed; notify(); }
  }
  function refresh(force=false){
    if (pending) return pending;
    if (!force && Date.now()-lastPoll<cadence()) return Promise.resolve();
    lastPoll = Date.now();
    pending = update().catch(()=>{offline=true;notify();}).finally(()=>{
      pending = null;
      clearTimeout(timer);
      if(listeners.size && !document.hidden) timer = setTimeout(()=>refresh(true),Math.max(1000,cadence()-(Date.now()-lastPoll)));
    });
    return pending;
  }
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) clearTimeout(timer);
    else if (listeners.size) refresh(true);
  });
  function watch(fn){
    listeners.add(fn);
    if(prices.size) fn(prices);
    if(!pending && !timer) refresh(true);
    return () => { listeners.delete(fn); if(!listeners.size){clearTimeout(timer);timer=null;} };
  }
  async function quotes(symbols){
    await refresh();
    return new Map(symbols.filter(s=>prices.has(s)).map(s=>[s,prices.get(s)]));
  }
  function apply(stock, q=prices.get(String(stock.symbol))){
    if(!q || q.symbol!==String(stock.symbol) || stock.suspended || stock.priceDate>q.date) return false;
    const settled = q.status==='Closed';
    if(!settled && stock.priceDate===q.date && ['official_close','close'].includes(stock.priceStatus)) return false;
    const changed = q.date!==stock.priceDate || q.price!==stock.price;
    if (stock.priceDate!==q.date) {
      stock.tradedValue = stock.tradedValueSource = null;
      stock.volume = null;
    }
    stock.price = q.price;
    stock.priceDate = q.date;
    stock.priceStatus = settled ? (us?'close':'official_close') : 'delayed';
    stock.priceTimestamp = q.asOf && !q.daily ? new Date(q.asOf*1000).toISOString() : null;
    stock.priceSource = q.source;
    stock.chartSupplement = !!q.daily;
    if (q.pct!=null || changed) { stock.day=q.pct; stock.pointChange=q.change; }
    if (q.volume!=null) stock.volume=q.volume;
    if (changed){
      if(stock.shares>0) stock.marketCap=stock.shares*q.price/(us?1e9:1e6);
      if(stock.eps>0) stock.pe=q.price/stock.eps;
      if(stock.bookValue>0) stock.pb=q.price/stock.bookValue;
    }
    return true;
  }
  function label(stock){
    const d = dot(stock.priceDate), time = stock.priceTimestamp ? times.format(new Date(stock.priceTimestamp)) : '';
    const source = stock.priceSource;
    if(stock.suspended || stock.price==null) return 'السعر غير متاح';
    const stamp = '⁦'+d+(time?' '+time:'')+'⁩';
    if(stock.chartSupplement) return 'سعر متأخر · '+stamp+' · ⁦TradingView⁩';
    if(source==='Yahoo Finance') return 'سعر متأخر · '+stamp+' · ⁦Yahoo Finance⁩';
    if(source==='إغلاق الشارت' || ['official_close','close'].includes(stock.priceStatus)) return 'إغلاق الجلسة · '+stamp;
    return 'آخر سعر منشور · '+stamp+(source?' · ⁦'+source+'⁩':'');
  }
  // TradingView reports session values, not last-trade timestamps. The chart
  // stream remains the sole owner of prices, changes and volumes.
  let turnover = null, loadingTurnover = false;
  async function scanTurnover(tickers){
    const scanner=us?'america':'ksa';
    const body=JSON.stringify({symbols:{tickers,query:{types:[]}},columns:['time','currency','Value.Traded']});
    for(let attempt=0;attempt<2;attempt++){
      if(attempt) await new Promise(resolve=>setTimeout(resolve,1000));
      if(document.hidden) break;
      try{
        const res=await fetch('https://scanner.tradingview.com/'+scanner+'/scan',{
          method:'POST',cache:'no-store',signal:AbortSignal.timeout(9000),
          headers:{'Content-Type':'text/plain;charset=UTF-8',Accept:'application/json'},body
        });
        if(res.ok) return (await res.json()).data || [];
        if(res.status<500) break;
      }catch{ /* Retry a transient network failure once. */ }
    }
    return [];
  }
  async function refreshTurnover(snapshot){
    const today=dates.format(new Date());
    if(loadingTurnover || document.hidden ||
       (snapshot.priceSource?.mode==='close' && snapshot.asOf>=today)) return;
    const listings=new Map();
    for(const stock of snapshot.sectors.flatMap(s=>s.stocks)){
      const symbol=String(stock.symbol);
      if(!valid(symbol) || symbol===index || stock.suspended) continue;
      const ticker=us?stock.tvSymbol:'TADAWUL:'+symbol;
      if(us && !['NASDAQ:'+symbol,'NYSE:'+symbol,'AMEX:'+symbol].includes(ticker)) continue;
      listings.set(ticker,symbol);
    }
    if(!listings.size) return;
    loadingTurnover=true;
    try{
      const rows=await scanTurnover([...listings.keys()]);
      const sessions=new Map();
      for(const row of rows){
        const symbol=listings.get(row.s);
        const [time,currency,value]=row.d || [];
        if(!symbol || currency!==(us?'USD':'SAR') || !Number.isInteger(time) ||
            time<=0 || time>Date.now()/1000 || !Number.isFinite(value) || value<0) continue;
        const date=iso(time);
        if(date<snapshot.asOf || date<turnover?.date) continue;
        if(!sessions.has(date)) sessions.set(date,new Map());
        sessions.get(date).set(symbol,value);
      }
      const date=[...sessions.keys()].sort().at(-1), amounts=sessions.get(date);
      if(!amounts || amounts.size<listings.size*0.9 || ![...amounts.values()].some(n=>n>0)) return;
      turnover={date,amounts,checkedAt:new Date().toISOString()};
      notify();
    }catch{ /* Keep the last same-session figures until the next scheduled poll. */ }
    finally{loadingTurnover=false;}
  }
  function applyTurnover(data){
    const m=data.marketSummary;
    if(!turnover || !m || m.mode==='close' || m.turnoverSource==='Saudi Exchange') return;
    const {date,amounts,checkedAt}=turnover;
    if(data.asOf!==date || (m.date!==date && m.date!==dot(date)) ||
       (m.turnover!=null && m.turnoverUpdatedAt>checkedAt)) return;
    const stocks=data.sectors.flatMap(s=>s.stocks);
    let total=0,count=0;
    for(const stock of stocks){
      const amount=amounts.get(String(stock.symbol));
      if(amount==null || stock.suspended || stock.priceDate!==date) continue;
      total+=amount; count++;
    }
    if(!total || count<stocks.filter(stock=>!stock.suspended).length*0.9) return;
    for(const stock of stocks){
      if(stock.priceDate!==date || stock.suspended || stock.priceStatus==='official_close') continue;
      stock.tradedValue=amounts.get(String(stock.symbol)) ?? null;
      stock.tradedValueSource=stock.tradedValue==null?null:'TradingView';
    }
    Object.assign(m,{turnover:Math.round(total*100)/100,turnoverSource:'TradingView',
      turnoverEstimated:true,turnoverStocks:count,turnoverUpdatedAt:checkedAt});
  }
  function applySnapshot(data){
    const src=data.priceSource, summary=data.marketSummary;
    let latest='', delayed=0, missed=0, closed=0, supplemental=0;
    for(const stock of data.sectors.flatMap(s=>s.stocks)){
      if(stock.suspended) continue;
      if(!apply(stock)){missed++;continue;}
      latest = latest>stock.priceDate ? latest : stock.priceDate;
      if(stock.chartSupplement) supplemental++;
      if(stock.priceStatus==='delayed') delayed++; else closed++;
    }
    const q=prices.get(index);
    if(q && summary && q.date>=(summary.date?.split('.').reverse().join('-') || '')){
      const live=q.status!=='Closed';
      if(summary.date!==dot(q.date) && summary.date!==q.date){
        Object.assign(summary,{turnover:null,turnoverSource:null,turnoverEstimated:false,
          turnoverStocks:0,turnoverUpdatedAt:null});
      }
      Object.assign(summary,{value:q.price,day:q.pct,pointChange:q.change,date:dot(q.date),source:q.source,
        mode:live?'delayed':'close',isIntraday:live,updatedAt:live?new Date(q.asOf*1000).toISOString():summary.updatedAt});
    }
    if(latest && latest>=(src.observedDate||'')){
      data.priceDate=dot(latest);
      data.asOf=latest;
      Object.assign(src,{provider:supplemental?'Yahoo Finance + TradingView':delayed?'Yahoo Finance':'إغلاق الشارت',mode:delayed?'delayed':'close',
        observedDate:latest,delayMinutes:null,officialSymbols:closed,warning:missed?'تظهر آخر أسعار منشورة لبعض الرموز غير المتاحة من الشارت.':null});
      if(!delayed) src.officialDate=latest;
    }
    applyTurnover(data);
    data.chartStatus = offline ? 'تعذّر الاتصال بمصدر الشارت. تظهر آخر أسعار متاحة.' :
      q?.asOf && q.date===latest ? 'وقت سعر المؤشر ⁦'+times.format(new Date(q.asOf*1000))+'⁩ بتوقيت '+(us?'نيويورك':'الرياض')+'.' : '';
  }
  // An individual daily chart can arrive before the batch, or vice versa.
  // Separate channels keep simultaneously open tables and charts in step.
  const channel = typeof BroadcastChannel==='function' ? new BroadcastChannel('portalnode-markets-'+market+'-prices-v1') : null;
  if(channel) channel.onmessage = ({data}) => {
    if(!Array.isArray(data)) return;
    let changed=false;
    for(const q of data) if(q && tick(q)) changed=true;
    if(changed) notify();
  };
  function chart(symbol, snapshot, previous){
    if(!snapshot || snapshot.fallback) return;
    const row=snapshot.bars.at(-1);
    if(!row) return;
    const q={symbol,price:row[4],volume:row[5],asOf:snapshot.asOf,prev:previous};
    if(tick(q)){ channel?.postMessage([q]); notify(); }
  }
  window.MarketPrices = {watch,quotes,apply,applySnapshot,refreshTurnover,label,chart,session,get:s=>prices.get(String(s)),get offline(){return offline;},get lastSuccess(){return lastSuccess;}};
})();
