---
name: background-stippled-gradient
description: >-
  Apply stippled gradient to a website background when asked for stipple, ink flecks, pointillist gradient, spray-dot fade.
license: MIT
---

# Stippled gradient

Use this for stipple, ink flecks, pointillist gradient, spray-dot fade.

- Scatter discrete dots whose density changes with position. Use a constant base color.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. The background should fade because there are fewer dots. Individual ink edges should stay sharp.

```html
<div class="bg-art" aria-hidden="true">
<canvas width="760" height="480"></canvas>
<script>
{
  const c=document.currentScript.previousElementSibling.getContext("2d");
  let seed=92;
  const rand=()=> (seed=(1664525*seed+1013904223)>>>0)/4294967296;
  c.fillStyle="#522a2e";
  for(let i=0;i<32000;i++){
    const x=rand()*760,y=rand()*480;
    const density=Math.min(1,Math.max(0,(x-145-y*.26)/565));
    if(rand()>density*density)continue;
    c.fillRect(x,y,1+rand()*1.5,1+rand()*1.5);
  }
}
</script>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:#efd7ad}
.bg-art canvas{object-fit:cover}
</style>
```
