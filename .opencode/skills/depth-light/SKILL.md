---
name: depth-light
description: How to show depth on any surface (web, iOS, Android, desktop) with light instead of decoration - one light from above, shadows that grow with height, lit buttons (the four-shadow recipe), frosted glass that blurs instead of blocking, scrims that push the page back (figure and ground), lighter surfaces instead of shadows at night, alpha borders, masked edges, multiply for white product shots, and the layer order. Load before you add a box-shadow, a blur, a dialog or sheet backdrop, a glass bar, a border, a "premium" button, a dark-mode surface, or when something looks "flat", "cheap", "muddy", "floating" or "stuck on". Includes a browser checker for light direction, scrims, glass legibility and solid borders.
---

# Depth and light

Lit buttons (four shadows, two of them light); blur, don't block; dim what's behind the focus; alpha borders;
masked edges; lighter means higher at night; multiply for white product shots. This skill is the model under them,
so an agent can place any surface at the right height.

## 1. The model: one light, above, slightly in front
Every screen is lit by **one light, straight above and a little toward the viewer**. Everything follows from it:
- Shadows fall **down** (positive y, x = 0). Never a shadow up or sideways; never two directions on one screen.
- **Higher things cast bigger, softer, fainter shadows:** offset and blur grow with height, opacity drops.
- The **top edge catches light** (a highlight), the **bottom edge turns away** (darker).
- **Contact:** where a thing touches the surface below, the shadow is tight and dark.
- Height is a **small set of levels**, not a free number. A set that works:

| Level | What sits there | Light gives it | Custom property |
|---|---|---|---|
| 0 ground | the page, the app background | nothing | `--ground` |
| 1 resting | cards, tiles, list groups | a different surface, **no shadow** (a resting card is a surface, not a float) | `--card` |
| 2 raised | buttons that should feel pressable, the payment card | the lit-button recipe (§2) | (recipe) |
| 3 floating | menus, popovers, toasts, the composer bar | glass or solid + `--shadow` | `--glass`, `--shadow` |
| 4 modal | sheets, dialogs | `--shadow` + a scrim behind (§4) | `--scrim` |

Layer order in code follows the same levels: z-index 0 / 10 sticky / 20 dropdown / 30 sheet / 40 toast / 50
tooltip. A menu that renders under a sticky header is a depth bug, not a z-index bug.

**Layered shadows look real, single shadows look pasted.** A real shadow has a dark core and a soft spread. Two to
four stacked shadows, each doubling offset and blur, read as one natural shadow:
`0 1px 2px rgb(0 0 0/.06), 0 4px 8px rgb(0 0 0/.06), 0 12px 24px rgb(0 0 0/.08)`. Keep one recipe per level.
**Shadow colour:** neutral on white is fine; on a coloured or tinted ground use the ground's hue, darker
(`oklch(0.3 0.05 <hue> / .2)`), because grey on colour looks dirty.

## 2. The lit button (four shadows, two of them light)
A flat button has one shadow. A lit one is drawn by the light model:
```css
.lit { --c: var(--fill);
  background: linear-gradient(to bottom, oklch(from var(--c) calc(l + 0.04) c h), var(--c));   /* gentle top-to-bottom */
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / .28),                                 /* 1 light: the top edge catches it */
    inset 0 -1px 0 rgb(0 0 0 / .18),                                      /* 2 shade: the bottom edge turns away */
    0 1px 2px rgb(0 0 0 / .22),                                           /* 3 contact: tight, where it touches */
    0 6px 16px -4px color-mix(in oklch, var(--c) 50%, transparent);       /* 4 glow: light bounced in its own colour */
}
.lit:active { background: linear-gradient(to top, oklch(from var(--c) calc(l + 0.02) c h), var(--c));
  box-shadow: inset 0 1px 2px rgb(0 0 0 / .25); }                          /* pressed: highlight gone, pushed in */
```
Fallback first for `oklch(from …)` (relative colour): a plain `background: var(--c)` line before it. Discern:
- **Primary actions only** (one per screen: Pay, Generate, Connect). Every button lit = nothing is.
- Quiet buttons stay flat. Pills, chips and links never get it.
- At night the glow (4) carries the depth; drop the contact shadow's opacity to .4+ or it disappears.

## 3. Glass: blur, don't block
Glass is for a surface that **floats over content that moves behind it** (a tab bar over a feed, a sheet over the
page, the composer over a chat). The blur keeps the context visible but unreadable, so labels on top stay readable
and the person still knows where they are.
- **Recipe:** `background: rgb(255 255 255 / .78)` + `backdrop-filter: blur(20px) saturate(1.8)`
  + a 1px low-alpha hairline. Saturation keeps colours behind it alive instead of grey.
- **Not on a plain ground.** Glass over white is just grey; use a solid surface. Not on cards (cards
  are solid). Not stacked: glass on glass doubles the cost and muddies both.
- **Legibility is measured against the worst thing behind it** (a busy photo, black text), not the empty page:
  text on glass must keep 4.5:1. If it can't, raise the tint alpha (.85+) before you raise the blur.
