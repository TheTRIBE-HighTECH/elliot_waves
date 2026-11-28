#!/usr/bin/env python3
"""Integration-test-only stub for B3 and Forex API.

Never published or imported into production. Synthetic candles here are
fixtures solely for asserting that changing the combobox actually redraws
the browser; they are NOT financial results or provider observations.
"""
from __future__ import annotations
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import datetime as dt
import json
import math
import pathlib
from urllib.parse import parse_qs,urlparse

ROOT=pathlib.Path(__file__).resolve().parent.parent/"demo_output"
PORT=8877

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(ROOT),**kwargs)

    def answer(self,obj):
        body=json.dumps(obj).encode()
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u=urlparse(self.path)
        if u.path=="/api/assets":
            self.answer({"market":"b3","source":"TEST STUB ONLY","symbols":[
                {"symbol":"VALE3","label":"VALE3"},
                {"symbol":"PETR4","label":"PETR4"},
                {"symbol":"BOVA11","label":"BOVA11"}],
                "count":3,"partial":True})
            return
        if u.path=="/api/candles":
            q=parse_qs(u.query)
            market=q.get("market",[""])[0]
            symbol=q.get("symbol",[""])[0]
            if market not in ("b3","forex"):
                self.send_error(400)
                return
            bars=[]
            for i in range(240):
                date=(dt.datetime(2025,1,1,tzinfo=dt.timezone.utc)
                      +dt.timedelta(days=i)).strftime("%Y-%m-%d")
                base=(4 if market=="forex" else 40)+.03*i+math.sin(i*.4)*1.9+math.sin(i*.09)*2.4
                bars.append({"timestamp":date+"T00:00:00Z",
                    "open":base-.05,"high":base+1.4,
                    "low":base-1.4,"close":base,
                    "volume":0 if market=="forex" else 1350000})
            self.answer({"market":market,"symbol":symbol,"range":"1y",
                "provider":"TEST FIXTURE ONLY","bars":bars,
                "volumeAvailable":market=="b3",
                "lastSession":bars[-1]["timestamp"][:10],
                "priceType":"SYNTHETIC TEST DATA NEVER SERVED ON PROD",
                "quoteIsLive":False})
            return
        super().do_GET()

if __name__=="__main__":
    ThreadingHTTPServer(("127.0.0.1",PORT),Handler).serve_forever()
