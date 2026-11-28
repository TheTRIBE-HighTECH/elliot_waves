import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
const {normalizeSymbol,normalizeRange,parseYahooChart,parseBrapiChart,
 FX_CURRENCIES,COMMON_FOREX}=require('../lib/market-data.cjs');
const candleHandler=require('../api/candles.js');
const assetsHandler=require('../api/assets.js');

const mockResponse=()=>({
 headers:{},code:200,payload:null,
 setHeader(k,v){this.headers[k]=v;return this;},
 status(code){this.code=code;return this;},
 json(payload){this.payload=payload;return this;}
});
const day=i=>Math.round((Date.UTC(2025,0,1)+i*864e5)/1000);
function fixture(market='b3'){
 const n=47;
 return {chart:{result:[{
  timestamp:Array.from({length:n},(_,i)=>day(i)),
  meta:{currency:market==='b3'?'BRL':'USD',exchangeName:'TEST'},
  indicators:{quote:[{
   open:Array.from({length:n},(_,i)=>30+i*.1),
   high:Array.from({length:n},(_,i)=>31+i*.1),
   low:Array.from({length:n},(_,i)=>29+i*.1),
   close:Array.from({length:n},(_,i)=>30.5+i*.1),
   volume:Array.from({length:n},()=>market==='b3'?1000000:null)
  }]}
 }]}}
}
test('B3 ticker can be any stock or fund, provider symbol cannot inject network URLs',()=>{
 assert.equal(normalizeSymbol('b3',' petr4 ').providerSymbol,'PETR4.SA');
 assert.equal(normalizeSymbol('b3','BOVA11').symbol,'BOVA11');
 assert.equal(normalizeSymbol('b3','PETR4F').providerSymbol,'PETR4F.SA');
 assert.throws(()=>normalizeSymbol('b3','https://evil.site'));
 assert.throws(()=>normalizeSymbol('b3','VALE3?range=max'));
 assert.throws(()=>normalizeSymbol('forex','USDUSD'));
 assert.throws(()=>normalizeSymbol('crypto','BTCUSDT'));
});
test('All currency pairs can be typed without fixed symbol list restriction',()=>{
 assert(FX_CURRENCIES.length>35);
 assert(COMMON_FOREX.includes('EURUSD'));
 assert.equal(normalizeSymbol('forex',' EUR/JPY ').providerSymbol,'EURJPY=X');
 assert.equal(normalizeSymbol('forex','USDZAR').providerSymbol,'USDZAR=X');
 assert.equal(normalizeSymbol('forex','EURTHB').providerSymbol,'EURTHB=X');
 assert.throws(()=>normalizeRange('1h'));
 assert.equal(normalizeRange('max'),'max');
});
test('Daily Yahoo payload turns into valid chronological candles with real volumes only',()=>{
 const a=parseYahooChart(fixture('b3'),'b3','PETR4');
 const b=parseYahooChart(fixture('forex'),'forex','EURUSD');
 assert.equal(a.bars.length,47);
 assert.equal(a.volumeAvailable,true);
 assert.equal(b.volumeAvailable,false);
 assert.equal(b.bars[0].volume,0);
 assert(a.bars.at(-1).timestamp>b.bars[0].timestamp);
 assert.throws(()=>parseYahooChart({chart:{result:[]}},'b3','FAKE4'),/histórico/);
});
test('GET /api/assets returns token-free B3 search results including other than popular list',async()=>{
 const prev=globalThis.fetch;
 globalThis.fetch=async url=>{
  assert.match(String(url),/brapi.dev\/api\/available\?search=CMIG/);
  return {ok:true,json:async()=>({stocks:['CMIG4','CMIG3','CMIG4F'],indexes:[]})};
 };
 try{
  const res=mockResponse();
  await assetsHandler({method:'GET',query:{market:'b3',q:'CMIG'}},res);
  assert.equal(res.code,200);
  assert.deepEqual(res.payload.symbols.map(x=>x.symbol),['CMIG4','CMIG3','CMIG4F']);
  assert.equal(res.payload.partial,false);
 }finally{globalThis.fetch=prev;}
});
test('GET /api/assets falls back explicitly when provider is offline',async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async()=>{throw Error('offline');};
 try{
  const res=mockResponse();
  await assetsHandler({method:'GET',query:{market:'b3',q:'ITUB'}},res);
  assert.equal(res.code,200);
  assert.equal(res.payload.partial,true);
  assert.match(res.payload.warning,/falhou/);
 }finally{globalThis.fetch=old;}
});
test('GET /api/assets gives combinatorial forex currencies without inventing coverage',async()=>{
 const res=mockResponse();
 await assetsHandler({method:'GET',query:{market:'forex',q:'EUR'}},res);
 assert.equal(res.code,200);
 assert.equal(res.payload.partial,true);
 assert.equal(res.payload.arbitraryPairAllowed,true);
 assert(res.payload.currencies.length>30);
});
test('GET /api/candles resolves a real historical Yahoo FX response, volume unavailable',async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async url=>{
  assert.match(String(url),/EURUSD%3DX/);
  return {ok:true,json:async()=>fixture('forex')};
 };
 try{
  const res=mockResponse();
  await candleHandler({method:'GET',query:{
   market:'forex',symbol:'EURUSD',range:'2y'
  }},res);
  assert.equal(res.code,200);
  assert.equal(res.payload.symbol,'EURUSD');
  assert.equal(res.payload.bars.length,47);
  assert.equal(res.payload.volumeAvailable,false);
  assert.equal(res.payload.quoteIsLive,false);
 }finally{globalThis.fetch=old;}
});
test('GET /api/candles accepts B3 tickers and returns honest no-data errors',async()=>{
 const old=globalThis.fetch;
 globalThis.fetch=async()=>{throw Error('HTTP 429');};
 try{
  const res=mockResponse();
  await candleHandler({method:'GET',query:{
   market:'b3',symbol:'CMIG4',range:'1y'
  }},res);
  assert.equal(res.code,503);
  assert.match(res.payload.error,/não foi possível/i);
  assert(!('bars' in res.payload));
 }finally{globalThis.fetch=old;}
});
test('GET /api/candles rejects injection and unlisted timeframe',async()=>{
 for(const query of [
  {market:'forex',symbol:'EURUSD;evil'},
  {market:'b3',symbol:'../etc/passwd'},
  {market:'forex',symbol:'USDUSD'},
  {market:'b3',symbol:'PETR4',range:'-10 years'}
 ]){
  const res=mockResponse();
  await candleHandler({method:'GET',query},res);
  assert.equal(res.code,400);
 }
});
test('B3/Forex combobox and API-backed price source are present in actual dashboard',()=>{
 const html=readFileSync(new URL('../demo_output/dashboard.html',import.meta.url),'utf8');
 const script=readFileSync(new URL('../demo_output/dashboard.js',import.meta.url),'utf8');
 for(const id of ['assetMarket','assetSymbol','assetChoices','fxBase','fxQuote','assetRange','assetLoad','assetStatus'])
  assert(html.includes('id="'+id+'"'),id);
 assert.match(script,/initAssetPicker/);
 assert.match(script,/data\.symbol/);
 assert.match(script,/state\.predictions=null/);
});