- **Fallback:** `@supports not (backdrop-filter: blur(1px)) { background: var(--card) }` (solid, alpha ≥ .96).
- **Cost:** backdrop blur re-renders whatever moves behind it every frame. A few small bars: fine. A full-screen
  blurred layer over a scrolling page on a low-end Android web view: janky. Never animate the blur radius of a large
  area; fade the glass layer's opacity instead.
- iOS: system materials (`.ultraThinMaterial` … `.thickMaterial`, or the current OS's glass APIs; check the HIG for
  the target version). Android: blur is API 31+ (`RenderEffect`); below it use a solid tint.

## 4. Figure and ground: dim what's behind the focus
When a dialog or sheet opens, the page behind still has full-strength contrast (black text on white is about 17-21:1)
and keeps pulling the eye. Push it back until it is clearly ground. Measured with the WCAG formula: black text on white seen
through a black scrim of alpha **.3 → 10:1, .5 → 5.3:1, .6 → 3.7:1, .7 → 2.5:1**. So 2.5:1 is a .7
black scrim if you use dim alone: heavy, and it kills the context.
- **Use dim and blur together.** A blur of 4-8 px makes text behind unreadable at any contrast, so the scrim can
  stay light. Modal dialog (a decision the person must make): a .28 black scrim + `backdrop-filter: blur(6px)`,
  or .55+ with no blur. Sheet that keeps context (a picker, a menu-sized sheet): scrim alone, .28.
- **The test:** behind an open modal, the strongest text either falls under about 3:1 or is blurred to unreadable.
- Night: the page is already dark; a .5 scrim brings white text behind to about 5:1, so add the blur.
- The scrim fades in with the surface (same duration, see the ui-motion skill) and a tap on it closes a sheet, never a
  destructive dialog.

## 5. Night: lighter means higher
Shadows barely show on dark grounds. At night height is shown by **surface lightness**: each level up is a lighter
surface (ground #121212 < card #1d1d1d < raised #2b2b2b; a menu over a card is lighter than the
card). Material 3 calls this tonal elevation. Keep a shadow under floating surfaces anyway (it separates edges), but
it is not what tells the height. Never a light glow "shadow" at night: light comes from above, it does not leak out
from under things.

## 6. Edges
- **Alpha borders:** hairlines are black or white at low alpha (`rgba(0,0,0,.08)`, night `rgba(255,255,255,.1)`), never solid grey hex. A solid
  #e5e5e5 line looks like a crack on a tinted or photo ground; an alpha line takes the colour of what's under it.
- **Masked edges:** a row that scrolls sideways fades out at its edge (`mask-image` linear gradient, 24 px)
  instead of being cut, so it reads as continuing (closure). Not on text a person must read to the end.
- **Multiply:** a product photo on a white background placed on a tinted surface:
  `mix-blend-mode: multiply` makes its white vanish. Never on UI screenshots (darkens them), never on logos.
- **Icon shadows** are tinted with the accent, short and soft: they lift app icons off the
  ground, not every glyph.

## 7. Depth in motion and 3D
Parallax and tilt (the harness hero turning 3D past a scroll point, the payment card) follow the same light: keep
`perspective` 1000-1600 px, rotation at most about 8-10 degrees, and move the shadow with the tilt (it shifts away
from the raised edge). A glare (soft radial white under the pointer) is light, so it sits on the top surface only.
Timings are in the ui-motion skill.

## 8. Anti-patterns
- Shadows pointing up or sideways; two light directions; a glow under things at night.
- A shadow on every card; every button lit; one heavy single-layer shadow (`0 10px 30px #0006`).
- Glass over a plain white ground, glass on cards, glass on glass, glass with no fallback.
- A dialog over a page that still shouts (no scrim, or a .1 scrim with no blur).
- Solid grey borders on tinted grounds; carousels chopped at the edge; multiply on a screenshot.

## 9. Verify before you say done
1. Run `node ../design-rules/run.mjs index.html --only depth` (or paste `depth_check.js` into DevTools with every
   surface you care about open; open the dialog first). It
   lists: shadows that point up or sideways; resting cards with shadows; glass that is too clear for its text or has
   no fallback-safe tint; open dialogs whose page behind keeps more than 3:1 contrast with no blur; solid grey
   borders; and at night, raised surfaces that are not lighter than what they sit on.
2. Screenshot the floating surfaces over the busiest content you have (a photo, a dense list), light and night.
3. Squint: with the dialog open, does the eye land on the dialog first?
4. Phones: scroll under every glass bar and watch for jank on a mid-range Android.

## Sources
Material Design 3 (elevation, tonal elevation, scrims); Apple HIG (Materials); Josh W. Comeau, "Designing Beautiful
Shadows in CSS" (layered shadows, one light source, hue-matched shadows); WCAG 2.2 contrast formula (scrim values
computed with it); CSS Filter Effects 2 (`backdrop-filter`), CSS Color 5 (relative colour, `color-mix`), CSS
Masking (`mask-image`), Compositing and Blending (`mix-blend-mode`). Checker tested on a page with 8 planted
faults (light direction, card shadow, solid border, thin glass, glass text, weak scrim, dark night menu; all caught, controls passed).
