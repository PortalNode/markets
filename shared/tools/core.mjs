export const money=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('en-US',{maximumFractionDigits:d}):'—';
export const percent=n=>Number.isFinite(n)?(n>0?'+':'')+n.toFixed(2)+'%':'—';
export const isoText=x=>'\u2066'+x+'\u2069';
export const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function followed(store,prefix,sa) {
  const read=(k,d)=>{try{return JSON.parse(store.getItem(prefix+k))??d;}catch{return d;}};
  const holdings=new Set([...read('favorites',[]).map(String),...Object.keys(read('scanner-watch',{}))]);
  if(sa)for(const [s,p] of Object.entries(read('portfolio',{}).positions||{})){if(p.qty>0)holdings.add(s);}
  else {
    const positions=new Map();
    for(const t of read('portfolio-v1',{}).trades||[])positions.set(t.symbol,(positions.get(t.symbol)||0)+(t.side==='buy'?1:-1)*t.qty);
    for(const [s,q] of positions) if(q>1e-7)holdings.add(s);
  }
  return holdings;
}
export function compare(old,now){
  if(!old)return {prices:[],reports:[],events:[]};
  const prices=[],reports=[],seen=new Set(old.ids);
  for(const [s,p] of Object.entries(now.prices)){
    const prev=old.prices[s];
    if(p>0 && prev>0 && p!==prev)prices.push({s,prev,p,pct:100*(p/prev-1)});
  }
  for(const [s,r] of Object.entries(now.reports)){
    const before=old.reports[s];
    if(!before||r.period>before.period||r.period===before.period&&r.digest!==before.digest)
      reports.push({s,period:r.period,revised:r.period===before?.period});
  }
  return {prices:prices.sort((a,b)=>Math.abs(b.pct)-Math.abs(a.pct)),reports,
    events:now.events.filter(e=>!seen.has(e.symbol+'-'+e.id)&&e.t.slice(0,10)>=new Date(old.at-3*86400000).toISOString().slice(0,10))};
}
export function metric(kind,stock,level){
  if(!stock||stock.suspended||!(stock.price>0))return null;
  if(kind!=='volume')return stock.price;
  const value=stock.tradedValue??(stock.volume!=null?stock.price*stock.volume:null);
  return value!=null&&level?.avg>0?value/level.avg:null;
}
export function triggered(rule,current){
  if(!Number.isFinite(current)||!Number.isFinite(rule.prev)||!rule.on)return false;
  if(rule.kind==='below')return rule.prev>rule.limit&&current<=rule.limit;
  if(rule.kind==='break')return rule.prev<=rule.limit&&current>rule.limit;
  return rule.prev<rule.limit&&current>=rule.limit;
}
// Weighted binary partition. Return exact floating-point rectangles until paint.
export function tile(items,w,h,x=0,y=0){
  const rows=items.filter(a=>a.cap>0&&Number.isFinite(a.cap)).sort((a,b)=>b.cap-a.cap);
  if(!rows.length)return [];
  if(rows.length===1)return [{...rows[0],x,y,w,h}];
  const total=rows.reduce((n,a)=>n+a.cap,0);
  let i=1,sum=rows[0].cap;
  while(i<rows.length-1 && Math.abs(sum+rows[i].cap-total/2)<Math.abs(sum-total/2))sum+=rows[i++].cap;
  const f=sum/total,left=rows.slice(0,i),right=rows.slice(i);
  return w>=h?[...tile(left,w*f,h,x,y),...tile(right,w*(1-f),h,x+w*f,y)]:
    [...tile(left,w,h*f,x,y),...tile(right,w,h*(1-f),x,y+h*f)];
}
export function color(n){
  if(!Number.isFinite(n))return '#34404d';
  const strength=Math.min(3,Math.ceil(Math.abs(n)*1.2));
  return (n<0?['#3c4752','#773943','#a23445','#c32340']:['#3c4752','#165651','#086953','#007852'])[strength];
}
