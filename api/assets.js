'use strict';
const {FX_CURRENCIES,COMMON_B3,COMMON_FOREX}=require('../lib/market-data.cjs');
let cached={at:0,query:'',values:null};

function send(res,status,payload){
 res.setHeader('Cache-Control','s-maxage=120, stale-while-revalidate=600');
 res.setHeader('Content-Type','application/json; charset=utf-8');
 return res.status(status).json(payload);
}
async function remote(url,signal,token=''){
 const headers={'Accept':'application/json','User-Agent':'Elliott-Lab/1.2 market-symbol-picker'};
 if(token)headers.Authorization='Bearer '+token;
 const r=await fetch(url,{headers,signal});
 if(!r.ok)throw Error('Falha na listagem da B3 ('+r.status+')');
 return r.json();
}
module.exports=async function handler(req,res){
 if(req.method!=='GET')return send(res,405,{error:'Método não permitido'});
 const market=String(req.query.market||'b3').toLowerCase();
 const q=String(req.query.q||'').trim().toUpperCase().slice(0,35);
 if(market==='forex'){
  return send(res,200,{market,source:'Códigos ISO; disponibilidade verificada ao carregar candles',
   currencies:FX_CURRENCIES,
   symbols:COMMON_FOREX.filter(x=>!q||x.includes(q)).map(symbol=>({symbol,label:symbol.slice(0,3)+'/'+symbol.slice(3)})),
   partial:true,arbitraryPairAllowed:true});
 }
 if(market!=='b3')return send(res,400,{error:'Mercado não reconhecido'});
 if(!/^[A-Z0-9 ]{0,35}$/.test(q))
  return send(res,400,{error:'Busca contém caracteres inválidos'});
 try{
  if(cached.query===q&&cached.values&&Date.now()-cached.at<120000)
   return send(res,200,cached.values);
  const query=new URLSearchParams({search:q});
  // Token-free brapi /api/available supports the active B3 universe
  // with server-side search; no fixed hardcoded universe cap.
  const data=await remote('https://brapi.dev/api/available?'+query,
    AbortSignal.timeout(8500));
  const stocks=Array.isArray(data.stocks)?data.stocks:[];
  const symbols=[...new Set(stocks.map(x=>typeof x==='string'?x:x.stock)
    .filter(x=>typeof x==='string'&&/^[A-Z]{4}[0-9]{1,2}[A-Z]?$/.test(x)))];
  const result={market:'b3',source:'brapi.dev /api/available (catálogo ativo)',
    symbols:symbols.map(symbol=>({symbol,label:symbol})),
    count:symbols.length,partial:false,arbitrarySymbolAllowed:true};
  cached={at:Date.now(),query:q,values:result};
  return send(res,200,result);
 }catch(err){
  const fallback=COMMON_B3.filter(x=>!q||x.includes(q))
    .map(symbol=>({symbol,label:symbol}));
  return send(res,200,{market:'b3',source:'Fallback local — catálogo completo indisponível',
    symbols:fallback,count:fallback.length,partial:true,arbitrarySymbolAllowed:true,
    warning:'A consulta ao catálogo completo da B3 falhou. Digite um ticker válido para tentar carregar.'});
 }
};
