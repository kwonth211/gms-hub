// Floating hover cards (item tooltips) must show above modal dialogs. A dialog opened with showModal() sits in the
// browser's top layer, which no z-index can beat, so the card goes there too: a manual popover, re-opened each time it
// appears so it lands above whatever dialog was opened since (owner 2026-12-02: the item card hid under the /trade/
// shop dialog). Browsers without popovers keep the old z-index behaviour.
export function raise(el) {
  if (typeof el.showPopover !== 'function') return;
  if (!el.hasAttribute('popover')) el.setAttribute('popover', 'manual');
  try {
    if (el.matches(':popover-open')) el.hidePopover();
    el.showPopover();
  } catch (e) {}
}
export function lower(el) {
  if (typeof el.hidePopover !== 'function' || !el.hasAttribute('popover')) return;
  try { if (el.matches(':popover-open')) el.hidePopover(); } catch (e) {}
}
