import { itemAttrs } from "./item-attrs.js";
import './collection-status.js';
import { listingPriceBand, priceBadge, refreshListingPriceBadges } from './listing-price.js';
import { bindListingClicks } from './listing-clicks.js';
import { marketSharePath } from './market-share.js';
import { parseOptionFilter, encodeOptionFilter, matchesOptionFilter } from './option-filter.js';
import { optionParts } from './mega-option-text.js';
import { isEquip, priceRows, scrollState } from './price-basis.js';
import { wantFields, readWant, mountHints } from './alert-want-ui.js';
import { wantText } from './alert-want.js';
import { DAY, parseUtc, newMark } from "./market-data.js";
import { KERNING, placeLabel } from "./place.js";
import { makeMarketIndex, catalogRows, matchingIds, refPrice, npcBetter } from "./market-catalog.js";
import { mountMarketCharts } from "./market-charts.js";
import { optBadge, mainStat, loadTips as loadOptTips } from "./opt-grade.js";
import { intentOf, priceOf as megaPrice } from "./mega-text.js";
import { WISHLIST_KEY, RECENT_KEY, SEEN_KEY, WISHLIST_MAX, readList, addRecent, removeRecent, toggleWishlist, snapshot, visitDelta, pruneSeen } from "./market-memory.js";
// Opened from a Discord alert DM (listings are newest first for everyone now, so the alerted one is on top).
let fromAlert = new URLSearchParams(location.search).get("utm_medium") === "alert";
const D = JSON.parse(document.getElementById("mk-data").textContent),
  T = D.t,
  ko = D.lang === "ko";
// On an item page (/items/<id>/) the same detail panel opens for that one item, full width, with no list around it.
const FIXED = Number(D.fixed) || 0;
// On an item page the list, filters and totals sit in an inert <template id="mb-offstage"> (never shown there); the
// code still drives them, so lookups fall back to it.
const OFFSTAGE = document.getElementById("mb-offstage")?.content;
const $ = (id) => document.getElementById(id) || OFFSTAGE?.getElementById(id) || null,
  tr = (a, b) => (ko ? a : tx(b)),
  nf = new Intl.NumberFormat(D.lang);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (n) => (n == null ? "—" : nf.format(n)),
  icon = (id, size = 28) =>
    `<img src="https://maplestory.io/api/MCW/1.2/item/${id}/icon" alt="" width="${size}" height="${size}" loading="lazy">`;
// Korean pages show absolute times in Korea Standard Time whatever the device clock says; other languages use the viewer's zone.
const TZ = ko ? { timeZone: "Asia/Seoul" } : {};
const date = (s) => new Date(parseUtc(s)).toLocaleString(D.lang, TZ) + (ko ? " KST" : "");
const clock = (ms) => new Date(ms).toLocaleTimeString(D.lang, TZ) + (ko ? " KST" : "");
const ago = (s) => {
  if (!s) return "—";
  const m = Math.max(0, Math.floor((Date.now() - parseUtc(s)) / 60000));
  return m < 1
    ? tr("방금", "now")
    : m < 60
      ? tr(`${m}분 전`, `${m}m ago`)
      : m < 1440
        ? tr(`${Math.floor(m / 60)}시간 전`, `${Math.floor(m / 60)}h ago`)
        : tr(`${Math.floor(m / 1440)}일 전`, `${Math.floor(m / 1440)}d ago`);
};
const when = (s) =>
  s
    ? `<time datetime="${esc(s.replace(" ", "T") + "Z")}" title="${esc(date(s))}">${ago(s)}</time>`
    : "—";
let items = [],
  byId = new Map(),
  catalog = null,
  view = "items",
  category = "all",
  page = 1,
  selected = null,
  chart = null,
  detailState = {
    state: "open",
    sort: "price",
    channel: "",
    room: "",
    seller: "",
    page: 1,
    opt: null,
    scroll: "",
    gte: "",
  },
  detailTab = "listings",
  priceBand = null;
let listSeq = 0,
  detailSeq = 0,
  shopSeq = 0,
  listAbort,
  detailAbort,
  refreshing = false,
  debounce,
  shopContext;
// Browser memory: wishlist, recently opened items and the price snapshot from the last visit. Storage may be missing
// or full (private mode, quota); every write reports whether it stuck so the UI can say so instead of pretending.
const stored = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const persist = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
let favorites = new Set(readList(stored(WISHLIST_KEY)));
let recent = readList(stored(RECENT_KEY));
let seen = {};
try {
  const v = JSON.parse(stored(SEEN_KEY) || "{}");
  if (v && typeof v === "object" && !Array.isArray(v)) seen = v;
} catch {}
// The item whose first detail load should be reported, and where the visitor found it (search, wishlist, recent, link…).
let pendingOpen = null;
let noResultTimer, lastNoResult = "";
const categories = {
  scroll: tr("주문서", "Scrolls"),
  weapon: tr("무기", "Weapons"),
  equip: tr("장비", "Equips"),
  stars: tr("표창", "Stars"),
  cash: tr("캐시", "Cash"),
  other: tr("소비·기타", "Use & other"),
  npc: tr("NPC 판매 이득", "Better sold to NPC"),
};
// API answers are kept for a minute and shared, so an item opened again (or prefetched on hover) shows at once. The
// API answers from the US, so every saved round trip is half a second or more.
const apiCache = new Map();
// Shop listings reach free visitors five minutes after they are first seen; a Plus member's request carries the login
// so the worker sends them at once. Membership is asked once per page and again after a login change.
let plusLive = null;
function livePlus() {
  if (plusLive) return plusLive;
  const t = acctToken();
  plusLive = !t ? Promise.resolve(false) : fetch(`${D.api}/billing/status`, { headers: { Authorization: `Bearer ${t}` } }).then((r) => (r.ok ? r.json() : null)).then((d) => d?.access?.active === true).catch(() => false);
  return plusLive;
}
addEventListener("gms-account-change", () => { plusLive = null; apiCache.clear(); });
// "Plus로 아낄 수 있어요" (owner 2026-12-08): each item's best current deal from the public /plus/summary (discount and
// mesos saved only; savings under 10,000 mesos are left out). Free visitors see it on the item and as a chip in the price list; members see nothing extra.
let plusTop = null, plusTopMap = null;
function plusSummary() {
  return plusTop || (plusTop = fetch(`${D.api}/plus/summary`).then((r) => (r.ok ? r.json() : null))
    .then((d) => (plusTopMap = new Map((d?.top || []).filter((x) => x[2] >= 10000).map(([i, discount, saving]) => [i, { discount, saving }]))))
    .catch(() => (plusTopMap = new Map())));
}
async function fillPlusSave(id) {
  const el = $("mb-plus-save");
  if (!el) return;
  const [live, top] = await Promise.all([livePlus(), plusSummary()]);
  if (live || selected !== id || !$("mb-plus-save")) return;
  const d = top.get(id), href = `/${D.lang === "ko" ? "ko" : "en"}/plus/?from=market`;
  el.innerHTML = d
    ? `<span class="mb-ps-ico" aria-hidden="true">💰</span><div><b>${tr(`지금 이 아이템, 시세보다 ${d.discount}% 싼 매물이 있어요`, `This item has a listing ${d.discount}% under the going price right now`)}</b><span>${tr(`사면 ${money(d.saving)} 메소를 아껴요`, `Buying it saves ${money(d.saving)} mesos`)}${id < 2000000 ? tr(" · 같은 옵션 기준", " · same options") : ""} · ${tr("Plus는 그 상점 위치를 바로 보여 줘요", "Plus shows you the shop")}</span></div><a href="${href}" data-plus-click="click" data-plus-source="market">${tr("Plus로 보기", "See with Plus")} →</a>`
    : `<span class="mb-ps-ico" aria-hidden="true">⚡</span><div><b>${tr("새 매물은 Plus에 5분 먼저 보여요", "Plus shows new listings 5 minutes sooner")}</b><span>${tr("싸게 올라온 매물을 남보다 먼저 잡으세요 · 월 2,900원", "Catch the cheap ones first · ₩2,900/month")}</span></div><a href="${href}" data-plus-click="click" data-plus-source="market">${tr("Plus 보기", "See Plus")} →</a>`;
  el.classList.toggle("is-deal", !!d);
  el.hidden = false;
}

