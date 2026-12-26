// Puts what orb-scene.js gives on a canvas, with its corner where the pen's own corner is.
const TURN = Math.PI * 2;

export function paint(pen, marks, ink, accent) {
  pen.save();
  pen.lineCap = pen.lineJoin = 'round';
  let open = '';                                // dots alike are filled together
  const close = () => { if (open) pen.fill(); open = ''; };
  const start = (tone, alpha) => {
    pen.globalCompositeOperation = tone === 'cut' ? 'destination-out' : 'source-over';
    pen.globalAlpha = alpha;
    pen.fillStyle = pen.strokeStyle = tone === 'ball' ? accent : ink;
  };
  for (const [kind, a, b, c, tone, alpha] of marks) {
    if (kind === 'dot') {
      const like = tone === 'ink' ? tone + alpha : '';
      if (like && like === open) pen.moveTo(a + c, b);   // only between circles: a lone one is drawn cleaner without it
      else { close(); start(tone, alpha); pen.beginPath(); }
      pen.arc(a, b, c, 0, TURN);
      if (like) open = like; else pen.fill();
    } else if (kind === 'pixel') {
      close(); start(tone, alpha); pen.save(); pen.setTransform(1, 0, 0, 1, 0, 0);
      if (c < 3) pen.fillRect(a, b, c, c); else { pen.beginPath(); pen.arc(a + c / 2, b + c / 2, c / 2, 0, TURN); pen.fill(); }
      pen.restore();
    } else {
      const points = a;                         // ['line', points, width, tone, alpha]
      close(); start(c, tone); pen.lineWidth = b;
      pen.beginPath(); pen.moveTo(points[0], points[1]);
      for (let i = 2; i < points.length; i += 2) pen.lineTo(points[i], points[i + 1]);
      pen.stroke();
    }
  }
  close();
  pen.restore();
}
