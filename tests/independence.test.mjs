import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, lstatSync} from 'node:fs';
import {join} from 'node:path';

const text = path => readFileSync(path,'utf8');
const legacy = /(?:\/(?:saudi-sectors|us-halal-sectors)(?:[/?#'"\s]|$)|saudi-sectors-(?:charts|ai)\.|us-halal-live\.)/i;

test('published files, data jobs, and services do not reference the original projects', () => {
  const files = ['build.mjs','serve.py'];
  for (const root of ['site','.github/workflows','quote-worker','vault-worker','markets/sa/mcp',
    'markets/sa/scripts','markets/us/scripts','markets/sa/worker','markets/us/worker']) {
    for(const file of readdirSync(root,{recursive:true})) {
      if (file.split('/').some(x=>x.startsWith('.') || x==='node_modules')) continue;
      const path=join(root,file);
      assert.ok(!lstatSync(path).isSymbolicLink(),path);
      if (/\.(?:html|css|m?js|json|webmanifest|py|sh|toml|ya?ml|svg)$/.test(file)) files.push(path);
    }
  }
  for (const file of files) assert.ok(!legacy.test(text(file)),file);
});

test('each chart and the shared quote feed use the Wasl service configured for deployment',()=>{
  for (const id of ['sa','us']) {
    const worker='portalnode-markets-'+id+'-charts';
    assert.ok(text('markets/'+id+'/worker/chart/wrangler.toml').includes('name = "'+worker+'"'));
    assert.ok(text('site/'+id+'/chart-feed.js').includes('https://'+worker+'.aaltaleedi42.workers.dev/bars'));
    const page=text('site/'+id+'/technical-analysis.html');
    assert.ok(page.includes('chart-feed.js?v=wasl-charts-1'));
    assert.ok(!page.includes('live-config.js'));
  }
  assert.ok(text('quote-worker/wrangler.toml').includes('name = "portalnode-markets-quotes"'));
  assert.ok(text('site/market-prices.js').includes('https://portalnode-markets-quotes.aaltaleedi42.workers.dev/quotes'));
  assert.ok(text('quote-worker/index.mjs').includes("site+'/markets/'+market+'/data.json'"));
});

test('scheduled jobs use their own market directory and publish from the unified repository',()=>{
  for(const [job,market] of [['update-prices','sa'],['backfill-ohlc','sa'],['update-data','us']]){
    const workflow=text('.github/workflows/'+job+'.yml');
    assert.match(workflow,/schedule:\s*(?:#[^\n]*\s*)*- cron:/);
    assert.ok(workflow.includes('working-directory: markets/'+market));
    assert.ok(workflow.includes(':(top,exclude)markets/'+market+'/**'));
    assert.ok(workflow.includes('gh workflow run deploy-pages.yml --ref main'));
    assert.doesNotMatch(workflow,/^\s+repository:\s+/m);
  }
});
