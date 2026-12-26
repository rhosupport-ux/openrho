// The six touch details of DETAILS.md as one ES module. Needs details.css loaded first (it reads the times from there).
const root = document.documentElement;

// Read a design token as a number: "320ms" -> 320, "16px" -> 16.
export const tokenNum = (name) => parseFloat(getComputedStyle(root).getPropertyValue(name)) || 0;

// Read a design token as text (e.g. a cubic-bezier or linear() spring curve).
export const token = (name) => getComputedStyle(root).getPropertyValue(name).trim();

// Reduced motion: honours both the OS setting and an optional in-app setting (or .ds-reduced on <html>).
export const reduced = (appSetting = false) =>
  appSetting === true ||
  root.classList.contains('ds-reduced') ||
  matchMedia('(prefers-reduced-motion: reduce)').matches;

export function textReveal(el, { reduced: appReduced = false } = {}) {
  el._anim?.cancel();
  const frames = reduced(appReduced)
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ opacity: 0, transform: `translateY(${tokenNum('--ds-space-2')}px)` }, { opacity: 1, transform: 'translateY(0)' }];
  el._anim = el.animate(frames, {
    duration: tokenNum(reduced(appReduced) ? '--ds-motion-instant' : '--ds-motion-quick'),
    easing: reduced(appReduced) ? 'linear' : token('--ds-motion-ease-out'),
    fill: 'both',
  });
  return el._anim;
}

export function textSwap(el, nextText, { reduced: appReduced = false } = {}) {
  if (el.textContent === nextText) return;
  el._anim?.cancel();
  el.textContent = nextText;
  const frames = reduced(appReduced)
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ opacity: 0, filter: 'blur(3px)' }, { opacity: 1, filter: 'blur(0px)' }];
  el._anim = el.animate(frames, {
    duration: tokenNum(reduced(appReduced) ? '--ds-motion-instant' : '--ds-motion-quick'),
    easing: reduced(appReduced) ? 'linear' : token('--ds-motion-ease-out'),
  });
}

export function shimmerText(el, { reduced: appReduced = false } = {}) {
  if (!reduced(appReduced)) el.classList.add('ds-shimmer');
  return () => el.classList.remove('ds-shimmer');
}

// Staggered digit-by-digit transition with zero overshoot; newest call always wins.
export function numberPop(el, nextText, { reduced: appReduced = false } = {}) {
  const prevText = el._targetText ?? el.textContent ?? '';
  el._targetText = nextText;
  if (el._cleanup) el._cleanup();
  if (prevText === nextText) { el.textContent = nextText; return; }

  if (reduced(appReduced)) {
    el.textContent = nextText;
    const anim = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokenNum('--ds-motion-instant') });
    el._cleanup = () => anim.cancel();
    return;
  }

  const numOf = (s) => parseFloat(String(s).replace(/[^0-9.-]/g, ''));
  const goingDown = numOf(nextText) < numOf(prevText);
  const shiftPx = tokenNum('--ds-space-2') || 8;
  const stagger = tokenNum('--ds-motion-stagger-digit');
  const dur = tokenNum('--ds-motion-quick');
  const ease = token('--ds-motion-ease-out');

  const len = Math.max(prevText.length, nextText.length);
  const oldPadded = prevText.padStart(len, ' ');
  const newPadded = nextText.padStart(len, ' ');
  const wrap = document.createElement('span');
  wrap.style.display = 'inline-flex';
  wrap.style.whiteSpace = 'pre';
  const anims = [];
  let changedIdx = 0;

  for (let i = 0; i < len; i++) {
    const a = oldPadded[i], b = newPadded[i];
    const slot = document.createElement('span');
    slot.style.position = 'relative';
    slot.style.display = 'inline-block';
    if (a === b) {
      slot.textContent = b === ' ' && i < len - nextText.length ? '' : b;
    } else {
      const delay = changedIdx++ * stagger;
      const oldSpan = document.createElement('span');
      oldSpan.textContent = a.trim() ? a : '\u00A0';
      oldSpan.style.position = 'absolute';
      oldSpan.style.inset = '0';
      const newSpan = document.createElement('span');
      newSpan.textContent = b === ' ' && i < len - nextText.length ? '' : b;
      newSpan.style.display = 'inline-block';
      slot.append(oldSpan, newSpan);
      const dir = goingDown ? 1 : -1;
      anims.push(
        oldSpan.animate(
          [{ opacity: 1, transform: 'translateY(0)', filter: 'blur(0px)' },
           { opacity: 0, transform: `translateY(${dir * shiftPx}px)`, filter: 'blur(3px)' }],
          { duration: dur, delay, easing: ease, fill: 'both' }
        ),
        newSpan.animate(
          [{ opacity: 0, transform: `translateY(${-dir * shiftPx}px)`, filter: 'blur(3px)' },
           { opacity: 1, transform: 'translateY(0)', filter: 'blur(0px)' }],
          { duration: dur, delay, easing: ease, fill: 'both' }
        )
      );
    }
    wrap.append(slot);
  }

  el.replaceChildren(wrap);
  let active = true;
  el._cleanup = () => { active = false; anims.forEach((x) => x.cancel()); };
  Promise.allSettled(anims.map((x) => x.finished)).then(() => {
    if (active) { el.textContent = nextText; el._cleanup = null; }
  });
}

