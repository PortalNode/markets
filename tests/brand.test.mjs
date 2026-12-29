import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, existsSync} from 'node:fs';
import {join} from 'node:path';

test('Wasl branding survives each market build and links back to the active market', () => {
  for (const dir of ['site','site/sa','site/us']) {
    for (const name of readdirSync(dir).filter(f=>f.endsWith('.html'))) {
      const path=join(dir,name);
      const html=readFileSync(path,'utf8');
      assert.match(html,/<title>وَصْل \| .+<\/title>/,path);
      assert.equal(html.match(/rel="manifest"/g)?.length,1,path);
      const icons=[...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g)];
      assert.equal(icons.length,5,path);
      for (const [,href] of icons) {
        assert.match(href,/brand\/wasl[-.]/,path);
        assert.ok(existsSync(join(dir,href)),href);
      }
      if (dir!=='site') {
        assert.match(html,/<a class="wasl-brand" href="index.html".+?wasl\.svg".+?>وَصْل<\/a>/,path);
        assert.equal(html.match(/data-switch-market/g)?.length,1,path);
      }
    }
  }
});

test('the installed app has a shared name and correctly sized icons',()=>{
  const manifest=JSON.parse(readFileSync('site/site.webmanifest','utf8'));
  assert.equal(manifest.short_name,'وَصْل');
  assert.equal(manifest.start_url,'./');
  for(const {src,sizes} of manifest.icons) {
    const png=readFileSync(join('site',src));
    assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),sizes);
  }
});
