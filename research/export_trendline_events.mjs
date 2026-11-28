#!/usr/bin/env node
/**
 * Extract prospectively reproducible trendline events for ML. No training
 * label may cross a split boundary. Input must be genuine RAW OHLCV.
 *
 * node research/export_trendline_events.mjs <bars.csv> <events.json>
 */
import fs from 'node:fs';
import {parseCSV,normalizeBars} from '../demo_output/dashboard-core.mjs';
import {createTrendlineReader,labelTrendlineEvent,
  TRENDLINE_FEATURES,DEFAULT_TRENDLINES} from '../demo_output/trendline-core.mjs';

if(process.argv.length<4){
 console.error('usage: node research/export_trendline_events.mjs <prices.csv> <events.json>');
 process.exit(2);
}
const [src,target]=process.argv.slice(2);
const bars=normalizeBars(parseCSV(fs.readFileSync(src,'utf8')));
const opts={...DEFAULT_TRENDLINES,left:3,right:2,touchATR:.65,maxAge:160,
  maxViolations:1,maxPivots:12,lookback:200,minSpan:5,
  horizon:8,targetATR:1.5,stopATR:1};
const reader=createTrendlineReader(bars,opts);
const found=reader.scan(60,bars.length);
const splits=[
  {name:'train',start:'2014-01-01',end:'2023-12-31'},
  {name:'validation',start:'2024-01-01',end:'2024-12-31'},
  {name:'test',start:'2025-01-01',end:'2026-11-17'}
];
const events=[];
const counts={train:0,validation:0,test:0,excluded:0};
const cutoff=name=>name==='train'?'2024-01-01':
  name==='validation'?'2025-01-01':'2026-11-18';
for(const event of found){
 const date=new Date(event.timestamp).toISOString().slice(0,10);
 const split=splits.find(x=>x.start<=date&&date<=x.end);
 if(!split){counts.excluded++;continue;}
 const y=labelTrendlineEvent(bars,event,opts);
 if(!y){counts.excluded++;continue;}
 // Purge events whose FULL horizon crosses split end, including the
 // last window. The label might finish sooner, but fixed purge is safer.
 const endIndex=event.at+1+opts.horizon;
 if(endIndex>=bars.length ||
   new Date(bars[endIndex].t).toISOString().slice(0,10)>=cutoff(split.name)){
   counts.excluded++;continue;
 }
 events.push({
   decision_index:event.at,
   decision_date:date,
   known_at:new Date(event.timestamp).toISOString(),
   available_next_session:new Date(bars[event.at+1].t).toISOString(),
   split:split.name,event_type:event.event,
   direction:event.direction,
   anchor_a:event.anchor_a,anchor_b:event.anchor_b,
   line_id:event.line_id,
   features:event.features,
   label:y.label,label_exit_date:new Date(bars[y.exit_index].t).toISOString().slice(0,10),
   label_reason:y.reason
 });
 counts[split.name]++;
}
const output={
 schema:'TRENDLINE_EVENTS_V1',
 asset:'PETR4',source:'raw unadjusted OHLCV; no ex-post Adj Close factors',
 feature_names:TRENDLINE_FEATURES,
 options:opts,counts,
 sample:events
};
fs.writeFileSync(target,JSON.stringify(output,null,2));
console.log(JSON.stringify({input_bars:bars.length,confirmed_pivots:reader.pivots.length,
  raw_events:found.length,counts,output:target},null,2));
