// /hearth-and-hollow/: the December 2026 "Hearth and Hollow" update on one page (opens 2026-12-09 KST).
// Facts come from Nexon's preview notice (2026-12-03 KST, id 49181) and its screenshots, the client data (NPC names,
// item names, which quests exist today) and our ranking snapshot. 12/8: Nexon's press release (12/3) confirmed the guild
// fee, King Clang's level, the party quest rules and the event dates; the client data has the four 12/9 Hollow quests.
// Still PENDING until the patch notes: guild expansion cost, King Clang HP/drops, prices, job balancing, gear stats.
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const HH_OPEN = '2026-12-10'; // maintenance 12/10 00:00–04:00 KST (12/9 7–11 AM PST)
export const HH_UPDATED = '2026-12-08';
// Ranking on 2026-12-03 16:29 KST (top 1,000 by level, Windia), the same count the EP23 video used.
const RANK = { at: '12/3', top1000: { Thief: 528, Magician: 247, Warrior: 151, Bowman: 74 }, top100: { Thief: 56, Magician: 29, Warrior: 11, Bowman: 4 } };

export function hhFaq(lang) {
  const ko = lang === 'ko';
  return ko ? [
    ['글클메 12월 업데이트는 언제예요?', '한국 시간 12월 10일(목) 0시부터 4시까지 점검하고 들어와요(미국 날짜 12월 9일). 게임 버전이 3.0.0이 돼요. 할인 상점 허가증 판매는 점검 시작 때 끝나요.'],
    ['글클메 길드는 어떻게 만들어요?', '25레벨 이상 캐릭터로 리스항구 길드 본부에 있는 마리엘에게 말을 걸면 만들어요. 등록비는 50만 메소이고, 창고가 아니라 가방에 있어야 해요. 20명으로 시작해 최대 200명까지 늘려요.'],
    ['루돌프의 빨간 코는 어떻게 얻어요?', '해피빌의 토르를 도와 잃어버린 뿔을 찾아 주면 루돌프의 빨간 코와 트리 장식 1개를 줘요. 길 잃은 루돌프를 데려다주면 받는 건 루돌프의 뿔이에요.'],
    ['포가튼 할로우 파티 퀘스트 조건은?', '3명 이상 파티이고, 파티원 모두 41레벨 이상에 Light for the Road 퀘스트를 끝내야 해요. 제한 시간은 45분이에요. Light for the Road는 업데이트 때 같이 들어와요.'],
    ['새해 버프는 뭐예요?', '새해 언덕 특별 상점에서 메소로 사는 Happy New Year! 버프예요. 10분 동안 공격력과 마력이 27 올라요. 2,000 메소에 10개까지 사요. 같은 상점의 수수께끼의 러브레터는 10만 메소이고 인기도를 27 올려 줘요.']
  ] : [
    ['When is the MapleStory Classic World December update?', 'With the December 9 maintenance, 7–11 AM PST (December 10, 00:00–04:00 in Korea). The client becomes v.3.0.0, and the Discounted Regular Store Permit stops selling when maintenance starts.'],
    ['How do I make a guild in MapleStory Classic World?', 'At level 25 or higher, talk to Mariel in the new Guild Headquarters in Lith Harbor. The fee is 500,000 mesos, carried in your inventory (storage does not count). Guilds start with 20 slots and grow to 200.'],
    ['How do I get Rudolph\'s Red Nose?', 'Help Torr in Happyville get his antlers back. He gives Rudolph\'s Red Nose plus one random tree decoration. Bringing the lost Rudolph home gives Rudolph\'s Horn instead.'],
    ['What do I need for the Forgotten Hollow party quest?', 'A party of 3 or more, everyone level 41+ with Light for the Road done. There is a 45-minute time limit. Light for the Road arrives with the update.'],
    ['What is the New Year buff?', 'The Happy New Year! buff from the New Year Hill special shop, bought with mesos: +27 attack and magic attack for 10 minutes. It costs 2,000 mesos, up to 10. The same shop sells the Mysterious Love Letter for 100,000 mesos, +27 fame.']
  ];
}

