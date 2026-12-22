// Mushie AI reading list (RAG, owner 2026-12-16 "RAG 고고"): every page of the site cut into short passages plus one
// passage per quest, monster, map, item, training route and skill build, written to dist/assets/ask-docs.json.
// The worker (worker/src/ask-rag.js) finds the passages that match a question and has the model answer from them only.
// Prices are not here: they change by the minute and are computed from listings by worker/src/ask-price.js.
//   docs: [[lang, url, title, text], ...]   (url is site-relative, e.g. /ko/quests/#q10422)
import fs from 'node:fs';
import path from 'node:path';

const SKIP = new Set(['items', 'maps', 'monsters', 'sites', 'admin', 'lab', 'subscribe', 'privacy', 'terms', 'updates']);
// Quest lists repeat the per-quest passages below; the guides under /quests/<slug>/ stay.
const SKIP_PAGES = new Set(['quests/', 'quests/best-meso/', 'quests/best-exp/']);
const MAX = 900;
const clean = (s) => s
  .replace(/<li data-upd-page=[\s\S]*?<\/li>/g, row => row.includes('/updates/#ad-card"') ? ' ' : row)
  .replace(/<aside\b[^>]*\bdata-ad-placement\b[^>]*>[\s\S]*?<\/aside>/g, ' ')
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>|<nav[\s\S]*?<\/nav>/g, ' ');
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// One page: its <main>, cut at h2/h3 headings; long sections cut again at sentence ends.
function pageDocs(lang, url, html) {
  const title = text((html.match(/<title>([^<]*)/) || [])[1] || '').replace(/ \| GMS Hub$/, '');
  const main = clean((html.match(/<main[\s\S]*?<\/main>/) || [''])[0]);
  if (!main) return [];
  const out = [];
  const parts = main.split(/(?=<h[23][\s>])/);
  for (const part of parts) {
    const head = text((part.match(/^<h[23][^>]*>([\s\S]*?)<\/h[23]>/) || [])[1] || '');
    let body = text(part);
    if (body.length < 40) continue;
    const t = head && !title.includes(head) ? `${title} · ${head}` : title;
    while (body.length) {
      let cut = body.length <= MAX ? body.length : Math.max(body.lastIndexOf('. ', MAX), body.lastIndexOf('요. ', MAX) + 2, body.lastIndexOf('? ', MAX)) + 1;
      if (cut < MAX / 3) cut = MAX;
      out.push([lang, url, t, body.slice(0, cut).trim()]);
      body = body.slice(cut).trim();
    }
  }
  return out;
}

