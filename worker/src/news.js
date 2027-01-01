// Official Classic World notices (maintenance, updates, events, Cash Shop) for the home page: GET /news.
// The game's news list is public JSON; only the Classic World entries are kept, newest first, with a Korean title
// (rules for the formulaic ones, a hand-written table for the rest; anything else stays in English), a few lines on
// what it says (sum) and, for a maintenance that has not finished, its start and end times read from the notice body. Nothing is stored: the
// response is edge-cached for ten minutes (public-cache.js), so the list costs no D1 reads or writes.
const FEED = 'https://g.nexonstatic.com/maplestory/cms/v1/news';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const DATE = `${MONTH}\\.? (\\d{1,2})(?:, \\d{4})?`;
const mon = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;

// Titles the rules cannot write. Keyed by the notice id.
const KO = {
  49181: '12월 업데이트: 하스 앤 할로우 미리보기',
  d1573467690268627145: '커닝 파티퀘스트 Black Sack 잠시 제외',
  47857: '11월 18일 캐시샵 업데이트',
  48552: '11월 업데이트: 이벤트 안내',
  48256: '11월 업데이트: 포가튼 할로우 미리보기',
  48255: '11월 업데이트: 포가튼 할로우 패치 노트',
  47102: '클래식 월드 부채(Debt) 시스템 안내',
  46370: '글로벌 메이플스토리 클래식 월드 정식 출시',
  46800: '[완료] 10월 21일 정식 출시 점검',
  46506: '정식 출시 패치 노트',
  46362: '정식 출시 캐시샵 업데이트',
  46730: '확성기 레벨 제한 변경 안내',
  45490: '파운더스 액세스 시작',
  45819: '파운더스 액세스 캐시샵',
  45621: '파운더스 액세스 패치 노트',
  45385: '클래식 월드 자주 묻는 질문(FAQ)',
  d1572077114297942107: '정지 관련 안내: 신고를 많이 받는다고 자동 정지되지 않아요',
};
// What each notice says, in Korean, written by hand (the home list opens these). Maintenance notices get their time,
// version and compensation lines from the notice itself (maintPoints) and these are added after them. `link` is a page
// of ours on the same subject. A notice with no entry shows the feed's own one-line summary.
const KO_POINTS = {
  // Written by hand (2026-12-03): the December update preview. Our page /hearth-and-hollow/ has the details.
  49181: { en: ["Guilds arrive: a Guild Headquarters opens in Lith Harbor. Talk to Mariel at level 25+ to found one; 5 customisable ranks, up to 200 members, Guild Journal and Guild Chat, and emblems from Inky shown as a Guild Tag.", "New field boss King Clang on the shores of Florina Beach.", "Forgotten Hollow party quest The Road Home: escort Zelya home. Level 41+ and the quest Light for the Road; EXP per stage, potions, scrolls, furniture and unique gear at the end.", "Christmas in Happyville: tree decorating (up to 6 players), Rudolph's Horn and Red Nose quests, Delicious Snowballs for Magic Christmas Socks, weekly gifts from Cliff and Maple Claws' Gift Box.", "New Year Hill: a meso shop with the Mysterious Love Letter (Fame +27) and the Happy New Year! buff (+27 attack and magic attack for 10 minutes). Winter Boxes with snowboards start after New Year.", "New quests in five areas, job balancing, QoL, housing and crafting changes, and new gear (Manhole Cover shield, Iron Truncheon, Spiked Mace). Fees and details come with the patch notes."], link: '/hearth-and-hollow/', p: [
    '드디어 길드가 들어와요. 리스항구 길드 본부의 마리엘에게 25레벨 이상이면 길드를 만들 수 있어요. 직급 5개, 최대 200명, 길드 일지와 길드 채팅이 있고, 잉키에게 만든 마크가 이름 아래 길드 태그로 붙어요.',
    '플로리나 비치 바닷가에 새 필드 보스 킹 클랑이 나와요.',
    '포가튼 할로우 파티 퀘스트 "집으로 가는 길"이 생겨요. 요정 젤리아를 집까지 데려다주는 퀘스트로, 41레벨 이상이고 Light for the Road 퀘스트를 끝내야 해요. 단계마다 경험치, 마지막에 물약·주문서·가구·전용 장비가 나와요.',
    '해피빌 크리스마스 이벤트: 트리 꾸미기(최대 6명), 루돌프의 뿔·빨간 코 퀘스트, 눈덩이를 모아 마법 양말로 가구 교환, 매주 클리프의 선물, 메이플 클로스의 선물 상자.',
    '새해 언덕 상점에서 메소로 수수께끼의 러브레터(인기도 +27)와 새해 버프(10분 동안 공격력·마력 +27)를 팔아요. 새해가 지나면 스노보드가 나오는 겨울 상자 이벤트가 시작돼요.',
    '5개 지역 새 퀘스트, 직업 밸런스, 편의 개선, 하우징·제작 개선, 새 장비(맨홀 뚜껑 방패, 쇠 몽둥이, 스파이크 메이스)가 들어와요. 길드 비용과 자세한 내용은 패치 노트에서 나와요.'] },
  // Hand-written after the model kept failing on it (2026-11-21).
  d1573467690268627145: { p: ['커닝 파티퀘스트에서 Black Sack(검은 자루)을 잠시 얻을 수 없게 했어요. 이 아이템으로 다른 플레이어를 괴롭히는 일이 신고됐기 때문이에요.', '원인을 고친 뒤 다음 업데이트에서 다시 얻을 수 있게 할 예정이에요.'] },
  // Written by hand (2026-11-18, owner: this round by Claude, later notices by Workers AI). en: lines for English pages.
  47857: {p: ["미스터리 패션 크레이트를 11월 18일 점검 후부터 12월 2일 16:59(한국 시간)까지 팔아요. 1개 3,500 NX, 11개 35,000 NX(원래 38,500 NX)예요.", "열면 Tania, Strawberry Milk, Leopard Print 세트 등 염색할 수 있는 코디 장비 중 하나가 무작위로 나와요.", "일반 상점 허가증(Regular Store Permit, 90일)이 1,500 NX에서 100 NX로 할인돼요. 12월 9일 점검 전까지, 월드마다 한 번 살 수 있어요.", "시그니처 스킨 컬러 쿠폰(2,000 NX)에 새 피부색 Alabaster, Clay, Green이 추가돼요.", "새 월드 제니스가 열리면서 뷰티(5,900 NX)·편의(9,900 NX)·펫 부스터 에센셜스 팩을 월드마다 한 번씩 살 수 있게 됐어요."], en: ["Mystery Fashion Crate on sale from the end of maintenance on Nov 18 until Dec 2, 07:59 UTC: 3,500 NX for one, 35,000 NX for 11 (was 38,500 NX).", "Each crate gives one random dyeable outfit item, from sets such as Tania, Strawberry Milk and Leopard Print.", "The Regular Store Permit (90 days) is 100 NX instead of 1,500 NX until the Dec 9 maintenance, once per world.", "The Signature Skin Color Coupon (2,000 NX) adds Alabaster, Clay and Green.", "With Zenith opening, the Beauty (5,900 NX), Convenience (9,900 NX) and Pet Booster Essentials Packs can be bought once per world."]},
  47370: {en: ["Maintenance: Oct 30, 22:00 UTC – Oct 31, 00:00 UTC (about 2 hours). Restart the Nexon Launcher or Steam to get the latest version.", "Cash items you own were extended by 2 hours."]},
  48557: { en: ["Maintenance: Nov 18, 13:00–18:00 UTC (about 5 hours). Game servers are unavailable during it.", "The game updates to v.2.0.0.", "Patch notes are out: the new area Forgotten Hollow, the new world Zenith and 15 new weapons."], p: ['패치 노트가 공개됐어요. 새 지역 포가튼 할로우, 새 월드 제니스, 새 무기 15종이 들어와요.'] },
  48255: { en: ["New area Forgotten Hollow and the level 60 field boss Rotting Mushmom; the Hollow questline has 11 chains.", "The new world Zenith opens with 10 channels.", "15 new weapons, and crafting opens up to level 9.", "Party loot rules (by contribution, free for all, leader) and All and Social chat tabs are added.", "Thanksgiving Pumpkin Pie and Runaway Turkey (until Dec 8, 23:59 UTC), the Moon Bunny rice cake party quest (until Dec 9, 23:59 UTC) and an attendance event (until Dec 16, 23:59 UTC) run alongside.", "Defense of 18 existing monsters is adjusted and Kerning City party quest rewards are better."], link: '/forgotten-hollow/', p: [
    '새 지역 포가튼 할로우와 60레벨 필드 보스 썩은 머쉬맘이 추가돼요. 할로우 퀘스트는 11줄기예요.',
    '새 월드 제니스가 채널 10개로 열려요.',
    '새 무기 15종이 나오고, 제작이 9레벨까지 열려요.',
    '파티 줍기 규칙(기여도·전체·파티장)과 채팅창 전체·소셜 탭이 생겨요.',
    '추수감사절 호박 파이·도망친 칠면조(12월 9일 08:59까지), 월묘의 떡 파티퀘스트(12월 10일 08:59까지), 출석 이벤트(12월 17일 08:59까지)가 함께 열려요. 모두 한국 시간이에요.',
    '기존 몬스터 18종의 방어력이 조정되고 커닝시티 파티퀘스트 보상이 좋아져요.'] },
  d1572077114297942107: { en: ["An official answer to claims of unfair bans and the rumour that many reports get you banned.", "Many players reporting at once does not ban anyone automatically.", "Before a ban, several layers of checks look at metadata, server logs and gameplay.", "Neither the number of in-game reports nor one failed Lie Detector test leads to an automatic ban."], p: [
    '억울하게 정지됐다는 이야기와, 신고를 많이 받으면 정지된다는 소문에 대한 공식 안내예요.',
    '여러 사람이 한꺼번에 신고해도 자동으로 정지되지는 않아요.',
    '정지하기 전에 메타데이터, 서버 로그, 게임 활동 등을 여러 단계로 확인해요.',
    '게임 안 신고 횟수나 거짓말 탐지기 한 번 실패만으로는 자동 정지가 되지 않아요.'] },
  48552: { en: ["The new world Zenith opens after the Nov 18 maintenance with 10 channels and party quests.", "It opens because Windia has reached the maximum of 40 channels.", "The attendance event \"A New Journey Begins\" returns from the end of maintenance until Dec 16, 23:59 UTC.", "Level 10+ characters can join once per world: take the quest from the Maple Administrator, collect 30 Maple Leaves from level 10+ monsters and hand them in for that day's reward.", "Rewards include a Snail pet and potions on day 1, a Regular Store Permit on day 4 and 3 Megaphones on day 6.", "Missing a day keeps your progress, and Windia players who claimed it at launch can start again from day 1."], p: [
    '새 월드 제니스(Zenith)가 11월 18일 점검이 끝나면 열려요. 채널 10개로 시작하고 파티 퀘스트도 있어요.',
    '윈디아가 최대치인 40채널까지 늘어나서 새 월드를 여는 거예요.',
    '출석 이벤트 "새로운 여정의 시작"이 돌아와요. 점검 후부터 12월 17일 08:59(한국 시간)까지예요.',
    '10레벨 이상이면 월드마다 한 번 참여할 수 있어요. 메이플 운영자에게 퀘스트를 받고, 10레벨 이상 몬스터에게서 단풍잎 30개를 모아 가면 그날 보상을 받아요.',
    '보상은 1일차 달팽이 펫과 물약, 4일차 일반 상점 허가증, 6일차 확성기 3개 등이에요.',
    '하루를 빠져도 진행도는 그대로예요. 정식 출시 때 이미 받은 윈디아 유저도 1일차부터 다시 받을 수 있어요.'] },
  48256: { en: ["The new area Forgotten Hollow opens in Victoria Island; anyone can enter, but the main content starts at level 39.", "34 quests for level 39+, new monsters, a new shop and furniture found only there.", "The level 60 field boss Rotting Mushmom appears.", "Thanksgiving events too: Grandma Benson's pumpkin pie ingredients, catching runaway turkeys and the Henesys Moon Bunny rice cakes."], link: '/forgotten-hollow/', p: [
    '빅토리아 아일랜드에 새 지역 포가튼 할로우가 열려요. 누구나 들어갈 수 있지만 본격적인 콘텐츠는 39레벨부터예요.',
    '39레벨 이상 퀘스트 34개, 새 몬스터, 새 상점과 이 지역에서만 나오는 가구가 추가돼요.',
    '60레벨 필드 보스 썩은 머쉬맘이 나와요.',
    '추수감사절 이벤트도 함께 열려요. 벤슨 할머니의 호박파이 재료 모으기, 달아난 칠면조 잡기, 헤네시스 월묘의 떡이에요.'] },
  47069: { en: ["Mystery Hair Coupon (5,500 NX) and Mystery Face Coupon (3,500 NX) are out.", "On sale from Nov 11, 08:00 UTC until Nov 25, 07:59 UTC.", "A coupon changes your hair or face to a random one from a set list.", "The Mystery Fashion Crate stays on sale until the Nov 18 maintenance."], p: [
    '미스터리 헤어 쿠폰 5,500 NX, 미스터리 성형 쿠폰 3,500 NX가 나왔어요.',
    '판매 기간은 11월 11일 17:00부터 11월 25일 16:59까지예요(한국 시간).',
    '쿠폰을 쓰면 정해진 목록 안에서 헤어나 얼굴이 무작위로 바뀌어요.',
    '미스터리 패션 상자는 11월 18일 점검 전까지 계속 팔아요.'] },
  47580: { en: ["Maintenance: Nov 4, 23:00 UTC – Nov 5, 01:00 UTC (about 2 hours). Restart the Nexon Launcher or Steam to get the latest version.", "Cash items you own were extended by 2 hours.", "Bot detection and blocking were improved.", "After a first NX purchase, the 96-hour cash item trade lock now also blocks all megaphones (regular, super, item and double item) for every character of the account in that world."], p: [
    '봇 탐지와 차단 시스템이 개선됐어요.',
    'NX를 처음 결제하면 96시간 캐시 아이템 거래 제한이 걸리는데, 그동안 확성기(일반·고확·아이템·더블 아이템)도 쓸 수 없게 됐어요. 그 월드의 계정 내 모든 캐릭터에 적용돼요.'] },
  47031: { en: ["The Mystery Fashion Crate is new: 3,500 NX for one, 35,000 NX for 11.", "On sale from Nov 4, 08:00 UTC until the Nov 18 maintenance.", "Opening one gives a random outfit item, such as the Teddy Bear set."], p: [
    '미스터리 패션 상자가 새로 나왔어요. 1개 3,500 NX, 11개 묶음 35,000 NX예요.',
    '판매 기간은 11월 4일 17:00(한국 시간)부터 11월 18일 점검 전까지예요.',
    '열면 테디베어 세트를 비롯한 코디 장비 중 하나가 무작위로 나와요.'] },
};
const NAMES = { 'Forgotten Hollow': '포가튼 할로우', 'Special Events': '이벤트 안내', 'Grand Launch': '정식 출시' };

