// Reads Free Market shop windows out of a game screenshot. Works on plain RGBA image objects ({ width, height, data }) so the
// same code runs in the browser scanner and in Node tests against saved samples. Text recognition itself is pluggable: callers
// pass the cropped line images to an OCR engine and hand the strings back to parseRow.

const near = (d, i, [r, g, b], tol) => Math.abs(d[i] - r) <= tol && Math.abs(d[i + 1] - g) <= tol && Math.abs(d[i + 2] - b) <= tol;

// Colors of the shop item list in the English client (1366x768 windowed, default UI skin). Tolerances leave room for the
// small shifts a colour-managed screen capture (e.g. a Mac's display profile) introduces.
const SEPARATOR = [157, 165, 174];
const TEXT_BG = [205, 217, 228];
const SOLD_BG = [243, 245, 248];
// The line you clicked in your own shop turns orange (2026-12-03): 215,147,53 in a screenshot, 231,153,40 after a shared
// video's colour handling, so it is matched by kind (strong orange) rather than one colour.
const pickedBg = (d, i) => d[i] > 180 && d[i + 1] >= 115 && d[i + 1] <= 180 && d[i + 2] < 100 && d[i] - d[i + 2] > 120;
const ROW_H = 40;
const ICON_W = 36;
const MIN_LIST_W = 180;
// Other windows (the chat box) use the same line colour but are wider than the 198px list.
const MAX_LIST_W = 210;

// The game window comes in a few fixed sizes, so a shared window whose size is one of them (plus the window frame and title
// bar) at a common screen scale tells the scale outright. 2026-12-11: the list measurement alone read 1.125 on a plain 1x
// window while the Change Channel grid covered the shop list (its evenly spaced lines look like list rows), and players on
// Windows 125%/150% whose game was shared at its own size started from the screen's 1.25/1.5 until a shop list showed, so
// the minimap title was shrunk out of shape and never read (no_room "nominimap" at 1368x800 with dpr 1.25/1.5).
// Full-screen sizes such as 1920x1080 are left out: a 1366x768 game stretched to a 1920 monitor arrives at that size too.
const CLIENTS = [[1366, 768], [1280, 720], [1024, 768], [800, 600]];
export function clientScale(w, h) {
  for (const s of [1, 1.25, 1.5, 1.75, 2]) {
    for (const [cw, ch] of CLIENTS) {
      const dw = w - cw * s, dh = h - ch * s;
      // Windowed: a frame a few pixels wide and a title bar 20-40 px high. Exactly the game's size only counts at 1x
      // (a full-screen game on a monitor of that size); at other scales it is as likely a stretched full screen.
      if (dw >= -1 && dw <= 16 * s && dh >= 20 * s && dh <= 48 * s) return s;
      if (s === 1 && Math.abs(dw) <= 1 && Math.abs(dh) <= 1) return 1;
    }
  }
  return null;
}

// How much bigger than the game's own pixels this frame is, measured from the shop list's separator lines (198px long in the
// game). Works for any window size and any screen scaling; null when no shop list is on screen.
const LIST_W = 198;
export function detectScale(img) {
  const { width, height } = img;
  // Separator lines blur into 2-3px bands when the capture is scaled smoothly, so they are found as thin dark lines: pixels
  // clearly darker than the panel rows three or four pixels above and below, in runs as long as the (scaled) list.
  const dark = (x, y) => {
    const l = lum(img, x, y);
    for (const d of [3, 4]) {
      if (y - d < 0 || y + d >= height) continue;
      if (l < lum(img, x, y - d) - 25 && l < lum(img, x, y + d) - 25 && l > 90) return true;
    }
    return false;
  };
  const runs = [];
  for (let y = 4; y < height - 4; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && dark(x, y);
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        const len = x - start;
        if (len >= LIST_W * 0.9 && len <= LIST_W * 4.2) runs.push({ y, x: start, len });
        start = -1;
      }
    }
  }
  if (!runs.length) return null;
  // Group by left edge (lines of one list share it), merging the rows one thick blurred line covers.
  const groups = new Map();
  for (const r of runs) {
    const key = Math.round(r.x / 8);
    if (!groups.has(key)) groups.set(key, []);
    const g = groups.get(key);
    const last = g[g.length - 1];
    if (last && r.y - last.last <= 3) {
      last.last = r.y;
      last.y = (last.first + r.y) / 2;
    } else g.push({ y: r.y, first: r.y, last: r.y, len: r.len });
  }
  // The list: the group whose lines are spaced most regularly (rows are 40 game pixels apart). A gap can span two or three
  // rows where a line did not show (a clicked orange line, 2026-12-03), so gaps count when they are a whole number of rows;
  // the row height is the one that fits most gaps and agrees with the line length (the SOLD ITEMS log beside your own store
  // is also evenly spaced, at another height).
  let best = null;
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const gaps = [];
    for (let k = 1; k < g.length; k++) gaps.push(g[k].y - g[k - 1].y);
    const lens = g.map((l) => l.len).sort((a, b) => a - b);
    const byLen = lens[Math.floor(lens.length / 2)] / LIST_W;
    for (const unit of gaps.flatMap((gap) => [gap, gap / 2, gap / 3])) {
      const scale = unit / ROW_H;
      // Spacing and line length must tell the same story, which rules out other evenly spaced lines on screen.
      if (scale < 0.5 || Math.abs(scale - byLen) > 0.25 * scale) continue;
      let steady = 0, sum = 0, rows = 0;
      for (const gap of gaps) {
        const k = [1, 2, 3].find((n) => Math.abs(gap - n * unit) <= 2 * n);
        if (k) { steady++; sum += gap; rows += k; }
      }
      // The height is then the average over every fitting gap, not the one gap it was guessed from.
      const fit = sum / rows / ROW_H;
      const off = Math.abs(fit - byLen);
      if (!best || steady > best.steady || (steady === best.steady && off < best.off)) best = { scale: fit, steady, off };
    }
  }
  return best ? best.scale : null;
}

// Every list row ends in a one-pixel separator line, so long separator runs give both the list's x-range and each row's bottom.
function separators(img) {
  const { width, height, data } = img;
  const lines = [];
  for (let y = 0; y < height; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && near(data, (y * width + x) * 4, SEPARATOR, 6);
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start >= MIN_LIST_W && x - start <= MAX_LIST_W) lines.push({ y, x0: start, x1: x - 1 });
        start = -1;
      }
    }
  }
  return lines;
}

// Sampled in the strip above the name, which text never reaches (long names would cover any point on the text line).
function rowState(img, x0, top) {
  const i = ((top + 5) * img.width + x0 + ICON_W + 60) * 4;
  if (near(img.data, i, TEXT_BG, 8)) return 'open';
  if (near(img.data, i, SOLD_BG, 8)) return 'sold';
  return null;
}

// Rows of every shop list on screen, top to bottom. A row is the 40px band above a separator, plus the band below the last one.
export function findShopRows(img) {
  const lines = separators(img);
  const lists = new Map();
  for (const l of lines) {
    const key = `${l.x0}:${l.x1}`;
    if (!lists.has(key)) lists.set(key, []);
    lists.get(key).push(l.y);
  }
  const rows = [];
  for (const [key, ys] of lists) {
    const [x0, x1] = key.split(':').map(Number);
    const tops = new Set(ys.map((y) => y - ROW_H));
    const last = Math.max(...ys);
    if (last + 1 + ROW_H <= img.height) tops.add(last + 1);
    for (const top of [...tops].sort((a, b) => a - b)) {
      if (top < 0) continue;
      const state = rowState(img, x0, top);
      if (state) rows.push({ x0, x1, top, sold: state === 'sold' });
    }
  }
  return rows;
}

