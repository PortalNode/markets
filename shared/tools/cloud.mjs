import {newCode,vault,personal,hash} from './vault.mjs';
import {esc,isoText as L} from './core.mjs';
export function connect({id,zone,refresh,notice,stamp}){
  const key='wasl-vault-v1-'+id;
  const state=()=>{try{return JSON.parse(localStorage.getItem(key));}catch{return null;}};
  const store=()=>personal(id,localStorage);
  let draft='',preview=null,busy=false,message='',error='',nextTry=0,lastCheck=0;
  const end=(msg='')=>{draft='';preview=null;message=msg;error='';};
  function remember(code,result,digest){
    localStorage.setItem(key,JSON.stringify({code,revision:result.revision,at:result.at,digest}));
    end('حُفظت النسخة المشفّرة.');
  }
  function summary(data){
    return store().counts(data).map((n,i)=>L(n)+' '+['صفقة','مفضلة','مراقبة','رسم'][i]).join(' · ');
  }
  function render(){
    const s=state();
    return `<h2>المزامنة السحابية</h2><p>تخص هذه النسخة ${zone} فقط. تشمل المحفظة والمفضلة وقائمة المراقبة ورسومات الشارت. تُشفّر البيانات في جهازك قبل الرفع.</p>
    <div class="wt-line"><strong>هذا الجهاز</strong><span>${summary(store().snapshot())}</span></div>
    ${s?`<div class="wt-line"><strong>آخر مزامنة</strong><span>${stamp(s.at)}</span></div>`:''}
    <p role="status" class="${error?'wt-error':'wt-note'}">${esc(busy?'جارٍ الاتصال…':error||message)}</p>
    <fieldset ${busy?'disabled':''}>
    ${preview?`<strong>النسخة السحابية · ${stamp(preview.at)}</strong><p>${summary(preview.data)}</p><p>ستستبدل الاستعادة بيانات هذا السوق على الجهاز وتعيد تحميل الصفحة. احفظ أي تعديلات محلية تريد الاحتفاظ بها.</p>
      <button data-cloud="restore" class="wt-main">استبدال بيانات الجهاز</button> <button data-cloud="cancel">إلغاء</button>`:
    draft?`<p>احفظ الرمز في مكان آمن. من يملكه يمكنه قراءة النسخة وتعديلها، ولا يمكننا استرجاعه لك إذا فقدته. عند التفعيل يُحفظ الرمز في هذا المتصفح، فاستخدم جهازًا موثوقًا.</p>
      <input aria-label="رمز الاستعادة الخاص" class="wt-code" readonly value="${esc(draft)}">
      <button data-cloud="copy">نسخ الرمز</button> ${!s?'<button data-cloud="create" class="wt-main">حفظت الرمز، فعّل المزامنة</button>':''} <button data-cloud="cancel">إغلاق</button>`:
    s?`<p>تُرفع التعديلات تلقائيًا أثناء فتح «وَصْل». لمراجعة بيانات جهاز آخر اضغط «جلب النسخة».</p>
    <button data-cloud="save" class="wt-main">مزامنة الآن</button> <button data-cloud="read">جلب النسخة</button> <button data-cloud="show">إظهار الرمز</button> <button data-cloud="stop">فصل الجهاز</button> <button data-cloud="delete" class="wt-error">حذف النسخة السحابية</button>`:
    `<button data-cloud="start" class="wt-main">إنشاء نسخة مشفّرة</button>
    <form id="wt-recover"><label>استعادة نسخة من جهاز آخر<input class="wt-code" name="secret" type="password" autocomplete="off" required placeholder="أدخل رمز الاستعادة"></label><button type="submit">معاينة النسخة</button></form>`}
    </fieldset>`;
  }
  async function action(type,secret='',auto=false){
    if(busy)return;
    busy=true;
    if(!auto){error='';message='';}
    let changed=!auto;
    try{
      const s=state();
      if(type==='start'){end();draft=newCode(id);}
      if(type==='cancel')end();
      if(type==='show'){end();draft=s.code;}
      if(type==='copy'){await navigator.clipboard.writeText(draft);message='نُسخ الرمز.';}
      if(type==='stop'&&confirm('هل حفظت الرمز؟ سيتوقف الرفع ويُحذف الرمز من هذا الجهاز فقط.')){
        localStorage.removeItem(key);end('تم فصل الجهاز. بقيت بياناته المحلية.');
      }
      if(type==='delete'&&confirm('حذف النسخة السحابية لهذا السوق نهائيًا؟ تبقى البيانات في هذا الجهاز.')){
        await (await vault(id,s.code)).remove(s.revision);
        localStorage.removeItem(key);end('حُذفت النسخة السحابية.');
      }
      if(type==='read'){
        refresh();
        const code=secret.trim()||s?.code;
        const remote=await (await vault(id,code)).read();
        store().validate(remote.data);
        end();preview={...remote,code,local:await hash(store().snapshot())};
      }
      if(type==='restore'){
        const r=preview;
        const latest=await (await vault(id,r.code)).read();
        const digest=await hash(r.data);
        if(latest.revision!==r.revision||r.local!==await hash(store().snapshot())){
          end();throw Error('تغيّرت البيانات. اجلب النسخة من جديد.');
        }
        store().restore(r.data);
        remember(r.code,r,digest);
        location.reload();
      }
      if(type==='create'||type==='save'){
        const code=type==='create'?draft:s?.code;
        if(!code)return;
        const data=store().snapshot(),digest=await hash(data);
        if(auto&&digest===s.digest){
          if(Date.now()-lastCheck<120000)return;
          lastCheck=Date.now();
          const remote=await (await vault(id,code)).read();
          if(remote.revision!==s.revision)throw Error('توجد نسخة أحدث على جهاز آخر. اجلب النسخة لمراجعتها.');
          return;
        }
        if(!auto)refresh();
        const result=await (await vault(id,code)).save(data,type==='create'?'new':s.revision);
        if(type==='create'||state()?.code===code)remember(code,result,digest);
        lastCheck=Date.now();changed=true;
      }
    }catch(e){
      const prev=error;
      error=/[\u0600-\u06ff]/.test(e.message)?e.message:'تعذرت المزامنة. تحقق من الاتصال والتخزين وأعد المحاولة.';
      if(auto&&error!==prev)notice(error,'cloud');
      nextTry=Date.now()+60000;
      changed=true;
    }finally{busy=false;if(changed)refresh();}
  }
  const tick=()=>{if(state()&&!busy&&!draft&&!preview&&Date.now()>nextTry)action('save','',true);};
  setInterval(()=>{if(!document.hidden)tick();},6000);
  document.addEventListener('visibilitychange',tick);
  window.addEventListener('portfolio:change',tick);
  return {render,action,connected:()=>!!state(),issue:()=>!!error};
}
