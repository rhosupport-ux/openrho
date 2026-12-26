---
name: shaperho-wires
description: Room inside a printed part for wires, lights, a battery or a board, without breaking through a wall.
triggers: ["cable channel", "wire channel", "project box", "led lamp", "electronics case"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: job
  subjects: ["wire", "wires", "cable", "cables", "led", "leds", "fairy lights", "a light inside", "battery", "electronics", "usb", "plug", "switch", "sensor", "speaker", "motor", "channel", "tube", "arduino", "raspberry pi", "circuit board"]
  craft:
    requires: [shaperho-print-ready]
---

# Room for wires

1. **Ask or look up what goes in**, with its plug: a USB-C plug needs about 13 x 7 mm, the bare wire of an LED only 2. The plug
   decides the hole, unless the wire can be soldered after.
2. **Look at the part first:** `shaperho.render` from front, left and top, `shaperho.project_get` for its size. A solid-looking model may
   be hollow, and a hole can come out where nobody wants it.
3. **Plan the way as straight pieces.** Round channels, at least the wire + 2 mm wide, with a ball of the same width at
   every bend so nothing catches. Two gentle bends pull through more easily than one of 90 degrees.
4. **Keep 1.6 mm of plastic all round**, 2.4 where a hand squeezes it. Where the channel comes out, leave 3 mm to the next edge.
5. **Cut it into the part.** One recipe with the part itself as the first step:

```json
{"version": 1, "parameters": {"wire": 6}, "steps": [
  {"shape": "source"},
  {"op": "cut", "shape": "cylinder", "diameter": "$wire", "height": 60, "rotate": [0, 90, 0], "at": [-25, 0, 13]},
  {"op": "cut", "shape": "sphere", "diameter": "$wire", "at": [5, 0, 13]},
  {"op": "cut", "shape": "cylinder", "diameter": "$wire", "height": 30, "at": [5, 0, 28]}]}
```

   `shaperho.part_add` with `source: {design: {recipe: ..., source_part: "p1"}}`, then take the old part out.
6. **Look inside.** Copy the project (`shaperho.project_new` with `from_project`), cut the copy through the channel
   (`shaperho.part_cut`) and look at the open face. The way must be open from end to end, with no step at the bends.
7. `shaperho.print_check` on the real part.

## Printing it

- A sideways round channel up to about 8 mm prints without supports. Wider: give it a pointed roof, or it sags.
- No supports inside a channel: nobody gets them out again. Set `supports` `off` if the part needs none elsewhere.
- For a long or crooked way, cut the part in two along the channel with `key` joints, lay the wire in, and glue it.
- A light needs somewhere for its heat to go. PLA goes soft at about 55 °C: use PETG near a bright LED.

Batteries and anything on mains power: make the space, and say that the wiring itself needs somebody who knows it.
