#!/usr/bin/env node
// The RHOBEAR house-look drift check. Fails (exit 1) when CSS uses a value the tokens should give: a raw colour, a
// spacing, type size, radius, width, duration or blur outside the scale, a gradient behind content, or a breakpoint
// other than 768 and 1024. Reads .css files, <style> blocks and style="" attributes in HTML and JS/TS, and CSS kept
// in JS template strings. No dependencies.
//
//   node drift-check.mjs <file or folder> ...      check everything there
//   node drift-check.mjs --changed origin/main     check only the lines this branch adds (the PR gate)
//
// One line may break a value rule when it says why: /* rb-allow: the printed receipt must be pure black */
// Canonical --rb-* tokens cannot be redefined here. The sole narrow exception is a same-line
// /* rb-token-allow: --rb-radius-m required by the vendor widget contract */ annotation: a real CSS comment,
// placed after its own declaration, naming that exact token with a reason; one comment sanctions one declaration.
// The pinned tokens.css source (or a byte-identical copy) is exempt; a tokens.css that differs is checked like
// any other file. Folder walks skip vendored rhobear-design,
// node_modules, build output and tests. The skill's own assets/ are checked: the look must pass its own rules.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, basename, extname, relative, sep, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCALE = { '--rb-space-1': 4, '--rb-space-2': 8, '--rb-space-3': 12, '--rb-space-4': 16, '--rb-space-5': 20, '--rb-space-6': 24, '--rb-space-7': 32, '--rb-space-8': 48, '--rb-space-9': 64, '--rb-space-10': 96 };
const SIZES = { '--rb-size-xs': 12, '--rb-size-s': 13, '--rb-size-m': 16, '--rb-size-l': 20, '--rb-size-xl': 28, '--rb-size-xxl': 34 };
const RADII = { '--rb-radius-xs': 8, '--rb-radius-s': 12, '--rb-radius-m': 20, '--rb-radius-l': 28 };
const ROLES = '--rb-gutter (page edge), --rb-card-pad (inside a card), --rb-stack (between blocks), --rb-grid-gap (between cards), --rb-section-y (section top and bottom)';
const BREAKPOINTS = { min: [768, 1024], max: [767, 1023] };
const EXTS = new Set(['.css', '.html', '.htm', '.mjs', '.js', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.cache', 'rhobear-design', 'test', 'tests', '__tests__', 'evidence']);
const NAMED = 'white|black|red|green|blue|gray|grey|orange|purple|yellow|pink|silver|navy|teal|maroon|olive|lime|aqua|fuchsia|gold|indigo|violet|brown|beige|crimson|coral|salmon|tomato|khaki|plum|tan|ivory|azure|lavender|turquoise|magenta|cyan';

const pinnedTokenPath = [new URL('../tokens.css', import.meta.url), new URL('../assets/tokens.css', import.meta.url)]
  .map(fileURLToPath).find(existsSync);
if (!pinnedTokenPath) {
  console.error('pinned tokens.css is missing beside the house-look checker');
  process.exit(2);
}
const normalizeNewlines = text => text.replace(/\r\n/g, '\n');
const pinnedTokenText = normalizeNewlines(readFileSync(pinnedTokenPath, 'utf8'));
const canonicalTokenText = pinnedTokenText.replace(/\/\*[\s\S]*?\*\//g, '');
const CANONICAL_TOKENS = new Set([...canonicalTokenText.matchAll(/(--rb-[\w-]+)\s*:/g)].map(m => m[1]));
const isPinnedTokenSource = file => {
  if (resolve(file) === resolve(pinnedTokenPath)) return true;
  try { return normalizeNewlines(readFileSync(file, 'utf8')) === pinnedTokenText; } catch { return false; }
};

const SPACING = /^(margin|padding)(-(top|right|bottom|left|inline|block)(-(start|end))?)?$|^(gap|row-gap|column-gap|grid-gap|grid-row-gap|grid-column-gap|inset(-.+)?|top|right|bottom|left|scroll-padding.*|scroll-margin.*)$/;
const COLOURISH = /^(color|background(-color)?|border(-(top|right|bottom|left))?(-color)?|outline(-color)?|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|text-decoration(-color)?|column-rule(-color)?|--.+)$/;
const LEN = /(?<![\w.#-])-?(\d*\.?\d+)(px|rem|em|pt|vh|vw|vmin|vmax)\b/g;

const near = (px, table) => {
  const exact = Object.entries(table).find(([, v]) => v === px);
  if (exact) return `${exact[0]} (${px}px)`;
  const rows = Object.entries(table).sort((a, b) => Math.abs(a[1] - px) - Math.abs(b[1] - px)).slice(0, 2).sort((a, b) => a[1] - b[1]);
  return rows.map(([k, v]) => `${k} (${v}px)`).join(' or ');
};
const stripVars = v => { let out = v, prev; do { prev = out; out = out.replace(/var\([^()]*(\([^()]*\))?[^()]*\)/g, ' '); } while (out !== prev); return out; };
const blank = s => s.replace(/[^\n]/g, ' ');

// Lexical walker for JavaScript template literals. It recognizes strings, nested templates, comments and regex
// literals; malformed/ambiguous regions fail closed rather than masking the rest of a source file.
const regexPrefix = new Set(['return','throw','case','delete','void','typeof','new','in','of','yield','await','else','do','instanceof','extends','if','while','for','with','switch','catch']);
function stringEnd(s, i, q) {
  for (i++; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === q) return i + 1; }
  return -1;
}
function regexEnd(s, i) {
  let cls = false;
  for (i++; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '[') cls = true;
    else if (s[i] === ']') cls = false;
    else if (s[i] === '/' && !cls) { i++; while (/[a-z]/i.test(s[i] || '')) i++; return i; }
    else if (s[i] === '\n' || s[i] === '\r') return -1;
  }
  return -1;
}
function templateEnd(s, start, found) {
  const spans = []; let i = start + 1;
  while (i < s.length) {
    if (s[i] === '\\') { i += 2; continue; }
    if (s[i] === '`') { const t = { start, contentStart:start+1, contentEnd:i, end:i+1, spans }; found.push(t); return t; }
    if (s[i] === '$' && s[i+1] === '{') {
      const end = expressionEnd(s, i+2, found);
      if (end < 0) return { end:-1, errorAt:i };
      spans.push([i,end]); i=end; continue;
    }
    i++;
  }
  return { end:-1, errorAt:start };
}
function expressionEnd(s, i, found) {
  let braces=0, canRegex=true, previousWord='', parens=[];
  while (i < s.length) {
    const c=s[i], n=s[i+1];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "'" || c === '"') { i=stringEnd(s,i,c); if(i<0)return -1; canRegex=false; previousWord=''; continue; }
    if (c === '`') { const t=templateEnd(s,i,found); if(t.end<0)return -1; i=t.end; canRegex=false; previousWord=''; continue; }
    if (c==='/' && n==='/') { const e=s.indexOf('\n',i+2); i=e<0?s.length:e+1; continue; }
    if (c==='/' && n==='*') { const e=s.indexOf('*/',i+2); if(e<0)return -1; i=e+2; continue; }
    if (c==='/' && canRegex) { i=regexEnd(s,i); if(i<0)return -1; canRegex=false; previousWord=''; continue; }
    if (/[A-Za-z_$]/.test(c)) { const w=s.slice(i).match(/^[A-Za-z_$][\w$]*/)[0]; i+=w.length; canRegex=regexPrefix.has(w); previousWord=w; continue; }
    if(c==='?'&&n==='.') {i+=2;canRegex=false;previousWord='';continue;}
    if (/[0-9]/.test(c)) { i++; while(/[\w.]/.test(s[i]||''))i++; canRegex=false; continue; }
    if (c==='{') { braces++; i++; canRegex=true; previousWord=''; continue; }
    if (c==='}') { if(!braces)return i+1; braces--; i++; canRegex=false; previousWord=''; continue; }
    if (c==='(') { parens.push(previousWord); i++; canRegex=true; previousWord=''; continue; }
    if (c===')') { const closed=parens.pop(); i++; canRegex=['if','while','for','with','switch','catch'].includes(closed); previousWord=''; continue; }
    if (c===']') { i++; canRegex=false; previousWord=''; continue; }
    if ((c==='+'||c==='-')&&n===c) { i+=2; previousWord=''; continue; }
    if (c==='.') { i++; canRegex=false; previousWord=''; continue; }
    i++; canRegex=true; previousWord='';
  }
  return -1;
}
function findTemplates(s) {
  const found=[]; let i=0, canRegex=true, previousWord=''; const parens=[];
  while(i<s.length) {
    const c=s[i], n=s[i+1];
    if(/\s/.test(c)){i++;continue;}
    if(c==="'"||c==='"'){i=stringEnd(s,i,c);if(i<0)return{found,errorAt:s.length};canRegex=false;previousWord='';continue;}
    if(c==='`'){const t=templateEnd(s,i,found);if(t.end<0)return{found,errorAt:t.errorAt};i=t.end;canRegex=false;previousWord='';continue;}
    if(c==='/'&&n==='/'){const e=s.indexOf('\n',i+2);i=e<0?s.length:e+1;continue;}
    if(c==='/'&&n==='*'){const e=s.indexOf('*/',i+2);if(e<0)return{found,errorAt:i};i=e+2;continue;}
    if(c==='/'&&canRegex){i=regexEnd(s,i);if(i<0)return{found,errorAt:s.length};canRegex=false;previousWord='';continue;}
    if(/[A-Za-z_$]/.test(c)){const w=s.slice(i).match(/^[A-Za-z_$][\w$]*/)[0];i+=w.length;canRegex=regexPrefix.has(w);previousWord=w;continue;}
    if(/[0-9]/.test(c)){i++;while(/[\w.]/.test(s[i]||''))i++;canRegex=false;previousWord='';continue;}
    if(c==='('){parens.push(previousWord);i++;canRegex=true;previousWord='';continue;}
    if(c===')'){const closed=parens.pop();i++;canRegex=['if','while','for','with','switch','catch'].includes(closed);previousWord='';continue;}
    if((c==='+'||c==='-')&&n===c){i+=2;previousWord='';continue;}
    if(c===')'||c===']'||c==='}'||c==='.'){i++;canRegex=false;previousWord='';continue;}
    i++;canRegex=true;previousWord='';
  }
  return{found,errorAt:-1};
}
function templateCss(source,t) {
  const out=source.slice(t.contentStart,t.contentEnd).split('');
  for(const [a,b] of t.spans)for(let i=a;i<b;i++)out[i-t.contentStart]=source[i]==='\n'||source[i]==='\r'?source[i]:' ';
  for(let i=t.contentStart;i<t.contentEnd;i++){
    if(t.spans.some(([a,b])=>i>=a&&i<b))continue;
    if(source[i]!=='\\'||i+1>=t.contentEnd)continue;
    const e=source[i+1];let val=e,end=i+2;
    if(e==='x'&&/^[\da-f]{2}$/i.test(source.slice(i+2,i+4))){val=String.fromCharCode(parseInt(source.slice(i+2,i+4),16));end=i+4;}
    else if(e==='u'&&source[i+2]==='{'){const close=source.indexOf('}',i+3),hex=close<0?'':source.slice(i+3,close);if(/^[\da-f]+$/i.test(hex)){const point=parseInt(hex,16);if(point<=0x10ffff){val=String.fromCodePoint(point);end=close+1;}}}
    else if(e==='u'&&/^[\da-f]{4}$/i.test(source.slice(i+2,i+6))){val=String.fromCharCode(parseInt(source.slice(i+2,i+6),16));end=i+6;}
    else if(e==='n')val='\n';else if(e==='r')val='\r';else if(e==='t')val='\t';else if(e==='b')val='\b';else if(e==='f')val='\f';else if(e==='v')val='\v';else if(e==='0')val='\0';
    else if(e==='\n'||e==='\r'){val='';if(e==='\r'&&source[i+2]==='\n')end++;}
    out[i-t.contentStart]=val;
    for(let j=i+1;j<end;j++)if(source[j]!=='\n'&&source[j]!=='\r')out[j-t.contentStart]=' ';
    i=end-1;
  }
  return out.join('');
}
function blankCssComments(css) {
  const out=css.split('');let i=0,q='';
  while(i<css.length){
    if(q){if(css[i]==='\\')i+=2;else{if(css[i]===q)q='';i++;}}
    else if(css[i]==='"'||css[i]==="'")q=css[i++];
    else if(css[i]==='\\')i+=2;
    else if(css[i]==='/'&&css[i+1]==='*'){const e=css.indexOf('*/',i+2),end=e<0?css.length:e+2;for(let j=i;j<end;j++)if(css[j]!=='\n'&&css[j]!=='\r')out[j]=' ';i=end;}
    else i++;
  }
  return out.join('');
}


function checkDecl(prop, value) {
  const p = prop.toLowerCase().trim(), v = value.trim(), bare = stripVars(v.replace(/url\([^)]*\)/g, ' '));
  if (CANONICAL_TOKENS.has(p)) return [['token', `canonical token redefinition: read ${p} from the pinned tokens.css; only a token-specific rb-token-allow with a reason can sanction an exception`]];
  if (!v || v.includes('${')) return [];
  const out = [];
  if (p !== 'content' && /#[0-9a-f]{3,8}\b/i.test(bare)) out.push(['colour', `raw colour ${bare.match(/#[0-9a-f]{3,8}\b/i)[0]}: use a colour token (--rb-ink, --rb-muted, --rb-ground, --rb-card, --rb-fill, --rb-accent, a state like --rb-green)`]);
  else if (p !== 'content' && /\b(rgba?|hsla?|oklch|oklab|lab|lch|color|hwb)\s*\(/i.test(bare)) out.push(['colour', 'raw colour function: use a colour token (soft states: --rb-green-soft, --rb-amber-soft, --rb-red-soft, --rb-blue-soft, --rb-accent-soft)']);
  else if (COLOURISH.test(p) && new RegExp(`(^|[\\s,(])(${NAMED})($|[\\s,)])`, 'i').test(bare)) out.push(['colour', `named colour: use a colour token (white is --rb-ground or --rb-on-accent, black is --rb-ink)`]);
  if (/(linear|radial|conic)-gradient\s*\(/i.test(bare)) out.push(['gradient', 'gradient: the ground is plain (--rb-ground, --rb-ground-2); colour lives in the icons and pictures. The wallpaper is for the RHOBEAR OS home screen only']);
  const lens = [...bare.matchAll(LEN)].map(m => [Number(m[1]), m[2], m[0]]);
  if (p.startsWith('--')) return out;
  if (SPACING.test(p)) {
    const bad = lens.filter(([n, u]) => !(n === 0 || (u === 'px' && Math.abs(n) === 1)));
    if (bad.length) out.push(['spacing', `raw spacing ${bad.map(b => b[2]).join(' ')}: use the scale, ${bad[0][1] === 'px' ? near(Math.abs(bad[0][0]), SCALE) : '--rb-space-1..10'}, or a role: ${ROLES}`]);
  } else if (p === 'font-size') {
    if (lens.length) out.push(['type', `raw type size ${lens[0][2]}: use ${lens[0][1] === 'px' ? near(lens[0][0], SIZES) : '--rb-size-xs..xxl'} (pages that sell: --rb-size-lead, --rb-size-display, --rb-size-hero)`]);
  } else if (p === 'font-family') {
    if (bare.replace(/\b(inherit|initial|unset)\b/g, '').trim()) out.push(['type', 'raw font: use var(--rb-font), or var(--rb-mono) for code, ids and keys only']);
  } else if (p === 'font') {
    if (lens.length || /["',]/.test(bare) || /\b(sans-serif|serif|monospace|system-ui)\b/.test(bare)) out.push(['type', 'raw font shorthand: set font-size: var(--rb-size-*), font-weight: var(--rb-weight-*), font-family: var(--rb-font) separately, or use font: inherit']);
  } else if (p === 'font-weight') {
    if (/\b\d{3}\b/.test(bare)) out.push(['type', 'raw weight: use var(--rb-weight) for body, var(--rb-weight-strong) (600) for anything else, var(--rb-weight-title) for big titles']);
  } else if (/^border(-(top|bottom)-(left|right))?-radius$/.test(p)) {
    const bad = lens.filter(([n]) => n !== 0);
    if (bad.length) out.push(['radius', `raw radius ${bad[0][2]}: use ${bad[0][1] === 'px' ? near(bad[0][0], RADII) : '--rb-radius-*'}, --rb-radius-pill for buttons and chips, or 50% for a circle`]);
  } else if (/^(max-width|min-width|max-inline-size|min-inline-size|flex-basis)$/.test(p)) {
    const bad = lens.filter(([n, u]) => n !== 0 && u !== 'vw');
    if (bad.length) out.push(['width', `raw width ${bad[0][2]}: use --rb-width-form (480), --rb-width-text (680), --rb-width-page (1120), --rb-width-wide (1260), a %, or ch for text`]);
  } else if (/^(transition|animation)(-(duration|delay))?$/.test(p)) {
    const t = bare.match(/(?<![\w.-])\d*\.?\d+m?s\b/);
    if (t && !/^0m?s$/.test(t[0])) out.push(['motion', `raw duration ${t[0]}: use var(--rb-dur-fast) (120ms), var(--rb-dur) (200ms) or var(--rb-dur-slow) (320ms), with var(--rb-ease)`]);
  } else if (/^(-webkit-)?backdrop-filter$/.test(p)) {
    if (bare.replace(/\bnone\b/, '').trim()) out.push(['glass', 'raw blur: use var(--rb-blur), and only on what floats over content (.rb-float: sheet, menu, sticky header, toast)']);
  } else if (p === 'z-index') {
    if (/\d/.test(bare) && Math.abs(parseInt(bare, 10)) > 1) out.push(['layer', 'raw z-index: use --rb-z-head, --rb-z-float, --rb-z-sheet or --rb-z-toast (0, 1 and -1 are fine)']);
  } else if (p === 'line-height') {
    if (lens.length) out.push(['type', `line-height in ${lens[0][1]}: use a plain number, var(--rb-leading) or var(--rb-leading-tight)`]);
  }
  return out;
}

// CSS text (comments blanked, same length) -> findings with the complete declaration span
function checkCss(css) {
  const found = [];
  for (const m of css.matchAll(/@media([^{]*)\{/g)) {
    for (const w of m[1].matchAll(/(min|max)-width\s*:\s*(\d+(?:\.\d+)?)(px|em|rem)?/g)) {
      if (w[3] !== 'px' || !BREAKPOINTS[w[1]].includes(Number(w[2]))) found.push([m.index, m.index + m[0].length, '@media', m[1].trim(), 'breakpoint', `off-scale breakpoint ${w[0]}: phone first, then only (min-width: 768px) and (min-width: 1024px)`]);
    }
  }
  for (const m of css.matchAll(/(?<=[{;]\s*)(-?-?[a-zA-Z][\w-]*)\s*:\s*([^;{}]*)(?=[;}])/g)) {
    for (const [rule, msg] of checkDecl(m[1], m[2])) found.push([m.index, m.index + m[0].length, m[1], m[2].trim(), rule, msg]);
  }
  return found;
}

function scan(text, file) {
  const ext=extname(file).toLowerCase(),lines=text.split('\n'),starts=[0];
  for(let i=0;i<text.length;i++)if(text[i]==='\n')starts.push(i+1);
  const lineAt=i=>{let lo=0,hi=starts.length-1;while(lo<hi){const m=(lo+hi+1)>>1;if(starts[m]<=i)lo=m;else hi=m-1;}return lo+1;};
  const raw=[],regions=[];
  const add=(base,piece)=>{const region=regions.push({base,piece})-1;for(const f of checkCss(blankCssComments(piece)))raw.push([base+f[0],base+f[1],...f.slice(2),region]);};
  // one HTML region scanner for every path that reads markup: HTML files, vue/svelte script templates and
  // JS templates that build a page. CSS lives in <style> blocks and style="" attributes; HTML comments are
  // blanked (same length) so their offsets stay true and commented-out markup is not mistaken for live CSS.
  const addHtml=(html,base)=>{
    const h=html.replace(/<!--[\s\S]*?-->/g,m=>blank(m));
    for(const m of h.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style\s*>/gi))add(base+m.index+m[1].length,m[2]);
    for(const m of h.matchAll(/\bstyle\s*=\s*("|')([^"']*?)\1/g)){const pos=m.index+m[0].indexOf(m[2]);add(base+pos-1,'{'+m[2]+';}');}
  };
  // every JS template reaches one of the two region kinds: markup (contains '<') is scanned as HTML, and a
  // template without markup is a CSS region with its interpolations already blanked. Nothing is skipped for
  // being one or the other, so no static declaration hides behind the region choice.
  const addTemplates=(js,base)=>{
    const {found,errorAt}=findTemplates(js);
    if(errorAt>=0)throw new Error(`${file}:${lineAt(base+errorAt)} unterminated or ambiguous JavaScript lexical region`);
    for(const t of found){const css=templateCss(js,t);if(css.includes('<'))addHtml(css,base+t.contentStart);else if(/[^{}\s]\s*\{[^{}]*:[^{}]*\}/.test(css))add(base+t.contentStart,css);}
  };
  if(ext==='.css')add(0,text);
  else if(ext==='.html'||ext==='.htm'||ext==='.vue'||ext==='.svelte'){
    addHtml(text,0);
    if(ext==='.vue'||ext==='.svelte') for(const m of text.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/gi)) addTemplates(m[2],m.index+m[1].length);
  } else addTemplates(text,0);
  const seen=new Set(),out=[],comments=new Map();
  const regionComments=id=>{
    if(!comments.has(id)){const {base,piece}=regions[id],found=[];let i=0,q='';
      while(i<piece.length){if(q){if(piece[i]==='\\')i+=2;else{if(piece[i]===q)q='';i++;}}
        else if(piece[i]==='"'||piece[i]==="'")q=piece[i++];
        else if(piece[i]==='\\')i+=2;
        else if(piece[i]==='/'&&piece[i+1]==='*'){const e=piece.indexOf('*/',i+2),end=e<0?piece.length:e+2;const a=piece.slice(i+2,e<0?piece.length:e).match(/rb-token-allow:\s*(--rb-[\w-]+)(?:\s*:\s*|\s+)([^*]*?)\s*$/);found.push({at:base+i,token:a&&a[1],reason:a?a[2]:''});i=end;}
        else i++;}
      comments.set(id,found);
    }return comments.get(id);
  };
  const tokenStarts=new Map();
  for(const [start,,prop,,rule] of raw)if(rule==='token'){const k=lineAt(start)+'\x00'+prop;if(!tokenStarts.has(k))tokenStarts.set(k,[]);tokenStarts.get(k).push(start);}
  const sanctioned=(start,prop,id)=>{const line=lineAt(start),next=(tokenStarts.get(line+'\x00'+prop)||[]).find(s=>s>start);return regionComments(id).some(c=>c.token===prop&&c.at>start&&(next===undefined||c.at<next)&&c.reason.length>=3&&/[a-z]/i.test(c.reason)&&lineAt(c.at)===line);};
  for(const [start,end,prop,value,rule,msg,id] of raw){const startLine=lineAt(start),endLine=lineAt(Math.max(start,end-1));
    if(rule==='token'){if(sanctioned(start,prop,id))continue;}
    else{const allow=(lines[startLine-1]||'').match(/rb-allow:\s*([^*]*?)\s*(\*\/|$)/);if(allow&&allow[1].length>=3&&/[a-z]/i.test(allow[1]))continue;}
    const key=`${start}:${end}:${prop}:${rule}`;if(seen.has(key))continue;seen.add(key);out.push({file,line:startLine,startLine,endLine,prop,value,rule,msg});
  }
  return out;
}

function walk(path, out, explicit) {
  const st = statSync(path);
  if (st.isDirectory()) {
    if (!explicit && (SKIP_DIRS.has(basename(path)))) return;
    for (const name of readdirSync(path).sort()) walk(join(path, name), out, false);
  } else if (EXTS.has(extname(path).toLowerCase()) && !isPinnedTokenSource(path) && (explicit || !/\.(test|spec)\.|\.min\./.test(basename(path)))) out.push(path);
}

function changedLines(base) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 << 20 });
  const top = git('rev-parse', '--show-toplevel').trim();
  const mb = git('merge-base', base, 'HEAD').trim();
  const diff = git('diff', '-U0', '--no-color', '--no-ext-diff', mb);
  const files = new Map();
  let cur = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) { cur = line === '+++ /dev/null' ? null : line.slice(6); if (cur) files.set(cur, new Set()); continue; }
    const h = cur && line.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/);
    if (h) { const s = Number(h[1]), n = h[2] === undefined ? 1 : Number(h[2]); for (let i = s; i < s + n; i++) files.get(cur).add(i); }
  }
  const keep = new Map();
  for (const [f, set] of files) {
    const parts = f.split('/');
    if (!set.size || !EXTS.has(extname(f).toLowerCase()) || parts.slice(0, -1).some(p => SKIP_DIRS.has(p)) || /\.(test|spec)\.|\.min\./.test(basename(f))) continue;
    const abs = join(top, f);
    // the same identity rule as the walk: only the pinned tokens.css or a byte-identical copy is exempt;
    // a tokens.css that differs is checked like any other changed file
    if (!existsSync(abs) || isPinnedTokenSource(abs)) continue;
    keep.set(abs, set);
  }
  return keep;
}

const args = process.argv.slice(2);
let targets = new Map();
const ci = args.indexOf('--changed');
if (ci >= 0) {
  targets = changedLines(args[ci + 1] || 'origin/main');
  args.splice(ci, 2);
}
if (!args.length && ci < 0) { console.error('usage: drift-check.mjs <file or folder> ... | --changed <base branch>'); process.exit(2); }
for (const a of args) { const files = []; walk(a, files, true); for (const f of files) targets.set(f, null); }

const findings = [];
for (const [file, only] of targets) {
  for (const f of scan(readFileSync(file, 'utf8'), file)) {
    if (!only) { findings.push(f); continue; }
    const changedLine = [...only].filter(line => line >= f.startLine && line <= f.endLine).sort((a, b) => a - b)[0];
    if (changedLine !== undefined) findings.push({ ...f, line: changedLine });
  }
}
const show = f => relative(process.cwd(), f).split(sep).join('/') || f;
for (const f of findings) console.log(`${show(f.file)}:${f.line}  ${f.prop}: ${f.value.length > 60 ? f.value.slice(0, 57) + '...' : f.value}\n    ${f.rule}: ${f.msg}`);
if (findings.length) {
  console.log(`\n${findings.length} drift${findings.length === 1 ? '' : 's'} in ${new Set(findings.map(f => f.file)).size} file(s). Every value comes from tokens.css; the scale is in the house-look skill, references/tokens.md.`);
  process.exit(1);
}
console.log(`house look: no drift in ${targets.size} file(s)`);
