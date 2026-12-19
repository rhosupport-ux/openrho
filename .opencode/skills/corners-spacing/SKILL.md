---
name: corners-spacing
description: How to set corner radii, padding, gaps and alignment on any surface (web, iOS, Android, desktop, CLI) so nested shapes look built, not assembled. Concentric corners with every edge case (uneven padding, borders, pills, padding larger than the radius, phone screen corners, squircles), the spacing scale and proximity, optical centering of icons and text, and touch targets. Load before you nest a rounded box in another, pick a padding or gap, centre an icon or a label, or when something looks "off", "bulgy", "cramped" or "floating". Includes a browser checker that finds non-concentric corners on a live page.
---

# Corners, padding and spacing

Inner radius = outer radius minus padding; centre by eye, not by box; let the next card peek; connect the steps.
This skill is how to apply those on every surface, and where the one-liners break.

## 1. Concentric corners: why it works
Two rounded rectangles look like one object when their curves run **parallel**: the gap between them is the same
width all the way round. A curve offset inward by distance `d` has radius `R - d` (geometry of parallel curves).
Use the same radius inside and out and the gap swells at the corner, so the inner piece looks like it was dropped in
rather than built in. That is all the rule is; everything below follows from "keep the gap constant".

## 2. The rule, with every case
| Case | Do | Why |
|---|---|---|
| Even padding `p` | inner = `R - p` | parallel curve |
| Padding larger than or equal to R | inner = 0 (square) **or** the smallest radius in the system (about 8px) if a square corner looks harsh next to the other rounded parts | `R - p` would be negative; at that distance the outer curve no longer reaches the inner box, so concentricity stops mattering |
| Uneven padding (left 16, top 8) | elliptical inner radius: `border-radius: calc(R - 16px) / calc(R - 8px)`; if that looks odd, make the padding even near corners | the offset of a circle by unequal amounts is not a circle |
| Outer border `b` | the inset counts from the outer edge: inner = `R - b - p` | CSS `border-radius` is set on the outer border edge |
| Three levels deep | subtract at every level (28 → 20 → 12 with 8px padding each) | each level is its own offset |
| Pill inside a pill | automatic: inner height = outer height - 2p, so inner radius = (H - 2p)/2 = R - p. Use `999px` on both | pills are concentric by construction |
| Circle (avatar) or icon inside a card | exempt: a circle is its own shape, not an offset of the card | only same-shape nesting needs it |
| Image or video filling a padded card | give the media its own `R - p` radius; `overflow: hidden` on the card does not round a padded child | clipping happens at the padding box, not at the child |
| Edge-to-edge media (no padding) | card `overflow: hidden` + the card's radius; the media needs no radius of its own | the child touches the curve |
| Small radii (outer ≤ 8px) | ignore the rule; use the same small radius | the difference is under a pixel or two |
| Sheet or card near a **phone's screen corner** | radius = screen corner radius - its inset from the edge (iPhone screen corners are roughly 39 to 62 pt depending on model; read the real value, don't guess) | the device frame is the outermost container |

Platforms: CSS as above (`calc()` with tokens). SwiftUI: compute from tokens, or use the system's concentric shape
support where the target iOS version offers it (check the current Apple HIG "Layout" before relying on it).
Compose: `RoundedCornerShape(outer - padding)`. CLI/TUI: no curves (box-drawing `╭╮╰╯` are fixed), so the rule does
not apply; keep consistent padding instead.

**Squircles.** Apple's corners are continuous-curvature ("squircle"), CSS `border-radius` draws circular arcs, so a
CSS corner looks slightly sharper at the same number. Don't fake it with a bigger radius on one element only: be
consistent. CSS is adding corner shapes (`corner-shape`), so check browser support before using it, with circular
arcs as the fallback.

## 3. The spacing scale and proximity
- **One scale, multiples of 4:** for example 4, 8, 12, 16, 20, 24, 32, 48, 64, 96, kept as custom properties. Never a one-off
  13px: a value off the scale is a value nobody can reuse or check.
- **Proximity decides grouping (Gestalt).** The space *inside* a group must be clearly smaller than the space
  *between* groups, roughly half or less. Icon to its label 4; label to its field 4-8; between fields 16-24;
  between blocks 32; section top and bottom 48 (phone) / 64 (tablet) / 96 (desktop). If a heading sits as far from
  its paragraph as from the section above, readers attach it to the wrong thing.
- **Padding grows with the container, not with the content:** card padding 16 on a phone, 24 on a desktop; the
  gutter (screen edge to content) 16 phone / 24 desktop.