// Rows for frames scaled back from a non-integer screen scale, where the 1px separator lines blur away. The text panel's flat
// background survives scaling, so rows are found as 34px-tall bands of it, 160px wide, all starting at the same x.
const PANEL_W = 161;
export function findShopRowsLoose(img) {
  const { width, height, data } = img;
  const bgAt = (x, y) => {
    const i = (y * width + x) * 4;
    return near(data, i, TEXT_BG, 16) || pickedBg(data, i) ? 1 : near(data, i, SOLD_BG, 8) ? 2 : 0;
  };
  // 1. The panel's left edge: x where unbroken 160px runs of panel background start most often (the blank pixel rows above,
  //    between and below the two text lines give several per row).
  const starts = new Map();
  for (let y = 0; y < height; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      // Only the open-slot colour: the sold-slot colour is close to the white window chrome around the list.
      const on = x < width && bgAt(x, y) === 1;
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start >= PANEL_W - 18 && x - start <= PANEL_W + 8) starts.set(start, (starts.get(start) || 0) + 1);
        start = -1;
      }
    }
  }
  // Other windows have the same background (the SOLD ITEMS log beside your own store, 2026-12-03: it won over a list with two
  // sold lines and a selected one), so the few most common edges are each tried and the one giving the most rows is kept.
  const cands = [...starts.entries()].filter(([, n]) => n >= 6).sort((a, b) => b[1] - a[1]).slice(0, 4);
  // The list with the most separator lines actually seen wins (the log's tall entries give one or none), then the most rows.
  let best = { rows: [], seen: 0 };
  for (const [x] of cands) {
    const got = looseRowsAt(img, x, bgAt);
    if (got.seen > best.seen || (got.seen === best.seen && got.rows.length > best.rows.length)) best = got;
  }
  return best.rows;
}
function looseRowsAt(img, x, bgAt) {
  const { width, height, data } = img;
  // 2. Rows lie between the list's dark separator lines (the divider inside a row is near-white, so it never counts, even
  //    after blurring). A row is the 40px band from one separator to the next; the top and bottom rows are taken when panel
  //    background fills the 40px beyond the outermost separators.
  const n = (PANEL_W - 8) / 2;
  const scan = (y) => {
    let open = 0;
    let sold = 0;
    let light = 0;
    for (let k = 4; k < PANEL_W - 4; k += 2) {
      const i = (y * width + x + k) * 4;
      light += (data[i] + data[i + 1] + data[i + 2]) / 3;
      const b = bgAt(x + k, y);
      if (b === 1) open++;
      else if (b === 2) sold++;
    }
    return { open, sold, light: light / n };
  };
  const lines = [];
  for (let y = 1; y < height - 1; y++) {
    const here = scan(y);
    if (here.open + here.sold > n * 0.3 || here.light > 215) continue;
    // Sold rows have a white hairline two pixels under the separator, so either of two neighbours may carry the background.
    const filledAt = (yy) => yy >= 0 && yy < height && scan(yy).open + scan(yy).sold >= n * 0.55;
    if ((filledAt(y - 2) || filledAt(y - 3)) && (filledAt(y + 2) || filledAt(y + 3))) {
      if (!lines.length || y - lines[lines.length - 1] > 3) lines.push(y);
    }
  }
  // Keep the longest run of lines spaced whole rows apart; stray lines elsewhere in the window are dropped. A line can be
  // missing (a clicked orange line blurs its separators away on a scaled share, 2026-12-03), so a gap of two or three rows
  // still joins the run and the rows inside it are filled in.
  let seen = 0;
  const rowsApart = (d) => [1, 2, 3].find((k) => Math.abs(d - k * ROW_H) <= 3) || 0;
  let chain = [];
  for (let a = 0; a < lines.length; a++) {
    const run = [lines[a]];
    for (let b = a + 1; b < lines.length; b++) {
      const k = rowsApart(lines[b] - run[run.length - 1]);
      if (!k) continue;
      const from = run[run.length - 1];
      for (let j = 1; j < k; j++) run.push(Math.round(from + ((lines[b] - from) * j) / k));
      run.push(lines[b]);
    }
    if (run.length > chain.length) { chain = run; seen = run.filter((y) => lines.includes(y)).length; }
  }
  if (!chain.length) return { rows: [], seen: 0 };
  const band = (from) => {
    let open = 0;
    let sold = 0;
    let filled = 0;
    for (let y = from + 3; y < from + 37 && y < height; y++) {
      const r = scan(y);
      open += r.open;
      sold += r.sold;
      if (r.open + r.sold >= n * 0.55) filled++;
    }
    return { open, sold, filled };
  };
  // Up to two rows above the first line found too (their lines may be the missing ones); the panel test drops anything else.
  const tops = [chain[0] - 3 * ROW_H, chain[0] - 2 * ROW_H, chain[0] - ROW_H, ...chain];
  const rows = [];
  for (const t of tops) {
    if (t < 0 || t + ROW_H > height) continue;
    const b = band(t);
    if (b.filled < 22) continue;
    rows.push({ x0: x - ICON_W, x1: x - ICON_W + 197, top: t, sold: b.sold > b.open, loose: true });
  }
  return { rows, seen };
}

// Crop one text line of a row (0 = item name, 1 = "<qty> for <price> mesos"), scaled up and turned to clean black-on-white,
// which OCR engines read far better than the 11px antialiased game font.
export function lineImage(img, row, line, scale = 4) {
  const x0 = row.x0 + ICON_W + 2;
  const w = row.x1 - x0 - 4;
  const y0 = row.top + (line === 0 ? 3 : 20);
  const h = 17;
  const out = { width: w * scale, height: h * scale, data: new Uint8ClampedArray(w * scale * h * scale * 4) };
  for (let y = 0; y < h * scale; y++) {
    for (let x = 0; x < w * scale; x++) {
      const si = ((y0 + Math.floor(y / scale)) * img.width + x0 + Math.floor(x / scale)) * 4;
      const lum = (img.data[si] + img.data[si + 1] + img.data[si + 2]) / 3;
      // Sold rows draw grey text on a near-white background, so the cut-off sits higher for them.
      const ink = lum < (row.sold ? 200 : 140);
      const v = ink ? 0 : 255;
      const di = (y * w * scale + x) * 4;
      out.data[di] = out.data[di + 1] = out.data[di + 2] = v;
      out.data[di + 3] = 255;
    }
  }
  return out;
}

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9%:]/g, '');

