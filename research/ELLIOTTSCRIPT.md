# Elliott Lab / Algorithm Forge — ElliottScript v1

The dashboard offers eight native algorithms and an editor that turns each preset into editable source code. Select a template, click Carregar código, edit its entry/exit conditions, and run Backtest do código. Models are independent; comparison is opt-in.

## Syntax

    strategy "Crossover EMA 9x21"
    warmup: 28
    entry: crossover(ema(close,9),ema(close,21))
    exit: crossunder(ema(close,9),ema(close,21))

Directives: strategy "Name", warmup: integer, entry: condition, exit: condition. Lines beginning with # or // are comments. Operators: + - * /, comparison (> < >= <= == !=) and boolean (and or not).

Variables: open, high, low, close, volume, peak (highest high since entry), breakout_up and breakout_down (confirmed trendline events). Functions: sma, ema, rsi, stdev, highest, lowest, atr, lag, crossover, crossunder, abs. Indicator periods are literal integers from 1 to 300. lag(series,n) only accepts positive n, never future bars.

ElliottScript is a limited language interpreted from an AST. It does not execute user JavaScript, eval, Function, imports, loops, OS operations, network calls or broker orders. Source size and parse depth are limited.

## Trading and financial assumptions

Every algorithm runs through the same D1 long/flat backtest engine. Signals are evaluated at the closing price of day t; transactions execute at open[t+1]. Trading costs and slippage are applied on both sides. Equity includes final liquidation, and all KPIs derive from trades and the equity curve. Historical OHLC data are not guaranteed to reflect dividends, broker partial fills, taxes, exchange lot sizes, financing, swaps, order-book impact or other live costs.

Warmup is controlled by the author. Choose a value greater than the indicators' required history. Unavailable rolling data do not trigger orders. Results are not predictions. Synthetic demonstrations are excluded from financial returns.

## Cyberpunk 3D risk terrain

The terrain projects actual simulated portfolio equity, drawdown and elapsed sessions into 3D coordinates using a rotatable Canvas2D scene. The holographic cube uses CSS preserve-3d. Reduced-motion preferences are respected. Visual rendering never changes the backtest.

## Tests

    node --test research/test_elliott_script.mjs research/test_strategy_backtest.mjs

Tests cover 8-to-8 preset equivalence, future-candle invariance, hostile syntax rejection, next-open execution, KPIs and presence of the interface controls.

Not implemented: live trading, short selling, leverage, walk-forward optimizer, broker execution adapters or import/export of PineScript/MQL5. These require additional verified engineering.
