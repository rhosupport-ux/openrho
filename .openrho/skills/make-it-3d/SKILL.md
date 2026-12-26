---
name: make-it-3d
description: Build 3D things that move and small 3D games in the browser with Three.js - an object that falls together or flies apart, a machine that works, a world to walk or shoot in. Use whenever someone asks for something in 3D, a 3D scene, a game, or a thing they can turn, touch or play. Brings light, sky, land, ruins, a player, sound and a tool to look at the result.
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
triggers: ["in 3d", "3d scene", "3d world", "3d game", "3d piece", "3d animation", "three.js", "threejs", "shooter", "small world", "falls together", "fall together", "falls apart", "fall apart", "flies apart", "exploded view", "robot arm", "robot hand"]
od:
  category: kind
  subjects: []
---

# Make It 3D

People judge the piece they see in the first five seconds: its shape, its light, how it moves. Work in this order.

## 1. Wishes
Write down every thing the person asked for, one line each, in `WISHES.md`, with what you will SEE when it is true. "Reload" = "press R, the clip leaves the gun and comes back, the number goes from 3 to 12". You tick them off in step 5.

## 2. What it really looks like
Before any code write six to ten facts about the real thing: parts, how many, their sizes against each other, colours, what makes it that thing and no other. Look it up if you can search. Use metres: a door is 2 m, a storey 3 m, a hand 0.19 m.

## 3. Set up and block out
```
node <this skill's folder>/start.mjs .     # index.html, main.js, kits/, three, look.mjs, pack.mjs
```
Read the top lines of each file in `kits/` you use; they show how to call it. Take the kits, do not write your own light, sky, land, player or gun:
- `stage.js` `stage({sky})`: light, sky (`day dusk overcast night studio`), shadow, camera, `tick`, `fit(thing)`; `mat.matte/plastic/metal/rubber/glow`; `shaded(thing)`
- `ground.js` `terrain grass stones ruins keepOut`: land with hills around, broken walls and columns with collisions
- `player.js` `player weapon sound person`: walk and look, a gun with reload, sounds made on the spot, jointed people who walk, aim and fall
- `moves.js` `assemble pointing around ease follow reach play`: falling together, pointing, two-part arms, poses in a row

First every big shape as a plain box or cylinder in the right place and size. Name each part (`g.name = "floor 1"`). Then look (step 4) before any detail.

## 4. Look
```
node look.mjs --at 0.5,2,4 --do "1 move 640 360" --do "2 hold KeyW 1"
```
Open `look.png` with your picture tool. It also tells you in words what is wrong, what changed between the pictures and where every named part stands; when you cannot see pictures, trust those numbers. Do the person's own actions in it: point, click, walk, shoot, reload.

## 5. Find, fix, look again: three rounds at least
Each round: name the THREE worst things you see, fix them, look again. Ask:
- Would a stranger say what it is in one second? If not, its outline is wrong: fix that before anything else.
- Does every part touch what carries it? Nothing floats, nothing is stuck inside another thing.
- Is the thing big in the picture (60 to 80 % of the height), not cut off, not seen from above like a map? look.mjs says CUT OFF or TOO SMALL; `s.fit(thing)` puts the camera right. Look at it when it stands finished, not only at the start.
- Is anything still a bare box? Give it what the real one has: edges, a rim, a joint, a seam, a second colour.
- Every wish in `WISHES.md`: seen in a picture? If not, it is not done.

## 6. Hand it over
`node pack.mjs` makes `piece.html`, one file that opens with a double click. Say in two sentences what it does and how to use it, and what is not good yet.

## Recipes
**Falls together.** One group per part, its origin at its own foot, standing where it belongs. `assemble(parts, {stage: s, from: 5})`: 0.62 s a part, the next starts 0.17 s later, speeds up like a real fall, touches down at 72 % of its time, one bounce of 4 %, squash 5 %. `open()` is the same backwards, top first. Point at `around(whole)`, a still invisible box, never at the moving parts. Before it falls something must be there to point at: a foundation, the lowest part, or the parts hanging in the air. A `thud` and a little dust at each landing (`onLand`).

**Many same parts** (tiles, posts, windows, bolts): make them in a loop around the middle; over 200 of one kind, an `InstancedMesh`. A curved roof is a `LatheGeometry` with 4 sides, or a plane you bend, not a cone.

**A machine that grips and moves.** Joint = group at the pivot; the part hangs in it. Put the target first, let `reach()` find the arm. Moves are poses in a row with `play()`: over it, down, grip, up, across, down, let go, up. Whatever is gripped follows the hand (`hand.attach(block)`) and goes back with `scene.attach(block)`; then set it exactly on its place. Two hands never use the same block or the same room at once. Loop without a jump: take the pile down the same way.

**A game.** 3 or 4 systems that act on each other (ammo and reload, enemies that see, come closer, shoot and miss, cover, health that comes back), a goal and an end with "again". The first screen says the keys in one line and starts on a click. Enemies: `walk` while they move, `aim` and wait 0.6 s before a shot, `fall` when hit; new ones come from behind the ruins, never out of thin air in view. Show what happened: a mark in the middle when you hit, a red edge when you are hit, the numbers of the clip.
**Sound** only after the first click: `sound()` waits for it. `ears.wind()` once at the start.

**Speed.** 60 pictures a second on a laptop: under 300 draw calls and 500 000 triangles (look.mjs prints both); nothing new made inside `tick`.
