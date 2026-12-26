---
name: background-iridescent-shapes
description: >-
  Apply iridescent shapes to a website background when asked for iridescent, pearlescent, liquid chrome, oil slick, holographic shape.
license: MIT
triggers: ["iridescent", "holographic", "pearlescent", "liquid chrome", "oil slick", "shiny", "chrome paint"]
od:
  category: look
  subjects: ["candy paint", "lowrider", "gems", "nail tech", "nails", "jewelry", "jewellery", "sticker", "glitter", "makeup"]
  craft:
    requires: ["style-rich", "typography"]
---

# Iridescent shapes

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

- **What people see:** A pearlescent glass shape morphs slowly, its thin-film colours shifting with the angle of view and a sharp highlight sliding over it.
- **On a phone:** Dragging leans the shape toward the finger and shifts the colours. Tilting the phone changes the viewing angle, so the colours slide.
- **Where the copy goes:** Shape on the right on desktop, upper half on a phone; copy beside or below it, never on top of it.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
