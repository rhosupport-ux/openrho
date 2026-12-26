---
name: depth-light
description: How to show depth on any surface (web, iOS, Android, desktop) with light instead of decoration - one light from above, shadows that grow with height, lit buttons (the four-shadow recipe), frosted glass that blurs instead of blocking, scrims that push the page back (figure and ground), lighter surfaces instead of shadows at night, alpha borders, masked edges, multiply for white product shots, and the layer order. Load before you add a box-shadow, a blur, a dialog or sheet backdrop, a glass bar, a border, a "premium" button, a dark-mode surface, or when something looks "flat", "cheap", "muddy", "floating" or "stuck on". Includes a browser checker for light direction, scrims, glass legibility and solid borders.
triggers: ["shadow", "shadows", "glassy", "frosted", "depth", "3d buttons", "looks flat"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: craft
---

# Depth and light

- **One light, from above.** Shadows fall straight down: x = 0, y positive. Higher things cast bigger, softer, fainter shadows.
- **Four heights are enough:** ground and resting cards have no shadow (a card is a slightly different surface); a main button is raised; menus and toasts float; dialogs sit on top with the page dimmed.
- **Stack shadows:** `0 1px 2px rgb(0 0 0/.06), 0 4px 8px rgb(0 0 0/.06), 0 12px 24px rgb(0 0 0/.08)`. On a coloured ground, tint them with its hue.
- **The one main button:** `inset 0 1px 0 rgb(255 255 255/.28), inset 0 -1px 0 rgb(0 0 0/.18), 0 1px 2px rgb(0 0 0/.22)`, plus a soft glow in its own colour. Pressed: only `inset 0 1px 2px rgb(0 0 0/.25)`.
- **Glass** only over content that moves behind it: `background: rgb(255 255 255/.78); backdrop-filter: blur(20px) saturate(1.8)` and a hairline. Text on it still needs 4.5:1 over the busiest thing behind. Give a solid fallback. Never glass on glass.
- **Behind a dialog:** a `.28` black layer plus `blur(6px)`, or `.55` with no blur.
- **Dark theme:** higher means lighter (`#121212`, `#1d1d1d`, `#2b2b2b`), not more shadow.
- **Edges:** see-through hairlines, not solid grey.

`FULL.md` has night values, masks, product photos and 3D.
