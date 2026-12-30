import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import vm from 'node:vm';

const text = p => readFileSync(p,'utf8');
const roots = {sa:'markets/sa/dist', us:'markets/us'};
const keys = {sa:'saudi-sectors-',us:'us-halal-'};
for (const [id, source] of Object.entries(roots)) {
  const target = 'site/' + id;
  const other = id === 'sa' ? 'us' : 'sa';
  test(id + ' keeps each original JSON snapshot byte for byte, with derived views separate', () => {
    const json = readdirSync(source,{recursive:true}).filter(f => f.endsWith('.json') && !f.startsWith('.') && !/^(worker|scripts|tests)\//.test(f));
    assert.ok(json.length > 200);
    for (const file of json) {
      if(id==='sa'&&file.startsWith('ai/')){assert.ok(existsSync(join(target,file)));continue;} // Rebuilt from the merged snapshots.
      const derived=id==='sa'&&(file.startsWith('earnings-calendar/')||/(-financials|-statements|^financial-map|^data)\.json$/.test(file));
      const original=join(target,derived?'archive':'',file);
      assert.ok(readFileSync(join(source,file)).equals(readFileSync(original)),file);
    }
  });
  test(id + ' has only its own symbols, portfolio, watchlist and favorites', () => {
    const symbols = JSON.parse(text(target+'/data.json')).sectors.flatMap(s=>s.stocks.map(stock=>String(stock.symbol)));
    assert.ok(symbols.length > 0);
    for (const symbol of symbols) assert.match(symbol,id==='sa'?/^\d{4}$/:/^[A-Z][A-Z.\-]*$/);
    for (const [file,key] of [['app.js','favorites'],['scanner/scanner-logic.mjs','scanner-watch'],[id==='sa'?'portfolio-store.js':'portfolio.js','portfolio']]) {
      assert.ok(text(target+'/'+file).includes(keys[id]+key));
      assert.ok(!text(target+'/'+file).includes(keys[other]+key));
    }
  });
  test(id + ' switch and local navigation work under any project subpath', () => {
    const files = readdirSync(source).filter(f => f.endsWith('.html'));
    for (const file of files) {
      const html = text(join(target,file));
      const links = [...html.matchAll(/href="([^"]+)" data-market="(sa|us)"([^>]*)>/g)];
      assert.equal(links.length,2,file);
      for (const [,url,m,attrs] of links) {
        assert.equal(attrs.includes('aria-current'), m===id);
        assert.equal(attrs.includes('data-switch-market'), m!==id);
        assert.ok(!/[?#]/.test(url));
        assert.ok(resolve(target,url).startsWith(resolve('site',m)+'/'));
        assert.ok(existsSync(join(target,url)),url);
        if (m!==id && ['portfolio.html','technical-analysis.html','comparison.html','index.html'].includes(file)) assert.ok(url.endsWith('/'+file));
      }
      for (const [,url] of html.matchAll(/(?:src|href)="([.\w\/-]+\.(?:css|m?js|html|webmanifest|ico|png))(?:\?[^"]*)?"/g)) {
        assert.ok(existsSync(join(target,url)), file + ': ' + url);
      }
    }
  });
}
test('a legacy chart setting is copied once and stays isolated', () => {
  const store=new Map([['cc-settings','{"type":"line"}']]);
  const localStorage = {getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  for (const code of ['sa','us']) {
    const src = text('site/'+code+'/company-chart.js');
    const ctx={window:{},structuredClone,localStorage};
    vm.runInNewContext(src,ctx);
    assert.equal(store.get(keys[code]+'cc-settings'),store.get('cc-settings'));
    store.set(keys[code]+'cc-settings','{"type":"candle"}');
    vm.runInNewContext(src,ctx);
    assert.equal(store.get(keys[code]+'cc-settings'),'{"type":"candle"}');
    assert.equal(store.get('cc-settings'),'{"type":"line"}');
    assert.doesNotMatch(src,/localStorage\.setItem\(['"`]cc-/);
  }
});
