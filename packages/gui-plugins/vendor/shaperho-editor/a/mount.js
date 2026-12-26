// The door for other apps: the whole editor inside one element. It lives in a shadow root, so its look and its names never
// meet the app's, and several fit on one page. Keys, drops and pastes are heard inside the element only.
//
//   const it = mount(element, { bytes, name, theme: 'light' | 'dark', background: false, tools: true,
//     onChange, save, onPick, onError, worker, download });
//   download: false takes the Save button away, for an app that keeps the file itself;
//   printer: false takes "Send to my printer" away, for an app with a way of its own. Nothing is picked at opening.
//   it.parts(); it.apply(changes); it.held();   and without a screen: read(bytes, name), write(parts)
//   In the 3MF a part's id is the partnumber of its <object>.
//   worker: (name) => a Worker for reader.js or walker.js, only if this app cannot start them itself.
//   await it.ready;  await it.export() -> Uint8Array (3MF);  it.setTheme('dark');  it.setTools(false);  it.dispose();
import { edit } from './editor.js';
import { css, html } from './markup.js';
import { read, write } from './parts.js';
export { read, write };
export function mount(element, { bytes, name = 'model.3mf', theme = 'light', background = false, tools = true, onChange, save, onPick, onError, worker, download = true, printer = true, saveMoving } = {}) {
  const box = document.createElement('div'); box.style.cssText = 'height:100%;width:100%;min-width:0'; element.append(box);
  const root = box.attachShadow({ mode: 'open' }); root.innerHTML = `<style>${css}</style>${html}`; const room = root.querySelector('.room'); room.tabIndex = -1; room.style.outline = '0'; room.classList.toggle('clear', !background);
  let ed, gone = false, want = tools, quiet = true; const setTheme = (t) => { room.dataset.theme = t === 'dark' ? 'dark' : 'light'; ed?.night(t === 'dark'); }; setTheme(theme);
  const alive = () => { if (gone || !ed) throw new Error(gone ? 'This editor is closed.' : 'This editor is not ready yet: await ready first.'); };
  /** A 3MF, STL or OBJ comes in part by part, so that every part keeps its id; a GLB comes with its picture. */
  const open = async () => { const at = ed; if (new TextDecoder().decode(bytes.subarray(0, 4)) === 'glTF' || /\.(glb|gltf|zip)$/i.test(name)) return at.files.bring([new File([bytes], name)], null, true); let list; try { list = await read(bytes, name, worker); } catch (e) { onError?.(e.message); throw e; } if (gone) return; at.door.frame(list); at.door.apply(list.map((part) => ({ type: 'add', part })), true); };
  const ready = (async () => { const e = await edit(root, { tools, onChange, save, onError, worker, download, printer, saveMoving, onPick: (list) => quiet || onPick?.(list) }); if (gone) { e.dispose(); return; } ed = e; ed.night(room.dataset.theme === 'dark'); ed.tools(want); if (bytes) await open(); if (!gone) { ed.pick(null); ed.look(ed.parts); ed.settled(); quiet = false; } })(); ready.catch(() => {});
  return { ready, element: box, setTheme,
    async export() { alive(); return write(ed.door.parts()); },
    /** The parts as they are now. */
    parts() { alive(); return ed.door.parts(); },
    /** Shows what somebody else changed: outside the person's undo, with a short glow. */
    apply(changes) { alive(); if (changes.length) ed.door.apply(changes); },
    /** A part, a brush, an arrow or a slider is in the person's hand right now. */
    held() { return !!ed?.held(); },
    setTools(v) { want = !!v; ed?.tools(want); },
    dispose() { if (gone) return; gone = true; ed?.dispose(); box.remove(); } };
}
