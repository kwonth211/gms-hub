// Choose one layout before the official SDK sees the ad units. Never refresh ads on a timer or resize.
(() => {
  // Plus members see no ads (owner, 2026-12-08). <html data-noads> is set in the head from the gms-plus key that
  // assets/account.js keeps, so the units are dropped before the SDK ever loads; gmsHideAds also runs when Plus is
  // confirmed while a page is already open.
  const hideAll = () => {
    for (const el of document.querySelectorAll('[data-ad-placement], .ad-rails, ins.kakao_ad_area')) el.remove();
    delete document.body.dataset.rails;
  };
  globalThis.gmsHideAds = () => { document.documentElement.dataset.noads = '1'; hideAll(); };
  if (document.documentElement.dataset.noads) { hideAll(); return; }
  const candidates = [...document.querySelectorAll('ins.kakao_ad_area[data-min]')];
  // Coupang's own slot (data-cp-place) holds no AdFit unit and must stay.
  const placements = [...document.querySelectorAll('[data-ad-placement]:not([data-cp-place])')];
  const width = document.documentElement.clientWidth;
  // Live market opened on an item: on a wide screen the list shares the row with the item panel and is about half as wide,
  // so the 728px banner would not fit and would drop below the whole list. The list's ad takes the 320px unit there.
  const marketSplit = width > 1050 && /[?&]item=/.test(location.search);
  const room = unit => (marketSplit && unit.closest('#mb-ad-mid') ? Math.min(width, 700) : width);
  const active = candidates.filter(unit => {
    const fits = room(unit) >= Number(unit.dataset.min) && room(unit) <= Number(unit.dataset.max);
    if (!fits) unit.remove();
    return fits;
  });
  const clean = () => {
    for (const placement of placements) if (!placement.querySelector('ins.kakao_ad_area')) placement.remove();
    for (const rails of document.querySelectorAll('.ad-rails:not(.partner-rails)')) if (!rails.querySelector('ins.kakao_ad_area')) rails.remove();
  };
  clean();
  if (!active.length) return;

  active.forEach((unit, index) => {
    // AdFit requires a distinct NO-AD callback name for each unit on a page.
    const name = `gmsAdfitNoAd${index}`;
    window[name] = () => { unit.remove(); clean(); };
    unit.dataset.adOnfail = name;
  });
  const sdk = document.createElement('script');
  sdk.src = 'https://t1.kakaocdn.net/kas/static/ba.min.js';
  sdk.async = true;
  sdk.charset = 'utf-8';
  sdk.onerror = () => { for (const unit of active) unit.remove(); clean(); };
  document.body.append(sdk);

  // A resized window must not keep an off-screen or oversized ad. A new layout loads on the next navigation.
  window.addEventListener('resize', () => {
    const available = document.documentElement.clientWidth;
    for (const unit of active) {
      if (available < Number(unit.dataset.adWidth) || (unit.closest('.ad-rail') && available < Number(unit.dataset.min))) unit.remove();
    }
    clean();
  }, { passive: true });
})();
