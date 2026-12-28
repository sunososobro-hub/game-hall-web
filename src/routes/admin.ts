import type { Env } from '../index';
import { sameSecret, sessionCookie, validSession } from '../lib/auth.ts';
import { allow } from '../lib/ratelimit';

const LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const MAX_LOGIN_BYTES = 1024;
const ROW_LIMIT = 200;

// 動作：[可以從哪些狀態, 變成什麼狀態]
const ACTIONS: Record<string, [string[], string]> = {
  approve: [['pending_review'], 'listed'],
  takedown: [['pending_review', 'listed', 'delisted'], 'taken_down'],
  restore: [['taken_down'], 'listed'],
};

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function admin(url: URL, request: Request, env: Env): Promise<Response> {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return fail('後台尚未設定密碼', 503);
  const post = request.method === 'POST';
  // 擋跨站送出
  if (post && request.headers.get('origin') !== url.origin) return fail('來源不符', 403);

  if (post && url.pathname === '/admin/login') return login(request, env);
  if (!(await validSession(env.SESSION_SECRET, request.headers.get('cookie') ?? ''))) return fail('請先登入', 401);

  if (request.method === 'GET' && url.pathname === '/admin/overview') return overview(env);

  const game = url.pathname.match(/^\/admin\/games\/([0-9a-f-]{36})\/(approve|takedown|restore)$/);
  if (post && game) {
    const [from, to] = ACTIONS[game[2]!]!;
    const marks = from.map((_, i) => `?${i + 3}`).join(',');
    const result = await env.DB.prepare(`UPDATE games SET status = ?2, fail_count = 0 WHERE id = ?1 AND status IN (${marks})`)
      .bind(game[1], to, ...from)
      .run();
    return result.meta.changes ? Response.json({ ok: true }) : fail('目前狀態不能這樣做', 409);
  }

  const report = url.pathname.match(/^\/admin\/reports\/([0-9a-f-]{36})\/resolve$/);
  if (post && report) {
    await env.DB.prepare('UPDATE reports SET resolved_at = ?2 WHERE id = ?1').bind(report[1], Date.now()).run();
    return Response.json({ ok: true });
  }
  return fail('找不到', 404);
}

async function login(request: Request, env: Env): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (!(length <= MAX_LOGIN_BYTES)) return fail('內容太長', 413);
  if (!(await allow(env, request, 'login', LOGIN_ATTEMPTS, LOGIN_WINDOW_SECONDS))) {
    return fail('嘗試太多次，請 15 分鐘後再試', 429);
  }
  const body = await request.json<{ password?: unknown }>().catch(() => null);
  if (typeof body?.password !== 'string' || !(await sameSecret(body.password, env.ADMIN_PASSWORD))) {
    return fail('密碼不對', 401);
  }
  return Response.json({ ok: true }, { headers: { 'set-cookie': await sessionCookie(env.SESSION_SECRET) } });
}

async function overview(env: Env): Promise<Response> {
  const games = await env.DB.prepare(
    `SELECT id, url, title, summary, category, age, status FROM games
      WHERE status <> 'pending_verify'
      ORDER BY status = 'pending_review' DESC, created_at DESC LIMIT ?1`,
  )
    .bind(ROW_LIMIT)
    .all();
  const reports = await env.DB.prepare(
    `SELECT r.id, r.game_id, r.reason, r.detail, g.title FROM reports r JOIN games g ON g.id = r.game_id
      WHERE r.resolved_at IS NULL ORDER BY r.created_at DESC LIMIT ?1`,
  )
    .bind(ROW_LIMIT)
    .all();
  return Response.json({ games: games.results, reports: reports.results });
}
