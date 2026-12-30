import {metric,triggered,isoText as L,esc,money} from './core.mjs';
export function rules({read,write,notice,stamp,update,zone}){
  let symbol='',kind='above',feedback='';
  const labels={above:'بلوغ سعر صعودًا',below:'بلوغ سعر هبوطًا',break:'اختراق مقاومة',volume:'ارتفاع السيولة'};
  const list=()=>read('alerts',[]);
  const label=r=>labels[r.kind]+' '+L(money(r.limit,4))+(r.kind==='volume'?' ضعف المتوسط':'');
  function info(stocks,meta){
    const s=stocks.get(symbol),level=meta.levels[symbol],v=metric(kind,s,level);
    const hint=kind==='volume'?'نسبة قيمة التداول إلى متوسط آخر عشرين جلسة. المتوسط '+L(money(level?.avg,0))+' · النسبة الحالية '+L(money(v)):
      'آخر سعر '+L(money(v))+(kind==='break'?' · مقاومة الماسح '+L(money(level?.resistance))+' · إغلاق '+L(meta.levelDate):'');
    return esc(hint);
  }
  function html(stocks,meta){
    if(!stocks.has(symbol))symbol=new URLSearchParams(location.search).get('symbol');
    const all=Array.from(stocks.values()).filter(a=>!a.suspended&&a.price>0).sort((a,b)=>b.marketCap-a.marketCap);
    if(!all.some(a=>a.symbol===symbol))symbol=all[0]?.symbol;
    const defs=list(),history=read('history',[]);
    const target=kind==='break'?meta.levels[symbol]?.resistance:kind==='volume'?1.5:'';
    return `<div class="wt-top"><h2>التنبيهات الذكية</h2>${'Notification' in window?`<button data-action="notify">${read('notify',false)&&Notification.permission==='granted'?'إيقاف إشعارات المتصفح':'تفعيل إشعارات المتصفح'}</button>`:''}</div>
    <p>تُفحص الشروط عند وصول الأسعار وفتح صفحات هذا السوق. كل تنبيه يعمل مرة واحدة ويمكن إعادة تفعيله. قد تتأخر الأسعار حسب المصدر.</p>
    <form id="wt-rule">
    <label>السهم<input id="wt-symbol" list="wt-symbols" autocomplete="off" value="${esc(symbol)}" required><datalist id="wt-symbols">${all.map(a=>`<option value="${esc(a.symbol)}">${esc(a.name)}</option>`).join('')}</datalist></label>
    <label>الشرط<select id="wt-kind">${Object.entries(labels).map(([k,t])=>`<option value="${k}" ${kind===k?'selected':''}>${t}</option>`).join('')}</select></label>
    <label>${kind==='volume'?'مضاعف السيولة':'السعر المستهدف'}<input id="wt-limit" type="number" inputmode="decimal" min="0.0001" step="any" value="${target??''}" placeholder="أدخل القيمة" required></label>
    <button class="wt-main">إضافة التنبيه</button></form>
    <p id="wt-hint">${esc(stocks.get(symbol)?.name)} · ${info(stocks,meta)}</p><p class="wt-note" role="status" id="wt-msg">${esc(feedback)}</p>
    ${defs.map(a=>`<div class="wt-line"><span><b>${L(esc(a.symbol))}</b> · ${esc(label(a))} · ${a.on?'نشط':a.fired?'تحقّق':'متوقف'}</span><span><button data-flip="${esc(a.id)}">${a.on?'إيقاف':'تفعيل'}</button> <button data-remove="${esc(a.id)}">حذف</button></span></div>`).join('')||'<p>لم تضف أي تنبيهات لهذا السوق بعد.</p>'}
    ${history.length?'<h3>آخر التنبيهات</h3>'+history.map(a=>`<div class="wt-line"><a href="technical-analysis.html?symbol=${encodeURIComponent(a.symbol)}">${esc(a.text)}</a><span>${stamp(a.at)}</span></div>`).join(''):''}`;
  }
  function evaluate(stocks,meta,asOf){
    const rows=list(),history=read('history',[]);
    let dirty=false,fired=false;
    for(const r of rows){
      if(!r.on)continue;
      const s=stocks.get(r.symbol);
      if(!s||s.priceDate!==asOf||s.priceDate<r.date)continue;
      const value=metric(r.kind,s,meta.levels[r.symbol]);
      if(!Number.isFinite(value))continue;
      if(triggered(r,value)){
        r.on=false;r.fired=true;fired=true;
        const text=s.name+' · '+label(r)+' · '+(r.kind==='volume'?'النسبة ':'السعر ')+L(money(value,4));
        history.unshift({text,symbol:r.symbol,at:Date.now()});
        notice(text,'alerts',true);
      }
      if(value!==r.prev||r.date!==asOf){dirty=true;r.prev=value;r.date=asOf;}
    }
    if(dirty)write('alerts',rows);
    if(fired){write('history',history.slice(0,20));write('unread',true);update();}
  }
  function edit(action,value,stocks,meta){
    const rows=list();
    feedback='';
    function fail(t){document.getElementById('wt-msg').textContent=t;}
    if(action==='kind')kind=value;
    if(action==='symbol'||action==='add'){
      const input=document.getElementById('wt-symbol').value.trim().toUpperCase();
      const s=stocks.get(input)||Array.from(stocks.values()).find(a=>a.name===input||a.nameEn?.toUpperCase()===input);
      if(!s||s.suspended||!(s.price>0))return fail('اختر سهمًا متاحًا من القائمة.');
      symbol=s.symbol;
      if(action==='add'){
        const limit=Number(document.getElementById('wt-limit').value),prev=metric(kind,s,meta.levels[symbol]);
        if(!(limit>0&&Number.isFinite(limit)))return fail('أدخل قيمة موجبة.');
        if(!Number.isFinite(prev))return fail('بيانات السيولة غير مكتملة لهذا السهم.');
        if(kind==='below'?limit>=prev:kind==='break'?limit<prev:limit<=prev)return fail('الشرط متحقق الآن. اختر مستوى جديدًا أو غيّر اتجاه التنبيه.');
        if(rows.some(r=>r.symbol===symbol&&r.kind===kind&&r.limit===limit&&r.on))return fail('التنبيه مفعّل مسبقًا.');
        rows.unshift({id:crypto.randomUUID(),symbol,kind,limit,prev,on:true,date:s.priceDate});
        feedback='حُفظ التنبيه على هذا الجهاز.';
      }
    }
    if(action==='remove')rows.splice(rows.findIndex(r=>r.id===value),1);
    if(action==='flip'){
      const a=rows.find(r=>r.id===value);
      if(!a)return;
      a.on=!a.on;a.fired=false;a.prev=metric(a.kind,stocks.get(a.symbol),meta.levels[a.symbol]);
      if(a.on)feedback='سيرسل التنبيه عند العبور التالي للمستوى.';
    }
    if(!write('alerts',rows))return fail('تعذر حفظ التنبيه. تحقق من مساحة التخزين.');
    update();
  }
  return {html,evaluate,edit,count:()=>list().filter(r=>r.on).length};
}
