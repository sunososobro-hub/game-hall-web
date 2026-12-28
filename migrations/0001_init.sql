CREATE TABLE games (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('動作','益智','策略','休閒','角色扮演','其他')),
  age TEXT NOT NULL CHECK (age IN ('普','護','輔12','輔15')),
  cover_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_verify'
    CHECK (status IN ('pending_verify','pending_review','listed','delisted','taken_down')),
  token TEXT NOT NULL,
  token_expires_at INTEGER NOT NULL,
  terms_version TEXT NOT NULL,
  agreed_at INTEGER NOT NULL,
  verified_at INTEGER,
  last_checked_at INTEGER,
  fail_count INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
-- 只有通過驗證的網址才佔位，避免別人先送件卡住作者
CREATE UNIQUE INDEX games_url_verified ON games(url) WHERE status <> 'pending_verify';
CREATE INDEX games_list ON games(status, clicks DESC);
CREATE INDEX games_recheck ON games(status, last_checked_at);

CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  reason TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  resolved_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
