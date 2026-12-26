---
name: shaperho-faster
description: A 3D print that takes fewer hours and less filament, without losing its look or its strength.
triggers: []
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: job
  subjects: ["faster", "quicker", "hours", "too long", "takes long", "how long", "less filament", "less plastic", "waste", "cheaper", "speed"]
  craft:
    requires: [shaperho-print-ready]
---

# Fewer hours, same thing

1. **Ask what it is for, and what must not change.** Never make thinner what carries the load, and never take away what they liked.
2. **Measure.** `shaperho.estimate` for each part. It counts 15 percent filling whatever you set on the part, so give it
   `infill_percent` when you change the filling. Work on the biggest first: on a big plain part the hours follow the grams.
3. **Change one thing, estimate again**, and keep a small list. Stop when it is good enough.

In the order that saved most for us on a big job:

| What costs time | Do |
|---|---|
| Walls thicker than they need to be | 2 mm for a box that only encloses, 4 mm for a shell that must be sturdy. An open box with 12 mm walls took 1 h 41 min; with 2.4 mm walls 1 h 9 min |
| Solid blocks that only have to look good | `shaperho.part_infill` `light`, or pattern `lightning`: it only holds up the top. Half the filling can save a third of the hours |
| Supports, printed to be thrown away | Turn the part (`shaperho.part_transform`), so that less hangs over air. Or cut it where the overhang starts, and glue |
| Tall and thin | Lay it down. Every layer costs time, however small |
| Many colours in one layer | Print the parts apart in one colour each. Every change costs about a minute and some filament |
| Detail nobody sees | Take it off the back and the inside |
| Everything on one printer | `shaperho.plates` with all their `printers` shares it out |

In Bambu Studio, not here: thicker layers (0.28 instead of 0.2 mm), and a 0.6 mm nozzle for big plain parts. Say it as advice.

## Not worth it

- Making the part hollow by hand with ribs inside: the slicer puts supports in the hollow spaces.
- Going under 2 walls: it saves minutes, and the thing feels like paper.
- Smaller, without asking. It is quicker, and it is another thing.

## What to say

Before and after in one line, from `shaperho.estimate`, and what changed: "From 14 h to 8 h 30 and 410 g to 260 g: thinner back,
turned on its side, no supports now. It looks the same from the front." Then a picture. These are estimates, usually within 15
percent of the slicer: never call them exact, and never give a number that no tool answered.
