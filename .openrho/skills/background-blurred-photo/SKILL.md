---
name: background-blurred-photo
description: >-
  Apply blurred photo to a website background when asked for blurred photograph, out-of-focus photo, defocused photo, bokeh backdrop.
license: MIT
triggers: ["blurred photo", "blurry photo", "out of focus", "bokeh", "soft photo", "defocused", "candle light"]
od:
  category: look
  subjects: ["travel", "earth", "planet", "environment", "candle", "candles"]
  craft:
    requires: ["style-quiet", "typography"]
---

# Blurred photo

A ready, living hero background. Copy the file; never retype it.

```sh
cp "<this folder>/background.js" "<this folder>/art.webp" .
```

```html
<section class="hero" data-background>
  <!-- the copy, as normal HTML -->
</section>
<script src="background.js"></script>
```

- **What people see:** A defocused photo drifts and breathes in and out of focus, with a warm light leak moving across it.
- **On a phone:** Tilt and drag move the photo in parallax.
- **Where the copy goes:** Fill the hero; put a dark scrim behind the copy so it reads.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- The user's own photo is better than ours: save it as `art.webp`. If ours stays: credit the photo: *The Blue Marble*, NASA / Apollo 17 crew, public domain.
- Single-file page: inline `background.js` with a command, never by hand.
