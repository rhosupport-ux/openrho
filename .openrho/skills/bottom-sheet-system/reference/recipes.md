# Recipes: bottom sheet system

Copy-ready code for [SKILL.md](../SKILL.md), built from your design tokens ([tokens.css](tokens.css): `.ds-sheet`,
`.ds-grab`, `.ds-scrim`, `.ds-dialog`, `.ds-float`, `.ds-btn`). Every number is a `var(--ds-...)`.

Web code also serves mobile Capacitor/WebView apps. React Native (Expo) is section 7.

Contents:
1. Page setup
2. Release logic
3. Bottom sheet: HTML, CSS, JS
4. Desktop drawer: CSS
5. Replace, don't stack: JS
6. Unsaved changes guard (modal dialog)
7. React Native (Expo)

---

## 1. Page setup

```html
<!-- Load your design tokens (or reference/tokens.css) before sheet.css -->
<link rel="stylesheet" href="tokens.css">
<link rel="stylesheet" href="sheet.css">   <!-- sections 3, 4 and 6 below -->
<script type="module" src="sheet.js"></script>
```

`sheet.js` reads every value from the tokens once, so nothing is typed twice:

```js
import { decideRelease } from './decide-release.js';   // copy of reference/decide-release.js

const css = getComputedStyle(document.documentElement);
const tok = (name) => css.getPropertyValue(name).trim();
const num = (name) => {
  const v = parseFloat(tok(name));
  if (Number.isNaN(v)) throw new Error(`Missing design token ${name} (see reference/tokens.css)`);
  return v;
};
const prefersReduced = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches ||
  document.documentElement.classList.contains('ds-reduced');

const H = { peek: num('--ds-sheet-peek'), half: num('--ds-sheet-half'), full: num('--ds-sheet-full') };
const T = {
  heights: [H.peek, H.half, H.full],                  // only the heights your plan picked, lowest first
  release: { flick: num('--ds-motion-flick'), dismissShare: num('--ds-sheet-dismiss') },
  open: `transform ${tok('--ds-dur-slow')} ${tok('--ds-motion-ease-out')}`,
  close: `transform ${tok('--ds-motion-quick')} ${tok('--ds-motion-ease-in')}`,
  settle: tok('--ds-motion-spring-settle')
    ? `transform ${tok('--ds-motion-spring-settle-duration')} ${tok('--ds-motion-spring-settle')}`
    : `transform ${tok('--ds-dur-slow')} ${tok('--ds-motion-ease-out')}`,
  closeMs: num('--ds-motion-quick'),
  reducedMs: num('--ds-motion-instant'),
};
```

Use only the heights your plan picked (SKILL.md Step 2), for example `T.heights = [H.half, H.full]` for a
form with no peek, or `[H.half]` for a sheet with one height.

## 2. Release logic

In [decide-release.js](decide-release.js), with 10 checks (`node decide-release.js` prints
"release checks passed (10/10)"). Call it as `decideRelease(pos, from, velocity, T.heights, T.release)`.

## 3. Bottom sheet

### HTML

`ds-float` gives the floating surface; `.ds-sheet` gives the inset, the 28 px corners, and the padding.

```html
<button class="ds-btn ds-primary" id="edit-address">Edit delivery address</button>

<div class="ds-scrim sheet-scrim" hidden></div>
<section class="ds-sheet ds-float sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" hidden>
  <button class="sheet-grab" aria-label="Resize sheet"><span class="ds-grab"></span></button>
  <header class="sheet-head">
    <button class="ds-btn sheet-back" aria-label="Back" hidden>‹</button>
    <h2 id="sheet-title" tabindex="-1">Delivery address</h2>
    <button class="ds-btn sheet-close" aria-label="Close">×</button>
  </header>
  <p class="sheet-peek"></p>            <!-- what peek shows: one line -->
  <div class="sheet-body"></div>        <!-- the view (section 5 swaps it) -->
</section>
```

### CSS (`sheet.css`)

Only position, size, and motion are added here. Colour, floating surface, corners, padding, and the grabber's
look come from your design tokens.

