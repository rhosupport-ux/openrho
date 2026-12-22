#!/usr/bin/env python3
"""oklch_check.py: build or check an OKLCH ramp against the sRGB gamut and WCAG contrast. Stdlib only.
  ramp  <hue> [--steps 7] [--top 0.962] [--step 0.103] [--fit 0.9]   build a ramp that stays in gamut
  check <L> <C> <H> [--on #ffffff]                                       gamut, sRGB hex, contrast vs a colour
  pair  <#fg> <#bg>                                                       WCAG 2 contrast of two hex colours
Math: Bjorn Ottosson's OKLab (2020), sRGB transfer per IEC 61966-2-1, WCAG 2.x relative luminance."""
import math, sys, argparse
def _lin2srgb(x): x=min(1,max(0,x)); return 12.92*x if x<=0.0031308 else 1.055*x**(1/2.4)-0.055
def _srgb2lin(x): return x/12.92 if x<=0.04045 else ((x+0.055)/1.055)**2.4
def oklch_to_lin(L,C,H):
    a=C*math.cos(math.radians(H)); b=C*math.sin(math.radians(H))
    l=(L+0.3963377774*a+0.2158037573*b)**3; m=(L-0.1055613458*a-0.0638541728*b)**3; s=(L-0.0894841775*a-1.2914855480*b)**3
    return (4.0767416621*l-3.3077115913*m+0.2309699292*s,-1.2684380046*l+2.6097574011*m-0.3413193965*s,-0.0041960863*l-0.7034186147*m+1.7076147010*s)
def in_gamut(L,C,H,eps=1e-4): return all(-eps<=v<=1+eps for v in oklch_to_lin(L,C,H))
def max_chroma(L,H):
    lo,hi=0.0,0.5
    for _ in range(40):
        mid=(lo+hi)/2; lo,hi=(mid,hi) if in_gamut(L,mid,H) else (lo,mid)
    return lo
def to_hex(L,C,H): return "#"+"".join(f"{round(_lin2srgb(v)*255):02x}" for v in oklch_to_lin(L,C,H))
def hex_lum(h):
    h=h.lstrip("#"); r,g,b=(int(h[i:i+2],16)/255 for i in (0,2,4))
    return 0.2126*_srgb2lin(r)+0.7152*_srgb2lin(g)+0.0722*_srgb2lin(b)
def contrast(h1,h2): a,b=sorted((hex_lum(h1),hex_lum(h2)),reverse=True); return (a+0.05)/(b+0.05)
def main():
    p=argparse.ArgumentParser(); sp=p.add_subparsers(dest="cmd",required=True)
    r=sp.add_parser("ramp"); r.add_argument("hue",type=float); r.add_argument("--steps",type=int,default=7)
    r.add_argument("--top",type=float,default=0.962); r.add_argument("--step",type=float,default=0.103); r.add_argument("--fit",type=float,default=0.9)
    c=sp.add_parser("check"); c.add_argument("L",type=float); c.add_argument("C",type=float); c.add_argument("H",type=float); c.add_argument("--on",default="#ffffff")
    q=sp.add_parser("pair"); q.add_argument("fg"); q.add_argument("bg")
    a=p.parse_args()
    if a.cmd=="ramp":
        print("step  L      C      maxC   hex      white-text  ink(#1d1d1f)")
        for i in range(a.steps):
            L=a.top-i*a.step; mc=max_chroma(L,a.hue); C=round(mc*a.fit,3); hx=to_hex(L,C,a.hue)
            print(f"{i+1:>4}  {L:.3f}  {C:.3f}  {mc:.3f}  {hx}  {contrast('#ffffff',hx):>5.2f}:1    {contrast('#1d1d1f',hx):>5.2f}:1")
    elif a.cmd=="check":
        mc=max_chroma(a.L,a.H); ok=a.C<=mc+1e-4; hx=to_hex(a.L,min(a.C,mc),a.H)
        print(f"oklch({a.L} {a.C} {a.H}) {'IN' if ok else 'OUT OF'} sRGB gamut (max chroma here {mc:.3f}); "
              f"{'hex' if ok else 'clamped hex'} {hx}; contrast on {a.on}: {contrast(hx,a.on):.2f}:1")
        sys.exit(0 if ok else 1)
    else:
        v=contrast(a.fg,a.bg); print(f"{v:.2f}:1  body AA {'pass' if v>=4.5 else 'FAIL'}  large/UI AA {'pass' if v>=3 else 'FAIL'}  AAA {'pass' if v>=7 else 'fail'}")
if __name__=="__main__": main()
