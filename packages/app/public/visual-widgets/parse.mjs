import {MAX_WIDGET_CHARS, validateWidget} from './schema.mjs';

// Track ordinary Markdown fences too, so examples inside a code block remain literal.
export function splitAnswer(answer) {
  const parts = [];
  const fences = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?(?:\n|$)/gm;
  let fence, cursor = 0, count = 0;
  const prose = end => { if (end > cursor) parts.push({kind: 'text', text: answer.slice(cursor, end)}); };
  for (const match of answer.matchAll(fences)) {
    const [line, marker, info] = match;
    if (!fence) {
      if (marker[0] === '`' && info.includes('`')) continue;
      const widget = info.trim() === 'widget';
      if (widget) prose(match.index);
      fence = {marker, widget, start: match.index + line.length};
      continue;
    }
    if (marker[0] !== fence.marker[0] || marker.length < fence.marker.length || info.trim()) continue;
    if (fence.widget) {
      let result;
      if (++count <= 8 && match.index - fence.start <= MAX_WIDGET_CHARS) {
        try { result = validateWidget(JSON.parse(answer.slice(fence.start, match.index))); } catch { /* malformed JSON */ }
      }
      parts.push(result?.ok ? {kind: 'widget', widget: result.widget} : {kind: 'invalid'});
      cursor = match.index + line.length;
    }
    fence = undefined;
  }
  if (fence?.widget) parts.push({kind: 'pending'});
  else prose(answer.length);
  return parts;
}
