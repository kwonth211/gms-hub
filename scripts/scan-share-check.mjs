// Checks the shop scanner the way a visitor uses it: a real Chrome window share of the open game (never touching the game),
// under several screen setups (plain, scaled laptop, Windows 125% / 150%, a small or large window). Prints what the page
// shows for the shop, channel and room in each. Uploads, analytics and the live-viewer socket are blocked.
//   node scripts/scan-share-check.mjs [base url]      (default http://127.0.0.1:8806, dist/ served)
// Needs the game window open with a shop on screen, screen recording allowed for Chrome, and playwright-core.
import { homedir } from 'node:os';
const { chromium } = await import(process.env.PLAYWRIGHT || `${homedir()}/gms-hub-imports/2026-11-09-latest-500/batch-research/node_modules/playwright-core/index.mjs`);
const base = process.argv[2] || 'http://127.0.0.1:8806';
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const SETUPS = [
  ['plain 1x', { viewport: { width: 1200, height: 900 } }],
  ['retina 2x', { viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 }],
  ['Windows 125%', { viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1.25 }],
  ['Windows 150%', { viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1.5 }],
  ['small laptop 1280x720', { viewport: { width: 1000, height: 600 }, screen: { width: 1280, height: 720 } }],
];
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--auto-select-window-capture-source-by-title=MapleStory', '--auto-select-desktop-capture-source=MapleStory', '--window-position=1500,60', '--window-size=1200,1000'] });
const out = [];
try {
  for (const [name, ctx] of SETUPS) {
    if (only && !only.some((o) => name.includes(o))) continue;
    const context = await browser.newContext(ctx), page = await context.newPage();
    await page.route('**/*', (r) => { const u = r.request().url(); return /cdn-cgi\/rum|cloudflareinsights|google-analytics|googletagmanager|clarity|doubleclick|googlesyndication|adfit|kakao|tool-report|\/listings(\/|$|\?)|__scan\/frame/.test(u) && r.request().method() !== 'GET' || /cdn-cgi\/rum|google-analytics|googletagmanager|clarity|doubleclick|googlesyndication|adfit/.test(u) ? r.abort() : r.continue(); });
    await page.routeWebSocket(/presence/, () => {});
    await page.goto(`${base}/ko/tools/scan/`, { waitUntil: 'load' });
    await page.waitForTimeout(2000);
    await page.evaluate(() => document.querySelector('#scan-start').scrollIntoView());
    await page.click('#scan-start');
    let last = '';
    for (let i = 0; i < 25; i++) {
      await page.waitForTimeout(1000);
      last = await page.evaluate(() => ['share', 'shop', 'channel', 'room', 'upload'].map((k) => { const li = document.getElementById(`check-${k}`); return li ? `${k}:${li.dataset.state}:${li.querySelector('small')?.textContent?.slice(0, 50)}` : ''; }).filter(Boolean).join(' | '));
    }
    const rows = await page.evaluate(() => document.querySelectorAll('#scan-results tr, #scan-results li, #scan-results .scan-row').length);
    out.push(`## ${name}\n   ${last}\n   result rows on page: ${rows}`);
    console.log(out.at(-1));
    await context.close();
  }
} finally { await browser.close(); }
