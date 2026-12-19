---
name: typography
description: How to set type on any surface (web, iOS, Android, desktop, CLI) so text reads as designed, not defaulted. Tracking that changes with size (tight big type, open small caps), line height and line length, the size scale and hierarchy, numerals (tabular vs proportional), wrapping, icon weight and size matched to the text beside it, dark-mode weight, font loading and licences, zoom and Dynamic Type. Load before you pick a font size, weight, letter-spacing or line-height, put an icon next to a label, set a big number or a hero line, choose a typeface, or when text looks "loose", "cheap", "thin", "cramped" or "off". Includes a browser checker that measures tracking, line length and icon-to-text weight on a live page.
---

# Type

Bigger text wants tighter spacing; small text wants a little more; an icon's stroke should match the text beside
it. This skill is how to apply that on every surface and where the one-liners break.

## 1. Why big type wants tighter spacing
A typeface's spacing (the side bearings) is drawn for reading sizes, about 9 to 16 px. Space scales with the
letters, but the eye judges gaps against stroke thickness, and at large sizes the same proportional gap looks like a
hole, so letters "drift apart" and a word stops reading as one shape. Small text is the opposite: gaps close up
and letters blur together, so small text wants a little *more* space. Fonts with optical sizes (SF Pro Text vs
Display, Segoe UI Variable, Inter's `opsz` axis, Roboto Flex) are redrawn per size; fonts without them need you to
adjust the tracking by hand.

**The trap: a system font stack** (`-apple-system, "Segoe UI Variable", system-ui, …`) is already tracked by the OS.
On Apple devices the OS already applies SF's size-specific tracking and switches Text to Display at 20 pt; Segoe UI
Variable gets its optical size from `font-optical-sizing: auto` (the default). So:
- **Do not add negative `letter-spacing` to body or UI text in the system font.** You would tighten twice.
- **Do** tighten display text (about 40 px and up: the hero, a price, a clock, a big stat) by -0.01 to -0.03 em. The
  OS tables stop short of the "one solid shape" look; that look is a design choice on top.
- **When the font is not the system font** (Inter, a brand face from Free Faces, anything self-hosted), apply the
  curve yourself. Inter's published formula, usable for any neo-grotesque without its own table:
  `tracking_em = -0.0223 + 0.185 × e^(-0.1745 × size_px)` → 12 px: 0.000; 16 px: -0.011; 20 px: -0.017;
  28 px: -0.021; 48 px and up: -0.022. (Apple's SF table for comparison: 12 pt 0, 17 pt -0.026 em, 20 pt -0.023 em.)
- **All caps and small labels** (an eyebrow, a tag, a button in caps): +0.04 to +0.1 em. Capitals are spaced to sit
  next to lowercase; alone they crowd.
- Never track lowercase body text open "for style": it breaks word shapes and slows reading.

## 2. Line height and line length
| Text | Line height | Why |
|---|---|---|
| Body, 15-18 px | 1.4-1.6 (1.45 is a good default) | the eye needs a clear path back to the next line |
| UI labels, one line | 1.2-1.3 | no return sweep; tighter keeps rows compact |
| Headings 20-34 px | 1.15-1.25 | big letters carry their own space |
| Display 40 px + | 1.0-1.1 | at 1.45 a two-line hero falls apart into two lines |
| Long lines (over 80 ch) | add 0.1 | longer return sweep needs more space to find the next line |

Line length: **45-75 characters, about 66 ideal** (Bringhurst). On the web `max-width: 65ch` on text blocks; a full
1440 px paragraph is a failure even if the font is perfect. Phones at 16 px land near 40 ch, which is fine.
Never fix line height in px for text that wraps: users and WCAG 1.4.12 may raise it to 1.5 and the box must grow.

## 3. Scale and hierarchy
- **Few sizes.** For example 12, 13, 16, 20, 28, 34 px plus a fluid lead, display and hero size. Two neighbours
  in a hierarchy differ by at least about 1.2x; if they must be closer, separate them by **weight or colour, not a
  third near-identical size** (16 vs 17 px reads as a mistake).
- **Hierarchy has three levers, use the fewest:** size, weight (400 body / 600 labels and anything not body / 700
  titles), colour (ink, muted, soft: only three). A heading that is bigger *and* bolder
  *and* coloured is shouting.
- One `h1` per page. Heading levels follow structure, not looks: style an `h3` big if needed, never skip to `h4`
  for small text.
- **Fluid type must still zoom.** A `clamp()` with only px and vw does not grow at 200 % browser zoom (vw shrinks as
  you zoom), which fails WCAG 1.4.4. Put a rem part in it: `clamp(2.125rem, 1.4rem + 3.2vw, 4.5rem)`.
- Sizes in `rem` on the web so the user's default text size works. iOS inputs under 16 px make Safari zoom the page
  on focus: inputs are 16 px minimum.

## 4. Numerals
- **Tabular figures (`font-variant-numeric: tabular-nums`)** for any number that changes in place (balances, timers,
  counters, the number pop-in) and for columns that compare (prices in a table, usage rows). Without them digits
  are different widths and the number jitters as it changes.
- **Proportional figures** in prose and in a big standalone number that never changes (a hero stat): they set
  tighter and read as one shape, which is the clock effect.
- Money: currency sign at the same size, tight to the number; cents may drop to 0.6 em and sit at cap height on a
  big price only. Thousand separators always (12,400 not 12400).
- `slashed-zero` in mono for ids and keys, so O and 0 are not confused.

## 5. Wrapping
- Headings: `text-wrap: balance` (lines of even length, no lone word). Paragraphs: `text-wrap: pretty` (avoids a
  last line of one short word). Both degrade to normal wrapping where unsupported, so use them freely; check the
  current support table before you rely on them for layout.
- No hard `<br>` to fix a ragged heading: it breaks at other widths. Use `balance`, or a non-breaking space between
  the last two words (`&nbsp;`).
- Long ids, URLs and keys: `overflow-wrap: anywhere` inside their box so a phone never scrolls sideways.
- Truncation with an ellipsis only for data that has a detail view; never truncate a sentence someone must read.

## 6. Icons next to text (match weight and size)
A thin icon beside bold text looks broken because its stroke is thinner than the letters' stems.
- **Stroke matches stem.** Rendered icon stroke (px) should be within about 0.75-1.33x of the font's stem width at
  that size and weight. Measured (Chromium on Windows, "l" at 16 px): regular 0.08-0.09 em in Segoe UI,
  Segoe UI Variable, Arial and Georgia; semibold 0.11 em (Segoe UI) to 0.14 (Segoe UI Variable, Arial) and 0.16
  (Georgia). So a 16 px regular label has about 1.4 px stems and a 16 px semibold label 1.8-2.3 px depending on
  which font the stack actually resolves to. **Measure, don't guess** (the checker renders the resolved font's "l"
  at the real size, scaled up, and counts pixels).
- A 24-unit icon drawn with `stroke-width: 2` and shown at 16 px renders a **1.33 px** stroke
  (`stroke-width × shown_size ÷ viewBox_size`). Shrinking an icon thins it: set the stroke for the size it is shown
  at, or use `vector-effect: non-scaling-stroke` with a px stroke.
- **One family.** Mixing two icon sets (or filled and outline in one row) is visible even to people who can't say why.
- **Size:** about 1.2-1.4x the text size (16 px icon by 13 px text, 20 px by 16 px, 24 px by 20 px). Centre it on
  the cap height (see the corners-spacing skill, optical centering), not the line box.
- iOS: SF Symbols take the weight and scale of the text style automatically: use them with the same text style as
  the label. Android: Material Symbols variable `wght` and `opsz` axes; set `wght` to the label's weight.

## 7. Dark mode, weight and contrast
- Light text on a dark ground looks bolder and spreads (irradiation). Body text at night can drop one weight step
  (or use a font's `GRAD` axis, which changes weight without changing width). Don't use pure #fff on the darkest
  ground for long reading: about #f5f5f7 at night.
- Contrast floors: WCAG 2.2 AA 4.5:1 for body, 3:1 for large text (24 px, or 18.66 px at 700). The softest grey is for
  hints and meta only; check it against the ground it actually sits on (the oklch-colour skill's checker does this).
- Thin weights (100-300) only at 28 px and up, and never on a picture.

## 8. Choosing and loading a typeface
- **Default: the system stack.** Zero bytes, native rendering, OS tracking and Dynamic Type for free.
  A product needs a reason to leave it (a brand face for a logo or a hero only).
- From a gallery (Free Faces, Google Fonts): **read the licence of that exact font** before using it. OFL and
  Apache are fine for web embedding and apps; "free for personal use" is not; record the licence file next to the
  font. Check it has the weights and the characters you need (accents, €, ₹, tabular figures).
- Self-hosting: WOFF2, subset, at most two files preloaded, `font-display: swap`, and a fallback `@font-face` with
  `size-adjust` / `ascent-override` tuned so the swap doesn't move the layout (CLS).
- Never a font from a third-party CDN that logs visitors when you can host the file.

## 9. Platforms
- **iOS:** text styles (`.body`, `.headline`...) with Dynamic Type up to the accessibility sizes; layouts must
  reflow at the largest size, not truncate. Apple's minimum: 11 pt; default body 17 pt.
- **Android:** `sp` units, font scale up to 200 % (Android 14 scales non-linearly); test at the largest setting.
- **Windows / desktop web views:** Segoe UI Variable through the system stack; check text at 125 % and 150 % display scale.
- **CLI / TUI:** no sizes and no fonts. Hierarchy comes from bold, dim, one accent colour and blank lines; never
  italic (many terminals ignore it) or colour alone (it may be off: honour `NO_COLOR`). Width is in cells: wide
  characters (CJK, emoji) take two; measure with a wcwidth function, not string length.

## 10. Anti-patterns
- Negative letter-spacing on system-font body text; open tracking on lowercase; all caps with no tracking.
- A hero at line-height 1.45; a 1200 px wide paragraph; line height in px on wrapping text.
- Four near-identical sizes; size, weight and colour all changed for one heading.
- A counting number in proportional figures (it jitters); a price table that doesn't line up.
- A 1 px icon beside 600-weight text; two icon sets in one toolbar.
- A pretty gallery font with a personal-use licence; a font file that shifts the page when it loads.

## 11. Verify before you say done
1. Run `node ../design-rules/run.mjs index.html --only type` (or paste `type_check.js` into DevTools). It reports, per text
   element: size, tracking against the recommended curve (skips system-font body text), line height ratio, line
   length in characters, changing numbers without tabular figures, and every icon beside text whose stroke is
   outside 0.75-1.33x of the text's measured stem. Fix or justify each row.
2. Screenshot at 390 and 1440, and at 200 % browser zoom: the hero must grow and nothing may clip.
3. Read the hero and a big number at arm's length: one shape, or letters floating apart?
4. Phones: largest Dynamic Type / font scale; nothing truncates that a person must read.

## Sources
Apple HIG Typography (text styles, SF Pro tracking table, minimum sizes); Inter Dynamic Metrics (rsms, tracking
formula); Robert Bringhurst, The Elements of Typographic Style (line length, figures); WCAG 2.2 SC 1.4.3, 1.4.4,
1.4.12; CSS Fonts 4 (`font-variant-numeric`, `font-optical-sizing`, `size-adjust`), CSS Text 4 (`text-wrap`);
Material 3 type and Material Symbols axes; SIL Open Font License. Checker tested on a page with 10 planted
faults (all caught, controls passed).
