---
name: shaperho-personalise
description: Names, words, logos and a second colour on a printed part; name tags and keychains.
triggers: ["name tags", "a name tag", "nameplate", "name plate", "keychains", "a keychain", "key ring", "luggage tag", "door sign", "cookie stamp"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: job
  subjects: ["name", "names", "logo", "initials", "letters", "words", "text", "engrave", "engraved", "emboss", "monogram", "sign", "label", "two colours", "two colors", "multicolor", "personalised", "personalized"]
  craft:
    requires: [shaperho-print-ready]
---

# Names, logos, colours

Letters go on with `shaperho.part_stamp`, which makes exact ones. Written into a `shaperho.make` prompt they come out as scribble.

## A name tag, keychain, sign or nameplate: these calls, nothing else

1. `shaperho.project_new` `{"name": "MAYA tag", "printer": "P2S"}` answers the project id.
2. `shaperho.part_add` with this recipe in `{"project": id, "source": {"design": {"recipe": ...}}}` answers `p1`, lying flat:

```json
{"version": 1, "name": "Name tag", "parameters": {"length": 60, "height": 22, "thick": 3},
 "steps": [
  {"shape": "box", "size": ["$length", "$height", "$thick"]},
  {"shape": "cylinder", "diameter": "$height", "height": "$thick", "at": [{"param": "length", "scale": -0.5}, 0, 0]},
  {"op": "cut", "shape": "cylinder", "diameter": 5, "height": 20, "at": [{"param": "length", "scale": -0.5, "offset": -4}, 0, 0]}
 ]}
```

3. `shaperho.part_stamp` `{"project": id, "part": "p1", "text": "MAYA", "side": "top", "at": [5.5, 0, 3], "letter_mm": 11, "depth_mm": 1, "mode": "emboss"}`
4. `shaperho.part_bands` `{"project": id, "part": "p1", "at_mm": [3.05], "filaments": ["PLA Basic:Blue", "PLA Basic:Jade White"]}`
   colours the plate and the letters. Skip it for one colour.
5. Look from the `top`, then `shaperho.print_check` and `shaperho.export` `3mf`.

The whole tag is `length` + half of `height`. `letter_mm` is about (`length` - 10) / (letters x 0.85), at least 5 and at most
`height` - 6. `at` is [`height` / 4, 0, `thick`], which keeps the word clear of the hole. If the stamp is refused, make
`letter_mm` a fifth smaller and send it again.

## On any other part

- `text`, or `svg` for a logo. Flat surface: `emboss`, 1 mm. Curved surface: `engrave`, 0.6 to 1 mm. Round a cup:
  `shaperho.part_text` wraps the words.
- `letter_mm` 8 or more reads well. Leave 3 mm free on every side.
- **Second colour for raised letters:** `shaperho.part_bands` at the height of the surface **plus 0.05**, bottom colour first.
  Exactly at the surface it also covers the plate with a paper-thin skin. One spot on a figure: `shaperho.part_paint`.
- Take colours from `shaperho.filaments`, dark under light or light under dark. Two colours in one print need a printer
  that changes filament by itself. Without one, give one colour and say so.
- Stamp only a logo the person may use. If it is a famous brand, ask.

## Is it right?

Look straight at the lettered side: every letter there, spelled as the person wrote it, not mirrored, clear of the hole and the
edges, and the colour changes exactly at the letters. A key ring hole is at least 4 mm wide with 3 mm of plastic round it.