function delayNote(data) {
  if (!data?.delayMin) return null;
  const el = document.createElement("span");
  el.className = "mb-delay";
  el.innerHTML = `${tr(`새 매물은 ${data.delayMin}분 뒤에 보여요.`, `New listings show after ${data.delayMin} min.`)} <a href="/${D.lang === "ko" ? "ko" : "en"}/plus/?from=market" data-plus-click="link" data-plus-source="market">${tr("Plus는 바로 보여요", "Plus sees them at once")}</a>`;
  return el;
}
function get(path, signal) {
  const hit = apiCache.get(path);
  if (hit && Date.now() - hit.t < 60000) return hit.p;
  const p = (path.startsWith("/market/listings") || path.startsWith("/market/history") ? livePlus() : Promise.resolve(false)).then((on) => fetch(D.api + path, on ? { signal, headers: { Authorization: `Bearer ${acctToken()}` }, cache: "no-store" } : { signal })).then((r) => {
    if (!r.ok) throw Error("HTTP " + r.status);
    return r.json();
  });
  apiCache.set(path, { t: Date.now(), p });
  p.catch(() => apiCache.delete(path));
  if (apiCache.size > 200) apiCache.delete(apiCache.keys().next().value);
  return p;
}
// Pointing at an item row starts loading what its panel needs (price history and the cheapest listings), so the click
// opens a panel that is usually already filled.
function prefetchItem(id) {
  if (!Number.isInteger(id) || id === selected) return;
  get(`/market/history?id=${id}`).catch(() => null);
  get("/market/listings?" + new URLSearchParams({ item: id, state: "open", sort: "recent", channel: "", room: "", seller: "", page: 1, limit: 30, days: 7 })).catch(() => null);
}
let hoverTimer = null;
document.addEventListener("pointerover", (e) => {
  const a = e.target.closest?.(".mb-catalog a[href*='item='], .mb-sum[data-item], .mb-results a[href*='item=']");
  if (!a) return;
  clearTimeout(hoverTimer);
  const id = Number(a.dataset.item || new URL(a.href, location.href).searchParams.get("item"));
  hoverTimer = setTimeout(() => prefetchItem(id), 120);
});
// Names of the wishlist and recent items, kept in this browser so their chips can be drawn at once on the next visit,
// before the item index loads (drawing them later pushed the whole list down: layout shift).
const NAMES_KEY = `mk-mine-names-${D.lang}`;
let mineNames = {};
try {
  const v = JSON.parse(stored(NAMES_KEY) || "{}");
  if (v && typeof v === "object" && !Array.isArray(v)) mineNames = v;
} catch {}
function itemName(id) {
  return byId.get(id)?.name || mineNames[id] || `#${id}`;
}
function itemLink(id) {
  return `<a class="mb-item-link" href="?item=${id}" data-item="${id}">${icon(id)}<span>${esc(itemName(id))}</span></a>`;
}
function starButton(id, extra = "") {
  const detail = extra === "mb-star-detail";
  return `<button class="mb-star ${extra}" type="button" data-favorite="${id}"${detail ? ` data-discover="wishlist_cta" data-discover-place="item-detail" data-discover-id="${id}"` : ""} aria-pressed="${favorites.has(id)}" aria-label="${esc(itemName(id))} ${tr("관심 아이템", "wishlist")}" title="${favorites.has(id) ? tr("관심 아이템에서 빼기", "Remove from wishlist") : tr("관심 아이템에 넣기", "Add to wishlist")}">${favoriteLabel(id, detail)}</button>`;
}
function favoriteLabel(id, detail) {
  return `${favorites.has(id) ? "★" : "☆"}${detail ? ` ${favorites.has(id) ? tr("관심 저장됨", "Saved") : tr("관심 저장", "Save item")}` : ""}`;
}
// Wishlist shortcut and recently opened items, shown under the search box so a returning visitor is one tap from the
// item they were watching. Both lists live only in this browser.
function renderMine() {
  const box = $("mb-mine");
  // Until the item index arrives, only items whose names this browser remembers are drawn.
  const known = (id) => (byId.size ? byId.has(id) : id in mineNames);
  if (byId.size) recent = recent.filter((id) => byId.has(id));
  const wish = [...favorites].filter(known);
  const shownRecent = recent.filter(known);
  if (byId.size) {
    const names = Object.fromEntries([...wish, ...recent].map((id) => [id, itemName(id)]));
    if (JSON.stringify(names) !== JSON.stringify(mineNames)) { mineNames = names; persist(NAMES_KEY, names); }
  }
  box.hidden = !wish.length && !shownRecent.length;
  if (box.hidden) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = `${wish.length ? `<button type="button" class="chip mb-mine-wish" data-show-wishlist aria-pressed="${view === "items" && $("mb-favorites").checked}">★ ${tr(`관심 아이템 ${wish.length}`, `Wishlist · ${wish.length}`)}</button>` : ""}${shownRecent.length ? `<span class="mb-mine-label">${tr("최근 본", "Recent")}</span>${shownRecent.map((id) => `<span class="chip mb-recent-chip ${id === selected ? "selected" : ""}"><a href="?item=${id}" data-item="${id}" data-source="recent">${icon(id, 18)}${esc(itemName(id))}</a><button type="button" data-forget="${id}" aria-label="${esc(itemName(id))} ${tr("최근 목록에서 삭제", "remove from recent")}">×</button></span>`).join("")}<button type="button" class="mb-mine-clear" data-forget="all">${tr("최근 목록 지우기", "Clear recent")}</button>` : ""}`;
}
function rememberOpen(id) {
  recent = addRecent(recent, id);
  persist(RECENT_KEY, recent);
  renderMine();
}
// Honest "since your last visit": only when a comparable snapshot exists (see market-memory.js), then store today's.
function visitNote(id) {
  const cur = snapshot(catalog?.items.find((x) => x.item === id), catalog ? Date.parse(catalog.asOf) : Date.now());
  const d = visitDelta(seen[id], cur);
  seen = pruneSeen({ ...seen, [id]: cur }, [...favorites, ...recent, id]);
  persist(SEEN_KEY, seen);
  if (!d) return "";
  const pct = d.pct > 0 ? `+${d.pct}%` : `${d.pct}%`, since = ago(new Date(d.since).toISOString());
  return `<p class="mb-visit-note muted note">${ko
    ? `지난 확인(${since}) 이후 판매가 중앙값 ${money(d.from)} → ${money(d.to)} (${pct}) · 24시간 판매 중 매물 기준`
    : `${tx("Since your last look")} (${since}): ${tx("asking median {from} → {to} ({pct}) · 24h open listings", { from: money(d.from), to: money(d.to), pct })}`}</p>`;
}
// Every settled search (not each keystroke) is counted, so the briefing can list what people look up most.
let searchTimer = 0, lastSearch = "";
function searched(term, results) {
  clearTimeout(searchTimer);
  if (results > 0) clearTimeout(noResultTimer);
  if (!term || term === lastSearch || (/[\uac00-\ud7a3]/.test(term) && /[\u3131-\u318e]$/.test(term))) return;
  const searchView = view;
  searchTimer = setTimeout(() => {
    if ($("mk-q").value.trim() !== term || view !== searchView) return;
    lastSearch = term;
    track("market_search", { search_term: term.slice(0, 40), results, view, lang: D.lang });
  }, 1500);
}
function noResults(term) {
  clearTimeout(noResultTimer);
  // A Korean word still being typed ends in a bare consonant or vowel ("망ㅌ"); that is not a failed search.
  if (!term || term === lastNoResult || (/[\uac00-\ud7a3]/.test(term) && /[\u3131-\u318e]$/.test(term))) return;
  const searchView = view, searchCategory = category;
  noResultTimer = setTimeout(() => {
    if ($("mk-q").value.trim() !== term || view !== searchView || category !== searchCategory) return;
    lastNoResult = term;
    track("market_no_results", { search_term: term.slice(0, 40), view, category, lang: D.lang });
  }, 1200);
}
function listingTotal(data, matching = false) {
  if (matching) return data.totalExact === false ? tr(`조건에 맞는 매물 ${nf.format(data.total)}건 이상`, `At least ${nf.format(data.total)} matching listings`) : tr(`조건에 맞는 매물 ${data.total}건`, `${data.total} matching listings`);
  return data.totalExact === false ? tr(`${nf.format(data.total)}건 이상`, `At least ${nf.format(data.total)} records`) : tr(`${nf.format(data.total)}건`, `${nf.format(data.total)} records`);
}
function pager(data, scope) {
  const more = data.hasMore ?? data.page < data.pages;
  if (data.page <= 1 && !more) return "";
  const label = data.totalExact === false ? tr(`${data.page}페이지`, `Page ${data.page}`) : `${data.page} / ${data.pages}`;
  return `<button class="btn ghost small-btn" type="button" data-page="${data.page - 1}" data-scope="${scope}" ${data.page <= 1 ? "disabled" : ""}>${tr("이전", "Previous")}</button><span>${label}</span><button class="btn ghost small-btn" type="button" data-page="${data.page + 1}" data-scope="${scope}" ${!more ? "disabled" : ""}>${tr("다음", "Next")}</button>`;
}
// Channel and Free Market room as chips. Each channel keeps its own hue (spread round the colour wheel) so the same
// channel is easy to spot down a list.
// 24h move of the reference price as a small badge; nothing when unknown.
const moveBadge = (v) => (v == null ? "" : `<span class="mb-move ${v > 0 ? "up" : v < 0 ? "down" : ""}">${v > 0 ? "+" : ""}${v}%</span>`);
// Shops their owners uploaded with Shop Scan in the last 24 hours (market-shops.js sends the list): their listings get a
// "직접 스캔" badge, so the people who scan stand out in every listing table (owner 2026-12-11).
let scannedShops = new Set();
const scanKey = (seller, ch, room) => `${String(seller).toLowerCase()}|${ch}|${room}`;
const scanBadge = (r) => (scannedShops.has(scanKey(r.seller, r.channel, r.room)) ? `<span class="mb-scan-badge" title="${tr("상점 주인이 상점 스캔으로 직접 올린 매물이에요", "The shop owner uploaded this with Shop Scan")}">${tr("직접 스캔", "Owner scan")}</span>` : "");
window.addEventListener("gms-scan-shops", (e) => {
  scannedShops = new Set(e.detail || []);
  document.querySelectorAll(".mb-seller[data-shop]").forEach((b) => {
    if (b.nextElementSibling?.classList.contains("mb-scan-badge")) return;
    if (scannedShops.has(scanKey(b.dataset.shop, b.dataset.ch, b.dataset.room))) b.insertAdjacentHTML("afterend", scanBadge({ seller: b.dataset.shop, channel: b.dataset.ch, room: b.dataset.room }));
  });
});
const placeChips = (r) => `<span class="mb-ch" style="--h:${(Number(r.channel) * 47) % 360}">CH ${r.channel}</span><span class="mb-room">${placeLabel(r.room, ko)}</span>`;
// The item panel's "where to buy" list: one card per listing, price first, then how fresh it is, who and where.
// Freshness follows MesoWatch's wording: seen within an hour is probably still up, older ones may have sold.
let lastOffers = null, lastRecords = null, lastShopRows = null;
// Equipment options sent with a listing (worker/src/item-options.js), shown as one word: "+3", "정옵", "2상", "1하"
// (assets/opt-grade.js). The hover card shows the full stats.
function optionChips(r) {
  const b = optBadge(r.item, r.opts, tips);
  return b ? `<span class="mb-opts"><span class="mb-opt grade ${b.cls}"${b.title ? ` title="${esc(b.title)}"` : ""}>${esc(b.text)}</span></span>` : "";
}
// "Price by option": listings grouped by that word, lowest asking price per group.
function optionSummary(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (r.sold) continue;
    const b = optBadge(r.item, r.opts, tips);
    if (!b) continue;
    const g = groups.get(b.text) || groups.set(b.text, { key: b.text, cls: b.cls, n: 0, low: Infinity, sort: b.sort }).get(b.text);
    g.n += 1;
    g.low = Math.min(g.low, r.price);
  }
  if (groups.size < 2) return "";
  const list = [...groups.values()].sort((a, b) => b.sort - a.sort || a.low - b.low).slice(0, 8);
  return `<div class="mb-optsum"><h4>${tr("옵션별 시세", "Price by option")}</h4><ul>${list.map((g) => `<li><span class="opt-${g.cls}">${esc(g.key)}</span><b>${money(g.low)}</b><small>${tr(`${g.n}건`, `${g.n}`)}</small></li>`).join("")}</ul></div>`;
}
// Loading placeholders: grey blocks in the shape of what is coming (style.css .sk), so the panel keeps its layout while
// its parts arrive one by one instead of text popping in and pushing everything down.
const SK = {
  line: (w, h = 12) => `<span class="skel" style="width:${w};height:${h}px"></span>`,
  history: () => `<div class="skel-wrap skel-history" aria-hidden="true">${SK.line("30%", 11)}${SK.line("55%", 30)}${SK.line("40%", 11)}<span class="skel skel-block" style="height:44px"></span>${SK.line("50%", 11)}<span class="skel skel-block" style="height:170px"></span></div>`,
  facts: () => `<p class="skel-wrap skel-chips" aria-hidden="true">${["22%", "14%", "30%", "18%"].map((w) => SK.line(w, 26)).join("")}</p>`,
  offers: (n = 6) => `<ul class="skel-wrap skel-offers" aria-hidden="true">${Array.from({ length: n }, () => `<li><span class="skel" style="width:22%;height:14px"></span><span class="skel" style="width:18%;height:14px"></span><span class="skel" style="width:16%;height:14px;margin-left:auto"></span></li>`).join("")}</ul>`,
  block: (h) => `<div class="skel-wrap" aria-hidden="true"><span class="skel skel-block" style="height:${h}px"></span></div>`,
};
// The item panel waits until its price summary and first listings are in, then shows everything in one go instead of
// parts popping in and pushing each other down (2026-11-15, owner). A full-panel placeholder holds the space meanwhile;
// after 2.5 s the panel shows whatever has arrived.
let readyParts = new Set(), readyTimer = 0;
function panelWait() {
  readyParts = new Set();
  clearTimeout(readyTimer);
  $("mk-detail").dataset.ready = "0";
  readyTimer = setTimeout(() => ($("mk-detail").dataset.ready = "1"), 2500);
}
function panelPart(part, id) {
  if (id !== selected) return;
  readyParts.add(part);
  if (readyParts.has("history") && readyParts.has("rows")) {
    clearTimeout(readyTimer);
    $("mk-detail").dataset.ready = "1";
  }
}
// "팔렸어요" (owner 2026-11-18): one press when the listing was not at the shop. Listings reported gone are dimmed with
// how many said so; a later sighting clears it (worker). What this browser reported is kept here so the row stays marked.
const GONE_KEY = "gms-gone";
const goneMine = (() => { try { return new Set(JSON.parse(localStorage.getItem(GONE_KEY) || "[]")); } catch (e) { return new Set(); } })();
function goneCell(r) {
  if (!r.id || r.sold) return '<span class="mb-gone-cell"></span>';
  if (goneMine.has(r.id)) return `<span class="mb-gone-cell"><span class="mb-gone-done">✓ ${tr("알렸어요", "Reported")}</span><button type="button" class="mb-gone-undo" data-gone-undo="${r.id}" data-gone-item="${r.item}">${tr("취소", "Undo")}</button></span>`;
  const label = r.goneN ? tr(`팔렸어요 ${r.goneN}`, `Gone ${r.goneN}`) : tr("팔렸어요", "Sold out");
  const title = r.goneN ? tr(`${r.goneN}명이 ${when(r.goneAt)} 가 보니 없었다고 알려 줬어요. 나도 없었으면 누르세요.`, `${r.goneN} player(s) found it gone ${when(r.goneAt)}. Press if it was gone for you too.`) : tr("상점에 가 보니 이 물건이 없었으면 눌러 주세요. 다음 사람이 헛걸음하지 않아요.", "Press if the shop no longer had it, so the next buyer does not make the trip.");
  const here = r.goneN ? `<button type="button" class="mb-here-btn" data-gone-here="${r.id}" data-gone-item="${r.item}" title="${esc(tr("가 보니 아직 팔고 있었으면 눌러 주세요. 팔렸다는 표시가 지워져요.", "Press if it was still for sale; the sold-out mark is cleared."))}">${tr("아직 있어요", "Still there")}</button>` : "";
  return `<span class="mb-gone-cell"><button type="button" class="mb-gone-btn${r.goneN ? " is-reported" : ""}" data-gone="${r.id}" data-gone-item="${r.item}" title="${esc(title)}">${label}</button>${here}</span>`;
}
const goneRow = (r) => (r.goneN || goneMine.has(r.id) ? " is-gone" : "");
function offerCards(rows, filtered = true) {
  lastOffers = rows;
  if (!rows.length)
    return filtered ? `<p class="market-empty">${tr("조건에 맞는 매물이 없어요. 채널·방·옵션 필터를 바꿔 보세요.", "No listings match. Change the channel, room or option filters.")}</p>` : `<div class="market-empty"><p>${tr("지금 확인된 판매 매물이 없어요. 원하는 가격을 등록하면 새 매물이 나올 때 알려 드려요.", "No current sale listings. Set your target price to hear when a new listing appears.")}</p><button type="button" class="btn small-btn" data-empty-alert="${selected}">${tr("가격 알림 설정", "Set a price alert")}</button></div>`;
  return `${optionSummary(rows)}<ul class="mb-offers">${rows.map((r) => {
    const age = Date.now() - parseUtc(r.seen);
    const fresh = r.sold ? "sold" : age < 3600000 ? "fresh" : age < 6 * 3600000 ? "warm" : "old";
    // One line per listing: the dot colour carries how fresh it is (full wording on hover).
    const status = { sold: tr("판매 완료 표시", "Marked sold"), fresh: tr("1시간 안에 확인", "Seen within the hour"), warm: tr("몇 시간 전 확인", "Seen a few hours ago"), old: tr("팔렸을 수도 있어요", "May have sold") }[fresh];
    const tag = r.sold ? `<b class="mb-deal pricey">${tr("판매 완료", "Sold")}</b>` : priceBadge(listingPriceBand(r, catalog), ko);
    const chips = optionChips(r);
    return `<li class="mb-offer ${fresh}${goneRow(r)}${chips ? " has-opts" : ""}"${chips ? itemAttrs(r.item, r.opts, "listing") : ""}><span class="mb-offer-price"><strong>${money(r.price)}</strong>${r.qty > 1 ? `<small>×${money(r.qty)}</small>` : ""}</span><span class="mb-offer-tag">${tag}</span><span class="mb-offer-opt">${chips}</span><button type="button" class="mb-seller" data-shop="${esc(r.seller)}" data-ch="${r.channel}" data-room="${r.room}" title="${tr("이 상점에서 확인한 매물 보기", "View recorded listings from this shop")}">${esc(r.seller)}</button>${scanBadge(r)}${whisperBtn(r)}<span class="mb-fresh" title="${esc(status)}"><i aria-hidden="true"></i>${when(r.seen)}<span class="sr-only"> · ${esc(status)}</span></span><span class="mb-offer-where">${placeChips(r)}</span>${goneCell(r)}</li>`;
  }).join("")}</ul>`;
}
// From the owl page (owner 2026-12-13, "추천대로 정리"): every asking row says how far it is from the going price, has a
// whisper to copy, and with one item sorted by price the first row is marked as the cheapest.
const vsTag = (r, refAll) => {
  const m = refAll.get(r.item);
  if (r.sold || !(m > 0) || !(r.price > 0)) return "";
  const d = (r.price / m - 1) * 100, n = Math.abs(d) >= 10 ? Math.round(Math.abs(d)) : Math.round(Math.abs(d) * 10) / 10;
  if (Math.abs(d) < 3) return "";
  return d < 0 ? `<small class="mb-vs cheap">${tr(`시세보다 ${n}% 싸요`, `${n}% under`)}</small>` : `<small class="mb-vs dear">${tr(`시세보다 ${n}% 비싸요`, `${n}% over`)}</small>`;
};
const whisperBtn = (r) => `<button type="button" class="mb-whisper" data-whisper="${esc(r.seller)}" title="${esc(tr(`/w ${r.seller} 복사`, `Copy /w ${r.seller}`))}">${tr("귓말 복사", "Whisper")}</button>`;
document.addEventListener("click", async (e) => {
  const w = e.target.closest(".mb-whisper");
  if (!w) return;
  e.stopPropagation();
  try { await navigator.clipboard.writeText(`/w ${w.dataset.whisper} `); const old = w.textContent; w.textContent = tr("복사됨", "Copied"); setTimeout(() => (w.textContent = old), 1200); } catch {}
  window.track?.("market_whisper", { page_type: "market" });
}, true);
function listingTable(rows, { showItem = true, shopButtons = true, best = false } = {}) {
  const refAll = new Map((catalog?.items || []).map((c) => [c.item, c.median ?? c.typical]).filter(([, v]) => v));
  // Our own going price sits in its own column beside each asking price (inline under 600px, where rows are cards), so a row reads as cheap or dear without opening the item.
  const refs = showItem ? new Map((catalog?.items || []).map((c) => [c.item, c.median ?? c.typical]).filter(([, v]) => v)) : new Map();
  const ref = (r) => (refs.has(r.item) ? `<small class="mb-ref">${tr("시세", "Typical")} ${money(refs.get(r.item))}</small>` : "");
  if (!rows.length)
    return `<p class="market-empty">${tr("조건에 맞는 매물이 없어요. 검색어나 필터를 바꿔 보세요.", "No listings match. Try changing the search or filters.")}</p>`;
  return `<div class="mb-table-wrap"><table class="mb-table mb-listings-table"><thead><tr>${showItem ? `<th>${tr("아이템", "Item")}</th>` : ""}<th>${tr("가격", "Price")}</th>${showItem ? `<th class="mb-ref-th">${tr("시세", "Typical")}</th>` : ""}<th>${tr("수량", "Qty")}</th><th>${T.table.seller}</th><th>${T.table.where}</th><th>${tr("최근 확인", "Last seen")}</th><th class="mb-gone-th">${tr("없었나요?", "Gone?")}</th></tr></thead><tbody>${rows.map((r, i) => `<tr data-price-band="${listingPriceBand(r, catalog)}" data-item-list="${shopButtons ? "market_listings" : "shop_listings"}" class="${r.opts ? "has-opts" : ""}${goneRow(r)}${best && i === 0 && !r.sold ? " mb-best" : ""}"${r.opts ? itemAttrs(r.item, r.opts, "listing") : ""}>${showItem ? `<td class="mb-cell-item"><div class="mb-item-row">${itemLink(r.item)}${optionChips(r)}</div></td>` : ""}<td class="num mb-cell-price">${best && i === 0 && !r.sold ? `<b class="mb-best-chip">${tr("최저", "Lowest")}</b>` : ""}${money(r.price)}${refAll.has(r.item) ? vsTag(r, refAll) : priceBadge(listingPriceBand(r, catalog), ko)}${ref(r)}${r.qty > 1 ? `<small>${T.total} ${money(r.price * r.qty)}</small>` : ""}${showItem ? "" : optionChips(r)}</td>${showItem ? `<td class="num mb-cell-ref">${refs.has(r.item) ? money(refs.get(r.item)) : "—"}</td>` : ""}<td class="mb-cell-qty"><span class="mb-mobile-label">${tr("수량", "Qty")} </span>${money(r.qty)}</td><td class="mb-cell-seller">${shopButtons ? `<button type="button" class="mb-seller" data-shop="${esc(r.seller)}" data-ch="${r.channel}" data-room="${r.room}" title="${tr("이 상점에서 확인한 매물 보기", "View recorded listings from this shop")}">${esc(r.seller)} ↗</button>${scanBadge(r)}${whisperBtn(r)}` : `${esc(r.seller)}${whisperBtn(r)}`}</td><td class="mb-cell-location">${placeChips(r)}</td><td class="mb-cell-seen">${newMark(r.seen)}${when(r.seen)}<small class="${r.sold ? "mb-sold" : ""}">${r.sold ? tr("판매 완료 표시", "Marked sold") : Date.now() - parseUtc(r.seen) >= DAY ? tr("24시간 경과", "Over 24h old") : tr("판매 중 확인", "Seen for sale")}</small></td><td class="mb-cell-gone">${goneCell(r)}</td></tr>`).join("")}</tbody></table></div>`;
}
// Every browsing filter lives in the address, so refresh, back and a copied link reopen the same view.
// Defaults are left out to keep plain visits on the canonical URL.
const URL_FIELDS = [
  ["state", "mb-state", "open"], ["sort", "mb-list-sort", "recent"], ["seller", "mb-seller", ""],
  ["ch", "mb-channel", ""], ["room", "mb-room", ""], ["days", "mb-days", "7"],
  ["kind", "mb-report-kind", ""], ["isort", "mb-item-sort", "sales"], ["cls", "mb-class", ""],
];
function syncURL() {
  const p = new URLSearchParams(location.search);
  const exact = exactFor(selected || FIXED);
  p.delete("opts");
  p.delete("opt");
  p.delete("scroll");
  p.delete("gte");
  if (!exact && (selected || FIXED)) {
    if (detailState.scroll) p.set("scroll", detailState.scroll);
    if (detailState.gte) p.set("gte", detailState.gte);
  }
  if (exact) p.set("opts", exact.raw);
  else if (optWanted != null && (selected || FIXED || view === "listings")) p.set("opt", optWanted);
  if (FIXED) {
    const next = location.pathname + (p.size ? "?" + p : "");
    if (next !== location.pathname + location.search) history.replaceState(null, "", next);
    return;
  }
  for (const k of ["item", "view", "q", "cat", "page", "fav", ...URL_FIELDS.map((f) => f[0])]) p.delete(k);
  if (selected) p.set("item", selected);
  if (view !== "items" || selected) p.set("view", view);
  const q = $("mk-q").value.trim();
  if (q) p.set("q", q);
  if (category !== "all") p.set("cat", category);
  if (page > 1) p.set("page", page);
  if ($("mb-favorites").checked) p.set("fav", "1");
  for (const [key, id, def] of URL_FIELDS) if ($(id).value && $(id).value !== def) p.set(key, $(id).value);
  // Only when the address really changes: Cloudflare Web Analytics counts every history change as a page view, and the
  // 60-second refresh redraws the list (and calls this) with the same address, so an open tab used to log ~60 views an
  // hour (2026-11-17: 4,980 market "page views" from 108 visits).
  const next = location.pathname + (p.size ? "?" + p : "");
  if (next !== location.pathname + location.search) history.replaceState(null, "", next);
}
function restoreFilters(p) {
  for (const [key, id] of URL_FIELDS) {
    const v = p.get(key);
    if (v == null) continue;
    const el = $(id);
    if (el.tagName === "SELECT" ? [...el.options].some((o) => o.value === v) : /^[A-Za-z0-9]{0,13}$/.test(v)) el.value = v;
  }
  if (p.get("cat") && ["scroll", "weapon", "equip", "stars", "cash", "other", "npc"].includes(p.get("cat"))) {
    category = p.get("cat");
    document.querySelectorAll("[data-category]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.category === category));
  }
  if (p.get("fav") === "1") $("mb-favorites").checked = true;
  const n = Number(p.get("page"));
  if (Number.isInteger(n) && n > 1 && n < 100000) page = n;
}
function closeItem() {
  if (FIXED) return;
  detailSeq++;
  detailAbort?.abort();
  selected = null;
  exactSelection = null;
  chart?.destroy();
  chart = null;
  $("mk-detail").hidden = true;
  $("mb-workspace").classList.remove("has-selection");
  syncURL();
  renderDirectory();
}
function renderDirectory() {
  if (!plusTopMap && !plusTop) livePlus().then((live) => { if (!live) plusSummary().then((m) => { if (m.size) renderDirectory(); }); });
  if (view !== "items" || !catalog) return;
  const rows = catalogRows(items, catalog.items, {
    query: searchText(),
    category,
    sort: $("mb-item-sort").value,
    favorites: $("mb-favorites").checked ? favorites : null,
    npcSell,
  }).filter(classOk);
  const pages = Math.ceil(rows.length / 40);
  page = Math.max(1, Math.min(page, pages || 1));
  $("mb-count").textContent = tr(
    `아이템 ${nf.format(rows.length)}종 · ${catalog.windowDays}일 기록`,
    `${nf.format(rows.length)} items · ${catalog.windowDays}d records`,
  );
  const start = (page - 1) * 40;
  $("mb-results").innerHTML = rows.length
    ? `<div class="mb-table-wrap"><table class="mb-table mb-catalog"><thead><tr><th><span class="sr-only">${tr("관심", "Wishlist")}</span>☆</th><th>${tr("아이템", "Item")}</th><th class="mb-src">${tr("드랍", "Drops")}</th><th>${tr("판매가 중앙값 / 최저가", "Asking median / lowest")}<small>${T.priceUnit} · 24h</small></th><th>${tr("24시간", "24h")}</th><th>${tr("판매 매물", "Asking")}</th><th>${tr("최근 확인", "Last seen")}</th></tr></thead><tbody>${rows
        .slice(start, start + 40)
        .map(
          (r) =>
            `<tr class="${r.id === selected ? "selected" : ""}"><td>${starButton(r.id)}</td><td>${itemLink(r.id)}${plusTopMap?.has(r.id) ? `<b class="mb-deal-chip" title="${tr("시세보다 싼 급매가 있어요", "A deal under the going price")}">${tr("급매", "Deal")} −${plusTopMap.get(r.id).discount}%</b>` : ""}<small>${categories[r.category]}${r.reports ? ` · ${tr("가격 제보", "Reports")} ${r.reports}` : ""}${npcSell(r.id) ? ` · NPC ${money(npcSell(r.id))}` : ""}${npcBetter(npcSell(r.id), refPrice(r)) ? ` <span class="mb-npc-tag" title="${esc(npcNote(r.id, refPrice(r)))}">${tr("NPC 이득", "NPC pays more")}</span>` : ""}</small></td><td class="mb-src">${dropIcons(r.id)}</td><td class="num">${r.median == null && r.typical ? `${money(r.typical)}<small>${tr("대표 시세", "Typical")}</small>` : `${money(r.median)}<small>${tr("최저", "Low")} ${money(r.low)}</small>`}</td><td class="mb-move-cell">${moveBadge(r.typicalDay)}</td><td class="mb-open-count"><span>${tr("매물", "Listings")}</span><strong>${r.open}</strong><small>${r.sales ? `${tr("거래", "Traded")} ${money(r.sales)}` : `${tr("기록", "Records")} ${r.records || 0}`}</small></td><td>${r.last ? newMark(r.last) : ""}${when(r.last)}</td></tr>`,
        )
        .join("")}</tbody></table></div>`
    : filterRecovery() || categoryMiss() || `<div class="market-empty"><strong>${tr("표시할 아이템이 없어요.", "No matching items.")}</strong><p>${$("mb-favorites").checked ? favorites.size ? tr("저장한 아이템 중 현재 검색·필터에 맞는 항목이 없어요.", "None of your saved items match these filters.") : tr("아이템의 ‘관심 저장’을 누르면 여기에 모여요. 이 브라우저에서 다음에도 시세를 바로 확인할 수 있어요.", "Choose Save item on an item to keep it here and check its price next time in this browser.") : T.noMatches}</p>${$("mb-favorites").checked ? `<p><a class="btn ghost small-btn" href="/${D.lang}/tools/market/">${tr("아이템 찾아 저장하기", "Find items to save")}</a></p>` : ""}${$("mk-q").value.trim() && document.body.dataset.discordUrl ? `<p><a href="${document.body.dataset.discordUrl}" target="_blank" rel="noopener" data-discord="market-empty">${tr("찾는 아이템 시세를 디스코드에서 물어보기", "Ask for this item's price on Discord")}</a></p>` : ""}${$("mk-q").value.trim() ? `<p><button type="button" class="btn ghost small-btn" data-clear-search>${tr("검색어 지우기", "Clear search")}</button> <button type="button" class="btn ghost small-btn" data-view="listings">${tr("전체 매물에서 찾기", "Search all listings instead")}</button></p>` : ""}</div>`;
  if (!rows.length && !$("mb-favorites").checked) noResults($("mk-q").value.trim());
  if (!$("mb-favorites").checked) searched($("mk-q").value.trim(), rows.length);
  $("mb-pagination").innerHTML = pager({ page, pages }, "main");
  $("mb-results").setAttribute("aria-busy", "false");
  renderMine();
}
// What the count line is counting, so "listings" never reads as "every record" when a status filter is on.
function scopeLabel() {
  const state = view === "listings" ? $("mb-state").value : "all", days = $("mb-days").value;
  if (view === "reports") return tr(`가격 제보 · 최근 ${days}일`, `Price reports · last ${days}d`);
  return {
    open: tr("판매 중 매물 · 최근 24시간", "Asking listings · last 24h"),
    all: tr(`전체 기록 · 최근 ${days}일`, `All records · last ${days}d`),
    sold: tr(`판매 완료 표시 · 최근 ${days}일`, `Marked sold · last ${days}d`),
    stale: tr(`24시간 경과 매물 · 최근 ${days}일`, `Over 24h old · last ${days}d`),
  }[state];
}
// When a category hides every match of the search, say so and offer the other categories instead of "no such item".
// Keep the query when filters hide a known item; offer one action that also clears class/wishlist/location filters.
function filterRecovery() {
  const ids = searchParts().ids || [];
  if (!ids.length) return "";
  const restricted = category !== "all" || $("mb-class").value || $("mb-favorites").checked || $("mb-seller").value || $("mb-channel").value || $("mb-room").value || optWanted != null || $("mb-state").value !== "open";
  const names = ids.slice(0, 4).map((id) => itemLink(id)).join(" · ");
  return `<div class="market-empty"><strong>${restricted ? tr("아이템은 있지만 현재 조건에 맞는 결과가 없어요.", "The item exists, but nothing matches these filters.") : tr("아이템은 찾았지만 현재 조회 범위에 매물이 없어요.", "The item exists, but no listings were found in this time range.")}</strong><p>${names}</p><p>${tr("검색어를 유지하고 분류·직업·관심·매물 필터를 풀어 확인할 수 있어요.", "Keep your search and clear category, class, wishlist and listing filters.")}</p><button type="button" class="btn ghost small-btn" data-reset-market-filters>${tr("필터 해제하고 아이템 보기", "Clear filters and show items")}</button></div>`;
}
function categoryMiss() {
  if (category === "all" || !$("mk-q").value.trim()) return "";
  const matches = searchParts().ids || [];
  const counts = {};
  for (const id of matches) { const c = byId.get(id)?.category; if (c) counts[c] = (counts[c] || 0) + 1; }
  const others = Object.entries(counts).filter(([c]) => c !== category).sort((a, b) => b[1] - a[1]);
  if (!others.length) return "";
  return `<div class="market-empty"><strong>${(ko ? `'${categories[category]}' 분류에는 이 검색어와 맞는 아이템이 없어요.` : tx("No '{cat}' items match this search.", { cat: categories[category] }))}</strong><p>${tr("다른 분류에서 찾았어요:", "Found in other categories:")} ${others.map(([c, n]) => `<button type="button" class="btn ghost small-btn" data-category="${c}">${categories[c]} ${n}</button>`).join(" ")} <button type="button" class="btn ghost small-btn" data-category="all">${tr("전체 분류", "All categories")}</button></p></div>`;
}
// Class filter (like MesoWatch's): gear the class can wear, its weapons, scrolls for those weapons and for armour and
// accessories, and throwing stars for assassins. Potions, etc. and cash items drop out. Uses the hover-card data (job
// bits and sub-types from the game client); until it has loaded nothing is filtered.
const SWORD = ["One-Handed Sword", "Two-Handed Sword"], AXE = ["One-Handed Axe", "Two-Handed Axe"], BW = ["One-Handed Blunt Weapon", "Two-Handed Blunt"], SPEAR = ["Spear", "Pole Arm"];
const CLASSES = {
  warrior: [1, [...SWORD, ...AXE, ...BW, ...SPEAR]], fighter: [1, [...SWORD, ...AXE]], page: [1, [...SWORD, ...BW]], spearman: [1, SPEAR],
  magician: [2, ["Wand", "Staff"]], bowman: [4, ["Bow", "Crossbow"]], hunter: [4, ["Bow"]], crossbowman: [4, ["Crossbow"]],
  thief: [8, ["Claw", "Dagger"]], assassin: [8, ["Claw"]], bandit: [8, ["Dagger"]],
};
const WEAPONS = new Set(Object.values(CLASSES).flatMap(([, w]) => w));
// Scroll sub-types name the slot they go on, spelled a little differently from the equipment's own sub-types.
const SCROLL_SLOT = { "One-Handed BW": "One-Handed Blunt Weapon", "Two-Handed BW": "Two-Handed Blunt", Polearm: "Pole Arm" };
function classOk(it) {
  const cls = CLASSES[$("mb-class").value];
  if (!cls || !tips) return true;
  const t = tips.items[it.id];
  if (!t || it.category === "cash") return false;
  const [bit, weapons] = cls;
  const [, , cat, sub, , job, , , , , scroll] = t;
  if (cat === "Equip") return WEAPONS.has(sub) ? weapons.includes(sub) && (!job || job & bit) : !job || !!(job & bit);
  if (scroll) { const slot = SCROLL_SLOT[sub] || sub; return WEAPONS.has(slot) ? weapons.includes(slot) : true; }
  return sub === "Thrown" && weapons.includes("Claw");
}
// Option filter: listings of one gear item whose main stat (opt-grade.js: attack, magic attack for wands and staves,
// defense for armor) has one value, e.g. Red Viper at 53 attack. It is picked in the item panel's "옵션" menu and kept in
// the URL as opt=53, so a link or the header search ("53레드바이퍼") opens the same view; in "all listings" a search for
// one gear item honours it too. The left search box only matches names: typing "53레드바이퍼" there finds Red Viper and
// sets the option to 53.
let optWanted = null;
// Simple option search (owner 2026-12-02): "작" = how the piece was scrolled (노작 = no scroll used, +N = N passed) and
// "능력치" = one stat at least N (e.g. 힘 5 이상). Both go to the API as scroll= and gte=, and stay in the URL.
const SIMPLE_STATS = ["PAD", "MAD", "STR", "DEX", "INT", "LUK", "ACC", "EVA", "Speed", "Jump", "MHP", "MMP", "PDD", "MDD", "CRT", "CRD"];
const validScroll = (v) => v === "clean" || /^(?:[1-9]|1\d|20)$/.test(v || "") ? v : "";
const validGte = (v) => { const m = /^([A-Za-z]{2,5}):(-?\d{1,4})$/.exec(v || ""); return m && SIMPLE_STATS.includes(m[1]) ? v : ""; };
let simpleWanted = (() => { const q = new URLSearchParams(location.search); return { scroll: validScroll(q.get("scroll")), gte: validGte(q.get("gte")) }; })();
const simpleMatch = (o, st = detailState) => {
  if (st.scroll) {
    if (!o) return false;
    if (st.scroll === "clean" ? scrollState(o) !== "clean" : o.ups !== Number(st.scroll)) return false;
  }
  if (st.gte) { const [k, v] = st.gte.split(":"); if (!(o?.stats?.[k] >= Number(v))) return false; }
  return true;
};
// Menu counts come from the item's unfiltered open listings, kept per item so a narrowed view still offers every choice.
const menuProfile = new Map();
// A linked megaphone carries only values actually observed on that equipment.
let exactSelection = null;
const exactFor = (id) => exactSelection?.item === id ? exactSelection : null;
const hasOptionSelection = (id) => !!exactFor(id) || detailState.opt != null || !!detailState.scroll || !!detailState.gte;
function detailPriceStats(s, filtered = false) {
  if (!s) return '';
  // Equipment without an option filter is priced from its clean copies (assets/price-basis.js), and says so.
  const clean = !filtered && isEquip(s.item);
  return `<dl class="mb-detail-stats"><div><dt>${filtered ? tr("동일 옵션 판매가 중앙값", "Matching-option asking median") : clean ? tr("노작 판매가 중앙값", "Clean-copy asking median") : tr("판매가 중앙값", "Asking median")}</dt><dd>${money(s.median)} <small>${T.priceUnit}</small></dd></div><div><dt>${tr("최저 판매가", "Lowest ask")}</dt><dd>${money(s.low)}</dd></div><div><dt>${tr("판매 매물 · 24h", "Asking · 24h")}</dt><dd>${s.open}</dd></div></dl>`;
}
function paintExactFilter(id) {
  const box = $("md-exact-filter"), exact = exactFor(id);
  const pageLink = document.querySelector(".mb-item-page");
  if (pageLink && D.itemPaths?.[id]) pageLink.href = marketSharePath({ itemPath: D.itemPaths[id], opt: detailState.opt, opts: exact?.filter });
  if (!box) return;
  box.hidden = !exact;
  if (!exact) return;
  const parts = exact.filter ? optionParts(exact.filter, ko) : [];
  if (exact.filter?.ups != null) parts.push(tr(`성공한 강화 ${exact.filter.ups}`, `Successful upgrades ${exact.filter.ups}`));
  box.innerHTML = `<div><strong>${tr("같은 옵션의 판매 매물", "Listings with matching options")}</strong><p>${esc(exact.filter ? parts.join(" · ") : tr("옵션 조건이 올바르지 않아요. 필터를 해제해 주세요.", "Invalid option filter. Clear it to view listings."))}</p><small>${tr("확인된 옵션값이 모두 같은 매물만 표시해요. 가격과 차트도 같은 옵션 기준이에요.", "Every observed option must match. Prices and charts use the same option filter.")}</small></div><button class="btn ghost small-btn" data-clear-exact-options>${tr("옵션 필터 해제", "Clear option filter")}</button>`;
}
function searchParts() {
  const q = $("mk-q").value, full = matchingIds(items, q);
  if (!full || full.length) return { ids: full, value: null };
  const m = /^\s*(\d{1,3})\s*([^\d%].*?)\s*$/.exec(q) || /^\s*(.*?[^\d\s%+])\s*(\d{1,3})\s*$/.exec(q);
  if (!m) return { ids: full, value: null };
  const [n, name] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
  const ids = matchingIds(items, name) || [];
  return ids.length ? { ids, value: Number(n), name } : { ids: full, value: null };
}
// The text the item list searches with: the name without the number.
const searchText = () => searchParts().name ?? $("mk-q").value;
// The stat the option filter uses for one item, or null for anything that is not gear with known base stats.
function statKeyOf(id) {
  const t = tips?.items?.[id];
  return t?.[2] === "Equip" && t[7] && Object.keys(t[7]).length ? mainStat(t[3], t[7]) : null;
}
// The filter for a list of items: the wanted value on the one main stat they all share, else none.
function statFilter(ids, value = optWanted) {
  if (value == null || !ids?.length) return null;
  const keys = new Set(ids.map(statKeyOf));
  return keys.size === 1 && !keys.has(null) ? { key: [...keys][0], value } : null;
}
const OPT_LABEL = ko
  ? { PAD: "공", MAD: "마", STR: "힘", DEX: "덱", INT: "인", LUK: "럭", ACC: "명중", EVA: "회피", MHP: "HP", MMP: "MP", PDD: "물방", MDD: "마방", Speed: "이속", Jump: "점프", CRT: "크확", CRD: "크뎀" }
  : { PAD: "ATT", MAD: "M.ATT", STR: "STR", DEX: "DEX", INT: "INT", LUK: "LUK", ACC: "ACC", EVA: "AVOID", MHP: "HP", MMP: "MP", PDD: "DEF", MDD: "M.DEF", Speed: "SPEED", Jump: "JUMP", CRT: "CRIT", CRD: "C.DMG" };
function filteredIds() {
  const matches = searchParts().ids;
  const recorded = new Set(
    catalog?.recordedIds || catalog?.items.map((r) => r.item) || [],
  );
  return items
    .filter(
      (it) =>
        recorded.has(it.id) &&
        (!matches || matches.includes(it.id)) &&
        (category === "all" || category === it.category || (category === "npc" && npcBetter(npcSell(it.id), refPrice(catalog?.items.find((r) => r.item === it.id))))) &&
        classOk(it),
    )
    .map((it) => it.id);
}
async function renderRecords() {
  const seq = ++listSeq;
  const reloadBtn = document.querySelector("[data-refresh-list]");
  reloadBtn?.classList.add("is-busy");
  setTimeout(() => reloadBtn?.classList.remove("is-busy"), 10000);
  listAbort?.abort();
  listAbort = new AbortController();
  $("mb-results").setAttribute("aria-busy", "true");
  $("mb-count").textContent = T.loading;
  if (
    view === "listings" &&
    $("mb-seller").value &&
    !/^[A-Za-z0-9]{1,13}$/.test($("mb-seller").value)
  ) {
    $("mb-results").innerHTML =
      `<p role="alert">${tr("판매자 닉네임은 영문과 숫자로 검색해 주세요.", "Search seller nicknames with letters and numbers.")}</p>`;
    $("mb-count").textContent = "";
    $("mb-pagination").innerHTML = "";
    $("mb-results").setAttribute("aria-busy", "false");
    return;
  }
  const p = new URLSearchParams({ page, limit: 50, days: $("mb-days").value });
  const filtering = $("mk-q").value.trim() || category !== "all" || $("mb-class").value;
  if (filtering) {
    let ids = filteredIds();
    // The worker takes at most 200 items per query. A category or class filter alone (equipment alone is 500+ items) can
    // match more, so it keeps the 200 with the most open listings (rarely traded gear drops out); only a search that broad
    // still asks for a narrower name.
    if (ids.length > 200 && !$("mk-q").value.trim()) {
      const open = new Map((catalog?.items || []).map((r) => [r.item, r.open || 0]));
      ids = ids.sort((a, b) => (open.get(b) || 0) - (open.get(a) || 0)).slice(0, 200);
    }
    if (!ids.length) {
      // No open listings, but the item itself usually exists: offer the matching items (with their reference price when
      // known) instead of a dead end; pets, cash items and rarely traded gear land here.
      const typical = new Map((catalog?.items || []).filter((r) => r.typical).map((r) => [r.item, r.typical]));
      const known = (searchParts().ids || []).slice(0, 8);
      const suggest = known.length
        ? `<p>${tr("지금 올라온 매물은 없지만, 이 아이템들이 있어요:", "No open listings right now, but these items match:")}</p><ul class="mb-suggest">${known.map((id) => `<li>${itemLink(id)}${typical.has(id) ? `<small>${tr("대표 시세", "Typical")} ${money(typical.get(id))}</small>` : `<small>${tr("시세 기록 없음", "No price yet")}</small>`}</li>`).join("")}</ul>`
        : `<p>${tr("한글·영문·초성·약어(장공, 귀힘, 아대)로도 검색돼요.", "Korean, English, initials and common abbreviations all work.")}</p>`;
      $("mb-results").innerHTML = filterRecovery() || categoryMiss() || `<div class="market-empty"><strong>${T.noMatches}</strong>${suggest}<p><button type="button" class="btn ghost small-btn" data-clear-search>${tr("검색어 지우기", "Clear search")}</button> <button type="button" class="btn ghost small-btn" data-view="items">${tr("아이템 시세 보기", "Browse item prices")}</button></p></div>`;
      noResults($("mk-q").value.trim());
      $("mb-count").textContent = "0";
      $("mb-pagination").innerHTML = "";
      $("mb-results").setAttribute("aria-busy", "false");
      return;
    }
    if (ids.length > 200) {
      $("mb-results").innerHTML =
        `<p class="market-empty">${tr("아이템 이름을 조금 더 입력해 주세요.", "Narrow the item name to refine this search.")}</p>`;
      $("mb-count").textContent = "";
      $("mb-results").setAttribute("aria-busy", "false");
      $("mb-pagination").innerHTML = "";
      return;
    }
    p.set("ids", ids.join(","));
    if (view === "listings" && optWanted != null && !tips) await loadTips();
    if (seq !== listSeq) return;
    const sf = view === "listings" ? statFilter(ids) : null;
    if (sf) {
      p.set("stat", sf.key);
      p.set("val", sf.value);
    }
  }
  if (view === "reports") {
    if ($("mb-report-kind").value) p.set("kind", $("mb-report-kind").value);
  } else {
    for (const [key, id] of [
      ["state", "mb-state"],
      ["sort", "mb-list-sort"],
      ["seller", "mb-seller"],
      ["channel", "mb-channel"],
      ["room", "mb-room"],
    ])
      if ($(id).value) p.set(key, $(id).value);
  }
  const target = view;
  try {
    const data = await get(
      `/market/${target === "reports" ? "reports" : "listings"}?${p}`,
      listAbort.signal,
    );
    if (seq !== listSeq) return;
    if (page > 1 && page > data.pages) {
      page = Math.max(1, data.pages);
      return renderRecords();
    }
    // Built from separately translated pieces so derived locales can translate each part.
    const first = data.total ? (page - 1) * data.limit + 1 : 0, last = Math.min(page * data.limit, data.total);
    const sfList = p.has("stat") ? `${OPT_LABEL[p.get("stat")]} ${p.get("val")}` : "";
    $("mb-count").textContent = [
      scopeLabel(),
      sfList ? tr(`${sfList} 옵션 매물만`, `${sfList} listings only`) : "",
      listingTotal(data),
      data.total ? tr(`${first}–${last}건 표시`, `showing ${first}–${last}`) : "",
      ko ? `${ago(data.asOf)} 기준` : `${tx("as of")} ${ago(data.asOf)}`,
    ].filter(Boolean).join(" · ");
    const delay = target === "reports" ? null : delayNote(data);
    if (delay) $("mb-count").append(" · ", delay);
    listFetchedAt = Date.now();
    document.querySelector("[data-refresh-list]")?.classList.remove("is-busy");
    paintFetched();
    if (!data.total && $("mk-q").value.trim()) noResults($("mk-q").value.trim());
    searched($("mk-q").value.trim(), data.total);
    // Option chips compare against base stats, which live in the tips file.
    if (data.rows?.some((r) => r.opts)) await loadTips();
    if (seq !== listSeq) return;
    if (!catalog) catalog = await get("/market/catalog").catch(() => null);
    if (seq !== listSeq) return;
    lastRecords = target === "listings" ? data.rows : null;
    $("mb-results").innerHTML =
      target === "reports"
        ? data.rows.length
          ? `<div class="mb-table-wrap"><table class="mb-table"><thead><tr><th>${tr("아이템", "Item")}</th><th>${T.table.price}</th><th>${tr("제보 종류", "Report type")}</th><th>${tr("제보 시각", "Reported")}</th></tr></thead><tbody>${data.rows.map((r) => `<tr><td>${itemLink(r.item)}</td><td class="num">${money(r.price)}</td><td>${{ selling: tr("판매가", "Asking"), sold: tr("판매 완료", "Sold"), buying: tr("구매 희망", "Buying") }[r.kind]}</td><td>${when(r.seen)}</td></tr>`).join("")}</tbody></table></div>`
          : `<div class="market-empty"><strong>${tr("이 조건의 가격 제보가 없어요.", "No price reports match.")}</strong><p>${tr("가격 제보는 아이템 시세 페이지에서 직접 남긴 기록이에요. 상점에서 확인된 매물은 매물 목록 탭에 있어요.", "Price reports are prices players entered on item pages. Listings seen in shops are in the Listings tab.")} <button type="button" class="btn ghost small-btn" data-view="listings">${tr("매물 목록 보기", "Open listings")}</button></p></div>`
        : data.rows.length ? listingTable(data.rows, { best: $("mb-list-sort").value === "price" && (data.page ?? 1) === 1 && new Set(data.rows.map((r) => r.item)).size === 1 }) : filterRecovery() || listingTable(data.rows);
    $("mb-pagination").innerHTML = pager(data, "main");
    if (p.has("stat")) $("mb-results").insertAdjacentHTML("afterbegin", `<div class="price-band-filter"><span>${esc(tr(`${OPT_LABEL[p.get("stat")]} ${p.get("val")} 옵션 매물만 보는 중`, `Showing ${OPT_LABEL[p.get("stat")]} ${p.get("val")} listings only`))}</span><button type="button" class="btn ghost small-btn" data-clear-opt>${tr("옵션 해제", "Clear option")}</button></div>`);
  } catch (e) {
    if (e.name !== "AbortError" && seq === listSeq) {
      $("mb-results").innerHTML =
        `<p role="alert">${T.failed}</p><button class="btn small-btn" data-retry-list>${T.retry}</button>`;
      $("mb-count").textContent = "";
      $("mb-pagination").innerHTML = "";
    }
  } finally {
    if (seq === listSeq) $("mb-results").setAttribute("aria-busy", "false");
  }
}
// A search answers "what does it cost" before the listings: up to four matching items with their asking median, lowest
// ask and how many are on sale, each opening its seller list.
function renderSummary() {
  const box = $("mb-summary"), q = $("mk-q").value.trim();
  const rows = view === "listings" && q && catalog
    ? catalogRows(items, catalog.items, { query: searchParts().name ?? q, category, sort: "active", favorites: null, npcSell }).filter((r) => (r.median != null || r.typical) && classOk(r)).slice(0, 4)
    : [];
  box.hidden = !rows.length;
  box.innerHTML = rows.map((r) => `<a class="mb-sum" href="?item=${r.id}" data-item="${r.id}" data-source="summary">${icon(r.id, 28)}<span class="mb-sum-name">${esc(itemName(r.id))}</span><strong>${money(r.median ?? r.typical)}</strong><small>${r.median != null ? `${tr("최저", "Low")} ${money(r.low)} · ${tr(`판매 ${r.open}건`, `${r.open} for sale`)}` : tr("대표 시세", "Typical")}</small></a>`).join("");
}
// The folded filter row says how many filters are on, and opens itself when a shared link arrives with some set.
function filterCount() {
  const on = [["mb-seller", ""], ["mb-channel", ""], ["mb-room", ""], ["mb-state", "open"], ["mb-list-sort", "recent"]].filter(([id, d]) => $(id).value !== d).length;
  $("mb-filter-count").textContent = on ? tr(`${on}개 적용 중`, `${on} on`) : tr("판매자 · 채널 · 방 · 상태 · 정렬", "Seller · channel · room · status · sort");
  if (on) $("mb-list-controls").open = true;
}
function renderMain() {
  if (!items.length) return;
  syncURL();
  $("mb-range").hidden = view === "items" || (view === "listings" && $("mb-state").value === "open");
  filterCount();
  renderSummary();
  view === "items" ? renderDirectory() : renderRecords();
}
function setView(next, keepPage = false) {
  view = next;
  if (!keepPage) page = 1;
  listSeq++;
  listAbort?.abort();
  document.querySelectorAll("[data-view]").forEach((b) => {
    const on = b.dataset.view === view;
    b.setAttribute("aria-selected", on);
    b.tabIndex = on ? 0 : -1;
  });
  $("mb-browser").setAttribute("aria-labelledby", "mb-tab-" + view);
  $("mb-item-controls").hidden = view !== "items";
  $("mb-list-controls").hidden = view !== "listings";
  $("mb-list-refresh").hidden = view !== "listings";
  $("mb-report-controls").hidden = view !== "reports";
  $("mb-range").hidden = view === "items";
  $("mb-list-note").textContent =
    view === "reports"
      ? tr(
          "판매자·위치가 없는 가격 제보예요. 방문 가능한 상점 매물과 구분해서 보여 줍니다.",
          "Price reports without seller/location details are separate from visitable shop listings.",
        )
      : view === "items"
        ? tr(
            "아이템을 누르면 판매자별 가격과 위치가 나와요.",
            "Select an item for prices and shop locations.",
          )
        : tr(
            "기본은 최근 24시간에 판매 중으로 확인된 매물이에요. 상태를 ‘전체 기록’으로 바꾸면 7·30일 기록을 모두 페이지별로 볼 수 있어요. 표시 가격은 판매자가 부른 가격이며 실제 거래가가 아니에요.",
            "By default: listings seen for sale in the last 24 hours. Switch Status to “All records” to page through 7 or 30 days.",
          );
  syncURL();
  renderMine();
  renderMain();
}
const selectLocation = (type, value) =>
  `<option value="">${type === "channel" ? T.filterChannel : T.filterRoom}</option>${Array.from({ length: 40 }, (_, i) => `<option value="${i + 1}" ${String(i + 1) === String(value) ? "selected" : ""}>${type === "channel" ? "CH" : "FM"} ${i + 1}</option>`).join("")}${type === "channel" ? "" : `<option value="${KERNING}" ${String(KERNING) === String(value) ? "selected" : ""}>${placeLabel(KERNING, ko)}</option>`}`;
function detailPanels() {
  for (const key of ["listings", "charts"]) {
    $("mb-detail-" + key).hidden = detailTab !== key;
    const button = document.querySelector(`[data-detail-tab="${key}"]`);
    button?.setAttribute("aria-selected", detailTab === key);
    if (button) button.tabIndex = detailTab === key ? 0 : -1;
  }
}
async function loadItem(id, { reset = true, source = "list" } = {}) {
  const it = byId.get(id);
  if (!it) return;
  const changed = selected !== id;
  selected = id;
  if (exactSelection && exactSelection.item !== id) exactSelection = null;
  if (changed) {
    pendingOpen = { id, source };
    rememberOpen(id);
  }
  const seq = ++detailSeq;
  detailAbort?.abort();
  detailAbort = new AbortController();
  chart?.destroy();
  chart = null;
  priceBand = null;
  if (reset || changed) {
    detailState = {
      state: "open",
      // Newest listings first (2026-11-14, user request): what was just put up is what a buyer can still catch.
      // The cheapest stays one choice away in the sort menu.
      sort: (fromAlert = false, "recent"),
      channel: "",
      room: "",
      seller: "",
      page: 1,
      opt: exactFor(id) ? null : optWanted,
      scroll: exactFor(id) ? "" : simpleWanted.scroll,
      gte: exactFor(id) ? "" : simpleWanted.gte,
    };
    simpleWanted = { scroll: "", gte: "" };
    detailTab = "listings";
  }
  syncURL();
  $("mk-detail").hidden = false;
  $("mb-workspace").classList.add("has-selection");
  renderDirectory();
  const s = hasOptionSelection(id) ? null : catalog?.items.find((x) => x.item === id),
    stats = detailPriceStats(s);
  // The item's own page (full view: chart, megaphones, listings, drops, quests) sits in the header, beside "copy link".
  const pageLink = !FIXED && D.itemPaths?.[id] ? `<a class="btn ghost small-btn mb-item-page" href="${esc(marketSharePath({ itemPath: D.itemPaths[id], opt: detailState.opt, opts: exactFor(id)?.filter }))}">${esc(D.itemLink)}</a>` : "";
  const studies = [];
  if ([1082000, 2040800, 2040801].includes(id)) studies.push(['work-gloves-buy-or-scroll', 'glove_study_from_market', tr('목장갑 직작 vs 완제품: 같은 옵션으로 계산한 손익', 'Work Gloves: buy or scroll? Costs for matching options')]);
  if ([2070001, 2070002, 2070003, 2070004, 2070005, 2070009, 2070010].includes(id)) studies.push(['throwing-star-budget', 'stars_from_market', tr('표창 예산표: 금비·토비·뇌전 몇 묶음을 살까요?', 'Star budget: how many Kumbi, Tobi or Steely sets?')]);
  if ([2000003, 2000004, 2000005, 2000006].includes(id)) studies.push(['potion-mp-cost', 'potions_from_market', tr('포션값 줄이기: 내 최대 MP에 맞는 회복 비용', 'Potion costs for your maximum MP')]);
  if (id === 2040801) studies.push(['glove-scroll-selling-price', 'selling_from_market', tr('장공 중급 판매 가격: 3,363건의 완료 비율과 경쟁 매물', 'Gloves Attack pricing: sold shares and competing listings')]);
  const studyLink = studies.length ? `<p class="muted note">${studies.map(([slug, feature, title]) => `<a href="/${ko ? 'ko' : 'en'}/guides/${slug}/" data-discover="${feature}">${title}</a>`).join(' · ')}</p>` : '';
  priceData = null;
  if ($("mb-alert")) $("mb-alert").hidden = true;
  fillItemInfo(id);
  fillMegaphones(id);
  panelWait();
  $("mk-detail").innerHTML =
    `<header class="mk-head">${icon(id, 36)}<div><h2>${esc(it.name)}</h2><small>${esc(it.en)}</small></div>${starButton(id, "mb-star-detail")}${pageLink}${D.sellUrl ? `<a class="btn ghost small-btn mb-sell-link" href="${esc(D.sellUrl)}?item=${id}" title="${tr("이 값에 올리면 팔릴지 보기", "See what price sells")}">${tr("팔릴 값", "What sells")}</a>` : ""}<button class="btn ghost small-btn" data-share-item="${id}" title="${tr("이 아이템 링크 복사", "Copy a link to this item")}">${tr("링크 복사", "Copy link")}</button><button class="btn ghost small-btn" data-close-item aria-label="${tr("상세 닫기", "Close details")}">×</button></header><p class="share-status mb-share-status" id="mb-share-status" role="status" aria-live="polite"></p><div class="mb-plus-save" id="mb-plus-save" hidden></div><div class="mb-wait" aria-hidden="true">${SK.history()}${SK.facts()}${SK.offers()}</div><section class="mb-alert" id="mb-alert" hidden></section><section class="mb-history" id="mb-history" aria-label="${tr("가격 한눈에 보기", "Price at a glance")}" aria-busy="true">${SK.history()}</section>${stats}<section class="mb-info mb-facts" id="mb-facts">${SK.facts()}</section>${changed || reset ? visitNote(id) : ""}
 ${studyLink}<div class="mb-tabs" role="tablist" aria-label="${tr("아이템 상세", "Item details")}"><button data-detail-tab="listings" role="tab" aria-selected="${detailTab === "listings"}" aria-controls="mb-detail-listings">${tr("판매 매물", "Shop listings")}</button><button data-detail-tab="charts" role="tab" aria-selected="${detailTab === "charts"}" aria-controls="mb-detail-charts">${tr("가격 추이·매물대", "Trends & depth")}</button></div>
 <div id="mb-detail-listings" role="tabpanel" aria-label="${tr("판매 매물", "Shop listings")}"><p class="muted note">${T.whereNote}</p><div id="md-exact-filter" class="mb-exact-filter" hidden></div><div class="mb-detail-filters"><label id="md-scroll-wrap" hidden>${tr("작", "Scrolls")}<select id="md-scroll"></select></label><label id="md-gte-wrap" hidden>${tr("능력치", "Stat")}<select id="md-gte"></select></label><label id="md-opt-wrap" hidden>${tr("주 능력치", "Main stat")}<select id="md-opt"></select></label><label>${tr("정렬", "Sort")}<select id="md-sort"><option value="price">${T.sortPrice}</option><option value="recent">${T.sortRecent}</option><option value="high">${tr("높은 가격순", "Highest price")}</option></select></label><label>${tr("상태", "Status")}<select id="md-state"><option value="open">${tr("판매 중 · 24h", "Asking · 24h")}</option><option value="all">${tr("전체 기록 · 7일", "All records · 7d")}</option><option value="sold">${tr("판매 완료 표시", "Marked sold")}</option><option value="stale">${tr("24시간 경과", "Over 24h old")}</option></select></label></div><div class="price-band-filter" id="md-price-band" hidden><span></span><button class="btn ghost small-btn" data-clear-band>${tr("가격대 해제", "Clear price band")}</button></div><p id="md-count" class="muted note" role="status"></p><div id="md-rows">${SK.offers()}</div><div id="md-pages" class="mb-pagination"></div></div>
 <div id="mb-detail-charts" role="tabpanel" aria-label="${tr("가격 추이와 매물대", "Trends and depth")}"><div id="mk-charts">${SK.block(260)}</div></div>
 <section class="mb-info" id="mb-info" aria-live="polite">${SK.block(90)}</section><section class="mb-megas" id="mb-megas" hidden></section>`;
  fillPlusSave(id);
  $("md-sort").value = detailState.sort;
  $("md-state").value = detailState.state;
  discordResult(id);
  detailPanels();
  // With both rails the panels can stack even on a desktop. Follow the actual grid layout.
  if (!FIXED && getComputedStyle($("mk-detail")).gridRowStart === "1") $("mk-detail").scrollIntoView({behavior:"smooth",block:"start"});
  loadDetailRows();
  $("md-opt").addEventListener("change", () => {
    const v = $("md-opt").value;
    detailState.opt = optWanted = v === "" ? null : Number(v);
    detailState.page = 1;
    syncURL();
    track("market_option_filter", { item_id: selected, value: v || "all", lang: D.lang });
    loadItem(id, { reset: false });
  });
  for (const key of ["scroll", "gte"])
    $("md-" + key).addEventListener("change", () => {
      detailState[key] = $("md-" + key).value;
      detailState.page = 1;
      syncURL();
      track("market_option_filter", { item_id: selected, value: `${key}:${detailState[key] || "all"}`, lang: D.lang });
      loadItem(id, { reset: false });
    });
  // Channel and room filters were dropped from the item panel (2026-11-15, owner): each card already shows both.
  for (const key of ["sort", "state"])
    $("md-" + key).addEventListener("change", () => {
      detailState[key] = $("md-" + key).value;
      detailState.page = 1;
      if (key === "state") {
        priceBand = null;
        chart?.clearBand();
      }
      loadDetailRows();
    });
  try {
    const hp = new URLSearchParams({ id });
    const exact = exactFor(id);
    if (exact) {
      if (!exact.filter) throw Error('Invalid option filter');
      hp.set('opts', exact.raw);
    } else if (detailState.opt != null) {
      await loadTips();
      if (seq !== detailSeq) return;
      const sf = statFilter([id], detailState.opt);
      if (!sf) throw Error('Invalid option filter');
      hp.set('stat', sf.key); hp.set('val', sf.value);
    }
    if (!exact) {
      if (detailState.scroll) hp.set('scroll', detailState.scroll);
      if (detailState.gte) hp.set('gte', detailState.gte);
    }
    const data = await get(`/market/history?${hp}`, detailAbort.signal);
    if (seq !== detailSeq) return;
    if (hasOptionSelection(id) && !data.filtered) throw Error('Option prices unavailable');
    priceData = data;
    if (!data.filtered) menuProfile.set(id, data.profile || []);
    drawMegaphones(id);
    if (data.filtered) $("mb-history").insertAdjacentHTML('afterend', detailPriceStats(data.summary, true));
    renderDaily();
    panelPart("history", id);
    // The alert form is open on every item (owner 2026-11-19: alerts were hidden behind a small button and barely used),
    // pre-filled with a price a quarter of today's listings beat. A message back from Discord keeps the box instead.
    if ((D.alerts || document.body.dataset.discordUrl) && !(discordReturn && discordReturn.item === id)) openAlert(id);
    if ((data.profile || []).some((r) => r.opts)) loadTips().then(() => { if (priceData === data) fillOptMenu(id); });
    // Consumables and cash items that no shop scan covers take their asking price from megaphones (/prices basis "mega").
    if (!data.filtered && !(data.profile || []).length) get(`/prices?ids=${id}`).then((p) => { if (priceData === data && p?.[id]?.mega) { data.megaAsk = p[id].mega; renderDaily(); } }).catch(() => null);
    // The cheap/typical/pricey tags need the typical range, which can arrive after the listing cards.
    if (lastOffers && $("md-rows")?.querySelector(".mb-offers")) $("md-rows").innerHTML = offerCards(lastOffers);
    const normalize = (rs) =>
      rs.map((r) => ({ ...r, sold: !!r.sold, t: parseUtc(r.seen) }));
    if ((data.profile || []).some((r) => r.opts)) await loadTips();
    if (seq !== detailSeq) return;
    // Unfiltered equipment charts show its clean copies; scrolled ones have their own view under "작".
    const basisRows = (rs) => (!data.filtered && isEquip(id) ? priceRows(id, rs || []) : rs || []);
    chart = mountMarketCharts($("mk-charts"), normalize(basisRows(data.rows)), {
      lang: D.lang,
      now: Date.parse(data.asOf),
      persistent: true,
      profileRows: normalize(basisRows(data.profile)),
      truncated: data.truncated,
      profileTruncated: data.profileTruncated,
      limit: data.limit,
      optBadge: (o) => optBadge(id, o, tips),
      onBand(band) {
        priceBand = band;
        if (band) {
          detailState.state = "open";
          detailState.channel = "";
          detailState.room = "";
          $("md-state").value = "open";
          detailTab = "listings";
          detailPanels();
        }
        detailState.page = 1;
        loadDetailRows();
      },
    });
  } catch (e) {
    if (e.name !== "AbortError" && seq === detailSeq) { $("mb-history").innerHTML = ""; panelPart("history", id); }
    if (e.name !== "AbortError" && seq === detailSeq)
      $("mk-charts").innerHTML =
        `<p>${T.failed}</p><button class="btn small-btn" data-refresh-item>${T.retry}</button>`;
  }
}
// "Updated 3 min ago (14:05)" for the parts that do not refresh by themselves (all listings, an item's listings): when this
// browser last fetched them, ticking every 15 s, next to a refresh button (2026-11-17, owner).
let listFetchedAt = 0, detailFetchedAt = 0;
const RELOAD_ICON = '<svg class="mb-reload-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3"/></svg>';
const fetchedLabel = (t) => {
  if (!t) return "";
  const m = Math.floor((Date.now() - t) / 60000), hm = new Date(t).toLocaleTimeString(ko ? "ko-KR" : "en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  return ko ? `마지막 갱신 ${m < 1 ? "방금" : `${m}분 전`} (${hm})` : `Updated ${m < 1 ? "just now" : `${m} min ago`} (${hm})`;
};
function paintFetched() {
  if ($("mb-list-at")) $("mb-list-at").textContent = fetchedLabel(listFetchedAt);
  if ($("md-at")) $("md-at").textContent = fetchedLabel(detailFetchedAt);
}
setInterval(paintFetched, 15000);
let detailListSeq = 0, lastStatTrack = "";
// The item panel's "옵션" menu: every main-stat value among the item's open listings with options (from the price
// profile), best first, with its roll word and count ("53 · ▲ 1상 (18)"), plus the URL's value if none is listed now.
function fillOptMenu(id) {
  const sel = $("md-opt"), key = statKeyOf(id);
  if (!sel) return;
  paintExactFilter(id);
  fillSimpleMenus(id);
  if (exactFor(id)) { $("md-opt-wrap").hidden = true; return; }
  const counts = new Map();
  if (key) for (const r of priceData?.profile || []) { const v = r.opts?.stats?.[key]; if (v != null && !r.sold) counts.set(v, (counts.get(v) || 0) + 1); }
  if (detailState.opt != null && key) counts.set(detailState.opt, counts.get(detailState.opt) || 0);
  $("md-opt-wrap").hidden = !counts.size;
  const label = key ? OPT_LABEL[key] : "";
  sel.innerHTML = `<option value="">${tr(`모든 옵션`, `All options`)}</option>` + [...counts].sort((a, b) => b[0] - a[0]).map(([v, n]) => {
    const g = optBadge(id, { stats: { [key]: v } }, tips);
    return `<option value="${v}">${label} ${v}${g ? ` · ${g.text}` : ""} (${n})</option>`;
  }).join("");
  sel.value = detailState.opt ?? "";
}
// "작" and "능력치" menus: only choices that some open listing of this item has, with how many listings match.
function fillSimpleMenus(id) {
  const sc = $("md-scroll"), ge = $("md-gte");
  if (!sc || !ge) return;
  const off = !!exactFor(id) || !isEquip(id);
  const rows = (menuProfile.get(id) || priceData?.profile || []).filter((r) => r.opts && !r.sold);
  const scrolls = new Map();
  for (const r of rows) { const st = scrollState(r.opts), k = st === "clean" ? "clean" : r.opts.ups > 0 ? String(r.opts.ups) : null; if (k) scrolls.set(k, (scrolls.get(k) || 0) + 1); }
  if (detailState.scroll && !scrolls.has(detailState.scroll)) scrolls.set(detailState.scroll, 0);
  const scrollLabel = (k) => (k === "clean" ? tr("노작", "Clean (no scrolls)") : `+${k}`);
  sc.innerHTML = `<option value="">${tr("전체", "Any")}</option>` + [...scrolls].sort((a, b) => (a[0] === "clean" ? -1 : b[0] === "clean" ? 1 : Number(a[0]) - Number(b[0])))
    .map(([k, n]) => `<option value="${k}">${scrollLabel(k)} (${n})</option>`).join("");
  sc.value = detailState.scroll;
  $("md-scroll-wrap").hidden = off || !scrolls.size;
  // Per stat, every value seen as a threshold ("힘 5 이상"), counting the listings at or above it. The main stat first.
  const main = statKeyOf(id), keys = [...new Set([main, ...SIMPLE_STATS].filter(Boolean))];
  const groups = keys.map((k) => {
    const vals = rows.map((r) => r.opts.stats?.[k]).filter((v) => Number.isInteger(v) && v > 0).sort((a, b) => b - a);
    const distinct = [...new Set(vals)].slice(0, 8);
    if (distinct.length < 2 && !(detailState.gte || "").startsWith(k + ":")) return "";
    return `<optgroup label="${OPT_LABEL[k]}">${distinct.map((v) => `<option value="${k}:${v}">${OPT_LABEL[k]} ${v} ${tr("이상", "or more")} (${vals.filter((x) => x >= v).length})</option>`).join("")}</optgroup>`;
  }).join("");
  let extra = "";
  if (detailState.gte && !groups.includes(`value="${detailState.gte}"`)) { const [k, v] = detailState.gte.split(":"); extra = `<option value="${detailState.gte}">${OPT_LABEL[k]} ${v} ${tr("이상", "or more")}</option>`; }
  ge.innerHTML = `<option value="">${tr("조건 없음", "Any")}</option>${extra}${groups}`;
  ge.value = detailState.gte;
  $("md-gte-wrap").hidden = off || !(groups || extra);
}
async function loadDetailRows() {
  if (!selected) return;
  // A value search ("48슬레인") needs the gear's base stats to know which stat the number is; an item opened straight
  // from a link can get here before they load.
  if (!tips && detailState.opt != null) {
    const want = selected;
    await loadTips();
    if (want !== selected) return;
  }
  const id = selected,
    seq = ++detailListSeq,
    p = new URLSearchParams({ item: id, ...detailState, limit: 30, days: 7 });
  if (priceBand) {
    p.set("min", priceBand.from);
    p.set("max", priceBand.to);
    p.set("since", new Date(priceBand.fromTime).toISOString());
  }
  p.delete("opt");
  for (const k of ["scroll", "gte"]) if (!p.get(k)) p.delete(k);
  const exact = exactFor(id);
  if (exact) { p.delete("scroll"); p.delete("gte"); }
  fillOptMenu(id);
  if (exact && !exact.filter) {
    $("md-rows").textContent = tr("올바르지 않은 옵션 조건으로 매물을 조회할 수 없어요.", "Cannot load listings with an invalid option filter.");
    $("md-rows").setAttribute("aria-busy", "false");
    $("md-count").textContent = "";
    $("md-pages").innerHTML = "";
    panelPart("rows", id);
    return;
  }
  if (exact) p.set("opts", exact.raw);
  const sf = exact ? null : statFilter([id], detailState.opt);
  if (sf) {
    p.set("stat", sf.key);
    p.set("val", sf.value);
  }
  $("md-rows").setAttribute("aria-busy", "true");
  document.querySelector("[data-refresh-detail]")?.classList.add("is-busy");
  // First load shows placeholder rows; a filter change keeps the old rows (dimmed by aria-busy) until the new ones arrive.
  if (!$("md-rows").children.length) $("md-rows").innerHTML = SK.offers();
  if (!$("md-count").textContent) $("md-count").innerHTML = SK.line("40%", 11);
  $("md-price-band").hidden = !priceBand;
  $("md-price-band").querySelector("span").textContent = priceBand?.label || "";
  try {
    const data = await get("/market/listings?" + p);
    if (seq !== detailListSeq || id !== selected) return;
    if (detailState.page > 1 && detailState.page > data.pages) {
      detailState.page = Math.max(1, data.pages);
      return loadDetailRows();
    }
    detailFetchedAt = Date.now();
    $("md-count").innerHTML = `<span>${listingTotal(data, true)}</span><span class="mb-fetched" id="md-at">${fetchedLabel(detailFetchedAt)}</span><button type="button" class="mb-reload" data-refresh-detail>${RELOAD_ICON}${tr("새로고침", "Refresh")}</button>`;
    const delay = delayNote(data);
    if (delay) $("md-count").append(delay);
    $("md-rows").innerHTML = exact && !data.rows.length
      ? `<p class="market-empty">${tr("같은 옵션으로 확인된 매물이 없어요. 다른 옵션도 보려면 위의 옵션 필터를 해제해 주세요.", "No listings with these observed options. Clear the option filter above to see other options.")}</p>`
      : offerCards(data.rows, Boolean(priceBand || detailState.channel || detailState.room || detailState.seller || detailState.opt != null || detailState.scroll || detailState.gte || detailState.state !== "open"));
    panelPart("rows", id);
    $("md-pages").innerHTML = pager(data, "detail");
    if (sf && lastStatTrack !== `${id}:${sf.value}`) {
      lastStatTrack = `${id}:${sf.value}`;
      track("market_stat_search", { item_id: id, stat: sf.key, value: sf.value, results: data.total, lang: D.lang });
    }
    // One event per item opened (not per filter change, page or refresh): the detail loaded and showed its listings.
    if (pendingOpen?.id === id) {
      track("market_item", { item_id: id, listings: data.total, result: data.total ? "ok" : "empty", interaction_source: pendingOpen.source, lang: D.lang });
      pendingOpen = null;
    }
  } catch {
    if (seq === detailListSeq && id === selected) {
      panelPart("rows", id);
      $("md-rows").innerHTML =
        `<p>${T.failed}</p><button class="btn small-btn" data-retry-detail>${T.retry}</button>`;
      $("md-count").textContent = "";
      if (pendingOpen?.id === id) {
        track("market_item", { item_id: id, result: "error", interaction_source: pendingOpen.source, lang: D.lang });
        pendingOpen = null;
      }
    }
  } finally {
    if (seq === detailListSeq && id === selected)
      $("md-rows").setAttribute("aria-busy", "false");
  }
}
async function showShop(seller, channel, room, shopPage = 1) {
  const seq = ++shopSeq;
  shopContext = { seller, channel, room, page: shopPage };
  const dialog = $("mb-shop");
  $("mb-shop-body").innerHTML =
    `<header class="mk-head"><div><h2 id="mb-shop-title">${esc(seller)}</h2><p>CH ${channel} · ${placeLabel(Number(room), ko)} · <a href="../../shop/?n=${encodeURIComponent(seller)}" data-shop-page>${tr("상점 페이지", "Shop page")} ↗</a></p></div><button class="btn ghost small-btn" data-close-shop aria-label="${tr("상점 닫기", "Close shop")}">×</button></header><p class="muted note">${tr("이 위치의 상점에서 확인한 판매 매물이에요.", "Asking listings recorded for this shop and location.")}</p><p id="mb-shop-count"></p><div id="mb-shop-rows">${T.loading}</div><div id="mb-shop-pages" class="mb-pagination"></div>`;
  dialog.setAttribute("aria-labelledby", "mb-shop-title");
  if (!dialog.open) dialog.showModal();
  try {
    const data = await get(
      "/market/listings?" +
        new URLSearchParams({
          seller,
          channel,
          room,
          exact: 1,
          state: "open",
          sort: "price",
          limit: 50,
          page: shopPage,
        }),
    );
    if (seq !== shopSeq || !dialog.open) return;
    $("mb-shop-count").textContent = tr(
      `판매 매물 ${data.total}건`,
      `${data.total} asking listings`,
    );
    if (data.rows?.some((r) => r.opts)) await loadTips();
    if (seq !== shopSeq || !dialog.open) return;
    lastShopRows = data.rows;
    $("mb-shop-rows").innerHTML = listingTable(data.rows, {
      shopButtons: false,
    });
    $("mb-shop-pages").innerHTML = pager(data, "shop");
  } catch {
    if (seq === shopSeq && dialog.open)
      $("mb-shop-rows").innerHTML =
        `<p>${T.failed}</p><button class="btn small-btn" data-retry-shop>${T.retry}</button>`;
  }
}
// The catalog is the slowest call (the API answers from the US), so the last copy is kept in this browser and drawn at
// once on the next visit while the fresh one loads; the first request also starts before the item names have arrived.
const CATALOG_KEY = "gms-market-catalog";
let catalogFetch = get("/market/catalog").catch(() => null);
function cachedCatalog() {
  try {
    const c = JSON.parse(localStorage.getItem(CATALOG_KEY) || "null");
    return c && Date.now() - Date.parse(c.asOf) < 6 * 3600000 ? c : null;
  } catch { return null; }
}
async function refresh() {
  if (refreshing || document.hidden) return;
  refreshing = true;
  try {
    const pending = catalogFetch || get("/market/catalog");
    catalogFetch = null;
    // First draw from the saved copy while the network answers.
    if (!catalog) {
      const saved = cachedCatalog();
      if (saved) { catalog = saved; if (view === "items") renderDirectory(); }
    }
    const fresh = await pending;
    if (!fresh) throw Error("catalog");
    catalog = fresh;
    try { localStorage.setItem(CATALOG_KEY, JSON.stringify(fresh)); } catch {}
    // The item panel's scroll and comparison prices come from the catalog; redraw them once it is in.
    if (selected && !$("mb-info")?.dataset.priced) fillItemInfo(selected);
    for (const k of ["open", "shops", "items", "records"])
      $("mk-stat-" + k).textContent = money(catalog.stats[k]);
    // The time goes in as a variable so derived locales match their translation key.
    $("mk-status").textContent = ko
      ? `목록 기준 ${clock(Date.parse(catalog.asOf))} · 5분마다 확인`
      : tx("Directory as of {at} · checks every 5 min", { at: clock(Date.parse(catalog.asOf)) });
    if (view === "items") renderDirectory();
    else renderSummary();
    refreshVisiblePriceBadges();
  } catch {
    $("mk-status").textContent = catalog ? T.staleData : T.failed;
    if (!catalog) {
      $("mb-results").innerHTML = `<p>${T.failed}</p>`;
      $("mb-results").setAttribute("aria-busy", "false");
    }
  } finally {
    refreshing = false;
  }
}

function refreshVisiblePriceBadges() {
  refreshListingPriceBadges($("mb-results"), lastRecords, catalog, ko);
  refreshListingPriceBadges($("mb-shop-rows"), lastShopRows, catalog, ko);
  refreshListingPriceBadges($("md-rows"), lastOffers, catalog, ko, {
    rowSelector: '.mb-offers > .mb-offer', priceSelector: '.mb-offer-tag',
  });
}
function changedSearch() {
  page = 1;
  optWanted = searchParts().value;
  clearTimeout(debounce);
  if (view === "items") renderMain();
  else debounce = setTimeout(renderMain, 250);
}
// 머쉬AI in the market search (owner 2026-12-15 "시세쪽 검색도 홈 검색이랑 동일 컴포넌트"): the same switch as the home
// hero; it shares its on/off with home and the header search. On: Enter asks Mushie AI (answer box under the search) and
// typing stops filtering the list. ask-box.js loads on first use.
const mkAsk = document.querySelector("[data-mk-ask]");
let askMod;
const askBox = async () => (askMod ||= await import("./ask-box.js"));
const mkAskOn = () => !!mkAsk?.checked;
if (mkAsk) {
  const input = $("mk-q"), out = document.querySelector("[data-mk-ask-out]"), left = document.querySelector("[data-mk-ask-left]"), ph = input.placeholder;
  const set = async (on, byUser) => {
    mkAsk.checked = on;
    input.placeholder = on ? input.dataset.aiPh : ph;
    input.enterKeyHint = on ? "send" : "search";
    input.form.querySelector(".ask-send").hidden = !on;
    $("mb-clear-search").hidden = on;
    input.closest(".mb-search")?.classList.toggle("mk-ai", on);
    if (on) {
      if (input.value) { input.value = ""; changedSearch(); }
      const m = await askBox();
      m.setAiOn(true); m.tipSeen();
      m.showAllowance(left); m.restoreChat(out, input);
      if (byUser) input.focus();
    } else {
      out.hidden = true; left.hidden = true;
      if (byUser) (await askBox()).setAiOn(false);
    }
  };
  mkAsk.addEventListener("change", () => { set(mkAsk.checked, true); window.track?.("ask_switch", { page_type: "market", ui_value: mkAsk.checked ? "ai" : "search" }); });
  input.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (mkAsk.checked) (await askBox()).runAsk(input.value, out, left, "market", input);
  });
  try { if (localStorage.getItem("gms-ask-tab") === "ai") set(true); } catch {}
}
$("mk-q").addEventListener("input", () => { if (!mkAskOn()) changedSearch(); });
$("mk-q").addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    $("mk-q").value = "";
    changedSearch();
  }
});
$("mb-clear-search").addEventListener("click", () => {
  $("mk-q").value = "";
  changedSearch();
  $("mk-q").focus();
});
for (const id of [
  "mb-item-sort",
  "mb-favorites",
  "mb-channel",
  "mb-room",
  "mb-state",
  "mb-list-sort",
  "mb-days",
  "mb-report-kind",
  "mb-class",
])
  $(id).addEventListener("change", () => {
    page = 1;
    renderMain();
  });