function distance(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// Long names are cut off with "..." in the list, so a read name may only be the start of the real one.
export function matchItem(text, items) {
  const t = norm(text.replace(/\.{2,}|…/g, ''));
  if (t.length < 3) return null;
  const cut = /\.{2,}|…\s*$/.test(text.trim());
  let best = null;
  let ties = [];
  for (const it of items) {
    const n = it.key || (it.key = norm(it.en));
    const target = cut ? n.slice(0, t.length) : n;
    const d = distance(t, target);
    if (!best || d < best.d) {
      best = { item: it, d };
      ties = [it];
    } else if (d === best.d) ties.push(it);
  }
  if (!best) return null;
  const confidence = 1 - best.d / Math.max(t.length, 1);
  if (confidence < 0.75) return null;
  // A name cut short in the list ("Gloves Attack Scr...") can fit several items equally well, typically the tiers of one
  // scroll. Those come back as alternatives for the caller to settle (by price, or by asking the player).
  // Several ids can share one exact name (two "Red Potion"s); those are the same thing to a buyer, not a real choice.
  const distinct = [...new Map(ties.map((it) => [it.en, it])).values()];
  return { item: best.item, confidence, alternatives: distinct.length > 1 ? distinct : null };
}

// Two items whose names differ in more than the scroll tier (Overall Armor DEF vs DEX: the bitmap table has no X or F, so
// both letters read as unknown) are a real either-or, which the scroll tint cannot settle (owner 2026-11-19).
const TIER = /: (Lesser|Intermediate|Greater|Chaos)$/;
export const ambiguousName = (match) => !!match?.alternatives && new Set(match.alternatives.map((it) => it.en.replace(TIER, ''))).size > 1;
// The tint picks the tier among the alternatives; whatever is still more than one item stays a choice for the player.
export function narrowByTier(match, tier) {
  if (!match?.alternatives || !tier) return match;
  const left = match.alternatives.filter((it) => it.en.endsWith(`: ${tier}`));
  if (!left.length) return match;
  return left.length === 1 ? { ...match, item: left[0], alternatives: null } : { ...match, item: left[0], alternatives: left };
}

// "25 for 80 mesos" -> { qty: 25, price: 80 }. OCR sometimes reads the commas as dots or drops them, both are fine.
export function parsePriceLine(text) {
  // Anchor both ends: an unread leading digit must never turn 9,000 into 900.
  // Separators must form complete thousands groups. A malformed group needs review.
  const number = '(?:\\d{1,3}(?:[, .]\\d{3})+|\\d+)';
  const m = text.trim().match(new RegExp(`^(${number})\\s*for\\s*(${number})\\s*mesos?$`, 'i'));
  if (!m) return null;
  const price = Number(m[2].replace(/[,.\s]/g, ''));
  const qty = Number(m[1].replace(/[,.\s]/g, ''));
  return Number.isSafeInteger(price) && price > 0 && price <= 1e10 && qty > 0 && qty <= 10000 ? { qty, price } : null;
}

export function parseRow(row, nameText, priceText, items) {
  const match = matchItem(nameText, items);
  const p = parsePriceLine(priceText);
  return { sold: row.sold, read: nameText.trim(), item: match?.item || null, confidence: match?.confidence || 0, qty: p?.qty || null, price: p?.price || null };
}

// ---------- bitmap-font reading ----------
// Game text uses fixed 1px bitmap fonts with at least one blank column between letters, so each letter is an exact pixel
// pattern. Glyph tables learned from labelled samples (scripts/scan-tools/learn-glyphs.mjs) map patterns back to letters.

const LINE_H = 17;
const SPACE_GAP = 4;
const lum = (img, x, y) => {
  const i = (y * img.width + x) * 4;
  return (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3;
};
const darkInk = (limit) => (img, x, y) => lum(img, x, y) < limit;

// Otsu's threshold over a rectangle: the brightness that best splits text from background. Frames scaled back from a
// non-integer screen scale blur grey text into its background, where no fixed cut-off works.
function otsu(img, x0, x1, y0, y1) {
  const hist = new Array(256).fill(0);
  let total = 0;
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++)
    for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x++) {
      hist[Math.round(lum(img, x, y))]++;
      total++;
    }
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sB = 0;
  let wB = 0;
  let best = -1;
  let th = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    const wF = total - wB;
    if (!wB || !wF) continue;
    sB += t * hist[t];
    const between = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
    if (between > best) {
      best = between;
      th = t;
    }
  }
  return th;
}
const lightInk = (limit) => (img, x, y) => lum(img, x, y) > limit;

// Glyph patterns of one 17px text band, left to right, with ' ' where letters are 4+ columns apart.
function bandGlyphs(img, x0, x1, y0, ink) {
  const out = [];
  let start = -1;
  let gap = 0;
  let cols = [];
  for (let x = x0; x <= x1; x++) {
    let bits = 0n;
    if (x < x1) for (let y = 0; y < LINE_H; y++) if (ink(img, x, y0 + y)) bits |= 1n << BigInt(y);
    if (bits && start < 0) {
      if (out.length && gap >= SPACE_GAP) out.push(' ');
      start = x;
      cols = [];
    }
    if (bits) cols.push(bits.toString(36));
    if (!bits && start >= 0) {
      out.push(cols.join('.'));
      start = -1;
      gap = 0;
    }
    if (!bits && start < 0) gap++;
  }
  return out;
}

// A frame scaled back from a non-integer screen scale (125%, 150%) can leave a letter a pixel or two off its learned shape.
// Unknown shapes are matched to the closest learned letter of the same width, allowing a one-row shift, when the difference
// stays small next to the letter's ink.
const parseShape = (g) => g.split('.').map((c) => BigInt(parseInt(c, 36)));
const popcount = (n) => {
  let c = 0;
  if (typeof n === 'number') for (; n; n &= n - 1) c++;
  else for (; n; n &= n - 1n) c++;
  return c;
};
const shapeCache = new WeakMap();

function nearestLetter(g, table) {
  let byWidth = shapeCache.get(table);
  if (!byWidth) {
    byWidth = new Map();
    for (const [key, ch] of Object.entries(table)) {
      const cols = parseShape(key);
      if (!byWidth.has(cols.length)) byWidth.set(cols.length, []);
      byWidth.get(cols.length).push({ cols, ch });
    }
    byWidth.memo = new Map();
    shapeCache.set(table, byWidth);
  }
  if (byWidth.memo.has(g)) return byWidth.memo.get(g);
  const cols = parseShape(g);
  const ink = cols.reduce((a, c) => a + popcount(c), 0);
  // Best distance per letter, so the winner can be compared with the closest *other* letter.
  const perLetter = new Map();
  for (const w of [cols.length, cols.length - 1, cols.length + 1]) {
    for (const cand of byWidth.get(w) || []) {
      for (const shift of [0, 1, -1]) {
        let d = Math.abs(w - cols.length) * 6;
        for (let i = 0; i < Math.max(w, cols.length); i++) {
          let a = cols[i] ?? 0n;
          const b = cand.cols[i] ?? 0n;
          a = shift > 0 ? a << 1n : shift < 0 ? a >> 1n : a;
          d += popcount(a ^ b);
        }
        if (!perLetter.has(cand.ch) || d < perLetter.get(cand.ch)) perLetter.set(cand.ch, d);
      }
    }
  }
  const ranked = [...perLetter.entries()].sort((a, b) => a[1] - b[1]);
  const [best, second] = ranked;
  // Digits decide prices, where 8-for-9 is worse than no read: a digit must beat the runner-up clearly, or it stays unknown
  // and the row goes to the slower OCR reader instead.
  const digit = best && /\d/.test(best[0]);
  const margin = !second ? Infinity : second[1] - best[1];
  const ok = best && best[1] <= Math.max(2, Math.floor(ink * 0.2)) && (!digit || margin >= 3);
  const ch = ok ? best[0] : '?';
  byWidth.memo.set(g, ch);
  return ch;
}

const decode = (gs, table, spaces = true) =>
  gs
    .filter((g) => spaces || g !== ' ')
    .map((g) => (g === ' ' ? ' ' : table[g] ?? nearestLetter(g, table)))
    .join('');

