// Refreshes data/quest-names.json: each quest's Korean name from the Classic World client (one request for the whole list).
// The AI search and the Korean quest list use them ("나무 심기" was asked on 12/16 and only English names were known).
// Run by hand after a patch: node scripts/fetch-quest-names.mjs [version]
import { writeFileSync } from 'node:fs';

const VERSION = process.argv[2] || '1.2';
const res = await fetch(`https://maplestory.io/api/MCW/${VERSION}/quest`);
if (!res.ok) throw new Error(`maplestory.io ${res.status}`);
const names = {};
for (const q of await res.json()) if (q.names?.ko && q.names.ko !== q.names.en) names[q.id] = q.names.ko.replace(/�/g, ' ').replace(/ {2,}/g, ' ').trim();
writeFileSync(new URL('../data/quest-names.json', import.meta.url), JSON.stringify({ updated: new Date().toISOString().slice(0, 10), source: `https://maplestory.io/api/MCW/${VERSION}/quest`, ko: names }, null, 1) + '\n');
console.log(`${Object.keys(names).length} Korean quest names`);
