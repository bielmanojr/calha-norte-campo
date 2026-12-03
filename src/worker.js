// Worker do site de campo: arquivos estáticos (public/) + API de checks e histórico (banco D1 "DB").
import { db, json, cleanName, validSid } from '../lib/db.js';

async function readJson(request) { try { return await request.json(); } catch { return null; } }

// Senha do relatório: segredo RELATORIO_SENHA configurado na Cloudflare (Settings → Variables and Secrets).
function sameText(a, b) {
  const x = new TextEncoder().encode(String(a)), y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
async function senhaOk(request, env, senha) {
  const s = senha ?? request.headers.get('x-senha') ?? '';
  const ok = !!env.RELATORIO_SENHA && s.length > 0 && sameText(s, env.RELATORIO_SENHA);
  if (!ok) await new Promise(r => setTimeout(r, 700)); // atrasa tentativas erradas
  return ok;
}
const negado = env => json({ erro: env.RELATORIO_SENHA ? 'senha incorreta' : 'senha do relatório ainda não configurada' }, env.RELATORIO_SENHA ? 401 : 503);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname, m = request.method;
    if (p.startsWith('/privado/')) {
      if (!(await senhaOk(request, env))) return negado(env);
      const r = await env.ASSETS.fetch(request);
      const h = new Headers(r.headers); h.set('cache-control', 'no-store');
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (!p.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (p === '/api/status' && m === 'GET') {
        const { results } = await (await db(env)).prepare('SELECT sid, done, nome, quando FROM checks').all();
        return json(results);
      }
      if (p === '/api/relatorio/entrar' && m === 'POST') {
        const b = await readJson(request);
        return (await senhaOk(request, env, b && b.senha)) ? json({ ok: true }) : negado(env);
      }
      if (p === '/api/historico' && m === 'GET') {
        if (!(await senhaOk(request, env))) return negado(env);
        const { results } = await (await db(env)).prepare('SELECT quando, nome, acao, sid FROM historico ORDER BY id DESC LIMIT 2000').all();
        return json(results);
      }
      if (p === '/api/check' && m === 'POST') {
        const b = await readJson(request); if (!b) return json({ erro: 'corpo inválido' }, 400);
        const nome = cleanName(b.nome), sid = b.sid, done = !!b.done;
        if (!nome) return json({ erro: 'informe o nome' }, 400);
        if (!validSid(sid)) return json({ erro: 'serviço inválido' }, 400);
        const quando = new Date().toISOString(); const d = await db(env);
        await d.batch([
          d.prepare('INSERT INTO checks (sid, done, nome, quando) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(sid) DO UPDATE SET done = ?2, nome = ?3, quando = ?4')
            .bind(sid, done ? 1 : 0, nome, quando),
          d.prepare('INSERT INTO historico (quando, nome, acao, sid) VALUES (?1, ?2, ?3, ?4)').bind(quando, nome, done ? 'concluiu' : 'desfez', sid),
        ]);
        return json({ ok: true, quando });
      }
      if (p === '/api/entrada' && m === 'POST') {
        const b = await readJson(request); const nome = cleanName(b && b.nome);
        if (!nome) return json({ erro: 'informe o nome' }, 400);
        await (await db(env)).prepare('INSERT INTO historico (quando, nome, acao, sid) VALUES (?1, ?2, ?3, NULL)').bind(new Date().toISOString(), nome, 'entrada').run();
        return json({ ok: true });
      }
      return json({ erro: 'rota não encontrada' }, 404);
    } catch (e) {
      return json({ erro: String(e && e.message || e) }, 500);
    }
  },
};
