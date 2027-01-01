// Mushie AI answers from the site's own text (RAG, owner 2026-12-16 "하나하나 수정할 게 아니라 학습을 잘 시켜서" → "RAG 고고").
// The build writes every page, quest, monster, map, item, route and skill build as short passages (scripts/build-ask-docs.mjs
// -> /assets/ask-docs.json). For a question: find the passages that share the most rare words with it, hand the best ones
// to the model with "answer only from these", then check the answer: every link must be one of the passages' links and
// every number of 3+ digits must appear in them, or the caller keeps its rule-based answer. Prices never come from here.
const SITE = 'https://gms-hub.com';
let docsCache = null, docsAt = 0;
let docsLoad = async () => {
  if (docsCache && Date.now() - docsAt < 1800000) return docsCache;
  const r = await fetch(`${SITE}/assets/ask-docs.json`, { cf: { cacheTtl: 600 } });
  if (!r.ok) throw new Error(`ask-docs ${r.status}`);
  docsCache = prepare((await r.json()).docs); docsAt = Date.now();
  return docsCache;
};
export const setDocsLoader = (fn) => { docsLoad = async () => prepare(await fn()); };

const squash = (s) => String(s || '').toLowerCase().replace(/[\s·:,./()\[\]'"!?~\-–]+/g, '');
function prepare(docs) {
  if (docs._ready) return docs;
  // t = the section heading (or the whole title of a card), pg = the page title: every passage of a long guide shares
  // the page title, so it may not decide which passage of that guide is read.
  const out = docs.map(([lang, url, title, text]) => { const i = title.indexOf(' · '); return { lang, url, title, text, t: squash(i > 0 ? title.slice(i + 3) : title), pg: squash(i > 0 ? title.slice(0, i) : ''), x: squash(text) }; });
  out._ready = true;
  return out;
}
// What the site says about one item by name: the passage whose own heading is exactly that name (an event card, a guide
// section). First two sentences and its page, for items a price alone does not explain.
export async function passageNamed(names, ko) {
  const docs = await docsLoad().catch(() => null), want = names.filter(Boolean).map(squash);
  const d = docs?.find((x) => x.lang === (ko ? 'ko' : 'en') && x.title.includes(' · ') && want.includes(squash(x.title.split(' · ').pop())));
  if (!d) return null;
  const head = d.title.split(' · ').pop(), body = d.text.startsWith(head) ? d.text.slice(head.length).trim() : d.text;
  const text = (body.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [body]).slice(0, 2).join('').trim();
  return text && text.length <= 220 ? { text, url: SITE + d.url } : null;
}
// Question words that say what kind of answer is wanted, not what it is about.
const FILLER = /어떻게|어디서|어디|뭐야|뭔가요|뭐예요|알려\s*줘|알려주세요|가르쳐\s*줘|하는\s*법|하는\s*방법|가는\s*법|가는\s*길|가는\s*방법|방법|있어\??|있나요|인가요|줘요?|주나요|나와요?|나오나요|해요?|하나요|\bhow\b|\bwhere\b|\bwhat\b|\bwhich\b|\bdoes\b|\bdo\b|\bis\b|\bare\b|\bthe\b|\bto\b|\ba\b|\ban\b|\bi\b|\bmy\b|\bme\b|\bfor\b|\bof\b|\bin\b|\bget\b|\bcan\b|\bshould\b/gi;
// Korean words become 2-letter pieces (특수 조사 안 떼도 "나무심기" 와 "나무 심기" 가 같은 조각), English words stay whole.
export function queryTokens(...parts) {
  const set = new Set();
  for (const s of parts.filter(Boolean)) {
    for (const w of String(s).replace(FILLER, ' ').toLowerCase().split(/[\s·:,./()\[\]'"!?~\-–]+/)) {
      if (!w) continue;
      if (/[가-힣]/.test(w)) {
        const k = w.replace(/(은|는|이|가|을|를|의|에|에서|로|으로|와|과|도|만|랑|이랑|요)$/, '');
        if (k.length === 1) set.add(k);
        for (let i = 0; i + 2 <= k.length; i++) set.add(k.slice(i, i + 2));
      } else if (w.length >= 2) set.add(w);
    }
    // "stage 1", "level 40": a word with the number after it, as the squashed text writes it (stage1).
    for (const m of String(s).toLowerCase().matchAll(/([a-z]{3,})\s+(\d{1,3})\b/g)) set.add(m[1] + m[2]);
  }
  return [...set];
}
// Pages ranked by how many rare question words their passages share (title words count 2.5 times). The asked language is
// searched first; the other language adds up to two more pages (the parser's Korean keywords often name the page an
// English question means, and the other way round), read in the asked language's copy when the site has one.
function rank(pool, tokens, idf, max) {
  const scored = [];
  for (const d of pool) {
    let s = 0, inTitle = 0;
    for (const t of tokens) { if (!idf[t]) continue; if (d.t.includes(t)) { s += idf[t] * 2.5; inTitle += idf[t]; } else if (d.x.includes(t)) s += idf[t]; if (d.pg.includes(t)) s += idf[t] * 0.8; }
    // Most of the question in the title (a quest, monster or map card for exactly that name) is the strongest sign.
    if (max && inTitle / max > 0.7) s *= 1.6;
    if (s > 0) scored.push([d, s / (1 + d.x.length / 4000)]);
  }
  scored.sort((a, b) => b[1] - a[1]);
  const pages = new Map();
  for (const [d, s] of scored) { const k = keyOf(d); (pages.get(k) || pages.set(k, []).get(k)).push([d, s]); }
  return pages;
}
const keyOf = (d) => d.url.replace(/^\/(ko|en)\//, '/');
function groupByKey(docs) {
  const m = new Map();
  for (const d of docs) { const k = d.lang + keyOf(d); (m.get(k) || m.set(k, []).get(k)).push(d); }
  return m;
}
export function retrieve(docs, tokens, lang, k = 8) {
  if (!tokens.length || !docs.length) return [];
  const idf = {};
  for (const t of tokens) { let df = 0; for (const d of docs) if (d.x.includes(t) || d.t.includes(t) || d.pg.includes(t)) df++; idf[t] = df ? Math.log(1 + docs.length / df) : 0; }
  const max = tokens.reduce((s, t) => s + idf[t], 0);
  const mine = rank(docs.filter((d) => d.lang === lang), tokens, idf, max), other = rank(docs.filter((d) => d.lang !== lang), tokens, idf, max);
  const out = [], seen = new Set();
  const add = (d, s) => { out.push({ ...d, score: s, rel: max ? s / max : 0 }); };
  // One passage per page first, then second passages: three class guides with two passages each pushed the page that
  // answers out of the eight (12/20: "전사 전직" on /en/ lost the second-job guide to the Bowman and Magician guides).
  const top = [...mine].slice(0, k - 2);
  for (const [key, list] of top) { seen.add(key); add(...list[0]); }
  for (const [, list] of top) { if (out.length >= k - 2) break; if (list[1] && list[1][1] >= list[0][1] * 0.6) add(...list[1]); }
  let extra = 0;
  for (const [key, list] of other) {
    if (extra >= 2 || out.length >= k) break;
    if (seen.has(key)) continue;
    seen.add(key); extra++;
    const copy = (docs._byKey ||= groupByKey(docs)).get(lang + key);
    // The other language's passage when the asked language has no copy of that page.
    add(copy ? copy[0] : list[0][0], list[0][1]);
  }
  return out.slice(0, k);
}

const PROMPT_KO = `너는 글로벌 메이플스토리 클래식 월드(글클메) 정보 사이트 GMS Hub의 도우미 "머쉬AI"야. 아래 [자료]만 보고 [질문]에 답해.
규칙:
- [자료]에 적힌 사실만 말해. 없는 내용은 지어내지 말고, 자료로 답할 수 없으면 "사이트 자료에는 아직 없어요."라고만 써.
- 이름·숫자는 자료에 적힌 그대로 옮겨. 메소 시세(얼마에 팔리는지)는 말하지 마.
- 첫 문장에서 바로 답해. "~줘?", "~돼?"처럼 예/아니요로 묻는 질문일 때만 "네" 또는 "아니요"로 시작해.
- 질문이나 자료가 영어여도 질문 뜻을 이해해서 답은 한국어로 써. 해요체, 쉬운 말로 2~6줄. 필요하면 "- "로 시작하는 짧은 목록을 써. 굵게는 이름 한두 개에만.
- "자료에 따르면", 자료 번호 같은 말은 쓰지 마.
- 마지막 줄은 "자세히: <URL>" 한 줄. URL은 답에 가장 도움이 된 자료의 URL을 그대로 1~2개.`;
const PROMPT_EN = `You are "Mushie AI", the helper of GMS Hub, an info site for MapleStory Classic World. Answer the [Question] from the [Sources] only.
Rules:
- Say only facts written in the sources. Never invent. If the sources cannot answer, write only "The site has nothing on that yet."
- Copy names and numbers exactly. Never state market prices.
- Answer in the first sentence. Only a yes/no question starts with "Yes" or "No".
- The question may be in Korean: understand it and answer it. Always answer in English, even when the question or a source is in Korean. Plain short English, 2-6 lines; short "- " lists when useful; bold only one or two names.
- Never mention "the sources" or source numbers.
- Last line: "Details: <URL>" with the 1-2 most useful source URLs exactly as given.`;

const NONE = /사이트 자료에는 아직 없어요|The site has nothing on that yet/;
// rule: the rule-based answer for the same question (a quest card, a monster card…), given to the model as the first
// source. Returns { text, sources } or null (nothing relevant, the model failed, or the answer did not pass the checks).
export async function ragAnswer({ q, p, ko, call, models, rule = null, debug = null }) {
  const docs = await docsLoad().catch(() => null);
  if (!docs) return null;
  // The answer follows the page's language (12/18), so a Korean question on an /en/ page also searches with the parser's
  // names in both languages and the class ("전사 전직" -> warrior), or the English passages share no word with it.
  const cross = ko !== /[가-힣]/.test(q);
  const tokens = queryTokens(q, p.topic, ko || cross ? p.topic_ko : '', !ko || cross ? p.topic_en : '', ko || cross ? p.item_ko : '', !ko || cross ? p.item_en : '', cross ? p.job : '', ...(p.keywords || []));
  // Cross-language: pieces the asked language's pages never contain ("보너", "스퀘" against English pages) only lower every
  // score (12/20: "커닝 보너스퀘" on /en/ found the KPQ guide at 0.23 and dropped it), so they leave the search.
  const want = ko ? 'ko' : 'en';
  const used = cross ? tokens.filter((t) => docs.some((d) => d.lang === want && (d.x.includes(t) || d.t.includes(t)))) : tokens;
  const hits = retrieve(docs, used.length ? used : tokens, want, 8).filter((h) => h.rel >= 0.35);
  if (!hits.length && !rule) return null;
  const sources = [...(rule ? [{ title: ko ? '정리된 답' : 'Summary', url: (rule.match(/<(https:\/\/gms-hub\.com[^>]+)>/) || [])[1] || '', text: rule.replace(/<(https?:[^>]+)>/g, '$1') }] : []),
    // Links point to the asked language's copy of the page (the site mirrors every path under /ko/ and /en/).
    ...hits.map((h) => ({ title: h.title, url: SITE + h.url.replace(/^\/(ko|en)\//, `/${ko ? 'ko' : 'en'}/`), text: h.text }))];
  const body = sources.map((s, i) => `[${i + 1}] ${s.title}${s.url ? ` (${s.url})` : ''}\n${s.text}`).join('\n\n');
  // A question in the other language carries the parser's name for its topic, so the model links it to the sources.
  const gloss = cross ? [ko ? p.topic_ko : p.topic_en, cross && !ko && p.job ? p.job : ''].filter(Boolean).join(', ') : '';
  const prompt = `${ko ? PROMPT_KO : PROMPT_EN}\n\n[${ko ? '질문' : 'Question'}]\n${q}${gloss ? ` (${gloss})` : ''}\n\n[${ko ? '자료' : 'Sources'}]\n${body}`;
  let text = '';
  for (const model of models) {
    const r = await call(model, { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 700 } }).catch(() => null);
    if (!r?.ok) continue;
    const d = await r.json().catch(() => null);
    text = (d?.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('').trim();
    if (text) break;
  }
  if (!text) { debug?.('no text'); return null; }
  if (NONE.test(text)) return rule ? null : { text: (text.match(NONE) || [''])[0] + (ko ? '\n시세, 아이템, 몬스터, 퀘스트, 사냥터, 스킬트리처럼 글클메 질문에 답해요.' : '\nI answer prices, items, monsters, quests, training spots and skill builds.'), sources, none: true };
  // Links: only the sources' own. Numbers of 3+ digits: each must be written in a source.
  const urls = new Set(sources.map((s) => s.url).filter(Boolean));
  text = text.replace(/<?(https?:\/\/[^\s<>)]+)>?/g, (m, u) => (urls.has(u.replace(/[.,]$/, '')) ? `<${u.replace(/[.,]$/, '')}>` : ''));
  const all = sources.map((s) => s.title + ' ' + s.text).join(' ').replace(/,/g, '');
  const nums = (text.replace(/<[^>]+>/g, '').match(/\d[\d,]{2,}/g) || []).map((n) => n.replace(/,/g, ''));
  if (nums.some((n) => !all.includes(n))) { debug?.('numbers', nums.filter((n) => !all.includes(n)), text); return null; }
  if (!/<https:\/\/gms-hub\.com/.test(text)) { const u = sources.find((s) => s.url)?.url; if (u) text += `\n${ko ? '자세히' : 'Details'}: <${u}>`; }
  // "네," only answers a yes/no question ("30 파이터 사냥터 알려줘" got "네, …" on 12/16).
  const yesNo = /(줌|돼|되나|나요|있어|있나|맞아|가능|떨궈|떨어뜨려|줘\s*\?|해\s*\?)\s*\??\s*$/.test(q.trim()) && !/(알려|찾아|보여|추천해|가르쳐|정리해)\s*줘/.test(q);
  if (!yesNo) text = text.replace(/^(네|아니요),\s*/, '').replace(/^(Yes|No),\s*/, '');
  return { text: text.replace(/\n{3,}/g, '\n\n'), sources };
}
