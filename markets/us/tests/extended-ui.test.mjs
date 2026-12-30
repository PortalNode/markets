import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import '../market-time.js';
import '../extended-time.js';

const script=readFileSync(new URL('../extended-hours.js',import.meta.url),'utf8');

test('opening bell removes pre-market rows and sorting even with a pending request',async()=>{
  const opening=USMarketTime.start('2026-12-30')*1000;
  let ms=opening-18500,next,finish;
  const buttons=['pre','post'].map(session=>({
    dataset:{session},insertAdjacentHTML(){},setAttribute(){},addEventListener(){}
  }));
  const dialog={open:false,close(){this.open=false;}};
  const sort={addEventListener(type,listener){this.change=listener;}};
  const elements={'extended-hours':{querySelectorAll:()=>buttons},'ext-info':dialog,
    'ext-sort':sort,'ext-caption':{},'ext-note':{}};
  const context={WaslHours,USMarketTime,AbortSignal,Date:{now:()=>ms},
    document:{getElementById:id=>elements[id],addEventListener(){}},
    addEventListener(){},clearTimeout(){},setTimeout(fn,delay){next={fn,delay};},
    fetch:()=>new Promise(resolve=>{finish=resolve;})};
  context.window=context;
  runInNewContext(script,context);
  const view=context.ExtendedHours;
  const row=()=>view.cells({symbol:'TEST'}).join('');
  const response={ok:true,json:async()=>({market:'us',checked:opening/1000-19,
    pre:'2026-12-30',post:'2026-12-29',quotes:[{symbol:'TEST',pre:{
      source:'Yahoo Finance',price:102,base:100,pct:2,at:opening/1000-30}}]})};
  view.start(()=>{});
  finish(response);
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(row(),/102\.00/);
  assert.match(row(),/num ext-pct up/);
  sort.value='up';sort.change();
  assert.equal(view.sort,'up');
  dialog.open=true;
  ms+=next.delay;
  const pending=next.fn();
  assert.equal(ms+next.delay,opening);
  ms=opening;
  await next.fn();
  assert.equal(dialog.open,false);
  assert.equal(buttons[0].disabled,true);
  assert.equal(row(),'');
  assert.equal(view.sort,'');
  finish(response);
  await pending;
  assert.equal(row(),'');
  ms=USMarketTime.close('2026-12-30')*1000;
  const after=next.fn();
  assert.equal(buttons[0].disabled,false);
  assert.match(row(),/ext-blank/);
  finish({ok:false});
  await after;
});