// Item rows: line 0 is the name, line 1 "<n> for <price> mesos". Sold rows draw grey text, so their cut-off is lighter.
export function glyphs(img, row, line) {
  const x0 = row.x0 + ICON_W + 2;
  const x1 = row.x1 - 4;
  const y0 = row.top + (line === 0 ? 3 : 20);
  // Rows found on a rescaled frame get a cut-off fitted to their own pixels; exact frames keep the fixed ones.
  const limit = row.loose ? otsu(img, x0, x1, y0, y0 + LINE_H) + 1 : row.sold ? 200 : 140;
  return bandGlyphs(img, x0, x1, y0, darkInk(limit));
}

// Digits are padded to a fixed width, which looks like spaces, so price lines drop spaces altogether.
// Rows found on a rescaled frame can sit a pixel above or below where the letters really are, so those are read at three
// heights and the read with the fewest unknown letters wins.
const unknowns = (t) => (t.match(/\?/g) || []).length * 4 + (t.trim() ? 0 : 50) - t.replace(/[^A-Za-z0-9]/g, '').length;
function bestShift(read, loose) {
  if (!loose) return read(0);
  return [0, -1, 1].map(read).sort((a, b) => unknowns(a) - unknowns(b))[0];
}

export function readLine(img, row, line, table) {
  return bestShift((dy) => decode(glyphs(img, { ...row, top: row.top + dy }, line), table, line === 0), row.loose);
}

// The shop owner's name sits in a dark box under their avatar, in the list font drawn light on dark.
// Only the inside of the box counts as ink; its light border would otherwise join every letter into one shape.
export function ownerGlyphs(img, listTop, x0, loose = false) {
  const limit = loose ? otsu(img, x0 + 10, x0 + 92, listTop - 19, listTop - 5) : 180;
  // Rescaled frames can push descenders (p, g, y) a row lower; clipping them turns "p" into "n".
  const ink = (im, x, y) => y >= listTop - 19 && y <= listTop - (loose ? 4 : 6) && lum(im, x, y) > limit;
  return bandGlyphs(img, x0 + 10, x0 + 92, listTop - 21, ink);
}

export function readOwner(img, listTop, x0, table, loose = false) {
  return bestShift((dy) => decode(ownerGlyphs(img, listTop + dy, x0, loose), table).trim(), loose);
}

// Your own shop (owner 2026-12-03): the white box right of the owner's name holds the mesos the shop has taken in, dark
// digits on white, right-aligned, with commas. The digit font is 9 rows tall; each row below is the glyph's columns as bits,
// left column highest (the same font as the game's number boxes). Visitors see no box, so a missing box reads as null.
const MESO_DIGITS = {
  '1.3.5.1.1.1.1.1.1': 1, 'e.11.1.1.2.2.4.8.1f': 2, 'e.11.1.1.6.1.1.11.e': 3, '2.6.6.a.a.12.1f.2.2': 4, 'f.8.10.1e.11.1.1.11.e': 5,
  'e.11.10.16.19.11.11.11.e': 6, '1f.2.2.4.4.4.8.8.8': 7, 'e.11.11.11.e.11.11.11.e': 8, 'e.11.11.11.13.d.1.11.e': 9, 'e.11.11.11.11.11.11.11.e': 0,
};
// Where the mesos box is (its left, right and top line), or null when the shop window shows none (a visitor's view).
export function findMesoBox(img, listTop, x0) {
  const left = x0 + 123, right = x0 + 215;
  if (left < 0 || right >= img.width) return null;
  const cols = Math.floor((right - left - 4) / 4);
  for (const t of [listTop - 20, listTop - 21, listTop - 19, listTop - 22, listTop - 18]) {
    if (t < 0 || t + 15 >= img.height) continue;
    let frame = 0, inside = 0;
    for (let x = left + 2; x < right - 2; x += 4) {
      if (lum(img, x, t) < 170 && lum(img, x, t + 15) < 170) frame++;
      if (lum(img, x, t + 2) > 205) inside++;
    }
    if (frame >= cols * 0.8 && inside >= cols * 0.8) return { left, right, top: t };
  }
  return null;
}
export function readShopMeso(img, listTop, x0) {
  const left = x0 + 123, right = x0 + 215;
  if (left < 0 || right >= img.width) return null;
  // The box: a dark frame around a white inside, 15 rows apart, its top line 20 rows above the list (a scaled capture can
  // put the list a row or two off, so the frame is looked for around there).
  const cols = Math.floor((right - left - 4) / 4);
  let top = -1;
  for (const t of [listTop - 20, listTop - 21, listTop - 19, listTop - 22, listTop - 18]) {
    if (t < 0 || t + 15 >= img.height) continue;
    let frame = 0, inside = 0;
    for (let x = left + 2; x < right - 2; x += 4) {
      if (lum(img, x, t) < 170 && lum(img, x, t + 15) < 170) frame++;
      if (lum(img, x, t + 2) > 205) inside++;
    }
    if (frame >= cols * 0.8 && inside >= cols * 0.8) { top = t; break; }
  }
  if (top < 0) return null;
  for (const dy of [0, -1, 1]) {
    const y0 = top + 4 + dy;
    const ink = (x, y) => lum(img, x, y) < 150;
    let text = '', ok = true, glyph = [];
    const flush = () => {
      if (!glyph.length) return;
      const w = glyph.length;
      const rows = Array.from({ length: 9 }, (_, y) => glyph.reduce((v, col, c) => v | (col[y] ? 1 << (w - 1 - c) : 0), 0));
      glyph = [];
      // A comma: ink only in the bottom row of the digit band.
      if (rows.slice(0, 8).every((v) => !v)) return;
      const d = MESO_DIGITS[rows.map((v) => v.toString(16)).join('.')];
      if (d == null) ok = false; else text += d;
    };
    for (let x = left + 3; x <= right - 3; x++) {
      const col = Array.from({ length: 9 }, (_, y) => ink(x, y0 + y));
      if (col.some(Boolean)) glyph.push(col); else flush();
    }
    flush();
    if (ok && /^\d{1,10}$/.test(text)) return Number(text);
  }
  // A scaled share (Retina 2x, Windows 125%...) is shrunk back with smoothing, so the strokes come out grey and a pixel wider
  // and no mask matches exactly: each digit is then the template that differs least from the shades on screen.
  return blurredMeso(img, left, right, top);
}