export function successMark(label = 'Done') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'ds-success');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  const disc = document.createElementNS(ns, 'circle');
  disc.setAttribute('class', 'ds-success-disc');
  disc.setAttribute('cx', '24');
  disc.setAttribute('cy', '24');
  disc.setAttribute('r', '22');
  const tick = document.createElementNS(ns, 'path');
  tick.setAttribute('class', 'ds-success-tick');
  tick.setAttribute('d', 'M15 24.5l6 6 12-13');
  tick.setAttribute('pathLength', '1');
  tick.style.strokeDasharray = '1';
  svg.append(disc, tick);
  return svg;
}

export function successCheck(mark, { reduced: appReduced = false } = {}) {
  const disc = mark.querySelector('.ds-success-disc');
  const tick = mark.querySelector('.ds-success-tick');
  if (reduced(appReduced)) {
    tick.style.strokeDashoffset = '0';
    return mark.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokenNum('--ds-motion-instant') });
  }
  const discDur = tokenNum('--ds-dur');
  const tickDur = tokenNum('--ds-motion-instant');
  disc.style.transformOrigin = 'center';
  disc.animate(
    [{ opacity: 0, filter: 'blur(6px)', transform: 'scale(0.88)' },
     { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' }],
    { duration: discDur, easing: token('--ds-motion-ease-out'), fill: 'both' }
  );
  return tick.animate(
    [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
    { duration: tickDur, delay: discDur / 2, easing: token('--ds-motion-ease-out'), fill: 'both' }
  );
}

export function toast(el, { reduced: appReduced = false } = {}) {
  clearTimeout(el._toastTimer);
  el._toastAnim?.cancel();
  el.hidden = false;
  const isRed = reduced(appReduced);
  const shift = tokenNum('--ds-space-2') || 8;
  el._toastAnim = el.animate(
    isRed
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: `translateY(${shift}px)` }, { opacity: 1, transform: 'translateY(0)' }],
    { duration: tokenNum(isRed ? '--ds-motion-instant' : '--ds-dur-fast'), easing: token('--ds-motion-ease-out'), fill: 'both' }
  );
  el._toastTimer = setTimeout(() => {
    const out = el.animate(
      isRed
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: `translateY(${shift}px)` }],
      { duration: tokenNum(isRed ? '--ds-motion-instant' : '--ds-motion-quick'), easing: token('--ds-motion-ease-in'), fill: 'both' }
    );
    el._toastAnim = out;
    out.finished.then(() => { el.hidden = true; }).catch(() => {});
  }, tokenNum('--ds-motion-hold'));
}

