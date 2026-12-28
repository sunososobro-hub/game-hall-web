import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runChecks } from '../src/lib/checks.ts';
import { parsePublicUrl } from '../src/lib/safeFetch.ts';
import { sniffImage } from '../src/lib/upload.ts';

const html = () => new Response('<html></html>', { headers: { 'content-type': 'text/html' } });

function stub(routes: Record<string, () => Response>) {
  globalThis.fetch = (async (input: string) => routes[input]?.() ?? new Response('', { status: 404 })) as typeof fetch;
}

const passed = async (url: string) => (await runChecks(new URL(url), 'TOKEN')).every((c) => c.ok);

test('擋掉不安全的網址', () => {
  for (const url of [
    'http://a.com', 'https://127.0.0.1/', 'https://2130706433/', 'https://[::1]/', 'https://localhost/',
    'https://nas.local/', 'https://u:p@a.com/', 'https://a.com:8443/', 'https://self.example/',
  ]) {
    assert.throws(() => parsePublicUrl(url, 'self.example'), url);
  }
  assert.equal(parsePublicUrl('https://a.com/g/#x').toString(), 'https://a.com/g/');
});

test('驗證檔相符（容許結尾換行），同網域轉址可', async () => {
  stub({
    'https://a.com/g': () => new Response(null, { status: 301, headers: { location: '/g/' } }),
    'https://a.com/g/': html,
    'https://a.com/g/game-verify.txt': () => new Response('TOKEN\n'),
  });
  assert.equal(await passed('https://a.com/g'), true);
});

test('內容不符、轉到別網域、驗證檔轉址、太大都不過', async () => {
  stub({ 'https://a.com/': html, 'https://a.com/game-verify.txt': () => new Response('TOKENX') });
  assert.equal(await passed('https://a.com/'), false);
  stub({ 'https://a.com/': () => new Response(null, { status: 302, headers: { location: 'https://b.com/' } }) });
  assert.equal(await passed('https://a.com/'), false);
  stub({ 'https://a.com/': html, 'https://a.com/game-verify.txt': () => new Response(null, { status: 302, headers: { location: '/x' } }) });
  assert.equal(await passed('https://a.com/'), false);
  stub({ 'https://a.com/': html, 'https://a.com/game-verify.txt': () => new Response('x'.repeat(2000)) });
  assert.equal(await passed('https://a.com/'), false);
});

test('封面只認檔頭', () => {
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0]))?.ext, 'jpg');
  assert.equal(sniffImage(new TextEncoder().encode('<svg></svg>')), null);
});
