-- Guilds (2026-12-03, owner: "우리 사이트만으로 길드 운영 모집 관리 다 되게"). The worker also creates these tables on
-- first use (ensureGuildTables in worker/src/guilds.js), so the file is the record of the schema, not a step to run.
CREATE TABLE IF NOT EXISTS guilds (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, world TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE,
 language TEXT NOT NULL, focus TEXT NOT NULL DEFAULT '', intro TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL DEFAULT '',
 min_level INTEGER NOT NULL DEFAULT 1, questions TEXT NOT NULL DEFAULT '', discord TEXT NOT NULL DEFAULT '',
 webhook TEXT NOT NULL DEFAULT '', notice TEXT NOT NULL DEFAULT '', code TEXT NOT NULL,
 recruiting INTEGER NOT NULL DEFAULT 1, members INTEGER NOT NULL DEFAULT 1,
 region TEXT NOT NULL DEFAULT '', style TEXT NOT NULL DEFAULT '', adult INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS guilds_name ON guilds(world, name) WHERE status='active';
CREATE INDEX IF NOT EXISTS guilds_list ON guilds(status, recruiting, updated_at);
CREATE INDEX IF NOT EXISTS guilds_owner ON guilds(owner);
CREATE TABLE IF NOT EXISTS guild_members (
 id TEXT PRIMARY KEY, guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, user_id TEXT,
 nick TEXT NOT NULL COLLATE NOCASE, level INTEGER NOT NULL, job TEXT NOT NULL, rank INTEGER NOT NULL DEFAULT 3 CHECK(rank BETWEEN 0 AND 4),
 note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(guild_id, nick)
);
CREATE INDEX IF NOT EXISTS guild_members_user ON guild_members(user_id);
CREATE TABLE IF NOT EXISTS guild_apps (
 id TEXT PRIMARY KEY, guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, user_id TEXT NOT NULL,
 nick TEXT NOT NULL, level INTEGER NOT NULL, job TEXT NOT NULL, language TEXT NOT NULL, message TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','withdrawn')),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS guild_apps_guild ON guild_apps(guild_id, status);
CREATE INDEX IF NOT EXISTS guild_apps_user ON guild_apps(user_id, status);
CREATE TABLE IF NOT EXISTS guild_posts (
 id TEXT PRIMARY KEY, guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, author TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('notice','event')), title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
 place TEXT NOT NULL DEFAULT '', starts_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS guild_posts_guild ON guild_posts(guild_id, kind, created_at);
CREATE TABLE IF NOT EXISTS guild_rsvps (
 post_id TEXT NOT NULL REFERENCES guild_posts(id) ON DELETE CASCADE, member_id TEXT NOT NULL REFERENCES guild_members(id) ON DELETE CASCADE,
 answer TEXT NOT NULL CHECK(answer IN ('yes','maybe','no')), updated_at INTEGER NOT NULL, PRIMARY KEY(post_id, member_id)
);
CREATE TABLE IF NOT EXISTS guild_kills (
 id TEXT PRIMARY KEY, guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE, member_id TEXT NOT NULL, author TEXT NOT NULL,
 boss TEXT NOT NULL, channel INTEGER NOT NULL, killed_at INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS guild_kills_guild ON guild_kills(guild_id, killed_at);