export function koTitle(id, name) {
  if (KO[id]) return KO[id];
  let s = String(name || '').trim(), pre = '', m;
  if ((m = /^\[Completed\]\s*/i.exec(s))) { pre = '[완료] '; s = s.slice(m[0].length); }
  else if ((m = new RegExp(`^\\[Updated? ${DATE}\\]\\s*`, 'i').exec(s))) { pre = `[${mon(m[1])}/${Number(m[2])} 수정] `; s = s.slice(m[0].length); }
  const day = (a, b) => `${mon(a)}월 ${Number(b)}일`;
  if ((m = new RegExp(`^(Scheduled|Unscheduled) ([A-Za-z ]+?) - ${DATE}$`).exec(s))) {
    const what = m[2];
    const kind = /Game Update/i.test(what) ? '업데이트 점검' : /Minor Patch/i.test(what) ? '마이너 패치 점검' : !/Maintenance/i.test(what) ? null
      : /Emergency/i.test(what) ? '긴급 점검' : m[1] === 'Unscheduled' ? '임시 점검' : '정기 점검';
    if (kind) return `${pre}${day(m[3], m[4])} ${kind}`;
  }
  if ((m = new RegExp(`^(?:Classic World )?Cash Shop Update: ${DATE}$`).exec(s))) return `${pre}${day(m[1], m[2])} 캐시샵 업데이트`;
  const named = (x) => NAMES[x] || x.replace(new RegExp(`^${MONTH} Update$`), (_, a) => `${mon(a)}월 업데이트`);
  if ((m = new RegExp(`^${MONTH} Update: (.+)$`).exec(s))) {
    const rest = /^(Patch|Release) Notes$/.test(m[2]) ? '패치 노트' : (/^(.+) Preview$/.exec(m[2]) || [])[1] ? `${named(/^(.+) Preview$/.exec(m[2])[1])} 미리보기` : named(m[2]);
    return `${pre}${mon(m[1])}월 업데이트: ${rest}`;
  }
  if ((m = /^(.+) (?:Patch|Release) Notes$/.exec(s))) return `${pre}${named(m[1])} 패치 노트`;
  return pre ? `${pre}${s}` : s;
}