// Rubber-band resistance curve (c = 0.55). d = height of the list container.
const rubberBand = (x, d) => (1 - 1 / ((x * 0.55) / d + 1)) * d;

export function pullToRefresh(container, onRefresh, { appReduced = false } = {}) {
  const list = container.querySelector('.ptr-list');
  const label = container.querySelector('.ptr-label');
  const labelH = () => label.getBoundingClientRect().height;
  const trigger = () => labelH() + tokenNum('--ds-space-4');
  let startY = null, offset = 0, loading = false, armed = false;

  const start = (y) => {
    if (loading || container.scrollTop > 0) return;         // only at the very top
    startY = y; offset = 0; armed = false;
    list.classList.remove('settling');
  };
  const move = (y, e) => {
    if (startY === null) return;
    const finger = y - startY;
    if (finger <= 0) { offset = 0; list.style.transform = ''; return; }   // pulling up: normal scroll
    if (e.cancelable) e.preventDefault();                   // the page must not scroll instead
    const still = reduced(appReduced);
    offset = still ? 0 : rubberBand(finger, container.clientHeight);
    list.style.transform = `translateY(${offset}px)`;
    label.style.opacity = still ? 1 : Math.min(1, offset / trigger());
    const past = still ? finger > trigger() : offset >= trigger();
    if (past !== armed) { armed = past; textSwap(label, past ? 'Release to refresh' : 'Pull to refresh', { reduced: appReduced }); }
  };
  const end = async () => {
    if (startY === null) return;
    startY = null;
    list.classList.add('settling');
    if (armed) {
      loading = true;
      list.style.transform = reduced(appReduced) ? '' : `translateY(${labelH()}px)`;
      textSwap(label, 'Refreshing', { reduced: appReduced });
      const stopShimmer = shimmerText(label, { reduced: appReduced });
      try {
        await onRefresh();
      } catch {
        // a failed refresh must not strand the user on a stuck indicator: say so, and let them retry
        toast(container.querySelector('.ptr-failed'), { reduced: appReduced });
      } finally {
        stopShimmer();
        loading = false;
      }
    }
    offset = 0; armed = false;
    list.style.transform = 'translateY(0)';
    label.style.opacity = 0;
    label.textContent = 'Pull to refresh';
  };
  container.addEventListener('touchstart', (e) => start(e.touches[0].clientY), { passive: true });
  container.addEventListener('touchmove', (e) => move(e.touches[0].clientY, e), { passive: false });
  container.addEventListener('touchend', end);
  container.addEventListener('touchcancel', end);
  container.addEventListener('mousedown', (e) => start(e.clientY));   // desktop and testing
  window.addEventListener('mousemove', (e) => move(e.clientY, e));
  window.addEventListener('mouseup', end);
}