// Each digit also one column wider (a 125% share spreads the digits from 6 to 7 columns apart), stretched at each column.
const MESO_SHAPES = Object.entries(MESO_DIGITS).flatMap(([k, d]) => {
  const rows = k.split('.').map((v) => parseInt(v, 16));
  const w = d === 1 ? 3 : 5;
  const px = rows.map((v) => Array.from({ length: w }, (_, c) => (v >> (w - 1 - c)) & 1));
  const wide = Array.from({ length: w }, (_, at) => ({ d, w: w + 1, px: px.map((r) => [...r.slice(0, at + 1), ...r.slice(at)]) }));
  return [{ d, w, px }, ...wide];
});
function blurredMeso(img, left, right, top) {
  let best = null;
  // Ink is measured on a fixed scale and also against the darkest pixel of the digits, so faint strokes (a 125% share leaves
  // them mid-grey) can still count as whole strokes; the reading that fits best wins.
  let darkest = 255;
  for (let y = top + 3; y <= top + 13; y++) for (let x = left + 3; x <= right - 3; x++) darkest = Math.min(darkest, lum(img, x, y));
  for (const span of [160, Math.max(60, 235 - darkest - 15)])
  for (const dy of [0, -1, 1, -2, 2]) {
    const y0 = top + 4 + dy;
    const dark = (x, y) => Math.max(0, Math.min(1, (235 - lum(img, x, y)) / span));
    const colInk = (x) => { let m = 0; for (let y = 0; y < 9; y++) m = Math.max(m, dark(x, y0 + y)); return m; };
    let text = '', cost = 0, ok = true;
    for (let x = left + 3; x <= right - 3 && ok; ) {
      if (colInk(x) < 0.35) { x++; continue; }
      // A comma: ink only below the digit band's eighth row.
      let upper = 0;
      for (let y = 0; y < 7; y++) upper = Math.max(upper, dark(x, y0 + y), dark(x + 1, y0 + y));
      if (upper < 0.35) { x += 2; continue; }
      let pick = null;
      for (const s of MESO_SHAPES) for (const sx of [x - 2, x - 1, x, x + 1]) {
        let err = 0;
        for (let y = 0; y < 9; y++) for (let c = -1; c <= s.w; c++) {
          const want = c < 0 || c >= s.w ? 0 : s.px[y][c];
          err += Math.abs(want - dark(sx + c, y0 + y));
        }
        err /= 9 * (s.w + 2);
        if (!pick || err < pick.err) pick = { ...s, err, sx };
      }
      if (pick.err > 0.22) ok = false;
      else { text += pick.d; cost += pick.err; x = pick.sx + pick.w + 1; }
    }
    if (ok && /^\d{1,10}$/.test(text) && (!best || cost / text.length < best.cost)) best = { text, cost: cost / text.length };
  }
  return best ? Number(best.text) : null;
}

// "<qty> for <price> mesos" as read from the glyphs (spaces dropped). Blur can fuse the "me" of "mesos" into one unknown shape;
// that is accepted, but the digits themselves must all be read.
export function priceFromLine(text) {
  return parsePriceLine(text.replace(/[me?]{1,2}sos$/, 'mesos'));
}

// ---------- channel ----------
// The Change Channel window can be anywhere, so its text is not read at all: the selected cell is found by its blue and its
// channel is its position in the 8-column grid of cells around it. The mouse is usually over the window when it opens,
// and a hovered cell changes colour, so cells are recognised by kind (a neutral grey, or a blue) rather than exact colour.
const CH_DX = 70.1;
const CH_DY = 22;
const CH_COLS = 8;

const pix = (img, x, y) => {
  const i = (Math.round(y) * img.width + Math.round(x)) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
};
// The selected cell: clearly blue (measured 61,169,216; hovered it turns lighter, still blue).
const isPicked = ([r, g, b]) => b - r > 80 && g - r > 40 && b > 150;
// Any cell: neutral grey from mid to light (177 normally, lighter or darker when hovered or pressed), or the blue one.
const isCell = (p) => {
  const [r, g, b] = p;
  const hi = Math.max(r, g, b);
  return isPicked(p) || (hi - Math.min(r, g, b) < 26 && hi >= 120 && hi <= 236);
};

export function findChannel(img) {
  const { width, height } = img;
  const inside = (x, y) => x >= 0 && y >= 0 && x < width && y < height;
  for (let y = 0; y < height; y += 2) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const on = x < width && isPicked(pix(img, x, y));
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start >= 55 && x - start <= 75) {
          // Sample each neighbour cell near its right end, where the "CH.n" label never reaches.
          const px = x - 8;
          // A real cell has the grid's thin white gap on both sides; a grey window right beside the Change Channel window
          // (the SOLD ITEMS log, 2026-12-11) has none, and counting it made the row nine cells long, so the channel never read.
          const white = (x0, x1, cy) => { for (let gx = x0; gx <= x1; gx++) if (inside(gx, cy) && Math.min(...pix(img, gx, cy)) >= 228) return true; return false; };
          const cell = (cx, cy) => inside(cx, cy) && isCell(pix(img, cx, cy)) && white(Math.round(cx - 64), Math.round(cx - 56), cy) && white(Math.round(cx + 7), Math.round(cx + 13), cy);
          let col = 0;
          while (col < CH_COLS && cell(px - (col + 1) * CH_DX, y)) col++;
          let right = 0;
          while (right < CH_COLS && cell(px + (right + 1) * CH_DX, y)) right++;
          // Rows above the selected one can only hold grey cells; the window's blue title bar must not count as a row.
          const greyCell = (cx, cy) => inside(cx, cy) && !isPicked(pix(img, cx, cy)) && isCell(pix(img, cx, cy));
          let row = 0;
          while (row < 10 && greyCell(px, y - (row + 1) * CH_DY)) row++;
          // Exactly eight cells in the row, and exactly one of them blue: that is the channel grid.
          const blues = Array.from({ length: CH_COLS }, (_, k) => px + (k - col) * CH_DX).filter((cx) => inside(cx, y) && isPicked(pix(img, cx, y))).length;
          if (col + right === CH_COLS - 1 && blues === 1) return row * CH_COLS + col + 1;
        }
        start = -1;
      }
    }
  }
  return null;
}

// ---------- room ----------
// The minimap title ("Free Market <10>") uses an outlined font whose letters break into pieces, so it is not read letter by
// letter. Instead the whole title is matched as one pixel pattern: a stored prefix ("Free M...") finds it anywhere in the
// top-left of the screen, and the full line is looked up among titles already seen for each room.
const MAP_AREA_W = 600;
const MAP_AREA_H = 450;
const MAP_END_GAP = 6;
let roomAt = null;
// Pattern key of the last Free Market title seen, so a player can name a room the table does not know yet.
export let lastRoomKey = null;

function lightColumns(img, x0, x1, y0, limit = 225) {
  const cols = [];
  for (let x = x0; x < x1; x++) {
    let bits = 0;
    for (let y = 0; y < LINE_H; y++) if (lum(img, x, y0 + y) > limit) bits |= 1 << y;
    cols.push(bits);
  }
  return cols;
}

// The title from its first lit column up to a wide gap or the minimap's frame (an almost fully lit column), as one key.
export function titleKey(cols, start) {
  let end = start;
  let gap = 0;
  for (let x = start; x < cols.length && gap < MAP_END_GAP; x++) {
    if (popcount(cols[x]) >= 13) break;
    if (cols[x]) {
      end = x + 1;
      gap = 0;
    } else gap++;
  }
  return cols.slice(start, end).join('.');
}

// Column-by-column bit difference; a rescaled frame can differ from the learned title by a few pixels.
const colDiff = (a, b) => {
  let d = 0;
  for (let k = 0; k < Math.max(a.length, b.length); k++) d += popcount((a[k] ?? 0) ^ (b[k] ?? 0));
  return d;
};
const inkOf = (cols) => cols.reduce((n, c) => n + popcount(c), 0);

function findPrefix(cols, prefix, share = 0.12) {
  const budget = Math.max(3, Math.floor(inkOf(prefix) * share));
  for (let x = 0; x + prefix.length <= cols.length; x++) {
    if (!cols[x]) continue;
    let d = 0;
    for (let k = 0; k < prefix.length && d <= budget; k++) d += popcount(cols[x + k] ^ prefix[k]);
    if (d <= budget) return x;
  }
  return -1;
}

