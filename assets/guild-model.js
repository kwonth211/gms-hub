// Guilds (2026-12-03): shared rules for the page (assets/guild.js), the worker (worker/src/guilds.js) and the tests.
// The game's five ranks, in its order. Rank 0 and 1 run the guild on the site (accept, roster, notices, events).
export const GUILD_RANKS = [
  {id:0, ko:'마스터', en:'Master'},
  {id:1, ko:'부마스터', en:'Officer'},
  {id:2, ko:'정예', en:'Veteran'},
  {id:3, ko:'길드원', en:'Member'},
  {id:4, ko:'신입', en:'Recruit'}
];
export const rankName = (r, ko = true) => (GUILD_RANKS[r] || GUILD_RANKS[3])[ko ? 'ko' : 'en'];
export const GUILD_FOCUS = [
  {id:'hunt', ko:'사냥', en:'Training', sprite:'/assets/monsters/45.gif'},
  {id:'boss', ko:'보스', en:'Bosses', sprite:'/assets/monsters/700000.gif'},
  {id:'pq', ko:'파티퀘스트', en:'Party quests', sprite:'/assets/monsters/32.gif'},
  {id:'social', ko:'친목', en:'Social', sprite:'/assets/monsters/22.gif'},
  {id:'trade', ko:'거래', en:'Trading', sprite:'/assets/monsters/8.gif'},
  {id:'newbie', ko:'초보 환영', en:'New players welcome', sprite:'/assets/monsters/3.gif'}
];
export const focusName = (id, ko = true) => GUILD_FOCUS.find((f) => f.id === id)?.[ko ? 'ko' : 'en'] || id;
// Where members play from and how hard they push (big-server guild posts lead with both: OCE, EU, KR in NA, casual).
export const GUILD_REGIONS = [
  {id:'kr', ko:'한국', en:'Korea'}, {id:'na', ko:'북미', en:'North America'}, {id:'eu', ko:'유럽', en:'Europe'},
  {id:'oce', ko:'오세아니아', en:'Oceania'}, {id:'asia', ko:'동남아·아시아', en:'SEA / Asia'}, {id:'global', ko:'시간대 무관', en:'All time zones'}
];
export const regionName = (id, ko = true) => GUILD_REGIONS.find((r) => r.id === id)?.[ko ? 'ko' : 'en'] || '';
export const GUILD_STYLES = [
  {id:'casual', ko:'느긋하게', en:'Casual'}, {id:'semi', ko:'적당히 열심히', en:'Semi-hardcore'}, {id:'hardcore', ko:'빡세게', en:'Hardcore'}
];
export const styleName = (id, ko = true) => GUILD_STYLES.find((r) => r.id === id)?.[ko ? 'ko' : 'en'] || '';
// Field bosses for the guild kill log (Kerning-style "who killed what, on which channel, how long ago").
export const GUILD_BOSSES = [
  {id:'700004', ko:'마노', en:'Mano'}, {id:'700007', ko:'스텀피', en:'Stumpy'}, {id:'700000', ko:'머쉬맘', en:'Mushmom'},
  {id:'700006', ko:'쉐이드', en:'Shade'}, {id:'700002', ko:'좀비 머쉬맘', en:'Zombie Mushmom'}, {id:'700003', ko:'썩은 머쉬맘', en:'Rotten Mushmom'},
  {id:'kingclang', ko:'킹 클랑', en:'King Clang'}, {id:'700001', ko:'주니어 발록', en:'Jr. Balrog'}
];
export const bossName = (id, ko = true) => GUILD_BOSSES.find((b) => b.id === id)?.[ko ? 'ko' : 'en'] || id;
export function validateKill(b, now = Date.now()) {
  return !!b && GUILD_BOSSES.some((x) => x.id === b.boss) && Number.isInteger(b.channel) && b.channel >= 1 && b.channel <= 40 &&
    Number.isSafeInteger(b.killedAt) && b.killedAt <= now + 60000 && b.killedAt >= now - 12 * 3600000;
}
export const GUILD_JOBS = ['warrior', 'mage', 'archer', 'thief', 'beginner'];
export const guildJobName = (id, ko = true) => ({warrior:ko?'전사':'Warrior', mage:ko?'마법사':'Magician', archer:ko?'궁수':'Bowman', thief:ko?'도적':'Thief', beginner:ko?'초보자':'Beginner'})[id] || id;
export const GUILD_LIMITS = {members:200, posts:40, pendingPerUser:5, pendingPerGuild:60, ownedPerUser:2};
export const canManage = (rank) => Number.isInteger(rank) && rank <= 1;
// Officers manage ranks below their own; the master manages everyone but themself.
export const canEditMember = (actorRank, targetRank) => canManage(actorRank) && targetRank > actorRank;

