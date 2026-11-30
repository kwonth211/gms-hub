import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
export function alertsEnv() {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of ['0011_discord_alerts.sql', '0016_discord_price_alerts.sql', '0025_accounts.sql', '0036_plus_billing.sql']) sqlite.exec(fs.readFileSync(new URL(`../../worker/migrations/${name}`, import.meta.url), 'utf8'));
  const DB = { prepare(sql, args = []) { return {
    bind: (...v) => DB.prepare(sql, v), all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
  }; } };
  return { sqlite, DB, DISCORD_CLIENT_SECRET: 'local-alert-tests-only' };
}
export function seedAlerts(env, user = '123456789') {
  const insert = env.sqlite.prepare('INSERT INTO discord_alerts(user_id,item,intent,price,dm_channel,sent_at,sent_price) VALUES(?,?,?,?,?,?,?)');
  insert.run(user,1082000,'sell',3000000,'local-dm','2026-11-29 10:20:00',2900000);
  insert.run(user,2070004,'buy',800000,'local-dm',null,null);
  insert.run(user,1472018,'any',null,null,null,null);
}
export const alertName = (id, lang) => ({1082000:lang==='ko'?'노가다 목장갑':'Work Gloves',2070004:lang==='ko'?'토비 표창':'Tobi Throwing Stars',1472018:lang==='ko'?'스틸 슬레인':'Steel Slain'}[id]);
