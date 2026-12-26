// Work beside the page. A page in a locked frame may not start a worker from its own address, so there the text is fetched
// and started from memory, as a plain worker: Chrome refuses module workers from memory in such a frame.
const texts = new Map(), at = { split: () => new URL('./split.js', import.meta.url), reader: () => new URL('./reader.js', import.meta.url), walker: () => new URL('./walker.js', import.meta.url) };
export async function aside(name) {
  if (self.origin !== 'null') return name === 'walker' ? new Worker(new URL('./walker.js', import.meta.url), { type: 'module' }) : name === 'split' ? new Worker(new URL('./split.js', import.meta.url), { type: 'module' }) : new Worker(new URL('./reader.js', import.meta.url), { type: 'module' });
  if (!texts.has(name)) texts.set(name, fetch(at[name]()).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }).then((t) => URL.createObjectURL(new Blob([t.replace(/\bexport (?=(?:async )?(?:function|const|class) )/g, '')], { type: 'text/javascript' }))));
  return new Worker(await texts.get(name)); }
