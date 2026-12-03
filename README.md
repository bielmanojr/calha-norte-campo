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

## Aba Alterações
Com a mesma senha do relatório, a aba **Alterações** permite incluir pontos (tocando no mapa), mover pontos, editar textos,
prioridade e fotos, e apagar serviços. As alterações ficam no banco D1 (tabela `site`) e as fotos novas na tabela `fotos`.
Os números dos pontos seguem a urgência (P1 → P4 → A validar); empates mantêm a ordem anterior.
O botão **Relatório → Baixar cadastro atualizado** gera o JSON para importar no HTML, já com as alterações e os concluídos.

## Publicação no Cloudflare Pages (endereço sem o nome da conta)
O mesmo repositório também roda no **Cloudflare Pages** (`functions/` reaproveita `src/worker.js`):
Build command vazio · Build output directory `public` · Binding D1 `DB` → `calha-norte-campo` · Secret `RELATORIO_SENHA`.
