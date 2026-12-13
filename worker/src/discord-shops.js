// #🏪지금-열린-상점-shops (owner 2026-12-13: "디코에 채널 추가도 좋다"): every shop uploaded with Shop Scan gets a card
// in the Discord channel, so members see live shops and want theirs there too. Runs on the 15-minute cron from the
// scan-shops snapshot (no extra listing reads). A shop scanned again 3+ hours later is posted again (old card removed);
// cards of shops gone from the 24-hour list are deleted, so the channel only shows shops open now.
// State: snapshots 'discord-open-shops' = { "<seller>|<ch>|<room>": { id, at } }.
const bot = (env, method, path, body) => fetch(`https://discord.com/api/v10${path}`, { method, headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
const nf = (n) => Number(n).toLocaleString('ko-KR');
const REPOST_H = 3, MAX_NEW = 5;

export function shopCard(s, nameOf) {
  const open = s.items.filter((i) => !i[3]);
  const lines = open.slice(0, 8).map(([id, price, qty]) => `• ${nameOf(id, 'ko') || nameOf(id, 'en') || `#${id}`}${qty > 1 ? ` ×${qty}` : ''} — **${nf(price)}**${qty > 1 ? ' (개당)' : ''}`);
  if (open.length > 8) lines.push(`… 외 ${open.length - 8}개`);
  const url = `https://gms-hub.com/ko/trade/?shop=${encodeURIComponent(s.seller)}&utm_source=discord&utm_medium=open-shops`;
  return {
    embeds: [{
      title: `🏪 ${s.seller}의 상점`, url, color: 0x2fa36b,
      description: `${s.title ? `“${s.title}”\n` : ''}📍 **CH ${s.ch} · 자유시장 ${s.room}**${s.face?.level ? ` · Lv.${s.face.level}` : ''}\n\n${lines.join('\n') || '다 팔렸어요'}`,
      thumbnail: s.face?.photo ? { url: s.face.photo } : undefined,
      footer: { text: `귓말: /w ${s.seller} · 상점 스캔으로 올라온 상점` },
      timestamp: new Date(`${String(s.at).replace(' ', 'T')}Z`).toISOString(),
    }],
    components: [{ type: 1, components: [
      { type: 2, style: 5, label: '상점 열기', url },
      { type: 2, style: 5, label: '내 상점도 올리기', url: 'https://gms-hub.com/ko/tools/scan/?utm_source=discord&utm_medium=open-shops' }] }],
    allowed_mentions: { parse: [] }, flags: 4096,
  };
}

export async function openShopsToDiscord(env, data, nameOf) {
  const channel = env.DISCORD_SHOPS_CHANNEL;
  if (!env.DISCORD_BOT_TOKEN || !channel || !data?.shops) return false;
  const row = await env.DB.prepare("SELECT json FROM snapshots WHERE key = 'discord-open-shops'").first().catch(() => null);
  const state = row ? JSON.parse(row.json) : {};
  const live = new Map(data.shops.filter((s) => s.items.some((i) => !i[3])).map((s) => [`${s.seller}|${s.ch}|${s.room}`, s]));
  let changed = false;
  // Cards of shops no longer open.
  for (const [k, v] of Object.entries(state)) {
    if (live.has(k)) continue;
    const r = await bot(env, 'DELETE', `/channels/${channel}/messages/${v.id}`);
    if (r && (r.ok || r.status === 404)) { delete state[k]; changed = true; }
  }
  // New shops (oldest first, so the newest ends at the bottom), and shops scanned again REPOST_H hours later.
  const due = [...live.entries()].filter(([k, s]) => !state[k] || Date.parse(`${s.at.replace(' ', 'T')}Z`) - Date.parse(`${state[k].at.replace(' ', 'T')}Z`) >= REPOST_H * 3600000)
    .sort((a, b) => String(a[1].at).localeCompare(String(b[1].at))).slice(-MAX_NEW);
  for (const [k, s] of due) {
    if (state[k]) await bot(env, 'DELETE', `/channels/${channel}/messages/${state[k].id}`);
    const r = await bot(env, 'POST', `/channels/${channel}/messages`, shopCard(s, nameOf));
    if (!r?.ok) break;
    state[k] = { id: (await r.json()).id, at: s.at };
    changed = true;
  }
  if (changed) await env.DB.prepare("INSERT OR REPLACE INTO snapshots (key,json,at) VALUES ('discord-open-shops',?,datetime('now'))").bind(JSON.stringify(state)).run();
  return true;
}
