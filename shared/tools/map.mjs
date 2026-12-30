import {money,percent,esc,isoText as L,tile,color} from './core.mjs';
export function heatmap(root,sa){
  let scope='',period='day',items=[],last;
  const options=[['day','اليوم'],['month3','ثلاثة أشهر'],['month6','ستة أشهر'],['year1','سنة'],['ytd','منذ بداية السنة']];
  function html(sectors){
    return `<div class="wt-top"><h2>خريطة السوق الحرارية</h2><div class="wt-picks">
    <select aria-label="القطاع" id="wt-sector"><option value="">كل القطاعات</option>${sectors.map(s=>`<option ${scope===s.name?'selected':''}>${esc(s.name)}</option>`).join('')}</select>
    <select aria-label="فترة الأداء" id="wt-time">${options.map(([k,t])=>`<option value="${k}" ${period===k?'selected':''}>${t}</option>`).join('')}</select></div></div>
    <div class="wt-legend"><span>المساحة بحسب القيمة السوقية</span><span>هبوط ${[-3,-1,-.2,0,.2,1,3].map(x=>`<i style="background:${color(x)}"></i>`).join('')} صعود</span></div>
    <div id="wt-map"></div><div id="wt-details" aria-live="polite"></div>
    <p>اختر قطاعًا لعرض شركاته، أو سهمًا لفتح الشارت. يعرض الرمادي الثبات أو غياب الأداء. يُستبعد من الخريطة السهم بلا قيمة سوقية.</p>`;
  }
  function paint(sectors){
    const map=root.querySelector('#wt-map');
    if(!map)return;
    const rows=sectors.filter(s=>!scope||s.name===scope).map(s=>{
      const stocks=s.stocks.filter(a=>!a.suspended&&a.marketCap>0).map(a=>({...a,cap:a.marketCap,value:a[period]}));
      const valid=stocks.filter(a=>Number.isFinite(a.value)),base=valid.reduce((v,a)=>v+a.cap,0);
      return {name:s.name,stocks,cap:stocks.reduce((v,a)=>v+a.cap,0),value:base?valid.reduce((v,a)=>v+a.cap*a.value,0)/base:null};
    }).filter(s=>s.cap>0);
    const w=map.clientWidth,h=map.clientHeight;
    items=[];
    function cell(a,small=false){
      const {x,y,w,h}=a,idx=items.push(a)-1,stock=!!a.symbol;
      const title=a.name+' · '+L(percent(a.value)),label=stock?String(a.symbol):a.name;
      const short=stock&&w>88&&h>64?sa?a.name:label:label;
      const txt=w>30&&h>17?`<b>${esc(short)}</b>${w>48&&h>36?`<span>${L(percent(a.value))}</span>`:''}`:'';
      const attrs=`class="wt-cell" data-idx="${idx}" aria-label="${esc(title)}" title="${esc(title)}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${color(a.value)};font-size:${Math.max(11,Math.min(small?16:24,Math.sqrt(w*h)/6))}px"`;
      return stock?`<a ${attrs} href="technical-analysis.html?symbol=${encodeURIComponent(a.symbol)}">${txt}</a>`:`<button ${attrs} data-sector="${esc(a.name)}">${txt}</button>`;
    }
    function group(a){
      if(scope)return tile(a.stocks,w,h).map(t=>cell(t)).join('');
      if(a.w<112||a.h<84)return cell(a,true);
      const band=28;
      return cell({...a,h:band},true)+tile(a.stocks,a.w,a.h-band,a.x,a.y+band).map(t=>cell(t,true)).join('');
    }
    const focused=map.contains(document.activeElement)?document.activeElement.dataset.idx:null;
    map.innerHTML=tile(rows,w,h).map(group).join('')||'<p>لا تتوفر قيم سوقية لهذا الاختيار.</p>';
    if(focused!=null)map.querySelector('[data-idx="'+focused+'"]')?.focus({preventScroll:true});
    detail(last??0);
  }
  function detail(i){
    const a=items[i]||items[0],el=root.querySelector('#wt-details');
    if(!el||!a)return;
    el.textContent=a.name+' · '+(a.symbol?L(a.symbol)+' · '+L(money(a.price))+(sa?' ريال':' دولار'):L(a.stocks.length)+' شركة · أداء مرجّح')+' · '+L(percent(a.value))+' · قيمة سوقية '+L(money(a.cap))+(sa?' مليون ريال':' مليار دولار');
  }
  for(const event of ['pointerover','focusin'])root.addEventListener(event,e=>{
    const cell=e.target.closest('[data-idx]');
    if(cell){last=+cell.dataset.idx;detail(last);}
  });
  return {html,paint,select(k,v){if(k==='wt-sector')scope=v;else period=v;last=0;}};
}
