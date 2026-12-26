---
name: background-speckled-graphite
description: >-
  Apply speckled graphite to a website background when asked for speckled graphite, charcoal specks, black mineral, carbon flecks.
license: MIT
triggers: ["graphite", "charcoal", "black stone", "speckled", "carbon flecks"]
od:
  category: look
  subjects: ["meteorite", "space", "scary story", "scary stories", "haunted", "horror", "ghost", "spooky", "creepy story", "stone", "coal", "welding", "blacksmith"]
  craft:
    requires: ["style-rich", "typography"]
---

# Speckled graphite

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

- **What people see:** Near-black mineral with silver flecks that glint as a slow light sweeps across, plus a faint metallic sheen.
- **On a phone:** A finger or tilt moves the light, so the flecks sparkle in a wave under it.
- **Where the copy goes:** Fill the hero; light type sits well on it.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
