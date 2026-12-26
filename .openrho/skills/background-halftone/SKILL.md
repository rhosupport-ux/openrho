---
name: background-halftone
description: >-
  Apply halftone to a website background when asked for halftone, Ben Day dots, offset-print photo, screenprint dots.
license: MIT
triggers: ["halftone", "polka dots", "polka dotted", "newspaper dots", "ben day dots", "comic dots", "screenprint", "dotted pictures", "old print"]
od:
  category: look
  subjects: ["comic", "band", "drummer", "vintage", "records", "taco", "taco truck", "burger", "pop art", "punk", "poster", "socks", "sock"]
  craft:
    requires: ["style-raw", "typography"]
---

# Halftone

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

- **What people see:** Two ink screens at different angles over cream paper, with dot size flowing like ink being pushed around.
- **On a phone:** A finger swells the dots under it, and each tap sends a ring of bigger dots outward. Tilt misregisters the two inks slightly.
- **Where the copy goes:** Dots densest on one side; copy on the light side.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
