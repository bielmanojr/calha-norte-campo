// Cloudflare Pages: /privado/* só é entregue com a senha (mesmo código do Worker).
import worker from '../../src/worker.js';
export const onRequest = ({ request, env }) => worker.fetch(request, env);
