#!/usr/bin/env python3
"""Train real logistic ML on CAUSAL automatic trendline observations.

No future OHLC may be used to generate features. Future OHLC is used only to
label whether the event reached +1.5 ATR target before -1 ATR stop over 8
sessions. An early stop takes precedence if both are touched in one candle.

Train = 2014-2023; validation = 2024 for regularization selection; untouched
test = 2025-2026. No claims about positive trading alpha. Export portable
coefficient/normalization JSON compatible with browser inference.

No adjustment of historical OHLCV by future dividends. PETR4 stock corporate
actions / dividends are not simulated in this classifier.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import pathlib
import subprocess
import sys
import numpy as np
import pandas as pd

from petr4_mql_catalog import acquire, load_prices

FEATURES=[
 "touch_count","span_bars","slope_atr","distance_atr","line_age",
 "atr_percent","log_volume_ratio","violations","direction",
 "is_breakout","prior_return_5","break_margin_atr"
]
TARGET="target_before_stop_within_8_sessions_at_1.5_ATR_vs_1_ATR"


def sigmoid(z):
    z=np.clip(z,-35,35)
    return 1/(1+np.exp(-z))


def train_logistic(x,y,weight_decay=0.1,steps=1500):
    """Deterministic mini neural generalized linear model: probability head.

    Features are normalized using training rows only. No information from
    validation/test is used for normalization or gradient updates.
    """
    if x.ndim!=2 or len(x)<20:raise ValueError("Too few training observations")
    mean=x.mean(0)
    scale=x.std(0)
    scale=np.maximum(scale,1e-6)
    xx=np.clip((x-mean)/scale,-15,15)
    w=np.zeros(xx.shape[1],dtype=np.float64)
    b=float(np.log((y.mean()+.01)/(1.01-y.mean())))
    m=np.zeros_like(w);v=np.zeros_like(w);mb=0.;vb=0.
    rate=.03;beta1=.9;beta2=.999
    for t in range(1,steps+1):
        probs=sigmoid(xx@w+b)
        err=probs-y
        gw=xx.T@err/len(y)+weight_decay*w
        gb=float(err.mean())
        m=beta1*m+(1-beta1)*gw
        v=beta2*v+(1-beta2)*gw*gw
        mb=beta1*mb+(1-beta1)*gb
        vb=beta2*vb+(1-beta2)*gb*gb
        w-=rate*(m/(1-beta1**t))/(np.sqrt(v/(1-beta2**t))+1e-8)
        b-=rate*(mb/(1-beta1**t))/(np.sqrt(vb/(1-beta2**t))+1e-8)
    return {"mean":mean,"scale":scale,"weights":w,"intercept":b,
            "weight_decay":weight_decay}


def probabilities(model,x):
    xx=np.clip((x-model["mean"])/model["scale"],-15,15)
    return sigmoid(xx@model["weights"]+model["intercept"])


def auc_rank(y,p):
    """Rank-based ROC AUC, handles tied ranks without sklearn."""
    from scipy.stats import rankdata
    positives=y==1;np_=positives.sum();nn=(~positives).sum()
    if not np_ or not nn:return None
    ranks=rankdata(p,method="average")
    return float((ranks[positives].sum()-np_*(np_+1)/2)/(np_*nn))


def metrics(y,p):
    if not len(y):return None
    p=np.clip(np.asarray(p),1e-8,1-1e-8)
    prevalence=float(np.mean(y))
    base=float(np.mean((y-prevalence)**2))
    acc=float(np.mean((p>=.5)==y))
    result={"n":int(len(y)),"positive_rate":prevalence,
       "brier":float(np.mean((p-y)**2)),
       "constant_prevalence_brier":base,
       "log_loss":float(-np.mean(y*np.log(p)+(1-y)*np.log(1-p))),
       "accuracy_threshold_0_5":acc}
    # np-only AUC with average-tie ranking
    if len(np.unique(y))==2:
        order=np.argsort(p,kind="stable")
        ranks=np.empty(len(p),float)
        s=0
        while s<len(p):
            e=s+1
            while e<len(p) and p[order[e]]==p[order[s]]:e+=1
            ranks[order[s:e]]=(s+e+1)/2
            s=e
        npos=np.sum(y==1);nneg=len(y)-npos
        result["auc"]=float((ranks[y==1].sum()-npos*(npos+1)/2)/(npos*nneg))
    else:result["auc"]=None
    return result


def extract_data(path):
    payload=json.loads(path.read_text())
    if payload["schema"]!="TRENDLINE_EVENTS_V1":
        raise ValueError("wrong event schema")
    if payload["feature_names"]!=FEATURES:
        raise ValueError("feature mismatch with browser")
    rows=payload["sample"]
    if any(len(s["features"])!=len(FEATURES) for s in rows):
        raise ValueError("feature length inconsistency")
    sets={}
    for period in ("train","validation","test"):
        part=[s for s in rows if s["split"]==period]
        x=np.asarray([s["features"] for s in part],dtype=np.float64).reshape(-1,len(FEATURES))
        y=np.asarray([s["label"] for s in part],dtype=np.int8)
        if len(x) and not np.isfinite(x).all():raise ValueError("NaN in features")
        sets[period]=(x,y,part)
    return sets,payload


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--out",type=pathlib.Path,default=pathlib.Path("research/trendline_runs"))
    parser.add_argument("--source",type=pathlib.Path,default=None)
    args=parser.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    pricefile=args.source or acquire(args.out/"PETR4_Yahoo_raw.csv")
    raw,_,_,bad=None,None,None,None
    df,ohlc,adjusted,bad=load_prices(pricefile)
    # Input RAW unadjusted OHLCV. Closing price and ATR availability do not
    # depend on future corporate action adjustments.
    public=pd.DataFrame({
      "timestamp":df.timestamp.dt.strftime("%Y-%m-%dT00:00:00Z"),
      "open":ohlc[:,0],"high":ohlc[:,1],"low":ohlc[:,2],
      "close":ohlc[:,3],"volume":df.Volume
    })
    csvfile=args.out/"petrobras_raw_unadjusted_ohlcv.csv"
    public.to_csv(csvfile,index=False)
    eventsfile=args.out/"trendline_event_dataset.json"
    cmd=["node","research/export_trendline_events.mjs",str(csvfile),str(eventsfile)]
    subprocess.run(cmd,check=True)
    sets,payload=extract_data(eventsfile)
    xt,yt,_=sets["train"]
    xv,yv,_=sets["validation"]
    xo,yo,records=sets["test"]
    if len(xt)<25 or len(xv)<10 or len(xo)<10:
        raise ValueError(f"Insufficient events for meaningful ML experiment: train={len(xt)}, val={len(xv)}, test={len(xo)}")
    if len(set(yt))<2 or len(set(yv))<2:
        raise ValueError("Need both training outcome classes and validation classes")
    choices=[]
    for decay in (.005,.02,.1,.3,1.0):
        model=train_logistic(xt,yt,decay)
        val=metrics(yv,probabilities(model,xv))
        choices.append((val["brier"],decay,model,val))
    _,selected_decay,winner,validation=min(choices,key=lambda p:p[0])
    score=probabilities(winner,xo)
    holdout=metrics(yo,score)
    trained={
      "schema":"TRENDLINE_LOGIT_V1",
      "asset":"PETR4", "timeframe":"1d",
      "detector_params":payload["options"],
      "model_type":"logistic_probability_classifier",
      "features":FEATURES,
      "mean":winner["mean"].tolist(),
      "scale":winner["scale"].tolist(),
      "weights":winner["weights"].tolist(),
      "intercept":float(winner["intercept"]),
      "target":TARGET,
      "learning_source":"genuine historical PETR4 raw OHLCV",
      "source_sha256":hashlib.sha256(pricefile.read_bytes()).hexdigest(),
      "event_dataset_sha256":hashlib.sha256(eventsfile.read_bytes()).hexdigest(),
      "training_window":"2014-2023",
      "validation_window":"2024",
      "test_window":"2025-2026-11-17",
      "input_type":"OHLCV features, NOT raster-image OCR",
      "regularization_selected_on_2024":float(selected_decay),
      "n_train":len(xt),"n_validation":len(xv),"n_test":len(xo),
      "validation_metrics":validation,
      "test_metrics":holdout,
      "calibration_warning":"Raw logistic probability; no calibration guarantee.",
      "provenance_warning":"Retrospective historical data; not proof of live predictive edge.",
    }
    (args.out/"trendline_model.json").write_text(json.dumps(trained,indent=2),encoding="utf8")
    report={
      "source":"PETR4 raw Yahoo-derived OHLCV, no dividend adjustment in signal",
      "bad_OHLC_dates":bad,
      "events":payload["counts"],
      "source_hash":trained["source_sha256"],
      "selection":"Minimum 2024 Brier over 5 fixed regularization candidates",
      "validation":validation,"test":holdout,
      "training_brier":metrics(yt,probabilities(winner,xt)),
      "constant_holdout_brier_using_train_prevalence":
          float(np.mean((yo-np.mean(yt))**2)),
      "target":TARGET,
      "limitations":[
        "Model labels are future ATR target-before-stop; not verified Elliott waves or proof trendlines are causal.",
        "No guarantee of calibrated probability, returns or profitable trading.",
        "Only one asset; overlapping events cause correlated labels; independent markets needed.",
        "Raw price OHLCV avoids future dividend adjustments but creates ex-dividend moves and unmodeled cash distributions.",
        "Confidence must be measured on holdout before any deployment."
      ]}
    (args.out/"report.json").write_text(json.dumps(report,indent=2),encoding="utf8")
    pd.DataFrame([{
      "timestamp":s["decision_date"],"event":s["event_type"],
      "line_id":s["line_id"],"label":s["label"],"p_followthrough":float(score[i]),
      "known_at":s["known_at"],
      "anchor1_at":s["anchor_a"]["index"],"anchor2_at":s["anchor_b"]["index"],
      "confirmation":s["anchor_b"]["confirmed_at"]
    } for i,s in enumerate(records)]).to_csv(args.out/"holdout_predictions.csv",index=False)
    print("TRENDLINE_ML_REPORT_BEGIN")
    print(json.dumps(report,indent=2))
    print("TRENDLINE_ML_REPORT_END")


if __name__=="__main__":main()
