import { DurableObject } from 'cloudflare:workers';

// Each random bearer credential is scoped to a single market. No directory,
// user records or plaintext. A stale client cannot overwrite a newer backup.
export class Vault extends DurableObject {
  async run(method, revision, body) {
    return this.ctx.storage.transaction(async txn=>{
      const current = await txn.get('state');
      if(method==='GET'){
        if(!current) return {status:404};
        const chunks=await txn.get(Array.from({length:current.parts},(_,i)=>'p'+i));
        return {...current,body:Array.from({length:current.parts},(_,i)=>chunks.get('p'+i)).join('')};
      }
      if(revision!==(current?.revision??'new')) return {status:409};
      if(current) await txn.delete(Array.from({length:current.parts},(_,i)=>'p'+i));
      if(method==='DELETE'){
        await txn.delete('state');
        return {removed:true};
      }
      const next={revision:crypto.randomUUID(),at:Date.now(),parts:Math.ceil(body.length/60000)};
      for(let i=0;i<next.parts;i++) await txn.put('p'+i,body.slice(60000*i,60000*(i+1)));
      await txn.put('state',next);
      return next;
    });
  }
}
export default {
  async fetch(request,env){
    const origin=request.headers.get('Origin')||'';
    if(origin!=='https://portalnode.github.io'&&!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(origin))
      return new Response(null,{status:403});
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers':'Authorization, If-Match, Content-Type','Access-Control-Max-Age':'3600',
      'Cache-Control':'no-store',Vary:'Origin','X-Content-Type-Options':'nosniff'};
    const reply=(status,obj={})=>Response.json(obj,{headers,status});
    const path=new URL(request.url).pathname;
    if(!/^\/v1\/(sa|us)$/.test(path)) return reply(404);
    const method=request.method;
    if(method==='OPTIONS')return new Response(null,{headers,status:204});
    if(!['GET','PUT','DELETE'].includes(method)) return reply(405);
    const auth=request.headers.get('Authorization');
    if(!/^Bearer [a-zA-Z0-9_-]{43}$/.test(auth)) return reply(401);
    if(!(await env.LIMIT.limit({key:request.headers.get('CF-Connecting-IP')||'unknown'})).success)return reply(429);
    const revision=request.headers.get('If-Match');
    if(method!=='GET' && !(/^[a-f0-9-]{36}$/.test(revision)||method==='PUT'&&revision==='new'))return reply(428);
    let body='';
    if(method==='PUT'){
      const size=Number(request.headers.get('Content-Length'));
      if(!size||size>1500000)return reply(413);
      body=await request.text();
      if(body.length!==size||!/^[A-Za-z0-9_-]{60,1500000}$/.test(body))return reply(400);
    }
    const id=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(path+auth));
    const ref=env.VAULTS.getByName(Array.from(new Uint8Array(id)).join('.'));
    const result=await ref.run(method,revision,body);
    return reply(result.status||200,result);
  }
};
