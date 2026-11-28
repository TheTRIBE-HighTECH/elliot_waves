/**
 * Isometric 3D risk-terrain projection on Canvas2D.
 * It depicts the actual simulated equity and drawdown; no synthetic
 * results are drawn before a valid historical backtest has run.
 */
export function renderRiskTerrain(result,rotation=50){
 const canvas=document.getElementById('algoRiskTerrain');
 const label=document.getElementById('algoTerrainLabel');
 if(!canvas)return;
 const g=canvas.getContext('2d');
 if(!g)return;
 const W=canvas.width,H=canvas.height;
 g.clearRect(0,0,W,H);
 const gradient=g.createLinearGradient(0,0,W,H);
 gradient.addColorStop(0,'#0d1027');
 gradient.addColorStop(.55,'#0a0b21');
 gradient.addColorStop(1,'#160c2f');
 g.fillStyle=gradient;g.fillRect(0,0,W,H);
 // An actual rotation of a 3D coordinate system, projected onto the display.
 const yaw=-.44+Number(rotation)/100*.95;
 const project=(x,y,z)=>{
  const X=x*Math.cos(yaw)-z*Math.sin(yaw);
  const Z=x*Math.sin(yaw)+z*Math.cos(yaw);
  return [W*.52+X*39,H*.60+Z*21-y*49];
 };
 const path=(points,color,width=1,alpha=1)=>{
  if(!points.length)return;
  g.beginPath();g.moveTo(...project(...points[0]));
  for(const p of points.slice(1))g.lineTo(...project(...p));
  g.strokeStyle=color;g.globalAlpha=alpha;g.lineWidth=width;g.stroke();
  g.globalAlpha=1;
 };
 for(let zi=0;zi<=6;zi++){
  path([[-7,0,zi],[7,0,zi]],'#2c2e5a',1,zi%2===0?.8:.5);
 }
 for(let xi=-7;xi<=7;xi+=2){
  path([[xi,0,0],[xi,0,6]],'#2c2e5a',1,.5);
 }
 path([[-7,0,0],[7,0,0]],'#35e7f4',1.8);
 path([[-7,0,0],[-7,3.8,0]],'#b26aff',1.8);
 path([[-7,0,0],[-7,0,6]],'#f34cae',1.8);
 const text=(s,xyz,color)=>{
  const [x,y]=project(...xyz);
  g.font='12px ui-monospace, SFMono-Regular, monospace';
  g.fillStyle=color;g.fillText(s,x,y);
 };
 text('SESSÕES', [5,-.4,-.3],'#61ecff');
 text('CAPITAL', [-7,4,0],'#c693ff');
 text('DRAWDOWN',[-7,-.5,6],'#fb74c7');
 if(!result||!result.equity?.length){
  label.textContent='SEM BACKTEST';
  g.fillStyle='#94a8c6';g.font='15px ui-monospace, monospace';
  g.textAlign='center';g.fillText('CARREGUE DADOS REAIS E EXECUTE UM ALGORITMO',W/2,58);
  g.textAlign='start';
  return;
 }
 const eq=result.equity,dd=result.drawdown;
 const values=eq.map(p=>p.value);
 const min=Math.min(...values),max=Math.max(...values),spread=Math.max(1,max-min);
 const maxDD=Math.max(1,...dd.map(p=>-p.value));
 const sampleStep=Math.max(1,Math.ceil(eq.length/280));
 const pts=[];
 for(let i=0;i<eq.length;i+=sampleStep){
  pts.push([-7+14*i/Math.max(1,eq.length-1),
   .25+3.2*(eq[i].value-min)/spread,
   Math.min(6,6*(-dd[i].value)/maxDD)]);
 }
 if((eq.length-1)%sampleStep!==0){
  const i=eq.length-1;
  pts.push([7,.25+3.2*(eq[i].value-min)/spread,
   Math.min(6,6*(-dd[i].value)/maxDD)]);
 }
 // Depth-sorted vertical columns show the relation between capital and risk.
 for(let i=0;i<pts.length;i+=Math.max(1,Math.round(pts.length/38))){
  const [x,y,z]=pts[i];
  path([[x,0,z],[x,y,z]],'#a34eff',1.2,.28);
  path([[x,0,0],[x,0,z]],'#f950b8',1,.3);
 }
 g.shadowColor='#4fe6ff';g.shadowBlur=17;
 path(pts,'#32f2ff',4,.78);
 g.shadowBlur=0;path(pts,'#c8fbff',1.5,1);
 for(let i=0;i<pts.length;i+=Math.max(1,Math.round(pts.length/14))){
  const [x,y]=project(...pts[i]);
  g.beginPath();g.arc(x,y,2.4,0,Math.PI*2);
  g.fillStyle='#f6b3ff';g.fill();
 }
 label.textContent=result.name+' · '+result.sessions+' D1';
 text('DRAWDOWN MÁX '+result.maxDrawdownPct.toFixed(1)+'%',[-5.7,3.8,0],'#ff85ce');
}