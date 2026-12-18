/**
 * The widget format a chat model writes inside its answer, as a ```widget fenced JSON block. Model output is
 * untrusted: validateWidget accepts only the shapes below (no unknown key anywhere), caps every string, list and the
 * whole block, refuses markup and script-looking text, accepts only signed proxy tokens for image bytes, and compiles calculator
 * formulas with the formula language (formula.mjs), never as JavaScript. What passes is a fresh plain copy; the
 * renderer (render.mjs) then builds it with text nodes only.
 *
 * Types: card / stat (title, big numbers, check list), bars (one bar chart), stack (stacked bar + legend),
 * graph (a small tree or knowledge graph), tiles (architecture or pipeline rows joined by arrows), table,
 * images (pictures with licence and source), calculator (inputs, chips, radio, computed outputs).
 */
import {compileFormula} from './formula.mjs';

export const MAX_WIDGET_CHARS = 12_000;
export const WIDGET_TYPES = ['card', 'stat', 'bars', 'stack', 'graph', 'tiles', 'table', 'images', 'calculator'];
export const TILE_ICONS = ['bot', 'user', 'server', 'database', 'cloud', 'phone', 'laptop', 'globe', 'github', 'video',
  'voice', 'doc', 'search', 'graph', 'chip', 'lock', 'money', 'chart', 'sort', 'storage', 'mail', 'gear', 'image', 'code'];
export const OUTPUT_FORMATS = ['number', 'bytes', 'usd', 'percent', 'duration'];

const SHORT = 120;   // labels, titles, values
const LONG = 400;    // a subtitle, note or body
export const IMAGE_TOKEN = /^[A-Za-z0-9_-]{20,3000}\.[A-Za-z0-9_-]{43}$/;
const ID = /^[a-z][a-z0-9_]{0,23}$/;
// Defence in depth: the renderer never parses markup, but nothing that looks like it gets that far either.
const HOSTILE = /<\s*\/?\s*(script|iframe|object|embed|style|img|svg|link|meta|a|form|input)\b|javascript:|vbscript:|data:\s*text\/html|\bon[a-z]+\s*=/i;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u2028\u2029]/;

class Invalid extends Error {}
const fail = (path, message) => { throw new Invalid(`${path}: ${message}`); };

function text(value, path, max = SHORT) {
  if (typeof value !== 'string') fail(path, 'must be text');
  if (value.length > max) fail(path, `longer than ${max} characters`);
  if (CONTROL.test(value)) fail(path, 'control character');
  if (HOSTILE.test(value)) fail(path, 'markup or script is not allowed');
  return value;
}
function number(value, path, {min = -1e15, max = 1e15} = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'must be a finite number');
  if (value < min || value > max) fail(path, `must be between ${min} and ${max}`);
  return value;
}
function bool(value, path) {
  if (typeof value !== 'boolean') fail(path, 'must be true or false');
  return value;
}
function oneOf(choices) {
  return (value, path) => { if (!choices.includes(value)) fail(path, `must be one of ${choices.join(', ')}`); return value; };
}
function id(value, path) {
  if (typeof value !== 'string' || !ID.test(value)) fail(path, 'must be a short lowercase id');
  return value;
}
function cell(value, path) {
  return typeof value === 'number' ? number(value, path) : text(value, path);
}
/** https only, no credentials, no odd port, a real host name; the proxy re-checks where it resolves. */
export function httpsUrl(value, path = 'url') {
  text(value, path, 2048);
  let url;
  try { url = new URL(value); } catch { return fail(path, 'must be an https URL'); }
  if (url.protocol !== 'https:' || !value.startsWith('https://') || url.username || url.password || url.port || !url.hostname.includes('.')) {
    fail(path, 'must be an https URL');
  }
  return url.href;
}
const optional = check => Object.assign((value, path) => check(value, path), {optional: true});
const long = (value, path) => text(value, path, LONG);

function list(check, {min = 1, max}) {
  return (value, path) => {
    if (!Array.isArray(value)) fail(path, 'must be a list');
    if (value.length < min || value.length > max) fail(path, `must have ${min}-${max} items`);
    return value.map((item, index) => check(item, `${path}[${index}]`));
  };
}
function shape(fields) {
  return (value, path) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
      fail(path, 'must be an object');
    }
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string' || !Object.hasOwn(fields, key)) fail(path, `unknown field ${String(key)}`);
    }
    const out = {};
    for (const [key, check] of Object.entries(fields)) {
      if (!Object.hasOwn(value, key) || value[key] === undefined) {
        if (!check.optional) fail(path, `missing ${key}`);
        continue;
      }
      out[key] = check(value[key], `${path}.${key}`);
    }
    return out;
  };
}

const head = {title: optional(text), subtitle: optional(long), note: optional(long)};
function imageToken(value, path) {
  if (typeof value !== 'string' || !IMAGE_TOKEN.test(value)) fail(path, 'must be an image proxy token');
  return value;
}
const integer = (value, path, bounds) => {
  number(value, path, bounds);
  if (!Number.isInteger(value)) fail(path, 'must be a whole number');
  return value;
};
const option = shape({label: text, value: number});

