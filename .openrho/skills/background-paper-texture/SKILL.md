---
name: background-paper-texture
description: >-
  Apply paper texture to a website background when asked for paper grain, handmade paper, parchment, off-white stock.
license: MIT
triggers: ["paper texture", "nice paper", "on paper", "parchment", "handmade paper", "stationery"]
od:
  category: look
  subjects: ["invitation", "wedding invitation", "funeral", "bakery", "bake", "homemade", "grandma", "barbershop", "old school", "bookshop", "writer", "letter", "law office", "lawyer", "accountant", "old people", "wool", "knitting", "yarn", "quilt", "tea", "newspaper"]
  craft:
    requires: ["style-quiet", "typography"]
---

# Paper texture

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

- **What people see:** Warm paper with real fibres, under a window light, while the soft shadows of leaves on a branch sway across it.
- **On a phone:** A finger or tilt moves the window light and the shadows.
- **Where the copy goes:** Fill the hero; dark type reads well.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
