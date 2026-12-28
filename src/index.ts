import { submit, verify } from './routes/author';
import { listGames, getCover } from './routes/public';

export interface Env {
  DB: D1Database;
  COVERS: R2Bucket;
  IP_HASH_SALT: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET') {
      if (url.pathname === '/api/games') return listGames(url, env);
      if (url.pathname.startsWith('/covers/')) {
        return getCover(url.pathname.slice('/covers/'.length), env);
      }
    }
    if (request.method === 'POST') {
      if (url.pathname === '/api/submissions') return submit(request, env);
      const match = url.pathname.match(/^\/api\/submissions\/([0-9a-f-]{36})\/verify$/);
      if (match) return verify(match[1]!, request, env);
    }
    return Response.json({ error: '找不到' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
