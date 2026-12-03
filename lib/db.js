// Banco D1: tabela "checks" (situação atual de cada serviço) e "historico" (tudo o que foi feito).
let ready = false;
export async function db(env) {
  if (!env.DB) throw new Error('Banco D1 não vinculado (binding DB).');
  if (!ready) {
    await env.DB.batch([
      env.DB.prepare('CREATE TABLE IF NOT EXISTS checks (sid TEXT PRIMARY KEY, done INTEGER NOT NULL, nome TEXT, quando TEXT NOT NULL)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS historico (id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, nome TEXT, acao TEXT NOT NULL, sid TEXT)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS site (k TEXT PRIMARY KEY, v TEXT NOT NULL, rev TEXT NOT NULL)'),
      env.DB.prepare('CREATE TABLE IF NOT EXISTS fotos (id TEXT PRIMARY KEY, mime TEXT NOT NULL, b64 TEXT NOT NULL, criado TEXT NOT NULL)'),
    ]);
    // coluna da foto de comprovação (bancos criados antes dela)
    try { await env.DB.prepare('ALTER TABLE checks ADD COLUMN foto TEXT').run(); } catch (e) { /* já existe */ }
    ready = true;
  }
  return env.DB;
}
export const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});
export const cleanName = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60);
export const validSid = v => typeof v === 'string' && /^[A-Za-z0-9-]{3,80}$/.test(v);