$("mb-seller").addEventListener("input", changedSearch);
$("mk-retry").addEventListener("click", async () => {
  if (!items.length) return initialize();
  await refresh();
  if (view !== "items") renderMain();
  if (selected) loadItem(selected, { reset: false });
});
document.querySelector(".market-browser").addEventListener("click", (e) => {
  // A click anywhere on an item row opens it, not only on the name.
  const el = e.target.closest("button,a") || (!e.target.closest("input,select,label") && e.target.closest(".mb-catalog tbody tr, .mb-listings-table tbody tr")?.querySelector("a[data-item]"));
  if (!el) return;
  // 팔렸어요 / 취소 / 아직 있어요: one request each, then the row is redrawn in place from the answer.
  if (el.dataset.gone || el.dataset.goneUndo || el.dataset.goneHere) {
    e.preventDefault();
    e.stopPropagation();
    const mode = el.dataset.goneUndo ? "undo" : el.dataset.goneHere ? "here" : "gone";
    const id = Number(el.dataset.gone || el.dataset.goneUndo || el.dataset.goneHere), item = Number(el.dataset.goneItem);
    const cell = el.closest(".mb-gone-cell"), row = el.closest(".mb-offer, tr");
    el.disabled = true;
    fetch(`${D.api}/listings/gone`, { method: "POST", headers: { "Content-Type": "application/json", ...(globalThis.gmsAuth?.() || {}) }, body: JSON.stringify({ id, mode: mode === "gone" ? undefined : mode }) })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((res) => {
        if (mode === "gone") goneMine.add(id); else goneMine.delete(id);
        try { localStorage.setItem(GONE_KEY, JSON.stringify([...goneMine].slice(-300))); } catch (x) {}
        const n = res.n || 0;
        row?.classList.toggle("is-gone", mode === "gone" || n > 0);
        if (cell) cell.outerHTML = mode === "here" ? `<span class="mb-gone-cell"><span class="mb-gone-done">✓ ${tr("고마워요", "Thanks")}</span></span>` : goneCell({ id, item, goneN: n, goneAt: new Date().toISOString().slice(0, 19).replace("T", " ") });
        track(mode === "gone" ? "market_gone" : mode === "undo" ? "market_gone_undo" : "market_still_there", { item_id: item, reports: n });
      })
      .catch(() => { el.disabled = false; el.textContent = tr("다시 눌러 주세요", "Try again"); });
    return;
  }
  if (el.dataset.item) {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    $("mb-shop").close();
    // Where the visitor found the item: a saved list, a search result, or plain browsing.
    const source = el.dataset.source || (view === "items" && $("mb-favorites").checked ? "wishlist" : $("mk-q").value.trim() ? "search" : el.closest("#mk-detail") ? "detail" : "list");
    loadItem(Number(el.dataset.item), { source });
    return;
  }
  if (el.dataset.favorite) {
    const id = Number(el.dataset.favorite);
    const res = toggleWishlist(favorites, id);
    const status = $("mb-share-status") || $("mb-count");
    if (!res.ok) {
      if (status && res.reason === "full") status.textContent = tr(`관심 아이템은 ${WISHLIST_MAX}개까지 저장할 수 있어요. 다른 아이템을 먼저 빼 주세요.`, `The wishlist holds up to ${WISHLIST_MAX} items. Remove one first.`);
      return;
    }
    const saved = persist(WISHLIST_KEY, [...favorites]);
    if (status) status.textContent = !saved ? tr("이 브라우저에 저장할 수 없어서 새로고침하면 사라져요.", "This browser cannot store the list; it will be lost on reload.")
      : res.added ? tr("관심 아이템에 저장했어요. 홈의 ‘저장한 관심 아이템’에서 다시 볼 수 있어요. 이 브라우저에 저장되고, 디스코드로 로그인하면 다른 기기에서도 이어져요.", "Saved. Open My saved items on the home page to check it again. Saved in this browser; log in with Discord to keep it on your other devices too.")
      : tr("관심 아이템에서 뺐어요.", "Removed from saved items.");
    track(res.added ? "wishlist_add" : "wishlist_remove", { item_id: id, page_type: "market", storage: saved ? "ok" : "unavailable" });
    if (view === "items") renderDirectory();
    document.querySelectorAll(`[data-favorite="${id}"]`).forEach((b) => {
      b.setAttribute("aria-pressed", favorites.has(id));
      b.textContent = favoriteLabel(id, b.classList.contains("mb-star-detail"));
      b.title = favorites.has(id) ? tr("관심 아이템에서 빼기", "Remove from wishlist") : tr("관심 아이템에 넣기", "Add to wishlist");
    });
    renderMine();
    return;
  }
  if (el.hasAttribute("data-show-wishlist")) {
    $("mb-favorites").checked = true;
    page = 1;
    view === "items" ? renderMain() : setView("items");
    track("wishlist_open", { count: favorites.size, page_type: "market" });
    return;
  }
  if (el.dataset.forget) {
    const removed = el.dataset.forget === "all" ? recent.length : 1;
    recent = el.dataset.forget === "all" ? [] : removeRecent(recent, Number(el.dataset.forget));
    persist(RECENT_KEY, recent);
    track("recent_remove", { count: removed, page_type: "market" });
    renderMine();
    return;
  }
  if (el.dataset.shareItem) {
    const id = Number(el.dataset.shareItem);
    const url = shareUrl(marketSharePath({ fixed: FIXED, pathname: location.pathname, itemPath: D.itemPaths?.[id], marketPath: `/${D.lang}/tools/market/`, id, opt: detailState.opt, opts: exactFor(id)?.filter }), "market-item");
    copyText(url).then((ok) => {
      const status = $("mb-share-status");
      if (status) status.textContent = ok ? tr("링크를 복사했어요. 새 탭이나 다른 기기에서 같은 아이템이 열려요.", "Link copied. It opens the same item on any device.") : `${tr("복사하지 못했어요. 이 주소를 직접 복사해 주세요:", "Could not copy. Copy this address:")} ${url}`;
      track("share_copy", { page_type: "market", item_id: id, result: ok ? "ok" : "fail" });
    });
    return;
  }
  if (el.hasAttribute("data-reset-market-filters")) {
    const name = searchText();
    for (const [, id, def] of URL_FIELDS) $(id).value = def;
    $("mk-q").value = name;
    $("mb-favorites").checked = false;
    category = "all"; page = 1; optWanted = null;
    document.querySelectorAll("[data-category]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.category === "all"));
    closeItem(); setView("items");
    track("market_search_recover", { action: "clear_filters", search_term: name.slice(0, 40), lang: D.lang });
    return;
  }
  if (el.hasAttribute("data-clear-search")) {
    $("mk-q").value = "";
    changedSearch();
    $("mk-q").focus();
    return;
  }
  if (el.dataset.view) {
    setView(el.dataset.view);
    return;
  }
  if (el.dataset.category) {
    category = el.dataset.category;
    page = 1;
    document
      .querySelectorAll("[data-category]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", b.dataset.category === category),
      );
    renderMain();
    return;
  }
  if (el.hasAttribute("data-clear-exact-options")) {
    exactSelection = null;
    detailState.opt = optWanted = null;
    detailState.scroll = detailState.gte = "";
    detailState.page = 1;
    syncURL();
    return loadItem(selected, { reset: false });
  }
  if (el.hasAttribute("data-close-item")) return closeItem();
  if (el.dataset.detailTab) {
    detailTab = el.dataset.detailTab;
    detailPanels();
    return;
  }
  if (el.hasAttribute("data-refresh-list")) { track("market_refresh", { scope: "listings" }); return renderRecords(); }
  if (el.hasAttribute("data-refresh-detail")) { track("market_refresh", { scope: "detail", item_id: selected }); return loadDetailRows(); }
  if (el.hasAttribute("data-refresh-item"))
    return loadItem(selected, { reset: false });
  if (el.dataset.shop)
    return showShop(el.dataset.shop, el.dataset.ch, el.dataset.room);
  if (el.hasAttribute("data-close-shop")) return $("mb-shop").close();
  if (el.hasAttribute("data-retry-shop"))
    return showShop(
      shopContext.seller,
      shopContext.channel,
      shopContext.room,
      shopContext.page,
    );
  if (el.hasAttribute("data-retry-list")) return renderRecords();
  if (el.hasAttribute("data-retry-detail")) return loadDetailRows();
  if (el.hasAttribute("data-clear-opt")) {
    optWanted = null;
    syncURL();
    return renderMain();
  }
  if (el.hasAttribute("data-clear-band")) {
    priceBand = null;
    chart?.clearBand();
    return loadDetailRows();
  }
  if (el.dataset.page) {
    const n = Number(el.dataset.page);
    if (el.dataset.scope === "detail") {
      detailState.page = n;
      loadDetailRows();
      $("md-rows").scrollIntoView({ block: "start" });
    } else if (el.dataset.scope === "shop")
      showShop(shopContext.seller, shopContext.channel, shopContext.room, n);
    else {
      page = n;
      renderMain();
      $("mb-results").scrollIntoView({ block: "start" });
    }
  }
});
document.querySelector(".market-browser").addEventListener("keydown", (e) => {
  const list = e.target.closest('[role="tablist"]');
  if (!list) return;
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  const tabs = [...list.querySelectorAll('[role="tab"]')],
    index = tabs.indexOf(document.activeElement);
  if (index < 0) return;
  e.preventDefault();
  const next =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? tabs.length - 1
        : (index + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) %
          tabs.length;
  tabs[next].click();
  tabs[next].focus();
});
$("mb-shop").addEventListener("click", (e) => {
  if (e.target === $("mb-shop")) $("mb-shop").close();
});
// What the item is and where it comes from, under the price: requirements and stats, NPC price, quest rewards and the
// monsters that drop it (the same data file as the hover cards, loaded once).
let tips = null;
const loadTips = () => loadOptTips().then((d) => (tips = d));
// What an NPC shop pays for one (game data; 0 when unknown or not loaded yet), and how that compares with the market.
const npcSell = (id) => tips?.items?.[id]?.[9] || 0;
// basis: which market price was compared (today's asking median or the reference "typical" price), named in the text.
function npcNote(id, price, basis = "") {
  const sell = npcSell(id);
  if (!sell || !price) return "";
  const pct = Math.round(((sell - price) / price) * 100);
  const what = basis || tr("시세", "market");
  return sell >= price
    ? tr(`NPC 상점이 시세보다 ${pct}% 더 줘요 (${what} ${nf.format(price)} · NPC ${nf.format(sell)})`, `An NPC shop pays ${pct}% more than the market (${what} ${nf.format(price)} · NPC ${nf.format(sell)})`)
    : tr(`NPC 상점가가 시세의 ${Math.round((sell / price) * 100)}%예요. 올려 두는 수고를 생각하면 NPC가 나아요`, `An NPC shop pays ${Math.round((sell / price) * 100)}% of the market price; selling there saves the listing`);
}
// The NPC price under the price headline: always shown as the floor not to list below, and called out when an NPC
// shop pays about as much as players do (the market price is the catalog's, as in the list).
function npcLine(id, fallback) {
  const sell = npcSell(id);
  // Cash items cannot go to an NPC at all; say so instead of leaving the line out (owner 2026-12-05: "싹다 나오게").
  if (!sell) return tips?.items?.[id]?.[14] ? `<p class="mb-npc">${tr("상점 판매가", "NPC buys for")} <b>${tr("NPC에 못 팔아요", "cannot be sold")}</b> ${tr("(캐시 아이템)", "(cash item)")}</p>` : "";
  const c = priceData?.filtered ? null : catalog?.items.find((r) => r.item === id);
  const price = refPrice(c) ?? fallback;
  const basis = c?.median != null ? tr("판매가 중앙값", "asking median") : c?.typical ? tr("대표 시세", "typical price") : tr("판매가", "asking price");
  // The NPC price itself is always in the line, also when the NPC is the better deal (it only said "96%" before).
  if (npcBetter(sell, price)) return `<p class="mb-npc good">${tr("상점 판매가", "NPC buys for")} <b>${nf.format(sell)}</b> ${tr("메소", "mesos")} · <b>${tr("NPC에 파는 게 이득", "Better sold to an NPC")}</b><small>${esc(npcNote(id, price, basis))}</small></p>`;
  const pct = price ? (sell / price) * 100 : null;
  // Far below the market (scrolls, gear) the NPC price is a footnote; near it, it is the floor not to list below.
  if (pct == null || pct < 10) return `<p class="mb-npc">${tr("상점 판매가", "NPC buys for")} <b>${nf.format(sell)}</b> ${tr("메소", "mesos")}</p>`;
  return `<p class="mb-npc">${tr("상점 판매가", "NPC buys for")} <b>${nf.format(sell)}</b> ${tr("메소", "mesos")} · ${tr(`시세의 ${Math.round(pct)}%`, `${Math.round(pct)}% of market`)}<small>${tr("이보다 싸게 올리면 NPC에 파는 게 나아요", "Listing below this earns less than an NPC")}</small></p>`;
}
// Up to three monster sprites that drop an item, for the catalog's source column (like the hover cards' drop list).
const dropIcons = (id) => {
  const t = tips?.items?.[id];
  const ids = (t?.[11] || []).filter((m) => tips.mobs[m]);
  if (!ids.length) return "";
  const more = t[12] - Math.min(3, ids.length);
  return `<span class="mb-src-mobs">${ids.slice(0, 3).map((m) => `<img src="${document.body.dataset.sprites}${m}.gif" width="26" height="26" alt="${esc(ko ? tips.mobs[m][0] : tips.mobs[m][1])}" title="${esc(ko ? tips.mobs[m][0] : tips.mobs[m][1])} Lv. ${tips.mobs[m][2]}" loading="lazy">`).join("")}${more > 0 ? `<small>+${more}</small>` : ""}</span>`;
};
const TIP_INC = { PAD: () => tr("공격력", "Weapon attack"), MAD: () => tr("마력", "Magic attack"), STR: () => tr("힘", "STR"), DEX: () => tr("덱", "DEX"), INT: () => tr("인", "INT"), LUK: () => tr("럭", "LUK"),
  MHP: () => "HP", MMP: () => "MP", PDD: () => tr("물리 방어력", "Weapon defense"), MDD: () => tr("마법 방어력", "Magic defense"), ACC: () => tr("명중률", "Accuracy"),
  EVA: () => tr("회피율", "Avoidability"), Speed: () => tr("이동속도", "Speed"), Jump: () => tr("점프력", "Jump") };
