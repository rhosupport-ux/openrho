// concentric_check.js: paste into a page (DevTools console, or Playwright page.evaluate(fs.readFileSync(...)))
// Reports nested rounded boxes whose inner corner is not concentric with the outer one.
// Expected inner radius per corner = outer radius - border - inset on that side (elliptical when the two insets differ),
// floored at 0. Only corners that sit inside the outer corner's curve are checked. Tolerance 2px.
(() => {
  const px = v => parseFloat(v) || 0;
  const out = [];
  const corners = [["TopLeft","left","top"],["TopRight","right","top"],["BottomLeft","left","bottom"],["BottomRight","right","bottom"]];
  for (const outer of document.querySelectorAll("body *")) {
    const os = getComputedStyle(outer);
    const R = px(os.borderTopLeftRadius) || px(os.borderTopRightRadius);
    if (R < 6 || os.borderTopLeftRadius.includes("%")) continue;
    const ob = outer.getBoundingClientRect();
    for (const inner of outer.children) {
      const is = getComputedStyle(inner); const ib = inner.getBoundingClientRect();
      if (!ib.width || !ib.height || is.position === "absolute" || is.position === "fixed") continue;
      const visible = is.backgroundColor !== "rgba(0, 0, 0, 0)" || is.backgroundImage !== "none" || inner.tagName === "IMG" || inner.tagName === "VIDEO" || px(is.borderTopWidth) > 0;
      if (!visible) continue;
      const inset = { left: ib.left - ob.left, right: ob.right - ib.right, top: ib.top - ob.top, bottom: ob.bottom - ib.bottom };
      for (const [c, h, v] of corners) {
        const Ro = px(os["border" + c + "Radius"]);
        const bh = px(os["border" + h[0].toUpperCase() + h.slice(1) + "Width"]), bv = px(os["border" + v[0].toUpperCase() + v.slice(1) + "Width"]);
        const dh = inset[h], dv = inset[v];
        if (dh >= Ro || dv >= Ro) continue;                  // inner corner sits outside the curve: free choice
        const want = Math.max(0, Ro - Math.max(dh, dv));     // circular target; elliptical would be Ro-dh / Ro-dv
        const have = px(is["border" + c + "Radius"]);
        if (Math.abs(have - want) > 2) out.push({ outer: outer.className || outer.tagName, inner: inner.className || inner.tagName, corner: c, outerRadius: Ro, insets: [dh, dv], has: have, want, elliptical: dh !== dv ? `${Math.max(0,Ro-dh)}px / ${Math.max(0,Ro-dv)}px` : null, border: [bh, bv] });
      }
    }
  }
  console.table(out); return out;
})();
