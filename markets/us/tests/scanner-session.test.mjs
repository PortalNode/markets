import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('intraday snapshots use only verified candles, then validate the settled price at close', t=>{
  const root=mkdtempSync(join(tmpdir(),'wasl-scanner-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  for(const dir of ['scanner','scripts','ohlc']) mkdirSync(join(root,dir));
  for(const file of ['scripts/build-scanner.mjs','scripts/ohlc-files.mjs','scripts/sr-levels.mjs',
    'scripts/quality-keys.mjs','scanner/indicators.mjs']){
    copyFileSync(new URL('../'+file,import.meta.url),join(root,file));
  }
  const write=(path,value)=>writeFileSync(join(root,path),JSON.stringify(value));
  const dates=Array.from({length:400},(_,i)=>new Date(Date.UTC(2025,0,1+i)))
    .filter(d=>![0,6].includes(d.getUTCDay())).map(d=>d.toISOString().slice(0,10));
  const last=dates.at(-1), settled=dates.at(-2);
  const closes=dates.map(day=>day===last?180:100);
  for(const symbol of ['SPX','AAA']){
    write('ohlc/'+symbol+'.json',{symbol,officialThrough:settled,d:dates,c:closes,o:closes,
      h:closes.map(x=>x+1),l:closes.map(x=>x-1),v:dates.map(()=>1e6)});
  }
  write('financials.json',{companies:{}});
  function scan(mode,date,price){
    const stock={symbol:'AAA',name:'Example',price,priceDate:date,priceStatus:mode};
    write('data.json',{asOf:date,priceSource:{mode,officialDate:mode==='close'?date:null},sectors:[{name:'Tech',stocks:[stock]}]});
    execFileSync(process.execPath,['scripts/build-scanner.mjs'],{cwd:root});
    return JSON.parse(readFileSync(join(root,'scanner/signals.json')));
  }
  const live=scan('delayed',last,180);
  assert.equal(live.meta.scanned,1);
  assert.equal(live.meta.dataDate,settled);
  assert.equal(live.meta.market.date,settled);
  assert.equal(live.stocks.AAA.price,100);
  assert.equal(scan('close',settled,100).meta.scanned,1);
  assert.deepEqual(scan('close',settled,180).meta.excluded.unverified,['AAA']);
});
