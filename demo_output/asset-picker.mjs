/** Browser-only symbol combobox. Never invent candles for unsupported assets.
 * The B3 catalogue comes from brapi.dev via a Vercel function. Forex uses
 * independently selectable base/quote currencies, plus free-form ISO pairs.
 */
const $=id=>document.getElementById(id);
const FOREX_CODES=['USD','EUR','GBP','JPY','CHF','CAD','AUD','NZD','BRL',
 'MXN','ZAR','TRY','SEK','NOK','DKK','PLN','CZK','HUF','RON','ILS',
 'RUB','CNY','CNH','HKD','SGD','INR','KRW','TWD','THB','MYR',
 'IDR','PHP','AED','SAR','QAR','KWD','EGP','CLP','COP','PEN','ARS','UYU'];
const PRESETS_B3=['PETR4','VALE3','ITUB4','BBDC4','BBAS3','ABEV3',
 'WEGE3','B3SA3','PRIO3','RENT3','SUZB3','ELET3','GGBR4','BOVA11',
 'IVVB11','HGLG11','KNRI11'];
const PRESETS_FX=['EURUSD','GBPUSD','USDJPY','USDCHF','USDCAD',
 'AUDUSD','NZDUSD','EURGBP','EURJPY','GBPJPY','AUDJPY','USDBRL',
 'EURBRL','USDZAR','USDMXN','USDTRY','USDCNH','USDSGD'];
let inflight=0,searchTimer=null,searchAbort=null,loadAbort=null;
const validB3=s=>/^[A-Z]{4}[0-9]{1,2}[A-Z]?$/.test(s);
const validFX=s=>/^[A-Z]{6}$/.test(s)&&s.slice(0,3)!==s.slice(3);

function setStatus(text,state=''){const e=$('assetStatus');
 e.textContent=text;e.dataset.state=state;}
