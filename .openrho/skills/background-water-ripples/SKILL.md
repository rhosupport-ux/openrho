---
name: background-water-ripples
description: >-
  Apply water ripples to a website background when asked for water ripples, pool caustics, refracted water, sunlight in a pool.
license: MIT
triggers: ["water ripples", "ripples", "pool water", "caustics", "underwater", "clean pool", "bottom of a pool"]
od:
  category: look
  subjects: ["boat", "boats", "swimming pool", "pool cleaning", "swimming", "sailing", "surf", "fishing", "aquarium", "marina", "scuba", "diving", "kayak", "lake"]
  craft:
    requires: ["style-quiet", "typography"]
---

# Water ripples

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

- **What people see:** Sunlit pool caustics: a bright net of light lines that keeps reforming over turquoise water.
- **On a phone:** Every tap drops a ring of ripples that bends the caustics as it spreads. A dragged finger leaves a wake. Tilt shifts the depth.
- **Where the copy goes:** Fill the hero. The calm lower-left area takes the copy, over a soft scrim.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
