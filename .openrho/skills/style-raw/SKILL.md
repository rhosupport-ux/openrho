---
name: style-raw
description: A page direction, printed poster or old terminal - giant type, visible grid, one accent, square corners.
license: MIT, Copyright (c) 2026 Leonxlnx (LICENSE.txt). Shortened and changed by RHOBEAR from brutalist-skill in github.com/Leonxlnx/taste-skill.
triggers: ["brutalist", "brutalism", "raw", "swiss", "giant type", "huge type", "poster style", "zine", "industrial", "loud"]
od:
  category: style
---

# Direction: raw and printed

Looks like a poster or a machine manual. The type is the picture.

- **Pick one and stay in it:** paper (`#f4f4f0` ground, `#111` ink) or terminal (`#0d0d0d` ground, `#eaeaea` text). Never both on one page.
- **One accent colour,** used flat and seldom: a rule, a price, one word.
- **Headline enormous:** a heavy, tight sans (Archivo Black, Anton) in capitals, `clamp(3rem, 12vw, 11rem)`, line-height `.9`, tracking `-0.03em`. Check at 390 px that no word is cut.
- **Small facts in a typewriter face** (Space Mono, IBM Plex Mono), 13 px or more, capitals, tracking `.06em`.
- **Show the grid:** `display: grid; gap: 1px` over a dark ground draws thin lines between cells. Full-width rules between sections.
- **Dense beside empty:** a tight block of facts next to a big bare area. Leave things off-centre.
- **Square corners, no shadows, no gradients, no glass.** Photos in one ink or strong contrast.
- **Motion:** quick and hard, or none.
- Every number and code on the page is real. No decorative serial numbers, no fake readouts.
- If the hero's background disagrees, it keeps its own colours; this rules the type and layout.
