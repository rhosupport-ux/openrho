---
name: background-pixel-mosaic
description: >-
  Apply pixel mosaic to a website background when asked for pixel mosaic, chunky tiles, blocky thumbnail, low-res color blocks.
license: MIT
---

# Pixel mosaic

Use this for pixel mosaic, chunky tiles, blocky thumbnail, low-res color blocks.

- Draw a small color field and scale it with nearest-neighbor pixels. Treat each pixel as a visible tile.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Look for hard edges and coherent clusters of colors. All real interface type stays at full resolution.

```html
<div class="bg-art" aria-hidden="true">
<canvas width="46" height="29"></canvas>
<script>
{
  const c=document.currentScript.previousElementSibling.getContext("2d");
  const colors=["#272345","#3f3d71","#685ea9","#b66395","#ee9779","#ffdba3"];
  for(let y=0;y<29;y++) for(let x=0;x<46;x++){
    const waves=Math.sin(x*.31+y*.12)+Math.cos(y*.44-x*.18)+Math.sin((x+y)*.25);
    c.fillStyle=colors[Math.max(0,Math.min(5,Math.round(waves+2.4)))];
    c.fillRect(x,y,1,1);
  }
}
</script>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:#272345}
.bg-art canvas{image-rendering:pixelated;object-fit:cover}
</style>
```
