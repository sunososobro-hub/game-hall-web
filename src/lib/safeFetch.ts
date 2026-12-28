// 抓使用者提供的網址：只走 https、擋內網名稱、限制轉址、時間與大小。
export const FETCH_TIMEOUT_MS = 8_000;
export const MAX_URL_LENGTH = 500;

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export class FetchError extends Error {}

export function parsePublicUrl(raw: string, ownHost = ''): URL {
  if (raw.length > MAX_URL_LENGTH) throw new FetchError('網址太長');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchError('網址格式不對');
  }
  if (url.protocol !== 'https:') throw new FetchError('只收 https 網址');
  if (url.username || url.password) throw new FetchError('網址不可帶帳號密碼');
  if (url.port) throw new FetchError('只接受預設的 443 連接埠');
  const host = url.hostname.replace(/\.$/, '');
  if (IPV4.test(host) || host.startsWith('[')) throw new FetchError('不接受 IP 位址');
  if (!host.includes('.') || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new FetchError('不接受內部網路名稱');
  }
  if (host === ownHost) throw new FetchError('不可提交本站網址');
  url.hash = '';
  return url;
}

export interface Fetched {
  url: URL;
  contentType: string;
  body: Uint8Array;
}

async function readLimited(response: Response, maxBytes: number): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new FetchError('檔案太大');
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/** 只跟隨同一個網域的轉址；maxRedirects = 0 代表任何轉址都失敗。 */
export async function safeFetch(start: URL, maxBytes: number, maxRedirects: number): Promise<Fetched> {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let url = start;
  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const response = await fetch(url.toString(), { redirect: 'manual', signal });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        const location = response.headers.get('location');
        if (!location || hop === maxRedirects) throw new FetchError('轉址次數過多或不允許轉址');
        const next = parsePublicUrl(new URL(location, url).toString());
        if (next.hostname !== start.hostname) throw new FetchError('轉址到別的網域');
        url = next;
        continue;
      }
      if (response.status !== 200) {
        await response.body?.cancel();
        throw new FetchError(`伺服器回應 ${response.status}`);
      }
      return {
        url,
        contentType: response.headers.get('content-type') ?? '',
        body: await readLimited(response, maxBytes),
      };
    }
  } catch (error) {
    if (error instanceof FetchError) throw error;
    throw new FetchError('連不上或逾時');
  }
  throw new FetchError('轉址次數過多');
}
