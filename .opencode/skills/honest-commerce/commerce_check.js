// honest-commerce checker. Paste into DevTools or run with Playwright page.evaluate(src) on any money
// screen. Returns {summary, rows}. Each row is something to fix or to prove true.
(() => {
  const rows = [];
  const label = (el) => { let s = el.tagName.toLowerCase(); if (el.id) s += '#' + el.id; if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.'); return s; };
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const text = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const leaves = [...document.querySelectorAll('body *')].filter(el => vis(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()));
  const page = text(document.body);
  const near = (el, re, up = 3) => { let e = el; for (let i = 0; i < up && e; i++) e = e.parentElement; return e && re.test(text(e)); };

  // Fake social proof and scarcity
  const SOCIAL = /\b\d+\s+(people|others|users|shoppers)\s+(are\s+)?(viewing|looking|watching|bought|purchased)|just (bought|purchased|signed up)|in (their|the) cart right now/i;
  const SCARCE = /only \d+ (left|remaining)|selling fast|almost (gone|sold out)|high demand|last chance/i;
  for (const el of leaves) {
    const t = text(el);
    if (SOCIAL.test(t)) rows.push({ rule: 'fake social proof? (live-activity text)', where: label(el), got: t.slice(0, 60) });
    if (SCARCE.test(t)) rows.push({ rule: 'scarcity claim: prove the stock is real or remove', where: label(el), got: t.slice(0, 60) });
    if (/^(no|nah)[,!.]? (thanks|thank you)?,? ?i (don'?t|do not) (want|like|need|care)/i.test(t)) rows.push({ rule: 'confirmshaming decline', where: label(el), got: t.slice(0, 60) });
  }
  // Countdowns: digits like 00:12:34 that change within a second
  const clocks = leaves.filter(el => /\b\d{1,2}:\d{2}(:\d{2})?\b/.test(text(el)));
  const before = clocks.map(el => text(el));
  const later = new Promise(res => setTimeout(() => { clocks.forEach((el, i) => { if (text(el) !== before[i] && near(el, /(ends?|left|hurry|offer|sale|expires?)/i, 4)) rows.push({ rule: 'countdown timer: the end must be real and must not reset', where: label(el), got: before[i] + ' -> ' + text(el) }); }); res(); }, 1200));

  // Pre-ticked boxes near prices or offers
  for (const cb of document.querySelectorAll('input[type=checkbox], input[type=radio][data-addon]')) {
    if (!vis(cb) && !(cb.labels && cb.labels[0] && vis(cb.labels[0]))) continue;
    const lab = cb.labels && cb.labels[0] ? text(cb.labels[0]) : '';
    if (cb.checked && (/\$|€|£|add|protect|insurance|donat|newsletter|offers|marketing|subscribe|upgrade/i.test(lab) || near(cb, /\$\d/, 2)))
      rows.push({ rule: 'pre-ticked opt-in or add-on', where: label(cb), got: lab.slice(0, 60) });
  }
  // Amount entry: presets need a free field; minimum >= $10
  const presets = [...document.querySelectorAll('button, [role=radio], label')].filter(el => vis(el) && /^\$\s?\d+(\.\d\d)?$/.test(text(el)));
  const amountInputs = [...document.querySelectorAll('input')].filter(i => vis(i) && (i.type === 'number' || i.inputMode === 'decimal' || i.inputMode === 'numeric' || /amount|custom|top.?up|\$/i.test(i.name + i.id + (i.placeholder || '') + (i.getAttribute('aria-label') || ''))));
  // Group presets by their nearest form/section/fieldset; each group needs its own free amount field.
  const groupOf = (el) => el.closest('form, fieldset, section, [role=dialog], [data-amounts]') || document.body;
  const pGroups = new Map(); presets.forEach(p => { const g = groupOf(p); (pGroups.get(g) || pGroups.set(g, []).get(g)).push(p); });
  for (const [g, ps] of pGroups) if (ps.length >= 2 && !amountInputs.some(i => g.contains(i))) rows.push({ rule: 'preset amounts with no custom amount field', where: label(g), got: ps.map(text).join(' ') });
  // The shop's own minimum, if it has one: set window.COMMERCE_MIN_AMOUNT before running.
  const floor = window.COMMERCE_MIN_AMOUNT;
  if (floor != null) for (const i of amountInputs) { const min = parseFloat(i.min); if (!isNaN(min) && min < floor) rows.push({ rule: 'amount field allows less than the stated minimum (' + floor + ')', where: label(i), got: 'min=' + i.min }); }

  // Trials and renewals must state charge date and amount near the wording
  for (const el of leaves) {
    const t = text(el);
    if (/free trial|\d+[- ]day(s)? free|renews? (automatically|every|monthly|yearly|annually)|auto-?renew/i.test(t)) {
      // The terms must sit right next to the offer: look in the element and its parents only while they stay small.
      let box = el; for (let k = 0; k < 3 && box.parentElement && text(box.parentElement).length < 200; k++) box = box.parentElement;
      const bt = text(box);
      const hasAmount = /\$\s?\d/.test(bt), hasWhen = /(on|from|after) [A-Z][a-z]+ \d{1,2}|\d{1,2}\/\d{1,2}|\bday \d+\b|then \$\s?\d|per (month|year)|\/(mo|month|yr|year)/i.test(bt);
      const hasCancel = /cancel/i.test(bt);
      if (!hasAmount || !hasWhen || !hasCancel) rows.push({ rule: 'trial/renewal: state amount, when it charges, and how to cancel right here', where: label(el), got: t.slice(0, 60) + (hasAmount ? '' : ' [no amount]') + (hasWhen ? '' : ' [no date/period]') + (hasCancel ? '' : ' [no cancel]') });
    }
  }
  // Close controls: real and big enough
  for (const el of document.querySelectorAll('[aria-label*=close i], [aria-label*=dismiss i], .close, button')) {
    if (!vis(el)) continue;
    const t = text(el), al = el.getAttribute('aria-label') || '';
    if (!/^(×|✕|x|close)$/i.test(t) && !/close|dismiss/i.test(al)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 24) rows.push({ rule: 'close control under 24px (close means close, and must be findable)', where: label(el), got: Math.round(r.width) + 'x' + Math.round(r.height) });
    if (el.tagName === 'A' && el.getAttribute('href') && !/^#/.test(el.getAttribute('href'))) rows.push({ rule: 'close control navigates away (fake close)', where: label(el), got: el.getAttribute('href') });
  }

  return later.then(() => { const summary = { findings: rows.length }; console.table(rows); return { summary, rows }; });
})();
