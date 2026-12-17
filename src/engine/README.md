# Motor de simulação

Regra: nada nesta pasta pode depender do DOM, da interface ou da animação
(o build verifica isto com `tsconfig.engine.json`). O motor recebe um modelo (JSON)
e parâmetros vindos de fora, corre, e devolve resultados. Corre no browser, num
Web Worker ou em Node (testes e experiências em lote).

## Ficheiros

- `rng.ts` gerador MRG32k3a com streams (um por objeto) e substreams (um por réplica)
- `distributions.ts` distribuições descritas como dados
- `calendar.ts` lista de eventos futuros
- `statistics.ts` estatísticas por observação e no tempo, intervalos de confiança
- `model.ts` formato do modelo, herança e validação
- `library.ts` objetos de base (Source, Server, Sink), escritos como dados
- `simulation.ts` corre uma réplica (interpretador dos processos)
- `experiment.ts` várias réplicas e resumo
- `examples.ts` modelo M/M/c e fórmulas teóricas

## Formato do modelo (resumo)

```json
{
  "format": "research4des-model",
  "formatVersion": 1,
  "name": "Fila M/M/1",
  "parameters": { "TempoServico": { "default": 0.8, "min": 0.1, "max": 2 } },
  "objectTypes": [ { "name": "Inspecao", "extends": "Server", "properties": { } } ],
  "objects": [
    { "id": "Chegadas", "type": "Source", "properties": { "InterarrivalTime": { "dist": "exponential", "mean": 1 } } },
    { "id": "Posto", "type": "Server", "properties": { "ProcessingTime": { "dist": "exponential", "mean": { "param": "TempoServico" } } } },
    { "id": "Saida", "type": "Sink" }
  ],
  "links": [ { "from": "Chegadas", "to": "Posto" }, { "from": "Posto", "to": "Saida", "weight": 1 } ]
}
```

Valores (`ValueExpr`): número, `null` (sem limite), `{ "param": nome }`, `{ "prop": nome }`,
`{ "state": nome }`, `{ "op": "+", "args": [...] }` ou uma distribuição `{ "dist": ..., ... }`
cujos argumentos também podem ser expressões.

Passos dos processos: `delay`, `seize`, `release`, `transfer`, `create`, `repeat`,
`assign` (estado do objeto ou atributo da entidade), `decide` (probabilidade ou condição),
`execute` (outro processo do tipo), `tally` (estatística própria) e `destroy`.
Expressões também aceitam `{ "entityState": nome }` e `{ "var": "now" | "entityAge" |
"queueLength" | "busy" | "capacity" }`. Processos com significado para o motor: `OnRunStart` (uma vez por
réplica) e `OnEntered` (por cada entidade que chega ao objeto).

Herança: um tipo com `extends` herda propriedades, estados e processos do pai e
substitui os que redefinir. `copyType` faz uma cópia independente.
