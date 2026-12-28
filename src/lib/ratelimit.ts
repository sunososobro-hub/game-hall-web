import type { Env } from '../index';

const HOUR_SECONDS = 3600;

/** 每個 IP 在一段時間內的次數限制；只存加鹽雜湊，不存 IP。 */
export async function allow(
  env: Env,
  request: Request,
  action: string,
  limit: number,
  windowSeconds = HOUR_SECONDS,
): Promise<boolean> {
  if (!env.IP_HASH_SALT) throw new Error('IP_HASH_SALT 未設定');
  const ip = request.headers.get('cf-connecting-ip') ?? 'local';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.IP_HASH_SALT + ip));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const now = Math.floor(Date.now() / 1000);
  const bucket = Math.floor(now / windowSeconds);
  await env.DB.prepare('DELETE FROM rate_limits WHERE expires_at < ?1').bind(now).run();
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits(key, count, expires_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET count = count + 1
     RETURNING count`,
  )
    .bind(`${action}:${hash}:${bucket}`, (bucket + 1) * windowSeconds)
    .first<{ count: number }>();
  return (row?.count ?? limit + 1) <= limit;
}
