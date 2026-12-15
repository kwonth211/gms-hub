// AI 질문 numbers for the owner's traffic dashboard (owner 2026-12-15: "ai 검색 얼마나 썼는지 어떤 검색어로 썼는지 표시").
// Reads ask_log (one row per question, worker/src/ask-price.js) for one KST day plus the last 14 days. Small table, time index.
const OWNER = '1565320831897309184';
export async function askMetrics(env, day, now = Date.now()) {
  const start = Date.parse(day + 'T00:00:00+09:00'), end = Math.min(start + 86400000, now);
  if (!Number.isFinite(start)) return { error: 'invalid day' };
  const all = async (sql, ...args) => (await env.DB.prepare(sql).bind(...args).all()).results;
  try {
    const has = await all("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ask_log'");
    if (!has.length) return { day, empty: true };
    const kday = "strftime('%Y-%m-%d', at / 1000 + 32400, 'unixepoch')";
    const [tot, byIntent, byResult, rows, daily] = await Promise.all([
      all(`SELECT COUNT(*) n, COUNT(DISTINCT user_id) people, SUM(user_id != ?) others, COUNT(DISTINCT CASE WHEN user_id != ? THEN user_id END) otherPeople, COUNT(DISTINCT CASE WHEN user_id LIKE 'g:%' THEN user_id END) guests, SUM(user_id LIKE 'g:%') guestQs,
        SUM(repeat) repeats, SUM(follow) follows, SUM(result = 'quota') quota, SUM(result NOT IN ('ok', 'quota')) failed, ROUND(AVG(CASE WHEN ms > 0 THEN ms END)) ms
        FROM ask_log WHERE at >= ? AND at < ?`, OWNER, OWNER, start, end),
      all('SELECT COALESCE(intent, \'-\') intent, COUNT(*) n, SUM(result = \'ok\') ok FROM ask_log WHERE at >= ? AND at < ? GROUP BY intent ORDER BY n DESC', start, end),
      all('SELECT result, COUNT(*) n FROM ask_log WHERE at >= ? AND at < ? GROUP BY result ORDER BY n DESC', start, end),
      all(`SELECT l.at, l.user_id = ? owner, l.user_id uid, COALESCE(a.name, '') name, l.lang, l.follow, l.intent, l.result, l.q, l.answer, l.repeat, l.ms
        FROM ask_log l LEFT JOIN accounts a ON a.id = l.user_id WHERE l.at >= ? AND l.at < ? ORDER BY l.at DESC LIMIT 200`, OWNER, start, end),
      all(`SELECT ${kday} day, COUNT(*) n, COUNT(DISTINCT user_id) people, SUM(user_id != ?) others, SUM(result NOT IN ('ok', 'quota')) failed
        FROM ask_log WHERE at >= ? GROUP BY day ORDER BY day DESC LIMIT 14`, OWNER, start - 13 * 86400000),
    ]);
    return { day, totals: tot[0], byIntent, byResult, rows, daily };
  } catch (e) { return { day, error: 'AI 질문 지표를 불러오지 못했어요.' }; }
}
