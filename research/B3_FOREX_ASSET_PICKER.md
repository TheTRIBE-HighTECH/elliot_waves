# Elliott Lab — seleção universal de ativos B3 e Forex

## Utilização

Abra a aplicação de produção em https://elliot-waves-six.vercel.app/
Na seção **01 · Fonte dos dados**, use **Mercado** para escolher B3 ou Forex,
e em seguida **Ativo** para digitar/pesquisar um ticker ou par. Clique
**Carregar ativo e ler trendlines**. Selecione 3, 6, 12, 24, 60 meses ou
todo o histórico disponível no provedor.

Atalhos por URL:
- PETR4 embarcado: https://elliot-waves-six.vercel.app/?asset=PETR4
- Qualquer ativo B3: https://elliot-waves-six.vercel.app/?market=b3&asset=VALE3
- Forex: https://elliot-waves-six.vercel.app/?market=forex&asset=EURUSD

### Universo de ativos

- **B3**: o combobox consulta a lista de símbolos ativos da API pública
  sem token \`https://brapi.dev/api/available?search=...\`; não depende
  de uma lista permanente de 20 tickers. Aceita ações ordinárias e
  preferenciais, units, FIIs, ETFs, BDRs e ticker do mercado fracionário.
  Busca via barra de símbolos com \`datalist\`; pesquise por código.
  Ativos inexistentes, ilíquidos ou não cobertos podem não ter OHLCV.
  Símbolos e classes de ativo específicos são confirmados no provedor,
  não por uma promessa de cobertura universal.
- **Forex**: duas caixas de seleção com 42 moedas permitidas (42×41 =
  **1.722 pares direcionais possíveis**) e campo livre para pares ISO
  adicionais de seis letras, incluindo cruzamentos e exóticos. A
  listagem das combinações NÃO implica disponibilidade real de preços.
  Ex.: EURUSD, GBPJPY, USDZAR, USDBRL, EURTHB.

### Fonte dos candles

A interface solicita \`GET /api/candles?market=b3&symbol=PETR4&range=2y\`.
A API Vercel valida o ticker, restringe os servidores consultados e
retorna candles diários OHLCV com provedor, última sessão, moeda e aviso
de que NÃO são cotações de tempo real.

Ordem de provedores:
- B3 com \`BRAPI_TOKEN\` configurado: brapi histórico → Yahoo Finance.
- B3 sem token: Yahoo Finance → brapi gratuito para 4 ativos de amostra.
- Forex: Yahoo Finance gráfico diário → par invertido com inversão
  correta de OHLC → Twelve Data opcional se \`TWELVE_DATA_API_KEY\`
  estiver configurada.

As integrações não expõem chaves ao navegador e não inventam candles.
Se todas as fontes falharem ou não fornecerem no mínimo 35 candles
válidos, a API devolve erro descritivo e o ativo anterior permanece
no gráfico. O universo da bolsa e de moedas é maior que a cobertura
efetiva de qualquer fonte; as cotas e regras dos provedores prevalecem.

Para ampliações, configure variáveis na Vercel:
\`BRAPI_TOKEN\` e \`TWELVE_DATA_API_KEY\`.
Nunca grave essas chaves em \`vercel.json\`, código ou HTML.

### Ciência e causalidade

- Ao trocar de ativo, as séries de grafo, previsões neurais, relatórios
  anteriores e anotações de onda são limpas para não misturar mercados.
- Para Forex não existe volume central consolidado no feed utilizado;
  o painel ativa o **relógio cronológico**, em vez de fingir uma medida
  de atividade informacional pelo volume.
- As trendlines geométricas funcionam em quaisquer candles válidos;
  os pesos supervisionados PETR4 só são aplicáveis a PETR4 em D1 com
  parâmetros de detecção idênticos aos do treino.
- Forex não tem negociações centralizadas; cotações podem refletir
  composições de diferentes fornecedores e sessões. Não usar como
  execução em corretora.
- Os históricos não incluem contabilidade completa de dividendos,
  splits, custos, spreads, imposto, CDI ou liquidez em livro. Não
  interpretar um desenho no gráfico como modelo de trading validado.
- Simplesmente escolher um novo ativo não reexecuta treino, benchmark
  ou backtest de outros mercados.

### Testes

\`\`\`sh
node --test research/test_market_picker.mjs research/test_dashboard.mjs
\`\`\`

O workflow \`.github/workflows/market-picker.yml\` executa testes
determinísticos de API e uma troca real de seletores no Chrome usando
\`research/mock_market_server.py\`, um servidor de **dados simulados
exclusivamente para o teste de integração**, nunca deployado em produção.
Esse teste não confirma disponibilidade de Yahoo, brapi ou Twelve Data
no dia de publicação. Verificação HTTP da Vercel ao vivo é adicional.

Fontes:
- https://brapi.dev/docs/acoes/list
- https://brapi.dev/faq
- https://twelvedata.com/docs
- https://vercel.com/docs/project-configuration/vercel-json
- https://finance.yahoo.com/
