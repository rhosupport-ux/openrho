import {formatValue, prepareCalculator} from './calc.mjs';
import {validateWidget} from './schema.mjs';

let radioGroup = 0;
let graphCount = 0;

function element(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.filter(child => child != null));
  return node;
}

const optionalText = (tag, style, value) => value ? element(tag, style, value) : null;
const metric = (label, value, detail) => element('div', 'vw-metric',
  element('dt', '', label), element('dd', '', value), optionalText('dd', 'vw-muted', detail));

function stat(widget) {
  const content = element('div', 'vw-flow', optionalText('p', '', widget.body));
  if (widget.items) content.append(element('dl', 'vw-grid', ...widget.items.map(item => metric(item.label, item.value, item.detail))));
  if (widget.checks) content.append(element('ul', 'vw-list', ...widget.checks.map(check => element('li', '', check))));
  return content;
}

function track(parts) {
  const bar = element('div', 'vw-track', ...parts.map(({width, shade}) => {
    const part = element('span', 'vw-segment');
    part.style.flexBasis = `${width}%`;
    part.dataset.shade = String(shade);
    return part;
  }));
  bar.setAttribute('aria-hidden', 'true');
  return bar;
}

function bars(widget) {
  const low = Math.min(0, ...widget.items.map(item => item.value));
  const high = Math.max(0, ...widget.items.map(item => item.value));
  const range = high - low || 1;
  const rows = widget.items.map(item => {
    const left = Math.min(0, item.value) - low;
    const value = formatValue(item.value, widget);
    return element('li', 'vw-flow', element('div', 'vw-line', element('span', '', item.label), element('strong', '', value)),
      track([{width: left / range * 100, shade: 'empty'}, {width: Math.abs(item.value) / range * 100, shade: item.highlight ? 0 : 2}]));
  });
  return element('div', 'vw-flow',
    optionalText('p', 'vw-muted', widget.better && (widget.better === 'higher' ? 'Higher is better' : 'Lower is better')),
    element('ul', 'vw-unstyled vw-flow', ...rows));
}

function stack(widget) {
  const sum = widget.items.reduce((total, item) => total + item.value, 0);
  const marker = index => {
    const key = element('span', 'vw-key', String(index + 1));
    key.setAttribute('aria-hidden', 'true');
    key.dataset.shade = String(index);
    return key;
  };
  return element('div', 'vw-flow',
    element('strong', 'vw-total', widget.total || formatValue(sum, widget)),
    track(widget.items.map((item, index) => ({width: sum ? item.value / sum * 100 : 0, shade: index}))),
    element('ol', 'vw-unstyled vw-flow', ...widget.items.map((item, index) =>
      element('li', 'vw-line', element('span', 'vw-key-label', marker(index), item.label), element('strong', '', formatValue(item.value, widget))))));
}

