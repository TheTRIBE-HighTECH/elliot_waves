'use strict';

/** Pure ticker normalization and Yahoo / brapi OHLCV conversion.
 * Never accept a caller-controlled URL. A symbol is always validated and
 * converted to one of two known Yahoo symbol forms. Returned data is
 * historical; NEVER call it a realtime quote or an official B3 feed.
 */
const FX_CURRENCIES=Object.freeze([
 'USD','EUR','GBP','JPY','CHF','CAD','AUD','NZD','BRL','MXN','ZAR',
 'TRY','SEK','NOK','DKK','PLN','CZK','HUF','RON','ILS','RUB','CNY',
 'CNH','HKD','SGD','INR','KRW','TWD','THB','MYR','IDR','PHP',
 'AED','SAR','QAR','KWD','EGP','CLP','COP','PEN','ARS','UYU'
]);
const COMMON_B3=Object.freeze(['PETR4','VALE3','ITUB4','BBDC4',
 'BBAS3','ABEV3','WEGE3','B3SA3','PRIO3','RENT3','SUZB3',
 'ELET3','GGBR4','MGLU3','BOVA11','IVVB11','HGLG11','KNRI11']);
const COMMON_FOREX=Object.freeze(['EURUSD','GBPUSD','USDJPY',
 'USDCHF','USDCAD','AUDUSD','NZDUSD','EURGBP','EURJPY','GBPJPY',
 'AUDJPY','EURCHF','EURAUD','EURCAD','GBPAUD','AUDNZD',
 'USDBRL','EURBRL','USDZAR','USDMXN','USDTRY','USDSEK',
 'USDNOK','USDSGD','USDCNH','USDPLN','USDHKD','USDINR']);

function normalizeSymbol(market, raw){
 if(market!=='b3' && market!=='forex')
   throw new Error('Mercado inválido: selecione B3 ou Forex');
 const symbol=String(raw||'').trim().toUpperCase().replace(/[\/\s]+/g,'');
 if(market==='b3'){
  // B3: most tickers are 4 letters + share class/fund digits, occasionally
  // followed by F or B (fractional / fund certificates).
  if(!/^[A-Z]{4}[0-9]{1,2}[A-Z]?$/.test(symbol))
   throw new Error('Código B3 inválido: use PETR4, VALE3, BOVA11, ...');
  return {market,symbol,providerSymbol:symbol+'.SA'};
 }
 if(!/^[A-Z]{6}$/.test(symbol)||
    symbol.slice(0,3)===symbol.slice(3))
  throw new Error('Par Forex inválido: informe seis letras, ex.: EURUSD');
 // Currency pool is a UI convenience, NOT a restriction on other
 // provider-supported ISO currency codes.
 return {market,symbol,providerSymbol:symbol+'=X',
   base:symbol.slice(0,3),quote:symbol.slice(3)};
}
function normalizeRange(raw){
 const ranges=['3mo','6mo','1y','2y','5y','max'];
 if(!ranges.includes(raw))throw new Error('Intervalo de histórico inválido');
 return raw;
}
function parseYahooChart(data,market,symbol){
 const root=data?.chart?.result?.[0];
 if(!root||!Array.isArray(root.timestamp))
   throw new Error('Provedor não possui histórico para '+symbol);
 const rows=root.indicators?.quote?.[0];
 if(!rows)throw new Error('Provedor não retornou OHLC para '+symbol);
 const out=[];let discarded=0;
 for(let i=0;i<root.timestamp.length;i++){
  const t=Number(root.timestamp[i]),open=Number(rows.open?.[i]),
    high=Number(rows.high?.[i]),low=Number(rows.low?.[i]),
    close=Number(rows.close?.[i]),volume=Number(rows.volume?.[i]??0);
  if(![t,open,high,low,close].every(Number.isFinite)||
     open<=0||high<=0||low<=0||close<=0||
     high+1e-8<Math.max(open,close,low)||
     low-1e-8>Math.min(open,close,high)){
    discarded++;continue;
  }
  const day=new Date(t*1000).toISOString().slice(0,10);
  const timestamp=day+'T00:00:00Z';
  out.push({timestamp,open,high,low,close,
   volume:Number.isFinite(volume)&&volume>=0?volume:0});
 }
 out.sort((a,b)=>a.timestamp.localeCompare(b.timestamp));
 const unique=out.filter((x,i)=>i===0||x.timestamp!==out[i-1].timestamp);
 if(unique.length<35)
  throw new Error('Histórico insuficiente para desenhar trendlines de '+symbol);
 return {market,symbol,bars:unique,discarded,
  provider:'Yahoo Finance (consulta histórica não oficial)',
  currency:root.meta?.currency||null,
  timezone:root.meta?.exchangeTimezoneName||null,
  exchange:root.meta?.exchangeName||null,
  volumeAvailable:market==='b3'&&unique.some(b=>b.volume>0),
  lastSession:unique[unique.length-1].timestamp.slice(0,10),
  priceType:'OHLC bruto, não ajustado por dividendos'};
}
function parseBrapiChart(data,symbol){
 const item=data?.results?.[0];
 const hist=item?.historicalDataPrice;
 if(!Array.isArray(hist))throw new Error('brapi não retornou histórico para '+symbol);
 const values=hist.map(x=>{
  const t=typeof x.date==='number'?x.date*1000:Date.parse(String(x.date));
  if(!Number.isFinite(t))return null;
  const open=+x.open,high=+x.high,low=+x.low,close=+x.close;
  if(![open,high,low,close].every(Number.isFinite)||Math.min(open,high,low,close)<=0||
    high<Math.max(open,close,low)||low>Math.min(open,close,high))return null;
  return {timestamp:new Date(t).toISOString().slice(0,10)+'T00:00:00Z',
    open,high,low,close,volume:Math.max(0,Number(x.volume)||0)};
 }).filter(Boolean).sort((a,b)=>a.timestamp.localeCompare(b.timestamp));
 const bars=values.filter((x,i)=>i===0||x.timestamp!==values[i-1].timestamp);
 if(bars.length<35)throw new Error('Histórico B3 insuficiente para '+symbol);
 return {market:'b3',symbol,bars,discarded:hist.length-bars.length,
  provider:'brapi.dev',currency:'BRL',
  timezone:'America/Sao_Paulo',exchange:'B3',
  volumeAvailable:bars.some(x=>x.volume>0),
  lastSession:bars[bars.length-1].timestamp.slice(0,10),
  priceType:'OHLC bruto, não ajustado por dividendos'};
}

