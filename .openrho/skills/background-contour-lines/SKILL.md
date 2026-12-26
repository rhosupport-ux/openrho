---
name: background-contour-lines
description: >-
  Apply contour lines to a website background when asked for topographic lines, contour map, elevation lines, terrain contours.
license: MIT
triggers: ["contour lines", "topographic", "topographic map", "map lines", "elevation lines", "terrain lines"]
od:
  category: look
  subjects: ["hiking", "trail", "survey", "climbing", "outdoor gear", "map"]
  craft:
    requires: ["style-quiet", "typography"]
---

# Contour lines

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

- **What people see:** Topographic lines slowly reshape, like a landscape breathing.
- **On a phone:** A finger raises a hill under it: the lines bunch up around the finger. Tilt shifts the map.
- **Where the copy goes:** Fill the hero; copy on the wider, calmer spacing.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
