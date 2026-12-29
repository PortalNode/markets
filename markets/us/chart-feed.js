// UTC timestamps, grouped from the NY regular open. Pre/post-market prices do
// not modify the price archive or the last settled candle.
(() => {
  const endpoint='https://portalnode-markets-us-charts.aaltaleedi42.workers.dev/bars';
  const {day,hm,start,close,shift,workday,advance,distance}=globalThis.USMarketTime;
  const steps={'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400};
  const now=()=>Math.floor(Date.now()/1000);
  const base=id=>!steps[id]?'1d':id==='1m'?'1m':'5m';
  const valid=([t,o,h,l,c,v])=>Number.isInteger(t)&&t>0&&t<=now()+60&&
    [o,h,l,c,v].every(Number.isFinite)&&v>=0&&l>0&&h>=Math.max(o,c)&&l<=Math.min(o,c);
  function aggregate(rows,id){
    const step=steps[id],out=[];
    let prev=0;
    for(const row of rows){
      if(!valid(row))continue;
      const [t,open,high,low,closePrice,volume]=row,date=day(t),first=start(date);
      if(t<=prev||t<first||t>=close(date)||!workday(date))continue;
      prev=t;
      const time=first+Math.floor((t-first)/step)*step,last=out.at(-1);
      if(time===last?.time){
        last.high=Math.max(last.high,high);last.low=Math.min(last.low,low);
        last.close=closePrice;last.volume+=volume;
      }else out.push({time,open,high,low,close:closePrice,volume});
    }
    return out;
  }
  function provisional(snapshot,through,today=day(now())){
    const row=snapshot?.bars?.at(-1);
    if(!row||!valid(row))return null;
    const [t,open,high,low,price,volume]=row,time=day(t);
    if(time<=through||time!==day(snapshot.asOf)||time>today||!workday(time))return null;
    return {time,open,high,low,close:price,volume};
  }
  function countdown(id,t){
    const date=day(t),first=start(date);
    if(!workday(date)||t<first||t>=close(date))return '';
    let end=date;
    if(id==='w')end=shift(date,5-new Date(date).getUTCDay());
    const span={m:1,q:3,half:6,y:12}[id];
    if(span){
      const d=new Date(date);
      d.setUTCMonth((Math.floor(d.getUTCMonth()/span)+1)*span,0);
      end=d.toISOString().slice(0,10);
    }
    while(!workday(end)) end=shift(end,-1);
    let left=close(end)-t;
    if(steps[id])left=Math.min(left,steps[id]-(t-first)%steps[id]);
    const days=Math.floor(left/86400);
    left%=86400;
    const clock=[Math.floor(left/3600),Math.floor(left/60)%60,left%60].map(x=>String(x).padStart(2,'0')).join(':');
    return '⁧إغلاق الشمعة'+(days?' ⁦'+days+'⁩ يوم':'')+' ⁦'+clock+'⁩⁩';
  }
  async function get(url,signal){
    const res=await fetch(url,{cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(11500)])});
    if(!res.ok)throw Error('HTTP '+res.status);
    return res.json();
  }
  async function load(symbol,interval,signal){
    const query='?symbol='+encodeURIComponent(symbol)+'&interval='+interval;
    for(let attempt=0;attempt<2;attempt++){
      try{
        const q=await get(endpoint+query,signal);
        if(q.symbol===String(symbol)&&q.interval===interval&&Number.isInteger(q.asOf)&&q.asOf<=now()+60&&
          q.bars?.length&&q.bars.every(valid)&&day(q.bars.at(-1)[0])===day(q.asOf)) return q;
      }catch(err){if(signal.aborted)throw err;}
    }
    if(interval==='1m')throw Error('minute quote unavailable');
    const f=await get('intraday/'+encodeURIComponent(symbol)+'.json',signal);
    if(f.symbol!==symbol||f.timezone!=='America/New_York')throw Error('wrong listing');
    const bars=f.t.map((t,i)=>[t,f.o[i],f.h[i],f.l[i],f.c[i],f.v[i]]).filter(valid);
    if(!bars.length)throw Error('empty');
    const asOf=bars.at(-1)[0];
    if(interval==='1d'){
      const session=aggregate(bars,'5m').filter(b=>day(b.time)===day(asOf));
      if(!session.length||session.some((b,i)=>b.time!==start(day(asOf))+300*i))throw Error('incomplete');
      return {asOf,fallback:true,bars:[[asOf,session[0].open,Math.max(...session.map(b=>b.high)),
        Math.min(...session.map(b=>b.low)),session.at(-1).close,session.reduce((v,b)=>v+b.volume,0)]]};
    }
    return {asOf,fallback:true,bars};
  }
  window.ChartFeed={steps,day,hm,start,close,workday,now,base,aggregate,provisional,advance,distance,countdown,load};
})();
