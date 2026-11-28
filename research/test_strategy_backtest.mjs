import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeBars,parseCSV} from '../demo_output/dashboard-core.mjs';
import {STRATEGIES,strategySignals,backtestStrategy,
 backtestBuyHold} from '../demo_output/strategy-backtest.mjs';

function fixture(n=360,scenario='trend'){
 const result=[];
 for(let i=0;i<n;i++){
  const v=scenario==='flat'?100:
    100*Math.exp(i*.0008+.03*Math.sin(i/9)+.014*Math.sin(i/2.5));
  const op=scenario==='flat'?100:
    100*Math.exp((i-.4)*.0008+.03*Math.sin((i-.4)/9)+.014*Math.sin((i-.4)/2.5));
  const h=Math.max(op,v)*1.009,l=Math.min(op,v)*.991;
  result.push({
   timestamp:new Date(Date.UTC(2023,0,1)+i*86400000).toISOString(),
   open:op,high:h,low:l,close:v,volume:1e6+i*100});
 }
 return normalizeBars(result);
}
test('Eight distinct, fixed strategy presets are available with no ensemble default',()=>{
 assert(STRATEGIES.length>=8);
 assert.equal(new Set(STRATEGIES.map(s=>s.key)).size,STRATEGIES.length);
 assert.deepEqual(STRATEGIES.map(s=>s.key).slice(0,3),
  ['sma20','ema10_50','macd']);
});
test('All independent strategies return finite equity, drawdown and trade statistics',()=>{
 const bars=fixture();
 for(const s of STRATEGIES){
  const r=backtestStrategy(bars,s.key,{capital:10000,feeBps:13,slippageBps:2});
  assert(r.equity.length===r.sessions+1,s.key);
  assert(r.drawdown.length===r.equity.length,s.key);
  assert(Number.isFinite(r.finalEquity)&&r.finalEquity>0,s.key);
  assert(Math.abs(r.returnPct-100*(r.finalEquity/10000-1))<1e-8,s.key);
  assert(r.maxDrawdownPct>=0&&r.maxDrawdownPct<=100,s.key);
  assert(r.exposurePct>=0&&r.exposurePct<=100,s.key);
  assert(r.closedTrades.every(x=>Number.isFinite(x.pnl)),s.key);
  assert(r.closedTrades.every(x=>x.exit>=x.entry),s.key);
 }
});
test('No future candle can affect signals previously published at closing time',()=>{
 const prior=fixture(220);
 const future=fixture(300).slice(220).map((b,i)=>({...b,
  timestamp:new Date(b.t).toISOString(),open:b.open*(i+2),
  high:b.high*(i+2),low:b.low/(i+2),close:b.close*(i+2),
  volume:b.volume*100}));
 const changed=normalizeBars([...prior.map(b=>({
  timestamp:new Date(b.t).toISOString(),open:b.open,high:b.high,
  low:b.low,close:b.close,volume:b.volume
 })),...future]);
 for(const s of STRATEGIES){
  const a=strategySignals(prior,s.key).signal;
  const b=strategySignals(changed,s.key).signal.slice(0,prior.length);
  assert.deepEqual(a,b,s.key+' used future candles');
 }
});
test('First entry is NEXT opening after signal, never same-day close',()=>{
 const bars=fixture();
 const key='sma20';
 const signal=strategySignals(bars,key).signal;
 const out=backtestStrategy(bars,key,{capital:10000,feeBps:0});
 for(const trade of out.closedTrades){
  const index=trade.entryIndex;
  assert(signal[index-1]===true);
  assert.equal(trade.entry,bars[index].t);
  assert.equal(trade.entryPrice,bars[index].open);
 }
});
test('Higher transaction cost monotonically reduces realized return on same signals',()=>{
 const bars=fixture();
 for(const strategy of ['sma20','macd','atr_breakout','donchian','rsi']){
  const lo=backtestStrategy(bars,strategy,{feeBps:0,slippageBps:0});
  const hi=backtestStrategy(bars,strategy,{feeBps:40,slippageBps:10});
  assert(hi.finalEquity<=lo.finalEquity+1e-7,strategy);
 }
});
test('All-cash flat stock returns zero, no invented dividends or CDI',()=>{
 const bars=fixture(300,'flat');
 const result=backtestStrategy(bars,'sma20',{capital:10000,feeBps:13});
 assert.equal(result.tradeCount,0);
 assert.equal(result.returnPct,0);
 assert.equal(result.finalEquity,10000);
 assert.equal(result.profitFactor,0);
 assert.equal(result.winRate,null);
 assert.equal(result.sharpe,null);
});
test('Drawdown matches actual equity peak to trough and never a price-only proxy',()=>{
 const bars=fixture();
 const r=backtestStrategy(bars,'macd',{capital:10000,feeBps:13});
 let high=r.equity[0].value,dd=0;
 for(const item of r.equity){high=Math.max(high,item.value);dd=Math.max(dd,100*(1-item.value/high));}
 assert(Math.abs(r.maxDrawdownPct-dd)<1e-9);
 assert(r.drawdown.every(x=>x.value<=1e-9));
});
test('Buy-and-hold comparator uses precisely same date window and costs',()=>{
 const bars=fixture();
 const s=backtestStrategy(bars,'sma20',{capital:10000,feeBps:13});
 const bh=backtestBuyHold(bars,{
  startIndex:bars.length-s.sessions,capital:10000,feeBps:13
 });
 assert.equal(bh.equity.length,s.equity.length);
 assert.equal(bh.dateFrom,s.dateFrom);
 assert.equal(bh.dateTo,s.dateTo);
 assert(bh.tradeCount===1);
});
test('Backtest rejects nonexistent strategy, missing opens, invalid cost or too few candles',()=>{
 const bars=fixture();
 assert.throws(()=>backtestStrategy(bars,'nonexistent'),/não reconhecida/);
 assert.throws(()=>backtestStrategy(bars,'sma20',{feeBps:-1}),/inválidos/);
 assert.throws(()=>backtestStrategy(bars.slice(0,29),'sma20'),/Histórico insuficiente/);
 const bad=bars.map(x=>({...x}));bad[25].hasOpen=false;
 assert.throws(()=>backtestStrategy(bad,'sma20'),/OHLCV inválido/);
});
test('An unchanged real PETR4 archival input can be backtested without using PETR4-only historical report',()=>{
 const text=readFileSync(new URL('../demo_output/petr4_unadjusted_2023_2026.csv',import.meta.url),'utf8');
 const bars=normalizeBars(parseCSV(text));
 assert(bars.length>=800);
 const result=backtestStrategy(bars,'macd',{capital:10000,feeBps:13});
 assert(Number.isFinite(result.returnPct));
 assert.equal(result.sessions,bars.length-46);
 assert(result.drawdown.length>200);
});
test('Dashboard isolates modes, offers financial help and removes duplicate PETR4 loading button',()=>{
 const html=readFileSync(new URL('../demo_output/dashboard.html',import.meta.url),'utf8');
 const script=readFileSync(new URL('../demo_output/dashboard.js',import.meta.url),'utf8');
 const css=readFileSync(new URL('../demo_output/dashboard.css',import.meta.url),'utf8');
 for(const id of ['analysisMode','strategyChoice','strategyCapital','strategyFee',
   'strategySlippage','strategyCompare','strategyRun','strategyKpis',
   'strategyEquityChart','strategyDrawdownChart','strategyTradeRows','helpDialog']){
  assert(html.includes('id="'+id+'"'),id);
 }
 assert(!html.includes('id="loadPetr4Real"'));
 assert.match(html,/Sem comparação/);
 assert.match(script,/renderStrategyPanel\(state\)/);
 assert.match(css,/data-analysis="strategy"/);
 assert.match(css,/data-analysis="trendlines"/);
});

test('Financial simulator refuses hourly imported candles',()=>{
 const hourly=normalizeBars(Array.from({length:120},(_,i)=>{
  const p=100+i*.1;return {timestamp:new Date(Date.UTC(2025,0,1)+i*3600000).toISOString(),
   open:p-.1,high:p+1,low:p-1,close:p,volume:1000};
 }));
 assert.throws(()=>backtestStrategy(hourly,'sma20'),/diários D1/);
});
