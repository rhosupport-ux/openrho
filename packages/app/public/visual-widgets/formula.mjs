/**
 * The calculator widget's formula language. A model writes `passages * dims * bytes`; nothing it writes is ever run
 * as JavaScript. The language is numbers, the names the widget declared, + - * / % ^ (right-associative power),
 * parentheses and a short list of named functions. Anything else is a compile error, so a bad formula refuses the
 * whole widget at validation time instead of failing when someone taps a chip.
 */
const MAX_FORMULA_CHARS = 200;
const MAX_DEPTH = 24;
const FUNCTIONS = {
  min: [1, 8, Math.min], max: [1, 8, Math.max], round: [1, 1, Math.round], floor: [1, 1, Math.floor],
  ceil: [1, 1, Math.ceil], abs: [1, 1, Math.abs], sqrt: [1, 1, Math.sqrt], log10: [1, 1, Math.log10],
  log2: [1, 1, Math.log2], pow: [2, 2, Math.pow],
};
const TOKEN = /\s*(?:(\d+(?:\.\d+)?(?:e[+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\*\*|[-+*/%^(),]))/y;

const refuse = message => { throw new Error(`formula: ${message}`); };

function tokenize(source) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    if (/^\s*$/.test(source.slice(TOKEN.lastIndex))) break;
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) refuse(`unexpected character at ${at}`);
    if (match[1] !== undefined) tokens.push({kind: 'num', value: Number(match[1])});
    else if (match[2] !== undefined) tokens.push({kind: 'name', value: match[2]});
    else tokens.push({kind: 'op', value: match[3] === '**' ? '^' : match[3]});
  }
  return tokens;
}

/** Compiles `source` over the allowed `names`; returns {names, evaluate(values) -> number}. */
export function compileFormula(source, names) {
  if (typeof source !== 'string' || !source.trim() || source.length > MAX_FORMULA_CHARS) refuse('empty or too long');
  const allowed = new Set(names);
  const tokens = tokenize(source);
  const used = new Set();
  let index = 0;
  const peek = () => tokens[index];
  const isOp = value => peek()?.kind === 'op' && peek().value === value;
  const expect = value => { if (!isOp(value)) refuse(`expected ${value}`); index += 1; };

  function expression(depth) {
    if (depth > MAX_DEPTH) refuse('nested too deep');
    let node = term(depth);
    while (isOp('+') || isOp('-')) {
      const op = tokens[index++].value;
      node = {op, left: node, right: term(depth)};
    }
    return node;
  }
  function term(depth) {
    let node = unary(depth);
    while (isOp('*') || isOp('/') || isOp('%')) {
      const op = tokens[index++].value;
      node = {op, left: node, right: unary(depth)};
    }
    return node;
  }
  function unary(depth) {
    if (depth > MAX_DEPTH) refuse('nested too deep');
    if (isOp('-')) { index += 1; return {op: 'neg', arg: unary(depth + 1)}; }
    if (isOp('+')) { index += 1; return unary(depth + 1); }
    const base = atom(depth);
    if (isOp('^')) { index += 1; return {op: '^', left: base, right: unary(depth + 1)}; }
    return base;
  }
  function atom(depth) {
    const token = tokens[index++];
    if (!token) refuse('ends too soon');
    if (token.kind === 'num') {
      if (!Number.isFinite(token.value)) refuse('number out of range');
      return {num: token.value};
    }
    if (token.kind === 'name') {
      if (isOp('(')) {
        const spec = Object.hasOwn(FUNCTIONS, token.value) ? FUNCTIONS[token.value] : undefined;
        if (!spec) refuse(`unknown function ${token.value}`);
        index += 1;
        const args = [expression(depth + 1)];
        while (isOp(',')) { index += 1; args.push(expression(depth + 1)); }
        expect(')');
        if (args.length < spec[0] || args.length > spec[1]) refuse(`${token.value} takes ${spec[0]}-${spec[1]} values`);
        return {fn: spec[2], args};
      }
      if (!allowed.has(token.value)) refuse(`unknown name ${token.value}`);
      used.add(token.value);
      return {name: token.value};
    }
    if (token.value === '(') {
      const node = expression(depth + 1);
      expect(')');
      return node;
    }
    return refuse(`unexpected ${token.value}`);
  }

  const tree = expression(0);
  if (index !== tokens.length) refuse(`unexpected ${tokens[index].value}`);

  function run(node, values) {
    if ('num' in node) return node.num;
    if ('name' in node) return Number(values[node.name]);
    if ('fn' in node) return node.fn(...node.args.map(arg => run(arg, values)));
    if (node.op === 'neg') return -run(node.arg, values);
    const left = run(node.left, values);
    const right = run(node.right, values);
    switch (node.op) {
      case '+': return left + right;
      case '-': return left - right;
      case '*': return left * right;
      case '/': return right === 0 ? NaN : left / right;
      case '%': return right === 0 ? NaN : left % right;
      default: return left ** right;
    }
  }
  return {names: [...used], evaluate: values => run(tree, values)};
}