```css
.sheet-scrim { position: fixed; z-index: var(--ds-z-sheet); opacity: 0;
  transition: opacity var(--ds-motion-instant) var(--ds-motion-ease-out); }
.sheet-scrim.on { opacity: 1; }                    /* --ds-scrim colour, at half and full */
.sheet-scrim.off { pointer-events: none; }         /* at peek: no scrim, taps reach the page */

.sheet {
  position: fixed;
  z-index: var(--ds-z-sheet);
  /* the element is as tall as the highest height minus the inset, and moved with transform */
  height: calc(var(--ds-sheet-full) * 1dvh - var(--ds-space-2));
  display: flex; flex-direction: column;
  transform: translateY(calc(100% + var(--ds-space-2)));
  transition: transform var(--ds-dur-slow) var(--ds-motion-ease-out), opacity var(--ds-motion-instant) linear;
  touch-action: none;                              /* drags on the sheet surface are ours; the body's own pan-y
                                                      still owns the content's scroll (the chain stops at the
                                                      scroll container, SKILL.md Scrolling) */
}
.sheet.dragging { transition: none; }              /* follow the finger 1:1 */

.sheet-grab {                                      /* the bar inside a tap-sized button */
  display: grid; place-items: center; min-height: var(--ds-tap); width: 100%;
  border: 0; background: transparent; padding: 0; cursor: grab; flex: none;
}
.sheet-grab .ds-grab { margin: 0 auto; }           /* the button carries the spacing instead */
.sheet-head { display: flex; align-items: center; gap: var(--ds-space-1); flex: none; }
.sheet-head h2 { flex: 1; margin: 0; }
.sheet-back, .sheet-close { min-width: var(--ds-tap); min-height: var(--ds-tap); }

.sheet-body { flex: 1; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; }
.sheet-body:not(.scrollable) { touch-action: none; }   /* nothing to scroll: the whole sheet is the drag surface */
.sheet:not([data-snap="full"]) .sheet-body { overflow: hidden; }   /* below full, drags move the sheet */
.sheet[data-snap="peek"] .sheet-body { visibility: hidden; }        /* peek: one line only */
.sheet:not([data-snap="peek"]) .sheet-peek { display: none; }

@media (prefers-reduced-motion: reduce) {
  .sheet, .sheet-scrim { transition: opacity var(--ds-motion-instant) linear; }  /* opacity only */
}
```

`data-snap` holds a name (`peek`, `half`, `full`), never a number, so the CSS has no typed values.

### JS (`sheet.js`, after the setup in section 1)

