---
name: background-grass-texture
description: >-
  Apply grass texture to a website background when asked for grass, blades, turf, lawn, meadow texture.
license: MIT
---

# Grass texture

Use this for grass, blades, turf, lawn, meadow texture.

- Scatter thin curved blades with consistent randomness, varied height, green shades and a few straw tips.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Blade clusters should read as grass at phone size. Keep seed and borrowing info in a calm area.

```html
<div class="bg-art" aria-hidden="true">
<canvas width="760" height="500"></canvas>
<script>
{
  const c = document.currentScript.previousElementSibling.getContext("2d");
  let seed = 39;
  const rand = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 4700; i++) {
    const x = rand() * 760, y = rand() * 520, length = 9 + rand() * 42, lean = (rand() - .5) * 31;
    c.strokeStyle = ["#acbf6b66","#2d7239bb","#d5ce7e88","#113f2d99","#70a35299"][Math.floor(rand()*5)];
    c.lineWidth = .4 + rand() * 1.6;
    c.beginPath(); c.moveTo(x,y); c.quadraticCurveTo(x + lean * .3, y - length * .5, x + lean, y - length); c.stroke();
  }
}
</script>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:radial-gradient(at 76% 18%,#9fb95e,#164933 64%,#0b3429)}
.bg-art canvas{position:absolute;inset:0}
</style>
```
