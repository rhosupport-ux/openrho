---
name: shaperho-strong
description: Whether a printed part will hold, and how to make it hold more - shape, layers, thickness, plastic.
triggers: []
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: job
  subjects: ["strong", "stronger", "strength", "will it hold", "hold a", "hold the", "hold more", "hold up", "holds a", "to hold", "break", "breaks", "broke", "snapped", "snap", "weight", "kg", "kilo", "pounds", "lbs", "load", "heavy", "stiff", "sturdy", "crack", "cracked", "tip over"]
  craft:
    requires: [shaperho-print-ready]
---

# Will it hold?

ShapeRho checks walls, not loads. You can work out the usual case and improve the part. Nobody can promise a weight without
a test: say so every time.

## The two things that decide it

1. **Which way the layers run.** Printed PLA holds about 45 MPa along its layers and only about 20 across them. If the load
   pulls the layers apart, the part has less than half its strength. Turn it so that the layers run along the load.
2. **Thickness where it bends.** Twice as thick is four times as strong. Twice as wide is only twice.

## An arm that sticks out (bracket, hook, shelf)

Stress in MPa = 6 x force x length / (width x thickness x thickness). Force in newtons is kilograms x 10. Sizes in mm.

> 5 kg at the end of a 150 mm arm, 30 mm wide, 8 mm thick: 6 x 50 x 150 / (30 x 8 x 8) = 23 MPa.
> Along the layers: 45 / 23 = 2. Across them: 20 / 23, it breaks.

- Under 2: change it. 2 to 4: short loads. Over 4: something that hangs there for years, because plastic slowly gives way.
- A diagonal brace takes away most of the bending, so the sum above is then too strict. Still say what you worked out.
- Count what really happens: a coat is pulled, a child leans on a shelf. Twice the weight is a fair guess.

## Make it hold more, best first

1. Turn it (`shaperho.part_transform`), so the load runs along the layers.
2. A brace, or a thicker root: add a `prism` in the recipe.
3. Thicker where it breaks, not everywhere: `shaperho.area_edit` `thicken`.
4. `shaperho.part_infill` `strong`, or 5 `walls`. Walls help more than filling.
5. PETG where it is warm or loaded for long. PLA is stiffer, but creeps and softens in a hot car.
6. Metal where plastic is wrong: a screw or a rod through a hole in it.

Did it already break? Ask for a photo. A clean flat break is between layers: turn the part. A white, bent break is too thin.

## Tipping over

Push sideways at the top: it tips when push x height is more than weight x distance from the middle to the edge of the foot.
A wider foot helps more than a heavier one.

## What to say

"By my sum it carries about N kg with a margin of 4. Not tested. Hang half of that on it for a day first." Never for anything
that holds a person, hangs over a bed, or keeps a child safe: say that this needs a tested part.
