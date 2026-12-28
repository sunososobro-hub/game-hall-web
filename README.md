# game-hall-web

VenGame 的作者網頁、後台與 API（Cloudflare Workers + D1 + R2）。

目前進度：資料表、遊戲清單 API、封面讀取。提交、驗證、後台尚未完成。

## 本機執行

```bash
npm install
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
npm run deploy
```

## 金鑰

密碼與金鑰一律不提交。本機放 `.env`（範本是 `.env.example`），正式環境用 `npx wrangler secret put <名稱>`。

## 授權

程式碼採 MIT 授權。「VenGame」、「jovenven」名稱與 Logo 不在授權範圍內，未經同意不得使用。
