import {
 createTrendlineReader,inferTrendlineProbability,
 normalizeTrendParams,TRENDLINE_FEATURES
} from './trendline-core.mjs';

const $=id=>document.getElementById(id);
const NS='http://www.w3.org/2000/svg';
const fields=['trendLeft','trendRight','trendLookback','trendMaxPivots',
 'trendMinSpan','trendMaxAge','trendTouch','trendBreak','trendMaxViolations'];
const params=()=>normalizeTrendParams({
 left:+$('trendLeft').value,right:+$('trendRight').value,
 lookback:+$('trendLookback').value,maxPivots:+$('trendMaxPivots').value,
 minSpan:+$('trendMinSpan').value,maxAge:+$('trendMaxAge').value,
 touchATR:+$('trendTouch').value,breakoutATR:+$('trendBreak').value,
 maxViolations:+$('trendMaxViolations').value
});
let trained=null;
let modelName='Nenhum modelo treinado importado';
let update=null;
function el(tag,attrs={},value){
 const n=document.createElementNS(NS,tag);
 for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));
 if(value!==undefined)n.textContent=value;
 return n;
}
function human(v,digits=2){
 return Number(v).toLocaleString('pt-BR',{
  minimumFractionDigits:digits,maximumFractionDigits:digits
 });
}
function date(t){
 return new Date(t).toLocaleDateString('pt-BR',{timeZone:'UTC'});
}
function status(id,txt){const v=$(id);if(v)v.textContent=txt;}
export function initTrendlineUI({onChange}){
 update=onChange;
 for(const id of fields){
  const c=$(id);if(!c)throw Error('Trendline control missing: '+id);
  c.addEventListener(c.type==='range'?'input':'change',()=>{
   const o=$(id+'Out');if(o)o.textContent=c.value;
   try{normalizeTrendParams(params());update();}catch(e){status('trendlineStatus',e.message);}
  });
  const output=$(id+'Out');if(output)output.textContent=c.value;
 }
 $('showTrendlines').addEventListener('change',()=>update());
 // Auto-load the explicitly experimental PETR4 weights from a real CI run.
 // Other assets never reuse PETR4 probabilities as if they were universal.
 fetch('/trendline_petr4_model.json',{cache:'no-store'})
   .then(r=>{if(!r.ok)throw Error('Sem modelo padrão');return r.json();})
   .then(m=>{
     const test={features:Array(TRENDLINE_FEATURES.length).fill(0)};
     if(m.asset!=='PETR4'||!Number.isFinite(inferTrendlineProbability(test,m)))
       throw Error('Modelo padrão inválido');
     trained=m;modelName='PETR4 · pesquisa, AUC 0,541';
     if(update)update();
   }).catch(()=>{ /* Imported manual model remains optional */ });
 $('trendlineModelFile').addEventListener('change',async e=>{
  if(!e.target.files[0])return;
  try{
   const payload=JSON.parse(await e.target.files[0].text());
   if(payload.schema!=='TRENDLINE_LOGIT_V1'||
      payload.features.join('|')!==TRENDLINE_FEATURES.join('|'))
       throw Error('Modelo treinado incompatível com a versão do leitor');
   const blank={features:Array(TRENDLINE_FEATURES.length).fill(0)};
   const p=inferTrendlineProbability(blank,payload);
   if(p===null||!Number.isFinite(p))throw Error('Pesos inválidos');
   trained=payload;modelName=e.target.files[0].name;
   status('trendlineModelStatus','Modelo carregado: '+modelName+
     ' · treino '+payload.training_window+
     ' · teste '+payload.test_window);
   update();
  }catch(err){
   trained=null;
   status('trendlineModelStatus','Falha ao carregar: '+(err.message||err));
   update();
  }
 });
 $('trendlineExport').addEventListener('click',()=>{
  const data=JSON.stringify({schema:'TRENDLINE_READER_CONFIG_V1',
   exported_at:new Date().toISOString(),params:params(),
   model:trained?{source:trained.source_sha256,training:trained.training_window,
     target:trained.target}:null},null,2);
  const blob=new Blob([data],{type:'application/json'});
  const link=document.createElement('a');
  link.download='elliott_trendline_params.json';
  link.href=URL.createObjectURL(blob);link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),500);
 });
}
function annotateChart(svg,g,axis,line,end,start){
 if(!svg||!g)return;
 const from=Math.max(start,line.a.at),to=end-1;
 if(from>=to)return;
 const p1=lineValueAt(line,from),p2=lineValueAt(line,to);
 const x1=g.xp(axis[from]),x2=g.xp(axis[to]);
 const y1=g.yp(p1),y2=g.yp(p2);
 if(![x1,x2,y1,y2].every(Number.isFinite))return;
 const stroke=line.side==='support'?'#4edab4':'#f48f91';
 const n=el('line',{x1,y1,x2,y2,stroke,'stroke-width':'2.2',
 'stroke-dasharray':'7 4',opacity:'.95'});
 const title=el('title',{},(line.side==='support'?'Suporte':'Resistência')+
  ' · '+human(line.level,2)+' · '+line.touches+' toques'+
  ' · confirmada antes do candle de decisão');
 n.append(title);svg.append(n);
 // Visual anchor markers are rendered at their price and time if in viewport.
 for(const a of [line.a,line.b]){
  if(a.at>=start&&a.at<end){
   svg.append(el('circle',{cx:g.xp(axis[a.at]),cy:g.yp(a.price),r:'4',
    fill:stroke,stroke:'#071321','stroke-width':'1.5'}));
  }
 }
}
function lineValueAt(line,i){
 return Math.exp(line.logIntercept+line.slope*i);
}

