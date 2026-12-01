CREATE TABLE IF NOT EXISTS parties (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, category TEXT NOT NULL, world TEXT NOT NULL,
 title TEXT NOT NULL, place TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', language TEXT NOT NULL,
 nick TEXT NOT NULL, level INTEGER NOT NULL, job TEXT NOT NULL, wanted TEXT NOT NULL,
 min_level INTEGER NOT NULL, max_level INTEGER NOT NULL, capacity INTEGER NOT NULL CHECK(capacity BETWEEN 2 AND 6),
 channel INTEGER NOT NULL DEFAULT 0, starts_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed','expired')),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS parties_open ON parties(status, world, expires_at);
CREATE INDEX IF NOT EXISTS parties_owner ON parties(owner, created_at);
CREATE TABLE IF NOT EXISTS party_members (
 id TEXT PRIMARY KEY, party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL, nick TEXT NOT NULL, level INTEGER NOT NULL, job TEXT NOT NULL,
 language TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','left')),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(party_id,user_id)
);
CREATE INDEX IF NOT EXISTS party_members_user ON party_members(user_id, created_at);
CREATE INDEX IF NOT EXISTS party_members_party ON party_members(party_id,status);
-- The final slot is protected even when two approval requests arrive together.
CREATE TRIGGER IF NOT EXISTS party_accept_guard BEFORE UPDATE OF status ON party_members
WHEN NEW.status='accepted' AND OLD.status!='accepted'
BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM parties p WHERE p.id=NEW.party_id AND p.status='open'
   AND p.expires_at>CAST(strftime('%s','now') AS INTEGER)*1000
   AND (SELECT COUNT(*) FROM party_members m WHERE m.party_id=p.id AND m.status='accepted')<p.capacity-1)
 THEN RAISE(ABORT,'party_unavailable') END;
END;
