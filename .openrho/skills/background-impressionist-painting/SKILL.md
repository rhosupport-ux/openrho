---
name: background-impressionist-painting
description: >-
  Apply impressionist painting to a website background when asked for Impressionist painting, Monet, brushwork, painterly background.
license: MIT
triggers: ["impressionist", "monet", "brush strokes", "painterly", "oil painting", "looks like a painting"]
od:
  category: look
  subjects: ["flower shop", "florist", "gallery", "vineyard", "winery"]
  craft:
    requires: ["style-quiet", "typography"]
---

# Impressionist painting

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

- **What people see:** A public-domain painting drifts slowly while short brush strokes of light shimmer on its water and a mist breathes.
- **On a phone:** Tilt and drag move the painting in parallax.
- **Where the copy goes:** Fill the hero; scrim behind the copy; keep the credit near the artwork.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- The user's own photo is better than ours: save it as `art.webp`. If ours stays: credit the painting near the artwork: Claude Monet, *Impression, Sunrise* (1872), public domain, via Wikimedia Commons.
- Single-file page: inline `background.js` with a command, never by hand.
