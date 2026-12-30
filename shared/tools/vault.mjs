const host='https://portalnode-markets-sync.aaltaleedi42.workers.dev/v1/';
const encode=txt=>new TextEncoder().encode(txt);
const rand=n=>crypto.getRandomValues(new Uint8Array(n));
function b64(bytes){
  let binary='';
  for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
export const newCode=id=>'W1-'+id+'-'+b64(rand(32));
export const hash=async v=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',encode(JSON.stringify(v)))));
export async function vault(id,code){
  if(!new RegExp('^W1-'+id+'-[A-Za-z0-9_-]{43}$').test(code))throw Error('تحقق من رمز الاستعادة والسوق المختار.');
  const raw=decode(code.slice(6));
  if(b64(raw)!==code.slice(6)) throw Error('رمز الاستعادة غير صحيح.');
  const master=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey','deriveBits']);
  const params=purpose=>({name:'HKDF',hash:'SHA-256',salt:encode('wasl-sync-v1-'+id),info:encode(purpose)});
  const token=b64(new Uint8Array(await crypto.subtle.deriveBits(params('access'),master,256)));
  const key=await crypto.subtle.deriveKey(params('data'),master,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  async function request(method,revision,body){
    const headers={Authorization:'Bearer '+token};
    if(revision)headers['If-Match']=revision;
    const res=await fetch(host+id,{method,headers,body,signal:AbortSignal.timeout(18000),cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'});
    if(!res.ok) throw Error(({409:'تغيّرت النسخة من جهاز آخر. راجعها قبل الاستعادة.',404:'لا توجد نسخة لهذا الرمز.',413:'تجاوز حجم النسخة الحد المسموح.',429:'طلبات كثيرة. أعد المحاولة بعد دقيقة.'})[res.status]||'تعذّر الاتصال بخدمة المزامنة.');
    return res.json();
  }
  const options=iv=>({name:'AES-GCM',iv,additionalData:encode('wasl-v1-'+id)});
  return {
    async save(data,revision){
      const iv=rand(12);
      const box=new Uint8Array(await crypto.subtle.encrypt(options(iv),key,encode(JSON.stringify({id,data}))));
      const body=b64(new Uint8Array([...iv,...box]));
      if(body.length>1500000)throw Error('تجاوز حجم النسخة الحد المسموح.');
      return request('PUT',revision,body);
    },
    async read(){
      const {body,revision,at}=await request('GET');
      const blob=decode(body);
      const plain=await crypto.subtle.decrypt(options(blob.slice(0,12)),key,blob.slice(12));
      const decoded=JSON.parse(new TextDecoder().decode(plain));
      if(decoded.id!==id) throw Error('النسخة تخص سوقًا آخر.');
      return {data:decoded.data,revision,at};
    },
    remove:revision=>request('DELETE',revision)
  };
}

export function personal(id,store){
  const prefix=id==='sa'?'saudi-sectors-':'us-halal-';
  const portfolio=id==='sa'?'portfolio':'portfolio-v1';
  const drawing=id==='sa'?/^cc-draw-(?:\d{4}|TASI)$/:/^cc-draw-[A-Z]{1,6}$/;
  const allowed=k=>[portfolio,'favorites','scanner-watch'].includes(k)||drawing.test(k);
  function validate(obj){
    if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('نسخة غير صالحة.');
    for(const [k,v] of Object.entries(obj)){
      if(!allowed(k)||typeof v!=='string')throw Error('بيانات غير صالحة.');
      const row=JSON.parse(v);
      const valid=k===portfolio?row?.v===1&&Array.isArray(row.trades)&&(id==='sa'?row.positions&&typeof row.positions==='object':Number.isFinite(row.startCash)):
        k==='scanner-watch'?row&&typeof row==='object'&&!Array.isArray(row):Array.isArray(row);
      if(!valid)throw Error('تعذر التحقق من البيانات. لم تتغير نسختك.');
    }
    return obj;
  }
  function snapshot(){
    const obj={};
    for(const name of Object.keys(store).sort()){
      if(name.startsWith(prefix)&&allowed(name.slice(prefix.length)))obj[name.slice(prefix.length)]=store.getItem(name);
    }
    return validate(obj);
  }
  function apply(next,prev){
    for(const k of Object.keys(prev))if(!(k in next))store.removeItem(prefix+k);
    for(const [k,v] of Object.entries(next))store.setItem(prefix+k,v);
  }
  function restore(obj){
    const prev=snapshot();
    validate(obj);
    try{apply(obj,prev);}catch(e){apply(prev,obj);throw e;}
  }
  function counts(obj){
    const get=k=>JSON.parse(obj[k]||'null');
    return [get(portfolio)?.trades?.length||0,get('favorites')?.length||0,Object.keys(get('scanner-watch')||{}).length,
      Object.keys(obj).filter(k=>drawing.test(k)).reduce((n,k)=>n+get(k).length,0)];
  }
  return {snapshot,restore,validate,counts};
}
