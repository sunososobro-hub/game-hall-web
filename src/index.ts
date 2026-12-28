import { recheck } from './cron';
import { admin } from './routes/admin';
import { submit, verify } from './routes/author';
import { click, getCover, listGames, report } from './routes/public';

export interface Env {
  DB: D1Database;
  COVERS: R2Bucket;
  ASSETS: Fetcher;
  IP_HASH_SALT: string;
  ADMIN_PASSWORD: string;
  SESSION_SECRET: string;
}

// 整合投稿頁在夜市網域，只開放它跨網域送件和驗證
const SUBMIT_ORIGIN = 'https://game.jovenven.com';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const response = await route(url, request, env);
    if (url.pathname.startsWith('/api/submissions') && request.headers.get('origin') === SUBMIT_ORIGIN) {
      response.headers.set('access-control-allow-origin', SUBMIT_ORIGIN);
      response.headers.set('vary', 'origin');
    }
    return response;
  },
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    await recheck(env);
  },
} satisfies ExportedHandler<Env>;

async function route(url: URL, request: Request, env: Env): Promise<Response> {
  if (url.pathname.startsWith('/admin/')) return admin(url, request, env);
  if (request.method === 'GET') {
    if (url.pathname === '/api/games') return listGames(url, env);
    if (url.pathname.startsWith('/covers/')) {
      return getCover(url.pathname.slice('/covers/'.length), env);
    }
  }
  if (request.method === 'POST') {
    if (url.pathname === '/api/submissions') return submit(request, env);
    const match = url.pathname.match(/^\/api\/(submissions|games)\/([0-9a-f-]{36})\/(verify|click|report)$/);
    if (match) {
      const [, group, id, action] = match;
      if (group === 'submissions' && action === 'verify') return verify(id!, request, env);
      if (group === 'games' && action === 'click') return click(id!, request, env);
      if (group === 'games' && action === 'report') return report(id!, request, env);
    }
  }
  return Response.json({ error: '找不到' }, { status: 404 });
}
