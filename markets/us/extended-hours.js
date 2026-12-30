// Display-only overlay. These prices never enter MarketPrices or portfolio execution.
(() => {
  const endpoint='https://portalnode-markets-us-extended.aaltaleedi42.workers.dev/sessions';
  const now=()=>Math.floor(Date.now()/1000);
  const $=id=>document.getElementById(id);
  if(!window.WaslHours)return;
  const {windows}=window.WaslHours;
  const iso=v=>'\u2066'+v+'\u2069';
  const labels={pre:'قبل الافتتاح',post:'بعد الإغلاق'};
  const paths={post:'<path d="M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z"/>',
    pre:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>'};
  const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths[k]}</svg>`;
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const fmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:2,minimumFractionDigits:2});
  const date=s=>s.split('-').reverse().join('/');
  const cash=n=>n>0&&n<0.01?n.toPrecision(3):fmt.format(n);
  function change(pct){
    const n=Math.abs(pct);
    if(n>0&&n<0.0005)return (pct<0?'−':'+')+'<0.001%';
    return (pct>0?'+':'')+pct.toFixed(n>0&&n<.005?3:2)+'%';
  }
  const panel=$('extended-hours'),order=$('ext-sort'),info=$('ext-info');
  const buttons=[...panel.querySelectorAll('[data-session]')];
  for(const button of buttons)button.insertAdjacentHTML('afterbegin',icon(button.dataset.session));
  let session=windows(now()),key='',kind='',sort='',checked=0,timer,waiting=false,failed=false,refresh=null;
  const rows={pre:new Map(),post:new Map()};
  function transition(){
    session=windows(now());
    const next=session.pre.date+'/'+session.post.date+'/'+session.regular;
    if(next===key)return;
    for(const k of ['pre','post'])if(rows[k].date!==session[k].date){
      rows[k].clear();rows[k].date=session[k].date;
    }
    if(info.open)info.close();
    key=next;
    kind=session.regular?'':session.kind;
    try{if(sessionStorage.getItem('wasl-us-hours-off')===key)kind='';}catch{}
    sort='';checked=0;failed=false;
  }
  function paint(){
    for(const b of buttons){
      b.disabled=session.regular&&b.dataset.session==='pre';
      b.setAttribute('aria-pressed',String(kind===b.dataset.session));
    }
    order.disabled=!kind;order.value=sort;
    const el=$('ext-caption');
    if(!kind){el.textContent=session.regular?'السوق مفتوح · تظهر أسعار الجلسة العادية.':'اختر جلسة لإظهار السعر الإضافي تحت السعر العادي.';return;}
    const active=session.active&&kind===session.kind;
    const count=rows[kind].size;
    const source=failed?(count?'تعذر التحديث، تظهر آخر قراءة':'تعذّر الجلب، سنعيد المحاولة'):
      !checked?'جارٍ التحميل…':count?iso(count)+' سهم · آخر فحص '+iso(clock.format(checked*1000)):'لا توجد أسعار متاحة بعد';
    el.textContent=[labels[kind]+' · '+iso(date(session[kind].date)),source,'بتوقيت نيويورك'+(active?' · قد تتأخر البيانات':' · انتهت الجلسة')].join(' · ');
    $('ext-note').hidden=!kind;
    $('ext-note').textContent='التغيّر الإضافي من إغلاق '+iso(date(session[kind].baseDate))+' · اضغط السعر الإضافي لمعرفة الوقت والمصدر.';
  }
  function redraw(){
    $('ext-note').hidden=!kind;
    paint();refresh?.();
  }
  function accept(frame){
    if(frame?.market!=='us'||!Number.isInteger(frame.checked)||frame.checked>now()+60||
      frame.checked<checked||!Array.isArray(frame.quotes))return false;
    if(frame.pre!==session.pre.date||frame.post!==session.post.date)return false;
    for(const r of frame.quotes){
      if(!/^[A-Z]{1,6}$/.test(r.symbol)||r.symbol==='SPX')continue;
      for(const k of ['pre','post']){
        const q=r[k],slot=session[k];
        if(!q||!Number.isFinite(q.price)||q.price<=0||!Number.isFinite(q.base)||q.base<=0||
          !['TradingView','Yahoo Finance'].includes(q.source)||!Number.isFinite(q.pct))continue;
        if(q.at!=null&&(!Number.isInteger(q.at)||q.at<slot.from||q.at>=slot.to||q.at>frame.checked))continue;
        const old=rows[k].get(r.symbol);
        if(old?.at&&q.at&&q.at<old.at)continue;
        rows[k].set(r.symbol,{...q,checked:frame.checked});
      }
    }
    checked=frame.checked;return true;
  }
  function schedule(){
    clearTimeout(timer);
    if(document.hidden)return;
    const ms=Date.now(),t=Math.floor(ms/1000),date=USMarketTime.day(t);
    const cadence=session.active||failed?15000:120000;
    const boundaries=[session.pre.to,session.post.to,USMarketTime.start(date)-19800,USMarketTime.close(date)];
    const delay=Math.min(cadence,...boundaries.map(b=>b*1000-ms).filter(d=>d>0));
    timer=setTimeout(poll,delay);
  }
  async function poll(){
    if(document.hidden)return;
    const before=key;
    transition();
    if(before!==key)redraw();
    // Keep the opening bell independent of slow or failed quote requests.
    schedule();
    if(!kind||waiting)return;
    waiting=true;
    const requestKey=key;
    try{
      const res=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(13500)});
      if(!res.ok)throw Error('feed');
      const incoming=await res.json();
      transition();
      if(requestKey===key&&kind)failed=!accept(incoming);
    }catch{if(requestKey===key)failed=true;}
    finally{
      waiting=false;
      transition();
      redraw();
    }
  }
  function get(stock){
    return !kind||stock.suspended?null:rows[kind].get(stock.symbol);
  }
  function cells(stock){
    if(!kind)return ['',''];
    const q=get(stock);
    if(!q){
      const blank='<span class="ext-blank" title="لا يوجد سعر متاح لهذه الجلسة">—</span>';
      return [blank,blank];
    }
    const hint=labels[kind]+' · '+(q.at?'وقت السعر '+iso(clock.format(q.at*1000)):'وقت الفحص '+iso(clock.format(q.checked*1000)))+' بتوقيت نيويورك';
    const price=`<button class="ext-value" type="button" data-ext-stock="${stock.symbol}" title="${hint}" aria-label="${labels[kind]} ${stock.symbol} ${cash(q.price)}">${icon(kind)}${iso(cash(q.price))}</button>`;
    // Keep two decimal places in both rows, with finer detail in the dialog.
    const tiny=q.pct!==0&&Math.abs(q.pct)<.005;
    const label=tiny?(q.pct<0?'-':'+')+'&lt;0.01%':change(q.pct);
    const pct=`<span class="num ext-pct ${q.pct>0?'up':q.pct<0?'down':'flat'}">${iso(label)}</span>`;
    return [price,pct];
  }
  for(const button of buttons)button.addEventListener('click',()=>{
    transition();const k=button.dataset.session;
    if(k==='pre'&&session.regular){redraw();schedule();return;}
    kind=kind===k?'':k;sort='';
    try{sessionStorage.setItem('wasl-us-hours-off',kind?'':key);}catch{}
    redraw();poll();
  });
  order.addEventListener('change',()=>{sort=order.value;redraw();});
  document.addEventListener('click',event=>{
    const button=event.target.closest('[data-ext-stock]');
    if(!button||!kind)return;
    const symbol=button.dataset.extStock,q=rows[kind].get(symbol);
    if(!q)return;
    const set=(k,v)=>info.querySelector('[data-field="'+k+'"]').textContent=v;
    set('heading',iso(symbol)+' · '+labels[kind]);
    set('quote',iso(cash(q.price))+' دولار · '+iso(change(q.pct)));
    set('base','مقارنة بإغلاق '+iso(date(session[kind].baseDate))+' عند '+iso(cash(q.base))+' دولار');
    set('sample',q.at?'آخر قراءة للسعر · '+iso(date(session[kind].date)+' '+clock.format(q.at*1000))+' بتوقيت نيويورك':'جلسة '+iso(date(session[kind].date))+' · لا يوفّر المصدر وقت آخر صفقة.');
    set('provider','المصدر '+iso(q.source)+' · آخر فحص '+iso(clock.format(q.checked*1000))+' بتوقيت نيويورك');
    info.showModal();
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else poll();});
  window.addEventListener('pageshow',e=>{if(e.persisted)poll();});
  globalThis.ExtendedHours={
    cells,
    get sort(){return kind?sort:'';},
    clearSort(){sort='';order.value='';},
    compare(a,b){
      const x=get(a),y=get(b);
      if(!x||!y)return Number(!x)-Number(!y)||a.symbol.localeCompare(b.symbol);
      return (x.pct-y.pct)*(sort==='up'?-1:1)||a.symbol.localeCompare(b.symbol);
    },
    start(update){refresh=update;transition();paint();poll();}
  };
})();
