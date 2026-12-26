---
name: shaperho-figure
description: A figure, animal, character, planter or ornament from words or a picture, ready for a 3D printer.
triggers: ["figurine", "miniature", "statue", "planter", "flower pot", "vase", "garden gnome", "chess piece", "christmas ornament"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: job
  subjects: ["dragon", "figure", "character", "animal", "cat", "dog", "fox", "bear", "dinosaur", "unicorn", "knight", "robot", "monster", "bust", "toy", "ornament", "sculpture", "pot", "vase", "from this picture", "from this photo", "from my drawing"]
  craft:
    requires: [shaperho-print-ready]
---

# A figure worth printing

If it has to hold or fit something exactly, build it from sizes instead: skill `shaperho-measured-part`.

1. **Start from a picture if there is one.** Pass it to `shaperho.make`. Best is one whole subject on a plain background, from the
   front and a little to the side, nothing cut off.
2. **No picture? Write what a sculptor needs** in `prompt`, under 400 characters: what it is, its pose, two or three features
   that make it that thing, how it stands. End with `Chunky smooth shapes, no thin parts. Flat stable base.`
   - Weak: "a dragon". Good: "Baby dragon sitting on a round rock, wings folded against its back, short thick horns, tail
     curled around its feet, friendly face. Chunky smooth shapes, no thin parts. Flat stable base."
   - Say "folded", "against the body": swords held out and thin legs break.
   - If something goes inside, say so: "wide round open cavity in its back, deep and empty, thick walls".
   - No letters in the prompt: they come out as scribble. Put them on after with `shaperho.part_stamp`.
3. **`style`** from the tool's list; none for a picture. **`height_mm`**: 80 suits a shelf; smaller loses fine detail.
4. **Say the price that stands in the tool, then make it once.** It takes one to five minutes. While it says "working", ask again
   with the **same** `operation_id`. A new id is a new charge.
5. `shaperho.project_new` with their printer, then `shaperho.part_add` with `source: {model_url: <the glb link>}`.
6. **Look before you praise it:** front, left, back and iso (`shaperho.render`).

| You see | Do |
|---|---|
| A bump, spike or dent in one place | `shaperho.area_edit`: smooth, flatten, lower |
| It leans | `shaperho.part_transform` `lay_flat`, or cut the bottom level with `shaperho.part_cut` |
| The wrong thing, a wrong pose, something missing | Make it again with better words. Say first that it costs again |

Never make it again for something a tool can fix.

## Is it right?

1. Would a stranger name it without reading the words? Is everything that was asked for there?
2. Two eyes, level, nothing melted. The back is made up when only the front was shown: look for lumps and holes.
3. Is the base flat and wide enough? Is an opening really open and deep, seen from the top?

Tell the person in one line what is not perfect.
