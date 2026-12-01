-- Anonymous 30-minute sessions. No IP, account name, search text or payment credentials.
CREATE TABLE IF NOT EXISTS journey_sessions (
 id TEXT PRIMARY KEY, day TEXT NOT NULL, created INTEGER NOT NULL,
 source TEXT NOT NULL, medium TEXT NOT NULL, campaign TEXT NOT NULL,
 landing TEXT NOT NULL, lang TEXT NOT NULL, device TEXT NOT NULL,
 visit INTEGER NOT NULL DEFAULT 0, market INTEGER NOT NULL DEFAULT 0,
 alert_start INTEGER NOT NULL DEFAULT 0, login_start INTEGER NOT NULL DEFAULT 0,
 login_complete INTEGER NOT NULL DEFAULT 0, alert_saved INTEGER NOT NULL DEFAULT 0,
 delivered INTEGER NOT NULL DEFAULT 0, pricing INTEGER NOT NULL DEFAULT 0,
 checkout INTEGER NOT NULL DEFAULT 0, error INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS journey_day ON journey_sessions(day);
-- Private link used only to mark a real matching DM. Never returned by reporting APIs.
CREATE TABLE IF NOT EXISTS alert_journeys (
 user_id TEXT NOT NULL, item INTEGER NOT NULL, journey_id TEXT NOT NULL,
 PRIMARY KEY(user_id,item)
);
