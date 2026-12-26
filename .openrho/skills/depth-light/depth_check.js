// depth-light checker. Paste into DevTools or run with Playwright page.evaluate(src).
// Open the dialogs/menus you want checked first. Returns {summary, rows}; also console.table(rows).
(() => {
  const rows = [];
  const label = (el) => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.'); return s; };
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  // Parse any CSS colour the browser returns (rgb/rgba/color(srgb ...)) to [r,g,b,a] 0..1 via a 1x1 canvas.
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c);
    if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return [p[0] / 255, p[1] / 255, p[2] / 255, p.length > 3 ? p[3] : 1]; }
    if (!c || c === 'transparent') return [0, 0, 0, 0];
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data;
    return [d[0] / 255, d[1] / 255, d[2] / 255, d[3] / 255];
  };
  const lin = (v) => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const over = (top, under) => { const a = top[3]; return [0, 1, 2].map(i => top[i] * a + under[i] * (1 - a)).concat(1); };
  // Effective opaque background behind an element (walks up, compositing alpha layers).
  const bgOf = (el) => {
    const stack = []; for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) stack.push(c); if (c[3] >= 1) break; }
    let acc = [1, 1, 1, 1]; for (let i = stack.length - 1; i >= 0; i--) acc = over(stack[i], acc); return acc;
  };
  // box-shadow list -> [{inset,x,y,blur,spread,color}]
  const shadows = (s) => {
    if (!s || s === 'none') return [];
    return s.split(/,(?![^(]*\))/).map(p => {
      const color = (p.match(/(rgba?\([^)]*\)|color\([^)]*\)|oklch\([^)]*\)|#[0-9a-f]{3,8})/i) || [''])[0];
      const nums = p.replace(color, '').match(/-?[\d.]+px|\b0\b/g) || [];
      const n = nums.map(parseFloat);
      return { inset: /inset/.test(p), x: n[0] || 0, y: n[1] || 0, blur: n[2] || 0, spread: n[3] || 0, color };
    });
  };
  const all = [...document.querySelectorAll('body *')].filter(visible);
  const night = lum(bgOf(document.body)) < 0.2;

  for (const el of all) {
    const cs = getComputedStyle(el);
    // 1. light direction
    for (const s of shadows(cs.boxShadow)) {
      if (s.inset || (s.x === 0 && s.y === 0)) continue;     // insets are light/shade; 0 0 = ring or glow
      if (s.y < 0) rows.push({ el: label(el), rule: 'shadow points up: light is above', got: cs.boxShadow.slice(0, 60) });
      else if (Math.abs(s.x) > 1) rows.push({ el: label(el), rule: 'shadow sideways: one light, x = 0', got: cs.boxShadow.slice(0, 60) });
    }
    // 2. resting cards with a shadow
    if (/\b(card|tile|list-group)\b/.test(el.className) && shadows(cs.boxShadow).some(s => !s.inset && (s.y || s.blur)))
      rows.push({ el: label(el), rule: 'resting cards have no shadow (level 1 is a surface)', got: cs.boxShadow.slice(0, 60) });
    // 3. glass legibility
    const bf = cs.backdropFilter || cs.webkitBackdropFilter;
    if (bf && bf !== 'none') {
      const tint = rgba(cs.backgroundColor);
      if (tint[3] < 0.7) rows.push({ el: label(el), rule: 'glass tint alpha >= .7 (worst-case content behind)', got: 'alpha ' + tint[3].toFixed(2) });
      // worst case behind: black or white, whichever is further from the text colour
      const txt = rgba(cs.color);
      const worst = Math.min(contrast(txt, over(tint, [0, 0, 0, 1])), contrast(txt, over(tint, [1, 1, 1, 1])));
      if (worst < 4.5 && el.textContent.trim()) rows.push({ el: label(el), rule: 'text on glass >= 4.5:1 over worst content', got: worst.toFixed(1) + ':1' });
      if (el.parentElement && el.parentElement.closest('*') && [...all].some(p => p !== el && p.contains(el) && (getComputedStyle(p).backdropFilter || 'none') !== 'none'))
        rows.push({ el: label(el), rule: 'glass on glass', got: bf });
    }
    // 5. solid grey borders
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      if (parseFloat(cs['border' + side + 'Width']) > 0 && cs['border' + side + 'Style'] !== 'none') {
        const c = rgba(cs['border' + side + 'Color']);
        const grey = Math.abs(c[0] - c[1]) < 0.03 && Math.abs(c[1] - c[2]) < 0.03 && c[0] > 0.1 && c[0] < 0.95;
        if (c[3] >= 0.99 && grey && el.tagName !== 'INPUT') { rows.push({ el: label(el), rule: 'solid grey border: use a low-alpha black or white line', got: cs['border' + side + 'Color'] }); break; }
      }
    }
    // 6. night: floating surfaces must be lighter than what they sit on
    if (night && (cs.position === 'fixed' || cs.position === 'absolute' || el.matches('[role=menu],[role=dialog],dialog,[popover]')) && rgba(cs.backgroundColor)[3] > 0.5 && el.parentElement) {
      const mine = lum(bgOf(el)), under = lum(bgOf(el.parentElement));
      if (mine <= under + 0.002) rows.push({ el: label(el), rule: 'night: higher surface must be lighter', got: 'L ' + mine.toFixed(3) + ' on ' + under.toFixed(3) });
    }
  }

  // 4. figure and ground: open modal dialogs
  const dialogs = all.filter(el => el.matches('dialog[open],[role=dialog][aria-modal=true],[aria-modal=true]'));
  for (const d of dialogs) {
    let scrim = null, blur = false;
    if (d.matches('dialog[open]') && d.matches(':modal')) { const b = getComputedStyle(d, '::backdrop'); scrim = rgba(b.backgroundColor); blur = (b.backdropFilter || 'none') !== 'none'; }
    if (!scrim || scrim[3] === 0) {
      const W = innerWidth, H = innerHeight;
      const cand = all.find(el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return el !== d && !el.contains(d) && cs.position === 'fixed' && r.width >= W * 0.95 && r.height >= H * 0.95 && rgba(cs.backgroundColor)[3] > 0; });
      if (cand) { scrim = rgba(getComputedStyle(cand).backgroundColor); blur = (getComputedStyle(cand).backdropFilter || 'none') !== 'none'; }
    }
    const page = bgOf(document.body), ink = rgba(getComputedStyle(document.body).color);
    const seen = scrim ? contrast(over(scrim, ink), over(scrim, page)) : contrast(ink, page);
    if (!blur && seen > 3) rows.push({ el: label(d), rule: 'figure/ground: page behind a modal <= 3:1 or blurred', got: (scrim ? 'scrim a=' + scrim[3].toFixed(2) : 'no scrim') + ', page text still ' + seen.toFixed(1) + ':1' });
  }

  const summary = { findings: rows.length, checked: all.length, night, modals: dialogs.length };
  console.table(rows);
  return { summary, rows };
})();
