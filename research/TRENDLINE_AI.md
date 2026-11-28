# Elliott Lab · IA de trendlines

Leitor híbrido de **linhas de suporte/resistência** de gráficos OHLCV (não é um OCR ou interpretador de screenshots). Na interface:

- [Abrir PETR4 real no dashboard](https://elliot-waves-six.vercel.app/?asset=PETR4#sec-trendlines) após a publicação da nova versão, ou usar o botão **Analisar trendlines reais de PETR4**.
- Ajustar número de candles anteriores/posteriores para confirmar pivôs, distância mínima das âncoras, tolerância em ATR, janela histórica, idade e violações.
- Linhas verdes = suporte, vermelhas = resistência, ambas formadas por âncoras confirmadas no passado. A geometria pode ser mostrada tanto no calendário quanto no relógio informacional.
- Examinar toques, rompimentos, nível de preço projetado, slope percentual/barra, confirmação e 12 eventos recentes.
- O classificador PETR4 de pesquisa é carregado automaticamente **somente** para candles reais PETR4. Para outros ativos, a geometria funciona sem apresentar probabilidade fictícia; pesos de outro ativo exigem treinamento/validação específicos.
- O modelo também pode ser importado como JSON; as opções de geometria não reentrenam os pesos.

A URL canônica do projeto publicada no repositório GitHub é https://elliot-waves-six.vercel.app (não um URL imutável de preview com hash). Se a página mostrar apenas o dashboard antigo, certifique-se de acessar esse domínio de produção.

## Sem repintura e sem lookahead

Pivô com centro em barra `k` só fica disponível a partir de `k + right`. Uma linha calculada no fechamento `t` usa exclusivamente âncoras com `confirmed < t`; seu rompimento ou toque pode usar a própria barra `t` somente depois de fechada. Qualquer ordem é no mínimo na abertura `t+1`. Testes de invariância por prefixo alteram o futuro e comprovam que uma observação antiga não muda.

Detector: `demo_output/trendline-core.mjs`, interface em `demo_output/trendline-ui.mjs`, regressões em `research/test_trendline_reader.mjs`.

## Classificador aprendido

A classe de IA implementada é uma regressão logística supervisionada e regularizada, que aprende pesos a partir de 12 atributos geométricos e da volatilidade/volume. **Não é uma arquitetura CNN/Transformer nem um comprovado indicador de lucro.**

**Alvo matemático:** após o sinal no fechamento `t`, preço de entrada na abertura de `t+1`; classe positiva se alcançar alvo favorável `1.5 × ATR(t)` antes do stop desfavorável `1.0 × ATR(t)` dentro de oito pregões. Se alvo e stop forem tocados no mesmo candle, prevalece o stop.

Só os atributos anteriores ao fechamento do sinal alimentam o modelo; o futuro é usado exclusivamente para rotular o treinamento. Eventos cujos horizontes cruzam os limites de treino/validação/teste são removidos.

Fonte PETR4: `msbrasil/Series-Temporais-PETR4`, dados OHLC **não ajustados retrospectivamente**, filtrando a barra inconsistente de 02/04/2014.

Treino: 2014–2023, 805 exemplos. Validação: 2024, 72 exemplos. Teste: 2025–17/11/2026, 153 exemplos.

| Métrica em teste | Resultado |
|---|---:|
| AUC | 0,5407 |
| Brier score da IA | 0,22534 |
| Brier da previsão constante baseada na frequência observada no próprio teste (apenas referência retrospectiva) | 0,22436 |
| Taxa de alvos atingidos | 33,99% |

**O modelo não apresentou ganho material contra uma previsão constante.** AUC perto de 0,5 indica fraco poder de discriminação, e a comparação de Brier não comprova calibração superior. Não utilizar as probabilidades como recomendação de entrada, saída, gestão de risco ou operação real.

A fonte PETR4 ajustada por dividendos foi evitada no treinamento da geometria porque reajustes retrospectivos com proventos futuros podem contaminar atributos históricos. A contrapartida é que gaps de ex-dividendos nas cotações brutas continuam presentes.

### Reproduzir

```sh
node --test research/test_trendline_reader.mjs
PYTHONPATH=research python research/train_trendline_reader.py --out research/trendline_runs
```

A execução Python precisa de Node, NumPy e pandas; executa o extrator Node e aprende os pesos. Salva:
`trendline_event_dataset.json`, `trendline_model.json`,
`holdout_predictions.csv`, `report.json` e a fonte de preço auditada.

Workflow: `.github/workflows/trendlines.yml`. Exemplo de execução com sucesso: [GitHub Actions 46177581188](https://github.com/TheTRIBE-HighTECH/elliot_waves/actions/runs/46177581188).

## Próximos experimentos

1. Rótulos humanos auditados e múltiplos períodos/ativos, incluindo tendência, canais paralelos e hierarquia Elliott.
2. Treinamento *cross-asset* com bloqueio por instrumento/tempo, calibração isotônica apenas em validação e medidas de incerteza.
3. Comparar ruptura, reteste e continuidade com tendência MACD e filtros exógenos Ibovespa/Brent.
4. Simular custos, spreads, dividendos e caixa/CDI em regras fixas para backtesting financeiro realmente reprodutível.
5. Se for necessário **interpretar desenhos em screenshots**, criar um módulo visual separado para pixels e coordenadas; o detector atual lê a série de preços, não imagens.

Referências de implementação e contexto:
- [MQL5: linhas de tendência objetivas por swings](https://www.mql5.com/en/articles/21226)
- [MQL5 CodeBase: AutoTrendLines](https://www.mql5.com/en/code/61217)
- [pytrendline](https://github.com/ednunezg/pytrendline)