- **Equal visual padding, not equal numbers:** text has built-in space above caps and below the baseline, so 16px
  top and bottom in a button can look bottom-heavy. Trim it (§4), or take 1-2px off the top.
- **Let the next card peek** in a horizontal row: about a third of the next card visible says "there's more" (law
  of closure). Two cards that exactly fit the screen look like the whole set.
- **Connect steps of a flow with a line** (uniform connectedness): four loose dots read as four things; joined,
  they read as one path with a next step.

## 4. Optical centering (center by eye)
- **Asymmetric icons** (play triangle, arrow, chevron) look off-centre when their *box* is centred, because the eye
  centres the visual mass. A right-pointing triangle of width `w` has its mass centre at `w/3` from its flat side
  while its box centre is at `w/2`: shift it right by up to `w/6`. Start at `w/6`, back off toward `w/12` if it
  looks pushed (a 20px play icon moves 2-3px). Better: fix it in the icon's own artboard so every use is right.
- **Text in a button or chip:** the line box includes space for accents and descenders, so caps look low. Use CSS
  `text-box: trim-both cap alphabetic` where supported (check support), or lift the label 1px; check with a capital
  letter and a descender ("Pay").
- **Icon beside a label:** align the icon to the cap height (or x-height for lowercase), not the line box; size
  the icon so its visual weight matches the text (see the typography skill).
- **Round shapes look smaller** than squares of the same size: a circle icon next to a square one needs ~10% more
  size to look equal; the same goes for the letter O vs H in a monogram.

## 5. Touch and click targets
- Minimum pressable area: 44 x 44 pt (Apple HIG), 48 x 48 dp (Material), 24 x 24 CSS px as the WCAG 2.2 AA floor
  (SC 2.5.8). A 16px icon button still gets a 44px hit area (padding or a pseudo-element).
- At least 8px between two separate targets so a thumb doesn't hit both.

## 5b. Full-height parts: the dynamic viewport
On phones `100vh` is the height with the browser bars hidden, so a "full screen" part is taller than what shows
and its bottom (often the button) sits under the toolbar. Use the viewport units that follow the bars:
- `dvh`: follows the bars as they show and hide. Use it for a sheet, a full-screen step, a chat that must keep its
  composer on screen.
- `svh`: the smallest height (bars shown). Use it for a hero that must never jump while you scroll; `dvh` changes
  height as the bars move and can make the page jump.
- `lvh`: the largest height (bars hidden); rarely what you want.
Always put the old unit first as the fallback: `min-height: 100vh; min-height: 100dvh;`. Use `min-height`, not
`height`, so content that is taller still grows. Inside an app's web view, also pad by
`env(safe-area-inset-bottom)` for the home indicator. Native: SwiftUI and Compose give the safe area directly; never
hard-code a status bar height.

## 6. Anti-patterns
- Same radius inside and out ("bulgy corners"). Image in a padded card with no radius of its own.
- A one-off spacing value; space between groups equal to space inside them.
- A play icon centred by its box; a label centred by its line box.
- Rounding every nested level to the same token because "consistency".
- An icon-only button with a hit area the size of the icon.

## 7. Verify before you say done
1. Run `node ../design-rules/run.mjs index.html --only corners` (or paste `concentric_check.js` into DevTools). It lists every
   nested corner that is not `R - inset` (within 2px). Fix or justify each row. (It compares the first radius value
   only; check elliptical corners by eye.)
2. Screenshot at 390 and 1440 and look at the corners at 200% zoom: is the gap constant all the way round?
3. Squint test: blur your eyes (or the screenshot): do the groups you meant still read as groups?
4. Check every pressable thing is at least 44px in both directions.

## A ladder that works
Radius: 8 (chips), 12 (inputs, small cards), 20 (cards, tiles), 28 (sheets, dialogs), pill 999. With 8px padding,
28 → 20 → 12 is already concentric; keep it that way. Space: 4, 8, 12, 16, 20, 24, 32, 48, 64, 96. Tap: 44.

## Sources
Apple Human Interface Guidelines (Layout; Buttons: 44pt hit target); Material Design 3 (touch targets 48dp,
shape); WCAG 2.2 SC 2.5.8 Target Size (Minimum); Gestalt principles of proximity, closure and connectedness (Laws of
UX, Jon Yablonski); CSS Backgrounds and Borders Level 3 (border-radius, elliptical radii); CSS Inline Layout (text-box
trim). Checker tested on a good, a bad and an
uneven-padding page.
