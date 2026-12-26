---
name: background-cloud-sky
description: >-
  Apply cloud sky to a website background when asked for cloudscape, blue sky and soft clouds, cloudy sky, cumulus.
license: MIT
triggers: ["blue sky", "sky and clouds", "soft clouds", "cloudscape", "in the clouds", "fluffy clouds"]
od:
  category: look
  subjects: ["balloon", "airline", "flying", "pilot", "skydiving", "dentist", "clinic", "daycare", "breathe", "midwife", "doula", "yoga", "calm", "meditation"]
  craft:
    requires: ["style-quiet", "typography"]
---

# Cloud sky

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

- **What people see:** Two layers of cumulus drift at different speeds across an open sky with a warm sun.
- **On a phone:** Tilt and drag move the layers in parallax.
- **Where the copy goes:** Fill the hero; copy over open blue.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
