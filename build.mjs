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
  const html = original.replace(heading, (_, open) => open + makeSwitch(code, page) + '</h1>')
    .replace('</head>', '  <link rel="stylesheet" href="../markets.css">\n  <script src="../markets.js" defer></script>\n</head>')
    .replace(/href="site\.webmanifest[^"]*"/g, 'href="../site.webmanifest"');
  // The US feed normally supplies the intraday view via LiveQuotes.
  const files = join(markets[code], 'intraday');
  writeFileSync(path, code === 'us' && !existsSync(files)
    ? html.replace('<html ', '<html data-intraday="remote" ') : html);
}

execFileSync(process.execPath, ['scripts/build-ai-packs.mjs'], { cwd: 'markets/sa', stdio: 'inherit' });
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
}
// Only replace the generated directory once both builds have succeeded.
if (existsSync('site')) {
  if (!existsSync('site/markets.js')) throw Error('Unexpected site directory');
  rmSync('site', {recursive:true});
}
renameSync(stage, 'site');
