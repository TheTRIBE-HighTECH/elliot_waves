/**
 * Elliott Lab | single-strategy presentation layer.
 * No strategy result is merged with any other unless explicitly selected.
 * Every KPI includes an accessible clickable ? with detailed methodology.
 */
import {STRATEGIES,backtestStrategy,backtestBuyHold,backtestSignals} from './strategy-backtest.mjs';
import {SCRIPT_TEMPLATES,compileElliottScript,elliottScriptSignals} from './elliott-script.mjs';
import {renderRiskTerrain} from './algo-visual.mjs';

const $=id=>document.getElementById(id);
const svgns='http://www.w3.org/2000/svg';
const C={blue:'#4983ff',green:'#19b894',red:'#e86579',
  grid:'#334154',muted:'#8092a9',white:'#e3edf9'};
let lastOutput=null;
const HELP=Object.freeze({
 analysis:'Tipo de análise: Estratégia & Backtest calcula resultados financeiros de um único algoritmo; Linhas de tendência desenha suportes, resistências e eventos no preço; Laboratório avançado inclui pesquisa de relógios informacionais, grafos e previsões. Apenas uma área aparece por vez. A estratégia selecionada não muda ao acessar outra análise.',
 return:'Retorno líquido (%) = 100 × (patrimônio final / capital inicial − 1). O patrimônio inclui preços históricos e custos hipotéticos por compra/venda. NÃO inclui dividendos, juros do dinheiro parado, impostos, spread variável ou financiamento.',
 profit:'Lucro ou prejuízo líquido nominal = patrimônio final − capital inicial, na moeda de cotação do ativo. É resultado simulado sobre cotações históricas e pode diferir de operações reais.',
 final:'Patrimônio final = saldo em caixa + posição valorizada no fechamento, após liquidar a última posição e descontar custo de saída. A simulação aplica 100% do caixa disponível a cada entrada, permitindo quantidades fracionárias.',
 drawdown:'Drawdown máximo é a maior queda percentual desde um pico anterior da curva de patrimônio até um vale subsequente. Fórmula em cada instante: 100 × (capital atual / maior capital anterior − 1). Exibimos a magnitude positiva da pior queda; o gráfico mostra quedas negativas. Não é o prejuízo final.',
 sharpe:'Índice de Sharpe anualizado = média dos retornos simples por sessão dividida pelo desvio-padrão amostral dos retornos por sessão, multiplicado pela raiz de 252. Supomos taxa livre de risco zero. Não calculamos Sharpe quando a volatilidade observada é zero. O valor não prevê resultados futuros.',
 profitFactor:'Profit Factor = soma dos lucros líquidos das operações vencedoras dividida pelo valor absoluto da soma das perdas das operações perdedoras. Considera apenas operações concluídas, após custos. Quando não existem perdas, o valor é indefinido (—), e não infinito.',
 winrate:'Taxa de acerto = quantidade de operações com lucro líquido estritamente positivo dividida pelo total de operações fechadas, multiplicada por 100. Taxa elevada não implica boa rentabilidade quando perdas são maiores que ganhos.',
 trades:'Número de operações completas (entrada e saída). Uma operação aberta no fim do histórico é liquidada na última cotação para contabilizar o patrimônio final. Ordens de entrada são executadas no pregão seguinte ao sinal.',
 exposure:'Exposição = percentagem de sessões simuladas em que a estratégia manteve posição comprada. Quando está em caixa, este simulador atribui retorno zero ao capital disponível (sem CDI ou juros). Não há alavancagem nem venda descoberta.',
 annualized:'Retorno anualizado geométrico = 100 × ((capital final / inicial) elevado a 252 / número de sessões − 1). É uma extrapolação matemática do histórico, não uma projeção do lucro do próximo ano.',
 costs:'Custos são configurados em pontos-base por lado. 1 bps = 0,01%; 13 bps = 0,13% por compra e por venda. Somamos taxa + slippage informado e descontamos ambos da execução. Não modelamos ordem no book, taxa de financiamento, tributos nem spread variável da corretora.',
 sessions:'Sessões avaliadas começam após o período de aquecimento necessário ao indicador escolhido e terminam na última cotação disponível. Estratégias com aquecimentos diferentes têm janelas diferentes: não compare retornos sem considerar essas datas.',
 capital:'Capital inicial da simulação na moeda em que o ativo é cotado. Para ações B3 é BRL; Forex corresponde à moeda cotada do par e representa um investimento teórico sem conversão cambial, swaps ou margem.',
 source:'Candles OHLCV diários da fonte selecionada, sujeitos a atrasos e revisões. Usamos OHLC bruto (não ajustado por proventos). Sinais são calculados somente após o fechamento e executados na abertura da sessão seguinte. Não é uma execução da MetaTrader ou da B3.',
});
function el(tag,attrs={},text){
 const n=document.createElement(tag);
 for(const [k,v] of Object.entries(attrs)){
  if(k==='class')n.className=v;
  else n.setAttribute(k,String(v));
 }
 if(text!==undefined)n.textContent=String(text);
 return n;
}
function svg(tag,attrs={},text){
 const n=document.createElementNS(svgns,tag);
 for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));
 if(text!==undefined)n.textContent=String(text);
 return n;
}
function numeric(v,digits=2){
 return Number(v).toLocaleString('pt-BR',{
  minimumFractionDigits:digits,maximumFractionDigits:digits});
}
function pct(v){
 return Number.isFinite(v)?(v>=0?'+':'')+numeric(v,2)+'%':'—';
}
function fmtDate(t){
 return new Date(t).toLocaleDateString('pt-BR',{timeZone:'UTC'});
}
function quoteCurrency(ctx){
 if(ctx.market==='forex'&&/^[A-Z]{6}$/.test(ctx.asset))
  return ctx.asset.slice(3);
 return ctx.currency||'BRL';
}
function currency(v,unit){
 return Number.isFinite(v)?
  new Intl.NumberFormat('pt-BR',{style:'currency',currency:unit,
     maximumFractionDigits:2}).format(v):'—';
}
function clearSVG(node,placeholder=''){
 node.replaceChildren();
 if(placeholder)node.append(svg('text',{x:'50%',y:'47%','text-anchor':'middle',
  fill:C.muted,'font-size':'20'},placeholder));
}
function helpButton(key,label){
 return el('button',{type:'button',class:'kpi-help','data-help':key,
  'aria-label':'Explicar '+label,'aria-expanded':'false'},'?');
}
function card(label,value,sub,key,tone=''){
 const node=el('article',{class:'kpi-card '+(tone||'')});
 const head=el('div',{class:'kpi-title'});
 head.append(el('span',{},label),helpButton(key,label));
 node.append(head,el('strong',{class:'kpi-number'},value),
   el('small',{class:'kpi-context'},sub));
 return node;
}
function parseParams(){
 const capital=Number($('strategyCapital').value),
   feeBps=Number($('strategyFee').value),
   slippageBps=Number($('strategySlippage').value);
 if(![capital,feeBps,slippageBps].every(Number.isFinite)||
    capital<=0||feeBps<0||slippageBps<0)
  throw Error('Capital e custos devem ser números válidos e não negativos.');
 return {capital,feeBps,slippageBps};
}
function timeSeriesChart(id,series,{height=340,negative=false,compare=null}={}){
 const node=$(id);
 clearSVG(node);
 if(!series?.length)return;
 const W=1060,H=height,L=72,R=18,T=24,B=43,
   bounds=compare?[...series,...compare]:series;
 const values=bounds.map(x=>x.value);
 let min=Math.min(...values),max=Math.max(...values);
 const delta=Math.max(.01,(max-min)*.09);
 min-=delta;max+=delta;
 if(negative)max=Math.max(max,0);
 const xFor=index=>L+index/Math.max(1,series.length-1)*(W-L-R);
 const yFor=v=>T+(max-v)/(max-min)*(H-T-B);
 const indexFor=series.length;
 for(let j=0;j<5;j++){
  const v=max-(max-min)*j/4,y=yFor(v);
  node.append(svg('line',{x1:L,x2:W-R,y1:y,y2:y,
    stroke:C.grid,'stroke-width':'1',opacity:'.55'}));
  node.append(svg('text',{x:L-10,y:y+5,'text-anchor':'end',
    fill:C.muted,'font-size':'13'},negative?numeric(v,1)+'%':numeric(v,0)));
 }
 const line=(vals,color,opts={})=>{
  const path=vals.map((p,i)=>(i?'L':'M')+xFor(i).toFixed(2)+
   ' '+yFor(p.value).toFixed(2)).join(' ');
  node.append(svg('path',{d:path,fill:'none',stroke:color,
   'stroke-width':opts.width||3,
   'stroke-linecap':'round','stroke-linejoin':'round',
   ...opts}));
 };
 if(compare)line(compare,C.muted,{'stroke-dasharray':'9 6',opacity:'.8',width:2});
 if(negative){
  const zero=yFor(0);
  const path='M '+xFor(0)+' '+zero+' '+
    series.map((p,i)=>'L '+xFor(i).toFixed(2)+' '+yFor(p.value).toFixed(2)).join(' ')+
    ' L '+xFor(series.length-1)+' '+zero+' Z';
  node.append(svg('path',{d:path,fill:C.red,'fill-opacity':'.15',stroke:'none'}));
 }
 line(series,negative?C.red:C.blue);
 node.append(svg('text',{x:L,y:H-12,fill:C.muted,
   'font-size':'14'},fmtDate(series[0].t)));
 node.append(svg('text',{x:W-R,y:H-12,'text-anchor':'end',
   fill:C.muted,'font-size':'14'},fmtDate(series.at(-1).t)));
}
function fillTrades(trades,unit){
 const body=$('strategyTradeRows');body.replaceChildren();
 if(!trades.length){
  const tr=el('tr');tr.append(el('td',{colspan:'4'},'Sem operações concluídas neste período.'));
  body.append(tr);return;
 }
 for(const row of trades.slice(-12).reverse()){
  const tr=el('tr');
  tr.append(
   el('td',{},fmtDate(row.entry)),
   el('td',{},fmtDate(row.exit)),
   el('td',{class:row.pnl>=0?'is-up':'is-down'},pct(row.pnlPct)),
   el('td',{class:row.pnl>=0?'is-up':'is-down'},currency(row.pnl,unit))
  );
  tr.title=row.reason;body.append(tr);
 }
}
function populateKpis(result,unit){
 const root=$('strategyKpis');root.replaceChildren();
 const metrics=[
  ['Retorno líquido',pct(result.returnPct),
    result.sessions+' sessões avaliadas','return',result.returnPct>=0?'positive-kpi':'negative-kpi'],
  ['Lucro / prejuízo',currency(result.netProfit,unit),
    'Após taxas e slippage simulados','profit',result.netProfit>=0?'positive-kpi':'negative-kpi'],
  ['Patrimônio final',currency(result.finalEquity,unit),
    'Capital inicial '+currency(result.capital,unit),'final'],
  ['Drawdown máximo',numeric(result.maxDrawdownPct)+'%',
    'Maior queda desde um pico','drawdown','negative-kpi'],
  ['Sharpe anualizado',result.sharpe===null?'—':numeric(result.sharpe,2),
    '252 sessões; juros livres de risco = 0','sharpe'],
  ['Profit Factor',result.profitFactor===null?'—':numeric(result.profitFactor,2),
    'Ganhos líquidos / perdas líquidas','profitFactor'],
  ['Acertos',result.winRate===null?'—':numeric(result.winRate,1)+'%',
    result.tradeCount+' operações completas','winrate'],
  ['Exposição',numeric(result.exposurePct,1)+'%',
    'Tempo comprado; caixa sem remuneração','exposure'],
  ['Operações',String(result.tradeCount),
    'Entradas e saídas, última posição liquidada','trades'],
  ['Retorno anualizado',result.annualizedPct===null?'—':pct(result.annualizedPct),
    'Extrapolação geométrica, não previsão','annualized'],
 ];
 for(const item of metrics)root.append(card(...item));
}
function compareSection(mode,bars,result,opts,unit){
 const sec=$('strategyComparisonSection');
 const root=$('strategyComparisonContent');root.replaceChildren();
 const legend=$('strategyLegend');legend.replaceChildren();
 legend.append(el('span',{class:'legend-primary'},result.name));
 if(mode==='none'){sec.hidden=true;return null;}
 sec.hidden=false;
 const startIndex=bars.length-result.sessions;
 const benchmark=backtestBuyHold(bars,{...opts,startIndex});
 if(mode==='buyhold'){
  const p=el('p',{class:'strategy-comparison-note'},
    'Buy & Hold no mesmo intervalo: '+pct(benchmark.returnPct)+
    ' · drawdown máximo '+numeric(benchmark.maxDrawdownPct,2)+'%'+
    ' · patrimônio final '+currency(benchmark.finalEquity,unit)+'.');
  root.append(p);
  legend.append(el('span',{class:'legend-benchmark'},'Buy & Hold (comparação ativada)'));
  return benchmark;
 }
 const table=el('table',{class:'strategy-compare-table'});
 const head=el('thead'),hr=el('tr');
 for(const label of ['Estratégia independente','Retorno','DD máx.','Sharpe','Operações'])
  hr.append(el('th',{},label));
 head.append(hr);table.append(head);
 const body=el('tbody');
 for(const s of STRATEGIES){
  try{
   const each=backtestStrategy(bars,s.key,opts);
   const tr=el('tr',{class:s.key===result.strategy?'selected-strategy':''});
   for(const txt of [s.name,pct(each.returnPct),
    numeric(each.maxDrawdownPct,2)+'%',
    each.sharpe===null?'—':numeric(each.sharpe,2),
    each.tradeCount]){
    tr.append(el('td',{},txt));
   }
   body.append(tr);
  }catch(err){
   const tr=el('tr');tr.append(el('td',{},s.name),
    el('td',{colspan:'4'},'Histórico insuficiente para esse indicador.'));
   body.append(tr);
  }
 }
 if(result.strategy==='custom'){
  const tr=el('tr',{class:'selected-strategy'});
  for(const v of [result.name,pct(result.returnPct),
    numeric(result.maxDrawdownPct)+'%',
    result.sharpe===null?'—':numeric(result.sharpe),
    result.tradeCount])tr.append(el('td',{},v));
  body.append(tr);
 }
 table.append(body);root.append(table);
 root.append(el('p',{class:'strategy-comparison-note'},
  'Comparação solicitada. Indicadores diferentes têm períodos de aquecimento diferentes; resultados brutos não são ajustados por dividendos ou risco.'));
 return null; // Never mix eight strategy lines on the equity chart.
}
export function initStrategyPanel({getContext}){
 const selected=$('strategyChoice');
 const choices=[...STRATEGIES.map(x=>x.key),'custom'];
 const code=$('algoCode'),status=$('algoStatus');
 const template=key=>SCRIPT_TEMPLATES.find(item=>item.key===key);
 const showTemplate=(key)=>{
  const t=template(key);
  if(!t)return;
  $('algoTemplate').value=key;
  code.value=t.code;
  status.textContent='Código de '+t.name+' carregado · edite e execute como algoritmo independente.';
  status.dataset.state='ok';
 };
 showTemplate('macd');
 $('algoLoadTemplate').addEventListener('click',()=>{
  showTemplate($('algoTemplate').value);
  selected.value='custom';
  description();
 });
 code.addEventListener('input',()=>{
  selected.value='custom';
  status.textContent='Código alterado. Valide ou execute o backtest para avaliar as mudanças.';
  status.dataset.state='draft';
  description();
 });
 $('algoValidate').addEventListener('click',()=>{
  try{
   const parsed=compileElliottScript(code.value);
   status.textContent='✓ Sintaxe aprovada: '+parsed.name+
     ' · warmup '+parsed.warmup+' D1. Validação financeira exige candles reais.';
   status.dataset.state='ok';
  }catch(err){status.textContent=err.message;status.dataset.state='error';}
 });
 $('algoRun').addEventListener('click',()=>{
  selected.value='custom';description();
  renderStrategyPanel(getContext());
 });
 $('algoDownload').addEventListener('click',()=>{
  const src=code.value;
  try{compileElliottScript(src);}catch(err){
   status.textContent=err.message;status.dataset.state='error';return;
  }
  const blob=new Blob([src+'\n'],{type:'text/plain;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='elliott_strategy.els';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
 });
 $('algoPerspective').addEventListener('input',event=>{
  renderRiskTerrain(lastOutput?.result||null,event.target.value);
 });
 selected.addEventListener('change',()=>{
  if(selected.value!=='custom')showTemplate(selected.value);
 });
 if(!choices.includes(selected.value))selected.value='macd';
 function description(){
  const s=STRATEGIES.find(x=>x.key===selected.value);
  $('strategyDescription').textContent=selected.value==='custom'?
   'ElliottScript: algoritmo editável, validado e executado com o mesmo motor financeiro.':
   s?.about??'Estratégia não encontrada.';
 }
 for(const id of ['strategyChoice','strategyCapital','strategyFee',
                   'strategySlippage','strategyCompare']){
  $(id).addEventListener('change',()=>{description();renderStrategyPanel(getContext());});
 }
 $('strategyRun').addEventListener('click',()=>renderStrategyPanel(getContext()));
 $('strategyExport').addEventListener('click',()=>{
  if(!lastOutput)return;
  const {asset,result}=lastOutput;
  const csv=['date,equity,drawdown_pct'];
  for(let i=0;i<result.equity.length;i++){
   csv.push(new Date(result.equity[i].t).toISOString().slice(0,10)+','+
     result.equity[i].value.toFixed(8)+','+
     result.drawdown[i].value.toFixed(8));
  }
  const blob=new Blob([csv.join('\n')+'\n'],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=asset+'_'+result.strategy+'_curva_e_drawdown.csv';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
 });
 description();
 // Global, keyboard-accessible info. Only one explanation at a time.
 document.addEventListener('click',event=>{
  const btn=event.target.closest?.('.kpi-help[data-help]');
  const dialog=$('helpDialog');
  if(btn){
   const help=HELP[btn.dataset.help]||'Explicação não disponível.';
   const open=dialog.hidden||dialog.dataset.key!==btn.dataset.help;
   for(const b of document.querySelectorAll('.kpi-help[aria-expanded="true"]'))
    b.setAttribute('aria-expanded','false');
   dialog.dataset.key=btn.dataset.help;
   dialog.replaceChildren(
    el('div',{class:'help-dialog-heading'},'Entenda esta métrica'),
    el('p',{},help)
   );
   dialog.hidden=!open;
   if(open)btn.setAttribute('aria-expanded','true');
   return;
  }
  if(!dialog.hidden&&!event.target.closest?.('#helpDialog')){
   dialog.hidden=true;
   document.querySelectorAll('.kpi-help[aria-expanded="true"]')
    .forEach(b=>b.setAttribute('aria-expanded','false'));
  }
 });
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){
   $('helpDialog').hidden=true;
   document.querySelectorAll('.kpi-help[aria-expanded="true"]')
    .forEach(b=>b.setAttribute('aria-expanded','false'));
  }
 });
 return {render:()=>renderStrategyPanel(getContext())};
}
export function renderStrategyPanel(ctx){
 if(!$('strategyKpis'))return;
 const {bars,asset,synthetic}=ctx;
 const root=$('strategyKpis');
 if(synthetic||!bars?.length){
  lastOutput=null;
  $('strategyExport').disabled=true;
  renderRiskTerrain(null,$('algoPerspective').value);
  root.replaceChildren();
  root.append(el('p',{class:'strategy-empty'},
   'Aguardando candles reais do ativo. Selecione e carregue um símbolo B3 ou Forex para calcular resultados financeiros.'));
  clearSVG($('strategyEquityChart'),'Aguardando histórico real');
  clearSVG($('strategyDrawdownChart'));
  $('strategyTradeRows').replaceChildren();
  $('strategyComparisonSection').hidden=true;
  $('strategyPeriodBadge').textContent='SEM BACKTEST';
  return;
 }
 const opts=parseParams(),key=$('strategyChoice').value,unit=quoteCurrency(ctx);
 try{
  const r=key==='custom'?
   backtestSignals(bars,elliottScriptSignals(bars,$('algoCode').value),opts):
   backtestStrategy(bars,key,opts);
  lastOutput={asset,result:r};
  if(key==='custom'){
   $('algoStatus').textContent='✓ '+r.name+' · '+r.sessions+
    ' sessões · '+r.tradeCount+' operações · custos aplicados.';
   $('algoStatus').dataset.state='ok';
  }
  renderRiskTerrain(r,$('algoPerspective').value);
  $('strategyExport').disabled=false;
  $('strategyHeading').textContent=r.name+' · '+asset;
  $('strategySubtitle').textContent=r.description;
  $('strategyPeriodBadge').textContent=fmtDate(r.dateFrom)+' — '+fmtDate(r.dateTo);
  $('strategyCurrencyBadge').textContent=unit+' · '+r.sessions+' sessões';
  $('strategyWarning').textContent=
    'Histórico diário bruto · '+asset+' · '+r.sessions+' sessões. '+
    'Sinais fechados, execução na abertura seguinte. '+
    'Custos de '+numeric(r.feeBps+r.slippageBps,0)+' bps por lado. '+
    'Sem dividendos, swaps, CDI, impostos ou conversão de moedas. '+
    (ctx.source||'');
  populateKpis(r,unit);
  const mode=$('strategyCompare').value;
  const reference=compareSection(mode,bars,r,opts,unit);
  timeSeriesChart('strategyEquityChart',r.equity,{
    height:340,compare:reference?.equity||null});
  timeSeriesChart('strategyDrawdownChart',r.drawdown,{
    height:190,negative:true});
  fillTrades(r.closedTrades,unit);
  $('strategyChartCaption').textContent=mode==='buyhold'?
    'Estratégia selecionada e Buy & Hold, somente por solicitação.':
    'Somente a curva da estratégia selecionada; sem misturar modelos.';
  $('strategyMethod').textContent=
    'Método: posição comprada ou em caixa, até 100% do capital disponível, quantidade fracionária simulada. '+
    'Sinal no fechamento de D1 e ordem na abertura seguinte; taxa + slippage descontados em cada lado. '+
    'Uma posição ainda aberta é encerrada na última cotação. Sem proventos, spread variável, custos de câmbio, juros, impostos ou lote mínimo. '+
    'Este painel não usa o backtest retrospectivo de PETR4 de 2025–2026 nem os pesos neurais de outros ativos. '+
    'Estratégias ElliottScript são interpretadas sem executar JS arbitrário. Alterar uma estratégia executa um backtest independente. Não é recomendação de investimento.';
 }catch(err){
  lastOutput=null;$('strategyExport').disabled=true;
  renderRiskTerrain(null,$('algoPerspective').value);
  if(key==='custom'){
   $('algoStatus').textContent=err.message;
   $('algoStatus').dataset.state='error';
  }
  root.replaceChildren(el('p',{class:'strategy-empty'},err.message));
  $('strategyPeriodBadge').textContent='SEM RESULTADO';
  clearSVG($('strategyEquityChart'),'Não foi possível executar este backtest');
  clearSVG($('strategyDrawdownChart'));
  $('strategyTradeRows').replaceChildren();
  $('strategyComparisonSection').hidden=true;
 }
}
