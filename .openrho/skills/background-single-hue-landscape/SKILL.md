---
name: background-single-hue-landscape
description: >-
  Apply single-hue landscape to a website background when asked for one-color mountains, monochrome landscape, single-hue hills, duotone terrain.
license: MIT
triggers: ["one colour", "one color", "single colour", "monochrome landscape", "misty hills", "duotone mountains"]
od:
  category: look
  subjects: ["mountain", "cabin", "ski", "snowboard", "lodge", "camping", "national park"]
  craft:
    requires: ["style-quiet", "typography"]
---

# Single-hue landscape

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

- **What people see:** Six layers of ridges in one blue drift past at different speeds, mist bands breathe between them, and a moon sits above.
- **On a phone:** Tilt and drag move the layers in parallax: near ridges move more than far ones.
- **Where the copy goes:** Sky in the top half for the copy, ridges below. On desktop the copy sits left.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
