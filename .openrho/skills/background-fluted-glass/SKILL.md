---
name: background-fluted-glass
description: >-
  Apply fluted glass to a website background when asked for fluted glass, ribbed glass, reeded glass, vertical translucent ridges.
license: MIT
triggers: ["fluted glass", "ribbed glass", "reeded glass", "lines on the glass", "frosted lines", "shower glass"]
od:
  category: look
  subjects: ["ice", "glassware", "perfume", "vodka", "gin"]
  craft:
    requires: ["style-rich", "typography"]
---

# Fluted glass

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

- **What people see:** Warm suns drift behind closely spaced vertical flutes; each flute bends its own slice of the light, so shapes break and slide across the ribs.
- **On a phone:** A finger or cursor carries a third, brighter light behind the glass. Tilt shifts the refraction.
- **Where the copy goes:** The glass fills the hero. Keep the copy on the darker side of the ribs or on a quiet scrim.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