export function buildAskDocs(out) {
  const docs = [];
  for (const lang of ['ko', 'en']) {
    const rootDir = path.join(out, lang);
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (dir === rootDir && SKIP.has(e.name)) continue; walk(p); }
        else if (e.name === 'index.html') {
          const rel = path.relative(rootDir, dir).split(path.sep).join('/');
          if (SKIP_PAGES.has(rel + '/')) continue;
          docs.push(...pageDocs(lang, `/${lang}/${rel ? rel + '/' : ''}`, fs.readFileSync(p, 'utf8')));
        }
      }
    };
    if (fs.existsSync(rootDir)) walk(rootDir);
  }
  const kb = JSON.parse(fs.readFileSync(path.join(out, 'assets/ask-kb.json'), 'utf8'));
  const items = JSON.parse(fs.readFileSync(path.join(out, '..', 'data/items.json'), 'utf8')).items;
  const nf = (n) => Number(n).toLocaleString('en-US');
  for (const ko of [true, false]) {
    const lang = ko ? 'ko' : 'en', L = (pair) => (pair ? (ko ? pair[0] : pair[1]) : '');
    for (const q of kb.quests || []) {
      const many = (xs, unit) => xs.map((i) => `${L(i)} ${nf(i[2])}${ko ? unit : ''}`).join(', ');
      const name = ko ? q.ko || q.en : q.en;
      docs.push([lang, q.guide ? `/${lang}${q.guide}` : `/${lang}/quests/#q${q.id}`, `${ko ? '퀘스트' : 'Quest'}: ${name}${ko && q.ko ? ` (${q.en})` : ''}`,
        [ko ? `${name}는 ${L(q.area)}의 ${q.lv || 1}레벨 퀘스트예요.` : `${name} is a level ${q.lv || 1} quest in ${L(q.area)}.`,
          q.npc ? (ko ? `시작 NPC: ${L(q.npc)}.` : `Start NPC: ${L(q.npc)}.`) : '', q.end ? (ko ? `완료 NPC: ${L(q.end)}.` : `Turn in to: ${L(q.end)}.`) : '',
          q.bring.length ? (ko ? `모아 올 것: ${many(q.bring, '개')}.` : `Bring: ${many(q.bring, '')}.`) : '',
          q.hunt.length ? (ko ? `잡을 몬스터: ${many(q.hunt, '마리')}.` : `Hunt: ${many(q.hunt, '')}.`) : '',
          !q.bring.length && !q.hunt.length ? (ko ? 'NPC와 대화하거나 물건을 전달하면 끝나요.' : 'Done by talking or delivering.') : '',
          (ko ? '보상: ' : 'Reward: ') + [q.exp ? `EXP ${nf(q.exp)}` : '', q.meso ? `${ko ? '메소' : 'meso'} ${nf(q.meso)}` : '', many(q.gets.slice(0, 6), '개')].filter(Boolean).join(', ') + '.'].filter(Boolean).join(' ')]);
    }
    for (const m of kb.mobs || []) {
      const name = ko ? m.ko || m.en : m.en;
      docs.push([lang, `/${lang}/monsters/${m.id}/`, `${ko ? '몬스터' : 'Monster'}: ${name}${ko && m.en !== name ? ` (${m.en})` : ''}`,
        [ko ? `${name}${m.boss ? '(보스)' : ''}: 레벨 ${m.lv}, HP ${nf(m.hp)}, 경험치 ${nf(m.exp)}.` : `${name}${m.boss ? ' (boss)' : ''}: level ${m.lv}, HP ${nf(m.hp)}, EXP ${nf(m.exp)}.`,
          (m.aka || []).length ? (ko ? `다른 이름: ${m.aka.join(', ')}.` : `Also called: ${m.aka.join(', ')}.`) : '',
          m.locs.length ? (ko ? `나오는 곳: ${m.locs.map(L).join(', ')}.` : `Found in: ${m.locs.map(L).join(', ')}.`) : '',
          m.drops.length ? (ko ? `드랍: ${m.drops.map((d) => d[1]).join(', ')}.` : `Drops: ${m.drops.map((d) => d[2]).join(', ')}.`) : ''].filter(Boolean).join(' ')]);
    }
    for (const m of kb.maps || []) {
      const h = ko ? m.hint?.ko : m.hint?.en;
      docs.push([lang, `/${lang}/maps/${m.id}/`, `${ko ? '맵' : 'Map'}: ${ko ? m.ko : m.en}${ko ? ` (${m.en})` : ''}`,
        [ko ? `${m.ko}은 ${m.r[0]} 지역 맵이에요. 몬스터 레벨 ${m.lv[0]}~${m.lv[1]}.` : `${m.en} is a ${m.r[1]} map, monsters level ${m.lv[0]}–${m.lv[1]}.`,
          m.mobs.length ? (ko ? `몬스터: ${m.mobs.map(L).join(', ')}.` : `Monsters: ${m.mobs.map(L).join(', ')}.`) : '', h ? h[2] : ''].filter(Boolean).join(' ')]);
    }
    for (const r of kb.routes || []) {
      docs.push([lang, `/${lang}/tools/training/`, `${ko ? '사냥터' : 'Training'}: ${ko ? r.title.ko : r.title.en} (Lv ${r.min}~${r.max})`,
        [`Lv ${r.min}~${r.max}.`, ko ? r.summary.ko : r.summary.en, (ko ? '몬스터: ' : 'Monsters: ') + (ko ? r.mobs : r.mobsEn || r.mobs).join(', ') + '.'].join(' ')]);
    }
    for (const s of kb.skills || []) {
      docs.push([lang, `/${lang}/skills/#${s.anchor}`, `${ko ? '스킬트리' : 'Skill build'}: ${ko ? s.ko : s.en}`,
        s.builds.map((b) => `${ko ? b.ko : b.en}: ${b.steps.map(([k, e, lv]) => `${ko ? k : e} ${lv}`).join(' → ')}. ${(ko ? b.note.ko : b.note.en) || ''}`).join(' ')]);
    }
    // Items with an item page: level, stats, slots, NPC price and who drops them (never a price: that comes from listings).
    const byId = new Map(items.map((i) => [String(i.id), i]));
    const STAT = ko ? { STR: '힘', DEX: '덱스', INT: '인트', LUK: '럭', PAD: '공격력', MAD: '마력', PDD: '물방', MDD: '마방', ACC: '명중', EVA: '회피', MHP: 'HP', MMP: 'MP', Speed: '이속', Jump: '점프' } : {};
    for (const [id, d] of Object.entries(kb.items || {})) {
      const it = byId.get(id);
      if (!it) continue;
      const name = ko ? it.ko || it.en : it.en;
      const inc = d.inc ? Object.entries(d.inc).map(([k, v]) => `${STAT[k] || k} +${v}`).join(', ') : '';
      docs.push([lang, `/${lang}/items/${d.p}/`, `${ko ? '아이템' : 'Item'}: ${name}${ko && it.en !== name ? ` (${it.en})` : ''}`,
        [d.lv ? (ko ? `${d.lv}레벨부터 써요.` : `Level ${d.lv}.`) : '', inc ? (ko ? `기본 능력치: ${inc}.` : `Stats: ${inc}.`) : '', d.slots != null && inc ? (ko ? `업그레이드 ${d.slots}번.` : `${d.slots} upgrade slots.`) : '',
          d.sell ? (ko ? `NPC 판매가 ${nf(d.sell)} 메소.` : `NPC sell ${nf(d.sell)} meso.`) : '',
          d.by.length ? (ko ? `떨구는 몬스터: ${d.by.map(([, k, , lv]) => `${k}(Lv ${lv})`).join(', ')}.` : `Dropped by: ${d.by.map(([, , e, lv]) => `${e} (Lv ${lv})`).join(', ')}.`) : ''].filter(Boolean).join(' ') || name]);
    }
  }
  fs.writeFileSync(path.join(out, 'assets/ask-docs.json'), JSON.stringify({ built: new Date().toISOString().slice(0, 10), docs }));
  return docs.length;
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(`ask-docs: ${buildAskDocs(path.resolve('dist'))} passages`);
