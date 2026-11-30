-- Provider references stay private; no phone numbers or raw webhook payloads are stored.
CREATE TABLE IF NOT EXISTS plus_provider_orders (
 order_id TEXT PRIMARY KEY,
 provider TEXT NOT NULL CHECK(provider IN ('payapp','paypal')),
 provider_id TEXT,
 checkout_url TEXT,
 nonce TEXT NOT NULL,
 create_started INTEGER NOT NULL DEFAULT 0,
 cancelled INTEGER NOT NULL DEFAULT 0,
 UNIQUE(provider,provider_id)
);
