---
name: background-lens-distortion
description: >-
  Apply lens distortion to a website background when asked for lens distortion, fisheye, bulging glass, warped optics.
license: MIT
triggers: ["fisheye", "fish eye", "lens distortion", "bulging glass", "warped", "magnifying glass"]
od:
  category: look
  subjects: ["photographer", "camera", "optician", "eyeglasses"]
  craft:
    requires: ["style-rich", "typography"]
---

# Lens distortion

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

- **What people see:** A glass lens drifts over rings and a grid, bulging what is under it with colour fringes at its edge.
- **On a phone:** The lens follows the finger or cursor. Tilt nudges it.
- **Where the copy goes:** Lens on the right on desktop, centre on a phone; copy beside it.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