function graph(widget) {
  const edges = widget.edges.filter(([from, to], index, all) =>
    all.findIndex(([a, b]) => a === from && b === to) === index);
  const levels = new Map(widget.nodes.map(node => [node.id, 0]));
  const parents = new Map(widget.nodes.map(node => [node.id, edges.filter(([, to]) => to === node.id).map(([from]) => from)]));
  const pending = new Map([...parents].map(([id, incoming]) => [id, incoming.length]));
  const ready = widget.nodes.filter(node => !pending.get(node.id)).map(node => node.id);
  for (const id of ready) {
    for (const [from, to] of edges) {
      if (from !== id) continue;
      levels.set(to, Math.max(levels.get(to), levels.get(from) + 1));
      pending.set(to, pending.get(to) - 1);
      if (!pending.get(to)) ready.push(to);
    }
  }
  for (const {id, level} of widget.nodes) if (level != null) levels.set(id, level);

  const points = new Map();
  const levelsInUse = [...new Set(levels.values())].sort((a, b) => a - b);
  const rows = levelsInUse.map((level, row) => {
    const position = id => {
      const connected = parents.get(id).map(parent => points.get(parent)).filter(point => point?.row === row - 1);
      return connected.length ? connected.reduce((sum, point) => sum + point.column, 0) / connected.length : Infinity;
    };
    const nodes = widget.nodes.filter(node => levels.get(node.id) === level).sort((a, b) => position(a.id) - position(b.id));
    const layer = element('div', 'vw-graph-layer', ...nodes.map(({id, label}, column) => {
      const tile = element('div', 'vw-tile', label);
      points.set(id, {tile, column, row});
      return tile;
    }));
    layer.style.setProperty('--vw-columns', String(nodes.length));
    return layer;
  });

  // Long, backward and crossing connections remain available as labeled relationships.
  const drawn = [], other = [];
  for (const [from, to] of edges) {
    const a = points.get(from), b = points.get(to);
    const crossing = drawn.some(([p, q]) => p.row === a.row && (p.column - a.column) * (q.column - b.column) < 0);
    if (b.row === a.row + 1 && !crossing) drawn.push([a, b]);
    else other.push([a, b]);
  }

  const graphic = (tag, attributes = {}) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
  };
  const id = `vw-arrow-${++graphCount}`;
  const arrow = graphic('marker', {id, viewBox: '0 0 6 6', markerWidth: 4, markerHeight: 4, refX: 6, refY: 3, orient: 'auto'});
  arrow.append(graphic('path', {d: 'M 0 0 L 6 3 L 0 6 Z'}));
  const defs = graphic('defs');
  defs.append(arrow);
  const lines = graphic('g');
  const svg = graphic('svg', {'aria-hidden': 'true', class: 'vw-edges'});
  svg.append(defs, lines);
  const chart = element('div', 'vw-graph', svg, ...rows);
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => {
      if (!chart.isConnected) { observer.disconnect(); return; }
      const bounds = chart.getBoundingClientRect();
      const anchors = new Map([...points.values()].map(point => [point, point.tile.getBoundingClientRect()]));
      lines.replaceChildren(...drawn.map(([from, to]) => {
        const a = anchors.get(from), b = anchors.get(to);
        const port = (point, peer, outgoing) => {
          const index = outgoing ? 0 : 1;
          const neighbors = drawn.filter(edge => edge[index] === point).map(edge => edge[1 - index]).sort((p, q) => p.column - q.column);
          const box = anchors.get(point);
          return box.left - bounds.left + box.width * (1 + neighbors.indexOf(peer)) / (1 + neighbors.length);
        };
        return graphic('line', {x1: port(from, to, true), y1: a.bottom - bounds.top,
          x2: port(to, from, false), y2: b.top - bounds.top, 'marker-end': `url(#${id})`});
      }));
    });
    observer.observe(chart);
  }
  const descriptions = pairs => element('ul', 'vw-list', ...pairs.map(([a, b]) =>
    element('li', '', `${a.tile.textContent} → ${b.tile.textContent}`)));
  const extra = other.length ? element('div', 'vw-flow', element('strong', '', 'Other connections'), descriptions(other)) : null;
  const details = drawn.length ? element('details', '', element('summary', '', 'Connections'), descriptions(drawn)) : null;
  return element('div', 'vw-flow', chart, extra, details);
}

function tiles(widget) {
  const flow = element('div', 'vw-flow');
  widget.rows.forEach((row, index) => {
    if (index && widget.arrows) {
      const arrow = element('div', 'vw-arrow', '↓');
      arrow.setAttribute('aria-label', 'then');
      flow.append(arrow);
    }
    flow.append(element('div', 'vw-tiles', ...row.tiles.map(tile => {
      const node = element('div', 'vw-tile', element('strong', '', tile.label), optionalText('span', 'vw-muted', tile.detail));
      if (tile.emphasis) node.dataset.emphasis = 'true';
      return node;
    })));
  });
  return flow;
}

function comparison(widget) {
  const column = label => {
    const th = element('th', '', label);
    th.scope = 'col';
    return th;
  };
  const row = (cells, cell) => element('tr', '', ...cells.map((value, index) => {
    const node = cell(String(value));
    if (index === widget.highlight) node.dataset.emphasis = 'true';
    return node;
  }));
  const overflow = element('div', 'rb-scroll vw-scroll', element('table', 'rb-table',
    element('thead', '', row(widget.columns, column)),
    element('tbody', '', ...widget.rows.map(cells => row(cells, value => element('td', '', value))))));
  overflow.tabIndex = 0;
  overflow.setAttribute('role', 'region');
  overflow.setAttribute('aria-label', widget.title || 'Comparison table');
  return overflow;
}