// The learned title closest to what is on screen. Every title starts with the same "Free Market <", so only the part after
// that shared prefix (the room number) is compared; "<3>" and "<4>" differ in a handful of pixels and a whole-title
// comparison would let one pass for the other. The nearest room must also clearly beat the runner-up.
function roomFor(key, rooms, rescaled = false, skip = 0) {
  if (rooms[key] !== undefined) return rooms[key];
  const tail = key.split('.').map(Number).slice(skip);
  const scored = Object.entries(rooms)
    .map(([known, room]) => ({ room, d: colDiff(tail, known.split('.').map(Number).slice(skip)) }))
    .sort((a, b) => a.d - b.d);
  const [best, second] = scored;
  if (!best) return 0;
  const ink = inkOf(tail);
  const close = best.d <= Math.max(2, Math.floor(ink * (rescaled ? 0.15 : 0.05)));
  const clear = !second || second.room === best.room || second.d - best.d >= 3;
  return close && clear ? best.room : 0;
}

// ---------- room, any number ----------
// The pattern table above knows only the rooms someone captured (room 10), so every other room came back as "unknown"
// and the player had to pick it by hand (owner's dashboard 2026-11-25: 19 scans stuck on the room). The title is set in
// Arial Bold 12 px, white with a drop shadow, so it is compared with the same words drawn in that font
// (map.title, written by scripts/scan-tools/room-title.py): first "Free Market <" finds the line, then each 7-pixel
// cell after it is told apart as one digit or the closing ">". Only the white strokes are compared (the bar's blue and
// the shadow count as nothing), by correlation, so a frame the screen scaled and smoothed still reads; a cell whose
// best fit is weak, or not clearly ahead of the next symbol, gives 0 (a Free Market room, number not read) rather
// than a guess.
const TITLE_FIT = 0.7;
const CELL_FIT = 0.75;
const CELL_LEAD = 0.1;
let titleParsed = null;
let titleAt = null;
function titleOf(t) {
  if (titleParsed?.src === t) return titleParsed;
  // Zero-mean template and its length, so a correlation is one pass over the patch.
  const piece = (hex, w) => {
    const v = Float32Array.from(hex, (c) => parseInt(c, 16) / 15);
    let mean = 0;
    for (const x of v) mean += x;
    mean /= v.length;
    let norm = 0;
    for (let i = 0; i < v.length; i++) { v[i] -= mean; norm += v[i] * v[i]; }
    return { w, v, norm: Math.sqrt(norm) };
  };
  // Where the upright stroke of the "F" sits in the drawn title: its first column, top to bottom.
  const stem = [];
  for (let y = 0; y < t.h; y++) if (parseInt(t.prefix.px[y * t.prefix.w], 16) >= 8) stem.push(y);
  // The same pieces softened by one pixel, for a frame the screen shrank and the page enlarged again (2026-11-27: at 0.67x and
  // 0.8x the crisp pieces no longer found the title at all).
  const soft = (hex, w) => {
    const h = hex.length / w, v = [...hex].map((c) => parseInt(c, 16) / 15), out = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let a = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue; const k = (dy ? 0.25 : 0.5) * (dx ? 0.25 : 0.5); a += v[yy * w + xx] * k; n += k; }
      out.push(Math.round((a / n) * 15).toString(16));
    }
    return out.join('');
  };
  titleParsed = { src: t, h: t.h, adv: t.adv, cell: t.cell, stemTop: stem[0] ?? 0, stemLen: stem.length || 9, pre: piece(t.prefix.px, t.prefix.w), glyphs: Object.entries(t.glyphs).map(([sym, hex]) => ({ sym, ...piece(hex, t.cell) })),
    softPre: piece(soft(t.prefix.px, t.prefix.w), t.prefix.w), softGlyphs: Object.entries(t.glyphs).map(([sym, hex]) => ({ sym, ...piece(soft(hex, t.cell), t.cell) })) };
  return titleParsed;
}
function roomByTitle(img, t, rescaled = false, wholeFrame = false) {
  const T = titleOf(t);
  // A rescaled frame: white strokes come back grey and a pixel wider, so the stroke cut-off is lower and the softened
  // pieces are compared, with a little less fit asked of the line (cells keep their lead over the runner-up).
  const pre = rescaled ? T.softPre : T.pre, glyphSet = rescaled ? T.softGlyphs : T.glyphs, white = rescaled ? 190 : 205;
  const titleFit = rescaled ? 0.62 : TITLE_FIT, cellFit = rescaled ? 0.66 : CELL_FIT;
  const W = wholeFrame ? img.width : Math.min(img.width, MAP_AREA_W), H = wholeFrame ? img.height : Math.min(img.height, MAP_AREA_H);
  if (W < pre.w + 3 * T.cell || H < T.h) return null;
  const L = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) L[y * W + x] = lum(img, x, y);
  // The bar's own brightness: the median of the patch (the letters cover well under half of it).
  const barOf = (x, y, w) => {
    const v = [];
    for (let yy = 0; yy < T.h; yy += 2) for (let xx = (yy >> 1) % 3; xx < w; xx += 3) v.push(L[(y + yy) * W + x + xx]);
    v.sort((a, b) => a - b);
    return v[v.length >> 1];
  };
  // How well a drawn piece fits the white strokes at (x, y): 1 is the same picture, 0 is unrelated.
  const fit = (piece, x, y, bar) => {
    if (x < 0 || y < 0 || x + piece.w > W || y + T.h > H) return -1;
    const span = Math.max(40, 255 - bar), n = piece.w * T.h;
    let sum = 0, sq = 0, dot = 0;
    for (let yy = 0, k = 0; yy < T.h; yy++) for (let xx = 0; xx < piece.w; xx++, k++) {
      const a = Math.min(1, Math.max(0, (L[(y + yy) * W + x + xx] - bar) / span));
      sum += a; sq += a * a; dot += a * piece.v[k];
    }
    const dev = Math.sqrt(Math.max(0, sq - (sum * sum) / n));
    return dev > 1e-6 && piece.norm > 1e-6 ? dot / (dev * piece.norm) : 0;
  };
  const prefixAt = (x, y) => fit(pre, x, y, barOf(x, y, pre.w));
  let best = { s: -1, x: 0, y: 0 };
  // The title rarely moves: where it was last time is tried first.
  if (titleAt && titleAt.W === W && titleAt.H === H) { const s = prefixAt(titleAt.x, titleAt.y); if (s >= 0.8) best = { s, x: titleAt.x, y: titleAt.y }; }
  if (best.s < 0) {
    // The "F" starts the line with an upright white stroke about nine pixels tall with nothing bright to its left:
    // only strokes of that height are tried, so a bright scene costs little.
    const run = new Uint8Array(W), tried = new Set();
    for (let y = 0; y <= H; y++) for (let x = 1; x < W; x++) {
      if (y < H && L[y * W + x] > white) { if (run[x] < 60) run[x]++; continue; }
      const len = run[x];
      run[x] = 0;
      if (len < T.stemLen - (rescaled ? 3 : 2) || len > T.stemLen + (rescaled ? 4 : 3)) continue;
      let lit = 0;
      for (let k = 1; k <= len; k++) if (L[(y - k) * W + x - 1] > (rescaled ? 205 : white)) lit++;
      if (lit > 2) continue;
      for (let top = y - len - T.stemTop - 1; top <= y - len - T.stemTop + 1; top++) for (let left = x - 1; left <= x + 1; left++) {
        const key = top * W + left;
        if (top < 0 || left < 0 || tried.has(key)) continue;
        tried.add(key);
        const s = prefixAt(left, top);
        if (s > best.s) best = { s, x: left, y: top };
      }
    }
  }
  if (best.s < titleFit) { titleAt = null; return null; }
  titleAt = { x: best.x, y: best.y, W, H };
  const bar = barOf(best.x, best.y, pre.w);
  // Every cell's fit for every symbol, then the room read cell by cell.
  const fits = [];
  for (let i = 0; i < 3; i++) {
    const f = {};
    for (const g of glyphSet) {
      let s = -1;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s = Math.max(s, fit(g, best.x + pre.w + i * T.adv + dx, best.y + dy, bar));
      f[g.sym] = s;
    }
    fits.push(f);
  }
  let digits = '';
  for (let i = 0; i < 3; i++) {
    const [top, next] = Object.entries(fits[i]).sort((a, b) => b[1] - a[1]);
    if (top[1] < cellFit || top[1] - (next?.[1] ?? -1) < CELL_LEAD) return wholeRoom(fits, cellFit);
    if (top[0] === '>') { const room = Number(digits); return room >= 1 && room <= 40 ? room : 0; }
    digits += top[0];
  }
  return 0;
}
// When a cell is unclear on its own (a smoothed 8 sits close to 6, 9 and 0), the whole title is weighed instead: each
// room 1-40 as "<n>" plus ">", by its mean fit over its cells. The closing ">" fits nothing else, so it pins how many
// digits there are. The best room must fit well in every cell and clearly beat every other room.
const ROOM_LEAD = 0.02; // tested on 650 shrunk/enlarged titles (rooms 7, 8, 10 real, 1-22 drawn): 0 wrong down to 0.015
function wholeRoom(fits, cellFit) {
  const scored = [];
  for (let room = 1; room <= 40; room++) {
    const str = `${room}>`;
    const cells = [...str].map((ch, k) => fits[k][ch] ?? -1);
    scored.push({ room, mean: cells.reduce((a, b) => a + b, 0) / cells.length, low: Math.min(...cells) });
  }
  scored.sort((a, b) => b.mean - a.mean);
  const [a, b] = scored;
  return a.low >= cellFit - 0.08 && a.mean >= cellFit && a.mean - b.mean >= ROOM_LEAD ? a.room : 0;
}