export function reorderable(listEl, { onMove, appReduced = false } = {}) {
  let row = null, startX = 0, startY = 0, rows = [], from = 0, to = 0, pitch = 0, timer = null;
  const still = () => reduced(appReduced);

  listEl.addEventListener('pointerdown', (e) => {
    const r = e.target.closest('.ds-reorder-row'); if (!r) return;
    startX = e.clientX; startY = e.clientY;
    const lift = () => {
      row = r;
      rows = [...listEl.querySelectorAll('.ds-reorder-row')];
      from = to = rows.indexOf(row);
      const rects = rows.map((x) => x.getBoundingClientRect());
      pitch = rows.length > 1 ? rects[1].top - rects[0].top : rects[0].height;   // row + gap
      try { row.setPointerCapture(e.pointerId); } catch (_) {}
      row.classList.add('ds-float');                        // elevated floating surface and shadow
      if (!still()) row.classList.add('is-lifted');
      navigator.vibrate?.(10);
    };
    if (e.target.closest('.ds-reorder-handle')) lift();
    else if (e.pointerType !== 'touch') timer = setTimeout(lift, tokenNum('--ds-dur-slow'));  // long-press
  });

  listEl.addEventListener('pointermove', (e) => {
    if (!row) {                                            // waiting for the long-press
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > tokenNum('--ds-space-2')) {
        clearTimeout(timer); timer = null;
      }
      return;
    }
    const dy = e.clientY - startY;
    row.classList.add('is-dragging');
    row.style.transform = still() ? `translateY(${dy}px)`
                                  : `translateY(${dy}px) scale(var(--ds-motion-lift-scale))`;
    const box = listEl.getBoundingClientRect(), side = tokenNum('--ds-space-6');
    const away = e.clientX < box.left - side || e.clientX > box.right + side;
    to = away ? from : Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / pitch)));
    rows.forEach((other, i) => {                           // neighbours make room on the soft spring
      if (other === row) return;
      let shift = 0;
      if (from < to && i > from && i <= to) shift = -pitch;
      if (from > to && i < from && i >= to) shift = pitch;
      if (still()) other.style.transition = 'none';
      other.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  });

  const drop = () => {
    clearTimeout(timer); timer = null;
    if (!row) return;
    const moved = row, all = rows, a = from, b = to;
    row = null;
    moved.classList.remove('is-dragging', 'is-lifted');   // back to scale(1) on the soft spring
    moved.style.transform = `translateY(${(b - a) * pitch}px)`;
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      moved.classList.remove('ds-float');
      all.forEach((r) => { r.style.transition = 'none'; r.style.transform = ''; });
      if (b > a) all[b].after(moved); else if (b < a) all[b].before(moved);
      requestAnimationFrame(() => all.forEach((r) => (r.style.transition = '')));
      if (b !== a) onMove?.(a, b);
    };
    moved.addEventListener('transitionend', (ev) => ev.propertyName === 'transform' && finish());
    // safety net if transitionend never fires (no change, or reduced motion)
    setTimeout(finish, still() ? 0 : tokenNum('--ds-motion-spring-soft-duration') + tokenNum('--ds-motion-instant'));
  };
  listEl.addEventListener('pointerup', drop);
  listEl.addEventListener('pointercancel', drop);
}

export function expandCard(card, applyLayout, { closing = false, appReduced = false } = {}) {
  if (reduced(appReduced) || !document.startViewTransition) return flip(card, applyLayout, closing, appReduced);
  document.documentElement.classList.toggle('is-closing', closing);
  const vt = document.startViewTransition(applyLayout);
  vt.finished.then(() => document.documentElement.classList.remove('is-closing'));
  return vt;
}

// Fallback: FLIP (First, Last, Invert, Play), transform only.
function flip(card, applyLayout, closing, appReduced) {
  const first = card.getBoundingClientRect();
  applyLayout();
  const last = card.getBoundingClientRect();
  if (reduced(appReduced)) {
    return card.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokenNum('--ds-motion-instant') });
  }
  return card.animate(
    [{ transformOrigin: 'top left',
       transform: `translate(${first.left - last.left}px, ${first.top - last.top}px) ` +
                  `scale(${first.width / last.width}, ${first.height / last.height})` },
     { transformOrigin: 'top left', transform: 'none' }],
    { duration: tokenNum(closing ? '--ds-dur' : '--ds-dur-slow'),
      easing: token(closing ? '--ds-motion-ease-in' : '--ds-motion-ease-out') });
}
// Open:  expandCard(tile, () => tile.classList.add('is-open'));
// Close: expandCard(tile, () => tile.classList.remove('is-open'), { closing: true });

// Optional change chip, only for a change the person just triggered:
export function showChange(chip, text, appReduced = false) {
  chip.textContent = text;                 // "+ $43"
  chip.hidden = false;
  textReveal(chip, { reduced: appReduced });
  clearTimeout(chip._hide);
  chip._hide = setTimeout(() => { chip.hidden = true; }, tokenNum('--ds-motion-hold'));
}
