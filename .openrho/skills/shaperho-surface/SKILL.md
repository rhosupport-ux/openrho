---
name: shaperho-surface
description: A real 3D surface on a printed part - stone, bricks, wood, scales, grip - instead of smooth plastic.
triggers: ["stone texture", "brick texture", "wood texture", "knurled"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: job
  subjects: ["texture", "textured", "surface", "stone", "stones", "bricks", "brick", "wood", "bark", "fish scales", "knurl", "grip", "ribs", "waves", "pattern", "rough", "slippery", "layer lines", "looks plain"]
  craft:
    requires: [shaperho-print-ready]
---

# A surface, not a paint job

`shaperho.part_texture` moves the plastic itself, so it shows in one colour and can be felt.

1. **See what there is.** `shaperho.presets` lists the surfaces with their usual size and depth. Pick from that list only. If the one
   they want is not there, say which comes closest.
2. **`shaperho.print_check` on the plain part first.** The surface goes into the wall: a 2 mm wall with 1.2 mm of texture is too
   thin. Make it thicker before you start.
3. **Surface first, then holes, joints and letters**, so that those stay sharp. Raised letters sit well on a surface
   (`shaperho.part_stamp`, `emboss`, 1.5 mm); cut-in ones are refused on it.
4. `shaperho.part_texture` `{"project": id, "part": "p1", "pattern": "knurl", "depth_mm": 0.8, "size_mm": 5}`

| For | Depth | Size |
|---|---|---|
| Grip on a handle or knob | 0.6 to 1 mm | 3 to 6 mm |
| Bricks or stone seen from arm's length | 1 to 1.5 mm | what the list says, 40 mm at most |
| A small model house or tower | 0.4 to 0.8 mm | small enough that a door is taller than three bricks |

5. **Look from the front and iso.** Nothing smeared on slopes, no seam in the middle of the front, the shape still reads.
6. **`shaperho.print_check` again.** "Wall 0.0 mm near the top" is the sharp edge where the surface meets the rim: leave it.
   `shaperho.print_fix` `printable` would melt the surface away. A thin wall anywhere else is real.
7. **`shaperho.estimate`, and tell them.** Stone or bricks take half as long again, up to twice as long.

## Where not

- On a side that slides, screws, seals or sits on the bed.
- On a face or on fine detail: it eats everything under a millimetre.
- To hide layer lines on a flat top: turn the part, or use a matte filament.

Try it on a small copy first (`shaperho.project_new` with `from_project`) when the real part takes more than three hours.
