---
name: background-stippled-gradient
description: >-
  Apply stippled gradient to a website background when asked for stipple, ink flecks, pointillist gradient, spray-dot fade.
license: MIT
triggers: ["stipple", "stippled", "ink dots", "ink flecks", "pointillist", "spray dots"]
od:
  category: look
  subjects: ["tattoo", "ink", "engraving"]
  craft:
    requires: ["style-quiet", "typography"]
---

# Stippled gradient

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

- **What people see:** Ink dots appear and fade as a stippled density field drifts, like ink spreading on paper.
- **On a phone:** A finger darkens the stipple under it. Tilt leans the gradient.
- **Where the copy goes:** Densest in one corner; copy on the open side.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