function parseTwelveData(data,symbol){
 if(data?.status==='error'||!Array.isArray(data?.values))
  throw Error('Twelve Data não retornou OHLCV para '+symbol);
 const bars=data.values.map(x=>{
  const raw=String(x.datetime||'');
  if(!/^\d{4}-\d\d-\d\d/.test(raw))return null;
  const open=+x.open,high=+x.high,low=+x.low,close=+x.close;
  if(![open,high,low,close].every(Number.isFinite)||
     Math.min(open,high,low,close)<=0||high<Math.max(open,close,low)||
     low>Math.min(open,close,high))return null;
  return {timestamp:raw.slice(0,10)+'T00:00:00Z',
   open,high,low,close,volume:0};
 }).filter(Boolean).sort((a,b)=>a.timestamp.localeCompare(b.timestamp));
 const unique=bars.filter((v,i)=>i===0||v.timestamp!==bars[i-1].timestamp);
 if(unique.length<35)throw Error('Histórico insuficiente no Twelve Data');
 return {market:'forex',symbol,bars:unique,
  discarded:data.values.length-unique.length,
  provider:'Twelve Data (API diária)',currency:symbol.slice(3),
  timezone:'UTC',exchange:'Forex',volumeAvailable:false,
  lastSession:unique.at(-1).timestamp.slice(0,10),
  priceType:'Cotação Forex histórica, OHLC'};
}
function invertForexOHLC(data,info){
 const bars=data.bars.map(b=>({...b,open:1/b.open,high:1/b.low,
    low:1/b.high,close:1/b.close,volume:0}));
 return {...data,bars,market:'forex',symbol:info.symbol,
  currency:info.quote,volumeAvailable:false,
  provider:data.provider+' · par inverso convertido'};
}
module.exports={FX_CURRENCIES,COMMON_B3,COMMON_FOREX,
 normalizeSymbol,normalizeRange,parseYahooChart,parseBrapiChart,
 parseTwelveData,invertForexOHLC};
