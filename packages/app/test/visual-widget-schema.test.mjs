// Pinned with public/visual-widgets/PINNED from rhobear-builds/cloud/test/widgets-schema.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import {compileFormula} from '../public/visual-widgets/formula.mjs';
import {validateWidget, MAX_WIDGET_CHARS} from '../public/visual-widgets/schema.mjs';
import {splitAnswer} from '../public/visual-widgets/parse.mjs';
import {computeCalculator, formatValue} from '../public/visual-widgets/calc.mjs';

// ---- the formula language: numbers, declared names, + - * / % ^, parentheses, a few named functions ----
test('formula: precedence, power, unary minus and functions', () => {
  const f = compileFormula('a * b ^ 2 + -c / 4 + max(1, round(2.6)) % 2', ['a', 'b', 'c']);
  assert.equal(f.evaluate({a: 2, b: 3, c: 8}), 2 * 9 - 2 + (3 % 2));
  assert.equal(compileFormula('(1 + 2) * 3', []).evaluate({}), 9);
  assert.equal(compileFormula('2 ^ 3 ^ 2', []).evaluate({}), 512); // right-associative
  assert.equal(compileFormula('sqrt(16) + abs(-2) + floor(1.9) + ceil(1.1) + min(4, 3)', []).evaluate({}), 4 + 2 + 1 + 2 + 3);
});

test('formula: the storage calculator from the reference screenshot', () => {
  const f = compileFormula('passages * dims * bytes', ['passages', 'dims', 'bytes']);
  assert.equal(f.evaluate({passages: 100000, dims: 384, bytes: 4}), 153_600_000);
});

test('formula: refuses anything that is not the little language', () => {
  for (const bad of ['alert(1)', 'constructor', 'a.b', 'a[0]', 'x => x', 'a = 1', '"s"', '`t`', 'this', '1;2', 'unknown + 1',
    'max(', '1 +', ')', 'a b', '__proto__', 'Math.max(1)', 'eval("1")', 'pow(1)', '1'.repeat(300)]) {
    assert.throws(() => compileFormula(bad, ['a', 'x']), /formula/, bad);
  }
});

test('formula: deep nesting is refused, not a stack overflow', () => {
  assert.throws(() => compileFormula('('.repeat(60) + '1' + ')'.repeat(60), []), /formula/);
});

test('formula: division by zero is not a number, never a crash', () => {
  assert.ok(Number.isNaN(compileFormula('1 / a', ['a']).evaluate({a: 0})));
});

// ---- the widget schema ----
const calculator = {
  type: 'calculator', title: 'Semantic memory storage calculator',
  subtitle: 'Adjust the number of indexed passages and their numerical representation.',
  inputs: [
    {id: 'passages', label: 'Indexed passages', kind: 'chips', default: 100000,
      options: [{label: '10K', value: 10000}, {label: '100K', value: 100000}, {label: '1M', value: 1000000}]},
    {id: 'dims', label: 'Embedding dimensions', kind: 'chips', default: 384,
      options: [{label: '384', value: 384}, {label: '768', value: 768}, {label: '1024', value: 1024}]},
    {id: 'bytes', label: 'Numerical precision', kind: 'radio', default: 4,
      options: [{label: 'INT8: 1 byte per dimension', value: 1}, {label: 'FP16: 2 bytes', value: 2}, {label: 'FP32: 4 bytes', value: 4}]},
  ],
  outputs: [{id: 'raw', label: 'Raw vector storage', formula: 'passages * dims * bytes', format: 'bytes'}],
  compare: {output: 'raw', over: 'bytes'},
};

test('schema: every widget type in its good shape passes', () => {
  const good = [
    {type: 'stat', eyebrow: 'Proposed model', title: 'CAPTURD Director',
      items: [{label: 'Target model size', value: '0.5-3B', detail: 'Parameters'}], checks: ['Select product moments'], note: 'Targets, not measured.'},
    {type: 'card', title: 'One fact', body: 'Plain words.'},
    {type: 'bars', title: 'Reranking quality', subtitle: 'NanoBEIR', better: 'higher',
      items: [{label: 'Hindsight 114M', value: 71.3, highlight: true}, {label: 'BGE Base', value: 61.4}]},
    {type: 'stack', title: 'Memory budget', unit: 'MiB', items: [{label: 'Embedding', value: 64}, {label: 'Headroom', value: 128}]},
    {type: 'graph', nodes: [{id: 'root', label: 'RHOBEAR'}, {id: 'api', label: 'API pricing'}], edges: [['root', 'api']]},
    {type: 'tiles', rows: [{tiles: [{label: 'Codex', icon: 'bot'}, {label: 'Claude', icon: 'bot'}]},
      {tiles: [{label: 'Service', detail: 'One process', emphasis: true}]}], arrows: true},
    {type: 'table', columns: ['Plan', 'Price'], rows: [['Starter', '$8.99'], ['Plus', 59]], highlight: 1},
    {type: 'images', items: [{token: `${'a'.repeat(32)}.${'b'.repeat(43)}`, alt: 'A board', source_url: 'https://commons.wikimedia.org/wiki/File:A.jpg',
      license: 'CC BY-SA 4.0', creator: 'Ann'}]},
    calculator,
  ];

  for (const widget of good) {
    const result = validateWidget(widget);
    assert.equal(result.ok, true, `${widget.type}: ${result.error}`);
  }
});

