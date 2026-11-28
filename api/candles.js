'use strict';
const {normalizeSymbol,normalizeRange,parseYahooChart,parseBrapiChart,
 parseTwelveData,invertForexOHLC}
 =require('../lib/market-data.cjs');

const FREE_BRAPI=new Set(['PETR4','VALE3','ITUB4','MGLU3']);
function send(res,code,payload){
 res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('Cache-Control',code===200
  ?'s-maxage=900, stale-while-revalidate=1800':'no-store');
 return res.status(code).json(payload);
}
async function fetchJSON(url,headers){
 const response=await fetch(url,{headers,signal:AbortSignal.timeout(11000)});
 if(!response.ok)throw Error('Origem respondeu HTTP '+response.status);
 return response.json();
}
async function yahoo(info,range){
 const u='https://query1.finance.yahoo.com/v8/finance/chart/'+
   encodeURIComponent(info.providerSymbol)+'?'+new URLSearchParams({
   range,interval:'1d',events:'history',includeAdjustedClose:'false'});
 const data=await fetchJSON(u,{'Accept':'application/json',
   'User-Agent':'Mozilla/5.0 (compatible; ElliottLab/1.0)'});
 return parseYahooChart(data,info.market,info.symbol);
}
async function brapi(info,range){
 const token=process.env.BRAPI_TOKEN||'';
 if(!token&&!FREE_BRAPI.has(info.symbol))
  throw Error('Histórico alternativo brapi exige BRAPI_TOKEN');
 const header={'Accept':'application/json'};
 if(token)header.Authorization='Bearer '+token;
 const u='https://brapi.dev/api/quote/'+encodeURIComponent(info.symbol)+'?'+
   new URLSearchParams({range,interval:'1d'});
 const data=await fetchJSON(u,header);
 return parseBrapiChart(data,info.symbol);
}

async function yahooInverse(info,range){
 const reversed={...info,symbol:info.quote+info.base,
   providerSymbol:info.quote+info.base+'=X'};
 return invertForexOHLC(await yahoo(reversed,range),info);
}
async function twelveForex(info,range){
 if(!process.env.TWELVE_DATA_API_KEY)
  throw Error('Fonte Twelve Data exige TWELVE_DATA_API_KEY no Vercel');
 const outputsize={
  '3mo':120,'6mo':220,'1y':420,'2y':830,'5y':1950,'max':5000
 }[range];
 const u='https://api.twelvedata.com/time_series?'+new URLSearchParams({
   symbol:info.base+'/'+info.quote,interval:'1day',outputsize:String(outputsize),
   apikey:process.env.TWELVE_DATA_API_KEY,order:'ASC',
   format:'JSON',timezone:'UTC'
 });
 const payload=await fetchJSON(u,{'Accept':'application/json'});
 return parseTwelveData(payload,info.symbol);
}
module.exports=async function handler(req,res){
 if(req.method!=='GET')return send(res,405,{error:'Método não permitido'});
 let info,range;
 try{
  info=normalizeSymbol(String(req.query.market||'b3').toLowerCase(),req.query.symbol);
  range=normalizeRange(String(req.query.range||'2y'));
 }catch(e){return send(res,400,{error:e.message});}
 const attempts=[];
 // Brapi with token first for B3, then public Yahoo. Without a token,
 // use Yahoo first and free brapi fallback for the four whitelisted codes.
 const sources=info.market==='forex'?[
   ['Yahoo FX',()=>yahoo(info,range)],
   ['Yahoo FX inverso',()=>yahooInverse(info,range)],
   ['Twelve Data FX (se configurado)',()=>twelveForex(info,range)]
 ]:
    process.env.BRAPI_TOKEN?[
     ['brapi B3',()=>brapi(info,range)],
     ['Yahoo B3',()=>yahoo(info,range)]
    ]:[
     ['Yahoo B3',()=>yahoo(info,range)],
     ['brapi B3',()=>brapi(info,range)]
    ];
 for(const [name,fn] of sources){
  try{
   const result=await fn();
   return send(res,200,{...result,range,
    quoteIsLive:false,
    fetchedAt:new Date().toISOString(),
    warning:!result.volumeAvailable?
     'Sem volume negociado fornecido. O relógio por volume não é aplicável.':
     'Histórico de terceiro, sujeito a atraso, revisões e eventos societários.'});
  }catch(err){attempts.push({source:name,description:String(err.message||err).slice(0,110)});}
 }
 return send(res,503,{
  error:'Não foi possível obter histórico verificável de '+info.symbol+
    '. O par/código pode não estar coberto pela fonte de dados ou a fonte pode estar limitada.',
  market:info.market,symbol:info.symbol,attempts,
  hint:info.market==='b3'?
   'Para ampliar cobertura da B3, configure BRAPI_TOKEN no projeto Vercel, ou importe CSV OHLCV.':
   'Para ampliar a cobertura Forex, configure TWELVE_DATA_API_KEY no Vercel; alternativamente importe candles OHLCV da sua corretora.'
 });
};
