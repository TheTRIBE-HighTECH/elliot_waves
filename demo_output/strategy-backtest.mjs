/**
 * Elliott Lab | Reproducible single-strategy financial backtesting, v1.
 *
 * Long/flat, no leverage, no shorts, no financing income or dividends.
 * An order entered from the signal at close[t-1] executes at open[t].
 * Fees/slippage apply to both buys and sells; fractional units are a
 * research approximation, not exchange-board-lot execution.
 *
 * Every strategy is independent; no ensemble/weighted curves by default.
 * These are FIXED public educational presets, NOT trained/optimized or
 * guaranteed profitable on the selected instrument.
 */
import {createTrendlineReader} from './trendline-core.mjs';

export const STRATEGIES=Object.freeze([
 {key:'sma20',name:'SMA 20',family:'Tendência',about:'Comprado quando o fechamento supera a média simples de 20 candles; caso contrário fica em caixa.',warmup:22},
 {key:'ema10_50',name:'EMA 10 / EMA 50',family:'Tendência',about:'Comprado enquanto a média exponencial curta (10) estiver acima da lenta (50).',warmup:52},
 {key:'macd',name:'MACD 12 · 35 · 5',family:'Momentum',about:'Diferença de EMAs (12 e 35), acima da linha de sinal EMA de 5 candles. Sem filtros IBOV/Brent.',warmup:45},
 {key:'atr_breakout',name:'Rompimento + ATR',family:'Breakout',about:'Rompe máxima anterior de 20 períodos por 0,25 ATR(14); sai após fechamento abaixo do trailing ATR(2,5). Stop não é intradiário.',warmup:24},
 {key:'donchian',name:'Donchian 20 / 10',family:'Breakout',about:'Entra após romper a máxima dos 20 candles anteriores e sai abaixo da mínima dos 10 anteriores.',warmup:23},
 {key:'rsi',name:'RSI 14 · 30/55',family:'Reversão',about:'Compra quando RSI(14) cai abaixo de 30 e fecha quando supera 55. Estratégia de reversão à média.',warmup:25},
 {key:'bollinger',name:'Bollinger 20 · 2σ',family:'Reversão',about:'Compra abaixo da banda inferior de 20 candles e 2 desvios; fecha na média móvel.',warmup:23},
 {key:'trendline',name:'Rompimento de trendline',family:'Geometria',about:'Compra em rompimento ascendente de resistência confirmada; fecha em rompimento descendente de suporte ou fechamento abaixo da SMA20. Sujeita a eventos esparsos.',warmup:80},
]);
const EPS=1e-12;
const finite=Number.isFinite;
const invalid=(m)=>{throw new Error(m);};
function validate(bars){
 if(!Array.isArray(bars)||bars.length<35)
  invalid('Histórico insuficiente: são necessários 35 candles OHLCV reais.');
 for(let i=0;i<bars.length;i++){
  const b=bars[i];
  if(!b.hasOpen||![b.open,b.high,b.low,b.close,b.t].every(finite)||
     b.low<=0||b.open<=0||b.close<=0||
     b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high))
   invalid('OHLCV inválido ou sem abertura no candle '+i+'.');
  if(i>0&&bars[i-1].t>=b.t)invalid('Os candles precisam de datas crescentes sem duplicatas.');
 }
 const gaps=bars.slice(1).map((b,i)=>b.t-bars[i].t).sort((a,b)=>a-b);
 const median=gaps[Math.floor(gaps.length/2)];
 if(median<20*3600000||median>4*86400000)
  invalid('O backtest exige candles diários D1. Dados horários ou semanais requerem outro simulador.');
}
function ema(data,n){
 const a=2/(n+1),out=Array(data.length).fill(NaN);
 let x=data[0];out[0]=x;
 for(let i=1;i<data.length;i++){x=a*data[i]+(1-a)*x;out[i]=x;}
 return out;
}
function rolling(data,n,mode){
 const out=Array(data.length).fill(NaN);
 for(let i=n-1;i<data.length;i++){
  const slice=data.slice(i-n+1,i+1);
  if(mode==='max')out[i]=Math.max(...slice);
  else if(mode==='min')out[i]=Math.min(...slice);
  else if(mode==='std'){
   const mean=slice.reduce((a,b)=>a+b,0)/n;
   out[i]=Math.sqrt(slice.reduce((a,b)=>a+(b-mean)**2,0)/n);
  }else out[i]=slice.reduce((a,b)=>a+b,0)/n;
 }
 return out;
}
function atr(bars,n){
 const out=new Array(bars.length);
 let value=bars[0].high-bars[0].low;
 for(let i=0;i<bars.length;i++){
  const prev=i?bars[i-1].close:bars[i].close;
  const tr=Math.max(bars[i].high-bars[i].low,
    Math.abs(bars[i].high-prev),Math.abs(bars[i].low-prev));
  value=i?value+(tr-value)/n:tr;
  out[i]=value;
 }
 return out;
}
function rsi(prices,n){
 const out=Array(prices.length).fill(50);
 let gain=0,loss=0;
 for(let i=1;i<prices.length;i++){
  const dx=prices[i]-prices[i-1];
  const up=Math.max(0,dx),dn=Math.max(0,-dx);
  gain=i===1?up:(gain*(n-1)+up)/n;
  loss=i===1?dn:(loss*(n-1)+dn)/n;
  out[i]=loss<EPS?(gain<EPS?50:100):100-100/(1+gain/loss);
 }
 return out;
}
export function strategySignals(bars,key){
 validate(bars);
 const config=STRATEGIES.find(x=>x.key===key);
 if(!config)invalid('Estratégia não reconhecida.');
 const n=bars.length,c=bars.map(x=>x.close),h=bars.map(x=>x.high),l=bars.map(x=>x.low);
 const signal=Array(n).fill(false);
 let since=config.warmup;
 if(key==='sma20'){
  const m=rolling(c,20,'mean');
  for(let t=since;t<n;t++)signal[t]=c[t]>m[t];
 }else if(key==='ema10_50'){
  const f=ema(c,10),s=ema(c,50);
  for(let t=since;t<n;t++)signal[t]=f[t]>s[t];
 }else if(key==='macd'){
  const f=ema(c,12),s=ema(c,35),raw=f.map((x,i)=>x-s[i]);
  const signalLine=ema(raw,5);
  for(let t=since;t<n;t++)signal[t]=raw[t]>signalLine[t];
 }else if(key==='atr_breakout'){
  const a=atr(bars,14);let state=false,peak=0;
  for(let t=since;t<n;t++){
   if(state){
    peak=Math.max(peak,h[t]);
    if(c[t]<peak-2.5*a[t]){state=false;peak=0;}
   }else{
    const resistance=Math.max(...h.slice(t-20,t));
    if(c[t]>resistance+.25*a[t]){state=true;peak=h[t];}
   }
   signal[t]=state;
  }
 }else if(key==='donchian'){
  let state=false;
  for(let t=since;t<n;t++){
   if(state){
    if(c[t]<Math.min(...l.slice(t-10,t)))state=false;
   }else if(c[t]>Math.max(...h.slice(t-20,t)))state=true;
   signal[t]=state;
  }
 }else if(key==='rsi'){
  const r=rsi(c,14);let state=false;
  for(let t=since;t<n;t++){
   if(state&&r[t]>55)state=false;
   else if(!state&&r[t]<30)state=true;
   signal[t]=state;
  }
 }else if(key==='bollinger'){
  const m=rolling(c,20,'mean'),sd=rolling(c,20,'std');
  let state=false;
  for(let t=since;t<n;t++){
   if(state&&c[t]>=m[t])state=false;
   else if(!state&&c[t]<m[t]-2*sd[t])state=true;
   signal[t]=state;
  }
 }else if(key==='trendline'){
  const reader=createTrendlineReader(bars,{
    left:3,right:2,lookback:200,maxPivots:12,minSpan:5,
    maxAge:160,touchATR:.65,breakoutATR:.25,maxViolations:1
  });
  const m=rolling(c,20,'mean');
  let state=false;
  for(let t=since;t<n;t++){
   const events=reader.at(t).events;
   if(state&&(events.some(x=>x.event==='breakout_down')||c[t]<m[t]))state=false;
   else if(!state&&events.some(x=>x.event==='breakout_up'))state=true;
   signal[t]=state;
  }
 }
 return {signal,config,warmup:since};
}
function computeStats(equity,closed,holdDays,capital,periodsPerYear){
 const start=equity[0].value,final=equity.at(-1).value;
 const daily=equity.slice(1).map((x,i)=>x.value/equity[i].value-1);
 const mean=daily.length?daily.reduce((a,b)=>a+b,0)/daily.length:0;
 const variance=daily.length>1?
   daily.reduce((a,b)=>a+(b-mean)**2,0)/(daily.length-1):0;
 const sharpe=variance>1e-20?mean/Math.sqrt(variance)*Math.sqrt(periodsPerYear):null;
 let peak=start,maximum=0;
 const drawdown=equity.map(x=>{
  peak=Math.max(peak,x.value);
  const dd=100*(x.value/peak-1);
  maximum=Math.min(maximum,dd);
  return {t:x.t,value:dd};
 });
 const winners=closed.filter(x=>x.pnl>0),losers=closed.filter(x=>x.pnl<0);
 const sumWin=winners.reduce((a,b)=>a+b.pnl,0);
 const sumLoss=-losers.reduce((a,b)=>a+b.pnl,0);
 const profitFactor=sumLoss>EPS?sumWin/sumLoss:(sumWin>EPS?null:0);
 const initial=capital,profit=final-initial;
 const exposurePct=100*holdDays/Math.max(1,equity.length-1);
 const annualized=equity.length>2&&final>0?
   100*((final/initial)**(periodsPerYear/(equity.length-1))-1):null;
 return {capital,finalEquity:final,netProfit:profit,
  returnPct:100*(final/initial-1),annualizedPct:annualized,
  maxDrawdownPct:-maximum,sharpe,tradeCount:closed.length,
  winRate:closed.length?100*winners.length/closed.length:null,
  profitFactor,exposurePct,closedTrades:closed,drawdown,
  equity};
}
/** Reuse one identical accounting engine for built-in and authored algorithms. */
export function backtestStrategy(bars,key,opts={}){
 const generated=strategySignals(bars,key);
 return backtestSignals(bars,{...generated,key},opts);
}
export function backtestSignals(bars,model,opts={}){
 validate(bars);
 const {signal,warmup,config,key}=model||{};
 if(typeof key!=='string'||!Array.isArray(signal)||signal.length!==bars.length||
    !Number.isInteger(warmup)||warmup<0||!config?.name||
    signal.some(x=>typeof x!=='boolean'))
  invalid('Sinais de algoritmo inválidos.');
 const capital=Number(opts.capital??10000);
 const feeBps=Number(opts.feeBps??13);
 const slippageBps=Number(opts.slippageBps??0);
 if(!finite(capital)||capital<=0||!finite(feeBps)||feeBps<0||
    !finite(slippageBps)||slippageBps<0||feeBps+slippageBps>=10000)
   invalid('Capital ou custos em pontos-base inválidos.');
 const cost=(feeBps+slippageBps)/10000;
 const initialIndex=Math.max(warmup+1,Number(opts.startIndex)||0);
 if(initialIndex>=bars.length-5)
  invalid('Histórico insuficiente após o aquecimento do indicador. Selecione um intervalo maior.');
 let cash=capital,units=0,entry=null,holdDays=0;
 const trades=[],curve=[{t:bars[initialIndex].t,value:capital}];
 // First execution is the open of the next session. Our initial equity
 // timestamp is the preceding close to avoid granting free overnight gains.
 const base=initialIndex;
 curve[0].t=bars[base-1].t;
 for(let i=base;i<bars.length;i++){
  const desired=Boolean(signal[i-1]),b=bars[i];
  if(desired&&!units){
   const amount=cash/(b.open*(1+cost));
   if(amount>EPS){
    const paid=amount*b.open*(1+cost);
    cash=Math.max(0,cash-paid);units=amount;
    entry={index:i,date:b.t,price:b.open,qty:amount,paid};
   }
  }else if(!desired&&units){
   const proceeds=units*b.open*(1-cost);
   trades.push({entry:entry.date,exit:b.t,entryPrice:entry.price,exitPrice:b.open,
    entryIndex:entry.index,exitIndex:i,qty:units,
    pnl:proceeds-entry.paid,pnlPct:100*(proceeds/entry.paid-1),
    reason:'sinal no fechamento anterior'});
   cash+=proceeds;units=0;entry=null;
  }
  if(units)holdDays++;
  curve.push({t:b.t,value:cash+units*b.close});
 }
 if(units){
  const b=bars.at(-1);
  const proceeds=units*b.close*(1-cost);
  trades.push({entry:entry.date,exit:b.t,entryPrice:entry.price,exitPrice:b.close,
   entryIndex:entry.index,exitIndex:bars.length-1,qty:units,
   pnl:proceeds-entry.paid,pnlPct:100*(proceeds/entry.paid-1),
   reason:'liquidação na última cotação'});
  cash+=proceeds;units=0;
  curve[curve.length-1].value=cash;
 }
 return {strategy:key,name:config.name,description:config.about,
   sourceBars:bars.length,sessions:bars.length-base,
   dateFrom:bars[base].t,dateTo:bars.at(-1).t,
   assumptions:'D1, comprado/caixa, capital 100%, execução abertura seguinte; fechamento final, custos por lado. Sem impostos, dividendos, CDI, spread variável ou lotes reais.',
   feeBps,slippageBps,
   ...computeStats(curve,trades,holdDays,capital,252)};
}
/** Buy and hold is only shown when the USER enables comparison. */
export function backtestBuyHold(bars,opts={}){
 validate(bars);
 const startIndex=Number(opts.startIndex);
 if(!Number.isInteger(startIndex)||startIndex<1||startIndex>bars.length-6)
  invalid('Índice de comparação inválido.');
 const capital=Number(opts.capital??10000),
  fee=(Number(opts.feeBps??13)+Number(opts.slippageBps??0))/10000;
 if(!finite(capital)||capital<=0||!finite(fee)||fee<0||fee>=1)
  invalid('Capital ou custo inválido.');
 const first=bars[startIndex],units=capital/(first.open*(1+fee));
 const data=[{t:bars[startIndex-1].t,value:capital}];
 for(let i=startIndex;i<bars.length;i++)
  data.push({t:bars[i].t,value:units*bars[i].close});
 data.at(-1).value*=1-fee;
 const last=bars.at(-1);
 const pnl=data.at(-1).value-capital;
 const closed=[{entry:first.t,exit:last.t,entryPrice:first.open,
  exitPrice:last.close,qty:units,pnl,pnlPct:100*pnl/capital,
  reason:'Buy & Hold até última cotação'}];
 const result=computeStats(data,closed,bars.length-startIndex,capital,252);
 return {strategy:'buy_hold',name:'Buy & Hold',sessions:bars.length-startIndex,
  dateFrom:first.t,dateTo:last.t,feeBps:fee*10000,
  ...result};
}
