-- Anonymous, short-lived funnel sessions. Financial totals always come from server-verified orders.
CREATE TABLE IF NOT EXISTS plus_funnel (
 id TEXT PRIMARY KEY, day TEXT NOT NULL, created INTEGER NOT NULL,
 source TEXT NOT NULL, device TEXT NOT NULL, lang TEXT NOT NULL,
 click INTEGER NOT NULL DEFAULT 0, impression INTEGER NOT NULL DEFAULT 0, preview INTEGER NOT NULL DEFAULT 0,
 pricing INTEGER NOT NULL DEFAULT 0, compare INTEGER NOT NULL DEFAULT 0,
 checkout INTEGER NOT NULL DEFAULT 0, error INTEGER NOT NULL DEFAULT 0,
 limit_hit INTEGER NOT NULL DEFAULT 0, shop INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS plus_funnel_day ON plus_funnel(day);
CREATE TABLE IF NOT EXISTS plus_order_attribution (
 order_id TEXT PRIMARY KEY, funnel_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS plus_order_attribution_funnel ON plus_order_attribution(funnel_id);
CREATE INDEX IF NOT EXISTS plus_funnel_created ON plus_funnel(created);
