// motion checker. Paste into DevTools or run with Playwright page.evaluate(src) AFTER exercising the
// page (open the menus, toggle the switches) so transitions are declared on the elements you care about.
// Reads CSS transitions/animations on every element plus running Web Animations. Returns {summary, rows}.
(() => {
  const rows = [];
  const label = (el) => { if (!el || !el.tagName) return String(el); let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; if (el.classList && el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.'); return s; };
  const ms = (v) => v.trim().endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000;
  const LAYOUT = /^(width|height|top|left|right|bottom|margin|padding|inset|min-|max-|border-width|font-size|line-height|gap)/;
  const isSurface = (el) => el.matches('dialog,[role=dialog],[role=menu],[role=listbox],[popover],.sheet,.drawer,.panel');

  // 1. Reduced motion: is there any rule for it at all?
  let reducedRules = 0, sheetsRead = 0;
  for (const sh of document.styleSheets) {
    let rules; try { rules = sh.cssRules; sheetsRead++; } catch (e) { continue; }
    const walk = (list) => { for (const r of list) { if (r.media && /prefers-reduced-motion/.test(r.media.mediaText)) reducedRules++; if (r.cssRules) walk(r.cssRules); } };
    walk(rules);
  }
  const usesMatchMedia = /prefers-reduced-motion/.test([...document.scripts].map(s => s.textContent).join('\n'));
  if (!reducedRules && !usesMatchMedia) rows.push({ el: 'document', rule: 'no prefers-reduced-motion handling found (CSS or inline script)', got: sheetsRead + ' sheets read' });

  // 2. Declared transitions and animations
  for (const el of document.querySelectorAll('body *')) {
    if (!el.getClientRects().length) continue;            // not rendered (closed panel, hidden): its resting/exit timing is not an arrival
    const cs = getComputedStyle(el);
    const props = cs.transitionProperty.split(',').map(s => s.trim());
    const durs = cs.transitionDuration.split(',').map(ms);
    const eases = cs.transitionTimingFunction.split(/,(?![^(]*\))/).map(s => s.trim());
    props.forEach((p, i) => {
      const d = durs[i % durs.length], e = eases[i % eases.length];
      if (!d) return;
      if (p === 'all') rows.push({ el: label(el), rule: 'transition: all (animates layout by accident; name the properties)', got: d + 'ms' });
      else if (LAYOUT.test(p)) rows.push({ el: label(el), rule: 'animates a layout property (use transform/opacity, or the grid 0fr->1fr / FLIP pattern)', got: p + ' ' + d + 'ms' });
      if (d > 500 && !isSurface(el)) rows.push({ el: label(el), rule: 'component motion over 500ms', got: p + ' ' + d + 'ms' });
      if (d > 700) rows.push({ el: label(el), rule: 'any UI motion over 700ms feels slow', got: p + ' ' + d + 'ms' });
      if (/^ease-in$|cubic-bezier\(0\.4, 0, 1, 1\)/.test(e) && /opacity|transform|translate|scale/.test(p) && +cs.opacity > 0.01)
        rows.push({ el: label(el), rule: 'ease-in on a visible element: arrivals ease out (ease-in is for leaving only)', got: p + ' ' + e });
      if (e === 'linear' && /transform|translate|scale|rotate/.test(p)) rows.push({ el: label(el), rule: 'linear movement looks mechanical (use an ease-out or a spring)', got: p });
    });
    if (cs.animationName && cs.animationName !== 'none') {
      const ic = cs.animationIterationCount;
      if (ic === 'infinite' && !el.matches('[aria-busy=true] *,[aria-busy=true],.skeleton,.shimmer,.bg-art,.bg-art *,[data-life],[data-life] *,[role=progressbar],[role=status] *'))
        rows.push({ el: label(el), rule: 'infinite animation with nothing waiting (aria-busy / progressbar / status not set)', got: cs.animationName });
    }
  }

  // 3. Running Web Animations (WAAPI, motion.js, CSS animations in flight)
  const anims = document.getAnimations ? document.getAnimations() : [];
  for (const an of anims) {
    if (an.effect && /^::view-transition/.test(an.effect.pseudoElement || '')) continue;   // View Transition snapshots animate size by design
    const t = an.effect && an.effect.getTiming ? an.effect.getTiming() : {};
    const target = an.effect && an.effect.target;
    const kf = an.effect && an.effect.getKeyframes ? an.effect.getKeyframes() : [];
    const animProps = [...new Set(kf.flatMap(k => Object.keys(k).filter(p => !['offset', 'easing', 'composite', 'computedOffset'].includes(p))))];
    const bad = animProps.filter(p => LAYOUT.test(p.replace(/[A-Z]/g, m => '-' + m.toLowerCase())));
    if (bad.length) rows.push({ el: label(target), rule: 'running animation on layout properties', got: bad.join(',') });
    if (typeof t.duration === 'number' && t.duration > 700 && t.iterations !== Infinity) rows.push({ el: label(target), rule: 'running animation over 700ms', got: Math.round(t.duration) + 'ms ' + animProps.join(',') });
  }

  const summary = { findings: rows.length, reducedMotionRules: reducedRules, reducedInScript: usesMatchMedia, running: anims.length };
  console.table(rows);
  return { summary, rows };
})();
