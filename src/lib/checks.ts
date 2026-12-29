import { FetchError, safeFetch } from './safeFetch.ts';

export const VERIFY_FILE = 'game-verify.txt';
const MAX_PAGE_BYTES = 10 * 1024 * 1024;
const MAX_VERIFY_BYTES = 1024;
const MAX_PAGE_REDIRECTS = 3;

export interface Check {
  name: string;
  ok: boolean;
  message: string;
}

const failure = (name: string, error: unknown): Check => ({
  name,
  ok: false,
  message: error instanceof FetchError ? error.message : '檢查失敗',
});

/** 先檢查入口頁，再抓同一層的驗證檔。token 空字串＝管理者代上架，不查驗證檔。 */
export async function runChecks(gameUrl: URL, token: string): Promise<Check[]> {
  let pageUrl: URL;
  try {
    const page = await safeFetch(gameUrl, MAX_PAGE_BYTES, MAX_PAGE_REDIRECTS);
    if (!page.contentType.toLowerCase().startsWith('text/html')) {
      throw new FetchError('打開的不是網頁');
    }
    pageUrl = page.url;
  } catch (error) {
    return [failure('遊戲頁面', error)];
  }
  const checks: Check[] = [{ name: '遊戲頁面', ok: true, message: '打得開' }];
  if (!token) return checks;
  try {
    const file = await safeFetch(new URL(VERIFY_FILE, pageUrl), MAX_VERIFY_BYTES, 0);
    const matched = new TextDecoder().decode(file.body).trim() === token;
    checks.push({ name: '驗證檔', ok: matched, message: matched ? '內容相符' : '內容不符' });
  } catch (error) {
    checks.push(failure('驗證檔', error));
  }
  return checks;
}
