import type { Env } from '../index';
import { runChecks } from '../lib/checks.ts';
import { allow } from '../lib/ratelimit';
import { FetchError, parsePublicUrl, safeFetch } from '../lib/safeFetch.ts';
import { MAX_COVER_BYTES, sniffImage } from '../lib/upload.ts';

export const CATEGORIES = ['動作', '益智', '策略', '休閒', '角色扮演', '其他'];
export const AGES = ['普', '護', '輔12', '輔15'];
const TERMS_VERSION = '1';
export const MAX_TITLE = 30;
const MAX_SUMMARY = 60;
const MAX_FORM_BYTES = MAX_COVER_BYTES + 64 * 1024;
const TOKEN_LENGTH = 12;
// 32 個字，拿掉容易看錯的 0 O 1 I
const TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // gitleaks:allow（字元表，不是金鑰）
const TOKEN_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const SUBMITS_PER_HOUR = 5;
const MAX_TITLE_PAGE_BYTES = 10 * 1024 * 1024;
// 作者沒填時用的值；分級取保守值
export const DEFAULT_CATEGORY = '其他';
export const DEFAULT_AGE = '輔12';
export const DEFAULT_COVER = '/default-cover.png';
const VERIFIES_PER_HOUR = 10;

const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** 沒填名稱時用網頁的 <title>，抓不到就用網域。 */
export async function pageTitle(url: URL): Promise<string> {
  try {
    const page = await safeFetch(url, MAX_TITLE_PAGE_BYTES, 3);
    const found = new TextDecoder().decode(page.body).match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
    if (found) return found.slice(0, MAX_TITLE);
  } catch {
    // 打不開的頁面會在驗證時被擋下
  }
  return url.hostname.slice(0, MAX_TITLE);
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_LENGTH));
  return [...bytes].map((b) => TOKEN_ALPHABET[b % TOKEN_ALPHABET.length]).join('');
}

export async function submit(request: Request, env: Env): Promise<Response> {
  const length = Number(request.headers.get('content-length') ?? NaN);
  if (!(length <= MAX_FORM_BYTES)) return fail('資料太大，封面請小於 1 MB', 413);
  if (!(await allow(env, request, 'submit', SUBMITS_PER_HOUR))) return fail('提交太頻繁，請稍後再試', 429);

  const form = await request.formData().catch(() => null);
  if (!form) return fail('表單格式不對');
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value.trim() : '';
  };

  if (text('agree') !== 'yes') return fail('請勾選授權與上架條款');
  let title = text('title');
  const summary = text('summary');
  const category = text('category') || DEFAULT_CATEGORY;
  const age = text('age') || DEFAULT_AGE;
  if (title.length > MAX_TITLE) return fail(`名稱最多 ${MAX_TITLE} 字`);
  if (summary.length > MAX_SUMMARY) return fail(`介紹最多 ${MAX_SUMMARY} 字`);
  if (!CATEGORIES.includes(category)) return fail('分類不對');
  if (!AGES.includes(age)) return fail('分級不對');

  let url: URL;
  try {
    url = parsePublicUrl(text('url'), new URL(request.url).hostname);
  } catch (error) {
    return fail(error instanceof FetchError ? error.message : '網址不對');
  }

  const cover = form.get('cover') as unknown as File | string | null;
  const uploaded = cover && typeof cover !== 'string' && cover.size > 0 ? cover : null;
  if (uploaded && uploaded.size > MAX_COVER_BYTES) return fail('封面請小於 1 MB');
  const source = uploaded ?? (await env.ASSETS.fetch(new URL(DEFAULT_COVER, request.url)));
  const bytes = new Uint8Array(await source.arrayBuffer());
  const image = sniffImage(bytes);
  if (!image) return fail('封面只收 JPG、PNG、WebP');

  const taken = await env.DB.prepare(`SELECT 1 FROM games WHERE url = ?1 AND status <> 'pending_verify'`)
    .bind(url.toString())
    .first();
  if (taken) return fail('這個網址已經提交過', 409);

  if (!title) title = await pageTitle(url);

  const id = crypto.randomUUID();
  const coverKey = `${id}.${image.ext}`;
  const token = newToken();
  const now = Date.now();
  const expiresAt = now + TOKEN_TTL_MS;
  await env.COVERS.put(coverKey, bytes, { httpMetadata: { contentType: image.type } });
  await env.DB.prepare(
    `INSERT INTO games(id, url, title, summary, category, age, cover_key, token,
                       token_expires_at, terms_version, agreed_at, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)`,
  )
    .bind(id, url.toString(), title, summary, category, age, coverKey, token, expiresAt, TERMS_VERSION, now)
    .run();
  return Response.json({ id, token, expiresAt }, { status: 201 });
}

export async function verify(id: string, request: Request, env: Env): Promise<Response> {
  if (!(await allow(env, request, 'verify', VERIFIES_PER_HOUR))) return fail('驗證太頻繁，請稍後再試', 429);
  const game = await env.DB.prepare('SELECT url, token, token_expires_at, status FROM games WHERE id = ?1')
    .bind(id)
    .first<{ url: string; token: string; token_expires_at: number; status: string }>();
  if (!game) return fail('找不到這筆提交', 404);
  if (game.status !== 'pending_verify') return fail('這筆已經驗證過', 409);
  if (Date.now() > game.token_expires_at) return fail('驗證碼已失效，請重新提交', 410);

  const checks = await runChecks(new URL(game.url), game.token);
  const passed = checks.length > 0 && checks.every((check) => check.ok);
  if (passed) {
    try {
      await env.DB.prepare(
        `UPDATE games SET status = 'pending_review', verified_at = ?2, last_checked_at = ?2
          WHERE id = ?1 AND status = 'pending_verify'`,
      )
        .bind(id, Date.now())
        .run();
    } catch {
      return fail('這個網址已經提交過', 409);
    }
  }
  return Response.json({ passed, status: passed ? 'pending_review' : 'pending_verify', checks });
}