const TIP_JOBS = [[1, () => tr("전사", "Warrior")], [2, () => tr("마법사", "Magician")], [4, () => tr("궁수", "Bowman")], [8, () => tr("도적", "Thief")]];
// For equipment: the scrolls that go on it (success rates and current price, by stat) and nearby items of the same type
// to compare (level, main stats, price), like NiaDB's item page. All from the hover-card data and the catalog.
const EQUIP_SCROLL_SLOT = { Hat: "Helmet", Top: "Topwear", Bottom: "Bottomwear", Glove: "Gloves", "One-Handed Blunt Weapon": "One-Handed BW", "Two-Handed Blunt": "Two-Handed BW", "Pole Arm": "Polearm" };
const TIERS = [["Lesser", () => tr("하급", "Lesser")], ["Intermediate", () => tr("중급", "Intermediate")], ["Greater", () => tr("상급", "Greater")], ["Chaos", () => tr("혼돈", "Chaos")]];
function equipExtras(id, data) {
  const me = data.items[id];
  const [, , , sub, lv] = me;
  const priceOfItem = (x) => { const c = catalog?.items.find((r) => r.item === x); return c ? c.median ?? c.typical : null; };
  const slot = EQUIP_SCROLL_SLOT[sub] || sub;
  const groups = new Map();
  for (const [sid, t] of Object.entries(data.items)) {
    if (t[2] !== "Use" || !t[10] || t[3] !== slot) continue;
    const m = /^(.*) Scroll: (\w+)$/.exec(t[1]);
    if (!m) continue;
    const stat = m[1].split(" ").slice(slot.split(" ").length).join(" ") || m[1];
    (groups.get(stat) || groups.set(stat, []).get(stat)).push({ id: Number(sid), tier: m[2], t });
  }
  const scrolls = [...groups].map(([stat, list]) => `<li><strong>${esc(stat)}</strong>${TIERS.map(([k, label]) => list.find((x) => x.tier === k)).filter(Boolean).map((x) => { const p = priceOfItem(x.id); const tier = TIERS.find(([k]) => k === x.tier)[1](); return `<a href="?item=${x.id}" data-item="${x.id}">${tier} +${x.t[10][0]} · ${x.t[10][1]}%${p ? ` <b>${kmoney(p)}</b>` : ""}</a>`; }).join("")}</li>`).join("");
  const near = Object.entries(data.items).filter(([sid, t]) => t[2] === "Equip" && t[3] === sub && Number(sid) !== id && Math.abs((t[4] || 0) - (lv || 0)) <= 10)
    .sort((a, b) => Math.abs(a[1][4] - lv) - Math.abs(b[1][4] - lv) || a[1][4] - b[1][4]).slice(0, 6);
  const statLine = (t) => Object.entries(t[7] || {}).slice(0, 3).map(([k, v]) => `${TIP_INC[k] ? TIP_INC[k]() : esc(k)} +${v}`).join(" · ");
  const compare = near.length ? `<h3>${tr("비슷한 장비 비교", "Compare similar gear")}</h3><ul class="mb-near">${[[String(id), me], ...near].sort((a, b) => a[1][4] - b[1][4]).map(([sid, t]) => { const p = priceOfItem(Number(sid)); return `<li${Number(sid) === id ? ' class="me"' : ""}><a href="?item=${sid}" data-item="${sid}"><img src="https://maplestory.io/api/MCW/1.2/item/${sid}/icon" width="26" height="26" alt="" loading="lazy"><span>${esc(ko && t[0] ? t[0] : t[1])}<small>Lv. ${t[4] || 0} · ${statLine(t) || "—"}</small></span><b>${p ? kmoney(p) : "—"}</b></a></li>`; }).join("")}</ul>` : "";
  return `${scrolls ? `<h3>${tr("이 장비에 쓰는 주문서", "Scrolls for this item")}${me[8] ? ` <small>${tr(`업그레이드 ${me[8]}번`, `${me[8]} slots`)}</small>` : ""}</h3><ul class="mb-scrolls">${scrolls}</ul>` : ""}${compare}`;
}
async function fillItemInfo(id) {
  const data = await loadTips();
  // Option chips compare with base stats from this data; redraw listings that arrived before it.
  if (lastOffers?.some((r) => r.opts) && $("md-rows")?.querySelector(".mb-offers")) $("md-rows").innerHTML = offerCards(lastOffers);
  const box = $("mb-info");
  const t = data?.items?.[id];
  if (!box || selected !== id) return;
  // No game data for this item: drop the placeholders instead of leaving them grey.
  if (!t) {
    box.innerHTML = "";
    if ($("mb-facts")) $("mb-facts").innerHTML = "";
    return;
  }
  const [, , cat, , lv, job, req, inc, slots, sell, scroll, drops, dropN, questN] = t;
  const exact = exactFor(id);
  const facts = [];
  if (scroll) facts.push(`${tr("성공률", "Success")} ${scroll[1]}%${scroll[2] ? ` · ${tr("실패 시 파괴", "Boom on fail")} ${scroll[2]}%` : ""}`);
  if (cat === "Equip") {
    const jobs = TIP_JOBS.filter(([b]) => job & b).map(([, n]) => n()).join(", ") || tr("모든 직업", "All classes");
    facts.push(`${lv ? `Lv. ${lv} · ` : ""}${esc(jobs)}`);
    const REQ = { str: tr("힘", "STR"), dex: tr("덱", "DEX"), int: tr("인", "INT"), luk: tr("럭", "LUK") };
    const reqs = Object.entries(req || {}).filter(([k]) => REQ[k]).map(([k, v]) => `${REQ[k]} ${v}`).join(" · ");
    if (reqs) facts.push(reqs);
    if (slots && !exact) facts.push(`${tr("업그레이드 가능 횟수", "Upgrade slots")} ${slots}`);
  }
  // Stats apply to throwing stars and bullets too, not just equipment.
  if (exact) {
    facts.push(`<strong>${tr("선택한 아이템 옵션", "Selected item options")}</strong>`);
    if (exact.filter) {
      const parts = optionParts(exact.filter, ko);
      if (exact.filter.ups != null) parts.push(tr(`성공한 강화 ${exact.filter.ups}`, `Successful upgrades ${exact.filter.ups}`));
      facts.push(esc(parts.join(" · ")));
    } else facts.push(tr("옵션 조건을 확인할 수 없어요.", "These option values could not be verified."));
  } else {
    const st = Object.entries(inc || {}).map(([k, v]) => `${TIP_INC[k] ? TIP_INC[k]() : esc(k)} +${v}`).join(" · ");
    if (st) facts.push(`${tr("기본 능력치", "Base stats")} · ${st}`);
  }
  // The NPC price sits under the price headline (npcLine); draw it there now if prices arrived before this data.
  if (sell && priceData && !$("mb-history")?.querySelector(".mb-npc")) renderDaily();
  const mobs = (drops || []).filter((m) => data.mobs[m]);
  const mobLink = (m) => `/${D.lang}/monsters/${m}/`;
  const sprites = document.body.dataset.sprites;
  if (catalog) box.dataset.priced = "1";
  // Item facts stay under the price; drops and quest rewards sit below the listings.
  const factBox = $("mb-facts");
  if (factBox) factBox.innerHTML = facts.length ? `<p class="mb-info-facts">${facts.map((f) => `<span>${f}</span>`).join("")}</p>` : "";
  box.innerHTML = `<h3>${tr("드랍하는 몬스터", "Dropped by")} <small>${dropN ? tr(`${dropN}마리`, `${dropN}`) : ""}</small></h3>
${mobs.length ? `<ul class="mb-drops">${mobs.map((m) => { const x = data.mobs[m]; return `<li><a href="${mobLink(m)}"><img src="${sprites}${m}.gif" width="36" height="36" alt="" loading="lazy"><span>${esc(ko ? x[0] : x[1])}</span><small>Lv. ${x[2]}${x[7] ? ` <b class="mb-boss">${tr("보스", "BOSS")}</b>` : ""}</small></a></li>`; }).join("")}</ul>${dropN > mobs.length ? `<p class="muted note">${tr(`외 ${dropN - mobs.length}마리는 아이템 페이지에서 볼 수 있어요.`, `${dropN - mobs.length} more on the item page.`)}</p>` : ""}` : `<p class="muted note">${tr("지금 열린 맵의 몬스터는 이 아이템을 드랍하지 않아요.", "No monster on an open map drops this item.")}</p>`}
${cat === "Equip" ? equipExtras(id, data) : ""}
${data.quests?.[id]?.length ? `<h3>${tr("퀘스트 보상", "Quest reward")} <small>${tr(`${questN}개`, `${questN}`)}</small></h3><ul class="mb-quests">${data.quests[id].map(([p, name, lv]) => `<li>${p ? `<a href="/${D.lang}${p}">${esc(name)}</a>` : esc(name)}${lv ? `<small>Lv. ${lv}+</small>` : ""}</li>`).join("")}</ul>` : ""}`;
}

