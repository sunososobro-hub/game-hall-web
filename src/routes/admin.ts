import type { Env } from '../index';
import { sameSecret, sessionCookie, validSession } from '../lib/auth.ts';
import { runChecks } from '../lib/checks.ts';
import { allow } from '../lib/ratelimit';
import { FetchError, parsePublicUrl } from '../lib/safeFetch.ts';
import { MAX_COVER_BYTES, sniffImage } from '../lib/upload.ts';
import { AGES, CATEGORIES, DEFAULT_AGE, DEFAULT_CATEGORY, DEFAULT_COVER, MAX_TITLE, pageTitle } from './author';

const LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const MAX_LOGIN_BYTES = 1024;
const ROW_LIMIT = 200;
const MAX_ADD_BYTES = MAX_COVER_BYTES + 64 * 1024;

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

  if (post && url.pathname === '/admin/games') return addGame(request, env);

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

/** 代上架：作者私下同意的遊戲，不用驗證檔，之後只複查打不打得開。 */
async function addGame(request: Request, env: Env): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (!(length <= MAX_ADD_BYTES)) return fail('資料太大，封面請小於 1 MB', 413);
  const form = await request.formData().catch(() => null);
  if (!form) return fail('表單格式不對', 400);
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value.trim() : '';
  };
  if (text('consent') !== 'yes') return fail('請確認作者已同意', 400);
  const category = text('category') || DEFAULT_CATEGORY;
  const age = text('age') || DEFAULT_AGE;
  if (!CATEGORIES.includes(category) || !AGES.includes(age)) return fail('分類或分級不對', 400);

  let gameUrl: URL;
  try {
    gameUrl = parsePublicUrl(text('url'), new URL(request.url).hostname);
  } catch (error) {
    return fail(error instanceof FetchError ? error.message : '網址不對', 400);
  }
  const taken = await env.DB.prepare(`SELECT 1 FROM games WHERE url = ?1 AND status <> 'pending_verify'`)
    .bind(gameUrl.toString())
    .first();
  if (taken) return fail('這個網址已經有了', 409);
  const failed = (await runChecks(gameUrl, '')).find((check) => !check.ok);
  if (failed) return fail(`${failed.name}：${failed.message}`, 400);

  const cover = form.get('cover') as unknown as File | string | null;
  const uploaded = cover && typeof cover !== 'string' && cover.size > 0 ? cover : null;
  if (uploaded && uploaded.size > MAX_COVER_BYTES) return fail('封面請小於 1 MB', 413);
  const source = uploaded ?? (await env.ASSETS.fetch(new URL(DEFAULT_COVER, request.url)));
  const bytes = new Uint8Array(await source.arrayBuffer());
  const image = sniffImage(bytes);
  if (!image) return fail('封面只收 JPG、PNG、WebP', 400);

  const title = text('title').slice(0, MAX_TITLE) || (await pageTitle(gameUrl));
  const id = crypto.randomUUID();
  const coverKey = `${id}.${image.ext}`;
  const now = Date.now();
  await env.COVERS.put(coverKey, bytes, { httpMetadata: { contentType: image.type } });
  await env.DB.prepare(
    `INSERT INTO games(id, url, title, summary, category, age, cover_key, status, token,
                       token_expires_at, terms_version, agreed_at, last_checked_at, created_at)
     VALUES (?1, ?2, ?3, '', ?4, ?5, ?6, 'listed', '', 0, 'admin', ?7, ?7, ?7)`,
  )
    .bind(id, gameUrl.toString(), title, category, age, coverKey, now)
    .run();
  return Response.json({ ok: true }, { status: 201 });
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
