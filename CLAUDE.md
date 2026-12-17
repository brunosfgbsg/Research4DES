# Regras do projeto

- Língua: português de Portugal na interface, documentação e mensagens de commit.
- O motor (`src/engine`) não pode importar nada do DOM nem de `src/ui`.
- Parâmetros dos modelos vêm sempre de fora (JSON/ficheiro/base de dados), nunca escritos no modelo.

## Publicar uma versão

1. Subir a versão em `package.json`: sobe sempre o último número (0.0.1 … 0.0.9),
   depois do 9 passa a 0 e sobe o da esquerda (0.0.9 → 0.1.0; 0.9.9 → 1.0.0).
2. Acrescentar a entrada no `CHANGELOG.md`.
3. `npm test && npm run build`.
4. Commit e push para `main`. O GitHub Actions publica no Pages e cria a tag `vX.Y.Z` e a release a partir do CHANGELOG.
5. Gerar `release/Research4DES-vX.Y.Z.zip` com `scripts/package-release.sh` e guardar uma cópia
   na pasta Transferências (Downloads) do Mac do Bruno.
