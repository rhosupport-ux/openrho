// The tools of the app that this page does not have. Every chip is a button and opens a short sheet: what it does, how one
// gets it, and what works right here in the meantime. Only what the app shows today; 'ask' = there by asking its agent.
const ALL = {
  'Say it: brand new': ['Say what you want', 'Describe it, look at a picture first, then get the model. Building a brand-new model is paid.', 'paid'],
  'From a drawing': ['From a drawing', 'An SVG becomes a solid: flat, or standing on a plate, with one color for each part.'],
  'Paste a link': ['Paste a link', 'Give the agent a MakerWorld link. It shows you the maker and the licence first, then brings the model in.', 'ask'],
  'Measured part': ['A measured part', 'A bracket or a mount, made from the millimeters you type in.'],
  'Fit my printer': ['Fit my printer', 'Too big for the bed? It is cut into pieces that key together.'],
  'Say what to change here': ['Say what to change', 'Tell the agent what to change and it uses the same tools you would.'],
  'Colors from your spools': ['Colors from your spools', 'Finds the filament you own that comes closest to each color.'],
  'One file per color': ['One file per color', 'Splits the model by color, one file for each.'],
  'Knurl, ribs, waves': ['Knurl, ribs, waves', 'A raised surface on any part, in two depths.'],
  'Pegs and keys': ['Pegs and keys', 'The two halves get a key or a dowel, so they find each other again.'],
  'Any angle': ['Cut at any angle', 'Turn the cutting plane freely, not only level with the bed.'],
  'A hole': ['A round hole', 'Right through, from any side.', 'ask'],
  'Hollow': ['Hollow', 'Empties the inside and leaves a wall.', 'ask'],
  'Puzzle': ['Puzzle', 'Any part, in 4 to 27 pieces that lock.'],
  'Cut one out of the other': ['Cut one out of the other', 'One part leaves its shape in the other, as real solids.'],
  'Around a mug': ['Text around a mug', 'Letters that follow the curve of a mug or a bottle.'],
  'Raised or cut in': ['Raised or cut in', 'Letters that stand out of the flat side, or sink into it.'],
  'Your logo': ['Your logo', 'Put it on a flat side, raised or cut in.'],
  'Slice and look': ['Slice and look', 'See every layer before anything goes to the printer.'],
  'Time and plastic': ['Time and plastic', 'How long it prints and how much filament it takes, before you start.'],
  'Strength': ['Strength', 'From light to solid, for each part.'],
  'Watch with the camera': ['Watch with the camera', 'Follow the print, with help when a corner lifts or a part comes loose.'],
  'Helmet': ['A helmet that fits', 'Made to the millimeters of your head.'],
  'Clicker': ['A clicker', 'It clicks when you press it.'],
  'Name mug': ['A name mug', 'Letters that go round the curve.'],
  'Holder': ['A holder', 'For a can or a candle, made around the thing itself.'],
  'Wall hanger': ['A wall hanger', 'For a nail, a screw or a hook.'],
  'Bendy toy': ['A bendy toy', 'Printed in one piece, with 2 to 12 links.', 'ask'],
  'Poseable figure': ['A poseable figure', 'Arms and legs on snap-in ball joints.'],
  'Casting mold': ['A casting mold', 'Two halves, pins, and a hole to pour.'],
  'Potion bottle': ['A potion bottle', 'With a stopper.'],
  'Armor': ['Armor', 'For an arm or a leg, from your measurements.'],
  'Tag pocket': ['A tag pocket', 'The print pauses, you drop the phone tag in, it closes over it.'],
  voice: ['Say it instead of clicking', 'In the app you type or speak, and the agent moves the same tools for you.'],
  send: ['Send it to your printer', 'A web page cannot reach your printer. Save the file and open it in Bambu Studio or another slicer, or let the app send it to your Bambu Lab, Klipper or OctoPrint printer.', 'save'],
};
const HOW = { free: 'Free in the app, on your own computer. A Mac version is coming.', ask: 'In the app, ask the agent for it. The app is free, on your own computer. A Mac version is coming.', paid: 'It is in the app. The app itself is free. A Mac version is coming.' };
const GET = 'https://rhobear.ai/shaperho#get';

/** save: null when the app around it keeps the file; then no sheet speaks of saving. */
export function more(room, save, named) {
  /** Inside another app "the app" would be the wrong one. */ const say = (t) => named ? t.replace(/\b[Tt]he app\b/g, 'ShapeRho') : t;
  const d = document.createElement('dialog'), $ = (q) => d.querySelector(q);
  d.className = 'ask-which sheet';
  d.innerHTML = '<h2></h2><p class="what"></p><p class="how"></p><div class="ways"></div><button type="button" class="b" data-close>Back to my model</button>';
  room.append(d);
  d.addEventListener('click', (e) => { const keep = e.target.closest('[data-save]'); if (keep || e.target === d || e.target.closest('[data-close]')) d.close(); if (keep) save(); });
  const open = (key) => {
    const [name, what, how = 'free'] = ALL[key];
    const get = (c) => `<a class="${c}" href="${GET}" target="_blank" rel="noopener">Get ShapeRho for Windows</a>`, keep = (c) => `<button type="button" class="${c}" data-save>Save my file</button>`;
    $('h2').textContent = name; $('.what').textContent = say(save || how !== 'save' ? what : 'The ShapeRho app sends it to your Bambu Lab, Klipper or OctoPrint printer.'); $('.how').textContent = say(HOW[how] ?? HOW.free);
    $('.ways').innerHTML = !save ? get('go') : how === 'save' ? keep('go') + get('b') : get('go') + keep('b');
    d.showModal();
  };
  for (const s of room.querySelectorAll('.soft span,.shop span')) {
    const key = (s.querySelector('b') ?? s).textContent.trim();
    if (!ALL[key]) { console.warn('no sheet for', key); continue; }
    const b = document.createElement('button'); b.type = 'button'; b.innerHTML = s.innerHTML; b.addEventListener('click', () => open(key)); s.replaceWith(b);
  }
  room.querySelector('.ask button').addEventListener('click', () => open('voice'));
  room.querySelector('#send').addEventListener('click', () => open('send'));
}
