// "다음에 볼 것 / Next" (2026-12-08): pages people land on from search or a shared link were read one page deep
// (shop links 1.08 pages a visit, the glove-attack guide 1.03). A short row of cards at the end of those pages points to
// the page that fits what the reader came for. assets/shop-page.js draws the same markup in the browser.
// links: [{ href, title, sub?, icon? (HTML), id (short, for the data-discover content id), hot? }]
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function nextSteps({ lang, place, links, title }) {
  const ko = lang === 'ko';
  const shown = links.filter(Boolean);
  if (!shown.length) return '';
  const head = title || (ko ? '다음에 볼 것' : 'Next');
  return `<nav class="next-steps" aria-label="${esc(head)}"><h2>${esc(head)}</h2><ul>${shown.map((l) => `<li><a href="${esc(l.href)}"${l.hot ? ' class="is-hot"' : ''} data-discover="next_step" data-discover-place="${esc(place)}" data-discover-id="${esc(l.id || '')}">${l.icon ? `<span class="ns-ico">${l.icon}</span>` : ''}<span class="ns-text"><strong>${esc(l.title)}</strong>${l.sub ? `<small>${esc(l.sub)}</small>` : ''}</span><span class="ns-go" aria-hidden="true">→</span></a></li>`).join('')}</ul></nav>`;
}