function pictures(widget, assetBase, openSource) {
  return element('div', 'vw-images', ...widget.items.map(item => {
    const img = element('img', '');
    img.alt = item.alt;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.src = new URL(`image/${item.token}`, assetBase).href;
    const link = element('a', '', item.title || 'Source');
    link.href = item.source_url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    if (openSource) link.addEventListener('click', event => { event.preventDefault(); openSource(item.source_url); });
    const caption = element('figcaption', 'vw-flow', link, element('span', 'vw-muted',
      [item.creator, item.license].filter(Boolean).join(' · ')));
    const figure = element('figure', 'vw-flow', img, caption);
    img.addEventListener('error', () => img.replaceWith(element('p', 'vw-muted', 'Thumbnail unavailable')));
    return figure;
  }));
}

function calculator(widget) {
  const compute = prepareCalculator(widget);
  const overrides = Object.fromEntries(widget.inputs.map(input => [input.id, input.default]));
  const controls = element('div', 'vw-flow');
  const results = element('dl', 'vw-grid');
  results.setAttribute('aria-live', 'polite');
  const update = () => {
    const values = compute(overrides);
    results.replaceChildren(...widget.outputs.map(output => metric(output.label, formatValue(values[output.id], output))));
    const compare = widget.compare;
    if (compare) {
      const input = widget.inputs.find(item => item.id === compare.over);
      const output = widget.outputs.find(item => item.id === compare.output);
      const alternatives = input.options.map(option => ({label: option.label, value: compute({...overrides, [input.id]: option.value})[output.id]}));
      results.append(element('div', 'vw-flow', element('dt', '', output.label),
        ...alternatives.map(item => element('dd', 'vw-line', element('span', '', item.label), element('strong', '', formatValue(item.value, output))))));
    }
  };
  for (const input of widget.inputs) {
    if (input.kind === 'number') {
      const field = element('input', 'rb-input');
      field.type = 'number';
      field.value = String(input.default);
      field.step = String(input.step ?? 'any');
      if (input.min != null) field.min = String(input.min);
      if (input.max != null) field.max = String(input.max);
      field.addEventListener('input', () => { overrides[input.id] = field.valueAsNumber; update(); });
      controls.append(element('label', 'vw-flow', element('span', '', input.unit ? `${input.label} (${input.unit})` : input.label), field));
      continue;
    }
    const group = `vw-choice-${++radioGroup}`;
    const options = input.options.map(option => {
      const field = element('input', '');
      field.type = 'radio';
      field.name = group;
      field.checked = option.value === input.default;
      field.addEventListener('change', () => { overrides[input.id] = option.value; update(); });
      return element('label', input.kind === 'chips' ? 'vw-chip' : 'vw-radio', field, element('span', '', option.label));
    });
    controls.append(element('fieldset', 'vw-flow', element('legend', '', input.label),
      element('div', input.kind === 'chips' ? 'vw-choices' : 'vw-radios', ...options)));
  }
  update();
  return element('div', 'vw-flow', controls, results);
}

/** Shared renderer for DOM hosts and WebViews. Widget content is only ever inserted as text. */
export function renderWidget(value, {assetBase = import.meta.url, openSource} = {}) {
  const result = validateWidget(value);
  if (!result.ok) return element('p', 'vw-muted', 'Visual unavailable');
  const widget = result.widget;
  const render = {stat, card: stat, bars, stack, graph, tiles, table: comparison, images: pictures, calculator}[widget.type];
  return element('section', 'rb-card rb-roomy vw-card vw-flow',
    optionalText('p', 'vw-muted', widget.eyebrow), optionalText('h3', '', widget.title),
    optionalText('p', 'vw-muted', widget.subtitle), render(widget, assetBase, openSource),
    optionalText('p', 'vw-muted', widget.note));
}