test('schema: unknown types, unknown keys and wrong kinds are refused', () => {
  const bad = [
    null, [], 'x', {}, {type: 'iframe'},
    {type: 'card', title: 'x', html: '<b>x</b>'},
    {type: 'card', title: 'x', onclick: 'alert(1)'},
    {type: 'bars', items: [{label: 'a', value: '71'}]},
    {type: 'bars', items: [{label: 'a', value: Infinity}]},
    {type: 'bars', items: []},
    {type: 'stack', items: [{label: 'a', value: -1}]},
    {type: 'graph', nodes: [{id: 'a', label: 'A'}], edges: [['a', 'ghost']]},
    {type: 'table', columns: ['a', 'b'], rows: [['1', '2', '3']]},
    {type: 'tiles', rows: [{tiles: [{label: 'x', icon: 'skull-and-crossbones'}]}]},
    {...calculator, outputs: [{id: 'raw', label: 'r', formula: 'fetch(1)'}]},
    {...calculator, outputs: [{id: 'raw', label: 'r', formula: 'nope * 2'}]},
    {...calculator, inputs: [{...calculator.inputs[0], default: 5}]},
    {...calculator, compare: {output: 'raw', over: 'ghost'}},
  ];

  for (const widget of bad) assert.equal(validateWidget(widget).ok, false, JSON.stringify(widget));
});

test('schema: oversized widgets are refused', () => {
  const many = Array.from({length: 40}, (_, i) => ({label: `b${i}`, value: i}));
  assert.equal(validateWidget({type: 'bars', items: many}).ok, false);
  assert.equal(validateWidget({type: 'card', title: 'x'.repeat(500)}).ok, false);
  const huge = {type: 'card', title: 't', body: 'y'.repeat(MAX_WIDGET_CHARS)};
  assert.equal(validateWidget(huge).ok, false);
  const deep = {type: 'card', title: 't'};
  let cursor = deep;

  for (let i = 0; i < 50; i += 1) { cursor.items = [{label: 'l', value: 'v'}]; cursor = cursor.items[0]; }

  assert.equal(validateWidget(deep).ok, false);
});

test('schema: script and URL injection are refused', () => {
  const injections = [
    {type: 'card', title: '<script>alert(1)</script>'},
    {type: 'card', title: 'x', body: '<img src=x onerror=alert(1)>'},
    {type: 'card', title: 'x', body: 'click javascript:alert(1)'},
    {type: 'images', items: [{token: 'javascript:alert(1)', alt: 'a', source_url: 'https://a.example/', license: 'CC0'}]},
    {type: 'images', items: [{token: 'http://a.example/x.png', alt: 'a', source_url: 'https://a.example/', license: 'CC0'}]},
    {type: 'images', items: [{token: 'data:image/svg+xml;base64,PHN2Zz4=', alt: 'a', source_url: 'https://a.example/', license: 'CC0'}]},
    {type: 'images', items: [{token: 'https://user:pw@a.example/x.png', alt: 'a', source_url: 'https://a.example/', license: 'CC0'}]},
    {type: 'images', items: [{token: `${'a'.repeat(32)}.${'b'.repeat(43)}`, alt: 'a', source_url: 'vbscript:x', license: 'CC0'}]},
    {type: 'images', items: [{token: '//evil.example/x.png', alt: 'a', source_url: 'https://a.example/', license: 'CC0'}]},
    {type: 'card', title: 'x', ['__proto__']: {polluted: true}},
    JSON.parse('{"type":"card","title":"x","__proto__":{"polluted":true}}'),
    {type: 'card', title: 'bad\u0000char'},
  ];

  for (const widget of injections) assert.equal(validateWidget(widget).ok, false, JSON.stringify(widget));
  assert.equal({}.polluted, undefined);
});

