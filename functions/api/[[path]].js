// Cloudflare Pages: as rotas /api/* usam o mesmo código do Worker (src/worker.js).
import worker from '../../src/worker.js';
export const onRequest = ({ request, env }) => worker.fetch(request, env);
