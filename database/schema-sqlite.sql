-- 簡單版的資料表，欄位和 PostgreSQL 版（schema.sql）相同；JSON 欄位存成文字，是非欄位存 0 或 1。
CREATE TABLE IF NOT EXISTS system_state (key TEXT PRIMARY KEY, value TEXT NOT NULL CHECK (json_valid(value))) STRICT;
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1), open_time TEXT NOT NULL, close_time TEXT NOT NULL,
  accepting INTEGER NOT NULL CHECK (accepting IN (0, 1)), point_rate INTEGER NOT NULL CHECK (point_rate BETWEEN 1 AND 1000),
  slot_capacity INTEGER NOT NULL DEFAULT 0 CHECK (slot_capacity BETWEEN 0 AND 200),
  CHECK (open_time < close_time)
) STRICT;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY CHECK (id > 0), username TEXT NOT NULL COLLATE NOCASE UNIQUE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('boss', 'customer')), points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
  provider TEXT NOT NULL, provider_id TEXT, salt TEXT, password_hash TEXT, created_at TEXT NOT NULL, no_show_cleared_at TEXT,
  CHECK (provider <> 'local' OR (salt IS NOT NULL AND password_hash IS NOT NULL)), UNIQUE (provider, provider_id)
) STRICT;
CREATE TABLE IF NOT EXISTS menu (
  id INTEGER PRIMARY KEY CHECK (id > 0), name TEXT NOT NULL, price INTEGER NOT NULL CHECK (price > 0),
  category TEXT NOT NULL, description TEXT NOT NULL, photo TEXT NOT NULL DEFAULT '', available INTEGER NOT NULL CHECK (available IN (0, 1)),
  option_groups TEXT NOT NULL CHECK (json_type(option_groups) = 'array'), sold_out_date TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS combos (
  id INTEGER PRIMARY KEY CHECK (id > 0), name TEXT NOT NULL, price INTEGER NOT NULL CHECK (price > 0),
  description TEXT NOT NULL, photo TEXT NOT NULL DEFAULT '', available INTEGER NOT NULL CHECK (available IN (0, 1)),
  items TEXT NOT NULL CHECK (json_type(items) = 'array')
) STRICT;
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY CHECK (id > 0), user_id INTEGER NOT NULL REFERENCES users(id), customer_name TEXT NOT NULL,
  items TEXT NOT NULL CHECK (json_type(items) = 'array'),
  subtotal INTEGER NOT NULL CHECK (subtotal >= 0), points_used INTEGER NOT NULL CHECK (points_used >= 0),
  total INTEGER NOT NULL CHECK (total >= 0), points_earned INTEGER NOT NULL CHECK (points_earned >= 0),
  pickup_time TEXT NOT NULL, order_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('待接單', '已接單', '製作完成', '已取餐', '已拒絕', '已取消')),
  number TEXT, reject_reason TEXT NOT NULL DEFAULT '', cancel_reason TEXT, rated INTEGER NOT NULL DEFAULT 0 CHECK (rated IN (0, 1)),
  created_at TEXT NOT NULL, history TEXT NOT NULL CHECK (json_type(history) = 'array'), remark TEXT NOT NULL DEFAULT '',
  requested_time TEXT, source TEXT NOT NULL DEFAULT 'online' CHECK (source IN ('online', 'pos')),
  dining TEXT CHECK (dining IN ('內用', '外帶')), pay_method TEXT CHECK (pay_method IN ('現金', '行動支付')),
  cash_received INTEGER CHECK (cash_received >= 0), request_key TEXT,
  no_show_at TEXT CHECK (no_show_at IS NULL OR status = '已取消'),
  CHECK (total = subtotal - points_used), UNIQUE (order_date, number)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS orders_request_key ON orders(user_id, request_key);
CREATE TABLE IF NOT EXISTS ratings (
  id INTEGER PRIMARY KEY CHECK (id > 0), order_id INTEGER NOT NULL REFERENCES orders(id), user_id INTEGER NOT NULL REFERENCES users(id),
  ref TEXT NOT NULL, stars INTEGER NOT NULL CHECK (stars BETWEEN 0 AND 5), comment TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (order_id, ref)
) STRICT;
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS photos (
  name TEXT PRIMARY KEY, content_type TEXT NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  data BLOB NOT NULL CHECK (length(data) BETWEEN 1 AND 2097152)
) STRICT;
