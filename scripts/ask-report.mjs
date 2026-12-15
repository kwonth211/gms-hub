// AI 질문 report (owner 2026-12-15 "AI 집계 제대로 되는지 보고 버그 있는지도"): reads the worker's ask_log and ask_usage
// tables (small, indexed by time) and prints counts per day, result, intent, the questions that failed, and usage vs log.
//   node scripts/ask-report.mjs [days=7]
import { execFileSync } from 'node:child_process';
const days = Number(process.argv[2] || 7), since = Date.now() - days * 864e5;
const q = (sql) => JSON.parse(execFileSync('npx', ['-y', 'wrangler@3.114.0', 'd1', 'execute', 'gms-hub-votes', '--remote', '--json', '--command', sql],
  { cwd: new URL('../worker/', import.meta.url).pathname, env: { ...process.env, CLOUDFLARE_API_TOKEN: '' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].results;
try { q('SELECT 1 FROM ask_log LIMIT 1'); } catch { console.log('아직 질문 기록이 없어요 (ask_log는 배포 뒤 첫 질문 때 만들어져요).'); process.exit(0); }
const OWNER = '1565320831897309184';
const day = "strftime('%Y-%m-%d', at / 1000 + 9 * 3600, 'unixepoch')";
console.log('== 날짜별 (KST) 질문 · 사람 · 사장님 제외 질문');
console.table(q(`SELECT ${day} d, COUNT(*) n, COUNT(DISTINCT user_id) people, SUM(user_id != '${OWNER}') not_owner, SUM(repeat) repeats, ROUND(AVG(ms)) avg_ms FROM ask_log WHERE at > ${since} GROUP BY d ORDER BY d`));
console.log('== 결과별 / 질문 종류별');
console.table(q(`SELECT result, COUNT(*) n FROM ask_log WHERE at > ${since} GROUP BY result ORDER BY n DESC`));
console.table(q(`SELECT intent, COUNT(*) n, SUM(result = 'ok') ok FROM ask_log WHERE at > ${since} GROUP BY intent ORDER BY n DESC`));
console.log('== 실패하거나 못 찾은 질문 (버그 후보)');
console.table(q(`SELECT ${day} d, lang, intent, result, q, answer FROM ask_log WHERE at > ${since} AND (result != 'ok' OR answer LIKE '%못 찾%' OR answer LIKE '%not find%' OR answer LIKE '%Nothing found%') ORDER BY at DESC LIMIT 40`));
console.log('== 횟수 집계 확인: ask_usage(차감) vs ask_log(차감 대상: ok·item, 반복 아님)');
console.table(q(`SELECT u.day, u.user_id = '${OWNER}' owner, SUM(u.n) usage, (SELECT COUNT(*) FROM ask_log l WHERE ${day.replace(/at/g, 'l.at')} = u.day AND l.user_id = u.user_id AND l.result IN ('ok', 'item') AND l.repeat = 0) logged FROM ask_usage u WHERE u.day >= '${new Date(since + 9 * 3600e3).toISOString().slice(0, 10)}' GROUP BY u.day, u.user_id ORDER BY u.day`));
console.log('== 최근 질문 20개');
console.table(q(`SELECT strftime('%m-%d %H:%M', at / 1000 + 9 * 3600, 'unixepoch') t, user_id = '${OWNER}' owner, lang, follow, intent, result, q FROM ask_log ORDER BY at DESC LIMIT 20`));