function renderFocusedPriceAndLines(bars,reader,active,end){
 const svg=$('trendlineFocusChart');
 if(!svg)return 0;
 svg.replaceChildren();
 const W=960,H=320,left=62,right=90,top=25,bottom=48;
 const begin=Math.max(0,end-90),last=end-1;
 if(last-begin<10)return 0;
 const chosen=bars.slice(begin,end);
 const projections=[];
 // Each line starts at the confirmation of the second pivot; the
 // displayed extension never pretends it existed before confirmation.
 for(const line of active){
  const start=Math.max(begin,line.b.confirmed);
  if(start>=last)continue;
  projections.push({line,start,finish:last,
   first:lineValueAt(line,start),final:lineValueAt(line,last)});
 }
 const allPrices=chosen.flatMap(b=>[b.high,b.low]);
 for(const l of projections)allPrices.push(l.first,l.final);
 const low=Math.min(...allPrices),high=Math.max(...allPrices);
 const margin=Math.max(.01,(high-low)*.08),lo=low-margin,hi=high+margin;
 const X=k=>left+(k-begin)/(last-begin)*(W-left-right);
 const Y=p=>top+(hi-p)/(hi-lo)*(H-top-bottom);
 for(let t=0;t<=4;t++){
  const price=hi-(hi-lo)*t/4,y=Y(price);
  svg.append(el('line',{x1:left,x2:W-right,y1:y,y2:y,
   stroke:'#2e465d','stroke-width':1,opacity:.65}));
  svg.append(el('text',{x:left-8,y:y+4,fill:'#9db0c5',
    'text-anchor':'end','font-size':'15'},human(price,2)));
 }
 let d='';
 for(let k=begin;k<=last;k++){
  const x=X(k),y=Y(bars[k].close);
  d+=(k===begin?'M':'L')+x.toFixed(2)+' '+y.toFixed(2)+' ';
 }
 svg.append(el('path',{d,stroke:'#62c7ec',fill:'none',
  'stroke-width':2.25,'stroke-linecap':'round','stroke-linejoin':'round',
  'data-price-line':'true'}));
 let linesDrawn=0;
 for(const projected of projections){
  const {line,start,finish,first,final}=projected;
  const color=line.side==='support'?'#4af0b9':'#ff7e89';
  const node=el('line',{x1:X(start),y1:Y(first),x2:X(finish),y2:Y(final),
   stroke:color,'stroke-width':3.5,'stroke-linecap':'round',
   'stroke-dasharray':'11 5','data-trendline':line.side});
  node.append(el('title',{},
   (line.side==='support'?'Suporte':'Resistência')+
   ' · '+line.touches+' toques · preço projetado '+human(final,2)));
  svg.append(node);
  const label=el('text',{x:W-right+7,y:Y(final)+4,fill:color,
   'font-size':14,'font-weight':700},(line.side==='support'?'S':'R')+' '+human(final,2));
  svg.append(label);
  for(const pivot of [line.a,line.b]){
   if(pivot.at>=begin&&pivot.at<end){
    svg.append(el('circle',{cx:X(pivot.at),cy:Y(pivot.price),r:5,
      fill:color,stroke:'#07101e','stroke-width':2}));
   }
  }
  linesDrawn++;
 }
 svg.append(el('text',{x:left,y:H-14,fill:'#9db0c5',
  'font-size':14},date(bars[begin].t)));
 svg.append(el('text',{x:W-right,y:H-14,fill:'#9db0c5',
  'text-anchor':'end','font-size':14},date(bars[last].t)));
 const caption=linesDrawn?
  linesDrawn+' trendlines confirmadas e visíveis neste gráfico. '+
  'Verde = suporte; vermelho = resistência. Pivôs não são conhecidos antes da confirmação.':
  'Nenhuma trendline ativa e válida no último candle para esses filtros. '+
  'Amplie a janela ou ajuste a sensibilidade.';
 status('trendlineFocusCaption',caption);
 return linesDrawn;
}
function addElementRow(wrapper,label,value){
 const row=document.createElement('div');row.className='graph-measure';
 const s=document.createElement('span');s.textContent=label;
 const strong=document.createElement('strong');strong.textContent=value;
 row.append(s,strong);wrapper.append(row);
}
function tableRow(tbody,cells){
 const tr=document.createElement('tr');
 for(const text of cells){
  const td=document.createElement('td');td.textContent=String(text);
  tr.append(td);
 }
 tbody.append(tr);
}
export function renderTrendlineUI(ctx){
 const {bars,end,start,calendarAxis,clockAxis,calendarGeometry,
   informationGeometry,calendarChart,informationChart,synthetic,asset}=ctx;
 const root=$('trendlineResults'),body=$('trendlineEventRows');
 if(!root||!body||!bars||end<40)return;
 root.replaceChildren();body.replaceChildren();
 if(!$('showTrendlines').checked){
  status('trendlineStatus','Exibição desativada');return;
 }
 let reader;
 try{reader=createTrendlineReader(bars,params());}
 catch(err){status('trendlineStatus',err.message);return;}
 const current=reader.at(end-1);
 const linesDrawn=renderFocusedPriceAndLines(bars,reader,current.lines,end);
 const previous=reader.scan(Math.max(40,end-85),end);
 const events=previous.slice(-12).reverse();
 const seen=new Set();
 status('trendlineStatus',linesDrawn+' linhas visíveis · '+
   reader.pivots.filter(p=>p.confirmed<end).length+
   ' pivôs confirmados · '+previous.length+' eventos recentes');
 for(const line of current.lines){
   annotateChart(calendarChart,calendarGeometry,calendarAxis,line,end,start);
   annotateChart(informationChart,informationGeometry,clockAxis,line,end,start);
   const name=line.side==='support'?'Suporte':'Resistência';
   addElementRow(root,name+' · projetado',human(line.level,2));
   addElementRow(root,'Inclinação '+name,human(line.slope_pct_per_bar,3)+'%/barra');
   addElementRow(root,'Toques '+name,String(line.touches));
   addElementRow(root,'Estado '+name,
     line.event==='none'?'Ativa':
     line.event.startsWith('break')?'ROMPIMENTO':'TOQUE');
 }
 if(!current.lines.length)addElementRow(root,'Linhas válidas','Nenhuma neste candle');
 const locked=trained?.detector_params;
 const currentParams=reader.params;
 const required=['left','right','atrPeriod','lookback','maxPivots',
   'minSpan','maxAge','touchATR','breakoutATR','maxViolations',
   'horizon','targetATR','stopATR'];
 const sameParams=Boolean(locked&&required.every(k=>
   Number.isFinite(Number(locked[k]))&&
   Math.abs(Number(locked[k])-currentParams[k])<1e-10));
 const compatible=trained&&!synthetic&&
   String(asset).toUpperCase().startsWith('PETR4')&&
   trained.asset==='PETR4'&&trained.timeframe==='1d'&&sameParams;
 for(const e of events){
   if(seen.has(e.line_id+e.at))continue;
   seen.add(e.line_id+e.at);
   let prediction='—';
   if(compatible){
    try{prediction=human(100*inferTrendlineProbability(e,trained),1)+'%';}
    catch(err){status('trendlineModelStatus',err.message);}
   }
   tableRow(body,[date(e.timestamp),e.side==='support'?'Suporte':'Resistência',
     e.event.replaceAll('_',' '),human(e.level,2),e.touches,
     prediction]);
 }
 if(!events.length)tableRow(body,['Sem eventos na janela','—','—','—','—','—']);
 const mode=synthetic?'Demonstração sintética.':
  trained&&!compatible?'Pesos indisponíveis: ativo, timeframe ou parâmetros geométricos divergentes do treinamento.':
  compatible?'Probabilidade treinada de atingir o alvo antes do stop.':
  'Somente leitura geométrica: importe pesos treinados para probabilidade.';
 status('trendlineInterpretation',mode+
  ' Linhas confirmadas antes do fechamento analisado; operação apenas no próximo candle.');
 status('trendlineModelStatus',
  trained?'Modelo: '+modelName+' · '+(compatible?'inferência ativa':'não aplicado'):
  'Sem modelo ML: não atribuímos confiança artificial.');
}
