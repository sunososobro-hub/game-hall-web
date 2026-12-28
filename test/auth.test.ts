import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionCookie, SESSION_TTL_SECONDS, validSession } from '../src/lib/auth.ts';

test('登入 cookie：正確可過，竄改、換密鑰、過期都不過', async () => {
  const cookie = (await sessionCookie('secret', 0)).split(';')[0]!;
  assert.equal(await validSession('secret', cookie, 1000), true);
  assert.equal(await validSession('other', cookie, 1000), false);
  assert.equal(await validSession('secret', `${cookie}0`, 1000), false);
  assert.equal(await validSession('secret', cookie, (SESSION_TTL_SECONDS + 1) * 1000), false);
});
