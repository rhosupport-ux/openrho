---
name: background-thermal-gradient
description: >-
  Apply thermal gradient to a website background when asked for thermal, heatmap, infrared, false color, heat signature.
license: MIT
triggers: ["thermal", "heatmap", "heat map", "heat camera", "infrared", "heat signature"]
od:
  category: look
  subjects: ["hot sauce", "spicy", "chili", "pepper", "sauna", "heating"]
  craft:
    requires: ["style-rich", "typography"]
---

# Thermal gradient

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

- **What people see:** Two heat sources wander through false-colour bands, white core to yellow, orange, magenta and violet, with soft banding and a little sensor grain.
- **On a phone:** A finger is warm: it leaves a hot spot that follows it, and each tap blooms heat that fades. Tilt nudges the sources.
- **Where the copy goes:** Fill the hero. Put the copy over the cool violet side or a scrim.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
