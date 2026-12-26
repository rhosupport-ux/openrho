---
name: background-blueprint-grid
description: >-
  Apply blueprint grid to a website background when asked for blueprint, drafting grid, CAD lines, graph paper engineering.
license: MIT
triggers: ["blueprint", "drafting paper", "drafting grid", "graph paper", "cad lines", "technical drawing"]
od:
  category: look
  subjects: ["architect", "engineer", "turbine", "plumber", "electrician", "contractor", "construction", "machine shop", "builder"]
  craft:
    requires: ["style-raw", "typography"]
---

# Blueprint grid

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

- **What people see:** On a drafting-blue grid, a pen draws an object part by part with dimension lines, then fades and draws the next. The grid drifts slowly.
- **On a phone:** A finger or cursor shows a crosshair with live coordinates. Tilt shifts the drawing against the grid.
- **Where the copy goes:** Drawing on the right on desktop, upper half on a phone; copy in the clear area.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
