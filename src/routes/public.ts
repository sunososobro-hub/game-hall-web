import type { Env } from '../index';

const LIST_LIMIT = 200;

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
