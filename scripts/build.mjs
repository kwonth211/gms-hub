// Static site generator for GMS Hub. No dependencies: `node scripts/build.mjs`.
import { plusPerks } from '../assets/plus-perks.js';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spriteSvg, heroScene, spriteDataPng } from './sprites.mjs';
import { monsterIndex, monsterDetail, monsterPath, monsterName, mapPath, bossIndex } from './monster-pages.mjs';
import { buildWorkbooks } from './workbooks.mjs';
import { collectMaps, mapDetail, mapIndex, mapName, regionName } from './map-pages.mjs';
import { mapRoutes, routeText } from './map-routes.mjs';
import { buildAskDocs } from './build-ask-docs.mjs';
import { NEWBIE_HUB, NEWBIE_PAGES, newbiePath, newbieHubBody, newbiePageBody, newbieTermsLd, newbieRoadmap } from './newbie-pages.mjs';
import { collectQuests, questIndex, questBestBody, questMoneyBody, questPath, questName, setQuestGuides, areaName as questArea } from './quest-pages.mjs';
import { questGuideData, questGuideBody } from './quest-guide.mjs';
import { fhBody } from './forgotten-hollow.mjs';
import { hhBody, hhFaq, HH_OPEN } from './hearth-hollow.mjs';
import { computeReport, reportBody } from './weekly-report.mjs';
import { skillsBody } from './skill-pages.mjs';
import { forgeBody } from './forge-page.mjs';
import { sellBody, scrollProfitBody, tradeBoardBody, owlBody } from './trade-pages.mjs';
import { EQ_CLASSES, equipPath, collectEquipment, equipmentIndexBody, equipmentClassBody } from './equipment-pages.mjs';
import { rankBody } from './rank-page.mjs';
import { populationBody, populationFaq } from './population-page.mjs';
import { megaphoneBody } from './megaphone-page.mjs';
import { scamBody } from './scam-page.mjs';
import { nextSteps } from './next-steps.mjs';
import { selectRoutes, routeCards, publicTrainingData, publicRates, rateNum, jobNames, validateTraining } from '../assets/training-evidence.js';
import { loadLocales, loadMemory, entityMatcher, localizePage, clientKeys, TX_RUNTIME } from './i18n.mjs';
import { SKILLS as DMG_SKILLS, windowRange as dmgWindow, hitRange as dmgHit, hitsToKill as dmgKill, accuracyNeeded as dmgAccNeed } from '../assets/damage-calc.js';
import { indexEntry } from '../assets/search-index.js';
import { newsInner } from '../assets/official-news.js';
import { huntLedgerBody, huntRecommendationsBody } from './hunt-ledger.mjs';
import { alertIcon } from '../assets/my-alerts-model.js';
import { plusBody } from './plus-page.mjs';
import { alertsBody } from './alerts-page.mjs';
import { partyBody } from './party-page.mjs';
import { guildBody } from './guild-page.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

const config = readJson('site.config.json');
// Local test build: GMS_API=http://localhost:8788 node scripts/build.mjs (never for a deploy).
if (process.env.GMS_API) config.voteApi = process.env.GMS_API;
const GOOGLE_CONSENT_BOOT = fs.readFileSync(path.join(root, 'assets/google-consent.js'), 'utf8');
const sites = readJson('data/sites.json');
const training = readJson('data/training.json');
const editorialEvidence = readJson('data/editorial/korean-guides.json');
validateTraining(training, editorialEvidence);
const itemsData = readJson('data/items.json');
// Classic World items whose client data has no Korean name (cosmetics, cash items) get one from data/item-names-ko.json,
// so Korean pages never mix in English item names.
{
  const extra = readJson('data/item-names-ko.json').names;
  for (const it of itemsData.items) if (!it.ko && extra[it.id]) it.ko = extra[it.id];
}
const scrolls = readJson('data/scrolls.json');
// Korean pages use the client's own tier names (하급·중급·상급·혼돈); English keeps Lesser/Intermediate/Greater/Chaos.
const tierName = (lang, s) => (lang === 'ko' ? s.ko : s.name);
const drops = readJson('data/drops.json');
const boxes = readJson('data/boxes.json');
// Long-form articles; each body lives in data/guides/<slug>.<lang>.html and exists in one language only.
const guides = readJson('data/guides.json').guides.map((g) => ({
  ...g,
  body: fs.readFileSync(path.join(root, 'data', 'guides', `${g.slug}.${g.lang}.html`), 'utf8')
}));

const publishedGuides = guides.filter((g) => g.status === 'published');
for (const g of guides) {
  if (!['published', 'withheld'].includes(g.status)) throw new Error(`Missing editorial review: ${g.slug}`);
  if (g.status === 'published' && (!g.sources.length || !g.evidenceKind || !g.reviewed)) throw new Error(`Missing evidence: ${g.slug}`);
  if (g.evidenceKind === 'conditional-guide' && (!g.evidenceRefs?.length || g.evidenceRefs.some(id => !editorialEvidence.sources.some(s => s.id === id)))) throw new Error(`Unresolved guide evidence: ${g.slug}`);
  if (g.status === 'withheld' && !g.reviewReason) throw new Error(`Missing review reason: ${g.slug}`);
}
const LANGS = ['ko', 'en'];
// zh, ja… are not templated: each is the finished English page run through i18n/<code>.json (see scripts/i18n.mjs).
// zh and ja are built again (owner 2026-12-01: "검색엔진에만 빼고 유입은 가능하게"): visitors can use them, search engines
// cannot (every zh/ja page is noindex, out of the sitemap and out of hreflang; see indexedIn below). They were dropped
// on 2026-11-28 after the AdSense rejection as a guess, not for a stated reason.
const LOCALES = loadLocales(root);
const ALL_LANGS = [...LANGS, ...LOCALES.map((l) => l.code)];
const HREFLANG = { ko: 'ko', en: 'en', ...Object.fromEntries(LOCALES.map((l) => [l.code, l.hreflang])) };
// Every page lists every language again (owner 2026-12-01: Chinese and Japanese players must be able to get in); zh/ja
// stay noindex, so the menu links are for people, not for search.
const MENU_LANGS = () => ALL_LANGS;
// Search Console (28 days to 2026-11-12): the machine-translated zh/ja database pages (one per item, monster, map and
// quest, about 2,600 of them) drew 2 impressions, and most sat in "crawled - currently not indexed", diluting the site.
// They stay on the site for visitors but are noindex, out of the sitemap and out of hreflang; zh/ja keep the home,
// tools, guides and list pages.
// 2026-11-15 (AdSense review): the zh/ja guides and tools are machine-translated, shorter than the originals and mix
// simplified with traditional characters; 28 days brought them 6 impressions. All zh/ja pages are now noindex too.
const indexedIn = (lang) => LANGS.includes(lang);
const LANG_NAMES = { ko: '한국어', en: 'English', ...Object.fromEntries(LOCALES.map((l) => [l.code, l.name])) };
const BUILD_DATE = new Date().toISOString().slice(0, 10);
const SITE_COUNT = sites.categories.reduce((n, c) => n + c.sites.length, 0);

const T = {
  ko: {
    gameName: '글로벌 메이플스토리 클래식 월드',
    gameBadge: '글로벌 메이플스토리 클래식 월드 전용',
    navLinks: '사이트 모음',
    navTraining: "사냥터 추천",
    navScroll: '주문서 계산기',
    navDrop: '드랍 찾기·확률',
    navPrice: '시세 사이트 찾기',
    navMarket: '실시간 시세',
    navAbout: '소개',
    navGuides: '가이드',
    switchLang: 'English',
    homeTitle: '글클메 허브: 시세·사냥터 추천·몬스터 DB·스킬트리 | GMS Hub',
    homeDesc: '글클메 경매장처럼 쓰는 실시간 자유시장 시세·확성기, 직업별 사냥터 추천, 퀘스트 공략, 몬스터 드랍·장비 DB, 스킬트리를 한곳에서 찾아요.',
    heroKicker: '글클메 유저를 위한 길잡이',
    heroTitle: '오늘은 뭘 찾으세요?',
    heroSub: '장공을 검색하면 얼마에 팔렸는지, 지금 어디서 파는지 나와요.',
    searchPlaceholder: '아이템, 몬스터, 사냥터 검색',
    statSites: '수록 사이트',
    statCats: '카테고리',
    purposeHeading: '무엇을 찾으세요?',
    purposes: {
      official: '공지·패치 확인',
      community: '질문·파티 구하기',
      database: '아이템·몬스터 정보',
      guides: '공략 읽기',
      market: '시세 확인',
      timers: '보스 시간 체크',
      planners: '빌드 짜기'
    },
    toc: '카테고리',
    sitesUnit: '곳',
    visit: '바로가기',
    recommend: '추천',
    sortPopular: '추천순',
    sortDefault: '기본순',
    showAll: '전체 보기',
    filtering: '{name}만 보는 중',
    favHeading: '즐겨찾기',
    favDesc: '별(☆)을 누른 사이트가 여기 모여요. 이 브라우저에 저장되고, 디스코드로 로그인하면 다른 기기에서도 이어져요.',
    favAdd: '즐겨찾기에 추가',
    favRemove: '즐겨찾기에서 빼기',
    noResults: '검색 결과가 없어요.',
    statSource: '출처',
    langNames: { ko: '한국어', en: 'EN', zh: '中文', ja: '日本語', es: 'ES', pt: 'PT' },
    toolsHeading: 'GMS Hub 자체 도구',
    trCardDesc: "직업·레벨별 진입 조건, 사냥 동선과 물약 비용을 한눈에 봐요.",
    scCardDesc: 'Lesser·Intermediate·Greater·Chaos 주문서로 몇 번 붙고 터질 확률이 얼마인지 계산해요.',
    dropCardDesc: "입력한 드랍률이 일정하고 시도가 독립일 때의 획득 확률을 계산해요.",
    open: '열기',
    faqHeading: '자주 묻는 질문',
    sourcesLabel: '출처',

    trTitle: "글클메 사냥터 추천·정리: 레벨별·직업별 (표도·창맨·썬콜·클레릭) | GMS Hub",
    trDesc: "35 표도, 45 클레릭, 52 스피어맨처럼 레벨과 직업을 고르면 갈 사냥터가 나와요. 진입 조건, 층별 동선, 물약 비용, 다음에 옮길 레벨까지 알려 줘요.",
    trH1: "레벨별·직업별 사냥터 추천",
    trLead: "레벨과 직업을 고르세요. 지금 잡을 몬스터와 다음에 갈 사냥터가 나와요.",
    level: '내 레벨',
    showSpots: '찾기',
    trResultTitle: '{lv}레벨 추천 사냥터',
    trNone: '이 레벨을 추천 구간에 넣은 자료가 없어요.',
    agree: '{n}곳 추천',
    higher: '내 레벨보다 {d} 높음',
    expHr: '최대 경험치/시간',
    trAll: '전체 사냥터 목록',
    colMap: '맵',
    colMonsters: '몬스터 (레벨)',
    colRecs: '출처별 추천 레벨',
    colExp: '경험치/시간',
    caution: '주의',
    trSourcesHeading: '출처',
    trBandNav: "레벨별 사냥 동선",
    trBandTitle: "글클메 {a}~{b}레벨 사냥터 추천 · 조건과 동선 | GMS Hub",
    trBandTitleClass: "글클메 {a}~{b}레벨 사냥터 추천: {mid} 표도·창맨·썬콜·클레릭 직업별 | GMS Hub",
    trBandDesc: "{who}{a}~{b}레벨에 갈 수 있는 사냥터 {n}곳의 진입 조건, 직업별 처치 타수, 물약 비용, 동선을 정리했어요.",
    trBandH1: "{a}~{b}레벨 사냥터 추천",
    trBandH1Class: "{a}~{b}레벨 사냥터 추천 (직업별)",
    trBandLead: "{a}~{b}레벨에 갈 수 있는 사냥터 {n}곳이에요. 같은 레벨이어도 직업과 장비에 따라 옮기는 시점이 달라져요.",
    trBandFinder: "내 조건으로 사냥터 찾기",
    noDate: '날짜 표기 없음',

    scTitle: '글클메 주문서 확률 계산기: 하급 100%·중급 60%·상급 10%·혼돈 10% | GMS Hub',
    scDesc: '글로벌 메이플스토리 클래식 월드 주문서 성공률(Lesser 100%, Intermediate 60%, Greater 10%, Chaos 10%)로 성공 횟수 분포, 파괴 확률, 평균 상승치를 계산해요.',
    scH1: '주문서 계산기',
    scLead: '주문서와 바를 개수를 고르세요. 몇 장씩 성공할 확률이 얼마인지 나와요.',
    scTier: '주문서 등급',
    scLadder: '주문서 종류 (상승치)',
    scCustom: '직접 입력',
    scCustomGain: '성공 1회당 상승치',
    scCount: '바를 주문서 개수',
    scPrice: '주문서 1장 가격 (메소)',
    calc: '계산하기',
    resGain: '평균 상승치 (안 터졌을 때)',
    resPass: '평균 성공 횟수 (안 터졌을 때)',
    resAll: '전부 성공할 확률',
    resBoom: '파괴될 확률',
    resUsed: '평균 사용 장수',
    resCost: '평균 비용',
    distHeading: '성공 횟수별 확률',
    distSucc: '{k}번 성공',
    distBoom: '파괴',
    tierTable: '주문서 등급별 확률',
    ladderTable: '종류별 상승치',
    colTier: '등급',
    colSuccess: '성공률',
    colBoom: '실패 시 파괴',
    colLadder: '종류',
    colExpected: '1장당 기대 상승치',

    dropTitle: '글클메 아이템 어디서 나와요? 드랍 몬스터 찾기·확률 계산기 | GMS Hub',
    dropDesc: '글클메 아이템 이름을 넣으면 떨어뜨리는 몬스터와 레벨, 많이 나오는 맵을 바로 보여 줘요. 자주 찾는 장비·주문서의 드랍 몬스터 표, 몇 마리 잡아야 나오는지 계산하는 확률 계산기, 넥슨 공식 상자 확률도 있어요.',
    dropH1: '드랍 몬스터 찾기 · 확률 계산기',
    dropLead: '아이템 이름을 넣으면 어떤 몬스터가 떨어뜨리는지 나와요. "1% 템, 100번이면 나오나?"도 여기서 계산해요.',
    rateInput: '드랍률 (%)',
    rateHint: '예: 1/500이면 0.2',
    killsInput: '시도 횟수 (상자 개수 · 사냥 수)',
    resAtLeastOne: '한 번 이상 얻을 확률',
    resExpected: '기대 획득 개수',
    resNeed50: '50% 확률로 얻으려면',
    resNeed90: '90% 확률로 얻으려면',
    resNeed99: '99% 확률로 얻으려면',
    times: '회',
    boxHeading: '넥슨 공식 상자 확률',
    boxLead: '넥슨이 공지한 글로벌 메이플스토리 클래식 월드 랜덤박스 확률이에요. 아이템을 누르면 계산기에 확률이 들어가요.',
    boxPost: '넥슨 공지 원문',
    colChance: '확률',
    boxUpcoming: '예정 확률',
    boxSearch: '아이템 이름 검색',
    monsterHeading: '몬스터 드랍률',
    monsterNote: '넥슨 공식 확률 페이지에는 랜덤박스 확률만 있고 몬스터 드랍률은 없어요. 그래서 여기에는 확인된 드랍률만 올려요.',
    dbHeading: '몬스터 드랍률 데이터',
    dbLead: '행을 누르면 계산기에 바로 들어가요.',
    dbSearch: '몬스터나 아이템 이름 검색',
    dbEmpty: '아직 확인된 드랍률이 없어요. 몬스터별 드랍 목록은 사이트 모음의 DB 사이트에서 볼 수 있어요.',
    colMob: '몬스터',
    colItem: '아이템',
    colRate: '드랍률',
    colSource: '출처',
    colNote: '비고',
    formulaHeading: '계산 방법',
    formula: [
      '한 번 이상 얻을 확률 = 1 − (1 − p)ⁿ',
      '기대 획득 개수 = n × p',
      'c 확률로 얻는 데 필요한 횟수 = ⌈ ln(1 − c) / ln(1 − p) ⌉'
    ],

    dataUpdated: '데이터 갱신',
    aboutTitle: 'GMS Hub 소개',
    aboutDesc: 'GMS Hub는 글로벌 메이플스토리 클래식 월드 유저를 위한 비공식 팬 사이트예요.',
    aboutH1: 'GMS Hub 소개',
    aboutBody: `<p>GMS Hub는 <strong>글로벌 메이플스토리 클래식 월드</strong>(글클메)를 하는 한국어·영어 유저를 위한 <strong>비공식 팬 사이트</strong>예요. 사냥하다가 "이 아이템 지금 얼마지?" 싶을 때 확성기를 기다리거나 디스코드를 뒤지지 않고, 검색 한 번으로 답을 얻고 싶어서 만들기 시작했어요.</p>
<h2>무엇이 있나요</h2>
<ul><li><strong>실시간 시세:</strong> 자유시장 매물과 확성기를 모아 <a href="/ko/tools/market/">아이템별 시세</a>를 보여 줘요. 매물마다 채널과 자유시장 방 번호가 붙어 있어 가장 싼 곳으로 바로 갈 수 있고, 팔린 가격은 부르는 가격과 따로 계산해요. 주문서를 바른 장비는 같은 옵션끼리만 묶어서 값을 매겨요.</li><li><strong>확성기:</strong> <a href="/ko/megaphone/">오늘 나온 확성기</a>를 검색할 수 있고, 확성기에 걸린 아이템의 실제 옵션과 시세가 옆에 같이 떠요.</li><li><strong>퀘스트:</strong> 긴 연계 퀘스트는 <a href="/ko/quests/">단계별 가이드</a>로 정리해요. NPC 위치, 잡아야 할 몬스터와 나오는 곳, 보상과 재료의 오늘 시세까지 한 페이지에 있고, 끝낸 단계를 체크하면 다음에 와도 이어서 볼 수 있어요.</li><li><strong>사냥터:</strong> <a href="/ko/tools/training/">직업별 사냥터와 동선</a>, 드랍 시세로 고른 <a href="/ko/tools/meso-farm/">메소 사냥터</a>를 정리해요.</li><li><strong>도감과 계산기:</strong> <a href="/ko/items/">아이템</a>, <a href="/ko/monsters/">몬스터</a>, <a href="/ko/maps/">맵</a> 도감과 <a href="/ko/tools/scroll/">주문서</a>·<a href="/ko/tools/drop-rate/">확률</a>·<a href="/ko/tools/damage/">몇 방 컷</a> 계산기가 있어요. 계산기의 공식과 예시는 각 페이지 아래에 적어 두었어요.</li><li><strong>내 캐릭터:</strong> 홈에서 캐릭터를 등록하면 레벨에 맞는 퀘스트와 장비를 보여 주고, 부위별로 장비 세트를 꾸며 세트 시세를 볼 수 있어요.</li><li><strong>가이드:</strong> 육성, 전직, 파티 퀘스트, 거래를 다룬 <a href="/ko/guides/">가이드</a>를 직접 써요.</li></ul>
<h2>누가, 어떻게 운영하나요</h2>
<p>GMS Hub는 클래식 월드를 직접 플레이하는 <strong>개인 개발자 한 명</strong>이 운영해요. 2026년 10월에 문을 열었고, 넥슨이나 다른 회사의 지원은 받지 않아요. 사이트에 붙는 광고는 서버 운영비에 써요.</p>
<ul><li><strong>시세:</strong> 상점 매물과 게임 확성기를 하루 종일 모아요. <a href="/ko/tools/market/today/">오늘의 시세</a>는 매일 밤, <a href="/ko/report/">주간 리포트</a>는 매주 월요일에 새로 정리해요. 확실히 읽지 못한 옵션은 짐작해서 채우지 않고 빼 둬요.</li><li><strong>퀘스트 가이드:</strong> 실제로 퀘스트를 진행하며 확인한 순서와 위치로 써요. 플레이 영상과 유저 제보로 다시 맞춰 보고, 틀린 곳은 바로 고쳐요.</li><li><strong>사냥터:</strong> 경험치와 메소를 실제로 잰 기록이 있는 곳 위주로 올리고, 어떤 장비·파티 조건에서 잰 값인지 같이 적어요.</li><li><strong>공략과 데이터:</strong> 게임 패치가 나오면 바뀐 내용을 반영해요. 무엇을 언제 고쳤는지는 <a href="/ko/updates/">업데이트 소식</a>에 날짜와 함께 남겨요.</li><li><strong>오류 제보:</strong> 틀린 내용을 알려 주시면 확인해서 고치고, 고친 내용도 업데이트 소식에 적어요.</li></ul>
<h2>커뮤니티</h2>
<p>시세 질문, 건의, 오류 제보는 <a href="{discord}" target="_blank" rel="noopener">GMS Hub 디스코드</a>에서 가장 빨리 답해요. 영상은 <a href="https://www.youtube.com/channel/UCkCvHQERtAK7qqn4WquS3eA" target="_blank" rel="noopener">GMS Hub 유튜브</a>에 올려요.</p>
<h2>원칙</h2>
<ul><li><strong>플레이 기록과 공략을 모아서 써요.</strong> 사냥터마다 필요한 장비와 파티 조건을 같이 적어요. 장비가 다르면 결과도 달라요.</li><li>자료끼리 내용이 다르면 조건과 정정 내용을 확인해서 맞는 쪽을 써요. 얼마를 번다거나 몇 위라고 약속하지 않아요.</li><li>현금 거래 사이트는 올리지 않아요.</li></ul>
<h2>다루는 게임</h2>
<p>클래식 월드 하나만 다뤄요. 다른 메이플스토리 버전과는 맵, 몬스터, 강화 시스템이 달라서 섞지 않아요.</p>
<h2>사이트 추가·오류 제보·문의</h2>
<p>이메일 <a href="mailto:contact@gms-hub.com">contact@gms-hub.com</a> 또는 <a href="{issues}" target="_blank" rel="noopener">GitHub 이슈</a>로 알려주세요. 사이트 운영자가 설명 수정이나 삭제를 원할 때도 같은 곳으로 연락하면 돼요.</p>
<h2>면책</h2>
<p>GMS Hub는 넥슨(NEXON)과 관련이 없어요. MapleStory는 NEXON Korea Corporation의 상표예요. 사이트 썸네일은 각 사이트 화면을 축소한 미리보기이며, 사이트 내용은 각 운영자에게 책임이 있어요. 아이콘과 배너 그림은 GMS Hub가 직접 그린 것이에요.</p>`,
    privacyTitle: '개인정보처리방침 | GMS Hub',
    privacyDesc: 'GMS Hub의 개인정보처리방침과 쿠키 사용 안내.',
    privacyH1: '개인정보처리방침',
    privacyBody: `<p>GMS Hub의 공개 시세와 계산 도구는 로그인 없이 이용해요. 내 알림 관리와 Plus 이용권에는 디스코드 로그인이 필요해요(아래 '디스코드 로그인'). 아래는 사이트를 이용할 때 처리되는 정보와 그 목적이에요.</p>
<h2>쿠키와 광고</h2>
<p>이 사이트는 Google AdSense 광고를 게재할 수 있어요. Google을 비롯한 제3자 광고 업체는 쿠키를 사용해 사용자가 이 사이트나 다른 사이트를 방문한 기록을 바탕으로 광고를 보여줘요. Google은 광고 쿠키로 사용자에게 맞춤 광고를 제공해요.</p>
<p>맞춤 광고는 <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener">Google 광고 설정</a>에서 끌 수 있고, 다른 광고 업체의 맞춤 광고는 <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener">aboutads.info</a>에서 끌 수 있어요. 맞춤 광고를 꺼도 일반 광고는 보일 수 있어요. 자세한 내용은 <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener">Google이 파트너 사이트의 정보를 사용하는 방식</a>을 참고하세요.</p>
${config.adfit ? `<p>지금 사이트에 보이는 광고는 카카오의 광고 플랫폼 AdFit이 보내요. AdFit도 광고를 보여 주고 성과를 재기 위해 쿠키 같은 기술을 쓸 수 있어요. 자세한 내용은 <a href="https://www.kakao.com/policy/privacy" target="_blank" rel="noopener">카카오 개인정보처리방침</a>을 참고하세요.</p>` : ''}
<p>유럽경제지역(EEA), 영국, 스위스에서 접속하면 Google 인증 동의 관리 도구로 광고 쿠키 사용에 대한 동의를 먼저 받아요.</p>
<h2>방문 통계</h2>
<p>유입 경로·캠페인, 시세 조회, 로그인, 알림 등록·발송, Plus 결제 흐름을 집계해요. 임의의 세션 번호로 연결하며 최대 90일 보관해요. 실제 발송 확인을 위해 세션 번호와 디스코드 알림을 비공개로 연결해요. 로그인 완료·알림 저장·발송·결제 완료는 서버 결과로 집계해요.</p>
<p>사이트 개선을 위해 Cloudflare Web Analytics, Google Analytics, Microsoft Clarity로 방문 통계를 수집해요. 방문한 페이지, 체류 시간, 클릭한 버튼과 링크, 스크롤 같은 사용 기록이 익명으로 집계되며, Clarity는 개선을 위해 화면 이용 과정을 기록할 수 있어요. 검색창 등 입력값은 기록에서 가려져요. 자세한 내용은 <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google 개인정보처리방침</a>과 <a href="https://privacy.microsoft.com/privacystatement" target="_blank" rel="noopener">Microsoft 개인정보처리방침</a>을 참고하세요.</p>
<h2>추천 기능</h2>
<p>사이트 카드의 👍 추천을 누르면 같은 사람이 한 사이트를 여러 번 추천하지 못하게, 접속 IP 주소를 비밀 값과 섞어 되돌릴 수 없는 해시로 바꾼 뒤 추천한 사이트·시각과 함께 Cloudflare에 저장해요. IP 주소 원문은 저장하지 않아요. 추천 수를 보여주는 것 말고는 쓰지 않으며, 삭제를 원하면 아래 연락처로 알려주세요.</p>${config.priceReports ? `
<h2>시세 제보</h2>
<p>시세 검색에서 가격을 올리면 아이템·가격·종류(팔림/파는 중/삽니다)·시각을 Cloudflare에 저장하고 모든 방문자에게 통계로 보여 줘요. 도배를 막기 위해 IP 주소를 추천 기능과 같은 방식의 되돌릴 수 없는 해시로 바꿔 함께 저장하며, IP 주소 원문은 저장하지 않아요.</p>` : ''}
<h2>무료 고확</h2>
<p>확성기 페이지에서 무료 고확을 쏘면 게임 닉네임, 종류(팝니다·삽니다·한마디), 고른 아이템, 가격, 한마디, 채널을 Cloudflare에 저장하고 모든 방문자에게 보여 줘요. 내가 지우거나 신고로 숨겨지기 전까지 남아 있어요. 도배를 막기 위해 IP 주소를 되돌릴 수 없는 해시로 바꿔 함께 저장하며, IP 주소 원문은 저장하지 않아요. 내 글을 지울 수 있는 열쇠는 이 브라우저에만 저장돼요.</p>
<h2>상점 스캔</h2>
<p>상점 스캔에서 공유한 게임 화면은 사용자의 브라우저 안에서만 읽고, 화면 이미지는 어디에도 보내지 않아요. 읽어 낸 아이템·가격·판매 여부와 함께 게임 안에 공개적으로 표시되는 상점 주인의 캐릭터 이름, 채널, 자유시장 방 번호를 Cloudflare에 저장하고 시세 통계와 '방금 올라온 매물'로 보여 줘요. 도배를 막기 위해 IP 주소를 되돌릴 수 없는 해시로 바꿔 함께 저장하며, IP 주소 원문은 저장하지 않아요. 자신의 캐릭터 정보 삭제를 원하면 아래 연락처로 알려 주세요.</p>
<h2>브라우저 저장소</h2>
<p>언어 선택, 즐겨찾기, 추천한 사이트 목록은 사용자의 브라우저(localStorage)에만 저장되고 로그인하지 않으면 서버로 전송되지 않아요. 브라우저의 사이트 데이터를 지우면 함께 지워져요.</p>
<h2>파티 모집과 참여</h2><p>파티를 만들거나 신청하면 게임 닉네임·레벨·직업을 저장해요. 모집글과 확정된 파티원은 공개되고, 대기 중인 신청은 본인과 파티장만 볼 수 있어요. 신청과 수락 결과를 디스코드 DM으로 보내요. 파티 기록과 연결된 디스코드 ID는 모집 종료 후 7일이 지나면 정기 삭제해요.</p><h2>길드</h2><p>길드를 만들거나 가입 신청하면 게임 닉네임·레벨·직업과 신청 메시지를 저장해요. 길드 소개와 길드원 명단(닉네임·레벨·직업·직급)은 공개되고, 공지·일정·참석 여부·보스 처치 기록은 길드원만, 가입 신청과 메모는 마스터·부마스터만 볼 수 있어요. 가입 신청한 닉네임은 공개된 사기 제보 명단과 맞춰 보고 마스터·부마스터에게만 표시해요. 신청과 결과는 디스코드 DM으로, 길드가 정한 경우 길드 디스코드 채널로 보내요. 해산한 길드와 결정된 신청은 30일 뒤 정기 삭제해요.</p><h2>디스코드 로그인</h2>
<p>로그인은 선택이에요. 디스코드로 로그인하면 디스코드가 알려 주는 사용자 ID, 표시 이름, 프로필 사진 주소를 Cloudflare에 저장하고, 이 브라우저에 저장된 사이트 설정(내 캐릭터와 사진, 계산기 설정, 퀘스트 체크, 관심 아이템, 화면 설정 등)의 사본을 계정에 함께 저장해 다른 기기에서 불러올 수 있게 해요. 로그인할 때 GMS Hub 디스코드 서버에 함께 가입돼요. 로그인한 채로 팝니다·삽니다 글을 올리고 'DM으로 받기'를 켜 두면 그 글에 디스코드 사용자 ID를 함께 저장하고, 누가 거래 신청을 누를 때 신청한 사람이 적은 게임 닉네임을 디스코드 DM으로 보내요. 이 ID는 다른 사람에게 보이지 않고 글을 지우면 같이 지워져요. 이메일이나 디스코드 비밀번호는 받지 않아요. 로그인 창의 '계정에 저장된 내 설정 지우기'로 언제든 계정의 사본을 지울 수 있고, 계정 정보 삭제도 아래 연락처로 요청할 수 있어요.</p>
<h2>Plus 결제</h2>
<p>Plus는 디스코드 계정에 연결돼요. 주문번호, 결제수단, 금액·통화, 결제·환불 상태, 이용 기간과 자동갱신 설정을 Cloudflare에 저장해 이용권을 관리해요. 내 설정을 지워도 결제 기록과 자동갱신은 남으며, 갱신은 구독 페이지에서 따로 해지해요.</p>
<p>국내 결제는 페이앱(유디아이디), PayPal 결제는 PayPal에서 처리해요. 국내 결제에 입력한 휴대폰 번호는 결제 요청 때 페이앱으로 전달하고 GMS Hub에는 저장하지 않아요. 결제사에는 상품명·주문번호·결제금액을 전달해요. 카드번호와 결제 비밀번호는 결제사 화면에서 입력하며 GMS Hub가 받거나 저장하지 않아요.</p>
<h2>문의 창</h2>
<p>오른쪽 아래 버섯 문의 창으로 보낸 글은 운영자에게 전달돼요. 보던 페이지 주소, 브라우저와 운영체제 종류, 화면 크기, 언어가 함께 가요. 로그인한 사람의 글과 답변은 디스코드 사용자 ID와 함께 Cloudflare에 저장하고, '계정에 저장된 내 설정 지우기'를 누르면 같이 지워져요. 비회원의 글은 운영자의 비공개 디스코드 채널로만 가고 보낸 사람의 기록으로 저장하지 않아요. 도배를 막으려고 IP 주소를 되돌릴 수 없는 해시로 바꿔 잠시 세지만 저장하지 않아요.</p>
<h2>어린이</h2>
<p>GMS Hub는 만 14세 미만 어린이의 개인정보를 의도적으로 수집하지 않아요.</p>
<h2>변경</h2>
<p>이 방침이 바뀌면 이 페이지에 바로 반영하고 시행일을 고쳐 적어요.</p>
<h2>문의</h2>
<p>이메일 <a href="mailto:contact@gms-hub.com">contact@gms-hub.com</a> 또는 <a href="{issues}" target="_blank" rel="noopener">GitHub 이슈</a>로 연락해 주세요.</p>
<p class="muted">시행일: 2026-11-30</p>`,
    termsTitle: '이용약관 | GMS Hub',
    termsDesc: 'GMS Hub 이용약관: 서비스 성격, 외부 링크, 정보의 정확성, 권리와 책임.',
    termsH1: '이용약관',
    termsBody: `<p>GMS Hub(gms-hub.com, 이하 "사이트")를 이용하면 아래 약관에 동의한 것으로 봐요.</p>
<h2>1. 서비스 성격</h2>
<p>사이트는 글로벌 메이플스토리 클래식 월드 관련 외부 사이트 링크와 계산 도구를 무료로 제공하는 <strong>비공식 팬 사이트</strong>예요. 넥슨(NEXON)이 운영하거나 보증하는 서비스가 아니에요.</p>
<h2>2. 정보의 정확성</h2>
<p>사이트의 설명과 숫자는 확인한 시점을 기준으로 해요. 게임 업데이트로 실제와 달라질 수 있고, 계산기 결과는 입력값과 공개된 확률에 따른 이론값이에요. 사이트 정보를 근거로 한 거래나 게임 내 결정의 결과에 대해 책임지지 않아요.</p>
<h2>3. 외부 링크</h2>
<p>수록한 외부 사이트는 각 운영자가 관리해요. 링크를 수록한 것은 해당 사이트의 내용, 안전성, 개인정보 처리를 보증한다는 뜻이 아니에요. 현금 거래 사이트는 수록하지 않아요.</p>
<h2>4. 추천 기능</h2>
<p>사이트당 한 사람이 한 번 추천할 수 있어요. 자동화 도구로 추천 수를 조작하거나 서버에 과도한 요청을 보내면 안 되며, 이런 시도는 차단하고 추천을 무효로 할 수 있어요.</p>
<h2>5. 권리</h2>
<p>MapleStory와 관련 이름은 NEXON Korea Corporation의 상표예요. 사이트 썸네일은 각 사이트 화면을 축소한 미리보기이며, 해당 사이트 운영자가 요청하면 바로 내려요. 아이콘, 배너 그림, 계산 도구와 글은 GMS Hub가 직접 만들었어요.</p>
<h2>6. 광고</h2>
<p>사이트는 운영비를 위해 Google AdSense 광고를 게재할 수 있어요. 광고 내용은 광고주가 책임지며, 광고 쿠키 처리는 <a href="/ko/privacy/">개인정보처리방침</a>을 참고하세요.</p>
<h2>7. 자동 수집·무단 사용 금지</h2>
<p>사이트의 시세·매물·확성기 데이터와 글, 표, 계산 도구를 프로그램으로 자동 수집(크롤링·스크래핑)하거나, 허락 없이 복제·재배포하거나 다른 서비스에 가져다 쓰는 것을 금지해요. 사이트 화면을 거치지 않고 데이터 서버에 직접 요청하는 것도 여기에 들어가요. 이런 접속은 예고 없이 차단할 수 있어요.</p>
<p>검색엔진이 검색 결과에 보여 주려고 페이지를 읽는 것은 괜찮아요. 데이터를 쓰고 싶다면 먼저 아래 이메일로 문의해 주세요.</p>
<h2>Plus 이용권</h2>
<p>Plus는 로그인한 디스코드 계정에서 쓰는 유료 대시보드예요. 국내 가격은 월 2,900원, PayPal 한 달 이용권은 US$2.00예요. 결제 화면에서 이용 기간과 자동갱신 여부를 확인하고 동의한 뒤 결제해요. 카드 자동갱신은 다음 결제 전에 구독 페이지에서 해지할 수 있고, 해지 후에도 결제한 기간은 남아요. 토스페이·카카오페이·PayPal·계좌이체 이용권은 자동갱신되지 않아요. 계좌이체는 입금이 확인된 때부터 한 달이에요. 하루 안에 입금이 확인되지 않은 신청은 자동으로 취소돼요. 현금영수증은 결제·환불 문의로 요청하면 발급해요.</p>
<p>결제 후 7일 이내 환불 요청은 전액 환불하고, 이후에는 남은 이용 기간을 일할 계산해 환불해요. 환불한 이용권은 종료돼요. 결제·환불 문의는 contact@gms-hub.com으로 보내 주세요. 무료 알림 10개는 Plus 없이도 이용해요.</p>
<h2>사업자 정보</h2>
<p>상호 훅스 · 대표 권태훈 · 사업자등록번호 334-02-03559 · 통신판매업 신고 면제(간이과세자) · contact@gms-hub.com</p>
<h2>8. 약관 변경</h2>
<p>약관이 바뀌면 이 페이지에 반영하고 시행일을 고쳐 적어요.</p>
<h2>9. 문의</h2>
<p>이메일 <a href="mailto:contact@gms-hub.com">contact@gms-hub.com</a> 또는 <a href="{issues}" target="_blank" rel="noopener">GitHub 이슈</a></p>
<p class="muted">시행일: 2026-12-11</p>`,
    terms: '이용약관',
    contact: '문의',
    footerDisclaimer: 'GMS Hub는 비공식 팬 사이트이며 넥슨과 관련이 없습니다. MapleStory는 NEXON Korea Corporation의 상표입니다.',
    footerNoScrape: '사이트의 데이터와 글을 자동으로 수집(크롤링)하거나 허락 없이 가져다 쓰는 것은 금지예요.',
    privacy: '개인정보처리방침',
    home: '홈',
    notFound: '페이지를 찾을 수 없어요.',
    backHome: '홈으로'
  },
  en: {
    gameName: 'Global MapleStory Classic World',
    gameBadge: 'Global MapleStory Classic World only',
    navLinks: 'Home',
    navTraining: "Training routes",
    navScroll: 'Scroll Calculator',
    navDrop: 'Drop finder & odds',
    navPrice: 'Find on price sites',
    navMarket: 'Live Market',
    navAbout: 'About',
    navGuides: 'Guides',
    switchLang: '한국어',
    homeTitle: 'GMS Hub: MapleStory Classic World (MSCW) Drops, Live Prices & Training Spots',
    homeDesc: `MapleStory Classic World database and tools: who drops what, live Free Market prices, training spots for your class and level, quests, maps and bosses. Training routes come from Korean and English player guides.`,
    heroKicker: 'MapleStory Classic World database',
    heroTitle: 'What are you looking for?',
    heroSub: 'Search for Gloves Attack to see past sales and shops selling it now.',
    searchPlaceholder: 'Search items, monsters and guides',
    statSites: 'Sites',
    statCats: 'Categories',
    purposeHeading: 'What do you need?',
    purposes: {
      official: 'Notices & patches',
      community: 'Ask & find parties',
      database: 'Items & monsters',
      guides: 'Read guides',
      market: 'Check prices',
      timers: 'Boss respawns',
      planners: 'Plan a build'
    },
    toc: 'Categories',
    sitesUnit: '',
    visit: 'Visit',
    recommend: 'Upvote',
    sortPopular: 'Most upvoted',
    sortDefault: 'Default order',
    showAll: 'Show all',
    filtering: 'Showing {name} only',
    favHeading: 'Favorites',
    favDesc: 'Sites you star (☆) gather here. Saved in this browser; log in with Discord to keep it on your other devices too.',
    favAdd: 'Add to favorites',
    favRemove: 'Remove from favorites',
    noResults: 'No matching sites.',
    statSource: 'Source',
    langNames: { ko: 'Korean', en: 'EN', zh: '中文', ja: '日本語', es: 'ES', pt: 'PT' },
    toolsHeading: 'Database and tools',
    trCardDesc: "Class routes with entry conditions, rotations and supply costs.",
    scCardDesc: 'See how many Lesser, Intermediate, Greater or Chaos scrolls pass and how likely a boom is.',
    dropCardDesc: "Calculate odds assuming the supplied drop rate stays constant across independent attempts.",
    open: 'Open',
    faqHeading: 'FAQ',
    sourcesLabel: 'Sources',

    trTitle: "MapleStory Classic World Training Spots by Level & Class: Where to Grind | GMS Hub",
    trDesc: "Where to train in MapleStory Classic World by level and class: Assassin at 35, Cleric at 45, Spearman at 52. Each spot with its monsters, what it needs, potion costs and where to move next.",
    trH1: "Training Spots by Level and Class",
    trLead: "Pick your level and class to see what to hunt now and where to go next.",
    level: 'My level',
    showSpots: 'Find',
    trResultTitle: 'Training spots for level {lv}',
    trNone: 'No source recommends a map for this level.',
    agree: '{n} sources',
    higher: '{d} above you',
    expHr: 'Max EXP/hr',
    trAll: 'All training spots',
    colMap: 'Map',
    colMonsters: 'Monsters (level)',
    colRecs: 'Recommended levels by source',
    colExp: 'EXP/hr',
    caution: 'Caution',
    trSourcesHeading: 'Sources',
    trBandNav: "Routes by level",
    trBandTitle: "MapleStory Classic World Level {a}–{b} Training Spots: Where to Grind | GMS Hub",
    trBandTitleClass: "MapleStory Classic World Level {a}–{b} Training Spots by Class: Where to Grind | GMS Hub",
    trBandDesc: "{who}Where to train at level {a}–{b} in MapleStory Classic World: {n} spots by class, with the monsters, what each spot needs and potion costs.",
    trBandH1: "Level {a}–{b} Training Spots",
    trBandH1Class: "Level {a}–{b} Training Spots by Class",
    trBandLead: "{n} spots in this band. Read the class, gear and supply requirements before moving.",
    trBandFinder: "Find routes for your setup",
    noDate: 'undated',

    scTitle: 'MapleStory Classic World Scroll Success Rates: 100%, 60%, 10% & Chaos Calculator | GMS Hub',
    scDesc: 'Classic World scroll odds (Lesser 100%, Intermediate 60%, Greater 10%, Chaos 10%): pass distribution, boom chance and expected stat gain.',
    scH1: 'Scroll Calculator',
    scLead: 'Pick a scroll and the number to use. See the odds for each number of successes.',
    scTier: 'Scroll tier',
    scLadder: 'Scroll type (gain)',
    scCustom: 'Custom',
    scCustomGain: 'Gain per pass',
    scCount: 'Scrolls to apply',
    scPrice: 'Price per scroll (mesos)',
    calc: 'Calculate',
    resGain: 'Average gain (if not boomed)',
    resPass: 'Average passes (if not boomed)',
    resAll: 'Chance all pass',
    resBoom: 'Boom chance',
    resUsed: 'Average scrolls used',
    resCost: 'Average cost',
    distHeading: 'Odds by number of passes',
    distSucc: '{k} passed',
    distBoom: 'Boomed',
    tierTable: 'Odds by tier',
    ladderTable: 'Gains by type',
    colTier: 'Tier',
    colSuccess: 'Success',
    colBoom: 'Boom on fail',
    colLadder: 'Type',
    colExpected: 'Expected gain per scroll',

    dropTitle: 'MapleStory Classic World Drops: Which Monster Drops Each Item, Drop Rates & Box Odds | GMS Hub',
    dropDesc: 'MapleStory Classic World drop rates: how many kills or box opens a 1% drop really takes, Nexon\'s official box rates, and which monsters drop each item.',
    dropH1: 'Drop Finder & Odds Calculator',
    dropLead: 'Type an item to see which monsters drop it. "It\'s 1% — will 100 tries do it?" is answered here too.',
    rateInput: 'Drop rate (%)',
    rateHint: 'e.g. 1 in 500 is 0.2',
    killsInput: 'Attempts (boxes opened or kills)',
    resAtLeastOne: 'Chance of at least one',
    resExpected: 'Expected drops',
    resNeed50: 'Kills for 50% odds',
    resNeed90: 'Kills for 90% odds',
    resNeed99: 'Kills for 99% odds',
    times: '',
    boxHeading: 'Official Nexon Box Rates',
    boxLead: 'Random box rates Nexon has published for Global MapleStory Classic World. Click an item to load its rate into the calculator.',
    boxPost: 'Nexon notice',
    colChance: 'Rate',
    boxUpcoming: 'Upcoming rates',
    boxSearch: 'Search items',
    monsterHeading: 'Monster Drop Rates',
    monsterNote: 'Nexon\'s official rates page lists random box rates only, with no monster drop rates, so we only add drop rates with a confirmed source.',
    dbHeading: 'Monster Drop Rate Data',
    dbLead: 'Click a row to load it into the calculator.',
    dbSearch: 'Search monster or item',
    dbEmpty: 'No sourced drop rates yet. Monster drop lists are on the database sites in the directory.',
    colMob: 'Monster',
    colItem: 'Item',
    colRate: 'Rate',
    colSource: 'Source',
    colNote: 'Note',
    formulaHeading: 'How it works',
    formula: [
      'Chance of at least one = 1 − (1 − p)ⁿ',
      'Expected drops = n × p',
      'Kills needed for chance c = ⌈ ln(1 − c) / ln(1 − p) ⌉'
    ],

    dataUpdated: 'Data updated',
    aboutTitle: 'About GMS Hub',
    aboutDesc: 'GMS Hub is an unofficial fan site for Global MapleStory Classic World players.',
    aboutH1: 'About GMS Hub',
    aboutBody: `<p>GMS Hub is an <strong>unofficial fan site</strong> for English- and Korean-speaking <strong>Global MapleStory Classic World</strong> players. It started from one wish: in the middle of a grind, search an item and get a real price, instead of waiting on megaphones or digging through Discord.</p>
<h2>What's here</h2>
<ul><li><strong>Live prices:</strong> Free Market listings and megaphones turned into <a href="/en/tools/market/">per-item prices</a>. Every listing shows its channel and FM room so you can walk to the cheapest one, sold prices are kept apart from asking prices, and scrolled gear is priced only against items with the same options.</li><li><strong>Megaphones:</strong> <a href="/en/megaphone/">today's megaphones</a>, searchable, with the linked item's real options and market price beside each one.</li><li><strong>Quests:</strong> <a href="/en/quests/">step-by-step guides</a> for the long chains: where each NPC stands, which monsters to hunt and where, and what every reward and material is worth today. Tick steps off and the page remembers where you left off.</li><li><strong>Training:</strong> <a href="/en/tools/training/">class-specific spots and rotations</a>, and <a href="/en/tools/meso-farm/">meso farming spots</a> ranked by live drop prices.</li><li><strong>Databases and calculators:</strong> <a href="/en/items/">items</a>, <a href="/en/monsters/">monsters</a> and <a href="/en/maps/">maps</a>, plus the <a href="/en/tools/scroll/">scroll</a>, <a href="/en/tools/drop-rate/">odds</a> and <a href="/en/tools/damage/">hits-to-kill</a> calculators, each with its formula and a worked example.</li><li><strong>My character:</strong> add your character on the home page for quests and gear at your level, and build a gear set slot by slot to see what it costs.</li><li><strong>Guides:</strong> progression, job advancement, party quest and trading <a href="/en/guides/">guides</a>, written by hand.</li></ul>
<h2>Who runs it, and how</h2>
<p>GMS Hub is run by <strong>one independent developer</strong> who plays Classic World. It opened in October 2026 and has no backing from Nexon or any other company. Ads on the site go toward server costs.</p>
<ul><li><strong>Prices:</strong> shop listings and in-game megaphones are collected around the clock. <a href="/en/tools/market/today/">Today's prices</a> are rebuilt every night and the <a href="/en/report/">weekly report</a> every Monday. Options that can't be read clearly are left out, never guessed.</li><li><strong>Quest guides:</strong> written from actually running the quests, then checked again against gameplay videos and player reports.</li><li><strong>Training spots:</strong> listed mainly where EXP and mesos per hour were actually measured, with the gear and party conditions of the measurement.</li><li><strong>Guides and data:</strong> when a game patch lands, the changes are worked in. What changed and when is logged on the <a href="/en/updates/">updates page</a>.</li><li><strong>Corrections:</strong> report a mistake and it gets checked and fixed, and the fix is logged on the updates page too.</li></ul>
<h2>Community</h2>
<p>Price questions, suggestions and bug reports get the fastest answer in the <a href="{discord}" target="_blank" rel="noopener">GMS Hub Discord</a>. Videos go up on the <a href="https://www.youtube.com/channel/UCkCvHQERtAK7qqn4WquS3eA" target="_blank" rel="noopener">GMS Hub YouTube channel</a>.</p>
<h2>Principles</h2>
<ul><li><strong>Built from play records and guides.</strong> Each route lists the gear and party it needs; results change with your gear.</li><li>When sources disagree we check the conditions and corrections and use the one that holds. We do not promise a profit or a ranking.</li><li>We never list real-money trading sites.</li></ul>
<h2>Which game</h2>
<p>Classic World only. Other MapleStory versions have different maps, monsters and upgrade systems, so we keep them out.</p>
<h2>Suggest a site, report an error or contact us</h2>
<p>Email <a href="mailto:contact@gms-hub.com">contact@gms-hub.com</a> or open a <a href="{issues}" target="_blank" rel="noopener">GitHub issue</a>. Site operators who want their listing changed or removed can use the same channels.</p>
<h2>Disclaimer</h2>
<p>GMS Hub is not affiliated with NEXON. MapleStory is a trademark of NEXON Korea Corporation. Site thumbnails are scaled-down previews of each site, whose content is the responsibility of its operators. Icons and banner art are drawn by GMS Hub.</p>`,
    privacyTitle: 'Privacy Policy | GMS Hub',
    privacyDesc: 'Privacy policy and cookie notice for GMS Hub.',
    privacyH1: 'Privacy Policy',
    privacyBody: `<p>Public prices and calculators work without an account. Managing your alerts and using a Plus pass require Discord login (see "Discord login" below). Below is what is processed when you use the site, and why.</p>
<h2>Cookies and advertising</h2>
<p>This site may show Google AdSense ads. Third-party vendors, including Google, use cookies to serve ads based on your prior visits to this and other websites. Google's use of advertising cookies enables it and its partners to serve ads based on those visits.</p>
<p>You can opt out of personalized advertising in <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener">Google Ads Settings</a>, and out of other vendors' personalized ads at <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener">aboutads.info</a>. You may still see non-personalized ads. See <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener">how Google uses information from sites that use its services</a>.</p>
${config.adfit ? `<p>The ads currently on the site are served by Kakao AdFit, Kakao's ad platform, which may also use cookies and similar technology to show ads and measure them. See the <a href="https://www.kakao.com/policy/privacy" target="_blank" rel="noopener">Kakao Privacy Policy</a>.</p>` : ''}
<p>Visitors from the EEA, the UK and Switzerland are asked for consent to advertising cookies through a Google-certified consent management platform first.</p>
<h2>Analytics</h2>
<p>We measure referral sources, campaigns, price views, login, alert creation and delivery, and Plus checkout. A random session ID connects these steps for up to 90 days. We privately link it to Discord alerts to confirm delivery. Login completion, saved alerts, deliveries and completed payments use server results.</p>
<p>To improve the site we use Cloudflare Web Analytics, Google Analytics and Microsoft Clarity. They record usage such as pages visited, time on page, buttons and links clicked, and scrolling, without identifying you; Clarity may record how the page is used for replay. Text typed into fields such as search is masked. See the <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a> and the <a href="https://privacy.microsoft.com/privacystatement" target="_blank" rel="noopener">Microsoft Privacy Statement</a>.</p>
<h2>Recommendations</h2>
<p>When you press 👍 on a site card, we turn your IP address into a salted, irreversible hash so one person can't recommend the same site twice, and store that hash with the site and time on Cloudflare. The raw IP address is never stored. It is used only to show recommendation counts; email us below to have it removed.</p>${config.priceReports ? `
<h2>Price reports</h2>
<p>When you add a price in Price Search, we store the item, price, type (sold/selling/buying) and time on Cloudflare and show them to everyone as statistics. To stop spam we also store the same kind of salted, irreversible IP hash used for recommendations. The raw IP address is never stored.</p>` : ''}
<h2>Free megaphones</h2>
<p>A free megaphone sent from the megaphone page stores your game name, its kind (selling, buying or chat), the item, price, note and channel in Cloudflare and shows them to every visitor. It stays until you delete it or reports hide it. To stop spam, your IP address is stored only as a one-way hash, never in plain form. The key that lets you delete your own post is kept in this browser only.</p>
<h2>Shop scan</h2>
<p>The game screen you share in Shop Scan is read only inside your browser and the image is never sent anywhere. What it reads (item, price, sold or not) is stored on Cloudflare together with the shop owner's character name as shown publicly in the game, the channel and the Free Market room, and shown as price statistics and "Just listed". To stop spam we also store a salted, irreversible hash of your IP address; the raw IP is never stored. To have your character's listings removed, email us below.</p>
<h2>Browser storage</h2>
<p>Your language choice, favorites and the list of sites you recommended are stored only in your browser (localStorage) and are not sent to a server unless you log in. Clearing site data in your browser removes them.</p>
<h2>Guilds</h2><p>Creating a guild or applying stores your game name, level, class and application message. Guild profiles and rosters (name, level, class, rank) are public; notices, events, attendance and the boss kill log are visible to members only, and applications and notes to the master and officers only. Applicant names are checked against the public scam report list and the result is shown only to the master and officers. Applications and decisions are sent by Discord DM and, if the guild sets one up, to the guild's Discord channel. Disbanded guilds and decided applications are deleted by scheduled cleanup after 30 days.</p><h2>Party recruitment</h2><p>Creating or joining a party stores your game name, level and class. Listings and accepted rosters are public; pending requests are visible only to the applicant and leader. Requests and decisions are sent by Discord DM. Party records and linked Discord IDs are removed by scheduled cleanup seven days after expiry.</p><h2>Discord login</h2>
<p>Logging in is optional. When you log in with Discord, the user ID, display name and avatar address that Discord shares are stored on Cloudflare, together with a copy of the site settings kept in this browser (your character and its picture, calculator settings, quest checklists, wishlist, display settings and so on) so you can load them on another device. Logging in also adds you to the GMS Hub Discord server. When you post a buy or sell line while logged in with "Get trade requests as a Discord DM" ticked, your Discord user ID is stored with that post, and the game name typed by anyone who asks to trade is sent to you as a Discord DM. Nobody else sees the ID, and it is deleted with the post. We never receive your email or Discord password. You can delete the copy on your account at any time with "Delete my settings from the account" in the login panel, or ask us to delete your account information at the contact below.</p>
<h2>Plus payments</h2>
<p>Plus belongs to your Discord account. We store order IDs, payment methods, amounts, currencies, payment and refund status, access periods and renewal settings on Cloudflare to manage your pass. Deleting saved settings does not erase payment records or cancel renewal. Cancel renewal separately on the membership page.</p>
<p>PayApp (UDID) processes domestic payments; PayPal processes PayPal payments. Your Korean mobile number is forwarded to PayApp with the payment request and is not stored by GMS Hub. The processor receives the product name, order ID and amount. Enter card details and payment passwords on the processor's screen; GMS Hub does not receive or store them.</p>
<h2>Help window</h2>
<p>What you send from the mushroom at the bottom right goes to the site owner, with the page address, your browser and operating system type, screen size and language. If you are logged in, your messages and the answers are stored on Cloudflare with your Discord user ID and are removed together with your saved settings. Without a login the message only goes to the owner's private Discord channel and is not stored as your record. To prevent flooding, your IP address is turned into an irreversible hash and counted for a short time, not stored.</p>
<h2>Children</h2>
<p>GMS Hub does not knowingly collect personal information from children under 13.</p>
<h2>Changes</h2>
<p>If this policy changes, we update this page and the effective date below.</p>
<h2>Contact</h2>
<p>Email <a href="mailto:contact@gms-hub.com">contact@gms-hub.com</a> or open a <a href="{issues}" target="_blank" rel="noopener">GitHub issue</a>.</p>
<p class="muted">Effective: 2026-11-30</p>`,
    termsTitle: 'Terms of Use | GMS Hub',
    termsDesc: 'GMS Hub terms of use: what the site is, external links, accuracy, rights and responsibilities.',
    termsH1: 'Terms of Use',
    termsBody: `<p>By using GMS Hub (gms-hub.com, "the site") you agree to these terms.</p>
<h2>1. What the site is</h2>
<p>The site is a free, <strong>unofficial fan site</strong> offering links to Global MapleStory Classic World resources and calculators. It is not operated or endorsed by NEXON.</p>
<h2>2. Accuracy</h2>
<p>Descriptions and numbers reflect the time they were checked. They may change with game updates, and calculator results are theoretical values from your inputs and published rates. We are not responsible for trades or in-game decisions made on the basis of this information.</p>
<h2>3. External links</h2>
<p>Listed sites are run by their own operators. Listing a link does not vouch for its content, safety or privacy practices. We do not list real-money trading sites.</p>
<h2>4. Recommendations</h2>
<p>Each person can recommend a site once. Do not use automated tools to inflate counts or flood the server; such attempts may be blocked and their votes voided.</p>
<h2>5. Rights</h2>
<p>MapleStory and related names are trademarks of NEXON Korea Corporation. Site thumbnails are scaled-down previews and are taken down at the operator's request. Icons, banner art, calculators and text are made by GMS Hub.</p>
<h2>6. Advertising</h2>
<p>The site may show Google AdSense ads to cover running costs. Advertisers are responsible for ad content; see the <a href="/en/privacy/">Privacy Policy</a> for how ad cookies are handled.</p>
<h2>7. No automated collection or unauthorised reuse</h2>
<p>Do not collect the site's price, listing and megaphone data, text, tables or calculators with automated tools (crawling, scraping), and do not copy, redistribute or reuse them in another service without permission. Requesting the data server directly, without going through the site's pages, is included. Such access may be blocked without notice.</p>
<p>Search engines reading pages to show them in search results are welcome. If you would like to use the data, email us first at the address below.</p>
<h2>Plus membership</h2>
<p>Plus is a paid dashboard attached to your signed-in Discord account. Domestic access costs ₩2,900 per month; a PayPal one-month pass costs US$2.00. Review and agree to the access period and renewal terms before paying. Cancel card renewal on the membership page before the next charge; your paid period remains available. Toss Pay, Kakao Pay, PayPal and bank-transfer passes do not renew automatically. A bank-transfer pass runs one month from the confirmed deposit; requests without a deposit within one day are cancelled.</p>
<p>Request a refund within seven days for a full refund. After seven days, we refund the unused period on a daily prorated basis. Refunding ends the corresponding pass. Email contact@gms-hub.com for payment and refund help. The ten free alerts remain available without Plus.</p>
<h2>Business information</h2>
<p>Operator: 훅스 (Hooks), Kwon Taehoon · Korean business registration 334-02-03559 · contact@gms-hub.com</p>
<h2>8. Changes</h2>
<p>If these terms change, we update this page and the effective date below.</p>
<h2>9. Contact</h2>
<p>Email <a href="mailto:contact@gms-hub.com">contact@gms-hub.com</a> or open a <a href="{issues}" target="_blank" rel="noopener">GitHub issue</a></p>
<p class="muted">Effective: 2026-12-11</p>`,
    terms: 'Terms',
    contact: 'Contact',
    footerDisclaimer: 'GMS Hub is an unofficial fan site and is not affiliated with NEXON. MapleStory is a trademark of NEXON Korea Corporation.',
    footerNoScrape: 'Automated collection (crawling, scraping) and unauthorised reuse of this site\'s data and content are not permitted.',
    privacy: 'Privacy',
    home: 'Home',
    notFound: 'Page not found.',
    backHome: 'Back home'
  }
};

const PAGES = [
  { key: 'home', path: '/' },
  { key: 'training', path: '/tools/training/' },
  { key: 'scroll', path: '/tools/scroll/' },
  { key: 'drop', path: '/tools/drop-rate/' },
  { key: 'scan', path: '/tools/scan/' },
  { key: 'exp', path: '/tools/exp/' },
  { key: 'marketToday', path: '/tools/market/today/' },
  { key: 'market', path: '/tools/market/' },
  { key: 'damage', path: '/tools/damage/' },
  { key: 'about', path: '/about/' },
  { key: 'privacy', path: '/privacy/' },
  { key: 'terms', path: '/terms/' },
  { key: 'contact', path: '/contact/' },
  { key: 'bot', path: '/discord-bot/' }
];

// Shared reviewed snapshot keeps home search, calculator and detail pages consistent.
const MONSTERS = readJson('data/monsters.json');
const MOB_GIF = new Set(fs.readdirSync('assets/monsters').filter((f) => f.endsWith('.gif')).map((f) => Number(f.slice(0, -4))));
const SKILLS = readJson('data/skills.json');
const SKILL_BUILDS = readJson('data/skill-builds.json');
const MOBS = MONSTERS.monsters.map(m => ({ ...m, status: m.status === 'active' ? undefined : m.status }));
// Player-sourced hunting notes per monster; evidence ids resolve in data/editorial/korean-guides.json and never reach HTML.
const MONSTER_NOTES = readJson('data/monster-notes.json');
const MOB_BY_ID = new Map(MONSTERS.monsters.map((m) => [m.id, m]));
for (const [id, n] of Object.entries(MONSTER_NOTES.notes)) {
  const m = MOB_BY_ID.get(Number(id));
  if (!m) throw new Error(`Hunting note for unknown monster ${id}`);
  for (const e of n.evidence || []) if (!editorialEvidence.sources.some((s) => s.id === e)) throw new Error(`Unresolved note source ${e} (${id})`);
  for (const d of n.drops || []) if (!m.drops.some((x) => x.itemId === d)) throw new Error(`Note names a drop ${d} not reported for ${m.en}`);
}
// Rank of EXP per HP among monsters that can be hunted now.
const RATIO_RANK = (() => {
  const live = MONSTERS.monsters.filter((m) => m.status === 'active' && !m.boss).sort((a, b) => b.exp / b.hp - a.exp / a.hp || a.id - b.id);
  return new Map(live.map((m, i) => [m.id, { rank: i + 1, total: live.length }]));
})();
// Training routes carry their monsters (name, HP, accuracy for a sure hit at the route's first level) into the page data.
validateTraining(training, editorialEvidence, MONSTERS.monsters);
// Rates keep only the public part of their source (name, link, date) from here on; the research notes stay in the data.
for (const r of training.routes) r.rates = publicRates(r, editorialEvidence);
for (const r of training.routes) r.mobs = r.mobIds.map((id) => { const m = MOB_BY_ID.get(id); return { id, ko: m.ko || m.en, en: m.en, lv: m.lv, hp: m.hp, acc: dmgAccNeed(r.level.min, m) }; });
// Which monsters drop an item, for the item pages.
const MAPS = collectMaps(MONSTERS.monsters);
const MAP_WAYS = mapRoutes(readJson('data/map-portals.json').maps, (id) => { const l = MAPS.find((x) => x.id === id); return l && { ko: l.ko || l.en, en: l.en }; });
// Map pictures and coordinates (scripts/fetch-map-layouts.py); a map without them simply has no map section.
const MAP_LAYOUTS = fs.existsSync(path.join(root, 'data/map-layouts.json')) ? readJson('data/map-layouts.json').maps : {};
const QUEST_RAW = readJson('data/quests-raw.json');
const QUESTS = collectQuests(QUEST_RAW, { buildDate: BUILD_DATE, names: readJson('data/quest-names.json').ko });
// Names of quest-only items (scripts/fetch-quest-items.mjs); they are not in items.json because they cannot be traded.
const QUEST_ITEMS = readJson('data/quest-items.json').items;
// Quest guides (/quests/<slug>/), one per data/quest-guides/*.json: steps from the client's quest data, places, routes and
// tips from the editorial file. The /quests/ page lists them above the quest database, and the header's quest tab opens it.
const QG_ITEMS = new Map((readJson('data/items.json').items || readJson('data/items.json')).map((i) => Array.isArray(i) ? [i[0], { ko: i[1], en: i[2] }] : [i.id, i]));
const QG_PLACES = readJson('data/quest-guides/_places.json').places;
const QUEST_GUIDES = fs.readdirSync(path.join(root, 'data', 'quest-guides')).filter((f) => f.endsWith('.json') && !f.startsWith('_'))
  .map((f) => { const g = readJson(`data/quest-guides/${f}`); return { ...g, places: { ...QG_PLACES, ...(g.places || {}) } }; }).sort((a, b) => (a.order || 99) - (b.order || 99))
  .map((guide) => ({ guide, data: questGuideData({ guide, raw: QUEST_RAW, items: QG_ITEMS, monsters: MONSTERS.monsters }) }));
// A quest covered by a guide links to that guide; other quests have no page of their own.
setQuestGuides(new Map(QUEST_GUIDES.flatMap(({ guide, data }) => data.chains.flatMap((c) => c.steps.map((st) => [st.id, guide.slug]))).reverse()));
const guideLabel = (g, lang) => g.title[lang === 'ko' ? 'ko' : 'en'];
const DROP_INDEX = new Map();
for (const m of MONSTERS.monsters) for (const d of m.drops) (DROP_INDEX.get(d.itemId) || DROP_INDEX.set(d.itemId, []).get(d.itemId)).push({ m, confidence: d.confidence });
// Retain level-band URLs with conditional routes and detailed entry requirements.
const TR_BANDS = [[1, 10], [11, 20], [21, 30], [31, 40], [41, 50], [51, 60], [61, 80]];
const TR_MAX = TR_BANDS.at(-1)[1];
const bandPath = ([a, b]) => `/tools/training/level-${a}-${b}/`;
PAGES.push(...TR_BANDS.map((band) => ({ key: 'trBand', path: bandPath(band), band })));
// One page per class: players search "글클메 썬콜 사냥터", "글클메 궁수 사냥터" far more often than by level band.
// Subclasses that share every route with their family (Fighter, Page, Spearman) point to the family page instead.
const TR_CLASSES = [
  { job: 'warrior', slug: 'warrior', ko: '전사', en: 'Warrior', guide: 'warrior-build' },
  { job: 'fighter', slug: 'fighter', ko: '파이터', en: 'Fighter', guide: 'fighter' },
  { job: 'page', slug: 'page', ko: '페이지', en: 'Page', guide: 'page' },
  { job: 'spear', slug: 'spearman', ko: '스피어맨', en: 'Spearman', guide: 'spearman' },
  { job: 'archer', slug: 'bowman', ko: '궁수', en: 'Bowman', guide: 'archer-build' },
  { job: 'hunter', slug: 'hunter', ko: '헌터', en: 'Hunter', guide: 'hunter' },
  { job: 'crossbow', slug: 'crossbowman', ko: '사수', en: 'Crossbowman', guide: 'crossbowman' },
  { job: 'mage', slug: 'magician', ko: '마법사', en: 'Magician', guide: 'mage-build' },
  { job: 'fire', slug: 'fire-poison', ko: '불독', en: 'Fire/Poison Wizard', guide: 'fire-poison' },
  { job: 'ice', slug: 'ice-lightning', ko: '썬콜', en: 'Ice/Lightning Wizard', guide: 'ice-lightning' },
  { job: 'cleric', slug: 'cleric', ko: '클레릭', en: 'Cleric', guide: 'cleric' },
  { job: 'thief', slug: 'thief', ko: '도적', en: 'Thief', guide: 'thief-build' },
  { job: 'assassin', slug: 'assassin', ko: '어쌔신(표도)', en: 'Assassin', guide: 'assassin' },
  { job: 'bandit', slug: 'bandit', ko: '시프(단도)', en: 'Bandit', guide: 'bandit' }
];
const classPath = (c) => `/tools/training/class/${c.slug}/`;
// 2026-11-22 (owner): no page per class any more. The 15 class pages repeated the same routes (70-99% the same text);
// the one training page filters by class with the chips at its top, and each old class URL forwards there.
const classFinder = (c) => `/tools/training/?job=${c.job}`;

const issuesUrl = `https://github.com/${config.github.owner}/${config.github.repo}/issues`;
const CONTACT_EMAIL = 'contact@gms-hub.com';
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const href = (p) => `${config.basePath}${p}`;
const absUrl = (p) => `${config.baseUrl}${config.basePath}${p}`;
const langPath = (lang, p) => `/${lang}${p}`;
const host = (u) => new URL(u).hostname.replace(/^www\./, '');
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k]);
const jsonScript = (id, data) =>
  `<script id="${id}" type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const ldScript = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const siteId = (u) => {
  const x = new URL(u);
  return `${x.hostname.replace(/^www\./, '')}${x.pathname}${x.search}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
};
const scriptSrc = (name) => {
  const version = createHash('sha256').update(fs.readFileSync(path.join(root, 'assets', name))).digest('hex').slice(0, 12);
  return href(`/assets/${name}?v=${version}`);
};
// Give module entry points and their relative imports the same content version.
// This avoids mixing a cached dependency with a newly deployed chart/scanner module.
const moduleFiles = fs.readdirSync(path.join(root, 'assets')).filter((name) => name.endsWith('.js')).sort();
const versionModuleImports = (source, version) => source.replace(/(\b(?:from\s+|import(?:\s*\(\s*|\s+))['"])(\.\.?\/[^'"?]+\.js)(['"])/g, `$1$2?v=${version}$3`);
// The import transform changes the served JS too; hash it so an existing cached parent cannot retain old imports.
const moduleVersion = createHash('sha256').update(versionModuleImports.toString()).update(moduleFiles.map((name) => `${name}\n${fs.readFileSync(path.join(root, 'assets', name), 'utf8')}`).join('\n')).digest('hex').slice(0, 12);
const srcLink = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label || host(url))}</a>`;

// A new content-addressed URL makes refreshed share cards distinct from cached old artwork.
const SHARE_IMAGES = Object.fromEntries(ALL_LANGS.map(lang => {
  const source = `og-${lang}.png`;
  const hash = createHash('sha256').update(fs.readFileSync(path.join(root, 'assets', source))).digest('hex').slice(0, 12);
  return [lang, { source, name: `og-autumn-${lang}-${hash}.png` }];
}));
const SHARE_ALT = {
  ko: '가을 픽셀 풍경과 금빛 단풍 문양의 GMS Hub — 아이템, 실시간 시세, 사냥터와 공략',
  en: 'GMS Hub in an autumn pixel landscape with a golden maple crest — items, live prices, training and guides',
  zh: '秋日像素風景與金色楓葉的 GMS Hub — 道具、即時價格、練功地點與攻略',
  ja: '秋のピクセル風景と金色のメイプルの GMS Hub — アイテム、相場、狩場と攻略',
};
// Page share cards (scripts/og.mjs PAGE_CARDS, ko and en): the longest matching path prefix wins; every other page and
// language keeps the general card. Content-addressed names, so a new card is not hidden behind a cached old one.
const SHARE_PAGES = [['/tools/market/', 'market'], ['/tools/training/', 'training'], ['/tools/meso-farm/', 'training'], ['/quests/best-meso/', 'best-meso'],
  ['/quests/', 'quests'], ['/megaphone/', 'megaphone'], ['/guides/newbie/', 'newbie']].sort((a, b) => b[0].length - a[0].length);
const PAGE_SHARE_IMAGES = Object.fromEntries(['ko', 'en'].flatMap((lang) => [...new Set(SHARE_PAGES.map(([, key]) => key))].flatMap((key) => {
  const source = `og-${key}-${lang}.png`;
  if (!fs.existsSync(path.join(root, 'assets', source))) return [];
  const hash = createHash('sha256').update(fs.readFileSync(path.join(root, 'assets', source))).digest('hex').slice(0, 12);
  return [[`${key}-${lang}`, { source, name: `og-${key}-${lang}-${hash}.png` }]];
})));
const SHARE_PAGE_ALT = { market: ['실시간 자유시장 시세', 'Live Free Market prices'], training: ['직업·레벨별 사냥터 추천', 'Where to train by class and level'],
  quests: ['퀘스트 단계별 공략', 'Step-by-step quest guides'], 'best-meso': ['돈 버는 퀘스트 순위', 'Quests that make the most mesos'],
  megaphone: ['실시간 확성기', 'Live megaphones'], newbie: ['글클메 뉴비 가이드', 'Classic World beginner guide'] };
function shareImageTags(lang, pagePath) {
  // Item pages (2026-11-21): a live card drawn by the worker (worker/src/og-card.js) with the item's icon, price, 14-day
  // line and listing counts. The build date in the query makes chat apps that keep previews for days fetch a new card daily.
  const mob = pagePath && pagePath.match(/^\/monsters\/(\d+)\/$/), guide = pagePath && pagePath.match(/^\/quests\/([a-z][a-z0-9-]+)\/$/);
  const live = (mob && `monster/${mob[1]}`) || (guide && !['best-meso', 'best-exp'].includes(guide[1]) && `quest/${guide[1]}`);
  if (live && (lang === 'ko' || lang === 'en')) {
    const url = `https://gms-hub.com/og/${live}-${lang}.png?d=${BUILD_DATE}`, alt = mob ? (lang === 'ko' ? '몬스터 정보 카드 — 레벨, 체력, 출현 위치, 드랍' : 'Monster card — level, HP, where it lives, drops') : (lang === 'ko' ? '퀘스트 공략 카드 — 레벨, 보상, 퀘스트 수' : 'Quest guide card — level, reward, number of quests');
    return `<meta property="og:image" content="${url}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(alt)}">
<meta name="twitter:image" content="${url}">
<meta name="twitter:image:alt" content="${esc(alt)}">`;
  }
  const item = pagePath && pagePath.match(/^\/items\/(\d{7})-/);
  if (item && (lang === 'ko' || lang === 'en')) {
    const url = `https://gms-hub.com/og/item/${item[1]}-${lang}.png?d=${BUILD_DATE}`, alt = lang === 'ko' ? '아이템 시세 카드 — 현재 가격, 최근 시세, 매물 수' : 'Item price card — current price, 14-day trend, listings';
    return `<meta property="og:image" content="${url}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(alt)}">
<meta name="twitter:image" content="${url}">
<meta name="twitter:image:alt" content="${esc(alt)}">`;
  }
  const key = pagePath && SHARE_PAGES.find(([p]) => pagePath.startsWith(p))?.[1];
  const card = key && PAGE_SHARE_IMAGES[`${key}-${lang}`];
  if (card) {
    const url = absUrl(`/assets/${card.name}`), alt = `GMS Hub — ${SHARE_PAGE_ALT[key][lang === 'ko' ? 0 : 1]}`;
    return `<meta property="og:image" content="${url}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(alt)}">
<meta name="twitter:image" content="${url}">
<meta name="twitter:image:alt" content="${esc(alt)}">`;
  }
  const url = absUrl(`/assets/${SHARE_IMAGES[lang].name}`);
  return `<meta property="og:image" content="${url}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(SHARE_ALT[lang])}">
<meta name="twitter:image" content="${url}">
<meta name="twitter:image:alt" content="${esc(SHARE_ALT[lang])}">`;
}

function head({ lang, title, desc, pagePath, noindex, ld = [], only, bare, adsenseTag = true }) {
  const alternates = only
    ? ''
    : pagePath
    ? ALL_LANGS.filter((l) => indexedIn(l, pagePath)).map((l) => `<link rel="alternate" hreflang="${HREFLANG[l]}" href="${absUrl(langPath(l, pagePath))}">`).join('\n') +
      `\n<link rel="alternate" hreflang="x-default" href="${absUrl(langPath(config.defaultLang, pagePath))}">`
    : '';
  const canonical = pagePath ? absUrl(langPath(lang, pagePath)) : absUrl('/');
  // Pages kept out of search (thin detail pages, machine-translated zh/ja) carry no ad code at all: the AdSense crawler
  // reads every page that has the tag, noindex or not.
  const adsense = config.adsenseClient && !noindex && adsenseTag
    ? `<meta name="google-adsense-account" content="${esc(config.adsenseClient)}">
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(config.adsenseClient)}" crossorigin="anonymous"></script>`
    : '';
  // GA loads at once (async, so it never blocks the first paint): delaying it until 1.2 s after load (11/13) dropped every
  // visitor who left sooner, and GA users fell below Cloudflare's count. Clarity still waits 2.5 s after load; its queue
  // (clarity.q) holds anything sent before.
  const ga = config.gaMeasurementId
    ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${esc(config.gaMeasurementId)}"></script>
<script>gtag('js',new Date());
// Operator, local and automated visits are tagged internal (GA4 "Internal traffic" filter): localhost, or any browser that once opened ?internal=1.
var gmsInternal=['localhost','127.0.0.1','[::1]'].includes(location.hostname);try{if(/[?&]internal=1(&|$)/.test(location.search))localStorage.setItem('gmshub_internal','1');gmsInternal=gmsInternal||localStorage.getItem('gmshub_internal')==='1'}catch(e){}
gtag('config','${esc(config.gaMeasurementId)}',gmsInternal?{traffic_type:'internal'}:{});</script>`
    : '';
  const clarity = config.clarityProjectId
    ? `<script>(function(c,l,a,r,i,t,y){var internal=c.gmsInternal||['localhost','127.0.0.1','[::1]'].includes(location.hostname)||/[?&]internal=1(&|$)/.test(location.search);try{internal=internal||localStorage.getItem('gmshub_internal')==='1'}catch(e){}if(internal)return;c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};addEventListener('load',function(){setTimeout(function(){t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y)},2500)})})(window,document,"clarity","script","${esc(config.clarityProjectId)}");</script>`
    : '';
  const cfBeacon = config.cfAnalyticsToken
    ? `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${esc(config.cfAnalyticsToken)}"}'></script>`
    : '';
  const verify = config.googleSiteVerification
    ? `<meta name="google-site-verification" content="${esc(config.googleSiteVerification)}">`
    : '';
  const naverVerify = config.naverSiteVerification
    ? `<meta name="naver-site-verification" content="${esc(config.naverSiteVerification)}">`
    : '';
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${noindex ? '<meta name="robots" content="noindex">' : `<meta name="robots" content="index, follow, max-image-preview:large">\n<link rel="canonical" href="${canonical}">`}
${alternates}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(config.siteName)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
${shareImageTags(lang, pagePath)}
<meta property="og:locale" content="${lang === 'ko' ? 'ko_KR' : 'en_US'}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f6f1e7">
<script>${THEME_BOOT}</script>
<script>${TX_RUNTIME}</script>
${verify}
${naverVerify}
<link rel="icon" href="${href('/assets/favicon.svg?v=b1')}" type="image/svg+xml">
<link rel="manifest" href="${href('/manifest.webmanifest')}">
<link rel="apple-touch-icon" href="${href('/assets/icon-180.png?v=b1')}">
<link rel="preconnect" href="https://cdn.jsdelivr.net">
<link rel="preconnect" href="${esc(config.voteApi)}" crossorigin>
${pagePath === '/tools/market/' ? `<link rel="preload" as="fetch" href="${esc(config.voteApi)}/market/catalog" crossorigin>` : ''}
<link rel="preload" as="style" href="${PRETENDARD}" onload="this.onload=null;this.rel='stylesheet'"><noscript><link rel="stylesheet" href="${PRETENDARD}"></noscript>
<link rel="stylesheet" href="${scriptSrc('style.css')}">
<link rel="stylesheet" href="${scriptSrc('hub.css')}">
<style>${CHARM_VARS}</style>
<script type="speculationrules">${SPECULATION}</script>
${bare ? '' : `${config.gaMeasurementId ? `<script>${GOOGLE_CONSENT_BOOT}</script>` : ''}
${adsense}
${ga}
${clarity}
${cfBeacon}`}
${ld.map(ldScript).join('\n')}
</head>`;
}

// Day or night before the first paint: a saved choice wins, otherwise the system setting. No script, no theme: day.
// The theme follows the device (the header switch was removed 2026-11-14, user request); an old saved choice is dropped.
// The logo (owner's pick, 2026-11-24): a 64-grid pixel mushroom with a meso coin, art in ~/gms-hub-discord/brand/logo-1124.
// One 256 px file (1 KB) that the browser scales down smoothly for every size and screen density.
const LOGO_V = 'b1';
// Header menu icons (owner 2026-11-26: logo-grade quality): lit pixel art drawn by scripts/nav-icons.py into assets/nav/,
// 4x size, scaled down smoothly by the browser like the logo. About 1 KB each, so they load at full quality at once.
// Icons in the closed dropdowns load only when a menu opens.
const NAV_V = 'n1';
const NAV_ICONS = new Set(fs.readdirSync(path.join(root, 'assets', 'nav')).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5)));
const navIcon = (name, size, lazy = false) => NAV_ICONS.has(name)
  ? `<img class="sprite nav-ico" src="${href(`/assets/nav/${name}.webp?v=${NAV_V}`)}" width="${size}" height="${size}" alt=""${lazy ? ' loading="lazy"' : ''} decoding="async">`
  : spriteSvg(name, size);
// One card of a "다음에 볼 것 / Next" row (scripts/next-steps.mjs) pointing to a site page: [ko, en] title and line.
const pageStep = (lang, p, icon, [koTitle, enTitle], [koSub, enSub], id, hot = false) =>
  ({ href: href(langPath(lang, p)), icon: navIcon(icon, 32, true), title: lang === 'ko' ? koTitle : enTitle, sub: lang === 'ko' ? koSub : enSub, id, hot });
const logoImg = (size) => `<img class="logo" src="${href(`/assets/logo-256.webp?v=${LOGO_V}`)}" width="${size}" height="${size}" alt="">`;
const THEME_BOOT = `(function(){try{localStorage.removeItem('gms-theme');var t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t;if(+localStorage.getItem('gms-plus')>Date.now())document.documentElement.dataset.noads='1';if(localStorage.getItem('gms-charm')==='off')document.documentElement.dataset.charm='off';var m=document.querySelector('meta[name=theme-color]');if(m)m.content=t==='dark'?'#0f1420':'#f6f1e7';}catch(e){}})();`;
const THEME_ICON = `<svg class="theme-icon" viewBox="0 0 16 16" width="18" height="18" shape-rendering="crispEdges" aria-hidden="true"><g class="sun"><rect x="6" y="6" width="4" height="4"/><rect x="7" y="1" width="2" height="3"/><rect x="7" y="12" width="2" height="3"/><rect x="1" y="7" width="3" height="2"/><rect x="12" y="7" width="3" height="2"/><rect x="3" y="3" width="2" height="2"/><rect x="11" y="3" width="2" height="2"/><rect x="3" y="11" width="2" height="2"/><rect x="11" y="11" width="2" height="2"/></g><g class="moon"><rect x="6" y="2" width="5" height="2"/><rect x="4" y="4" width="3" height="2"/><rect x="3" y="6" width="3" height="4"/><rect x="4" y="10" width="3" height="2"/><rect x="6" y="12" width="5" height="2"/><rect x="11" y="10" width="2" height="2"/></g></svg>`;

// Our own pixel art for the small touches (assets/common.js, style.css "Charm"): the maple leaf. Cursors are PNGs in assets/cursors.
// Winter from 2026-12-11 (owner): snowflakes fall instead of maple leaves. Back to autumn: 'snow' → 'leaf'.
const CHARM_VARS = `:root{--leaf:url("${spriteDataPng('snow', 2)}")}`;

function header(lang, pagePath, only) {
  const t = T[lang];
  // Six header menus, every one a dropdown (owner, 2026-11-24). 시세 is where you look, 거래 is where you act: post a
  // line, upload your shop, set a price, decide on a scroll. The old 계산기 menu is gone: its calculators moved to the
  // menu they are used with (prices -> 시세, scrolls -> 거래, hunting tools -> 사냥터). No URL changed.
  const ko = lang === 'ko';
  const marketItems = [
    ['/tools/market/', 'coin', ko ? '실시간 시세' : 'Live prices'],
    ['/tools/market/?view=listings', 'bag', ko ? '모든 매물' : 'All listings'],
    ['/tools/market/today/', 'clock', ko ? '오늘의 시세 · 맥박' : "Today's prices & pulse"],
    // Plus deal radar in the prices menu (owner, 2026-12-03: Plus had almost no visitors from the more-menu link alone).
    ['/plus/?from=menu', 'crown', ko ? '급매 레이더 · Plus' : 'Deal radar · Plus']
  ];
  const tradeItems = [
    ['/trade/', 'megaphone', ko ? '팝니다·삽니다' : 'Buy and sell board'],
    ['/tools/scan/', 'shop', ko ? '내 상점 올리기' : 'List my shop'],
    ['/tools/sell/', 'coin', ko ? '팔릴 가격' : 'Price that sells'],
    ['/tools/scroll-profit/', 'scroll', ko ? '작 손익' : 'Scroll profit'],
    ['/tools/scroll/', 'star', t.navScroll],
    ['/tools/forge/', 'hammer', ko ? '작 시뮬레이터' : 'Scroll forge']
  ];
  // Guides open a dropdown too (2026-11-14, user request): the guide index plus the guide-like pages (skill builds,
  // Forgotten Hollow, gear by class, bosses). Forgotten Hollow sits here only (owner, 2026-11-24).
  const guideItems = [
    guides.some((g) => g.lang === lang) && ['/guides/', 'book', ko ? '직업·육성 가이드' : 'Class and levelling guides'],
    ['/guides/newbie/', 'mushroom', ko ? '뉴비 가이드' : 'Beginner guide'],
    ['/skills/', 'star', ko ? '스킬트리 정석' : 'Skill builds'],
    // The December update on one page (2026-12-03).
    ['/hearth-and-hollow/', 'star', ko ? '12월 업데이트 정리' : 'December update'],
    ['/forgotten-hollow/', 'tree', ko ? '포가튼 할로우 공략' : 'Forgotten Hollow guide'],
    ['/equipment/', 'bag', ko ? '직업별 장비' : 'Gear by class'],
    ['/bosses/', 'crown', ko ? '보스' : 'Bosses']
  ].filter(Boolean);
  // Hunting: where to level, where to make mesos, the tools used while hunting, and the monster database.
  // The word 쌀먹 stays out of menus and page text (owner, 2026-11-17: it is officially banned); it may appear in
  // <title> and meta descriptions only, for search.
  const huntItems = [
    ['/party/', 'slime', ko ? '파티 찾기' : 'Find a party'],
    // Guild board and management (2026-12-03, guilds open in game on 12/9).
    ['/guild/', 'crown', ko ? '길드 모집·관리' : 'Guilds'],
    ['/tools/training/', 'sword', ko ? '경험치 사냥터' : 'EXP training spots'],
    ['/tools/meso-farm/', 'coin', ko ? '메소벌이 사냥터' : 'Meso farming spots'],
    ['/tools/damage/', 'hammer', DMG[lang].h1],
    ['/tools/exp/', 'clock', EXP[lang].nav],
    ['/tools/drop-rate/', 'bag', t.navDrop],
    ['/monsters/', 'slime', ko ? '몬스터 도감' : 'Monster database']
  ];
  // Megaphones: the live feed and the scam reports gathered from it (owner, 2026-11-24).
  const megaItems = [
    ['/megaphone/', 'megaphone', ko ? '실시간 확성기' : 'Live megaphones'],
    ['/scam/', 'megaphone', ko ? '사기꾼 제보' : 'Scam reports']
  ];
  const questItems = [
    ['/party/?category=kpq', 'slime', ko ? '파티퀘스트 모집' : 'Find a PQ party'],
    ['/quests/', 'scroll', ko ? '전체 퀘스트·공략' : 'All quests and guides'],
    ['/quests/best-meso/', 'coin', ko ? '돈 버는 퀘스트' : 'Best meso quests'],
    ['/quests/best-exp/', 'star', ko ? '경험치 퀘스트' : 'Best EXP quests']
  ];
  const menus = [marketItems, tradeItems, megaItems, huntItems, questItems, guideItems];
  // The site directory (/sites/) was removed from the site on 2026-12-11 (owner, AdSense review): no links to it anywhere.
  // The newest entries carry a small N so returning visitors notice them: every menu entry announced in the same
  // release day as the newest announced one (two tools shipped together both get it).
  const bare = (p) => p.split(/[?#]/)[0];
  const inMenu = (u) => menus.flat().some(([p]) => p === bare(u.path));
  const newest = UPDATES.find((u) => u.level !== 'patch' && inMenu(u)) || UPDATES.find(inMenu);
  const NEW_TABS = new Set(newest ? UPDATES.filter((u) => u.date === newest.date && u.level !== 'patch' && inMenu(u)).map((u) => bare(u.path)).concat(bare(newest.path)) : ['/quests/']);
  // English labels that would break mid-word on a phone get a one-word form there.
  const dropMenu = (items, icon, label, shortEn) => {
    const paths = items.map(([p]) => p).filter((p) => p === bare(p));
    const on = paths.some((p) => p === '/guides/' ? pagePath?.startsWith('/guides/') : pagePath?.startsWith(p));
    const isNew = items.some(([p]) => NEW_TABS.has(p));
    // Only the closest entry is marked: on /quests/best-meso/ the list entry /quests/ is not the current page.
    const here = paths.filter((p) => pagePath?.startsWith(p)).sort((x, y) => y.length - x.length)[0];
    return `<details class="tool-menu"><summary class="tab"${on ? ' aria-current="page"' : ''}${ko ? '' : ` title="${esc(label)}"`}>${isNew ? `<span class="tab-ico">${navIcon(icon, 22)}<span class="tab-new" title="${ko ? '새 기능' : 'New'}">N</span></span>` : navIcon(icon, 22)}${ko ? `<span>${label}</span>` : `<span class="tab-full">${label}</span><span class="tab-short" aria-hidden="true">${shortEn}</span>`}<span class="tool-caret" aria-hidden="true"></span></summary><div class="tool-list">${items.map(([p, ic, l]) => `<a class="tool-opt" href="${href(langPath(lang, p))}"${p === here ? ' aria-current="page"' : ''}>${navIcon(ic, 22, true)}<span>${esc(l)}</span>${NEW_TABS.has(p) ? '<span class="tab-new tool-new">N</span>' : ''}</a>`).join('')}</div></details>`;
  };
  const tabHtml = [
    dropMenu(marketItems, 'coin', ko ? '시세' : 'Market', 'Market'),
    dropMenu(tradeItems, 'shop', ko ? '거래' : 'Trade', 'Trade'),
    dropMenu(megaItems, 'megaphone', ko ? '확성기' : 'Megaphones', 'Megas'),
    dropMenu(huntItems, 'sword', ko ? '사냥터' : 'Training', 'Spots'),
    dropMenu(questItems, 'scroll', ko ? '퀘스트' : 'Quests', 'Quests'),
    dropMenu(guideItems, 'book', ko ? '가이드' : t.navGuides, 'Guides')
  ].join('');
  // One search entry per page: the first label a path appears with.
  const searchPages = [...new Map([...menus.flat()].map((e) => [e[0], e])).values()];
  return `${megaTicker(lang)}<header class="site-header"><div class="wrap header-inner">
<button type="button" class="sb-open" data-sb-toggle aria-label="${ko ? '메뉴 열고 닫기' : 'Toggle menu'}" title="${ko ? '메뉴 열고 닫기' : 'Toggle menu'}"><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
<a class="brand" href="${href(langPath(lang, '/'))}">${logoImg(40)}<span><strong>GMS Hub</strong><small>${esc(t.gameName)}</small></span></a>
<nav class="tabs" aria-label="${esc(t.navLinks)}">${tabHtml}</nav>
${presencePill(lang)}
${headerSearch(lang, searchPages)}
${'' /* Site-wide "Log in with Discord" (assets/account.js, owner 2026-11-21): optional, the site works the same without it;
   logging in copies this browser's own settings to the account so they follow the visitor to other devices. Filled by JS. */}
<div class="acct" data-acct hidden data-alerts-href="${href(langPath(lang, '/alerts/'))}" data-icon="${esc(DISCORD_ICON(18))}"><button type="button" class="acct-btn"></button><div class="acct-pop" role="dialog"></div></div>
<a class="theme-toggle header-alerts" href="${href(langPath(lang, '/alerts/'))}" aria-label="${ko ? '내 알림' : 'My alerts'}" title="${ko ? '내 알림' : 'My alerts'}">${alertIcon('bell')}</a>
<details class="lang-menu"><summary class="lang-current" aria-label="Language"><span class="lang-full" translate="no">${LANG_NAMES[lang]}</span><span class="lang-code" translate="no" aria-hidden="true">${lang.toUpperCase()}</span></summary><div class="lang-list">${(only ? [lang, ...ALL_LANGS.filter((l) => l !== lang)] : MENU_LANGS(lang)).map((l) => `<a class="lang-opt" href="${href(langPath(l, only && l !== lang ? '/' : pagePath || '/'))}" data-lang="${l}" hreflang="${HREFLANG[l]}" lang="${HREFLANG[l]}"${l === lang ? ' aria-current="true"' : ''}>${LANG_NAMES[l]}</a>`).join('')}</div></details>
${moreMenu(lang)}
</div></header>`;
}

// Left sidebar (owner, 2026-12-08 "페이지가 너무 많아졌는데 계층형으로"): every page of the site in nine groups, shown on wide
// screens (≥1280px) in place of the header tabs. Phones and tablets keep the header menus. The group holding the current
// page opens; the others remember what the visitor left open (assets/common.js would persist it; prototype: all open).
function sidebar(lang, pagePath) {
  const ko = lang === 'ko', t = T[lang];
  // Short labels for long guide titles: the part before ":" without the game name.
  const short = (x) => String(x || '').split(/[:：]/)[0].replace(/^글클메\s*/, '').replace(/ 사냥터와 스킬트리 30~70$/, '').replace(/ (training|leveling) .*$/i, '').trim();
  const mine = publishedGuides.filter((g) => g.lang === lang);
  const SECOND = ['ice-lightning', 'fire-poison', 'cleric', 'spearman', 'page', 'fighter', 'hunter', 'crossbowman', 'assassin', 'bandit'];
  const MONEY = ['trading-and-mesos', 'scroll-odds', 'throwing-star-budget', 'potion-mp-cost', 'glove-scroll-selling-price', 'work-gloves-buy-or-scroll'];
  const gl = (list) => list.map((g) => [guidePath(g), short(g.h1 || g.title)]);
  const second = gl(SECOND.map((sl) => mine.find((g) => g.slug === sl)).filter(Boolean));
  const money = gl(MONEY.map((sl) => mine.find((g) => g.slug === sl)).filter(Boolean));
  const start = gl(mine.filter((g) => !SECOND.includes(g.slug) && !MONEY.includes(g.slug) && g.slug !== 'newbie'));
  const levels = [['1-10', '1~10'], ['11-20', '11~20'], ['21-30', '21~30'], ['31-40', '31~40'], ['41-50', '41~50'], ['51-60', '51~60'], ['61-80', '61~80']]
    .map(([k, l]) => [`/tools/training/level-${k}/`, ko ? `${l}레벨` : `Level ${l}`]);
  const classes = [['warrior', '전사', 'Warrior'], ['bowman', '궁수', 'Bowman'], ['magician', '마법사', 'Magician'], ['thief', '도적', 'Thief']]
    .map(([k, kl, el]) => [`/equipment/${k}/`, ko ? kl : el]);
  const quests = QUEST_GUIDES.map(({ guide: g }) => [`/quests/${g.slug}/`, guideLabel(g, lang)]);
  // [path, label, tag, children]
  const groups = [
    ['coin', ko ? '시세' : 'Prices', [
      ['/tools/market/', ko ? '실시간 시세' : 'Live prices'],
      ['/tools/market/?view=listings', ko ? '모든 매물' : 'All listings'],
      ['/tools/market/today/', ko ? '오늘의 시세 · 맥박' : "Today's prices"],
      ['/report/', ko ? '주간 리포트' : 'Weekly report'],
      ['/alerts/', ko ? '내 알림' : 'My alerts'],
      ['/plus/', ko ? '급매 레이더' : 'Deal radar', 'Plus']]],
    ['shop', ko ? '거래' : 'Trade', [
      ['/trade/', ko ? '팝니다·삽니다' : 'Buy and sell board'],
      ['/tools/scan/', ko ? '내 상점 올리기' : 'List my shop'],
      ['/shop/', ko ? '내 상점 페이지' : 'My shop page'],
      ['/tools/sell/', ko ? '팔릴 가격' : 'Price that sells'],
      ['/tools/scroll-profit/', ko ? '작 손익' : 'Scroll profit'],
      ['/tools/scroll/', t.navScroll],
      ['/tools/forge/', ko ? '작 시뮬레이터' : 'Scroll forge']]],
    ['megaphone', ko ? '확성기' : 'Megaphones', [
      ['/megaphone/', ko ? '실시간 확성기' : 'Live megaphones'],
      ['/scam/', ko ? '사기꾼 제보' : 'Scam reports']]],
    ['sword', ko ? '사냥' : 'Hunting', [
      ['/tools/training/', ko ? '경험치 사냥터' : 'EXP training spots', '', levels],
      ['/tools/meso-farm/', ko ? '메소벌이 사냥터' : 'Meso farming spots'],
      ['/tools/damage/', DMG[lang].h1],
      ['/tools/exp/', EXP[lang].nav],
      ['/tools/drop-rate/', t.navDrop]]],
    ['slime', ko ? '파티 · 길드' : 'Party & guild', [
      ['/party/', ko ? '파티 찾기' : 'Find a party'],
      ['/party/?category=kpq', ko ? '파티퀘스트 모집' : 'Find a PQ party'],
      ['/guild/', ko ? '길드 모집·관리' : 'Guilds']]],
    ['scroll', ko ? '퀘스트' : 'Quests', [
      ['/quests/', ko ? '전체 퀘스트' : 'All quests', '', quests],
      ['/quests/best-meso/', ko ? '돈 버는 퀘스트' : 'Best meso quests'],
      ['/quests/best-exp/', ko ? '경험치 퀘스트' : 'Best EXP quests']]],
    ['book', ko ? '가이드' : 'Guides', [
      ['/guides/newbie/', ko ? '뉴비 가이드' : 'Beginner guide', '', [['/guides/newbie/glossary/', ko ? '용어 사전' : 'Glossary']]],
      start.length && ['/guides/', ko ? '시작 · 육성' : 'Getting started', '', start],
      second.length && ['#guides-30-70', ko ? '직업별 30~70' : 'Classes 30–70', '', second],
      money.length && ['#guides-money', ko ? '메소 · 아이템' : 'Mesos & items', '', money],
      ['/skills/', ko ? '스킬트리 정석' : 'Skill builds'],
      ['/equipment/', ko ? '직업별 장비' : 'Gear by class', '', classes],
      ['/bosses/', ko ? '보스' : 'Bosses'],
      ['/hearth-and-hollow/', ko ? '12월 업데이트 정리' : 'December update'],
      ['/forgotten-hollow/', ko ? '포가튼 할로우' : 'Forgotten Hollow']].filter(Boolean)],
    ['bag', ko ? '도감 · 정보' : 'Database', [
      ['/items/', ko ? '아이템 도감' : 'Items'],
      ['/monsters/', ko ? '몬스터 도감' : 'Monsters'],
      ['/maps/', ko ? '맵 도감' : 'Maps'],
      ['/rank/', ko ? '캐릭터 랭킹' : 'Character ranking'],
      ['/population/', ko ? '인구 · 동접' : 'Player count']]],
    ['star', 'GMS Hub', [
      ['/updates/', ko ? '패치노트' : 'Patch notes'],
      ['/contributors/', ko ? '기여자 순위' : 'Top contributors'],
      config.discord && [config.discordBotInstall ? '/discord-bot/' : '/contact/', ko ? '디스코드' : 'Discord'],
      ['/about/', ko ? '사이트 소개' : 'About'],
      ['/contact/', ko ? '문의·후원' : 'Contact'],
      ['/privacy/', ko ? '개인정보처리방침' : 'Privacy'],
      ['/terms/', ko ? '이용약관' : 'Terms']].filter(Boolean)]
  ];
  const flat = (items) => items.flatMap(([p, , , kids]) => [p, ...(kids ? flat(kids) : [])]);
  const cur = pagePath || '/';
  const here = flat(groups.flatMap(([, , items]) => items)).filter((p) => { const [b, q] = p.split('?'); return !q && !b.startsWith('#') && cur.startsWith(b); }).sort((a, b) => b.length - a.length)[0];
  const link = (p, l, tag) => p.startsWith('#') ? `<span class="sb-label">${esc(l)}</span>` : `<a href="${href(langPath(lang, p))}"${p === here ? ' aria-current="page"' : ''} title="${esc(l)}">${esc(l)}${tag ? `<span class="sb-tag">${tag}</span>` : ''}</a>`;
  const li = ([p, l, tag, kids]) => kids?.length
    ? `<li class="sb-sub"><details${flat(kids).includes(here) || p === here ? ' open' : ''}><summary>${link(p, l, tag)}<i class="sb-caret" aria-hidden="true"></i></summary><ul>${kids.map(li).join('')}</ul></details></li>`
    : `<li>${link(p, l, tag)}</li>`;
  // Open/closed is remembered (gms-sb-closed, synced to the account like other gms- keys); set before the header paints.
  return `<script>try{var d=document.documentElement;if(localStorage.getItem('gms-sb-closed')==='1')d.setAttribute('data-sb-closed','');var w=+localStorage.getItem('gms-sb-w');if(w>=180&&w<=360)d.style.setProperty('--sb-w',w+'px')}catch(e){}</script>
<aside class="sb" data-no-track aria-label="${ko ? '전체 메뉴' : 'All pages'}">
<a class="sb-home"${cur === '/' ? ' aria-current="page"' : ''} href="${href(langPath(lang, '/'))}">${navIcon('mushroom', 20, true)}<span>${ko ? '홈' : 'Home'}</span></a>
<details class="sb-group sb-fav" data-sb-fav data-empty open><summary><span class="sb-fav-ico" aria-hidden="true">★</span><span>${ko ? '즐겨찾기' : 'Favorites'}</span><i class="sb-caret" aria-hidden="true"></i></summary><ul data-fav-list></ul><p class="sb-fav-hint">${ko ? '메뉴 옆 ☆을 누르거나 여기로 끌어다 놓으세요' : 'Tap ☆ next to a page or drag it here'}</p></details>
${groups.map(([icon, label, items]) => {
    const open = flat(items).includes(here);
    return `<details class="sb-group" data-sb-key="${icon}"${open || (!here && icon === 'coin') ? ' open' : ''}${open ? ' data-here' : ''}><summary>${navIcon(icon, 20, true)}<span>${esc(label)}</span><i class="sb-caret" aria-hidden="true"></i></summary><ul>${items.map(li).join('')}</ul></details>`;
  }).join('\n')}
<script>(()=>{const k='gms-sb',sb=document.currentScript.parentNode;let o;try{o=JSON.parse(localStorage.getItem(k)||'[]')}catch{o=[]}for(const d of sb.querySelectorAll('.sb-group'))if(o.includes(d.dataset.sbKey))d.open=true;sb.addEventListener('click',e=>{const m=e.target.closest('summary'),d=m&&m.parentNode;if(!d||!d.dataset.sbKey||d.hasAttribute('data-here'))return;setTimeout(()=>{const s=new Set(o);d.open?s.add(d.dataset.sbKey):s.delete(d.dataset.sbKey);o=[...s];try{localStorage.setItem(k,JSON.stringify(o))}catch{}})});const c=sb.querySelector('[aria-current="page"]');if(c&&c.getBoundingClientRect().bottom>innerHeight-40)c.scrollIntoView({block:'center'});})()</script>
<script src="${scriptSrc('sidebar.js')}" defer></script>
</aside>
<div class="sb-resize" data-sb-resize role="separator" aria-orientation="vertical" aria-label="${ko ? '메뉴 너비 조절' : 'Resize menu'}" title="${ko ? '끌어서 너비 조절 · 두 번 눌러 원래대로' : 'Drag to resize · double-click to reset'}"></div>`;
}

// Search from every page (assets/header-search.js): items open their market panel, monsters their page, and the site's
// own pages by name. The indexes load on first use, so pages that never search pay nothing.
function headerSearch(lang, tabs) {
  const ko = lang === 'ko';
  const pages = [...tabs.map(([p, , label]) => [label, href(langPath(lang, p))]),
    ...publishedGuides.filter((g) => g.lang === lang || (!LANGS.includes(lang) && g.lang === 'en')).map((g) => [g.h1 || g.title, href(langPath(lang, guidePath(g)))]),
    [ko ? '오늘의 시세 리포트' : "Today's price report", href(langPath(lang, '/tools/market/today/'))], [ko ? '글클메 경매장 (자유시장 시세 검색)' : 'Auction house (Free Market price search)', href(langPath(lang, '/tools/market/'))], [ko ? '글클메 부엉이 (아이템 파는 곳 찾기)' : 'Owl of Minerva (find who sells an item)', href(langPath(lang, '/tools/owl/'))], [ko ? '상점 스캔' : 'Shop scan', href(langPath(lang, '/tools/scan/'))],
    [ko ? '캐릭터 랭킹' : 'Character ranking', href(langPath(lang, '/rank/'))],
    [ko ? '글클메 인구수·동접 (망함?)' : 'Player count (is it dying?)', href(langPath(lang, '/population/'))],
    [ko ? '직업별 장비' : 'Gear by class', href(langPath(lang, '/equipment/'))], [ko ? '보스' : 'Bosses', href(langPath(lang, '/bosses/'))],
    ...QUEST_GUIDES.map(({ guide: g }) => [`${guideLabel(g, lang)}${ko ? ' 공략' : ''}`.replace(/ 공략 공략$/, ' 공략'), href(langPath(lang, `/quests/${g.slug}/`))]), [ko ? '경험치 많이 주는 퀘스트' : 'Best EXP quests', href(langPath(lang, '/quests/best-exp/'))], [ko ? '맵 도감' : 'Maps', href(langPath(lang, '/maps/'))],
    [ko ? '스킬트리 정석 (스킬 찍는 순서)' : 'Skill builds (SP order)', href(langPath(lang, '/skills/'))],
    [ko ? '12월 업데이트 정리 (길드·킹 클랑·해피빌)' : 'December update (guilds, King Clang, Happyville)', href(langPath(lang, '/hearth-and-hollow/'))], [ko ? '길드 만드는 법' : 'How to make a guild', href(langPath(lang, '/hearth-and-hollow/#guild'))], [ko ? '루돌프의 빨간 코 얻는 법 (해피빌)' : 'Rudolph\'s Red Nose (Happyville)', href(langPath(lang, '/hearth-and-hollow/#xmas-torr'))],
    [ko ? '포가튼 할로우 공략' : 'Forgotten Hollow guide', href(langPath(lang, '/forgotten-hollow/'))], [ko ? '패치노트 (업데이트 기록)' : 'Patch notes', href(langPath(lang, '/updates/'))], [ko ? '잊혀진 골짜기 (포가튼 할로우)' : 'Forgotten Hollow maps, quests and boss', href(langPath(lang, '/forgotten-hollow/'))], [ko ? '썩은 머쉬맘 보스 (포가튼 할로우)' : 'Rotten Mushmom boss (Forgotten Hollow)', href(langPath(lang, '/forgotten-hollow/#boss'))],
    [ko ? '문의·협찬·후원' : 'Contact and support', href(langPath(lang, '/contact/'))]];
  return `<button type="button" class="hs-open" data-hs data-items="${esc(href(`/assets/items.json?v=${BUILD_DATE}-c`))}" data-mobs="${esc(href('/assets/mobs.json'))}" data-market="${esc(href(langPath(lang, '/tools/market/')))}" data-monsters="${esc(href(langPath(lang, '/monsters/')))}" data-pages="${esc(JSON.stringify(pages))}" aria-label="${ko ? '검색' : 'Search'}" title="${ko ? '검색 ( / )' : 'Search ( / )'}"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M13 13l4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span class="hs-label">${ko ? '아이템·몬스터·페이지 검색' : 'Search items, monsters, pages'}</span><span class="hs-ai-chip" data-hs-ai-chip title="${ko ? '머쉬AI에게 물어보기' : 'Ask Mushie AI'}"><img src="${href('/assets/logo-256.webp')}" width="18" height="18" alt="">${ko ? '머쉬AI' : 'Mushie AI'}</span><kbd class="hs-kbd" aria-hidden="true">/</kbd></button><button type="button" class="hs-ai-open" data-hs-ai-open aria-label="${ko ? '머쉬AI에게 물어보기' : 'Ask Mushie AI'}" title="${ko ? '머쉬AI에게 물어보기: 시세·옵션·몬스터·퀘스트·사냥터' : 'Ask Mushie AI: prices, options, monsters, quests, training'}"><img src="${href('/assets/logo-256.webp')}" width="20" height="20" alt=""><span>${ko ? '머쉬AI' : 'Mushie AI'}</span></button>`;
}

// Pages that are not in the header tabs (the moved tabs, guides, ranking, gear, bosses, databases, shop tools) open from one menu at the end
// of the header, so none of them is reachable only from the home page or the footer.
// Contributor leaderboard shell; assets/contributors.js fills it from the worker's /contributors.
function contributorsBody(lang, modal = false) {
  const ko = lang === 'ko';
  // The market page shows the same board in a dialog (owner, 2026-11-21); it loads when opened.
  return `<section class="${modal ? 'ct-page in-modal' : 'wrap ct-page'}" data-contributors${modal ? ' data-lazy' : ''} data-api="${esc(config.voteApi)}" data-lang="${lang}">
${modal ? `<button type="button" class="ct-close" data-ct-close aria-label="${ko ? '닫기' : 'Close'}">×</button>` : ''}<p class="eyebrow">${ko ? '함께 만드는 시세' : 'Built together'}</p>
${modal ? '<h2>' : '<h1>'}${ko ? '🏆 기여자 순위' : '🏆 Top contributors'}${modal ? '</h2>' : '</h1>'}
<p class="lead">${ko ? '상점을 스캔하거나 팔린 매물을 알려 준 횟수로 순위를 매겨요. 디스코드로 로그인하면 여기와 디스코드 시세 채널에 이름이 올라가요.' : 'Uploading shop scans and reporting sold listings keeps everyone\'s prices accurate. The most uploaded items come first. Log in with Discord and your name shows here and in the Discord market channel.'}</p>
<div class="ct-actions"><a class="btn" href="${href(langPath(lang, '/tools/scan/'))}">${ko ? '📸 상점 스캔 올리기' : '📸 Upload a shop scan'}</a><a class="btn ghost" href="${href(langPath(lang, '/tools/market/?view=listings'))}">${ko ? '✅ 팔린 매물 알려 주기' : '✅ Report sold listings'}</a></div>
<div class="ct-me" data-ct-me hidden></div>
<div class="seg ct-tabs" role="group"><button type="button" data-ct-tab="all" aria-pressed="true">${ko ? '전체 순위' : 'All time'}</button><button type="button" data-ct-tab="week" aria-pressed="false">${ko ? '최근 7일' : 'Last 7 days'}</button></div>
<ol class="ct-list" data-ct-list aria-busy="true"></ol>
<p class="muted small" data-ct-anon></p>
</section>`;
}

function moreMenu(lang) {
  const ko = lang === 'ko';
  const links = [
    ['/party/', ko ? '파티 찾기' : 'Find a party'],
    ['/guild/', ko ? '길드 모집·관리' : 'Guilds'],
    ['/alerts/', ko ? '내 알림' : 'My alerts'],
    ['/plus/', ko ? '급매 대시보드 · Plus' : 'Deal dashboard · Plus'],
    config.discord && [config.discordBotInstall ? '/discord-bot/' : '/contact/', ko ? '디스코드 안내' : 'Discord guide'],
    ['/updates/', ko ? '패치노트' : 'Patch notes'],
    ['/rank/', ko ? '캐릭터 랭킹' : 'Character ranking'],
    ['/population/', ko ? '글클메 인구·동접' : 'Player count'],
    ['/contributors/', ko ? '기여자 순위' : 'Top contributors'],
    ['/items/', ko ? '아이템 도감' : 'Item database'],
    ['/maps/', ko ? '맵 도감' : 'Map database'],
    ['/about/', ko ? '사이트 소개' : 'About'],
    ['/contact/', ko ? '문의·협찬·후원' : 'Contact and support']
  ].filter(Boolean);
  const label = ko ? '더보기' : 'More';
  return `<details class="more-menu"><summary class="more-btn" aria-label="${label}"><span class="more-bars" aria-hidden="true"><i></i><i></i><i></i></span><span class="more-label">${label}</span></summary><div class="more-list">${links.map(([p, name]) => `<a class="lang-opt" href="${href(langPath(lang, p))}">${name}</a>`).join('')}<button type="button" class="lang-opt more-charm" data-charm-toggle><span class="charm-on-label">${ko ? '눈 효과 끄기' : 'Turn off snow'}</span><span class="charm-off-label">${ko ? '눈 효과 켜기' : 'Turn on snow'}</span></button></div></details>`;
}

// A strip above the header, on every page, that scrolls the latest game megaphones (assets/common.js fills it from
// /megaphones); each one opens the megaphone page focused on it (?m=<id>), in place when that page is already open. Its height
// is reserved from the start so nothing below moves when the messages arrive.
// Same-site links are fetched when the pointer comes down on them or rests on them, so the next page is already here
// when it opens; together with the cross-document view transition in style.css the site moves like one app.
// Pretendard on every screen, phones included: the owner tried device fonts on phones (2026-11-15) and did not like them.
const PRETENDARD = 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css';
const SPECULATION = JSON.stringify({ prefetch: [{ where: { and: [{ href_matches: '/*' }, { not: { selector_matches: '[target], [download]' } }] }, eagerness: 'moderate' }] });

function megaTicker(lang) {
  const ko = lang === 'ko';
  const url = href(langPath(lang, '/megaphone/'));
  return `<div class="mg-ticker" data-href="${url}" data-lang="${lang}" data-market="${esc(href(langPath(lang, '/tools/market/')))}" data-items="${esc(href(`/assets/items.json?v=${BUILD_DATE}-c`))}"><a class="mg-tk-label" href="${url}">${spriteSvg('megaphone', 18)}${ko ? '실시간 고확' : 'Live megaphones'}</a><div class="mg-tk-track" aria-label="${ko ? '최근 게임 확성기' : 'Latest game megaphones'}"><div class="mg-tk-run"></div></div><template class="mg-tk-icon">${spriteSvg('megaphone', 14)}</template></div>`;
}

// The same live counter sits beside the account controls at every screen size.
function presencePill(lang) {
  return lang === 'ko'
    ? '<p class="presence" hidden><i class="pr-dot" aria-hidden="true"></i><span class="pr-now">실시간</span><span class="pr-count"><b data-site>0</b>명</span><span class="pr-label"> 접속 중</span></p>'
    : '<p class="presence" hidden><i class="pr-dot" aria-hidden="true"></i><span class="pr-now">Live</span><b data-site>0</b> <span class="pr-label">online</span></p>';
}

// Korean pages invite into #한국어-수다, every other language into #english-chat, where the bot greets in English
// (owner, 2026-11-22). Both invites never expire.
const dcInvite = (lang) => (lang === 'ko' ? config.discord : config.discordEn || config.discord);
const DISCORD_ICON = (size = 18) => `<svg class="discord-ico" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg>`;
function footer(lang) {
  const t = T[lang];
  return `<footer class="site-footer"><div class="charm-walk" aria-hidden="true"><span class="walker w1">${spriteSvg('mushroom', 30)}</span><span class="walker w2">${spriteSvg('slime', 26)}</span></div><div class="wrap">
<div class="footer-brand">${logoImg(30)}<strong>GMS Hub</strong></div>
<p>${esc(t.footerDisclaimer)}</p>
<p class="footer-biz">${lang === 'ko' ? '상호 훅스 · 대표 권태훈 · 사업자등록번호 334-02-03559 · 통신판매업 신고 면제(간이과세자) · contact@gms-hub.com' : 'Operator: 훅스 (Hooks), Kwon Taehoon · Korean business registration 334-02-03559 · contact@gms-hub.com'}</p>
${'' /* No-scraping notice on every page (owner, 2026-11-18); the full clause is section 7 of the terms. */}<p class="footer-noscrape">${esc(t.footerNoScrape || T.en.footerNoScrape)} <a href="${href(langPath(lang, '/terms/'))}">${t.terms}</a></p>
<p><button type="button" class="charm-toggle" data-charm-toggle><span class="charm-on-label">${lang === 'ko' ? '눈 효과 끄기' : 'Turn off snow'}</span><span class="charm-off-label">${lang === 'ko' ? '눈 효과 켜기' : 'Turn on snow'}</span></button></p>
<p>${guides.some((g) => g.lang === lang) ? `<a href="${href(langPath(lang, '/guides/'))}">${t.navGuides}</a> · ` : ''}<a href="${href(langPath(lang, '/about/'))}">${t.navAbout}</a> · <a href="${href(langPath(lang, '/privacy/'))}">${t.privacy}</a> · <a href="${href(langPath(lang, '/terms/'))}">${t.terms}</a> · <a href="${href(langPath(lang, '/contact/'))}">${lang === 'ko' ? '문의·협찬·후원' : 'Contact and support'}</a> · <a href="${issuesUrl}" target="_blank" rel="noopener">GitHub</a>${config.discord ? ` · <a href="${esc(dcInvite(lang))}" target="_blank" rel="noopener" data-discord="footer">${DISCORD_ICON(14)}${lang === 'ko' ? '디스코드' : 'Discord'}</a> · <a href="${href(langPath(lang, '/discord-bot/'))}">${lang === 'ko' ? '디스코드 봇' : 'Discord bot'}</a>` : ''}${Object.values(config.support || {}).some(Boolean) ? ` · <a href="${href(langPath(lang, '/contact/'))}#support" data-support="footer">${lang === 'ko' ? '서버비 후원' : 'Help cover the server bill'}</a>` : ''}</p>
</div></footer>`;
}

// AdFit counted only 5-9% of the end-of-page banner as viewed (most visitors never scroll that far), so a second slot sits
// just under the page title: after the page head, after the home hero, or after a guide's first paragraph. Never beside
// a form control or a button row.
const AD_TOP = '<!--ad-top-->';
// Home is ~12,000px tall, so its end-of-page banner sat where nobody scrolls. The end units sit after the first block instead.
const AD_MID = '<!--ad-mid-->';
// Side rails show from this viewport width. Between it and 1599px the page content narrows a little to make room.
// 1340 since 2026-12-05 (was 1440): 1366-1439px laptop windows (1349px inside a scrollbar) got no rail, the best-paying AdFit unit.
const RAIL_MIN = 1340;
// Excel downloads (scripts/workbooks.mjs, assets/xlsx-live.js): every menu with data gets an "엑셀로 받기" button under its
// heading. Static menus link a workbook built with the site; live menus (prices, megaphones, ranking) build theirs in the
// browser from the API snapshot the page already uses. The line under the button says what the sheets hold.
const XL_BY_PAGE = { monsters: 'monsters', bosses: 'monsters', items: 'items', equipment: 'equipment', equipmentClass: 'equipment', maps: 'maps',
  quests: 'quests', questBest: 'quests', training: 'training', trBand: 'training', scroll: 'scrolls', drop: 'boxes',
  market: 'live:market', price: 'live:market', marketToday: 'live:market', rank: 'live:rank', megaphone: 'live:mega' };
const XL_LIVE_SHEETS = {
  market: { ko: '거래 많은 아이템 TOP 100 · 실시간 인기 TOP 10과 7일 가격 흐름 · 무기·장비·주문서 등 종류별 순위', en: 'Top 100 traded · Live top 10 with 7 days of prices · Rankings by type: weapons, equips, scrolls and more' },
  mega: { ko: '많이 불린 아이템과 시세 · 사려는 사람이 많은 아이템 · 시간대별 확성기', en: 'Most called items with prices · Most wanted · Megaphones by hour' },
  rank: { ko: '상위 1,000명 · 직업별 인원과 평균 레벨 · 레벨 구간별 인원', en: 'Top 1,000 · Players and average level by job · Players by level range' }
};
// Where the button sits: at the top right of the page's main table or list, placed when the page is built so nothing moves
// while it loads. Each entry is a run of markers found in order in the page body; the block starts at the last one's tag
// (a table's wrapper if it has one). A heading right above the block takes the button on its own line; otherwise the
// button gets a right-aligned row above the block. No match: it stays under the page heading, aligned right.
const XL_ANCHOR = { market: ['<div class="mb-workspace"'], marketToday: ['mt-table'], megaphone: ['class="panel mega-trends'], rank: ['rank-table-panel'],
  training: ['<section id="tr-result"'], trBand: ['class="tr-route-list'], monsters: ['id="monster-grid"'], bosses: ['boss-table'],
  items: ['item-page', '<section class="panel"'], equipment: ['<form class="panel eq-filters"'], equipmentClass: ['<form class="panel eq-filters"'], maps: ['map-page', '<section class="panel"'],
  quests: ['<section class="panel" id="area-'], questBest: ['<section class="panel" id="lv-'], questGuide: ['class="gq-cols'], scroll: ['id="sc-compare"'], drop: ['<nav class="chips box-tabs"'] };
function placeAt(body, markers, btn) {
  let at = 0;
  for (const m of markers) { at = body.indexOf(m, at); if (at < 0) return null; }
  let start = body.lastIndexOf('<', at);
  // A table inside <div class="table-wrap"> starts at the wrapper.
  const wrap = body.lastIndexOf('<div class="table-wrap">', start);
  if (wrap >= 0 && /^<div class="table-wrap">\s*$/.test(body.slice(wrap, start))) start = wrap;
  const before = body.slice(0, start);
  // Only the heading that ends right where the block starts: search back from the end for the last <h2/<h3 opening.
  const end = before.match(/<\/(h[23])>\s*$/);
  const hStart = end ? before.lastIndexOf(`<${end[1]}`) : -1;
  if (end && hStart >= 0) {
    const tag = end[1], open = before.indexOf('>', hStart), attrs = before.slice(hStart + tag.length + 1, open);
    const inner = before.slice(open + 1, before.length - end[0].length);
    const cls = /class="/.test(attrs) ? attrs.replace(/class="/, 'class="dl-head ') : `${attrs} class="dl-head"`;
    return `${body.slice(0, hStart)}<${tag}${cls}>${inner}${btn.replace('class="dl-btn', 'class="dl-btn dl-btn-inline')}</${tag}>${body.slice(start)}`;
  }
  return `${before}<div class="dl-tools">${btn}</div>${body.slice(start)}`;
}
const xlKey = (pageKey, pagePath) => (pageKey === 'questGuide' ? `quest-${pagePath.split('/').filter(Boolean).pop()}` : XL_BY_PAGE[pageKey]);
const sheetList = (names, ko) => (names.length > 6 ? `${names.slice(0, 4).join(' · ')} ${ko ? `외 ${names.length - 4}개 시트` : `and ${names.length - 4} more sheets`}` : names.join(' · '));
function downloadBar(lang, pageKey, pagePath) {
  const key = xlKey(pageKey, pagePath || '');
  if (!key) return '';
  const ko = lang === 'ko', fileLang = ko ? 'ko' : 'en';
  const icon = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 3v9m0 0l-4-4m4 4l4-4M4 15h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const label = `${icon}<span>${ko ? '엑셀로 받기' : 'Download Excel'}</span>`;
  if (key.startsWith('live:')) {
    const k = key.slice(5);
    return `<button type="button" class="dl-btn" data-xl-live="${k}" data-lang="${lang}" title="${esc(XL_LIVE_SHEETS[k][ko ? 'ko' : 'en'])}">${label}</button>`;
  }
  const book = WORKBOOKS[key];
  if (!book) return '';
  return `<a class="dl-btn" href="${href(`/xlsx/${book.files[fileLang]}`)}" download="gms-hub-${key}-${fileLang}.xlsx" data-xl="${key}" title="${esc(sheetList(book.sheets[fileLang], ko))}">${label}</a>`;
}
function withDownload(body, lang, pageKey, pagePath) {
  const btn = downloadBar(lang, pageKey, pagePath);
  if (!btn) return body;
  const placed = XL_ANCHOR[pageKey] && placeAt(body, XL_ANCHOR[pageKey], btn);
  if (placed) return placed;
  const bar = `<div class="wrap dl-bar">${btn}</div>`;
  const re = /(<section class="(?:wrap )?(?:mb-)?page-head[\s\S]*?<\/section>)/;
  return re.test(body) ? body.replace(re, `$1${bar}${AD_TOP}`) : bar + body;
}
function withTopAd(body, slot) {
  let out = body.includes(AD_TOP) ? body : body.replace(/(<section class="(?:wrap )?(?:mb-)?page-head[\s\S]*?<\/section>)/, `$1${AD_TOP}`);
  out = out.replace(AD_TOP, () => slot);
  return out.split(AD_TOP).join('');
}
// 2026-12-05 (owner): no partner banners. The GearUP game-booster card (middle slots outside Korean home/market/today,
// right rail) earned nothing in five days; every slot is AdFit again. The right rail uses its own issued unit.
function partnerRails(lang) {
  const { railLeft, railRight } = config.adfit || {};
  const label = `<span class="ad-label">${lang === 'ko' ? '광고' : 'ADVERTISEMENT'}</span>`;
  const rail = (unit, side) => (unit ? `<div class="ad-rail ad-rail-${side}" data-ad-placement>${label}${adfitIns(unit, 160, 600, RAIL_MIN)}</div>` : '');
  const html = rail(railLeft, 'left') + rail(railRight, 'right');
  return html ? `<aside class="ad-rails partner-rails side-rails" aria-label="${lang === 'ko' ? '광고' : 'Advertisement'}">${html}</aside>` : '';
}
// Coupang Partners fills Korean ad pages while AdFit is off; with AdFit on it keeps only the end slot (12/27). Keep all widget URLs and disclosures here,
// including the inert templates used by the results lists and the optional post-action card.
const CP_NOTE = '<p class="cp-note">쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.</p>';
// Two product groups (owner 12/22: the left and right rails must not show the same products): `banner` = gaming gear,
// `banner2` = desk setup. Places in CP_SECOND use the second group, so neighbouring slots differ on phones too.
const CP_SECOND = new Set(['rail-right', 'feed', 'end']);
const cpFrame = (place, w, h, cls) => {
  const { banner: first, banner2, tracking, subId = '' } = config.coupang || {};
  const banner = (CP_SECOND.has(place) && banner2) || first;
  return `<iframe class="${cls}" src="https://ads-partners.coupang.com/widgets.html?id=${banner}&amp;template=carousel&amp;trackingCode=${tracking}&amp;subId=${subId}&amp;width=${w}&amp;height=${h}&amp;tsource=" width="${w}" height="${h}" frameborder="0" scrolling="no" loading="lazy" referrerpolicy="unsafe-url" title="쿠팡 추천 상품"></iframe>`;
};
const cpOn = (lang, ads) => lang === 'ko' && ads && !!config.coupang?.banner;
const CP_LABEL = '<span class="ad-label">광고 · 쿠팡</span>';
function coupangRail() {
  const rail = (side) => `<div class="ad-rail ad-rail-${side}" data-ad-placement data-cp-place="rail-${side}">${CP_LABEL}${cpFrame(`rail-${side}`, 160, 600, 'cp-frame')}${CP_NOTE}</div>`;
  return `<aside class="ad-rails side-rails" data-ad-placement aria-label="광고">${rail('left')}${rail('right')}</aside>`;
}
function coupangSlot(place) {
  const top = place === 'top' ? ' ad-slot-top' : '';
  return `<aside class="ad-slot cp-slot${top}" data-ad-placement data-cp-place="${place}" aria-label="광고">${CP_LABEL}${cpFrame(place, 680, 140, 'cp-frame cp-pc')}${cpFrame(place, 320, 100, 'cp-frame cp-mobile')}${place !== 'end' ? cpFrame(place, 260, 100, 'cp-frame cp-small') : ''}${CP_NOTE}</aside>`;
}
function coupangTemplates(key) {
  const feed = ['market', 'training'].includes(key) ? `<template id="cp-feed">${coupangSlot('feed')}</template>` : '';
  return `${feed}<template id="cp-action"><aside class="cp-action" data-ad-placement data-cp-place="action" aria-label="광고">
${CP_LABEL}<button type="button" aria-label="광고 닫기">×</button>${cpFrame('action', 320, 100, 'cp-frame')}${CP_NOTE}</aside></template>`;
}
// Where the one middle banner sits: right before the page's first list or table, so it is on or near the first screen.
// Until 2026-12-30 pages without an entry fell back to the end of the page (the item list: 117,000px down; training:
// 11,000px) and AdFit counted 15-22% of the middle banners as seen. The market and item pages place theirs in market.js.
// A list holds the choices for one page type; the first one the page has is used.
const CP_BREAKS = {
  training: ['<section id="tr-result"'],
  quests: ['<section class="panel" id="guides"'],
  questBest: ['<section class="panel qc-sec" id="top"'],
  questGuide: ['<section class="panel gq-mats"'],
  guide: ['<h2 id="section-1">', '<h2 id="section-2">'],
  guides: ['<ul class="guide-list"'],
  monsters: ['<ul class="monster-grid"'],
  bosses: ['<section class="panel boss-notes"'],
  monster: ['<section id="monster-stats"', '<section id="monster-locations"'],
  maps: [/<\/section>\s*(?=<section class="panel")/],
  map: ['<section class="panel map-view"', '<section class="panel" id="map-mobs"', '<section class="panel" id="map-drops"'],
  items: ['<section class="panel"'],
  item: ['<!--ad-item-->'],
  rank: ['<section class="panel rank-table-panel"'],
  equipment: ['<section class="eq-group"'],
  equipmentClass: ['<section class="eq-group"'],
  scroll: ['<section class="panel sc-compare"'],
  drop: ['<section class="drop-where"'],
  megaphone: ['<section class="panel mg-guide"'],
  exp: ['<section class="panel exp-board"'],
  damage: ['<section class="wrap prose guide">'],
  forgottenHollow: ['<section class="fh-sec wrap" id="town"', '<section class="fh-sec wrap" id="monsters">'],
  'meso-farm': ['<section class="wrap prose lab-static">']
};
function withMidAd(body, ads, cpAds, key) {
  // Item pages reuse the market list in an invisible template. Only the actual market should get its list slot.
  const make = () => (ads ? adfitSlot('mid') : cpAds ? coupangSlot('mid') : '');
  const own = key !== 'item' && body.includes(AD_MID);
  const out = body.split(AD_MID).join(own ? make() : '');
  // One middle slot a page: an AdFit unit may not repeat.
  if (ads && own) return out;
  for (const marker of CP_BREAKS[key] || []) {
    const at = typeof marker === 'string' ? out.indexOf(marker) : out.search(marker);
    if (at < 0) continue;
    const cut = typeof marker === 'string' ? at : at + out.slice(at).match(marker)[0].length;
    return out.slice(0, cut) + make() + out.slice(cut);
  }
  return out;
}
// The scam report page names players, so it carries no ad of any kind (2026-11-24).
const ADS_WHEN_NOINDEX = new Set(['item', 'monster', 'map']);
const NO_AD_PAGES = new Set(['about', 'bot', 'contact', 'scam', 'plus', 'subscribe', 'party', 'guild']);
// Pages written by the build from game or price data (item and monster detail pages, the look-up-elsewhere page) carry no
// AdSense tag: Google's approval help says ad code must not sit on automatically generated pages or pages with little
// content of their own (2026-11-23, after four rejections for "insufficient or low-quality content").
// AdFit was off 2026-11-26→11-28 and 12-11→12-27 for the AdSense review; back on 12-27 (owner: AdSense keeps refusing, and
// Coupang's banners sold nothing). To switch it off again: rename adfit to adfitOff in site.config.json.
const NO_ADSENSE_PAGES = new Set(['item', 'monster', 'price', 'scam', 'marketToday', 'myAlerts', 'plus', 'subscribe', 'party', 'guild']);
function page({ lang, pageKey, pagePath, title, desc, body, scripts = [], modules = [], ld = [], only, noindex }) {
  // Indexed pages carry ads, except About, the Discord bot page and Contact/sponsorship. Pages kept out of search
  // (noindex: thin item/map detail pages) carry none since 2026-11-17, for the AdSense review ("must pass", owner).
  // 2026-12-05 (owner, "수익이 없어서"): item, monster and map detail pages kept out of search carry AdFit too. They still
  // get no AdSense tag (head() leaves it off every noindex page).
  const eligible = (!noindex || ADS_WHEN_NOINDEX.has(pageKey)) && !NO_AD_PAGES.has(pageKey);
  const ads = eligible && Object.values(config.adfit || {}).some(Boolean);
  const cpAds = !ads && cpOn(lang, eligible);
  // Owner 12/22 ("상단 광고는 하나 빼자"): no banner at the top of the page, whichever network; rails, mid and end stay.
  const content = withMidAd(withTopAd(withDownload(body, lang, pageKey, pagePath), ''), ads, cpAds, pageKey);
  // The end slot: Coupang on Korean pages, or AdFit's middle unit when the page has no middle break of its own.
  const hasMid = ads && content.includes(config.adfit.midMobile || config.adfit.midPc);
  const end = cpAds ? coupangSlot('end') : !ads ? '' : !hasMid ? adfitSlot('mid') : cpOn(lang, eligible) ? coupangSlot('end') : '';
  const rails = (ads && (config.adfit?.railLeft || config.adfit?.railRight)) || cpAds;
  return `${head({ lang, title, desc, pagePath, ld, only, noindex, adsenseTag: !NO_ADSENSE_PAGES.has(pageKey) })}
<body data-page="${pageKey}"${rails ? ' data-rails' : ''} data-price-api="${esc(config.voteApi)}"${config.discord ? ` data-discord-url="${esc(dcInvite(lang))}"` : ''} data-tips="${esc(href('/assets/item-tips.json'))}" data-sprites="${esc(href('/assets/monsters/'))}">
${sidebar(lang, pagePath)}
${header(lang, pagePath, only)}
<main>${ads ? partnerRails(lang) : ''}${cpAds ? coupangRail() : ''}${content}${end}</main>
${cpAds ? coupangTemplates(pageKey) : ''}
${footer(lang)}
<nav class="hub-dock" aria-label="${lang === 'ko' ? '주요 메뉴' : 'Quick navigation'}">
${[['/', 'mushroom','홈','Home'],['/tools/market/','coin','시세','Prices'],['/tools/training/','sword','사냥터','Training'],['/trade/','shop','거래','Trade'],['/alerts/','star','내 알림','Alerts']].map(([url,icon,k,e])=>`<a href="${href(langPath(lang,url))}"${pagePath===url?' aria-current="page"':''}>${navIcon(icon,22)}${lang==='ko'?k:e}</a>`).join('')}
</nav>
<div data-help-npc hidden></div>
${lateScripts([
  [scriptSrc('journey-analytics.js')], [scriptSrc('analytics.js')], [scriptSrc('plus-analytics.js')], [scriptSrc('common.js')], [href(`/assets/feature-discovery.js?v=${moduleVersion}`), 1], [href(`/assets/header-search.js?v=${moduleVersion}`), 1],
  ...(ads ? [[scriptSrc('adfit.js')]] : cpAds ? [[scriptSrc('coupang.js')]] : []),
  ...scripts.map((s) => [scriptSrc(s)]),
  ...modules.map((s) => [href(`/assets/${s}?v=${moduleVersion}`), 1]),
  ...(String(XL_BY_PAGE[pageKey] || '').startsWith('live:') || pageKey === 'questGuide' || XL_BY_PAGE[pageKey] ? [[href(`/assets/xlsx-live.js?v=${moduleVersion}`), 1]] : []),
  [href(`/assets/item-tip.js?v=${moduleVersion}`), 1],
  [href(`/assets/account.js?v=${moduleVersion}`), 1],
  [href(`/assets/support.js?v=${moduleVersion}`), 1],
])}
</body>
</html>`;
}

const breadcrumbLd = (lang, name, p) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: T[lang].home, item: absUrl(langPath(lang, '/')) },
    { '@type': 'ListItem', position: 2, name, item: absUrl(langPath(lang, p)) }
  ]
});

const pageHead = (lang, icon, h1, lead) =>
  `<section class="page-head wrap"><span class="badge-game">${esc(T[lang].gameBadge)}</span><h1>${spriteSvg(icon, 36)}${h1}</h1><p class="lead">${esc(lead)}</p></section>`;

// ---------- daily market report ----------
// /tools/market/today/: rebuilt every night from data/market-report.json (scripts/fetch-market-report.mjs), so search
// engines find a fresh "today's prices" page without anyone writing it. Only measured numbers: listing counts, asking
// medians and lows from scanned shops, and how often an item was named in the latest megaphones.
const MARKET_REPORT = fs.existsSync(path.join(root, 'data/market-report.json')) ? readJson('data/market-report.json') : null;
// The weekly report's numbers, computed once from data/weekly-raw.json (scripts/fetch-weekly-report.mjs).
const WEEKLY = fs.existsSync(path.join(root, 'data/weekly-raw.json')) ? computeReport(readJson('data/weekly-raw.json'), itemsData.items) : null;
function marketTodayBody(lang) {
  const ko = lang === 'ko';
  const tr = (k, e) => (ko ? k : e);
  const R = MARKET_REPORT;
  const byId = new Map(itemsData.items.map((i) => [i.id, i]));
  const byEn = new Map(itemsData.items.map((i) => [i.en.toLowerCase(), i]));
  const name = (i) => (ko && i.ko ? i.ko : i.en);
  const nf = (n) => Number(n).toLocaleString(ko ? 'ko' : 'en-US');
  // Amounts and the date are kept out of translation (translate="no") so the zh/ja translation memory keys stay the same
  // every day.
  const mesos = (n) => `<span translate="no">${ko ? (n >= 1e8 ? `${+(n / 1e8).toFixed(2)}억` : n >= 1e4 ? `${+(n / 1e4).toFixed(n >= 1e6 ? 0 : 1)}만` : nf(n)) : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : nf(n)}</span>`;
  const market = href(langPath(lang, '/tools/market/'));
  const icon = (id) => `<img src="https://maplestory.io/api/MCW/3.1/item/${id}/icon" width="28" height="28" alt="" loading="lazy">`;
  const itemUrl = (i) => ITEM_PAGE_IDS.has(i.id) ? href(langPath(lang, itemPath(i))) : `${market}?item=${i.id}`;
  const link = (i) => `<a class="mt-item" href="${itemUrl(i)}">${icon(i.id)}<span>${esc(name(i))}</span></a>`;
  const day = (R?.updated || BUILD_DATE).slice(0, 10);
  const dayText = ko ? new Date(`${day}T12:00:00Z`).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }) : day;
  if (!R) return `${pageHead(lang, 'coin', tr('오늘의 글클메 시세', "Today's MapleStory Classic prices"), tr('시세 리포트를 준비하고 있어요.', 'The report is being prepared.'))}`;
  const listed = R.listed.map((r) => ({ ...r, i: byId.get(r.item) })).filter((r) => r.i);
  const said = Object.entries(R.said || {}).map(([k, n]) => ({ i: byEn.get(k), n })).filter((r) => r.i && !/megaphone/i.test(r.i.en)).sort((a, b) => b.n - a.n).slice(0, 12);
  const median = new Map(R.listed.map((r) => [r.item, r.median]));
  const movers = (R.movers || []).filter((r) => Math.abs(r.change) >= 3 && byId.has(r.item));
  const stats = R.stats || {};
  return `${pageHead(lang, 'coin', `${tr('오늘의 글클메 시세', "Today's MapleStory Classic prices")} <small class="mt-date" translate="no">${esc(dayText)}</small>`, tr('자유시장에서 지금 매물이 많은 아이템과 최근 고확에 자주 나온 아이템을 매일 정리해요. 모든 숫자는 플레이어 상점 스캔과 게임 확성기에서 모은 실제 기록이에요.', 'Every day: the most listed items in the Free Market and the items named most in recent megaphones. Every number comes from scanned player shops and in-game megaphones.'))}
<section class="wrap lab lab-embed" data-lab="market-pulse" data-embed="1" data-lang="${lang}" data-h1="${esc(tr('지금 시세 맥박', 'Live market pulse'))}" data-lead="${esc(tr('하루 전보다 많이 오르고 내린 아이템, 최근 24시간에 많이 팔린 아이템, 방금 판매 완료된 매물이에요. 1분마다 새로 불러오고, 매물이 10건 안 되는 아이템은 오르내림에서 빼요.', 'Biggest moves against a day ago, best sellers of the last 24 hours and the listings just marked sold. Refreshed every minute; items with under 10 open listings are left out of the movers.'))}" data-api="${esc(config.voteApi)}" data-market="${market}"><h2>${tr('지금 시세 맥박', 'Live market pulse')}</h2><div aria-busy="true" aria-label="${tr('불러오는 중…', 'Loading…')}"></div></section>
<div class="wrap market-today">
${plusTeaser(lang, 'today')}
<dl class="mt-stats">${[[tr('판매 중 매물', 'Open listings'), stats.listings], [tr('아이템 종류', 'Items'), stats.items], [tr('상점', 'Shops'), stats.shops]].filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${nf(v)}</dd></div>`).join('')}</dl>
${AD_MID}
<section class="panel mt-listed"><h2>${tr('매물이 가장 많은 아이템', 'Most listed items')}</h2>
<ol class="mt-rank">${(() => { const top = Math.max(1, ...listed.map((r) => r.open)); return listed.map((r, n) => `<li${n < 3 ? ` class="mt-top mt-top-${n + 1}"` : ''}><a href="${itemUrl(r.i)}"><b class="mt-no" translate="no">${n + 1}</b>${icon(r.i.id)}<span class="mt-name">${esc(name(r.i))}<small>${tr('중앙값', 'Median')} ${mesos(r.median)}${r.low ? ` · ${tr('최저', 'Low')} ${mesos(r.low)}` : ''}</small></span><strong class="mt-open"><span translate="no">${nf(r.open)}</span><small>${tr('매물', 'listings')}</small></strong><span class="mt-track"><i style="--w:${Math.max(4, Math.round((r.open / top) * 100))}%;--d:${n * 40}ms"></i></span></a></li>`).join(''); })()}</ol></section>
${said.length ? `<section class="panel"><h2>${tr('최근 고확에 많이 나온 아이템', 'Most named in recent megaphones')}</h2>
<ul class="mt-said">${said.map((r) => `<li>${link(r.i)}<small>${tr(`고확 ${r.n}번`, `${r.n} megaphones`)}${median.has(r.i.id) ? ` · ${tr('시세', 'market')} ${mesos(median.get(r.i.id))}` : ''}</small></li>`).join('')}</ul>
<p class="muted small">${tr('최근 고확 200개 기준이에요.', 'Based on the latest 200 megaphones.')} <a href="${href(langPath(lang, '/megaphone/'))}">${tr('실시간 확성기 보기', 'Open live megaphones')}</a></p></section>` : ''}
${movers.length ? `<section class="panel"><h2>${tr('일주일 사이 크게 움직인 아이템', 'Biggest moves this week')}</h2><ul class="mt-said">${movers.map((r) => `<li>${link(byId.get(r.item))}<small>${r.change > 0 ? '+' : ''}${r.change}% · ${mesos(r.median)}</small></li>`).join('')}</ul></section>` : ''}
<p class="mt-more"><a class="btn" href="${market}">${tr('실시간 시세에서 검색하기', 'Search live prices')}</a> <a class="btn ghost" href="${href(langPath(lang, '/tools/scan/'))}">${tr('내 상점 올리고 시세 보태기', 'Add your shop to the prices')}</a></p>
<p class="muted small">${tr(`이 페이지는 매일 자정(한국 시간) 무렵 자동으로 새로 만들어져요. 마지막 갱신: ${esc(dayText)}.`, `This page is rebuilt automatically around midnight Korea time. Last updated: <span translate="no">${esc(dayText)}</span>.`)}</p>
</div>`;
}

// ---------- home ----------

function siteCard(lang, s) {
  const t = T[lang];
  const media = s.shot
    ? `<img src="${href(`/assets/shots/${s.shot}.jpg`)}" alt="${esc(s.name)} ${lang === 'ko' ? '화면' : 'screenshot'}" width="640" height="400" loading="lazy" decoding="async">`
    : `<div class="tile" style="--tint:${esc(s.tint || '#ff8a1f')}">${spriteSvg(s.icon || 'chat', 64)}<span>${esc(host(s.url))}</span></div>`;
  const langs = s.langs.map((l) => `<span class="lang ${l}">${esc(t.langNames[l] || l)}</span>`).join('');
  const feats = s.features[lang].map((f) => `<li>${esc(f)}</li>`).join('');
  const unverified = '';
  const stat = s.stat
    ? `<p class="stat-line"><strong>${esc(s.stat[lang])}</strong></p>`
    : '';
  const search = `${s.name} ${s.nameEn || ''} ${host(s.url)} ${s.desc.ko} ${s.desc.en} ${s.features.ko.join(' ')} ${s.features.en.join(' ')}`.toLowerCase();
  return `<article class="site-card" data-url="${esc(s.url)}" data-id="${siteId(s.url)}" data-search="${esc(search)}">
<a class="media" href="${esc(s.url)}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${media}<span class="langs">${langs}</span></a>
<button class="fav" type="button" data-url="${esc(s.url)}" aria-pressed="false" aria-label="${esc(t.favAdd)}: ${esc(s.name)}" title="${esc(t.favAdd)}">☆</button>
<div class="body">
<h4><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(lang === 'ko' ? s.name : s.nameEn || s.name)}</a></h4>
<span class="host">${esc(host(s.url))}</span>
<p>${esc(s.desc[lang])}</p>
<ul class="feats">${feats}</ul>
${stat}${unverified}
<div class="card-foot"><a class="visit" data-track-site="${siteId(s.url)}" href="${esc(s.url)}" target="_blank" rel="noopener">${t.visit} ↗</a><button class="vote" type="button" data-site="${siteId(s.url)}" aria-pressed="false" hidden>👍 <span>${t.recommend}</span> <b></b></button></div>
</div>
</article>`;
}

// Live Free Market section above "What are you looking for?": a realtime-search style top 10 with average price, day-over-day
// change and a 7-day trend, next to the newest scanned listings. With no data yet it invites the first scan.
const LIVE = {
  ko: {
    title: '실시간 자유시장',
    sub: '유저들이 스캔한 상점과 제보한 시세로 집계해요 · 1분마다 갱신',
    top: '인기 아이템 TOP 10',
    topNote: '최근 24시간 매물·판매 기준',
    recent: '방금 올라온 매물',
    avg: '평균가', soldMedian: '판매 완료 중앙값', askMedian: '판매 중 중앙값',
    trend: '7일 추이',
    change: '전일 대비',
    sold: '팔림',
    isNew: 'NEW',
    more: '실시간 시세 전체 보기',
    updated: '{t} 갱신',
    fresh: '방금 새 매물 {n}건',
    refresh: '새로고침', checked: '{t} 갱신됨', noneNew: '새 매물 없음', gotNew: '새 매물 {n}건',
    sparkLabel: '{name} 7일 추이: {from}에서 {to}',
    sparkHours: '{name} 24시간 추이: {from}에서 {to}',
    noTrend: '추이 데이터 부족',
    preview: '미리보기 · 실제 시세가 아닌 예시 데이터예요',
    scan: '내 화면으로 상점 스캔',
    empty: '아직 올라온 매물이 없어요. PC 크롬에서 메이플 창을 공유하고 상점을 열면 여기에 바로 나와요.',
    mine: '이어서 보기', mineWish: '관심 아이템', mineRecent: '최근 본 아이템', mineNote: '이 브라우저에 저장된 목록이에요 · 가격은 최근 24시간 스캔·제보 기준(거래가 적으면 최대 14일)', mineAll: '시세에서 전체 보기'
  },
  en: {
    title: 'Live Free Market',
    sub: 'From shops players scanned and prices they reported · refreshed every minute',
    top: 'Top 10 items',
    topNote: 'by listings and sales in the last 24 hours',
    recent: 'Just listed',
    avg: 'Avg', soldMedian: 'Sold median', askMedian: 'Asking median',
    trend: '7-day trend',
    change: 'vs yesterday',
    sold: 'Sold',
    isNew: 'NEW',
    more: 'Open the live market',
    updated: 'updated {t}',
    fresh: '{n} new just now',
    refresh: 'Refresh', checked: 'checked {t}', noneNew: 'Nothing new yet', gotNew: '{n} new',
    sparkLabel: '{name} 7-day trend: {from} to {to}',
    sparkHours: '{name} 24-hour trend: {from} to {to}',
    noTrend: 'not enough data for a trend',
    preview: 'Preview · sample data, not real prices',
    scan: 'Scan shops from my screen',
    empty: 'No listings yet. Share your MapleStory window in Chrome on a computer and open shops; they show up here right away.',
    mine: 'Pick up where you left off', mineWish: 'Wishlist', mineRecent: 'Recently viewed', mineNote: 'Saved in this browser · prices from scans and reports in the last 24 hours (up to 14 days for rarely traded items)', mineAll: 'Open in the market'
  }
};

function collectionStatus(lang) {
  return `<div class="collection-status" data-collection-status data-api="${esc(config.voteApi)}" data-state="waiting" role="status" aria-live="polite"><strong>${lang === 'ko' ? '수집 상태 확인 중' : 'Checking collection status'}</strong><span>${lang === 'ko' ? '최근 수집 완료 시각을 확인하고 있어요.' : 'Checking the last completed collection.'}</span></div>`;
}

function liveMarket(lang) {
  const t = LIVE[lang];
  return `<section class="wrap market" id="live-market" aria-labelledby="live-title"
 data-api="${esc(config.voteApi)}" data-items="${esc(href(`/assets/items.json?v=${BUILD_DATE}-c`))}" data-price="${esc(href(langPath(lang, '/tools/market/')))}"
 data-text="${esc(JSON.stringify(t))}">
<header class="market-head"><span class="live-dot" aria-hidden="true"></span><h2 id="live-title">${t.title}</h2><dl class="hero-stats"><div data-market-stat="listings"><dt>${lang === 'ko' ? '24시간 매물' : 'Listings, 24h'}</dt><dd>–</dd></div><div data-market-stat="shops"><dt>${lang === 'ko' ? '24시간 확인한 상점' : 'Shops checked, 24h'}</dt><dd>–</dd></div>${lang === 'ko'
  ? `<div><dt>몬스터</dt><dd>${MONSTERS.monsters.filter((m) => m.status !== 'unplaced').length}</dd></div><div><dt>퀘스트</dt><dd>${QUESTS.length}</dd></div>`
  : `<div><dt>Monsters</dt><dd>${MONSTERS.monsters.filter((m) => m.status !== 'unplaced').length}</dd></div><div><dt>Quests</dt><dd>${QUESTS.length}</dd></div><div><dt>Maps</dt><dd>${MAPS.filter((l) => l.availability === 'open').length}</dd></div>`}</dl><small id="live-updated"></small><small class="live-fresh" id="live-fresh" role="status" hidden></small><a class="btn small-btn market-scan" href="${href(langPath(lang, '/tools/scan/'))}">${navIcon('shop',20)} ${lang==='ko'?'내 상점 올리기':'List my shop'}</a><strong class="market-preview" id="market-preview" hidden>${t.preview}</strong></header>
${collectionStatus(lang)}
<section class="panel mega-trends" data-mega-trends="compact" data-items="${esc(href(`/assets/items.json?v=${BUILD_DATE}-c`))}" data-market="${esc(href(langPath(lang, '/tools/market/')))}" data-megaphone="${esc(href(langPath(lang, '/megaphone/')))}" hidden aria-label="${lang === 'ko' ? '지금 뜨는 아이템' : 'Trending in megaphones'}"></section>
<div id="live-mine" class="live-mine" hidden aria-label="${esc(t.mine)}"></div>
<div class="market-grid">
<div class="market-panel market-top" id="market-top">
<h3>${t.top} <small>${t.topNote}</small></h3>
<ol class="rank-list" id="rank-list"></ol>
</div>
<div class="market-panel market-recent">
<h3 class="recent-head"><span class="live-badge"><i aria-hidden="true"></i>LIVE</span>${t.recent}<span class="recent-tools"><small class="recent-ago" id="recent-ago" aria-live="polite"></small></span></h3>
<div class="live-next" id="live-next" aria-hidden="true"></div>
<ol class="recent-list" id="live-rows"><li class="market-empty">${t.empty}</li></ol>
<a class="market-more" href="${href(langPath(lang, '/tools/market/'))}?view=listings">${t.more}</a>
</div>
</div>
<div class="spark-tip" id="spark-tip" role="tooltip" hidden></div>
</section>`;
}

// Home: the game's own notices (maintenance, updates, events, Cash Shop) from the snapshot fetched before the build
// (scripts/fetch-official-news.mjs); assets/official-news.js redraws it from the live list. English pages are built with
// UTC times and the page switches them to the viewer's own.
const OFFICIAL_NEWS = fs.existsSync(path.join(root, 'data/official-news.json')) ? readJson('data/official-news.json') : null;
function gameNews(lang) {
  const ko = lang === 'ko';
  const inner = newsInner(OFFICIAL_NEWS, { ko, tr: (k, e) => (ko ? k : e), tz: 'UTC', site: (p) => href(langPath(lang, p)) });
  return `<section class="wrap game-news" id="game-news" data-game-news data-api="${esc(config.voteApi)}" data-base="${esc(href(langPath(lang, '/')).replace(/\/$/, ''))}"${inner ? '' : ' hidden'}>${inner}</section>`;
}

// Official art for the Forgotten Hollow guide (assets/fh/), by file name.
const FH_ART = new Set(fs.readdirSync(path.join(root, 'assets', 'fh')));
// Site updates (data/updates.json, newest first): the three newest as NEW chips in the hero, the rest in a short
// "what's new" list further down. Every new feature or visible improvement gets an entry.
const UPDATES = readJson('data/updates.json').updates;
const updDate = (lang, d) => (lang === 'ko' ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : d.slice(5).replace('-', '/'));
// Forgotten Hollow promo strip (home, quests) until the end of November: the update's guide at /forgotten-hollow/.
// The training page keeps it for good (`always`): a visitor asked on 12-02 where the Hollow went once the strip ended.
const FH_PROMO_UNTIL = '2026-11-30';
function fhPromo(lang, always = false) {
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  if (today > FH_PROMO_UNTIL && !always) return '';
  const ko = lang === 'ko';
  const days = Math.round((new Date('2026-11-18T00:00:00+09:00') - new Date(`${today}T00:00:00+09:00`)) / 86400000);
  const when = today > FH_PROMO_UNTIL ? (ko ? '39~62레벨 새 사냥터' : 'New maps for levels 39–62') : days > 0 ? (ko ? `11월 18일 오픈, ${days}일 남음` : `Opens November 18, ${days} day${days === 1 ? '' : 's'} to go`) : days === 0 ? (ko ? '오늘 오픈' : 'Opens today') : (ko ? '지금 열렸어요' : 'Now open');
  return `<a class="fh-promo" href="${href(langPath(lang, '/forgotten-hollow/'))}"><img src="${href('/assets/monsters/700003.gif')}" alt="" width="44" height="40" loading="lazy"><span><b>${ko ? '포가튼 할로우 공략' : 'Forgotten Hollow guide'}</b><small>${when}. ${ko ? '가는 법, 레벨별 사냥터, 퀘스트, 보스까지 한 페이지에.' : 'Getting in, maps by level, quests and the boss on one page.'}</small></span></a>`;
}

// December update strip (home, quests) until the end of December: /hearth-and-hollow/. Same look as the Hollow strip.
const HH_PROMO_UNTIL = '2026-12-31';
function hhPromo(lang) {
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  if (today > HH_PROMO_UNTIL) return '';
  const ko = lang === 'ko';
  const days = Math.round((new Date(`${HH_OPEN}T00:00:00+09:00`) - new Date(`${today}T00:00:00+09:00`)) / 86400000);
  const when = days > 0 ? (ko ? `12월 10일 새벽 업데이트, ${days}일 남음` : `Arrives December 9, ${days} day${days === 1 ? '' : 's'} to go`) : days === 0 ? (ko ? '오늘 새벽 업데이트' : 'Arrives today') : (ko ? '업데이트됐어요' : 'Now live');
  const parts = [['#guild', 'npc-113.png', ko ? '길드' : 'Guilds', ko ? '25레벨부터' : 'Lv 25+'], ['#king-clang', 'kingclang.gif', ko ? '킹 클랑' : 'King Clang', ko ? '새 필드 보스' : 'Field boss'], ['#party-quest', 'npc-800017.png', ko ? '파티 퀘스트' : 'Party quest', ko ? '41레벨부터' : 'Lv 41+'], ['#christmas', 'rudolph.gif', ko ? '크리스마스' : 'Christmas', ko ? '이벤트 7개' : '7 events']];
  const page = href(langPath(lang, '/hearth-and-hollow/'));
  return `<section class="hh-promo" aria-label="${ko ? '12월 업데이트' : 'December update'}"><a class="hh-promo-head" href="${page}"><span class="hh-promo-when">${when}</span><b>${ko ? '12월 업데이트 정리' : 'December update guide'}</b><small>${ko ? '길드 만드는 법부터 크리스마스 보상까지 한 페이지에' : 'From making a guild to the Christmas rewards, on one page'}</small></a><ul>${parts.map(([h, f, t, sub]) => `<li><a href="${page}${h}"><img src="${href(`/assets/hh/${f}`)}" alt="" loading="lazy"><span><b>${t}</b><small>${sub}</small></span></a></li>`).join('')}</ul></section>`;
}

function heroNew(lang) {
  // One quiet line (owner 2026-12-08: "NEW 쪽 더 심플하게"): the newest update and a link to the rest.
  const ko = lang === 'ko';
  const u = UPDATES.find((x) => x.path !== '/');
  if (!u) return '';
  return `<p class="hero-new"><span class="hero-new-tag">NEW</span><a class="hero-new-link" href="${href(langPath(lang, u.path))}">${esc((ko ? u.ko : u.en).split(' — ')[0])}</a><a class="hero-new-all" href="${href(langPath(lang, '/updates/'))}">${ko ? '전체 보기' : 'All updates'} →</a></p>`;
}
// Home: every update, newest first, eight to a page (assets/updates-pager.js turns the pages; without scripts the whole list
// shows). Each opens its entry on the patch notes page (/updates/). Anything from the last three days (KST, rebuilt
// nightly) carries NEW.
const updSince = () => new Date(Date.now() + 9 * 3600000 - 2 * 86400000).toISOString().slice(0, 10);
const UPD_PER_PAGE = 8;
function updatesSection(lang) {
  const ko = lang === 'ko';
  const since = updSince();
  const pages = Math.ceil(UPDATES.length / UPD_PER_PAGE);
  const pager = pages > 1 ? `<nav class="upd-pager" aria-label="${ko ? '업데이트 소식 페이지' : 'Update pages'}" hidden><button type="button" class="upd-prev" data-upd-step="-1">${ko ? '이전' : 'Newer'}</button><span class="upd-pages">${Array.from({ length: pages }, (_, i) => `<button type="button" data-upd-page="${i + 1}"${i === 0 ? ' aria-current="page"' : ''}>${i + 1}</button>`).join('')}</span><button type="button" class="upd-next" data-upd-step="1">${ko ? '다음' : 'Older'}</button></nav>` : '';
  return `<div class="wrap home-plus-slot">${plusTeaser(lang, 'home')}</div><section class="wrap home-updates" id="updates"><div class="home-updates-head"><h2>${ko ? '업데이트 소식' : "What's new"}</h2><a class="home-updates-all" href="${href(langPath(lang, '/updates/'))}">${ko ? '패치노트 전체 보기' : 'All patch notes'}</a></div>
<ol class="upd-list" data-per-page="${UPD_PER_PAGE}">${UPDATES.map((u, i) => `<li data-upd-page="${Math.floor(i / UPD_PER_PAGE) + 1}"${u.highlight ? ' class="is-hl"' : ''}><time datetime="${u.date}" translate="no">${updDate(lang, u.date)}</time>${u.date >= since ? '<span class="upd-new" translate="no">NEW</span>' : ''}${u.highlight ? `<span class="upd-hl">${ko ? '중요' : 'Key update'}</span>` : ''}<a href="${href(langPath(lang, `/updates/#${u.id}`))}" title="${esc(ko ? u.ko : u.en)}">${esc(ko ? u.ko : u.en)}</a><span class="upd-ver" translate="no">v${u.version}</span></li>`).join('')}</ol>${pager}</section>`;
}

// /updates/: every player-facing update by day, each with what it does and a link to it.
function patchNotesBody(lang) {
  const ko = lang === 'ko';
  const since = updSince();
  const days = [...new Set(UPDATES.map((u) => u.date))];
  const dayLabel = (d) => (ko ? `${Number(d.slice(0, 4))}년 ${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }));
  const title = (u) => (ko ? u.ko : u.en).split(/ — |: /)[0];
  const LV = { major: ko ? '메이저' : 'Major', minor: ko ? '마이너' : 'Minor', patch: ko ? '패치' : 'Patch' };
  const ver = (u) => `<span class="pn-ver pn-${u.level}" translate="no">v${u.version}</span><span class="pn-lv pn-lv-${u.level}">${LV[u.level]}</span>`;
  return `${pageHead(lang, 'scroll', ko ? '패치노트' : 'Patch notes', ko ? `GMS Hub에 새로 생긴 기능과 콘텐츠를 날짜별로 정리했어요. 지금까지 ${UPDATES.length}개.` : `Every new GMS Hub feature and guide, day by day. ${UPDATES.length} so far.`)}
<div class="wrap pn-page"><div class="pn-legend"><p><b>${ko ? '현재 버전' : 'Current version'}</b> <span class="pn-ver pn-${UPDATES[0].level}" translate="no">v${UPDATES[0].version}</span></p>
<ul><li><span class="pn-lv pn-lv-major">${LV.major}</span>${ko ? '사이트의 새 큰 축 (시세, 도감, 확성기처럼)' : 'A new pillar of the site, like the market, the databases or megaphones'}</li><li><span class="pn-lv pn-lv-minor">${LV.minor}</span>${ko ? '새 기능이나 새 공략' : 'A new feature or guide'}</li><li><span class="pn-lv pn-lv-patch">${LV.patch}</span>${ko ? '있던 기능을 더 좋게' : 'An improvement to an existing feature'}</li></ul></div>${days.map((d) => `<section class="pn-day"><h2><time datetime="${d}">${dayLabel(d)}</time>${d >= since ? ' <span class="upd-new" translate="no">NEW</span>' : ''}</h2>
<ul class="pn-list">${UPDATES.filter((u) => u.date === d).map((u) => `<li class="pn-item pn-item-${u.level}${u.highlight ? ' is-hl' : ''}" id="${u.id}"><h3>${ver(u)}${u.highlight ? `<span class="upd-hl">${ko ? '중요' : 'Key update'}</span>` : ''}<span>${esc(title(u))}</span></h3><p>${esc(ko ? u.desc.ko : u.desc.en)}</p><a class="pn-go" href="${href(langPath(lang, u.path))}">${ko ? '바로 가기' : 'Open it'}</a></li>`).join('')}</ul></section>`).join('\n')}</div>`;
}

// /sites/: the site directory exactly as it was on the home page (purpose buttons, sidebar, favorites, votes), kept out
// of search (noindex, not in the sitemap). assets/directory.js runs it.
function directoryBody(lang) {
  const t = T[lang];
  const cats = sites.categories;
  const purposes = cats.map((c) => `<button class="purpose" type="button" data-filter="${c.id}" aria-pressed="false">${spriteSvg(c.icon, 36)}<span>${esc(t.purposes[c.id])}</span><small>${esc(c.name[lang])} · ${c.sites.length}${t.sitesUnit}</small></button>`).join('');
  const toc = cats.map((c) => `<a href="#${c.id}">${spriteSvg(c.icon, 20)}<span>${esc(c.name[lang])}</span><b>${c.sites.length}</b></a>`).join('');
  const sections = cats.map((c) => `<section class="cat" id="${c.id}" data-cat data-name="${esc(c.name[lang])}">
<header class="cat-head">${spriteSvg(c.icon, 40)}<div><h3>${esc(c.name[lang])} <span>${c.sites.length}</span></h3><p>${esc(c.desc[lang])}</p></div></header>
<div class="cards">${c.sites.map((st) => siteCard(lang, st)).join('')}</div>
</section>`).join('');
  return `<section class="page-head wrap"><h1>${lang === 'ko' ? '다른 사이트 모음' : 'Other Classic World sites'}</h1><p class="lead">${lang === 'ko' ? `글클메 공식 채널, 커뮤니티, DB·위키, 시세 사이트 ${SITE_COUNT}곳을 용도별로 모았어요.` : `${SITE_COUNT} Classic World sites, grouped by purpose: official channels, communities, databases and price sites.`}</p></section>
<section class="wrap purposes-wrap">
<h2>${t.purposeHeading}</h2>
<div class="purposes">${purposes}</div>
</section>
<div class="wrap directory">
<aside class="toc"><nav><h2>${t.toc}</h2><a href="#favorites" id="fav-toc" hidden>${spriteSvg('star', 20)}<span>${t.favHeading}</span><b id="fav-count">0</b></a>${toc}</nav></aside>
<div class="dir-main" data-vote-api="${esc(config.voteApi)}" data-fav-add="${esc(t.favAdd)}" data-fav-remove="${esc(t.favRemove)}" data-filtering="${esc(t.filtering)}">
<p class="filter-bar" id="filter-bar" hidden><span id="filter-label"></span> <button type="button" class="btn ghost small-btn" id="filter-clear">${t.showAll}</button></p>
<section class="cat favorites" id="favorites" hidden>
<header class="cat-head">${spriteSvg('star', 40)}<div><h3>${t.favHeading} <span id="fav-count-2">0</span></h3><p>${esc(t.favDesc)}</p></div></header>
<div class="cards" id="fav-cards"></div>
</section>
${sections}
</div>
</div>`;
}

// "지금 열린 상점" booths (assets/market-shops.js) outside the market page (owner 2026-12-13: show the scanned shops on
// home and where sellers are, so more people scan theirs). withCta puts a "내 상점 올리기" booth first.
function openShopsBox(lang, place, withCta = true, item = 0) {
  const ko = lang === 'ko';
  return `<section class="mk-shops mk-shops-wide" id="${item ? 'mk-shops-item' : 'mk-shops'}" hidden data-place="${place}"${item ? ` data-item="${item}"` : ''}${place === 'home' ? ` data-top="${href(langPath(lang, '/contributors/'))}"` : ''} data-api="${esc(config.voteApi)}" data-trade="${href(langPath(lang, '/trade/'))}" data-items="${esc(href(`/assets/items.json?v=${BUILD_DATE}-c`))}" data-market="${esc(href(langPath(lang, '/tools/market/')))}"${withCta ? ` data-scan="${esc(href(langPath(lang, '/tools/scan/')))}"` : ''} aria-label="${ko ? '스캔 상점' : 'Scanned shops'}"></section>`;
}

function marketStories(lang) {
  const ko = lang === 'ko';
  const picks = [
    ['work-gloves-buy-or-scroll', '장갑을 직접 만들기 전에', 'Before scrolling gloves', '노작은 싸게 샀는데 주문서에서 돈이 나가요. 첫 장이 실패했을 때 멈출 자리까지 짚었어요.', 'The clean gloves look cheap, then the scroll bill grows. Know where to stop after the first failure.'],
    ['throwing-star-budget', '토비 한 통을 사고 남은 돈', 'After buying one set of Tobi', '새 표창을 다 써도 사냥은 이어져요. 아대와 장갑 살 돈을 남기면서 표창을 채우세요.', 'Hunting continues when the new stars run out. Fill your supply while keeping claw and glove money aside.'],
    ['potion-mp-cost', '사냥했는데 포션값만 나간다면', 'When restocking eats your earnings', 'MP통이 커졌다면 포션 단축키도 바꿀 때예요. 어떤 포션을 언제 눌러야 덜 쓰는지 풀었어요.', 'A bigger MP pool changes which potion pays off. Choose what to use and when to use it.'],
    ['glove-scroll-selling-price', '옆 상점 가격인데 왜 안 팔릴까요', 'Why matching the next shop falls short', '같은 금액을 깎아도 내 앞의 매물이 줄어드는 폭은 달라요. 덜 깎고 팔 자리를 찾으세요.', 'The same price cut can move you past very different amounts of stock. Find a place to sell without giving up more than needed.']
  ];
  const cards = picks.filter(([slug]) => publishedGuides.some(g => g.slug === slug && g.lang === lang)).map(([slug, kt, et, kd, ed]) => `<a class="tool-card" href="${href(langPath(lang, `/guides/${slug}/`))}" data-discover="home_market_story" data-discover-place="home-stories"><strong>${esc(ko ? kt : et)}</strong><p>${esc(ko ? kd : ed)}</p><span>${ko ? '이야기 읽기 →' : 'Read the story →'}</span></a>`).join('');
  return `<section class="wrap home-market-stories" aria-labelledby="market-stories-title"><h2 id="market-stories-title">${ko ? '메소 쓰기 전에 읽어보세요' : 'Before you spend your mesos'}</h2><p>${ko ? '우리 자유시장 기록에서 찾은 장갑·표창·포션·판매 이야기예요. 살 때 아낄 돈과 팔 때 놓치기 쉬운 차이를 짚었어요.' : 'Stories drawn from our Free Market records: what costs you when buying gloves, stars and potions, and what holds up a sale.'}</p><div class="tool-cards">${cards}</div></section>`;
}

function homeBody(lang) {
  const t = T[lang];
  const cats = sites.categories;
  const purposes = cats
    .map(
      (c) =>
        `<button class="purpose" type="button" data-filter="${c.id}" aria-pressed="false">${spriteSvg(c.icon, 36)}<span>${esc(t.purposes[c.id])}</span><small>${esc(c.name[lang])} · ${c.sites.length}${t.sitesUnit}</small></button>`
    )
    .join('');
  const toc = cats
    .map((c) => `<a href="#${c.id}">${spriteSvg(c.icon, 20)}<span>${esc(c.name[lang])}</span><b>${c.sites.length}</b></a>`)
    .join('');
  const sections = cats
    .map(
      (c) => `<section class="cat" id="${c.id}" data-cat data-name="${esc(c.name[lang])}">
<header class="cat-head">${spriteSvg(c.icon, 40)}<div><h3>${esc(c.name[lang])} <span>${c.sites.length}</span></h3><p>${esc(c.desc[lang])}</p></div></header>
<div class="cards">${c.sites.map((s) => siteCard(lang, s)).join('')}</div>
</section>`
    )
    .join('');
  const faq = sites.faq
    .map(
      (f) =>
        `<details><summary>${esc(f.q[lang])}</summary><p>${esc(f.a[lang])}</p></details>`
    )
    .join('');
  const tool = (p, icon, title, desc) =>
    `<a class="tool-card" href="${href(langPath(lang, p))}">${spriteSvg(icon, 44)}<strong>${title}</strong><p>${esc(desc)}</p><span>${t.open}</span></a>`;
  const marketBlock = liveMarket(lang);
  const toolsBlock = `<section class="wrap home-tools">
<h2>${t.toolsHeading}</h2>
<div class="tool-cards">
${tool('/guild/', 'crown', lang === 'ko' ? '길드 모집·관리' : 'Guilds', lang === 'ko' ? '길드원을 모으고 가입 신청·직급·공지·일정을 한 곳에서 관리해요. 길드 이름으로 검색해 보세요.' : 'Recruit members and run applications, ranks, notices and events in one place. Find a guild by name.')}
${tool('/party/', 'slime', lang === 'ko' ? '파티 찾기' : 'Find a party', lang === 'ko' ? '파퀘·사냥·보스, 함께할 사람을 모으고 디스코드로 소식을 받으세요.' : 'Recruit for PQs, training and bosses. Get requests and replies on Discord.')}
${(lang === 'ko' ? [
tool('/monsters/', 'slime', lang === 'ko' ? '몬스터 도감' : 'Monster database', lang === 'ko' ? '몬스터 78종의 능력치, 드랍 아이템, 출현 위치를 검색하세요.' : 'Explore stats, reported drops and map locations for 78 monsters.'),
tool('/equipment/', 'hammer', lang === 'ko' ? '장비 찾기' : 'Equipment finder', lang === 'ko' ? `직업과 레벨로 지금 얻을 수 있는 장비 ${EQUIPMENT.length}개를 찾고, 떨어뜨리는 몬스터를 봐요.` : `${EQUIPMENT.length} pieces of gear by class and level, with the monsters that drop them and quests that give them.`),
tool('/megaphone/', 'megaphone', lang === 'ko' ? '실시간 확성기' : 'Live megaphones', lang === 'ko' ? '게임 확성기를 실시간으로 모아 보고, 시세와 비교하고, 귓말을 바로 복사해요.' : 'Game megaphones live, compared with market prices, with a one-tap whisper command.'),
tool('/rank/', 'crown', lang === 'ko' ? '캐릭터 랭킹' : 'Character rankings', lang === 'ko' ? '레벨 순위 상위 1,000명과 직업 분포, 내 캐릭터 순위를 찾고 맞는 사냥터로 바로 가요.' : 'Top 1,000 by level, the class breakdown, and your own rank with training spots for your level.'),
tool('/population/', 'mushroom', lang === 'ko' ? '글클메 인구·동접' : 'Player count', lang === 'ko' ? '하루에 확성기를 외치는 사람, 전체 캐릭터 수, 붐비는 시간을 매시간 새 숫자로 봐요.' : 'Players sending megaphones each day, characters on both worlds and the busiest hours, updated hourly.'),
tool('/quests/glove-attack/', 'scroll', lang === 'ko' ? '장공 퀘스트 공략' : 'Gloves attack scroll quests', lang === 'ko' ? '사우나 가운 → 로웬 저주받은 인형 → 제인의 도전. 동선·재료·시세까지 단계별로.' : 'Sauna Robe → Rowen\'s Cursed Dolls → Jane\'s challenges, step by step with routes, items and prices.'),
tool('/quests/best-exp/', 'star', lang === 'ko' ? '경험치 퀘스트' : 'Best EXP quests', lang === 'ko' ? '레벨 구간마다 보상 경험치가 큰 퀘스트 10개씩.' : 'The ten biggest EXP quest rewards for each level band.'),
tool('/tools/training/', 'sword', t.navTraining, t.trCardDesc),
tool('/tools/scroll/', 'scroll', t.navScroll, t.scCardDesc),
tool('/tools/drop-rate/', 'bag', t.navDrop, t.dropCardDesc),
tool('/tools/market/', 'coin', t.navMarket, MK[lang].lead),
tool('/tools/damage/', 'hammer', DMG[lang].h1, DMG[lang].cardDesc),
tool('/tools/exp/', 'clock', EXP[lang].h1, EXP[lang].cardDesc),
tool('/tools/scan/', 'megaphone', SCAN[lang].h1, SCAN[lang].cardDesc),
tool('/quests/', 'scroll', lang === 'ko' ? '퀘스트' : 'Quests', lang === 'ko' ? `퀘스트 ${QUESTS.length}개의 시작 레벨, 모아 올 아이템과 드랍 몬스터, 보상을 봐요.` : `${QUESTS.length} quests: start level, items to bring and who drops them, rewards.`),
tool('/bosses/', 'crown', lang === 'ko' ? '보스 몬스터' : 'Bosses', lang === 'ko' ? '마노부터 주니어 발록까지 보스의 출현 맵, 필요 명중, 드랍을 한 표로 봐요.' : 'Mano to Jr. Balrog: spawn maps, accuracy needed and equipment drops in one table.'),
tool('/maps/', 'tree', lang === 'ko' ? '맵 도감' : 'Maps', lang === 'ko' ? `맵 ${MAPS.filter((l) => l.availability === 'open').length}곳의 몬스터, 출현 수, 드랍을 지역별로 봐요.` : `${MAPS.filter((l) => l.availability === 'open').length} maps: which monsters spawn there, how many, and what they drop.`)
] : [
tool('/monsters/', 'slime', lang === 'ko' ? '몬스터 도감' : 'Monster database', lang === 'ko' ? '몬스터 78종의 능력치, 드랍 아이템, 출현 위치를 검색하세요.' : 'Explore stats, reported drops and map locations for 78 monsters.'),
tool('/equipment/', 'hammer', lang === 'ko' ? '장비 찾기' : 'Equipment finder', lang === 'ko' ? `직업과 레벨로 지금 얻을 수 있는 장비 ${EQUIPMENT.length}개를 찾고, 떨어뜨리는 몬스터를 봐요.` : `${EQUIPMENT.length} pieces of gear by class and level, with the monsters that drop them and quests that give them.`),
tool('/megaphone/', 'megaphone', lang === 'ko' ? '실시간 확성기' : 'Live megaphones', lang === 'ko' ? '게임 확성기를 실시간으로 모아 보고, 시세와 비교하고, 귓말을 바로 복사해요.' : 'Game megaphones live, compared with market prices, with a one-tap whisper command.'),
tool('/rank/', 'crown', lang === 'ko' ? '캐릭터 랭킹' : 'Character rankings', lang === 'ko' ? '레벨 순위 상위 1,000명과 직업 분포, 내 캐릭터 순위를 찾고 맞는 사냥터로 바로 가요.' : 'Top 1,000 by level, the class breakdown, and your own rank with training spots for your level.'),
tool('/population/', 'mushroom', lang === 'ko' ? '글클메 인구·동접' : 'Player count', lang === 'ko' ? '하루에 확성기를 외치는 사람, 전체 캐릭터 수, 붐비는 시간을 매시간 새 숫자로 봐요.' : 'Players sending megaphones each day, characters on both worlds and the busiest hours, updated hourly.'),
tool('/quests/glove-attack/', 'scroll', lang === 'ko' ? '장공 퀘스트 공략' : 'Gloves attack scroll quests', lang === 'ko' ? '사우나 가운 → 로웬 저주받은 인형 → 제인의 도전. 동선·재료·시세까지 단계별로.' : 'Sauna Robe → Rowen\'s Cursed Dolls → Jane\'s challenges, step by step with routes, items and prices.'),
tool('/quests/best-exp/', 'star', lang === 'ko' ? '경험치 퀘스트' : 'Best EXP quests', lang === 'ko' ? '레벨 구간마다 보상 경험치가 큰 퀘스트 10개씩.' : 'The ten biggest EXP quest rewards for each level band.'),
tool('/tools/training/', 'sword', t.navTraining, t.trCardDesc),
tool('/tools/market/', 'coin', t.navMarket, MK[lang].lead),
tool('/quests/', 'scroll', lang === 'ko' ? '퀘스트' : 'Quests', lang === 'ko' ? `퀘스트 ${QUESTS.length}개의 시작 레벨, 모아 올 아이템과 드랍 몬스터, 보상을 봐요.` : `${QUESTS.length} quests: start level, items to bring and who drops them, rewards.`),
tool('/bosses/', 'crown', lang === 'ko' ? '보스 몬스터' : 'Bosses', lang === 'ko' ? '마노부터 주니어 발록까지 보스의 출현 맵, 필요 명중, 드랍을 한 표로 봐요.' : 'Mano to Jr. Balrog: spawn maps, accuracy needed and equipment drops in one table.'),
tool('/maps/', 'tree', lang === 'ko' ? '맵 도감' : 'Maps', lang === 'ko' ? `맵 ${MAPS.filter((l) => l.availability === 'open').length}곳의 몬스터, 출현 수, 드랍을 지역별로 봐요.` : `${MAPS.filter((l) => l.availability === 'open').length} maps: which monsters spawn there, how many, and what they drop.`),
tool('/tools/drop-rate/', 'bag', t.navDrop, t.dropCardDesc),
tool('/tools/damage/', 'hammer', DMG[lang].h1, DMG[lang].cardDesc),
tool('/tools/exp/', 'clock', EXP[lang].h1, EXP[lang].cardDesc),
tool('/tools/scroll/', 'scroll', t.navScroll, t.scCardDesc),
tool('/tools/scan/', 'megaphone', SCAN[lang].h1, SCAN[lang].cardDesc)
]).join('\n')}
</div>
</section>
`;
  // The site directory and its home link were removed on 2026-12-11 (owner).
  const directoryBlock = '';
  const guidesBlock = guides.some((g) => g.lang === lang)
  ? `<section class="wrap">
<h2>${t.navGuides}</h2>
<div class="tool-cards">${publishedGuides
      .filter((g) => g.lang === lang)
      .map((g) => tool(guidePath(g), 'book', esc(g.h1), g.desc))
      .join('')}</div>
</section>
`
  : '';
  // Every language uses the Korean home's order (live market first), as the owner asked on 2026-11-14.
  const body = [marketBlock, toolsBlock, guidesBlock, directoryBlock];
  // Home v2 (owner 2026-12-11): search is the main thing on home, the scenery stays. Clarity: 60% of phone visitors never
  // scroll and 75% of PC visitors stop right under the hero, so search, shortcuts and the live market sit at the top.
  const ko = lang === 'ko';
  const quick = [['/tools/market/', 'coin', ko ? '실시간 시세' : 'Live prices'], ['/tools/training/', 'sword', ko ? '사냥터 추천' : 'Training spots'],
    ['/megaphone/', 'megaphone', ko ? '확성기' : 'Megaphones'], ['/trade/', 'shop', ko ? '팝니다·삽니다' : 'Buy & sell'],
    ['/quests/', 'scroll', ko ? '퀘스트 공략' : 'Quests'], ['/tools/damage/', 'hammer', ko ? '몇 방 컷' : 'Hits to kill']]
    .map(([p, ic, l]) => `<a href="${href(langPath(lang, p))}" data-home-quick="${p}">${navIcon(ic, 28)}<span>${l}</span></a>`).join('');
  return `<section class="hero hero-search">
${heroScene({village:true})}
<div class="wrap hero-inner">
<div class="hero-card">
<div class="hub-kicker"><i></i> MAPLESTORY CLASSIC WORLD</div>
<h1>${t.heroTitle}</h1>
<p class="hero-sub">${esc(t.heroSub)}</p>
<div class="home-search-shell">
<form class="search-box" id="home-search" role="search">
<svg class="hub-lens" aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="m16 16 5 5"/></svg><input id="site-search" type="search" autocomplete="off" maxlength="120" placeholder="${esc(t.searchPlaceholder)}" aria-label="${esc(t.searchPlaceholder)}" aria-controls="search-results" aria-describedby="search-help">
<button type="button" id="search-clear" aria-label="${lang === 'ko' ? '검색어 지우기' : 'Clear search'}" hidden>×</button>
<button type="submit" class="search-submit" aria-controls="search-results" aria-expanded="false">${lang === 'ko' ? '검색' : 'Search'}</button>
</form>
<section class="unified-search" id="search-results" aria-label="${lang === 'ko' ? '통합 검색 결과' : 'Search results'}" data-items="${esc(href(`/assets/items.json?v=${BUILD_DATE}-c`))}" data-mobs="${esc(href('/assets/mobs.json'))}" data-monsters="${esc(href(langPath(lang, '/monsters/')))}" data-market="${esc(href(langPath(lang, '/tools/market/')))}" hidden>
<div class="search-summary"><h2>${lang === 'ko' ? '검색 결과' : 'Search results'}</h2><span id="search-status" role="status" aria-live="polite" aria-atomic="true"></span></div>
<div class="search-filters" role="group" aria-label="${lang === 'ko' ? '검색 결과 종류' : 'Result type'}">
${[['all', lang === 'ko' ? '전체' : 'All'], ['item', lang === 'ko' ? '아이템' : 'Items'], ['mob', lang === 'ko' ? '몬스터' : 'Monsters'], ['site', lang === 'ko' ? '사이트' : 'Sites'], ['tool', lang === 'ko' ? '도구·가이드' : 'Tools & guides']].map(([type, label]) => `<button type="button" data-search-type="${type}" aria-pressed="${type === 'all'}">${label} <span data-count="${type}">0</span></button>`).join('')}
</div>
<div id="search-item-state" class="search-item-state" hidden><span></span> <button type="button" id="search-retry" hidden>${lang === 'ko' ? '다시 불러오기' : 'Retry'}</button></div>
<div id="search-groups"></div>
<p id="search-empty" class="search-empty" hidden>${lang === 'ko' ? '일치하는 결과가 없어요. 더 짧은 이름이나 영문 이름으로 검색해 보세요.' : 'No matches. Try a shorter name or an English item name.'}${config.discord ? ` <a href="${esc(dcInvite(lang))}" target="_blank" rel="noopener" data-discord="search-empty">${DISCORD_ICON(14)}${lang === 'ko' ? '디스코드에서 물어보기' : 'Ask on Discord'}</a>` : ''}</p>
</section>
</div>
<p class="search-help" id="search-help"><span>${ko ? '바로 검색' : 'Try'}</span>${(ko ? ['장공','토비','좀비 루팡','커닝 파퀘'] : ['Gloves Attack','Tobi','Zombie Lupin','Kerning PQ']).map(term=>`<button type="button" data-hub-query="${term}">${term}</button>`).join('')}</p>
</div>
</div>
</section>
<div class="wrap hub-links">
<nav class="home-quick" aria-label="${ko ? '바로가기' : 'Shortcuts'}">${quick}</nav>
<nav class="home-shortcuts" aria-label="${lang === 'ko' ? '내가 다시 쓸 도구' : 'Tools to come back to'}">
<a href="#my-char" data-discover="home_character" data-discover-place="home-search">${lang === 'ko' ? '내 캐릭터 맞춤 홈' : 'My character home'}</a>
<a href="${href(langPath(lang, '/tools/market/?fav=1'))}" data-discover="home_wishlist" data-discover-place="home-search">${lang === 'ko' ? '저장한 관심 아이템' : 'My saved items'}</a>
<a href="${href(langPath(lang, '/tools/exp/'))}" data-discover="home_exp" data-discover-place="home-search">${lang === 'ko' ? '내 시간당 경험치 측정' : 'Measure my EXP/hour'}</a>
<a class="home-scan" href="${href(langPath(lang, '/tools/scan/'))}" data-scan-cta="home-hero" data-discover="home_scan" data-discover-place="home-search">${lang === 'ko' ? '내 상점 스캔' : 'Scan my shop'}</a>
</nav>
<a class="home-plus" href="${href(langPath(lang, '/plus/'))}" data-plus-only hidden><span class="home-plus-badge">✦ PLUS</span><span class="home-plus-text"><b>${lang === 'ko' ? '<span data-plus-name></span>님은 Plus 회원이에요' : 'You are a Plus member, <span data-plus-name></span>'}</b><small>${lang === 'ko' ? '지금 시세보다 20% 이상 싼 매물 <span data-plus-count>–</span>개 ' : '<span data-plus-count>–</span> listings 20%+ under market right now'}</small>${plusPerks(lang === 'ko', 'on')}</span><span class="home-plus-go">${lang === 'ko' ? '급매 보기' : 'See deals'} →</span></a>
</div>
${jsonScript('home-routes', training.routes.map((r) => ({ id: r.id, title: r.title[lang], monsters: r.monsters[lang], min: r.level.min, max: r.level.max,
  level: r.level, jobs: r.jobs, party: r.party, costTier: r.costTier, advanced: r.advanced,
  mobs: r.mobs.flatMap((m) => [m.ko, m.en]), href: href(langPath(lang, `/tools/training/?lv=${r.level.min}#route-${r.id}`)) })))}
${jsonScript('home-classes', TR_CLASSES.map((c) => ({ slug: c.slug, job: c.job, title: lang === 'ko' ? `${c.ko} 사냥터` : `${c.en} training routes`, n: classRoutes(c).length,
  href: href(langPath(lang, classFinder(c))), keywords: `${c.ko} ${c.en} ${jobNames.ko[c.job]} ${jobNames.en[c.job]}` })))}
${body[0]}
${AD_MID}
<div class="wrap hub-updates">${heroNew(lang)}</div>
${hhPromo(lang) ? `<div class="wrap home-fh">${hhPromo(lang)}</div>` : ''}
<div class="wrap home-news-row">
${gameNews(lang)}
${updatesSection(lang)}
</div>
<section class="wrap my-char" id="my-char" data-finder="${esc(href(langPath(lang, '/tools/training/')))}" data-hub="${esc(href(`/assets/char-hub.json?v=${moduleVersion}-${BUILD_DATE}`))}" data-skills="${esc(href(langPath(lang, '/skills/')))}" data-skill-icons="${esc(href('/assets/skills/'))}" data-avatars="${esc(href('/assets/char/'))}" data-equip="${esc(href(langPath(lang, '/equipment/')))}" data-quests="${esc(href(langPath(lang, '/quests/')))}" data-market="${esc(href(langPath(lang, '/tools/market/')))}" hidden></section>
<div class="wrap">${openShopsBox(lang, 'home')}</div>
${marketStories(lang)}
${body.slice(1).join('\n')}
<section class="wrap faq">
<h2>${t.faqHeading}</h2>
${faq}
</section>`;
}

// ---------- training ----------

const bandSpots = (band) => selectRoutes(training.routes, { band, advanced: true });
// Per-class answer tables (owner question type "35 표도 사냥터 어디감", "클레릭 렙45 어디감"): the level-by-level spots
// written in each class guide (guides.json "spots"), as plain HTML on /tools/training/ and on the level-band pages.
const SPOT_CLASSES = ['fighter', 'page', 'spearman', 'hunter', 'crossbowman', 'fire-poison', 'ice-lightning', 'cleric', 'assassin', 'bandit'];
const classSpots = (lang) => SPOT_CLASSES.map((slug) => publishedGuides.find((g) => g.slug === slug && g.lang === lang && g.spots)).filter(Boolean)
  .map((g) => ({ g, nick: SPOT_NICK[lang][g.slug], steps: parseSpots(g.spots) }));
// The spot a class stands in at level lv: the last step at or below it.
const spotAt = (steps, lv) => steps.filter((x) => x.lv <= lv).at(-1);
// Steps that matter inside a band: where you are when it starts, then every move inside it.
const bandSteps = (steps, [a, b]) => [spotAt(steps, a), ...steps.filter((x) => x.lv > a && x.lv <= b)].filter(Boolean);
const SPOT_BAND_FROM = 31; // second job starts at 30; earlier bands are the same for every class.
function classSpotsTable(lang, band = null) {
  const ko = lang === 'ko';
  const rows = classSpots(lang).map((c) => ({ ...c, show: band ? bandSteps(c.steps, band) : c.steps })).filter((c) => c.show.length);
  if (!rows.length) return '';
  const step = (x) => `${x.lv} ${esc(x.place)}`;
  const head = band ? (ko ? `${band[0]}~${band[1]}레벨 직업별 사냥터` : `Level ${band[0]}–${band[1]} training spots by class`) : (ko ? '직업별 레벨 사냥터 (30~70레벨)' : 'Training spots by class and level (30–70)');
  const intro = band
    ? (ko ? `숫자는 그 사냥터로 옮기는 레벨이에요. ${band[0]}레벨에 서 있을 곳부터 이 구간 안에서 옮길 곳까지 적었어요.` : `The number is the level to move there. Each row starts where you stand at ${band[0]} and lists every move inside the band.`)
    : (ko ? '2차 전직 뒤 레벨마다 가는 곳이에요. 숫자는 그 사냥터로 옮기는 레벨이고, 직업 이름을 누르면 스킬트리와 몇 방에 잡히는지가 나와요.' : 'Where each second job goes after the job change. The number is the level to move there; open the class for its skill build and hits per kill.');
  return `<section class="panel tr-rate-table-wrap tr-class-spots" id="class-spots"><h2>${head}</h2><p class="muted">${intro}</p>
<div class="table-wrap"><table class="data"><thead><tr><th>${ko ? '직업' : 'Class'}</th><th>${ko ? '레벨별 사냥터' : 'Spots by level'}</th></tr></thead><tbody>${rows.map((c) => `<tr><td><a href="${href(langPath(lang, guidePath(c.g)))}">${esc(c.nick)}</a></td><td>${c.show.map(step).join(' → ')}</td></tr>`).join('')}</tbody></table></div></section>`;
}
// "35 표도는 …, 창맨은 …" for the level-band meta description.
function bandSpotsSummary(lang, band) {
  if (band[0] < SPOT_BAND_FROM) return '';
  const lv = band[0] + 4;
  const all = classSpots(lang);
  const parts = ['assassin', 'spearman', 'cleric', 'ice-lightning'].map((slug) => all.find((c) => c.g.slug === slug)).filter(Boolean).map((c) => ({ c, x: spotAt(c.steps, lv) })).filter((p) => p.x);
  if (!parts.length) return '';
  const short = { ko: { assassin: '표도는', spearman: '창맨은', cleric: '클레릭은', 'ice-lightning': '썬콜은' }, en: { assassin: 'Assassins', spearman: 'Spearmen', cleric: 'Clerics', 'ice-lightning': 'Ice/Lightning' } };
  return lang === 'ko'
    ? `${lv} ${parts.map((p) => `${short.ko[p.c.g.slug]} ${p.x.place}`).join(', ')}. `
    : `At ${lv}: ${parts.map((p) => `${short.en[p.c.g.slug]} go to ${p.x.place}`).join(', ')}. `;
}
function bandNav(lang, current) {
  const t = T[lang];
  return `<nav class="band-nav" aria-label="${esc(t.trBandNav)}"><h2>${t.trBandNav}</h2><div>${TR_BANDS.map((band) => {
    const label = lang === 'ko' ? `${band[0]}~${band[1]}레벨` : `Lv ${band[0]}–${band[1]}`;
    return current && band[0] === current[0] ? `<strong class="band-link current" aria-current="page">${label}</strong>` : `<a class="band-link" href="${href(langPath(lang, bandPath(band)))}">${label}</a>`;
  }).join('')}</div></nav>`;
}
function trainingMethod(lang) {
  const tr = (ko,en) => lang === 'ko' ? ko : en;
  return `<section class="panel tr-method"><h2>${tr('새 사냥터로 옮기기 전에 이렇게 재 보세요','Before you move to a new map')}</h2><ol>
<li>${tr('<strong>같은 장비로 10분씩.</strong> 버프·파티 인원·맡은 층을 똑같이 맞추고 미스와 타수를 세요.','<strong>Hunt ten minutes on each map.</strong> Same gear, buffs, party size and floor; count misses and casts per kill.')}</li>
<li>${tr('<strong>경험치와 나간 돈을 같이.</strong> 주운 메소와 실제로 판 돈에서 쓴 물약·탄약·이동비를 빼요. 안 팔린 희귀 아이템은 따로 적어요.','<strong>Count EXP and costs together.</strong> Subtract the supplies and travel you paid for from looted mesos and real sales; keep unsold rare drops separate.')}</li>
<li>${tr('<strong>옮기는 건 조건이 맞을 때.</strong> 레벨 범위는 옮길 만한 구간이에요. 타수·명중·물약값이 나빠지면 하던 맵에 남으세요.','<strong>Move when the numbers hold.</strong> A level range says when a move becomes possible. Stay on your old map if hits, accuracy or supply use get worse.')}</li></ol>
<p>${tr('실제 플레이 기록과 공략을 모아 정리했어요. 장비에 따라 결과가 달라요.','Built from real play records and guides; results change with your gear.')}</p>
<p><a href="${href(langPath(lang,'/guides/leveling-1-30/'))}">${tr('1~30레벨 상세 동선','Detailed early progression')}</a> · <a href="${href(langPath(lang,'/guides/leveling-30-70/'))}">${tr('30레벨 이후 직업별 분기','Class routes after 30')}</a></p></section>`;
}
// Every sourced rate on one table, by level: the quickest answer to "how much does this map give an hour", with the
// basis (measured, calculated from spawns, a database model, a community post) and the public source beside each.
function ratesTable(lang) {
  const tr = (ko, en) => lang === 'ko' ? ko : en;
  const order = { measured: 0, report: 1, community: 2, calc: 3, model: 4 };
  const basis = { ko: { measured: '실측', calc: '계산', model: '모델 추정', community: '커뮤니티', report: '유저 보고' }, en: { measured: 'measured', calc: 'calculated', model: 'model', community: 'community', report: 'reports' } };
  const party = { ko: { solo: '솔로', party: '파티' }, en: { solo: 'solo', party: 'party' } };
  const rows = training.routes.flatMap((r) => (r.rates || []).map((x) => ({ r, x }))).sort((a, b) => a.r.level.min - b.r.level.min || order[a.x.basis] - order[b.x.basis]);
  const cell = (x) => [x.x.exp != null && `${rateNum(x.x.exp, lang)}`, x.x.mesos != null && `${tr('메소 ', 'mesos ')}${rateNum(x.x.mesos, lang)}`];
  return `<section class="panel tr-rate-table-wrap" id="rates"><h2>${tr('사냥터별 시간당 경험치·메소', 'EXP and mesos an hour by map')}</h2>
<p class="muted">${tr('유저 측정 기록과 공략의 실측·계산 수치를 함께 보여 줘요. 직업·레벨·파티 인원·장비에 따라 달라지니 조건을 꼭 같이 보세요. 참고로 출시 첫 주 전체 유저 평균은 시간당 메소 약 2.1만이었어요(Maple Math, 962시간 트래커 집계).', 'Player tracker records appear alongside figures measured or calculated in guides. They depend on class, level, party size and gear, so read the conditions. For scale, launch-week trackers averaged about 21k mesos an hour across all players (Maple Math, 962 tracked hours).')}</p>
<div class="tr-rate-scroll"><table class="tr-rate-table"><thead><tr><th>${tr('레벨', 'Level')}</th><th>${tr('사냥터', 'Map')}</th><th>${tr('경험치/시간', 'EXP/h')}</th><th>${tr('메소/시간', 'Mesos/h')}</th><th>${tr('조건', 'Conditions')}</th></tr></thead><tbody id="tr-live-rates"></tbody><tbody>${rows.map(({ r, x }) => {
    const who = [x.level && `<div class="tr-rp" translate="no">Lv ${esc(x.level)}</div>`, x.job && `<div class="tr-rp">${esc(jobNames[lang][x.job])}</div>`, `<div class="tr-rp">${party[lang][x.party]}</div>`].filter(Boolean).join('');
    return `<tr class="tr-rate-${esc(x.basis)}"><td translate="no">${r.level.min}–${r.level.max}</td><td><a href="#route-${esc(r.id)}">${esc(r.title[lang])}</a></td><td translate="no">${x.exp != null ? rateNum(x.exp, lang) : '—'}</td><td translate="no">${x.mesos != null ? rateNum(x.mesos, lang) : '—'}</td><td><div class="tr-rate-who">${who}<div class="tr-rp tr-rp-basis">${basis[lang][x.basis]}</div></div>${x.note ? `<small>${esc(lang === 'ko' ? x.note.ko : x.note.en)}</small>` : ''}</td></tr>`;
  }).join('')}</tbody></table></div>
<p class="muted small">${tr('유저 측정 기록은 같은 사냥터·직업·레벨 구간·파티 인원별로 자동 집계해요. 3명 이상 모이면 표시하며, 유저 기록의 메소는 소모품값을 뺀 순수익이에요.', 'Player runs are grouped by spot, class, level band and party size. Groups appear after 3 players; player meso rates are net of supplies.')}</p>
<p class="muted small">${tr('실측 = 영상에서 10분 이상 직접 잰 값 · 계산 = 젠 수와 처치 속도로 계산한 값 · 모델 추정 = 최대로 잡았을 때의 계산값(실제는 더 낮음) · 커뮤니티 = 게시판 후기.', 'Measured = timed in the video for 10+ minutes · calculated = from spawn counts and kill speed · model = a best-case calculation (real rates are lower) · community = forum posts.')}</p></section>`;
}
function trainingBody(lang) {
  const t=T[lang]; const tr=(ko,en)=>lang==='ko'?ko:en;
  const initial=selectRoutes(training.routes,{level:20});
  return `${pageHead(lang,'sword',t.trH1,t.trLead)}<div class="wrap tr-page">
${fhPromo(lang, true)}
<form id="tr-form" class="panel tr-filters">
${''/* Class filter as visible chips at the top (owner 2026-11-22): one list filtered in place instead of a page per class. The links work as plain ?job= links; assets/training.js filters without a reload. */}<div class="tr-jobs" role="group" aria-label="${tr('직업','Class')}"><a class="band-link tr-job current" data-job="" href="${href(langPath(lang,'/tools/training/'))}">${tr('모든 직업','All classes')}</a>${Object.entries(jobNames[lang]).map(([key,label])=>`<a class="band-link tr-job" data-job="${key}" href="${href(langPath(lang,'/tools/training/'))}?job=${key}">${label}</a>`).join('')}</div>
<label>${t.level}<input type="number" name="lv" min="1" max="100" placeholder="${lang === 'ko' ? '전체' : 'All'}" inputmode="numeric"></label>
<label hidden>${tr('직업','Class')}<select name="job"><option value="">${tr('모든 직업','All classes')}</option>${Object.entries(jobNames[lang]).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></label>
<label>${tr('우선순위','Priority')}<select name="goal"><option value="balanced">${tr('전체 보기','Show all')}</option><option value="economy">${tr('물약 절약','Lower supply cost')}</option></select></label>
<label>${tr('사냥 방식','Party setup')}<select name="party"><option value="any">${tr('솔로 + 파티','Solo + party')}</option><option value="solo">${tr('솔로 가능한 곳','Solo options')}</option></select></label>
<button class="btn" type="submit">${tr('사냥터 찾기','Find routes')}</button>
<label class="tr-check"><input name="advanced" type="checkbox">${tr('장비·명중이 갖춰져야 하는 사냥터도 보기','Also show maps that need gear or accuracy')}</label>
<p class="tr-filter-help">${tr('사냥터를 누르면 사냥 방법과 드랍 아이템이 나와요.','Open a training spot for hunting tips and item drops.')}</p>
</form><div class="tr-result-head"><h2 id="tr-status" role="status">${tr('20레벨 사냥터','Maps for level 20')} ${initial.length}${tr('곳','')}</h2><div class="tr-result-actions"><button type="button" class="btn ghost small-btn" id="tr-share" data-ok="${tr('조건 링크를 복사했어요','Link copied')}" data-fail="${tr('복사하지 못했어요. 주소창의 주소를 직접 복사해 주세요.','Could not copy. Copy the address from the address bar.')}">${tr('이 조건 링크 복사','Copy link to these filters')}</button><span id="tr-share-status" class="share-status" role="status" aria-live="polite"></span><a href="${href(langPath(lang,'/guides/choose-your-job/'))}">${tr('직업별 육성 가이드','Class guides')}</a></div></div>
<section id="tr-result">${routeCards(initial,lang)}</section><noscript><p>${tr('조건 검색에는 JavaScript가 필요해요. 아래 레벨별 페이지에서 전체 경로를 볼 수 있어요.','Filters require JavaScript. Browse the level-band pages below for all routes.')}</p></noscript>
${classSpotsTable(lang)}${ratesTable(lang)}${bandNav(lang)}${trainingMethod(lang)}</div>${jsonScript('training-data',publicTrainingData(training))}`;
}
function trainingBandBody(lang,band) {
  const t=T[lang]; const rows=bandSpots(band); const vars={a:band[0],b:band[1],n:rows.length};
  return `${pageHead(lang,'sword',fill(band[0] >= SPOT_BAND_FROM ? t.trBandH1Class : t.trBandH1,vars),fill(t.trBandLead,vars))}<div class="wrap tr-page">
${band[0] >= SPOT_BAND_FROM ? classSpotsTable(lang, band) : ''}<p class="tr-review-note">${lang==='ko'?'이 레벨대에 갈 수 있는 모든 직업의 사냥터예요. 장비가 갖춰져야 하는 곳도 섞여 있으니 직업과 진입 기준을 같이 보세요.':'Every class’s maps for this level band, including ones that need gear. Read the class and the entry conditions together.'}</p>${routeCards(rows,lang)}
<p><a class="btn" href="${href(langPath(lang,'/tools/training/'))}?lv=${band[0]}">${t.trBandFinder}</a></p>${bandNav(lang,band)}${trainingMethod(lang)}</div>`;
}

const classRoutes = (cls) => selectRoutes(training.routes, { job: cls.job, advanced: true });
// ---------- scrolls ----------

// Real scrolls for the picker: each family (e.g. Gloves Attack) with its tiers' item ids, mapped to the gain ladder in
// scrolls.json. Pet equipment scrolls have no confirmed ladder and are left out.
function scrollFamilies(lang) {
  const ladderOf = (name) =>
    /^(Wand|Staff) Magic Attack$/.test(name) ? 'magic-weapon'
    : /(Sword|Axe|Blunt Weapon|Dagger|Spear|Polearm|Bow|Crossbow|Claw) Attack$/.test(name) ? 'weapon'
    : /(DEF|Def\.|Gloves Magic Attack)$/.test(name) ? 'defense'
    : /(HP|MP)$/.test(name) ? 'hpmp'
    : 'standard';
  const fam = new Map();
  for (const i of itemsData.items) {
    const m = i.en.match(/^(.*) Scroll: (Lesser|Intermediate|Greater|Chaos)$/);
    if (!m || /^Pet Equip/.test(m[1])) continue;
    const f = fam.get(m[1]) || fam.set(m[1], { en: m[1], ko: (i.ko || i.en).replace(/ 주문서: .*$/, ''), ladder: ladderOf(m[1]), tiers: {} }).get(m[1]);
    f.tiers[m[2].toLowerCase()] = i.id;
  }
  return [...fam.values()].sort((a, b) => a.en.localeCompare(b.en)).map((f) => [lang === 'ko' ? f.ko : f.en, f.ladder, f.tiers]);
}
function scrollBody(lang) {
  const t = T[lang];
  const tierOpts = scrolls.tiers.map((s) => `<option value="${s.id}"${s.id === 'intermediate' ? ' selected' : ''}>${esc(tierName(lang, s))} (${s.success}%)</option>`).join('');
  const ladderOpts =
    scrolls.ladders.map((l) => `<option value="${l.id}">${esc(l.name[lang])}</option>`).join('') + `<option value="custom">${t.scCustom}</option>`;
  const tierRows = scrolls.tiers.map((s) => `<tr><td>${esc(tierName(lang, s))}</td><td>${s.success}%</td><td>${s.destroyOnFail ? `${s.destroyOnFail}%` : '—'}</td></tr>`).join('');
  const ladderRows = scrolls.ladders
    .map(
      (l) =>
        `<tr><td>${esc(l.name[lang])}</td>${scrolls.tiers.map((s) => `<td>+${l.gains[s.id]}</td>`).join('')}<td>${scrolls.tiers
          .map((s) => `${tierName(lang, s)[0]} ${Math.round(l.gains[s.id] * s.success) / 100}`)
          .join(' · ')}</td></tr>`
    )
    .join('');
  return `${pageHead(lang, 'scroll', t.scH1, t.scLead)}
<div class="wrap">
<div class="tool-layout">
<form id="sc-form" class="panel form" data-api="${esc(config.voteApi)}" data-market="${esc(href(langPath(lang, '/tools/market/')))}" data-drops="${esc(href(langPath(lang, '/tools/drop-rate/')))}">
<label class="sc-pick">${lang === 'ko' ? '주문서 고르기' : 'Pick a scroll'}<select name="family"><option value="">${lang === 'ko' ? '직접 입력' : 'Enter values myself'}</option>${scrollFamilies(lang).map(([name], i) => `<option value="${i}" translate="no">${esc(name)}</option>`).join('')}</select><small id="sc-price-note" class="sc-price-note"></small></label>
<label>${t.scTier}<select name="tier">${tierOpts}</select></label>
<label>${t.scLadder}<select name="ladder">${ladderOpts}</select></label>
<label id="custom-gain" hidden>${t.scCustomGain}<input type="number" name="gain" value="2" min="0" step="any"></label>
<label>${t.scCount}<input type="number" name="count" value="7" min="1" max="15" required></label>
<label>${t.scPrice}<input type="number" name="price" value="0" min="0" step="1000"></label>
<button type="submit" class="btn">${t.calc}</button>
</form>
<div class="panel results" id="sc-results" aria-live="polite">
<div class="stat big"><span>${t.resGain}</span><strong data-k="gain">—</strong></div>
<div class="stats">
<div class="stat"><span>${t.resPass}</span><strong data-k="pass">—</strong></div>
<div class="stat"><span>${t.resAll}</span><strong data-k="all">—</strong></div>
<div class="stat"><span>${t.resBoom}</span><strong data-k="boom">—</strong></div>
<div class="stat"><span>${t.resUsed}</span><strong data-k="used">—</strong></div>
<div class="stat"><span>${t.resCost}</span><strong data-k="cost">—</strong></div>
</div>
<h3>${t.distHeading}</h3>
<div id="sc-dist" class="dist"></div>
</div>
</div>
<section class="panel sc-compare">
<h2>${lang === 'ko' ? '같은 칸 수로 등급끼리 비교' : 'Compare tiers for the same slots'}</h2>
<p class="muted small">${lang === 'ko' ? '위에서 고른 종류와 개수 그대로, 등급만 바꿨을 때예요. 장당 가격을 넣으면 공격력 1당 평균 비용도 보여 줘요.' : 'Same scroll type and count as above, one row per tier. Add a price per scroll to see the average cost per point.'}</p>
<div class="table-wrap"><table class="data" id="sc-compare"><thead><tr><th>${t.colTier}</th><th>${lang === 'ko' ? '평균 상승' : 'Average gain'}</th><th>${lang === 'ko' ? '하급보다 못할 확률' : 'Worse than Lesser'}</th><th>${lang === 'ko' ? '파괴 확률' : 'Destroyed'}</th><th>${lang === 'ko' ? '장당 가격 (메소)' : 'Price each (mesos)'}</th><th>${lang === 'ko' ? '1당 평균 비용' : 'Avg cost per point'}</th></tr></thead><tbody></tbody></table></div>
</section>
<section>
<h2>${t.tierTable}</h2>
<div class="table-wrap"><table class="data"><thead><tr><th>${t.colTier}</th><th>${t.colSuccess}</th><th>${t.colBoom}</th></tr></thead><tbody>${tierRows}</tbody></table></div>
<h2>${t.ladderTable}</h2>
<div class="table-wrap"><table class="data"><thead><tr><th>${t.colLadder}</th>${scrolls.tiers.map((s) => `<th>${esc(tierName(lang, s))}</th>`).join('')}<th>${t.colExpected}</th></tr></thead><tbody>${ladderRows}</tbody></table></div>
<ul class="notes"><li>${esc(scrolls.disputed[lang])}</li><li>${esc(scrolls.unknown[lang])}</li></ul>
</section>
${scrollGuide(lang)}
</div>
${jsonScript('scroll-data', { ...scrolls, families: scrollFamilies(lang) })}
${jsonScript('i18n', { lang, distSucc: t.distSucc, distBoom: t.distBoom, tierNames: Object.fromEntries(scrolls.tiers.map((x) => [x.id, tierName(lang, x)])) })}`;
}

// ---------- drops ----------

// ---------- price search ----------

// Where each item link goes. FreeMarketClassic keys pages by game item id and MapleMarket searches by English name; MesoWatch
// and meowdb have no linkable search, so the client copies the English name before opening them.
const PRICE_SITES = [
  { id: 'freemarketclassic', name: 'FreeMarketClassic', url: 'https://freemarketclassic.com/item/{id}?hl=en', direct: true },
  { id: 'maplemarket', name: 'MapleMarket', url: 'https://maplemarket.fyi/prices?q={en}', direct: true, paid: true },
  { id: 'mesowatch', name: 'MesoWatch', url: 'https://meso.watch/' },
  { id: 'meowdb', name: 'meowdb', url: 'https://meowdb.com/msclassic/free-market' }
];

const PR = {
  ko: {
    title: '글클메 아이템 시세 검색 (한글 이름으로 찾기) · 글로벌 메이플스토리 클래식 월드 | GMS Hub',
    desc: '글클메 아이템을 한글 이름으로 검색하고, 영어 이름과 함께 FreeMarketClassic·MapleMarket·MesoWatch·meowdb 시세로 바로 이동해요. 아이템 2천여 개 수록.',
    h1: '다른 시세 사이트에서 찾기',
    lead: '아이템을 한글로 검색하면 영어 이름을 찾아 시세 사이트로 바로 연결해 줘요.',
    cardDesc: '한글 이름으로 영문 이름을 찾아 다른 시세 사이트로 바로 이동해요. 우리 시세는 실시간 시세에서 봐요.',
    placeholder: '아이템 이름 (예: 메탈 완드, 장갑 공격력, 일비)',
    popular: '많이 찾는 아이템',
    none: '"{q}"에 맞는 아이템이 없어요. 띄어쓰기를 바꾸거나 영어 이름으로도 찾아보세요.',
    more: '결과가 많아서 {n}개만 보여 줘요. 조금 더 자세히 입력해 보세요.',
    level: '{lv}레벨',
    copy: '영어 이름 복사',
    copied: '"{en}" 복사했어요. 열린 사이트 검색창에 붙여넣으세요.',
    paid: '유료',
    direct: '바로 열림',
    copyNote: '이름 복사 후 열림',
    twin: { male: '남성용', female: '여성용', other: '이름이 같은 아이템 있음 · ID {id}' },
    moreItems: '{n}개 더 보기',
    hubLabel: 'GMS Hub 유저 시세',
    hubNone: '아직 제보가 없어요. 첫 시세를 올려 주세요.',
    hubSummary: '최근 {n}건 · {low}~{high}',
    report: '시세 올리기',
    pricePh: '가격 (예: 58만, 580k)',
    submit: '올리기',
    thanks: '고마워요! 바로 반영됐어요.',
    badPrice: '가격을 알아볼 수 없어요. 58만, 580000, 580k처럼 적어 주세요.',
    failed: '지금은 올릴 수 없어요. 잠시 후 다시 해 주세요.',
    kinds: { sold: '팔린 가격', selling: '파는 가격', buying: '사는 가격' },
    typical: '대표 시세 (아직 우리 기록 없음)',
    recent: '방금 올라온 시세',
    recentNone: '아직 올라온 시세가 없어요. 아이템을 검색해서 첫 시세를 올려 주세요.',
    cats: { Equip: '장비', Use: '소비', Etc: '기타', Setup: '설치' },
    subs: {
      Wand: '완드', Staff: '스태프', Bow: '활', Crossbow: '석궁', Claw: '아대', Dagger: '단검', Spear: '창', 'Pole Arm': '폴암', Polearm: '폴암',
      'One-Handed Sword': '한손검', 'Two-Handed Sword': '두손검', 'One-Handed Axe': '한손도끼', 'Two-Handed Axe': '두손도끼',
      'One-Handed Blunt Weapon': '한손둔기', 'Two-Handed Blunt': '두손둔기', 'One-Handed BW': '한손둔기', 'Two-Handed BW': '두손둔기',
      Hat: '모자', Top: '상의', Bottom: '하의', Overall: '한벌옷', Shoes: '신발', Glove: '장갑', Shield: '방패', Cape: '망토', Earrings: '귀고리', Ring: '반지',
      Potion: '물약', 'Food and Drink': '음식', Thrown: '표창', Arrow: '화살', 'Crossbow Bolt': '석궁 화살', 'Teleport Item': '귀환 주문서',
      Helmet: '투구 주문서', Topwear: '상의 주문서', Bottomwear: '하의 주문서', Gloves: '장갑 주문서', 'Monster Drop': '몬스터 드랍', 'Mineral Ore': '광물', 'Rare Ore': '보석 원석',
      Gem: '보석', Chair: '의자', Furniture: '가구', Decoration: '장식', 'Summoning Sack': '소환 주머니', 'Pet Food': '펫 먹이', 'EXP Buff': '경험치 버프'
    },
    howHeading: '이렇게 쓰면 돼요',
    how: [
      ...(config.priceReports
        ? ['거래했거나 상점에서 본 가격이 있으면 "시세 올리기"로 10초 만에 올려 주세요. 가입은 필요 없어요. 올린 가격은 최근 24시간 중앙값(거래가 적으면 최대 14일)으로 묶여서 모두에게 보여요.']
        : []),
      '아이템 이름을 한글로 입력하세요. 띄어쓰기는 달라도 찾아요. "주황포션"도 "주황 포션"으로 찾아요.',
      '주문서는 "장갑 공격력", "모자 민첩", "장공"처럼 부위와 능력치로 찾으면 돼요. 게임 안 이름에 영어가 섞여 있어도 한글 능력치로 찾을 수 있게 맞춰 뒀어요.',
      '결과에서 시세 사이트를 누르세요. FreeMarketClassic은 그 아이템 시세 페이지가, MapleMarket은 검색 결과가 바로 열려요.',
      'MesoWatch와 meowdb는 주소로 바로 검색하는 기능이 없어서, 누르는 순간 영어 이름을 복사해 둬요. 열린 사이트 검색창에 붙여넣기만 하면 돼요.'
    ],
    sitesHeading: '시세 사이트는 이렇게 달라요',
    sites: [
      ['FreeMarketClassic', '상점 가격과 실제 팔린 가격을 날짜별로 보여 줘요. 아이템 하나의 추이를 보기 좋아요.'],
      ['MapleMarket', '지금 가장 싸게 파는 상점의 채널과 방 번호까지 나와요. 시세를 보려면 유료 구독이 필요해요.'],
      ['MesoWatch', '유저들이 자유시장을 돌며 공유한 화면에서 팔린 가격을 모아요. 많이 거래되는 아이템 순위가 한눈에 보여요.'],
      ['meowdb', '유저가 직접 제보한 가격의 최근 14일 중앙값이에요. 한국어 화면을 지원해요.']
    ],
    reportNote: '올린 가격은 누가 올렸는지 알 수 없게 저장돼요(접속 주소는 되돌릴 수 없는 값으로만 바꿔 도배를 막는 데 써요). 중앙값에서 5배 넘게 벗어난 가격은 오타로 보고 빼요.',
    sourceNote: '아이템 이름은 글로벌 메이플스토리 클래식 월드 게임 데이터에 들어 있는 공식 한국어·영어 이름이에요. 캐릭터 외형, 퀘스트 아이템, 캐시 아이템은 거래가 안 돼서 뺐어요. 사이트마다 시세가 다를 수 있으니 비싼 물건은 두세 곳을 같이 보세요.',
    tradingLink: '거래글 약어와 메소 빚 규칙은 <a href="{href}">거래와 메소 가이드</a>에 정리했어요.'
  },
  en: {
    title: 'MapleStory Classic World Item Price Search: Jump to Every Price Tracker | GMS Hub',
    desc: 'Search MapleStory Classic World items by name (English or Korean) and open their prices on FreeMarketClassic, MapleMarket, MesoWatch and meowdb in one click.',
    h1: 'Find an item on other price sites',
    lead: 'Type an item name and jump straight to its price on the Free Market trackers.',
    cardDesc: 'Look up an item and open it on other price trackers. Our own prices live in Live Market.',
    placeholder: 'Item name (e.g. Metal Wand, Gloves Attack, Ilbi)',
    popular: 'Popular items',
    none: 'No items match "{q}". Try a shorter or different spelling.',
    more: 'Showing the first {n}. Type a little more to narrow it down.',
    level: 'Lv. {lv}',
    copy: 'Copy name',
    copied: 'Copied "{en}". Paste it into the search box on the site that opened.',
    paid: 'paid',
    direct: 'opens the item',
    copyNote: 'copies the name, then opens',
    twin: { male: 'Male', female: 'Female', other: 'Shares its name with another item · ID {id}' },
    moreItems: '{n} more',
    hubLabel: 'GMS Hub player prices',
    hubNone: 'No reports yet. Be the first to add a price.',
    hubSummary: '{n} recent records · {low}–{high}',
    report: 'Add a price',
    pricePh: 'Price (e.g. 580k, 1.2m)',
    submit: 'Submit',
    thanks: 'Thanks! Your price is in.',
    badPrice: "Couldn't read that price. Try 580000, 580k or 1.2m.",
    failed: "Couldn't send right now. Please try again shortly.",
    kinds: { sold: 'Sold for', selling: 'Selling for', buying: 'Buying for' },
    typical: 'Typical price (no records of our own yet)',
    recent: 'Latest prices',
    recentNone: 'No prices yet. Search an item and add the first one.',
    cats: { Equip: 'Equip', Use: 'Use', Etc: 'Etc', Setup: 'Setup' },
    subs: {},
    howHeading: 'How it works',
    how: [
      ...(config.priceReports
        ? ['Saw or paid a price? Use "Add a price" to share it in ten seconds, no sign-up. Reports are combined into a 24-hour median (up to 14 days for rarely traded items) everyone can see.']
        : []),
      'Type part of an item name. Results update as you type.',
      'Click a tracker. FreeMarketClassic opens the item page and MapleMarket opens a search for it.',
      'MesoWatch and meowdb have no search links, so clicking them copies the item name first. Paste it into their search box.'
    ],
    sitesHeading: 'How the trackers differ',
    sites: [
      ['FreeMarketClassic', 'Shop prices and sold prices by day for each item.'],
      ['MapleMarket', 'Cheapest current shop with channel and room. Needs a paid subscription.'],
      ['MesoWatch', 'Sold prices read from shopping sessions players share.'],
      ['meowdb', '14-day median of player-reported prices.']
    ],
    reportNote: 'Reports are stored anonymously (your connection address is only kept as a one-way hash to stop spam). Prices more than 5x away from the median are treated as typos and left out.',
    sourceNote: 'Item names come from the MapleStory Classic World game data. Hair, faces, quest items and cash items are left out because they cannot be traded. Trackers can disagree, so check two or three before a big trade.',
    tradingLink: ''
  }
};

const POPULAR = { ko: ['장갑 공격력', '일비', '메탈 완드', '주황 포션', '마나 엘릭서', '청동의 원석'], en: ['Gloves Attack', 'Ilbi', 'Metal Wand', 'Orange Potion', 'Mana Elixir', 'Bronze Ore'] };

function priceBody(lang) {
  const t = PR[lang];
  const chips = POPULAR[lang].map((q) => `<button type="button" class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('');
  return `${pageHead(lang, 'coin', t.h1, t.lead)}
<div class="wrap">
<form id="pr-form" class="panel price-search" role="search" onsubmit="return false">
<input type="search" id="pr-q" name="q" placeholder="${esc(t.placeholder)}" autocomplete="off" aria-label="${esc(t.h1)}">
<div class="chips"><span>${t.popular}</span>${chips}</div>
</form>
<section id="pr-result" class="item-list" aria-live="polite"></section>
<section class="prose wide">
<h2>${t.howHeading}</h2>
<ol>${t.how.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
<h2>${t.sitesHeading}</h2>
<ul>${t.sites.map(([n, d]) => `<li><strong>${n}</strong>: ${esc(d)}</li>`).join('')}</ul>

<p class="muted">${esc(t.sourceNote)}</p>
${t.tradingLink && guides.some((g) => g.slug === 'trading-and-mesos') ? `<p>${fill(t.tradingLink, { href: href(langPath('ko', '/guides/trading-and-mesos/')) })}</p>` : ''}
</section>
</div>
${jsonScript('i18n', { lang, ...Object.fromEntries(Object.entries(t).filter(([k]) => ['none', 'more', 'level', 'copy', 'copied', 'paid', 'direct', 'copyNote', 'twin', 'cats', 'subs', 'hubLabel', 'hubNone', 'hubSummary', 'report', 'pricePh', 'submit', 'thanks', 'badPrice', 'failed', 'kinds', 'typical', 'recent', 'recentNone'].includes(k))), sites: PRICE_SITES, itemsUrl: href(`/assets/items.json?v=${BUILD_DATE}-c`), api: config.priceReports ? config.voteApi : '', reports: false })}`;
}

// ---------- shop scanner (sample collection) ----------

// First step of shop scanning: players share the game window and we save exact frames locally, to build the shop reader from.
// Players share the game window and the page reads open shops into the shared price data.
// ---------- EXP tracker ----------
// Share the game window once; the page reads the status bar's EXP every few seconds (assets/exp-reader.js) and shows
// the rate, the time to the next level and the session's gain. Numbers stay in the visitor's browser.
const EXP = {
  ko: {
    title: '글클메 경험치 측정기: 화면 공유로 시간당 경험치·레벨업까지 남은 시간 | GMS Hub',
    desc: '글로벌 메이플스토리 클래식 월드 경험치 측정기. 메이플 창을 공유하면 EXP를 자동으로 읽어 시간당 경험치, 시간당 퍼센트, 다음 레벨까지 남은 시간, 잡은 마릿수를 계산해요.',
    nav: '경험치 측정기', h1: '경험치 측정기',
    cardDesc: '메이플 창을 공유하면 EXP를 자동으로 읽어 시간당 경험치와 레벨업까지 남은 시간을 보여 줘요. PC 크롬 전용.',
    lead: '메이플 창을 공유하고 시작을 누르면 EXP를 자동으로 읽어요. 시간당 경험치, 다음 레벨까지 남은 시간, 잡은 마릿수가 사냥하는 동안 바로 보여요.',
    start: '메이플 창 공유하고 시작', stop: '정지', reset: '새로 측정',
    checks: { share: '화면 공유', bar: '상태바 인식', read: 'EXP 읽기', lv: '레벨·직업' },
    stats: { now: '지금 EXP', rate: '시간당 경험치', recent: '최근 5분 속도', pct: '시간당 %', next: '다음 레벨까지', gained: '이번 측정 획득', time: '측정 시간', best: '내 최고 기록 대비' },
    demo: '예시로 먼저 보기', demoOff: '예시 끄기', demoNote: '예시 화면이에요. 40분 동안 사냥한 기록을 넣어 봤어요. 실제로 재려면 위의 시작 버튼을 누르세요.',
    pip: '미니 창 띄우기', spotLabel: '사냥터 메모', spotPh: '예: 개미굴 2, 파티 3명', alertLabel: 'EXP가 3분 넘게 안 오르면 소리로 알리기',
    log: { heading: '사냥 기록', help: '정지하거나 새로 측정할 때 3분 넘게 잰 기록이 여기에 남아요. 같은 몬스터를 잰 기록 중 최고 기록과 나란히 보여 줘요. 이 브라우저에 저장되고, 디스코드로 로그인하면 다른 기기에서도 이어져요.',
      cols: ['날짜', '측정 시간', '시간당 경험치', '시간당 %', '얻은 경험치', '몬스터', '정산 메소', '사냥터 메모', ''], empty: '아직 남은 기록이 없어요.', del: '삭제', excel: '엑셀로 받기', clear: '기록 전체 삭제', clearAsk: '사냥 기록을 모두 지울까요?',
      share: '사냥터 순위에 보태기', shared: '보탰어요 ✓', shareNeed: '레벨과 직업을 먼저 넣어 주세요.', shareOk: '보태 주셔서 고마워요! 같은 곳 기록이 3명 넘게 모이면 사냥터 추천에 유저 실측으로 나와요.', shareFail: '지금은 보낼 수 없어요. 잠시 뒤 다시 눌러 주세요.' },
    me: { heading: '레벨·직업', auto: '자동 인식', lv: '레벨', job: '직업', party: '파티 인원', solo: '솔로', people: '{n}명', help: '안 읽히면 직접 고르세요. 고른 값이 먼저예요. 레벨 업을 하면 고른 레벨도 1 올라가요. 사냥터 순위에 보탤 때 같이 올라가요.' },
    community: '다른 유저 {n}명 실측 중간값 {v}/시간',
    skipIdle: '쉬는 시간 빼기 (2분 넘게 EXP가 안 오르면 제외)',
    mobLabel: '사냥하는 몬스터', mobPh: '몬스터 이름 (예: 스티지)', mobHelp: '고르면 잡은 마릿수를 계산해요.',
    manualHeading: '직접 입력', manualHelp: '화면 공유 없이 쓰는 방법이에요. 사냥 시작할 때 상태바의 EXP와 퍼센트를 넣고 한 번, 사냥 끝나고 다시 넣고 한 번 누르면 그 사이 얻은 경험치로 계산해요. 중간에 몇 번 더 넣어도 돼요.',
    manualExp: 'EXP', manualPct: '퍼센트', manualSave: '기록',
    empty: '아직 기록이 없어요. 위에서 시작을 누르거나 EXP를 직접 넣어 보세요.',
    how: [['창 모드 추천', '창 모드가 가장 잘 돼요. 전체 화면이면 공유 창에서 "전체 화면"을 고르면 되고, 검게 보이면 창 모드로 바꿔 주세요. 해상도·화면 배율은 자동으로 맞춰요.'], ['시작', '위 버튼을 누르고 메이플 창을 고르면 5초마다 EXP를 읽어요. 레벨업도 자동으로 이어서 계산해요.'], ['정지', '자리를 옮기거나 끝나면 정지를 누르세요. 기록은 이 브라우저에 남아서 다시 열어도 이어져요.']],
    privacy: '공유한 화면은 이 컴퓨터 안에서만 읽어요. 측정 기록은 이 브라우저에 저장되고, 디스코드로 로그인하면 다른 기기에서도 이어져요. 10분 이상 측정한 기록은 사냥터·레벨·직업·파티 인원·몬스터·시간당 경험치와 정산 순수익이 익명으로 집계돼 사냥터 표에 자동 반영돼요. 지갑 금액과 메모는 공개하지 않아요.',
    i: {
      unsupported: '이 브라우저는 화면 공유가 안 돼요. PC 크롬이나 엣지에서 열어 주세요. 아래에서 직접 입력은 돼요.', denied: '공유가 취소됐어요. 다시 시작을 누르면 돼요.',
      watching: '읽는 중이에요. 사냥하세요!', stopped: '정지했어요. 기록은 그대로 있어요.', wait: '대기',
      shareOk: '메이플 창 공유 중', barOk: '상태바를 찾았어요', barBlack: '공유한 화면이 검게 나와요. 게임을 창 모드로 바꾸거나, 다시 공유하면서 전체 화면 탭에서 모니터를 고르세요.', barFail: '상태바를 못 찾았어요. 메이플 창을 골랐는지, 아래 HP·MP·EXP 막대가 가려지지 않았는지 보세요.',
      readOk: 'EXP {exp} ({pct}%)', readFail: '게임 하단의 EXP 숫자가 보이게 두세요. 계속 안 읽히면 게임 창을 키우고 다시 공유하세요. {text}', readSmall: '게임 창이 작아서 글자가 너무 작게 그려져요 ({k}배). 게임 창을 키우거나 전체 화면으로 바꿔 주세요.', lvOk: 'Lv {lv} · {job}', lvPick: '직접 선택 · Lv {lv} · {job}', lvNone: '아직 못 읽었어요. 위에서 직접 고르세요.',
      idle: '쉬는 시간 {m}분은 뺐어요', levelsUp: '레벨업 {n}번 포함',
      kills: '{mob} 약 {n}마리', killsPerHour: '시간당 약 {n}마리',
      resetAsk: '지금 기록을 지우고 새로 측정할까요?', manualOk: '기록했어요.', manualFirstOk: '시작값을 기록했어요. 사냥이 끝나면 그때 EXP를 넣고 다시 눌러 주세요.', manualFirst: '시작값 기록', manualNext: '지금 값 기록', manualBad: 'EXP와 퍼센트(소수점 두 자리)를 확인해 주세요.',
      stalled: 'EXP가 {m}분째 안 올라요. 죽었거나 접속이 끊겼는지 확인해 보세요.', levelUp: '레벨 업! 다음 레벨도 이어서 재요.', logged: '사냥 기록에 남겼어요.',
      pipNo: '이 브라우저는 미니 창을 지원하지 않아요. PC 크롬이나 엣지 최신 버전에서 돼요.', bestNone: '같은 몬스터를 다시 재면 최고 기록과 나란히 보여요', bestVs: '{pct}% (최고 {best})', perHourShort: '/시간'
    }
  },
  en: {
    title: 'MapleStory Classic World EXP Tracker: EXP per Hour and Time to Level from Your Screen | GMS Hub',
    desc: 'EXP tracker for MapleStory Classic World. Share your game window and it reads your EXP automatically: EXP per hour, percent per hour, time to the next level and kills.',
    nav: 'EXP Tracker', h1: 'EXP Tracker',
    cardDesc: 'Share your game window and it reads EXP on its own: EXP per hour and time to level up. Chrome on a computer.',
    lead: 'Share your MapleStory window, press start, and the page reads your EXP by itself. EXP per hour, time to the next level and kills show while you train.',
    start: 'Share the game window and start', stop: 'Stop', reset: 'New session',
    checks: { share: 'Screen share', bar: 'Status bar', read: 'EXP reading', lv: 'Level and job' },
    stats: { now: 'EXP now', rate: 'EXP per hour', recent: 'Last 5 minutes', pct: 'Percent per hour', next: 'Next level in', gained: 'Gained this session', time: 'Time tracked', best: 'Against your best' },
    demo: 'See an example first', demoOff: 'Close the example', demoNote: 'This is an example: 40 minutes of training. To measure your own, press start above.',
    pip: 'Pop-out mini window', spotLabel: 'Spot note', spotPh: 'e.g. Ant Tunnel 2, party of 3', alertLabel: 'Beep when EXP stops for 3 minutes',
    log: { heading: 'Training log', help: 'Sessions over 3 minutes are kept here when you stop or start a new one. Runs on the same monster are compared with your best. Saved in this browser; log in with Discord to keep it on your other devices too.',
      cols: ['Date', 'Time', 'EXP per hour', '% per hour', 'EXP gained', 'Monster', 'Net mesos', 'Spot note', ''], empty: 'No sessions kept yet.', del: 'Delete', excel: 'Download Excel', clear: 'Clear the log', clearAsk: 'Delete the whole training log?',
      share: 'Add to spot rankings', shared: 'Added ✓', shareNeed: 'Enter your level and class first.', shareOk: 'Thanks! Once 3 or more players share the same spot, the training finder shows the measured rate.', shareFail: 'Could not send right now. Try again shortly.' },
    me: { heading: 'Level and job', auto: 'Auto-detect', lv: 'Level', job: 'Class', party: 'Party size', solo: 'Solo', people: '{n} players', help: 'Pick them yourself if they are not read. Your choice comes first, and a level-up raises the chosen level by 1. Sent along when you add a run to the rankings.' },
    community: 'Measured by {n} other players: median {v}/h',
    skipIdle: 'Skip idle time (no EXP gain for over 2 minutes)',
    mobLabel: 'Monster you are training on', mobPh: 'Monster name (e.g. Stirge)', mobHelp: 'Pick one to count kills.',
    manualHeading: 'Type it in', manualHelp: 'The way without screen sharing. Enter the EXP and percent from the status bar when you start training and press once, then again when you finish: the gain in between is what gets calculated. Extra entries along the way are fine.',
    manualExp: 'EXP', manualPct: 'Percent', manualSave: 'Save',
    empty: 'Nothing recorded yet. Press start above or type your EXP in.',
    how: [['Windowed mode works best', 'A window is read best. In full screen pick "Entire screen" in the share dialog; if it shows black, switch to a window. Any resolution and display scale is fine.'], ['Start', 'Press the button and pick the game window; EXP is read every 5 seconds, level-ups included.'], ['Stop', 'Press stop when you move or finish. The session stays in this browser, so reopening the page continues it.']],
    privacy: 'The shared screen is read only on this computer, and your sessions stay in this browser. Runs of 10+ minutes automatically contribute anonymous spot, level, class, party, monster, EXP and net meso rates to the training table. Wallet balances and notes are not published.',
    i: {
      unsupported: 'This browser cannot share a screen. Use Chrome or Edge on a computer; typing EXP in below still works.', denied: 'Sharing was cancelled. Press start again.',
      watching: 'Reading. Go train!', stopped: 'Stopped. The session is kept.', wait: 'Waiting',
      shareOk: 'Sharing the game window', barOk: 'Status bar found', barBlack: 'The shared picture is black. Switch the game to windowed mode, or share again and pick your monitor under Entire screen.', barFail: 'Status bar not found. Check that the game window is shared and the HP/MP/EXP gauges are not covered.',
      readOk: 'EXP {exp} ({pct}%)', readFail: 'Keep the EXP numbers at the bottom of the game visible. If reading still fails, enlarge the game window and share it again. {text}', readSmall: 'The game window is small, so the game draws the numbers too small to read ({k}x). Make the game window bigger or go full screen.', lvOk: 'Lv {lv} · {job}', lvPick: 'Your choice · Lv {lv} · {job}', lvNone: 'Not read yet. Pick them above.',
      idle: '{m} idle minutes left out', levelsUp: 'includes {n} level-up(s)',
      kills: 'about {n} {mob}', killsPerHour: 'about {n} an hour',
      resetAsk: 'Clear this session and start a new one?', manualOk: 'Saved.', manualFirstOk: 'Starting value saved. When you finish training, enter the EXP again and press once more.', manualFirst: 'Save starting value', manualNext: 'Save current value', manualBad: 'Check the EXP and the percent (two decimals).',
      stalled: 'EXP has not moved for {m} minutes. Check whether you died or disconnected.', levelUp: 'Level up! The next level carries on.', logged: 'Saved to your training log.',
      pipNo: 'This browser has no mini window. It works in recent Chrome or Edge on a computer.', bestNone: 'Train on the same monster to compare', bestVs: '{pct}% (best {best})', perHourShort: '/h'
    }
  }
};
function expBody(lang) {
  const t = EXP[lang];
  const stat = (k, id) => `<div class="exp-stat"><dt>${esc(t.stats[k])}</dt><dd id="${id}">—</dd></div>`;
  return `${pageHead(lang, 'clock', t.h1, t.lead)}
<div class="wrap exp-page">
<section class="panel exp-control">
<fieldset class="scan-location exp-me-box"><legend>${esc(t.me.heading)}</legend>
<label>${esc(t.me.lv)}<select id="exp-lv"><option value="">${esc(t.me.auto)}</option>${Array.from({ length: 200 }, (_, n) => `<option value="${n + 1}">Lv ${n + 1}</option>`).join('')}</select></label>
<label>${esc(t.me.job)}<select id="exp-job"><option value="">${esc(t.me.auto)}</option></select></label>
<label>${esc(t.me.party)}<select id="exp-party">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}">${n === 1 ? esc(t.me.solo) : esc(t.me.people.replace('{n}', n))}</option>`).join('')}</select></label>
<p class="muted">${esc(t.me.help)}</p>
</fieldset>
<div class="exp-buttons"><button type="button" class="btn exp-start" id="exp-start">▶ ${esc(t.start)}</button><button type="button" class="btn ghost exp-stop" id="exp-stop">■ ${esc(t.stop)}</button><button type="button" class="btn ghost small-btn" id="exp-pip">${esc(t.pip)}</button><button type="button" class="btn ghost small-btn" id="exp-demo" data-on="${esc(t.demo)}" data-off="${esc(t.demoOff)}">${esc(t.demo)}</button></div>
<p id="exp-demo-note" class="exp-demo-note" hidden>${esc(t.demoNote)}</p>
<p id="exp-status" class="exp-status" role="status" aria-live="polite"></p>
<form id="exp-manual" class="exp-manual-form"><strong>${esc(t.manualHeading)}</strong><label>${esc(t.manualExp)} <input id="exp-m-exp" inputmode="numeric" placeholder="83,631" required></label><label>${esc(t.manualPct)} <input id="exp-m-pct" inputmode="decimal" placeholder="68.13" required></label><button class="btn ghost small-btn" type="submit" id="exp-m-save">${esc(t.manualSave)}</button><small class="muted">${esc(t.manualHelp)}</small></form>
<ol class="scan-checks exp-checks" aria-live="polite">${['share', 'bar', 'read', 'lv'].map((k) => `<li id="exp-check-${k}" data-state="wait"><span class="dot" aria-hidden="true"></span><strong>${esc(t.checks[k])}</strong><small>${esc(t.i.wait)}</small></li>`).join('')}</ol>
</section>
<section class="panel exp-board">
<dl class="exp-stats">${stat('rate', 'exp-rate')}${stat('recent', 'exp-recent')}${stat('next', 'exp-next')}${stat('pct', 'exp-pct')}${stat('gained', 'exp-gained')}${stat('time', 'exp-time')}${stat('now', 'exp-now')}${stat('best', 'exp-best')}</dl>
<p class="muted small exp-notes"><span id="exp-idle"></span> <span id="exp-levels"></span></p>
<svg class="exp-chart" id="exp-chart" viewBox="0 0 600 150" role="img" aria-label="${esc(t.stats.gained)}" hidden></svg>
<p id="exp-empty" class="muted">${esc(t.empty)}</p>
<div class="exp-options">
<label class="exp-check"><input type="checkbox" id="exp-skip-idle" checked> ${esc(t.skipIdle)}</label>
<label class="exp-check"><input type="checkbox" id="exp-alert"> ${esc(t.alertLabel)}</label>
<label class="exp-mob-label">${lang === 'ko' ? '사냥터 선택' : 'Training spot'}<select id="exp-route"><option value="">${lang === 'ko' ? '사냥터 고르기' : 'Choose a spot'}</option>${training.routes.map(r => `<option value="${esc(r.id)}">Lv ${r.level.min}–${r.level.max} · ${esc(r.title[lang])}</option>`).join('')}</select></label>
<label class="exp-mob-label">${esc(t.spotLabel)} <input id="exp-spot" placeholder="${esc(t.spotPh)}" autocomplete="off" maxlength="60"></label>
<label class="exp-mob-label">${esc(t.mobLabel)} <input id="exp-mob" list="exp-mob-list" placeholder="${esc(t.mobPh)}" autocomplete="off"><datalist id="exp-mob-list"></datalist><small class="muted">${esc(t.mobHelp)}</small></label>
<p id="exp-mob-out" class="exp-mob-out"></p>
<button type="button" class="btn ghost small-btn" id="exp-reset" hidden>${esc(t.reset)}</button>
</div>
</section>
${huntLedgerBody(lang)}
<section class="panel exp-log"><h2 class="dl-head">${esc(t.log.heading)}<button type="button" class="dl-btn dl-btn-inline" id="exp-log-xl"><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M10 3v9m0 0l-4-4m4 4l4-4M4 15h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${esc(t.log.excel)}</span></button></h2>
<p class="muted small">${esc(t.log.help)}</p>
<div class="table-wrap"><table class="data exp-log-table"><thead><tr>${t.log.cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody id="exp-log-body"></tbody></table></div>
<p id="exp-log-empty" class="muted">${esc(t.log.empty)}</p>
<button type="button" class="btn ghost small-btn" id="exp-log-clear" hidden>${esc(t.log.clear)}</button>
</section>
<ol class="scan-steps">${t.how.map(([h, d], n) => `<li><b>${n + 1}</b><strong>${esc(h)}</strong><span>${esc(d)}</span></li>`).join('')}</ol>
<p class="muted small">${esc(t.privacy)}</p>
</div>
${jsonScript('exp-data', { lang, t: { ...t.i, stats: t.stats, log: t.log, me: t.me, community: t.community }, mobsUrl: href('/assets/mobs.json'), itemsUrl: href('/assets/items.json'), routes: training.routes.map(r => ({ id: r.id, title: r.title, level: r.level })) })}`;
}

const SCAN = {
  ko: {
    title: '글클메 상점 스캔: 화면 공유로 자유시장 시세 올리기 | GMS Hub',
    h1: '내 상점 올리기',
    cardDesc: '메이플 창을 공유하면 열어 본 상점의 시세가 자동으로 올라가요. PC 크롬 전용.',
    lead: '상점을 열고 메이플 창을 공유하세요. 시세와 거래 게시판에 내 상점이 7일 동안 떠요. 물건이나 위치가 바뀌면 다시 스캔하세요.',
    steps: [
      ['창 모드 추천', '게임 언어는 영어로, 메이플은 창 모드로 두세요. 맥에서는 크롬도 창 모드로 두세요. 전체 화면에서 플레이할 땐 공유 목록의 ‘전체 화면’에서 모니터를 고르세요.'],
      ['채널·방 선택', '아래에서 현재 채널과 자유시장 방을 선택하세요. 자동 인식도 사용할 수 있어요. 직접 선택했다면 이동할 때 바꿔 주세요.'],
      ['자유시장에서 상점 열기', '공유를 시작하고 평소처럼 상점을 열어 보세요. 열어 본 상점이 아래 목록에 바로 나와요.']
    ],
    start: '메이플 창 공유하기',
    stop: '그만하기',
    checks: { share: '화면 공유', shop: '상점 인식', channel: '채널 인식', room: '위치 인식', upload: '시세 반영' },
    resultsHeading: '인식한 상점 물건',
    colItem: '아이템', colPrice: '가격', colQty: '수량', colMarket: '시세', colDiff: '시세 대비', colSeller: '판매자', colWhere: '위치', colState: '상태', colRead: '인식', colEdit: '수정',
    resultsEmpty: '아직 인식한 물건이 없어요. 공유를 시작하고 자유시장에서 상점을 열어 보세요.',
    privacy: '공유한 화면은 이 컴퓨터 안에서만 읽고, 읽어 낸 아이템과 가격만 시세에 반영해요. 게임 화면 자체는 어디에도 올리지 않아요.',
    i: {
      loading: '아이템·글자 데이터를 불러오는 중이에요…', ready: '준비됐어요. 채널·방을 고르고 화면을 공유하세요.', dataFail: '인식 데이터를 불러오지 못했어요. 다시 시도해 주세요.',
      duplicateEdit: '같은 매물이 이미 있어요. 기존 줄을 수정해 주세요.', retry: '다시 시도', manual: '직접 선택', detected: '화면에서 인식', channelLabel: '채널', roomLabel: '자유시장 방·위치', chooseLocation: '선택해 주세요',
      locationChanged: '선택한 위치는 다음 인식부터 적용돼요. 기존 매물은 각 줄에서 수정할 수 있어요.', sending: '전송 중이에요. 완료 후 수정해 주세요.',
      watching: '공유 중 · 상점 화면 {n}장 확인',
      selling: '판매 중', sold: '판매 완료 표시', ok: '인식됨', check: '확인 필요', each: '메소', now: '방금',
      bundle: '{n}개 묶음 {total}',
      edit: '이 줄 고치기', remove: '잘못 인식한 줄 지우기', removeFail: '이미 올라간 줄을 지우지 못했어요. 잠시 후 다시 지워 주세요.', edited: '수정함', pickItem: '아이템 고르기', unreadable: '읽지 못한 줄 · ✎로 직접 입력', qty: '묶음 개수', stock: '남은 개수', stockLeft: '{n}개 남음', save: '저장', cancel: '취소',
      editInvalid: '아이템·채널·방을 선택하고 가격, 1~10,000의 정수 수량, 영문·숫자 판매자명을 확인해 주세요',
      colItem: '아이템', colPrice: '가격', colSeller: '판매자',
      marketTip: '최근 24시간 시세 중앙값(거래가 적으면 최대 14일)', diffHigh: '시세보다 {p}% 비싸요', diffLow: '시세보다 {p}% 싸요', diffEven: '시세 수준', noMarket: '시세 기록 없음',
      summary: '이번 공유: 상점 {shops}곳 · 물건 {items}개 인식 · 그중 확인 필요 {check}개',
      totals: { h: '판매 계산서', shop: '상점', n: '매물', qty: '수량', total: '총액', sold: '판매 완료', fee: '수수료', net: '순익', meso: '현재 메소', after: '다 팔면 메소', npc: 'NPC 판매가', market: '시세 기준', all: '합계', feeLabel: '수수료율(%)', guess: '아이콘 숫자를 못 읽은 줄이 있어 그 줄은 1묶음으로 셌어요. ✎로 남은 개수를 넣으세요.', note: '수량은 아이콘 왼쪽 아래 숫자(남은 개수)예요. 총액은 개당 가격 × 수량이에요. 수수료는 게임이 판매 금액에서 떼는 3%예요. 순익은 총액에서 수수료를 뺀 금액이에요. 현재 메소는 내 상점 창에 쌓인 메소이고, 다 팔면 메소는 여기에 아직 안 팔린 물건의 순익을 더한 금액이에요. NPC 판매가는 같은 물건을 상점 NPC에 모두 팔 때 받는 금액이에요. 시세 기준에 *가 붙으면 시세가 없는 물건은 빼고 더한 금액이에요.' },
      skipped: '못 읽은 줄 {n}개는 건너뜀',
      wait: '대기 중',
      shareOn: '{w}×{h} 공유 중',
      shareRetina: '{w}×{h} 공유 중 (화면 배율 {k}배 → 게임 크기로 맞춰 읽어요)',
      shopNone: '상점 창이 안 보여요. 상점을 열어 주세요',
      shopBlack: '화면이 검게 들어와요. 게임이 전체 화면이면 공유를 다시 눌러 "전체 화면" 탭에서 모니터를 고르세요',
      ocrLoading: '화면 배율에 맞는 글자 인식 엔진을 불러오는 중이에요 (처음 한 번, 약 10MB)',
      ocrFail: '글자 인식 엔진을 불러오지 못했어요. 새로고침 후 다시 시도해 주세요',
      readFail: '이 화면을 읽다가 문제가 생겼어요. 계속 공유하면 다음 화면에서 다시 읽어요',
      shopOk: '{seller} 상점 · {n}개 읽음',
      shopPartial: '{seller} 상점 · {n}개 읽음, {skip}개는 못 읽음',
      channelOk: 'CH {ch}',
      channelNone: '위 드랍다운에서 채널을 선택하거나 채널 변경 창을 열어 주세요',
      titleChannel: '채널을 골라 주세요', titleRoom: '방 번호를 골라 주세요',
      askChannel: '지금 몇 채널이에요? 번호를 눌러 주세요', askRoom: '자유시장 몇 번 방이에요? 번호를 눌러 주세요', askKeep: '한 번 고르면 다음 스캔에도 기억해요. 채널을 옮기면 다시 골라 주세요.',
      roomOk: '자유시장 {room}번 방',
      roomAsk: '처음 보는 방이에요. 미니맵의 방 번호를 한 번만 알려 주세요',
      roomSave: '확인',
      roomNone: '미니맵을 켜 두면 방 번호를 바로 읽어요. 미니맵이 가려져 있으면 위에서 방을 골라 주세요',
      uploadOk: '{n}개 반영됨',
      uploadNeed: '아이템·가격을 두 번 확인하고, 판매자·채널·방이 있어야 반영해요',
      uploadFail: '반영 실패, 다시 시도할게요',
      stopped: '멈췄어요. 상점 화면 {n}장을 확인했어요.',
      denied: '화면 공유가 취소됐어요. 다시 눌러 메이플 창을 골라 주세요.',
      unsupported: '이 브라우저는 화면 공유를 지원하지 않아요. PC 크롬에서 열어 주세요.'
    }
  },
  en: {
    title: 'Shop Scan: Share Your Screen to Add Free Market Prices | GMS Hub',
    h1: 'List my shop',
    cardDesc: 'Share your game window and the shops you open become price data. Chrome on a computer.',
    lead: 'Open your shop and share MapleStory. Your shop stays on the market and trade board for 7 days. Scan again when you move or change stock.',
    steps: [
      ['Windowed mode works best', 'Windowed mode is read most accurately. Full screen works too: pick your monitor under "Entire screen" in the share dialog. Keep the game in English. Window size and screen scaling are handled automatically. On a Mac, sharing a window needs both Chrome and MapleStory out of full screen.'],
      ['Choose channel and room', 'Select your current channel and Free Market room below, or use automatic detection. Update manual selections when you move.'],
      ['Open shops in the Free Market', 'Start sharing and open shops as usual. Each shop you open shows up in the list below.']
    ],
    start: 'Share your MapleStory window',
    stop: 'Stop',
    checks: { share: 'Screen share', shop: 'Shop', channel: 'Channel', room: 'Location', upload: 'Price data' },
    resultsHeading: 'Items recognized',
    colItem: 'Item', colPrice: 'Price', colQty: 'Qty', colMarket: 'Market', colDiff: 'vs market', colSeller: 'Seller', colWhere: 'Where', colState: 'Status', colRead: 'Read', colEdit: 'Edit',
    resultsEmpty: 'Nothing recognized yet. Start sharing and open shops in the Free Market.',
    privacy: 'The shared screen is read only on this computer; just the items and prices it finds go into the price data. The game screen itself is never uploaded.',
    i: {
      loading: 'Loading item and text data…', ready: 'Ready. Choose your location and share your window.', dataFail: 'Could not load recognition data. Please retry.',
      duplicateEdit: 'This listing already exists. Edit its existing row.', retry: 'Retry', manual: 'Manual', detected: 'Read from screen', channelLabel: 'Channel', roomLabel: 'Free Market room or spot', chooseLocation: 'Choose location',
      locationChanged: 'Location applies to the next read. Use each row’s edit button to correct earlier listings.', sending: 'Sending. Please edit after the upload finishes.',
      watching: 'Sharing · {n} shop screens checked',
      selling: 'For sale', sold: 'Sold', ok: 'OK', check: 'Check', each: 'mesos', now: 'now',
      bundle: '{n} for {total}',
      edit: 'Fix this line', remove: 'Remove this misread line', removeFail: 'Could not withdraw a line that was already sent. Try removing it again in a moment.', edited: 'Edited', pickItem: 'Pick the item', unreadable: 'Unreadable line · fix it with ✎', qty: 'Bundle size', stock: 'Pieces left', stockLeft: '{n} left', save: 'Save', cancel: 'Cancel',
      editInvalid: 'Pick the item from the list, write the price like 580000 or 580k, and the seller in letters and digits',
      colItem: 'Item', colPrice: 'Price', colSeller: 'Seller',
      marketTip: 'Median of the last 24 hours (up to 14 days if rarely traded)', diffHigh: '{p}% above the market', diffLow: '{p}% below the market', diffEven: 'In line with the market', noMarket: 'No price record yet',
      summary: 'This session — shops: {shops} · items read: {items} · to check: {check}',
      totals: { h: 'Sales sheet', shop: 'Shop', n: 'Listings', qty: 'Quantity', total: 'Gross', sold: 'Sold', fee: 'Fee', net: 'Net', meso: 'Mesos now', after: 'Mesos if all sell', npc: 'NPC value', market: 'Market value', all: 'Total', feeLabel: 'Fee (%)', guess: 'Some icon numbers were not read; those lines count as one bundle. Fix them with ✎.', note: 'Quantity is the number at the bottom left of each icon (pieces left). Gross is the price per piece × quantity. The fee is the 3% the game takes from sales. Net is gross minus the fee. Mesos now is what your shop window holds; mesos if all sell adds the net of what is still unsold. NPC value is what an NPC shop pays for the same items. A * after the market value means items with no market price are left out.' },
      skipped: 'skipped unreadable lines: {n}',
      wait: 'Waiting',
      shareOn: 'Sharing {w}×{h}',
      shareRetina: 'Sharing {w}×{h} (screen scale {k}x, read at game size)',
      shopNone: 'No shop window. Open a shop',
      shopBlack: 'The picture is black. If the game is full screen, share again and pick your monitor under "Entire screen"',
      ocrLoading: 'Loading the text reader for your screen scale (first time only, about 10MB)',
      ocrFail: "Couldn't load the text reader. Reload and try again",
      readFail: 'Something went wrong reading this screen. Keep sharing and the next one will be read',
      shopOk: "{seller}'s shop · {n} read",
      shopPartial: "{seller}'s shop · {n} read, {skip} unreadable",
      channelOk: 'CH {ch}',
      channelNone: 'Choose a channel above or open the Change Channel window',
      titleChannel: 'Pick the channel', titleRoom: 'Pick the room',
      askChannel: 'Which channel are you on? Tap the number', askRoom: 'Which Free Market room? Tap the number', askKeep: 'It is remembered for your next scans. Pick again after you change channel.',
      roomOk: 'Free Market room {room}',
      roomAsk: 'A room we have not seen yet. Tell us its number from the minimap, just once',
      roomSave: 'Save',
      roomNone: 'Keep the minimap open and the room number is read from it. If the minimap is hidden, choose the room above',
      uploadOk: '{n} added',
      uploadNeed: 'Needs two matching reads, seller, channel and room',
      uploadFail: "Couldn't send, will retry",
      stopped: 'Stopped. {n} shop screens checked.',
      denied: 'Sharing was cancelled. Click again and pick the MapleStory window.',
      unsupported: "This browser can't share a window. Open this page in Chrome on a computer."
    }
  }
};

// Free Market rooms, plus town streets players use as markets (assets/place.js: 101 is the Kerning construction site).
function locationChoices(lang, prefix) {
  return `<option value="">${lang === 'ko' ? '자동 인식' : 'Automatic'}</option>` + Array.from({ length: 40 }, (_, i) => `<option value="${i + 1}">${prefix} ${i + 1}</option>`).join('') +
    (prefix === 'FM' ? `<option value="101">${lang === 'ko' ? '커닝 공사장' : 'Kerning Construction Site'}</option>` : '');
}

// "My shop vs the market": a seller name in, every open listing of that shop out, each against the item's market median and
// today's cheapest competing listing. Listings come from shop scans and the collector, so many shops are found without
// uploading anything; when none are, the page points to the shop scan.

function scanBody(lang) {
  const t = SCAN[lang];
  const steps = t.steps.map(([h, d], n) => `<li><b>${n + 1}</b><strong>${esc(h)}</strong><span>${esc(d)}</span></li>`).join('');
  return `${pageHead(lang, 'megaphone', t.h1, t.lead)}
<div class="wrap scan">
<div class="panel scan-device-note" id="scan-device-note" hidden role="note"><strong>${lang === 'ko' ? '상점 스캔은 PC 크롬·엣지에서만 돼요.' : 'Shop scanning works only in Chrome or Edge on a computer.'}</strong><p>${lang === 'ko' ? '휴대폰·태블릿 브라우저는 게임 화면 공유를 지원하지 않아요. 이 페이지 주소를 PC에서 열어 주세요. 시세는 휴대폰에서도 실시간 시세 메뉴로 볼 수 있어요.' : 'Phone and tablet browsers cannot share a game window. Open this page on a computer; prices are still available on Live Market from any device.'}</p><p><button type="button" class="btn small-btn" id="scan-copy-link">${lang === 'ko' ? 'PC에서 열 링크 복사' : 'Copy link for desktop'}</button> <a class="btn ghost small-btn" href="${href(langPath(lang, '/tools/market/'))}">${lang === 'ko' ? '실시간 시세 보기' : 'Open Live Market'}</a> <span class="share-status" id="scan-copy-status" role="status"></span></p></div>
<div class="hub-flow">${(lang==='ko'?['상점 위치 입력','메이플 창 공유','등록 결과 확인']:['Set location','Share MapleStory','Check listings']).map((x,i)=>`<span><b>${i+1}</b>${x}</span>`).join('')}</div>
<div class="panel scan-panel">
<fieldset class="scan-location"><legend>${lang === 'ko' ? '현재 상점 위치' : 'Current shop location'}</legend>
<label>${t.i.channelLabel}<select id="scan-channel">${locationChoices(lang, 'CH')}</select></label>
<label>${t.i.roomLabel}<select id="scan-room">${locationChoices(lang, 'FM')}</select></label>
<label>${lang === 'ko' ? '내 캐릭터 이름 (내 상점일 때)' : 'My character name (for my own shop)'}<input id="scan-me" type="text" maxlength="13" autocomplete="off" spellcheck="false" placeholder="${lang === 'ko' ? '예: hookstk' : 'e.g. hookstk'}"></label>
<p class="muted">${lang === 'ko' ? '채널과 방을 못 읽으면 직접 고르세요. 자리를 옮기면 번호도 바꾸세요.' : 'Choose manually if detection fails. Manual choices take priority; update them when you move.'}</p>
</fieldset>
<div class="scan-actions">
<button type="button" class="btn" id="scan-start">● ${t.start}</button>
<button type="button" class="btn ghost" id="scan-stop" disabled>${t.stop}</button>
</div>
<p class="hub-privacy">${esc(t.privacy)}</p>
<div class="hub-discord">${navIcon('megaphone',24)}<div><strong>${lang==='ko'?'판매 알림을 디스코드로 받아요':'Get sale alerts on Discord'}</strong><span>${lang==='ko'?'내 캐릭터 이름을 등록하면 다음 스캔에서 판매 완료를 확인할 때 DM이 와요.':'Add your character name to get a DM when a scan shows a sale.'}</span></div><a href="${href(langPath(lang,'/alerts/#sale-alerts'))}">${lang==='ko'?'알림 설정':'Set alerts'} →</a></div>
<div class="scan-ask" id="scan-ask" hidden role="group" aria-live="polite"></div>
<button type="button" class="btn ghost small-btn" id="scan-retry-data" hidden>${t.i.retry}</button>
<button type="button" class="btn ghost small-btn" id="scan-retry-upload" hidden>${lang === 'ko' ? '시세 반영 다시 시도' : 'Retry price upload'}</button>
<p id="scan-status" class="scan-status" aria-live="polite"></p>
<ol class="scan-checks" aria-live="polite">${['share', 'shop', 'channel', 'room', 'upload']
    .map((k) => `<li id="check-${k}" data-state="wait"><span class="dot" aria-hidden="true"></span><strong>${t.checks[k]}</strong><small>${esc(t.i.wait)}</small></li>`)
    .join('')}</ol>
<h2>${t.resultsHeading}</h2>
<div class="scan-table-wrap"><table class="scan-table">
<thead><tr><th>${t.colItem}</th><th>${t.colPrice}</th><th class="num">${t.colQty}</th><th>${t.colMarket}</th><th>${t.colDiff}</th><th>${t.colSeller}</th><th>${t.colWhere}</th><th>${t.colState}</th><th>${t.colRead}</th><th><span class="sr-only">${t.colEdit}</span></th></tr></thead>
<tbody id="scan-results"><tr class="empty"><td colspan="10">${esc(t.resultsEmpty)}</td></tr></tbody>
</table></div>
<p id="scan-summary" class="muted"></p>
<section id="scan-totals" class="scan-totals" hidden aria-live="polite"><div class="scan-totals-head"><h3>${esc(t.i.totals.h)}</h3><label>${esc(t.i.totals.feeLabel)} <input id="scan-fee" type="number" min="0" max="50" step="0.1" value="3" inputmode="decimal"></label></div><div class="scan-table-wrap"><table class="scan-table scan-totals-table"><thead><tr><th>${esc(t.i.totals.shop)}</th><th class="num">${esc(t.i.totals.n)}</th><th class="num">${esc(t.i.totals.qty)}</th><th class="num">${esc(t.i.totals.total)}</th><th class="num">${esc(t.i.totals.sold)}</th><th class="num">${esc(t.i.totals.fee)}</th><th class="num">${esc(t.i.totals.net)}</th><th class="num">${esc(t.i.totals.meso)}</th><th class="num">${esc(t.i.totals.after)}</th><th class="num">${esc(t.i.totals.npc)}</th><th class="num">${esc(t.i.totals.market)}</th></tr></thead><tbody></tbody></table></div><p class="muted small">${esc(t.i.totals.note)}</p></section>
<p id="scan-myshop" class="scan-myshop" hidden></p>
<div id="sale-alert" class="sale-alert" hidden></div>
</div>
<ol class="scan-steps">${steps}</ol>
<section class="panel scan-perks"><h2>${lang === 'ko' ? '올리면 내 상점이 이렇게 보여요' : 'What you get for scanning'}</h2><ul>
<li>${lang === 'ko' ? `<a href="${href(langPath(lang, '/tools/market/'))}">실시간 시세</a>와 <a href="${href(langPath(lang, '/trade/'))}">팝니다·삽니다</a>에 7일 동안 내 상점 간판이 떠요. 다시 스캔하면 맨 위로 올라와요.` : `Your booth shows for 7 days on <a href="${href(langPath(lang, '/tools/market/'))}">live prices</a> and on the <a href="${href(langPath(lang, '/trade/'))}">buy and sell board</a>. Scan again to move it to the top.`}</li>
<li>${lang === 'ko' ? '아이템 시세의 매물 목록에서 내 매물 옆에 <b>직접 스캔</b> 표시가 붙어요. 상점 주인이 직접 올린 매물이라는 뜻이에요.' : 'Your listings carry an <b>Owner scan</b> badge in every item\'s listing table, so buyers know the goods are really there.'}</li>
<li>${lang === 'ko' ? '내 상점 링크가 생겨요. 확성기나 디스코드에 붙이면 위치·물건·값이 한눈에 보여요.' : 'You get your own shop link to paste in megaphones or Discord.'}</li>
<li>${lang === 'ko' ? `디스코드로 로그인하고 올리면 <a href="${href(langPath(lang, '/contributors/'))}">기여자 순위</a>에 이름이 올라가요.` : `Log in with Discord and your name goes on the <a href="${href(langPath(lang, '/contributors/'))}">contributor board</a>.`}</li>
</ul></section>
${openShopsBox(lang, 'scan', false)}
</div>
${jsonScript('i18n', { lang, ...t.i, itemsUrl: href(`/assets/items.json?v=${BUILD_DATE}-c`), glyphsUrl: href('/assets/shop-glyphs.json'), api: config.voteApi })}`;
}

// ---------- hits-to-kill calculator ----------
// Reads the player's own stat window from a shared game screen (or takes typed numbers) and shows, for every monster, the
// damage per use of the chosen skill and how many uses it takes. Monster and weapon numbers come from the game's client data.
const DMG = {
  ko: {
    title: '글클메 몇 방 컷 계산기: 스탯 창 화면 인식으로 몬스터별 처치 타수 | GMS Hub',
    desc: '글로벌 메이플스토리 클래식 월드 몇 방 컷 계산기. 게임 화면을 공유하면 능력치 창의 스탯과 공격 범위를 자동으로 읽어, 스킬별로 몬스터를 몇 번에 잡는지와 명중률을 보여 줘요.',
    h1: '몇 방 컷 계산기',
    lead: '게임 화면을 공유하면 능력치 창을 읽어 자동으로 채워요. 스킬을 고르면 몬스터마다 몇 방에 잡히는지 바로 보여 줘요.',
    cardDesc: '능력치 창을 화면 공유로 읽어서 몬스터별로 몇 방에 잡히는지, 명중이 충분한지 계산해요.',
    me: '내 캐릭터',
    read: '화면에서 능력치 읽기',
    readHint: '게임에서 능력치 창(단축키 S)을 열고 DETAIL 버튼으로 오른쪽 상세 능력치까지 펼친 뒤 누르세요. 화면은 이 브라우저 안에서만 읽고 어디에도 저장하거나 보내지 않아요.',
    level: '레벨', weapon: '무기 종류', second: '2차 직업', none: '선택 안 함',
    range: '능력치 창 공격 범위', rangeHint: '능력치 창 공격력 옆의 "최소 ~ 최대" 숫자예요.',
    magic: '마력 (능력치 창)', acc: '명중 (능력치 창)', accHint: '비우면 스탯만으로 계산해요(장비 명중 제외).',
    manual: '공격 범위를 모를 때: 무기로 계산', weaponPick: '무기', weaponPh: '무기 이름 검색', extra: '추가 공격력 (주문서·장갑·표창)', mastery: '마스터리 스킬 레벨 (0~20)',
    estimated: '계산된 능력치 창 범위', rage: '분노 (공격력 +40)',
    skill: '스킬', power: '스킬 배율 (%)', powerHint: '마스터 기준이에요. 스킬 레벨이 낮으면 직접 고치세요.',
    mobs: '몬스터별 결과', search: '몬스터 이름 검색', near: '내 레벨 근처', all: '전체',
    cols: { mob: '몬스터', lv: 'Lv', hp: 'HP', dmg: '한 번에 주는 피해', sure: '최저값 기준', avg: '평균', acc: '명중률' },
    hits: '{n}방', never: '불가', lines: '{n}타', mobsHit: '최대 {n}마리',
    accNeed: '100% 명중에 필요한 명중 {n}',
    emptyMobs: '조건에 맞는 몬스터가 없어요.', needStats: '레벨, 스탯, 공격 범위(또는 무기)를 넣으면 결과가 나와요.',
    note: '빗나감, 크리티컬, 지속 피해, 파이널 어택 추가타, 버프 시간은 처치 횟수에 넣지 않았어요. 몬스터·무기는 MCW 클라이언트 자료예요.',
    i: {
      loadingOcr: '글자 인식 엔진을 불러오는 중이에요… (처음 한 번만 몇 초 걸려요)',
      sharing: '공유할 게임 창을 선택하세요.', denied: '화면 공유가 취소됐어요.', unsupported: '이 브라우저는 화면 공유를 지원하지 않아요. PC의 크롬이나 엣지를 써 주세요.',
      reading: '능력치 창을 찾는 중이에요…', notFound: '능력치 창을 찾지 못했어요. 게임에서 능력치 창(S)을 열고, 창이 가려지지 않게 한 뒤 다시 눌러 주세요.',
      done: '읽은 값을 채웠어요. 틀린 숫자가 있으면 바로 고치세요.', partial: '일부만 읽었어요. 비어 있는 칸을 채워 주세요.', noDetail: '스탯은 읽었어요. 공격 범위·마력·명중은 능력치 창의 DETAIL을 눌러 상세 능력치를 펼친 뒤 다시 읽어 주세요.',
      fields: { level: '레벨', str: 'STR', dex: 'DEX', int: 'INT', luk: 'LUK', range: '공격 범위', magic: '마력', acc: '명중', job: '직업' },
      read: '읽음', miss: '못 읽음',
      skills: { basic: '기본 공격', power_strike: '파워 스트라이크', slash_blast: '슬래시 블러스트', rush: '돌진', fa_fighter: '파이널 어택 (파이터)', fa_page: '파이널 어택 (페이지)', fa_spear: '파이널 어택 (스피어맨)', arrow_blow: '애로우 블로우', double_shot: '더블 샷', arrow_bomb: '애로우 봄', fa_bow: '파이널 어택 (헌터)', iron_arrow: '아이언 애로우', fa_crossbow: '파이널 어택 (사수)', lucky_seven: '럭키 세븐', drain: '드레인', double_stab: '더블 스탭', savage_blow: '새비지 블로우', steal: '스틸', energy_bolt: '에너지 볼트', magic_claw: '매직 클로', fire_arrow: '파이어 애로우', poison_breath: '포이즌 브레스', cold_beam: '콜드 빔', thunder_bolt: '썬더볼트', holy_arrow: '홀리 애로우' },
      weapons: { '1h_sword': '한손검', '2h_sword': '두손검', '1h_axe': '한손도끼', '1h_blunt': '한손둔기', '2h_axe': '두손도끼', '2h_blunt': '두손둔기', spear: '창', polearm: '폴암', bow: '활', crossbow: '석궁', claw: '아대', dagger: '단검', wand: '완드', staff: '스태프' },
      seconds: { fighter: '파이터', page: '페이지', spearman: '스피어맨', hunter: '헌터', crossbowman: '사수', assassin: '어쌔신', bandit: '시프', fp: '위자드(불독)', il: '위자드(썬콜)', cleric: '클레릭' },
      weak: '약점', strong: '반감', immune: '무효', undead: '언데드', boss: '보스'
    }
  },
  en: {
    title: 'MapleStory Classic World Hits-to-Kill Calculator: Read Your Stat Window From Screen Share | GMS Hub',
    desc: 'Hits-to-kill calculator for MapleStory Classic World. Share your game screen and it reads your stat window, then shows how many hits each skill needs per monster and your hit chance.',
    h1: 'Hits-to-Kill Calculator',
    lead: 'Share your game screen and it fills in your stat window for you. Pick a skill to see how many hits every monster takes.',
    cardDesc: 'Reads your stat window from a screen share and shows how many hits each monster takes and whether your accuracy is enough.',
    me: 'My character',
    read: 'Read stats from screen',
    readHint: 'Open the stat window in game (S key), expand it with DETAIL, then press this. The screen is read only inside this browser and is never saved or sent anywhere.',
    level: 'Level', weapon: 'Weapon type', second: '2nd job', none: 'Not chosen',
    range: 'Stat window attack range', rangeHint: 'The "min ~ max" numbers next to attack in the stat window.',
    magic: 'Magic (stat window)', acc: 'Accuracy (stat window)', accHint: 'Leave blank to use stats only (no equipment accuracy).',
    manual: 'Don’t know the range? Use your weapon', weaponPick: 'Weapon', weaponPh: 'Search weapon name', extra: 'Extra attack (scrolls, gloves, stars)', mastery: 'Mastery skill level (0-20)',
    estimated: 'Calculated stat window range', rage: 'Rage (+40 Attack Power)',
    skill: 'Skill', power: 'Skill damage (%)', powerHint: 'Max skill level. Change it if your skill is lower.',
    mobs: 'Results by monster', search: 'Search monster', near: 'Near my level', all: 'All',
    cols: { mob: 'Monster', lv: 'Lv', hp: 'HP', dmg: 'Damage per use', sure: 'Min rolls', avg: 'Avg', acc: 'Hit' },
    hits: '{n} hits', never: 'No', lines: '{n} lines', mobsHit: 'up to {n} mobs',
    accNeed: '{n} accuracy for 100%',
    emptyMobs: 'No monsters match.', needStats: 'Enter level, stats and the attack range (or a weapon) to see results.',
    note: 'Misses, crits, damage over time, Final Attack follow-ups and buff uptime are not included in kill counts. Monster and weapon data come from the MCW client.',
    i: {
      loadingOcr: 'Loading the text reader… (a few seconds the first time)',
      sharing: 'Pick the game window to share.', denied: 'Screen sharing was cancelled.', unsupported: 'This browser can’t share the screen. Use Chrome or Edge on a PC.',
      reading: 'Looking for the stat window…', notFound: 'Couldn’t find the stat window. Open it in game (S), make sure nothing covers it, and try again.',
      done: 'Filled in what was read. Fix any wrong number right in the box.', partial: 'Only some values were read. Fill in the empty boxes.', noDetail: 'Stats read. For attack range, magic and accuracy, press DETAIL in the stat window to expand it and read again.',
      fields: { level: 'Level', str: 'STR', dex: 'DEX', int: 'INT', luk: 'LUK', range: 'Attack range', magic: 'Magic', acc: 'Accuracy', job: 'Job' },
      read: 'read', miss: 'not read',
      skills: { basic: 'Basic attack', power_strike: 'Power Strike', slash_blast: 'Slash Blast', rush: 'Rush', fa_fighter: 'Final Attack (Fighter)', fa_page: 'Final Attack (Page)', fa_spear: 'Final Attack (Spearman)', arrow_blow: 'Arrow Blow', double_shot: 'Double Shot', arrow_bomb: 'Arrow Bomb', fa_bow: 'Final Attack (Hunter)', iron_arrow: 'Iron Arrow', fa_crossbow: 'Final Attack (Crossbowman)', lucky_seven: 'Lucky Seven', drain: 'Drain', double_stab: 'Double Stab', savage_blow: 'Savage Blow', steal: 'Steal', energy_bolt: 'Energy Bolt', magic_claw: 'Magic Claw', fire_arrow: 'Fire Arrow', poison_breath: 'Poison Breath', cold_beam: 'Cold Beam', thunder_bolt: 'Thunder Bolt', holy_arrow: 'Holy Arrow' },
      weapons: { '1h_sword': '1H Sword', '2h_sword': '2H Sword', '1h_axe': '1H Axe', '1h_blunt': '1H Blunt', '2h_axe': '2H Axe', '2h_blunt': '2H Blunt', spear: 'Spear', polearm: 'Polearm', bow: 'Bow', crossbow: 'Crossbow', claw: 'Claw', dagger: 'Dagger', wand: 'Wand', staff: 'Staff' },
      seconds: { fighter: 'Fighter', page: 'Page', spearman: 'Spearman', hunter: 'Hunter', crossbowman: 'Crossbowman', assassin: 'Assassin', bandit: 'Bandit', fp: 'Wizard (F/P)', il: 'Wizard (I/L)', cleric: 'Cleric' },
      weak: 'weak', strong: 'resists', immune: 'immune', undead: 'undead', boss: 'boss'
    }
  }
};

function damageBody(lang) {
  const t = DMG[lang];
  const num = (id, label, attrs = '') => `<label class="dm-field"><span>${label}</span><input id="${id}" type="number" inputmode="numeric" min="0" ${attrs}></label>`;
  return `${pageHead(lang, 'hammer', t.h1, t.lead)}
<div class="wrap dm">
<section class="panel dm-me" aria-labelledby="dm-me-h">
<div class="dm-head"><h2 id="dm-me-h">${t.me}</h2><button type="button" class="btn" id="dm-read">● ${t.read}</button></div>
<p class="muted small">${esc(t.readHint)}</p>
<p id="dm-status" class="dm-status" aria-live="polite"></p>
<ul id="dm-checks" class="dm-checks" hidden></ul>
<div class="dm-grid">
${num('dm-level', t.level, 'max="200"')}
<label class="dm-field"><span>${t.weapon}</span><select id="dm-weapon"></select></label>
<label class="dm-field"><span>${t.second}</span><select id="dm-second"></select></label>
</div>
<div class="dm-grid dm-stats">
${num('dm-str', 'STR')}${num('dm-dex', 'DEX')}${num('dm-int', 'INT')}${num('dm-luk', 'LUK')}
</div>
<div class="dm-grid">
<label class="dm-field dm-range" data-phys><span>${t.range}</span><span class="dm-pair"><input id="dm-min" type="number" inputmode="numeric" min="0" aria-label="min"><b>~</b><input id="dm-max" type="number" inputmode="numeric" min="0" aria-label="max"></span><small>${esc(t.rangeHint)}</small></label>
${num('dm-magic', t.magic, 'data-magic')}
<label class="dm-field"><span>${t.acc}</span><input id="dm-acc" type="number" inputmode="numeric" min="0"><small>${esc(t.accHint)}</small></label>
</div>
<label class="dm-check" data-warrior><input type="checkbox" id="dm-rage"> ${t.rage}</label>
<details class="dm-manual" id="dm-manual" data-phys>
<summary>${t.manual}</summary>
<div class="dm-grid">
<label class="dm-field dm-wide"><span>${t.weaponPick}</span><input id="dm-wsearch" type="search" list="dm-wlist" placeholder="${esc(t.weaponPh)}" autocomplete="off"><datalist id="dm-wlist"></datalist></label>
${num('dm-extra', t.extra)}
${num('dm-mastery', t.mastery, 'max="20"')}
</div>
<p class="muted small" id="dm-estimated"></p>
</details>
</section>
<section class="panel dm-skill" aria-labelledby="dm-skill-h">
<h2 id="dm-skill-h">${t.skill}</h2>
<div class="dm-skills" id="dm-skills" role="radiogroup" aria-labelledby="dm-skill-h"></div>
<p class="muted small" id="dm-heal-note" hidden>${lang === 'ko' ? '힐 데미지는 이 계산기에 넣지 않았어요. 아래 표에서 <b>언데드</b> 표시가 붙은 몬스터가 힐로 잡을 수 있는 대상이에요.' : 'Heal damage is not part of this calculator. Monsters tagged <b>Undead</b> below are the ones Heal can hit.'}</p>
<label class="dm-field dm-power"><span>${t.power}</span><input id="dm-power" type="number" inputmode="numeric" min="1"><small>${esc(t.powerHint)}</small></label>
</section>
<section class="panel dm-out" aria-labelledby="dm-out-h">
<div class="dm-head"><h2 id="dm-out-h">${t.mobs}</h2>
<div class="dm-filter"><input id="dm-mob-q" type="search" placeholder="${esc(t.search)}" autocomplete="off" aria-label="${esc(t.search)}">
<div class="seg" role="group"><button type="button" id="dm-near" aria-pressed="true">${t.near}</button><button type="button" id="dm-all" aria-pressed="false">${t.all}</button></div></div></div>
<div class="dm-table-wrap"><table class="dm-table">
<thead><tr><th>${t.cols.mob}</th><th>${t.cols.lv}</th><th>${t.cols.hp}</th><th>${t.cols.dmg}</th><th>${t.cols.sure}</th><th>${t.cols.avg}</th><th>${t.cols.acc}</th></tr></thead>
<tbody id="dm-rows"><tr class="empty"><td colspan="7">${esc(t.needStats)}</td></tr></tbody>
</table></div>
<p class="muted small">${esc(t.note)}</p>
<p class="muted small">${lang === 'ko' ? `레벨별 사냥터는 <a href="${href(langPath(lang, '/tools/training/'))}">사냥터 찾기</a>와 <a href="${href(langPath(lang, '/guides/leveling-30-70/'))}">30~70레벨 사냥터 가이드</a>에서 볼 수 있어요.` : `For where to train, see the <a href="${href(langPath(lang, '/tools/training/'))}">training spot finder</a>.`}</p>
</section>
</div>
${damageGuide(lang)}
${jsonScript('dm-data', { lang, t: { ...t.i, hits: t.hits, never: t.never, lines: t.lines, mobsHit: t.mobsHit, accNeed: t.accNeed, emptyMobs: t.emptyMobs, needStats: t.needStats, estimated: t.estimated, none: t.none, status: lang === 'ko' ? { upcoming: '11/18 개방 지역', unavailable: '미개방 지역', unplaced: '맵에 없음' } : { upcoming: 'Opens Nov 18', unavailable: 'Unreleased area', unplaced: 'Not on a map' } }, monstersUrl: href(langPath(lang, '/monsters/')), mobsUrl: href('/assets/mobs.json'), weaponsUrl: href('/assets/weapons.json') })}`;
}

// ---------- live market page ----------
// The main price feature: search an item to see its statistics, a 7-day price trend, how listings spread over price bands
// and where to buy it now; next to the live top 10 and the scrolling feed of scanned listings.
const MK = {
  ko: {
    // '글클메 시세' leads again (12/20): with '경매장·' put in front on 12/13, Naver dropped this page for 글클메 시세 within days.
    title: '글클메 시세·경매장: 자유시장 실시간 가격·추이·지금 파는 곳 | GMS Hub',
    desc: '글클메(메이플 클래식 월드) 경매장 대신 쓰는 자유시장 실시간 시세. 아이템 이름으로 검색하면 최저가, 판매 완료 중앙값, 7일 가격 추이, 지금 파는 상점의 채널·방이 바로 나와요.',
    h1: '글클메 실시간 시세',
    lead: '유저들이 스캔한 자유시장 상점을 모아 아이템별 시세를 보여 줘요. 아이템을 검색해 보세요.',
    placeholder: '아이템 이름 (예: 장갑 공격력, 일비, 메탈 완드)',
    stats: { listings: '24시간 매물', shops: '상점', items: '아이템', sold: '판매 확인' },
    scan: '내 화면으로 상점 스캔',
    top: '인기 아이템 TOP 10',
    recent: '방금 올라온 매물',
    pick: '아이템을 검색하거나 순위에서 골라 보세요.',
    noData: '이 아이템은 아직 최근 7일 매물이 없어요. 스캔하면 바로 쌓여요.',
    tiles: { avg: '판매 중 중앙값 (24시간)', low: '최저가 (24시간)', last: '판매 완료 중앙값 (24시간)', count: '최근 7일 매물' },
    trend: '가격 추이 (7일)',
    trendNote: '선은 날짜별 중앙값, 띠는 그날의 최저~최고, 점은 매물 하나하나예요.',
    dist: '가격대 분포',
    distNote: '최근 7일 매물이 어느 가격대에 몰려 있는지 보여 줘요.',
    where: '최근 확인한 판매 매물',
    whereNote: '최근 24시간 안에 확인한 판매 중 매물이에요.',
    sold: '팔림',
    selling: '판매 중',
    listings: '매물',
    soldN: '판매',
    median: '중앙값',
    range: '범위',
    external: '다른 시세 사이트에서 보기',
    loading: '시세를 불러오는 중이에요…', failed: '시세를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.', retry: '다시 시도',
    emptyRank: '최근 24시간 순위 데이터가 없어요.', emptyFeed: '아직 등록된 상점 매물이 없어요.', noMatches: '일치하는 아이템이 없어요. 다른 이름으로 검색해 보세요.',
    refreshed: '갱신', staleData: '갱신 실패 · 이전 데이터를 표시하고 있어요', sample: '표본이 3개 미만이면 시세 참고용으로만 봐 주세요.',
    filterChannel: '모든 채널', filterRoom: '모든 방', sortPrice: '낮은 가격순', sortRecent: '최근 확인순', noOpen: '이 조건에 맞는 최근 판매 매물이 없어요.',
    history: '판매 완료·오래된 매물', stale: '24시간 경과', total: '묶음 총액', priceUnit: '메소', excluded: '극단적인 가격 {n}개는 통계에서 제외했어요.',
    chartSelling: '판매 중 기록', chartSold: '판매 완료 기록', chartEmpty: '선택한 상태의 기록이 없어요.',
    table: { price: '가격', qty: '묶음', seller: '판매자', where: '위치', seen: '본 시각' }
  },
  en: {
    title: 'MapleStory Classic World Auction House & Price Tracker: Live Free Market Prices | GMS Hub',
    desc: 'Live Free Market prices for MapleStory Classic World from shops players scanned: separate asking and sold medians, 7-day trends and recently observed shops (channel and room) for each item.',
    h1: 'Live Market Prices',
    lead: 'Prices from Free Market shops players scanned. Search an item.',
    placeholder: 'Item name (e.g. Gloves Attack, Ilbi, Metal Wand)',
    stats: { listings: 'listings 24h', shops: 'shops', items: 'items', sold: 'seen sold' },
    scan: 'Scan shops from my screen',
    top: 'Top 10 items',
    recent: 'Just listed',
    pick: 'Search an item or pick one from the ranking.',
    noData: 'No listings for this item in the last 7 days yet. Scanning adds them right away.',
    tiles: { avg: 'Asking median (24h)', low: 'Lowest seen (24h)', last: 'Sold median (24h)', count: 'Listings (7 days)' },
    trend: 'Price trend (7 days)',
    trendNote: 'Line: daily median. Band: that day’s lowest to highest. Dots: individual listings.',
    dist: 'Price spread',
    distNote: 'Where the last 7 days of listings sit by price.',
    where: 'Where to buy',
    whereNote: 'Open listings seen in the last 24 hours.',
    sold: 'Sold',
    selling: 'For sale',
    listings: 'listings',
    soldN: 'sold',
    median: 'median',
    range: 'range',
    external: 'See it on other price sites',
    loading: 'Loading prices…', failed: 'Could not load prices. Please try again.', retry: 'Retry',
    emptyRank: 'No ranking data in the last 24 hours.', emptyFeed: 'No shop listings yet.', noMatches: 'No matching items. Try another name.',
    refreshed: 'Updated', staleData: 'Refresh failed · showing previous data', sample: 'Fewer than 3 observations: treat the price as a rough reference.',
    filterChannel: 'All channels', filterRoom: 'All rooms', sortPrice: 'Lowest price', sortRecent: 'Most recent', noOpen: 'No recent open listings match these filters.',
    history: 'Sold and older listings', stale: 'Over 24h old', total: 'Bundle total', priceUnit: 'mesos', excluded: '{n} extreme prices excluded from statistics.',
    chartSelling: 'Asking prices', chartSold: 'Sold prices', chartEmpty: 'No observations for this status.',
    table: { price: 'Price', qty: 'Bundle', seller: 'Seller', where: 'Where', seen: 'Seen' }
  }
};

// The market browser: the item list and the detail panel. The market page shows both; an item page (fixed) shows only
// the detail panel for its item, so the live price, chart, megaphones and listings look the same wherever they open.
function marketBrowser(lang, fixed, placeholder) {
  const t = MK[lang], tr = (ko,en) => lang === 'ko' ? ko : en;
  const stat = (key,label) => `<div><dd id="mk-stat-${key}">–</dd><dt>${label}</dt></div>`;
  // On an item page the list, its filters, the market totals and the contributor board are never shown (CSS hid them),
  // so they wait in an inert <template>: market.js still finds its controls there, and the page text is the item's own.
  const statusTabs = `<div class="mb-status"><p id="mk-status" role="status" aria-label="${esc(t.loading)}"><span class="skel" style="display:inline-block;width:220px;max-width:60vw;height:12px;vertical-align:middle" aria-hidden="true"></span></p><button id="mk-retry" class="btn ghost small-btn" type="button">${tr('새로고침','Refresh')}</button></div>
<div class="mb-tabs" role="tablist" aria-label="${tr('시장 탐색','Browse market')}"><button id="mb-tab-items" role="tab" aria-selected="true" aria-controls="mb-browser" data-view="items">${tr('아이템 시세','Item prices')}</button><button id="mb-tab-listings" role="tab" aria-selected="false" tabindex="-1" aria-controls="mb-browser" data-view="listings">${tr('전체 매물','All listings')}</button></div>
`;
  // Owner 2026-12-22: the shops sit above the prices as one closed bar; a tap opens the whole section in place.
  const shopsFold = `<details class="mks-fold" id="mks-fold"><summary><span class="mks-fold-t">${navIcon('shop',20)} <span data-mks-title>${tr('스캔 상점','Scanned shops')}</span> <b data-mks-count></b></span><span class="mks-fold-names" data-mks-names translate="no"></span></summary><section class="mk-shops" id="mk-shops" hidden data-place="market" data-scan="${esc(href(langPath(lang, '/tools/scan/')))}" data-api="${esc(config.voteApi)}" data-trade="${href(langPath(lang, '/trade/'))}" aria-label="${tr('상점 스캔으로 올라온 상점','Shops from Shop Scan')}"></section></details>
`;
  const browser = `<section class="panel mb-browser" id="mb-browser" role="tabpanel" aria-labelledby="mb-tab-items">
<form class="mb-search" role="search"><label for="mk-q">${tr('아이템 검색','Search items')}</label><div><input type="search" id="mk-q" placeholder="${tr('아이템 검색','Find item')}" data-ai-ph="${esc(tr('머쉬AI에게 물어보세요: 노목 공5 얼마? 장공 10퍼 제일 싼 곳?', 'Ask Mushie AI: Work Gloves 5 attack price? Cheapest Gloves Attack 10%?'))}" autocomplete="off"><label class="ask-switch" title="${esc(tr('머쉬AI 켜기·끄기: 같은 옵션 시세·파는 곳·몬스터·퀘스트·사냥터', 'Turn Mushie AI on or off: option prices, sellers, monsters, quests, training'))}"><input type="checkbox" role="switch" data-mk-ask><span class="ask-switch-track" aria-hidden="true"><i></i></span><span class="ask-switch-label">${tr('머쉬AI', 'Mushie AI')}</span></label><button id="mb-clear-search" class="btn ghost small-btn" type="button">${tr('지우기','Clear')}</button><button type="submit" class="ask-send" hidden>${tr('물어보기','Ask')}</button></div></form>
<div class="ask-lab-out mk-ask-out" data-mk-ask-out aria-live="polite" hidden></div><p class="ask-lab-left mk-ask-left" data-mk-ask-left hidden></p>
<div id="mb-mine" class="mb-mine" hidden aria-label="${tr('관심 아이템과 최근 본 아이템','Wishlist and recently viewed items')}"></div>
<div class="mb-categories" id="mb-categories" role="group" aria-label="${tr('아이템 분류','Item category')}">${[['all','전체','All'],['scroll','주문서','Scrolls'],['weapon','무기','Weapons'],['equip','장비','Equips'],['stars','표창','Stars'],['cash','캐시','Cash'],['other','소비·기타','Use & other'],['npc','NPC 판매 이득','Better sold to NPC']].map(([id,ko,en])=>`<button type="button" data-category="${id}" aria-pressed="${id==='all'}">${tr(ko,en)}</button>`).join('')}</div><div class="hub-controls"><label class="mb-class">${tr('직업','Class')} <select id="mb-class">${[['','모든 직업','All classes'],['warrior','전사 전체','All warriors'],['fighter','파이터','Fighter'],['page','페이지','Page'],['spearman','스피어맨','Spearman'],['magician','마법사','Magician'],['bowman','궁수 전체','All bowmen'],['hunter','헌터','Hunter'],['crossbowman','석궁사수','Crossbowman'],['thief','도적 전체','All thieves'],['assassin','어쌔신','Assassin'],['bandit','시프','Bandit']].map(([v,ko,en])=>`<option value="${v}">${tr(ko,en)}</option>`).join('')}</select></label>
<div class="mb-item-controls" id="mb-item-controls" hidden><label><input type="checkbox" id="mb-favorites"> ${tr('관심 아이템만','Wishlist only')}</label><label>${tr('정렬','Sort')} <select id="mb-item-sort"><option value="sales">${tr('거래 많은 순','Most traded')}</option><option value="active">${tr('판매 매물 많은 순','Most asking listings')}</option><option value="rising">${tr('24시간 많이 오른 순','Biggest 24h rise')}</option><option value="falling">${tr('24시간 많이 내린 순','Biggest 24h drop')}</option><option value="low">${tr('최저가 낮은 순','Lowest ask')}</option><option value="price">${tr('중앙값 낮은 순','Lowest median')}</option><option value="recent">${tr('최근 확인순','Recently seen')}</option><option value="name">${tr('이름순','Name')}</option></select></label></div>
</div><details id="mb-list-controls" class="mb-filter-box"><summary>${tr('필터','Filters')} <small id="mb-filter-count">${tr('판매자 · 채널 · 방 · 상태 · 정렬','Seller · channel · room · status · sort')}</small></summary><div class="mb-list-controls"><label>${tr('판매자','Seller')}<input type="search" id="mb-seller" maxlength="13" placeholder="${tr('닉네임 검색','Search nickname')}"></label><label>${tr('채널','Channel')}<select id="mb-channel"><option value="">${t.filterChannel}</option>${Array.from({length:40},(_,i)=>`<option value="${i+1}">CH ${i+1}</option>`).join('')}</select></label><label>${tr('자유시장 방','Free Market room')}<select id="mb-room"><option value="">${t.filterRoom}</option>${Array.from({length:40},(_,i)=>`<option value="${i+1}">FM ${i+1}</option>`).join('')}</select></label><label>${tr('상태','Status')}<select id="mb-state"><option value="open">${tr('판매 중 · 최근 24시간','Asking · last 24h')}</option><option value="all">${tr('전체 기록','All records')}</option><option value="sold">${tr('판매 완료 표시','Marked sold')}</option><option value="stale">${tr('24시간 경과','Over 24h old')}</option></select></label><label>${tr('정렬','Sort')}<select id="mb-list-sort"><option value="recent">${t.sortRecent}</option><option value="price">${t.sortPrice}</option><option value="high">${tr('높은 가격순','Highest price')}</option></select></label></div></details>
<div id="mb-report-controls" hidden><label>${tr('제보 종류','Report type')} <select id="mb-report-kind"><option value="">${tr('전체','All')}</option><option value="selling">${tr('판매가','Asking')}</option><option value="sold">${tr('판매 완료','Sold')}</option><option value="buying">${tr('구매 희망','Buying')}</option></select></label></div>
<div id="mb-range" hidden><label>${tr('조회 기간','Time range')} <select id="mb-days"><option value="7">${tr('최근 7일','Last 7 days')}</option><option value="1">${tr('최근 24시간','Last 24 hours')}</option><option value="30">${tr('최근 30일','Last 30 days')}</option></select></label></div>
<div id="mb-summary" class="mb-summary" hidden aria-label="${tr('검색한 아이템 시세 요약','Price summary for the search')}"></div><p class="muted note" id="mb-list-note"></p><p id="mb-count" role="status" class="muted note"></p><div class="mb-refresh-bar" id="mb-list-refresh" hidden><span id="mb-list-at"></span><button type="button" class="mb-reload" data-refresh-list><svg class="mb-reload-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"/></svg>${tr('새로고침','Refresh')}</button></div><div id="mb-results" aria-busy="true"><ul class="skel-wrap skel-offers skel-list" aria-label="${t.loading}">${'<li><span class="skel" style="width:28px;height:28px;border-radius:8px"></span><span class="skel" style="width:34%;height:14px"></span><span class="skel" style="width:16%;height:14px;margin-left:auto"></span></li>'.repeat(10)}</ul></div><div id="mb-pagination" class="mb-pagination"></div><div class="mb-ad-mid" id="mb-ad-mid">${AD_MID}</div></section>
`;
  const ct = `<dialog class="mb-shop ct-modal" data-ct-modal aria-label="${lang === 'ko' ? '기여자 순위' : 'Top contributors'}">${contributorsBody(lang, true)}</dialog>`;
  const foot = `<div class="mk-foot"><div class="mk-bar"><dl class="mk-stats">${stat('open',tr('최근 판매 매물','Recent asking listings'))}${stat('shops',tr('상점','Shops'))}${stat('items',tr('아이템 · 7일','Items · 7d'))}${stat('records',tr('매물 기록 · 7일','Listing records · 7d'))}</dl><a class="btn small-btn" href="${href(langPath(lang, '/tools/scan/'))}">${t.scan}</a></div>
${collectionStatus(lang)}</div>`;
  return `<div class="${fixed ? 'mk market-browser mb-single' : 'wrap mk market-browser'}">
${fixed ? '' : shopsFold + plusTeaser(lang, 'market', true) + statusTabs}<div class="mb-workspace" id="mb-workspace">${fixed ? '' : browser}<section id="mk-detail" class="panel mb-detail"${fixed ? '' : ' hidden'} aria-label="${tr('선택한 아이템','Selected item')}">${placeholder || ''}</section></div>
${fixed ? '<div class="mb-ad-mid" id="mk-ad-item"><!--ad-item--></div>' : ''}
${fixed ? openShopsBox(lang, 'item', true, fixed) : ''}
<dialog id="mb-shop" class="mb-shop"><div id="mb-shop-body"></div></dialog>
${fixed ? '' : ct}
${fixed ? `<template id="mb-offstage">${statusTabs}${browser}${ct}${foot}</template>` : foot}
</div>
${jsonScript('mk-data', { ...{ lang, api: config.voteApi, itemsUrl: href(`/assets/items.json?v=${BUILD_DATE}-c`), t, itemBase: href(langPath(lang, '/items/')), itemLink: IT[lang].pageLink, sellUrl: href(langPath(lang, '/tools/sell/')), itemPages: PRICED.map((i) => i.id), itemPaths: Object.fromEntries(PRICED.map((i) => [i.id, href(langPath(lang, itemPath(i)))])), alerts: config.alerts && config.vapidPublic ? { key: config.vapidPublic, sw: href('/sw.js') } : null }, ...(fixed ? { fixed, itemPages: [], itemPaths: {} } : {}) })}`;
}
// Plus deal-radar card on the busiest price pages (owner, 2026-12-03: "플러스 유입이 너무 없어"). The text works without
// scripts; assets/plus-analytics.js fills the live numbers from the worker's public /plus/summary (counts only, no
// listing detail) and counts views and clicks per place (?from= and data-plus-source, listed in plus-metrics SOURCES).
// bar: one line above the prices. The 12/15 redesign had moved the market card under the list, and Plus views fell from
// 1,000+ to about 90 a day.
function plusTeaser(lang, from, bar = false) {
  const ko = lang === 'ko';
  return `<a class="plus-teaser${bar ? ' is-bar' : ''}" href="${href(langPath(lang, '/plus/'))}?from=${from}" data-plus-teaser data-plus-view="impression" data-plus-click="click" data-plus-source="${from}"><span class="pt-badge" aria-hidden="true">⚡</span><span class="pt-main"><span class="pt-kicker">${ko ? '급매 레이더 · Plus' : 'Deal radar · Plus'}</span><b data-pt-line>${ko ? '시세보다 20% 이상 싸게 올라온 매물을 골라 줘요' : 'Listings at least 20% under the going price, picked out for you'}</b><small data-pt-sub>${ko ? '다른 판매자 최저가보다 20% 이상 낮은 매물만 모아요' : 'Only listings 20%+ under other sellers\' lowest asks'}</small>${bar ? '' : plusPerks(ko, 'pt-perks')}</span><span class="pt-go">${ko ? '급매 보기' : 'See deals'} →</span></a>`;
}

function marketBody(lang) {
  const t = MK[lang], tr = (ko,en) => lang === 'ko' ? ko : en;
  return `<section class="wrap mb-page-head"><h1>${spriteSvg('coin',28)} ${t.h1}</h1><p>${tr('아이템을 검색하세요. 팔린 가격과 지금 파는 상점의 채널·방이 나와요.', 'Look up an item for sold prices, sellers, channels and rooms.')}</p><p class="mb-head-actions"><a class="btn mb-scan-cta" href="${href(langPath(lang, '/tools/scan/'))}" data-scan-cta="market-head">${navIcon('shop',20)} ${tr('내 상점 올리기', 'List my shop')}</a><a class="btn ghost" href="${href(langPath(lang, '/tools/market/today/'))}">${tr('오늘의 시세 리포트', "Today's price report")}</a><a class="btn ghost" href="${href(langPath(lang, '/tools/sell/'))}">${tr('팔릴 가격 계산기', 'Price that sells')}</a><a href="#mk-shops" class="btn ghost">${tr('상점 보기','Browse shops')}</a><button type="button" class="btn ghost" data-ct-open>🏆 ${tr('기여자 순위', 'Top contributors')}</button></p></section>
${marketBrowser(lang, 0)}
<div class="wrap">${marketAnswer(lang)}</div>
${marketSnapshot(lang)}
${marketSold(lang)}
${marketAuctionFaq(lang)}
${marketGuide(lang)}`;
}

// "글클메 경매장" (owner 2026-12-13: put auction-house words in SEO). Google/Naver autocomplete: 글클메 경매장, 글클메 경매장
// 사이트, 메이플 클래식 경매장, 글로벌 클래식 메이플 경매장. The game has no auction house; the answer says so and points to
// what this page does instead. Visible text plus FAQPage data (built in the HTML, readable without scripts).
const AUCTION_FAQ = {
  ko: [
    ['글클메에 경매장이 있나요?', '없어요. 글클메(메이플 클래식 월드)는 옛날 메이플처럼 자유시장 개인 상점에서만 사고팔아요. 이 페이지가 자유시장 상점 매물을 아이템별로 모아 두니까, 경매장처럼 아이템 이름으로 검색해서 최저가와 파는 곳(채널·방)을 바로 찾으세요.'],
    ['글클메 경매장 사이트는 어디예요?', '여기 GMS Hub 실시간 시세를 쓰세요. 위 검색창에 아이템 이름을 넣으면 지금 파는 매물이 싼 순서로 나오고, 판매자 이름을 눌러 상점 위치를 보고 귓말을 복사할 수 있어요. 갖고 싶은 아이템은 가격 알림을 걸어 두면 원하는 값 아래로 올라올 때 알려 드려요.'],
    ['경매장처럼 내 물건을 올려서 팔려면 어떻게 해요?', '자유시장에 상점을 열고 상점 스캔으로 화면을 한 번 공유하세요. 홈과 시세 페이지에는 상점이 7일 동안 떠요. 디스코드 #지금-열린-상점 채널에는 최근 24시간 안에 스캔한 상점만 떠요. 값은 팔릴 가격 계산기로 정하고, 판매 알림을 켜면 팔렸을 때 디스코드 DM이 와요.'],
    ['경매장 시세는 얼마나 정확해요?', '판매 중 값과 팔린 값을 따로 보여 줘요. 실제로 손에 쥐는 값은 판매 완료 중앙값에 가까워요. 매물이 적은 아이템은 7일 가격 추이와 매물 하나하나의 점을 같이 보고 값을 정하세요.'],
  ],
  en: [
    ['Is there an auction house in MapleStory Classic World?', 'No. Like old-school MapleStory, Classic World trades only through player shops in the Free Market. This page gathers those shop listings by item, so you can search an item like an auction house and see the lowest price and where it is sold (channel and room).'],
    ['What can I use as a MapleStory Classic auction house site?', 'Use GMS Hub live prices. Type an item name above to list what is on sale now, cheapest first; open a seller to see the shop location and copy a whisper. Set a price alert to hear when an item is listed under your price.'],
    ['How do I list my items like on an auction house?', 'Open a shop in the Free Market and share your screen once with Shop Scan. Your booth stays on the market and home pages for 7 days. Discord’s #open-shops channel shows scans from the last 24 hours. Pick a price with the sell price check, and turn on sale alerts for a Discord DM when something sells.'],
    ['How accurate are these prices?', 'Asking and sold prices are shown apart; what you actually get is close to the sold median. For items with few listings, read the 7-day trend and the individual listing dots before you set a price.'],
  ],
};
function marketAuctionFaq(lang) {
  const qa = AUCTION_FAQ[lang] || AUCTION_FAQ.en;
  return `<section class="wrap prose guide mk-auction"><h2>${lang === 'ko' ? '글클메 경매장, 여기서 찾으세요' : 'MapleStory Classic auction house: use this page'}</h2>
${qa.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}</section>`;
}

// The live list above is drawn in the browser, so the page's own HTML used to name no item at all (Search Console,
// 28 days to 2026-11-16: 50 impressions for the most used page). This block is built from the nightly market report:
// the 30 most listed items with their asking prices, readable without running any script.
function marketSnapshot(lang) {
  const R = MARKET_REPORT;
  if (!R?.listed?.length) return '';
  const ko = lang === 'ko', byId = new Map(itemsData.items.map((i) => [i.id, i]));
  const nf = (n) => Number(n).toLocaleString(ko ? 'ko' : 'en-US');
  const mesos = (n) => `<span translate="no">${ko ? (n >= 1e8 ? `${+(n / 1e8).toFixed(2)}억` : n >= 1e4 ? `${+(n / 1e4).toFixed(n >= 1e6 ? 0 : 1)}만` : nf(n)) : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : nf(n)}</span>`;
  const market = href(langPath(lang, '/tools/market/'));
  const rows = R.listed.map((r) => ({ ...r, i: byId.get(r.item) })).filter((r) => r.i);
  const day = (R.updated || BUILD_DATE).slice(0, 10);
  return `<section class="wrap panel mb-snapshot"><h2>${ko ? '지금 매물이 많은 아이템과 시세' : 'Most listed items and their prices'} <small class="muted" translate="no">${esc(day)}</small></h2>
<p class="muted small">${ko ? `자유시장에 매물이 가장 많은 아이템 ${rows.length}개의 판매가 중앙값과 최저가예요. 이름을 누르면 그 아이템의 시세·드랍 정보와 최신 매물, 채널·방을 확인할 수 있어요.` : `The ${rows.length} items with the most Free Market listings, with their median and lowest asking price. Open an item to see its prices, drops and live listings with channels and rooms.`} <a href="${href(langPath(lang, '/tools/market/today/'))}">${ko ? '오늘의 시세 · 맥박 보기' : "Today's prices & pulse"}</a></p>
<ul class="mt-said">${rows.map((r) => `<li><a class="mt-item" href="${ITEM_PAGE_IDS.has(r.i.id) ? href(langPath(lang, itemPath(r.i))) : `${market}?item=${r.i.id}`}"><img src="https://maplestory.io/api/MCW/3.1/item/${r.i.id}/icon" width="28" height="28" alt="" loading="lazy"><span>${esc(ko && r.i.ko ? r.i.ko : r.i.en)}</span></a><small>${ko ? '중앙값' : 'median'} ${mesos(r.median)} · ${ko ? '최저' : 'low'} ${mesos(r.low)} · ${ko ? `매물 ${nf(r.open)}` : `${nf(r.open)} listed`}</small></li>`).join('')}</ul></section>`;
}

// Most sold items over the price window (item-prices.json "stats": [records, shops, sold, soldMedian, typicalDay]), as a
// plain table: search engines read the item names and prices for "글클메 시세 / 메이플 클래식 시세" without any script.
// Most sold items (shared by the sold table, the page-head answer line and llms.txt).
function soldTop(n = 20) {
  const st = itemPrices.stats || {}, byId = new Map(itemsData.items.map((i) => [i.id, i]));
  return Object.entries(st).map(([id, a]) => ({ i: byId.get(+id), sold: a[2] || 0, soldMedian: a[3], shops: a[1] || 0, p: itemPrices.prices?.[id] }))
    .filter((r) => r.i && r.sold >= 3 && r.soldMedian).sort((a, b) => b.sold - a.sold || b.shops - a.shops || a.i.id - b.i.id).slice(0, n);
}
// Answer first (ChatGPT sends most of its visitors to this page, 2026-12-15): the page head names today's sold prices of
// the five most sold items in plain text, so an assistant reading only the top of the HTML can quote real numbers.
function marketAnswer(lang) {
  const rows = soldTop(5);
  if (rows.length < 5) return '';
  const ko = lang === 'ko', day = String(itemPrices.updated || BUILD_DATE).slice(0, 10);
  const m = (n) => ko ? (n >= 1e8 ? `${+(n / 1e8).toFixed(2)}억` : n >= 1e4 ? `${+(n / 1e4).toFixed(n >= 1e6 ? 0 : 1)}만` : n.toLocaleString('ko')) : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : String(n);
  const list = rows.map((r) => `${esc(ko && r.i.ko ? r.i.ko : r.i.en)} <b translate="no">${m(r.soldMedian)}</b>`).join(' · ');
  return `<p class="mb-answer"><span translate="no">${esc(day)}</span> ${ko ? '기준 최근 7일 팔린 가격' : 'sold prices, last 7 days'}: ${list} <a href="#most-sold">${ko ? '20개 전체 보기' : 'See all 20'}</a></p>`;
}
function marketSold(lang) {
  const st = itemPrices.stats || {};
  const ko = lang === 'ko', byId = new Map(itemsData.items.map((i) => [i.id, i]));
  const nf = (n) => Number(n).toLocaleString(ko ? 'ko' : 'en-US');
  const mesos = (n) => n == null ? '—' : `<span translate="no">${ko ? (n >= 1e8 ? `${+(n / 1e8).toFixed(2)}억` : n >= 1e4 ? `${+(n / 1e4).toFixed(n >= 1e6 ? 0 : 1)}만` : nf(n)) : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}m` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}k` : nf(n)}</span>`;
  const market = href(langPath(lang, '/tools/market/'));
  const rows = soldTop(20);
  if (rows.length < 5) return '';
  const day = String(itemPrices.updated || BUILD_DATE).slice(0, 10);
  const link = (i) => ITEM_PAGE_IDS.has(i.id) ? href(langPath(lang, itemPath(i))) : `${market}?item=${i.id}`;
  return `<section class="wrap panel mb-sold" id="most-sold"><h2>${ko ? '많이 팔린 아이템 시세 (최근 7일)' : 'Most sold items and their prices (last 7 days)'} <small class="muted" translate="no">${esc(day)}</small></h2>
<p class="muted small">${ko ? '글클메 자유시장에서 최근 7일 동안 팔린 것으로 확인된 매물이 많은 순서예요. 팔린 가격은 실제로 팔린 매물의 중앙값이고, 판매 중 가격은 지금 올라와 있는 매물의 중앙값이에요. 팔 때는 팔린 가격에 맞추면 빨리 나가요.' : 'Items with the most listings confirmed sold in the last 7 days. Sold is the median of listings that actually sold; asking is the median of what is up now. Price near the sold figure to sell fast.'}</p>
<div class="table-wrap"><table class="data"><thead><tr><th>${ko ? '아이템' : 'Item'}</th><th>${ko ? '팔린 가격' : 'Sold'}</th><th>${ko ? '판매 중' : 'Asking'}</th><th>${ko ? '7일 판매' : 'Sold (7d)'}</th></tr></thead><tbody>${rows.map((r) => `<tr><td><a href="${link(r.i)}">${esc(ko && r.i.ko ? r.i.ko : r.i.en)}</a></td><td>${mesos(r.soldMedian)}</td><td>${mesos(r.p?.selling?.median ?? null)}</td><td translate="no">${nf(r.sold)}</td></tr>`).join('')}</tbody></table></div>
<p class="muted small"><a href="${href(langPath(lang, '/tools/sell/'))}">${ko ? '내 아이템 팔릴 가격 계산하기' : 'Work out a price that sells'}</a> · <a href="${href(langPath(lang, '/tools/market/today/'))}">${ko ? '오늘의 시세 리포트' : "Today's price report"}</a></p></section>`;
}

// "Drop rate" visitors mostly want to know which monster drops an item (Clarity: half of them went straight back), so the
// page opens with a drop finder over the player-reported drop lists; the odds calculator follows.
function dropFinder(lang) {
  const ko = lang === 'ko';
  const mobs = MONSTERS.monsters.filter((m) => m.status === 'active').sort((a, b) => a.lv - b.lv);
  const mobIdx = new Map(mobs.map((m, i) => [m.id, i]));
  const byId = new Map(itemsData.items.map((i) => [i.id, i]));
  const items = [...DROP_INDEX.entries()]
    .map(([id, rows]) => [byId.get(id), rows.filter(({ m }) => mobIdx.has(m.id))])
    .filter(([i, rows]) => i && rows.length)
    .map(([i, rows]) => [i.ko || i.en, i.en, ITEM_PAGE_IDS.has(i.id) ? href(langPath(lang, itemPath(i))) : href(langPath(lang, `/tools/market/?item=${i.id}`)),
      rows.sort((a, b) => a.m.lv - b.m.lv).map(({ m, confidence }) => [mobIdx.get(m.id), confidence === 'repeated' ? 1 : 0]), i.id]);
  const examples = itemsData.items.filter((i) => DROP_INDEX.has(i.id) && priceOf(i)).sort((a, b) => (priceOf(b).n || 0) - (priceOf(a).n || 0)).slice(0, 4);
  return `<section class="panel drop-finder" id="drop-finder" aria-labelledby="df-title">
<h2 id="df-title">${ko ? '이 아이템, 어떤 몬스터가 떨어뜨려요?' : 'Which monster drops it?'}</h2>
<label class="df-search">${ko ? '아이템 이름' : 'Item name'}<input type="search" id="df-q" autocomplete="off" placeholder="${ko ? '예: 장갑 공격력 주문서, 미스릴 원석' : 'e.g. Gloves Attack Scroll, Mithril Ore'}"></label>
<p class="df-examples">${examples.map((i) => `<button type="button" class="chip" data-q="${esc(itemName(lang, i))}">${esc(itemName(lang, i))}</button>`).join('')}</p>
<div id="df-results" aria-live="polite"></div>
<p class="muted small">${ko ? '몬스터 목록은 플레이어 제보예요.' : 'Monster lists come from player reports.'} <a href="${href(langPath(lang, '/monsters/'))}">${ko ? '몬스터 도감' : 'Monster database'}</a> · <a href="${href(langPath(lang, '/bosses/'))}">${ko ? '보스 드랍' : 'Boss drops'}</a></p>
${jsonScript('drop-index', { items, mobs: mobs.map((m) => { const l = (m.locations || []).filter((x) => x.availability === 'open').sort((x, y) => (y.count || 0) - (x.count || 0))[0]; return [m.ko || m.en, m.en, m.lv, href(langPath(lang, monsterPath(m))), m.id, l ? [l.ko || l.en, l.en] : null]; }),
  t: ko ? { more: '외 {n}종', none: '그 이름으로 드랍 제보가 있는 아이템이 없어요. 더 짧게 검색해 보세요.', repeated: '반복 제보', found: '{n}개 아이템' } : { more: '+{n} more', none: 'No reported drops for that name. Try a shorter name.', repeated: 'Repeated reports', found: '{n} items' } })}
</section>`;
}
// What the drop finder answers, written into the page for search engines and no-JS visitors (2026-12-11: players on the
// community board keep asking where an item comes from, and item pages stay out of search during the AdSense review).
// The 40 items traded most in the last 7 days that a monster drops, each with its lowest-level droppers and a map.
function dropTable(lang) {
  const ko = lang === 'ko';
  const active = (m) => m.status === 'active';
  const rows = itemsData.items
    .map((i) => ({ i, mobs: (DROP_INDEX.get(i.id) || []).map(({ m }) => m).filter(active).sort((a, b) => a.lv - b.lv), n: STATS[i.id]?.[0] || 0 }))
    .filter(({ i, mobs, n }) => mobs.length && n > 0 && i.cat !== 'Quest')
    .sort((a, b) => b.n - a.n)
    .slice(0, 40);
  if (!rows.length) return '';
  const mapOf = (m) => { const open = (m.locations || []).filter((l) => l.availability === 'open').sort((x, y) => (y.count || 0) - (x.count || 0)); const l = open[0]; return l ? (ko ? l.ko || l.en : l.en) : ''; };
  const link = (i) => (ITEM_PAGE_IDS.has(i.id) ? href(langPath(lang, itemPath(i))) : href(langPath(lang, `/tools/market/?item=${i.id}`)));
  const body = rows.map(({ i, mobs }) => {
    const short = itemSeoName(lang, i), full = itemName(lang, i);
    const seen = new Set(); // Junior Boogie has two monster ids with one name: one mention is enough
    const uniq = mobs.filter((m) => { const k = monsterName(m, lang); return seen.has(k) ? false : seen.add(k); });
    const who = uniq.slice(0, 3).map((m) => `<a href="${href(langPath(lang, monsterPath(m)))}">${esc(monsterName(m, lang))}</a> (Lv. ${m.lv})`).join(', ') + (uniq.length > 3 ? (ko ? ` 외 ${uniq.length - 3}종` : ` +${uniq.length - 3} more`) : '');
    return `<tr><td><a href="${link(i)}">${esc(short)}</a>${!short.includes(full) && !(ko && /[A-Za-z]/.test(full)) ? `<br><small class="muted">${esc(full)}</small>` : ''}</td><td>${who}</td><td>${esc(mapOf(mobs[0]))}</td></tr>`;
  }).join('');
  return `<section class="drop-where">
<h2>${ko ? '많이 찾는 아이템, 어디서 나와요?' : 'Where do the most traded items drop?'}</h2>
<p>${ko ? `최근 7일 자유시장에서 많이 거래된 아이템 중 몬스터가 떨어뜨리는 40개예요. 레벨이 낮은 몬스터부터 적었고, 맵은 첫 번째 몬스터가 가장 많이 나오는 곳이에요. 여기 없는 아이템은 위 검색창에 이름을 넣으면 나와요. (${BUILD_DATE} 기준)` : `The 40 items traded most on the Free Market in the last 7 days that a monster drops, lowest-level monster first. The map is where the first monster spawns most. For anything else, type its name in the search box above. (As of ${BUILD_DATE})`}</p>
<div class="table-wrap"><table class="data"><thead><tr><th>${ko ? '아이템' : 'Item'}</th><th>${ko ? '떨어뜨리는 몬스터' : 'Dropped by'}</th><th>${ko ? '많이 나오는 맵' : 'Best map'}</th></tr></thead><tbody>${body}</tbody></table></div>
<p class="muted small">${ko ? '드랍 목록은 플레이어 제보로 만들어요. 드랍 확률은 게임에서 공개하지 않아서 넣지 않았어요. 몇 마리 잡아야 나올지는 아래 확률 계산기로 계산해요.' : 'Drop lists come from player reports. The game does not publish drop rates, so none are shown. Use the odds calculator below to see how many kills a given rate takes.'}</p>
</section>`;
}
function dropBody(lang) {
  const t = T[lang];
  const rows = drops.entries.length
    ? drops.entries
        .map(
          (d) => `<tr data-rate="${esc(d.rate)}" data-search="${esc(`${d.monster} ${d.item}`.toLowerCase())}" tabindex="0">
<td>${esc(d.monster)}</td><td>${esc(d.item)}</td><td>${esc(d.rate)}%</td><td>${esc(d.note || '')}</td></tr>`
        )
        .join('')
    : `<tr><td colspan="4" class="muted">${t.dbEmpty}</td></tr>`;
  return `${pageHead(lang, 'bag', t.dropH1, t.dropLead)}
<div class="wrap">
${dropFinder(lang)}
<div class="tool-layout">
<form id="drop-form" class="panel form">
<label>${t.rateInput}<input type="number" name="rate" value="1" min="0.0001" max="100" step="any" required><small>${esc(t.rateHint)}</small></label>
<label>${t.killsInput}<input type="number" name="kills" value="100" min="1" step="1" required></label>
<button type="submit" class="btn">${t.calc}</button>
</form>
<div class="panel results" id="drop-results" aria-live="polite">
<div class="stat big"><span>${t.resAtLeastOne}</span><strong data-k="p">—</strong></div>
<div class="stats">
<div class="stat"><span>${t.resExpected}</span><strong data-k="exp">—</strong></div>
<div class="stat"><span>${t.resNeed50}</span><strong data-k="n50">—</strong></div>
<div class="stat"><span>${t.resNeed90}</span><strong data-k="n90">—</strong></div>
<div class="stat"><span>${t.resNeed99}</span><strong data-k="n99">—</strong></div>
</div>
</div>
</div>
${dropTable(lang)}
<section id="boxes">
<h2>${t.boxHeading}</h2>
<p class="muted">${esc(t.boxLead)}</p>
<nav class="chips box-tabs" role="tablist">${boxes.boxes
    .map((bx, i) => `<button type="button" class="chip" role="tab" data-box="${bx.id}" aria-selected="${i === 0}">${esc(bx.name)}</button>`)
    .join('')}</nav>
${boxes.boxes
  .map(
    (bx, i) => `<div class="box-panel" data-box-panel="${bx.id}"${i === 0 ? '' : ' hidden'}>
${bx.tables
  .map(
    (tb) => `<h3>${esc(tb.title)}${tb.phase === 'upcoming' ? ` <span class="badge-game">${t.boxUpcoming}</span>` : ''}</h3>
${tb.phase === 'upcoming' && bx.effective ? `<p class="muted small">${esc(bx.effective)}</p>` : ''}
<div class="table-wrap"><table class="data clickable box-table"><thead><tr><th>${t.colItem}</th><th>${t.colChance}</th></tr></thead><tbody>${tb.items
      .map((it) => `<tr data-rate="${it.rate}" data-search="${esc(it.name.toLowerCase())}" tabindex="0"><td>${esc(it.name)}</td><td>${it.rate}%</td></tr>`)
      .join('')}</tbody></table></div>`
  )
  .join('')}
</div>`
  )
  .join('')}
<p class="muted small">${esc(boxes.note[lang])} · ${t.dataUpdated}: ${esc(boxes.updated)}</p>
</section>
<section>
<h2>${t.monsterHeading}</h2>
<p class="muted">${esc(t.monsterNote)}</p>
${drops.entries.length
  ? `<p class="muted">${esc(t.dbLead)}</p>
<input id="db-search" class="search-small" type="search" placeholder="${esc(t.dbSearch)}" aria-label="${esc(t.dbSearch)}">
<div class="table-wrap"><table class="data clickable" id="drop-db"><thead><tr><th>${t.colMob}</th><th>${t.colItem}</th><th>${t.colRate}</th><th>${t.colNote}</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="muted small">${t.dataUpdated}: ${esc(drops.updated)}</p>`
  : // An empty table read as a broken feature; until a sourced rate exists, point to where drop lists live and to the calculator.
    `<p>${lang === 'ko' ? `아직 확인된 몬스터 드랍률은 없어요. 대신 <a href="${href(langPath(lang, '/monsters/'))}">몬스터 도감</a>에서 몬스터 ${MONSTERS.monsters.length}종의 드랍 아이템 목록을 볼 수 있어요. 다른 곳에서 확인한 확률을 위 계산기에 넣으면 몇 마리를 잡아야 하는지 바로 나와요.` : `No sourced monster drop rates yet. The <a href="${href(langPath(lang, '/monsters/'))}">monster database</a> lists the reported drops of ${MONSTERS.monsters.length} monsters; put a rate you trust into the calculator above to see how many kills it takes.`}</p>
<h3>${lang === 'ko' ? '파밍하러 많이 가는 몬스터의 드랍 목록' : 'Drop lists of monsters players farm'}</h3>
<ul class="monster-routes">${MONSTERS.monsters.filter((m) => MONSTER_NOTES.notes[m.id]?.drops?.length).sort((a, b) => a.lv - b.lv).slice(0, 12).map((m) => `<li><a href="${href(langPath(lang, monsterPath(m)))}#monster-drops"><img class="mob-sprite" src="${href(`/assets/monsters/${m.id}.gif`)}" width="32" height="32" alt="" loading="lazy"><strong>${esc(monsterName(m, lang))}</strong><small>Lv. ${m.lv}</small></a></li>`).join('')}</ul>`}
</section>
<section>
<h2>${t.formulaHeading}</h2>
<ul class="notes">${t.formula.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
</section>
${dropGuide(lang)}
${nextSteps({ lang, place: 'drop-rate', links: [
  pageStep(lang, '/monsters/', 'slime', ['몬스터 도감', 'Monster database'], ['몬스터마다 드랍 목록과 나오는 맵', 'What each monster drops and where it spawns'], 'monsters'),
  pageStep(lang, '/tools/meso-farm/', 'coin', ['메소벌이 사냥터', 'Meso farming spots'], ['드랍템 시세로 고른 돈 되는 사냥터', 'Spots ranked by what their drops sell for'], 'meso-farm'),
  pageStep(lang, '/tools/scroll/', 'scroll', ['주문서 계산기', 'Scroll calculator'], ['주문서 몇 장이면 붙는지, 비용까지', 'How many scrolls until one passes, and the cost'], 'scroll'),
  pageStep(lang, '/tools/market/', 'shop', ['실시간 시세', 'Live market'], ['노리는 드랍템이 지금 얼마에 팔리는지', 'What the drop you are after sells for now'], 'market')] })}
</div>
${jsonScript('i18n', { lang, times: t.times })}`;
}

// ---------- tool guides ----------
// Worked examples are computed from the data files, so the prose stays in step with the tables.

const pct = (x, lang, digits = 1) => `${new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(x * 100)}%`;
const choose = (n, k) => {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
};
const atLeast = (n, p, k) => {
  let sum = 0;
  for (let i = k; i <= n; i++) sum += choose(n, i) * p ** i * (1 - p) ** (n - i);
  return sum;
};
const triesFor = (p, c) => Math.ceil(Math.log(1 - c) / Math.log(1 - p));

// Worked example under the calculator, computed with the same functions the page runs, so the numbers can't drift from the tool.
function damageGuide(lang) {
  const w = { weapon: '1h_sword', stats: { str: 132, dex: 30, int: 4, luk: 4 }, watk: 47 };
  const boar = readJson('data/mobs.json').mobs.find((m) => m.en === 'Fire Boar');
  const skill = (id) => DMG_SKILLS.find((s) => s.id === id);
  const r0 = dmgWindow({ ...w, mastery: 0 });
  const r10 = dmgWindow({ ...w, mastery: 10 });
  const ps = dmgHit({ ...w, mastery: 10, skill: skill('power_strike'), mob: { wdef: 0, mdef: 0 } });
  const psBoar = dmgHit({ ...w, mastery: 10, skill: skill('power_strike'), mob: boar });
  const kill = dmgKill(psBoar, 1, boar.hp);
  const mage = { weapon: 'wand', stats: { str: 4, dex: 4, int: 200, luk: 40 }, magic: 150, mastery: 0 };
  const ice = dmgHit({ ...mage, skill: skill('cold_beam'), mob: boar });
  const fire = dmgHit({ ...mage, skill: skill('fire_arrow'), mob: boar });
  const acc = dmgAccNeed(30, boar);
  const boarName = lang === 'ko' ? boar.ko : boar.en;
  const v = (n) => n.toLocaleString(lang);
  return lang === 'ko'
    ? `<section class="wrap prose guide">
<h2>몇 방 컷 모델 계산 예시</h2><p>아래 수치는 입력 조건에 따른 계산 예시예요. 현재 패치에서의 사냥 실측이나 추천 레벨이 아니에요.</p>
<h3>스탯창 공격력 범위가 출발점이에요</h3>
<p>스탯창에 보이는 공격력 범위(예: 147~185)에는 무기 공격력, 주문서, 장갑, 마스터리가 모두 들어 있어요. 계산기는 이 두 숫자와 주 스탯을 거꾸로 풀어 무기 공격력과 마스터리 레벨을 구하고, 그 값으로 모든 스킬의 데미지를 다시 계산해요. 그래서 장비를 하나하나 입력하지 않아도 돼요.</p>
<h3>예시: 30레벨 전사, STR 132 · DEX 30, 글라디우스(공격력 47)</h3>
<ul>
<li>마스터리 0일 때 스탯창 범위는 <strong>${v(Math.trunc(r0.min))}~${v(Math.trunc(r0.max))}</strong>, 소드 마스터리 20(공식상 10레벨)을 찍으면 최소값이 올라가 <strong>${v(Math.trunc(r10.min))}~${v(Math.trunc(r10.max))}</strong>가 돼요.</li>
<li>파워 스트라이크(260%)는 방어력이 없는 대상에게 한 방에 <strong>${v(ps.min)}~${v(ps.max)}</strong>예요.</li>
<li>${boarName}(${boar.lv}레벨, HP ${v(boar.hp)}, 물리 방어 ${boar.wdef})에게는 방어력만큼 줄어 <strong>${v(psBoar.min)}~${v(psBoar.max)}</strong>, 모든 공격이 명중하고 모델 가정이 맞을 때 최저값 기준 <strong>${kill.sure}방</strong>으로 계산돼요.</li>
<li>30레벨 캐릭터가 ${boarName}를 100% 맞히려면 명중률이 <strong>${acc}</strong> 필요해요. 명중이 모자라면 계산된 횟수보다 더 때리게 돼요.</li>
</ul>
<h3>속성은 1.25배, 0.75배, 0배</h3>
<p>${boarName}는 불에 강하고 얼음에 약해요. INT 200, 마력 150인 법사라면 콜드 빔은 <strong>${v(ice.min)}~${v(ice.max)}</strong>, 파이어 애로우는 <strong>${v(fire.min)}~${v(fire.max)}</strong>예요. 두 스킬의 계수는 같은데 속성 때문에 이만큼 차이가 나요. 사냥터를 고를 때 몬스터 속성을 꼭 같이 보세요.</p>
<h3>최저값 기준과 평균</h3><p>각각 최소 데미지와 중간값으로 계산한 처치 횟수예요.</p>
<h3>계산 공식</h3>
<p>무기 공격은 최대 = 스킬 % × 공격력 × (1 + (주 스탯 × 무기 계수 + 보조 스탯) / 100), 최소는 같은 식에서 주 스탯에 마스터리 계수((마스터리 레벨 / 10 + 0.1) × 0.7)를 곱하고 기본값 0.8을 써요. 마법은 마력 × (1 + INT / 125)가 최대예요. 몬스터 방어력은 100 / (방어력 + 100)을 곱해요. 공개된 커뮤니티 계산 모델을 사용해요.</p>
<p>12월 10일 패치를 반영했어요. 한손검·한손도끼·한손둔기·석궁·완드·스태프 무기 계수가 올랐고, 럭키 세븐은 130%, 콜드 빔은 180, 홀리 애로우는 170, 페이지 파이널 어택은 370%예요.</p>
</section>`
    : `<section class="wrap prose guide">
<h2>Hits-to-kill model examples</h2><p>These are conditional calculations, not live-game measurements or recommended levels.</p>
<h3>Your stat window range is the starting point</h3>
<p>The attack range in your stat window (say 147-185) already includes weapon attack, scrolls, gloves and mastery. The calculator solves that range and your main stat backwards for weapon attack and mastery level, then recomputes every skill from them, so you never have to enter your gear piece by piece.</p>
<h3>Example: level 30 warrior, 132 STR, 30 DEX, Gladius (47 attack)</h3>
<ul>
<li>With no mastery the stat window shows <strong>${v(Math.trunc(r0.min))}-${v(Math.trunc(r0.max))}</strong>; Sword Mastery 20 (mastery level 10 in the formula) raises the floor to <strong>${v(Math.trunc(r10.min))}-${v(Math.trunc(r10.max))}</strong>.</li>
<li>Power Strike (260%) hits a target with no defence for <strong>${v(ps.min)}-${v(ps.max)}</strong>.</li>
<li>Against ${boarName} (level ${boar.lv}, ${v(boar.hp)} HP, ${boar.wdef} weapon defence) that drops to <strong>${v(psBoar.min)}-${v(psBoar.max)}</strong>, giving a model estimate of <strong>${kill.sure} hits</strong> with minimum rolls and no misses.</li>
<li>Hitting ${boarName} every time at level 30 takes <strong>${acc} accuracy</strong>. Below that you miss and need more swings than the table shows.</li>
</ul>
<h3>Elements: ×1.25, ×0.75 or ×0</h3>
<p>${boarName} resists fire and is weak to ice. A mage with 200 INT and 150 magic hits it for <strong>${v(ice.min)}-${v(ice.max)}</strong> with Cold Beam but only <strong>${v(fire.min)}-${v(fire.max)}</strong> with Fire Arrow, even though both skills have the same power. Check a map's monster elements before you pick it.</p>
<h3>Minimum rolls and average</h3><p>These use the model’s minimum or midpoint damage. Misses, movement, crits and extra attacks can change actual kill counts and time. Neither establishes hourly EXP or profitability.</p>
<h3>The formulas</h3>
<p>Weapon attacks: max = skill % × attack × (1 + (main stat × weapon multiplier + secondary stat) / 100); the min uses 0.8 as the base and multiplies the main stat by the mastery factor ((mastery level / 10 + 0.1) × 0.7). Spells max out at magic × (1 + INT / 125). Monster defence multiplies by 100 / (defence + 100). These use a published community model. Tests check calculations against an example; they do not validate every skill and live-game situation.</p>
<p>Updated for the December 10 patch: higher weapon multipliers for one-handed swords, axes and blunt weapons, crossbows, wands and staves; Lucky Seven 130%, Cold Beam 180, Holy Arrow 170 and Page Final Attack 370%.</p>
</section>`;
}

// How the live market numbers are made, matching the rules in worker/src/index.js.
function marketGuide(lang) {
  const tr = (ko,en) => lang === 'ko' ? ko : en;
  return `<section class="wrap prose guide"><details><summary>${tr('시세와 매물은 어떻게 집계하나요?','How are listings and prices calculated?')}</summary>
<h3>${tr('아이템 시세와 전체 매물','Item prices and all listings')}</h3><p>${tr('아이템 시세는 최근 7일간 확인한 상점 매물을 아이템별로 모아 한 줄씩 보여 줘요. 아이템을 누르면 지금 파는 곳이 열려요. 판매자·채널·방으로 찾거나 이전 기록을 보려면 전체 매물을 쓰세요.','Item prices groups the shop listings seen in the last 7 days into one row per item; open an item to see where it is for sale now. Use All listings to search by seller, channel or room, or to see older records.')}</p>
<h3>${tr('가격과 매물 수의 기준','Prices and listing counts')}</h3><p>${tr('목록의 중앙값과 최저가는 최근 판매 중 매물 기준이에요. 높은 가격도 실제 매물 목록에서 숨기지 않아요. ‘판매 완료’는 팔린 것으로 확인된 매물에 붙는 표시예요. 가격 제보를 판매 상점 수나 재고에 합산하지 않아요.','Directory medians and lowest asks use recent asking listings. High asking prices remain visible. Sold marks a listing confirmed as sold. Anonymous reports are not counted as shop inventory.')}</p>
<h3>${tr('가격 추이와 매물대','Price trends and depth')}</h3><p>${tr('가격 추이는 그동안 모은 매물 기록으로 그려요. 같은 매물을 다시 확인한 건 새 거래로 세지 않아요. 매물대는 지금 판매 중인 매물을 한 번씩만 세고, 묶음 수량이나 여러 번 확인한 횟수로 부풀리지 않아요. 기록이 없는 구간은 비워 둬요. 목록은 5분마다 확인하며 선택한 아이템과 필터는 유지해요.','Trends use retained observations. Seeing the same listing again is not a new trade. Depth counts each current asking listing once, rather than summing bundle quantities or repeat observations. Missing intervals remain empty. The directory checks for updates every 5 minutes while preserving your selection and filters.')}</p></details></section>`;
}

function dropGuide(lang) {
  const p = 0.01;
  const v = {
    p100: pct(1 - (1 - p) ** 100, lang),
    p200: pct(1 - (1 - p) ** 200, lang),
    t50: triesFor(p, 0.5),
    t90: triesFor(p, 0.9),
    t99: triesFor(p, 0.99)
  };
  return lang === 'ko'
    ? `<section class="prose guide">
<h2>드랍률 계산, 이렇게 읽어요</h2>
<h3>"1%면 100번에 하나"가 아닌 이유</h3>
<p>1% 아이템을 100번 시도하면 기대 획득 개수는 1개지만, <strong>한 번이라도 얻을 확률은 ${v.p100}</strong>예요. 매 시도가 서로 독립이라서 운이 나쁘면 100번 모두 실패할 수 있기 때문이에요. 200번 시도해도 확률은 ${v.p200}로, 100%에 가까워질 뿐 도달하지는 않아요.</p>
<h3>몇 번 해야 할까?</h3>
<p>1% 아이템을 기준으로 하면 50% 확률로 얻으려면 <strong>${v.t50}번</strong>, 90%는 <strong>${v.t90}번</strong>, 99%는 <strong>${v.t99}번</strong>이 필요해요. 위 계산기에 드랍률만 넣으면 같은 방식으로 원하는 아이템의 횟수를 볼 수 있어요.</p>
<h3>"이번엔 나오겠지"는 착각이에요</h3>
<p>공식적으로 보정(천장) 시스템이 안내되지 않은 경우, 앞에서 몇 번 실패했든 다음 시도의 확률은 그대로예요. 이미 200번 실패했어도 다음 한 번의 확률은 여전히 1%예요. 그래서 계산기는 "지금부터 몇 번 더"를 기준으로 보면 돼요.</p>
<h3>기대값과 확률을 구분하세요</h3>
<p>기대 획득 개수(n × p)는 같은 시도를 아주 많이 반복했을 때의 평균이에요. 한 사람의 결과는 이보다 훨씬 많거나 적을 수 있으니, 메소나 시간을 쓸지 정할 때는 "원하는 확률로 얻는 데 필요한 횟수"를 함께 보세요.</p>
</section>`
    : `<section class="prose guide">
<h2>How to read drop odds</h2>
<h3>Why 1% is not "one in 100"</h3>
<p>With a 1% item, 100 tries give an expected 1 drop, but the <strong>chance of getting at least one is only ${v.p100}</strong>. Each try is independent, so an unlucky run can miss all 100. Even 200 tries give ${v.p200}: the odds approach 100% but never reach it.</p>
<h3>How many tries?</h3>
<p>For a 1% item you need <strong>${v.t50} tries</strong> for a 50% chance, <strong>${v.t90}</strong> for 90% and <strong>${v.t99}</strong> for 99%. Enter any drop rate in the calculator above to get the same numbers for your item.</p>
<h3>"It's due" is a fallacy</h3>
<p>Unless an official pity system is announced, past failures don't change the next try. After 200 misses the next try is still 1%, so read the calculator as "how many more from now".</p>
<h3>Expected value is not a promise</h3>
<p>Expected drops (n × p) is the long-run average over many players. Any one player can land far above or below it, so when deciding how many mesos or hours to spend, look at the tries needed for the chance you're comfortable with.</p>
</section>`;
}

function scrollGuide(lang) {
  const tier = (id) => scrolls.tiers.find((x) => x.id === id);
  const mid = tier('intermediate');
  const great = tier('greater');
  const chaos = tier('chaos');
  const std = scrolls.ladders.find((l) => l.id === 'standard');
  const n = 7;
  const pm = mid.success / 100;
  const pg = great.success / 100;
  const boom = (1 - chaos.success / 100) * (chaos.destroyOnFail / 100);
  const nf = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const v = {
    n,
    mid: tierName(lang, mid),
    midRate: mid.success,
    gain: std.gains.intermediate,
    expPass: nf.format(n * pm),
    expGain: nf.format(n * pm * std.gains.intermediate),
    all: pct(pm ** n, lang),
    five: pct(atLeast(n, pm, 5), lang),
    great: tierName(lang, great),
    greatRate: great.success,
    greatOne: pct(1 - (1 - pg) ** n, lang),
    chaos: tierName(lang, chaos),
    boom: pct(boom, lang),
    survive3: pct((1 - boom) ** 3, lang)
  };
  return lang === 'ko'
    ? `<section class="prose guide">
<h2>주문서 확률, 이렇게 계산해요</h2><p>아래는 자료의 기본값을 사용한 수학적 예시예요.</p>
<h3>성공 횟수는 이항분포를 따라요</h3>
<p>각 주문서 시도가 독립이고 성공률이 일정하다고 가정해요. 이때 성공률 p인 주문서를 n장 바를 때 정확히 k번 성공할 확률은 C(n, k) × pᵏ × (1 − p)ⁿ⁻ᵏ예요. 위 계산기의 분포 그래프가 이 값을 그린 거예요.</p>
<h3>예시: ${v.mid} ${v.midRate}% 주문서 ${v.n}장</h3>
<p>기본 상승치(+${v.gain})짜리 ${v.mid} 주문서 ${v.n}장을 바르면 평균 성공 횟수는 <strong>${v.expPass}번</strong>, 평균 상승치는 <strong>+${v.expGain}</strong>이에요. 하지만 ${v.n}장이 모두 붙을 확률은 <strong>${v.all}</strong>뿐이고, 5장 이상 붙을 확률은 ${v.five}예요. "평균"과 "내가 원하는 결과가 나올 확률"은 꽤 다르다는 걸 알 수 있어요.</p>
<h3>${v.great} ${v.greatRate}%는 몇 장이면 붙을까?</h3>
<p>${v.great} 주문서 ${v.n}장을 바르면 한 번이라도 붙을 확률은 ${v.greatOne}예요. 성공률이 낮은 주문서는 평균보다 "0번 성공"이 나올 확률을 먼저 확인하세요.</p>
<h3>${v.chaos} 주문서와 파괴 확률</h3>
<p>표에 따르면 ${v.chaos} 주문서는 실패하면 50% 확률로 아이템이 파괴돼요. 그래서 한 장을 바를 때 파괴될 확률은 (1 − 성공률) × 50% = <strong>${v.boom}</strong>이고, 3장을 연달아 발라도 아이템이 살아남을 확률은 ${v.survive3}예요. 소중한 아이템이라면 계산기의 파괴 확률을 꼭 확인하세요.</p>
</section>`
    : `<section class="prose guide">
<h2>How scroll odds are calculated</h2><p>These mathematical examples use the preset data; they do not validate current item effects or slot rules.</p>
<h3>Passes follow a binomial distribution</h3>
<p>The model assumes independent rolls with a fixed success rate. For n scrolls with success rate p, the chance of exactly k passes is C(n, k) × pᵏ × (1 − p)ⁿ⁻ᵏ. The distribution chart in the calculator above plots exactly this.</p>
<h3>Example: ${v.n} ${v.mid} ${v.midRate}% scrolls</h3>
<p>Applying ${v.n} standard (+${v.gain}) ${v.mid} scrolls averages <strong>${v.expPass} passes</strong> and <strong>+${v.expGain}</strong>. Yet the chance all ${v.n} pass is only <strong>${v.all}</strong>, and 5 or more pass ${v.five} of the time. The average and the odds of the result you want are very different things.</p>
<h3>How many ${v.great} ${v.greatRate}% scrolls until one passes?</h3>
<p>With ${v.n} ${v.great} scrolls, the chance of at least one pass is ${v.greatOne}. For low-rate scrolls, check the odds of zero passes before the average.</p>
<h3>${v.chaos} scrolls and boom risk</h3>
<p>Per the table, a failed ${v.chaos} scroll destroys the item 50% of the time. So each scroll booms with probability (1 − success) × 50% = <strong>${v.boom}</strong>, and an item survives three in a row only ${v.survive3} of the time. Check the boom chance in the calculator before scrolling anything you care about.</p>
</section>`;
}

const prose = (h1, body, lang = 'ko') => `<article class="wrap prose"><h1>${h1}</h1>${body.replaceAll('{issues}', issuesUrl).replaceAll('{discord}', dcInvite(lang) || '/')}</article>`;

// Contact, sponsorship and support: one page for bug reports, ad or partnership enquiries, and tips. Tip platforms come
// from site.config.json "support" (ko-fi, toss.me…) and are shown only once a link is set.
function contactBody(lang) {
  const ko = lang === 'ko';
  const tr = (k, e) => (ko ? k : e);
  const mail = (subject) => `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`;
  // Korean visitors rarely have PayPal, so on /ko/ the Korean wallets (Toss, KakaoPay) come first and Ko-fi is labelled
  // as the overseas card / PayPal route; other languages lead with Ko-fi.
  const ORDER = ko ? ['toss', 'kakaopay', 'kofi'] : ['kofi', 'toss', 'kakaopay'];
  const rank = (k) => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.length);
  const support = Object.entries(config.support || {}).filter(([, url]) => url).sort(([a], [b]) => rank(a) - rank(b));
  const NAMES = { kofi: tr('해외 카드·페이팔로 후원 (Ko-fi)', 'Buy me a coffee (Ko-fi)'), buymeacoffee: 'Buy Me a Coffee', toss: tr('토스로 후원', 'Toss (Korea)'), kakaopay: tr('카카오페이로 후원', 'KakaoPay (Korea)'), patreon: 'Patreon', paypal: tr('페이팔로 후원', 'Tip with PayPal') };
  return `<article class="wrap prose contact-page"><h1>${tr('문의·협찬·후원', 'Contact, sponsorship and support')}</h1>
<p>${tr('GMS Hub는 한 사람이 운영하는 비공식 팬 사이트예요. 아래 중 맞는 창구로 연락 주세요. 보통 2~3일 안에 답장드려요.', 'GMS Hub is an unofficial fan site run by one person. Pick the channel that fits below; replies usually take two or three days.')}</p>
<div class="contact-grid">
${config.discord ? `<section class="panel contact-card"><h2>${tr('디스코드 커뮤니티', 'Discord community')}</h2>
<p>${tr('질문, 시세·파티 이야기, 사이트 건의와 오류 제보를 디스코드에서 바로 나눌 수 있어요. 사이트 업데이트 소식도 여기에 먼저 올려요.', 'Ask questions, talk prices and parties, and send site feedback or bug reports on Discord. Site updates are posted there first.')}</p>
<p class="contact-actions"><a class="btn small-btn" href="${esc(dcInvite(lang))}" target="_blank" rel="noopener" data-discord="contact">${DISCORD_ICON(16)}${tr('디스코드 참여하기', 'Join the Discord')}</a>${config.discordBotInstall ? `<a class="btn ghost small-btn" href="${href(langPath(lang, '/discord-bot/'))}">${tr('디스코드 봇', 'Discord bot')}</a>` : ''}</p></section>
` : ''}<section class="panel contact-card"><h2>${tr('오류 제보·데이터 수정', 'Bug reports and data fixes')}</h2>
<p>${tr('가격·드랍·사냥터 정보가 틀렸거나 페이지가 깨졌다면 알려 주세요. 어느 페이지의 무엇인지 적어 주시면 빨리 고칠 수 있어요.', 'Wrong prices, drops or training spots, or a broken page: tell us which page and what is wrong.')}</p>
<p class="contact-actions"><a class="btn small-btn" href="${mail(tr('[GMS Hub] 오류 제보', '[GMS Hub] Bug report'))}">${tr('메일로 제보', 'Report by email')}</a><a class="btn ghost small-btn" href="${issuesUrl}" target="_blank" rel="noopener">${tr('GitHub에 남기기', 'Open a GitHub issue')}</a></p></section>
<section class="panel contact-card"><h2>${tr('광고·협찬·제휴 문의', 'Advertising, sponsorship and partnerships')}</h2>
<p>${tr('게임 관련 서비스·커뮤니티·크리에이터의 배너, 소개, 링크 제휴를 받아요. 회사·채널 이름, 원하는 노출 위치와 기간, 예산을 적어 주세요.', 'Banners, features and link partnerships for game-related services, communities and creators. Tell us who you are, where and how long you want to appear, and your budget.')}</p>
<p class="contact-actions"><a class="btn small-btn" href="${mail(tr('[GMS Hub] 광고·협찬 문의', '[GMS Hub] Sponsorship enquiry'))}">${tr('협찬 문의 메일 쓰기', 'Email a sponsorship enquiry')}</a></p></section>
<section class="panel contact-card" id="support"><h2>${tr('서버비를 함께 내 주세요', 'Help cover the server bill')}</h2>
<p>${tr('GMS Hub는 한 사람이 운영하고, 아직 광고 수익이 거의 없어요. 실시간 시세·확성기 수집, 서버와 데이터베이스, 도메인 비용을 운영자가 직접 내고 있어요.', 'GMS Hub is run by one person and earns almost nothing from ads yet. The live price and megaphone collectors, the servers, the database and the domain are paid out of pocket.')}</p>
<p>${tr('사이트가 도움이 됐다면 커피 한 잔 값으로 서버비를 보태 주세요. 후원금은 모두 서버와 데이터 수집에 써요. 후원은 기능이나 혜택과 상관없는 순수한 응원이에요.', 'If the site saved you time, chipping in the price of a coffee keeps it running. Every tip goes to servers and data collection. Tips are thanks only; they do not unlock anything.')}</p>
${support.length ? `<p class="contact-actions">${support.map(([k, url]) => `<a class="btn small-btn" href="${esc(url)}" target="_blank" rel="noopener" data-support="${esc(k)}">${esc(NAMES[k] || k)}</a>`).join('')}</p>` : `<p class="muted">${tr('후원 링크를 준비하고 있어요. 그전에는 메일로 연락 주세요.', 'Tip links are on the way; until then, email us.')}</p>`}</section>
</div>
<p class="contact-mail">${tr('메일 주소', 'Email')}: <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a> <button type="button" class="btn ghost small-btn" data-copy="${CONTACT_EMAIL}">${tr('주소 복사', 'Copy address')}</button> <span class="share-status" role="status"></span></p>
<p class="muted small">${tr('GMS Hub는 넥슨과 관계없는 팬 사이트예요. 게임 계정·결제 문의는 넥슨 고객센터로 해 주세요.', 'GMS Hub is not affiliated with Nexon. For game account or payment issues, contact Nexon support.')}</p>
</article>`;
}

// The Discord bot page: what the slash commands do and the button that adds the bot to a server or an account. The bot
// itself is worker/src/discord-bot.js; the install link is site.config.json "discordBotInstall".
function botBody(lang) {
  const ko = lang === 'ko';
  const tr = (k, e) => (ko ? k : e);
  // Two install links: the server one adds the commands for everyone in a guild (needs Manage Server), the account one
  // lets you use them anywhere, DMs included. Both ask only for slash commands.
  const install = (type) => `${config.discordBotInstall}${config.discordBotInstall.includes('?') ? '&' : '?'}scope=applications.commands&integration_type=${type}`;
  const check = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 8.5l3 3 7-7"/></svg>';
  // The bot's Discord avatar (3D voxel mushroom, ~/gms-hub-discord/brand), so the example replies look like the real bot.
  const bot = `<img class="dc-av dc-av-bot" src="${href('/assets/brand/discord-bot.png')}" alt="" width="38" height="38">`;
  const you = `<span class="dc-av dc-av-you" aria-hidden="true">${tr('나', 'Me')}</span>`;
  // A Discord-style window: a slash command and the bot's reply. Replies are filled from live data by bot-page.js.
  const win = (channel, cmd, args, slot, h) => `<figure class="dc-win" aria-label="${esc(tr(`${cmd} 명령어 예시`, `${cmd} example`))}"><div class="dc-bar"><span class="dc-hash">${channel.startsWith('@') ? '@' : '#'}</span>${esc(channel.replace(/^@/, ''))}</div>
<div class="dc-msg">${you}<div class="dc-body"><div class="dc-name">${tr('나', 'You')}</div><div class="dc-cmd"><b translate="no">${esc(cmd)}</b>${args.map(([k, v]) => `<span class="dc-arg"><i>${esc(k)}</i>${esc(v)}</span>`).join('')}</div></div></div>
<div class="dc-msg">${bot}<div class="dc-body"><div class="dc-name">GMS Hub <span class="dc-app">${tr('앱', 'APP')}</span></div><div class="dc-embed" data-bot-demo="${slot}" style="min-height:${h}px"><span class="skel" style="width:55%;height:14px"></span><span class="skel" style="width:80%;height:12px"></span><span class="skel" style="width:70%;height:12px"></span><span class="skel" style="width:60%;height:12px"></span></div></div></div></figure>`;
  const cmds = [
    ['mushie', tr('/머쉬', '/mushie'), tr('질문', 'question'), tr('머쉬AI에게 평소 말투로 묻기: 같은 옵션 시세와 파는 곳, 몬스터, 퀘스트, 사냥터, 스킬트리, 장비 추천', 'Ask Mushie AI in plain words: option prices and sellers, monsters, quests, training, skill builds, gear'), tr('/머쉬 질문:노목 공5 얼마?', '/mushie question:Work Gloves 5 attack price?')],
    ['price', tr('/시세', '/price'), tr('아이템', 'item'), tr('자유시장 시세와 가격 범위', 'Free Market price and range'), tr('/시세 장공', '/price steely')],
    ['listings', tr('/매물', '/listings'), tr('아이템 · 옵션', 'item · option'), tr('지금 판매 중인 매물 싼 순 8건. 정옵·N상·+N, 판매자, 채널까지', 'The 8 cheapest listings on sale now, with roll, seller and channel'), tr('/매물 레드바이퍼 옵션:53', '/listings red viper option:53')],
    ['movers', tr('/급등락', '/movers'), tr('방향', 'direction'), tr('하루 사이 많이 오르고 내린 아이템', 'Biggest risers and fallers of the day'), tr('/급등락 방향:오른 것', '/movers direction:up')],
    ['megaphone', tr('/고확', '/megaphone'), tr('아이템', 'item'), tr('최근 고확에서 그 아이템을 팔고 사는 글', 'Recent megaphones buying or selling it'), tr('/고확 에메랄드 귀고리', '/megaphone emerald earrings')],
    ['item', tr('/아이템', '/item'), tr('아이템', 'item'), tr('레벨, 직업, 능력치, 업횟, 상점 판매가, 시세', 'Level, class, stats, slots, NPC price, market price'), tr('/아이템 스틸 슬레인', '/item steel slain')],
    ['mob', tr('/몬스터', '/mob'), tr('이름', 'name'), tr('레벨, HP, 경험치, 많이 나오는 맵, 드랍', 'Level, HP, EXP, busiest maps, drops'), tr('/몬스터 엄티', '/mob zombie lupin')],
    ['train', tr('/사냥터', '/train'), tr('레벨 · 직업', 'level · class'), tr('레벨과 직업에 맞는 사냥터와 동선', 'Training spots for your level and class'), tr('/사냥터 45 클레릭', '/train 45 cleric')],
    ['alert', tr('/알림', '/alert'), tr('추가 · 목록 · 삭제', 'add · list · remove'), tr('원하는 가격 이하로 매물이나 고확이 뜨면 DM', 'A DM when it shows up at or under your price'), tr('/알림 추가 일비 표창 가격:300만', '/alert add ilbi price:3m')],
    ['feedback', tr('/건의', '/feedback'), tr('내용', 'text'), tr('사이트에 바라는 점이나 틀린 정보 보내기', 'Send a request or a correction'), tr('/건의 보스 타이머 만들어 주세요', '/feedback add boss timers')],
    ['gmshub', '/gmshub', '', tr('사이트와 디스코드 안내', 'About the site and the Discord'), '/gmshub'],
  ];
  const faq = [
    [tr('서버에 추가할까요, 내 계정에 추가할까요?', 'Add it to a server or to my account?'), tr('길드나 친구 서버에서 모두가 쓰게 하려면 서버에 추가하세요. 서버 관리 권한이 필요해요. 혼자 쓰려면 내 계정에 추가하세요. DM이나 다른 서버에서도 쓸 수 있어요(그 서버가 외부 앱을 허용할 때).', 'Add it to a server so everyone in your guild can use it; that needs Manage Server. Add it to your account to use it yourself anywhere, DMs included (in servers that allow external apps).')],
    [tr('시세는 어디서 나와요?', 'Where do the prices come from?'), tr('사이트의 실시간 시세와 같은 데이터예요. 유저들이 스캔한 자유시장 상점 매물과 판매 완료 기록, 게임 고확을 모아 계산해요. 이 페이지의 예시 답도 지금 데이터로 채운 거예요.', 'The same data as the live market on the site: Free Market shop listings and sales scanned by players, plus game megaphones. The example replies on this page are filled from that data right now.')],
    [tr('정옵, ▲ 1상, +3은 무슨 뜻이에요?', 'What do base roll, ▲ +1 and +3 mean?'), tr('작을 안 한 장비는 주 능력치(무기는 공격력)가 기본값과 같으면 정옵, 높으면 N상, 낮으면 N하예요. 작한 장비는 주문서 성공 횟수를 +N으로 보여 줘요.', 'For unscrolled gear, the main stat (attack for weapons) equal to the base value is a base roll, above it +N, below it −N. Scrolled gear shows the number of scrolls passed as +N.')],
    [tr('돈이 들어요? 안전해요?', 'Does it cost anything? Is it safe?'), tr('무료예요. 슬래시 명령어만 추가되고, 서버 권한을 요구하지 않으며 채팅 내용을 읽지 않아요.', 'It is free. It only adds slash commands, asks for no server permissions and does not read your chat.')],
    [tr('알림 DM이 안 와요.', 'I get no alert DMs.'), tr('봇이 DM을 보내려면 GMS Hub 디스코드에 들어와 있거나 봇을 내 계정에 추가해 두어야 해요. 디스코드 설정에서 서버 멤버의 DM을 막아 두었다면 풀어 주세요.', 'To DM you, the bot needs you in the GMS Hub Discord or the bot added to your account. If your Discord settings block DMs from server members, allow them.')],
  ];
  return `<div class="bot-page" data-api="${esc(config.voteApi)}" data-lang="${lang}" data-market="${esc(href(langPath(lang, '/tools/market/')))}">
<section class="bp-hero wrap"><div class="bp-hero-text">
<h1>${tr('디스코드에서 바로 보는<br>글클메 시세', 'MapleStory Classic World prices,<br>right in Discord')}</h1>
<p class="bp-lead">${tr('채팅창에 <code>/시세</code>만 치면 지금 시세가, <code>/매물</code>이면 판매 중인 상점이 바로 와요. 원하는 가격에 매물이 뜨면 DM으로 알려 주고요.', 'Type <code>/price</code> for the price now, <code>/listings</code> for the shops selling it, and get a DM when it shows up at your price.')}</p>
<div class="bp-actions"><a class="bp-btn bp-btn-dc" href="${esc(install(0))}" target="_blank" rel="noopener" data-discord="bot-install-server">${DISCORD_ICON(20)}${tr('서버에 봇 추가', 'Add to a server')}</a><a class="bp-btn bp-btn-alt" href="${esc(install(1))}" target="_blank" rel="noopener" data-discord="bot-install-user">${tr('내 계정에 추가', 'Add to my account')}</a></div>
<ul class="bp-trust"><li>${check}${tr('무료', 'Free')}</li><li>${check}${tr('서버 권한 요구 없음', 'No server permissions')}</li><li>${check}${tr('채팅 내용 안 읽음', 'Never reads your chat')}</li><li>${check}${tr('한국어·영어 자동', 'Korean or English, automatically')}</li></ul>${config.discord ? `<p class="bp-join">${tr('봇 말고 커뮤니티를 찾으세요?', 'Looking for the community instead?')} <a href="${esc(dcInvite(lang))}" target="_blank" rel="noopener" data-discord="bot-page-hero">${tr('GMS Hub 디스코드 들어가기', 'Join the GMS Hub Discord')}</a></p>` : ''}
</div>${win(tr('시세-질문', 'price-check'), tr('/시세', '/price'), [[tr('아이템', 'item'), tr('장갑 공격력 주문서', 'Glove ATT scroll')]], 'price', 190)}</section>

<section class="bp-band"><div class="wrap"><h2>${tr('이렇게 답해요', 'What it answers')}</h2><p class="bp-sub">${tr('아래 답은 예시가 아니라 지금 데이터로 채운 실제 결과예요.', 'These replies are filled from live data, not made up.')}</p>
<div class="bp-show"><div class="bp-show-text"><h3>${tr('판매 중인 매물을 옵션까지', 'Listings on sale, with their rolls')}</h3><p>${tr('<code>/매물</code>은 지금 판매 중인 상점을 싼 순으로 보여 줘요. 장비는 정옵·▲ N상·▼ N하·+N이 같이 붙고, <code>옵션:53</code>처럼 숫자를 주면 그 공격력 매물만 골라 줘요.', '<code>/listings</code> shows the shops selling it, cheapest first. Gear carries its roll (base, ▲ +N, ▼ −N, +N scrolls), and <code>option:53</code> keeps only gear at that attack.')}</p></div>${win(tr('거래', 'trading'), tr('/매물', '/listings'), [[tr('아이템', 'item'), tr('레드 바이퍼', 'Red Viper')]], 'listings', 230)}</div>
<div class="bp-show bp-show-flip"><div class="bp-show-text"><h3>${tr('오늘 많이 움직인 아이템', 'What moved today')}</h3><p>${tr('<code>/급등락</code>은 하루 사이 보통 가격이 가장 많이 오르고 내린 아이템이에요. 매물이 적어 튀는 값은 빼고 계산해요.', '<code>/movers</code> lists the items whose typical price rose or fell most in a day, leaving out thinly listed ones.')}</p></div>${win(tr('시세-질문', 'price-check'), tr('/급등락', '/movers'), [], 'movers', 230)}</div>
<div class="bp-show"><div class="bp-show-text"><h3>${tr('원하는 가격에 뜨면 DM', 'A DM when your price shows up')}</h3><p>${tr('<code>/알림 추가</code>로 아이템과 가격을 정해 두면, 그 가격 이하로 상점 매물이나 고확이 뜰 때 바로 DM이 와요. 팔 때만, 살 때만도 골라요.', 'Set an item and a price with <code>/alert add</code>; when a shop or megaphone sells it at or under that, you get a DM. Selling or buying only if you like.')}</p></div>${win('@GMS Hub', tr('/알림 추가', '/alert add'), [[tr('아이템', 'item'), tr('일비 표창', 'Ilbi')], [tr('가격', 'price'), tr('300만', '3m')]], 'alert', 120)}</div>
</div></section>

<section class="wrap bp-section"><h2>${tr('전체 명령어', 'Every command')}</h2><p class="bp-sub">${tr('한국어 디스코드에서는 한국어 이름으로 떠요. 이름은 한글, 영문, 장공 같은 줄임말 모두 알아들어요.', 'Korean Discord shows Korean names. Item names work in Korean, English or short forms.')}</p>
<ul class="bp-cmds">${cmds.map(([key, c, args, d, ex]) => `<li class="bp-cmd" data-cmd="${key}"><div class="bp-cmd-head"><code translate="no">${esc(c)}</code>${args ? `<span>${esc(args)}</span>` : ''}</div><p>${esc(d)}</p><small translate="no">${esc(ex)}</small></li>`).join('')}</ul></section>

<section class="wrap bp-section"><h2>${tr('추가하는 방법', 'How to add it')}</h2>
<ol class="bp-steps"><li><b>1</b><h3>${tr('어디에 쓸지 고르기', 'Choose where')}</h3><p>${tr('길드·친구 서버에서 다 같이 쓰려면 <b>서버에 봇 추가</b>, 혼자 어디서나 쓰려면 <b>내 계정에 추가</b>.', '<b>Add to a server</b> for your guild or friends, <b>Add to my account</b> to use it yourself anywhere.')}</p></li><li><b>2</b><h3>${tr('승인 누르기', 'Authorize')}</h3><p>${tr('디스코드 창에서 서버를 고르고 승인을 눌러요. 따로 설정할 건 없어요.', 'Pick the server in the Discord window and press Authorize. Nothing else to set up.')}</p></li><li><b>3</b><h3>${tr('채팅창에 / 치기', 'Type / in chat')}</h3><p>${tr('명령어 목록에 GMS Hub가 떠요. 고르고 아이템 이름만 넣으면 끝.', 'GMS Hub shows up in the command list. Pick one, type an item name, done.')}</p></li></ol>
<div class="bp-actions bp-actions-center"><a class="bp-btn bp-btn-dc" href="${esc(install(0))}" target="_blank" rel="noopener" data-discord="bot-install-server-2">${DISCORD_ICON(20)}${tr('서버에 봇 추가', 'Add to a server')}</a><a class="bp-btn bp-btn-alt" href="${esc(install(1))}" target="_blank" rel="noopener" data-discord="bot-install-user-2">${tr('내 계정에 추가', 'Add to my account')}</a></div></section>

${config.discord ? `<section class="wrap bp-section"><div class="bp-community"><div><h2>${tr('GMS Hub 디스코드 커뮤니티', 'The GMS Hub Discord')}</h2><p>${tr('봇 없이도 들어와서 시세 질문, 건의, 오류 제보를 할 수 있어요. 새 기능 소식도 여기서 제일 먼저 알려요.', 'Join without the bot to ask about prices, suggest features and report bugs. New features are announced here first.')}</p></div><a class="bp-btn bp-btn-light" href="${esc(dcInvite(lang))}" target="_blank" rel="noopener" data-discord="bot-page">${DISCORD_ICON(20)}${tr('디스코드 들어가기', 'Join the Discord')}</a></div></section>` : ''}

<section class="wrap bp-section bp-narrow"><h2>${tr('자주 묻는 질문', 'FAQ')}</h2>
${faq.map(([q, a]) => `<details class="bot-faq"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}
<h2>${tr('권한과 개인정보', 'Permissions and privacy')}</h2>
<ul class="bp-privacy">
<li>${tr('서버 권한을 요구하지 않아요. 슬래시 명령어만 추가되고, 채팅 내용을 읽지 않아요.', 'It asks for no server permissions. It only adds slash commands and does not read your chat.')}</li>
<li>${tr('알림을 켜면 디스코드 사용자 번호와 고른 아이템을 저장해요. 알림을 지우면 함께 지워져요.', 'Turning on an alert stores your Discord user ID and the items you picked; removing the alert removes them.')}</li>
<li>${tr('건의 명령으로 보낸 글은 GMS Hub 디스코드의 건의 채널에 디스코드 이름과 함께 올라가요.', 'Text sent with the feedback command is posted in the feedback channel of the GMS Hub Discord with your Discord name.')}</li>
</ul>
<p class="muted small">${tr('GMS Hub는 넥슨과 관계없는 팬 사이트예요.', 'GMS Hub is an unofficial fan site and is not affiliated with Nexon.')}</p></section>
</div>`;
}

// ---------- guides ----------

const guidePath = (g) => `/guides/${g.slug}/`;
const fmtDate = (d) => d.replaceAll('-', '. ') + '.';

// Every guide ends with links to the other guides, so a reader from search can keep going.
const GUIDE_T = {
  ko: { toolsChip: '같이 쓰는 도구', toolsHeading: '이 글과 같이 쓰는 도구', more: '다른 가이드', sources: '참고한 자료', byline: (g) => `GMS Hub 작성 · 처음 쓴 날 ${fmtDate(g.published)} · 수정 ${fmtDate(g.updated)}`,
    note: '잘못된 내용은 {mail}이나 {issues}로 알려 주세요.', issues: 'GitHub 이슈',
    indexH1: '글클메 가이드', indexLead: '직업이나 아이템 이름으로 공략을 찾으세요.',
    indexTitle: '글클메 공략 모음: 직업 추천·육성·사냥터·퀘스트 | GMS Hub', indexDesc: '글클메 공략과 가이드 모음. 직업 추천, 직업별 육성과 스킬트리, 레벨별 사냥 동선, 퀘스트, 시세 보는 법까지.' },
  en: { toolsChip: 'Tools for this guide', toolsHeading: 'Tools to use with this guide', more: 'More guides', sources: 'Sources', byline: (g) => `By GMS Hub · Published ${g.published} · Updated ${g.updated}`,
    note: 'Report corrections to {mail} or on {issues}.', issues: 'GitHub issues',
    indexH1: 'MapleStory Classic World Guides', indexLead: 'Type a class or an item name to filter the guides.',
    indexTitle: 'MapleStory Classic World Guides: Classes, Training, Quests & Kerning PQ | GMS Hub', indexDesc: 'MapleStory Classic World guides: every class build, where to train from level 1 to 70, quest walkthroughs, Kerning PQ and how to read Free Market prices.' }
};
// A guide written in both languages gets hreflang links and a language switch to its twin; a single-language guide has none.
const guideBoth = (slug) => LANGS.every((l) => guides.some((g) => g.slug === slug && g.lang === l));
const related = (g) => {
  const others = publishedGuides.filter((o) => o.lang === g.lang && o.slug !== g.slug);
  return others.length
    ? `<h2>${GUIDE_T[g.lang].more}</h2>\n<ul class="sources">${others.map((o) => `<li><a href="${href(langPath(o.lang, guidePath(o)))}">${esc(o.h1)}</a></li>`).join('')}</ul>`
    : '';
};

// Search visitors who land on a guide tend to leave without clicking anything, so each guide names the tools it pairs with
// (guides.json "tools"): a row of links under the byline and full cards after the article.
const guideTool = (lang, key) => {
  const t = T[lang];
  return {
    training: ['/tools/training/', 'sword', t.navTraining, t.trCardDesc],
    damage: ['/tools/damage/', 'hammer', DMG[lang].h1, DMG[lang].cardDesc],
    scroll: ['/tools/scroll/', 'scroll', t.navScroll, t.scCardDesc],
    'scroll-profit': ['/tools/scroll-profit/', 'scroll', lang === 'ko' ? '작 손익 계산기' : 'Scroll profit calculator', lang === 'ko' ? '장비와 주문서를 고르면 쓰는 돈과 결과별 확률, 팔 값을 보여 줘요.' : 'Pick your gear and scrolls to see the cost, outcome odds and selling prices.'],
    sell: ['/tools/sell/', 'coin', lang === 'ko' ? '얼마에 올려야 팔릴까' : 'What price sells?', lang === 'ko' ? '올릴 가격을 넣으면 더 싼 매물 수와 가격대별 판매 완료 비율이 나와요.' : 'Enter a price to see cheaper listings and sold-mark shares by price band.'],
    'drop-rate': ['/tools/drop-rate/', 'bag', t.navDrop, t.dropCardDesc],
    market: ['/tools/market/', 'coin', t.navMarket, MK[lang].lead],
    // The look-up-elsewhere page is gone (owner, 2026-12-08): its chip opens the market.
    price: ['/tools/market/', 'coin', t.navMarket, MK[lang].lead],
    scan: ['/tools/scan/', 'megaphone', SCAN[lang].h1, SCAN[lang].cardDesc]
  }[key];
};
const guideToolChips = (g) =>
  (g.tools || []).length
    ? `<p class="guide-tools">${GUIDE_T[g.lang].toolsChip} ${g.tools
        .map((k) => guideTool(g.lang, k))
        .filter((x, i, all) => x && all.findIndex((y) => y && y[0] === x[0]) === i)
        .map(([p, icon, label]) => `<a href="${href(langPath(g.lang, p))}">${spriteSvg(icon, 18)}${esc(label)}</a>`)
        .join('')}</p>`
    : '';
const guideToolCards = (g) =>
  (g.tools || []).length
    ? `<h2>${GUIDE_T[g.lang].toolsHeading}</h2>\n<div class="tool-cards">${g.tools
        .map((k) => guideTool(g.lang, k))
        .map(
          ([p, icon, label, desc]) =>
            `<a class="tool-card" href="${href(langPath(g.lang, p))}">${spriteSvg(icon, 44)}<strong>${esc(label)}</strong><p>${esc(desc)}</p><span>${T[g.lang].open}</span></a>`
        )
        .join('')}</div>`
    : '';

// AdFit sizes and unit IDs stay as issued. The shared loader removes ineligible units before loading the SDK once.
const adfitIns = (unit, w, h, minWidth = 0, maxWidth = 99999) =>
  unit
    ? `<ins class="kakao_ad_area" style="display:none" data-ad-unit="${esc(unit)}" data-ad-width="${w}" data-ad-height="${h}" data-min="${minWidth}" data-max="${maxWidth}"></ins>`
    : '';
function adfitSlot(where = 'end') {
  const { railLeft, railRight } = config.adfit || {};
  const { mobile, pc } = where === 'top' ? { mobile: config.adfit?.topMobile, pc: config.adfit?.topPc } : where === 'mid' ? { mobile: config.adfit?.midMobile, pc: config.adfit?.midPc } : config.adfit || {};
  // The end slot leaves wide screens to the side rails; the top and home-middle slots show at every width.
  if (!mobile && !pc) return '';
  const maxWidth = where === 'end' && (railLeft || railRight) ? RAIL_MIN - 1 : 99999;
  return `<aside class="ad-slot${where === 'top' ? ' ad-slot-top' : ''}" data-ad-placement aria-label="Advertisement"><span class="ad-label">ADVERTISEMENT</span>
${adfitIns(mobile, 320, 100, 320, pc ? 759 : maxWidth)}${where === 'mid' ? adfitIns(config.adfit?.midMobileTall, 320, 200, 320, 759) : ''}${adfitIns(pc, 728, 90, 760, maxWidth)}</aside>`;
}

// Class guides carry their level-by-level spots in guides.json ("spots": "35 map → 40 map → …"). Players ask "35 표도
// 사냥터 어디감", so the answer goes above the article (unless the lead already says it) and feeds the per-class tables on
// the training pages.
const SPOT_NICK = { ko: { spearman: '스피어맨(창맨)', assassin: '어쌔신(표도)', 'ice-lightning': '썬콜', 'fire-poison': '불독', hunter: '헌터', crossbowman: '사수(석궁)', bandit: '시프(단도)', page: '페이지', fighter: '파이터', cleric: '클레릭' },
  en: { spearman: 'Spearman', assassin: 'Assassin', 'ice-lightning': 'Ice/Lightning', 'fire-poison': 'Fire/Poison', hunter: 'Hunter', crossbowman: 'Crossbowman', bandit: 'Bandit', page: 'Page', fighter: 'Fighter', cleric: 'Cleric' } };
const parseSpots = (line) => String(line || '').split(' → ').map((x) => { const m = x.match(/^(\d+)(?:대|s)?\s+(.+)$/); return m ? { lv: +m[1], place: m[2] } : null; }).filter(Boolean);
function spotsLead(g, toc) {
  if (!g.spots || g.spotsInLead) return '';
  const sec = toc.find((x) => /레벨별 사냥터|Where to train/.test(x.title));
  const nick = SPOT_NICK[g.lang][g.slug] || '';
  return g.lang === 'ko'
    ? `<p class="g-spots"><strong>${esc(nick)} 사냥터</strong>: ${esc(g.spots)}.${sec ? ` 레벨마다 몇 방에 잡히는지와 필요 명중은 <a href="#${sec.id}">레벨별 사냥터</a> 표에 있어요.` : ''}</p>\n`
    : `<p class="g-spots"><strong>${esc(nick)} training spots</strong>: ${esc(g.spots)}.${sec ? ` Hits per kill and accuracy for each level are in the <a href="#${sec.id}">where to train</a> table.` : ''}</p>\n`;
}
function guideBody(g) {
  if (g.status === 'withheld') return `<article class="wrap prose guide-article"><p class="crumbs"><a href="${href(langPath(g.lang, '/guides/'))}">${T[g.lang].navGuides}</a></p><h1>${esc(g.h1)}</h1><section class="panel tr-review-note"><h2>${g.lang === 'ko' ? '자료 재검증 중 · 기존 안내 비공개' : 'Under review · previous advice withheld'}</h2><p>${esc(g.reviewReason)}</p><p>${g.lang === 'ko' ? '잘못된 추천을 계속 노출하지 않도록 기존 본문을 내렸어요. 현재 버전의 원문과 플레이 조건을 확보한 뒤 다시 공개할 예정이에요.' : 'The earlier body has been withheld to avoid presenting unsupported advice. It requires current-version original evidence before republication.'}</p><small>2026-11-10</small></section>${related(g)}</article>`;

  const toc = [];
  const body = g.body.replace(/<h2>(.*?)<\/h2>/g, (_,title) => { const id = `section-${toc.length+1}`; toc.push({id,title}); return `<h2 id="${id}">${title}</h2>`; })
    .replace(/<table>/g, '<div class="table-wrap"><table class="data">')
    .replace(/<\/table>/g, '</table></div>').replace('</p>', `</p>${AD_TOP}`)
    // {{price:<item id>}} in a guide is that item's current Free Market price, baked in at every build (same rule as the
    // quest money ranking: recent sold median, else the asking median with 3+ listings).
    .replace(/\{\{price:(\d+)\}\}/g, (_, id) => {
      const p = itemPrices.prices?.[id];
      const v = !p ? null : p.sold?.n >= 2 && p.sold.median ? p.sold.median : (p.selling?.n ?? p.n) >= 3 ? (p.selling?.median ?? p.median) : null;
      const day = String(itemPrices.updated || '').slice(5, 10).replace('-', '/');
      if (v == null) return `<span class="g-price">${g.lang === 'ko' ? '매물 적음' : 'few listings'}</span>`;
      return `<span class="g-price" title="${day}">${Math.round(v).toLocaleString(g.lang === 'ko' ? 'ko-KR' : 'en-US')}${g.lang === 'ko' ? ' 메소' : ' mesos'}</span>`;
    });
  return `<article class="wrap prose guide-article">
<p class="crumbs"><a href="${href(langPath(g.lang, '/guides/'))}">${T[g.lang].navGuides}</a></p>
<h1>${esc(g.h1)}</h1>
<p class="byline">${GUIDE_T[g.lang].byline(g)}</p>
${guideToolChips(g)}
${spotsLead(g, toc)}${g.toc !== false && toc.length > 2 ? `<nav class="guide-toc" aria-label="${g.lang==='ko'?'이 글의 순서':'On this page'}"><strong>${g.lang==='ko'?'이 글에서':'On this page'}</strong><ol>${toc.map(t=>`<li><a href="#${t.id}">${t.title}</a></li>`).join('')}</ol></nav>` : ''}
${body}
${guideToolCards(g)}
${related(g)}
<p class="muted">${GUIDE_T[g.lang].note.replace('{mail}', `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`).replace('{issues}', `<a href="${issuesUrl}" target="_blank" rel="noopener">${GUIDE_T[g.lang].issues}</a>`)}</p>
</article>`;
}

function guidesIndexBody(lang) {
  const items = publishedGuides
    .filter((g) => g.lang === lang)
    .map(
      (g) =>
        `<li><a href="${href(langPath(lang, guidePath(g)))}"><strong>${esc(g.h1)}</strong></a><p>${esc(g.desc)}</p><small class="muted">${fmtDate(g.updated)}</small></li>`
    )
    .join('');
  return `<article class="wrap prose"><h1>${GUIDE_T[lang].indexH1}</h1>
<p>${GUIDE_T[lang].indexLead}</p>
<p class="newbie-entry"><a href="${href(langPath(lang, '/guides/newbie/'))}"><strong>${NEWBIE_HUB[lang].h1}</strong></a> ${lang === 'ko' ? '처음 시작했다면 여기부터 보세요. 용어 뜻과 읽는 순서를 모았어요.' : 'New to the game? Start here: shorthand explained and a reading order.'}</p>
${hubFilter(lang,'공략 검색','Search guides')}
<ul class="guide-list">${items}</ul></article>`;
}

function hubFilter(lang,ko,en) {
  const label=lang==='ko'?ko:en;
  return `<div class="hub-filter" hidden><input type="search" aria-label="${label}" placeholder="${label}" autocomplete="off"><output aria-live="polite"></output></div>`;
}

// ---------- write ----------

fs.rmSync(out, { recursive: true, force: true });
// ---------- item pages ----------
// One page per item, so "<item> 시세" searches land on that item. Prices come from data/item-prices.json (player scans only,
// refreshed by scripts/fetch-item-prices.mjs before each build); which ones stay in search is data/item-index-keep.json.
const itemPrices = fs.existsSync(path.join(root, 'data/item-prices.json')) ? readJson('data/item-prices.json') : { updated: '', prices: {} };
const PRICES_DATE = (itemPrices.updated || BUILD_DATE).slice(0, 10);
const itemSlug = (i) => `${i.id}-${i.en.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`.replace(/-$/, '');
const itemPath = (i) => `/items/${itemSlug(i)}/`;
// Same headline rule as the worker: sales lead only with three or more of them (older snapshots may still say otherwise).
const headline = (p) => {
  if (!p) return null;
  const basis = p.sold?.n >= 3 ? 'sold' : p.selling ? 'selling' : p.sold ? 'sold' : 'buying';
  return p[basis] ? { ...p, basis, median: p[basis].median } : p;
};
const priceOf = (i) => headline(itemPrices.prices[i.id]);
// The live market list shows each item's median of the listings open right now, with the lowest ask and the count.
// Item pages and the item DB show that same number (saved by fetch-item-prices.mjs from /market/catalog, refreshed in
// the browser by assets/item.js), so a player never meets two different "prices" for one item. The 14-day summary
// (priceOf) still decides which pages exist and are indexed.
const NOW = itemPrices.now || {};
const nowOf = (i) => { const r = NOW[i.id]; return r ? { median: r[0], low: r[1], open: r[2] } : null; };
// No listing up right now: the last known price (the market list's recent typical price, else the 14-day median).
const RECENT = itemPrices.recent || {};
const lastPrice = (i) => RECENT[i.id] ?? priceOf(i)?.median;
const shownMedian = (i) => nowOf(i)?.median ?? lastPrice(i);
const itemName = (lang, i) => (lang === 'ko' && i.ko ? i.ko : i.en);
// Korean players search scrolls by shorthand ("장공 60%", "귀힘 60", "신이속 10%"), not by the client name
// ("장갑 Attack 주문서: 중급"). Scroll pages lead with that shorthand in the title, heading and description; the
// client name stays beside it. Tier percents follow the client: 하급 100%, 중급 60%, 상급 10%.
const SCROLL_GEAR = { 모자: '투', 귀고리: '귀', 상의: '상', 전신: '전', 하의: '하', 신발: '신', 장갑: '장', 방패: '방패', 망토: '망', 한손검: '한검', 한손도끼: '한도',
  한손둔기: '한둔', 단검: '단검', 완드: '완드', 스태프: '스태프', 양손검: '두검', 양손도끼: '두도', 양손둔기: '두둔', 창: '창', 폴암: '폴암', 활: '활', 석궁: '석궁', 클로: '아대', 펫: '펫' };
const SCROLL_STAT = { Attack: ['공', '공격력'], 'Weapon Attack': ['공', '공격력'], 'Magic Attack': ['마', '마력'], STR: ['힘', '힘'], DEX: ['덱', '덱스'], INT: ['인', '인트'], LUK: ['럭', '럭'],
  Accuracy: ['명', '명중률'], Evasion: ['회', '회피율'], Speed: ['이속', '이동속도'], Jump: ['점', '점프력'], DEF: ['방', '방어력'], HP: ['체', 'HP'], MP: ['엠', 'MP'],
  'Crit. Damage': ['크뎀', '크리티컬 데미지'], 'Crit. Rate': ['크리', '크리티컬 확률'], 'Weapon Def.': ['방', '물리방어력'], 'Magic Def.': ['마방', '마법방어력'] };
const SCROLL_TIER = { 하급: '100%', 중급: '60%', 상급: '10%', 혼돈: '혼돈' };
function scrollAlias(i) {
  const m = (i.ko || '').match(/^(.+?) (?:갑옷 |장비 )?(.+) 주문서: (하급|중급|상급|혼돈)$/);
  if (!m || !SCROLL_GEAR[m[1]] || !SCROLL_STAT[m[2]]) return null;
  const [sh, word] = SCROLL_STAT[m[2]], tier = SCROLL_TIER[m[3]];
  return { short: `${SCROLL_GEAR[m[1]]}${sh} ${tier}`, long: `${m[1]} ${word} 주문서 ${tier}`, tierKo: m[3] };
}
// The name a Korean page leads with: the shorthand for scrolls, the client name otherwise.
// English players search scrolls by success rate ("glove attack 60%"), which the client name hides behind a tier word.
// The rate goes after the unchanged client name so the name still reads as one game term for the translated pages.
const SCROLL_TIER_EN = { Lesser: '100%', Intermediate: '60%', Greater: '10%' };
const scrollRateEn = (i) => SCROLL_TIER_EN[((i.en || '').match(/ Scroll: (Lesser|Intermediate|Greater)\s*$/) || [])[1]] || '';
const itemSeoName = (lang, i) => { const a = lang === 'ko' && scrollAlias(i); return a ? a.short : lang !== 'ko' && scrollRateEn(i) ? `${i.en.trim()} (${scrollRateEn(i)})` : itemName(lang, i); };
const PRICED = itemsData.items.filter(priceOf);
// Items a monster drops also get a page (who drops it, where those monsters live, base stats): "who drops X" is how
// players, English-speaking ones above all, search for an item.
const ITEM_DETAILS = readJson('data/item-details.json').items;
const EQUIPMENT = collectEquipment({ items: itemsData.items, details: ITEM_DETAILS, dropIndex: DROP_INDEX, quests: QUESTS });
const ITEM_PAGES = itemsData.items.filter((i) => priceOf(i) || DROP_INDEX.has(i.id));
const ITEM_PAGE_IDS = new Set(ITEM_PAGES.map((i) => i.id));
const ITEMS_BY_ID = new Map(itemsData.items.map((i) => [i.id, i]));
// Only the items in data/item-index-keep.json stay in search; the rest are noindex and out of the sitemap (2026-11-15,
// user request before the AdSense resubmit: ~1,800 near-identical item pages made the site read as mass-generated).
const ITEM_INDEX_KEEP = new Set(readJson('data/item-index-keep.json').ids);
const INDEXABLE = ITEM_PAGES.filter((i) => ITEM_INDEX_KEEP.has(i.id));
const WEAPON_SUB = /Wand|Staff|Bow|Claw|Dagger|Spear|Pole ?Arm|Sword|Axe|Blunt|BW/;
// What each training route drops, for the route table: every reported drop of its monsters (quest items left out), the
// ones with a market price first (dearest first), then equipment and scrolls, then the rest. A price needs 3+ listings.
{
  const ITEM_BY_ID = new Map(itemsData.items.map((i) => [i.id, i]));
  const rank = (d) => (d.price ? 0 : d.cat === 'Equip' ? 1 : d.cat === 'Use' && Math.floor(d.id / 1000) >= 2040 && Math.floor(d.id / 1000) <= 2049 ? 2 : 3);
  for (const r of training.routes) {
    const seen = new Map();
    for (const id of r.mobIds) for (const d of MOB_BY_ID.get(id).drops || []) {
      if (d.cat === 'Quest' || seen.has(d.itemId)) continue;
      const i = ITEM_BY_ID.get(d.itemId), p = i && priceOf(i);
      seen.set(d.itemId, { id: d.itemId, ko: d.ko || d.en, en: d.en, cat: d.cat, price: p && p.n >= 3 ? lastPrice(i) : null,
        path: i && ITEM_PAGE_IDS.has(i.id) ? itemPath(i) : `/tools/market/?item=${d.itemId}`, rare: d.confidence === 'limited' });
    }
    r.drops = [...seen.values()].sort((a, b) => rank(a) - rank(b) || (b.price || 0) - (a.price || 0) || Number(a.rare) - Number(b.rare) || a.id - b.id).slice(0, 12)
      .map(({ cat, rare, ...d }) => d);
  }
}
const itemIcon = (id, size) => `<img src="https://maplestory.io/api/MCW/3.1/item/${id}/icon" alt="" width="${size}" height="${size}" loading="lazy">`;

// Korean players think in 만/억; elsewhere k/m/b (same as the live market page).
function mesoText(lang, n) {
  if (lang === 'ko') {
    if (n >= 1e8) return `${+(n / 1e8).toFixed(2)}억`;
    if (n >= 1e4) return `${+(n / 1e4).toFixed(n >= 1e6 ? 0 : 1)}만`;
    return n.toLocaleString('ko');
  }
  if (n >= 1e9) return `${+(n / 1e9).toFixed(2)}b`;
  if (n >= 1e6) return `${+(n / 1e6).toFixed(2)}m`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(1)}k`;
  return String(n);
}

const IT = {
  ko: {
    title: '{name} 시세 · 가격 (글클메 경매장·자유시장) | GMS Hub',
    // With a price the title carries it, so the search result answers the question before the click.
    titlePrice: '{name} 시세 {median} 메소 ({date}) · 글클메 경매장·자유시장 | GMS Hub',
    descNow: '{name} 글클메 자유시장 시세: 지금 판매 중 매물의 중앙값 {median} 메소 (판매 중 {open}건, 최저 {low}). 지금 파는 상점의 채널·방과 7일 추이도 보여 줘요.',
    nowHeadline: '판매 중 중앙값', nowSub: '판매 중 {open}건 · 최저 {low}', nowAsOf: '{date} 기준', nowAsOfLive: '방금 받은 실시간 시세예요', openN: '판매 {n}건', lastN: '최근 시세', lastHeadline: '최근 시세', lastSub: '지금은 판매 중인 매물이 없어요. 마지막으로 본 매물 기준이에요.',
    desc: '{name} 글클메 자유시장 시세: {basis} 중앙값 {median} 메소 (최근 매물 {n}건, {low}~{high}). 유저가 스캔한 상점 매물 기준이고, 7일 추이와 지금 파는 채널·방도 보여 줘요.',
    descNone: '{name} 글로벌 메이플 클래식 월드 아이템 정보 ({info}). 최근 스캔 시세가 아직 없어요. 상점을 스캔하면 시세가 바로 쌓여요.',
    h1: '{name} 시세',
    lead: '글로벌 메이플스토리 클래식 월드 자유시장에서 유저들이 직접 스캔한 상점 매물로 계산한 시세예요.',
    basis: { sold: '거래가', selling: '판매가', buying: '구매가' },
    headline: '{basis} 중앙값 · 최근 14일',
    count: '매물 {n}건',
    range: '최저 {low} ~ 최고 {high}',
    unit: '메소',
    kinds: { sold: '판매 완료', selling: '판매 중', buying: '구매 희망' },
    asOf: '시세 기준 {date} · 마지막 확인 {last}',
    none: '최근 14일 동안 스캔된 매물이 아직 없어요. 자유시장에서 이 아이템을 파는 상점을 스캔하면 바로 시세가 생겨요.',
    scan: '내 화면으로 상점 스캔하기',
    infoH: '아이템 정보',
    info: { cat: '분류', lv: '레벨', ko: '한글 이름', en: '영어 이름', id: '아이템 ID' },
    liveH: '실시간 매물과 7일 추이',
    liveNote: '이 부분은 페이지를 열 때 시세 서버에서 새로 받아 와요.',
    open: '지금 파는 곳 (최근 24시간, 낮은 가격순)',
    market: '실시간 시세 화면에서 자세히 보기',
    related: '비슷한 아이템 시세',
    tools: '같이 쓰면 좋은 도구',
    scrollTool: '주문서 성공 확률 계산기',
    damageTool: '사냥터별 몇 방 계산기',
    external: '다른 시세 사이트에서 보기',
    method: '시세는 유저가 직접 스캔하거나 올린 매물로 계산해요. 위 숫자는 지금 판매 중인 매물의 중앙값이고, 중앙값에서 5배 넘게 벗어난 가격은 빼요.',
    loading: '매물을 불러오는 중이에요…', failed: '실시간 매물을 불러오지 못했어요.', noData: '최근 7일 매물이 없어요.', noOpen: '최근 24시간 안에 확인한 판매 매물이 없어요.',
    table: { price: '가격', qty: '묶음', seller: '판매자', where: '위치', seen: '본 시각' },
    indexTitle: '글클메 아이템 시세·DB: 주문서·무기·방어구·소비 시세 {n}개 | GMS Hub',
    indexDesc: '글로벌 메이플 클래식 월드 아이템 {n}개의 자유시장 시세, 드랍하는 몬스터, 기본 능력치를 분류별로 모았어요. 시세는 매일 갱신돼요.',
    indexH1: '아이템 DB',
    indexLead: '아이템 {n}개를 이름으로 검색하세요. 아이템을 누르면 시세와 능력치, 드랍하는 몬스터가 나와요.',
    pricedH: '최근 시세가 있는 아이템',
    dropH: '드랍 아이템',
    titleDrop: '글클메 {name}: 드랍 몬스터·능력치·사냥 위치 | GMS Hub',
    descDrop: '{name} ({info}) 드랍 몬스터 {n}종과 그 몬스터가 나오는 맵, 기본 능력치를 정리했어요. 최근 시세가 있으면 함께 보여 줘요.',
    h1Drop: '{name}',
    leadDrop: '어떤 몬스터가 떨어뜨리는지, 어디서 잡는지, 기본 능력치는 얼마인지 정리했어요.',
    stats: { req: '착용 조건', job: '직업', slots: '업그레이드 가능 횟수', speed: '공격 속도', sell: '상점 판매가', noSell: 'NPC에 못 팔아요 (캐시 아이템)', base: '기본 능력치는 게임 클라이언트 데이터 기준이에요.' },
    jobs: { 0: '공용', 1: '전사', 2: '마법사', 4: '궁수', 8: '도적', 16: '해적' },
    speeds: { 2: '매우 빠름', 3: '매우 빠름', 4: '빠름', 5: '빠름', 6: '보통', 7: '느림', 8: '느림', 9: '매우 느림' },
    incs: { STR: 'STR', DEX: 'DEX', INT: 'INT', LUK: 'LUK', MHP: 'HP', MMP: 'MP', PAD: '공격력', MAD: '마력', PDD: '물리 방어력', MDD: '마법 방어력', ACC: '명중률', EVA: '회피율', Speed: '이동 속도', Jump: '점프력' },
    farm: '주로 나오는 곳',
    indexLink: '아이템별 시세 모아 보기',
    pageLink: '넓게 보기',
    cats: { Equip: '장비', Use: '소비', Etc: '기타', Setup: '설치' }
  },
  en: {
    title: '{name} Price – MapleStory Classic World Free Market | GMS Hub',
    titlePrice: '{name} Price: {median} mesos ({date}) – MapleStory Classic World | GMS Hub',
    descNow: '{name} price in MapleStory Classic World: median of the listings for sale now {median} mesos ({open} for sale, lowest {low}). With the shops selling it now, their channels and rooms, and a 7-day trend.',
    nowHeadline: 'Median of listings for sale', nowSub: '{open} for sale · lowest {low}', nowAsOf: 'As of {date}', nowAsOfLive: 'Live price, just loaded', openN: '{n} for sale', lastN: 'recent price', lastHeadline: 'Recent price', lastSub: 'Nothing for sale right now; this is from the last listings seen.',
    desc: '{name} price in MapleStory Classic World: {basis} median {median} mesos ({n} recent listings, {low}–{high}). From Free Market shops players scanned, with a 7-day trend and where it is for sale now.',
    descNone: '{name} in MapleStory Classic World ({info}). No scanned price in the last 14 days yet; scanning a shop that sells it adds one right away.',
    h1: '{name} Price',
    lead: 'Prices from Free Market shops players scanned in Global MapleStory Classic World.',
    basis: { sold: 'sold', selling: 'asking', buying: 'buying' },
    headline: '{basis} median · last 14 days',
    count: '{n} listings',
    range: 'Low {low} – high {high}',
    unit: 'mesos',
    kinds: { sold: 'Sold', selling: 'Asking', buying: 'Buying' },
    asOf: 'Prices as of {date} · last seen {last}',
    none: 'No scanned listings in the last 14 days yet. Scan a Free Market shop that sells it and the price shows up right away.',
    scan: 'Scan shops from my screen',
    infoH: 'Item info',
    info: { cat: 'Type', lv: 'Level', ko: 'Korean name', en: 'Name', id: 'Item ID' },
    liveH: 'Live listings and 7-day trend',
    liveNote: 'This part loads fresh from the price server when you open the page.',
    open: 'For sale now (last 24 hours, cheapest first)',
    market: 'Open it in the Live Market',
    related: 'Similar items',
    tools: 'Related tools',
    scrollTool: 'Scroll success calculator',
    damageTool: 'Hits-to-kill calculator',
    external: 'See it on other price sites',
    method: 'Prices come from listings players scanned or reported. The number above is the median of what is for sale now; prices more than 5× away from the median are left out.',
    loading: 'Loading listings…', failed: 'Could not load live listings.', noData: 'No listings in the last 7 days.', noOpen: 'No open listings seen in the last 24 hours.',
    table: { price: 'Price', qty: 'Bundle', seller: 'Seller', where: 'Where', seen: 'Seen' },
    indexTitle: 'MapleStory Classic World Item Database: Prices, Drops & Stats ({n} items) | GMS Hub',
    indexDesc: '{n} MapleStory Classic World items with Free Market prices, the monsters that drop them and base stats, grouped by type. Prices refresh daily.',
    indexH1: 'Item database',
    indexLead: 'Search {n} items by name. Open one to see its price history, which monsters drop it and its stats.',
    pricedH: 'Items with recent prices',
    dropH: 'Monster drops',
    titleDrop: '{name}: Who Drops It, Stats & Where to Farm – MapleStory Classic World | GMS Hub',
    descDrop: 'Which monsters drop {name} in MapleStory Classic World: {n} droppers, the maps they spawn on, and the item\'s base stats.',
    h1Drop: '{name}',
    leadDrop: 'Which monsters drop it, where to farm them, and its base stats.',
    stats: { req: 'Requirements', job: 'Class', slots: 'Upgrade slots', speed: 'Attack speed', sell: 'Sells to NPC for', noSell: 'Cannot be sold to an NPC (cash item)', base: 'Base stats come from the game client data.' },
    jobs: { 0: 'All classes', 1: 'Warrior', 2: 'Magician', 4: 'Bowman', 8: 'Thief', 16: 'Pirate' },
    speeds: { 2: 'Very fast', 3: 'Very fast', 4: 'Fast', 5: 'Fast', 6: 'Normal', 7: 'Slow', 8: 'Slow', 9: 'Very slow' },
    incs: { STR: 'STR', DEX: 'DEX', INT: 'INT', LUK: 'LUK', MHP: 'HP', MMP: 'MP', PAD: 'Weapon attack', MAD: 'Magic attack', PDD: 'Weapon defense', MDD: 'Magic defense', ACC: 'Accuracy', EVA: 'Avoidability', Speed: 'Speed', Jump: 'Jump' },
    farm: 'Most common on',
    indexLink: 'Browse prices by item',
    pageLink: 'Wide view',
    cats: { Equip: 'Equip', Use: 'Use', Etc: 'Etc', Setup: 'Setup' }
  }
};

const subLabel = (lang, i) => (lang === 'ko' ? PR.ko.subs[i.sub] : i.sub) || IT[lang].cats[i.cat] || i.cat;
const itemInfoText = (lang, i) => [subLabel(lang, i), i.lv ? `Lv. ${i.lv}` : ''].filter(Boolean).join(' · ');
const itemInfoHtml = (lang, i) => [subLabel(lang, i), i.lv ? `Lv. ${i.lv}` : ''].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('');

function itemDesc(lang, i) {
  const t = IT[lang];
  const p = priceOf(i);
  const name = lang === 'ko' ? itemName(lang, i) : itemSeoName(lang, i);
  if (!p) return DROP_INDEX.has(i.id) ? fill(t.descDrop, { name, info: itemInfoText(lang, i), n: DROP_INDEX.get(i.id).length }) : fill(t.descNone, { name, info: itemInfoText(lang, i) });
  const a = lang === 'ko' && scrollAlias(i), now = nowOf(i);
  const st = statsOf(i), mob = (DROP_INDEX.get(i.id) || []).filter(({ m }) => m.status === 'active').sort((x, y) => x.m.lv - y.m.lv)[0]?.m;
  const tail = lang === 'ko'
    ? `${st?.sold ? ` 최근 7일 ${st.sold}개 팔림.` : ''}${mob ? ` 드랍: ${monsterName(mob, lang)}(Lv. ${mob.lv}).` : ''}`
    : `${st?.sold ? ` ${st.sold} sold in 7 days.` : ''}${mob ? ` Dropped by ${monsterName(mob, lang)} (Lv. ${mob.lv}).` : ''}`;
  if (now) return fill(t.descNow, { name: a ? `${a.short}(${a.long}, ${i.ko})` : name, median: mesoText(lang, now.median), open: now.open, low: mesoText(lang, now.low) }).replace(/ 지금 파는 상점의 채널·방과 7일 추이도 보여 줘요\.$| With the shops selling it now, their channels and rooms, and a 7-day trend\.$/, '') + tail;
  if (a) return `글클메 ${a.short}(${a.long}, ${i.ko}) 자유시장 시세: ${t.basis[p.basis]} 중앙값 ${mesoText(lang, p.median)} 메소, 최근 매물 ${p.n}건(${mesoText(lang, p.low)}~${mesoText(lang, p.high)}).` + tail;
  return fill(t.desc, { name, basis: t.basis[p.basis], median: mesoText(lang, p.median), n: p.n, low: mesoText(lang, p.low), high: mesoText(lang, p.high) }).replace(/ 유저가 스캔한 상점 매물 기준이고, 7일 추이와 지금 파는 채널·방도 보여 줘요\.$| From Free Market shops players scanned, with a 7-day trend and where it is for sale now\.$/, '') + tail;
}

// Monsters reported to drop this item (community reports, see the bestiary), available maps first, then by level.
function dropMonsters(lang, i) {
  const ko = lang === 'ko';
  const rows = (DROP_INDEX.get(i.id) || []).slice().sort((a, b) => (a.m.status === 'active' ? 0 : 1) - (b.m.status === 'active' ? 0 : 1) || a.m.lv - b.m.lv);
  if (!rows.length) return '';
  const status = (m) => m.status === 'active' ? '' : `<span class="monster-tag status-${m.status}">${m.status === 'upcoming' ? (ko ? '11/18 개방' : 'Opens Nov 18') : (ko ? '미개방' : 'Unreleased')}</span>`;
  return `<section class="panel item-drop-mobs" id="item-drops"><h2>${ko ? '드랍하는 몬스터' : 'Dropped by'} <small class="muted">${rows.length}</small></h2>
<p class="muted note"><button type="button" class="info-link" data-info="drop-reports">ⓘ ${ko ? '드랍 제보는 어떻게 모아요?' : 'Where do drop lists come from?'}</button></p>
<ul class="monster-related">${rows.map(({ m, confidence }) => `<li><a href="${href(langPath(lang, monsterPath(m)))}"><img class="monster-sprite" src="${href(`/assets/monsters/${m.id}.gif`)}" width="64" height="64" alt="" loading="lazy"><span><strong>${esc(monsterName(m, lang))}</strong><small>Lv. ${m.lv} · HP ${new Intl.NumberFormat('en-US').format(m.hp)} · ${confidence === 'repeated' ? (ko ? '반복 제보' : 'Repeated reports') : (ko ? '제보 적음' : 'Limited reports')}</small>${status(m)}${farmMaps(lang, m)}</span></a></li>`).join('')}</ul></section>`;
}

// The two open maps with the most of this monster: where a player would actually go to farm the drop.
function farmMaps(lang, m) {
  const maps = (m.locations || []).filter((l) => l.availability === 'open').sort((a, b) => b.count - a.count).slice(0, 2);
  return maps.length ? `<small class="farm-maps">${IT[lang].farm}: ${maps.map((l) => `<span translate="no">${esc(lang === 'ko' ? l.ko || l.en : l.en)}</span>`).join('')}</small>` : '';
}

// Base stats from client data; only rows the item actually has.
function itemStats(lang, i) {
  const t = IT[lang];
  const d = ITEM_DETAILS[i.id];
  // Cash items cannot be sold to an NPC at all: say so instead of leaving the row out (owner 2026-12-03).
  const cash = i.cash || i.cat === 'Cash';
  if (!d) return cash ? [[t.stats.sell, t.stats.noSell]] : [];
  const rows = [];
  const req = d.req || {};
  const reqParts = [req.lv ? `Lv. ${req.lv}` : '', ...['str', 'dex', 'int', 'luk'].filter((k) => req[k]).map((k) => `${k.toUpperCase()} ${req[k]}`)].filter(Boolean);
  if (reqParts.length && i.cat === 'Equip') rows.push([t.stats.req, `<ul class="item-req">${reqParts.map((x) => `<li>${x}</li>`).join('')}</ul>`]);
  if (i.cat === 'Equip') rows.push([t.stats.job, req.job ? `<ul class="item-req">${Object.entries(t.jobs).filter(([b]) => b > 0 && req.job & b).map(([, n]) => `<li>${n}</li>`).join('')}</ul>` : t.jobs[0]]);
  for (const [k, v] of Object.entries(d.inc || {})) rows.push([t.incs[k] || k, `+${v}`]);
  if (d.speed) rows.push([t.stats.speed, `<span>${t.speeds[d.speed] || ''}</span><span>(${d.speed})</span>`]);
  if (d.slots) rows.push([t.stats.slots, `${d.slots}`]);
  if (d.sell) rows.push([t.stats.sell, `${mesoText(lang, d.sell)} ${t.unit}`]);
  else if (cash) rows.push([t.stats.sell, t.stats.noSell]);
  return rows;
}

// Quests that ask for this item or hand it out: the main reason players look up etc. items.
function itemQuests(lang, i) {
  const ko = lang === 'ko';
  const need = QUESTS.filter((q) => !q.expired && q.bring.some((x) => x.id === i.id));
  const give = QUESTS.filter((q) => !q.expired && q.gets.some((x) => x.id === i.id));
  if (!need.length && !give.length) return '';
  const list = (qs) => `<ul class="monster-routes">${qs.slice(0, 12).map((q) => { const inner = `<strong>${esc(q.name)}</strong><small>${q.lv ? `<span>Lv. ${q.lv}</span>` : ''}<span>${esc(questArea(q.area, lang))}</span></small>`; return `<li>${questPath(q) ? `<a href="${href(langPath(lang, questPath(q)))}">${inner}</a>` : `<span>${inner}</span>`}</li>`; }).join('')}</ul>`;
  return `<section class="panel" id="item-quests">${need.length ? `<h2>${ko ? '이 아이템이 필요한 퀘스트' : 'Quests that need it'} <small class="muted">${need.length}</small></h2>${list(need)}` : ''}${give.length ? `<h2>${ko ? '보상으로 주는 퀘스트' : 'Quest rewards'} <small class="muted">${give.length}</small></h2>${list(give)}` : ''}</section>`;
}

// Same type first, then nearest level; only items with a page are linked.
function relatedItems(i) {
  return ITEM_PAGES
    .filter((x) => x.id !== i.id && x.cat === i.cat && (x.sub === i.sub || !i.sub))
    .sort((a, b) => Math.abs((a.lv || 0) - (i.lv || 0)) - Math.abs((b.lv || 0) - (i.lv || 0)) || a.id - b.id)
    .slice(0, 8);
}

const itemLink = (lang, i, searchable = false) => {
  const p = priceOf(i);
  return `<li${searchable ? ` data-alias="${esc([i.ko,i.en].filter(Boolean).join(' '))}"` : ''}><a href="${href(langPath(lang, itemPath(i)))}">${itemIcon(i.id, 24)}<span>${esc(itemSeoName(lang, i))}</span><small>${p ? (nowOf(i) ? `${mesoText(lang, nowOf(i).median)} · ${fill(IT[lang].openN, { n: nowOf(i).open })}` : `${mesoText(lang, lastPrice(i))} · ${IT[lang].lastN}`) : itemInfoHtml(lang, i)}</small></a></li>`;
};

// Categories for the priced part of the item DB, so "글클메 주문서 시세"-style searches find a heading that matches.
const isScroll = (i) => i.cat === 'Use' && / 주문서|Scroll/.test(`${i.ko || ''} ${i.en}`);
const isThrown = (i) => i.cat === 'Use' && /Thrown|Arrow|Bullet/.test(i.sub || '');
const PRICE_CATS = [
  { slug: 'scrolls', ko: '주문서', en: 'Scrolls', icon: 'scroll', test: isScroll },
  { slug: 'weapons', ko: '무기', en: 'Weapons', icon: 'sword', test: (i) => i.cat === 'Equip' && WEAPON_SUB.test(i.sub || '') },
  { slug: 'armor', ko: '방어구·장신구', en: 'Armor and accessories', icon: 'slime', test: (i) => i.cat === 'Equip' && !WEAPON_SUB.test(i.sub || '') && i.sub !== 'Cash' },
  { slug: 'throwing-stars', ko: '표창·화살', en: 'Throwing stars and arrows', icon: 'bag', test: isThrown },
  { slug: 'consumables', ko: '물약·소비', en: 'Potions and consumables', icon: 'bag', test: (i) => i.cat === 'Use' && !isScroll(i) && !isThrown(i) },
  { slug: 'materials', ko: '기타·재료', en: 'Materials and etc.', icon: 'coin', test: (i) => i.cat === 'Etc' || i.cat === 'Setup' }
].map((c) => ({ ...c, items: PRICED.filter((i) => c.test(i) && priceOf(i)?.n >= 1).sort((a, b) => priceOf(b).n - priceOf(a).n || priceOf(b).median - priceOf(a).median) }));
const priceCatName = (lang, c) => (lang === 'ko' ? c.ko : c.en);

// Plain-sentence answers under the price, written into the page HTML at build time. The live numbers above load in the
// browser, which search engines and AI assistants do not read; these sentences are what they can quote: how much the
// item costs, which monsters drop it, and whether an NPC shop pays about as much. Same numbers as the headline, dated.
const ANS = {
  ko: {
    h: '{name} 한눈에 보기',
    qPrice: '글클메 {name} 시세는 얼마예요?',
    aNow: '자유시장 상점에 올라온 매물의 중앙값은 {median} 메소예요. 판매 중인 매물은 {open}건이고 가장 싼 매물은 {low} 메소예요 ({date} 기준).',
    aRange: '최근 14일 동안 올라온 매물은 {low}~{high} 메소 사이였어요.',
    aLast: '지금 판매 중인 매물은 없고, 마지막으로 확인된 시세는 {median} 메소예요 ({date} 기준).',
    qDrop: '{name} 드랍 몬스터는?',
    aDrop: '드랍 제보가 있는 몬스터는 {n}종이에요: {list}.',
    aDropMore: '드랍 제보가 있는 몬스터는 {n}종이에요. 레벨이 낮은 순으로 {list} 등이 있어요.',
    qNpc: 'NPC 상점에 파는 게 나아요?',
    aNpcLow: 'NPC 상점은 {sell} 메소를 줘요. 시세의 {pct}% 정도라 자유시장에 파는 편이 나아요.',
    aNpcHigh: 'NPC 상점은 {sell} 메소를 줘요. 시세의 {pct}%라서 자유시장에 올리기보다 NPC 상점에 파는 편이 나아요.'
  },
  en: {
    h: '{name} at a glance',
    qPrice: 'How much is {name} in MapleStory Classic World?',
    aNow: 'Free Market shops are asking a median of {median} mesos for it. {open} are for sale right now and the cheapest is {low} mesos (as of {date}).',
    aRange: 'Over the last 14 days listings ran from {low} to {high} mesos.',
    aLast: 'None are for sale right now. The last known price is {median} mesos (as of {date}).',
    qDrop: 'Which monsters drop {name}?',
    aDrop: 'Players have reported it from these monsters ({n}): {list}.',
    aDropMore: 'Players have reported it from {n} monsters. The lowest-level ones are {list}.',
    qNpc: 'Is it better to sell {name} to an NPC shop?',
    aNpcLow: 'An NPC shop pays {sell} mesos, about {pct}% of the market price, so the Free Market is the better place to sell it.',
    aNpcHigh: 'An NPC shop pays {sell} mesos, {pct}% of the market price, so selling it to the NPC beats listing it.'
  }
};
// Each item's own market activity over the live catalog window (7 days): sightings, shops, sales, the sold median and the
// day-over-day move of its typical price (scripts/fetch-item-prices.mjs saves them). These, and where the item stands among
// items of the same kind, are what make one item page read differently from the next (2026-11-22, owner).
const STATS = itemPrices.stats || {};
const statsOf = (i) => { const r = STATS[i.id]; return r ? { records: r[0], shops: r[1], sold: r[2], soldMedian: r[3], day: r[4] } : null; };
const PRICE_RANK = new Map();
{
  const groups = new Map();
  for (const i of PRICED) { const v = nowOf(i)?.median; if (!v) continue; const k = `${i.cat}|${i.sub || ''}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push([i, v]); }
  for (const list of groups.values()) { list.sort((a, b) => b[1] - a[1]); list.forEach(([i], n) => PRICE_RANK.set(i.id, { rank: n + 1, of: list.length })); }
}
const SALES_RANK = new Map();
{
  const groups = new Map();
  for (const i of PRICED) { const st = statsOf(i); if (!st) continue; const k = `${i.cat}|${i.sub || ''}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push([i, st]); }
  for (const list of groups.values()) {
    list.sort((a, b) => b[1].sold - a[1].sold || b[1].records - a[1].records);
    list.forEach(([i], n) => SALES_RANK.set(i.id, { rank: n + 1, of: list.length }));
  }
}
// Korean particle after a word: 은/는, 이/가, 이에요/예요 (batchim decides; digits and Latin letters by how they are read).
const hasBatchim = (w) => { const c = String(w).trim().slice(-1); const n = c.charCodeAt(0); if (n >= 0xac00 && n <= 0xd7a3) return (n - 0xac00) % 28 !== 0; return /[013678LMNRlmnr]$/.test(c); };
const josa = (w, a, b) => (hasBatchim(w) ? a : b);
// 으로/로: a ㄹ batchim takes 로 (1 일, 7 칠, 8 팔, 길, …).
const euro = (w) => { const c = String(w).trim().slice(-1), n = c.charCodeAt(0); const rieul = (n >= 0xac00 && n <= 0xd7a3 && (n - 0xac00) % 28 === 8) || /[178]$/.test(c); return hasBatchim(w) && !rieul ? '으로' : '로'; };
// What the item is, in a few words: "Lv. 15 도적 모자", "장갑 공격력 주문서", "소비 아이템".
function itemWhat(lang, i) {
  const ko = lang === 'ko', d = ITEM_DETAILS[i.id] || {}, req = d.req || {};
  const kind = i.sub ? subLabel(lang, i) : (IT[lang].cats[i.cat] || i.cat);
  if (i.cat !== 'Equip') return ko ? (i.sub ? kind : `${kind} 아이템`) : (i.sub ? kind.toLowerCase() : `${kind.toLowerCase()} item`);
  const jobs = req.job ? Object.entries(IT[lang].jobs).filter(([b]) => b > 0 && req.job & b).map(([, n]) => n) : [];
  const who = jobs.length ? jobs.join('·') : (ko ? '공용' : 'all-class');
  return ko ? `${req.lv ? `Lv. ${req.lv} ` : ''}${who} ${kind}` : `${req.lv ? `level ${req.lv} ` : ''}${who.toLowerCase()} ${kind.toLowerCase()}`;
}
// The first sentence under the title: what it is and how it traded this week, all from this item's own data.
function itemLead(lang, i) {
  const ko = lang === 'ko', name = itemSeoName(lang, i), what = itemWhat(lang, i), st = statsOf(i), nf = new Intl.NumberFormat(lang);
  const head = ko ? `${name}${josa(name, '은', '는')} ${what}${josa(what, '이에요', '예요')}.` : `${name} is a ${what}.`;
  // No activity numbers at all means the fetch failed, not that the item is quiet: then only say what it is.
  if (!st) return Object.keys(STATS).length ? `${head} ${ko ? '최근 7일에는 자유시장 매물이 거의 없었어요.' : 'It hardly appeared in the Free Market over the last 7 days.'}` : head;
  const seen = ko ? `최근 7일 동안 자유시장${st.shops ? ` 상점 ${nf.format(st.shops)}곳` : ''}에서 ${nf.format(st.records)}번 보였고` : `Over the last 7 days it was seen ${nf.format(st.records)} times${st.shops ? ` in ${nf.format(st.shops)} Free Market shops` : ' in the Free Market'}`;
  const sold = ko ? (st.sold ? `${nf.format(st.sold)}개가 팔렸어요.` : '팔린 기록은 아직 없어요.') : (st.sold ? ` and ${nf.format(st.sold)} sold.` : ', with no sale recorded yet.');
  return ko ? `${head} ${seen}, ${sold}` : `${head} ${seen}${sold}`;
}
// [{ q, qHtml, html, text }]: html for the page (monsters linked), text for the FAQ structured data.
function itemAnswers(lang, i) {
  const a = ANS[lang] || ANS.en;
  const p = priceOf(i);
  if (!p) return [];
  const nf = new Intl.NumberFormat(lang);
  const name = itemSeoName(lang, i);
  const out = [];
  const add = (q, tpl, vars, htmlVars = vars) => out.push({ q: fill(q, { name }), qHtml: esc(fill(q, { name })), text: fill(tpl, vars), html: fill(esc(tpl), htmlVars) });
  const now = nowOf(i), last = lastPrice(i);
  if (now) {
    const range = p.low && p.high && p.high > p.low ? ' ' + fill(a.aRange, { low: nf.format(p.low), high: nf.format(p.high) }) : '';
    // Worded by the item's own market: a crowded listing board, a thin one, or a single shop; a wide or a narrow range.
    const ko = lang === 'ko', wide = p.low && p.high && p.high >= p.low * 3;
    const lead = now.open >= 10
      ? (ko ? `지금 ${now.open}건이 걸려 있고 중앙값은 ${nf.format(now.median)} 메소예요. 가장 싼 건 ${nf.format(now.low)} 메소예요.` : `${now.open} are listed right now at a median of ${nf.format(now.median)} mesos; the cheapest is ${nf.format(now.low)}.`)
      : now.open > 1
      ? (ko ? `판매 중인 매물이 ${now.open}건뿐이라 값이 쉽게 움직여요. 지금 중앙값은 ${nf.format(now.median)} 메소, 가장 싼 건 ${nf.format(now.low)} 메소예요.` : `Only ${now.open} are for sale, so the price moves easily: median ${nf.format(now.median)} mesos, cheapest ${nf.format(now.low)}.`)
      : (ko ? `지금은 한 곳에서만 ${nf.format(now.median)} 메소에 팔고 있어요.` : `Just one shop is selling it right now, at ${nf.format(now.median)} mesos.`);
    const why = i.cat === 'Equip' ? (ko ? '옵션이나 작 상태에 따라' : 'which usually follows options and scroll results') : isScroll(i) ? (ko ? '급처 매물과 묶음 판매 때문에' : 'driven by quick-sale listings and bundles') : (ko ? '판매자마다' : 'varying from seller to seller');
    const pr = PRICE_RANK.get(i.id), kindName = i.sub ? subLabel(lang, i) : (IT[lang].cats[i.cat] || i.cat);
    const rankLine = pr && pr.of >= 5 ? (pr.rank <= 3 ? (ko ? ` ${kindName} ${pr.of}종 중 ${pr.rank === 1 ? '가장 비싸요' : `${pr.rank}번째로 비싸요`}.` : ` It is the ${pr.rank === 1 ? 'most expensive' : `number ${pr.rank} by price`} of ${pr.of} ${kindName.toLowerCase()} items.`)
      : pr.rank > pr.of - 3 ? (ko ? ` ${kindName} ${pr.of}종 중 가장 싼 편이에요.` : ` It is among the cheapest of ${pr.of} ${kindName.toLowerCase()} items.`) : '') : '';
    const span = p.low && p.high && p.high > p.low
      ? (wide ? (ko ? ` 최근 14일 가격 폭이 ${nf.format(p.low)}~${nf.format(p.high)} 메소로 넓어서, ${why} 값이 크게 달라요.` : ` Over 14 days prices ran from ${nf.format(p.low)} to ${nf.format(p.high)} mesos, a wide spread ${why}.`)
        : (ko ? ` 최근 14일 동안은 ${nf.format(p.low)}~${nf.format(p.high)} 메소 사이에서 움직였어요.` : ` Over 14 days it moved between ${nf.format(p.low)} and ${nf.format(p.high)} mesos.`)) : '';
    add(a.qPrice, `${lead}${rankLine}${span} (${PRICES_DATE}${ko ? ' 기준' : ''})`.replace(/[{}]/g, ''), {});
  } else if (last) {
    add(a.qPrice, a.aLast, { median: nf.format(last), date: PRICES_DATE });
  }
  const mobs = (DROP_INDEX.get(i.id) || []).filter(({ m }) => m.status === 'active').sort((x, y) => x.m.lv - y.m.lv);
  if (mobs.length) {
    const shown = mobs.slice(0, 4);
    const label = (m) => `${monsterName(m, lang)} (Lv. ${m.lv})`;
    const tpl = mobs.length > shown.length ? a.aDropMore : a.aDrop;
    const where = (shown[0].m.locations || []).filter((l) => l.availability === 'open').sort((x, y) => y.count - x.count)[0];
    const farm = where ? (lang === 'ko' ? ` ${monsterName(shown[0].m, lang)}${josa(monsterName(shown[0].m, lang), '은', '는')} ${where.ko || where.en}에 가장 많이 나와요.` : ` ${monsterName(shown[0].m, lang)} is most common in ${where.en}.`) : '';
    add(a.qDrop, tpl + farm.replace(/[{}]/g, ''), { n: mobs.length, list: shown.map(({ m }) => label(m)).join(', ') },
      { n: mobs.length, list: shown.map(({ m }) => `<a href="${href(langPath(lang, monsterPath(m)))}">${esc(label(m))}</a>`).join(', ') });
  }
  // How much it trades and where it stands among items of the same kind.
  const st = statsOf(i), rank = SALES_RANK.get(i.id), ko = lang === 'ko', kind = i.sub ? subLabel(lang, i) : (IT[lang].cats[i.cat] || i.cat);
  if (st) {
    const parts = [ko ? `최근 7일 동안 ${st.shops ? `상점 ${nf.format(st.shops)}곳에서 ` : ''}${nf.format(st.records)}번 보였고 ${st.sold ? `${nf.format(st.sold)}개가 팔렸어요.` : '팔린 기록은 아직 없어요. 걸린 값이 실제 거래가보다 높을 수 있어요.'}`
      : `Over the last 7 days it was seen ${nf.format(st.records)} times${st.shops ? ` in ${nf.format(st.shops)} shops` : ''}; ${st.sold ? `${nf.format(st.sold)} sold.` : 'none has been recorded as sold, so asking prices may run above real deals.'}`];
    if (rank && rank.of >= 3 && rank.rank <= 10 && st.sold) parts.push(ko ? `${kind} ${rank.of}종 가운데 ${rank.rank === 1 ? '가장 많이 팔렸어요' : `${rank.rank}번째로 많이 팔렸어요`}.` : `Among ${rank.of} ${kind.toLowerCase()} items it is ${rank.rank === 1 ? 'the best seller' : `number ${rank.rank} by sales`}.`);
    add(ko ? '{name} 얼마나 거래돼요?' : 'How much does {name} trade?', parts.join(' ').replace(/[{}]/g, ''), {});
  }
  // Is the asking price above what it actually sells for, and which way it moved since yesterday.
  if (now && st) {
    const lines = [];
    if (st.soldMedian && st.sold >= 2) {
      const gap = Math.round(((now.median - st.soldMedian) / st.soldMedian) * 100);
      lines.push(gap > 10 ? (ko ? `실제로 팔린 값의 중앙값은 ${nf.format(st.soldMedian)} 메소라, 지금 걸린 값이 ${gap}% 높아요. 흥정해 볼 만해요.` : `It actually sells for a median of ${nf.format(st.soldMedian)} mesos, so today's asks are ${gap}% higher; worth haggling.`)
        : gap < -10 ? (ko ? `지금 걸린 값이 실제로 팔린 값(${nf.format(st.soldMedian)} 메소)보다 ${-gap}% 낮아요. 싸게 나온 편이에요.` : `Today's asks are ${-gap}% below what it sells for (${nf.format(st.soldMedian)} mesos), so it is cheap right now.`)
        : (ko ? `지금 걸린 값과 실제로 팔린 값(${nf.format(st.soldMedian)} 메소)이 비슷해요.` : `Asks are close to what it actually sells for (${nf.format(st.soldMedian)} mesos).`));
    }
    if (now.low && now.median && now.low < now.median * 0.7) lines.push(ko ? `가장 싼 매물(${nf.format(now.low)} 메소)은 중앙값보다 ${Math.round((1 - now.low / now.median) * 100)}% 싸요.` : `The cheapest listing (${nf.format(now.low)} mesos) is ${Math.round((1 - now.low / now.median) * 100)}% under the median.`);
    if (st.day && Math.abs(st.day) >= 3) lines.push(ko ? `하루 사이 보통 가격이 ${Math.abs(st.day)}% ${st.day > 0 ? '올랐어요' : '내렸어요'}.` : `Its typical price ${st.day > 0 ? 'rose' : 'fell'} ${Math.abs(st.day)}% since yesterday.`);
    if (lines.length) add(ko ? '{name} 지금 사면 비싸요?' : 'Is {name} overpriced right now?', lines.join(' ').replace(/[{}]/g, ''), {});
  }
  const sell = ITEM_DETAILS[i.id]?.sell || 0, market = now?.median ?? last;
  if (sell && market) {
    const pct = Math.round((sell / market) * 100);
    if (pct >= 1) add(a.qNpc, pct >= 90 ? a.aNpcHigh : a.aNpcLow, { sell: nf.format(sell), pct });
  }
  return out;
}
function itemAnswersHtml(lang, i) {
  const rows = itemAnswers(lang, i);
  if (!rows.length) return '';
  const a = ANS[lang] || ANS.en;
  return `<section class="panel item-answers"><h2>${esc(fill(a.h, { name: itemSeoName(lang, i) }))}</h2>
${rows.map((r) => `<h3>${r.qHtml}</h3><p>${r.html}</p>`).join('\n')}</section>`;
}
function itemFaqLd(lang, i) {
  const rows = itemAnswers(lang, i);
  return rows.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: rows.map((r) => ({ '@type': 'Question', name: r.q, acceptedAnswer: { '@type': 'Answer', text: r.text } })) }] : [];
}

function itemBody(lang, i) {
  const t = IT[lang];
  const p = priceOf(i);
  const name = itemName(lang, i);
  const nf = new Intl.NumberFormat(lang);
  const kinds = p ? ['sold', 'selling', 'buying'].filter((k) => p[k]).map((k) => `<li><span>${t.kinds[k]}</span><b>${nf.format(p[k].median)}</b><small>${fill(t.count, { n: p[k].n })}</small></li>`).join('') : '';
  const now = nowOf(i);
  const price = p && now
    ? `<p class="item-headline-label">${t.nowHeadline}</p>
<p class="item-headline"><b data-now="median">${nf.format(now.median)}</b> <span>${t.unit}</span></p>
<p class="muted" data-now="sub">${fill(t.nowSub, { open: now.open, low: nf.format(now.low) })}</p>
<p class="muted note">${fill(t.nowAsOf, { date: PRICES_DATE })}</p>`
    : p
    ? `<p class="item-headline-label">${t.lastHeadline}</p>
<p class="item-headline"><b>${nf.format(lastPrice(i))}</b> <span>${t.unit}</span></p>
<p class="muted">${t.lastSub}</p>
<p class="muted note">${fill(t.asOf, { date: PRICES_DATE, last: p.last.slice(0, 10) })}</p>`
    : `<p>${t.none}</p><p><a class="btn small-btn" href="${href(langPath(lang, '/tools/scan/'))}">● ${t.scan}</a></p>`;
  const rows = [
    [t.info.cat, `<span>${esc(IT[lang].cats[i.cat] || i.cat)}</span>${i.sub ? `<span>${esc(subLabel(lang, i))}</span>` : ''}`],
    i.lv ? [t.info.lv, `${i.lv}`] : null,
    lang === 'ko' ? [t.info.en, esc(i.en)] : i.ko ? [t.info.ko, esc(i.ko)] : null,
    [t.info.id, `${i.id}`],
    ...itemStats(lang, i)
  ].filter(Boolean);
  const dropOnly = !p && DROP_INDEX.has(i.id);
  const drops = dropMonsters(lang, i);
  const quests = itemQuests(lang, i);
  const ko = lang === 'ko';
  const sections = [
    p && ['mk-detail', ko ? '시세' : 'Prices'],
    dropOnly && drops && ['item-drops', ko ? '드랍 몬스터' : 'Dropped by'],
    ['item-info', t.infoH],
    !dropOnly && drops && ['item-drops', ko ? '드랍 몬스터' : 'Dropped by'],
    quests && ['item-quests', ko ? '퀘스트' : 'Quests'],
    ['item-related', ko ? '비슷한 아이템' : 'Similar items']
  ].filter(Boolean);
  const tools = [
    i.cat === 'Use' && /\bScroll\b/.test(i.en) ? `<a href="${href(langPath(lang, '/tools/scroll/'))}">${t.scrollTool}</a>` : '',
    i.cat === 'Equip' && WEAPON_SUB.test(i.sub || '') ? `<a href="${href(langPath(lang, '/tools/damage/'))}">${t.damageTool}</a>` : ''
  ].filter(Boolean);
  return `<section class="page-head wrap">
<p class="crumbs"><a href="${href(langPath(lang, '/tools/market/'))}">${T[lang].navMarket}</a><span aria-hidden="true"> › </span><a href="${href(langPath(lang, '/items/'))}">${t.indexH1}</a></p>
<span class="badge-game">${esc(T[lang].gameBadge)}</span>
<h1 class="item-title">${itemIcon(i.id, 40)}<span>${esc(fill(dropOnly ? t.h1Drop : t.h1, { name: itemSeoName(lang, i) }))}${lang === 'ko' && scrollAlias(i) ? `<small class="en-name">${esc(scrollAlias(i).long)} · ${esc(i.ko)} · ${esc(i.en)}</small>` : lang === 'ko' && i.ko ? `<small class="en-name">${esc(i.en)}</small>` : ''}</span></h1>
<p class="lead">${esc(itemLead(lang, i))}</p>
</section>
<div class="wrap item-page">
<nav class="section-links" aria-label="${ko ? '상세 정보' : 'On this page'}">${sections.map(([id, label]) => `<a href="#${id}">${label}</a>`).join('')}</nav>
${dropOnly ? drops : ''}
${p ? marketBrowser(lang, i.id, `<div class="item-price">${price}</div>`) : ``}
${p ? plusTeaser(lang, 'item') : ''}
${itemAnswersHtml(lang, i)}
<section class="panel item-info" id="item-info"><h2>${t.infoH}</h2><dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
${tools.length ? `<h3>${t.tools}</h3><p>${tools.join(' · ')}</p>` : ''}</section>
${dropOnly ? '' : drops}
${quests}
<section class="panel" id="item-related"><h2>${t.related}</h2><ul class="item-links">${relatedItems(i).map((x) => itemLink(lang, x)).join('')}</ul></section>
<p class="muted small"><button type="button" class="info-link" data-info="item-method" data-sites="${esc(JSON.stringify(PRICE_SITES.map((x) => ({ name: x.name, url: x.url.replace('{id}', i.id).replace('{en}', encodeURIComponent(i.en)) }))))}">ⓘ ${lang === 'ko' ? '시세는 어떻게 계산해요?' : 'How are prices worked out?'}</button></p>
</div>
`;
}

function itemsIndexBody(lang) {
  const t = IT[lang];
  const n = ITEM_PAGES.length;
  const catalog = [...PRICE_CATS, { slug: 'cash', ko: '캐시', en: 'Cash items',
    items: PRICED.filter(i => i.cat === 'Cash' || (i.cat === 'Equip' && i.sub === 'Cash')) }];
  const group = (list, sort) => ['Equip', 'Use', 'Etc', 'Setup']
    .map((cat) => [cat, list.filter((i) => i.cat === cat).sort(sort)])
    .filter(([, l]) => l.length);
  const section = (cat, list) => `<section class="panel"><h3>${t.cats[cat]} <small class="muted">${list.length}</small></h3><ul class="item-links">${list.map((i) => itemLink(lang, i, true)).join('')}</ul></section>`;
  const dropOnly = ITEM_PAGES.filter((i) => !priceOf(i));
  return `${pageHead(lang, 'coin', t.indexH1, fill(t.indexLead, { n, p: PRICED.length }))}
<div class="wrap item-page">
${hubFilter(lang,'아이템 이름 검색','Search by item name')}
<h2>${t.pricedH}</h2>
<nav class="chips item-cats" aria-label="${lang === 'ko' ? '분류' : 'Categories'}">${catalog.filter((c) => c.items.length).map((c) => `<a class="chip" href="#${c.slug}">${esc(priceCatName(lang, c))} <small>${c.items.length}</small></a>`).join('')}</nav>
${catalog.filter((c) => c.items.length).map((c) => `<section class="panel" id="${c.slug}"><h3>${esc(lang === 'ko' ? `${c.ko} 시세` : `${c.en} prices`)} <small class="muted">${c.items.length}</small></h3><ul class="item-links">${c.items.map((i) => itemLink(lang, i, true)).join('')}</ul></section>`).join('\n')}
<h2>${t.dropH}</h2>
${group(dropOnly, (a, b) => (a.lv || 0) - (b.lv || 0) || a.id - b.id).map(([cat, list]) => section(cat, list)).join('\n')}
<p class="muted small">${t.method}</p>
</div>`;
}

const EN_PAGES = [];
const WORKBOOKS = buildWorkbooks({ out, langs: ['ko', 'en'], abs: (lang, p) => absUrl(langPath(lang, p)), buildDate: BUILD_DATE, monsters: MONSTERS.monsters, items: itemsData.items,
  equipment: EQUIPMENT, maps: MAPS, quests: QUESTS, npcs: QUEST_RAW.npcs, training, evidence: editorialEvidence, scrolls, boxes, questGuides: QUEST_GUIDES, accNeed: dmgAccNeed,
  itemPagePath: (id) => (ITEM_PAGE_IDS.has(id) ? itemPath(ITEM_PAGES.find((i) => i.id === id)) : null) });
// A pixel icon is some fifty <rect>s, and the same icon is used many times on a page (the home page carried one of them
// 24 times; icons were two thirds of its HTML). Each repeated icon is drawn once in a hidden <defs> at the top of the body
// and every place it appears points at that drawing with <use>.
function shareSprites(html) {
  const re = /(<svg class="sprite" [^>]*>)([\s\S]*?)<\/svg>/g;
  const uses = new Map();
  for (const m of html.matchAll(re)) if (!m[2].startsWith('<use')) uses.set(m[2], (uses.get(m[2]) || 0) + 1);
  const ids = new Map();
  const body = html.replace(re, (all, open, inner) => {
    if (!(uses.get(inner) > 1)) return all;
    if (!ids.has(inner)) ids.set(inner, `sp${ids.size}`);
    return `${open}<use href="#${ids.get(inner)}"/></svg>`;
  });
  if (!ids.size) return html;
  const defs = `<svg class="sprite-defs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${[...ids].map(([inner, id]) => `<g id="${id}">${inner}</g>`).join('')}</defs></svg>`;
  return body.replace(/<body[^>]*>/, (tag) => `${tag}\n${defs}`);
}
// Page scripts run after the first paint. As plain deferred tags they ran before it whenever the stylesheet was the last
// thing to arrive (a slow connection): the parser was done, so every script executed first and the first paint waited
// behind them (mobile first paint 1.2 s or 5 s from one test to the next, 2026-11-15). The files are still fetched early
// (preload); a small loader adds them, in the same order, right after the first frame — at once in a background tab, and
// after 2.5 s at the latest.
// A page derived from an English one but kept out of search (zh/ja) loses every ad slot, the AdFit loader and the
// AdSense tag, the same as a page built with noindex.
function stripAds(html) {
  return html
    .replace(/<aside class="ad-(?:slot|rails)[\s\S]*?<\/aside>\n?/g, '')
    .replace(/<meta name="google-adsense-account"[^>]*>\n<script async src="https:\/\/pagead2[^>]*><\/script>\n?/, '')
    .replace(/<link rel="preload" as="script" href="[^"]*\/adfit\.js[^"]*">\n?/, '')
    .replace(/,\["[^"]*\/adfit\.js[^"]*",0\]/, '')
    .replace(/(<body[^>]*?) data-rails/, '$1');
}
function lateScripts(list) {
  const hints = list.map(([src, mod]) => (mod ? `<link rel="modulepreload" href="${src}">` : `<link rel="preload" as="script" href="${src}">`)).join('\n');
  return `${hints}
<script>(function(){var L=${JSON.stringify(list.map(([src, mod]) => [src, mod ? 1 : 0]))},done=0;function go(){if(done++)return;L.forEach(function(d){var s=document.createElement('script');if(d[1])s.type='module';s.async=false;s.src=d[0];document.body.appendChild(s)})}if(document.visibilityState==='hidden')go();else{requestAnimationFrame(function(){setTimeout(go,0)});setTimeout(go,2500)}})()</script>`;
}
const write = (rel, content) => {
  if (rel.startsWith('en/') && rel.endsWith('.html')) EN_PAGES.push([rel, content]);
  const file = path.join(out, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rel.endsWith('.html') ? shareSprites(content) : content);
};

for (const lang of LANGS) {
  const t = T[lang];
  const homeUrl = absUrl(langPath(lang, '/'));
  const websiteLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: config.siteName,
    url: homeUrl,
    inLanguage: lang,
    description: t.homeDesc,
    about: { '@type': 'VideoGame', name: 'MapleStory Classic World', publisher: { '@type': 'Organization', name: 'NEXON' } },
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${homeUrl}?q={search_term_string}` },
      'query-input': 'required name=search_term_string'
    }
  };
  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: sites.faq.map((f) => ({ '@type': 'Question', name: f.q[lang], acceptedAnswer: { '@type': 'Answer', text: f.a[lang] } }))
  };
  const appLd = (name, description, p) => ({
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name,
    description,
    url: absUrl(langPath(lang, p)),
    applicationCategory: 'GameApplication',
    operatingSystem: 'Any',
    inLanguage: lang,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }
  });

  const defs = {
    home: { title: t.homeTitle, desc: t.homeDesc, body: homeBody(lang), modules: ['home.js', 'mega-trends.js', 'official-news.js', 'hero-storm.js', 'updates-pager.js', 'market-shops.js'], ld: [websiteLd, faqLd] },
    training: {
      title: t.trTitle,
      desc: t.trDesc,
      body: trainingBody(lang),
      modules: ['training.js', 'exp-community.js'],
      ld: [appLd(t.trH1, t.trDesc, '/tools/training/'), breadcrumbLd(lang, t.trH1, '/tools/training/')]
    },
    scroll: {
      title: t.scTitle,
      desc: t.scDesc,
      body: scrollBody(lang),
      scripts: ['scroll.js'],
      ld: [appLd(t.scH1, t.scDesc, '/tools/scroll/'), breadcrumbLd(lang, t.scH1, '/tools/scroll/')]
    },
    drop: {
      title: t.dropTitle,
      desc: t.dropDesc,
      body: dropBody(lang),
      scripts: ['drop.js'], modules: ['drop-finder.js'],
      ld: [appLd(t.dropH1, t.dropDesc, '/tools/drop-rate/'), breadcrumbLd(lang, t.dropH1, '/tools/drop-rate/')]
    },
    market: {
      title: MK[lang].title,
      desc: MK[lang].desc,
      body: marketBody(lang),
      modules: ['market.js', 'contributors.js', 'market-shops.js'],
      ld: [appLd(MK[lang].h1, MK[lang].desc, '/tools/market/'), breadcrumbLd(lang, MK[lang].h1, '/tools/market/'),
        { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: (AUCTION_FAQ[lang] || AUCTION_FAQ.en).map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }]
    },
    damage: {
      title: DMG[lang].title,
      desc: DMG[lang].desc,
      body: damageBody(lang),
      modules: ['damage.js'],
      ld: [appLd(DMG[lang].h1, DMG[lang].desc, '/tools/damage/'), breadcrumbLd(lang, DMG[lang].h1, '/tools/damage/')]
    },
    marketToday: {
      title: lang === 'ko' ? '오늘의 글클메 시세: 매물 많은 아이템·고확 인기 아이템 | GMS Hub' : "Today's MapleStory Classic World Prices: Most Listed and Most Megaphoned Items | GMS Hub",
      desc: lang === 'ko' ? '글로벌 메이플스토리 클래식 월드 자유시장에서 오늘 매물이 가장 많은 아이템과 시세, 최근 고확에 많이 나온 아이템을 매일 정리해요.' : 'Daily MapleStory Classic World Free Market report: the most listed items with their asking prices, and the items named most in recent megaphones.',
      body: marketTodayBody(lang),
      modules: ['lab.js'],
      ld: [breadcrumbLd(lang, lang === 'ko' ? '오늘의 글클메 시세' : "Today's prices", '/tools/market/today/')]
    },
    scan: {
      title: SCAN[lang].title,
      desc: SCAN[lang].lead,
      body: scanBody(lang),
      modules: ['scan.js', 'market-shops.js'],
      ld: [appLd(SCAN[lang].h1, SCAN[lang].lead, '/tools/scan/'), breadcrumbLd(lang, SCAN[lang].h1, '/tools/scan/')]
    },
    exp: {
      title: EXP[lang].title,
      desc: EXP[lang].desc,
      body: expBody(lang),
      modules: ['exp.js'],
      ld: [appLd(EXP[lang].h1, EXP[lang].desc, '/tools/exp/'), breadcrumbLd(lang, EXP[lang].h1, '/tools/exp/')]
    },
    price: {
      title: PR[lang].title,
      desc: PR[lang].desc,
      body: priceBody(lang),
      modules: ['price.js'],
      ld: [appLd(PR[lang].h1, PR[lang].desc, '/tools/price/'), breadcrumbLd(lang, PR[lang].h1, '/tools/price/')]
    },
    about: { title: t.aboutTitle, desc: t.aboutDesc, body: prose(t.aboutH1, t.aboutBody, lang), ld: [breadcrumbLd(lang, t.aboutH1, '/about/'), {
      '@context': 'https://schema.org', '@type': 'AboutPage', url: absUrl(langPath(lang, '/about/')), name: t.aboutTitle, inLanguage: lang,
      mainEntity: { '@type': 'Organization', name: config.siteName, alternateName: ['GMSHub', '글클메 허브'], url: absUrl(langPath(lang, '/')), email: 'contact@gms-hub.com', foundingDate: '2026-10',
        sameAs: [config.discord, 'https://www.youtube.com/channel/UCkCvHQERtAK7qqn4WquS3eA'].filter(Boolean) }
    }] },
    privacy: { title: t.privacyTitle, desc: t.privacyDesc, body: prose(t.privacyH1, t.privacyBody, lang) },
    terms: { title: t.termsTitle, desc: t.termsDesc, body: prose(t.termsH1, t.termsBody, lang) },
    contact: {
      title: lang === 'ko' ? '문의·협찬·후원 | GMS Hub' : 'Contact, sponsorship and support | GMS Hub',
      desc: lang === 'ko' ? 'GMS Hub 오류 제보, 광고·협찬·제휴 문의, 사이트 후원 창구예요.' : 'Report a bug, ask about advertising or partnerships, or support GMS Hub.',
      body: contactBody(lang),
      ld: [breadcrumbLd(lang, lang === 'ko' ? '문의·협찬·후원' : 'Contact', '/contact/')]
    },
    bot: {
      title: lang === 'ko' ? '글클메 디스코드(디코) 봇: 시세·매물·급등락·사냥터 명령어 | GMS Hub' : 'MapleStory Classic World Discord Bot: Prices, Listings, Movers, Training | GMS Hub',
      desc: lang === 'ko' ? '디스코드에서 /머쉬(머쉬AI), /시세, /매물, /급등락, /아이템, /몬스터, /사냥터로 글로벌 클래식 메이플 정보를 바로 찾는 무료 봇. 원하는 가격 매물 DM 알림도 받아요.' : 'A free Discord bot for MapleStory Classic World: /price, /listings, /movers, /item, /mob and /train answer from live Free Market data, plus price alerts by DM.',
      body: botBody(lang),
      modules: ['bot-page.js'],
      ld: [breadcrumbLd(lang, lang === 'ko' ? '디스코드 봇' : 'Discord bot', '/discord-bot/')]
    }
  };

  const bandDef = (band) => {
    const spots = bandSpots(band);
    const vars = { a: band[0], b: band[1], n: spots.length, maps: spots.slice(0, 3).map((s) => s.map).join(', '), mid: band[0] + 4, who: bandSpotsSummary(lang, band) };
    const h1 = fill(band[0] >= SPOT_BAND_FROM ? t.trBandH1Class : t.trBandH1, vars);
    return {
      title: fill(band[0] >= SPOT_BAND_FROM ? t.trBandTitleClass : t.trBandTitle, vars),
      desc: fill(t.trBandDesc, vars),
      body: trainingBandBody(lang, band), modules: ['exp-community.js'],
      noindex: !spots.length,
      ld: [breadcrumbLd(lang, h1, bandPath(band))]
    };
  };

  {
    // AI 시세 질문 on the home hero (owner 2026-12-15, after the local mock): the AI switch inside the search box flips it
    // to the question box; guests are asked to log in with Discord.
    const ko = lang === 'ko', home = defs.home;
    const ex = ko ? ['노목 공5 얼마?', '장공 10퍼 시세', '머쉬맘 어디 나와?', '클레릭 스킬트리', '35레벨 썬콜 사냥터'] : ['Work Gloves 5 attack price?', 'Where is Mushmom?', 'Level 35 ice mage training spot'];
    const box = `<div class="ask-lab" data-ask-lab>
<form class="search-box ask-lab-form"><img class="mushie-ico" src="${href('/assets/logo-256.webp')}" width="26" height="26" alt=""><input name="q" type="text" enterkeyhint="send" autocomplete="off" maxlength="200" placeholder="${esc(ko ? '머쉬AI에게 물어보세요: 시세, 옵션, 몬스터, 퀘스트…' : 'Ask Mushie AI: prices, options, monsters, quests…')}" aria-label="${esc(ko ? '머쉬AI에게 물어보기' : 'Ask Mushie AI')}"><button type="submit" class="search-submit">${ko ? '물어보기' : 'Ask'}</button></form>
<div class="ask-lab-ex">${ex.map((q) => `<button type="button" data-ask-example="${esc(q)}">${esc(q)}</button>`).join('')}</div>
<div class="ask-lab-out" data-ask-out aria-live="polite" hidden></div>
<p class="ask-lab-left" data-ask-left hidden></p>
<p class="search-help">${ko ? 'GMS Hub의 AI 도우미 머쉬AI예요. 시세는 팔린 가격과 파는 곳까지, 아이템·몬스터·퀘스트·사냥터·스킬트리는 사이트 데이터로 답해요. 이어서 물어봐도 돼요.' : 'Mushie AI is the GMS Hub AI helper. Prices with sellers and places; items, monsters, quests, training and skills from our data. Ask follow-ups too.'}</p>
</div>`;
    // Owner 2026-12-15: "원래 검색과 AI 검색을 나눠야" → "기본 검색창에 스위치 같은 토글": an AI switch inside the box flips the
    // same spot between plain search (default) and the AI question; the hero is wider on big screens ("너무 좁다").
    const sw = (on) => `<label class="ask-switch" title="${ko ? '머쉬AI 켜기·끄기: 시세·아이템·몬스터·퀘스트·사냥터·스킬트리' : 'Turn Mushie AI on or off: prices, items, monsters, quests, training, skills'}"><input type="checkbox" role="switch" data-ask-switch${on ? ' checked' : ''}><span class="ask-switch-track" aria-hidden="true"><i></i></span><span class="ask-switch-label">${ko ? '머쉬AI' : 'Mushie AI'}</span>${on ? '' : `<span class="ask-tip" data-ask-tip aria-hidden="true"><b>NEW</b> ${ko ? '머쉬AI에게 뭐든 물어보세요' : 'Ask Mushie AI anything'}</span>`}</label>`;
    const body = home.body
      .replace('<section class="hero hero-search">', '<section class="hero hero-search hero-wide">')
      .replace(/(<div class="home-search-shell">[\s\S]*?<p class="search-help" id="search-help">[\s\S]*?<\/p>)/, (m) => `<div data-ask-pane="search">${m.replace('<button type="submit" class="search-submit"', `${sw(false)}<button type="submit" class="search-submit"`)}</div><div data-ask-pane="ai" hidden>${box.replace('<button type="submit" class="search-submit"', `${sw(true)}<button type="submit" class="search-submit"`)}</div>`);
    if (body === home.body) throw new Error('home: hero search block not found for the AI switch');
    defs.home = { ...home, body, modules: [...(home.modules || []), 'ask-box.js'] };
  }
  for (const p of PAGES) {
    const def = p.band ? bandDef(p.band) : defs[p.key];
    write(path.join(lang, p.path, 'index.html'), page({ lang, pageKey: p.key, pagePath: p.path, ...def }));
  }
  {
    const ko = lang === 'ko', alertsPath = href(langPath(lang, '/alerts/'));
    const login = `${config.voteApi}/discord/oauth/start?${new URLSearchParams({ intent: 'login', lang, ret: alertsPath })}`;
    write(path.join(lang, 'alerts', 'index.html'), page({ lang, pageKey: 'myAlerts', pagePath: '/alerts/', noindex: true,
      title: ko ? '내 알림: 디스코드 가격·고확 알림 관리 | GMS Hub' : 'My alerts: manage Discord price and megaphone alerts | GMS Hub',
      desc: ko ? '켜 둔 아이템 알림을 모아 보고 가격을 바꾸거나 해제하세요.' : 'See your item alerts, change their price or turn them off.',
      body: alertsBody({ lang, items: esc(href(`/assets/items.json?v=${BUILD_DATE}-c`)), market: href(langPath(lang, '/tools/market/')), login: esc(login), bot: href(langPath(lang, '/discord-bot/')) }),
      modules: ['my-alerts.js', 'mega-alerts.js'] }));
  }
  {
    const ko=lang==='ko';
    const login=`${config.voteApi}/discord/oauth/start?${new URLSearchParams({intent:'login',lang,ret:href(langPath(lang,'/party/?compose=1'))})}`;
    write(path.join(lang,'party','index.html'),page({lang,pageKey:'party',pagePath:'/party/',
      title:ko?'파티 찾기 · 파퀘·사냥·보스 모집 | GMS Hub':'Party finder · PQ, training and bosses | GMS Hub',
      desc:ko?'같은 월드에서 파퀘·사냥·보스 파티를 찾으세요. 디스코드로 로그인하고 모집과 참여 신청을 관리해요.':'Find a party for quests, training or bosses. Log in with Discord to create a listing and manage requests.',
      body:partyBody({lang,login,discord:dcInvite(lang),css:scriptSrc('party.css')}),modules:['party.js']}));
  }
  {
    const ko=lang==='ko';
    const login=`${config.voteApi}/discord/oauth/start?${new URLSearchParams({intent:'login',lang,ret:href(langPath(lang,'/guild/'))})}`;
    write(path.join(lang,'guild','index.html'),page({lang,pageKey:'guild',pagePath:'/guild/',
      title:ko?'글클메 길드 모집 · 길드원 구해요 · 길드 관리 | GMS Hub':'MapleStory Classic World Guild Recruitment & Guild Manager | GMS Hub',
      desc:ko?'글클메 길드원 모집 게시판. 월드·성향·레벨로 길드를 찾아 가입 신청하고, 길드장은 신청 수락·직급·공지·일정과 참석 체크를 한 곳에서 관리해요. 12월 9일 길드 오픈 전에 미리 길드원을 모으세요.':'Find a MapleStory Classic World guild by world, style and level, or recruit for yours. Accept applications, keep the roster with in-game ranks, post notices and events with RSVPs, and get Discord alerts. Start before guilds open on December 9.',
      ld:[appLd(ko?'길드 모집·관리':'Guild recruitment and manager',ko?'길드원 모집과 길드 운영을 한 곳에서':'Recruit and run a guild in one place','/guild/'),breadcrumbLd(lang,ko?'길드 모집·관리':'Guilds','/guild/')],
      body:guildBody({lang,login,css:scriptSrc('guild.css'),botInstall:config.discordBotInstall||'',link:(p)=>href(langPath(lang,p))}),modules:['guild.js']}));
  }
  for (const checkout of [false, true]) {
    const ko=lang==='ko', slug=checkout?'subscribe':'plus';
    const login=`${config.voteApi}/discord/oauth/start?${new URLSearchParams({intent:'login',lang,ret:href(langPath(lang,`/${slug}/`))})}`;
    write(path.join(lang,slug,'index.html'),page({lang,pageKey:slug,pagePath:`/${slug}/`,noindex:checkout,
      title:ko?(checkout?'Plus 구독 · 결제 | GMS Hub':'20% 저렴한 매물 · Plus 대시보드 | GMS Hub'):(checkout?'Plus membership | GMS Hub':'Deal dashboard · GMS Hub Plus'),
      desc:ko?'같은 아이템과 옵션의 매물보다 20% 이상 저렴한 매물을 찾아요.':'Find listings priced at least 20% below matching items.',
      body:plusBody({lang,checkout,login:esc(login)}),modules:['plus.js']}));
  }
  // 내 상점 페이지 (assets/shop-page.js, owner 2026-11-19): /shop/?n=<seller>, one shareable page per seller. Content comes
  // from the API, so the page itself is kept out of search.
  {
    const ko = lang === 'ko';
    write(path.join(lang, 'shop', 'index.html'), page({ lang, pageKey: 'shop', pagePath: '/shop/', noindex: true,
      title: ko ? '내 상점 페이지: 자유시장 상점 매물을 링크 하나로 | GMS Hub' : 'Shop page: share your Free Market shop with one link | GMS Hub',
      desc: ko ? '상점 스캔으로 올린 내 자유시장 상점을 링크 하나로 보여 줘요. 위치, 판매 중인 물건, 시세 대비 가격까지.' : 'Your Free Market shop on one shareable page: where it is, what it sells and how each price compares with the market.',
      body: `<section class="wrap shop-page" id="shop-page" data-item-pages="${esc(href(`/assets/item-pages.json?v=${BUILD_DATE}`))}" data-items-base="${esc(href(langPath(lang, '/items/')))}">
<p class="crumbs"><a href="${href(langPath(lang, '/tools/market/'))}">${ko ? '실시간 시세' : 'Live market'}</a></p>
<h1>${ko ? '상점 페이지' : 'Shop page'}</h1>
<p class="lead">${ko ? '상점을 스캔하고 링크를 고확이나 디스코드에 붙이세요. 링크를 열면 상점 위치와 판매 아이템, 가격이 나와요.' : 'A shop uploaded with Shop Scan, on one link. Paste it in megaphones, Discord or forums and buyers see where you are, what you sell and the prices at a glance.'}</p>
<div data-shop-body></div>
${nextSteps({ lang, place: 'shop', title: ko ? '이 상점을 본 다음에' : 'After this shop', links: [
  pageStep(lang, '/tools/scan/', 'shop', ['내 상점 링크 만들기', 'Make your own shop link'], ['상점 스캔으로 내 상점을 올리면 이런 링크가 바로 생겨요.', 'Scan your shop and you get a link like this one.'], 'scan', true),
  pageStep(lang, '/tools/market/', 'coin', ['실시간 시세', 'Live market'], ['아이템마다 지금 가장 싼 매물과 채널', 'The cheapest listing of every item, with its channel'], 'market'),
  pageStep(lang, '/scam/', 'megaphone', ['거래 전에 닉네임 검색', 'Search a name before you trade'], ['고확에서 사기꾼으로 불린 닉네임', 'Names called scammers over megaphones'], 'scam')] })}
</section>`,
      modules: ['shop-page.js'] }));
  }

  const langGuides = guides.filter((g) => g.lang === lang);
  // Newbie guide (scripts/newbie-pages.mjs): hub at /guides/newbie/ and its pages below it. Breadcrumb: Home > Guides >
  // Beginner guide > page, so search results show where the page sits.
  {
    const crumbs = (...tail) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [[T[lang].home, '/'], [t.navGuides, '/guides/'], ...tail]
      .map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: absUrl(langPath(lang, p)) })) });
    const hub = NEWBIE_HUB[lang];
    const link = (p) => href(langPath(lang, p));
    write(path.join(lang, 'guides', 'newbie', 'index.html'), page({
      lang, pageKey: 'guides', pagePath: '/guides/newbie/', title: hub.title, desc: hub.desc,
      body: newbieHubBody({ lang, link, guides: publishedGuides, guideHref: (g) => href(langPath(lang, guidePath(g))),
        roadmap: newbieRoadmap({ lang, link, asset: href, items: new Map(itemsData.items.map((i) => [i.id, i])), mobs: MOB_BY_ID, prices: itemPrices.prices, pricesAt: itemPrices.updated }) }),
      ld: [crumbs([hub.nav, '/guides/newbie/']), { '@context': 'https://schema.org', '@type': 'ItemList', name: hub.h1,
        itemListElement: NEWBIE_PAGES.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p[lang].h1, url: absUrl(langPath(lang, newbiePath(p))) })) }]
    }));
    for (const p of NEWBIE_PAGES) {
      const url = absUrl(langPath(lang, newbiePath(p)));
      write(path.join(lang, 'guides', 'newbie', p.slug, 'index.html'), page({
        lang, pageKey: 'guides', pagePath: newbiePath(p), title: p[lang].title, desc: p[lang].desc,
        body: newbiePageBody({ lang, page: p, link }),
        ld: [crumbs([hub.nav, '/guides/newbie/'], [p[lang].nav, newbiePath(p)]), newbieTermsLd({ lang, page: p, url }),
          { '@context': 'https://schema.org', '@type': 'Article', headline: p[lang].h1, description: p[lang].desc, inLanguage: lang, dateModified: p.updated, datePublished: p.updated,
            author: { '@type': 'Organization', name: config.siteName, url: absUrl(langPath(lang, '/about/')) }, mainEntityOfPage: url, about: { '@type': 'VideoGame', name: 'MapleStory Classic World' } }]
      }));
    }
  }
  if (langGuides.length) {
    write(
      path.join(lang, 'guides', 'index.html'),
      page({
        lang,
        pageKey: 'guides',
        pagePath: '/guides/',
        only: LANGS.every((l) => guides.some((g) => g.lang === l)) ? undefined : lang,
        title: GUIDE_T[lang].indexTitle,
        desc: GUIDE_T[lang].indexDesc,
        body: guidesIndexBody(lang),
        ld: [breadcrumbLd(lang, t.navGuides, '/guides/')]
      })
    );
  }
  for (const g of langGuides) {
    const articleLd = {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: g.h1,
      description: g.desc,
      inLanguage: lang,
      datePublished: g.published,
      dateModified: g.updated,
      author: { '@type': 'Organization', name: config.siteName, url: absUrl(langPath(lang, '/about/')) },
      mainEntityOfPage: absUrl(langPath(lang, guidePath(g))),
      about: { '@type': 'VideoGame', name: 'MapleStory Classic World' }
    };
    write(
      path.join(lang, 'guides', g.slug, 'index.html'),
      page({
        lang,
        pageKey: 'guide',
        pagePath: guidePath(g),
        only: guideBoth(g.slug) ? undefined : lang,
        title: `${g.title} | GMS Hub`,
        desc: g.desc,
        body: guideBody(g),
        noindex: g.status !== 'published',
        ld: g.status === 'published' ? [articleLd, breadcrumbLd(lang, g.h1, guidePath(g))] : []
      })
    );
  }

  const monsterTitle = lang === 'ko' ? '몬스터 도감' : 'Monster database';
  const monsterItemUrl = (d, l) => {
    const item = ITEM_PAGE_IDS.has(d.itemId) && ITEM_PAGES.find(i => i.id === d.itemId);
    return href(langPath(l, item ? itemPath(item) : `/tools/market/?item=${d.itemId}`));
  };
  write(path.join(lang, 'monsters', 'index.html'), page({
    lang, pageKey: 'monsters', pagePath: '/monsters/', title: lang === 'ko' ? '글클메 몬스터 DB: 드랍 아이템·체력·출현 위치 | GMS Hub' : 'MapleStory Classic World Monster Database: Drops, HP & Locations | GMS Hub',
    desc: lang === 'ko' ? `글로벌 메이플스토리 클래식 월드 몬스터 ${MONSTERS.monsters.length}종의 체력, 경험치, 드랍 아이템, 출현 위치, 필요 명중을 검색하는 몬스터 도감.` : `Search ${MONSTERS.monsters.length} MapleStory Classic World monsters: HP, EXP, reported drops, map locations and the accuracy you need.`,
    body: monsterIndex({lang, data: MONSTERS, url: href}), modules: ['monsters.js'],
    ld: [breadcrumbLd(lang, monsterTitle, '/monsters/')]
  }));
  write(path.join(lang, 'bosses', 'index.html'), page({
    lang, pageKey: 'bosses', pagePath: '/bosses/',
    title: lang === 'ko' ? '글클메 보스 정리: 출현 위치·체력·필요 명중·드랍 | GMS Hub' : 'MapleStory Classic World Bosses: Spawn Locations, HP, Accuracy & Drops | GMS Hub',
    desc: lang === 'ko' ? '글로벌 메이플스토리 클래식 월드 필드 보스(마노, 스텀피, 머쉬맘, 주니어 발록 등)의 출현 맵, 체력, 경험치, 필요 명중, 주요 드랍을 한 표로 정리했어요.' : 'Every MapleStory Classic World field boss (Mano, Stumpy, Mushmom, Jr. Balrog and more) in one table: spawn map, HP, EXP, accuracy needed and equipment drops.',
    body: bossIndex({ lang, data: MONSTERS, url: href, itemUrl: monsterItemUrl, accuracy: dmgAccNeed, timersHref: href(langPath(lang, '/')) + '#timers' }),
    ld: [breadcrumbLd(lang, lang === 'ko' ? '보스 몬스터' : 'Bosses', '/bosses/')]
  }));
  // Each monster's own answers (where it lives, what level, weaknesses, its priciest drops), written from its data so no two
  // monster pages read alike (2026-11-22, owner). The same rows feed the FAQ structured data.
  const dropName = (lang, d) => { const it = ITEMS_BY_ID.get(d.itemId); return it ? itemSeoName(lang, it) : (lang === 'ko' ? d.ko || d.en : d.en); };
  const priceById = (id) => NOW[id]?.[0] ?? RECENT[id] ?? headline(itemPrices.prices[id])?.median ?? 0;
  const monsterAnswers = (lang, m, name) => {
    const ko = lang === 'ko', nf = new Intl.NumberFormat(lang), out = [];
    const add = (q, a) => out.push({ q, a });
    const maps = (m.locations || []).filter((l) => l.availability === 'open').sort((x, y) => y.count - x.count);
    if (maps.length) {
      const top = maps.slice(0, 2).map((l) => ko ? `${l.ko || l.en}(${l.count}자리)` : `${l.en} (${l.count} spawn points)`);
      add(ko ? `${name} 어디서 잡아요?` : `Where do I find ${name}?`, ko
        ? `${top.join('와 ')}에 가장 많이 나와요.${maps.length > 2 ? ` 그 밖에 ${maps.length - 2}개 맵에도 나와요.` : ''}`
        : `Most spawn points are in ${top.join(' and ')}.${maps.length > 2 ? ` It also appears on ${maps.length - 2} more maps.` : ''}`);
    } else if (m.locations?.length) add(ko ? `${name} 어디서 잡아요?` : `Where do I find ${name}?`, ko ? '지금 열린 맵에는 나오지 않아요. 아래 출현 위치는 아직 열리지 않은 맵이에요.' : 'It is not on any open map yet; the locations below are unreleased maps.');
    const band = MONSTER_NOTES.notes[m.id]?.band, rank = RATIO_RANK.get(m.id), ratio = m.hp ? Math.round((m.exp / m.hp) * 1000) / 10 : 0;
    const lvParts = [];
    if (band) lvParts.push(ko ? `플레이 기록으로는 보통 Lv. ${band[0]}–${band[1]}에 잡아요.` : `Players usually hunt it around level ${band[0]}–${band[1]}.`);
    if (rank && ratio) lvParts.push(ko ? `체력 100당 경험치는 ${ratio}${euro(ratio)}, 지금 잡을 수 있는 몬스터 ${rank.total}종 중 ${rank.rank}위예요.` : `It gives ${ratio} EXP per 100 HP, rank ${rank.rank} of ${rank.total} monsters on open maps.`);
    if (m.eva) lvParts.push(ko ? `같은 레벨이면 명중 ${nf.format(dmgAccNeed(m.lv, m))}${josa(dmgAccNeed(m.lv, m), '이', '가')} 있어야 빗나가지 않아요.` : `At the same level you need ${nf.format(dmgAccNeed(m.lv, m))} accuracy to never miss.`);
    if (lvParts.length) add(ko ? `${name} 몇 레벨에 잡아요?` : `What level should I hunt ${name} at?`, lvParts.join(' '));
    const EL = ko ? { F: '불', I: '얼음', L: '번개', S: '독', H: '성', D: '어둠', P: '물리' } : { F: 'fire', I: 'ice', L: 'lightning', S: 'poison', H: 'holy', D: 'dark', P: 'physical' };
    const els = [...(m.el || '').matchAll(/([A-Z])(\d)/g)].filter(([, e]) => EL[e]);
    const weak = els.filter(([, , c]) => c === '3').map(([, e]) => EL[e]), strong = els.filter(([, , c]) => c === '1' || c === '2').map(([, e, c]) => ko ? `${EL[e]} ${c === '1' ? '면역' : '저항'}` : `${c === '1' ? 'immune to' : 'resists'} ${EL[e]}`);
    if (weak.length || strong.length) add(ko ? `${name} 약점은 뭐예요?` : `What is ${name} weak to?`, ko
      ? `${weak.length ? `${weak.join('·')} 공격에 약해서 피해가 더 들어가요.` : '약점 속성은 없어요.'}${strong.length ? ` ${strong.join(', ')}이라 그 속성은 피하는 게 좋아요.` : ''}`
      : `${weak.length ? `Weak to ${weak.join(' and ')}, so those hit harder.` : 'No elemental weakness.'}${strong.length ? ` It ${strong.join(', ')}, so avoid those.` : ''}`);
    const priced = m.drops.filter((d) => d.cat !== 'Quest').map((d) => ({ d, p: priceById(d.itemId) })).filter((x) => x.p > 0).sort((a, b) => b.p - a.p).slice(0, 3);
    if (priced.length) {
      const eq = m.drops.filter((d) => d.cat === 'Equip').length, sc = m.drops.filter((d) => /Scroll/.test(d.en)).length;
      add(ko ? `${name} 드랍 중 비싼 건 뭐예요?` : `Which ${name} drops are worth the most?`, ko
        ? `드랍 ${m.drops.length}종 중 자유시장 시세가 높은 건 ${priced.map(({ d, p }) => `${dropName(lang, d)}(${mesoText(lang, p)} 메소)`).join(', ')}예요.${eq || sc ? ` 장비 ${eq}종${sc ? `, 주문서 ${sc}종` : ''}이 섞여 있어요.` : ''}`
        : `Of its ${m.drops.length} drops, the priciest on the Free Market are ${priced.map(({ d, p }) => `${dropName(lang, d)} (${mesoText(lang, p)} mesos)`).join(', ')}.${eq || sc ? ` That includes ${eq} equipment${sc ? ` and ${sc} scrolls` : ''}.` : ''}`);
    }
    return out;
  };
  const glanceHtml = (lang, name, rows) => rows.length ? `<section class="monster-section monster-glance"><h2>${lang === 'ko' ? `${esc(name)} 한눈에 보기` : `${esc(name)} at a glance`}</h2>${rows.map((r) => `<h3>${esc(r.q)}</h3><p>${esc(r.a)}</p>`).join('')}</section>` : '';
  const glanceLd = (rows) => rows.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: rows.map((r) => ({ '@type': 'Question', name: r.q, acceptedAnswer: { '@type': 'Answer', text: r.a } })) }] : [];
  const monsterDesc = (lang, m, name) => {
    const ko = lang === 'ko', nf = new Intl.NumberFormat(lang);
    const map = (m.locations || []).filter((l) => l.availability === 'open').sort((x, y) => y.count - x.count)[0];
    const top = m.drops.filter((d) => d.cat !== 'Quest').map((d) => ({ d, p: priceById(d.itemId) })).filter((x) => x.p > 0).sort((a, b) => b.p - a.p)[0];
    return ko
      ? `${name} Lv. ${m.lv}, HP ${nf.format(m.hp)}, EXP ${nf.format(m.exp)}.${map ? ` ${map.ko || map.en}에 가장 많이 나와요.` : ''} 드랍 ${m.drops.length}종${top ? `, 그중 시세가 가장 높은 건 ${dropName(lang, top.d)}(${mesoText(lang, top.p)} 메소)` : ''}.`
      : `${name}, level ${m.lv}, HP ${nf.format(m.hp)}, EXP ${nf.format(m.exp)}.${map ? ` Most common in ${map.en}.` : ''} ${m.drops.length} reported drops${top ? `; the priciest is ${dropName(lang, top.d)} (${mesoText(lang, top.p)} mesos)` : ''}.`;
  };
  // Several monsters share a Korean name (Fairy 1-4, Jr. Boogie 1-2); their pages get the English variant so titles stay unique.
  const nameCount = MONSTERS.monsters.reduce((c, x) => c.set(monsterName(x, lang), (c.get(monsterName(x, lang)) || 0) + 1), new Map());
  for (const m of MONSTERS.monsters) {
    const name = nameCount.get(monsterName(m, lang)) > 1 && lang === 'ko' ? `${monsterName(m, lang)} (${m.en})` : monsterName(m, lang);
    const glance = monsterAnswers(lang, m, name);
    write(path.join(lang, 'monsters', String(m.id), 'index.html'), page({
      lang, pageKey: 'monster', pagePath: monsterPath(m),
      title: lang === 'ko' ? `글클메 ${name} (Lv.${m.lv}) 드랍·체력·출현 위치 | GMS Hub` : `${name} (Lv. ${m.lv}): MapleStory Classic World drops, stats & locations | GMS Hub`,
      desc: monsterDesc(lang, m, name),
      body: monsterDetail({lang, m, data: MONSTERS, url: href, itemUrl: monsterItemUrl, sellPrice: (id) => ITEM_DETAILS[id]?.sell || 0, notes: MONSTER_NOTES.notes[m.id] || null,
        routes: training.routes.filter((r) => r.mobIds.includes(m.id)), accuracy: (lv) => dmgAccNeed(lv, m), rank: RATIO_RANK.get(m.id) || null, glance: glanceHtml(lang, name, glance)}), modules: ['monsters.js', 'info-notes.js'],
      noindex: m.status === 'unplaced', ld: [breadcrumbLd(lang, name, monsterPath(m)), ...glanceLd(glance)]
    }));
  }

  write(path.join(lang, 'maps', 'index.html'), page({
    lang, pageKey: 'maps', pagePath: '/maps/',
    title: lang === 'ko' ? '글클메 맵 도감: 사냥터별 몬스터·레벨·드랍 | GMS Hub' : 'MapleStory Classic World Maps: Monsters, Levels & Drops by Map | GMS Hub',
    desc: lang === 'ko' ? `글로벌 메이플스토리 클래식 월드 맵 ${MAPS.length}곳의 몬스터, 레벨, 출현 지점, 드랍을 지역별로 정리했어요.` : `${MAPS.length} MapleStory Classic World maps by region: which monsters spawn there, their levels, spawn points and drops.`,
    body: mapIndex({ lang, maps: MAPS, url: href }),
    ld: [breadcrumbLd(lang, lang === 'ko' ? '맵 도감' : 'Map database', '/maps/')]
  }));
  for (const l of MAPS) {
    const name = mapName(l, lang);
    write(path.join(lang, 'maps', String(l.id), 'index.html'), page({
      lang, pageKey: 'map', pagePath: mapPath(l),
      title: lang === 'ko' ? `글클메 ${name}: 몬스터·레벨·드랍 | GMS Hub` : `${name}: MapleStory Classic World map, monsters & drops | GMS Hub`,
      desc: lang === 'ko' ? `${name} (Lv. ${l.minLv}~${l.maxLv}): 나오는 몬스터 ${l.mobs.length}종, 출현 지점 ${l.total}곳, 한 바퀴 EXP, 확정 명중과 드랍 아이템을 정리했어요.` : `${name} (levels ${l.minLv}–${l.maxLv}): ${l.mobs.length} monster types, ${l.total} spawn points, EXP per full clear, sure-hit accuracy and drops.`,
      body: mapDetail({ lang, l, maps: MAPS, url: href, itemUrl: monsterItemUrl, notes: MONSTER_NOTES.notes, layout: MAP_LAYOUTS[l.id], way: MAP_WAYS.get(l.id), accuracy: (lv, m) => dmgAccNeed(lv, m),
        routes: training.routes.filter((r) => r.mobIds.some((id) => l.mobs.some(({ m }) => m.id === id))) }),
      // Map pages are templates of game data (28 days: 4 clicks over 384 pages); kept for visitors, out of search.
      noindex: true,
      ld: [breadcrumbLd(lang, name, mapPath(l))]
    }));
  }

  {
    const items = new Map(itemsData.items.map((i) => [i.id, i]));
    const mobs = new Map(MONSTERS.monsters.map((m) => [m.id, m]));
    const link = (p) => href(langPath(lang, p));
    const itemHref = (i) => (ITEM_PAGE_IDS.has(i.id) ? link(itemPath(i)) : null);
    const mobHref = (m) => link(monsterPath(m));
    const mobSprite = (m) => href(`/assets/monsters/${m.id}.gif`);
    // What a quest card needs to name and link things (scripts/quest-pages.mjs questCard); shared by the three quest lists.
    const questCtx = { lang, link, npcs: QUEST_RAW.npcs, items: { get: (id) => items.get(id) || QUEST_ITEMS[id] }, mobs, drops: DROP_INDEX, byId: new Map(QUESTS.map((q) => [q.id, q])), itemHref, mobHref,
      mobPic: (id) => (MOB_GIF.has(id) ? href(`/assets/monsters/${id}.gif`) : null) };
    write(path.join(lang, 'quests', 'index.html'), page({
      lang, pageKey: 'quests', pagePath: '/quests/',
      title: lang === 'ko' ? `글클메 퀘스트 정리: 레벨별 퀘스트 ${QUESTS.filter((q) => !q.expired).length}개·보상·필요 아이템 | GMS Hub` : 'MapleStory Classic World Quests: Levels, Rewards & Requirements | GMS Hub',
      desc: lang === 'ko' ? `글로벌 메이플스토리 클래식 월드 퀘스트 ${QUESTS.length}개를 지역별로 정리했어요. 시작 레벨, 모아 올 아이템과 그 아이템을 떨어뜨리는 몬스터, 보상 EXP와 메소까지.` : `All ${QUESTS.length} MapleStory Classic World quests by area: start level, items to bring and who drops them, monsters to hunt, EXP and meso rewards.`,
      body: questIndex({ c: questCtx, quests: QUESTS, guides: QUEST_GUIDES, promo: hhPromo(lang) }), modules: ['quest-check.js'],
      ld: [breadcrumbLd(lang, lang === 'ko' ? '퀘스트' : 'Quests', '/quests/')]
    }));
    write(path.join(lang, 'megaphone', 'index.html'), page({
      lang, pageKey: 'megaphone', pagePath: '/megaphone/', modules: ['megaphone.js', 'mega-trends.js', 'mega-alerts.js'],
      title: lang === 'ko' ? '글클메 실시간 확성기: 고확·팝니다·삽니다 모아 보기 | GMS Hub' : 'MapleStory Classic World Live Megaphones: Super Megaphones, Buying & Selling | GMS Hub',
      desc: lang === 'ko' ? '글로벌 메이플스토리 클래식 월드 게임 확성기를 실시간으로 모아 보여 줘요. 고확과 일반 확성기 구분, 팝니다·삽니다·채널 필터, 시세 비교, 귓말 복사까지.' : 'Live MapleStory Classic World megaphones: super and regular megaphones apart, buying and selling filters, market price comparison and a one-tap whisper command.',
      body: megaphoneBody({ lang, discord: dcInvite(lang), discordIcon: DISCORD_ICON(15), itemsUrl: href(`/assets/items.json?v=${BUILD_DATE}-c`), marketUrl: href(langPath(lang, '/tools/market/')), scamUrl: href(langPath(lang, '/scam/')), snapshot: readJson('data/mega-snapshot.json'),
        itemName: (id) => { const i = ITEMS_BY_ID.get(id); return i ? itemName(lang, i) : `#${id}`; },
        itemHref: (id) => (ITEM_PAGE_IDS.has(id) ? link(itemPath(ITEMS_BY_ID.get(id))) : href(langPath(lang, `/tools/market/?item=${id}`))) }),
      ld: [breadcrumbLd(lang, lang === 'ko' ? '실시간 확성기' : 'Live megaphones', '/megaphone/')]
    }));
    // Names warned about over megaphones, with the reporting and take-down forms (scripts/scam-page.mjs, assets/scam.js).
    write(path.join(lang, 'scam', 'index.html'), page({
      lang, pageKey: 'scam', pagePath: '/scam/', modules: ['scam.js'],
      title: lang === 'ko' ? '글클메 사기꾼 제보: 고확에 올라온 사기 신고 닉네임 검색 | GMS Hub' : 'MapleStory Classic World Scam Reports: Search a Name Before You Trade | GMS Hub',
      desc: lang === 'ko' ? '글로벌 메이플스토리 클래식 월드에서 거래하기 전에 상대 닉네임을 검색하세요. 게임 고확에서 사기꾼으로 불린 닉네임과 외친 말, 자주 나오는 사기 수법과 막는 법을 모았어요.' : 'Search a player before you trade in MapleStory Classic World: names called scammers over megaphones with the words as shouted, the common scams and how to stop each one.',
      body: scamBody({ lang, megaphoneUrl: href(langPath(lang, '/megaphone/')) }) + `<div class="wrap">${nextSteps({ lang, place: 'scam', links: [
        pageStep(lang, '/megaphone/', 'megaphone', ['실시간 확성기', 'Live megaphones'], ['지금 올라오는 팝니다·삽니다와 사기 경고', 'Buying, selling and scam warnings as they are shouted'], 'megaphone'),
        pageStep(lang, '/tools/market/', 'coin', ['실시간 시세', 'Live market'], ['거래할 물건이 지금 얼마인지 보고 들어가요', 'Know what the item sells for before you meet'], 'market'),
        pageStep(lang, '/guides/trading-and-mesos/', 'book', ['메소 버는 법', 'How to make mesos'], ['돈 되는 퀘스트·드랍과 자유시장에서 파는 법', 'Quests, drops and selling in the Free Market'], 'trading-guide')] })}</div>`,
      ld: [breadcrumbLd(lang, lang === 'ko' ? '사기꾼 제보' : 'Scam reports', '/scam/')]
    }));
    write(path.join(lang, 'rank', 'index.html'), page({
      lang, pageKey: 'rank', pagePath: '/rank/', modules: ['rank.js'],
      title: lang === 'ko' ? '글클메 랭킹: 레벨 순위·직업별 인원 순위·내 캐릭터 찾기 | GMS Hub' : 'MapleStory Classic World Rankings: Top 1,000, Class Breakdown & Character Lookup | GMS Hub',
      desc: lang === 'ko' ? '윈디아(클래식 월드) 레벨 순위 상위 1,000명, 상위권 직업·레벨 분포, 내 캐릭터 순위 찾기. 찾은 캐릭터의 레벨·직업에 맞는 사냥터와 가이드로 바로 이어져요.' : 'Top 1,000 Windia (MapleStory Classic World) characters by level, which classes they play, and a character lookup that links your rank to training spots and the guide for your class.',
      body: rankBody({ lang, link, classes: TR_CLASSES, snapshot: readJson('data/rank-snapshot.json') }) + `<div class="wrap">${nextSteps({ lang, place: 'rank', links: [
        pageStep(lang, '/tools/training/', 'sword', ['경험치 사냥터', 'EXP training spots'], ['내 레벨과 직업에 맞는 사냥터와 동선', 'Spots and routes for your level and class'], 'training'),
        pageStep(lang, '/equipment/', 'bag', ['직업별 장비', 'Gear by class'], ['레벨마다 낄 장비와 지금 시세', 'What to wear at each level, with prices'], 'equipment'),
        pageStep(lang, '/guides/leveling-30-70/', 'book', ['30~70레벨 육성', 'Levels 30–70'], ['레벨별 맵, 필요 명중, 직업별 스킬 순서', 'Maps by level, accuracy needed, skill order'], 'leveling-guide'),
        pageStep(lang, '/guild/', 'crown', ['길드 모집·관리', 'Guilds'], ['길드원을 모으거나 들어갈 길드 찾기', 'Recruit members or find a guild to join'], 'guild')] })}</div>`,
      ld: [breadcrumbLd(lang, lang === 'ko' ? '캐릭터 랭킹' : 'Character rankings', '/rank/')]
    }));
    // "글클메 망함? 인구수·동접" (2026-12-08): megaphone senders, characters, busy hours and shops, hourly from the worker's
    // 'population' snapshot (worker/src/population.js); the build draws data/population-snapshot.json.
    {
      const popData = readJson('data/population-snapshot.json');
      const popName = lang === 'ko' ? '글클메 인구·동접' : 'Classic World player count';
      write(path.join(lang, 'population', 'index.html'), page({
        lang, pageKey: 'population', pagePath: '/population/', modules: ['population.js'],
        title: lang === 'ko' ? '글클메 동접·인구수: 망했나? 매시간 숫자로 보는 클래식 월드 | GMS Hub' : 'MapleStory Classic World Population & Player Count: Is It Dying? | GMS Hub',
        desc: lang === 'ko' ? '글클메 망함? 하루에 확성기를 외치는 사람 수, 윈디아·제니스 캐릭터 수, 붐비는 시간, 자유시장에 열린 상점 수를 매시간 그래프로 보여 줘요.' : 'Is MapleStory Classic World dying? Players sending megaphones each day, characters on Windia and Zenith, the busiest hours and open Free Market shops, charted hourly.',
        body: populationBody({ lang, data: popData, link, head: pageHead(lang, 'mushroom', lang === 'ko' ? '글클메 동접·인구수' : 'Classic World population', lang === 'ko' ? '언제 가장 붐비는지 그래프에서 확인하세요. 고확을 쓴 사람 수와 캐릭터 수를 매시간 갱신해요.' : 'Find the busiest hours in Classic World. Counts of characters and megaphone users update every hour.') }),
        ld: [breadcrumbLd(lang, popName, '/population/'), { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: populationFaq(lang, popData).map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }]
      }));
    }
    // Contributor leaderboard (owner, 2026-11-21): shop-scan uploads and sold reports from the site, logged-in visitors by
    // Discord name (worker/src/contributors.js, assets/contributors.js). Live data only, so kept out of search.
    write(path.join(lang, 'contributors', 'index.html'), page({
      lang, pageKey: 'contributors', pagePath: '/contributors/', modules: ['contributors.js'], noindex: true,
      title: lang === 'ko' ? '기여자 순위: 상점 스캔·판매 확인으로 시세를 채운 사람들 | GMS Hub' : 'Top contributors: who keeps the market prices fresh | GMS Hub',
      desc: lang === 'ko' ? '사이트에서 상점 스캔을 올리고 팔린 매물을 알려 준 기여자 순위예요. 디스코드로 로그인하면 이름이 올라가요.' : 'The people who upload shop scans and report sold listings on the site. Log in with Discord to get your name on it.',
      body: contributorsBody(lang)
    }));
    // "다음에 볼 것" under a quest guide: the reward items' price pages, the two guides closest in level, and the quests
    // ranked by meso. Search landings on the guides read 1.03 pages a visit (2026-12-08).
    const questNext = (lang, guide, data) => {
      const ko = lang === 'ko', L = (o) => o?.[ko ? 'ko' : 'en'] || '';
      const steps = data.chains.flatMap((c) => c.steps);
      // Only items the quests really give and that are worth selling (10k mesos or more); potions and fruit are left out.
      const given = new Set(steps.flatMap((s) => s.gets.map((g) => g.id)));
      const rewardIds = [...new Set([guide.rewardItem, ...(guide.routes || []).flatMap((r) => r.ev || []), ...steps.filter((s) => s.big).flatMap((s) => s.gets.map((g) => g.id)), ...given].filter((id) => given.has(id)))]
        .map((id) => ITEMS_BY_ID.get(id)).filter((i) => i && ITEM_PAGE_IDS.has(i.id) && shownMedian(i) >= 10000).slice(0, 2);
      const lv = (g) => Number(String(g.level?.en || '').match(/\d+/)?.[0] || 0);
      const near = QUEST_GUIDES.map((x) => x.guide).filter((g) => g.slug !== guide.slug).sort((a, b) => Math.abs(lv(a) - lv(guide)) - Math.abs(lv(b) - lv(guide)) || (a.order || 99) - (b.order || 99)).slice(0, 2);
      return `<div class="wrap">${nextSteps({ lang, place: 'quest-guide', links: [
        ...rewardIds.map((i) => { const m = shownMedian(i); return { href: link(itemPath(i)), icon: itemIcon(i.id, 32), title: ko ? `${itemSeoName(lang, i)} 시세` : `${itemSeoName(lang, i)} price`, sub: ko ? `이 퀘스트 보상${m ? ` · 시세 ${mesoText(lang, m)} 메소` : ''}` : `Quest reward${m ? ` · ${mesoText(lang, m)} mesos` : ''}`, id: `item-${i.id}` }; }),
        ...near.map((g) => ({ href: link(`/quests/${g.slug}/`), icon: g.rewardItem ? itemIcon(g.rewardItem, 32) : navIcon('scroll', 32, true), title: L(g.title), sub: `${L(g.level)} · ${L(g.reward)}`, id: g.slug })),
        pageStep(lang, '/quests/best-meso/', 'coin', ['돈 버는 퀘스트', 'Best meso quests'], ['보상을 팔면 메소가 가장 많이 남는 순서', 'Quests ranked by what their rewards sell for'], 'best-meso')] })}</div>`;
    };
    for (const { guide, data } of QUEST_GUIDES) {
      const L = (o) => o[lang === 'ko' ? 'ko' : 'en'];
      write(path.join(lang, 'quests', guide.slug, 'index.html'), page({
        lang, pageKey: 'questGuide', pagePath: `/quests/${guide.slug}/`,
        title: L(guide.seoTitle), desc: L(guide.desc),
        body: questGuideBody({ lang, guide, data, link, mobSprite, mobHref: (m) => link(monsterPath(m)), pageHead, apiBase: config.voteApi }) + questNext(lang, guide, data),
        modules: ['quest-route.js'],
        ld: [breadcrumbLd(lang, L(guide.title), `/quests/${guide.slug}/`)]
      }));
    }
    write(path.join(lang, 'updates', 'index.html'), page({
      lang, pageKey: 'updates', pagePath: '/updates/',
      title: lang === 'ko' ? 'GMS Hub 패치노트: 새 기능과 업데이트 기록 | GMS Hub' : 'GMS Hub Patch Notes: New Features and Update History | GMS Hub',
      desc: lang === 'ko' ? 'GMS Hub(글클메 허브)에 생긴 새 기능과 공략을 날짜별로 정리했어요. 기능마다 무엇을 하는지 짧게 설명하고 바로 가는 링크를 달았어요.' : 'Every new GMS Hub feature and guide by date, each with a short note on what it does and a link to it.',
      body: patchNotesBody(lang),
      ld: [breadcrumbLd(lang, lang === 'ko' ? '패치노트' : 'Patch notes', '/updates/')]
    }));
    if (WEEKLY) {
      // /report/: the weekly report ("주간 리포트", scripts/weekly-report.mjs), opened from the fold above the home's
      // update list.
      write(path.join(lang, 'report', 'index.html'), page({
        lang, pageKey: 'weeklyReport', pagePath: '/report/',
        title: lang === 'ko' ? '글클메 주간 리포트: 이번 주 오른 템·내린 템, 많이 팔린 템, 확성기, 랭킹 | GMS Hub' : 'MapleStory Classic World Weekly Report: Risers, Fallers, Best Sellers, Megaphones and Rankings | GMS Hub',
        desc: lang === 'ko' ? '한 주 동안의 글클메 시세, 팔린 아이템, 확성기, 랭킹을 한 장에 모은 주간 리포트.' : 'One week of MapleStory Classic World prices, sales, megaphones and rankings on one page.',
        body: reportBody({ lang, R: WEEKLY, items: itemsData.items, href, langPath, fh: readJson('data/forgotten-hollow.json') }).replace('__WR_CSS__', scriptSrc('weekly-report.css')),
        ld: [breadcrumbLd(lang, lang === 'ko' ? '주간 리포트' : 'Weekly report', '/report/')]
      }));
    }
    {
      // /forgotten-hollow/: the November update's new area on one page (scripts/forgotten-hollow.mjs).
      const fh = readJson('data/forgotten-hollow.json');
      const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
      write(path.join(lang, 'forgotten-hollow', 'index.html'), page({
        lang, pageKey: 'forgottenHollow', pagePath: '/forgotten-hollow/',
        title: lang === 'ko' ? '글클메 포가튼 할로우(잊혀진 골짜기) 공략: 가는 법·사냥터·몬스터·퀘스트·보스 | GMS Hub' : 'MapleStory Classic World Forgotten Hollow Guide: How to Get In, Best Maps, Monsters, Quests & Boss | GMS Hub',
        desc: lang === 'ko' ? '11월 19일 열린 포가튼 할로우(잊혀진 골짜기) 총정리. 새 무기 15종 지금 시세(호검·차·실버 크로우), 입구 두 곳, 39~60레벨 구역별 추천 사냥터와 숨은 맵, 새 몬스터 10종 약점·명중, 직업별 사냥 대상, 퀘스트 보상, 보스 썩은 머쉬맘, 패치노트의 새 무기 15종과 제작 9레벨, 추수감사절·월묘 이벤트 일정.' : 'Everything about Forgotten Hollow (open since November 18), with live prices of the new weapons (Lion\'s Fang, Sai, Silver Crow): both entrances, the best and hidden maps for levels 39–60, the ten new monsters with weaknesses and accuracy, what each class should hunt, quest rewards, the Rotten Mushmom boss, plus the patch notes: 15 new weapons, Crafting Lv 9 and the Thanksgiving and Moon Bunny events.',
        body: fhBody({ lang, fh, monsters: MONSTERS.monsters, raw: QUEST_RAW, items, link, mobSprite, accNeed: dmgAccNeed, today, img: (f) => href(`/assets/fh/${f}`), hasImg: (f) => FH_ART.has(f) }).replace('__FH_CSS__', scriptSrc('forgotten.css')).replace('__FH_JS__', scriptSrc('forgotten.js')),
        ld: [breadcrumbLd(lang, lang === 'ko' ? '포가튼 할로우 공략' : 'Forgotten Hollow guide', '/forgotten-hollow/')]
      }));
    }
    {
      // /hearth-and-hollow/: the December update (guilds, King Clang, the Zelya party quest, Happyville, New Year) on one
      // page (scripts/hearth-hollow.mjs).
      const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
      const ko = lang === 'ko';
      const faqLd = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: hhFaq(lang).map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
      write(path.join(lang, 'hearth-and-hollow', 'index.html'), page({
        lang, pageKey: 'hearthHollow', pagePath: '/hearth-and-hollow/',
        title: ko ? '글클메 12월 업데이트 정리: 길드 만드는 법·킹 클랑·파티 퀘스트·해피빌 크리스마스 | GMS Hub' : 'MapleStory Classic World December Update (Hearth and Hollow): Guilds, King Clang, Party Quest, Happyville | GMS Hub',
        desc: ko ? '12월 9일 글클메 업데이트 총정리. 리스항구 길드 만드는 법(25레벨, 20→200명, 직급 5개 권한), 플로리나 비치 새 필드 보스 킹 클랑(킹크랑), 41레벨 포가튼 할로우 파티 퀘스트, 해피빌 크리스마스 이벤트 7가지와 루돌프 빨간 코 얻는 법, 새해 언덕 공격력 +27 버프, 겨울 상자 스노보드, 직업 밸런스와 새 장비.' : 'Everything in the December 9 MapleStory Classic World update: how to make a guild in Lith Harbor (level 25, 20 to 200 members, five ranks), the new Florina Beach field boss King Clang, the level 41 Forgotten Hollow party quest, seven Happyville Christmas events and how to get Rudolph\'s Red Nose, the +27 attack New Year buff, Winter Box snowboards, job balancing and new gear.',
        body: hhBody({ lang, link, img: (f) => href(`/assets/hh/${f}`), today }).replace('__HH_CSS__', scriptSrc('hearth.css')),
        ld: [breadcrumbLd(lang, ko ? '12월 업데이트 정리' : 'December update', '/hearth-and-hollow/'), faqLd]
      }));
    }
    // /sites/ was removed on 2026-12-11 (owner): old bookmarks get a plain redirect to the home.
    write(path.join(lang, 'sites', 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=${href(langPath(lang, '/'))}"><link rel="canonical" href="${href(langPath(lang, '/'))}"><title>GMS Hub</title>`);
    // Meso farming spots and the market pulse (built unlisted as a lab on 2026-11-17, public since the owner's OK the same
    // day). Data for the farm: assets/lab-data.json (written once below). The farm draws in assets/lab.js (the pulse board too, embedded in the daily price page); the static
    // text here is what search engines and no-JS visitors read.
    const ko = lang === 'ko';
    const labPages = [
      ['/tools/meso-farm/', 'meso-farm',
        ko ? '글클메 쌀먹 사냥터: 레벨별 돈 되는 몬스터와 드랍 시세 | GMS Hub' : 'MapleStory Classic World Meso Farming: Monsters With the Most Valuable Drops | GMS Hub',
        ko ? '글클메 쌀먹(메소 벌이) 사냥터 찾기. 내 레벨 근처 몬스터를 지금 자유시장 시세로 비싼 드랍이 있는 순서로 보여 줘요. 드랍마다 개당 메소, 많이 나오는 맵까지.' : 'Monsters near your level ranked by what their drops sell for on the Free Market right now, with the price per item and where they spawn.',
        ko ? '메소 벌이 사냥터' : 'Meso farming spots',
        ko ? '레벨을 입력하세요. 비슷한 레벨의 몬스터가 드랍하는 아이템을 최근에 비싸게 팔린 순서로 보여 줘요. 가격은 한 개 기준이고 실제로 팔린 아이템만 나와요. 드랍 확률은 알 수 없어요. 드랍 목록은 플레이어 제보로 만들어서 빠진 아이템이 있으면 버섯 도우미로 알려 주세요.' : 'Enter a level to see the monsters around it, ranked by the market price of what they drop. Prices are per item, from recent sales, and only items that actually sold are listed. Drop rates are unknown, so this shows what is worth money if it drops. Drop lists come from player reports: if a drop is missing, tell us through the mushroom helper.']
    ];
    // What the page says without scripts (2026-11-23, AdSense: the built page had 200 characters of text). A table of the
    // monsters whose drops sell for the most in each level band at build-time prices, then how to read the tool. The tool
    // above it still ranks by the live price for the level the visitor types.
    const farmBands = [[1, 20], [21, 35], [36, 50], [51, 70], [71, 200]];
    // The sold median of the last 7 days, else the usual asking price, and only for items seen at least three times: one
    // absurd listing (a 111m Blue Headband on 11/23) must not top the table.
    // 12/8 report: Arrows for Crossbows showed 10K from a few listings with no sale. Only a sold median from 3+ sales counts now.
    const farmPrice = (id) => { const st = STATS[id]; return st && st[2] >= 3 && st[3] ? st[3] : 0; };
    const farmRows = MONSTERS.monsters.filter((m) => !m.boss && (m.locations || []).some((l) => l.availability === 'open')).map((m) => {
      const best = m.drops.filter((d) => d.cat !== 'Quest').map((d) => ({ d, p: farmPrice(d.itemId) })).filter((x) => x.p > 0).sort((a, b) => b.p - a.p);
      const open = m.locations.filter((l) => l.availability === 'open').sort((x, y) => y.count - x.count);
      const map = (ko && open.find((l) => l.ko)) || open[0];
      return best.length ? { m, best: best.slice(0, 2), map } : null;
    }).filter(Boolean);
    const farmTable = farmBands.map(([a, b]) => {
      const seen = new Set(); // Fairy 2-4 share one Korean name and one best drop: one row is enough
      const rows = farmRows.filter(({ m }) => m.lv >= a && m.lv <= b).sort((x, y) => y.best[0].p - x.best[0].p)
        .filter(({ m, best }) => { const k = `${ko ? m.ko || m.en : m.en.replace(/ \d+$/, '')}|${best[0].d.itemId}`; return seen.has(k) ? false : seen.add(k); }).slice(0, 4);
      if (!rows.length) return '';
      return `<h3>${ko ? `Lv. ${a}${b >= 200 ? ' 이상' : `~${b}`} 몬스터` : `Level ${a}${b >= 200 ? '+' : `–${b}`} monsters`}</h3>
<div class="table-wrap"><table class="data"><thead><tr><th>${ko ? '몬스터' : 'Monster'}</th><th>${ko ? '레벨' : 'Level'}</th><th>${ko ? '시세 높은 드랍' : 'Priciest drops'}</th><th>${ko ? '많이 나오는 맵' : 'Most common map'}</th></tr></thead><tbody>${rows.map(({ m, best, map }) => `<tr><td><a href="${href(langPath(lang, monsterPath(m)))}">${esc(monsterName(m, lang))}</a></td><td>${m.lv}</td><td>${best.map(({ d, p }) => `${esc(dropName(lang, d))} ${mesoText(lang, p)}`).join('<br>')}</td><td>${esc(ko ? map.ko || map.en : map.en)}</td></tr>`).join('')}</tbody></table></div>`;
    }).join('');
    const farmFaq = ko ? [
      ['가격은 어떤 값이에요?', '아이템 1개가 자유시장에서 최근에 실제로 팔린 값이에요. 부르는 값만 높고 안 팔리는 아이템(화살처럼 상점에서 싸게 사는 것)이 끼지 않게, 팔린 기록이 있는 아이템만 올려요.'],
      ['비싼 드랍이 있는 몬스터가 무조건 돈이 돼요?', '아니에요. 이 표는 "떨어지면 얼마짜리인가"만 알려 줘요. 드랍 확률은 게임에서 공개하지 않아서 넣지 않았어요. 값이 높은 장비나 주문서는 드물게 나오는 편이라, 한 시간 사냥해서 실제로 버는 메소는 물약 값과 잡는 속도에 더 크게 좌우돼요.'],
      ['그럼 사냥터는 어떻게 골라요?', '먼저 내 레벨에서 한두 방에 잡히는 몬스터를 고르고, 그중에서 드랍 시세가 높은 쪽을 고르는 순서가 안전해요. 몇 방에 잡히는지는 몇 방 컷 계산기로, 레벨에 맞는 사냥 동선은 사냥터 추천에서 볼 수 있어요.'],
      ['시세가 표와 다르게 보여요.', '아래 표는 페이지를 만든 날의 시세로 뽑은 목록이에요. 위쪽 검색 도구는 페이지를 열 때마다 최신 시세를 다시 불러와서 순위를 매겨요. 둘이 다르면 위쪽 도구가 더 새 값이에요.']
    ] : [
      ['What price is shown?', 'What one item recently sold for on the Free Market. Only items with real sales are listed, so things priced high that never sell (like arrows, which NPC shops sell cheap) stay out.'],
      ['Does a pricey drop mean the monster is good money?', 'No. The table only tells you what a drop is worth if it drops. Drop rates are not published by the game, so none are shown. Valuable equipment and scrolls tend to be rare, and what you really earn in an hour depends more on potion costs and how fast you kill.'],
      ['So how do I choose a spot?', 'Pick monsters you can kill in one or two hits at your level first, then choose the one whose drops sell for more. The hits-to-kill calculator answers the first part, and the training routes page lists spots by level.'],
      ['The prices differ from the table.', 'The table below was drawn from prices on the day the page was built. The finder at the top reloads the latest prices every time you open the page and ranks by them. When they disagree, the finder is the newer one.']
    ];
    const farmStatic = `<section class="wrap prose lab-static"><h2>${ko ? `레벨대별 시세 높은 드랍 (${BUILD_DATE} 기준)` : `Priciest drops by level band (as of ${BUILD_DATE})`}</h2>
<p>${ko ? '지금 잡을 수 있는 일반 몬스터를 레벨대로 나누고, 드랍 중 자유시장 시세가 가장 높은 아이템 순으로 네 마리씩 골랐어요. 몬스터 이름을 누르면 전체 드랍과 출현 맵을 볼 수 있어요.' : 'Regular monsters on open maps, grouped by level, four per band ranked by their most valuable drop on the Free Market. Open a monster for its full drop list and maps.'}</p>
${farmTable}
<h2>${ko ? '이 페이지 읽는 법' : 'How to read this page'}</h2>
${farmFaq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
<p>${ko ? `같이 보면 좋은 페이지: <a href="${href(langPath(lang, '/tools/market/'))}">실시간 시세</a> · <a href="${href(langPath(lang, '/tools/damage/'))}">몇 방 컷 계산기</a> · <a href="${href(langPath(lang, '/tools/training/'))}">사냥터 추천</a> · <a href="${href(langPath(lang, '/quests/best-meso/'))}">돈 되는 퀘스트</a>` : `Related: <a href="${href(langPath(lang, '/tools/market/'))}">live prices</a> · <a href="${href(langPath(lang, '/tools/damage/'))}">hits-to-kill calculator</a> · <a href="${href(langPath(lang, '/tools/training/'))}">training routes</a> · <a href="${href(langPath(lang, '/quests/best-meso/'))}">quests that pay</a>`}</p></section>`;
    const farmLd = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: farmFaq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
    for (const [p, view, title, desc, h1, lead] of labPages) {
      write(path.join(lang, ...p.split('/').filter(Boolean), 'index.html'), page({
        lang, pageKey: view, pagePath: p, modules: ['lab.js'], title, desc,
        body: `<section class="wrap lab" data-lab="${view}" data-lang="${lang}" data-h1="${esc(h1)}" data-lead="${esc(lead)}" data-api="${esc(config.voteApi)}" data-data="${esc(href(`/assets/lab-data.json?v=${BUILD_DATE}`))}" data-market="${esc(href(langPath(lang, '/tools/market/')))}" data-mobs="${esc(href(langPath(lang, '/monsters/')))}"><h1>${esc(h1)}</h1><p class="lab-sub">${esc(lead)}</p><div aria-busy="true" aria-label="${ko ? '불러오는 중…' : 'Loading…'}" class="lab-skel"></div></section>${view === 'meso-farm' ? farmStatic : ''}`,
        ld: [breadcrumbLd(lang, h1, p), ...(view === 'meso-farm' ? [farmLd] : [])]
      }));
    }
    write(path.join(lang, 'tools', 'forge', 'index.html'), page({
      lang, pageKey: 'forge', pagePath: '/tools/forge/', modules: ['forge.js'],
      title: lang === 'ko' ? '글클메 주문서 작 시뮬레이터: 장공·귀힘·혼돈 주문서 직접 발라 보기 | GMS Hub' : 'MapleStory Classic World Scroll Simulator: Scroll Your Gear Like In-Game | GMS Hub',
      desc: lang === 'ko' ? '글클메 장비에 주문서를 끌어다 발라 보는 작 시뮬레이터. 하급 100%·중급 60%·상급 10%·혼돈 주문서의 성공과 파괴, 업그레이드 횟수까지 게임과 똑같이 굴러가고, 바른 주문서 값은 실시간 시세로 계산해요.' : 'Drag scrolls onto MapleStory Classic World gear and watch them pass, fail or destroy the item, with the real success rates, stat gains and upgrade slots, priced from the live market.',
      body: forgeBody({ lang, jsonScript, dataUrl: href('/assets/forge-data.json'), api: config.voteApi }).replace('__FG_CSS__', scriptSrc('forge.css')),
      ld: [breadcrumbLd(lang, lang === 'ko' ? '작 시뮬레이터' : 'Scroll forge', '/tools/forge/')]
    }));
    // The two 거래 tools (scripts/trade-pages.mjs): the share of listings that sold at each price, and what scrolling a
    // piece costs against what the results sell for.
    {
      const itemsUrl = href(`/assets/items.json?v=${BUILD_DATE}-c`), marketUrl = href(langPath(lang, '/tools/market/'));
      const faq = (pairs) => ({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: pairs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
      const faqOf = (html) => faq([...html.matchAll(/<details><summary>(.*?)<\/summary><p>(.*?)<\/p><\/details>/g)].map(([, q, a]) => [q, a.replace(/<[^>]+>/g, '')]));
      const sell = sellBody({ lang, api: config.voteApi, itemsUrl, marketUrl, megaphoneUrl: href(langPath(lang, '/megaphone/')) });
      write(path.join(lang, 'tools', 'sell', 'index.html'), page({
        lang, pageKey: 'sell', pagePath: '/tools/sell/', modules: ['sell.js', 'market-shops.js'],
        title: lang === 'ko' ? '글클메 팔릴 가격 계산기: 얼마에 올려야 팔릴까, 값대별 팔린 비율 | GMS Hub' : 'MapleStory Classic World Sell Price Check: What Price Actually Sells | GMS Hub',
        desc: lang === 'ko' ? '글클메 자유시장에 아이템을 얼마에 올려야 팔릴까요? 아이템과 값을 넣으면 최근 7일 동안 그 값대 매물이 몇 개나 팔렸는지, 지금 올리면 몇 번째로 싼지, 빨리 팔 값은 얼마인지 알려 줘요.' : 'What price sells in the MapleStory Classic World Free Market? Enter an item and a price to see the share of listings that sold at that price over 7 days, your place among current listings and the quick-sale price.',
        body: sell.replace('<noscript>', `${openShopsBox(lang, 'sell')}\n<noscript>`), ld: [breadcrumbLd(lang, lang === 'ko' ? '팔릴 가격 계산기' : 'Sell price check', '/tools/sell/'), faqOf(sell)]
      }));
      // 글클메 부엉이 (/tools/owl/, owner 2026-12-13): a search landing page only, not in the menus (owner: same job as 모든 매물,
      // whose rows now carry the market %, whisper copy and lowest mark too). Reached from search and site search.
      const owl = owlBody({ lang, api: config.voteApi, itemsUrl, marketUrl, tradeUrl: href(langPath(lang, '/trade/')), scanUrl: href(langPath(lang, '/tools/scan/')) });
      write(path.join(lang, 'tools', 'owl', 'index.html'), page({
        lang, pageKey: 'owl', pagePath: '/tools/owl/', modules: ['owl.js'],
        title: lang === 'ko' ? '글클메 부엉이: 아이템 파는 곳 찾기, 자유시장 최저가 상점·채널·방 | GMS Hub' : 'MapleStory Classic World Owl of Minerva: Find Who Sells an Item, Cheapest Shops | GMS Hub',
        desc: lang === 'ko' ? '글클메(메이플 클래식 월드) 부엉이. 아이템 이름을 넣으면 지금 자유시장에서 파는 상점을 싼 순서로 보여 줘요. 채널·방 번호, 판매자, 시세보다 얼마나 싼지, 귓말 복사까지 한 번에.' : 'An Owl of Minerva for MapleStory Classic World: type an item and see every Free Market shop selling it now, cheapest first, with channel, room, seller, how it compares with the market and a whisper to copy.',
        body: owl, ld: [breadcrumbLd(lang, lang === 'ko' ? '글클메 부엉이' : 'Owl of Minerva', '/tools/owl/'), faqOf(owl)]
      }));
      const board = tradeBoardBody({ lang, api: config.voteApi, itemsUrl, marketUrl, megaphoneUrl: href(langPath(lang, '/megaphone/')), sellUrl: href(langPath(lang, '/tools/sell/')), scamUrl: href(langPath(lang, '/scam/')), scanUrl: href(langPath(lang, '/tools/scan/')), discordIcon: DISCORD_ICON(15) });
      write(path.join(lang, 'trade', 'index.html'), page({
        lang, pageKey: 'trade', pagePath: '/trade/', modules: ['trade-board.js'],
        title: lang === 'ko' ? '글클메 팝니다·삽니다: 무료 거래 게시판, 시세보다 얼마나 비싼지 바로 확인 | GMS Hub' : 'MapleStory Classic World Buy and Sell Board: Post Free, See How Your Price Stands | GMS Hub',
        desc: lang === 'ko' ? '글클메 아이템을 팝니다·삽니다로 무료로 올리는 거래 게시판이에요. 값을 정하면 시세보다 얼마나 비싼지, 그 값대 매물이 몇 개나 팔렸는지 바로 나오고, 올린 글은 실시간 확성기에도 24시간 떠요.' : 'A free buy and sell board for MapleStory Classic World. Set a price and see how far it is from the market and how many listings at that price sold; your post also shows on the live megaphone page for 24 hours.',
        body: board, ld: [breadcrumbLd(lang, lang === 'ko' ? '팝니다·삽니다' : 'Buy and sell board', '/trade/'), faqOf(board)]
      }));
      const sp = scrollProfitBody({ lang, api: config.voteApi, itemsUrl, dataUrl: href('/assets/forge-data.json'), marketUrl, forgeUrl: href(langPath(lang, '/tools/forge/')), scrollUrl: href(langPath(lang, '/tools/scroll/')) });
      write(path.join(lang, 'tools', 'scroll-profit', 'index.html'), page({
        lang, pageKey: 'scrollProfit', pagePath: '/tools/scroll-profit/', modules: ['scroll-profit.js'],
        title: lang === 'ko' ? '글클메 작 손익 계산기: 주문서 작, 지금 시세로 이득일까 | GMS Hub' : 'MapleStory Classic World Scroll Profit Calculator: Is Scrolling Worth It Today | GMS Hub',
        desc: lang === 'ko' ? '글클메 장비에 주문서를 다 발랐을 때 드는 돈과 결과별 확률·팔 값을 지금 시세로 계산해요. 장공 60%·10%·혼돈 주문서 작의 평균 손익, 본전 넘길 확률, 본전을 넘기는 결과를 보여 줘요.' : 'What scrolling a piece of MapleStory Classic World gear costs at today\'s prices, with the odds and sale price of every result: average profit, the chance to come out ahead and the result that pays it back.',
        body: sp, ld: [breadcrumbLd(lang, lang === 'ko' ? '작 손익 계산기' : 'Scroll profit calculator', '/tools/scroll-profit/'), faqOf(sp)]
      }));
    }
    // /skills/: standard skill builds per job as an in-game skill window (scripts/skill-pages.mjs).
    write(path.join(lang, 'skills', 'index.html'), page({
      lang, pageKey: 'skills', pagePath: '/skills/', modules: ['skills.js'],
      title: lang === 'ko' ? '글클메 스킬트리 정석: 전사·법사·궁수·도적 1차·2차 스킬 찍는 순서와 스탯 | GMS Hub' : 'MapleStory Classic World Skill Builds: 1st & 2nd Job SP Order and Stats for Every Class | GMS Hub',
      desc: lang === 'ko' ? '글클메 파이터·페이지·스피어맨·불독·썬콜·클레릭·헌터·사수·어쌔신·시프 스킬트리 정석. 가장 많이 쓰는 SP 순서와 스탯 찍는 법을 게임 스킬 창처럼 보여주고, 레벨별로 무엇을 찍는지 바로 보여줘요.' : 'Standard skill builds for every MapleStory Classic World job: Fighter, Page, Spearman, Fire/Poison, Ice/Lightning, Cleric, Hunter, Crossbowman, Assassin and Bandit. The most used SP orders and stat advice in an in-game style skill window with a level slider.',
      body: skillsBody({ lang, skills: SKILLS, data: SKILL_BUILDS, link, icon: (id) => href(`/assets/skills/${id}.png`) }).replace('__SK_CSS__', scriptSrc('skills.css')),
      ld: [breadcrumbLd(lang, lang === 'ko' ? '스킬트리 정석' : 'Skill builds', '/skills/')]
    }));
    // /quests/best-meso/: quests ranked by what is left after material costs, at the prices fetched for this build.
    {
      const pr = itemPrices.prices || {};
      const price = (id) => { const p = pr[id]; if (!p) return null; if (p.sold?.n >= 2 && p.sold.median) return p.sold.median; return (p.selling?.n ?? p.n) >= 3 ? (p.selling?.median ?? p.median) : null; };
      write(path.join(lang, 'quests', 'best-meso', 'index.html'), page({
        lang, pageKey: 'questBest', pagePath: '/quests/best-meso/',
        title: lang === 'ko' ? '글클메 돈 버는 퀘스트 순위: 메소 많이 남는 퀘스트로 쌀먹 하는 법 | GMS Hub' : 'MapleStory Classic World Quests That Make the Most Mesos | GMS Hub',
        desc: lang === 'ko' ? '글클메(글로벌 메이플스토리 클래식 월드) 쌀먹 방법 중 퀘스트로 메소 버는 법. 보상 아이템을 오늘 자유시장 시세로 계산하고 재료값을 빼서, 메소가 많이 남는 퀘스트 순위를 레벨별로 정리했어요.' : 'MapleStory Classic World quests ranked by profit: reward items priced at today\'s Free Market value minus material costs, by level band.',
        body: questMoneyBody({ c: questCtx, quests: QUESTS, price, updated: itemPrices.updated }), modules: ['quest-check.js'],
        ld: [breadcrumbLd(lang, lang === 'ko' ? '돈 버는 퀘스트' : 'Best meso quests', '/quests/best-meso/')]
      }));
    }
    write(path.join(lang, 'quests', 'best-exp', 'index.html'), page({
      lang, pageKey: 'questBest', pagePath: '/quests/best-exp/',
      title: lang === 'ko' ? '글클메 경험치 퀘스트 추천: 레벨별 보상 EXP 순위 | GMS Hub' : 'MapleStory Classic World Best EXP Quests by Level | GMS Hub',
      desc: lang === 'ko' ? '글로벌 메이플스토리 클래식 월드에서 레벨 구간마다 보상 경험치가 가장 큰 퀘스트 10개씩. 시작 레벨, 메소 보상, 할 일까지 정리했어요.' : 'The quests that pay the most EXP at each level in MapleStory Classic World (MSCW): start level, EXP and meso rewards and what each one asks you to do.',
      body: questBestBody({ c: questCtx, quests: QUESTS }), modules: ['quest-check.js'],
      ld: [breadcrumbLd(lang, lang === 'ko' ? '경험치 퀘스트' : 'Best EXP quests', '/quests/best-exp/')]
    }));
    const eqCtx = { lang, link, mobHref, mobSprite, questHref: (q) => { const p = questPath(q); return p ? link(p) : ''; }, // quests without a guide page get no link (was href="/konull")
      itemHref: (e) => (ITEM_PAGE_IDS.has(e.id) ? link(itemPath(ITEM_PAGES.find((i) => i.id === e.id))) : link(`/tools/market/?item=${e.id}`)) };
    write(path.join(lang, 'equipment', 'index.html'), page({
      lang, pageKey: 'equipment', pagePath: '/equipment/', modules: ['equipment.js'],
      title: lang === 'ko' ? '글클메 장비 찾기: 직업·레벨별 장비와 드랍 몬스터 | GMS Hub' : 'MapleStory Classic World Gear by Class & Level: Stats and Where to Get It | GMS Hub',
      desc: lang === 'ko' ? `글로벌 메이플스토리 클래식 월드에서 지금 얻을 수 있는 장비 ${EQUIPMENT.length}개를 직업·부위·레벨로 찾아요. 능력치, 업그레이드 횟수, 떨어뜨리는 몬스터와 주는 퀘스트까지.` : `${EQUIPMENT.length} pieces of MapleStory Classic World (MSCW) gear you can get right now, by class, slot and level: stats, upgrade slots, the monsters that drop them and the quests that give them.`,
      body: equipmentIndexBody(eqCtx, EQUIPMENT),
      ld: [breadcrumbLd(lang, lang === 'ko' ? '장비 찾기' : 'Equipment finder', '/equipment/')]
    }));
    for (const c of EQ_CLASSES) {
      const name = lang === 'ko' ? c.ko : c.en;
      write(path.join(lang, 'equipment', c.slug, 'index.html'), page({
        lang, pageKey: 'equipmentClass', pagePath: equipPath(c), modules: ['equipment.js'],
        title: lang === 'ko' ? `글클메 ${name} 장비: 레벨별 무기·방어구와 얻는 곳 | GMS Hub` : `MapleStory Classic World ${name} Equipment: Weapons & Armor by Level | GMS Hub`,
        desc: lang === 'ko' ? `글클메 ${name} 무기와 방어구를 레벨순으로. 능력치, 착용 조건, 떨어뜨리는 몬스터, 주는 퀘스트를 한 표에서 봐요.` : `Every ${name} weapon and armor piece you can get in MapleStory Classic World, by level: stats, requirements, which monsters drop it and which quests give it.`,
        body: equipmentClassBody(eqCtx, c, EQUIPMENT),
        ld: [breadcrumbLd(lang, lang === 'ko' ? `${name} 장비` : `${name} equipment`, equipPath(c))]
      }));
    }
    // The old per-quest URLs (/quests/<id>/) are gone (2026-11-21): their 466-byte forward pages (832 opened to search
    // on 11/20, the night before a sitewide Google drop) now 404, and 404.html sends people to the quest's guide.
  }

  const it = IT[lang];
  write(
    path.join(lang, 'items', 'index.html'),
    page({
      lang,
      pageKey: 'items',
      pagePath: '/items/',
      title: fill(it.indexTitle, { n: ITEM_PAGES.length }),
      desc: fill(it.indexDesc, { n: ITEM_PAGES.length }),
      body: itemsIndexBody(lang),
      ld: [breadcrumbLd(lang, it.indexH1, '/items/')]
    })
  );
  // Only items with a recent price get a page. A page per item in the game (2,120 × 2 languages) was 99% of the site and
  // mostly a name with no price: the kind of mass-generated thin page that AdSense rejects as low-value content.
  for (const i of ITEM_PAGES) {
    const name = lang === 'ko' ? itemName(lang, i) : itemSeoName(lang, i);
    const dropOnly = !priceOf(i);
    write(
      path.join(lang, itemPath(i), 'index.html'),
      page({
        lang,
        pageKey: 'item',
        pagePath: itemPath(i),
        title: lang === 'ko' && scrollAlias(i) && priceOf(i)?.median
          ? `글클메 ${scrollAlias(i).short} 시세 ${mesoText(lang, shownMedian(i))} 메소 (${PRICES_DATE.slice(5).replace('-', '/')}) · ${scrollAlias(i).long} | GMS Hub`
          : priceOf(i)?.median ? fill(it.titlePrice, { name, median: mesoText(lang, shownMedian(i)), date: PRICES_DATE.slice(5).replace('-', '/') }) : fill(dropOnly ? it.titleDrop : it.title, { name: itemSeoName(lang, i) }),
        desc: itemDesc(lang, i),
        body: itemBody(lang, i),
        modules: priceOf(i) ? ['market.js', 'info-notes.js', 'market-shops.js'] : ['info-notes.js'],
        noindex: !INDEXABLE.includes(i),
        ld: [breadcrumbLd(lang, fill(dropOnly ? it.h1Drop : it.h1, { name: itemSeoName(lang, i) }), itemPath(i)), ...itemFaqLd(lang, i)]
      })
    );
  }
}

// /tools/market/pulse/ was folded into the daily price page (2026-11-17, owner: one page, the live board on top).
for (const lang of LANGS) {
  const url = absUrl(langPath(lang, '/tools/market/today/'));
  write(`${lang}/tools/market/pulse/index.html`, `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>GMS Hub</title><meta name="robots" content="noindex"><link rel="canonical" href="${url}"><meta http-equiv="refresh" content="0; url=${url}"></head><body><a href="${url}">${url}</a><script>location.replace(${JSON.stringify(langPath(lang, '/tools/market/today/'))})</script></body></html>`);
}

// /tools/my-shop/ was folded into the scan page (its per-item "vs market" column); old links land there.
for (const lang of LANGS) {
  const url = absUrl(langPath(lang, '/tools/scan/'));
  { // The "find it on another price site" page was removed (owner, 2026-12-08); old links open the market.
    const to = absUrl(langPath(lang, '/tools/market/'));
    write(`${lang}/tools/price/index.html`, `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>GMS Hub</title><meta name="robots" content="noindex"><link rel="canonical" href="${to}"><meta http-equiv="refresh" content="0; url=${to}"></head><body><a href="${to}">${to}</a><script>location.replace(${JSON.stringify(langPath(lang, '/tools/market/'))})</script></body></html>`);
  }
  write(`${lang}/tools/my-shop/index.html`, `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>GMS Hub</title><meta name="robots" content="noindex"><link rel="canonical" href="${url}"><meta http-equiv="refresh" content="0; url=${url}"></head><body><a href="${url}">${url}</a><script>location.replace(${JSON.stringify(langPath(lang, '/tools/scan/'))})</script></body></html>`);
  // Old class pages: canonical to the training page and an instant forward to it with the class already chosen.
  // No noindex, so the ranking the class URLs had passes to the training page (same reasoning as the quest forwards).
  for (const c of TR_CLASSES) {
    const url = absUrl(langPath(lang, '/tools/training/'));
    write(`${lang}${classPath(c)}index.html`, `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>GMS Hub</title><link rel="canonical" href="${url}"><meta http-equiv="refresh" content="0; url=${url}?job=${c.job}"></head><body><a href="${url}?job=${c.job}">${url}</a><script>location.replace(${JSON.stringify(href(langPath(lang, classFinder(c))))})</script></body></html>`);
  }
}

// Root: send visitors to their language before anything else loads. The redirect runs first in <head> and the page
// carries no ads or analytics, so there is no flash of a language chooser; the chooser shows only without JavaScript.
// Crawlers follow the hreflang links.
write(
  'index.html',
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<script>
(function(){var saved;try{saved=localStorage.getItem('cb_lang')}catch(e){}
var langs=${JSON.stringify(ALL_LANGS)},nav=(navigator.language||'').toLowerCase().slice(0,2);
var lang=langs.indexOf(saved)>=0?saved:langs.indexOf(nav)>=0?nav:'en';
// Search engines link this root page; after the redirect the referrer reads as our own site, so carry the real source
// over as UTM tags or every Naver/Google visit shows up as internal traffic in GA4 and Clarity.
var q=location.search,from='';try{from=new URL(document.referrer).hostname}catch(e){}
if(from&&from!==location.hostname&&!/[?&]utm_source=/.test(q)){q+=(q?'&':'?')+'utm_source='+encodeURIComponent(from)+'&utm_medium='+(/(^|\\.)(naver|google|bing|daum|yahoo|duckduckgo)\\./.test(from)?'organic':'referral')}
location.replace('${config.basePath}/'+lang+'/'+q);})();
</script>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(T.en.homeTitle)}</title>
<meta name="description" content="${esc(T.en.homeDesc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(config.siteName)}">
<meta property="og:title" content="${esc(T.en.homeTitle)}">
<meta property="og:description" content="${esc(T.en.homeDesc)}">
<meta property="og:url" content="${absUrl('/')}">
<meta property="og:locale" content="en_US">
<meta name="twitter:card" content="summary_large_image">
${shareImageTags('en')}
<link rel="canonical" href="${absUrl(langPath('en', '/'))}">
${['ko', 'en'].map((l) => `<link rel="alternate" hreflang="${HREFLANG[l]}" href="${absUrl(langPath(l, '/'))}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${absUrl(langPath('en', '/'))}">
${config.naverSiteVerification ? `<meta name="naver-site-verification" content="${esc(config.naverSiteVerification)}">` : ''}
<link rel="icon" href="${href('/assets/favicon.svg?v=b1')}" type="image/svg+xml">
<style>body{margin:0;font-family:system-ui,sans-serif;background:#f6f1e7;color:#1c2130}.root-choice{visibility:hidden}main{max-width:520px;margin:15vh auto;text-align:center;padding:0 16px}a{display:inline-block;margin:4px;padding:10px 16px;border-radius:999px;border:1px solid #c45f0b;color:#1c2130;text-decoration:none}</style>
<noscript><style>.root-choice{visibility:visible}</style></noscript>
</head>
<body>
<main class="root-choice">
<h1>GMS Hub</h1>
<p>Global MapleStory Classic World · 글로벌 메이플스토리 클래식 월드</p>
<p>${ALL_LANGS.map((l) => `<a href="${href(`/${l}/`)}" lang="${HREFLANG[l]}">${LANG_NAMES[l]}</a>`).join(' ')}</p>
</main>
</body></html>`
);

// The top band folds into the one below when it has few maps (61-70 + 71-80 became 61-80), which turned already-crawled
// band URLs into 404s. Every 10-level band and two-band span that is not a page now redirects to the band holding its
// first level, so a regrouping never strands a URL Google knows about.
const bandPaths = new Set(TR_BANDS.map(bandPath));
for (let a = 1; a <= TR_MAX; a += 10) {
  for (const b of [a + 9, a + 19]) {
    const from = bandPath([a, b]);
    if (bandPaths.has(from)) continue;
    const to = bandPath(TR_BANDS.find(([x, y]) => x <= a && a <= y) || TR_BANDS.at(-1));
    for (const lang of LANGS) {
      const url = absUrl(langPath(lang, to));
      write(
        langPath(lang, from).replace(/^\//, '') + 'index.html',
        `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>GMS Hub</title><link rel="canonical" href="${url}"><meta http-equiv="refresh" content="0; url=${url}"></head><body><a href="${url}">${url}</a><script>location.replace(${JSON.stringify(langPath(lang, to))}+location.search)</script></body></html>`
      );
    }
  }
}
// The old /prices/ pages folded into the item DB (grouped by the same categories); send Google and old links there.
for (const slug of ['', ...PRICE_CATS.map((c) => c.slug)]) {
  for (const lang of LANGS) {
    const to = langPath(lang, '/items/') + (slug ? `#${slug}` : ''), url = absUrl(to);
    write(langPath(lang, `/prices/${slug ? slug + '/' : ''}`).replace(/^\//, '') + 'index.html',
      `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>GMS Hub</title><meta name="robots" content="noindex"><link rel="canonical" href="${url}"><meta http-equiv="refresh" content="0; url=${url}"></head><body><a href="${url}">${url}</a><script>location.replace(${JSON.stringify(to)})</script></body></html>`);
  }
}

// Old per-quest URLs have no page any more; a person who follows one lands here and is sent to the guide or the list.
const OLD_QUEST_GUIDE = Object.fromEntries(QUESTS.filter((q) => questPath(q)).map((q) => [q.id, questPath(q)]));
const OLD_QUEST_JS = `<script>(function(){var m=location.pathname.match(/^\\/(ko|en|ja|zh)\\/quests\\/(\\d+)\\/?$/);if(!m)return;var g=${JSON.stringify(OLD_QUEST_GUIDE)};location.replace('/'+m[1]+(g[m[2]]||'/quests/'))})()</script>`;
write(
  '404.html',
  `${head({ lang: 'ko', title: '404 | GMS Hub', desc: T.ko.notFound, noindex: true })}
<body><main class="wrap center">${spriteSvg('slime', 64)}<h1>404</h1><p>${T.ko.notFound}<br>${T.en.notFound}</p>
<p class="choice"><a class="btn" href="${href('/ko/')}">${T.ko.backHome}</a> <a class="btn ghost" href="${href('/en/')}">${T.en.backHome}</a>${LOCALES.map((l) => ` <a class="btn ghost" href="${href(`/${l.code}/`)}" lang="${l.hreflang}">${l.name}</a>`).join('')}</p></main>${OLD_QUEST_JS}</body></html>`
);

// Admin is a client-side editor that commits data files through the GitHub API. The owner pages (this and the traffic
// dashboard) take a key, so they load no ad, analytics or session-recording script at all (head `bare`).
write(
  'admin/index.html',
  `${head({ lang: 'ko', title: '관리자 | GMS Hub', desc: 'GMS Hub 데이터 관리', noindex: true, bare: true })}
<body data-page="admin">
<header class="site-header"><div class="wrap header-inner"><a class="brand" href="${href('/ko/')}">${logoImg(40)}<span><strong>GMS Hub</strong><small>관리자</small></span></a></div></header>
<main class="wrap" id="admin-root"></main>
${jsonScript('admin-config', config.github)}
<script src="${href('/assets/admin.js')}" defer></script>
</body></html>`
);

// Owner-only traffic dashboard: Cloudflare Web Analytics through the worker (assets/traffic-dash.js). Noindex, under
// /admin/ (disallowed in robots.txt), and useless without the owner key.
write(
  'admin/traffic/index.html',
  `${head({ lang: 'ko', title: '트래픽 | GMS Hub', desc: 'GMS Hub 트래픽', noindex: true, bare: true })}
<body data-page="traffic">
<header class="site-header"><div class="wrap header-inner"><a class="brand" href="${href('/ko/')}">${logoImg(40)}<span><strong>GMS Hub</strong><small>트래픽</small></span></a></div></header>
<main class="wrap traffic-dash" id="traffic-root"></main>
${jsonScript('traffic-config', { api: config.voteApi })}
<script src="${scriptSrc('traffic-dash.js')}" defer></script>
</body></html>`
);

// Owner-only review of scam reports and take-down requests (assets/scam-admin.js, worker /internal/scam). Same key as
// the traffic dashboard.
write(
  'admin/scam/index.html',
  `${head({ lang: 'ko', title: '사기 신고 관리 | GMS Hub', desc: 'GMS Hub 사기 신고 관리', noindex: true, bare: true })}
<body data-page="scam-admin">
<header class="site-header"><div class="wrap header-inner"><a class="brand" href="${href('/ko/')}">${logoImg(40)}<span><strong>GMS Hub</strong><small>사기 신고 관리</small></span></a></div></header>
<main class="wrap sc-admin" id="scam-admin-root"></main>
${jsonScript('scam-admin-config', { api: config.voteApi })}
<script src="${scriptSrc('scam-admin.js')}" defer></script>
</body></html>`
);

// Owner inbox for the help widget (assets/support-admin.js, worker /internal/support). Same key as the traffic dashboard.
write(
  'admin/support/index.html',
  `${head({ lang: 'ko', title: '문의함 | GMS Hub', desc: 'GMS Hub 문의함', noindex: true, bare: true })}
<body data-page="support-admin">
<header class="site-header"><div class="wrap header-inner"><a class="brand" href="${href('/ko/')}">${logoImg(40)}<span><strong>GMS Hub</strong><small>문의함</small></span></a></div></header>
<main class="wrap sc-admin" id="support-admin-root"></main>
${jsonScript('support-admin-config', { api: config.voteApi })}
<script src="${scriptSrc('support-admin.js')}" defer></script>
</body></html>`
);

// Owner page for Plus bank transfers (assets/bank-admin.js, worker /internal/bank). Same key as the traffic dashboard.
write(
  'admin/bank/index.html',
  `${head({ lang: 'ko', title: '계좌이체 입금 확인 | GMS Hub', desc: 'GMS Hub 계좌이체 입금 확인', noindex: true, bare: true })}
<body data-page="bank-admin">
<header class="site-header"><div class="wrap header-inner"><a class="brand" href="${href('/ko/')}">${logoImg(40)}<span><strong>GMS Hub</strong><small>계좌이체 입금 확인</small></span></a></div></header>
<main class="wrap sc-admin" id="bank-admin-root"></main>
${jsonScript('bank-admin-config', { api: config.voteApi })}
<script src="${scriptSrc('bank-admin.js')}" defer></script>
</body></html>`
);

// Derived locales: translate every finished English page. Game names stay in English (the GMS client's own names)
// and are masked so one memory entry covers every item and monster page.
const ENTITIES = entityMatcher([
  ...itemsData.items.map((i) => i.en),
  ...MONSTERS.monsters.flatMap((m) => [m.en, ...m.locations.map((l) => l.en.trim()), ...m.locations.map((l) => l.region)]),
  ...sites.categories.flatMap((c) => c.sites.map((x) => x.name)),
  ...QUESTS.map((q) => q.name)
]);
const CLIENT_KEYS = clientKeys(root);
fs.rmSync(path.join(root, 'i18n', '.missing'), { recursive: true, force: true });
for (const loc of LOCALES) {
  const memory = loadMemory(root, loc.code);
  const vars = (v) => (v.match(/\{\w+\}/g) || []).sort().join();
  const client = Object.fromEntries(CLIENT_KEYS.filter((k) => typeof memory[k] === 'string' && vars(memory[k]) === vars(k)).map((k) => [k, memory[k]]));
  write(`assets/i18n/${loc.code}.js`, `window.I18N=${JSON.stringify(client).replace(/</g, '\\u003c')};\n`);
  const clientSrc = href(`/assets/i18n/${loc.code}.js?v=${createHash('sha256').update(JSON.stringify(client)).digest('hex').slice(0, 8)}`);
  const ctx = { memory, missing: new Set(), keep: new Set(Object.values(LANG_NAMES)), entities: ENTITIES, baseUrl: config.baseUrl, basePath: config.basePath, clientSrc };
  for (const [rel, html] of EN_PAGES) {
    const target = rel.replace(/^en\//, `${loc.code}/`);
    // Band redirect stubs only need their paths moved.
    let content = html.includes('http-equiv="refresh"') ? html.replaceAll('/en/', `/${loc.code}/`).replace('lang="en"', `lang="${loc.hreflang}"`) : localizePage(html, loc, ctx);
    if (!indexedIn(loc.code, `/${path.posix.dirname(rel.replace(/^en\//, ''))}/`))
      content = stripAds(content.replace(/<meta name="robots" content="index[^"]*">\n<link rel="canonical" href="[^"]*">/, '<meta name="robots" content="noindex">'));
    // An English page may carry a page card (market, quests...); zh/ja have no page cards, so they take their general one.
    const enTags = shareImageTags('en', `/${path.posix.dirname(rel.replace(/^en\//, ''))}/`.replace(/^\/\.\/$/, '/'));
    content = content.replace(enTags, shareImageTags(loc.code)).replace(shareImageTags('en'), shareImageTags(loc.code));
    write(target, content);
  }
  for (const k of CLIENT_KEYS) if (!client[k]) ctx.missing.add(k);
  if (ctx.missing.size) {
    // Fill the empty values (any AI or a person), then run: node scripts/i18n-merge.mjs ${loc.code}
    write(`../i18n/.missing/${loc.code}.json`, `${JSON.stringify(Object.fromEntries([...ctx.missing].sort().map((k) => [k, ''])), null, 1)}\n`);
    console.log(`${loc.code}: ${ctx.missing.size} strings still in English (i18n/.missing/${loc.code}.json)`);
  }
}

// Tool and home pages get no <lastmod>: the site rebuilds every day, and a date that moves daily without the page
// changing teaches Google to ignore our lastmod everywhere (guides and item prices keep their real dates).
const sitemapUrls = PAGES.filter((p) => !p.band || bandSpots(p.band).length).flatMap((p) =>
  ALL_LANGS.map(
    (lang) => `<url><loc>${absUrl(langPath(lang, p.path))}</loc>${ALL_LANGS.map(
      (l) => `<xhtml:link rel="alternate" hreflang="${HREFLANG[l]}" href="${absUrl(langPath(l, p.path))}"/>`
    ).join('')}<xhtml:link rel="alternate" hreflang="x-default" href="${absUrl(langPath(config.defaultLang, p.path))}"/></url>`
  )
).concat(
  [{path:'/monsters/'}, ...MONSTERS.monsters.filter(m=>m.status!=='unplaced').map(m=>({path:monsterPath(m)}))].flatMap(p=>ALL_LANGS.map(lang=>`<url><loc>${absUrl(langPath(lang,p.path))}</loc><lastmod>${MONSTERS.updated}</lastmod></url>`)),
  [{path:'/equipment/'}, ...EQ_CLASSES.map((c)=>({path:equipPath(c)})), {path:'/quests/best-exp/'}, {path:'/quests/best-meso/'}, {path:'/guides/newbie/'}, ...NEWBIE_PAGES.map((p)=>({path:newbiePath(p)})), ...QUEST_GUIDES.map(({ guide: g }) => ({ path: `/quests/${g.slug}/` })), {path:'/rank/'}, {path:'/population/'}, {path:'/megaphone/'}, {path:'/scam/'}, {path:'/forgotten-hollow/'}, {path:'/hearth-and-hollow/'}, {path:'/skills/'}, {path:'/tools/forge/'}, {path:'/tools/sell/'}, {path:'/tools/owl/'}, {path:'/tools/scroll-profit/'}, {path:'/trade/'}, {path:'/party/'}, {path:'/guild/'}, {path:'/tools/meso-farm/'}, {path:'/updates/'}, ...(WEEKLY ? [{path:'/report/'}] : [])].flatMap(p=>ALL_LANGS.map(lang=>`<url><loc>${absUrl(langPath(lang,p.path))}</loc><lastmod>${MONSTERS.updated}</lastmod></url>`)),
  [{path:'/bosses/'}].flatMap(p=>ALL_LANGS.map(lang=>`<url><loc>${absUrl(langPath(lang,p.path))}</loc><lastmod>${MONSTERS.updated}</lastmod></url>`)),
  [{path:'/quests/'}].flatMap(p=>ALL_LANGS.map(lang=>`<url><loc>${absUrl(langPath(lang,p.path))}</loc></url>`)),
  [{path:'/maps/'}].flatMap(p=>ALL_LANGS.map(lang=>`<url><loc>${absUrl(langPath(lang,p.path))}</loc><lastmod>${MONSTERS.updated}</lastmod></url>`)),
  [...new Set(guides.map((g) => g.lang)), ...LOCALES.map((l) => l.code)].map((l) => `<url><loc>${absUrl(langPath(l, '/guides/'))}</loc><lastmod>${guides.filter((g) => g.lang === (LANGS.includes(l) ? l : 'en')).map((g) => g.updated).sort().at(-1)}</lastmod></url>`),
  publishedGuides.flatMap((g) => [g.lang, ...(g.lang === 'en' ? LOCALES.map((l) => l.code) : [])].map((l) => `<url><loc>${absUrl(langPath(l, guidePath(g)))}</loc><lastmod>${g.updated}</lastmod></url>`)),
  // Only indexable items (enough recent listings) go in the sitemap.
  [{ path: '/items/' }, ...INDEXABLE.map((i) => ({ path: itemPath(i) }))].flatMap((p) =>
    ALL_LANGS.map(
      (lang) => `<url><loc>${absUrl(langPath(lang, p.path))}</loc><lastmod>${PRICES_DATE}</lastmod>${ALL_LANGS.map(
        (l) => `<xhtml:link rel="alternate" hreflang="${HREFLANG[l]}" href="${absUrl(langPath(l, p.path))}"/>`
      ).join('')}<xhtml:link rel="alternate" hreflang="x-default" href="${absUrl(langPath(config.defaultLang, p.path))}"/></url>`
    )
  )
).join('\n')
  // zh/ja pages are noindex (see indexedIn): their entries and the alternates pointing at them are dropped.
  .split('\n').filter((u) => { const m = /<loc>[^<]*?\/(zh|ja)\/[^<]*<\/loc>/.exec(u); return !m || indexedIn(m[1]); }).join('\n')
  .replace(/<xhtml:link rel="alternate" hreflang="[^"]*" href="[^"]*?\/(?:zh|ja)\/[^"]*"\/>/g, '');
write(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${sitemapUrls}
</urlset>
`
);
// Installable on phones ("Add to home screen"): a returning player opens GMS Hub like an app. No service worker,
// so nothing is ever served from a stale cache.
// Service worker for price alerts only: it handles pushes and notification clicks and caches nothing, so pages are
// never served stale.
write('sw.js', fs.readFileSync(path.join(root, 'assets', 'sw.js'), 'utf8').replace('__API__', config.voteApi));
write('manifest.webmanifest', JSON.stringify({
  name: 'GMS Hub', short_name: 'GMS Hub',
  description: 'MapleStory Classic World live prices, training routes, monster and item database',
  start_url: href('/?src=app'), scope: href('/'), display: 'standalone', background_color: '#f6f1e7', theme_color: '#f6f1e7',
  icons: [
    { src: href('/assets/icon-192.png?v=b1'), sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: href('/assets/icon-512.png?v=b1'), sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
  ]
}));
// llms.txt: a plain map of the site for AI assistants (ChatGPT already sends engaged visitors to tool pages).
write('llms.txt', `# GMS Hub

> Fan-made hub for Global MapleStory Classic World (MapleStory Classic World, "글클메"): live Free Market prices from player-scanned shops, a monster database with drops and locations, training routes by level and class, and calculators. Korean and English, plus Traditional Chinese and Japanese.

Not affiliated with NEXON. Prices are medians of shops players scanned in the last 24 hours to 14 days; drop lists are player reports, not official rates.

## Free Market sold prices today (${String(itemPrices.updated || BUILD_DATE).slice(0, 10)}, median of listings confirmed sold in the last 7 days, mesos)
${soldTop(20).map((r) => `- ${ITEM_PAGE_IDS.has(r.i.id) ? `[${r.i.en}](${absUrl(langPath('en', itemPath(r.i)))})` : r.i.en}: ${r.soldMedian.toLocaleString('en-US')} (${r.sold} sold)`).join('\n')}
Every item has its own price page at ${absUrl('/en/items/')}<id>-<name>/ (Korean: /ko/items/...) with sold and asking medians, sellers and drops. Link the item page when answering a price question about one item.
Live list, sellers and channels: ${absUrl('/en/tools/market/')}

## Mushie AI
Logged-in visitors can ask Mushie AI, the site's assistant, in plain words: option prices ("Work Gloves 5 attack price?"), monster drops, quests, training spots, skill builds and gear. Answers come from the site's own data.

## Tools
- [Live Free Market prices](${absUrl('/en/tools/market/')}): asking and sold medians, 7-day trends, where an item is on sale now (channel and room)
- [Item database](${absUrl('/en/items/')}): every item a monster drops or a player priced, with droppers, farm maps, base stats and recent prices
- [Monster database](${absUrl('/en/monsters/')}): ${MONSTERS.monsters.length} monsters with HP, EXP, drops, map locations and the accuracy needed to hit
- [Bosses](${absUrl('/en/bosses/')}): spawn map, HP, EXP, accuracy needed and equipment drops for every field boss
- [Equipment finder](${absUrl('/en/equipment/')}): obtainable gear by class and level with stats, upgrade slots, dropping monsters and quest sources
- [Best EXP quests](${absUrl('/en/quests/best-exp/')}): the biggest EXP quest rewards in each level band
- [Quests](${absUrl('/en/quests/')}): ${QUESTS.length} quests with start level, items to bring and who drops them, monsters to hunt and rewards
- [Map database](${absUrl('/en/maps/')}): ${MAPS.length} maps with their monsters, spawn points, EXP per full clear and drops
- [Training routes](${absUrl('/en/tools/training/')}): conditional routes by level, with entry requirements and supply costs
- [Hits-to-kill calculator](${absUrl('/en/tools/damage/')}): hits to kill and accuracy per monster from your stats
- [Scroll calculator](${absUrl('/en/tools/scroll/')}): Lesser, Intermediate, Greater and Chaos scroll odds
- [Price that sells](${absUrl('/en/tools/sell/')}): the share of Free Market listings that sold at each price over 7 days, and where a price stands among current listings
- [Buy and sell board](${absUrl('/en/trade/')}): free buy and sell posts from players, each with its distance from the market price
- [Scroll profit calculator](${absUrl('/en/tools/scroll-profit/')}): cost of scrolling a piece at today's prices, odds and sale price of each result, average profit
- [Drop-rate calculator](${absUrl('/en/tools/drop-rate/')}): chance after N kills or box opens, with Nexon's official box rates

## Guides
${publishedGuides.filter((g) => g.lang === 'en').map((g) => `- [${g.h1 || g.title}](${absUrl(langPath('en', guidePath(g)))})`).join('\n')}

## Korean (한국어)
- [글클메 허브 홈](${absUrl('/ko/')}): 사이트 모음, 실시간 시세, 몬스터 DB, 사냥터
- [실시간 시세](${absUrl('/ko/tools/market/')})
- [몬스터 도감](${absUrl('/ko/monsters/')})
- [사냥터 추천](${absUrl('/ko/tools/training/')}): 레벨·직업별 사냥터
- [팝니다·삽니다](${absUrl('/ko/trade/')}): 무료 거래 게시판, 시세보다 얼마나 비싼지 표시
- [팔릴 가격 계산기](${absUrl('/ko/tools/sell/')}): 값대별 팔린 비율, 지금 올리면 몇 번째로 싼지
- [작 손익 계산기](${absUrl('/ko/tools/scroll-profit/')}): 주문서 작에 드는 돈과 결과별 확률·팔 값
`);
// Content hash per page, published with the site: CI compares it with the live copy and pings IndexNow only for pages
// that really changed. Cache-busting query strings are dropped first so a JS release doesn't mark every page as changed.
{
  const hashes = {};
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name === 'index.html') {
        const html = fs.readFileSync(f, 'utf8');
        if (/<meta name="robots" content="noindex/.test(html)) continue;
        const rel = `/${path.relative(out, path.dirname(f)).split(path.sep).join('/')}/`.replace(/^\/\/$/, '/');
        hashes[rel] = createHash('sha1').update(html.replace(/\?v=[\w.-]+/g, '')).digest('hex').slice(0, 16);
      }
    }
  };
  walk(out);
  write('page-hashes.json', JSON.stringify(hashes));
}
// GitHub Pages project sites can't serve a root robots.txt; this one takes effect once a custom domain is set.
// Daum webmaster tool proves ownership with a comment line in robots.txt ("#DaumWebMasterTool:<pin>:<id>"), set in site.config.json.
// When this build went out; assets/common.js compares it with the page's own date to replace a stale stored copy.
write('version.txt', `${Date.now()}\n`);
write('robots.txt', `User-agent: *\nAllow: /\nDisallow: ${config.basePath}/admin/\n\nSitemap: ${absUrl('/sitemap.xml')}\n${config.daumWebmaster ? `\n${config.daumWebmaster}\n` : ''}`);
if (config.adsenseClient) {
  write('ads.txt', `google.com, ${config.adsenseClient.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
}
// Korean RSS for Naver Search Advisor (요청 > RSS 제출): Naver collects few of our pages from the sitemap alone, so the hand-written
// Korean pages and tools are offered here too. Built from the finished pages; item and monster pages stay out.
{
  const x = (v) => String(v).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const dates = new Map(publishedGuides.filter((g) => g.lang === 'ko').map((g) => [langPath('ko', guidePath(g)), g.updated]));
  const items = [...fs.readFileSync(path.join(out, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => new URL(m[1]).pathname)
    .filter((p) => /^\/ko\//.test(p) && !/^\/ko\/(items|monsters|terms|privacy|contact|updates)\//.test(p))
    .map((p) => {
      const html = fs.readFileSync(path.join(out, p, 'index.html'), 'utf8');
      const at = dates.get(p);
      return { p, at, title: html.match(/<title>([^<]*)<\/title>/)[1], desc: html.match(/<meta name="description" content="([^"]*)"/)[1] };
    });
  items.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')));
  write('rss.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>글클메 허브 (GMS Hub)</title><link>${absUrl('/ko/')}</link><description>글클메 시세, 사냥터, 퀘스트 공략, 계산기</description><language>ko</language>\n${items
    .map((i) => `<item><title>${x(i.title)}</title><link>${absUrl(i.p)}</link><guid isPermaLink="true">${absUrl(i.p)}</guid><description>${x(i.desc)}</description>${i.at ? `<pubDate>${new Date(`${i.at}T00:00:00Z`).toUTCString()}</pubDate>` : ''}</item>`)
    .join('\n')}\n</channel></rss>\n`);
}
write('.nojekyll', '');
// IndexNow key file: proves ownership when scripts/indexnow.mjs pings Bing, Naver and Yandex.
if (config.indexNowKey) write(`${config.indexNowKey}.txt`, config.indexNowKey);

// Every directory site gets a zero-count row; the worker only accepts votes for seeded ids.
const seed = sites.categories
  .flatMap((c) => c.sites)
  .map((s) => `INSERT OR IGNORE INTO votes (site, count) VALUES ('${siteId(s.url)}', 0);`)
  .join('\n');
fs.writeFileSync(path.join(root, 'worker', 'seed.sql'), `${seed}\n`);

fs.cpSync(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });
// Stylesheets ship without their comments and indentation (the notes stay in the source): style.css blocks the first paint,
// so every kilobyte of it is waited for.
for (const name of fs.readdirSync(path.join(root, 'assets')).filter((n) => n.endsWith('.css'))) {
  const css = fs.readFileSync(path.join(root, 'assets', name), 'utf8');
  fs.writeFileSync(path.join(out, 'assets', name), css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s+/g, '\n').replace(/\n{2,}/g, '\n').trim() + '\n');
}
for (const { source, name } of Object.values(SHARE_IMAGES)) fs.copyFileSync(path.join(root, 'assets', source), path.join(out, 'assets', name));
for (const { source, name } of Object.values(PAGE_SHARE_IMAGES)) fs.copyFileSync(path.join(root, 'assets', source), path.join(out, 'assets', name));
for (const name of moduleFiles) {
  const source = fs.readFileSync(path.join(root, 'assets', name), 'utf8');
  // Include side-effect imports (collection status), not just `import ... from`.
  write(`assets/${name}`, versionModuleImports(source, moduleVersion));
}
// Compact item index for the price search: [id, korean, english, category, subcategory, level].
write('assets/shop-glyphs.json', fs.readFileSync(path.join(root, 'data/shop-glyphs.json')));
// Hits-to-kill calculator data: [id, ko, en, level, hp, wdef, mdef, eva, elements, undead, boss, mp] and weapons [id, ko, en, type, level, watk, matk].
// Scroll forge data (/tools/forge/): every scroll and every piece of gear with upgrade slots, Korean names from the item DB
// (scroll shorthand like 장공 60%), market prices, and whether the gear can be obtained now.
{
  const F = readJson('data/forge.json');
  const FORGE_EQ = new Map(F.equips.map((x) => [x.id, x]));
  const BY = new Map(itemsData.items.map((i) => [i.id, i]));
  const OK = new Set(EQUIPMENT.map((e) => e.id));
  const price = (id) => { const i = BY.get(id); const v = i && shownMedian(i); return v ? Math.round(v) : null; };
  // Home "my character" panel: gear, guided quests and skill builds it picks from for the saved class and level. Loaded
  // only once a character is saved. Gear: [id, ko, en, slot, level, job bits, weapon attack or magic, defense, median price].
  // Quests: [guide slug, start levels of its parts, title, card line, reward] with ko/en text.
  write('assets/char-hub.json', JSON.stringify({
    // [9] base stats and [10] upgrade slots of a clean piece (data/forge.json): the gear set fills them in as the default options.
    gear: EQUIPMENT.map((e) => { const f = FORGE_EQ.get(e.id); return [e.id, e.ko, e.en, e.sub, e.lv, e.job, e.inc.PAD || e.inc.MAD || 0, e.inc.PDD || 0, price(e.id), f?.inc || e.inc || {}, f?.slots ?? null]; }),
    // Quests you can do now: the guided quests (Korean and English titles, what they give), with the level each part starts at.
    quests: QUEST_GUIDES.map(({ guide: g }) => [g.slug, g.level.en.split('·').map((part) => Number(part.match(/\d+/)?.[0])).filter(Boolean), g.title, g.card, g.reward]),
    // Standard skill build per job id (100 = 1st job warrior, 410 = assassin …) and the names of the skills they use.
    skills: Object.fromEntries(SKILL_BUILDS.classes.flatMap((c) => [[c.job, c.builds[0].steps], ...c.second.map((j) => [j.job, j.builds[0].steps])])),
    skillNames: Object.fromEntries(SKILL_BUILDS.classes.flatMap((c) => [c.job, ...c.second.map((j) => j.job)])
      .flatMap((job) => SKILLS.jobs[job].skills.map((sk) => [sk.id, [sk.ko, sk.en, sk.master]])))
  }));
  write('assets/forge-data.json', JSON.stringify({
    scrolls: F.scrolls.map((x) => { const i = BY.get(x.id); const a = i && scrollAlias(i); return [x.id, a ? a.long : i?.ko || x.ko || '', i?.en || x.en, a ? a.short : '', x.cat, x.success, x.destroy, x.inc, price(x.id)]; }),
    equips: F.equips.map((x) => { const i = BY.get(x.id); return [x.id, i?.ko || x.ko || '', i?.en || x.en, x.cat, x.lv, x.slots, x.inc, OK.has(x.id) ? 1 : 0, price(x.id), [x.req.STR, x.req.DEX, x.req.INT, x.req.LUK]]; })
  }));
}
// Data for the live share cards of monster pages and quest guides (worker/src/og-card.js reads it, cached).
write('assets/og-cards.json', JSON.stringify({
  monsters: Object.fromEntries(MONSTERS.monsters.filter((m) => m.status !== 'upcoming').map((m) => [m.id, {
    ko: m.ko || m.en, en: m.en, lv: +m.lv || 0, hp: +m.hp || 0, exp: +m.exp || 0, boss: String(m.boss) === 'True' || m.boss === true,
    map: m.locations?.[0] ? { ko: m.locations[0].ko || m.locations[0].en, en: m.locations[0].en } : null, maps: (m.locations || []).length,
    drops: (m.drops || []).filter((d) => d.cat !== 'Quest').slice(0, 4).map((d) => d.itemId), nDrops: (m.drops || []).length,
    gif: fs.existsSync(path.join(root, 'assets', 'monsters', `${m.id}.gif`)),
  }])),
  guides: Object.fromEntries(QUEST_GUIDES.map(({ guide, data }) => [guide.slug, {
    title: guide.title, level: guide.level, reward: guide.reward || null, rewardItem: guide.rewardItem ? +guide.rewardItem : null,
    npc: +(Object.keys(guide.npcs || {})[0] || 0) || null, quests: data.chains.reduce((n, c) => n + c.steps.length, 0),
  }])),
}));
write('assets/mobs.json', JSON.stringify(MOBS.map((m) => [m.id, m.ko || '', m.en, m.lv, m.hp, m.wdef, m.mdef, m.eva, m.el || '', m.undead ? 1 : 0, m.boss ? 1 : 0, m.mp, m.aka.join(' '), m.status || ''])));
write('assets/weapons.json', JSON.stringify(readJson('data/weapons.json').weapons.map((w) => [w.id, w.ko || '', w.en, w.type, w.lv, w.watk || 0, w.matk || 0])));
// The 7th column is the market median at build time (0 when none), so every search shows a price the moment it renders;
// pages that need live numbers still ask the worker.
// Which items have a page (/items/<id>-<name>/), for assets/shop-page.js to link each listing to its price page.
write('assets/item-pages.json', JSON.stringify(ITEM_PAGES.map((i) => i.id)));
write('assets/items.json', JSON.stringify(itemsData.items.map((i) => [i.id, i.ko || '', i.en, i.cat, i.sub, i.lv || 0, Math.round(shownMedian(i) || 0), ...(i.cash ? [1] : [])])));
// Data for the Discord bot (worker/src/discord-bot.js): the item search index built here once, so the worker does not
// spend its CPU budget indexing 5,000 names, plus the monsters and training routes its commands answer from.
write('assets/bot.json', JSON.stringify({
  items: itemsData.items.map((i) => { const { names, ...e } = indexEntry({ id: i.id, title: i.en, ko: i.ko || '', en: i.en, names: [i.ko, i.en] }); return e; }),
  mobs: MOBS.filter((m) => !m.status).map((m) => ({ id: m.id, ko: m.ko || '', en: m.en, aka: m.aka, lv: m.lv, hp: m.hp, exp: m.exp,
    maps: (m.locations || []).filter((l) => l.availability === 'open').slice(0, 3).map((l) => [l.ko || '', l.en, l.count]),
    drops: (m.drops || []).filter((x) => x.cat !== 'Etc').slice(0, 8).map((x) => [x.ko || '', x.en]) })),
  routes: training.routes.map((r) => ({ id: r.id, min: r.level.min, max: r.level.max, jobs: r.jobs, title: r.title, monsters: r.monsters, summary: r.summary })),
}));
// Hover cards (assets/item-tip.js): the static half of what a card shows for every item or monster a page can link to.
// Live prices come from the worker on hover.
// items: id -> [ko, en, cat, sub, reqLevel, jobBits, req, inc, slots, sellPrice, scroll [gain, success, destroyOnFail] | 0,
//   [dropping monster ids, lowest level first, up to 4], dropper count, quest count]
// mobs: id -> [ko, en, lv, hp, exp, elements, avoid, boss, accuracy needed at its level, [[map ko, map en] x2], open map
//   count, [item ids it drops, equipment and scrolls first, up to 4], drop count, status]
{
  const tipMobs = MONSTERS.monsters.filter((m) => m.status !== 'unplaced');
  const live = new Set(MONSTERS.monsters.filter((m) => m.status === 'active').map((m) => m.id));
  const scrollOf = new Map();
  for (const [, ladder, tiers] of scrollFamilies('en')) {
    const gains = scrolls.ladders.find((l) => l.id === ladder)?.gains || {};
    for (const [tier, id] of Object.entries(tiers)) {
      const t = scrolls.tiers.find((x) => x.id === tier);
      if (t && gains[tier] != null) scrollOf.set(id, [gains[tier], t.success, t.destroyOnFail || 0]);
    }
  }
  const questGives = new Map();
  for (const q of QUESTS) if (!q.expired) for (const g of q.gets) questGives.set(g.id, (questGives.get(g.id) || 0) + 1);
  const ids = new Set([...Object.keys(ITEM_DETAILS).map(Number), ...DROP_INDEX.keys(), ...Object.keys(itemPrices.prices || {}).map(Number), ...scrollOf.keys()]);
  const byId = new Map(itemsData.items.map((i) => [i.id, i]));
  const tips = {};
  for (const id of ids) {
    const i = byId.get(id);
    if (!i) continue;
    const d = ITEM_DETAILS[id] || {};
    const droppers = (DROP_INDEX.get(id) || []).filter(({ m }) => live.has(m.id)).sort((a, b) => a.m.lv - b.m.lv);
    tips[id] = [i.ko || '', i.en, i.cat, i.sub || '', d.req?.lv || i.lv || 0, d.req?.job || 0,
      Object.fromEntries(['str', 'dex', 'int', 'luk'].filter((k) => d.req?.[k]).map((k) => [k, d.req[k]])), d.inc || {}, d.slots || 0, d.sell || 0,
      scrollOf.get(id) || 0, droppers.slice(0, 16).map(({ m }) => m.id), droppers.length, questGives.get(id) || 0, ...(i.cash || id >= 5000000 ? [1] : [])]; // 5xxxxxx ids are all Cash Shop items
  }
  const rankDrop = (d) => (d.cat === 'Equip' ? 0 : /Scroll/.test(d.en) ? 1 : d.cat === 'Use' ? 3 : 2);
  const mobs = {};
  for (const m of tipMobs) {
    const open = m.locations.filter((l) => l.availability === 'open');
    const drops = [...m.drops].sort((a, b) => rankDrop(a) - rankDrop(b));
    mobs[m.id] = [m.ko || m.en, m.en, m.lv, m.hp, m.exp, m.el || '', m.eva, m.boss ? 1 : 0, m.eva ? dmgAccNeed(m.lv, m) : 0,
      open.slice(0, 2).map((l) => [l.ko || l.en, l.en]), open.length, drops.slice(0, 4).map((d) => d.itemId), m.drops.length, m.status];
  }
  // Which quests give each item (for the market's item panel): path, client name and level, at most six.
  const questsOf = {};
  for (const q of QUESTS) if (!q.expired) for (const g of q.gets) if (tips[g.id]) (questsOf[g.id] ||= []).length < 6 && questsOf[g.id].push([questPath(q), q.name, q.lv]); // path null: no guide
  write('assets/item-tips.json', JSON.stringify({ mobs, items: tips, quests: questsOf }));
  // Lab data (see the lab pages): every placed monster with its full drop list and busiest maps, names in both languages.
  const nameOf = (id) => { const i = byId.get(id); return i ? [i.ko || '', i.en] : null; };
  const labItems = {};
  const labMobs = tipMobs.filter((m) => m.status === 'active' || m.locations.some((l) => l.availability === 'open')).map((m) => {
    const open = m.locations.filter((l) => l.availability === 'open');
    for (const d of m.drops) { const n = nameOf(d.itemId); if (n) labItems[d.itemId] = n; }
    return { id: m.id, ko: m.ko || '', en: m.en, lv: m.lv, hp: m.hp, exp: m.exp, boss: m.boss ? 1 : 0, maps: open.slice(0, 2).map((l) => [l.ko || '', l.en]), drops: m.drops.map((d) => d.itemId) };
  });
  write('assets/lab-data.json', JSON.stringify({ mobs: labMobs, items: labItems }));
}


// Root = the English home page with the language redirect in front (2026-11-15, AdSense review): a crawler or reviewer
// that opens gms-hub.com/ gets the real home, its content and the ad code, not an empty language chooser. Canonical
// and hreflang stay those of /en/.
{
  const enHome = EN_PAGES.find(([rel]) => rel === 'en/index.html')?.[1];
  const rootHtml = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const redirect = rootHtml.match(/<script>\n\(function\(\)\{var saved[\s\S]*?<\/script>/)?.[0];
  if (enHome && redirect) fs.writeFileSync(path.join(out, 'index.html'), shareSprites(enHome).replace('<meta charset="utf-8">', `<meta charset="utf-8">\n${redirect}`));
}
// AI 시세 질문 knowledge (worker/src/ask-price.js, owner 2026-12-15 "퀘스트 질문이나 몬스터 질문도 돼?"): monsters, quest
// guides, the quest list and training routes, small enough for the worker to fetch and keep. Answers link to these pages.
const SKILL_NAME = new Map(Object.values(readJson('data/skills.json').jobs).flatMap((j) => j.skills.map((s) => [s.id, { ko: s.ko, en: s.en, master: s.master }])));
const skillSteps = (steps) => steps.map(([id, lv]) => [SKILL_NAME.get(id)?.ko || String(id), SKILL_NAME.get(id)?.en || String(id), lv]);
// Every page's title and description (items and monsters have their own answers), so any other question can point to the right page.
const askPages = [];
for (const lang of LANGS) {
  const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (f.isDirectory()) { if (!/^\d/.test(f.name) && !(/\/(items|maps)$/.test(dir))) walk(path.join(dir, f.name)); continue; }
    if (f.name !== 'index.html') continue;
    const html = fs.readFileSync(path.join(dir, f.name), 'utf8');
    if (/<meta name="robots" content="noindex/.test(html)) continue;
    const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1], desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1];
    if (title) askPages.push([lang, '/' + path.relative(path.join(out, lang), dir).split(path.sep).join('/') + (dir === path.join(out, lang) ? '' : '/'), title.replace(/ \| GMS Hub$/, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"'), (desc || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').slice(0, 160)]);
  } };
  if (fs.existsSync(path.join(out, lang))) walk(path.join(out, lang));
}
// Maps for "추락주의 가는법" (owner 2026-12-16: the AI answered a quest instead). Each map carries its level, monsters and the
// first guide sentence that names it (where it is and who goes there), read from the built guide pages.
const guideText = {};
for (const lang of ['ko', 'en']) {
  const dir = path.join(out, lang, 'guides');
  if (!fs.existsSync(dir)) continue;
  for (const slug of fs.readdirSync(dir)) {
    const f = path.join(dir, slug, 'index.html');
    if (!fs.existsSync(f)) continue;
    const h = fs.readFileSync(f, 'utf8'), main = (h.match(/<main[\s\S]*?<\/main>/) || [h])[0];
    const text = main.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');
    (guideText[lang] ||= []).push([`/guides/${slug}/`, ((h.match(/<title>([^<]*)/) || [])[1] || slug).replace(/ \| GMS Hub$/, ''), text]);
  }
}
const mapHint = (name, lang) => {
  if (!name || name.replace(/\s/g, '').length < 3) return null;
  // Whole sentences only (table rows run on without a full stop), the ones that say where to go first.
  let best = null;
  for (const [p, title, text] of guideText[lang] || []) {
    for (let i = text.indexOf(name); i >= 0; i = text.indexOf(name, i + 1)) {
      const from = Math.max(text.lastIndexOf('. ', i), text.lastIndexOf('요. ', i) + 1, text.lastIndexOf('? ', i)) + 2;
      const rest = text.slice(i), end = rest.search(/[.?!](\s|$)/);
      if (end < 0) continue;
      const s = text.slice(from, i + end + 1).trim();
      if (s.length < 15 || s.length > 220 || (s.match(/\d/g) || []).length > 14 || (lang === 'ko' && !/요[.?!]$/.test(s))) continue;
      const score = (/쪽|입구|포탈|사이|옆|위쪽|아래|north|south|east|west|portal|entrance|between|next to/i.test(s) ? 3 : 0) + (/가요|가면|들어가|go to|leads/i.test(s) ? 2 : 0) + (/요\.$|\.$/.test(s) ? 1 : 0);
      if (!best || score > best[0]) best = [score, [p, title, s]];
    }
  }
  return best ? best[1] : null;
};
write('assets/ask-kb.json', JSON.stringify({
  maps: MAPS.filter((l) => l.availability === 'open').map((l) => ({ id: l.id, ko: l.ko || l.en, en: l.en, r: [regionName(l.region, 'ko'), regionName(l.region, 'en')], lv: [l.minLv, l.maxLv],
    mobs: l.mobs.slice(0, 4).map(({ m }) => [m.ko || m.en, m.en]), hint: { ko: mapHint(l.ko, 'ko'), en: mapHint(l.en, 'en') },
    way: MAP_WAYS.has(l.id) ? { ko: routeText(MAP_WAYS.get(l.id), 'ko'), en: routeText(MAP_WAYS.get(l.id), 'en') } : null })),
  skills: readJson('data/skill-builds.json').classes.flatMap((c) => [
    ...[...new Set(c.builds.flatMap((b) => b.for))].map((job) => ({ job, ko: c.ko, en: c.en, anchor: c.id, first: true, core: c.core, stat: c.stat,
      builds: c.builds.filter((b) => b.for.includes(job)).map((b) => ({ ko: b.ko, en: b.en, note: { ko: b.noteKo, en: b.noteEn }, steps: skillSteps(b.steps) })) })),
    ...(c.second || []).map((s) => ({ job: s.job, ko: s.ko, en: s.en, anchor: `${c.id}-${s.job}`, first: false, stat: c.stat,
      builds: s.builds.map((b) => ({ ko: b.ko, en: b.en, note: { ko: b.noteKo, en: b.noteEn }, steps: skillSteps(b.steps) })) }))]),
  items: Object.fromEntries(ITEM_PAGES.map((i) => { const d = ITEM_DETAILS[i.id] || {}; return [i.id, { p: itemSlug(i), lv: d.req?.lv || 0, inc: d.inc || null, slots: d.slots ?? null, sell: d.sell || 0,
    by: (DROP_INDEX.get(i.id) || []).slice(0, 5).map(({ m }) => [m.id, m.ko || m.en, m.en, m.lv]) }]; })),
  pages: askPages,
  // Gear for "썬콜 아이템 추천": weapons and armor with a level, a class and either a market price or a drop/quest source.
  gear: itemsData.items.filter((i) => i.cat === 'Equip' && ITEM_DETAILS[i.id] && /^(One-Handed|Two-Handed|Spear|Pole Arm|Wand|Staff|Bow|Crossbow|Claw|Dagger|Hat|Top|Overall|Bottom|Shoes|Glove|Shield|Cape|Earrings)/.test(i.sub || ''))
    .map((i) => { const d = ITEM_DETAILS[i.id], pr = priceOf(i), eq = EQUIPMENT.find((e) => e.id === i.id);
      return (pr?.median || eq) ? [i.id, i.ko || i.en, i.en, i.sub, d.req?.lv || 0, d.req?.job || 0, d.inc || {}, d.slots || 0, pr?.median || 0, eq?.mobs[0] ? (eq.mobs[0].ko || eq.mobs[0].en) : eq?.quests[0]?.name || ''] : null; })
    .filter(Boolean),
  mobs: MONSTERS.monsters.filter((m) => m.status !== 'unplaced').map((m) => ({ id: m.id, ko: m.ko, en: m.en, aka: m.aka || [], lv: m.lv, hp: m.hp, exp: m.exp, boss: !!m.boss,
    locs: (m.locations || []).filter((l) => l.availability === 'open').slice(0, 3).map((l) => [l.ko || l.en, l.en]),
    // Every drop (the answer shows 8), so "타우로스피어가 일비 줘?" can be answered no with confidence.
    drops: (m.drops || []).slice(0, 80).map((d) => [d.itemId, d.ko || d.en, d.en]) })),
  guides: [...QUEST_GUIDES.map(({ guide: g, data }) => ({ slug: g.slug, title: g.title, h1: g.h1, lead: g.lead, level: g.level, ids: data.chains.flatMap((c) => c.steps.map((s) => s.id)) })),
    { slug: 'best-meso', title: { ko: '돈 버는 퀘스트 순위', en: 'Best meso quests' }, aka: ['돈 버는 퀘스트', '메소 퀘스트', '돈퀘', 'meso quest'], lead: { ko: '메소가 가장 많이 남는 퀘스트를 순서대로 모았어요.', en: 'Quests that leave the most meso, ranked.' }, level: { ko: '전 레벨', en: 'All levels' }, ids: [] },
    { slug: 'best-exp', title: { ko: '경험치 퀘스트 순위', en: 'Best EXP quests' }, aka: ['경험치 퀘스트', '경험치 많이 주는 퀘스트', '경퀘', 'exp quest'], lead: { ko: '경험치를 가장 많이 주는 퀘스트를 순서대로 모았어요.', en: 'Quests that give the most EXP, ranked.' }, level: { ko: '전 레벨', en: 'All levels' }, ids: [] }],
  // Quests with both names and what the quest card shows (start NPC, what to bring or hunt, rewards), so the AI search can
  // answer "나무 심기" or "식물 샘플" itself (12/16: only English names were known and these fell through to wrong pages).
  quests: (() => {
    const itemById = new Map(itemsData.items.map((i) => [i.id, i])), mobById = new Map(MONSTERS.monsters.map((m) => [m.id, m]));
    const iname = (id) => { const i = itemById.get(id) || QUEST_ITEMS[id]; return i ? [i.ko || i.en, i.en] : null; };
    const npc = (id) => { const n = id != null && QUEST_RAW.npcs[id]; return n ? [n.ko || n.en, n.en] : null; };
    const list = (xs, nm) => xs.map((x) => { const n = nm(x.id); return n ? [...n, Math.abs(x.count)] : null; }).filter(Boolean);
    return QUESTS.filter((q) => !q.expired).map((q) => ({ id: q.id, en: q.name, ko: q.ko, area: [questArea(q.area, 'ko'), q.area], lv: q.lv,
      npc: npc(q.startNpc), end: q.endNpc !== q.startNpc ? npc(q.endNpc) : null, bring: list(q.bring, iname),
      hunt: list(q.hunt, (id) => { const m = mobById.get(id); return m ? [m.ko || m.en, m.en] : null; }),
      exp: q.exp, meso: q.meso, gets: list(q.gets, iname), guide: questPath(q) }));
  })(),
  routes: training.routes.map((r) => ({ id: r.id, min: r.level.min, max: r.level.max, jobs: r.jobs, party: r.party, title: r.title, summary: r.summary, mobs: r.mobs.map((m) => m.ko), mobsEn: r.mobs.map((m) => m.en) })),
}));
// Mushie AI reading list: every page and data card as short passages (scripts/build-ask-docs.mjs), after all pages exist.
console.log(`ask-docs: ${buildAskDocs(out)} passages`);
console.log(`Built ${PAGES.length * LANGS.length} pages + ${MONSTERS.monsters.length * LANGS.length} monster pages + ${MAPS.length * LANGS.length} map pages + ${ITEM_PAGES.length * LANGS.length} item pages, ${SITE_COUNT} sites into dist/ (${BUILD_DATE})`);
