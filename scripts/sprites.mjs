// Original pixel-art sprites drawn for GMS Hub. Each row is a string; '.' is transparent.
const PALETTES = {
  mushroom: { o: '#ff8a1f', O: '#d9620b', w: '#fff3e0', s: '#f5deb3', S: '#d7b98a', k: '#2b1d14' },
  slime: { g: '#1f6b2a', G: '#5cc46a', l: '#c8f2cf', k: '#14301a', m: '#1f6b2a' },
  scroll: { b: '#6d4c2f', P: '#e8c98f', p: '#fbeccc', k: '#8a6a45' },
  coin: { y: '#9c6b00', Y: '#ffcf3f', h: '#fff1b3' },
  clock: { k: '#33404d', w: '#eef2f6', r: '#ff5a4f' },
  hammer: { k: '#2b333b', G: '#9fb2bf', H: '#d4dee5', b: '#8d6040' },
  book: { k: '#1c2340', R: '#4f7cff', w: '#eef2ff', l: '#9fb4ff' },
  chat: { k: '#1c2340', w: '#f2f4ff', B: '#5865f2' },
  crown: { k: '#5a3d00', Y: '#ffcf3f', R: '#ff4f6d' },
  megaphone: { k: '#2a2f3a', R: '#ff6b4a', Y: '#ffe08a' },
  // A market stall with a striped awning: the 거래 menu (owner, 2026-11-24: "a shop feel").
  shop: { k: '#3b2a1f', R: '#ff6b4a', w: '#fff3e0', b: '#b0805a', B: '#8d6040', d: '#5a4030', Y: '#ffcf3f', h: '#fff1b3', G: '#5cc46a' },
  sword: { k: '#22303b', w: '#dfe9f1', Y: '#ffcf3f', b: '#8d6040' },
  bag: { k: '#3b2a1f', b: '#b0805a', Y: '#ffcf3f' },
  star: { k: '#7a4a00', Y: '#ffcf3f', h: '#fff1b3' },
  tree: { k: '#123d22', G: '#2f9e4f', g: '#5cc46a', b: '#6d4c2f' },
  leaf: { r: '#e0452b', R: '#a8321f', o: '#f7a23b', b: '#6d3b1f' },
  snow: { w: '#d6eafc', b: '#a3cbee', B: '#6fa5d6' },
  cursor: { k: '#4a2208', w: '#fff3e0', o: '#ffb347' },
  cursorOn: { k: '#4a2208', w: '#ff9a3c', o: '#ffd27a' }
};

