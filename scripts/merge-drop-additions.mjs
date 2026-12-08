// Adds the drops in data/drop-additions.json to data/monsters.json (2026-12-08, owner: fill the drop lists that the
// 11/10 snapshot missed; permission for the reference data was obtained by the owner). Idempotent: a drop the monster
// already lists is skipped, so the script can run again after any re-import (import-monsters.mjs calls it at the end).
// Added drops are 'limited' (no repeated reports behind them) and carry added: <date> so they can be told apart.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export function mergeDropAdditions(monsters, additions) {
  let added = 0;
  for (const m of monsters) {
    const extra = additions.monsters[m.id];
    if (!extra) continue;
    const have = new Set(m.drops.map((d) => d.itemId));
    for (const d of extra) {
      if (have.has(d.itemId)) continue;
      m.drops.push({ itemId: d.itemId, en: d.en, ...(d.ko ? { ko: d.ko } : {}), cat: d.cat, ...(d.lv ? { lv: d.lv } : {}), confidence: 'limited', added: additions.updated });
      have.add(d.itemId);
      added++;
    }
  }
  return added;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = 'data/monsters.json';
  const data = JSON.parse(fs.readFileSync(file));
  const additions = JSON.parse(fs.readFileSync('data/drop-additions.json'));
  const n = mergeDropAdditions(data.monsters, additions);
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  console.log(`${n} drops added`);
}
