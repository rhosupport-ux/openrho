---
name: shape-it
description: Use when the person wants a 3D model changed (a .3mf open under Shape it, or a part they picked), or a new 3D model they can go on shaping by hand. The person may be working on the same file at the same time.
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
triggers:
  [
    "change the 3d model",
    "change this part",
    "the picked part",
    "make this part",
    "make the part",
    "shape the model",
    "shape this model",
    "edit the 3mf",
    "edit this 3mf",
    "make a 3mf",
    "3d model i can change",
    "3d model to print",
  ]
od:
  category: job
---

# A 3D model the person shapes with you

In OpenRho a `.3mf` opens with **Shape it**: the person moves, paints and cuts parts while you change the same file. What
you save is joined with their work part by part, so you never have to ask them to stop. "This" and "it" mean the part
they picked; its name and id come with their message.

## What you may do

Change the file. Never click in the editor.

- **Move, turn, size** a part: its `transform` in `<build>`.
- **Colour** a part: the colour its triangles point at.
- **Thicker, longer, another form**: new vertices and triangles inside the same `<object>`.
- **Add** a part: a new `<object>` with its own `partnumber`, and its `<item>` in `<build>`.
- **Take away** a part: its `<object>` and its `<item>`. Only when the person asked for it.

## The rules that keep their work

1. Read the file again right before you change it. The person may have saved since.
2. Keep `partnumber` on every `<object>`, also when you change its mesh, name or colour. It is how a part is known.
3. Change only the parts you were asked about. Write everything else back as it was.
4. Write to a new file beside it and put that in place in one step, so nobody reads half a model.
5. Units are millimetres and z is up. Every part stays closed, and the lowest point stands on 0.
6. A cut part is there as `id|low:...`, `id|high` and the whole one, `id|whole`, which is not in `<build>`. Keep all three.
7. A file somebody brought stays as it is: an `.stl`, `.obj`, `.glb`, or a `.3mf` from another program. Shape it makes
   `<name> shaped.3mf` beside it: change that.
8. A new model for shaping has `<metadata name="Application">ShapeRho</metadata>` as the first thing in `<model>`, and only
   objects, their colours (`m:colorgroup`) and `<build>`. With a title, a picture or settings in it, a copy is shaped.

## A change, start to end

Needs nothing but Python. `FILE` and `PART` stand for the file and the part id named in the
person's message; put those in, never a name from another chat or an older message. It moves the part 5 mm to the right
and makes it red.

```python
import os, re, zipfile

path, part, main = "FILE", "PART", "3D/3dmodel.model"
with zipfile.ZipFile(path) as z:
    files = {name: z.read(name) for name in z.namelist()}
model = files[main].decode()

found = next(m for m in re.finditer(r"<object\b.*?</object>", model, re.S) if f'partnumber="{part}"' in m[0].split(">", 1)[0])
number = re.search(r'\bid="(\d+)"', found[0])[1]

# Colour: add one at the end of the list, and point the part's triangles at it.
count = len(re.findall(r"<m:color\b", model.split("</m:colorgroup>", 1)[0]))
red = re.sub(r'\bp1="\d+"', f'p1="{count}"', found[0])
model = model.replace(found[0], red).replace("</m:colorgroup>", '<m:color color="#D64545FF"/></m:colorgroup>', 1)

# Place: the last three numbers of its transform are x, y and z.
def right(item):
    t = item[2].split()
    t[9] = str(float(t[9]) + 5)
    return item[1] + " ".join(t) + '"'
model = re.sub(rf'(<item objectid="{number}" transform=")([^"]*)"', right, model)

files[main] = model.encode()
with zipfile.ZipFile(path + ".new", "w", zipfile.ZIP_DEFLATED) as z:
    for name, data in files.items():
        z.writestr(name, data)
os.replace(path + ".new", path)
```

Painted parts have triangles in several colours. Then change only the triangles that point at the colour you mean, or the
person's painting is gone.

Say in one line what changed and on which part. If it is meant to be printed, say so when a wall is thinner than 1 mm.
