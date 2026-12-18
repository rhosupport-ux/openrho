import {frameUrl} from './frame-url.mjs';
import {splitAnswer} from './parse.mjs';
import {renderProse} from './prose.mjs';

export {renderProse, splitAnswer};

const source = new URL('./frame.html', import.meta.url);
const frames = new WeakMap();
if (typeof window !== 'undefined') {
  window.addEventListener('message', event => {
    if (event.data?.type !== 'widget-size') return;
    const registration = frames.get(event.source);
    if (!registration?.origins.has(event.origin)) return;
    const height = event.data.height;
    if (Number.isInteger(height) && height > 0 && height <= 16_000) registration.frame.height = String(height);
  });
}

export function embedWidget(widget, {theme, imageFrame} = {}) {
  const frame = document.createElement('iframe');
  frame.title = widget.title || 'Visual answer';
  frame.dataset.widgetType = widget.type;
  frame.src = frameUrl(widget.type === 'images' && imageFrame ? imageFrame : source, widget, theme);
  frame.referrerPolicy = 'no-referrer';
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  frame.style.cssText = 'display:block;width:100%;border:0';
  frame.height = '100';
  return frame;
}

export function registerWidget(frame) {
  if (!frame?.contentWindow) return;
  const url = new URL(frame.src);
  const origins = new Set([url.origin]);
  // Electron registers oc:// as a standard secure scheme. URL.origin can still be opaque in JS.
  if (url.protocol === 'oc:') origins.add(`oc://${url.host}`);
  frames.set(frame.contentWindow, {frame, origins});
}

/** Optional DOM adapter. The caller owns prose rendering and the surrounding message. */
export function mountVisualAnswer(node, answer, {theme, final = true, prose = renderProse} = {}) {
  const parts = splitAnswer(answer);
  const fragments = parts.map(part => {
    if (part.kind === 'widget') return final ? embedWidget(part.widget, {theme}) : null;
    if (part.kind === 'text') return prose(part.text);
    if (part.kind === 'invalid' || final) return prose('Visual unavailable');
    return null;
  });
  node.replaceChildren(...fragments.filter(Boolean));
  for (const fragment of fragments) if (fragment?.tagName === 'IFRAME') registerWidget(fragment);
}
