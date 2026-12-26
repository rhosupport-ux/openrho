---
name: typography
description: How to set type on any surface (web, iOS, Android, desktop, CLI) so text reads as designed, not defaulted. Tracking that changes with size (tight big type, open small caps), line height and line length, the size scale and hierarchy, numerals (tabular vs proportional), wrapping, icon weight and size matched to the text beside it, dark-mode weight, font loading and licences, zoom and Dynamic Type. Load before you pick a font size, weight, letter-spacing or line-height, put an icon next to a label, set a big number or a hero line, choose a typeface, or when text looks "loose", "cheap", "thin", "cramped" or "off". Includes a browser checker that measures tracking, line length and icon-to-text weight on a live page.
triggers: ["font", "fonts", "headline", "typeface", "lettering", "line height", "hard to read", "easier to read", "text size", "bigger text", "small text"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: craft
---

# Type

- **Headings get a face with character** that fits the subject (a loud poster face for hot sauce, a warm serif for a bakery), from Google Fonts, with a fallback. Never Times or the plain default. The rest in a quiet face.
- **Big is tight, small is loose:** from 40 px `letter-spacing: -0.02em; line-height: 1.05`; body 16-18 px at `1.5`; small capitals `+0.06em`.
- **Few sizes, far apart.** Hero: `clamp(2.25rem, 1.4rem + 4vw, 5rem)`, always with a rem part.
- **Lines** up to 65 characters. `text-wrap: balance` on headings, `pretty` on text.
- **Numbers** that change or line up: `font-variant-numeric: tabular-nums`.
- **Icons** from one family, as thick as the letters.
- **Readable:** contrast 4.5:1, large text 3:1; inputs 16 px or more.

`FULL.md` has dark mode, platforms and measured numbers.
