---
name: background-dithered-image
description: >-
  Apply dithered image to a website background when asked for dither, ordered dithering, two-tone bitmap, checked pixel shadows.
license: MIT
---

# Dithered image

Use this for dither, ordered dithering, two-tone bitmap, checked pixel shadows.

- Draw an image at low resolution, then threshold luminance using a 4×4 Bayer matrix and two ink colors.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Midtones should show regular checker patterns. Bright and dark areas should turn into the two solid inks.

```html
<div class="bg-art" aria-hidden="true">
<canvas width="240" height="150"></canvas>
<script>
{
  const canvas = document.currentScript.previousElementSibling;
  const c = canvas.getContext("2d");
  c.fillStyle="#131722"; c.fillRect(0,0,240,150);
  const moon=c.createRadialGradient(154,58,4,162,72,61);
  moon.addColorStop(0,"#fff"); moon.addColorStop(.68,"#999"); moon.addColorStop(1,"#353535");
  c.fillStyle=moon; c.beginPath(); c.arc(161,74,59,0,Math.PI*2); c.fill();
  c.fillStyle="#2225"; for (const [x,y,r] of [[152,59,13],[185,42,10],[183,85,19],[139,96,12],[198,98,8]]) {
    c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fill();
  }
  const pixels=c.getImageData(0,0,240,150);
  const bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
  for(let y=0;y<150;y++) for(let x=0;x<240;x++){
    const i=4*(y*240+x), t=(bayer[(y%4)*4+x%4]+.5)/16;
    pixels.data.set(pixels.data[i]/255 > t+.07 ? [226,227,201] : [22,27,40],i);
  }
  c.putImageData(pixels,0,0);
}
</script>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:#161b28}
.bg-art canvas{image-rendering:pixelated;object-fit:cover}
</style>
```
