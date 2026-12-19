---
name: background-lens-distortion
description: >-
  Apply lens distortion to a website background when asked for lens distortion, fisheye, bulging glass, warped optics.
license: MIT
---

# Lens distortion

Use this for lens distortion, fisheye, bulging glass, warped optics.

- Map the same grid through a radial bulge inside a circle, with sharp straight lines outside it.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Lines curve smoothly through the lens and stay sharp. Keep text above the distortion.

```html
<div class="bg-art" aria-hidden="true">
<canvas width="760" height="480"></canvas>
<script>
{
  const c=document.currentScript.previousElementSibling.getContext("2d");
  const cx=464, cy=232, radius=175;
  const project=(x,y)=>{
    const dx=x-cx, dy=y-cy, t=Math.hypot(dx,dy)/radius;
    const k=t<1 ? 1+.72*(1-t)*(1-t) : 1;
    return [cx+dx*k,cy+dy*k];
  };
  c.strokeStyle="#b6c8ef99";
  for(const vertical of [true,false]){
    const across=vertical?760:480, along=vertical?480:760;
    for(let line=0;line<=across;line+=22){
      c.beginPath();
      for(let step=0;step<=along;step+=4){
        const point=vertical?project(line,step):project(step,line);
        if(step===0)c.moveTo(...point);else c.lineTo(...point);
      }
      c.stroke();
    }
  }
  c.beginPath(); c.arc(cx,cy,radius,0,Math.PI*2); c.strokeStyle="#f1eca9"; c.lineWidth=2; c.stroke();
}
</script>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:radial-gradient(at 72% 45%,#42587a,#141b2f 68%)}
.bg-art canvas{object-fit:cover}
</style>
```