```js
const sheet = document.querySelector('.sheet');
const scrim = document.querySelector('.sheet-scrim');
const body = sheet.querySelector('.sheet-body');
const nameOf = (h) => (h === H.peek ? 'peek' : h === H.half ? 'half' : 'full');
const top = () => T.heights[T.heights.length - 1];          // the highest height in this sheet's plan
const startAt = () => (T.heights.includes(H.half) ? H.half : top());
const inset = () => parseFloat(tok('--ds-space-2'));
const isDrawer = () => matchMedia('(min-width: 768px)').matches;   // tablet breakpoint (CSS variables cannot sit in @media)

let current = 0, opener = null, open = false;

// Visible height h (% of screen) -> transform. The element is --ds-sheet-full tall, so hide (full - h)%.
function setPos(h, how) {          // how: 'drag' | 'open' | 'settle' | 'close'
  if (isDrawer()) return;          // the drawer uses .open (section 4)
  const reduced = prefersReduced();
  sheet.classList.toggle('dragging', how === 'drag' || reduced);
  if (!reduced && how !== 'drag') sheet.style.transition = how === 'close' ? T.close : how === 'settle' ? T.settle : T.open;
  const hidePx = ((H.full - h) / 100) * innerHeight + (h <= 0 ? inset() : 0);
  sheet.style.transform = `translateY(${hidePx}px)`;
  const atPeek = h > 0 && nameOf(h) === 'peek';
  scrim.classList.toggle('on', h > 0 && !atPeek);
  scrim.classList.toggle('off', atPeek || h <= 0);
}

function snapTo(h, how = 'settle') {
  current = h; sheet.dataset.snap = nameOf(h); setPos(h, how); updateScrollable();
  // at peek the page stays usable (SKILL.md Step 3), so the sheet is not modal there
  sheet.setAttribute('aria-modal', sheet.dataset.snap === 'peek' ? 'false' : 'true');
}

// The content scrolls natively only when there is something to scroll (SKILL.md, Scrolling): everywhere else
// the whole sheet is the drag surface, so the browser never claims a pan that the drag needs.
function updateScrollable() {
  body.classList.toggle('scrollable', sheet.dataset.snap === 'full' && body.scrollHeight > body.clientHeight);
}
const scrollObserver = new ResizeObserver(updateScrollable);   // content, window or keyboard changes
scrollObserver.observe(body);

export function openSheet(at = startAt()) {
  if (open) return;                                   // Rule 5: never a second sheet
  opener = document.activeElement; open = true;
  sheet.hidden = false; scrim.hidden = false;
  sheet.style.opacity = '';
  if (prefersReduced()) { sheet.style.opacity = '0'; requestAnimationFrame(() => (sheet.style.opacity = '1')); }
  if (isDrawer()) requestAnimationFrame(() => requestAnimationFrame(() => { sheet.classList.add('open'); scrim.classList.add('on'); }));
  else { setPos(0, 'drag'); requestAnimationFrame(() => requestAnimationFrame(() => snapTo(at, 'open'))); }
  history.pushState({ sheet: true }, '');           // the back gesture closes it (popstate below)
  initial = snapshot();                              // section 6
  // Focus: on touch screens the title (no keyboard pops up), otherwise the first field.
  const title = sheet.querySelector('#sheet-title');
  const first = matchMedia('(pointer: coarse)').matches ? title : body.querySelector('input, select, textarea') || title;
  first.focus({ preventScroll: true });
}

export function closeSheet(force = false, fromHistory = false) {
  if (!open) return;
  if (!force && isDirty()) {                         // section 6
    if (fromHistory) history.pushState({ sheet: true }, '');
    snapTo(current || T.heights[0]);
    return askDiscard();
  }
  open = false; current = 0;
  if (prefersReduced()) sheet.style.opacity = '0';
  if (isDrawer()) { sheet.classList.remove('open'); scrim.classList.remove('on'); } else setPos(0, 'close');
  const wait = prefersReduced() ? T.reducedMs : T.closeMs;
  setTimeout(() => { if (!open) { sheet.hidden = true; scrim.hidden = true; } opener?.focus(); }, wait);
  if (!fromHistory && history.state?.sheet) history.back();
}
addEventListener('popstate', () => { if (open) closeSheet(false, true); });

// --- Drag (Rules 2 and 3) ---
let drag = null, justDragged = false;
sheet.addEventListener('pointerdown', (e) => {
  if (isDrawer()) return;
  if (body.contains(e.target) && body.scrollTop > 0) return;              // at full, content scrolls first
  if (e.target.closest('input, textarea, select, button:not(.sheet-grab)')) return;
  drag = { y0: e.clientY, h0: current, pos: current, id: e.pointerId, moved: false, samples: [{ t: e.timeStamp, y: e.clientY }] };
});
sheet.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dy = e.clientY - drag.y0;                                          // + = down
  if (!drag.moved && Math.abs(dy) > 4) {
    // an upward move on scrollable content is a content scroll, not a sheet drag (SKILL.md, Scrolling):
    // let it go and the browser pans the content natively
    if (dy < 0 && body.contains(e.target) && body.scrollHeight > body.clientHeight) { drag = null; return; }
    drag.moved = true;
    sheet.setPointerCapture(drag.id);
  }
  if (!drag.moved) return;
  let h = drag.h0 - (dy / innerHeight) * 100;
  if (h > top()) {
    if (prefersReduced()) h = top();                                       // no rubber-band under reduced motion
    else {                                                                 // rubber-band past the top (c = 0.55)
      const overPx = ((h - top()) / 100) * innerHeight;
      const stretchPx = (1 - 1 / ((overPx * 0.55) / innerHeight + 1)) * innerHeight;
      h = top() + (stretchPx / innerHeight) * 100;
    }
  }
  drag.samples.push({ t: e.timeStamp, y: e.clientY });
  while (drag.samples.length > 2 && e.timeStamp - drag.samples[0].t > 100) drag.samples.shift();
  drag.pos = h; setPos(h, 'drag');
});
function endDrag() {
  if (!drag) return;
  const d = drag; drag = null;
  if (!d.moved) return;                                                    // a tap, not a drag
  justDragged = true; setTimeout(() => (justDragged = false), 0);          // ignore the grabber's click after a drag
  const a = d.samples[0], b = d.samples[d.samples.length - 1];
  const velocity = b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0;              // px per ms, + = down
  const target = decideRelease(d.pos, d.h0, velocity, T.heights, T.release);
  if (target === 'close') { current = d.h0; closeSheet(); } else snapTo(target, 'settle');
}
sheet.addEventListener('pointerup', endDrag);
sheet.addEventListener('pointercancel', endDrag);

// --- Grabber: tap or Enter cycles peek -> half -> full -> half -> peek ---
let dir = 1;
sheet.querySelector('.sheet-grab').addEventListener('click', () => {
  if (justDragged || T.heights.length < 2) return;
  const i = T.heights.indexOf(current);
  if (i + dir >= T.heights.length || i + dir < 0) dir = -dir;
  snapTo(T.heights[i + dir]);
});

// --- Other ways to close; focus stays inside ---
sheet.querySelector('.sheet-close').addEventListener('click', () => closeSheet());
scrim.addEventListener('click', () => closeSheet());
document.addEventListener('keydown', (e) => {
  if (!open || document.querySelector('.discard-dialog')) return;
  if (e.key === 'Escape') closeSheet();
  if (e.key === 'Tab') {
    if (sheet.dataset.snap === 'peek') return;   // peek is not modal: the page stays usable, focus may leave
    const f = [...sheet.querySelectorAll('button, input, select, textarea')].filter((el) => !el.hidden && el.offsetParent !== null);
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  }
});

// --- Keyboard on a phone: a focused field moves the sheet to its top height ---
body.addEventListener('focusin', (e) => {
  if (!isDrawer() && e.target.matches('input, textarea') && current < top() && matchMedia('(pointer: coarse)').matches) snapTo(top());
});

// --- Crossing 768 px while open: switch container, keep the content and typed values ---
let wasDrawer = isDrawer();
addEventListener('resize', () => {
  const now = isDrawer();
  if (open && now !== wasDrawer) {
    sheet.style.transform = ''; sheet.style.transition = '';
    if (now) { sheet.classList.add('open'); scrim.classList.add('on'); scrim.classList.remove('off'); }
    else { sheet.classList.remove('open'); snapTo(startAt(), 'open'); }
  }
  wasDrawer = now;
});

// SKILL.md, Scrolling: once the content is at its top, a downward drag moves the sheet. The body is a pan-y
// area, so the browser would claim that gesture for a (no-op) native pan and cancel our pointer drag; a
// non-passive touchmove holds the gesture back exactly when the content cannot scroll up any further.
let touchY0 = null;
body.addEventListener('touchstart', (e) => { touchY0 = e.touches[0]?.clientY ?? null; }, { passive: true });
body.addEventListener('touchmove', (e) => {
  if (isDrawer() || touchY0 === null || body.scrollTop > 0) return;   // a drawer has no sheet drag; the content scrolls
  if ((e.touches[0]?.clientY ?? 0) > touchY0) e.preventDefault();   // downward at the top: the sheet moves
}, { passive: false });
body.addEventListener('touchend', () => { touchY0 = null; }, { passive: true });
body.addEventListener('touchcancel', () => { touchY0 = null; }, { passive: true });
```

