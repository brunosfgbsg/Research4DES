# Histórico de versões

Formato das versões: vX.Y.Z. Sobe sempre o último número (0.0.1 … 0.0.9);
depois do 9 passa a 0 e sobe o número à esquerda (0.0.9 → 0.1.0 … 0.9.9 → 1.0.0).

## v0.0.1 · 2026-12-17

Base da aplicação web.

- Projeto em TypeScript com Vite, publicado automaticamente no GitHub Pages a cada envio para `main`.
- Estrutura com o motor (`src/engine`) separado da interface (`src/ui`) e dos serviços da app (`src/app`).
- Painel de definições: tema (sistema, claro, escuro), versão instalada e data de compilação.
- Verificação de atualizações: compara a versão aberta com o `version.json` publicado, mostra aviso e atualiza com um clique. Opção para verificar automaticamente ao abrir.
- Testes automáticos (Vitest) para a comparação de versões e a verificação de atualizações.
