// ux-laws checker. Paste into DevTools or run with Playwright page.evaluate(src). Returns {summary, rows}.
// Each row is a prompt to look (a law likely broken), not an automatic fail.
(() => {
  const rows = [];
  const label = (el) => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.'); return s; };
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 2 && r.height > 2 && cs.visibility !== 'hidden' && +cs.opacity > 0.05; };
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgb = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const chroma = ([r, g, b]) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  const lum = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

  // 1. Von Restorff: more than one primary-looking action in the same view (section or viewport-height band)
  const actions = [...document.querySelectorAll('button, a, [role=button], input[type=submit]')].filter(vis);
  const primary = actions.filter(el => { const c = rgb(getComputedStyle(el).backgroundColor); return c[3] > 0.9 && (chroma(c) > 0.25 || lum(c) < 0.25); });
  const bands = new Map();
  for (const el of primary) {
    const sec = el.closest('section, form, dialog, [role=dialog], header, main, footer') || document.body;
    const band = Math.floor((el.getBoundingClientRect().top + scrollY) / innerHeight);
    const key = label(sec) + '@' + band;
    (bands.get(key) || bands.set(key, []).get(key)).push(el);
  }
  for (const [key, els] of bands) if (els.length > 1) rows.push({ law: 'Von Restorff / one primary action', where: key, got: els.length + ' primary-looking: ' + els.map(e => (e.textContent || e.value || '').trim().slice(0, 18)).join(' | ') });

  // 2. Parkinson: known fields without autocomplete
  const known = [[/e-?mail/i, 'email'], [/phone|tel/i, 'tel'], [/first.?name|given/i, 'given-name'], [/last.?name|surname|family/i, 'family-name'], [/^name$|full.?name|your name/i, 'name'],
    [/post.?code|zip/i, 'postal-code'], [/address|street/i, 'street-address'], [/city|town/i, 'address-level2'], [/country/i, 'country'], [/card.?number|cc-?num/i, 'cc-number'], [/password/i, 'current-password|new-password'], [/user.?name|login/i, 'username'], [/organi[sz]ation|company/i, 'organization']];
  for (const inp of document.querySelectorAll('input, select, textarea')) {
    if (!vis(inp) || ['hidden', 'submit', 'button', 'checkbox', 'radio'].includes(inp.type)) continue;
    const lab = [inp.name, inp.id, inp.placeholder, inp.getAttribute('aria-label'), inp.labels && inp.labels[0] && inp.labels[0].textContent].filter(Boolean).join(' ');
    const hit = known.find(([re]) => re.test(lab));
    const ac = (inp.getAttribute('autocomplete') || '').trim();
    if (hit && (!ac || ac === 'off' || ac === 'on')) rows.push({ law: "Parkinson / fill what you know", where: label(inp), got: `"${lab.trim().slice(0, 30)}" has no autocomplete (want ${hit[1]})` });
    if (inp.type === 'email' || /e-?mail/i.test(lab)) { if (inp.type !== 'email' && inp.inputMode !== 'email') rows.push({ law: 'Parkinson / right keyboard', where: label(inp), got: 'email field without type=email' }); }
  }

  // 3. Closure: sideways scrollers whose last visible child ends flush with the edge (no peek)
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (!vis(el) || !/(auto|scroll)/.test(cs.overflowX) || el.scrollWidth <= el.clientWidth + 4) continue;
    const box = el.getBoundingClientRect();
    const kids = [...el.children].filter(vis).map(k => k.getBoundingClientRect());
    const cut = kids.find(r => r.left < box.right - 1 && r.right > box.right + 1);
    if (!cut) rows.push({ law: 'Closure / let the next card peek', where: label(el), got: 'row scrolls but no card is cut at the edge' });
    else { const shown = (box.right - cut.left) / cut.width; if (shown < 0.15 || shown > 0.6) rows.push({ law: 'Closure / peek about a third', where: label(el), got: Math.round(shown * 100) + '% of the next card shows' }); }
  }

  // 4. Choice overload: big choice groups with no recommendation
  const groups = [...document.querySelectorAll('[role=radiogroup], fieldset, select, [role=listbox], .plans, .pricing, [data-choices]')].filter(vis);
  for (const g of groups) {
    const n = g.tagName === 'SELECT' ? g.options.length : g.querySelectorAll('input[type=radio], [role=radio], [role=option], .plan, .card').length;
    const rec = /recommend|most popular|best for/i.test(g.textContent) || g.querySelector('[data-recommended], [aria-describedby*=recommend]');
    if (n > 7 && !rec && g.tagName !== 'SELECT') rows.push({ law: 'Choice overload / show ~3, recommend one', where: label(g), got: n + ' options, none recommended' });
  }

  // 5. Banner blindness: bright full-width strips carrying warnings
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el), c = rgb(cs.backgroundColor);
    if (r.width < innerWidth * 0.9 || r.height > 120 || c[3] < 0.9 || chroma(c) < 0.45) continue;
    if (/warn|important|action required|expire|deadline|must|attention|security/i.test(el.textContent || '') && !el.closest('[role=dialog]'))
      rows.push({ law: 'Banner blindness / put it inline, styled as content', where: label(el), got: (el.textContent || '').trim().slice(0, 50) });
  }

  const summary = { findings: rows.length, actions: actions.length, primaries: primary.length };
  console.table(rows);
  return { summary, rows };
})();
