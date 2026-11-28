/**
 * ElliottScript v1. A tiny deterministic research language, NOT JavaScript.
 * No eval, Function, globals, network or user-supplied executable code.
 * All indicators use data through close[t]. Orders run at next open via
 * the shared backtest engine. No use of future bars or negative lag.
 */
import {createTrendlineReader} from './trendline-core.mjs';

export const SCRIPT_TEMPLATES=Object.freeze([
 {key:'sma20',name:'SMA 20',code:`strategy "SMA 20"
warmup: 22
entry: close > sma(close,20)
exit: close <= sma(close,20)`},
 {key:'ema10_50',name:'EMA 10 / EMA 50',code:`strategy "EMA 10 / EMA 50"
warmup: 52
entry: ema(close,10) > ema(close,50)
exit: ema(close,10) <= ema(close,50)`},
 {key:'macd',name:'MACD 12 / 35 / 5',code:`strategy "MACD 12 / 35 / 5"
warmup: 45
entry: ema(close,12)-ema(close,35) > ema(ema(close,12)-ema(close,35),5)
exit: ema(close,12)-ema(close,35) <= ema(ema(close,12)-ema(close,35),5)`},
 {key:'atr_breakout',name:'ATR Breakout',code:`strategy "ATR Breakout"
warmup: 24
entry: close > lag(highest(high,20),1) + 0.25*atr(14)
exit: close < peak - 2.5*atr(14)`},
 {key:'donchian',name:'Donchian 20 / 10',code:`strategy "Donchian 20 / 10"
warmup: 23
entry: close > lag(highest(high,20),1)
exit: close < lag(lowest(low,10),1)`},
 {key:'rsi',name:'RSI 14',code:`strategy "RSI 14"
warmup: 25
entry: rsi(close,14) < 30
exit: rsi(close,14) > 55`},
 {key:'bollinger',name:'Bollinger 20',code:`strategy "Bollinger 20"
warmup: 23
entry: close < sma(close,20) - 2*stdev(close,20)
exit: close >= sma(close,20)`},
 {key:'trendline',name:'Trendline Breakout',code:`strategy "Trendline Breakout"
warmup: 80
entry: breakout_up
exit: breakout_down or close < sma(close,20)`},
]);
const BIN={or:1,and:2,'==':3,'!=':3,'>':3,'<':3,'>=':3,'<=':3,'+':4,'-':4,'*':5,'/':5};
const NAMES=new Set(['open','high','low','close','volume','peak','breakout_up','breakout_down']);
const FUNCTIONS=new Set(['sma','ema','rsi','atr','highest','lowest','stdev','lag','abs','crossover','crossunder']);
const error=(msg)=>{throw new Error('ElliottScript: '+msg);};
function tokenize(expr){
 const tokens=[],re=/\s*(>=|<=|==|!=|[(),+\-*/<>]|[A-Za-z_][A-Za-z_0-9]*|(?:\d+(?:\.\d*)?|\.\d+))/y;
 let i=0;
 while(i<expr.length){
  if(tokens.length>160)error('expressão excede 160 tokens.');
  re.lastIndex=i;const m=re.exec(expr);
  if(!m)error('token inválido em "'+expr.slice(i,i+16)+'".');
  tokens.push(m[1]);i=re.lastIndex;
 }
 return tokens;
}
function parseExpression(src){
 const tokens=tokenize(src);let at=0,nodes=0;
 const make=(o)=>{if(++nodes>120)error('expressão complexa demais.');return o;};
 function primary(depth){
  if(depth>16)error('profundidade de expressão excedida.');
  const t=tokens[at++];
  if(t===undefined)error('expressão incompleta.');
  if(t==='-'||t==='not'||t==='+')return make({type:'unary',op:t,x:primary(depth+1)});
  if(t==='('){
   const x=parse(1,depth+1);
   if(tokens[at++]!==')')error('parênteses desbalanceados.');
   return x;
  }
  if(/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(t))return make({type:'number',v:Number(t)});
  if(!/^[a-z_][a-z_0-9]*$/.test(t))error('identificador inválido: '+t);
  if(tokens[at]==='('){
   if(!FUNCTIONS.has(t))error('função não permitida: '+t);
   at++;const args=[];
   if(tokens[at]!==')')while(true){
    args.push(parse(1,depth+1));
    if(tokens[at]!==',')break;
    at++;
   }
   if(tokens[at++]!==')')error('parênteses não fechados em '+t+'.');
   return make({type:'call',fn:t,args});
  }
  if(!NAMES.has(t))error('variável não permitida: '+t);
  return make({type:'field',name:t});
 }
 function parse(min,depth){
  let x=primary(depth);
  while(BIN[tokens[at]]>=min){
   const op=tokens[at++],p=BIN[op],right=parse(p+1,depth+1);
   x=make({type:'binary',op,a:x,b:right});
  }
  return x;
 }
 const tree=parse(1,0);
 if(at!==tokens.length)error('texto inesperado: '+tokens[at]+'.');
 return tree;
}
export function compileElliottScript(source){
 if(typeof source!=='string'||source.length>8000)error('código ausente ou excede 8 KB.');
 const data={};let count=0;
 for(const original of source.split(/\r?\n/)){
  const line=original.trim();
  if(!line||line.startsWith('#')||line.startsWith('//'))continue;
  if(++count>20)error('máximo de 20 instruções.');
  const named=line.match(/^strategy\s+"([^"]{1,64})"\s*$/);
  if(named){if(data.name)error('strategy duplicado.');data.name=named[1];continue;}
  const statement=line.match(/^(warmup|entry|exit)\s*:\s*(.+)$/);
  if(!statement)error('instrução desconhecida: '+line.slice(0,45));
  const key=statement[1];
  if(data[key]!==undefined)error('instrução duplicada: '+key);
  data[key]=statement[2];
 }
 if(!data.name||!data.entry||!data.exit)error('declare strategy "Nome", entry: e exit:.');
 const warmup=data.warmup===undefined?60:Number(data.warmup);
 if(!Number.isInteger(warmup)||warmup<2||warmup>500)error('warmup deve estar entre 2 e 500 candles.');
 const entry=parseExpression(data.entry),exit=parseExpression(data.exit);
 return {name:data.name,warmup,entry,exit,source};
}
function hasPeak(node){
 return node.type==='field'?node.name==='peak':
  node.type==='call'?node.args.some(hasPeak):
  node.type==='unary'?hasPeak(node.x):
  node.type==='binary'?hasPeak(node.a)||hasPeak(node.b):false;
}
export function elliottScriptSignals(bars,source){
 const program=compileElliottScript(source);
 if(!Array.isArray(bars)||bars.length<36)error('ao menos 36 candles necessários.');
 const size=bars.length,cache=new Map();
 let lineEvents=null,reader=null;
 function readEvents(t){
  if(!reader){
   reader=createTrendlineReader(bars,{
    left:3,right:2,lookback:200,maxPivots:12,minSpan:5,
    maxAge:160,touchATR:.65,breakoutATR:.25,maxViolations:1
   });
   lineEvents=Array(size);
  }
  if(!lineEvents[t]){
   const events=reader.at(t).events;
   lineEvents[t]={up:events.some(e=>e.event==='breakout_up'),
    down:events.some(e=>e.event==='breakout_down')};
  }
  return lineEvents[t];
 }
 function value(node,i,ctx){
  if(i<0||i>=size)return NaN;
  if(node.type==='number')return node.v;
  if(node.type==='field'){
   if(node.name==='peak')return ctx.peak;
   if(node.name==='breakout_up')return readEvents(i).up?1:0;
   if(node.name==='breakout_down')return readEvents(i).down?1:0;
   return Number(bars[i][node.name]??0);
  }
  if(node.type==='call')return buildSeries(node)[i];
  if(node.type==='unary'){
   const x=value(node.x,i,ctx);
   return node.op==='not'?(Number.isFinite(x)&&!x?1:0):node.op==='-'?-x:x;
  }
  const a=value(node.a,i,ctx),b=value(node.b,i,ctx);
  if(node.op==='and')return Number(Number.isFinite(a)&&a!==0&&Number.isFinite(b)&&b!==0);
  if(node.op==='or')return Number((Number.isFinite(a)&&a!==0)||(Number.isFinite(b)&&b!==0));
  if(!Number.isFinite(a)||!Number.isFinite(b))return NaN;
  switch(node.op){
   case '+':return a+b;case '-':return a-b;case '*':return a*b;
   case '/':return Math.abs(b)>1e-12?a/b:NaN;
   case '>':return Number(a>b);case '<':return Number(a<b);
   case '>=':return Number(a>=b);case '<=':return Number(a<=b);
   case '==':return Number(a===b);case '!=':return Number(a!==b);
  }
  return NaN;
 }
 function asSeries(node){
  if(hasPeak(node))error('peak só pode aparecer diretamente na regra exit/entry.');
  return Array.from({length:size},(_,i)=>value(node,i,{peak:NaN}));
 }
 function period(node){
  if(node?.type!=='number'||!Number.isInteger(node.v)||node.v<1||node.v>300)
   error('períodos devem ser inteiros literais entre 1 e 300.');
  return node.v;
 }
 function buildSeries(node){
  if(cache.has(node))return cache.get(node);
  const {fn,args}=node;
  const needed=fn==='atr'?1:fn==='abs'?1:
   ['crossover','crossunder'].includes(fn)?2:2;
  if(args.length!==needed)error('número de argumentos incorreto em '+fn+'.');
  const n=fn==='atr'?period(args[0]):['abs','crossover','crossunder'].includes(fn)?null:period(args[1]);
  let xs=null,ys=null;
  if(fn!=='atr')xs=asSeries(args[0]);
  if(fn==='crossover'||fn==='crossunder')ys=asSeries(args[1]);
  const out=Array(size).fill(NaN);
  if(fn==='atr'){
   let smoothed=0;
   for(let i=0;i<size;i++){
    const b=bars[i],previous=i?bars[i-1].close:b.close;
    const tr=Math.max(b.high-b.low,Math.abs(b.high-previous),Math.abs(b.low-previous));
    smoothed=i?smoothed+(tr-smoothed)/n:tr;out[i]=smoothed;
   }
  }else if(fn==='abs'){
   for(let i=0;i<size;i++)out[i]=Math.abs(xs[i]);
  }else if(fn==='crossover'||fn==='crossunder'){
   out[0]=0;
   for(let i=1;i<size;i++)out[i]=fn==='crossover'?
    Number(xs[i]>ys[i]&&xs[i-1]<=ys[i-1]):
    Number(xs[i]<ys[i]&&xs[i-1]>=ys[i-1]);
  }else if(fn==='lag'){
   for(let i=n;i<size;i++)out[i]=xs[i-n];
  }else if(fn==='ema'){
   let v=NaN;const a=2/(n+1);
   for(let i=0;i<size;i++){
    if(!Number.isFinite(xs[i]))continue;
    v=Number.isFinite(v)?a*xs[i]+(1-a)*v:xs[i];out[i]=v;
   }
  }else if(fn==='rsi'){
   let gain=0,loss=0;out[0]=50;
   for(let i=1;i<size;i++){
    const dx=xs[i]-xs[i-1],up=Math.max(0,dx),down=Math.max(0,-dx);
    gain=i===1?up:(gain*(n-1)+up)/n;
    loss=i===1?down:(loss*(n-1)+down)/n;
    out[i]=loss<1e-12?(gain<1e-12?50:100):100-100/(1+gain/loss);
   }
  }else{
   for(let i=n-1;i<size;i++){
    const slice=xs.slice(i-n+1,i+1);
    if(!slice.every(Number.isFinite))continue;
    if(fn==='highest')out[i]=Math.max(...slice);
    else if(fn==='lowest')out[i]=Math.min(...slice);
    else {
     const avg=slice.reduce((a,b)=>a+b,0)/n;
     out[i]=fn==='stdev'?Math.sqrt(slice.reduce((a,b)=>a+(b-avg)**2,0)/n):avg;
    }
   }
  }
  cache.set(node,out);return out;
 }
 const signal=Array(size).fill(false);
 let active=false,peak=0;
 for(let i=program.warmup;i<size;i++){
  if(active)peak=Math.max(peak,bars[i].high);
  const context={peak},rule=active?program.exit:program.entry;
  const answer=value(rule,i,context);
  if(Number.isFinite(answer)&&answer!==0){
   if(active){active=false;peak=0;}
   else{active=true;peak=bars[i].high;}
  }
  signal[i]=active;
 }
 return {key:'custom',warmup:program.warmup,signal,
  config:{key:'custom',name:program.name,about:'ElliottScript validado · sinais causais no fechamento, execução na abertura seguinte.'}};
}
