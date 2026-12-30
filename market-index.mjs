import {readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

export function marketIndex(root,id,data,closes) {
  const read=p=>JSON.parse(readFileSync(join(root,p),'utf8'));
  const sa=id==='sa', reports={}, levels={}, events=[], listed=new Set(data.sectors.flatMap(s=>s.stocks.map(o=>String(o.symbol))));
  const dates=[];
  let filingsThrough=null;
  function report(symbol,period,values,page){
    if (!period || !listed.has(String(symbol))) return;
    reports[symbol]={period,page,digest:createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0,20)};
  }
  if(sa){
    for (const file of readdirSync(root).filter(f=>f.endsWith('-quarterly-financials.json')||f==='reits-financials.json')){
      const item=read(file);
      if(item.source?.importedAt) dates.push(item.source.importedAt);
      for(const c of item.companies){
        const q=Object.entries(c.quarters||{}).filter(([,values])=>Object.values(values||{}).some(Number.isFinite)).sort().at(-1);
        const y=c.years?.at(-1);
        report(c.symbol,q?.[0]||y?.year?.toString(),q?.[1]||y?.values,file.split('-quarterly-financials')[0].replace('-financials.json','')+'.html');
      }
    }
    const filings=read('results-status.json');
    if(filings.asOf)dates.push(filings.asOf);
    for(const [symbol,filing] of Object.entries(filings.companies)){
      const old=reports[symbol];
      if(!old||filing.key<old.period)continue;
      const previous=old.digest;
      report(symbol,filing.key,[filing.id,filing.end,previous],old.page);
      Object.assign(reports[symbol],{announced:filing.t,filing:filing.id,end:filing.end});
    }
    const recent=read('announcements/latest.json').items;
    for(const item of recent) events.push(item);
    for (const symbol of listed) {
      const file='announcements/'+symbol+'.json';
      if(existsSync(join(root,file))) for(const {id,t,title,url} of read(file).items.slice(0,4)) events.push({symbol,id,t,title,url});
    }
  }else{
    const f=read('financials.json');
    dates.push(f.asOf);
    for(const [symbol,item] of Object.entries(f.companies)){
      const q=item.quarterly||{};
      report(symbol,q.labels?.[0]||item.fiscalPeriod,[q.latestEnd,q.revenue?.[0],q.netIncome?.[0],q.eps?.[0]],'company.html');
    }
    for(const [symbol,d] of Object.entries(read('chart-dividends.json').companies)){
      for(const [t,amount] of d.values.slice(-2)) events.push({symbol,t,id:'div-'+t,title:'⁧توزيع نقدي بقيمة ⁦'+amount+'⁩ دولار للسهم⁩',type:'dividend'});
    }
    if(existsSync(join(root,'filings.json'))){
      const f=read('filings.json');filingsThrough=f.days.at(-1);events.push(...f.items,...(f.earnings||[]));
    }
  }
  const signals=read('scanner/signals.json');
  for (const symbol of listed) {
    const s=signals.stocks[symbol]||{};
    let avg=s.avgVal20;
    if(!avg && existsSync(join(root,'ohlc',symbol+'.json'))){
      const f=read('ohlc/'+symbol+'.json'), vals=f.d.map((date,i)=>date<=f.officialThrough?f.c[i]*f.v[i]:null).filter(Number.isFinite).slice(-20);
      if(vals.length===20)avg=vals.reduce((a,b)=>a+b,0)/20;
    }
    levels[symbol]={avg,resistance:s.resistance};
  }
  const announcements=Array.from(new Map(events.filter(e=>listed.has(String(e.symbol))&&e.id&&e.title&&e.t).map(e=>[e.symbol+'-'+e.id,e])).values()).sort((a,b)=>b.t.localeCompare(a.t));
  const summary={market:id,filingsThrough,asOf:data.asOf,checkedAt:data.priceSource?.checkedAt,
    chartDate:closes[sa?'TASI':'SPX']?.[0],financialDate:dates.sort().at(-1),levelDate:signals.meta.dataDate,
    reports,levels,announcements};
  if(sa){
    const results=read('results-status.json');
    summary.disclosures={count:results.count,applied:Object.keys(results.companies).length,
      matched:Object.values(results.companies).filter(r=>r.matched).length,review:results.review};
  }
  writeFileSync(join(root,'market-index.json'),JSON.stringify(summary));
}
