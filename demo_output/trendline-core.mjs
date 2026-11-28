/**
 * Elliott Lab: causal support/resistance lines and ML inference.
 * Pivot at k becomes available only after k+right has closed.
 * At decision t, anchors must be confirmed before t.
 * Events known at close t can only be executed from t+1 open.
 */
export const TRENDLINE_FEATURES=Object.freeze([
 "touch_count","span_bars","slope_atr","distance_atr","line_age",
 "atr_percent","log_volume_ratio","violations","direction",
 "is_breakout","prior_return_5","break_margin_atr"
]);
export const DEFAULT_TRENDLINES=Object.freeze({
 left:4,right:3,atrPeriod:14,lookback:160,maxPivots:10,
 minSpan:6,maxAge:100,touchATR:0.45,breakoutATR:0.25,
 maxViolations:1,horizon:8,targetATR:1.5,stopATR:1
});
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const finite=Number.isFinite;
export function normalizeTrendParams(raw={}){
 const p={...DEFAULT_TRENDLINES,...raw};
 for(const k of ["left","right","atrPeriod","lookback","maxPivots","minSpan","maxAge","maxViolations","horizon"]){
   p[k]=Math.floor(Number(p[k]));
   if(!finite(p[k])||p[k]<0)throw Error("Parâmetro de trendline inválido: "+k);
 }
 for(const k of ["touchATR","breakoutATR","targetATR","stopATR"]){
   p[k]=Number(p[k]);if(!finite(p[k])||p[k]<=0)throw Error("Tolerância inválida: "+k);
 }
 if(p.left<2||p.right<1||p.atrPeriod<2||p.lookback<20||
    p.maxPivots<2||p.minSpan<2||p.maxAge<5||p.horizon<1)
   throw Error("Janela de trendline curta demais");
 return p;
}
export function calcATR(bars,period=14){
 if(!bars.length)return new Float64Array(0);
 const out=new Float64Array(bars.length);
 let prev=bars[0].close,avg=bars[0].high-bars[0].low;
 for(let i=0;i<bars.length;i++){
  const b=bars[i],tr=Math.max(b.high-b.low,Math.abs(b.high-prev),Math.abs(b.low-prev));
  avg=i===0?tr:avg+(tr-avg)/period;
  out[i]=Math.max(1e-8,avg);prev=b.close;
 }
 return out;
}
export function confirmedTrendPivots(bars,left=4,right=3){
 const result=[];
 for(let k=left;k<bars.length-right;k++){
  let hi=true,lo=true;
  for(let d=-left;d<=right;d++){
   if(!d)continue;
   const b=bars[k+d];
   if(b.high>bars[k].high||(d>0&&b.high===bars[k].high))hi=false;
   if(b.low<bars[k].low||(d>0&&b.low===bars[k].low))lo=false;
   if(!hi&&!lo)break;
  }
  if(hi)result.push({at:k,confirmed:k+right,price:bars[k].high,side:"resistance"});
  if(lo)result.push({at:k,confirmed:k+right,price:bars[k].low,side:"support"});
 }
 return result.sort((a,b)=>a.confirmed-b.confirmed||a.at-b.at);
}
export function lineValue(line,k){return Math.exp(line.logIntercept+line.slope*k);}
export function trendlineFeatures(line,i,bars,atr){
 const value=lineValue(line,i),vol=atr[i]||1;
 let meanVol=0,n=Math.min(i,20);
 for(let k=i-n;k<i;k++)meanVol+=bars[k].volume;
 meanVol/=Math.max(1,n);
 const previous=i>=5?Math.log(bars[i-1].close/bars[i-5].close):0;
 return [
  Math.min(12,line.touches),Math.log1p(line.b.at-line.a.at),
  clamp(line.slope*value/vol,-8,8),
  clamp(Math.abs(bars[i].close-value)/vol,0,12),
  Math.log1p(Math.max(0,i-line.b.confirmed)),
  clamp(vol/bars[i].close,0,1),
  clamp(Math.log((bars[i].volume+1)/(meanVol+1)),-6,6),
  line.violations,
  line.direction,
  line.event.startsWith("break")?1:0,
  clamp(100*previous,-20,20),
  clamp(Math.abs(bars[i].close-value)/vol,0,12)
 ];
}
function candidate(bars,pivots,atr,side,t,p){
 // The confirming bar must be strictly earlier than today's decision.
 const pool=pivots.filter(v=>v.side===side&&v.confirmed<t&&v.at>=t-p.lookback).slice(-p.maxPivots);
 let best=null;
 for(let b=pool.length-1;b>=1;b--){
  const second=pool[b];
  if(t-second.confirmed>p.maxAge)continue;
  for(let a=b-1;a>=0;a--){
   const first=pool[a],span=second.at-first.at;
   if(span<p.minSpan)continue;
   const slope=Math.log(second.price/first.price)/span;
   const logIntercept=Math.log(first.price)-slope*first.at;
   const project=k=>Math.exp(logIntercept+slope*k);
   let violations=0;
   for(let k=second.confirmed+1;k<t;k++){
    const limit=p.breakoutATR*atr[k];
    if(side==="support"&&bars[k].close<project(k)-limit)violations++;
    if(side==="resistance"&&bars[k].close>project(k)+limit)violations++;
    if(violations>p.maxViolations)break;
   }
   if(violations>p.maxViolations)continue;
   let touches=0;
   for(const q of pool){
    if(q.at<first.at||q.at>t||q.confirmed>=t)continue;
    if(Math.abs(q.price-project(q.at))<=p.touchATR*atr[q.at])touches++;
   }
   if(touches<2)continue;
   const distance=Math.abs(bars[t-1].close-project(t-1))/atr[t-1];
   if(distance>12)continue;
   const quality=touches*2.2+Math.log1p(span)*.55-
     .032*(t-second.confirmed)-.38*distance-1.7*violations;
   if(best===null||quality>best.quality)
    best={side,a:first,b:second,slope,logIntercept,touches,violations,quality,
          active_at:t,level:project(t),slope_pct_per_bar:100*(Math.exp(slope)-1),
          known_at_index:t};
  }
 }
 return best;
}
function anchor(q,bars){
 return {index:q.at,time:bars[q.at].t,price:q.price,
         confirmed_at:q.confirmed,confirmed_time:bars[q.confirmed].t};
}
export function createTrendlineReader(bars,config={}){
 const p=normalizeTrendParams(config),atr=calcATR(bars,p.atrPeriod);
 const pivots=confirmedTrendPivots(bars,p.left,p.right);
 // Future pivots may exist in the preprocessing array but all decisions
 // filter strictly by their confirmed indices. Tests enforce prefix invariance.
 function at(t){
  if(t<=p.left+p.right+p.minSpan||t>=bars.length)return {index:t,lines:[],events:[]};
  const lines=[],events=[];
  for(const side of ["support","resistance"]){
   const line=candidate(bars,pivots,atr,side,t,p);
   if(!line)continue;
   const curr=bars[t].close,prior=bars[t-1].close;
   const now=lineValue(line,t),before=lineValue(line,t-1);
   const limit=p.breakoutATR*atr[t],limitPrev=p.breakoutATR*atr[t-1];
   const breakNow=side==="resistance"
     ?prior<=before+limitPrev&&curr>now+limit
     :prior>=before-limitPrev&&curr<now-limit;
   const touch=!breakNow &&
    Math.abs((side==="resistance"?bars[t].high:bars[t].low)-now)<=p.touchATR*atr[t] &&
    (side==="support"?curr>=now-limit:curr<=now+limit);
   const event=breakNow?(side==="support"?"breakout_down":"breakout_up"):
     touch?(side==="support"?"touch_support":"touch_resistance"):"none";
   line.event=event;line.available_index=t+1;
   line.direction=side==="resistance"?(breakNow?1:-1):(breakNow?-1:1);
   line.distance_atr=(curr-now)/atr[t];
   line.features=trendlineFeatures(line,t,bars,atr);
   lines.push(line);
   if(event!=="none"){
    events.push({at:t,timestamp:bars[t].t,known_at:bars[t+1]?.t??null,
      side,event,direction:line.direction,features:line.features,
      level:line.level,atr:atr[t],anchor_a:anchor(line.a,bars),
      anchor_b:anchor(line.b,bars),touches:line.touches,
      violations:line.violations,slope_pct_per_bar:line.slope_pct_per_bar,
      formation_index:line.b.confirmed,available_index:t+1,
      line_id:side+":"+line.a.at+":"+line.b.at});
   }
  }
  return {index:t,lines,events};
 }
 function scan(start=0,end=bars.length){
  const events=[],last=new Map(),lo=Math.max(1,start),hi=Math.min(end,bars.length);
  for(let t=lo;t<hi;t++){
   for(const e of at(t).events){
    const key=e.line_id+":"+e.event;
    if(last.has(key)&&t-last.get(key)<=p.right+1)continue;
    last.set(key,t);events.push(e);
   }
  }
  return events;
 }
 return {atr,pivots,params:p,at,scan};
}
/** Training target: future OHLC is permitted in the label only, never features. */
export function labelTrendlineEvent(bars,e,{horizon=8,targetATR=1.5,stopATR=1}={}){
 const i=e.at;
 if(i+1+horizon>bars.length)return null;
 const entry=bars[i+1].open,vol=e.atr;
 if(!finite(entry)||entry<=0||!finite(vol)||vol<=0)return null;
 const take=entry+e.direction*targetATR*vol,stop=entry-e.direction*stopATR*vol;
 for(let k=i+1;k<=i+horizon;k++){
  const bar=bars[k];
  const stopped=e.direction>0?bar.low<=stop:bar.high>=stop;
  const target=e.direction>0?bar.high>=take:bar.low<=take;
  if(stopped)return {label:0,exit_index:k,reason:"stop",entry,take,stop};
  if(target)return {label:1,exit_index:k,reason:"take",entry,take,stop};
 }
 return {label:0,exit_index:i+horizon,reason:"timeout",entry,take,stop};
}
export function inferTrendlineProbability(event,model){
 if(!model)return null;
 if(model.schema!=="TRENDLINE_LOGIT_V1"||
    !Array.isArray(model.features)||
    model.features.join("|")!==TRENDLINE_FEATURES.join("|"))
    throw Error("Modelo de trendlines incompatível");
 if(!Array.isArray(model.mean)||!Array.isArray(model.scale)||
    !Array.isArray(model.weights)||model.weights.length!==TRENDLINE_FEATURES.length)
    throw Error("Parâmetros do modelo incompletos");
 const x=event.features;
 if(x.length!==model.weights.length)return null;
 let z=Number(model.intercept);
 if(!finite(z))throw Error("Intercepto inválido");
 for(let j=0;j<x.length;j++){
  const v=Number(model.weights[j]),mu=Number(model.mean[j]),sd=Number(model.scale[j]);
  if(![v,mu,sd].every(finite)||sd<=0)throw Error("Peso inválido");
  z+=v*(x[j]-mu)/sd;
 }
 return 1/(1+Math.exp(-clamp(z,-35,35)));
}
