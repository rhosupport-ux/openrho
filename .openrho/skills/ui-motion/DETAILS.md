# Six touch details, with ready code

Load `details.css`, then `import { ... } from './details.js'`. Times and sizes come from the `--ds-*` names in
`details.css`; point them at your own tokens if you have a design system. Do not type raw times into components.

## First: should it move at all?
Stop at the first line that fits.
- Started from the keyboard, or done 100 times a day (typing, arrow keys): no motion.
- Text someone reads for long: no motion on it.
- Tens of times a day (hover, tab switch): only a small change of state.
- Now and then (main button, refresh, reorder, a balance that changes, a card that opens): use the detail below.
- Rare and big (payment done, project created): the big success.

## 1. Press
Add class `ds-pressable`. It shrinks to 0.96 in 60 ms while held and springs back on release. Disabled: no motion.
On iOS Safari add once: `document.addEventListener('touchstart', () => {}, { passive: true })`.

## 2. Pull to refresh (web only; native apps use the system's own)
```html
<div class="ptr" id="ptr">
  <p class="ptr-label" aria-live="polite">Pull to refresh</p>
  <ul class="ptr-list"><!-- rows --></ul>
  <div class="ptr-failed ds-toast ds-float" role="status" hidden>Could not refresh. Pull to try again.</div>
</div>
```
`pullToRefresh(document.querySelector('#ptr'), async () => { await load() })`. Give `.ptr` a height so it scrolls. The list
resists like a rubber band, the label says Pull, Release, then Refreshing, and a failed load says so and lets go.

## 3. A number that changes
`numberPop(el, '$529')`: pass the text exactly as it should read. Only the characters that change move, 40 ms apart,
with no overshoot. Going down, they come from above. Calling it again is safe: the newest number wins. If the person caused
the change, `showChange(chip, '+ $43')` on `<span class="ds-chip" hidden></span>` shows by how much, then leaves.

## 4. Drag to reorder
```html
<ul class="ds-reorder">
  <li class="ds-card ds-reorder-row"><span>Groceries</span>
    <button class="ds-reorder-handle" aria-label="Move Groceries">&#8801;</button></li>
</ul>
```
`reorderable(list, { onMove: (from, to) => save(from, to) })`. The handle lifts the row at once; a mouse can also hold the row
for 320 ms. The others make room on a soft spring. Dropped 24 px outside the list, it goes home. Also give a way to move rows
without dragging (move up and down buttons, or a library with keyboard support): this code has none.

## 5. A card that opens
`expandCard(card, () => card.classList.add('is-open'))`; close with `{ closing: true }`. Your `.is-open` rule sets the big size.
Opens in 320 ms, closes in 240. Show text that only exists in the big view with `textReveal(el)` after it lands.

## 6. Success
- Big: `const mark = successMark('Done'); box.append(mark); successCheck(mark); textSwap(status, 'Export done')`.
- Routine ("Saved", "Copied"): `<div class="ds-toast ds-float" id="saved" role="status" hidden>Saved</div>` and `toast(saved)`.
- Always with words, never the tick alone. No confetti.

## Check
1. Play each one, then at 25% speed (DevTools > More tools > Animations). Nothing jumps; numbers never overshoot.
2. Turn on reduced motion (DevTools > Rendering). Nothing slides or springs; every end state is the same. If your app has its
   own switch, put class `ds-reduced` on `<html>`.
