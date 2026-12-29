const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base='http://127.0.0.1:8814/';
async function run(){
const b=await chromium.launch({});
try{
const ctx=await b.newContext({viewport:{width:1440,height:920}});
const errors=[];ctx.on('response',res=>{if(res.status()>=400)errors.push(res.status()+' '+res.url())});
await ctx.route('**/*',r=>{
  if(!r.request().url().startsWith(base))return r.abort();
  const page=r.request().frame().url();
  if(r.request().resourceType()!=='document' && /\/(us|sa)\//.test(page) && /\/(us|sa)\//.test(r.request().url()) && page.split('/')[3]!==r.request().url().split('/')[3]) errors.push('cross-read '+page+' '+r.request().url());
  return r.continue();
});
const p=await ctx.newPage();
p.on('pageerror',e=>errors.push(e.message));
p.setDefaultTimeout(12000);
const go=async path=>{await p.goto(base+path,{waitUntil:'domcontentloaded'});};
const sw=async path=>{
 await p.locator('[data-switch-market]').click();
 await p.waitForURL(base+path);
 await p.waitForLoadState('domcontentloaded');
 assert.equal(await p.locator('.market-options [aria-current]').getAttribute('data-market'),path.split('/')[0]);
};
const get=k=>p.evaluate(k=>localStorage.getItem(k),k);
await go('');await p.waitForURL(base+'sa/index.html');
await p.locator('[data-fav="2222"]').first().click();
await p.locator('[data-theme-option=light]').click();
await p.locator('[data-cols=perf]').first().click();
await sw('us/index.html');
await p.locator('[data-fav="AAPL"]').first().click();
assert.equal(await p.locator('html').getAttribute('data-theme'),'dark');
assert.equal(await p.locator('#sectors').getAttribute('data-cols'),'val');
await go('');await p.waitForURL(base+'us/index.html');
await sw('sa/index.html');
assert.equal(await p.locator('html').getAttribute('data-theme'),'light');
assert.equal(await p.locator('#sectors').getAttribute('data-cols'),'perf');
assert.equal(await p.locator('[data-fav="2222"]').first().getAttribute('aria-pressed'),'true');
assert.deepEqual(JSON.parse(await get('saudi-sectors-favorites')),['2222']);
assert.deepEqual(JSON.parse(await get('us-halal-favorites')),['AAPL']);
console.log('PASS Favorites, home routing, columns, themes');
await go('sa/portfolio.html');
const saState=await p.evaluate(()=>{const s=Portfolio.buy(Portfolio.fresh(),{name:'SA test',symbol:'2222',price:20,qty:5}).state; Portfolio.save(s); return s;});
await sw('us/portfolio.html');
const usState=await p.evaluate(()=>{const s=Portfolio.fresh();s.trades.push({side:'buy',name:'US test',symbol:'AAPL',price:100,qty:3,total:300,date:s.startDate,at:s.createdAt});Portfolio.save(s);return s;});
await sw('sa/portfolio.html');
assert.deepEqual(await p.evaluate(()=>Portfolio.load()),saState);
await sw('us/portfolio.html');
assert.deepEqual(await p.evaluate(()=>Portfolio.load()),usState);
assert.deepEqual(JSON.parse(await get('saudi-sectors-portfolio')),saState);
console.log('PASS Two separate virtual portfolios survive switching twice');
await go('sa/technical-analysis.html?symbol=2222');
await p.waitForFunction(()=>window.TA?.current()==='2222');
await p.locator('[data-tab-button="watch"]').click();
await sw('us/technical-analysis.html#watch');
assert.equal(await p.locator('body').getAttribute('data-tab'),'watch');
await p.locator('[data-tab-button="chart"]').click();
await p.waitForFunction(()=>!!window.TA?.current());
console.log('US chart',await p.evaluate(()=>TA.current()));
await sw('sa/technical-analysis.html#chart');
await p.waitForFunction(()=>window.TA?.current()==='2222');
await go('sa/cement.html?symbol=3010');
await p.locator('.company-switch').waitFor();
await sw('us/company.html');
await p.locator('.company-switch').waitFor();
await sw('sa/cement.html');
await go('sa/comparison.html');
await sw('us/comparison.html');
await go('sa/ai-analyst.html');
await sw('us/index.html');
console.log('PASS charts, watchlist tab, results, comparison, AI fallback');
for(const width of [320,375,390,768,1366,1440]) {
 await p.setViewportSize({width,height:820});
 await go('sa/banks.html');await p.locator('.company-switch').waitFor();
 await sw('us/company.html');await p.locator('.company-switch').waitFor();
 const dims=await p.locator('header.site-bar').evaluate(h=>[document.documentElement.scrollWidth,h.offsetHeight, ...[...h.querySelectorAll('.market-options a')].map(a=>a.getBoundingClientRect().right)]);
 console.log('width',width,dims);
 assert.ok(dims[0]<=width); assert.ok(dims[2]<=width && dims[3]<=width);
 
}
assert.deepEqual([...new Set(errors)],[]);
console.log('PASS no cross-market resource reads or runtime exceptions');
}finally{await b.close()}}
run().catch(e=>{console.error(e);process.exitCode=1})