const ARROW = [
  'k...........',
  'kk..........',
  'kwk.........',
  'kwwk........',
  'kwwwk.......',
  'kwwwwk......',
  'kwwwwwk.....',
  'kwwwwwwk....',
  'kwwwwwwwk...',
  'kwwwwwwwwk..',
  'kwwwwwkkkkk.',
  'kwwkowk.....',
  'kwk.kowk....',
  'kk..kowk....',
  'k....kowk...',
  '.....kkk....'
];
const GRIDS = {
  // Winter (owner 2026-12-11): the falling touch is a snowflake instead of the maple leaf.
  snow: [
    '....w....',
    '.w..w..w.',
    '..w.w.w..',
    '...bwb...',
    'wwwwBwwww',
    '...bwb...',
    '..w.w.w..',
    '.w..w..w.',
    '....w....'
  ],
  leaf: [
    '.....r.....',
    '....rrr....',
    '.r..rrr..r.',
    '.rr.rrr.rr.',
    '..rrrrrrr..',
    'rrrrrorrrrr',
    '.rrrrorrrr.',
    '..rrrorrr..',
    '...rrorr...',
    '..R..o..R..',
    '.....b.....',
    '.....b.....'
  ],
  cursor: ARROW,
  cursorOn: ARROW,
  mushroom: [
    '.....oooooo.....',
    '...oooooooooo...',
    '..oowwoooooooo..',
    '.oowwwooooowwoo.',
    '.ooowooooooowwo.',
    'oooooooooooooooo',
    'oooooooooooooooo',
    '.OOOOOOOOOOOOOO.',
    '...ssssssssss...',
    '...sskssssksss..',
    '...sskssssksss..',
    '...ssssssssss...',
    '....sSssssSs....',
    '.....ssssss.....'
  ],
  slime: [
    '.......gg.......',
    '......gGGg......',
    '.....gGGGGg.....',
    '....gGGGGGGg....',
    '...gGlGGGGGGg...',
    '..gGllGGGGGGGg..',
    '..gGGGkGGGkGGg..',
    '.gGGGGkGGGkGGGg.',
    '.gGGGGGGGGGGGGg.',
    '.gGGGGGmmGGGGGg.',
    '.gGGGGGGGGGGGGg.',
    '..gggggggggggg..'
  ],
  scroll: [
    '..bbbbbbbbbbbb..',
    '.bPPPPPPPPPPPPb.',
    '.bPbbbbbbbbbbPb.',
    '..bpppppppppb...',
    '..bpkkkkkkkpb...',
    '..bpppppppppb...',
    '..bpkkkkkpppb...',
    '..bpppppppppb...',
    '..bpkkkkkkkpb...',
    '..bpppppppppb...',
    '.bPbbbbbbbbbbPb.',
    '.bPPPPPPPPPPPPb.',
    '..bbbbbbbbbbbb..'
  ],
  coin: [
    '.....yyyyyy.....',
    '...yyYYYYYYyy...',
    '..yYhYYYYYYYYy..',
    '.yYhYyyyyyYYYYy.',
    '.yYYyYYYYYYYYYy.',
    'yYYYyYYYYYYYYYYy',
    'yYYYYyyyyyYYYYYy',
    'yYYYYYYYYYyYYYYy',
    'yYYYYYYYYYyYYYYy',
    '.yYYyyyyyyYYYYy.',
    '.yYYYYYYYYYYYYy.',
    '..yYYYYYYYYYYy..',
    '...yyYYYYYYyy...',
    '.....yyyyyy.....'
  ],
  clock: [
    '.....kkkkkk.....',
    '...kkwwwwwwkk...',
    '..kwwwwrwwwwwk..',
    '.kwwwwwrwwwwwwk.',
    '.kwwwwwrwwwwwwk.',
    'kwwwwwwrwwwwwwwk',
    'kwwwwwwkkkkkwwwk',
    'kwwwwwwwwwwwwwwk',
    'kwwwwwwwwwwwwwwk',
    '.kwwwwwwwwwwwwk.',
    '.kwwwwwwwwwwwwk.',
    '..kwwwwwwwwwwk..',
    '...kkwwwwwwkk...',
    '.....kkkkkk.....'
  ],
  hammer: [
    '.kkkkkkkkkk.....',
    'kHHHHHHHHHGk....',
    'kHGGGGGGGGGk....',
    'kGGGGGGGGGGk....',
    '.kkkkbbkkkk.....',
    '.....bb.........',
    '.....bb.........',
    '.....bb.........',
    '.....bb.........',
    '.....bb.........',
    '....kbbk........',
    '....kkkk........'
  ],
  book: [
    '.kkkkkkkkkkkk...',
    '.kRRRRRRRRRRkk..',
    '.kRwwwwwwwwRklk.',
    '.kRwkkkkkkwRklk.',
    '.kRwwwwwwwwRklk.',
    '.kRwkkkkwwwRklk.',
    '.kRwwwwwwwwRklk.',
    '.kRRRRRRRRRRklk.',
    '.kkkkkkkkkkkklk.',
    '..klllllllllllk.',
    '...kkkkkkkkkkkk.'
  ],
  chat: [
    '..kkkkkkkkkkkk..',
    '.kwwwwwwwwwwwwk.',
    'kwwwwwwwwwwwwwwk',
    'kwwBBwwBBwwBBwwk',
    'kwwBBwwBBwwBBwwk',
    'kwwwwwwwwwwwwwwk',
    '.kwwwwwwwwwwwwk.',
    '..kkkwkkkkkkkk..',
    '....kwk.........',
    '....kk..........'
  ],
  crown: [
    'k......k......k.',
    'kYk...kYk...kYk.',
    'kYYk.kYYYk.kYYk.',
    'kYYYkYYYYYkYYYk.',
    'kYYYYYYRYYYYYYk.',
    'kYYYYYRRRYYYYYk.',
    'kYYYYYYRYYYYYYk.',
    'kkkkkkkkkkkkkkk.'
  ],
  shop: [
    '.kkkkkkkkkkkkkk.',
    'kRRwwRRwwRRwwRRk',
    'kRRwwRRwwRRwwRRk',
    'kRRwwRRwwRRwwRRk',
    'kRkwwkRkwwkRkwwk',
    '.k.kk.k.kk.k.kk.',
    '..kbddddddddbk..',
    '..kbddYYddGdbk..',
    '..kbdYhhYdGGbk..',
    '..kbbbbbbbbbbk..',
    '..kBBBBBBBBBBk..',
    '..kBBBBBBBBBBk..',
    '..kkkkkkkkkkkk..'
  ],
  megaphone: [
    '...........kk...',
    '.........kkYk...',
    '.......kkYYYk...',
    '.kkkkkkYYYYYk...',
    '.kRRRRkYYYYYk.k.',
    '.kRRRRkYYYYYkk..',
    '.kRRRRkYYYYYk.k.',
    '.kkkkkkYYYYYk...',
    '...kk..kkYYYk...',
    '...kk....kkYk...',
    '...kk......kk...'
  ],
  sword: [
    '.............kk',
    '............kwk',
    '...........kwwk',
    '..........kwwk.',
    '.........kwwk..',
    '........kwwk...',
    '...kk..kwwk....',
    '...kYkkwwk.....',
    '....kYYwk......',
    '.....kYYk......',
    '....kkkYYk.....',
    '...kbbk.kYk....',
    '..kbbk...kk....',
    '..kbk..........',
    '..kk...........'
  ],
  bag: [
    '.....kkkk.....',
    '....kbbbbk....',
    '.....kbbk.....',
    '....kkkkkk....',
    '...kbbbbbbk...',
    '..kbbYYYbbbk..',
    '.kbbYbbbbbbbk.',
    '.kbbbYYbbbbbk.',
    '.kbbbbbYbbbbk.',
    '.kbbYYYbbbbbk.',
    '..kbbbbbbbbk..',
    '...kkkkkkkk...'
  ],
  star: [
    '.......k.......',
    '......kYk......',
    '......khk......',
    '.....kYhYk.....',
    'kkkkkkYYYkkkkkk',
    'kYYhYYYYYYYYYYk',
    '.kYYYYYYYYYYYk.',
    '..kYYYYYYYYYk..',
    '...kYYYYYYYk...',
    '...kYYYYYYYk...',
    '..kYYYYkYYYYk..',
    '..kYYYk.kYYYk..',
    '.kYYk.....kYYk.',
    '.kkk.......kkk.'
  ],
  tree: [
    '......kkkk......',
    '....kkggggkk....',
    '...kgggGGgggk...',
    '..kggGGGGGGggk..',
    '.kgGGGGGGGGGGgk.',
    '.kGGGGGGGGGGGGk.',
    'kGGGGGGGGGGGGGGk',
    'kGGGGGGGGGGGGGGk',
    '.kGGGGGGGGGGGGk.',
    '..kkkGGGGGGkkk..',
    '.....kkbbkk.....',
    '......kbbk......',
    '......kbbk......',
    '.....kbbbbk.....'
  ]
};

