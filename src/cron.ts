import type { Env } from './index';
import { runChecks } from './lib/checks.ts';

// 免費方案每次最多 50 個 subrequest：每款約 6 個，一批 5 款
const BATCH = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const FAILS_TO_DELIST = 2;

export async function recheck(env: Env, now = Date.now()): Promise<void> {
  // 第一次失敗的上架遊戲 1 小時後重試，其他每天一次
  const due = await env.DB.prepare(
    `SELECT id, url, token, status, fail_count FROM games
      WHERE status IN ('listed','delisted')
        AND last_checked_at <= CASE WHEN status = 'listed' AND fail_count = 1 THEN ?1 ELSE ?2 END
      ORDER BY last_checked_at LIMIT ?3`,
  )
    .bind(now - RETRY_MS, now - DAY_MS, BATCH)
    .all<{ id: string; url: string; token: string; status: string; fail_count: number }>();

  for (const game of due.results) {
    const ok = (await runChecks(new URL(game.url), game.token)).every((check) => check.ok);
    const fails = ok ? 0 : game.fail_count + 1;
    let status = game.status;
    if (ok) status = 'listed';
    else if (fails >= FAILS_TO_DELIST) status = 'delisted';
    // 檢查期間被手動下架的不覆蓋
    await env.DB.prepare('UPDATE games SET status = ?2, fail_count = ?3, last_checked_at = ?4 WHERE id = ?1 AND status = ?5')
      .bind(game.id, status, fails, now, game.status)
      .run();
  }

  const expired = await env.DB.prepare(
    `SELECT id, cover_key FROM games WHERE status = 'pending_verify' AND token_expires_at < ?1 LIMIT ?2`,
  )
    .bind(now, BATCH)
    .all<{ id: string; cover_key: string }>();
  for (const row of expired.results) {
    await env.COVERS.delete(row.cover_key);
    await env.DB.prepare(`DELETE FROM games WHERE id = ?1 AND status = 'pending_verify'`).bind(row.id).run();
  }
}
