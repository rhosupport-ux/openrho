---
name: shaperho-match-picture
description: Making a 3D model match the photo or drawing the person gave, by looking and measuring instead of guessing.
triggers: []
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: job
  subjects: ["picture", "photo", "drawing", "sketch", "image", "reference", "compare", "match", "same as", "not right", "looks wrong", "looks off"]
  craft:
    requires: [shaperho-print-ready]
---

# The picture is the order

When somebody sends a picture, the thing in it is what they want. Not something like it, and not your better idea.

1. **Before you build, say what you see** in one line: "A blue teapot shaped like a snail, spout on the left, lid with a small ball."
   If it has to fit something, ask for the one size that matters: a photo has no sizes.
2. **Keep it with the project:** `shaperho.design_note` with the picture's link as `reference`, what they liked and what should change.
3. **Look from the same side as the picture** (`shaperho.render`: front, left, iso ...) and put the two next to each other.
4. **Write down every difference with a number:** "the ear stands 4 degrees too far out", "the roof stops 12 mm short", "the spout
   is a third too thin". "Looks a bit off" cannot be fixed.
5. **Fix the biggest one first**, look again from the same side, and compare with your last picture as well. If nothing changed,
   the change did not arrive: find out why before you send it again.
6. **Then the sides the picture does not show.** The back is a guess: say so, or ask for a second photo.

| Difference | Tool |
|---|---|
| Too big, too small, too wide | `shaperho.part_transform` `resize` |
| Too fat, too thin, bent, twisted | `shaperho.part_reshape` |
| One place too high or too deep | `shaperho.area_edit` |
| Wrong colour | `shaperho.part_filament`, `part_bands`, `part_paint` |
| A sign or letters | Copy them exactly: `shaperho.part_stamp` with `text` or `svg`. Never draw your own version |
| Something is missing | `shaperho.part_add` and `shaperho.part_combine` |

## Rules that save a second round

- Change only what they named. What they did not mention, they liked.
- Never leave out a detail to make it easier to print without asking: it is often the reason they wanted it.
- A gap you can see is a gap. Measure it (`shaperho.project_get` has every position) before you call it a shadow or a seam.
- After two rounds on the same difference, stop and ask, with both pictures.

## What to say

Both pictures, one line for each difference you fixed, and one for each that is left.
