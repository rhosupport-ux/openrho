---
name: background-ascii-pixels
description: >-
  Apply ascii and pixels to a website background when asked for ASCII art, text mode, terminal pixels, character mosaic.
license: MIT
triggers: ["ascii", "ascii art", "terminal style", "terminal look", "text mode", "character mosaic", "green on black", "hacker look"]
od:
  category: look
  subjects: ["hacker", "command line", "developer tool", "city at night"]
  craft:
    requires: ["style-raw", "typography"]
---

# ASCII and pixels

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

- **What people see:** A text-mode skyline with windows that flicker on and off, under falling streams of glyphs.
- **On a phone:** A finger or cursor is a flashlight: glyphs near it brighten.
- **Where the copy goes:** Skyline along the bottom; copy in the dark sky above.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
