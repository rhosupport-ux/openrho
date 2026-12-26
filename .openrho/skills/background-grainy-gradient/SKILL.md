---
name: background-grainy-gradient
description: >-
  Apply grainy gradient to a website background when asked for grainy gradient, film grain gradient, noisy color blend.
license: MIT
triggers: ["grainy gradient", "grainy", "film grain", "noisy gradient", "gradient background"]
od:
  category: look
  subjects: ["laser", "concert", "club", "dj", "music producer", "festival", "neon"]
  craft:
    requires: ["style-rich", "typography"]
---

# Grainy gradient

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

- **What people see:** A slow, flowing colour blend with fine film grain that changes every frame.
- **On a phone:** A finger pulls the colour toward it. Tilt shifts the field.
- **Where the copy goes:** Fill the hero; copy on the darker side.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
