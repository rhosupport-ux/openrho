// type checker. Paste into DevTools or run with Playwright page.evaluate(src).
// Returns {rows, summary}; also console.table(rows). Each row is one finding to fix or justify.
(() => {
  const rows = [];
  const SYSTEM = /(-apple-system|blinkmacsystemfont|system-ui|segoe ui variable|sf pro)/i;
  const recTrack = (px) => -0.0223 + 0.185 * Math.exp(-0.1745 * px); // em, Inter Dynamic Metrics
  const label = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.');
    return s;
  };
  const ownText = (el) => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

  // Stem width of a font, in em: draw "l" at its real size (so variable fonts pick the right optical size),
  // scaled up to 200 px, and count the dark run across its middle.
  const stemCache = new Map();
  const stemEm = (cs) => {
    const px = parseFloat(cs.fontSize), k = 200 / px;
    const key = cs.fontFamily + '|' + cs.fontWeight + '|' + cs.fontStyle + '|' + px;
    if (stemCache.has(key)) return stemCache.get(key);
    const c = document.createElement('canvas'); c.width = 200; c.height = 260;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 200, 260);
    g.fillStyle = '#000'; g.textBaseline = 'alphabetic';
    g.scale(k, k);
    g.font = `${cs.fontStyle} ${cs.fontWeight} ${px}px ${cs.fontFamily}`;
    g.fillText('l', 60 / k, 220 / k);
    const y = 150, d = g.getImageData(0, y, 200, 1).data;
    let run = 0, best = 0;
    for (let x = 0; x < 200; x++) { const dark = d[x * 4] < 128; run = dark ? run + 1 : 0; best = Math.max(best, run); }
    const v = best / 200; stemCache.set(key, v); return v;
  };

  const textEls = [...document.querySelectorAll('body *')].filter(el =>
    !['SCRIPT', 'STYLE', 'SVG', 'PATH', 'NOSCRIPT'].includes(el.tagName.toUpperCase()) && visible(el) && ownText(el).length > 0);

  for (const el of textEls) {
    const cs = getComputedStyle(el);
    const px = parseFloat(cs.fontSize);
    const ls = cs.letterSpacing === 'normal' ? 0 : parseFloat(cs.letterSpacing) / px;
    const isSystem = SYSTEM.test(cs.fontFamily.split(',')[0]);
    const text = ownText(el);
    const caps = cs.textTransform === 'uppercase' || (text.length > 3 && text === text.toUpperCase() && /[A-Z]/.test(text));
    const lh = cs.lineHeight === 'normal' ? null : parseFloat(cs.lineHeight) / px;
    const lines = lh ? Math.round(el.getBoundingClientRect().height / (lh * px)) : 1;
    const name = label(el), t = text.slice(0, 40);

    // Tracking
    if (caps && ls < 0.03) rows.push({ el: name, text: t, rule: 'caps need +0.04..0.1em tracking', got: ls.toFixed(3) + 'em' });
    else if (!caps) {
      if (isSystem && px < 40 && ls < -0.005) rows.push({ el: name, text: t, rule: 'system font already tracks itself: no negative letter-spacing under 40px', got: ls.toFixed(3) + 'em' });
      else if (isSystem && px >= 40 && (ls > -0.005 || ls < -0.04)) rows.push({ el: name, text: t, rule: 'display text: -0.01..-0.03em', got: ls.toFixed(3) + 'em @' + px + 'px' });
      else if (!isSystem) {
        const want = recTrack(px);
        if (Math.abs(ls - want) > 0.012) rows.push({ el: name, text: t, rule: 'tracking curve ' + want.toFixed(3) + 'em', got: ls.toFixed(3) + 'em @' + px + 'px' });
      }
      if (!caps && ls > 0.03 && px < 40) rows.push({ el: name, text: t, rule: 'open tracking on lowercase', got: ls.toFixed(3) + 'em' });
    }
    // Line height
    if (lh !== null) {
      if (px >= 40 && lh > 1.2) rows.push({ el: name, text: t, rule: 'display line-height 1.0-1.1', got: lh.toFixed(2) });
      if (px < 20 && lines >= 2 && (lh < 1.35 || lh > 1.7)) rows.push({ el: name, text: t, rule: 'body line-height 1.4-1.6', got: lh.toFixed(2) });
    }
    // Line length (characters per line), only for paragraphs that wrap
    if (lines >= 2 && text.length > 120) {
      const cw = (() => { const c = document.createElement('canvas').getContext('2d'); c.font = `${cs.fontWeight} ${px}px ${cs.fontFamily}`; return c.measureText('abcdefghijklmnopqrstuvwxyz ').width / 27; })();
      const cpl = Math.round(el.getBoundingClientRect().width / cw);
      if (cpl > 80 || cpl < 35) rows.push({ el: name, text: t, rule: 'line length 45-75 characters', got: cpl + ' ch' });
    }
    // Changing numbers
    const changing = el.matches('[data-count],[aria-live] *,[aria-live],.balance,.price,[data-balance],time,[role=timer]');
    if (changing && /\d/.test(text) && !/tabular-nums/.test(cs.fontVariantNumeric)) rows.push({ el: name, text: t, rule: 'changing number needs tabular-nums', got: cs.fontVariantNumeric });
    // Inputs on phones
    if (el.matches('input,textarea,select') && px < 16) rows.push({ el: name, text: t, rule: 'inputs 16px+ (iOS zooms on focus)', got: px + 'px' });
  }
  for (const el of document.querySelectorAll('input,textarea,select')) {
    const px = parseFloat(getComputedStyle(el).fontSize);
    if (visible(el) && px < 16) rows.push({ el: label(el), text: '', rule: 'inputs 16px+ (iOS zooms on focus)', got: px + 'px' });
  }

  // Icons beside text: stroke vs stem
  for (const svg of document.querySelectorAll('svg')) {
    if (!visible(svg)) continue;
    const box = svg.getBoundingClientRect();
    const parent = svg.parentElement; if (!parent) continue;
    const sib = [...parent.childNodes].find(n => n !== svg && (n.nodeType === 3 ? n.textContent.trim() : n.textContent && n.textContent.trim()));
    if (!sib) continue;
    const textEl = sib.nodeType === 3 ? parent : sib;
    const tcs = getComputedStyle(textEl);
    const px = parseFloat(tcs.fontSize);
    const stroked = svg.querySelector('[stroke]:not([stroke=none]),path,line,polyline,circle');
    if (!stroked) continue;
    const scs = getComputedStyle(stroked);
    if (scs.stroke === 'none' || !scs.stroke) continue; // filled icon: weight check by eye
    const vb = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width ? svg.viewBox.baseVal.width : box.width;
    const nonScaling = scs.vectorEffect === 'non-scaling-stroke';
    const stroke = parseFloat(scs.strokeWidth) * (nonScaling ? 1 : box.width / vb);
    const stem = stemEm(tcs) * px;
    const ratio = stroke / stem;
    if (ratio < 0.75 || ratio > 1.33) rows.push({ el: label(svg), text: (textEl.textContent || '').trim().slice(0, 30), rule: 'icon stroke 0.75-1.33x text stem (' + stem.toFixed(2) + 'px)', got: stroke.toFixed(2) + 'px (x' + ratio.toFixed(2) + ')' });
    const sizeRatio = box.height / px;
    if (sizeRatio < 1.0 || sizeRatio > 1.6) rows.push({ el: label(svg), text: (textEl.textContent || '').trim().slice(0, 30), rule: 'icon 1.2-1.4x text size', got: box.height.toFixed(0) + 'px by ' + px + 'px text' });
  }

  const summary = { findings: rows.length, checkedText: textEls.length, stems: Object.fromEntries(stemCache) };
  console.table(rows);
  return { summary, rows };
})();