test('schema: the validated widget is a fresh copy, not the model\'s object', () => {
  const input = {type: 'card', title: 'x'};
  const {widget} = validateWidget(input);
  assert.notEqual(widget, input);
  assert.deepEqual(widget, input);
});

// ---- the calculator ----
test('calculator: computes outputs from defaults and from changed inputs', () => {
  const {widget} = validateWidget(calculator);
  assert.equal(computeCalculator(widget).raw, 153_600_000);
  assert.equal(computeCalculator(widget, {bytes: 1}).raw, 38_400_000);
  assert.equal(computeCalculator(widget, {passages: 1000000, dims: 1024, bytes: 2}).raw, 2_048_000_000);
});

test('calculator: an output may use an earlier output; a later one may not', () => {
  const ok = validateWidget({...calculator, outputs: [
    {id: 'raw', label: 'Raw', formula: 'passages * dims * bytes', format: 'bytes'},
    {id: 'indexed', label: 'With HNSW index', formula: 'raw * 1.5', format: 'bytes'}]});

  assert.equal(ok.ok, true, ok.error);
  assert.equal(computeCalculator(ok.widget).indexed, 230_400_000);

  const later = validateWidget({...calculator, outputs: [
    {id: 'a', label: 'A', formula: 'b * 2'}, {id: 'b', label: 'B', formula: 'passages'}]});

  assert.equal(later.ok, false);
});

test('calculator: a number input is clamped to its declared range', () => {
  const {widget} = validateWidget({type: 'calculator', title: 'Monthly cost',
    inputs: [{id: 'users', label: 'Users', kind: 'number', default: 10, min: 1, max: 1000}],
    outputs: [{id: 'cost', label: 'Cost', formula: 'users * 0.09', format: 'usd'}]});

  assert.equal(computeCalculator(widget, {users: 1e9}).cost, 90);
  assert.equal(formatValue(computeCalculator(widget, {users: 'x'}).cost, {format: 'usd'}), '$0.90');
});

test('format: bytes, usd, percent, duration and plain numbers', () => {
  assert.equal(formatValue(153_600_000, {format: 'bytes'}), '153.6 MB');
  assert.equal(formatValue(38_400_000, {format: 'bytes'}), '38.4 MB');
  assert.equal(formatValue(2_048_000_000, {format: 'bytes'}), '2.05 GB');
  assert.equal(formatValue(512, {format: 'bytes'}), '512 B');
  assert.equal(formatValue(1234.5, {format: 'usd'}), '$1,234.50');
  assert.equal(formatValue(0.125, {format: 'percent'}), '12.5%');
  assert.equal(formatValue(1.46, {format: 'duration'}), '1.46 s');
  assert.equal(formatValue(0.092, {format: 'duration'}), '92 ms');
  assert.equal(formatValue(1500000, {unit: 'tokens'}), '1,500,000 tokens');
  assert.equal(formatValue(NaN, {}), '—');
});

// ---- finding widgets in an answer ----
test('split: text and widget fences, in order', () => {
  const answer = 'Here is the budget.\n\n```widget\n{"type":"card","title":"768 MiB"}\n```\n\nThat is it.';
  const parts = splitAnswer(answer);
  assert.deepEqual(parts.map(p => p.kind), ['text', 'widget', 'text']);
  assert.equal(parts[1].widget.title, '768 MiB');
  assert.equal(parts[0].text.trim(), 'Here is the budget.');
});

test('split: a bad widget becomes a quiet notice; other code fences stay text', () => {
  const parts = splitAnswer('a\n```widget\n{"type":"card","title":"<script>"}\n```\n```js\nlet x = 1\n```');
  assert.deepEqual(parts.map(p => p.kind), ['text', 'invalid', 'text']);
  assert.match(parts[2].text, /```js/);
  assert.deepEqual(splitAnswer('```widget\nnot json\n```').map(p => p.kind), ['invalid']);
});

test('split: an unclosed widget fence while streaming is pending, not shown as raw JSON', () => {
  assert.deepEqual(splitAnswer('Look:\n```widget\n{"type":"ca').map(p => p.kind), ['text', 'pending']);
});

test('split: too many widgets in one answer: the extra ones are refused', () => {
  const one = '```widget\n{"type":"card","title":"x"}\n```\n';
  const parts = splitAnswer(one.repeat(12));
  assert.equal(parts.filter(p => p.kind === 'widget').length, 8);
  assert.equal(parts.filter(p => p.kind === 'invalid').length, 4);
});