## 4. Desktop drawer (`sheet.css`, continued)

The same element, docked right. The breakpoint (`768px`) is written out because a CSS variable cannot sit in a
media query.

```css
@media (min-width: 768px) {
  .sheet {
    top: var(--ds-space-2); right: var(--ds-space-2); bottom: var(--ds-space-2); left: auto;
    height: auto;
    width: clamp(var(--ds-width-drawer-min), var(--ds-width-drawer), var(--ds-width-drawer-max));
    transform: translateX(calc(100% + var(--ds-space-2))) !important;   /* beats the phone's inline translateY */
    transition: transform var(--ds-motion-quick) var(--ds-motion-ease-in) !important;  /* closing */
  }
  .sheet.open {
    transform: translateX(0) !important;
    transition: transform var(--ds-dur-slow) var(--ds-motion-ease-out) !important;     /* opening */
  }
  .sheet-grab, .sheet-peek { display: none; }
  .sheet .sheet-body { visibility: visible; overflow-y: auto; }
}
@media (min-width: 768px) and (prefers-reduced-motion: reduce) {
  .sheet, .sheet.open { transform: none !important; transition: opacity var(--ds-motion-instant) linear !important; }
}
```

`clamp(min, usual, max)` reads: "440 px, but never under 320 px and never over 40% of the window". At a
1440 px window: 440 px (31%). At 1000 px: 400 px (40%). At 768 px: 320 px (40% would be 307 px).

