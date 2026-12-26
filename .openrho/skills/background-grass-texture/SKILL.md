---
name: background-grass-texture
description: >-
  Apply grass texture to a website background when asked for grass, blades, turf, lawn, meadow texture.
license: MIT
triggers: ["grass", "lawn", "turf", "meadow"]
od:
  category: look
  subjects: ["soccer", "football team", "golf", "garden", "gardener", "plants", "plant", "landscaping", "park", "farm", "dog", "dogs", "puppy", "rescue", "horse", "ranch", "beekeeping", "honey"]
  craft:
    requires: ["style-quiet", "typography"]
---

# Grass texture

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

- **What people see:** A meadow of blades sways in gusts that travel across the field, with seed fluff drifting on the wind.
- **On a phone:** A finger or cursor lifts the blades near it against the wind, and the wind pushes them back. Tilt changes the wind.
- **Where the copy goes:** Grass fills the lower two thirds, sky above. Copy in the sky on a phone.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
