// Hover cards: point at any item (a link to its page, a market row, a drop list entry, an icon) or any monster (a link to
// its page, its sprite) and a card shows what it is. Items: effect, stats, live price, where it comes from; monsters:
// level, HP, EXP, elements, accuracy, where it spawns and what it drops. Pointer devices only; the data file loads on the
// first hover and live prices are fetched per item.
const tx = globalThis.tx || ((s) => s);
const lang = document.documentElement.lang;
const ko = lang === 'ko';
const tr = (k, e) => (ko ? k : tx(e));
const body = document.body;

if (matchMedia('(hover: hover) and (pointer: fine)').matches && body.dataset.tips) {
  let data = null;
  let loading = null;
  const prices = new Map();
  const same = new Map(); // `${id}|${stat}|${value}` -> same-option market summary (null = none)
  const card = document.createElement('div');
  card.className = 'item-tip';
  card.setAttribute('role', 'tooltip');
  card.hidden = true;
  document.body.append(card);
  // Above modal dialogs (they sit in the browser's top layer): the card opens as a manual popover, re-opened each time
  // it appears so it lands above the newest dialog. Same as assets/top-layer.js, inlined because this file is a plain
  // script (tests/item-tip.test.mjs runs it without module imports).
  const raise = (el) => {
    if (typeof el.showPopover !== 'function') return;
    if (!el.hasAttribute('popover')) el.setAttribute('popover', 'manual');
    try { if (el.matches(':popover-open')) el.hidePopover(); el.showPopover(); } catch (e) {}
  };
  const lower = (el) => {
    if (typeof el.hidePopover !== 'function' || !el.hasAttribute('popover')) return;
    try { if (el.matches(':popover-open')) el.hidePopover(); } catch (e) {}
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const nf = new Intl.NumberFormat(lang === 'ko' ? 'ko' : 'en-US');
  const load = () => (loading ||= fetch(body.dataset.tips).then((r) => r.json()).then((d) => (data = d)).catch(() => null));

  const INC = {
    PAD: tr('공격력', 'Weapon attack'), MAD: tr('마력', 'Magic attack'), STR: tr('힘', 'STR'), DEX: tr('덱', 'DEX'), INT: tr('인', 'INT'), LUK: tr('럭', 'LUK'),
    MHP: 'HP', MMP: 'MP', PDD: tr('물리 방어력', 'Weapon defense'), MDD: tr('마법 방어력', 'Magic defense'),
    ACC: tr('명중률', 'Accuracy'), EVA: tr('회피율', 'Avoidability'), Speed: tr('이동속도', 'Speed'), Jump: tr('점프력', 'Jump'),
    CRT: tr('크리티컬 확률', 'Critical rate'), CRD: tr('크리티컬 데미지', 'Critical damage')
  };
  const JOBS = [[1, tr('전사', 'Warrior')], [2, tr('마법사', 'Magician')], [4, tr('궁수', 'Bowman')], [8, tr('도적', 'Thief')]];
  const CAT = { Equip: tr('장비', 'Equipment'), Use: tr('소비', 'Use'), Etc: tr('기타', 'Etc'), Setup: tr('설치', 'Setup') };

  // What does this element stand for? Monsters first (a link to a monster page, a monster sprite), then items (a data
  // attribute, a link to an item page or market entry, an item icon). The monster page's own wrapper is not a target.
  function targetOf(el) {
    const a = el.closest('a[href]');
    const href = a?.getAttribute('href') || '';
    const mob = href.match(/\/monsters\/(\d+)\/(?:[?#]|$)/) || (el.matches('img') ? (el.getAttribute('src') || '').match(/\/assets\/monsters\/(\d+)\.gif/) : null);
    if (mob) return { kind: 'mob', id: Number(mob[1]) };
    // A row carrying options wins over the item link inside it, so the card shows that listing's own stats.
    const tagged = el.closest('[data-opts]') || el.closest('[data-item-id], [data-item]');
    if (tagged) {
      // A shop listing with options (market.js): the card shows that piece's actual stats instead of the base ones.
      let opts = null;
      try { opts = tagged.dataset.opts ? JSON.parse(tagged.dataset.opts) : null; } catch (e) {}
      return { kind: 'item', id: Number(tagged.dataset.itemId || tagged.dataset.item), opts, source: tagged.dataset.optionSource, optKey: tagged.dataset.opts || '' };
    }
    const m = href.match(/\/items\/(\d{7})-/) || href.match(/[?&](?:item|scroll)=(\d{7})/);
    if (m) return { kind: 'item', id: Number(m[1]) };
    const holder = el.closest('a, li, tr, .item-card, .monster-drop');
    const icon = (el.matches('img') ? el : holder?.querySelector('img[src*="/item/"]'))?.getAttribute('src') || '';
    const i = icon.match(/\/item\/(\d{7})\/icon/);
    return i ? { kind: 'item', id: Number(i[1]) } : null;
  }
  const keyOf = (t) => (t ? `${t.kind}:${t.id}:${t.source || ''}:${t.optKey || ''}` : null);
  const sprite = (id, size) => `<img class="tip-sprite" src="${body.dataset.sprites}${id}.gif" width="${size}" height="${size}" alt="" loading="lazy">`;
  const mobName = (id) => { const m = data.mobs[id]; return m ? (ko ? m[0] : m[1]) : ''; };
  const itemName = (id) => { const t = data.items[id]; return t ? (ko && t[0] ? t[0] : t[1]) : ''; };

  // The one stat that prices a captured piece: attack (magic for wands/staves), else the stat furthest above base.
  // Same rule as priceStat() in mega-option-text.js (this file is a classic script and cannot import it).
  function priceStatOf(opts, sub) {
    const st = opts?.stats;
    if (!st || opts.scroll) return null;
    const has = (k) => Number.isInteger(st[k]);
    const order = sub === 'Wand' || sub === 'Staff' ? ['MAD', 'PAD'] : ['PAD', 'MAD'];
    const k = order.find(has) || ['STR', 'DEX', 'INT', 'LUK'].filter(has).sort((a, b) => st[b] - st[a])[0] || Object.keys(st).find(has);
    return k ? { stat: k, value: st[k] } : null;
  }
  function sameStat(id, opts) {
    const t = data?.items?.[id];
    if (!t || t[2] !== 'Equip' || t[14]) return null;
    const q = priceStatOf(opts, t[3]);
    return q ? { ...q, key: `${id}|${q.stat}|${q.value}` } : null;
  }
  function sameBlock(id, opts) {
    const q = sameStat(id, opts);
    if (!q) return '';
    const s = same.get(q.key), label = `${INC[q.stat] || q.stat} ${q.value > 0 ? '+' : ''}${q.value}`;
    const head = `<h4>${tr(`같은 옵션 시세 · ${label}`, `Same option · ${label}`)}</h4>`;
    if (s === undefined) return `<section class="tip-market">${head}<div class="skel-wrap" aria-busy="true"><span class="skel" style="width:80%;height:12px" aria-hidden="true"></span><span class="skel" style="width:55%;height:12px" aria-hidden="true"></span></div></section>`;
    if (!s || !(s.open || s.prices.length)) return `<section class="tip-market">${head}<p class="tip-muted">${tr('최근 30일 같은 옵션 매물이 없어요', 'No listing with this option in 30 days')}</p></section>`;
    const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
    const main = s.open ? s.median : s.recent;
    return `<section class="tip-market">${head}
<p class="tip-price"><b>${nf.format(main)}</b> <small>${tr('메소', 'mesos')} · ${s.open ? tr('지금 판매 중 중앙값', 'asking now') : tr('최근 30일 매물 중앙값', '30-day listings')}</small></p>
<dl>${row(tr('판매 중', 'On sale'), s.open ? `${s.open}${tr('건', '')}` : '')}${row(tr('최저', 'Lowest'), s.low ? nf.format(s.low) : '')}${row(tr('팔린 가격', 'Sold'), s.soldMedian ? nf.format(s.soldMedian) : '')}${row(tr('30일 기록', '30-day records'), `${s.prices.length}${tr('건', '')}`)}</dl></section>`;
  }
  function priceBlock(id) {
    const p = prices.get(id);
    if (p === undefined) return `<section class="tip-market"><h4>${tr('자유시장', 'Free Market')}</h4><div class="skel-wrap" aria-busy="true"><span class="skel" style="width:70%;height:12px" aria-hidden="true"></span><span class="skel" style="width:45%;height:12px" aria-hidden="true"></span></div></section>`;
    if (!p?.median) return `<section class="tip-market"><h4>${tr('자유시장', 'Free Market')}</h4><p class="tip-muted">${tr('최근 14일 시세 기록이 없어요', 'No price seen in the last 14 days')}</p></section>`;
    const change = (v) => (v == null ? '' : `${v > 0 ? '+' : ''}${v}%`);
    // Items nobody has scanned yet carry only the reference price, its changes and the sales count.
    if (p.basis === 'mega') {
      return `<section class="tip-market"><h4>${tr('자유시장', 'Free Market')}</h4>
<p class="tip-price"><b>${nf.format(p.median)}</b> <small>${tr('메소', 'mesos')} · ${tr('고확 호가', 'megaphone ask')}</small></p>
<p class="tip-muted">${tr(`최근 7일 고확 ${p.mega.n}건, ${nf.format(p.mega.p25)}~${nf.format(p.mega.p75)}`, `${p.mega.n} megaphones in 7 days, ${nf.format(p.mega.p25)}–${nf.format(p.mega.p75)}`)}</p></section>`;
    }
    if (p.basis === 'typical') {
      const t = p.typical || {};
      const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
      return `<section class="tip-market"><h4>${tr('자유시장', 'Free Market')}</h4>
<p class="tip-price"><b>${nf.format(p.median)}</b> <small>${tr('메소', 'mesos')} · ${tr('대표 시세', 'typical price')}</small></p>
<dl>${row(tr('24시간', '24h'), change(t.day))}${row(tr('7일', '7d'), change(t.week))}${row(tr('판매', 'Sales'), t.sales != null ? nf.format(t.sales) : '')}</dl></section>`;
    }
    const span = p.high > p.low ? Math.min(100, Math.max(0, ((p.median - p.low) / (p.high - p.low)) * 100)) : 50;
    const basis = { sold: tr('판매 완료 중앙값', 'sold median'), selling: tr('판매 중 중앙값', 'asking median'), buying: tr('구매 희망 중앙값', 'buying median') }[p.basis];
    const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
    return `<section class="tip-market"><h4>${tr('자유시장', 'Free Market')}</h4>
<p class="tip-price"><b>${nf.format(p.median)}</b> <small>${tr('메소', 'mesos')} · ${basis}</small></p>
${p.high > p.low ? `<div class="tip-range" aria-hidden="true"><i style="left:${span.toFixed(1)}%"></i></div><p class="tip-range-ends"><span>${nf.format(p.low)}</span><span>${nf.format(p.high)}</span></p>` : ''}
<dl>${row(tr('기록', 'Records'), `${nf.format(p.n)}${tr('건', '')}`)}${row(tr('판매 완료', 'Sold'), p.sold?.median ? nf.format(p.sold.median) : '')}${row(tr('판매 중', 'Asking'), p.selling?.median ? nf.format(p.selling.median) : '')}${row(tr('구매 희망', 'Buying'), p.buying?.median ? nf.format(p.buying.median) : '')}</dl></section>`;
  }

  // This listing's own stats (opts from the shop reader). Players judge a drop on its main stat only (weapon attack;
  // magic attack for wands and staves; weapon defense for armor, else magic defense): same as base is 정옵, above "N상",
  // below "N하". Only unscrolled gear gets that, since scrolls add to the same number.
  const OPT_ORDER = ['PAD', 'MAD', 'STR', 'DEX', 'INT', 'LUK', 'ACC', 'EVA', 'MHP', 'MMP', 'PDD', 'MDD', 'Speed', 'Jump', 'CRT', 'CRD'];
  const mainStat = (sub, base) => (base.PAD != null && sub !== 'Wand' && sub !== 'Staff' ? 'PAD' : base.MAD != null ? 'MAD' : base.PDD != null ? 'PDD' : base.MDD != null ? 'MDD' : null);
  function optionLines(o, base, baseSlots, sub) {
    const known = Object.keys(base).length > 0;
    const used = o.used ?? (known && baseSlots && o.slots != null && baseSlots >= o.slots ? baseSlots - o.slots : null);
    const total = known && baseSlots ? baseSlots : o.slots != null && used != null ? o.slots + used : null;
    const key = known && !(used > 0) && !(o.ups > 0) ? mainStat(sub, base) : null;
    const d = key && o.stats?.[key] != null ? o.stats[key] - base[key] : null;
    const grade = d == null ? '' : d > 0 ? tr(`▲ ${d}상`, `▲ +${d} roll`) : d < 0 ? tr(`▼ ${-d}하`, `▼ ${d} roll`) : tr('정옵', 'Base roll');
    const rows = OPT_ORDER.filter((k) => o.stats?.[k] != null).map((k) => {
      const v = o.stats[k];
      const note = k === key && grade ? `<small class="${d > 0 ? 'tip-up' : d < 0 ? 'tip-down' : 'tip-muted'}">${grade}</small>` : '';
      // As in the game: total, then (base +extra) with the extra over the item's base value in orange.
      const b = known ? base[k] ?? 0 : null, x = b == null ? 0 : v - b;
      const split = x ? ` <span class="tip-split">(${b} <em class="${x > 0 ? 'tip-plus' : 'tip-down'}">${x > 0 ? '+' : ''}${x}</em>)</span>` : '';
      return `<li class="tip-opt"><span>${INC[k] || k} <b${x > 0 ? ' class="tip-plus"' : ''}>${v > 0 ? '+' : ''}${v}</b>${split}</span>${note}</li>`;
    }).join('');
    const out = [`<ul class="tip-stats tip-opts">${rows}</ul>`];
    if (o.slots != null) out.push(`<p>${tr('업그레이드 가능 횟수', 'Upgrade slots')} <b>${o.slots}</b>${total != null ? ` / ${total}` : ''}</p>`);
    if (used > 0) out.push(`<p class="tip-muted">${tr(`주문서 ${used}번: 성공 ${o.ups ?? '?'} · 실패 ${o.ups != null ? used - o.ups : '?'}`, `${used} scrolls: ${o.ups ?? '?'} passed · ${o.ups != null ? used - o.ups : '?'} failed`)}</p>`);
    return out.join('');
  }

  function renderItem(id, opts, source) {
    const t = data?.items?.[id];
    if (!t) return false;
    const [nameKo, nameEn, cat, sub, lv, job, req, inc, slots, sell, scroll, drops, dropN, questN, cash] = t;
    // "+N" before the name: scrolls that passed, as players write it.
    const name = ko && nameKo ? nameKo : nameEn;
    const ups = opts?.ups > 0 ? `<span class="tip-plus">+${opts.ups}</span> ` : '';
    const lines = [];
    if (scroll) {
      const [gain, success, boom] = scroll;
      const stat = nameEn.replace(/ Scroll:.*$/, '').replace(/^(Gloves|Earring|Hat|Topwear|Bottomwear|Overall Armor|Shoes|Shield|Cape|One-Handed Sword|One-Handed Axe|One-Handed Blunt Weapon|Two-handed Sword|Two-handed Axe|Two-handed Blunt Weapon|Dagger|Wand|Staff|Spear|Polearm|Bow|Crossbow|Claw) /, '');
      lines.push(`<p class="tip-effect"><b>${esc(stat)} +${gain}</b> <span class="tip-good">${tr('성공률', 'success')} ${success}%</span>${boom ? ` <span class="tip-bad">${tr('실패 시 파괴', 'boom on fail')} ${boom}%</span>` : ''}</p>`);
    }
    if (cat === 'Equip') {
      const jobs = JOBS.filter(([b]) => job & b).map(([, n]) => n).join(', ') || tr('모든 직업', 'All classes');
      // Stat requirements in the page language (the job bit is already in the line above).
      const REQ = { str: tr('힘', 'STR'), dex: tr('덱', 'DEX'), int: tr('인', 'INT'), luk: tr('럭', 'LUK') };
      const reqs = Object.entries(req || {}).filter(([k]) => REQ[k]).map(([k, v]) => `${REQ[k]} ${v}`).join(' · ');
      lines.push(`<p class="tip-req">${lv ? `Lv. ${lv} · ` : ''}${esc(jobs)}${reqs ? `<br><span class="tip-muted">${reqs}</span>` : ''}</p>`);
      // Cash items are never option-checked, so they never show "not captured" either.
      if (source === 'megaphone' && (opts || !cash)) lines.push(`<p class="tip-muted">${opts ? tr('이 고확에서 확인한 옵션', 'Options captured from this megaphone') : tr('옵션 미확인 · 이 고확의 실제 능력치를 수집하지 못했어요.', 'Options not captured · Actual stats are unavailable for this megaphone.')}</p>`);
      if (source === 'set' && opts) lines.push(`<p class="tip-muted">${tr('내 장비 세트에서 설정한 옵션', 'Options set in My gear set')}</p>`);
      if (opts) lines.push(optionLines(opts, inc || {}, slots, sub));
      else if (source !== 'megaphone') {
        const stats = Object.entries(inc || {}).map(([k, v]) => `<li>${INC[k] || k} <b>+${v}</b></li>`).join('');
        if (stats) lines.push(`<ul class="tip-stats">${stats}</ul>`);
        if (slots) lines.push(`<p class="tip-muted">${tr('업그레이드 가능 횟수', 'Upgrade slots')} ${slots}</p>`);
      }
    }
    const from = [];
    let dropList = '';
    if (drops?.length) {
      // The data keeps up to 16 droppers for the market's item panel; the card shows the first four.
      const shown = drops.slice(0, 4);
      dropList = `<ul class="tip-mobs">${shown.filter((m) => data.mobs[m]).map((m) => `<li>${sprite(m, 36)}<span>${esc(mobName(m))}</span><small>Lv. ${data.mobs[m][2]}</small></li>`).join('')}</ul>${dropN > shown.length ? `<p class="tip-muted">${tr(`외 ${dropN - shown.length}마리`, `+${dropN - shown.length} more`)}</p>` : ''}`;
    }
    if (questN) from.push(`${tr('퀘스트 보상', 'Quest reward')} ${questN}${tr('개', '')}`);
    card.innerHTML = `<header><img src="https://maplestory.io/api/MCW/1.2/item/${id}/icon" width="32" height="32" alt=""><div><strong>${ups}${esc(name)}</strong><small>${esc(ko ? CAT[cat] || cat : sub || CAT[cat] || cat)}</small></div></header>
${lines.join('')}
${sameBlock(id, opts)}${priceBlock(id)}
${dropList ? `<section><h4>${tr('드랍하는 몬스터', 'Dropped by')}</h4>${dropList}</section>` : ''}
${sell || from.length ? `<section class="tip-npc">${sell ? `<p>${tr('상점에 팔 때', 'Sells to NPC for')} <b>${nf.format(sell)}</b> ${tr('메소', 'mesos')}</p>` : ''}${from.map((f) => `<p>${f}</p>`).join('')}</section>` : ''}
<footer>${source === 'megaphone' ? tr('시세: 전체 옵션 기준 · 드랍: 플레이어 제보', 'Prices: all options · drops: player reports') : tr('시세: GMS Hub 수집 · 능력치: 게임 데이터 · 드랍: 플레이어 제보', 'Prices: GMS Hub scans · stats: game data · drops: player reports')}</footer>`;
    return true;
  }

  const EL = { F: tr('불', 'Fire'), I: tr('얼음', 'Ice'), L: tr('번개', 'Lightning'), S: tr('독', 'Poison'), H: tr('성', 'Holy'), D: tr('어둠', 'Dark'), P: tr('물리', 'Physical') };
  function renderMob(id) {
    const m = data?.mobs?.[id];
    if (!m) return false;
    const [nameKo, nameEn, lv, hp, exp, el, eva, boss, acc, maps, mapN, drops, dropN, status] = m;
    const els = [...String(el).matchAll(/([A-Z])(\d)/g)].filter(([, e, c]) => EL[e] && '123'.includes(c));
    const elTag = (c, cls, label) => {
      const names = els.filter(([, , x]) => x === c).map(([, e]) => EL[e]);
      return names.length ? `<span class="${cls}">${label} ${names.join(', ')}</span>` : '';
    };
    const elLine = [elTag('3', 'tip-good', tr('약점', 'Weak to')), elTag('2', 'tip-bad', tr('저항', 'Resists')), elTag('1', 'tip-bad', tr('면역', 'Immune to'))].filter(Boolean).join(' · ');
    const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    const where = maps.length ? maps.map(([k, e]) => esc(ko ? k : e)).join(', ') + (mapN > maps.length ? ` ${tr(`외 ${mapN - maps.length}곳`, `+${mapN - maps.length} more`)}` : '')
      : status === 'upcoming' ? tr('11/18 개방 지역', 'Area opens Nov 18') : tr('출현 맵 없음', 'No open map');
    const dropList = drops.filter((d) => data.items[d]).map((d) => `<li><img src="https://maplestory.io/api/MCW/1.2/item/${d}/icon" width="24" height="24" alt="" loading="lazy"><span>${esc(itemName(d))}</span></li>`).join('');
    card.innerHTML = `<header class="tip-mob-head">${sprite(id, 56)}<div><strong>${esc(ko ? nameKo : nameEn)}</strong><small>Lv. ${lv}${boss ? ` · ${tr('보스', 'Boss')}` : ''}${ko && nameEn !== nameKo ? ` · ${esc(nameEn)}` : ''}</small></div></header>
<dl class="tip-mob-stats">${row('HP', nf.format(hp))}${row('EXP', nf.format(exp))}${row(tr('회피', 'Avoid'), nf.format(eva))}${row(tr('필요 명중', 'Accuracy'), acc ? nf.format(acc) : '—')}</dl>
${elLine ? `<p>${elLine}</p>` : ''}
<section><h4>${tr('출현 맵', 'Spawns at')}</h4><p>${where}</p></section>
${dropList ? `<section><h4>${tr('주요 드랍', 'Notable drops')}</h4><ul class="tip-drops">${dropList}</ul>${dropN > drops.length ? `<p class="tip-muted">${tr(`외 ${dropN - drops.length}종`, `+${dropN - drops.length} more`)}</p>` : ''}</section>` : ''}
<footer>${tr('필요 명중은 같은 레벨 기준 · 드랍: 플레이어 제보', 'Accuracy at its own level · drops: player reports')}</footer>`;
    return true;
  }
  const render = (t) => (t.kind === 'mob' ? renderMob(t.id) : renderItem(t.id, t.opts, t.source));

  let current = null;
  let timer = 0;
  let lastX = 0;
  let lastY = 0;
  function place() {
    const pad = 14;
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    let x = lastX + pad;
    let y = lastY + pad;
    if (x + w > innerWidth - 8) x = Math.max(8, lastX - w - pad);
    if (y + h > innerHeight - 8) y = Math.max(8, innerHeight - h - 8);
    card.style.transform = `translate(${x}px, ${y}px)`;
  }
  async function show(t) {
    const key = keyOf(t);
    await load();
    if (current !== key || !render(t)) return;
    if (card.hidden) { card.hidden = false; raise(card); }
    place();
    if (t.opts) window.track?.('market_option_tip', { item_id: t.id });
    if (t.kind === 'item' && !prices.has(t.id) && body.dataset.priceApi) {
      try {
        const r = await fetch(`${body.dataset.priceApi}/prices?ids=${t.id}`);
        prices.set(t.id, r.ok ? (await r.json())[t.id] || null : null);
      } catch (e) {
        prices.set(t.id, null);
      }
      if (current === key && render(t)) place();
    }
    const q = t.kind === 'item' && body.dataset.priceApi ? sameStat(t.id, t.opts) : null;
    if (q && !same.has(q.key)) {
      try {
        const r = await fetch(`${body.dataset.priceApi}/market/history?id=${t.id}&stat=${q.stat}&val=${q.value}`);
        const d = r.ok ? await r.json() : null, sm = d?.summary, ps = (d?.rows || []).map((x) => x.price).filter(Number.isFinite).sort((a, b) => a - b);
        same.set(q.key, d ? { open: sm?.open || 0, median: sm?.median, low: sm?.low, soldMedian: sm?.soldMedian, prices: ps, recent: ps.length ? ps[ps.length >> 1] : null } : null);
      } catch (e) {
        same.set(q.key, null);
      }
      if (current === key && render(t)) place();
    }
  }
  function hide() {
    current = null;
    clearTimeout(timer);
    card.hidden = true;
    lower(card);
  }
  document.addEventListener('pointerover', (e) => {
    if (e.target.closest('.item-tip, nav, header.site-header, select, input, button')) return;
    // Rows that hold editors (the home gear set): only the item link itself opens a card, not the whole row.
    if (e.target.closest('[data-tip-off]') && !e.target.closest('a[href]')) return;
    const t = targetOf(e.target);
    if (!t || !t.id) return;
    const key = keyOf(t);
    if (key === current) return;
    current = key;
    clearTimeout(timer);
    timer = setTimeout(() => show(t), 140);
  });
  document.addEventListener('pointerout', (e) => {
    if (!current) return;
    const to = e.relatedTarget;
    if (to && keyOf(targetOf(to)) === current) return;
    hide();
  });
  document.addEventListener('pointermove', (e) => {
    lastX = e.clientX;
    lastY = e.clientY;
    if (!card.hidden) place();
  }, { passive: true });
  addEventListener('scroll', hide, { passive: true });
}
