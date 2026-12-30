import {DurableObject} from 'cloudflare:workers';
const base='https://www.saudiexchange.sa';
const landing=base+'/wps/portal/saudiexchange/newsandreports/issuer-news/issuer-announcements?locale=ar';
const site='https://portalnode.github.io';
const day=t=>new Date(t+10800000).toISOString().slice(0,10).split('-');
async function list(now){
  const res=await fetch(landing,{signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw Error('landing '+res.status);
  const root=(await res.text()).match(/<base[^>]+href=["']([^"']+)/i)?.[1];
  if(!root||new URL(root,landing).origin!==base)throw Error('landing format');
  const path='p0/IZ7_5A602H80O0HTC060SG6UT81DI1=CZ6_5A602H80O0HTC060SG6UT81D26=NJgetAnnouncementListData=/';
  const format=([y,m,d])=>m+'/'+d+'/'+y;
  const cookie=res.headers.getAll('Set-Cookie').map(x=>x.split(';')[0]).join('; ');
  const body=new URLSearchParams({locale:'ar',annoucmentType:'1_-1',symbol:'',sectorDpId:'-1',searchType:'1',
    fromDate:format(day(now-86400000)),toDate:format(day(now)),datePeriod:'',productType:'',advisorsList:'-1',textSearch:'',pageNumberDb:1,pageSize:100});
  const r=await fetch(new URL(path,new URL(root,landing)),{method:'POST',body,headers:{cookie,'X-Requested-With':'XMLHttpRequest',Referer:landing},signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error('list '+r.status);
  const data=await r.json();
  if(!Array.isArray(data.announcementList))throw Error('list format');
  return data.announcementList.filter(x=>/النتائج المالية|نتائجها المالية/.test(x.TITLE||'')).map(x=>({symbol:String(x.SYMBOL||x.indexSymbol),id:String(x.PRESS_REL_ID)})).filter(x=>/^\d{4}$/.test(x.symbol)&&/^\d+$/.test(x.id));
}
export class ResultsFeed extends DurableObject{
  async check(){
    const old=await this.ctx.storage.get('health')||{},now=Date.now();
    if(old.at>now-60000)return old;
    const state={...old,at:now};
    try{state.ids=await list(now);state.exchange=now;delete state.error;}
    catch(e){state.error=String(e.message).slice(0,50);}
    try{
      const res=await fetch(site+'/markets/sa/announcements/latest.json',{cache:'no-store',signal:AbortSignal.timeout(8000)});
      const {items}=await res.json();
      if(items.length){state.published=items[0].t;state.site=now;state.pending=(state.ids||[]).filter(x=>!items.some(i=>i.id===x.id));}
    }catch{}
    // Public run metadata only. The ingestion job fails if the exchange feed is unavailable.
    try{
      const r=await fetch('https://api.github.com/repos/PortalNode/markets/actions/workflows/sa-results.yml/runs?status=success&branch=main&per_page=1',{
        headers:{'User-Agent':'Wasl-results-monitor','Accept':'application/vnd.github+json'},signal:AbortSignal.timeout(9000)});
      if(r.ok){
        const latest=(await r.json()).workflow_runs?.[0];
        if(latest)state.lastSuccess=Date.parse(latest.run_started_at);
      }
    }catch{}
    await this.ctx.storage.put('health',state);
    return state;
  }
  async status(){const state=await this.ctx.storage.get('health');return state?.at>Date.now()-330000?state:this.check();}
}
const feed=env=>env.FEED.get(env.FEED.idFromName('sa'));
export default {
  async scheduled(event,env,ctx){ctx.waitUntil(feed(env).check());},
  async fetch(request,env){
    if(request.method!=='GET'||new URL(request.url).pathname!=='/status')return new Response(null,{status:404});
    return Response.json(await feed(env).status(),{headers:{'Access-Control-Allow-Origin':site,'Cache-Control':'public,max-age=60'}});
  }
};
