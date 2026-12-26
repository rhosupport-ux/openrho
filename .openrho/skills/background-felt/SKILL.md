---
name: background-felt
description: >-
  Apply felt texture to a website background when asked for felt, wool, fuzzy fibers, pool table cloth.
license: MIT
triggers: ["pool table", "billiards", "snooker", "felt table", "green felt", "felt texture", "felt background"]
od:
  category: look
  subjects: ["pool hall", "billiard", "sports bar", "game room"]
  craft:
    requires: ["style-rich", "typography"]
---

# Felt texture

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

- **What people see:** A pool table plays itself: the break, then the cue lines up behind the cue ball and shoots every few seconds; balls roll, bounce off cushions and the copy, and drop into pockets, and the rack resets.
- **On a phone:** A tap shoots the cue ball toward the finger. A finger resting near a ball nudges it. Tilting the phone tips the table, so the balls roll downhill.
- **Where the copy goes:** The cloth fills the hero, rails on the edges. Put the copy in the lower half on a phone and on the left on desktop, and mark its block with `data-keepout`: every text block in it becomes a cushion, so the balls and the cue never cross the words.
- It fits the hero, rests off-screen and holds still for reduced motion. Leave its code alone; give the hero no other background.
- For the brand's colours, change only those near the end of the file (`grep -n "vec3(\|#[0-9a-f]" background.js | tail`).
- Words stay readable at the brightest moment: a soft scrim behind them, or dark ink on a light look.
- Single-file page: inline `background.js` with a command, never by hand.
