import {compileFormula} from './formula.mjs';

export function prepareCalculator(widget) {
  const names = widget.inputs.map(input => input.id);
  const outputs = widget.outputs.map(output => {
    const formula = compileFormula(output.formula, names);
    names.push(output.id);
    return [output.id, formula];
  });
  return (overrides = {}) => {
    const values = Object.create(null);
    const results = Object.create(null);
    for (const input of widget.inputs) {
      const choice = overrides[input.id];
      let value = input.default;
      if (Number.isFinite(choice)) {
        if (input.kind === 'number') value = Math.max(input.min ?? -1e15, Math.min(input.max ?? 1e15, choice));
        else if (input.options.some(option => option.value === choice)) value = choice;
      }
      values[input.id] = value;
    }
    for (const [id, formula] of outputs) results[id] = values[id] = formula.evaluate(values);
    return results;
  };
}

export function computeCalculator(widget, overrides) {
  return prepareCalculator(widget)(overrides);
}

export function formatValue(value, {format = 'number', decimals, unit} = {}) {
  if (!Number.isFinite(value)) return '—';
  const number = (n, maximumFractionDigits = decimals ?? 2) => new Intl.NumberFormat('en-US', {maximumFractionDigits}).format(n);
  if (format === 'usd') return new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD',
    minimumFractionDigits: decimals ?? 2, maximumFractionDigits: decimals ?? 2}).format(value);
  if (format === 'percent') return new Intl.NumberFormat('en-US', {style: 'percent', maximumFractionDigits: decimals ?? 2}).format(value);
  if (format === 'bytes') {
    const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    let index = 0;
    while (Math.abs(value) >= 1000 && index < units.length - 1) { value /= 1000; index++; }
    return `${number(value)} ${units[index]}`;
  }
  if (format === 'duration') return Math.abs(value) < 1 ? `${number(value * 1000)} ms` : `${number(value)} s`;
  return unit ? `${number(value)} ${unit}` : number(value);
}
