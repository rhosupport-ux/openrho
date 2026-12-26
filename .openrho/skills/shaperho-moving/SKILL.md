---
name: shaperho-moving
description: Printed things that move - flexi animals, hinges, clickers, lids and clips - in one piece, no assembly.
triggers: ["fidget toy", "fidget clicker", "articulated", "flexi", "print in place", "living hinge", "hinge", "snap fit"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: job
  subjects: ["move", "moves", "moving", "bend", "bends", "wiggle", "wiggles", "hinge", "hinged", "joint", "joints", "flexible", "clicker", "click", "lid", "snap", "screw on", "spin", "gear", "legs"]
  craft:
    requires: [shaperho-print-ready]
---

# Things that move

| They want | Do |
|---|---|
| A snake, fish or dragon that wiggles | `shaperho.part_flexi` on a long part: 5 to 8 `segments`, `bend_degrees` 20 |
| Something to click | `shaperho.part_clicker`, with their figure as `part` |
| A figure that sits on a shelf and swings its legs | `shaperho.part_shelf_sitter` |
| A hinge, lid or clip of their own | A recipe, with the gaps below |

All of these print as one piece, already joined.

## Flexi

- The part must be long, lie flat, and be thick enough for the balls: at least 20 mm wide and 14 mm high.
- Put a name or a surface on before you cut.

## The check and the joints

Run `shaperho.print_check` and its fixes **before** you make the joints. After, it says "Not ready, wall 0.6 mm": that is the
sharp edge of a joint, which belongs there. **Never use `shaperho.print_fix` on a part with joints:** `printable` fills every gap
under 6 mm, and nothing moves any more. This goes for flexi, clicker and shelf sitter.

## Gaps for parts you design

| Fit | Gap on each side |
|---|---|
| Must turn or slide after printing in place | 0.3 to 0.4 mm |
| Printed apart, pushed together, comes off again | 0.2 mm |
| Printed apart, stays in | 0.05 to 0.1 mm |
| Pin in a hole | hole 0.5 mm wider than the pin |

- A pin or a clip lies on its side when it prints. Standing up it snaps along a layer.
- A clip needs an arm at least 10 mm long and 1.5 mm thick, and a hook no deeper than 1 mm. PETG bends more often than PLA
  before it breaks.
- **Check the whole way it moves**, not only shut: turn a copy of the moving part 30, 60 and 90 degrees round its hinge
  (`shaperho.part_copy`, `part_transform`) and look from the side where it touches.
- Every printer is a little different. For a new fit, print the joint alone first with three gaps, and let the person say which works.

## What to say

Supports stay off inside the joints. When it comes off the bed, bend each joint gently once to free it. Say that you have not
felt it move: the check looks at walls, not at how loose a joint is.