const SPECS = {
  card: shape({type: text, eyebrow: optional(text), ...head, body: optional(long),
    items: optional(list(shape({label: text, value: text, detail: optional(text)}), {max: 8})),
    checks: optional(list(text, {max: 8}))}),
  bars: shape({type: text, ...head, unit: optional(text), better: optional(oneOf(['higher', 'lower'])),
    items: list(shape({label: text, value: number, highlight: optional(bool)}), {max: 12})}),
  stack: shape({type: text, ...head, total: optional(text), unit: optional(text),
    items: list(shape({label: (v, p) => text(v, p), value: (v, p) => number(v, p, {min: 0})}), {max: 8})}),
  graph: shape({type: text, ...head,
    nodes: list(shape({id, label: text, level: optional((v, p) => integer(v, p, {min: 0, max: 5}))}), {max: 16}),
    edges: list(list(id, {min: 2, max: 2}), {min: 0, max: 32})}),
  tiles: shape({type: text, ...head, arrows: optional(bool),
    rows: list(shape({tiles: list(shape({label: text, detail: optional(long), icon: optional(oneOf(TILE_ICONS)),
      emphasis: optional(bool)}), {max: 4})}), {max: 6})}),
  table: shape({type: text, ...head, columns: list(text, {min: 2, max: 6}), rows: list(list(cell, {min: 2, max: 6}), {max: 20}),
    highlight: optional((v, p) => integer(v, p, {min: 0, max: 5}))}),
  images: shape({type: text, ...head, items: list(shape({token: imageToken, alt: text, source_url: httpsUrl, license: text,
    creator: optional(text), title: optional(text)}), {max: 6})}),
  calculator: shape({type: text, ...head,
    inputs: list(shape({id, label: text, kind: oneOf(['chips', 'radio', 'number']), default: number,
      options: optional(list(option, {min: 2, max: 6})), min: optional(number), max: optional(number),
      step: optional((v, p) => number(v, p, {min: 0})), unit: optional(text)}), {max: 6}),
    outputs: list(shape({id, label: text, formula: (v, p) => text(v, p, 200), format: optional(oneOf(OUTPUT_FORMATS)),
      unit: optional(text), decimals: optional((v, p) => integer(v, p, {min: 0, max: 6}))}), {max: 6}),
    compare: optional(shape({output: id, over: id}))}),
};
SPECS.stat = SPECS.card;

function checkCrossReferences(widget) {
  if (widget.type === 'graph') {
    const ids = new Set();
    widget.nodes.forEach((node, index) => { if (ids.has(node.id)) fail(`graph.nodes[${index}]`, 'duplicate id'); ids.add(node.id); });
    widget.edges.forEach(([from, to], index) => {
      if (!ids.has(from) || !ids.has(to)) fail(`graph.edges[${index}]`, 'names a node that does not exist');
    });
  }
  if (widget.type === 'table') {
    if (widget.highlight >= widget.columns.length) fail('table.highlight', 'column does not exist');
    widget.rows.forEach((row, index) => { if (row.length !== widget.columns.length) fail(`table.rows[${index}]`, 'wrong number of cells'); });
  }
  if (widget.type === 'calculator') {
    const names = [];
    for (const [index, input] of widget.inputs.entries()) {
      const path = `calculator.inputs[${index}]`;
      if (names.includes(input.id)) fail(path, 'duplicate id');
      if (input.kind === 'number') {
        if (input.options) fail(path, 'a number input has no options');
        if (input.step === 0) fail(path, 'step must be positive');
        if (input.min !== undefined && input.max !== undefined && input.min > input.max) fail(path, 'min is above max');
        if ((input.min !== undefined && input.default < input.min) || (input.max !== undefined && input.default > input.max)) {
          fail(path, 'default is outside min and max');
        }
      } else {
        if (!input.options) fail(path, 'chips and radio need options');
        if (new Set(input.options.map(option => option.value)).size !== input.options.length) fail(path, 'option values must be unique');
        if (!input.options.some(option => option.value === input.default)) fail(path, 'default must be one of the options');
      }
      names.push(input.id);
    }
    for (const [index, output] of widget.outputs.entries()) {
      const path = `calculator.outputs[${index}]`;
      if (names.includes(output.id)) fail(path, 'duplicate id');
      try { compileFormula(output.formula, names); } catch (error) { fail(path, error.message); }
      names.push(output.id);
    }
    if (widget.compare) {
      const over = widget.inputs.find(input => input.id === widget.compare.over);
      if (!over || !over.options) fail('calculator.compare', 'over must name a chips or radio input');
      if (!widget.outputs.some(output => output.id === widget.compare.output)) fail('calculator.compare', 'output must name an output');
    }
  }
}

/** {ok: true, widget} with a fresh validated copy, or {ok: false, error} naming the first problem. */
export function validateWidget(value) {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('widget', 'must be an object');
    let size;
    try { size = JSON.stringify(value).length; } catch { fail('widget', 'must be plain JSON'); }
    if (size > MAX_WIDGET_CHARS) fail('widget', `larger than ${MAX_WIDGET_CHARS} characters`);
    if (!Object.hasOwn(value, 'type') || !Object.hasOwn(SPECS, value.type)) fail('widget.type', `must be one of ${WIDGET_TYPES.join(', ')}`);
    const widget = SPECS[value.type](value, value.type);
    checkCrossReferences(widget);
    return {ok: true, widget};
  } catch (error) {
    if (error instanceof Invalid) return {ok: false, error: error.message};
    return {ok: false, error: 'widget: could not be read'};
  }
}
