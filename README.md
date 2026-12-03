# Calha Norte · Serviços em campo

Site para a equipe acompanhar e marcar os serviços da obra no celular (Cloudflare Worker + arquivos estáticos + banco D1).

- `public/` — o site (mapas, fichas, fotos, `dados.json`, `cadastro-base.json`).
- `src/worker.js` — API: `/api/status`, `/api/check`, `/api/entrada`, `/api/historico`.
- `lib/db.js` — cria as tabelas do banco D1 automaticamente no primeiro uso.
- `wrangler.toml` — configuração do Worker (assets + D1 com binding `DB`).

A Cloudflare publica sozinha a cada envio para a branch `main` (`npx wrangler deploy`).

## Atualizar os serviços
Gere de novo `public/dados.json`, `public/mapas/`, `public/fotos/` e `public/privado/cadastro-base.json` a partir do cadastro exportado do HTML e envie para o repositório. As marcações já feitas continuam no banco.

## Senha do relatório
O relatório, o histórico e o download do cadastro pedem senha. A senha é o segredo **`RELATORIO_SENHA`**, que fica em
Cloudflare → Workers & Pages → calha-norte-campo → **Settings → Variables and Secrets** (tipo **Secret**). Não fica no código.