function renderOptions(entries){
 const list=$('assetChoices');list.replaceChildren();
 for(const {symbol,label} of entries.slice(0,150)){
  const opt=document.createElement('option');
  opt.value=symbol;opt.label=label||symbol;list.append(opt);
 }
}
function code(market){
 return String($('assetSymbol').value).toUpperCase().replace(/[\s/.-]+/g,'');
}
function applyMarket(){
 const fx=$('assetMarket').value==='forex';
 $('forexPairRow').hidden=!fx;
 $('assetSymbol').placeholder=fx?'EURUSD, GBPJPY, USDBRL...':'PETR4, VALE3, BOVA11...';
 $('assetSymbol').value=fx?'EURUSD':'PETR4';
 if(fx)renderOptions(PRESETS_FX.map(symbol=>({symbol})));
 else renderOptions(PRESETS_B3.map(symbol=>({symbol})));
 updateSearch();
}
async function updateSearch(){
 const market=$('assetMarket').value,q=code(market);
 if(market==='forex'){
  renderOptions(PRESETS_FX.filter(x=>!q||x.includes(q)).map(symbol=>({symbol})));
  setStatus('Forex: escolha as moedas ou digite seis letras. A disponibilidade é verificada ao carregar.');
  return;
 }
 if(q.length<2){
  renderOptions(PRESETS_B3.map(symbol=>({symbol})));
  setStatus('B3: digite pelo menos duas letras para pesquisar o catálogo.');
  return;
 }
 if(searchAbort)searchAbort.abort();
 const controller=new AbortController();searchAbort=controller;
 try{
  const r=await fetch('/api/assets?market=b3&q='+encodeURIComponent(q),
   {signal:controller.signal,cache:'no-store'});
  if(!r.ok)throw Error('Listagem da B3 indisponível');
  const payload=await r.json();
  if(searchAbort!==controller)return;
  renderOptions(payload.symbols||[]);
  setStatus((payload.partial?'Catálogo parcial. ':'')+
    (payload.count??payload.symbols?.length??0)+' símbolos encontrados; '+
    'seu ticker pode ser digitado mesmo sem sugestão.',payload.partial?'warning':'');
 }catch(err){
  if(err.name==='AbortError')return;
  renderOptions(PRESETS_B3.filter(s=>s.includes(q)).map(symbol=>({symbol})));
  setStatus('Não foi possível consultar o catálogo. Digite um ticker B3 válido para carregar.','warning');
 }
}
function scheduleSearch(){
 if(searchTimer)clearTimeout(searchTimer);
 searchTimer=setTimeout(updateSearch,280);
}
function setCurrent(market,symbol){
 if(!['b3','forex'].includes(market))return;
 $('assetMarket').value=market;
 $('forexPairRow').hidden=market!=='forex';
 $('assetSymbol').value=symbol;
 if(market==='forex'&&validFX(symbol)){
  $('fxBase').value=symbol.slice(0,3);
  $('fxQuote').value=symbol.slice(3);
 }
}
export function initAssetPicker({onLoaded,onError}){
 for(const [id,defaultCode] of [['fxBase','EUR'],['fxQuote','USD']]){
  const s=$(id);s.replaceChildren();
  for(const iso of FOREX_CODES){
   const o=document.createElement('option');o.value=iso;o.textContent=iso;
   s.append(o);
  }
  s.value=defaultCode;
 }
 $('assetMarket').addEventListener('change',applyMarket);
 $('assetSymbol').addEventListener('input',scheduleSearch);
 for(const id of ['fxBase','fxQuote']){
  $(id).addEventListener('change',()=>{
   $('assetSymbol').value=$('fxBase').value+$('fxQuote').value;
   updateSearch();
  });
 }
 $('assetLoad').addEventListener('click',async()=>{
  const market=$('assetMarket').value,symbol=code(market);
  if(market==='b3'?!validB3(symbol):!validFX(symbol)){
   setStatus(market==='b3'?'Ticker B3 inválido. Exemplo: PETR4 ou BOVA11.':
     'Par inválido. Digite seis letras: EURUSD, USDBRL etc.','error');
   return;
  }
  if(loadAbort)loadAbort.abort();
  const controller=new AbortController();loadAbort=controller;
  const seq=++inflight;
  setStatus('Consultando histórico de '+symbol+'…','loading');
  $('assetLoad').disabled=true;
  try{
   const url='/api/candles?'+new URLSearchParams({
     market,symbol,range:$('assetRange').value});
   const r=await fetch(url,{signal:controller.signal,cache:'no-store'});
   const data=await r.json();
   if(!r.ok)throw Error(data.error||'Falha ao buscar histórico');
   if(!Array.isArray(data.bars)||data.bars.length<35)
     throw Error('O provedor não forneceu candles suficientes');
   if(seq!==inflight)return;
   onLoaded(data);
   setStatus(symbol+' · '+data.bars.length+' candles · '+data.provider+
     ' · última sessão '+data.lastSession+
     (data.volumeAvailable?'':' · sem volume Forex'),'success');
   const next=new URL(window.location.href);
   next.searchParams.set('market',market);
   next.searchParams.set('asset',symbol);
   window.history.replaceState(null,'',next.pathname+next.search+next.hash);
  }catch(err){
   if(err.name==='AbortError')return;
   setStatus('Erro em '+symbol+': '+err.message,'error');
   if(onError)onError(err);
  }finally{
   if(seq===inflight)$('assetLoad').disabled=false;
  }
 });
 const qs=new URLSearchParams(window.location.search);
 const market=qs.get('market')==='forex'?'forex':'b3';
 const initial=String(qs.get('asset')||'').toUpperCase();
 if(market==='forex'){
  $('assetMarket').value='forex';
  applyMarket();
  setCurrent('forex',validFX(initial)?initial:'EURUSD');
 }else{
  $('assetMarket').value='b3';
  applyMarket();
  setCurrent('b3',validB3(initial)?initial:'PETR4');
 }
 return {setCurrent};
}
