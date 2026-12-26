---
name: background-square-dot-grid
description: >-
  Apply square-dot grid to a website background when asked for square dots, LED matrix, square point grid, pixel perforations.
license: MIT
triggers: ["square dots", "led matrix", "led sign", "led lights", "led board", "dot matrix", "dot grid", "little lights"]
od:
  category: look
  subjects: ["scoreboard", "sign company", "light board", "electronics"]
  craft:
    requires: ["style-raw", "typography"]
---

# Square-dot grid

A ready, living hero background. Copy the file; never retype it.

```sh
cp "<this folder>/background.js" .
```

```html
<section class="hero" data-background>
  <!-- the copy, as normal HTML -->
</section>
<script src="background.js"></script>
```

- **What people see:** An LED matrix of square dots carries a slow light wave across the hero.
- **On a phone:** A finger lights the dots under it, and each tap sends a ring across the matrix.
- **Where the copy goes:** Fill the hero; copy on the calmer side.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
