// Worker do site de campo: arquivos estáticos (public/) + API de checks e histórico (banco D1 "DB").
import { db, json, cleanName, validSid } from '../lib/db.js';

async function readJson(request) { try { return await request.json(); } catch { return null; } }

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname, m = request.method;
    if (!p.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (p === '/api/status' && m === 'GET') {
        const { results } = await (await db(env)).prepare('SELECT sid, done, nome, quando FROM checks').all();
        return json(results);
      }
      if (p === '/api/historico' && m === 'GET') {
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
