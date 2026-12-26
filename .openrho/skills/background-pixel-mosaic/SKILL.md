---
name: background-pixel-mosaic
description: >-
  Apply pixel mosaic to a website background when asked for pixel mosaic, chunky tiles, blocky thumbnail, low-res color blocks.
license: MIT
triggers: ["8 bit", "pixel mosaic", "pixelated", "pixel art", "chunky pixels", "blocky"]
od:
  category: look
  subjects: ["retro game", "arcade", "video game", "gamer"]
  craft:
    requires: ["style-raw", "typography"]
---

# Pixel mosaic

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

- **What people see:** Chunky tiles of a six-colour palette flow like a plasma, with grout lines between tiles.
- **On a phone:** A finger paints a bright patch that follows it, and taps send rings of colour outward. Tilt shifts the grid.
- **Where the copy goes:** Fill the hero; put the copy on a solid card.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
