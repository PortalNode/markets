import {compare,followed,isoText as L,esc,money,percent} from './core.mjs';
import {heatmap} from './map.mjs';
import {connect} from './cloud.mjs';
import {rules} from './alerts.mjs';

const id=document.querySelector('.market-options [aria-current]')?.dataset.market;
if(['sa','us'].includes(id)&&window.MarketPrices)start(id);
function start(id){
  const sa=id==='sa',zone=sa?'السوق السعودي':'السوق الأمريكي',index=sa?'TASI':'SPX',stream=window.MarketPrices;
  const prefix=sa?'saudi-sectors-':'us-halal-',ns='wasl-'+id+'-';
  const stamp=t=>t?L(new Date(t).toLocaleString('en-GB',{timeZone:sa?'Asia/Riyadh':'America/New_York',dateStyle:'short',timeStyle:'short'})):'—';
  const read=(k,d)=>{try{return JSON.parse(localStorage.getItem(ns+k))??d;}catch{return d;}};
  function write(k,v){try{localStorage.setItem(ns+k,JSON.stringify(v));return true;}catch{return false;}}
  const shell=document.createElement('section');
  shell.id='wasl-tools';shell.setAttribute('aria-label','أدوات وَصْل');
  const names={map:'الخريطة الحرارية',alerts:'التنبيهات',changes:'منذ آخر زيارة',cloud:'المزامنة',health:'سلامة البيانات'};
  const paths={map:'M3 3h18v18H3zM11 3v18M11 12h10',alerts:'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3zM10 21h4',changes:'M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l3 2',cloud:'M6 18a4 4 0 0 1-1-8 7 7 0 0 1 13-1 5 5 0 0 1 0 10M12 21V10m-4 4 4-4 4 4',health:'M2 12h5l3-8 4 16 3-8h5'};
  shell.innerHTML=`<div class="wt-bar">${Object.entries(names).map(([key,label])=>`<button data-tool="${key}" aria-expanded="false" aria-controls="wt-view"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[key]}"/></svg>${label}<small hidden></small></button>`).join('')}</div><div id="wt-view" hidden></div>`;
  document.querySelector('header.site-bar').after(shell);
  const root=shell.querySelector('#wt-view'),toast=document.createElement('div');
  toast.id='wt-toast';toast.hidden=true;toast.setAttribute('role','status');document.body.append(toast);
  let view='',snapshot,meta,stocks=new Map(),scope='mine',problem='',loading=false,first=true,noticeTimer,retryTimer;
  const home=!!document.querySelector('#market-stats');
  const health=read('health',{}), previous=read('visit',null);
  let delta={prices:[],reports:[],events:[]},baseline=previous,latest;
  try{
    const saved=JSON.parse(sessionStorage.getItem(ns+'baseline'));
    if(saved&&previous&&Date.now()-previous.at<1800000&&performance.getEntriesByType('navigation')[0]?.type!=='reload') baseline=saved.value;
    else sessionStorage.setItem(ns+'baseline',JSON.stringify({value:previous}));
  }catch{}
  const followedNow=()=>{try{return followed(localStorage,prefix,sa);}catch{return new Set();}};
  const heat=heatmap(root,sa);
  const refresh=target=>{badges();if(view===target)render();};
  const cloud=connect({id,zone,stamp,notice,refresh:()=>refresh('cloud')});
  const alerts=rules({read,write,notice,stamp,zone,update:()=>refresh('alerts')});
  function notice(text,tool,system=false){
    toast.hidden=false;toast.innerHTML=`<button data-open="${tool}">${esc(text)}</button><button aria-label="إغلاق">×</button>`;
    clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>toast.hidden=true,9500);
    if(system&&read('notify',false)&&'Notification'in window&&Notification.permission==='granted'){
      const opts={body:text,icon:new URL('../brand/wasl-180.png',location.href).href,tag:id+text,data:{market:id,tool}};
      try{new Notification('وَصْل · '+zone,opts);}catch{
        navigator.serviceWorker?.getRegistration().then(r=>r?.showNotification('وَصْل · '+zone,opts)).catch(()=>{});
      }
    }
  }
  toast.onclick=e=>{toast.hidden=true;if(e.target.dataset.open){open(e.target.dataset.open);shell.scrollIntoView({block:'start'});}};
  function status(k,ok,detail,at=Date.now()){
    const old=health[k];
    health[k]={ok,detail,at:ok?at:old?.at,checked:Date.now()};
    if(!ok&&old?.ok!==false&&!document.hidden)notice('تعذر تحديث '+titles[k]+' · راجع سلامة البيانات','health',true);
    write('health',health);
  }
  const titles={prices:'الأسعار',chart:'الشارت',finance:'النتائج المالية'};
  function badges(){
    const stuck=Object.values(health).some(s=>s.ok===false);
    const tracked=followedNow();
    const mine=s=>!tracked.size||tracked.has(s);
    const count=delta.prices.filter(p=>mine(p.s)).length+delta.reports.filter(p=>mine(p.s)).length+delta.events.filter(p=>mine(p.symbol)).length;
    const values={map:'',alerts:read('unread',false)?'جديد':alerts.count(),cloud:cloud.issue()?'!':cloud.connected()?'متصل':'',
      changes:count||'',health:stuck||problem?'تنبيه':Object.keys(health).length===3?'سليم':'فحص'};
    for(const b of shell.querySelectorAll('[data-tool]')){
      const k=b.dataset.tool,n=b.querySelector('small');
      b.setAttribute('aria-expanded',String(view===k));
      b.classList.toggle('wt-bad',k==='health'&&(stuck||!!problem)||k==='cloud'&&cloud.issue());
      n.textContent=values[k]?L(values[k]):'';n.hidden=!values[k];
    }
  }
  function changes(){
    const tracked=followedNow();
    const show=s=>scope==='all'||tracked.has(s);
    const rows=delta.prices.filter(a=>show(a.s)),reports=delta.reports.filter(a=>show(a.s)),events=delta.events.filter(a=>show(a.symbol));
    const result=s=>esc(meta.reports[s]?.page||'index.html')+'?symbol='+encodeURIComponent(s);
    const name=s=>esc(stocks.get(s)?.name||s);
    const links=events.map(a=>{
      const url=/^https:\/\/(?:www\.)?(saudiexchange\.sa|sec\.gov)\//.test(a.url)?a.url:result(a.symbol);
      return `<div class="wt-line"><a href="${esc(url)}" target="_blank" rel="noopener">${name(a.symbol)} · ${esc(a.title)}</a><span>${L(esc(a.t.slice(0,10)))}</span></div>`;
    });
    return `<div class="wt-top"><h2>ماذا تغيّر منذ آخر زيارة؟</h2><select id="wt-scope" aria-label="نطاق الملخص"><option value="mine">أسهمي</option><option value="all" ${scope==='all'?'selected':''}>جميع الشركات</option></select></div>
      <p>${baseline?'مقارنة مع '+stamp(baseline.at):'هذه أول زيارة لهذا السوق. حُفظت الأسعار والنتائج للمقارنة عند عودتك.'}</p>
      ${scope==='mine'?'<p>تشمل أسهمك المفضلة ومراكز المحفظة وقائمة المراقبة. اختر «جميع الشركات» للاطلاع على بقية السوق.</p>':''}
      ${baseline?`<h3>حركة الأسعار · ${L(rows.length)}</h3>
      ${rows.map(a=>`<div class="wt-line"><a href="technical-analysis.html?symbol=${encodeURIComponent(a.s)}">${name(a.s)} · ${L(esc(a.s))}</a><span>${L(money(a.prev))} ← ${L(money(a.p))} <b class="${a.pct>0?'wt-gain':'wt-loss'}">${L(percent(a.pct))}</b></span></div>`).join('')||'<p>لا توجد تغيّرات سعرية ضمن هذا الاختيار.</p>'}
      <h3>النتائج المالية · ${L(reports.length)}</h3>
      ${reports.map(a=>`<div class="wt-line"><a href="${result(a.s)}">${name(a.s)}</a><span>${a.revised?'تعديل نتيجة':'نتيجة جديدة'} · ${L(esc(a.period))}</span></div>`).join('')||'<p>لا توجد نتائج جديدة.</p>'}
      <h3>الإعلانات والتوزيعات · ${L(links.length)}</h3>${links.join('')||'<p>لا توجد إضافات في المصادر المتاحة.</p>'}`:''}
      ${!sa?'<p>يشمل الملخص إعلانات الأرباح والتوزيعات المرصودة. '+(meta.filingsThrough?'إفصاحات الشركات متاحة حتى '+L(meta.filingsThrough):'فهرس الإفصاحات الأمريكية الأخرى غير متاح حاليًا.')+'</p>':''}
      <button data-action="reset">بدء مقارنة جديدة من الآن</button>`;
  }
  let monitor=null;
  function disclosures(){
    const d=meta?.disclosures;
    if(!sa||!d)return '';
    const reasons={units:'وحدة أو جدول غير مكتمل',statement:'اختلاف عن ملخص القوائم',duplicate:'إفصاح آخر للفترة نفسها',variance:'اختلاف عن السجل',missing:'بنود ناقصة',fiscal:'الفترة المالية',source:'مصدر غير مطابق',change:'نسبة غير متسقة'};
    const when=monitor?.lastSuccess||monitor?.exchange;
    return `<h3>إعلانات النتائج</h3><p>آخر فحص ناجح للمصدر · ${stamp(when)} · آخر مراقبة للنشر · ${stamp(monitor?.site)}</p>
      <p>نتائج معلنة في ملخصات ${L(d.applied)} شركة، منها ${L(d.matched)} طابقت بنودها المتاحة ملخص القوائم.</p>
      <details><summary>إفصاحات للمراجعة · ${L(d.review.length)}</summary><p>تبقى الأرقام السابقة متاحة إلى حين التحقق من الوحدة والفترة وبنود الإفصاح.</p>
      ${d.review.map(x=>`<div class="wt-line"><a href="${esc(x.page)}?symbol=${esc(x.symbol)}">${esc(x.name)}</a><span>${L(esc(x.end))} · ${reasons[x.error]||'مراجعة البيانات'}</span><span>${L(esc(x.id))}</span></div>`).join('')}</details>`;
  }
  function healthView(){
    return `<div class="wt-top"><h2>سلامة البيانات</h2><button data-action="check" ${loading?'disabled':''}>${loading?'جارٍ الفحص…':'إعادة الفحص'}</button></div>
    <p>آخر اتصال ناجح من هذا الجهاز بتوقيت ${sa?'الرياض':'نيويورك'}. تاريخ البيانات يوضح الجلسة أو آخر ملف متاح.</p>
    ${Object.entries(titles).map(([k,title])=>{
      const h=health[k];
      return `<div class="wt-line"><strong>${title}</strong><span>${esc(h?.detail||'بانتظار الفحص')}</span><span>آخر نجاح · ${stamp(h?.at)}</span><b class="${h?.ok?'wt-gain':'wt-loss'}">${h?h.ok?'متاح':'تحتاج مراجعة':'جارٍ الفحص'}</b></div>`;
    }).join('')}
${disclosures()}
    <p>آخر فحص لنسخة الأسعار المنشورة · ${stamp(snapshot?.priceSource?.checkedAt)}. آخر تحقق من أرشيف الشارت · ${stamp(health.chart?.archiveAt)}.</p>
    <p>يفحص «وَصْل» اتصال الأسعار وشموع المؤشر وتوفر نتائج الشركات أثناء فتح السوق. قد تكون الأسعار متأخرة.</p>`;
  }
  function render(){
    if(!view)return;
    const panel=view==='cloud'?cloud.render():view==='health'?healthView():!snapshot||!meta?'<p>جارٍ تحميل بيانات السوق…</p>':
      view==='map'?heat.html(snapshot.sectors):view==='alerts'?alerts.html(stocks,meta):changes();
    root.innerHTML='<button class="wt-close" data-action="close" aria-label="إغلاق اللوحة">×</button>'+
      (problem?'<p class="wt-error">'+esc(problem)+' <button data-action="check">إعادة المحاولة</button></p>':'')+panel;
    if(view==='map'&&snapshot)heat.paint(snapshot.sectors);
  }
  function open(k){
    view=k;root.hidden=!view;
    if(view==='alerts')write('unread',false);
    if(view==='changes')scope=followedNow().size?'mine':'all';
    if(!view)root.replaceChildren();
    badges();render();
  }
  shell.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b)return;
    const d=b.dataset;
    if(d.tool)open(view===d.tool?'':d.tool);
    if(d.action==='close')open('');
    if(d.action==='check')load();
    if(d.action==='reset'&&latest){baseline=latest;try{sessionStorage.setItem(ns+'baseline',JSON.stringify({value:baseline}));}catch{}record();refresh('changes');}
    if(d.action==='notify'){
      if(!('Notification'in window))return;
      const enabled=Notification.permission==='granted'&&read('notify',false);
      if(!enabled&&await Notification.requestPermission()!=='granted')return notice('لم يُسمح بالإشعارات. تبقى التنبيهات داخل الموقع.','alerts');
      if(!enabled&&'serviceWorker' in navigator){
        try{await navigator.serviceWorker.register('../notify.js',{scope:'../'});}catch{notice('قد لا يدعم المتصفح الإشعارات خارج الصفحة.','alerts');}
      }
      write('notify',!enabled);refresh('alerts');
    }
    if(d.cloud)cloud.action(d.cloud);
    if(d.sector){heat.select('wt-sector',d.sector);render();}
    if(d.flip||d.remove)alerts.edit(d.flip?'flip':'remove',d.flip||d.remove,stocks,meta);
  });
  shell.addEventListener('submit',e=>{
    e.preventDefault();
    if(e.target.id==='wt-recover')cloud.action('read',new FormData(e.target).get('secret'));
    if(e.target.id==='wt-rule')alerts.edit('add','',stocks,meta);
  });
  shell.addEventListener('change',e=>{
    const {id,value}=e.target;
    if(id==='wt-sector'||id==='wt-time'){heat.select(id,value);render();}
    if(id==='wt-kind'||id==='wt-symbol')alerts.edit(id==='wt-kind'?'kind':'symbol',value,stocks,meta);
    if(id==='wt-scope'){scope=value;render();}
  });
  shell.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&view){const old=view;open('');shell.querySelector('[data-tool="'+old+'"]').focus();}
  });
  window.addEventListener('resize',()=>{if(view==='map'&&snapshot)heat.paint(snapshot.sectors);});
  function record(){
    if(!snapshot||!meta)return;
    const events=meta.announcements;
    const now={at:Date.now(),prices:Object.fromEntries([...stocks].map(([s,a])=>[s,a.price])),
      reports:meta.reports,ids:events.map(a=>a.symbol+'-'+a.id)};
    delta=compare(baseline,{...now,events});latest=now;
    if(sa&&baseline){
      const tracked=followedNow(),sent=read('resultNotices',{});
      const news=delta.reports.filter(({s})=>tracked.has(s)&&meta.reports[s].filing&&sent[s]!==meta.reports[s].filing
        &&(!baseline.reports?.[s]||baseline.reports[s].filing||meta.reports[s].period>baseline.reports[s].period));
      if(news.length){
        for(const {s} of news)sent[s]=meta.reports[s].filing;
        write('resultNotices',sent);
        notice('نتائج مالية جديدة · '+news.slice(0,3).map(x=>stocks.get(x.s)?.name||x.s).join('، '),'changes',true);
      }
    }
    if(!write('visit',now))problem='تعذر حفظ ملخص الزيارة في هذا المتصفح.';
  }
  function tick(){
    if(document.hidden)return;
    if(snapshot&&meta){
      stream.applySnapshot(snapshot);
      if(!stream.offline&&stream.lastSuccess&&!outdated(snapshot.asOf))alerts.evaluate(stocks,meta,snapshot.asOf);
      record();
      if(view==='map')heat.paint(snapshot.sectors);
      if(view==='changes')render();
    }
    if(stream.offline)status('prices',false,'تعذّر الاتصال بمصدر الأسعار');
    else if(stream.lastSuccess){
      const day=stream.get(index)?.date||snapshot?.asOf;
      const stale=outdated(day);
      status('prices',!stale,(stale?'تأخر آخر سعر · ':'جلسة ')+L(day||'—'),stream.lastSuccess);
    }
    refresh('health');
  }
  function outdated(day){
    if(!day)return true;
    const date=new Intl.DateTimeFormat('en-CA',{timeZone:sa?'Asia/Riyadh':'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    return Date.parse(date)-Date.parse(day)>4*86400000 ||
      (day<date&&stream.session()&&stream.session(new Date(Date.now()-45*60000)));
  }
  async function get(url){
    const res=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(15000)});
    if(!res.ok)throw Error('unavailable');
    return res.json();
  }
  async function load(){
    if(loading||document.hidden)return;
    loading=true;refresh('health');
    if(sa)get('https://portalnode-markets-sa-results.aaltaleedi42.workers.dev/status').then(info=>{
      monitor=info;refresh('health');
    }).catch(()=>{});
    const [file,summary,fin,archive,bar]=await Promise.allSettled([get('data.json'),get('market-index.json'),
      get(sa?'financial-map.json':'financials.json'),get('ohlc/'+index+'.json'),
      get('https://portalnode-markets-'+id+'-charts.aaltaleedi42.workers.dev/bars?symbol='+index+'&interval=1d')]);
    const data=file.value,m=summary.value,b=bar.value;
    const ok=m?.market===id&&Object.keys(m.reports||{}).length>0&&m.financialDate&&Array.isArray(m.announcements);
    const chartOK=b?.symbol===index&&b?.interval==='1d'&&b?.bars?.at(-1)?.[4]>0&&b.asOf>0&&b.asOf<Date.now()/1000+60;
    const a=archive.value;
    const stored=a?.symbol===index&&a.officialThrough&&a.d?.at(-1)===a.officialThrough&&a.c?.at(-1)>0;
    const financialOK=!!ok&&Object.keys((sa?fin.value?.snapshot:fin.value?.companies)||{}).length>=Object.keys(m.reports).length*0.9;
    const lastBar=chartOK?new Date(b.asOf*1000).toISOString().slice(0,10):null;
    const archiveInfo=stored?'الإغلاق المحفوظ '+L(a.officialThrough):'أرشيف المؤشر غير متاح';
    status('chart',!!(stored&&chartOK&&!outdated(lastBar)),archiveInfo+' · '+(chartOK?'آخر شمعة مباشرة '+stamp(b.asOf*1000):'المصدر المباشر غير متاح'));
    health.chart.archiveAt=stored?Date.now():read('archiveAt',0);
    if(stored)write('archiveAt',health.chart.archiveAt);
    status('finance',financialOK,financialOK?'نسخة النتائج · '+L(m.financialDate.slice(0,10))+' · '+L(Object.keys(m.reports).length)+' شركة':'تعذر فحص النتائج');
    if(data?.sectors?.length&&ok&&data.asOf===m.asOf){
      const selected=new URLSearchParams(location.search).get('symbol');
      const changed=sa&&meta&&Object.keys(m.reports).some(s=>m.reports[s].digest!==meta.reports[s]?.digest);
      problem='';snapshot=data;meta=m;
      if(changed)window.dispatchEvent(new CustomEvent('wasl:results',{detail:{selected}}));
      stocks=new Map(snapshot.sectors.flatMap(s=>s.stocks).map(a=>[a.symbol,a]));
      stream.applySnapshot(snapshot);
      if(!home&&alerts.count())stream.refreshTurnover(snapshot);
    }else{
      problem='تعذر تحميل بيانات حديثة. ستتم إعادة المحاولة تلقائيًا.';
      if(!data)notice(problem,'health');
    }
    loading=false;tick();
    if(first||!snapshot||view==='alerts'&&!root.querySelector('#wt-rule')||view==='map'&&!root.querySelector('#wt-map'))render();
    first=false;
    clearTimeout(retryTimer);
    retryTimer=setTimeout(load,problem||!chartOK||alerts.count()?60000:300000);
  }
  stream.watch(tick);
  setInterval(()=>{if(!document.hidden)tick();},30000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
  window.addEventListener('offline',()=>{status('prices',false,'انقطع اتصال الجهاز');refresh('health');});
  window.addEventListener('online',load);
  window.addEventListener('storage',e=>{if(e.key===ns+'alerts')refresh('alerts');});
  badges();load();
  const desired=new URLSearchParams(location.search).get('tool');
  if(Object.hasOwn(names,desired))open(desired);
}