// Free Market room number from the minimap title; null when no Free Market title is on screen, 0 when the title is
// there but its number is not clear. The digit-by-digit reader goes first; the table of captured titles is the fallback.
export function findRoom(img, map, rescaled = false) {
  // A rescaled frame is tried with the crisp pieces first (most enlarged frames still read that way), then the soft ones.
  let read = map?.title ? roomByTitle(img, map.title) : null;
  if (!read && map?.title) { const soft = roomByTitle(img, map.title, true); if (soft || read === null) read = soft; }
  if (read) return read;
  const known = knownRoom(img, map, rescaled);
  if (known) return known;
  // A moved minimap or a desktop share can put the title outside the top-left corner.
  // Keep the small search fast; search the rest only when the title was absent, not when its number was unclear.
  if (read === null && map?.title && (img.width > MAP_AREA_W || img.height > MAP_AREA_H)) {
    read = roomByTitle(img, map.title, false, true);
    if (!read) { const soft = roomByTitle(img, map.title, true, true); if (soft || read === null) read = soft; }
  }
  return read || (read === 0 || known === 0 ? 0 : null);
}
function knownRoom(img, map, rescaled = false) {
  if (!map?.prefix?.length) return null;
  const w = Math.min(img.width, MAP_AREA_W);
  // A rescaled frame dims the title's white a little and moves a few pixels, so its cut-off and match budget are looser.
  const limit = rescaled ? 200 : 225;
  const at = (y0) => {
    const cols = lightColumns(img, 0, w, y0, limit);
    const x = findPrefix(cols, map.prefix, rescaled ? 0.3 : 0.12);
    return x < 0 ? null : { y0, key: titleKey(cols, x) };
  };
  let hit = roomAt !== null && roomAt + LINE_H <= img.height ? at(roomAt) : null;
  for (let y0 = 0; !hit && y0 + LINE_H < Math.min(img.height, MAP_AREA_H); y0++) hit = at(y0);
  if (!hit) return null;
  roomAt = hit.y0;
  lastRoomKey = hit.key;
  // 0 means "a Free Market room, but one whose title has not been learned yet".
  return roomFor(hit.key, map.rooms, rescaled, map.prefix.length);
}

export function mapColumns(img, x0, x1, y0) {
  return lightColumns(img, x0, x1, y0);
}

// ---------- scroll tier by icon colour ----------
// Scroll icons are tinted by tier, and the icon is always fully visible even when the name is cut short: grey-teal for
// Lesser (100%), brown for Intermediate (60%), yellow for Greater (10%), greyish brown for Chaos. Sold slots fade the icon
// toward white, which keeps the tint's direction but not its strength, so the tier is read from the direction of the
// average colour (what is left after removing its grey part) and how saturated it is. Measured on the game's own icons:
// Lesser 128,153,151 · Intermediate 191,114,72 · Greater 208,161,66 · Chaos 134,120,116.
const SLOT_BG = [224, 223, 212];

export function scrollTier(img, row) {
  let n = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let y = row.top + 4; y < row.top + 26; y++)
    for (let x = row.x0 + 3; x < row.x0 + ICON_W - 3; x++) {
      const i = (y * img.width + x) * 4;
      const [pr, pg, pb] = [img.data[i], img.data[i + 1], img.data[i + 2]];
      if (Math.max(pr, pg, pb) < 60 || Math.min(pr, pg, pb) > 235 || near(img.data, i, SLOT_BG, 14) || near(img.data, i, SOLD_BG, 10)) continue;
      r += pr;
      g += pg;
      b += pb;
      n++;
    }
  if (n < 40) return null;
  [r, g, b] = [r / n, g / n, b / n];
  const lo = Math.min(r, g, b);
  const hi = Math.max(r, g, b);
  const sat = (hi - lo) / hi;
  if (hi - lo < 4) return null;
  // Blue-green tint: Lesser.
  if (g > r && b > r) return 'Lesser';
  // Chaos is a nearly grey brown (134,120,116): a screen's colour profile can lift its blue above its green, so any
  // weakly tinted icon that is not Lesser's blue-green is Chaos (owner 2026-11-19: chaos scrolls were left unresolved).
  if (sat < (row.sold ? 0.09 : 0.2) && r >= g - 2 && r >= b - 2) return 'Chaos';
  if (r > g && g >= b) {
    // Yellow keeps much more green than brown does.
    return (g - lo) / (r - lo) > 0.5 ? 'Greater' : 'Intermediate';
  }
  return null;
}

