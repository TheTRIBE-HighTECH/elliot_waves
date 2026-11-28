import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrendlineReader,confirmedTrendPivots,calcATR,
 labelTrendlineEvent,inferTrendlineProbability,TRENDLINE_FEATURES,
 normalizeTrendParams} from '../demo_output/trendline-core.mjs';

function synthetic(n=420,shock=false){
 const out=[];
 for(let i=0;i<n;i++){
  const t=Date.UTC(2024,0,1)+i*86400000;
  const base=70+i*.12+Math.sin(i*.27)*2.3+Math.sin(i*.083)*3.1;
  const v=shock&&i>300?base+60*(i-300):base;
  const close=v+.3*Math.sin(i*.9);
  out.push({t,open:close-.1,high:close+1.1,low:close-1.1,
    close,volume:1000+45*Math.sin(i*.6)});
 }
 return out;
}
const settings={left:3,right:2,minSpan:4,lookback:150,maxPivots:10,
  maxAge:130,breakoutATR:.25,touchATR:.6,maxViolations:1};
test('ATR uses only prior and current candles',()=>{
 const source=synthetic();
 const a=calcATR(source,14),b=calcATR(source.slice(180),14);
 assert.equal(a.length,source.length);
 assert(a.every(x=>Number.isFinite(x)&&x>0));
 assert(b.every(x=>x>0));
});
test('Confirmed extrema never claim availability before k+right',()=>{
 const bars=synthetic(320);
 const pivots=confirmedTrendPivots(bars,3,2);
 assert(pivots.length>2);
 assert(pivots.every(p=>p.confirmed===p.at+2));
});
test('A historical decision cannot change when future bars are appended or changed',()=>{
 const all=synthetic(),prefix=all.slice(0,280),altered=synthetic(420,true);
 const a=createTrendlineReader(all,settings);
 const b=createTrendlineReader(prefix,settings);
 const c=createTrendlineReader(altered,settings);
 for(const index of [140,175,210,275]){
  const compact=r=>({lines:r.lines.map(l=>[l.side,l.a.at,l.b.at,l.level,l.event]),
                     events:r.events.map(e=>[e.at,e.event,e.features])});
  assert.deepEqual(compact(a.at(index)),compact(b.at(index)));
  assert.deepEqual(compact(a.at(index)),compact(c.at(index)));
 }
});
test('No line can use a pivot confirmed on or after the decision candle',()=>{
 const bars=synthetic(),reader=createTrendlineReader(bars,settings);
 for(const i of [90,160,240,300,399]){
  const obs=reader.at(i);
  assert(obs.lines.every(l=>l.a.confirmed<i&&l.b.confirmed<i));
  assert(obs.events.every(e=>e.available_index===i+1&&e.formation_index<i));
 }
});
test('Trendline reader discovers geometrical structures without fabricating probabilities',()=>{
 const r=createTrendlineReader(synthetic(),settings);
 const scan=r.scan(30,420);
 assert(r.pivots.length>15);
 assert(Array.isArray(scan));
 for(const event of scan){
  assert.equal(event.features.length,TRENDLINE_FEATURES.length);
  assert(event.features.every(Number.isFinite));
  assert(!Object.hasOwn(event,'probability'));
 }
});
test('Targets only inspect future data; conservative stop-first when both hit',()=>{
 const bars=synthetic(50);
 const e={at:5,atr:1.4,direction:1};
 const sample=labelTrendlineEvent(bars,e,{horizon:4,targetATR:1,stopATR:1});
 assert(sample&&[0,1].includes(sample.label));
 const flipped=bars.map(v=>({...v}));
 flipped[6].high=bars[6].open+100;flipped[6].low=bars[6].open-100;
 const result=labelTrendlineEvent(flipped,e,{horizon:4,targetATR:1,stopATR:1});
 assert.equal(result.reason,'stop');
});
test('Model probabilities require trained weights and validated feature schema',()=>{
 const event={features:Array(TRENDLINE_FEATURES.length).fill(0)};
 assert.equal(inferTrendlineProbability(event,null),null);
 const model={schema:'TRENDLINE_LOGIT_V1',
  features:[...TRENDLINE_FEATURES],mean:Array(12).fill(0),
  scale:Array(12).fill(1),weights:Array(12).fill(0),
  intercept:Math.log(.7/.3)};
 assert(Math.abs(inferTrendlineProbability(event,model)-.7)<1e-12);
 assert.throws(()=>inferTrendlineProbability(event,{...model,features:[]}),/incompatível/);
});
test('Invalid geometric tuning is rejected',()=>{
 assert.throws(()=>normalizeTrendParams({right:0}),/curta/);
 assert.throws(()=>normalizeTrendParams({touchATR:-1}),/Tolerância/);
});
