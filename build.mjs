import {marketIndex} from './market-index.mjs';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const markets = { sa: 'markets/sa/dist', us: 'markets/us' };
const pages = ['index.html', 'portfolio.html', 'technical-analysis.html', 'comparison.html'];
const names = { sa: 'السعودي', us: 'الأمريكي' };
const labels = { sa: 'السوق السعودي', us: 'السوق الأمريكي الشرعي' };
const usDirs = ['logos', 'scanner', 'ohlc', 'vendor', 'intraday'];

// The landing page defines the app metadata and icons for both markets.
const brandHead = readFileSync('shared/index.html','utf8').split('\n')
  .filter(line=>/^  <(?:meta name="(?:application-name|apple-mobile-web-app-title)"|link rel="(?:manifest|icon|apple-touch-icon)")/.test(line))
  .map(line=>line.replace('href="','href="../')).join('\n');
const brandLink = '<a class="wasl-brand" href="index.html" aria-label="وَصْل، الصفحة الرئيسية"><img src="../brand/wasl.svg" width="38" height="38" alt="">وَصْل</a>';

function makeSwitch(code, page) {
  const other = code === 'sa' ? 'us' : 'sa';
  const destination = pages.includes(page) ? page :
    page === 'ai-analyst.html' ? 'index.html' : other === 'us' ? 'company.html' : 'banks.html';
  const buttons = Object.keys(markets).map(m => {
    const active = m === code;
    const href = active ? 'index.html' : '../' + other + '/' + destination;
    const text = '<span class="market-word">السوق </span>' + names[m] +
      (m === 'us' ? '<span class="market-qualifier"> الشرعي</span>' : '');
    const attrs = active ? ' aria-current="true"' : ' data-switch-market';
    return '<a href="' + href + '" data-market="' + m + '" aria-label="' + labels[m] + '"' + attrs + '>' + text + '</a>';
  });
  return '<span class="market-options" role="group" aria-label="تبديل السوق">' + buttons.join('') + '</span>';
}

function integrate(path, code, page) {
  const original = readFileSync(path, 'utf8');
  const heading = /(<h1[^>]*class="site-name"[^>]*>).*?<\/h1>/;
  if (!heading.test(original) || !original.includes('</head>')) throw Error('Unexpected header in ' + path);
  const html = original
    .replace(/<title>([^<]*)<\/title>/, (_, title) => '<title>وَصْل | ' + (page==='index.html' ? labels[code] : title) + '</title>')
    .replace(/[ \t]*<link rel="(?:manifest|icon|apple-touch-icon)"[^>]*>\n?/g,'')
    .replace('</head>', brandHead+'\n</head>')
    .replace(/(<script (?:type="module" )?src="(?:app|live|comparison-page|portfolio(?:-page|-store)?|company-quote|company-chart|ta-watchlist)\.js)(?:\?[^"]*)?"/g,'$1?v=chart-prices-2"')
    .replace('</head>', '<script src="../market-prices.js?v=3" data-market="'+code+'"></script>\n</head>')
    .replace('src="app.js?v=chart-prices-2"',code==='us'?'src="app.js?v=extended-1"':'src="app.js?v=chart-prices-2"')
    .replace(/src="chart-feed\.js(?:\?[^"]*)?"/g, 'src="chart-feed.js?v=wasl-charts-1"')
    .replace('</head>', '  <link rel="stylesheet" href="../tools/tools.css?v=1">\n  <script type="module" src="../tools/main.mjs?v=2"></script>\n</head>')
    .replace(heading, (_, open) => open + brandLink + makeSwitch(code, page) + '</h1>')
    .replace('</head>', '  <link rel="stylesheet" href="../markets.css?v=wasl1">\n  <script src="../markets.js?v=wasl1" defer></script>\n</head>');
  // Some builds rely on the remote intraday feed.
  const files = join(markets[code], 'intraday');
  writeFileSync(path, code === 'us' && !existsSync(files)
    ? html.replace('<html ', '<html data-intraday="remote" ') : html);
}


const stage = mkdtempSync('.site-build-');
cpSync('shared', stage, { recursive: true });
const sectorPages = readdirSync(markets.sa).filter(p => p.endsWith('.html') && !pages.includes(p) && p !== 'ai-analyst.html').map(p => p.slice(0, -5));
writeFileSync(join(stage,'markets.js'), readFileSync('shared/markets.js','utf8').replace('SECTOR_PAGES', JSON.stringify(sectorPages)));
writeFileSync(join(stage,'.nojekyll'), '');
for (const [code, source] of Object.entries(markets)) {
  const dest = join(stage, code);
  for (const file of readdirSync(source, { withFileTypes: true })) {
    if (file.name.startsWith('.') || file.name === 'site.webmanifest') continue;
    if (code === 'us' && !(file.isDirectory() ? usDirs.includes(file.name) :
      /\.(html|m?js|css|png|svg|ico|json)$/.test(file.name))) continue;
    const path = join(dest, file.name);
    cpSync(join(source, file.name), path, { recursive: true });
    if (file.name.endsWith('.html')) integrate(path, code, file.name);
  }
  if(code==='sa'){
    cpSync(join(dest,'earnings-calendar'),join(dest,'archive','earnings-calendar'),{recursive:true});
    for (const name of readdirSync(dest).filter(f=>/(-financials|-statements|^financial-map|^data)\.json$/.test(f)))
      cpSync(join(dest,name),join(dest,'archive',name));
    execFileSync('python3',['-B','markets/sa/scripts/results.py','--out',dest],{stdio:'inherit'});
    execFileSync(process.execPath,['markets/sa/scripts/build-ai-packs.mjs'],{env:{...process.env,WASL_SA_STAGE:dest},stdio:'inherit'});
    for(const f of readdirSync(dest).filter(f=>/\.(m?js|html)$/.test(f))){
      const path=join(dest,f);
      const original=readFileSync(path,'utf8');
      const updated=original.replace(/((?:[a-z-]+-metrics|[a-z-]+-quarterly|quarterly-periods|latest-results|sector-results-page|app|comparison-page|company-quote|main|[a-z-]+)\.(?:m?js|css))\?v=[a-zA-Z0-9._-]+/g,(tag,file)=>file==='chart-feed.js'||file==='market-prices.js'?tag:file+'?v=sa-results-3');
      if(updated!==original)writeFileSync(path,updated);
    }
  }
  // A compact index of settled chart closes keeps all screens on the same session.
  const closes = {};
  const data = JSON.parse(readFileSync(join(dest,'data.json')));
  const symbols = data.sectors.flatMap(s=>s.stocks).filter(s=>!s.suspended).map(s=>String(s.symbol));
  symbols.push(code==='us'?'SPX':'TASI');
  for (const symbol of symbols) {
    const path = join(dest,'ohlc',symbol+'.json');
    if (!existsSync(path)) continue;
    const f = JSON.parse(readFileSync(path));
    const i = f.d.findLastIndex(day=>day<=f.officialThrough);
    if (i>=0 && String(f.symbol)===symbol && f.c[i]>0)
      closes[symbol] = [f.d[i],f.c[i],f.c[i-1]??null];
  }
  marketIndex(dest,code,data,closes);
  writeFileSync(join(dest,'chart-closes.json'),JSON.stringify({market:code,closes}));
}
// Only replace the generated directory once both builds have succeeded.
if (existsSync('site')) {
  if (!existsSync('site/markets.js')) throw Error('Unexpected site directory');
  rmSync('site', {recursive:true});
}
renameSync(stage, 'site');
