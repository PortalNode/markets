import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {compare,followed,tile,metric,triggered} from '../shared/tools/core.mjs';
import {personal,newCode,vault} from '../shared/tools/vault.mjs';
class Store {
  getItem(k){return this[k]??null;}
  setItem(k,v){this[k]=v;}
  removeItem(k){delete this[k];}
}
for(const market of ['sa','us']){
  const path='site/'+market+'/';
  const read=f=>JSON.parse(readFileSync(path+f));
  test(market+' map and visit index use actual market symbols and local results links',()=>{
    const d=read('data.json'),info=read('market-index.json');
    const listed=d.sectors.flatMap(s=>s.stocks.map(a=>a.symbol));
    assert.equal(info.asOf,d.asOf);
    assert.equal(info.market,market);
    assert(info.financialDate&&info.chartDate);
    assert.ok(Object.keys(info.reports).length>=listed.length*.9);
    for(const [s,r] of Object.entries(info.reports)){
      assert(listed.includes(s));
      assert(existsSync(path+r.page),r.page);
    }
    for(const e of info.announcements)assert(listed.includes(e.symbol));
    if(market==='us'){
      assert(info.announcements.some(a=>a.type==='dividend'));
      assert(info.announcements.some(a=>a.type==='earnings'));
    }else assert(info.announcements.some(a=>a.url?.startsWith('https://www.saudiexchange.sa/')));
    for(const file of ['index.html','portfolio.html','technical-analysis.html'])assert.match(readFileSync(path+file,'utf8'),/tools\/main.mjs/);
  });
  test(market+' cloud scope includes holdings, favorites, watchlist and drawings only',async()=>{
    const p='saudi-sectors-',q='us-halal-';
    const store=Object.assign(new Store(),{
      [p+'favorites']:'["2222"]',[p+'portfolio']:'{"v":1,"positions":{"1120":{"qty":2}},"trades":[]}',
      [q+'favorites']:'["AAPL"]',[q+'portfolio-v1']:'{"v":1,"startCash":100,"trades":[{"symbol":"IBM","side":"buy","qty":2}]}',
      [q+'cc-draw-AAPL']:'[{"x":40}]',[p+'cc-draw-2222']:'[{"x":20}]',
      [p+'scanner-watch']:'{"1010":{}}',[q+'scanner-watch']:'{"T":{}}',
      ['wasl-vault-v1-'+market]:'private',other:'private'
    });
    const sa=market==='sa',client=personal(market,store),snap=client.snapshot();
    assert.equal(Object.keys(snap).length,4);
    assert.deepEqual(client.counts(snap).slice(1),[1,1,1]);
    assert.deepEqual([...followed(store,sa?p:q,sa)],sa?['2222','1010','1120']:['AAPL','T','IBM']);
    assert.throws(()=>client.restore({'theme':'[]'}));
    assert.throws(()=>client.restore({[sa?'cc-draw-IBM':'cc-draw-2222']:'[]'}));
    const copy=new Store();
    personal(market,copy).restore(snap);
    assert.deepEqual(client.snapshot(),personal(market,copy).snapshot());
    assert.equal(copy.other,undefined);
    await assert.rejects(vault(market,newCode(sa?'us':'sa')));
  });
}
test('treemap areas are proportional and stay inside the plot',()=>{
  for(const [w,h] of [[320,500],[1200,470]]){
    const cells=tile([2,1,0,10,25,2].map(cap=>({cap})),w,h);
    assert.equal(cells.length,5);
    for(const a of cells){
      assert.ok(Math.abs(a.w*a.h/(w*h)-a.cap/40)<1e-8);
      assert.ok(a.x+a.w<=w+.00001&&a.y+a.h<=h+.00001);
    }
  }
});
test('alerts fire on a crossing once and ignore missing and suspended observations',()=>{
  for(const [kind,prev,now] of [['above',9,10],['below',11,10],['break',10,11],['volume',8,10]]){
    const rule={kind,prev,on:true,limit:10};
    assert(triggered(rule,now));
    assert(!triggered({...rule,on:false},now));
    assert(!triggered(rule,null));
    assert(!triggered({...rule,prev:now},now));
  }
  assert.equal(metric('volume',{price:10,tradedValue:150,volume:10},{avg:100}),1.5);
  assert.equal(metric('volume',{price:10,volume:10},{avg:50}),2);
  assert.equal(metric('above',{price:10,suspended:true}),null);
});
test('visit comparison distinguishes new and corrected results and deduplicates notices',()=>{
  const t=new Date().toISOString(),r={period:'2026Q3',digest:'a'};
  const old={at:Date.now(),prices:{A:5,B:10},reports:{A:r,B:r},ids:['A-1']};
  const now={prices:{A:6,B:10},reports:{A:{...r,digest:'b'},B:{...r,period:'2026Q4'}},events:[1,2].map(id=>({symbol:'A',id,t}))};
  assert.equal(compare(null,now).events.length,0);
  const diff=compare(old,now);
  assert.deepEqual(diff.events.map(x=>x.id),[2]);
  assert.deepEqual(diff.reports.map(x=>x.revised),[true,false]);
  assert.equal(diff.prices.length,1);
  assert(Math.abs(diff.prices[0].pct-20)<.00001);
});