const plain = (s, max, min = 0) => typeof s === 'string' && s.trim().length >= min && s.trim().length <= max && !/[\u0000-\u0009\u000b-\u001f\u007f<>]/.test(s);
export const GUILD_NAME = /^[\p{L}\p{N}]{2,12}$/u;
export const DISCORD_INVITE = /^https:\/\/(?:discord\.gg|(?:www\.)?discord\.com\/invite)\/[A-Za-z0-9-]{2,32}$/;
export const DISCORD_WEBHOOK = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{15,22}\/[A-Za-z0-9_-]{40,100}$/;
export function validateCharacter(b) {
  return plain(b?.nick, 12, 2) && /^[\p{L}\p{N}_-]+$/u.test(b.nick.trim()) && Number.isInteger(b.level) && b.level >= 1 && b.level <= 200 && GUILD_JOBS.includes(b.job);
}
export function validateGuild(b, {create = false} = {}) {
  if (!b || typeof b !== 'object') return false;
  const focus = Array.isArray(b.focus) ? b.focus : null;
  return ['windia', 'zenith'].includes(b.world) && typeof b.name === 'string' && GUILD_NAME.test(b.name.trim()) &&
    ['ko', 'en', 'any'].includes(b.language) && !!focus && focus.length >= 1 && focus.length <= 4 && new Set(focus).size === focus.length && focus.every((f) => GUILD_FOCUS.some((x) => x.id === f)) &&
    plain(b.intro, 800, 10) && plain(b.hours, 40) && plain(b.questions, 200) && plain(b.notice ?? '', 300) &&
    Number.isInteger(b.minLevel) && b.minLevel >= 1 && b.minLevel <= 200 && typeof b.recruiting === 'boolean' &&
    (b.region === undefined || b.region === '' || GUILD_REGIONS.some((r) => r.id === b.region)) && (b.style === undefined || b.style === '' || GUILD_STYLES.some((r) => r.id === b.style)) && (b.adult === undefined || typeof b.adult === 'boolean') &&
    (b.discord === '' || DISCORD_INVITE.test(b.discord)) && (b.webhook === undefined || b.webhook === '' || b.webhook === 'keep' || DISCORD_WEBHOOK.test(b.webhook)) &&
    (!create || validateCharacter(b));
}
export function validateApplication(b) {
  return validateCharacter(b) && ['ko', 'en'].includes(b.lang) && plain(b.message ?? '', 400);
}
export function validatePost(b, now = Date.now()) {
  if (!b || !['notice', 'event'].includes(b.kind) || !plain(b.title, 60, 2) || !plain(b.body ?? '', 1000)) return false;
  if (b.kind === 'notice') return true;
  return plain(b.place ?? '', 60) && Number.isSafeInteger(b.startsAt) && b.startsAt >= now - 3600000 && b.startsAt <= now + 60 * 864e5;
}
export function selectGuilds(guilds, {world = '', language = '', focus = '', search = '', level = '', recruiting = true, region = '', style = ''} = {}) {
  const q = search.trim().toLocaleLowerCase(), lv = Number(level);
  return guilds.filter((g) => (!world || g.world === world) && (!language || g.language === language || g.language === 'any') &&
    (!focus || g.focus.includes(focus)) && (!q || [g.name, g.intro, g.hours].some((v) => String(v).toLocaleLowerCase().includes(q))) &&
    (!level || lv >= g.minLevel) && (!recruiting || g.recruiting) && (!region || g.region === region || g.region === 'global') && (!style || g.style === style))
    .sort((a, b) => Number(b.recruiting) - Number(a.recruiting) || b.updatedAt - a.updatedAt);
}
export const escapeGuild = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
// Text pasted into Discord must not turn player input into pings or formatting.
export const discordSafe = (v) => String(v ?? '').replace(/@/g, '＠').replace(/[<>`*_~|\\]/g, '').replace(/[\r\n]+/g, ' ').slice(0, 300);
export function guildShareText(g, {ko = true, url} = {}) {
  const world = g.world === 'windia' ? 'Windia' : 'Zenith';
  return [
    `[GMS Hub · ${ko ? '길드원 모집' : 'Guild recruiting'}] ${discordSafe(g.name)} · ${world}`,
    `${g.focus.map((f) => focusName(f, ko)).join(' · ')} · ${ko ? `${g.minLevel}레벨부터` : `Lv ${g.minLevel}+`} · ${g.members}/${GUILD_LIMITS.members}${g.region ? ` · ${regionName(g.region, ko)}` : ''}${g.style ? ` · ${styleName(g.style, ko)}` : ''}${g.adult ? ' · 18+' : ''}`,
    g.hours ? `${ko ? '주로 접속' : 'Active'}: ${discordSafe(g.hours)}` : '',
    discordSafe(g.intro).slice(0, 140),
    ko ? '링크에서 가입 신청 → 수락되면 게임에서 초대' : 'Apply via the link → get an in-game invite once accepted',
    url
  ].filter(Boolean).join('\n');
}
