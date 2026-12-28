import type { Env } from '../index';
import { allow } from '../lib/ratelimit';

const LIST_LIMIT = 200;
const REPORT_REASONS = ['無法遊玩', '不當內容', '侵權', '詐騙或惡意', '其他'];
const MAX_DETAIL = 500;
const MAX_REPORT_BYTES = 4 * 1024;
const REPORTS_PER_HOUR = 5;
const DAY_SECONDS = 24 * 60 * 60;

const listedGame = (env: Env, id: string) =>
  env.DB.prepare(`SELECT 1 FROM games WHERE id = ?1 AND status = 'listed'`).bind(id).first();

/** 同一 IP 對同一款遊戲每天只算一次。 */
export async function click(id: string, request: Request, env: Env): Promise<Response> {
  if (!(await listedGame(env, id))) return Response.json({ error: '找不到' }, { status: 404 });
  if (await allow(env, request, `click:${id}`, 1, DAY_SECONDS)) {
    await env.DB.prepare('UPDATE games SET clicks = clicks + 1 WHERE id = ?1').bind(id).run();
  }
  return new Response(null, { status: 204 });
}

export async function report(id: string, request: Request, env: Env): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (!(length <= MAX_REPORT_BYTES)) return Response.json({ error: '內容太長' }, { status: 413 });
  if (!(await allow(env, request, 'report', REPORTS_PER_HOUR))) {
    return Response.json({ error: '檢舉太頻繁，請稍後再試' }, { status: 429 });
  }
  const body = await request.json<{ reason?: unknown; detail?: unknown }>().catch(() => null);
  const reason = body?.reason;
  const detail = typeof body?.detail === 'string' ? body.detail.trim().slice(0, MAX_DETAIL) : '';
  if (typeof reason !== 'string' || !REPORT_REASONS.includes(reason)) {
    return Response.json({ error: '請選擇原因' }, { status: 400 });
  }
  if (!(await listedGame(env, id))) return Response.json({ error: '找不到' }, { status: 404 });
  await env.DB.prepare('INSERT INTO reports(id, game_id, reason, detail, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(crypto.randomUUID(), id, reason, detail, Date.now())
    .run();
  return Response.json({ ok: true }, { status: 201 });
}

export async function listGames(url: URL, env: Env): Promise<Response> {
  const category = url.searchParams.get('category');
  const { results } = await env.DB.prepare(
    `SELECT id, url, title, summary, category, age, cover_key, clicks
       FROM games
      WHERE status = 'listed' AND (?1 IS NULL OR category = ?1)
      ORDER BY clicks DESC, created_at DESC
      LIMIT ?2`,
  )
    .bind(category, LIST_LIMIT)
    .all<Record<string, string | number>>();

  return Response.json({
    games: results.map(({ cover_key, ...game }) => ({ ...game, cover: `/covers/${cover_key}` })),
  });
}

export async function getCover(key: string, env: Env): Promise<Response> {
  // 只公開已上架遊戲的封面
  const listed = await env.DB.prepare(
    `SELECT 1 FROM games WHERE cover_key = ?1 AND status = 'listed'`,
  )
    .bind(key)
    .first();
  const object = listed ? await env.COVERS.get(key) : null;
  if (!object) return new Response('找不到', { status: 404 });

  return new Response(object.body, {
    headers: {
      'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'x-content-type-options': 'nosniff',
      'cache-control': 'public, max-age=300',
    },
  });
}
