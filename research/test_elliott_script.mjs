import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeBars} from '../demo_output/dashboard-core.mjs';
import {SCRIPT_TEMPLATES,compileElliottScript,
 elliottScriptSignals} from '../demo_output/elliott-script.mjs';
import {STRATEGIES,strategySignals,backtestStrategy,
 backtestSignals} from '../demo_output/strategy-backtest.mjs';

function fixture(n=340){
 return normalizeBars(Array.from({length:n},(_,i)=>{
  const p=100*Math.exp(.0006*i+.028*Math.sin(i/10)+.017*Math.sin(i/2.7));
  const o=100*Math.exp(.0006*(i-.4)+.028*Math.sin((i-.4)/10)+.017*Math.sin((i-.4)/2.7));
  return {timestamp:new Date(Date.UTC(2024,0,1)+i*86400000).toISOString(),
   open:o,high:Math.max(o,p)*1.011,low:Math.min(o,p)*.989,
   close:p,volume:1e6+i*170};
 }));
}
test('All eight existing strategies are exposed as editable ElliottScript',()=>{
 assert.deepEqual(SCRIPT_TEMPLATES.map(x=>x.key),STRATEGIES.map(x=>x.key));
 for(const template of SCRIPT_TEMPLATES){
  const parsed=compileElliottScript(template.code);
  assert(parsed.name&&parsed.warmup>0);
 }
});
test('ElliottScript presets reproduce each native strategy signal exactly',()=>{
 const bars=fixture();
 for(const template of SCRIPT_TEMPLATES){
  const expected=strategySignals(bars,template.key);
  const custom=elliottScriptSignals(bars,template.code);
  assert.equal(custom.warmup,expected.warmup,template.key);
  assert.deepEqual(custom.signal,expected.signal,template.key);
  const opts={capital:15000,feeBps:14,slippageBps:3};
  const a=backtestStrategy(bars,template.key,opts);
  const b=backtestSignals(bars,custom,opts);
  assert.equal(b.finalEquity,a.finalEquity,template.key);
  assert.equal(b.maxDrawdownPct,a.maxDrawdownPct,template.key);
  assert.equal(b.tradeCount,a.tradeCount,template.key);
 }
});
test('No lookahead: appended or altered future data cannot rewrite old DSL signals',()=>{
 const bars=fixture(230);
 const far=fixture(310).slice(230).map((b,i)=>({...b,
  close:b.close*(2+i/4),open:b.open*(2+i/4),
  high:b.high*(2+i/4),low:b.low/(2+i/4)}));
 for(const template of SCRIPT_TEMPLATES){
  const before=elliottScriptSignals(bars,template.code).signal;
  const after=elliottScriptSignals([...bars,...far],template.code).signal.slice(0,bars.length);
  assert.deepEqual(before,after,'future leak '+template.key);
 }
});
test('User-authored crossover algorithm trades next open and computes drawdown',()=>{
 const bars=fixture();
 const source='strategy "Crossover 9x21"\nwarmup: 28\nentry: crossover(ema(close,9),ema(close,21))\nexit: crossunder(ema(close,9),ema(close,21))';
 const generated=elliottScriptSignals(bars,source);
 const r=backtestSignals(bars,generated,{capital:12000,feeBps:13});
 assert.equal(r.name,'Crossover 9x21');
 assert(r.tradeCount>0);
 assert(Number.isFinite(r.netProfit));
 assert(r.closedTrades.every(t=>generated.signal[t.entryIndex-1]));
 assert(r.maxDrawdownPct>=0);
});
test('Scripts cannot run arbitrary JavaScript or ask for negative lag',()=>{
 const src=entry=>'strategy "Safety"\nwarmup: 20\nentry: '+entry+'\nexit: close < 0';
 for(const bad of ['fetch("https://example.com")','close.constructor','process.exit(1)',
   'lag(close,-1)','eval(1)','sma(close,0)','highest(high,400)',
   'close > 0; alert(1)','window','close[1]']){
  assert.throws(()=>elliottScriptSignals(fixture(70),src(bad)),/ElliottScript/,bad);
 }
 assert.throws(()=>compileElliottScript('entry: close > 0'),/strategy/);
 assert.throws(()=>compileElliottScript('strategy "X"\nentry: close>0\nexit: close<0\nwarmup: -5'),/warmup/);
});
test('The cyberpunk editor, live strategy KPIs, 3D canvas and controls are published',()=>{
 const html=readFileSync(new URL('../demo_output/dashboard.html',import.meta.url),'utf8');
 const panel=readFileSync(new URL('../demo_output/strategy-panel.mjs',import.meta.url),'utf8');
 const css=readFileSync(new URL('../demo_output/dashboard.css',import.meta.url),'utf8');
 for(const id of ['algoCode','algoValidate','algoRun','algoTemplate','algoLoadTemplate',
  'algoDownload','algoStatus','algoRiskTerrain','algoPerspective','strategyKpis']){
  assert(html.includes('id="'+id+'"'),id);
 }
 assert(html.includes('value="custom"'));
 assert.match(panel,/elliottScriptSignals/);
 assert.match(panel,/backtestSignals/);
 assert.match(css,/transform-style:preserve-3d/);
 assert.match(css,/prefers-reduced-motion/);
});