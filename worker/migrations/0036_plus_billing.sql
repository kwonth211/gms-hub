-- Payment state is server owned. Account settings never grant Plus access.
CREATE TABLE IF NOT EXISTS plus_customers (
 user_id TEXT PRIMARY KEY, customer_key TEXT NOT NULL UNIQUE,
 billing_key TEXT, billing_test INTEGER NOT NULL DEFAULT 1, renew INTEGER NOT NULL DEFAULT 0, next_at INTEGER,
 retry_at INTEGER, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS plus_orders (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, method TEXT NOT NULL,
 amount REAL NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
 payment_key TEXT UNIQUE, created INTEGER NOT NULL, expires INTEGER NOT NULL,
 period_start INTEGER, period_end INTEGER, locked_until INTEGER NOT NULL DEFAULT 0,
 consent TEXT NOT NULL, test INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS plus_orders_user ON plus_orders(user_id,period_end);
CREATE INDEX IF NOT EXISTS plus_orders_pending ON plus_orders(status,created);

CREATE UNIQUE INDEX IF NOT EXISTS plus_one_open_order ON plus_orders(user_id) WHERE status IN ('pending','processing');
