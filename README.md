# Research4DES

Simulador de eventos discretos para investigação, que corre no browser sem instalação.
Junta a modelação por fluxo de processo, a animação 3D e, mais tarde, a geração e escolha
automática de cenários.

**App:** https://brunosfgbsg.github.io/Research4DES/

## Plano

1. Base da web app, definições e atualizações ✓
2. Motor de simulação, sem interface ✓
3. Modelação em fluxo de processo ✓
4. Vista 3D ✓
5. Editor de processos por bloco ✓

## Desenvolvimento

```bash
npm install
npm run dev      # servidor local
npm test         # testes
npm run build    # gera dist/ (inclui version.json)
```

## Estrutura

- `src/engine/` motor de simulação, sem dependências da interface
- `src/app/` versão, definições, atualizações
- `src/ui/` interface
- `tests/` testes

## Versões

Ver [CHANGELOG.md](CHANGELOG.md). Cada versão tem uma tag `vX.Y.Z` e uma release no GitHub.
