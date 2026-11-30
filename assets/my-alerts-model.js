// Empty means all prices; undefined means invalid. Never silently strip an unknown suffix.
export function parseAlertPrice(value) {
  const t = String(value ?? '').trim().toLowerCase().replace(/[,\s]/g, '');
  if (!t) return null;
  let n;
  const simple = t.match(/^(\d+(?:\.\d+)?)([kmb만억])?$/);
  if (simple) n = Number(simple[1]) * ({ k: 1e3, m: 1e6, b: 1e9, '만': 1e4, '억': 1e8 }[simple[2]] || 1);
  else {
    const mixed = t.match(/^(?:(\d+)억)?(?:(\d+)천)?(?:(\d*)만)?$/);
    if (!mixed || !mixed.slice(1).some(Boolean)) return undefined;
    n = Number(mixed[1] || 0) * 1e8 + Number(mixed[2] || 0) * (t.includes('만') ? 1e7 : 1e3) + Number(mixed[3] || 0) * 1e4;
  }
  return Number.isSafeInteger(n) && n >= 1 && n <= 1e10 ? n : undefined;
}

export const escapeAlertHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const alertIcon = (name) => {
  if (name === 'bell') return '<svg class="alert-icon alert-bell-gold" viewBox="0 0 64 64" aria-hidden="true"><image href="/assets/notification-bell.svg" width="64" height="64"/></svg>';
  const paths = {
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"/><path d="M10 21h4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 6a8 8 0 0 1 13.3 3M4.6 15A8 8 0 0 0 17.9 18"/>',
    edit: '<path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15v5Z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    chat: '<path d="M21 11a9 9 0 0 1-9 9H4l-2 2v-11a9 9 0 0 1 19 0Z"/><path d="M7 10h10M7 14h6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v.1"/>',
  };
  return `<svg class="alert-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.bell}</svg>`;
};