// "PST (UTC -8): 5:00 AM - 10:00 AM" under the notice's first full date -> { start, end } in ISO (UTC).
export function maintWindow(body) {
  const t = text(body);
  const d = new RegExp(`${MONTH} (\\d{1,2}), (\\d{4})`).exec(t);
  const r = /P[SD]T \(UTC ?([-+−]\d{1,2})\): ?(\d{1,2}):(\d{2}) ?([AP]M)[^-–:]{0,24}[-–] ?(\d{1,2}):(\d{2}) ?([AP]M)/.exec(t);
  if (!d || !r) return null;
  const off = Number(r[1].replace('−', '-'));
  const at = (h, min, ap) => Date.UTC(Number(d[3]), mon(d[1]) - 1, Number(d[2]), (Number(h) % 12) + (ap === 'PM' ? 12 : 0) - off, Number(min));
  const start = at(r[2], r[3], r[4]);
  let end = at(r[5], r[6], r[7]);
  if (end <= start) end += 86400000;
  if (!Number.isFinite(start) || end - start > 48 * 3600000) return null;
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

const text = (body) => String(body || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
const kst = (iso) => Object.fromEntries(new Intl.DateTimeFormat('ko', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
// Korean lines for a maintenance notice, from the notice body: when (Korea time), whether it is over, the cash item
// extension and the version it brings.
export function maintPoints(body, done) {
  const t = text(body), w = maintWindow(body), out = [];
  if (w) {
    const a = kst(w.start), b = kst(w.end), hours = Math.round((Date.parse(w.end) - Date.parse(w.start)) / 360000) / 10;
    out.push(`점검 시간: ${a.month}월 ${a.day}일(${a.weekday}) ${a.hour}:${a.minute} ~ ${a.day === b.day ? '' : `${b.day}일(${b.weekday}) `}${b.hour}:${b.minute} (한국 시간, 약 ${hours}시간)`);
  }
  if (done) {
    out.push('점검이 끝났어요. 넥슨 런처나 스팀을 다시 켜면 최신 버전을 받아요.');
    const ext = /extended Cash Shop items[^.]*? for (\d+) hours?/i.exec(t);
    if (ext) out.push(`갖고 있던 캐시 아이템의 기간이 ${ext[1]}시간 늘어났어요.`);
  } else out.push('점검하는 동안에는 게임 서버에 접속할 수 없어요.');
  const ver = /updated to\s+v\.?\s?(\d+(?:\.\d+)+)/i.exec(t);
  if (ver) out.push(done ? `게임이 v.${ver[1]} 버전으로 업데이트됐어요.` : `게임이 v.${ver[1]} 버전으로 업데이트돼요.`);
  return out;
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'news';
const CATS = new Set(['maintenance', 'update', 'events', 'sale', 'general']);

// Posts the official Discord's Classic World announcement channel sends to our #공지 (the channel is followed, so each
// arrives as a crosspost). They are read with the bot token at request time, nothing is stored. A post that only points
// at a notice already in the list is dropped; the rest become notices of their own: the first real line is the title,
// the next few lines the summary.
const plain = (s) => String(s || '').replace(/<a?:\w+:\d+>/g, '').replace(/<@[&!]?\d+>|<#\d+>|@ClassicWorld News/g, '')
  .replace(/<t:(\d+)(?::\w)?>/g, (_, t) => `${new Date(Number(t) * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`)
  .replace(/\[([^\]]+)\]\((?:<)?https?:[^)]+\)/g, '$1').replace(/[*_~`]{1,3}|^#{1,3} |^> ?/gm, '').replace(/[ \t]+/g, ' ');
export function discordNotice(m, known = new Set(), invite = '') {
  if (!m || !(m.flags & 2) || !m.content) return null; // crossposts only: our own #공지 posts are not game notices
  const linked = [...m.content.matchAll(/nexon\.com\/maplestory\/news\/[a-z-]+\/(\d+)/g)].map((x) => Number(x[1]));
  if (linked.some((id) => known.has(id))) return null;
  const lines = plain(m.content).split('\n').map((l) => l.trim()).filter((l) => l && !/^(hi|hello|hey|dear)\b[^.!?]{0,30}[,!]?$/i.test(l));
  if (!lines.length) return null;
  const cut = (t, n) => (t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : t);
  const title = cut(lines[0].replace(/[.:]$/, ''), 90);
  const sum = [];
  for (const l of lines[0].length > 90 ? lines : lines.slice(1)) { if (sum.join(' ').length > 320 || sum.length >= 4) break; sum.push(cut(l, 220)); }
  const id = `d${m.id}`, hand = KO_POINTS[id] || {};
  // The link opens the announcement itself in the official server (its members can read it); the invite is the fallback.
  const ref = m.message_reference;
  const url = ref?.guild_id && ref.channel_id && ref.message_id ? `https://discord.com/channels/${ref.guild_id}/${ref.channel_id}/${ref.message_id}` : invite;
  return { id, src: 'discord', cat: /maintenance|patch|hotfix|server (?:is|are) (?:back|down)/i.test(lines.join(' ')) ? 'maintenance' : 'general', date: m.timestamp,
    en: title, ko: KO[id] || title, url, sum: { en: hand.en || sum, ko: hand.p || sum }, ...(hand.link ? { link: hand.link } : {}), ...(hand.p ? {} : { auto: true, raw: lines.join('\n').slice(0, 3000) }) };
}
// Announcements posted on the official Discord before the channel was followed (a follow only brings later posts).
const DISCORD_SEED = [
  { id: '1572077114297942107', flags: 2, timestamp: '2026-11-17T02:33:11Z', message_reference: { guild_id: '309809230095843328', channel_id: '1450563647578439920', message_id: '1572077114297942107' }, content: 'Hi Classic Maplers,\n\nBan clarification: mass reporting does not trigger automatic bans\n\nMultiple layers of checks are in place before any ban is applied, and neither the number of in-game reports nor a single failed Lie Detector Test alone results in an automatic ban.' },
];
async function discordNews(env, fetcher, known) {
  if (!env?.DISCORD_BOT_TOKEN || !env.DISCORD_NEWS_CHANNEL) return [];
  const r = await fetcher(`https://discord.com/api/v10/channels/${env.DISCORD_NEWS_CHANNEL}/messages?limit=30`, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }, signal: AbortSignal.timeout(6000) });
  if (!r.ok) return [];
  return (await r.json()).map((m) => discordNotice(m, known, env.DISCORD_INVITE || '')).filter(Boolean);
}

export async function officialNews(fetcher = fetch, now = Date.now(), limit = 10, env = null) {
  const get = async (url) => {
    const r = await fetcher(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`news feed HTTP ${r.status}`);
    return r.json();
  };
  const list = await get(FEED);
  if (!Array.isArray(list)) throw new Error('news feed shape');
  const site = list.filter((x) => x && x.isMSCW && x.id && x.name && x.liveDate && Date.parse(x.liveDate) <= now)
    .sort((a, b) => Date.parse(b.liveDate) - Date.parse(a.liveDate));
  let items = site.slice(0, limit)
    .map((x) => {
      const cat = CATS.has(x.category) ? x.category : 'general';
      const hand = KO_POINTS[x.id] || {};
      return { id: Number(x.id), cat, date: x.liveDate, en: String(x.name).trim(), ko: koTitle(x.id, x.name),
        url: `https://www.nexon.com/maplestory/news/${cat}/${Number(x.id)}/${slug(x.name)}`,
        sum: { en: hand.en || (x.summary ? [String(x.summary).trim().slice(0, 240)] : []), ko: hand.p || (x.summary ? [String(x.summary).trim().slice(0, 240)] : []) }, ...(hand.link ? { link: hand.link } : {}) , ...(!hand.p && cat !== 'maintenance' ? { auto: true } : {}) };
    });
  // Maintenance notices are read in full for their Korean lines; one that has not finished also carries its window
  // for the line above the list. A failed read leaves the notice with its summary only.
  await Promise.all(items.filter((x) => x.cat === 'maintenance').slice(0, 5).map(async (x) => {
    const d = await get(`${FEED}/${x.id}`).catch(() => null);
    if (!d?.body) return;
    const done = /^\[Completed\]/i.test(x.en);
    const pts = maintPoints(d.body, done);
    if (pts.length) x.sum.ko = [...pts, ...(KO_POINTS[x.id]?.p || [])];
    const w = !done && now - Date.parse(x.date) < 7 * 86400000 ? maintWindow(d.body) : null;
    if (w) x.maint = w;
  }));
  const known = new Set(site.map((x) => Number(x.id)));
  const extra = [...DISCORD_SEED.filter((m) => Date.parse(m.timestamp) <= now).map((m) => discordNotice(m, known, env?.DISCORD_INVITE || 'https://discord.gg/maplestory')),
    ...await discordNews(env, fetcher, known).catch(() => [])].filter((x, i, all) => x && all.findIndex((y) => y && y.id === x.id) === i);
  if (extra.length) items = [...items, ...extra].sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, limit);
  return { at: new Date(now).toISOString(), items };
}

// Korean for notices nobody has written up yet: once per notice, Workers AI reads the notice and returns a Korean title
// and a few lines; the result is kept in the snapshots table (key news-ko) and reused. Hand-written entries (KO,
// KO_POINTS) always win, and a failed or odd answer leaves the notice in English until the next run.
const AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export async function koByAi(env, title, body, { strict = false, clean = false } = {}) {
  // The second try is stricter: the model kept slipping Chinese characters into Korean (2026-11-21, a KPQ notice stayed
  // in English for hours), so it is told the allowed scripts outright and runs at temperature 0.
  const STRICT = strict ? ' Use only Korean Hangul, English letters, digits and punctuation: never Chinese characters (Hanja), Japanese kana or any other script, not even in parentheses.' : '';
  const out = await env.AI.run(AI_MODEL, { max_tokens: 700, temperature: strict ? 0 : 0.2, messages: [
    { role: 'system', content: 'You summarize official MapleStory Classic World notices for Korean players. Reply with JSON only, no other text: {"title": "<Korean title, under 40 characters>", "points": ["<3 to 5 short Korean sentences>"], "en": ["<the same 3 to 5 points as short plain English sentences>"]}. Write natural Korean in 해요체: every sentence ends in 요 (예: 판매해요, 3,500 NX예요), never in 니다. Lead with what is new and what it costs or gives; leave out legal notes and country restrictions. Keep the facts players need: dates and times exactly as the notice states them, and write every clock time as HH:MM followed by its time zone exactly as the notice gives it (for example 12월 2일 07:59 UTC); never drop the time zone. Nexon often writes the zone once before a date range ("UTC: Wednesday, November 18 (End of Maintenance) - Wednesday, December 2 7:59 AM"): that zone applies to every time in the range, so write 11월 18일 정기점검 후부터 12월 2일 07:59 UTC까지. Always say when a sale or event starts and ends, prices, level limits, rewards, what changes. Keep item, monster, map and NPC names in English. Never add anything the notice does not say.' + STRICT },
    { role: 'user', content: `Title: ${title}\n\n${String(body).slice(0, 6000)}` }] });
  const raw = typeof out?.response === 'string' ? out.response : JSON.stringify(out?.response ?? '');
  const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  const points = (Array.isArray(j.points) ? j.points : []).filter((p) => typeof p === 'string' && p.trim()).map((p) => p.trim().slice(0, 300)).slice(0, 5);
  const t = typeof j.title === 'string' ? j.title.trim().slice(0, 80) : '';
  // English points for the English pages (owner 2026-11-18: patch notes had only Nexon's one-line teaser in English).
  // Kept only when every line is Latin script with time zones on its clock times; otherwise the teaser stays.
  const en = (Array.isArray(j.en) ? j.en : []).filter((p) => typeof p === 'string' && p.trim()).map((p) => p.trim().slice(0, 300)).slice(0, 5);
  const enOk = en.length && !en.some((p) => /[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(p) || bareTime(p));
  if (!t || !points.length || !/[가-힣]/.test(t + points.join(''))) throw new Error('unusable answer');
  // Last try (owner 2026-11-21: "무조건 한국어"): stray characters of another script are cut out instead of failing,
  // with any parentheses left empty, so a usable Korean summary exists from the first run.
  if (clean && foreignScript(t + points.join(' '))) {
    const cut = (x) => x.replace(/[^\p{Script=Hangul}\p{Script=Latin}\p{N}\p{P}\p{S}\s]/gu, '').replace(/\(\s*\)|\[\s*\]/g, '').replace(/\s{2,}/g, ' ').replace(/\s+([.,!?)])/g, '$1').trim();
    const t2 = cut(t), p2 = points.map(cut).filter((x) => /[가-힣]/.test(x));
    if (!t2 || !p2.length) throw new Error('nothing left after cleaning');
    if (bareTime(t2 + ' ' + p2.join(' '))) throw new Error('clock time without time zone');
    return { title: t2, points: p2, ...(enOk ? { en } : {}) };
  }
  if (foreignScript(t + points.join(' '))) throw new Error(`other script in answer: ${[...new Set((t + points.join('')).match(/[^\p{Script=Hangul}\p{Script=Latin}\p{N}\p{P}\p{S}\s]/gu) || [])].join('').slice(0, 12)}`);
  if (bareTime(t + ' ' + points.join(' '))) throw new Error('clock time without time zone');
  return { title: t, points, ...(enOk ? { en } : {}) };
}
// The model sometimes slips a word of another language into Korean ("Regular Store परमिट", 2026-11-18). Korean answers
// may hold only Hangul, Latin letters, digits, punctuation and symbols; anything else is redone.
export const foreignScript = (s) => /[^\p{Script=Hangul}\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(String(s));
// A clock time with no time zone after it ("12월 2일 7시 59분까지", 2026-11-18) is wrong for Korean readers by up to 17
// hours, so such an answer is redone. Checked on the model's own lines, before UTC is turned into Korea time.
const ZONE = /^\s*\(?\s*(UTC|GMT|KST|한국 ?시간|PT|PST|PDT|ET|EST|EDT|CT|CST|CDT)(?![A-Za-z])/i;
export function bareTime(s) {
  const str = String(s);
  for (const m of str.matchAll(/\d{1,2}:\d{2}(?:\s*(?:AM|PM))?|(?:오전|오후)?\s*\d{1,2}시(?!간)(?:\s*\d{1,2}분)?/gi))
    if (!ZONE.test(str.slice(m.index + m[0].length, m.index + m[0].length + 14))) return true;
  return false;
}
// The notice as plain text for the model. A crossed-out price is dropped (only the price that applies is left), so the
// summary never quotes the old one.
export const noticeText = (body) => text(String(body || '')
  .replace(/<(s|del|strike)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<span[^>]*line-through[^>]*>[\s\S]*?<\/span>/gi, ' ')
  .replace(/<\/(p|li|h\d|tr|div)>|<br[^>]*>/gi, ' / '));
// Bump when the prompt or the text given to the model changes: stored summaries made by an older version are redone.
const AI_VERSION = 5;
// Tidies a model-written line: UTC clock times become Korea time, the common 되요 misspelling is fixed, and the line
// ends with a full stop.
export function polishKo(line, year) {
  const two = (n) => String(n).padStart(2, '0');
  let s = String(line).replace(/(\d{1,2})월 (\d{1,2})일 (?:(오전|오후) )?(\d{1,2}):(\d{2}) ?(AM|PM)? ?UTC/gi, (all, mo, d, ap1, h, mi, ap2) => {
    const pm = /PM/i.test(ap2 || '') || ap1 === '오후', ap = ap1 || ap2;
    const t = new Date(Date.UTC(year, Number(mo) - 1, Number(d), (ap ? Number(h) % 12 : Number(h)) + (pm ? 12 : 0) + 9, Number(mi)));
    return Number.isNaN(t.getTime()) ? all : `${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일 ${two(t.getUTCHours())}:${two(t.getUTCMinutes())}(한국 시간)`;
  }).replace(/되요/g, '돼요').trim();
  return /[.!?…)]$/.test(s) ? s : `${s}.`;
}
const served = (d) => ({ at: d.at, items: d.items.map(({ auto, raw, ...x }) => x) });

// Run by the schedule (every 15 minutes): reads the notices, fills in stored Korean, asks the model for at most two new
// ones, and stores the finished list (snapshots key news) so GET /news is one row read and no visitor waits on it.
export async function refreshNews(env, fetcher = fetch, now = Date.now()) {
  const d = await officialNews(fetcher, now, 10, env);
  const row = await env.DB.prepare("SELECT json FROM snapshots WHERE key = 'news-ko'").first().catch(() => null);
  const made = row ? JSON.parse(row.json) : {};
  let added = 0;
  for (const x of d.items) {
    if (!x.auto) continue;
    // A notice whose title was edited ("[Update Oct 28] …") is summarized again.
    const usable = (k) => { const all = `${k.title} ${(k.points || []).join(' ')}`; return !foreignScript(all) && !bareTime(all); };
    const bad = made[x.id] && !usable(made[x.id]);
    if ((!made[x.id] || bad || made[x.id].v !== AI_VERSION || made[x.id].en !== x.en) && env.AI && added < 2) {
      const body = x.raw || await fetcher(`${FEED}/${x.id}`, { signal: AbortSignal.timeout(8000) }).then((r) => r.json()).then((j) => noticeText(j.body)).catch(() => '');
      const once = (o) => koByAi(env, x.en, body, o).catch((e) => { console.log('news ko failed', x.id, String(e)); return null; });
      const k = body ? (await once({})) || (await once({ strict: true })) || (await once({ strict: true, clean: true })) : null;
      if (k) { made[x.id] = { ...k, en: x.en, v: AI_VERSION }; added++; }
    }
    const k = made[x.id];
    // A stored summary still in another script is not shown; the English lines stay until a clean one is made.
    if (k?.en?.length) x.sum.en = k.en;
    if (k && usable(k)) { if (x.ko === x.en) x.ko = k.title; x.sum.ko = k.points.map((p) => polishKo(p, new Date(x.date).getUTCFullYear())); }
  }
  if (added) {
    const keep = Object.fromEntries(Object.entries(made).slice(-80));
    await env.DB.prepare("INSERT OR REPLACE INTO snapshots (key, json, at) VALUES ('news-ko', ?, datetime('now'))").bind(JSON.stringify(keep)).run();
  }
  const out = served(d);
  await env.DB.prepare("INSERT OR REPLACE INTO snapshots (key, json, at) VALUES ('news', ?, datetime('now'))").bind(JSON.stringify(out)).run();
  return out;
}
