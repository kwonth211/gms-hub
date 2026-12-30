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
  // Same on a small laptop: between the two rails the list is narrower than 728px.
  const room = unit => {
    const box = unit.closest('.mb-ad-mid')?.parentElement;
    return box && (marketSplit || box.clientWidth < 728) ? Math.min(width, 700) : width;
  };
  // 320x100 against the 320x200 AdFit added on 2026-12-28: half the phone page views each, picked before the SDK loads.
  // Compare revenue per 1,000 views in the AdFit report after two weeks, then keep one. Wide windows keep the low one.
  const tall = width < 760 && Math.random() < 0.5;
  const active = candidates.filter(unit => {
    const pair = unit.dataset.adWidth === '320' && unit.parentElement.querySelector('ins[data-ad-height="200"]');
    const fits = (!pair || (unit.dataset.adHeight === '200') === tall) && room(unit) >= Number(unit.dataset.min) && room(unit) <= Number(unit.dataset.max);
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
    // Room for the taller banner from the start, so nothing below jumps when it arrives.
    if (unit.dataset.adHeight === '200') unit.closest('.ad-slot').style.minHeight = '222px';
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
  // Ads load on the visitor's first mouse move, touch or key. Since late December about 900 one-page visits a day (China,
  // desktop, November: under 10) look automated, and each one asked for three ads.
  const signs = ['pointermove', 'pointerdown', 'touchstart', 'wheel', 'keydown'];
  const start = event => {
    if (!event.isTrusted) return;
    for (const sign of signs) window.removeEventListener(sign, start, true);
    if (active.some(unit => unit.isConnected)) document.body.append(sdk);
  };
  for (const sign of signs) window.addEventListener(sign, start, { capture: true, passive: true });

  // A resized window must not keep an off-screen or oversized ad. A new layout loads on the next navigation.
  window.addEventListener('resize', () => {
    const available = document.documentElement.clientWidth;
    for (const unit of active) {
      if (available < Number(unit.dataset.adWidth) || (unit.closest('.ad-rail') && available < Number(unit.dataset.min))) unit.remove();
    }
    clean();
  }, { passive: true });
})();
