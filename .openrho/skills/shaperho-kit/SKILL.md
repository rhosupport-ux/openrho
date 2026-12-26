---
name: shaperho-kit
description: Many parts that belong together - cut a big thing for the bed, put a kit together, write the steps.
triggers: ["too big for my printer", "too big for the bed", "model kit", "puzzle"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: job
  subjects: ["kit", "assemble", "assembly", "go together", "put together", "split", "cut it", "too big for", "glue", "pegs", "pins", "instructions", "steps", "lego"]
  craft:
    requires: [shaperho-print-ready]
---

# Many parts, one thing

## Cut something big

1. `shaperho.fit_bed` cuts what does not fit their bed, with keys that line the halves up. Look where the cuts are
   (`shaperho.render`). One through a face or across an arm that carries load is wrong: choose the place yourself with
   `shaperho.part_cut` (`axis`, `position`), best at a belt, a collar or a wall corner.
2. A puzzle on purpose: `shaperho.part_puzzle` with 4, 8, 12, 18 or 27 pieces.
3. `shaperho.plates` lays the pieces out, by colour, over one or more printers. Then `shaperho.export` `plates`.

## Put a kit together on the screen

A downloaded kit opens with all its parts, colours and paint: `shaperho.part_add` with the 3MF file. Then:

1. **Find what it should look like.** The maker's own pictures are the truth: `shaperho.makerworld` reads them from a link,
   with the licence. Without a picture, say that you are guessing.
2. **Do not trust how the parts lie.** They are laid out for printing, and a saved assembly is often pulled apart on purpose.
3. **Measure, then place.** Take sizes and positions from `shaperho.project_get`. A peg and its hole share one middle line. Put
   the biggest part down first and place the others on it (`shaperho.part_transform`, `place` with `on`).
4. **Left and right.** Check each against the picture. Do not just mirror one: kits are often not the same on both sides.
5. **Look from the side.** From the front a part that floats 10 mm off looks right. A line between two colours is fine only
   when they touch.
6. Do this on a copy (`shaperho.project_new` with `from_project`). The pieces to print stay lying as their maker meant.

## Write the steps

`shaperho.assembly_steps` gives the order, from the bottom up and the inside out. Make it something a tired person can follow:

- One step, one picture, one or two parts. Name the part and its colour: "the red wheel", not "p14".
- Before step 1: how many pieces, what else is needed (glue, a 3 mm screw), how long it takes.
- Say which way round, and what tells them it is in: "it clicks", "the slot points to the back".
- Fit everything dry before any glue.

## Is it right?

Count: every printed piece is used in a step, and nothing is used that is not printed. Nothing floats, nothing sits inside
another part. If a place is a guess, mark it as one.