// Returns <g> content of 1x1 rects plus the sprite's width and height.
export function spriteRects(name) {
  const grid = GRIDS[name];
  const pal = PALETTES[name];
  const w = Math.max(...grid.map((r) => r.length));
  let rects = '';
  grid.forEach((row, y) => {
    // Merge horizontal runs of the same color to keep the SVG small.
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      let run = 1;
      while (x + run < row.length && row[x + run] === c) run++;
      if (c !== '.' && pal[c]) rects += `<rect x="${x}" y="${y}" width="${run}" height="1" fill="${pal[c]}"/>`;
      x += run;
    }
  });
  return { rects, w, h: grid.length };
}

export function spriteSvg(name, size = 32, extra = '') {
  const { rects, w, h } = spriteRects(name);
  const side = Math.max(w, h);
  return `<svg class="sprite" ${extra} width="${size}" height="${size}" viewBox="${-(side - w) / 2} ${-(side - h) / 2} ${side} ${side}" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
}

// Pixel landscape for the home hero, built from the sprites above.
export function heroScene({village=false} = {}) {
  const place = (name, x, y, scale, cls = '') => {
    let { rects } = spriteRects(name);
    // Recolour only this scene's trees; shared icons and game characters keep their own palette.
    if (name === 'tree') rects = rects.replaceAll('#123d22', 'var(--autumn-tree-edge)')
      .replaceAll('#2f9e4f', 'var(--autumn-tree-shade)').replaceAll('#5cc46a', 'var(--autumn-tree-light)');
    const toy = ['mushroom', 'slime', 'coin'].includes(name);
    return toy
      ? `<g data-hero-prop="${name}" transform="translate(${x} ${y}) scale(${scale})"><g class="hero-prop-art ${cls}">${rects}</g></g>`
      : `<g class="${cls}" transform="translate(${x} ${y}) scale(${scale})">${rects}</g>`;
  };
  const cloud = (x, y, s) =>
    `<g transform="translate(${x} ${y}) scale(${s})" fill="#ffe0b4" opacity=".22"><rect x="2" y="0" width="6" height="1"/><rect x="1" y="1" width="10" height="1"/><rect x="0" y="2" width="14" height="2"/><rect x="1" y="4" width="12" height="1"/></g>`;
  return `<svg class="hero-scene hero-autumn" viewBox="${village ? '111 25 128 113' : '0 0 320 120'}" preserveAspectRatio="xMidYMax ${village ? 'meet' : 'slice'}" shape-rendering="crispEdges" aria-hidden="true">
<defs>
<linearGradient id="autumn-sky" x1="0" y1="0" x2="1" y2=".8"><stop offset="0" stop-color="var(--autumn-sky-start)"/><stop offset=".55" stop-color="var(--autumn-sky-mid)"/><stop offset="1" stop-color="var(--autumn-sky-end)"/></linearGradient>
<radialGradient id="autumn-afterglow"><stop offset="0" stop-color="#ffd596" stop-opacity=".23"/><stop offset="1" stop-color="#ffd596" stop-opacity="0"/></radialGradient>
</defs>
<rect width="320" height="120" fill="url(#autumn-sky)"/>
<ellipse cx="246" cy="41" rx="86" ry="62" fill="url(#autumn-afterglow)"/>
<g fill="#ffe0a5" opacity=".045"><path d="M210 0h13l61 104h-29Z"/><path d="M236 0h8l69 104h-23Z"/><path d="M256 0h6l58 82v30Z"/></g>
${cloud(20, 12, 2)}${cloud(144, 8, 1.25)}${cloud(274, 18, 1.6)}
<path d="M0 86 L30 70 L60 80 L95 62 L130 78 L170 60 L210 76 L250 64 L290 74 L320 66 L320 120 L0 120Z" fill="var(--autumn-hill-far)"/>
<path d="M0 96 L40 86 L80 94 L120 84 L160 92 L200 82 L240 92 L280 86 L320 92 L320 120 L0 120Z" fill="var(--autumn-hill-near)"/>
${place('tree', 8, 66, 2)}${place('tree', 276, 62, 2.4)}${place('tree', 236, 74, 1.6)}
<rect y="104" width="320" height="16" fill="var(--autumn-ground)"/><rect y="104" width="320" height="3" fill="var(--autumn-grass)"/>
<g fill="var(--autumn-speck, #dba35c)" opacity=".65"><rect x="166" y="108" width="2" height="1"/><rect x="180" y="110" width="1" height="1"/><rect x="237" y="109" width="2" height="1"/><rect x="266" y="108" width="1" height="1"/><rect x="294" y="111" width="2" height="1"/></g>
${place('mushroom', 150, 88, 1.15, 'bob')}${place('slime', 186, 92, 1, 'bob2')}${place('mushroom', 214, 90, 1, 'bob3')}${place('slime', 120, 93, 0.9, 'bob3')}
${place('coin', 172, 70, 0.7, 'float')}${place('coin', 200, 66, 0.6, 'float2')}
</svg>`;
}

// App icon as a PNG (home-screen install): the sprite scaled up on a square background, with a safe margin so
// Android's round "maskable" crop never cuts into the art. Pure Node: raw RGBA rows, zlib, CRC32.
import { deflateSync } from 'node:zlib';
// The sprite at a whole-number scale on a transparent background, as a data URI: the custom mouse cursors.
export function spriteDataPng(name, scale) {
  const grid = GRIDS[name], pal = PALETTES[name];
  const w = Math.max(...grid.map((r) => r.length)), h = grid.length;
  const W = w * scale, H = h * scale;
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 4 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      const c = grid[Math.floor(y / scale)][Math.floor(x / scale)];
      if (c && c !== '.' && pal[c]) raw.set([...rgb(pal[c]), 255], y * (W * 4 + 1) + 1 + x * 4);
    }
  }
  return `data:image/png;base64,${pngFile(W, H, raw).toString('base64')}`;
}

export function spritePng(name, size, bg = '#f6f1e7') {
  const grid = GRIDS[name], pal = PALETTES[name];
  const w = Math.max(...grid.map((r) => r.length)), h = grid.length;
  const scale = Math.floor((size * 0.62) / Math.max(w, h));
  const ox = Math.floor((size - w * scale) / 2), oy = Math.floor((size - h * scale) / 2);
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const back = rgb(bg);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const gx = Math.floor((x - ox) / scale), gy = Math.floor((y - oy) / scale);
      const c = x >= ox && y >= oy && gy < h && gx < w ? grid[gy][gx] : '.';
      const [r, g, b] = c && c !== '.' && pal[c] ? rgb(pal[c]) : back;
      raw.set([r, g, b, 255], y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  return pngFile(size, size, raw);
}

// RGBA rows (each with a leading filter byte) → a PNG file. Pure Node: zlib and CRC32.
function pngFile(w, h, raw) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
