---
name: background-ascii-pixels
description: >-
  Apply ascii and pixels to a website background when asked for ASCII art, text mode, terminal pixels, character mosaic.
license: MIT
---

# ASCII and pixels

Use this for ASCII art, text mode, terminal pixels, character mosaic.

- Sample a low-resolution drawing and map its luminance to monospace glyphs. Hide the art from assistive technology.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Render the skyline as visible text in a `pre` on initial load. Use the static block before adding any optional motion. Keep the whole skyline visible with reduced motion and skip controls for the decorative layer.
- Check by eye. Letters and punctuation should be legible as a grid at close range. At a distance the skyline should read as a shape.

```html
<div class="bg-art" aria-hidden="true">
<pre></pre>
<script>
{
  const art=document.currentScript.previousElementSibling;
  const buildings=[[6,7,8],[14,9,13],[25,8,19],[34,10,10],[46,7,17],[53,16,11],[70,13,7]];
  const rows=[];
  for(let y=0;y<39;y++){
    let row="";
    for(let x=0;x<88;x++){
      const city=buildings.some(([left,width,height])=>x>=left&&x<left+width&&y>34-height&&y<35);
      const moon=((x-56)/1.8)**2+(y-11)**2<45;
      row+=city?((x+y*2)%7<2?"#":"+"):moon?((x+y)%4?"*":"@"):y>=35?"-":(x*41+y*29)%109===0?".":" ";
    }
    rows.push(row);
  }
  art.textContent=rows.join("\n");
}
</script>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:radial-gradient(at 65% 29%,#1d3345,#101622 74%);display:grid;place-items:center}
.bg-art pre{font:700 clamp(5px,1.58vw,15px)/.93 ui-monospace,monospace;letter-spacing:0;color:#9ce3ce;white-space:pre;margin:0}
</style>
```
