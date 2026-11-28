# Elliott Lab v2 · backtest individual e análises isoladas

A interface pública tem um único seletor de ativos da B3 e pares Forex.
O botão anterior **“Analisar trendlines reais de PETR4” foi removido**. PETR4
é um ativo do mesmo combobox, como VALE3, EURUSD e outros. Na abertura
sem símbolo, a interface apresenta automaticamente a amostra pública
PETR4 arquivada até 17/11/2026, com procedência explícita; o botão
**Carregar ativo** consulta a API de preços mais recentes. Não existe
um segundo carregamento manual exclusivo de PETR4.

## Navegação exclusiva

**Tipo de análise** permite escolher exatamente uma opção:

- **Estratégia & Backtest** (padrão): uma estratégia por vez, com métricas
  financeiras completas e gráfico de patrimônio. Gráficos, relógios,
  relatórios neurais e outras estratégias não são sobrepostos.
- **Linhas de tendência**: uma análise geométrica específica por ativo.
  Mostra suportes, resistências, eventos e (para PETR4/mesmos parâmetros)
  probabilidades experimentais.
- **Laboratório avançado**: modo opt-in, com o legado da pesquisa científica
  de relógios informacionais, grafo, previsões neurais e backtest A/B.
  Não é mostrado juntamente com backtest financeiro individual.

Links antigos com \`#sec-trendlines\` selecionam automaticamente o modo
de trendlines. \`?view=trendlines\` ou \`?view=research\` também permitem
acesso específico.

## Backtest financeiro independente

Estratégias públicas com parâmetros **fixos, NÃO otimizados para o ativo**:

| Estratégia | Entrada | Saída |
|---|---|---|
| SMA 20 | fechamento acima da SMA20 | fechamento abaixo/igual à SMA20 |
| EMA 10/50 | EMA10 acima da EMA50 | EMA10 abaixo/igual |
| MACD 12/35/5 | MACD acima de sinal EMA5 | MACD abaixo/igual |
| Rompimento ATR | fechamento maior que máxima prévia 20 + 0,25 ATR14 | trailing por fechamento abaixo do pico menos 2,5 ATR14 |
| Donchian 20/10 | rompimento da máxima anterior de 20 | perda da mínima anterior de 10 |
| RSI 14 | RSI abaixo de 30 | RSI acima de 55 |
| Bollinger 20 (2σ) | preço abaixo da banda inferior | fechamento acima da média |
| Trendline rompida | rompimento de resistência confirmada | rompimento de suporte ou fechamento abaixo da SMA20 |

O **MACD isolado acima NÃO é o MACD+IBOV+Brent** pesquisado
retrospectivamente em PETR4. Os indicadores não possuem otimização
oculta e não usam fontes externas para esta configuração. Os
backtests do estudo intermercados de PETR4 continuam arquivados
separadamente no modo avançado, sem serem aplicados fraudulentamente
a outros ativos.

A simulação é **long/flat**, comprada/caixa, com até 100% do capital
disponível, sem alavancagem e sem venda descoberta (inclusive em Forex).
É uma posição teórica em unidade de cotação, não uma simulação realista
de lotes de câmbio ou margem de corretora. Não é Expert Advisor MT5.

Os sinais são calculados somente após o **fechamento** do candle t; a
execução ocorre na **abertura seguinte t+1**. Todas as estratégias
utilizam OHLC bruto da fonte e não usam informação futura na decisão;
pivôs geométricos só existem depois de confirmados. O simulador
desconta taxa+slippage em pontos-base **em cada compra e venda** e
liquida a posição ainda aberta na última cotação. Usa quantidades
fracionárias para tornar comparável o uso do capital; não modela
lotes mínimos da B3 nem tamanho de contratos Forex. Não inclui juros
sobre caixa, CDI, swaps, spread variável, corretagem real, impostos,
dividendos, JCP ou conversão cambial. Nos ativos B3, retorno baseado
em preço **não é retorno total** com proventos reinvestidos.

A janela começa após o aquecimento de cada indicador, portanto
diferentes estratégias podem ter início diferente. A seleção
**Comparar com** fica em **Sem comparação** por padrão. Apenas sob
pedido do usuário aparecem uma linha de referência Buy & Hold com
mesma janela, ou uma tabela com várias estratégias calculadas
independentemente. Nunca compor curvas por média/ensemble.

### KPIs

Todo indicador financeiro possui um botão \`?\` clicável e acessível
com fórmula detalhada e pressupostos:
Retorno líquido, lucro/prejuízo, patrimônio final, drawdown máximo,
Sharpe anualizado (252 sessões, taxa livre de risco zero),
profit factor, percentual de acertos, exposição,
quantidade de operações e retorno anualizado geométrico.

O painel mostra **uma curva de capital, uma curva de drawdown e até
12 operações concluídas**, mais botão **Exportar curva e drawdown
(.csv)**, refletindo exclusivamente o ativo/estratégia atual.
O download contém pares (data, equity, drawdown %) reproduzidos
diretamente dos candles e parâmetros utilizados na interface.

## Design

A interface aplica um tema escuro simplificado, gráficos separados,
tipografia clara, cartões planos e controles compactos — inspirado
em plataformas de gráficos financeiras, sem copiar componentes ou
identidade proprietária. Gráficos antigos não aparecem junto aos
resultados financeiros, exceto no modo de pesquisa solicitado.

## Validação

- \`node --test research/test_strategy_backtest.mjs\`: oito algoritmos
  separados, preços e data, consistência de equidade e risco, efeitos
  de custo, execução causal, invariância à adição de candles futuros,
  janelas comparáveis com Buy & Hold, históricos arquivados PETR4.
- \`node --test research/test_dashboard.mjs\`: regressões anteriores.
- \`.github/workflows/dashboard.yml\`: testes numéricos e abertura
  com Chrome do resultado financeiro e leitor de trendlines.
- \`.github/workflows/market-picker.yml\`: B3 e Forex em navegador
  usando servidor de dados simulados **somente para teste de interface**.
  Esses dados de teste nunca são usados como rentabilidade em produção.

Limitações: as estratégias e o retrospecto de PETR4 foram estudados em
históricos conhecidos, e os modelos não foram validados prospectivamente
em todas as ações/pares. Rentabilidade histórica não prova edge. A
leitura de trendlines supervisionada de PETR4 tinha AUC apenas 0,541.
