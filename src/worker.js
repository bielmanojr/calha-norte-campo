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
        const d = await db(env);
        const [{ results }, row] = await Promise.all([d.prepare('SELECT sid, done, nome, quando, foto FROM checks').all(), d.prepare("SELECT rev FROM site WHERE k = 'dados'").first()]);
        const r = json(results); r.headers.set('x-rev', row ? row.rev : 'base'); r.headers.set('access-control-expose-headers', 'x-rev');
        return r;
      }
      // dados do site (serviços e pontos): versão editada no banco ou, se ainda não houver, o arquivo original
      if (p === '/api/dados' && m === 'GET') {
        const row = await (await db(env)).prepare("SELECT v, rev FROM site WHERE k = 'dados'").first();
        if (row) return new Response(row.v, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-rev': row.rev } });
        const base = await env.ASSETS.fetch(new Request(new URL('/dados.json', url)));
        return new Response(base.body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-rev': 'base' } });
      }
      if (p === '/api/dados' && m === 'PUT') {
        if (!(await senhaOk(request, env))) return negado(env);
        const b = await readJson(request);
        if (!b || !b.dados || !Array.isArray(b.dados.maps) || typeof b.dados.services !== 'object') return json({ erro: 'dados inválidos' }, 400);
        const txt = JSON.stringify(b.dados);
        if (txt.length > 1900000) return json({ erro: 'dados grandes demais' }, 413);
        const d = await db(env);
        const atual = await d.prepare("SELECT rev FROM site WHERE k = 'dados'").first();
        const revAtual = atual ? atual.rev : 'base';
        if (b.rev !== revAtual) return json({ erro: 'conflito', rev: revAtual }, 409);
        const rev = new Date().toISOString() + '-' + Math.random().toString(36).slice(2, 7);
        const nome = cleanName(b.nome) || 'Administrador';
        await d.batch([
          d.prepare("INSERT INTO site (k, v, rev) VALUES ('dados', ?1, ?2) ON CONFLICT(k) DO UPDATE SET v = ?1, rev = ?2").bind(txt, rev),
          d.prepare('INSERT INTO historico (quando, nome, acao, sid) VALUES (?1, ?2, ?3, ?4)').bind(new Date().toISOString(), nome, 'alterou', String(b.resumo || '').slice(0, 200)),
        ]);
        return json({ ok: true, rev });
      }
      if (p === '/api/fotos' && m === 'POST') {
        if (!(await senhaOk(request, env))) return negado(env);
        const mime = (request.headers.get('content-type') || '').split(';')[0];
        if (!/^image\/(jpeg|png|webp)$/.test(mime)) return json({ erro: 'formato de imagem não aceito' }, 415);
        const buf = new Uint8Array(await request.arrayBuffer());
        if (!buf.length || buf.length > 1400000) return json({ erro: 'imagem grande demais' }, 413);
        let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        const id = crypto.randomUUID();
        await (await db(env)).prepare('INSERT INTO fotos (id, mime, b64, criado) VALUES (?1, ?2, ?3, ?4)').bind(id, mime, btoa(bin), new Date().toISOString()).run();
        return json({ ok: true, src: '/api/fotos/' + id });
      }
      const fm = p.match(/^\/api\/fotos\/([0-9a-f-]{36})$/);
      if (fm && m === 'GET') {
        const row = await (await db(env)).prepare('SELECT mime, b64 FROM fotos WHERE id = ?1').bind(fm[1]).first();
        if (!row) return new Response('não encontrada', { status: 404 });
        const bin = atob(row.b64); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return new Response(out, { headers: { 'content-type': row.mime, 'cache-control': 'public, max-age=31536000, immutable' } });
      }
      if (p === '/api/relatorio/entrar' && m === 'POST') {
        const b = await readJson(request);
        return (await senhaOk(request, env, b && b.senha)) ? json({ ok: true }) : negado(env);
      }
      if (p === '/api/historico' && m === 'GET') {
        if (!(await senhaOk(request, env))) return negado(env);
        // nada é apagado; por padrão mostra os últimos 31 dias (?dias=90, ?dias=tudo)
        const d = await db(env); const q = url.searchParams.get('dias');
        if (q === 'tudo') return json((await d.prepare('SELECT quando, nome, acao, sid FROM historico ORDER BY id DESC').all()).results);
        const dias = Math.min(Math.max(parseInt(q, 10) || 31, 1), 3650);
        const desde = new Date(Date.now() - dias * 86400000).toISOString();
        return json((await d.prepare('SELECT quando, nome, acao, sid FROM historico WHERE quando >= ?1 ORDER BY id DESC').bind(desde).all()).results);
      }
      // concluir exige foto (multipart: sid, nome, foto); desfazer apaga a foto e volta a pendente (JSON: sid, nome, done:false)
      if (p === '/api/check' && m === 'POST') {
        const ct = request.headers.get('content-type') || '';
        let sid, nome, done, foto = null;
        if (ct.startsWith('multipart/form-data')) {
          const f = await request.formData().catch(() => null); if (!f) return json({ erro: 'corpo inválido' }, 400);
          sid = f.get('sid'); nome = cleanName(f.get('nome')); done = true; foto = f.get('foto');
        } else {
          const b = await readJson(request); if (!b) return json({ erro: 'corpo inválido' }, 400);
          sid = b.sid; nome = cleanName(b.nome); done = !!b.done;
        }
        if (!nome) return json({ erro: 'informe o nome' }, 400);
        if (!validSid(sid)) return json({ erro: 'serviço inválido' }, 400);
        const d = await db(env); const quando = new Date().toISOString();
        const antes = await d.prepare('SELECT foto FROM checks WHERE sid = ?1').bind(sid).first();
        const apagarAntiga = antes && antes.foto ? [d.prepare('DELETE FROM fotos WHERE id = ?1').bind(antes.foto)] : [];
        if (done) {
          if (!foto || typeof foto === 'string') return json({ erro: 'tire uma foto do serviço concluído' }, 400);
          const mime = (foto.type || '').split(';')[0];
          if (!/^image\/(jpeg|png|webp)$/.test(mime)) return json({ erro: 'formato de imagem não aceito' }, 415);
          const buf = new Uint8Array(await foto.arrayBuffer());
          if (!buf.length || buf.length > 1400000) return json({ erro: 'foto grande demais' }, 413);
          let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
          const fid = crypto.randomUUID();
          await d.batch([
            ...apagarAntiga,
            d.prepare('INSERT INTO fotos (id, mime, b64, criado) VALUES (?1, ?2, ?3, ?4)').bind(fid, mime, btoa(bin), quando),
            d.prepare('INSERT INTO checks (sid, done, nome, quando, foto) VALUES (?1, 1, ?2, ?3, ?4) ON CONFLICT(sid) DO UPDATE SET done = 1, nome = ?2, quando = ?3, foto = ?4')
              .bind(sid, nome, quando, fid),
            d.prepare('INSERT INTO historico (quando, nome, acao, sid) VALUES (?1, ?2, ?3, ?4)').bind(quando, nome, 'concluiu', sid),
          ]);
          return json({ ok: true, quando, foto: fid });
        }
        await d.batch([
          ...apagarAntiga,
          d.prepare('INSERT INTO checks (sid, done, nome, quando, foto) VALUES (?1, 0, ?2, ?3, NULL) ON CONFLICT(sid) DO UPDATE SET done = 0, nome = ?2, quando = ?3, foto = NULL')
            .bind(sid, nome, quando),
          d.prepare('INSERT INTO historico (quando, nome, acao, sid) VALUES (?1, ?2, ?3, ?4)').bind(quando, nome, 'desfez', sid),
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
