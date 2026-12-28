# game-hall-web

VenGame 的作者網頁、後台與 API（Cloudflare Workers + D1 + R2）。

功能：遊戲清單、作者提交與驗證、後台審核（`/admin.html`）、檢舉、每日重查。

## 本機執行

```bash
npm install
cp .env.example .env               # 三個值都要填
npm test
npm run db:local
npm run dev
curl http://localhost:8787/api/games
```

## 部署

```bash
npx wrangler login
npx wrangler d1 create game-hall      # 把回傳的 id 填進 wrangler.jsonc
npx wrangler r2 bucket create game-hall-covers
npm run db:remote
npx wrangler secret put IP_HASH_SALT
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
npm run deploy
```

## 金鑰

密碼與金鑰一律不提交。本機放 `.env`（範本是 `.env.example`），正式環境用 `npx wrangler secret put <名稱>`。

## 授權

程式碼採 MIT 授權。「VenGame」、「jovenven」名稱與 Logo 不在授權範圍內，未經同意不得使用。
