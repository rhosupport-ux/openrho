---
name: whiteboard
description: Use when the person wants a plan, a flow, a map of rooms or people, or any drawing they will want to move, rename or colour later. Makes a .excalidraw file that opens as a real whiteboard in OpenRho.
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
triggers: ["make a whiteboard", "give me a whiteboard", "open a whiteboard", "need a whiteboard", "want a whiteboard", "make me a whiteboard", "draw a whiteboard", "draw a plan", "draw me a plan", "draw me the plan", "floor plan", "draw me a floor plan", "plan of the house", "plan of the garden", "draw a flowchart", "draw me a flowchart", "make a flowchart", "flow chart", "draw me a flow chart", "mind map", "draw me a mind map", "org chart", "draw me an org chart", "family tree", "draw me a family tree"]
od:
  category: job
---

# A whiteboard the person can change

A picture is finished; a whiteboard is theirs to move. Use this for a plan of a room, a house, a garden, a team or a
process, and for a flow with boxes and arrows. For a diagram that only needs to be looked at, a mermaid block is enough.

## The short form

Write a `.excalidraw` file yourself. Do not run a diagram converter: the app turns this short form into full pieces,
with the fonts already loaded, when it opens.

```json
{
  "type": "excalidraw",
  "version": 2,
  "source": "https://excalidraw.com",
  "elements": [
    {
      "id": "front-door",
      "type": "rectangle",
      "x": 0,
      "y": 0,
      "width": 220,
      "height": 90,
      "label": { "text": "Front door" }
    },
    { "id": "hall", "type": "rectangle", "x": 320, "y": 0, "width": 220, "height": 90, "label": { "text": "Hall" } },
    {
      "id": "door-hall",
      "type": "arrow",
      "x": 220,
      "y": 45,
      "width": 100,
      "height": 0,
      "start": { "id": "front-door" },
      "end": { "id": "hall" }
    }
  ],
  "appState": { "viewBackgroundColor": "#ffffff" },
  "files": {}
}
```

- Every piece has an `id`. An arrow holds on to its boxes with `start: { "id": ... }` and `end: { "id": ... }`.
- `rectangle`, `diamond` and `ellipse` take `label: { "text": "..." }`. The view measures the words for you.
- A group of rooms is a `frame` with `children: ["id", "id"]` and a `name`.
- `backgroundColor`, `strokeColor`, `strokeStyle` (`solid`, `dashed`, `dotted`) and `opacity` are enough for colour.
- Leave at least 80 px between boxes and 20 px inside them, so a person can grab one without catching its neighbour.
  Put a flow left to right, or top to bottom, and keep one direction.
- Pictures go in `files` and are named by `fileId`; leave pictures out unless the person gave you one.

## Changing one later

Read the file again before you change it: the person may have moved, renamed or coloured things since you wrote it.
Change only what was asked, keep every `id`, and write the whole file back with the same `appState` and `files`. Never
start again from a new drawing when the person asked for one change.
