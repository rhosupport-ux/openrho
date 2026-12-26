---
name: background-dithered-image
description: >-
  Apply dithered image to a website background when asked for dither, ordered dithering, two-tone bitmap, checked pixel shadows.
license: MIT
triggers: ["dither", "dithered", "dithering", "two tone bitmap", "one bit", "old computer picture", "moon", "starry"]
od:
  category: look
  subjects: ["ai", "startup", "robot", "machine learning", "stargazing", "telescope", "astronomy", "night sky"]
  craft:
    requires: ["style-rich", "typography"]
---

# Dithered image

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

- **What people see:** A moon rendered in two inks with an ordered Bayer dither spins slowly while its terminator sweeps, under twinkling dithered stars.
- **On a phone:** Dragging a finger spins the moon. Tilt and the cursor move the light.
- **Where the copy goes:** Moon on the right on desktop, upper half on a phone; copy beside or below it.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
