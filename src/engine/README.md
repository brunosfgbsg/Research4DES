# Motor de simulação

Aqui vai viver o motor de eventos discretos (passo 2 do plano).

Regra: nada nesta pasta pode depender do DOM, da interface ou da animação.
O motor recebe um modelo (JSON) e parâmetros vindos de fora, corre, e devolve
resultados. Assim pode correr no browser, num Web Worker ou em Node (testes e
experiências em lote).