export function hhBody({ lang, link, img, today }) {
  const ko = lang === 'ko';
  const tr = (k, e) => (ko ? k : e);
  const pic = (f, alt, w, h, cls = '') => `<img${cls ? ` class="${cls}"` : ''} src="${img(f)}" alt="${esc(alt)}" width="${w}" height="${h}" loading="lazy" decoding="async">`;
  const icon = (f, alt = '') => `<img class="hh-ico" src="${img(f)}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
  const STATE = { official: tr('공식', 'Official'), data: tr('게임 데이터', 'Game data'), pending: tr('패치 노트에서 공개', 'In the patch notes') };
  const tag = (s) => `<span class="hh-tag hh-tag-${s}">${STATE[s]}</span>`;
  const name = (k, e) => (ko ? `${k} <small translate="no">${e}</small>` : `<span translate="no">${e}</span>`);

  const open = new Date(`${HH_OPEN}T00:00:00+09:00`);
  const days = Math.round((open - new Date(`${today}T00:00:00+09:00`)) / 86400000);
  const dday = days > 0 ? tr(`업데이트까지 ${days}일`, `${days} day${days === 1 ? '' : 's'} to go`) : days === 0 ? tr('오늘 업데이트', 'Update day') : tr('업데이트됐어요', 'Now live');

  // ---------- hero: the six parts of the update as a route down the right side, each with its own sprite ----------
  const ROUTE = [
    ['guild', 'npc-113.png', tr('25레벨부터', 'Lv 25+'), tr('길드', 'Guilds'), tr('리스항구 길드 본부', 'Lith Harbor HQ')],
    ['king-clang', 'kingclang.gif', tr('필드 보스', 'Field boss'), tr('킹 클랑', 'King Clang'), tr('플로리나 비치', 'Florina Beach')],
    ['party-quest', 'npc-800017.png', tr('41레벨부터', 'Lv 41+'), tr('할로우 파티 퀘스트', 'Hollow party quest'), tr('젤리아와 집으로', 'Walk Zelya home')],
    ['christmas', 'rudolph.gif', tr('이벤트 7개', '7 events'), tr('해피빌 크리스마스', 'Happyville Christmas'), tr('빨간 코·가구', 'Red Nose, furniture')],
    ['new-year', 'happy-new-year-buff.png', tr('메소 상점', 'Meso shop'), tr('새해 언덕', 'New Year Hill'), tr('공격력 +27 버프', '+27 attack buff')],
    ['winter-box', 'polar-bear-poch.gif', tr('새해 이후', 'After New Year'), tr('겨울 상자', 'Winter Boxes'), tr('스노보드 3종', 'Three snowboards')]
  ];
  const route = `<ol class="hh-route" aria-label="${tr('이번 업데이트', 'This update')}">
${ROUTE.map(([id, f, pill, t, sub]) => `<li><a href="#${id}"><span class="hh-route-pill">${pill}</span><b>${t}</b><small>${sub}</small><img src="${img(f)}" alt="" loading="eager" decoding="async"></a></li>`).join('\n')}
</ol>`;
  const hero = `<section class="hh-hero" aria-labelledby="hh-title">
<div class="hh-snow" aria-hidden="true">${Array.from({ length: 22 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>
<div class="wrap hh-hero-grid">
<div class="hh-hero-copy">
<p class="hh-kicker" translate="no">Hearth and Hollow Update</p>
<h1 id="hh-title">${tr('글클메 12월 업데이트 정리', 'MapleStory Classic World December update')}</h1>
<p class="hh-hero-lead">${tr('길드, 포가튼 할로우 파티 퀘스트, 새 필드 보스 킹 클랑, 해피빌 크리스마스와 새해 이벤트가 한꺼번에 들어와요. 직업 밸런스 조정도 예고됐어요.', 'Guilds, a Forgotten Hollow party quest, the new field boss King Clang, Christmas in Happyville and a New Year event, all at once. Job balancing is on the list too.')}</p>
<p class="hh-hero-actions"><a class="btn" href="#guild">${tr('길드 만드는 법', 'Making a guild')}</a><a class="btn ghost" href="#prep">${tr('점검 전에 할 일', 'Before maintenance')}</a><a class="btn ghost" href="#new-quests">${tr('새 퀘스트 4개', 'Four new quests')}</a></p>
<p class="hh-dday">${tr('12월 10일(목) 0~4시 점검 후 (한국 시간)', 'After the December 9 maintenance, 7–11 AM PST')}, <b>${dday}</b></p>
</div>
${route}
</div>
</section>`;

  const legend = `<section class="hh-legend wrap" aria-label="${tr('정보 표시', 'How sure each fact is')}">
<p>${tr('넥슨 공지와 보도자료 기준이에요. 문장마다 어디서 확인한 정보인지 붙여 뒀어요.', 'Based on Nexon\'s notices and press release. Every fact says how we know it.')}</p>
<ul>${['official', 'data', 'pending'].map((st) => `<li>${tag(st)}<span>${{ official: tr('넥슨 공지', 'Nexon\'s notice'), data: tr('게임 클라이언트 데이터', 'Client data'), pending: tr('발표 전, 패치 노트가 나오면 채워요', 'Not announced; filled in from the patch notes') }[st]}</span></li>`).join('')}</ul>
</section>`;

  const prep = `<section class="hh-sec wrap" id="prep">
<h2>${tr('점검 전에 해 둘 일', 'Do these before the maintenance')}</h2>
<ol class="hh-prep">
<li><span class="hh-prep-n">1</span><div><b>${tr('길드장은 25레벨', 'Guild leader: level 25')}</b><p>${tr('길드를 만들 캐릭터를 25레벨까지 올리고, 같이 들어올 사람을 미리 모아 두세요. 처음엔 20명까지 들어와요.', 'Get the founder to level 25 and line up your members. A guild starts with 20 slots.')}</p></div></li>
<li><span class="hh-prep-n">2</span><div><b>${tr('파티 퀘스트는 41레벨', 'Party quest: level 41')}</b><p>${tr(`41레벨이 안 되면 할로우 파티 퀘스트에 못 들어가요. 39레벨부터 <a href="${link('/forgotten-hollow/#zone-entry')}">할로우 입구 구역</a>에서 올리면 돼요.`, `Under 41 you cannot enter the party quest. From 39, level up in the <a href="${link('/forgotten-hollow/#zone-entry')}">Hollow entrance zone</a>.`)}</p></div></li>
<li><span class="hh-prep-n">3</span><div><b>${tr('가방에 50만 메소', '500,000 mesos in your inventory')}</b><p>${tr('길드 등록비 50만 메소는 가방에 있어야 해요. 창고에 둔 메소로는 못 만들어요. 새해 언덕 상점(공격력 +27 버프, 인기도 +27 러브레터)도 메소로 사요.', 'The 500,000 meso guild fee must be in your inventory; storage does not count. The New Year Hill shop (+27 attack buff, +27 fame letter) takes mesos too.')}</p></div></li>
<li><span class="hh-prep-n">4</span><div><b>${tr('저주받은 인형 30개, 더스크맨더의 꼬리 20개', '30 Cursed Dolls, 20 Duskmander Tails')}</b><p>${tr(`새 할로우 퀘스트(50레벨)에 필요해요. <a href="${link('/items/4000033-cursed-doll/')}">저주받은 인형 시세</a>, <a href="${link('/items/4000057-duskmander-tail/')}">더스크맨더의 꼬리 시세</a>`, `Needed for the new level 50 Hollow quest. <a href="${link('/items/4000033-cursed-doll/')}">Cursed Doll price</a>, <a href="${link('/items/4000057-duskmander-tail/')}">Duskmander Tail price</a>`)}</p></div></li>
<li><span class="hh-prep-n">5</span><div><b>${tr('할인 상점 허가증은 점검 전까지', 'Discounted Store Permit ends at maintenance')}</b><p>${tr('캐시샵의 할인 상점 허가증 판매가 점검 시작 때 끝나요.', 'The cash shop stops selling the Discounted Regular Store Permit when maintenance starts.')}</p></div></li>
</ol>
</section>`;

  const toc = `<nav class="hh-toc wrap" aria-label="${tr('이 페이지', 'On this page')}">${[
    ['prep', tr('미리 준비', 'Prepare')], ['guild', tr('길드', 'Guilds')], ['king-clang', tr('킹 클랑', 'King Clang')], ['party-quest', tr('파티 퀘스트', 'Party quest')], ['new-quests', tr('새 퀘스트', 'New quests')], ['christmas', tr('크리스마스', 'Christmas')],
    ['furniture', tr('가구', 'Furniture')], ['new-year', tr('새해', 'New Year')], ['winter-box', tr('겨울 상자', 'Winter Box')], ['balance', tr('직업 밸런스·새 장비', 'Balancing & gear')], ['faq', tr('자주 묻는 질문', 'FAQ')]
  ].map(([id, t]) => `<a href="#${id}">${t}</a>`).join('')}</nav>`;

  // ---------- guilds ----------
  const PERMS = [[tr('초대', 'Invite'), [1, 1, 1, 1, 0]], [tr('승급·강등', 'Promote / Demote'), [1, 1, 1, 0, 0]], [tr('추방', 'Expel'), [1, 1, 0, 0, 0]], [tr('공지', 'Notice'), [1, 1, 0, 0, 0]], [tr('길드 마크', 'Emblem'), [1, 1, 0, 0, 0]], [tr('관리', 'Management'), [1, 1, 0, 0, 0]]];
  const RANKS = ['Master', 'Officer', 'Veteran', 'Member', 'Recruit'];
  const guild = `<section class="hh-sec wrap" id="guild">
<h2><span class="hh-pill">${tr('25레벨+', 'Lv 25+')}</span>${tr('길드 만드는 법', 'How to make a guild')}</h2>
<p class="hh-lead">${tr('리스항구에 파란 지붕의 길드 본부가 새로 생겨요. 안에 있는 마리엘에게 말을 걸면 길드 이름을 정하고 바로 만들어요.', 'A blue-roofed Guild Headquarters opens in Lith Harbor. Talk to Mariel inside, pick a name and the guild is made.')} ${tag('official')}</p>
<div class="hh-two">
<article class="hh-card"><h3>${tr('만들기·가입', 'Create or join')}</h3>
<ol class="hh-steps">
<li><img class="hh-npc" src="${img('npc-113.png')}" alt="" width="40" height="60" loading="lazy"><span>${tr('리스항구 길드 본부의 <b>마리엘</b>에게 말을 걸어요. 길드장이 될 캐릭터는 <b>25레벨 이상</b>이어야 해요.', 'Talk to <b>Mariel</b> in the Lith Harbor Guild Headquarters. The founder needs <b>level 25</b> or higher.')}</span></li>
<li><span>${tr('길드 계약서에 길드 이름을 적고 등록비 <b>50만 메소</b>를 내요. 메소는 가방에 있어야 해요.', 'Sign the Guild Contract with your guild name and pay the <b>500,000 meso</b> registration fee from your inventory.')} ${tag('official')}</span></li>
<li><span>${tr('들어갈 때는 길드원이 보낸 초대를 받으면 돼요. 25레벨 조건은 만드는 사람 기준이고, 미리보기 화면에는 11레벨 길드원도 있어요.', 'To join, accept an invite from a member. Level 25 is the founder\'s rule; the preview shows a level 11 member.')}</span></li>
<li><img class="hh-npc" src="${img('npc-114.png')}" alt="" width="40" height="60" loading="lazy"><span>${tr('<b>잉키</b>에게 가서 길드 마크를 만들어요. 테두리와 무늬, 각각의 색을 골라요. 마크와 길드 이름이 캐릭터 이름 아래 길드 태그로 붙어요.', 'Visit <b>Inky</b> for the emblem: pick a frame, a symbol and their colours. The emblem and guild name show under your character name as a Guild Tag.')}</span></li>
</ol></article>
<figure class="hh-fig">${pic('guild-hq.webp', tr('리스항구 길드 본부', 'Lith Harbor Guild Headquarters'), 827, 511)}<figcaption>${tr('리스항구 길드 본부 바깥', 'The Guild Headquarters in Lith Harbor')}</figcaption></figure>
</div>
<h3 class="hh-sub">${tr('인원은 20명에서 200명까지', '20 members at first, up to 200')} ${tag('official')}</h3>
<p>${tr('길드 창 위쪽에 <b>6/20</b>처럼 인원이 나와요. 처음엔 20명이고, 늘리면 최대 200명이에요. 늘리는 비용은 패치 노트에서 나와요. 길드 창에서 길드원 직업·레벨·직급을 한눈에 보고, 오른쪽 길드 일지에 누가 언제 만들고 들어왔는지 시간별로 남아요. 대화는 새 길드 채팅에서 해요.', 'The guild window shows members like <b>6/20</b>: 20 at first, up to 200 once expanded (the cost comes with the patch notes). It lists every member\'s job, level and rank, and the Guild Journal on the right logs who founded and joined, with times. Talk in the new Guild Chat.')}</p>
<div class="hh-two">
<figure class="hh-fig">${pic('guild-journal.webp', tr('길드 창과 길드 일지', 'Guild window and journal'), 831, 560)}<figcaption>${tr('길드 창(왼쪽)과 길드 일지(오른쪽). 일지 날짜가 2026년 12월 9일이에요.', 'Guild window (left) and journal (right), dated 12/09/2026.')}</figcaption></figure>
<figure class="hh-fig">${pic('guild-tag.webp', tr('캐릭터 이름 아래 길드 태그', 'Guild Tag under a name'), 149, 154, 'hh-small')}${pic('guild-emblem.webp', tr('길드 마크 만들기', 'Making an emblem'), 378, 512, 'hh-small')}<figcaption>${tr('이름 아래 붙는 길드 태그와 잉키의 마크 만들기 화면', 'The Guild Tag under a name, and Inky\'s emblem maker')}</figcaption></figure>
</div>
<h3 class="hh-sub">${tr('직급 5개와 권한', 'Five ranks and their permissions')} ${tag('official')}</h3>
<p>${tr('직급 이름은 바꿀 수 있고, 직급마다 권한 6가지를 따로 켜고 꺼요. 아래는 미리보기 화면에 켜져 있던 그대로예요. 초대는 길드원까지 맡기고, 추방과 마크는 간부만 하게 하는 식으로 나눠요.', 'Every rank can be renamed and each has six switches. Below is how the preview screen had them set: members can invite, only officers can expel or change the emblem.')}</p>
<div class="hh-table-wrap"><table class="hh-table"><thead><tr><th scope="col">${tr('권한', 'Permission')}</th>${RANKS.map((r, i) => `<th scope="col"><span translate="no">${r}</span><small>${tr(`${i + 1}등급`, `Rank ${i + 1}`)}</small></th>`).join('')}</tr></thead>
<tbody>${PERMS.map(([p, row]) => `<tr><th scope="row">${p}</th>${row.map((v) => `<td>${v ? '<span class="hh-yes" aria-label="on">✔</span>' : '<span class="hh-no" aria-label="off">–</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<p class="hh-note">${tr('사냥터 자리는 이제 길드 단위로 맡게 돼요. 인기 사냥터를 혼자 다닌다면 업데이트 전에 들어갈 길드를 정해 두는 게 편해요.', 'Expect popular maps to be held guild by guild. If you hunt alone in busy spots, pick a guild before the 9th.')}</p>
<p class="hh-note"><b>${tr('길드원을 지금 모으세요.', 'Start recruiting now.')}</b> ${tr(`<a href="${link('/guild/')}">길드 모집·관리</a>에서 길드를 미리 만들고 가입 신청을 받아 두면, 업데이트 날 게임에서 길드를 만들자마자 바로 초대할 수 있어요. 직급·공지·일정과 참석 체크도 거기서 해요.`, `Set up your guild on <a href="${link('/guild/')}">Guilds</a> and take applications now, so you can invite everyone the moment the guild exists in game on the 9th. Ranks, notices, events and RSVPs live there too.`)}</p>
</section>`;

  // ---------- King Clang ----------
  const clang = `<section class="hh-sec wrap" id="king-clang">
<h2><span class="hh-pill">${tr('필드 보스', 'Field boss')}</span>${tr('새 필드 보스 킹 클랑 (킹크랑)', 'New field boss: King Clang')}</h2>
<div class="hh-boss">
<img class="hh-boss-img" src="${img('kingclang.gif')}" alt="${tr('킹 클랑', 'King Clang')}" width="237" height="194" loading="lazy">
<div>
<p class="hh-lead">${tr('플로리나 비치 바닷가에 새 필드 보스 킹 클랑이 나와요. 넥슨이 "가장 강한 동료를 모아 오라"고 소개한 보스라 파티로 잡는 보스예요.', 'King Clang lands on the shores of Florina Beach. Nexon\'s own line is to rally your strongest allies, so bring a party.')} ${tag('official')}</p>
<p>${tr(`플로리나 비치의 일반 몬스터 <a href="${link('/monsters/44/')}">클랑</a>(49레벨)의 보스판이에요. 레벨은 <b>50</b>이에요. 체력과 드랍은 패치 노트에서 나와요.`, `It is the boss version of <a href="${link('/monsters/44/')}">Clang</a> (level 49), already on Florina Beach. It is a <b>level 50</b> boss. HP and drops come with the patch notes.`)} ${tag('pending')}</p>
<p>${tr(`지금 클랑이 나오는 맵은 플로리나 로드의 <a href="${link('/maps/10007030/')}">로랑과 클랑</a>, <a href="${link('/maps/10007040/')}">뜨거운 모래</a>예요. 업데이트 전에 이 길을 한 번 걸어 두면 당일에 헤매지 않아요.`, `Clangs live on <a href="${link('/maps/10007030/')}">Lorang and Clang</a> and <a href="${link('/maps/10007040/')}">Hot Sand</a> on Florina Road. Walk the road once before the update so you know the way on the day.`)}</p>
<p class="hh-note">${tr(`지금 있는 필드 보스도 정해진 사람들이 젠 시간마다 지키고 있어요. 킹 클랑을 처음 보고 싶다면 업데이트 당일 채널을 돌며 찾는 쪽이 빨라요. <a href="${link('/bosses/')}">보스 목록</a>`, `Field bosses here are already camped at every spawn. To see King Clang early, channel-hop on update day. <a href="${link('/bosses/')}">All bosses</a>`)}</p>
</div></div>
</section>`;

  // ---------- party quest ----------
  const pq = `<section class="hh-sec wrap" id="party-quest">
<h2><span class="hh-pill">${tr('41레벨+', 'Lv 41+')}</span>${tr('포가튼 할로우 파티 퀘스트: 집으로 가는 길', 'Forgotten Hollow party quest: The Road Home')}</h2>
<p class="hh-lead">${tr('세계수 오염 때문에 동굴 속 집을 떠났던 요정 젤리아를 파티가 함께 집까지 데려다주는 퀘스트예요.', 'Your party walks Zelya the fairy back to the home she fled when the World Tree\'s corruption spread through the caves.')} ${tag('official')}</p>
<div class="hh-two">
<article class="hh-card">
<h3>${tr('들어가는 조건', 'To enter')}</h3>
<ul class="hh-list">
<li><b>${tr('3명 이상 파티', 'A party of 3 or more')}</b></li>
<li><b>${tr('파티원 모두 41레벨 이상', 'Everyone level 41+')}</b></li>
<li><b>${tr('제한 시간 45분', '45-minute time limit')}</b></li>
<li><b>${tr('파티원 모두 Light for the Road 퀘스트 완료', 'Everyone has "Light for the Road" done')}</b> ${tr('— 이 퀘스트는 업데이트 때 같이 들어와요.', '— it comes with the update.')}</li>
</ul>
<h3>${tr('보상', 'Rewards')}</h3>
<ul class="hh-list">
<li>${tr('단계를 깰 때마다 경험치', 'EXP for each stage cleared')}</li>
<li>${tr('마지막 단계: 물약, 주문서, 하우징 가구, 여기서만 나오는 장비 중에서 나와요', 'Final stage: a chance at potions, scrolls, housing furniture and unique equipment')}</li>
</ul>
<p><img class="hh-npc" src="${img('npc-800017.png')}" alt="" width="40" height="60" loading="lazy">${tr(`젤리아는 지금도 할로우에 있는 NPC예요. 젤리아 퀘스트(43레벨)와 할로우 퀘스트 순서는 <a href="${link('/forgotten-hollow/#quests')}">포가튼 할로우 공략</a>에 있어요.`, `Zelya is already in the Hollow. Her current quest (level 43) and the other Hollow quests are in the <a href="${link('/forgotten-hollow/#quests')}">Forgotten Hollow guide</a>.`)}</p>
</article>
<figure class="hh-fig">${pic('road-home.webp', 'The Road Home', 1100, 619)}<figcaption>${tr('파티 퀘스트 공식 그림', 'Official art')}</figcaption></figure>
</div>
<figure class="hh-fig hh-wide">${pic('pq-shot.webp', tr('파티 퀘스트 게임 화면', 'Party quest in game'), 1100, 516)}<figcaption>${tr('미리보기 게임 화면: 맵 이름은 "Hidden Street: The Abandoned House", 위에 제한 시간(37분 39초 남음), 50레벨 다크우드 몬스터를 3명이 잡고 있어요. 잡고 나면 젤리아가 "이제 우리 집으로 갈 수 있어"라고 말해요.', 'From the preview: "Hidden Street: The Abandoned House", a timer on top (37:39 left), three players on a level 50 Darkwood monster, and Zelya saying "Now we can go to my home!"')}</figcaption></figure>
</section>`;

  // ---------- Christmas in Happyville ----------
  const EVENTS = [
    { id: 'tree', title: tr('크리스마스 트리 꾸미기', 'Decorating the Christmas Tree'), pic: ['tree.webp', 900, 573],
      text: tr('최대 6명이 함께 글자, 숫자, 장식으로 트리를 꾸며요. 장식은 루디의 상점에서 사거나 이벤트 퀘스트로 받아요. 매일 들르면 나뭇가지 눈사람으로 변하는 물약을 줘요.', 'Up to 6 friends decorate the tree with letters, numbers and ornaments, bought from Rudi\'s shop or earned in event quests. Visit daily for a potion that turns you into a Branch Snowman.'),
      get: [['santa-ornament.png', tr('산타 장식', 'Santa Ornament')], ['rudolph-ornament.png', tr('루돌프 장식', 'Rudolph Ornament')], ['snowman-transformation-potion.png', tr('눈사람 변신 물약 (매일)', 'Snowman Transformation Potion (daily)')]] },
    { id: 'party', title: tr('파티 준비 (한 번만)', 'In Preparation for the Party (once)'), pic: ['rooney.webp', 706, 558],
      text: tr('엘리니아의 루니에게 해피빌 소식을 전하고, 클리프에게 펫 먹이를 가져다줘요. 한 번만 하면 끝나는 짧은 퀘스트예요.', 'Tell Rooney in Ellinia the news from Happyville, then bring Pet Food to Cliff. A short one-time quest.'),
      get: [['', tr('경험치', 'EXP')], ['', tr('인기도 +1', 'Fame +1')]] },
    { id: 'lost', title: tr('길 잃은 루돌프 찾기 → 루돌프의 뿔', 'Find the Lost Rudolph → Rudolph\'s Horn'), pic: ['lost-rudolph.webp', 672, 515],
      text: tr('클리프의 마법 지팡이를 들고 메이플 월드를 헤매는 루돌프를 찾아 길들여서 해피빌로 보내요.', 'Take Cliff\'s Magic Cane, find Rudolph wandering Maple World and tame him so he gets home.'),
      get: [['rudolphs-horn.png', tr('루돌프의 뿔', 'Rudolph\'s Horn')]] },
    { id: 'torr', title: tr('토르의 뿔 → 루돌프의 빨간 코', 'Torr\'s Horn → Rudolph\'s Red Nose'), pic: ['torr.webp', 200, 302, 'hh-small'],
      text: tr('뿔을 잃어버린 토르를 도와 뿔을 찾아 주면 빨간 코를 줘요. 헷갈리기 쉬운데, 루돌프를 데려오면 뿔, 토르에게 뿔을 돌려주면 코예요.', 'Help Torr get his antlers back. Easy to mix up: bring Rudolph home for the horn, give Torr his antlers back for the nose.'),
      get: [['rudolph-red-nose.png', tr('루돌프의 빨간 코', 'Rudolph\'s Red Nose')], ['circular-tree-ornament.png', tr('트리 장식 1개 무작위 (원형 트리 장식·특대형 별·크리스마스 화환)', '1 random tree decoration (Circular Tree Ornament, King-sized Star, Maplemas Wreath)')]] },
    { id: 'snowball', title: tr('해피빌의 맛있는 눈덩이 → 마법 양말', 'Tasty Snowball from Happyville → Magic Socks'), pic: ['cliff.webp', 200, 227, 'hh-small'],
      text: tr('해피빌 몬스터가 눈을 먹어 치우고 있어요. 몬스터를 잡아 맛있는 눈덩이를 모아 클리프에게 가져가면 마법 크리스마스 양말을 줘요. 양말은 흔들의자, 샹들리에, 전구 트리 같은 가구로 바꿔요.', 'Happyville\'s monsters are eating the snow. Hunt them for Delicious Snowballs and bring them to Cliff for Magic Christmas Socks, which trade for furniture like the Checkered Rocker, the Chandelier and the Light Bulb Tree.'),
      get: [['delicious-snowball.png', tr('맛있는 눈덩이', 'Delicious Snowball')], ['magic-christmas-socks.png', tr('마법 크리스마스 양말', 'Magic Christmas Socks')]] },
    { id: 'gift', title: tr('클리프의 선물 (매주)', 'A Gift From Cliff (weekly)'), pic: ['cliffs-gift.png', 32, 32, 'hh-big'],
      text: tr('혼자 연휴를 보내는 친구들에게 클리프의 선물을 대신 전해 줘요. 매주 새 친구가 선물을 기다려요.', 'Deliver Cliff\'s gifts to friends spending the holidays alone. A new friend waits each week.'),
      get: [['cliffs-gift.png', tr('크리스마스 소비 아이템 1개 무작위', '1 random Christmas consumable')], ['circular-tree-ornament.png', tr('트리 장식 1개 무작위', '1 random tree decoration')], ['', tr('메이플마스 가구 상자 1개 (골라 받기)', '1 Maplemas Furniture Box (pick one)')]] },
    { id: 'claws', title: tr('메이플 클로스의 선물 상자', 'Maple Claws\' Gift Box'), pic: ['maple-claws.webp', 448, 632, 'hh-small'],
      text: tr('메이플 월드 곳곳에 나타나는 말썽꾸러기 루돌프를 잡아 훔쳐 간 빨간 코 선물 상자를 되찾아 메이플 클로스에게 가져가요.', 'Catch the Delinquent Rudolphs popping up around Maple World and return the Red-Nose Gift Boxes to Maple Claws.'),
      get: [['mapleclaws-gift-box.png', tr('메이플 클로스의 선물 상자', 'Maple Claws\' Gift Box')], ['', tr('열면 크리스마스 소비 아이템 1개 + 메이플마스 가구 상자 1개', 'Opens into 1 Christmas consumable + 1 Maplemas Furniture Box')]] }
  ];
  const christmas = `<section class="hh-sec wrap" id="christmas">
<h2><span class="hh-pill hh-pill-red">${tr('크리스마스', 'Christmas')}</span>${tr('해피빌 크리스마스 이벤트 7가지', 'Seven Christmas events in Happyville')}</h2>
<p class="hh-lead">${tr('크리스마스 마을 해피빌(행복한 마을)이 열려요. 보상은 대부분 집 꾸미기 가구와 장식이고, 캐릭터 얼굴에 다는 루돌프의 빨간 코는 토르 퀘스트에서 나와요.', 'Happyville opens for Christmas. Most rewards are housing furniture and decorations; Rudolph\'s Red Nose comes from Torr\'s quest.')} ${tag('official')}</p>
<figure class="hh-fig hh-wide">${pic('happyville.webp', tr('해피빌', 'Happyville'), 1100, 619)}</figure>
<div class="hh-events">${EVENTS.map((e, i) => `<article class="hh-event" id="xmas-${e.id}">
<div class="hh-event-stage">${pic(e.pic[0], '', e.pic[1], e.pic[2], e.pic[3] ? `hh-sprite ${e.pic[3]}` : '')}</div>
<div class="hh-event-body">
<h3><span class="hh-num">${i + 1}</span>${e.title}</h3>
<p>${e.text}</p>
<ul class="hh-gets">${e.get.map(([f, t]) => `<li>${f ? icon(f) : '<span class="hh-dot" aria-hidden="true"></span>'}<span>${t}</span></li>`).join('')}</ul>
</div>
</article>`).join('\n')}</div>
<p class="hh-note"><b>${tr('해피빌은 12월 9일부터 1월 5일까지 열려요.', 'Happyville is open December 9 – January 5.')}</b> ${tr('토르의 뿔과 맛있는 눈덩이는 10레벨 이상 몬스터를 잡으면 모여요.', 'Torr\'s Horn and the Tasty Snowball count level 10+ monsters.')} ${tag('official')}</p>
<p class="hh-note">${tr('빨간 코와 뿔의 능력치는 패치 노트에서 나와요.', 'Stats for the nose and horn come with the patch notes.')} ${tag('pending')}</p>
</section>`;

  const FURN = [
    ['checkered-rocker.gif', tr('체크무늬 흔들의자', 'Checkered Rocker'), 'socks'], ['maplemas-chandelier.png', tr('메이플마스 샹들리에', 'Maplemas Chandelier'), 'socks'], ['maplemas-light-bulb-tree.gif', tr('메이플마스 전구 트리', 'Maplemas Light Bulb Tree'), 'socks'],
    ['wooden-doll-santa.png', tr('메이플마스 나무 인형 (산타)', 'Maplemas Wooden Doll (Santa)'), 'box'], ['wooden-doll-reindeer.png', tr('메이플마스 나무 인형 (순록)', 'Maplemas Wooden Doll (Reindeer)'), 'box'], ['wooden-doll-snowman.png', tr('메이플마스 나무 인형 (눈사람)', 'Maplemas Wooden Doll (Snowman)'), 'box'],
    ['potted-poinsettia.png', tr('포인세티아 화분', 'Potted Poinsettia'), 'box'], ['winter-snowglobe.gif', tr('겨울 스노글로브', 'Winter Snow Globe'), 'box'], ['maplemas-tree-garland.gif', tr('메이플마스 트리 가랜드', 'Maplemas Tree Garland'), 'box']
  ];
  const furniture = `<section class="hh-sec wrap" id="furniture">
<h2><span class="hh-pill hh-pill-red">${tr('가구', 'Furniture')}</span>${tr('크리스마스 가구 9종과 얻는 곳', 'Nine Christmas furniture pieces and where they come from')}</h2>
<p class="hh-lead">${tr('위 3개는 마법 양말로 바꾸고, 아래 6개는 메이플마스 가구 상자(클리프의 선물·메이플 클로스 상자)에서 하나를 골라 받아요.', 'The first three trade for Magic Socks; the other six are picks from the Maplemas Furniture Box (Cliff\'s gifts and Maple Claws\' box).')} ${tag('official')}</p>
<ul class="hh-furn">${FURN.map(([f, t, how]) => `<li>${icon(f)}<b>${t}</b><small>${how === 'socks' ? tr('마법 양말 교환', 'Magic Socks') : tr('가구 상자에서 선택', 'Furniture Box pick')}</small></li>`).join('')}</ul>
</section>`;

  // ---------- New Year + Winter Box ----------
  const newYear = `<section class="hh-sec wrap" id="new-year">
<h2><span class="hh-pill hh-pill-gold">${tr('새해', 'New Year')}</span>${tr('새해 언덕: 공격력 +27 버프와 인기도 +27 러브레터', 'New Year Hill: the +27 attack buff and the +27 fame letter')}</h2>
<p class="hh-lead"><b>${tr('12월 31일 ~ 1월 1일', 'December 31 – January 1')}</b>. ${tr('2027년 새해를 다 같이 맞는 새해 언덕이 열려요. 작은 폭죽·큰 폭죽을 터뜨리고, 특별 상점에서 기념 아이템을 메소로 사요.', 'New Year Hill opens to ring in 2027: set off Small and Big Fireworks and buy keepsakes for mesos at the Special Shop.')} ${tag('official')}</p>
<figure class="hh-fig hh-wide">${pic('new-year-hill.webp', tr('새해 언덕', 'New Year Hill'), 1100, 486)}</figure>
<div class="hh-two">
<article class="hh-card hh-buy">${icon('happy-new-year-buff.png')}<div><h3 translate="no">Happy New Year! ${tr('버프', 'Buff')}</h3>
<p>${tr('<b>10분 동안 공격력·마력 +27.</b> 공격력 60% 무기 주문서(+2)를 13장 넘게 성공한 만큼이에요. 새해 언덕 상점에서 2,000 메소에 10개까지 사요. 보스 잡기 직전에 쓰면 좋아요.', '<b>+27 attack and magic attack for 10 minutes.</b> That is more than 13 passed 60% weapon attack scrolls (+2 each). 2,000 mesos each at the New Year Hill shop, up to 10. Pop it right before a boss.')}</p></div></article>
<article class="hh-card hh-buy">${icon('mysterious-loveletter.png')}<div><h3>${tr('수수께끼의 러브레터', 'Mysterious Love Letter')}</h3>
<p>${tr('<b>쓰면 인기도 +27.</b> 새해 언덕 상점에서 10만 메소에 1장 사고, 다른 사람과 거래도 돼요. 하루 한 번 올리던 인기도를 한 번에 27 올려요. 인기도 조건이 붙은 장비를 노린다면 이걸로 채우면 돼요.', '<b>Fame +27 on use.</b> The New Year Hill shop sells one for 100,000 mesos, and players can trade it. Twenty-seven days of fame in one go, handy for gear with a fame requirement.')}</p></div></article>
</div>
</section>`;

  const winter = `<section class="hh-sec wrap" id="winter-box">
<h2><span class="hh-pill hh-pill-gold">${tr('새해 이후', 'After New Year')}</span>${tr('겨울 상자: 스노보드 얻는 법', 'Winter Boxes: how to get a snowboard')}</h2>
<div class="hh-boss">
<img class="hh-boss-img hh-poch" src="${img('polar-bear-poch.gif')}" alt="${tr('북극곰 포치', 'Polar Bear Poch')}" width="65" height="80" loading="lazy">
<div>
<p class="hh-lead"><b>${tr('1월 6일 ~ 1월 19일', 'January 6 – January 19')}</b>. ${tr('새해가 지나면 시작해요. 헤네시스, 커닝시티, 해피빌의 북극곰 포치에게 말을 건 뒤 사냥을 나가면 몬스터가 겨울 상자를 떨어뜨려요.', 'Starts after New Year. Talk to Polar Bear Poch in Henesys, Kerning City or Happyville, then go hunting: monsters drop Winter Boxes.')} ${tag('official')}</p>
<p>${tr('상자를 열면 스노보드나 겨울 간식, 다른 소비 아이템이 나와요. 스노보드는 색을 고르는 게 아니라 상자에서 무작위로 나와요.', 'A box gives a snowboard, winter snacks or other consumables. The snowboard colour is random.')}</p>
<ul class="hh-boards">${[['sky', tr('스카이 스노보드', 'Sky Snowboard')], ['aqua', tr('아쿠아 스노보드', 'Aqua Snowboard')], ['silver', tr('실버 스노보드', 'Silver Snowboard')]].map(([k, t]) => `<li><img src="${img(`${k}-snowboard-gif.gif`)}" alt="" width="80" height="69" loading="lazy"><span>${t}</span></li>`).join('')}</ul>
</div></div>
</section>`;

  // ---------- four Forgotten Hollow quests that start on 12/9 (client data: data/quests-raw.json 10617–10620) ----------
  const NQ = [
    [10617, 'Matters of the Heart', 45, tr('니로스', 'Nyroth'), tr('그을린 두루마리를 연금술사에게 전해요.', 'Take the scorched scroll to the alchemist.'), '10,400'],
    [10618, 'A Memory of Iron', 45, tr('연금술사', 'the alchemist'), tr(`<a href="${link('/monsters/58/')}">에코퍼스</a> 50마리를 잡아요.`, `Defeat 50 <a href="${link('/monsters/58/')}">Echopus</a>.`), '10,400'],
    [10619, 'A Heart of Stillness and Wood', 50, tr('요정 중재자', 'the fairy mediator'), tr(`<a href="${link('/items/4000033-cursed-doll/')}">저주받은 인형</a> 30개, <a href="${link('/items/4000057-duskmander-tail/')}">더스크맨더의 꼬리</a> 20개를 모아요.`, `Gather 30 <a href="${link('/items/4000033-cursed-doll/')}">Cursed Dolls</a> and 20 <a href="${link('/items/4000057-duskmander-tail/')}">Duskmander Tails</a>.`), '12,900'],
    [10620, "The Sage's Burden", 50, tr('요정 중재자', 'the fairy mediator'), tr('땅 위로 올라가 현자에게 알려요.', 'Go back up and warn the sage.'), '12,900']
  ];
  const newQuests = `<section class="hh-sec wrap" id="new-quests">
<h2><span class="hh-pill">${tr('45레벨+', 'Lv 45+')}</span>${tr('업데이트로 열리는 할로우 퀘스트 4개', 'Four Hollow quests that open with the update')}</h2>
<p class="hh-lead">${tr('게임 데이터에 업데이트 날부터 받을 수 있는 포가튼 할로우 퀘스트가 4개 들어 있어요. 이어지는 퀘스트라 순서대로 깨요. 세계수를 갉아먹는 악의의 정체 <b>칼리고</b>가 처음 나와요.', 'The game data has four Forgotten Hollow quests that unlock with the update. They chain, so do them in order. They introduce <b>Caligo</b>, the malice eating the World Tree.')} ${tag('data')}</p>
<div class="hh-table-wrap"><table class="hh-table"><thead><tr><th scope="col">${tr('퀘스트', 'Quest')}</th><th scope="col">${tr('레벨', 'Level')}</th><th scope="col">${tr('할 일', 'What to do')}</th><th scope="col">${tr('경험치', 'EXP')}</th></tr></thead>
<tbody>${NQ.map(([id, n, lv, , what, exp]) => `<tr><th scope="row"><span translate="no">${n}</span></th><td>${lv}</td><td>${what}</td><td>${exp}</td></tr>`).join('')}</tbody></table></div>
<p class="hh-note">${tr('인형과 꼬리는 지금 시장에서 싸게 살 수 있어요. 업데이트 뒤엔 찾는 사람이 몰려요.', 'Dolls and tails are cheap on the market now; demand jumps after the update.')}</p>
</section>`;

  // ---------- balancing, gear, quests ----------
  const pct = (n) => Math.round((n / 1000) * 100);
  const balance = `<section class="hh-sec wrap" id="balance">
<h2><span class="hh-pill">${tr('예고', 'Announced')}</span>${tr('직업 밸런스, 새 장비, 새 퀘스트', 'Job balancing, new gear and new quests')}</h2>
<p class="hh-lead">${tr('미리보기 끝에 "직업 밸런스"가 한 줄 들어 있어요. 글클메가 직업 수치를 고친 건 지금까지 10월 29일 한 번(궁수 명중, 법사 공격 마법 상향)이고, 미리보기에 직업 밸런스가 적힌 건 이번이 처음이에요.', 'The preview closes with one line: Job Balancing. Classic World has changed class numbers once so far (Oct 29: bowman accuracy and mage attack spells up), and this is the first preview to name it.')} ${tag('official')}</p>
<div class="hh-two">
<article class="hh-card"><h3>${tr(`랭킹 1,000명 직업 비율 (${RANK.at})`, `Top 1,000 by class (${RANK.at})`)}</h3>
<ul class="hh-bars">${[['Thief', tr('도적', 'Thief')], ['Magician', tr('법사', 'Magician')], ['Warrior', tr('전사', 'Warrior')], ['Bowman', tr('궁수', 'Bowman')]].map(([k, t]) => `<li><span>${t}</span><i style="--w:${pct(RANK.top1000[k])}%"></i><b>${RANK.top1000[k]}</b></li>`).join('')}</ul>
<p>${tr(`1,000명 중 도적이 ${RANK.top1000.Thief}명으로 절반이 넘어요. 100위 안에선 도적 ${RANK.top100.Thief}명, 궁수 ${RANK.top100.Bowman}명이에요. 어느 직업이 바뀌는지는 패치 노트에서 나와요. <a href="${link('/rank/')}">지금 랭킹 보기</a>`, `Thieves hold ${RANK.top1000.Thief} of the top 1,000; in the top 100 it is ${RANK.top100.Thief} thieves to ${RANK.top100.Bowman} bowmen. Which classes change comes with the patch notes. <a href="${link('/rank/')}">Live ranking</a>`)} ${tag('pending')}</p></article>
<article class="hh-card"><h3>${tr('새 장비 3종 (먼저 공개된 것)', 'Three new pieces shown so far')}</h3>
<ul class="hh-gets hh-gear">${[['manhole-cover.png', tr('맨홀 뚜껑', 'Manhole Cover'), 'Manhole Cover', tr('방패', 'Shield')], ['iron-truncheon.png', tr('쇠 몽둥이', 'Iron Truncheon'), 'Iron Truncheon', tr('한손 둔기', 'One-handed blunt weapon')], ['spiked-mace.png', tr('스파이크 메이스', 'Spiked Mace'), 'Spiked Mace', tr('두손 둔기', 'Two-handed blunt weapon')]].map(([f, k, e, t]) => `<li>${icon(f)}<span><b>${ko ? `${k} <small translate="no">${e}</small>` : `<span translate="no">${e}</span>`}</b> · ${t}</span></li>`).join('')}</ul>
<p>${tr('셋 다 방패·둔기라서 페이지(둔기 전사)가 가장 먼저 쓸 장비예요. 능력치와 착용 레벨은 패치 노트에서 나와요.', 'Shield, one-handed and two-handed blunt: Pages are the first class these fit. Stats and level requirements come with the patch notes.')} ${tag('pending')}</p>
<p><a href="${link('/equipment/')}">${tr('직업별 장비 보기', 'Gear by class')}</a></p></article>
</div>
<h3 class="hh-sub">${tr('새 퀘스트가 들어오는 곳', 'Where new quests arrive')} ${tag('official')}</h3>
<p class="hh-chips">${[tr('리스항구', 'Lith Harbor'), tr('헤네시스', 'Henesys'), tr('엘리니아', 'Ellinia'), tr('플로리나 비치', 'Florina Beach'), tr('포가튼 할로우', 'Forgotten Hollow')].map((x) => `<span class="hh-chip">${x}</span>`).join('')}</p>
<p>${tr(`하우징, 제작 편의 개선도 같이 들어와요. 새 퀘스트 보상이 나오면 <a href="${link('/quests/best-exp/')}">경험치 퀘스트</a>와 <a href="${link('/quests/best-meso/')}">돈 버는 퀘스트</a> 순위에 넣어요.`, `Housing and crafting improvements come too. Once the new quests are out they go into <a href="${link('/quests/best-exp/')}">best EXP quests</a> and <a href="${link('/quests/best-meso/')}">best meso quests</a>.`)}</p>
</section>`;

  const pending = [
    tr('길드 인원 늘리는 비용', 'Guild expansion cost'), tr('킹 클랑 체력·드랍', 'King Clang HP and drops'), tr('Light for the Road 퀘스트 받는 곳', 'Where Light for the Road starts'),
    tr('새해 언덕 상점 가격', 'New Year Hill shop prices'), tr('크리스마스 보상 전체 목록', 'Full Christmas reward lists'), tr('직업 밸런스 실제 내용', 'The actual class changes'), tr('새 장비 능력치', 'New gear stats')
  ];
  const faq = `<section class="hh-sec wrap" id="faq">
<h2>${tr('자주 묻는 질문', 'FAQ')}</h2>
<div class="hh-faq">${hhFaq(lang).map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>
<div class="hh-pending"><h3>${tr('패치 노트에서 나올 것', 'Coming with the patch notes')} ${tag('pending')}</h3><ul>${pending.map((p) => `<li>${p}</li>`).join('')}</ul>
<p class="hh-note">${tr(`패치 노트가 나오면 이 페이지에 바로 채워요. 마지막 정리: ${HH_UPDATED}`, `Filled in here as soon as the patch notes are out. Last updated ${HH_UPDATED}.`)}</p></div>
<p class="hh-links"><a href="${link('/forgotten-hollow/')}">${tr('포가튼 할로우 공략', 'Forgotten Hollow guide')}</a><a href="${link('/updates/')}">${tr('사이트 업데이트 소식', 'Site updates')}</a><a href="${link('/bosses/')}">${tr('보스', 'Bosses')}</a></p>
</section>`;

  return `<link rel="stylesheet" href="__HH_CSS__">
<div class="hh">${hero}${toc}${legend}${prep}${guild}${clang}${pq}${newQuests}${christmas}${furniture}${newYear}${winter}${balance}${faq}</div>`;
}
