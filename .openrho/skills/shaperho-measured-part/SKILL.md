---
name: shaperho-measured-part
description: A part that has to fit or hold something, from exact millimetres - brackets, stands, hooks, boxes, adapters.
triggers: ["bracket", "phone stand", "tablet stand", "phone holder", "headphone stand", "shelf bracket", "wall bracket", "wall mount", "wall hook", "coat hook", "cup holder", "cable clip", "replacement part", "spare part", "drawer divider", "spacer", "soap dish", "frame", "picture frame", "photo frame", "lamp holder"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: job
  subjects: ["bracket", "stand", "holder", "mount", "hook", "hanger", "box", "boxes", "enclosure", "case", "adapter", "clip", "clamp", "tray", "organizer", "replacement", "broken part", "screw hole", "has to fit", "mm", "cm", "inches", "tool", "drawer", "frame"]
  craft:
    requires: [shaperho-print-ready]
---

# A part that fits

Never use `shaperho.make` for this: it turns a picture into a shape and cannot hold a size. Asked for a phone stand it made a
plaque. Build from a recipe: exact, instant and free.

1. **Sizes.** Use what the person gave. Inches x 25.4. For the rest take a common size, build, and say at the end which ones
   you chose. Ask first only when it cannot fit without the number (the pipe it clamps). Never read a size off a photo.
2. **Draw the side view.** Most brackets, stands and hooks are one side view pushed out to a width: a `prism`. It lies on the
   bed on its side, needs no supports, and its layers run along the load.
3. **Cut the holes** after everything that is added.
4. `shaperho.project_new`, then `shaperho.part_add` with `source: {design: {recipe: ...}}`.
5. **Look** from iso, front, left and top (`shaperho.render`) and answer the questions below. Fix the recipe, add it again.

```json
{"version": 1, "parameters": {"outer": 20, "hole": 5.4, "height": 12}, "steps": [
  {"shape": "cylinder", "diameter": "$outer", "height": "$height"},
  {"op": "cut", "shape": "cylinder", "diameter": "$hole", "height": 40}]}
```

- `box` size [x, y, z] · `cylinder` diameter, height, and diameter_top for a cone · `sphere` diameter · `prism` points
  [[x, y], ...] counterclockwise, and height · `source`, only as the first step, is the part named in `source_part`.
- `op` is `add` (default), `cut` or `intersect`. A cut must go past the surface on both sides.
- `at` is the **centre** in mm, Z up. Cylinders and prisms run along Z: `rotate [0, 90, 0]` points one along X.
- A size is a number, `"$name"`, or `{"param": "name", "scale": 0.5, "offset": 2}`. There are no rounded edges.

| Starting sizes, 0.4 mm nozzle | |
|---|---|
| Wall that carries load | 4 mm or more; 8 mm for a shelf bracket |
| Wall that only encloses | 2 mm |
| Hole for a screw to pass | screw + 0.4 mm (M4: 4.4) |
| Loose fit, slides in and out | 0.4 to 0.5 mm wider in all |
| Slot for a phone | its thickness with the case + 2 mm |

For a tight fit, print a small test piece first, and say so. A whole phone stand and shelf bracket: [examples.md](examples.md).

## Is it right?

1. Say in one sentence where the thing goes and what stops it falling out.
2. Can a screwdriver reach every screw in a straight line? If a brace is in the way, cut a hole through it.
3. Does the weight sit over the base? A corner that carries load needs a diagonal brace.
4. Is every hole open, and does the answered size match what the person said?
