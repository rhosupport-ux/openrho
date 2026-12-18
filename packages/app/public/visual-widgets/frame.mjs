import {renderWidget} from './render.mjs';
import {MAX_WIDGET_CHARS} from './schema.mjs';

const root = document.querySelector('main');
const native = window.ReactNativeWebView;
if (location.hash.length <= MAX_WIDGET_CHARS * 12) {
  try {
    const {widget, theme} = JSON.parse(decodeURIComponent(location.hash.slice(1)));
    if (theme === 'light' || theme === 'night') document.documentElement.dataset.theme = theme;
    // The local WebView opens attribution outside the frame, on an explicit tap.
    root.append(renderWidget(widget, {openSource: native ? url => native.postMessage(JSON.stringify({type: 'widget-source', url})) : undefined}));
  } catch { root.textContent = 'Visual unavailable'; }
}
new ResizeObserver(() => {
  const event = {type: 'widget-size', height: Math.ceil(root.getBoundingClientRect().height)};
  if (native) native.postMessage(JSON.stringify(event));
  else if (parent !== window) parent.postMessage(event, '*');
}).observe(root);
