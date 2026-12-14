// The feed and the Discord worker use the same literal, all-words search.
export const fold = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
export function keywordWords(s) {
  return [...new Set(fold(s).split(' ').filter(Boolean))].sort();
}
export function matchesWords(hay, words) {
  return words.every(word => hay.includes(word));
}
export function keywordRule(body) {
  if (typeof body?.keyword !== 'string' || body.keyword.length > 160 || /[\p{Cc}\p{Cf}]/u.test(body.keyword)) return null;
  const keyword = body.keyword.normalize('NFKC').trim().replace(/\s+/gu, ' ');
  const { source = 'all', intent = 'all' } = body;
  const words = keywordWords(keyword);
  if (keyword.length > 40 || words.length > 6 || !words.some(w => /[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(w))
    || !['game','free','all'].includes(source) || !['sell','buy','all'].includes(intent)) return null;
  return { keyword, source, intent, canonical: words.join(' '), locale: body.lang === 'ko' ? 'ko' : 'en' };
}

// Match common party and trade abbreviations in both the search and the DM.
const aliases = [
  [/\bkpq\b|커닝(?:시티)?\s*파퀘|커파/u, 'kpq 커파 커닝 파퀘'],
  [/\blpq\b|루디(?:브리엄)?\s*파퀘|루파/u, 'lpq 루파 루디 파퀘'],
  [/\bgfa\b|gloves? (?:for )?(?:att|attack) scroll|장갑 공격력|장공/u, 'gfa 장공 장갑 공격력'],
  [/\bsteely\b|뇌전/u, 'steely 뇌전 수리검']
];
export function searchText(fields) {
  const text = fold(fields.filter(Boolean).join(' '));
  return [text, ...aliases.filter(([pattern]) => pattern.test(text)).map(([, a]) => a)].join(' ');
}
