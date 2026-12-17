# Histórico de versões

Formato das versões: vX.Y.Z. Sobe sempre o último número (0.0.1 … 0.0.9);
depois do 9 passa a 0 e sobe o número à esquerda (0.0.9 → 0.1.0 … 0.9.9 → 1.0.0).

## v0.0.2 · 2026-12-17

Motor de simulação, separado da interface.

- Gerador de números aleatórios MRG32k3a (L'Ecuyer) com streams e substreams: um stream por objeto e um substream por réplica, o que dá números aleatórios comuns entre cenários. Validado contra os valores de referência do RngStreams.
- Distribuições: constante, uniforme, exponencial, triangular, normal, lognormal, Erlang, gama, Weibull e discreta.
- Lista de eventos (heap), entidades e uma pequena linguagem de processos: delay, seize, release, transfer, create, repeat, assign, destroy.
- Formato de modelo em JSON aberto: parâmetros externos (com limites, para a geração de cenários), tipos de objeto, instâncias e ligações com pesos.
- Objetos de base Source, Server e Sink escritos como dados, no mesmo formato dos objetos do utilizador. Herança (derivar, com substituição de processos) e cópia independente.
- Réplicas, período de aquecimento e estatísticas por observação e ponderadas no tempo, com intervalos de confiança t de Student.
- Validação: os intervalos de 95% cobrem os valores teóricos das filas M/M/1, M/M/2 e M/M/3 (utilização, espera, fila, tempo em sistema).
- O motor compila sem acesso ao browser (verificação própria no build) e corre num Web Worker na app.
- Demonstração na página inicial: fila M/M/c com parâmetros editáveis e comparação com a teoria.

## v0.0.1 · 2026-12-17

Base da aplicação web.

- Projeto em TypeScript com Vite, publicado automaticamente no GitHub Pages a cada envio para `main`.
- Estrutura com o motor (`src/engine`) separado da interface (`src/ui`) e dos serviços da app (`src/app`).
- Painel de definições: tema (sistema, claro, escuro), versão instalada e data de compilação.
- Verificação de atualizações: compara a versão aberta com o `version.json` publicado, mostra aviso e atualiza com um clique. Opção para verificar automaticamente ao abrir.
- Testes automáticos (Vitest) para a comparação de versões e a verificação de atualizações.
