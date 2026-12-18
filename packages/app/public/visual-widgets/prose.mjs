import {Marked} from './vendor/marked.mjs';
import DOMPurify from './vendor/dompurify.mjs';

const escapeHTML = value => value.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const markdown = new Marked({renderer: {
  html: () => '',
  image: ({text}) => escapeHTML(text),
}});

export function renderProse(text) {
  if (!text.trim()) return null;
  const content = DOMPurify.sanitize(markdown.parse(text, {async: false}), {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: ['p', 'a', 'strong', 'em', 'del', 's', 'pre', 'code', 'blockquote', 'ul', 'ol', 'li',
      'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    ALLOWED_ATTR: ['href', 'title', 'start'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
  const block = document.createElement('div');
  block.style.whiteSpace = 'normal';
  block.append(content);
  return block;
}