Drawer header: a subtitle under the title naming the item (`<p>Order #1042 · Sam Ortiz</p>`). Footer:
`<button class="ds-btn">Cancel</button>` then `<button class="ds-btn ds-primary">Save</button>`.

## 5. Replace, don't stack

One sheet; a stack of views inside it. The view swap slides the new view in from the trailing edge; back runs it
in reverse.

```js
const values = { name: '', street: '', city: '', postcode: '' };   // the form's state lives here, not only in the DOM
const views = [];                                                  // views.length is the depth; sheets open is still 1

export function pushView(view) { views.push(view); showView(view, 1); }
export function popView() { if (views.length > 1) { views.pop(); showView(views[views.length - 1], -1); } }
function showView(view, dir) {
  sheet.querySelector('#sheet-title').textContent = view.title;
  sheet.querySelector('.sheet-back').hidden = views.length <= 1;
  sheet.querySelector('.sheet-peek').textContent = view.peek(values);
  const next = view.render(values);           // render reads from `values`; inputs write to it
  body.replaceChildren(next);
  updateScrollable();
  if (prefersReduced()) return;
  next.animate([{ transform: `translateX(${dir * 100}%)` }, { transform: 'translateX(0)' }],
    { duration: parseFloat(tok('--ds-dur')), easing: tok('--ds-motion-ease-out') });
}
sheet.querySelector('.sheet-back').addEventListener('click', popView);

// In a view's render(values): input.value = values[key]; input.oninput = () => (values[key] = input.value);
// "Saved addresses ›" button: onclick = () => pushView(savedAddressesView)
// Picking a saved address: copy it into `values`, then popView().
```

Never call `openSheet` while a sheet is open. If code needs another view, use `pushView`.

## 6. Unsaved changes guard (modal dialog)

```css
/* sheet.css: the stop question sits above the sheet */
.discard-dialog { position: fixed; inset: 0; display: grid; place-items: center; z-index: calc(var(--ds-z-sheet) + 1); }
.discard-dialog .ds-scrim { position: fixed; }
.discard-dialog .ds-dialog { position: relative; width: min(var(--ds-width-form), calc(100% - 2 * var(--ds-space-4))); }
```

```js
let initial = null;                                   // set by openSheet; null = nothing to guard
const snapshot = () => JSON.stringify(values);
const isDirty = () => initial !== null && snapshot() !== initial;

function askDiscard() {
  const back = document.activeElement;
  const wrap = document.createElement('div');
  wrap.className = 'discard-dialog';
  wrap.innerHTML = `
    <div class="ds-scrim"></div>
    <div class="ds-dialog ds-float" role="alertdialog" aria-modal="true" aria-labelledby="discard-t">
      <h2 id="discard-t">Discard changes?</h2>
      <p>Your edits will be lost.</p>
      <div class="ds-actions">
        <button class="ds-btn" data-keep>Keep editing</button>
        <button class="ds-btn ds-danger" data-discard>Discard</button>
      </div>
    </div>`;
  wrap.querySelector('[data-keep]').onclick = () => { wrap.remove(); back?.focus(); };
  wrap.querySelector('[data-discard]').onclick = () => { wrap.remove(); initial = null; closeSheet(true); };
  document.body.append(wrap);
  wrap.querySelector('[data-keep]').focus();
}
// After Save: initial = null; closeSheet(true);
```

## 7. React Native (Expo)

Keep your tokens in one JSON/theme module (matching the names in [tokens.css](tokens.css)):
- Floating blur surface: `expo-blur` `BlurView`; corner radius `28` (`radius-l`); motion durations go to `0`
  when `AccessibilityInfo.isReduceMotionEnabled()` is true.
- Heights (`15`, `50`, `92`), flick (`0.5`), and dismiss share (`0.5`) come from your theme tokens.
- Follow the finger with a pan gesture (`react-native-gesture-handler`) and move the sheet with
  `react-native-reanimated` `translateY`.
- On release, call the same `decideRelease` (copy `decide-release.js` into the app's `src/`). Reanimated reports
  velocity in px per **second**: divide by `1000` before comparing with the `0.5` px/ms flick token.
- Settle with a zero-overshoot spring (`{ stiffness: 273.4, damping: 33.07, mass: 1 }` from your theme tokens:
  `withSpring(to, theme.motion.spring.settle)`).
- Nested steps: a stack navigator inside the one sheet, never a second sheet.
- At `768` pt and wider: render the right drawer, width clamped between `320` and `40%` of the window width.
