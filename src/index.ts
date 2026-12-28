import { listGames, getCover } from './routes/public';

export interface Env {
  DB: D1Database;
  COVERS: R2Bucket;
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
    return Response.json({ error: '找不到' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