// The shop's title sits in a white text field above the owner box (owner 2026-11-26: read the shop's own words too).
// Look upward from the list for the band of near-white rows across the field's left part; returns its top and height in
// game pixels, or null. Own-shop and visitor windows place the field at different heights, so it is searched, not fixed.
export function findTitleBand(img, x0, listTop) {
  const lum = (x, y) => { const i = (y * img.width + x) * 4; return (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3; };
  const from = x0 + 12, to = Math.min(img.width - 1, x0 + 300);
  const white = (y) => { let n = 0, all = 0; for (let x = from; x <= to; x += 2) { all++; if (lum(x, y) > 232) n++; } return n / all >= 0.8; };
  let bottom = -1;
  for (let y = Math.min(img.height - 1, listTop - 100); y >= Math.max(0, listTop - 230); y--) {
    if (white(y)) { if (bottom < 0) bottom = y; }
    else if (bottom >= 0) {
      const top = y + 1, h = bottom - top + 1;
      if (h >= 12 && h <= 34) return { top, h };
      bottom = -1;
    }
  }
  return null;
}

// ---------- stock count on the item icon ----------
// The white-and-blue number at the bottom left of each item icon is how many pieces are left in that line (owner 2026-12-03:
// the sales sheet must count them, not one per line). Its font is a fixed 1px-stroke bitmap: each digit is the light inner
// stroke (6 columns wide, the 1 is 3) inside a black outline, 9 rows tall, starting 27 px below the row top. Masks learned
// from saved shop frames (0-9 all seen); rows top to bottom, '#' = light stroke.
const STOCK_DIGITS = {
  0: ['.####.', '#....#', '#....#', '#....#', '#....#', '#....#', '#....#', '#....#', '.####.'],
  1: ['..#', '###', '..#', '..#', '..#', '..#', '..#', '..#', '..#'],
  2: ['.####.', '#....#', '.....#', '.....#', '....#.', '..##..', '.#....', '#.....', '######'],
  3: ['.####.', '#....#', '.....#', '.....#', '..###.', '.....#', '.....#', '#....#', '.####.'],
  4: ['....#.', '...##.', '..#.#.', '.#..#.', '#...#.', '######', '....#.', '....#.', '....#.'],
  5: ['######', '#.....', '#.....', '#####.', '.....#', '.....#', '.....#', '#....#', '.####.'],
  6: ['..###.', '.#....', '#.....', '#####.', '#....#', '#....#', '#....#', '#....#', '.####.'],
  7: ['######', '.....#', '....#.', '....#.', '...#..', '...#..', '..#...', '..#...', '.#....'],
  8: ['.####.', '#....#', '#....#', '#....#', '.####.', '#....#', '#....#', '#....#', '.####.'],
  9: ['.####.', '#....#', '#....#', '#....#', '#....#', '.#####', '.....#', '.....#', '.####.'],
};
const STOCK_H = 9;
// Light stroke: white at the top shading to pale blue, so blue is never below red; the beige slot background has less blue
// than red, the black outline is dark.
const strokeAt = (img, x, y) => {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return false;
  const i = (y * img.width + x) * 4, d = img.data;
  return d[i + 2] >= d[i] - 2 && d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 > 170;
};
// The digit whose mask fits the pixels at (x, y0) with the fewest wrong pixels, or null. The first digit must fit almost
// exactly (3 wrong pixels); the ones after it, whose place is already known, may lose part of a stroke to the icon art
// behind them (up to 8 wrong pixels) as long as over half of their stroke is there.
function stockDigit(img, x, y0, tol = 3) {
  let best = null;
  for (const [digit, rows] of Object.entries(STOCK_DIGITS)) {
    const w = rows[0].length;
    let miss = 0, hit = 0, strokes = 0;
    for (let dy = 0; dy < STOCK_H && miss <= tol; dy++)
      for (let dx = 0; dx < w; dx++) {
        const want = rows[dy][dx] === '#', got = strokeAt(img, x + dx, y0 + dy);
        if (want) strokes++;
        if (want !== got) miss++; else if (want) hit++;
      }
    if (miss <= tol && hit >= strokes * 0.55 && (!best || miss < best.miss)) best = { digit, w, miss };
  }
  return best;
}
// A scaled share shrunk back with smoothing turns the 1px stroke grey and blends it into the outline, so no pixel passes the
// light test reliably. There each digit is scored by shade: its stroke pixels should be light and the outline ring around
// them dark; pixels further out are icon art and are not looked at. The digit with the smallest average difference wins.
const STOCK_SHAPES = Object.entries(STOCK_DIGITS).map(([digit, rows]) => {
  const w = rows[0].length, on = [], off = [];
  const isOn = (x, y) => rows[y]?.[x] === '#';
  for (let y = -1; y <= STOCK_H; y++)
    for (let x = -1; x <= w; x++) {
      if (isOn(x, y)) on.push([x, y]);
      else if ([-1, 0, 1].some((a) => [-1, 0, 1].some((b) => isOn(x + a, y + b)))) off.push([x, y]);
    }
  return { digit, w, on, off };
});
const shade = (img, x, y) => {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return 0.5;
  const i = (y * img.width + x) * 4, d = img.data;
  return Math.max(0, Math.min(1, (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 - 50) / 150));
};
function softDigit(img, x, y0) {
  let best = null;
  for (const s of STOCK_SHAPES) {
    let err = 0;
    for (const [dx, dy] of s.on) err += 1 - shade(img, x + dx, y0 + dy);
    for (const [dx, dy] of s.off) err += shade(img, x + dx, y0 + dy);
    err /= s.on.length + s.off.length;
    // The narrow 1 also fits one side of a wider digit, so it must win by a clear margin.
    const score = err + (s.w < 6 ? 0.03 : 0);
    if (!best || score < best.score) best = { digit: s.digit, w: s.w, err, score };
  }
  return best;
}
function readStockSoft(img, row, limit = 0.25) {
  let best = null;
  for (const dy of [0, -1, 1, -2, 2]) {
    const y0 = row.top + 27 + dy;
    let first = null;
    // The leftmost place a digit fits (and the column after it, whichever fits better): a later digit can fit better
    // than the first one, so the best fit anywhere would skip it.
    for (let fx = row.x0 - 3; fx <= row.x0 + 5 && !first; fx++) {
      const d = softDigit(img, fx, y0);
      if (d.err > limit) continue;
      const next = softDigit(img, fx + 1, y0);
      first = next.err <= limit && next.err < d.err ? { ...next, at: fx + 1 } : { ...d, at: fx };
    }
    if (!first) continue;
    let text = '', cost = 0, d = first, x = first.at;
    while (d && text.length < 5) {
      text += d.digit; cost += d.err; x += d.w;
      d = null;
      for (let gap = 0; gap <= 3; gap++) { const n = softDigit(img, x + gap, y0); if (n.err <= limit && (!d || n.score < d.score)) d = { ...n, at: x + gap }; }
      if (d) x = d.at;
    }
    const n = Number(text), avg = cost / text.length;
    if (text[0] !== '0' && n >= 1 && n <= 32767 && (!best || text.length > best.len || (text.length === best.len && avg < best.avg))) best = { n, len: text.length, avg };
  }
  return best ? best.n : null;
}
// Digits are matched left to right from the icon's left edge, each 1-3 columns after the last; icon art after the number,
// or a line whose icon carries no number (a sold, faded line), ends the reading. The pale slot border just left of the icon
// is skipped first.
// The shade reader goes first: it reads crisp and scaled captures alike, while the exact one cut "100" to "1" on a 1.5x share.
// The exact one stays for a line the shade reader gives up on.
export function readStock(img, row) {
  return readStockSoft(img, row) ?? readStockExact(img, row);
}
function readStockExact(img, row) {
  let best = null;
  for (const dy of [0, -1, 1, -2, 2]) {
    const y0 = row.top + 27 + dy;
    let text = '';
    let x = row.x0 - 4;
    // First digit: anywhere in the first few columns of the icon.
    let first = null;
    for (let fx = row.x0 - 2; fx <= row.x0 + 4 && !first; fx++) { const d = stockDigit(img, fx, y0); if (d) { first = d; x = fx; } }
    if (!first) continue;
    let d = first;
    while (d && text.length < 5) {
      text += d.digit;
      x += d.w;
      d = null;
      for (let gap = 1; gap <= 3; gap++) { const n = stockDigit(img, x + gap, y0, 8); if (n && (!d || n.miss < d.miss)) { d = n; d.at = x + gap; } }
      if (d) x = d.at;
    }
    const n = Number(text);
    if (text[0] !== '0' && n >= 1 && n <= 32767 && (!best || text.length > String(best).length)) best = n;
  }
  return best;
}