// Price at a glance, always on view under the item name (modelled on MesoWatch): the typical range (25th to 75th
// percentile of today's open asks) set large, how many current listings sit below, inside and above it, and a chart of
// every listing seen (dots) over the daily typical-range band and median line. One axis, mesos; 7 days, 30 days or all.
const kmoney = (n) => (n == null ? "—" : ko ? (n >= 1e8 ? `${+(n / 1e8).toFixed(2)}억` : n >= 1e4 ? `${+(n / 1e4).toFixed(n >= 1e6 ? 0 : 1)}만` : nf.format(n)) : n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${+(n / 1e3).toFixed(1)}K` : nf.format(n));
const quant = (sorted, f) => sorted[Math.min(sorted.length - 1, Math.floor(f * (sorted.length - 1) + 0.5))];
let priceData = null, histRange = 7;
function renderDaily() {
  const box = $("mb-history");
  if (!box || !priceData) return;
  const { daily = [], rows = [] } = priceData;
  // Equipment without an option filter: the clean copies only, like every other price of it (assets/price-basis.js).
  const cleanBasis = !priceData.filtered && isEquip(priceData.item);
  const profile = cleanBasis ? priceRows(priceData.item, priceData.profile || []) : priceData.profile || [];
  const now = Date.parse(priceData.asOf) || Date.now();
  const open = profile.map((r) => r.price).filter((p) => p > 0).sort((a, b) => a - b);
  const lastDay = daily.filter((d) => d.p25 != null).at(-1);
  const megaAsk = priceData.filtered ? null : priceData.megaAsk || null;
  const useOpen = priceData.filtered ? open.length > 0 : open.length >= 4;
  const rangeLabel = priceData.filtered ? tr("동일 옵션 가격대", "Matching-option price range") : cleanBasis ? tr("노작 보통 가격대", "Typical range, clean copies") : tr("보통 가격대", "Typical range");
  const [r25, r75] = useOpen ? [quant(open, 0.25), quant(open, 0.75)] : lastDay ? [lastDay.p25, lastDay.p75] : [null, null];
  const below = open.filter((p) => p < r25).length, above = open.filter((p) => p > r75).length, inside = open.length - below - above;
  const head = r25 != null
    ? `<div class="mb-range"><span class="mb-range-label">${rangeLabel}</span><b>${kmoney(r25)}${r75 !== r25 ? ` – ${kmoney(r75)}` : ""}</b><small>${useOpen ? tr(`지금 판매 중 ${open.length}건 기준`, `from ${open.length} listings now`) : tr(`${lastDay.day.slice(5).replace("-", "/")} 기록 기준`, `from ${lastDay.day.slice(5).replace("-", "/")} records`)}</small></div>`
    : megaAsk
      ? `<div class="mb-range"><span class="mb-range-label">${tr("고확 호가", "Megaphone asking price")}</span><b>${kmoney(megaAsk.p25)}${megaAsk.p75 !== megaAsk.p25 ? ` – ${kmoney(megaAsk.p75)}` : ""}</b><small>${tr(`최근 7일 고확 ${megaAsk.n}건 기준 · 상점 매물은 아직 없어요`, `from ${megaAsk.n} megaphones in 7 days; no shop listings yet`)}</small></div>`
      : `<div class="mb-range"><span class="mb-range-label">${rangeLabel}</span><b>—</b><small>${priceData.filtered ? tr("동일 옵션 가격 데이터가 없어요", "No price data for these options") : tr("아직 기록이 부족해요", "Not enough records yet")}</small></div>`;
  // Where today's listings sit: a dot per listing on a price line with the typical range shaded.
  let dist = "";
  if (open.length >= 2) {
    const W = 600, H = 46, P = 10;
    const lo = quant(open, 0.03), hi = quant(open, 0.97) > lo ? quant(open, 0.97) : lo * 1.1 + 1;
    const x = (v) => P + ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (W - 2 * P);
    const stack = new Map();
    const dots = open.map((p) => { const cx = Math.round(x(p) / 6) * 6, k = stack.get(cx) || 0; stack.set(cx, k + 1); return `<circle cx="${cx}" cy="${30 - k * 6}" r="2.6" class="${p < r25 ? "lo" : p > r75 ? "hi" : "in"}"/>`; }).join("");
    dist = `<div class="mb-dist"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${tr("지금 매물 가격 분포", "Where current listings sit")}"><rect class="band" x="${x(r25)}" y="2" width="${Math.max(3, x(r75) - x(r25))}" height="34" rx="4"/>${dots}<line class="base" x1="${P}" x2="${W - P}" y1="36" y2="36"/><text x="${P}" y="${H - 1}">${kmoney(lo)}</text><text x="${W - P}" y="${H - 1}" text-anchor="end">${kmoney(hi)}</text></svg>
<p class="mb-dist-counts"><span class="lo">${tr(`싸게 ${below}건`, `${below} below`)}</span><span class="in">${tr(`보통 ${inside}건`, `${inside} in range`)}</span><span class="hi">${tr(`비싸게 ${above}건`, `${above} above`)}</span><small>${tr(`최저 ${kmoney(open[0])}`, `lowest ${kmoney(open[0])}`)}</small></p></div>`;
  }
  // History chart.
  const DAYMS = 86400000;
  const firstDay = daily.length ? Date.parse(`${daily[0].day}T00:00:00Z`) : now - 7 * DAYMS;
  const start = histRange === "all" ? firstDay : Math.max(firstDay, now - histRange * DAYMS);
  const W = 600, H = 190, L = 58, R = 10, Tp = 12, B = 22;
  const days = daily.filter((d) => Date.parse(`${d.day}T12:00:00Z`) >= start - DAYMS / 2 && d.median != null);
  const pts = rows.filter((r) => r.price > 0).map((r) => ({ t: Date.parse(`${String(r.seen).replace(" ", "T")}Z`), p: r.price, sold: !!r.sold })).filter((r) => r.t >= start);
  const all = [...days.flatMap((d) => [d.p25, d.p75, d.median]), ...pts.map((r) => r.p)].filter((v) => v != null).sort((a, b) => a - b);
  let chart = "";
  if (all.length >= 2 && (days.length >= 1 || pts.length >= 2)) {
    let lo = quant(all, 0.04), hi = quant(all, 0.96);
    if (hi <= lo) { hi = lo * 1.1 + 1; lo = lo * 0.9; }
    const pad = (hi - lo) * 0.08; lo = Math.max(0, lo - pad); hi += pad;
    const x = (t) => L + ((t - start) / Math.max(1, now - start)) * (W - L - R);
    const y = (v) => Tp + (1 - (v - lo) / (hi - lo)) * (H - Tp - B);
    const noon = (d) => Date.parse(`${d.day}T12:00:00Z`);
    // Band and line run only across consecutive days; a gap in collection breaks them.
    const runs = [];
    for (const d of days) (runs.length && noon(d) - noon(runs.at(-1).at(-1)) <= 2 * DAYMS ? runs.at(-1) : runs[runs.push([]) - 1]).push(d);
    const band = runs.map((r) => r.length > 1 ? `<path class="band" d="M${r.map((d) => `${x(noon(d)).toFixed(1)},${y(Math.min(hi, d.p75)).toFixed(1)}`).join("L")}L${[...r].reverse().map((d) => `${x(noon(d)).toFixed(1)},${y(Math.max(lo, d.p25)).toFixed(1)}`).join("L")}Z"/>` : `<rect class="band" x="${x(noon(r[0])) - 5}" y="${y(Math.min(hi, r[0].p75))}" width="10" height="${Math.max(2, y(Math.max(lo, r[0].p25)) - y(Math.min(hi, r[0].p75)))}"/>`).join("");
    const line = runs.map((r) => `<path class="med" d="M${r.map((d) => `${x(noon(d)).toFixed(1)},${y(Math.min(hi, Math.max(lo, d.median))).toFixed(1)}`).join("L")}"/>`).join("");
    const dots = pts.map((r) => r.p > hi ? `<path class="out" d="M${x(r.t).toFixed(1)},${Tp - 2}l-3,5h6z"/>` : r.p < lo ? `<path class="out" d="M${x(r.t).toFixed(1)},${H - B + 2}l-3,-5h6z"/>` : `<circle class="${r.sold ? "sale" : "ask"}" cx="${x(r.t).toFixed(1)}" cy="${y(r.p).toFixed(1)}" r="2.4"/>`).join("");
    const ticks = [lo + (hi - lo) * 0.1, (lo + hi) / 2, hi - (hi - lo) * 0.1];
    const dayTicks = [start, (start + now) / 2, now].map((t) => new Date(t).toLocaleDateString(D.lang, { month: "numeric", day: "numeric", ...TZ }));
    chart = `<svg class="mb-hist" viewBox="0 0 ${W} ${H}" role="img" aria-label="${tr("가격 추이", "Price history")}">${ticks.map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${kmoney(Math.round(v))}</text>`).join("")}
${band}${dots}${line}${days.map((d) => `<circle class="dm" cx="${x(noon(d)).toFixed(1)}" cy="${y(Math.min(hi, Math.max(lo, d.median))).toFixed(1)}" r="3.5"><title>${d.day.slice(5).replace("-", "/")} · ${tr("중앙값", "median")} ${money(d.median)} · ${tr("보통", "typical")} ${money(d.p25)}–${money(d.p75)} · ${tr(`매물 ${d.n}건`, `${d.n} listings`)}</title></circle>`).join("")}
${dayTicks.map((s, i) => `<text class="ax" x="${[L, (L + W - R) / 2, W - R][i]}" y="${H - 5}" text-anchor="${["start", "middle", "end"][i]}">${s}</text>`).join("")}</svg>
<p class="mb-hist-legend"><span class="k ask"></span>${tr("매물 호가", "Asking price")}${pts.some((r) => r.sold && r.p <= hi && r.p >= lo) ? ` <span class="k sale"></span>${tr("팔린 값", "Sold")}` : ""} <span class="k band"></span>${tr("보통 가격대", "Typical range")} <span class="k med"></span>${tr("하루 중앙값", "Daily median")}${pts.some((r) => r.p > hi || r.p < lo) ? ` <span>▲▼ ${tr("범위 밖 가격", "off the scale")}</span>` : ""}</p>`;
  } else chart = `<p class="muted note">${tr("아직 기록이 적어서 추이를 그리기 어려워요. 매일 쌓이면 여기에 그려져요.", "Too few records for a trend yet; it fills in as days add up.")}</p>`;
  const ranges = [[7, tr("7일", "7d")], [30, tr("30일", "30d")], ["all", tr("전체", "All")]];
  box.removeAttribute("aria-busy");
  box.innerHTML = `${priceData.filtered ? `<p class="muted note">${tr("동일 옵션의 상점 매물 기준 · 옵션 기록이 남아 있는 최근 30일", "Matching-option shop listings · last 30 days with retained options")}</p>` : ""}${head}${npcLine(selected, open.length ? quant(open, 0.5) : lastDay?.median ?? megaAsk?.median ?? null)}${dist}<div class="mb-hist-head"><h3>${tr("가격 추이", "Price history")}</h3><div class="mb-hist-range" role="group">${ranges.map(([v, l]) => `<button type="button" data-hist-range="${v}" aria-pressed="${histRange === v}">${l}</button>`).join("")}</div></div>${chart}`;
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-hist-range]");
  if (!b) return;
  histRange = b.dataset.histRange === "all" ? "all" : Number(b.dataset.histRange);
  renderDaily();
});
// Price alerts (Web Push): "tell me when this item is listed at or under X". The browser subscribes once with the site's
// VAPID key; the worker's schedule checks new listings every 15 minutes and pushes; assets/sw.js shows the notification.
// Shown only when site.config enables alerts.
const b64key = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
async function pushSubscription(create) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  const reg = await navigator.serviceWorker.register(D.alerts.sw);
  await navigator.serviceWorker.ready;
  return (await reg.pushManager.getSubscription()) || (create ? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64key(D.alerts.key) }) : null);
}
// Logged in with Discord (assets/account.js): alerts are listed, set and turned off right here, no Discord round trip.
const acctToken = () => { try { return JSON.parse(localStorage.getItem("gms-account") || "null")?.token || ""; } catch { return ""; } };
let myAlerts = null;
const loadMyAlerts = (fresh) => {
  if (!acctToken()) return Promise.resolve(null);
  if (!myAlerts || fresh) myAlerts = fetch(`${D.api}/account/alerts`, { headers: { Authorization: `Bearer ${acctToken()}` } }).then((r) => (r.ok ? r.json() : null)).then((d) => d?.alerts || null).catch(() => null);
  return myAlerts;
};
function alertOnHtml(id, a, msg) {
  return `${msg ? `<p class="note">${msg}</p>` : ""}<div class="mb-alert-form mb-alert-on"><p><span class="mb-alert-bell" aria-hidden="true">🔔</span>${tr(`<b>${kmoney(a.price)} 이하${a.want ? ` · ${wantText(a.want, true)}` : ''}</b>로 알림 중이에요 · 그 가격 이하 매물이 뜨면 디스코드 DM`, `<b>Alert on at ${kmoney(a.price)} or less${a.want ? ` · ${wantText(a.want, false)}` : ''}</b> · a Discord DM when it is listed at or under`)}</p>
<form class="mb-alert-change" data-discord-alert="${id}"><input name="price" value="${kmoney(a.price)}" aria-label="${tr("알림 가격", "Alert price")}" required>${wantFields(id, a.want, ko)}<div class="want-hints"></div><button class="btn ghost small-btn" type="submit">${tr("조건 저장", "Save")}</button><button class="btn ghost small-btn" type="button" data-acct-alert-off="${id}">${tr("알림 해제", "Turn off")}</button><span class="share-status" role="status"></span></form></div>`;
}
const alertHints = (box, id) => { const f = box.querySelector('[data-discord-alert]'), h = f?.querySelector('.want-hints'); if (h) mountHints(h, f, { api: D.api, item: id, ko, parse: (v) => amount(v) || null }); };
async function openAlert(id, msg = "") {
  const box = $("mb-alert");
  if (!box) return;
  box.hidden = false;
  if (!box.nextElementSibling?.matches('.mb-alert-manage')) {
    const link = document.createElement('a');
    link.className = 'mb-alert-manage';
    link.href = document.querySelector('[data-acct]')?.dataset.alertsHref || `/${D.lang === 'ko' ? 'ko' : 'en'}/alerts/`;
    link.textContent = tr('내 알림 관리', 'Manage my alerts');
    box.after(link);
  }
  if (acctToken() && document.body.dataset.discordUrl) {
    const list = await loadMyAlerts();
    const a = list?.find((x) => x.item === id && x.price);
    if (a) { box.innerHTML = alertOnHtml(id, a, msg); alertHints(box, id); return; }
  }
  const open = (priceData?.profile || []).map((r) => r.price).filter((p) => p > 0).sort((a, b) => a - b);
  const suggest = open.length >= 4 ? quant(open, 0.25) : open[0] || "";
  // Discord DM alerts: "Log in with Discord" on the worker saves the alert, joins the GMS Hub server and DMs a confirmation,
  // then comes back here with ?dalert= (see discordResult). Works on every phone, no browser permission.
  const invite = document.body.dataset.discordUrl;
  const viaDiscord = invite ? `${msg ? `<p class="note">${msg}</p>` : ""}<form class="mb-alert-form" data-discord-alert="${id}"><label><span class="mb-alert-bell" aria-hidden="true">🔔</span>${tr("<b>원하는 가격에 나오면 알려 드릴게요</b> · 이 가격 이하 매물이 뜨면 디스코드 DM", "<b>Get told when it is cheap</b> · a Discord DM when it is listed at or under")} <input name="price" value="${suggest ? kmoney(suggest) : ""}" placeholder="${tr("예: 300만", "e.g. 3m")}" required></label>${wantFields(id, null, ko)}<div class="want-hints"></div><button class="btn small-btn" type="submit" data-discover="price_alert" data-discover-place="item-detail" data-discover-id="${id}">${tr("디스코드로 알림 받기", "Get it on Discord")}</button><small class="muted">${acctToken() ? tr("디스코드로 로그인되어 있어서 바로 켜져요. 상점 매물과 확성기를 보고, 더 싼 매물이 나오면 다시 알려 드려요.", "You are logged in with Discord, so it turns on at once. Shop listings and megaphones are watched; a cheaper one alerts you again.") : tr("디스코드 승인을 한 번 누르면 끝나요. 상점 매물과 확성기를 보고, 더 싼 매물이 나오면 다시 알려 드려요.", "One tap to approve on Discord. Shop listings and megaphones are watched; a cheaper one alerts you again.")}</small><span class="share-status" role="status"></span></form>` : "";
  const supported = D.alerts && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!supported) {
    box.innerHTML = viaDiscord || `<p class="muted note">${tr("이 브라우저는 알림을 지원하지 않아요. 아이폰은 사이트를 홈 화면에 추가한 뒤 그 앱에서 켤 수 있어요.", "This browser cannot show alerts. On iPhone, add the site to your home screen and turn alerts on from there.")}</p>`;
    alertHints(box, id);
    return;
  }
  let current = null;
  try {
    const sub = await pushSubscription(false);
    if (sub) current = ((await (await fetch(`${D.api}/alerts?endpoint=${encodeURIComponent(sub.endpoint)}`)).json()).alerts || []).find((a) => a.item === id) || null;
  } catch {}
  box.innerHTML = `<form class="mb-alert-form" data-alert-item="${id}"><label><span class="mb-alert-bell" aria-hidden="true">🔔</span>${tr("<b>원하는 가격에 나오면 알려 드릴게요</b> · 이 가격 이하", "<b>Get told when it is cheap</b> · at or under")} <input name="price" inputmode="numeric" value="${current?.price || suggest}" required></label><button class="btn small-btn" type="submit">${current ? tr("알림 가격 바꾸기", "Update alert") : tr("알림 켜기", "Turn on alert")}</button>${current ? `<button type="button" class="btn ghost small-btn" data-alert-off="${id}">${tr("알림 끄기", "Turn off")}</button>` : ""}<small class="muted">${tr("새 매물은 15분마다 확인해요. 한 번 울리면 6시간 동안은 다시 울리지 않아요.", "New listings are checked every 15 minutes; after an alert it rests for 6 hours.")}</small><span class="share-status" role="status"></span></form>${viaDiscord}`;
  alertHints(box, id);
}
document.addEventListener("click", async (e) => {
  const offHere = e.target.closest("[data-acct-alert-off]");
  if (offHere) {
    const id = Number(offHere.dataset.acctAlertOff);
    offHere.disabled = true;
    const r = await fetch(`${D.api}/account/alerts?item=${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${acctToken()}` } }).catch(() => null);
    window.track?.("price_alert_off", { item_id: id, ok: !!r?.ok });
    await loadMyAlerts(true);
    openAlert(id, r?.ok ? tr("알림을 해제했어요.", "Alert turned off.") : tr("해제하지 못했어요. 잠시 뒤 다시 시도해 주세요.", "Could not turn it off. Please try again."));
    return;
  }
  const emptyAlert = e.target.closest("[data-empty-alert]");
  if (emptyAlert) { openAlert(Number(emptyAlert.dataset.emptyAlert)).then(() => { $("mb-alert")?.scrollIntoView({behavior:"smooth",block:"center"}); $("mb-alert")?.querySelector('input[name="price"]')?.focus({preventScroll:true}); }); globalThis.gmsJourney?.event('alert_start'); return; }
  const openBtn = e.target.closest("[data-alert-open]");
  if (openBtn) { openAlert(Number(openBtn.dataset.alertOpen)); window.track?.("alert_open", { item_id: Number(openBtn.dataset.alertOpen) }); return; }
  const off = e.target.closest("[data-alert-off]");
  if (off) {
    const sub = await pushSubscription(false).catch(() => null);
    if (sub) await fetch(`${D.api}/alerts?endpoint=${encodeURIComponent(sub.endpoint)}&item=${off.dataset.alertOff}`, { method: "DELETE" }).catch(() => null);
    $("mb-alert").innerHTML = `<p class="muted note">${tr("알림을 껐어요.", "Alert turned off.")}</p>`;
  }
});
// "300만", "3m", "500k", "1,200,000" → mesos.
const amount = (t) => {
  const m = String(t).toLowerCase().replace(/[,\s]|메소/g, "").match(/^(\d+(?:\.\d+)?)(억|만|천|k|m|b)?$/);
  return m ? Math.round(+m[1] * ({ 억: 1e8, 만: 1e4, 천: 1e3, k: 1e3, m: 1e6, b: 1e9 }[m[2]] || 1)) : NaN;
};
async function setAlertHere(form, id, price, want) {
  const st = form.querySelector(".share-status");
  if (st) st.textContent = tr("켜는 중…", "Turning on…");
  const r = await fetch(`${D.api}/account/alerts`, { method: "POST", headers: { Authorization: `Bearer ${acctToken()}`, "Content-Type": "application/json" }, body: JSON.stringify({ item: id, price, want, intent: "sell", lang: D.lang === "ko" ? "ko" : "en", journey:globalThis.gmsJourney?.id() }) }).catch(() => null);
  const d = r ? await r.json().catch(() => ({})) : {};
  if (r?.status === 401) { location.href = journeyLogin(`${D.api}/discord/oauth/start?${new URLSearchParams({ item: id, price, ...(want ? { want: JSON.stringify(want) } : {}), intent: "sell", lang: D.lang === "ko" ? "ko" : "en", ret: location.pathname + location.search })}`); return; }
  if (!r?.ok) { if (st) st.innerHTML = d.error === "full" ? tr(`알림 ${Number(d.limit)||10}개를 모두 사용 중이에요. 내 알림에서 이용 현황과 Plus 혜택을 확인하세요.`, `All ${Number(d.limit)||10} alerts are in use. Open My alerts to manage your allowance or see Plus benefits.`) : tr("알림을 켜지 못했어요. 잠시 뒤 다시 시도해 주세요.", "Could not turn the alert on. Please try again."); return; }
  myAlerts = Promise.resolve(d.alerts || null);
  window.track?.("price_alert_result", { item_id: id, channel: "discord", result: d.dm ? "ok" : "nodm", logged_in: true });
  openAlert(id, d.dm ? tr("✅ 알림을 켰어요. 디스코드 DM을 확인해 보세요.", "✅ Alert on. Check your Discord DMs.") : tr("알림은 저장했지만 DM을 보내지 못했어요. 디스코드 설정 > 개인정보 보호에서 서버 멤버의 DM을 허용하면 그때부터 받아요.", "Saved, but the DM did not go through. Allow direct messages from server members in Discord's privacy settings."));
}
document.addEventListener("submit", (e) => {
  const form = e.target.closest("[data-discord-alert]");
  if (!form) return;
  e.preventDefault();
  const price = amount(form.price.value), id = Number(form.dataset.discordAlert);
  if (!(price > 0)) { form.querySelector(".share-status").textContent = tr("가격을 300만, 3m, 1200000 처럼 적어 주세요.", "Write the price like 3m, 500k or 1200000."); return; }
  const want = readWant(form);
  if (want === undefined) { form.querySelector(".share-status").textContent = tr("옵션 숫자를 적어 주세요. 예: 공격력 5", "Enter a number for the option, e.g. ATT 5."); form.elements.wmin.focus(); return; }
  const back = new URL(location.href);
  back.searchParams.set("item", id);
  back.searchParams.delete("dalert");
  window.track?.("price_alert_start", { item_id: id, channel: "discord", logged_in: !!acctToken() });
  if (acctToken()) { setAlertHere(form, id, price, want); return; }
  window.track?.("discord_click", { place: "price-alert", item_id: id });
  location.href = journeyLogin(`${D.api}/discord/oauth/start?${new URLSearchParams({ item: id, price, ...(want ? { want: JSON.stringify(want) } : {}), intent: "sell", lang: D.lang === "ko" ? "ko" : "en", ret: back.pathname + back.search })}`);
});
// Back from Discord: ?dalert=ok|nodm|full|cancel|off|fail and the item, shown once in the item's alert box.
let discordReturn = (() => {
  const p = new URLSearchParams(location.search), v = p.get("dalert");
  if (!v) return null;
  p.delete("dalert");
  history.replaceState(null, "", location.pathname + (p.toString() ? `?${p}` : "") + location.hash);
  return { v, item: Number(p.get("item")) };
})();
function discordResult(id) {
  if (!discordReturn || discordReturn.item !== id || !$("mb-alert")) return;
  const v = discordReturn.v, invite = document.body.dataset.discordUrl || "";
  discordReturn = null;
  window.track?.("price_alert_result", { item_id: id, channel: "discord", result: ["ok", "nodm", "full", "cancel", "off"].includes(v) ? v : "fail" });
  const msg = {
    ok: tr("✅ 알림을 켰어요. 디스코드 DM을 확인해 보세요. GMS Hub 디스코드에도 들어와 있어요.", "✅ Alert on. Check your Discord DMs; you are also in the GMS Hub Discord now."),
    nodm: tr("알림은 저장했지만 DM을 보내지 못했어요. 디스코드 설정 > 개인정보 보호에서 서버 멤버의 DM을 허용하면 그때부터 받아요.", "Saved, but the DM did not go through. Allow direct messages from server members in Discord's privacy settings to receive alerts."),
    full: tr("알림 한도를 모두 사용 중이에요. 내 알림에서 알림을 해제하거나 Plus 혜택을 확인하세요.", "Your alert allowance is full. Open My alerts to remove an alert or see Plus benefits."),
    cancel: tr("디스코드 승인을 취소했어요.", "You cancelled on Discord."),
    off: tr("디스코드 로그인 알림을 준비하고 있어요. 지금은 디스코드에서 <code>/알림 추가</code>로 받을 수 있어요.", "Discord login alerts are almost ready. For now use <code>/alert add</code> in Discord."),
  }[v] || tr("알림을 켜지 못했어요. 잠시 뒤 다시 시도해 주세요.", "Could not turn the alert on. Please try again.");
  const box = $("mb-alert");
  box.hidden = false;
  // The alert login also logged them in on the site (account.js read the session first), so show the alert with its Turn off.
  if ((v === "ok" || v === "nodm") && acctToken()) { openAlert(id, msg); return; }
  box.innerHTML = `<p class="note">${msg}${v === "off" && invite ? ` <a href="${esc(invite)}" target="_blank" rel="noopener" data-discord="price-alert">${tr("디스코드 열기", "Open Discord")}</a>` : ""}</p>`;
}
document.addEventListener("submit", async (e) => {
  const form = e.target.closest(".mb-alert-form:not([data-discord-alert])");
  if (!form) return;
  e.preventDefault();
  const status = form.querySelector(".share-status");
  const price = Number(String(form.price.value).replace(/[^\d]/g, ""));
  if (!(price > 0)) { status.textContent = tr("가격을 숫자로 적어 주세요.", "Enter a price in mesos."); return; }
  try {
    if ((await Notification.requestPermission()) !== "granted") { status.textContent = tr("브라우저 알림을 허용해야 받을 수 있어요.", "Allow notifications in the browser to get alerts."); return; }
    const sub = (await pushSubscription(true)).toJSON();
    const id = Number(form.dataset.alertItem);
    const r = await fetch(`${D.api}/alerts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint, keys: sub.keys, item: id, price, name: itemName(id), lang: D.lang }) });
    if (!r.ok) throw Error(String(r.status));
    status.textContent = tr(`${money(price)} 메소 이하로 올라오면 알려 드릴게요.`, `You will be alerted at ${money(price)} mesos or less.`);
    window.track?.("alert_on", { item_id: id });
  } catch { status.textContent = tr("알림을 켜지 못했어요. 잠시 뒤 다시 시도해 주세요.", "Could not turn the alert on. Please try again."); }
});

// Recent megaphones naming this item (last 3 days): who is selling or buying it, for how much, on which channel. Each
// opens the megaphone page focused on it. The asking price is compared with the typical range when it is known.
async function fillMegaphones(id) {
  const it = byId.get(id);
  if (!it?.en) return;
  let rows = [];
  try { rows = (await get(`/megaphones?item=${id}&limit=8`)).rows || []; } catch { return; }
  if (selected !== id) return;
  megaRows = { id, rows };
  drawMegaphones(id);
}
// The item's megaphone list, redrawn when a new one naming the item is pushed over the presence socket (common.js).
let megaRows = { id: 0, rows: [] };
addEventListener("gms-megaphones", (e) => {
  if (!selected || megaRows.id !== selected) return;
  const fresh = e.detail.filter((r) => r.item === selected && !megaRows.rows.some((x) => x.id === r.id));
  if (!fresh.length) return;
  megaRows.rows = fresh.sort((a, b) => b.id - a.id).concat(megaRows.rows).slice(0, 8);
  apiCache.delete(`/megaphones?item=${selected}&limit=8`);
  drawMegaphones(selected);
});
function drawMegaphones(id) {
  const sf = statFilter([id], detailState.opt);
  const filter = exactFor(id)?.filter || (sf ? {stats:{[sf.key]:sf.value}} : null);
  const rows = hasOptionSelection(id) ? megaRows.rows.filter(r => (!filter || matchesOptionFilter(r.opts, filter)) && (exactFor(id) || simpleMatch(r.opts))) : megaRows.rows;
  // The panel is drawn after the fetch starts, so the box is looked up once the answer is in.
  const box = $("mb-megas");
  if (selected !== id || !box) return;
  if (!rows.length) { box.hidden = true; return; }
  const megaPage = `/${D.lang}/megaphone/`;
  box.innerHTML = `<h3>${tr("최근 고확에 나온 이 아이템", "In recent megaphones")} <small>${tr("최근 3일", "last 3 days")}</small></h3><ul class="mb-mega-list">${rows.map((r) => {
    const intent = intentOf(r.text), p = megaPrice(r.text);
    return `<li><a href="${megaPage}?m=${r.id}"><span class="mb-mega-kind ${intent}">${intent === "sell" ? tr("팝니다", "Selling") : intent === "buy" ? tr("삽니다", "Buying") : tr("고확", "Mega")}</span><span class="mb-mega-text">${esc(r.text.replace(/^\s*\[[^\]]*\]\s*/, ""))}</span><span class="mb-mega-meta">${p ? `<b>${kmoney(p)}</b>` : ""}${r.channel ? `<span class="mb-ch" style="--h:${(Number(r.channel) * 47) % 360}">CH ${r.channel}</span>` : ""}<small>${esc(r.nick)} · ${ago(r.seen)}</small></span></a></li>`;
  }).join("")}</ul>`;
  box.hidden = false;
}

async function initialize() {
  // Drop sources fill the catalog's source column once the hover-card data arrives.
  loadTips().then(() => { if (view === "items" || $("mb-class").value) renderMain(); });
  try {
    const r = await fetch(D.itemsUrl);
    if (!r.ok) throw Error("items");
    items = makeMarketIndex(await r.json(), D.lang);
    byId = new Map(items.map((it) => [it.id, it]));
    const p = new URLSearchParams(location.search),
      id = FIXED || Number(p.get("item"));
    if (p.get("q")) $("mk-q").value = p.get("q");
    if (/^\d{1,3}$/.test(p.get("opt") || "")) optWanted = Number(p.get("opt"));
    else optWanted = searchParts().value;
    if (byId.has(id) && p.has("opts")) {
      const filter = parseOptionFilter(p.get("opts"));
      exactSelection = { item: id, filter, raw: filter ? encodeOptionFilter(filter) : p.get("opts") };
      optWanted = null;
    }
    // Items (one row per item, like MesoWatch) is the default view; "all listings" is for finding a seller, channel or
    // room. The anonymous price-report tab was removed (no one used it); old ?view=reports links open the items.
    const initialView = ["items", "listings"].includes(p.get("view"))
      ? p.get("view")
      : "items";
    // How the page was reached with an item preselected: a shared link, the home "pick up" strip, or any other link.
    const source = FIXED ? "item-page" : p.get("utm_source") === "share" ? "share" : p.get("src") === "home" ? "home" : "url";
    if (p.has("src")) {
      p.delete("src");
      history.replaceState(null, "", location.pathname + (p.size ? "?" + p : ""));
    }
    restoreFilters(p);
    await refresh();
    setView(initialView, true);
    if (byId.has(id)) loadItem(id, { source });
    renderMine();
  } catch {
    $("mk-status").textContent = T.failed;
    $("mb-results").innerHTML = `<p>${T.failed}</p>`;
  }
}
// Every 5 minutes: the catalog is edge-cached for 5 minutes and recomputed at most every 15, so a shorter interval only
// re-downloads the same ~290 KB (2026-11-17).
setInterval(refresh, 300000);
document.addEventListener("visibilitychange", refresh);
renderMine();
initialize();

// One ad where people actually look: after the 2nd row of the list, or, when an item's panel fills the width (phones,
// narrow windows, the item's own page), right under its price summary. The 5th row was still below most screens and the
// list sat under the whole item panel, so AdFit counted 15-22% as seen (2026-12-29).
// The ad never moves in the DOM (moving its iframe would reload it, which counts as a refresh); a spacer reserves room and
// the ad sits over it. Until then (or when the space is narrower than the ad) it stays where the page put it.
(() => {
  const box = [$("mk-ad-item"), $("mb-ad-mid")].find((el) => el?.querySelector(".kakao_ad_area"));
  const results = $("mb-results"), detail = $("mk-detail");
  if (!box || !detail) return;
  const inPanel = () => !detail.hidden && detail.dataset.ready !== "0" && detail.querySelector("#mb-history") && (FIXED || getComputedStyle(detail).position === "static");
  const place = () => {
    const ad = box.querySelector("ins.kakao_ad_area");
    const panel = inPanel(), tabs = panel && detail.querySelector(".mb-tabs"), body = !panel && results?.querySelector("tbody");
    const room = (panel ? detail : box.parentElement).clientWidth;
    const fits = ad && room >= Number(ad.dataset.adWidth) && (panel ? tabs : body?.rows.length);
    for (const old of document.querySelectorAll(".mb-ad-gap")) if (!fits || Boolean(panel) !== old.matches("div")) old.remove();
    if (!fits) {
      box.classList.remove("on");
      box.style.top = "";
      return;
    }
    let gap = document.querySelector(".mb-ad-gap");
    if (!gap) {
      gap = document.createElement(panel ? "div" : "tr");
      gap.className = "mb-ad-gap";
      gap.setAttribute("aria-hidden", "true");
      if (panel) tabs.before(gap);
      else {
        gap.innerHTML = '<td colspan="99"></td>';
        // Beside an open item the list is a sticky column with its own scroll: only its first rows stay in view.
        body.insertBefore(gap, body.rows[detail.hidden ? 2 : 0] || null);
      }
    }
    const cell = panel ? gap : gap.firstChild;
    const h = `${box.querySelector(".ad-slot")?.offsetHeight + 28}px`;
    if (cell.style.height !== h) cell.style.height = h;
    const top = `${Math.round(gap.getBoundingClientRect().top - box.offsetParent.getBoundingClientRect().top + box.offsetParent.scrollTop + 14)}px`;
    if (box.style.top !== top) box.style.top = top;
    box.classList.add("on");
  };
  for (const el of [results, detail]) if (el) new MutationObserver(place).observe(el, { childList: true });
  new MutationObserver(place).observe(box, { childList: true, subtree: true });
  const size = new ResizeObserver(place);
  for (const el of [detail, box.parentElement]) size.observe(el);
  place();
})();

// Counts the click itself, including repeat and new-tab clicks, independently of item loading.
bindListingClicks(document.querySelector(".market-browser"), { selector: "a[data-item]", rowSelector: ".mb-catalog tbody tr, .mb-listings-table tbody tr", idKey: "item", name: id => itemName(Number(id)), list: "market_catalog" });

function journeyLogin(url) { return globalThis.gmsJourney?.loginUrl(url) || url; }
