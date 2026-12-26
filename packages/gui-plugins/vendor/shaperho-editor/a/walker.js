// Made by make-door.mjs from rig/joints.js and rig/rig.js. Change it there.
const { joints, correct } = (() => {
/* joints.js - where a two-legged figure bends.
 *
 * One plain module, no dependencies: browser and node.
 *
 *   joints({ position, index, partOfFace }) -> { joints, sure, facing, height, ms, notes }
 *   correct(result, name, [x, y, z])       -> result
 *
 * position  Float32Array (or any array) of x,y,z, the mesh in its own units, y up
 * index     Uint32Array of triangle corners
 * partOfFace optional Int32Array, the part of each face (editor.js split()); a border is a hint
 *
 * joints are [x, y, z] in the units of the mesh. "sure" is 0..1 per joint.
 * "facing" is the unit vector the figure looks along.
 *
 * How (measured choices are explained in RESULT.md):
 *  1 weld, drop loose bits, find the vertical mirror plane and the front;
 *  2 walk the welded surface from the middle of the body;
 *  3 the far ends are local maxima of that walk; only a mirrored pair can be
 *    hands or feet, the lowest pair are the feet, the head is thick and on the plane;
 *  4 cut each limb into rings from its end; the middle of each ring is its bone line;
 *  5 elbow and knee are the bend of that line, else half way; a closed part border
 *    within 15% of the limb pulls the joint;
 *  6 the neck is the narrowest ring between chest and head, else the sharpest crease;
 *  7 what is missing is placed by the proportions of THIS body, and "sure" says so.
 *
 * Licence: MIT. For ShapeRho, 25 Dec 2026.
 */

const NOW = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
const hypot = Math.hypot;
const PI = Math.PI;

const LEFT = ['shoulder_l', 'elbow_l', 'wrist_l', 'hand_l', 'hip_l', 'knee_l', 'ankle_l', 'toe_l'];
const NAMES = ['head_top', 'head', 'neck', 'chest', 'hips', ...LEFT, ...LEFT.map((n) => n.slice(0, -2) + '_r')];
const MIRROR = {};
for (const n of LEFT) { MIRROR[n] = n.slice(0, -2) + '_r'; MIRROR[n.slice(0, -2) + '_r'] = n; }
const PARENT = {
  head_top: 'head', head: 'neck', neck: 'chest', chest: 'hips',
  shoulder_l: 'chest', elbow_l: 'shoulder_l', wrist_l: 'elbow_l', hand_l: 'wrist_l',
  hip_l: 'hips', knee_l: 'hip_l', ankle_l: 'knee_l', toe_l: 'ankle_l',
};
for (const n of LEFT) if (n.endsWith('_l')) PARENT[n.slice(0, -2) + '_r'] = PARENT[n].replace('_l', '_r');
PARENT.hip_r = 'hips'; PARENT.knee_r = 'hip_r'; PARENT.ankle_r = 'knee_r'; PARENT.toe_r = 'ankle_r';
PARENT.shoulder_r = 'chest'; PARENT.elbow_r = 'shoulder_r'; PARENT.wrist_r = 'elbow_r'; PARENT.hand_r = 'wrist_r';

/* ---------------------------------------------------------------- small vector helpers */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dist = (a, b) => hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

/* ---------------------------------------------------------------- weld */
function weld(P, n, eps) {
  const nvMax = n;
  const cap = 1; let size = 16; while (size < nvMax * 2) size *= 2;
  const tab = new Int32Array(size).fill(-1);
  const kx = new Int32Array(n), ky = new Int32Array(n), kz = new Int32Array(n);
  const id = new Int32Array(n), at = [];
  const inv = 1 / eps;
  for (let i = 0; i < n; i++) {
    const x = Math.round(P[i * 3] * inv), y = Math.round(P[i * 3 + 1] * inv), z = Math.round(P[i * 3 + 2] * inv);
    kx[i] = x; ky[i] = y; kz[i] = z;
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) | 0;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = (h ^ (h >>> 13)) & (size - 1);
    for (;;) {
      const t = tab[h];
      if (t < 0) { tab[h] = at.length; id[i] = at.length; at.push(i); break; }
      const o = at[t];
      if (kx[o] === x && ky[o] === y && kz[o] === z) { id[i] = t; break; }
      h = (h + 1) & (size - 1);
    }
  }
  const nv = at.length, p = new Float64Array(nv * 3);
  for (let v = 0; v < nv; v++) { const i = at[v] * 3; p[v * 3] = P[i]; p[v * 3 + 1] = P[i + 1]; p[v * 3 + 2] = P[i + 2]; }
  return { id, nv, p };
}

/* ---------------------------------------------------------------- surface graph, CSR */
function buildGraph(F, nv, p, extra) {
  const m = F.length;
  const deg = new Int32Array(nv + 1);
  for (let t = 0; t < m; t++) deg[F[t]] += 2;
  const nx = extra ? extra.length : 0;
  for (let i = 0; i < nx; i++) deg[extra[i]]++;
  const off = new Int32Array(nv + 1);
  for (let v = 0; v < nv; v++) off[v + 1] = off[v] + deg[v];
  const adj = new Int32Array(off[nv]), wt = new Float32Array(off[nv]);
  const fill = off.slice(0, nv);
  for (let f = 0; f < m; f += 3) {
    const a = F[f], b = F[f + 1], c = F[f + 2];
    for (let e = 0; e < 3; e++) {
      const u = e === 0 ? a : e === 1 ? b : c, v = e === 0 ? b : e === 1 ? c : a;
      const d = hypot(p[u * 3] - p[v * 3], p[u * 3 + 1] - p[v * 3 + 1], p[u * 3 + 2] - p[v * 3 + 2]);
      adj[fill[u]] = v; wt[fill[u]++] = d;
      adj[fill[v]] = u; wt[fill[v]++] = d;
    }
  }
  for (let i = 0; i < nx; i += 2) {
    const u = extra[i], v = extra[i + 1];
    const d = hypot(p[u * 3] - p[v * 3], p[u * 3 + 1] - p[v * 3 + 1], p[u * 3 + 2] - p[v * 3 + 2]);
    adj[fill[u]] = v; wt[fill[u]++] = d;
    adj[fill[v]] = u; wt[fill[v]++] = d;
  }
  return { off, adj, wt };
}

function components(nv, G) {
  const up = new Int32Array(nv); for (let i = 0; i < nv; i++) up[i] = i;
  const root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let v = 0; v < nv; v++) for (let k = G.off[v]; k < G.off[v + 1]; k++) {
    const a = root(v), b = root(G.adj[k]); if (a !== b) up[a] = b;
  }
  const size = new Int32Array(nv);
  for (let v = 0; v < nv; v++) size[root(v)]++;
  let main = 0; for (let v = 0; v < nv; v++) if (size[v] > size[main]) main = v;
  const id = new Int32Array(nv); for (let v = 0; v < nv; v++) id[v] = root(v);
  return { id, size, main };
}

/* ---------------------------------------------------------------- dijkstra (binary heap) */
function heapPush(h, d, v) {
  let i = h.length; h.push([d, v]);
  while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; const t = h[p]; h[p] = h[i]; h[i] = t; i = p; }
}
function heapPop(h) {
  const top = h[0], last = h.pop();
  if (h.length) {
    h[0] = last; let i = 0;
    for (;;) {
      const l = i * 2 + 1, r = l + 1; let m = i;
      if (l < h.length && h[l][0] < h[m][0]) m = l;
      if (r < h.length && h[r][0] < h[m][0]) m = r;
      if (m === i) break;
      const t = h[m]; h[m] = h[i]; h[i] = t; i = m;
    }
  }
  return top;
}
function dijkstra(start, nv, G) {
  const d = new Float64Array(nv); d.fill(Infinity);
  const h = []; d[start] = 0; heapPush(h, 0, start);
  while (h.length) {
    const [dv, v] = heapPop(h);
    if (dv > d[v]) continue;
    for (let k = G.off[v]; k < G.off[v + 1]; k++) {
      const u = G.adj[k], nd = dv + G.wt[k];
      if (nd < d[u] - 1e-9) { d[u] = nd; heapPush(h, nd, u); }
    }
  }
  return d;
}

/* ---------------------------------------------------------------- voxels (a solid, not a shell) */
function voxelize(p, F, H) {
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < F.length; i++) { const v = F[i] * 3; for (let k = 0; k < 3; k++) { const q = p[v + k]; if (q < mn[k]) mn[k] = q; if (q > mx[k]) mx[k] = q; } }
  const size = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
  const res = 44;
  const cell = Math.max(size[0], size[1], size[2], H) / res;
  const nx = Math.ceil(size[0] / cell) + 3, ny = Math.ceil(size[1] / cell) + 3, nz = Math.ceil(size[2] / cell) + 3;
  const org = [mn[0] - cell, mn[1] - cell, mn[2] - cell];
  const N = nx * ny * nz;
  const at = (x, y, z) => x + nx * (y + ny * z);
  const grid = new Uint8Array(N);
  const step = cell * 0.62;
  for (let f = 0; f < F.length; f += 3) {
    const a = F[f] * 3, b = F[f + 1] * 3, c = F[f + 2] * 3;
    const ax = p[a], ay = p[a + 1], az = p[a + 2], bx = p[b], by = p[b + 1], bz = p[b + 2], cx = p[c], cy = p[c + 1], cz = p[c + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const area = 0.5 * hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const ns = Math.max(1, Math.ceil(area / (step * step)));
    const m = Math.max(1, Math.ceil(Math.sqrt(ns * 2)));
    for (let i = 0; i <= m; i++) for (let j = 0; j <= m - i; j++) {
      const u = i / m, v = j / m, w = 1 - u - v;
      const x = ax * w + bx * u + cx * v, y = ay * w + by * u + cy * v, z = az * w + bz * u + cz * v;
      const gx = Math.floor((x - org[0]) / cell), gy = Math.floor((y - org[1]) / cell), gz = Math.floor((z - org[2]) / cell);
      if (gx > 0 && gx < nx - 1 && gy > 0 && gy < ny - 1 && gz > 0 && gz < nz - 1) grid[at(gx, gy, gz)] = 1;
    }
  }
  // close pinholes: every surface cell also marks its six neighbours
  const s2 = new Uint8Array(N);
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const i = at(x, y, z); if (!grid[i]) continue;
    s2[i] = 1; s2[i - 1] = 1; s2[i + 1] = 1; s2[i - nx] = 1; s2[i + nx] = 1; s2[i - nx * ny] = 1; s2[i + nx * ny] = 1;
  }
  // flood the outside
  const out = new Uint8Array(N), q = new Int32Array(N);
  let qh = 0, qt = 0;
  const push = (i) => { if (!s2[i] && !out[i]) { out[i] = 1; q[qt++] = i; } };
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) { push(at(0, y, z)); push(at(nx - 1, y, z)); }
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { push(at(x, 0, z)); push(at(x, ny - 1, z)); }
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { push(at(x, y, 0)); push(at(x, y, nz - 1)); }
  while (qh < qt) {
    const i = q[qh++], x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0;
    if (x > 0) push(i - 1); if (x < nx - 1) push(i + 1);
    if (y > 0) push(i - nx); if (y < ny - 1) push(i + nx);
    if (z > 0) push(i - nx * ny); if (z < nz - 1) push(i + nx * ny);
  }
  const solid = new Uint8Array(N);
  for (let i = 0; i < N; i++) solid[i] = out[i] ? 0 : 1;
  // how deep inside each cell is (cells to the outside), for a cheap signed distance
  const depth = new Uint8Array(N);
  const q2 = new Int32Array(N); let h2 = 0, t2 = 0;
  for (let i = 0; i < N; i++) if (solid[i]) {
    const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0;
    let edge = false;
    if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) edge = true;
    else if (!solid[i - 1] || !solid[i + 1] || !solid[i - nx] || !solid[i + nx] || !solid[i - nx * ny] || !solid[i + nx * ny]) edge = true;
    if (edge) { depth[i] = 1; q2[t2++] = i; }
  }
  while (h2 < t2) {
    const i = q2[h2++], x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0;
    const dv = depth[i] + 1 > 255 ? 255 : depth[i] + 1;
    if (x > 0 && solid[i - 1] && !depth[i - 1]) { depth[i - 1] = dv; q2[t2++] = i - 1; }
    if (x < nx - 1 && solid[i + 1] && !depth[i + 1]) { depth[i + 1] = dv; q2[t2++] = i + 1; }
    if (y > 0 && solid[i - nx] && !depth[i - nx]) { depth[i - nx] = dv; q2[t2++] = i - nx; }
    if (y < ny - 1 && solid[i + nx] && !depth[i + nx]) { depth[i + nx] = dv; q2[t2++] = i + nx; }
    if (z > 0 && solid[i - nx * ny] && !depth[i - nx * ny]) { depth[i - nx * ny] = dv; q2[t2++] = i - nx * ny; }
    if (z < nz - 1 && solid[i + nx * ny] && !depth[i + nx * ny]) { depth[i + nx * ny] = dv; q2[t2++] = i + nx * ny; }
  }
  const cellAt = (x, y, z) => {
    const gx = Math.floor((x - org[0]) / cell), gy = Math.floor((y - org[1]) / cell), gz = Math.floor((z - org[2]) / cell);
    if (gx < 0 || gy < 0 || gz < 0 || gx >= nx || gy >= ny || gz >= nz) return 0;
    return solid[at(gx, gy, gz)];
  };
  return { grid: solid, depth, nx, ny, nz, cell, org, mn, mx, at, cellAt, inMesh: (q) => cellAt(q[0], q[1], q[2]) !== 0 };
}

/* ---------------------------------------------------------------- distance to the surface, and the mirror plane */
function surfaceSDF(V) {
  // distance from every cell to the boundary between solid and air: 0 on the skin
  const { nx, ny, nz, grid, at, cell } = V;
  const N = nx * ny * nz;
  const d = new Float32Array(N).fill(1e9);
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const i = at(x, y, z);
    if (!grid[i]) continue;
    if (!grid[i - 1] || !grid[i + 1] || !grid[i - nx] || !grid[i + nx] || !grid[i - nx * ny] || !grid[i + nx * ny]) d[i] = 0;
  }
  const W1 = cell, W2 = cell * 1.41421356, W3 = cell * 1.73205081;
  const relax = (i, j) => {
    const m = Math.abs((i % nx) - (j % nx)) + Math.abs((((i / nx) | 0) % ny) - (((j / nx) | 0) % ny)) + Math.abs(((i / (nx * ny)) | 0) - ((j / (nx * ny)) | 0));
    const v = d[j] + (m === 1 ? W1 : m === 2 ? W2 : W3);
    if (v < d[i]) d[i] = v;
  };
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const i = at(x, y, z);
    for (let a = -1; a <= 0; a++) for (let b = -1; b <= 0; b++) for (let c = -1; c <= 0; c++) {
      if (!a && !b && !c) continue;
      relax(i, at(x + a, y + b, z + c));
    }
  }
  for (let z = nz - 2; z >= 1; z--) for (let y = ny - 2; y >= 1; y--) for (let x = nx - 2; x >= 1; x--) {
    const i = at(x, y, z);
    for (let a = 0; a <= 1; a++) for (let b = 0; b <= 1; b++) for (let c = 0; c <= 1; c++) {
      if (!a && !b && !c) continue;
      relax(i, at(x + a, y + b, z + c));
    }
  }
  return d;
}
function findPlane(V, p, nv, H) {
  // Mirror the skin of the solid across every upright plane and look up in a distance field how far it lands
  // from the skin. What has no partner (a tail) counts at most 6 % of the height. A body is wider across than
  // deep, so of two planes that fit alike the one with the far-apart pairs wins. (Sati)
  const { nx, ny, nz, depth, cell, org, at } = V, N = nx * ny * nz, d = new Float32Array(N).fill(99), S = [], B = [[]];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const i = at(x, y, z); if (depth[i] === 1) { d[i] = 0; B[0].push(i); if (org[1] + y * cell > V.mn[1] + 0.12 * H) S.push([org[0] + (x + 0.5) * cell, y, org[2] + (z + 0.5) * cell]); } }
  const cap = 0.06 * H / cell;
  for (let k = 0; k < B.length && k < 4 * cap + 4; k++) for (const i of B[k] ?? []) { if (Math.round(d[i] * 4) !== k) continue; const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0;
    for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const X = x + a, Y = y + b, Z = z + c; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue; const q = at(X, Y, Z), v = d[i] + Math.hypot(a, b, c); if (v < d[q] - 1e-4) { d[q] = v; (B[Math.round(v * 4)] ??= []).push(q); } } }
  let cx = 0, cz = 0; for (const s of S) { cx += s[0] / S.length; cz += s[2] / S.length; }
  const step = Math.max(1, (S.length / 1500) | 0), look = (deg, c) => {
    const a = deg * PI / 180, sx = Math.cos(a), sz = Math.sin(a); let e = 0, n = 0; const wide = [];
    for (let i = 0; i < S.length; i += step) { const s = S[i], u = s[0] * sx + s[2] * sz - c, x = Math.floor((s[0] - 2 * u * sx - org[0]) / cell), z = Math.floor((s[2] - 2 * u * sz - org[2]) / cell); const f = x < 0 || z < 0 || x >= nx || z >= nz ? cap : Math.min(cap, d[at(x, s[1], z)]); e += f; n++; if (f < 2) wide.push(Math.abs(u)); }
    wide.sort((x, y) => x - y); const w = wide[(wide.length * 0.97) | 0] ?? 0; return { deg, c, err: e / n * cell, s: e / n * cell - 0.05 * Math.min(w, 0.5 * H) }; };
  let b = null; const mid = (deg) => cx * Math.cos(deg * PI / 180) + cz * Math.sin(deg * PI / 180);
  for (let deg = 0; deg < 180; deg += 5) for (let k = -6; k <= 6; k++) { const q = look(deg, mid(deg) + k * 0.02 * H); if (!b || q.s < b.s) b = q; }
  for (const [da, dc] of [[2, 0.01], [1, 0.005], [0.5, 0.004]]) { const o = b, m = o.c - mid(o.deg); for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) { const deg = o.deg + i * da, q = look(deg, mid(deg) + m + k * dc * H); if (q.s < b.s) b = q; } }
  const sn = Math.round(b.deg / 90) * 90; if (Math.abs(b.deg - sn) < 4 && b.deg !== sn) { let s = null; for (let k = -8; k <= 8; k++) { const q = look(sn, mid(sn) + b.c - mid(b.deg) + k * 0.004 * H); if (!s || q.s < s.s) s = q; } if (s.s < b.s + 0.0015 * H) b = s; }
  const f = ((b.deg % 180) + 180) % 180, flip = Math.round((b.deg - f) / 180) % 2 !== 0;
  return { deg: f, c: flip ? -b.c : b.c, score: +(1 - b.err / (0.05 * H)).toFixed(3), err: b.err };
}
/* ---------------------------------------------------------------- horizontal profile of the solid */
function profile(V, uOf, vOf) {
  const { nx, ny, nz, grid, cell, org, at } = V;
  const L = [];
  for (let gy = 0; gy < ny; gy++) {
    let area = 0, su = 0, sv = 0, minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (let gz = 0; gz < nz; gz++) for (let gx = 0; gx < nx; gx++) {
      if (!grid[at(gx, gy, gz)]) continue;
      const x = org[0] + (gx + 0.5) * cell, z = org[2] + (gz + 0.5) * cell;
      const u = uOf([x, 0, z]), v = vOf([x, 0, z]);
      area++; su += u; sv += v;
      if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    L.push({ gy, y: org[1] + (gy + 0.5) * cell, area: area * cell * cell, cu: area ? su / area : 0, cv: area ? sv / area : 0, minU, maxU, minV, maxV, n: area });
  }
  return L;
}
function areaAt(L, y) {
  if (!L.length) return 0;
  const y0 = L[0].y, y1 = L[L.length - 1].y, t = (y - y0) / (y1 - y0) * (L.length - 1);
  const i = clamp(Math.floor(t), 0, L.length - 1), j = clamp(i + 1, 0, L.length - 1), f = clamp(t - i, 0, 1);
  return L[i].area * (1 - f) + L[j].area * f;
}
function smoothA(L, k) {
  return L.map((q, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(L.length - 1, i + k); j++) { s += L[j].area; n++; }
    return s / n;
  });
}

/* ---------------------------------------------------------------- extremities: local maxima of the walk */
function findTips(dd, p, nv, G, compId, main, H) {
  // A tip is a vertex with no larger walk-distance anywhere in its geodesic
  // ball: a true end of the surface, not merely a far point.
  const R = 0.045 * H;
  const stamp = new Int32Array(nv), dloc = new Float64Array(nv);
  let sid = 0;
  const heap = [];
  const maxInBall = (v) => {
    sid++; heap.length = 0;
    stamp[v] = sid; dloc[v] = 0; heapPush(heap, 0, v);
    let mx = dd[v];
    while (heap.length) {
      const [dv, w] = heapPop(heap);
      if (dv > dloc[w] + 1e-12) continue;
      if (dd[w] > mx) mx = dd[w];
      for (let k = G.off[w]; k < G.off[w + 1]; k++) {
        const u = G.adj[k], nd = dv + G.wt[k];
        if (nd > R) continue;
        if (stamp[u] !== sid || nd < dloc[u] - 1e-12) { stamp[u] = sid; dloc[u] = nd; heapPush(heap, nd, u); }
      }
    }
    return mx;
  };
  const cand = [];
  for (let v = 0; v < nv; v++) {
    if (compId[v] !== main || !isFinite(dd[v]) || dd[v] < 0.12 * H) continue;
    let skip = false;
    for (let k = G.off[v]; k < G.off[v + 1]; k++) if (dd[G.adj[k]] > dd[v] + 0.02 * H) { skip = true; break; }
    if (skip) continue;
    if (maxInBall(v) <= dd[v] + 1e-6) cand.push(v);
  }
  // merge ends that lie close together: one limb has one end
  cand.sort((a, b) => dd[b] - dd[a]);
  const chosen = [];
  for (const v of cand) {
    let close = false;
    for (const w of chosen) if (Math.hypot(p[v * 3] - p[w * 3], p[v * 3 + 1] - p[w * 3 + 1], p[v * 3 + 2] - p[w * 3 + 2]) < 0.09 * H) { close = true; break; }
    if (!close) chosen.push(v);
  }
  const tips = chosen.map((tv) => ({ v: tv, p: [p[tv * 3], p[tv * 3 + 1], p[tv * 3 + 2]], d: dd[tv], girth: 0, gmax: 0, ring: 0 }));
  tips.sort((a, b) => b.d - a.d);
  return tips;
}
/** How wide a limb is a little way in, across its own axis: a hand is thin, a head is not. */
function tipGirth(tip, dd, p, nv, G, compId, main, H) {
  const R = 0.085 * H, tp = tip.p;
  const near = [];
  for (let u = 0; u < nv; u++) {
    if (compId[u] !== main) continue;
    const e = hypot(p[u * 3] - tp[0], p[u * 3 + 1] - tp[1], p[u * 3 + 2] - tp[2]);
    if (e <= R) near.push(u);
  }
  if (near.length < 6) return tip;
  let cx = 0, cy = 0, cz = 0;
  for (const u of near) { cx += p[u * 3]; cy += p[u * 3 + 1]; cz += p[u * 3 + 2]; }
  const dir = norm([cx / near.length - tp[0], cy / near.length - tp[1], cz / near.length - tp[2]]);
  const perp = [];
  for (const u of near) {
    const vx = p[u * 3] - tp[0], vy = p[u * 3 + 1] - tp[1], vz = p[u * 3 + 2] - tp[2];
    const t = vx * dir[0] + vy * dir[1] + vz * dir[2];
    if (t < 0.04 * H) continue;
    perp.push(Math.hypot(vx - dir[0] * t, vy - dir[1] * t, vz - dir[2] * t));
  }
  perp.sort((a, b) => a - b);
  tip.girth = perp.length ? perp[Math.floor(perp.length * 0.7)] : 0;
  tip.gmax = perp.length ? perp[perp.length - 1] : 0;
  tip.ring = perp.length;
  return tip;
}

/* ---------------------------------------------------------------- rings of the solid along a limb */
function volumeGeodesic(V, q) {
  const { nx, ny, nz, grid, cell, org, at } = V;
  const sx = Math.floor((q[0] - org[0]) / cell), sy = Math.floor((q[1] - org[1]) / cell), sz = Math.floor((q[2] - org[2]) / cell);
  if (sx < 0 || sy < 0 || sz < 0 || sx >= nx || sy >= ny || sz >= nz) return null;
  const start = at(sx, sy, sz);
  if (!grid[start]) return null;
  const N = nx * ny * nz, d = new Float64Array(N); d.fill(Infinity);
  const h = []; d[start] = 0; heapPush(h, 0, start);
  const nb = [];
  while (h.length) {
    const [dv, i] = heapPop(h);
    if (dv > d[i]) continue;
    const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      if (!a && !b && !c) continue;
      const X = x + a, Y = y + b, Z = z + c;
      if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
      const j = at(X, Y, Z);
      if (!grid[j]) continue;
      const nd = dv + hypot(a, b, c) * cell;
      if (nd < d[j] - 1e-9) { d[j] = nd; heapPush(h, nd, j); }
    }
  }
  return d;
}
function volumeRings(V, d, H) {
  const { nx, ny, nz, grid, cell, org, at } = V;
  const step = 0.008 * H, nb = 110;
  const cnt = new Int32Array(nb), sx = new Float64Array(nb), sy = new Float64Array(nb), sz = new Float64Array(nb);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i = at(x, y, z);
    if (!grid[i] || !isFinite(d[i])) continue;
    const b = Math.floor(d[i] / step);
    if (b < 0 || b >= nb) continue;
    cnt[b]++; sx[b] += org[0] + (x + 0.5) * cell; sy[b] += org[1] + (y + 0.5) * cell; sz[b] += org[2] + (z + 0.5) * cell;
  }
  const rings = [];
  for (let b = 0; b < nb; b++) if (cnt[b]) rings.push({ d: (b + 0.5) * step, n: cnt[b], c: [sx[b] / cnt[b], sy[b] / cnt[b], sz[b] / cnt[b]] });
  return rings;
}
/** Where a limb becomes the body: the first ring that is much wider than the limb. */
function limbRoot(rings, H) {
  const mid = [];
  for (const r of rings) if (r.d > 0.08 * H && r.d < 0.30 * H) mid.push(r.n);
  if (!mid.length) return rings.length - 1;
  mid.sort((a, b) => a - b);
  const med = mid[mid.length >> 1];
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    if (r.d < 0.18 * H) continue;
    if (r.n > 2.0 * med + 6) return Math.max(0, i - 2);
  }
  return rings.length - 1;
}
function bendOrMid(rings, i0, i1, farP, H) {
  let bend = 0, bi = -1;
  for (let i = i0 + 2; i <= i1 - 2; i++) {
    const a1 = norm(sub(rings[i].c, rings[i - 2].c)), a2 = norm(sub(rings[i + 2].c, rings[i].c));
    const ang = Math.acos(clamp(dot(a1, a2), -1, 1));
    if (ang > bend) { bend = ang; bi = i; }
  }
  if (bend > 0.30 && bi > 0) return rings[bi].c;
  return lerp(rings[i0].c, farP, 0.5);
}
function nearestRing(rings, i0, i1, y) {
  let best = null, bd = Infinity;
  for (let i = i0; i <= i1 && i < rings.length; i++) { const d = Math.abs(rings[i].c[1] - y); if (d < bd) { bd = d; best = rings[i]; } }
  return best;
}/* ---------------------------------------------------------------- 2D parts of one horizontal slice */
function sliceComponents(V, gy, uOf, vOf) {
  const { nx, nz, grid, at, cell, org } = V;
  if (gy < 0 || gy >= V.ny) return { comps: [] };
  const seen = new Int32Array(nx * nz).fill(-1);
  const comps = [];
  const here = (x, z) => [org[0] + (x + 0.5) * cell, 0, org[2] + (z + 0.5) * cell];
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const i = x + z * nx;
    if (seen[i] >= 0 || !grid[at(x, gy, z)]) continue;
    const id = comps.length;
    const c = { n: 0, su: 0, sv: 0, cells: [] };
    const st = [i]; seen[i] = id;
    while (st.length) {
      const q = st.pop(), qx = q % nx, qz = (q / nx) | 0;
      const w = here(qx, qz), cu = uOf(w), cv = vOf(w);
      c.n++; c.su += cu; c.sv += cv; c.cells.push([cu, cv]);
      if (qx > 0 && seen[q - 1] < 0 && grid[at(qx - 1, gy, qz)]) { seen[q - 1] = id; st.push(q - 1); }
      if (qx < nx - 1 && seen[q + 1] < 0 && grid[at(qx + 1, gy, qz)]) { seen[q + 1] = id; st.push(q + 1); }
      if (qz > 0 && seen[q - nx] < 0 && grid[at(qx, gy, qz - 1)]) { seen[q - nx] = id; st.push(q - nx); }
      if (qz < nz - 1 && seen[q + nx] < 0 && grid[at(qx, gy, qz + 1)]) { seen[q + nx] = id; st.push(q + nx); }
    }
    comps.push(c);
  }
  return { comps };
}
/* ---------------------------------------------------------------- the job */
function joints(input) {
  const t0 = NOW();
  const P = input.position, I = input.index, PF = input.partOfFace;
  const n = P.length / 3, nf = (I.length / 3) | 0;
  if (!n || !nf) throw new Error('joints: empty mesh');
  const notes = [], sure = {};
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const q = P[i * 3 + k]; if (q < mn[k]) mn[k] = q; if (q > mx[k]) mx[k] = q; }
  const H = (mx[1] - mn[1]) || 1;

  const W = weld(P, n, Math.max(H * 1e-5, 1e-9));
  const p = W.p, nv = W.nv;
  const F = new Int32Array(I.length);
  for (let i = 0; i < I.length; i++) F[i] = W.id[I[i]];
  const G = buildGraph(F, nv, p);
  const C = components(nv, G);
  const V = voxelize(p, F, H);
  notes.push('welded ' + n + ' points to ' + nv + '; the main piece has ' + C.size[C.main]);


  // ---- middle of the body, then the walk
  let best = null;
  {
    const { nx, ny, nz, depth, cell, org, at } = V;
    for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
      const i = at(x, y, z); if (!depth[i]) continue;
      const wy = org[1] + (y + 0.5) * cell;
      if (wy < V.mn[1] + 0.28 * H || wy > V.mn[1] + 0.55 * H) continue;
      const wx = org[0] + (x + 0.5) * cell, wz = org[2] + (z + 0.5) * cell;
      const sc = depth[i] * 4 - Math.abs(wx - (mn[0] + mx[0]) / 2) / H - Math.abs(wz - (mn[2] + mx[2]) / 2) / H;
      if (!best || sc > best.score) best = { score: sc, p: [wx, wy, wz] };
    }
  }
  let seed = 0, sd = Infinity;
  for (let v = 0; v < nv; v++) if (C.id[v] === C.main) {
    const d = hypot(p[v * 3] - best.p[0], p[v * 3 + 1] - best.p[1], p[v * 3 + 2] - best.p[2]);
    if (d < sd) { sd = d; seed = v; }
  }
  const dBody = dijkstra(seed, nv, G);
  const tips = findTips(dBody, p, nv, G, C.id, C.main, H);

  // ---- frame: the mirror plane must also pair the far ends, which tells a
  // figure seen from the front from one seen from the side
  const plane = findPlane(V, p, nv, H, tips);
  const th = plane.deg * PI / 180;
  const S = [Math.cos(th), 0, Math.sin(th)];
  const Fw = [S[2], 0, -S[0]];
  const Lf0 = [Fw[2], 0, -Fw[0]];
  const sgn = Lf0[0] * S[0] + Lf0[2] * S[2];
  const cU0 = plane.c * sgn;
  const uOf0 = (q) => q[0] * Lf0[0] + q[2] * Lf0[2];
  const Fw0 = [...Fw];
  const vOf = (q) => q[0] * Fw0[0] + q[2] * Fw0[2];
  const toWorld0 = (du, v, y) => [(du + cU0) * Lf0[0] + v * Fw0[0], y, (du + cU0) * Lf0[2] + v * Fw0[2]];
  const duOf = (q) => uOf0(q) - cU0;
  notes.push('mirror plane ' + plane.deg.toFixed(1) + ' deg at ' + plane.c.toFixed(3) + ' (fit ' + plane.score.toFixed(3) + '), body middle ' + best.p.map((q) => q.toFixed(2)).join(','));

  // ---- pair the tips across the plane
  const near = (a, b) => Math.abs(duOf(a) + duOf(b)) < 0.055 * H && Math.abs(a[1] - b[1]) < 0.055 * H && Math.abs(vOf(a) - vOf(b)) < 0.06 * H;
  const pairs = [], taken = new Set();
  for (let i = 0; i < tips.length; i++) {
    if (taken.has(i)) continue;
    let j = -1, bd = Infinity;
    for (let k = i + 1; k < tips.length; k++) {
      if (taken.has(k) || !near(tips[i].p, tips[k].p)) continue;
      const d = dist(tips[i].p, tips[k].p); if (d < bd) { bd = d; j = k; }
    }
    if (j >= 0) { pairs.push([i, j]); taken.add(i); taken.add(j); }
  }
  for (const pr of pairs) for (const i of pr) if (tips[i].p[1] < mn[1] + 0.85 * H) tipGirth(tips[i], dBody, p, nv, G, C.id, C.main, H);
  for (let i = 0; i < tips.length && pairs.length < 40; i++) if (!taken.has(i) && Math.abs(duOf(tips[i].p)) < 0.09 * H) tipGirth(tips[i], dBody, p, nv, G, C.id, C.main, H);
  const onPlane = (t) => Math.abs(duOf(t.p)) < 0.09 * H;
  let headTopGuess = mx[1];
  {
    const { nx, ny, nz, grid, at, cell, org } = V;
    const area = new Float64Array(ny);
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (grid[at(x, y, z)]) area[y]++;
    let amax = 0;
    for (let y = 0; y < ny; y++) { const wy = org[1] + (y + 0.5) * cell; if (wy > mn[1] + 0.5 * H) amax = Math.max(amax, area[y]); }
    for (let y = ny - 1; y >= 0; y--) { const wy = org[1] + (y + 0.5) * cell; if (wy < mn[1] + 0.5 * H) break; if (area[y] > 0.28 * amax) { headTopGuess = wy; break; } }
  }
  const mirrorP = (q) => { const u = 2 * cU0 - uOf0(q), v = vOf(q); return [u * Lf0[0] + v * Fw[0], q[1], u * Lf0[2] + v * Fw[2]]; };
  const mirrorTip = (t) => ({ v: t.v, p: mirrorP(t.p), d: t.d, girth: t.girth, gmax: t.gmax, ring: t.ring, mirror: true });
  // Is there body at the mirrored place? A tail or a sword has no partner (Sati).
  const solidNear = (q, rad) => {
    const { nx, ny, nz, grid, at, cell, org } = V, m = Math.ceil(rad / cell);
    const X = Math.floor((q[0] - org[0]) / cell), Y = Math.floor((q[1] - org[1]) / cell), Z = Math.floor((q[2] - org[2]) / cell);
    for (let z = Math.max(0, Z - m); z <= Math.min(nz - 1, Z + m); z++) for (let y = Math.max(0, Y - m); y <= Math.min(ny - 1, Y + m); y++) for (let x = Math.max(0, X - m); x <= Math.min(nx - 1, X + m); x++)
      if (grid[at(x, y, z)] && hypot(x - X, y - Y, z - Z) <= m) return true;
    return false;
  };
  const hasPartner = (t) => solidNear(mirrorP(t.p), 0.05 * H);
  // the nearest middle of the limb: climb to the deepest solid cell within reach
  const inside = (q, rad) => {
    const { nx, ny, nz, depth, at, cell, org } = V, m = Math.ceil(rad / cell);
    const X = Math.floor((q[0] - org[0]) / cell), Y = Math.floor((q[1] - org[1]) / cell), Z = Math.floor((q[2] - org[2]) / cell);
    let sx = 0, sz = 0, sw = 0; // a soft mean, deep cells count more: a hard choice would jump when the figure is turned
    if (Y >= 0 && Y < ny) for (let z = Math.max(0, Z - m); z <= Math.min(nz - 1, Z + m); z++) for (let x = Math.max(0, X - m); x <= Math.min(nx - 1, X + m); x++) {
      const px = org[0] + (x + 0.5) * cell, pz = org[2] + (z + 0.5) * cell, d = depth[at(x, Y, z)], e = hypot(px - q[0], pz - q[2]) / (rad + cell); if (!d || e >= 1) continue;
      const w = d * d * (1 - e * e); sx += w * px; sz += w * pz; sw += w;
    }
    const b = sw ? { p: [sx / sw, q[1], sz / sw] } : null;
    return b ? b.p : q;
  };
  // feet: the lowest thin pair
  // the trunk's own centre: feet are the low pair nearest to it
  let bodyU = 0, bodyV = 0, bodyN = 0;
  {
    const { nx, ny, nz, grid, cell, org, at } = V;
    for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      if (!grid[at(x, y, z)]) continue;
      const wy = org[1] + (y + 0.5) * cell;
      if (wy < V.mn[1] + 0.35 * H || wy > V.mn[1] + 0.6 * H) continue;
      const q = [org[0] + (x + 0.5) * cell, 0, org[2] + (z + 0.5) * cell];
      bodyU += duOf(q); bodyV += vOf(q); bodyN++;
    }
    if (bodyN) { bodyU /= bodyN; bodyV /= bodyN; }
  }
  let feet = null;
  {
    const cands = [];
    for (const pr of pairs) {
      const a = tips[pr[0]], b = tips[pr[1]];
      if (a.girth > 0.09 * H || b.girth > 0.09 * H) continue;
      const y = (a.p[1] + b.p[1]) / 2;
      if (y > mn[1] + 0.22 * H) continue;
      const mu = (duOf(a.p) + duOf(b.p)) / 2, mv = (vOf(a.p) + vOf(b.p)) / 2;
      cands.push({ a: pr[0], b: pr[1], y, sc: Math.abs(mu - bodyU) + Math.abs(mv - bodyV) + 0.8 * (y - mn[1]) / H });
    }
    for (let k = 0; k < tips.length; k++) {
      const t = tips[k];
      if (t.girth > 0.09 * H || t.p[1] > mn[1] + 0.22 * H || !hasPartner(t) || Math.abs(duOf(t.p)) < 0.03 * H) continue;
      cands.push({ a: k, b: -1, y: t.p[1], sc: Math.abs(duOf(t.p) - bodyU) + Math.abs(vOf(t.p) - bodyV) + 0.8 * (t.p[1] - mn[1]) / H + 0.03 });
    }
    cands.sort((x, y) => x.sc - y.sc);
    if (cands.length) {
      const c = cands[0];
      if (c.b < 0) { tips.push(mirrorTip(tips[c.a])); c.b = tips.length - 1; c.single = true; }
      feet = c;
    }
  }
  // the head: the thickest tip on the plane
  let headTip = null;
  for (let i = 0; i < tips.length; i++) {
    const t = tips[i];
    if (!onPlane(t)) continue;
    if (feet && t.p[1] < feet.y + 0.3 * H) continue;
    if (!headTip || t.girth > headTip.girth * 1.3) headTip = t;
  }
  if (!headTip) for (let i = 0; i < tips.length; i++) {
    const t = tips[i];
    if (Math.abs(duOf(t.p)) < 0.16 * H && (!headTip || t.girth > headTip.girth)) headTip = t;
  }
  // hands: the remaining thin end, below the head, the furthest to the side
  let hands = null;
  {
    const cands = [];
    for (const pr of pairs) {
      if (feet && pr[0] === feet.a && pr[1] === feet.b) continue;
      const a = tips[pr[0]], b = tips[pr[1]];
      if (a.girth > 0.10 * H || b.girth > 0.10 * H) continue;
      if (a.p[1] > headTopGuess - 0.02 * H || b.p[1] > headTopGuess - 0.02 * H) continue;
      if (feet && (a.p[1] < feet.y + 0.10 * H || b.p[1] < feet.y + 0.10 * H)) continue;
      if (Math.abs(duOf(a.p)) < 0.08 * H || Math.abs(duOf(b.p)) < 0.08 * H) continue;
      const sc = Math.abs(duOf(a.p)) + Math.abs(duOf(b.p)) + 0.5 * (1 - (a.p[1] - mn[1]) / H) + 0.5 * (1 - (b.p[1] - mn[1]) / H);
      cands.push({ a: pr[0], b: pr[1], sc });
    }
    for (let k = 0; k < tips.length; k++) {
      const t = tips[k];
      if (t.girth > 0.10 * H || Math.abs(duOf(t.p)) < 0.10 * H) continue;
      if (t.p[1] > headTopGuess - 0.02 * H || !hasPartner(t)) continue;
      if (feet && t.p[1] < feet.y + 0.10 * H) continue;
      cands.push({ a: k, b: -1, sc: 2 * Math.abs(duOf(t.p)) + 1.0 * (1 - (t.p[1] - mn[1]) / H) + 0.05 });
    }
    cands.sort((x, y) => y.sc - x.sc);
    if (cands.length) {
      const c = cands[0];
      if (c.b < 0) { tips.push(mirrorTip(tips[c.a])); c.b = tips.length - 1; c.single = true; }
      hands = c;
    }
  }
  // the two legs: from the floor up, a pair left and right of the middle in every slice (Sati)
  const rows = [];
  let crotchY = mn[1] + 0.3 * H, miss = 0;
  for (let gy = 0; gy < V.ny; gy++) {
    const y = V.org[1] + (gy + 0.5) * V.cell; if (y < mn[1]) continue; if (y > mn[1] + 0.5 * H) break;
    const cs = sliceComponents(V, gy, uOf0, vOf).comps.filter((c) => c.n > 3).map((c) => ({ n: c.n, u: c.su / c.n - cU0, v: c.sv / c.n, cells: c.cells }));
    let b = null;
    for (const a of cs) for (const c of cs) {
      if (a.u < 0.02 * H || c.u > -0.02 * H || Math.abs(a.u + c.u) > 0.09 * H || Math.abs(a.v - c.v) > 0.12 * H || Math.max(a.n, c.n) > 3 * Math.min(a.n, c.n)) continue;
      const s = Math.min(a.n, c.n) * V.cell * V.cell / (H * H) * 20 - Math.abs(a.u + c.u) / H - 0.7 * Math.abs((a.v + c.v) / 2 - bodyV) / H;
      if (!b || s > b.s) b = { s, y, l: a, r: c };
    }
    // two legs that touch: one piece across the middle, but thin in the middle and thick on both sides
    const both = cs.filter((c) => Math.abs(c.u) < 0.06 * H).sort((a, c) => c.n - a.n)[0];
    if (both && (!b || Math.max(b.l.u, -b.r.u) > 0.2 * H || both.n > 3 * (b.l.n + b.r.n))) {
      const hl = { n: 0, u: 0, v: 0 }, hr = { n: 0, u: 0, v: 0 };
      // how much of the piece lies at each distance from the middle, softly counted: a grid that lies askew must not matter
      for (const [cu, cv] of both.cells) { const du = cu - cU0, h = du > 0 ? hl : hr; h.n++; h.u += du; h.v += cv; }
      const much = (at) => both.cells.reduce((s, q) => s + Math.max(0, 1 - Math.abs(Math.abs(q[0] - cU0) - at) / (2 * V.cell)) + Math.max(0, 1 - (Math.abs(q[0] - cU0) + at) / (2 * V.cell)), 0);
      let most = 0; for (let k = 1; k * V.cell < 0.25 * H; k++) most = Math.max(most, much(k * V.cell));
      const mid = much(0);
      b = null;
      if (mid < 0.9 * most && hl.n > 3 && hr.n > 3) { for (const h of [hl, hr]) { h.u /= h.n; h.v /= h.n; } b = { s: 0, y, l: hl, r: hr, touch: true }; }
    }
    if (!b) for (const a of cs) {
      // one leg grown together with a tail: the free one stands for both
      if (both && both.n > 2 * a.n) continue; // a fingertip beside two feet that touch is no leg
      if (Math.abs(a.u) < 0.04 * H || Math.abs(a.u) > 0.25 * H || a.n * V.cell * V.cell > 0.03 * H * H || Math.abs(a.v - bodyV) > 0.2 * H) continue;
      if (!solidNear(mirrorP(toWorld0(a.u, a.v, y)), 0.02 * H)) continue;
      const m = { n: a.n, u: -a.u, v: a.v }; b = { s: 0, y, l: a.u > 0 ? a : m, r: a.u > 0 ? m : a, one: true }; break;
    }
    // a leg goes on where it was: arms beside the body are no legs
    const was = rows.at(-1); if (b && was && Math.max(Math.abs(b.l.u - was.l.u), Math.abs(b.r.u - was.r.u)) > 0.06 * H) b = null;
    if (b) { rows.push(b); miss = 0; crotchY = y; } else if (rows.length && ++miss > 2) break;
  }
  const ymin = V.mn[1], ytop = V.mx[1];
  const L = profile(V, uOf0, vOf);
  const A = smoothA(L, 2);
  // the outline seen from the front: how wide the figure is round its middle in every slice (hollow helmets do not matter)
  const N = new Float64Array(L.length);
  { const { nx, ny, nz, grid, cell, org, at } = V, M = Math.ceil(0.6 * H / cell);
    for (let y = 0; y < ny && y < N.length; y++) {
      const row = new Uint8Array(2 * M + 1);
      for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) if (grid[at(x, y, z)]) { const k = Math.round(duOf([org[0] + (x + 0.5) * cell, 0, org[2] + (z + 0.5) * cell]) / cell) + M; if (k >= 0 && k <= 2 * M) row[k] = 1; }
      let a = M, b = M; while (a > 0 && (row[a - 1] || row[a - 2])) a--; while (b < 2 * M && (row[b + 1] || row[b + 2])) b++;
      N[y] = b - a + 1;
    } }
  // ---- head top: the highest slice that is more than a stalk
  let amax = 0;
  for (let i = 0; i < L.length; i++) if (L[i].y > ymin + 0.5 * H) amax = Math.max(amax, A[i]);
  let headTopY = ytop;
  for (let i = L.length - 1; i >= 0; i--) {
    if (L[i].y < ymin + 0.5 * H) break;
    if (A[i] > 0.28 * amax) { headTopY = L[i].y; break; }
  }
  // ---- neck: the narrowest ring between the chest and the head, else the sharpest crease
  const shoulderGuess = headTopY - 0.38 * H;
  // The neck is the first narrow ring under the head's widest ring: walk down
  // from that widest ring until the body starts to widen again.
  const lo = Math.max(shoulderGuess - 0.10 * H, ymin + 0.22 * H);
  const hi = Math.max(lo + 0.02 * H, headTopY - 0.02 * H);
  let neckY = (lo + hi) / 2;
  {
    // from the head's widest ring down to the first real narrowing: the body widens again under it (Sati)
    let im = -1;
    for (let i = L.length - 1; i >= 0; i--) { if (L[i].y > headTopY) continue; if (L[i].y < headTopY - 0.36 * H) break; if (im < 0 || N[i] >= 0.97 * N[im]) im = i; }
    let m = im, low = N[im] ?? 0;
    for (let i = im; i >= 0 && L[i].y > ymin + 0.36 * H; i--) { if (N[i] <= N[m] || (N[i] <= low + 1.01 && N[m] <= low + 1.01)) { m = i; low = Math.min(low, N[i]); } else if (N[i] > 1.15 * N[m] && N[m] < 0.92 * N[im]) break; }
    if (m >= 0 && N[m] < 0.92 * N[im]) neckY = L[m].y;
    else notes.push('no neck to see: placed by proportion');
  }
  // ---- hands: the pair with the longest way from the spine, walked inside the body, both sides counted together (Sati)
  {
    const { nx, ny, nz, grid, cell, org, at } = V, N3 = nx * ny * nz, d = new Float32Array(N3).fill(1e9), B = [[]], P3 = (i) => [org[0] + (i % nx + 0.5) * cell, org[1] + ((((i / nx) | 0) % ny) + 0.5) * cell, org[2] + (((i / (nx * ny)) | 0) + 0.5) * cell];
    for (let i = 0; i < N3; i++) if (grid[i]) { const q = P3(i); if (q[1] > crotchY && q[1] < neckY && Math.abs(duOf(q)) < cell && Math.abs(vOf(q) - bodyV) < 0.1 * H) { d[i] = 0; B[0].push(i); } }
    for (let k = 0; k < B.length; k++) for (const i of B[k] ?? []) { if (Math.round(d[i] * 4) !== k) continue; const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0;
      for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const X = x + a, Y = y + b, Z = z + c; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue; const q = at(X, Y, Z); if (!grid[q]) continue; const v = d[i] + Math.hypot(a, b, c); if (v < d[q] - 1e-4) { d[q] = v; (B[Math.round(v * 4)] ??= []).push(q); } } }
    let b = null; const all = [];
    for (let i = 0; i < N3; i++) { if (d[i] > 1e8) continue; const q = P3(i); if (duOf(q) < 0.1 * H || q[1] > neckY + 0.02 * H || q[1] < crotchY - 0.06 * H) continue; const m = mirrorP(q); let e = -1;
      const X = Math.floor((m[0] - org[0]) / cell), Y = Math.floor((m[1] - org[1]) / cell), Z = Math.floor((m[2] - org[2]) / cell);
      for (let c = -1; c < 2; c++) for (let g = -1; g < 2; g++) for (let a = -1; a < 2; a++) { const x = X + a, y = Y + g, z = Z + c; if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue; const f = d[at(x, y, z)]; if (f < 1e8 && f > e) e = f; }
      if (e < 0) continue; const s = (d[i] + e) * cell / H + 0.6 * duOf(q) / H + 0.3 * (neckY - q[1]) / H; all.push([s, q]); if (!b || s > b) b = s; }
    if (b) { // the middle of the best few cells, not one single cell
      const near = all.filter((a) => a[0] > b - 0.05), q = [0, 1, 2].map((k) => near.reduce((s, a) => s + a[1][k], 0) / near.length);
      hands = { a: tips.push({ p: q }) - 1, b: tips.push({ p: mirrorP(q) }) - 1 };
    } else hands = null;
  }
  // ---- facing: feet reach forward of the ankles, hands hang a little forward, tails, packs and capes are behind (Sati)
  let sign = 1, facingWhy = 'in doubt, +z';
  {
    const mean = (a) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0, v = (q) => (q.l.v + q.r.v) / 2, lo = rows.filter((q) => q.y < mn[1] + 0.06 * H).map(v), hi = rows.filter((q) => q.y > mn[1] + 0.09 * H && q.y < mn[1] + 0.22 * H).map(v);
    const foot = lo.length && hi.length ? mean(lo) - mean(hi) : 0, hand = hands ? (vOf(tips[hands.a].p) + vOf(tips[hands.b].p)) / 2 - bodyV : 0;
    let far = 0, legV = hi.length ? mean(hi) : bodyV, fr = 0, bk = 0;
    { const { nx, ny, nz, grid, cell, org, at } = V; for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const wy = org[1] + y * cell; if (!grid[at(x, y, z)] || wy < mn[1] + 0.1 * H || wy > mn[1] + 0.5 * H) continue; const q = [org[0] + (x + 0.5) * cell, 0, org[2] + (z + 0.5) * cell], dv = vOf(q) - legV; if (Math.abs(duOf(q)) > 0.3 * H) continue; if (dv > 0.17 * H) fr++; if (dv < -0.17 * H) bk++; } far = (fr - bk) * cell ** 3 / H ** 3; }
    const s = foot / (0.02 * H) + 0.7 * clamp(hand / (0.04 * H), -1, 1) - clamp(far / 0.002, -1.5, 1.5);
    notes.push(`front: feet ${(foot / H).toFixed(3)}, hands ${(hand / H).toFixed(3)}, behind ${far.toFixed(4)}`);
    if (Math.abs(s) > 0.5) { sign = s > 0 ? 1 : -1; facingWhy = 'by feet, hands and tail'; } else if (Fw[2] < 0) sign = -1;
  }
  if (sign < 0) { Fw[0] = -Fw[0]; Fw[2] = -Fw[2]; }
  const Lf = [Fw[2], 0, -Fw[0]];
  const sgn2 = Lf[0] * S[0] + Lf[2] * S[2];
  const cU = plane.c * sgn2;
  const uOf = (q) => q[0] * Lf[0] + q[2] * Lf[2];
  const vvOf = (q) => q[0] * Fw[0] + q[2] * Fw[2];
  const lOf = (q) => uOf(q);
  notes.push('facing ' + Fw.map((q) => q.toFixed(2)).join(',') + ' (' + facingWhy + ')');

  const toWorld = (u, v, y) => [u * Lf[0] + v * Fw[0], y, u * Lf[2] + v * Fw[2]];
  const joints = {}, put = (name, q, s) => { joints[name] = q.map((x) => +x.toFixed(6)); sure[name] = s; };

  const L2 = profile(V, uOf, vvOf);
  const centerAt = (y) => {
    let cu = 0, cv = 0, cn = 0;
    for (const q of L2) if (Math.abs(q.y - y) < 0.03 * H && q.n) { cu += q.cu; cv += q.cv; cn++; }
    return cn ? [cu / cn, cv / cn] : [0, 0];
  };

  const cNeck = centerAt(neckY);
  const headY = neckY + Math.min(0.035 * H, 0.25 * (headTopY - neckY));
  const cHead = centerAt(headY);
  const cTop = centerAt(headTopY);
  put('neck', [cNeck[0] * Lf[0] + cNeck[1] * Fw[0], neckY, cNeck[0] * Lf[2] + cNeck[1] * Fw[2]], 0.7);
  put('head', [cHead[0] * Lf[0] + cHead[1] * Fw[0], headY, cHead[0] * Lf[2] + cHead[1] * Fw[2]], 0.7);
  put('head_top', [cTop[0] * Lf[0] + cTop[1] * Fw[0], headTopY, cTop[0] * Lf[2] + cTop[1] * Fw[2]], 0.65);

  // ---- legs: where the two legs become one, and where the feet are
  const { nx: gnx, ny: gny, nz: gnz, grid: ggrid, cell: gcell, org: gorg, at: gat } = V;
  const widthAt = (y) => {
    let lo = Infinity, hi = -Infinity, n = 0;
    for (let z = 0; z < gnz; z++) for (let x = 0; x < gnx; x++) for (let yy = 0; yy < gny; yy++) {
      if (!ggrid[gat(x, yy, z)]) continue;
      const wy = gorg[1] + (yy + 0.5) * gcell;
      if (Math.abs(wy - y) > gcell) continue;
      const u = uOf0([gorg[0] + (x + 0.5) * gcell, 0, gorg[2] + (z + 0.5) * gcell]) - cU0;
      if (u < lo) lo = u; if (u > hi) hi = u; n++;
    }
    return n ? hi - lo : 0;
  };
  const neckWidth = widthAt(neckY);
  const shoulderY = clamp(neckY - 0.055 * H, ymin + 0.22 * H, neckY - 0.01 * H);
  const shoulderHalf = Math.max(0.05 * H, 0.5 * neckWidth * 1.05);

  if (!rows.length) notes.push('no two legs seen: placed by proportion');
  const legLen = crotchY - ymin;
  const legAt = (side, y) => {
    const near = rows.filter((q) => Math.abs(q.y - y) < 0.03 * H), use = near.length ? near : rows.slice(-3);
    if (!use.length) return [(side === 'l' ? 1 : -1) * 0.08 * H, bodyV];
    return [use.reduce((s, q) => s + q[side].u, 0) / use.length, use.reduce((s, q) => s + q[side].v, 0) / use.length];
  };
  const fwd0 = Fw[0] * Fw0[0] + Fw[2] * Fw0[2];
  for (const side of ['l', 'r']) {
    // Lf may point the other way than Lf0 when the facing was turned round
    const from = fwd0 > 0 ? side : side === 'l' ? 'r' : 'l';
    const ankleY = ymin + Math.min(0.075 * H, 0.35 * Math.max(0.05 * H, legLen)), hipY = crotchY + 0.02 * H, kneeY = (hipY + ankleY) / 2;
    const [hu, hv] = legAt(from, crotchY - 0.03 * H), [ku, kv] = legAt(from, kneeY), [au, av] = legAt(from, ankleY + 0.02 * H), [fu, fv] = legAt(from, ymin + 0.02 * H);
    const ok = rows.length > 2;
    const held = (q) => V.inMesh(q) ? q : inside(q, 0.08 * H);
    put('hip_' + side, held(toWorld0(hu, hv, hipY)), ok ? 0.8 : 0.3);
    put('knee_' + side, held(toWorld0(ku, kv, kneeY)), ok ? 0.65 : 0.3);
    put('ankle_' + side, held(toWorld0(au, av, ankleY)), ok ? 0.8 : 0.3);
    const toe = toWorld0(fu, fv, ymin + 0.02 * H); toe[0] += Fw[0] * 0.04 * H; toe[2] += Fw[2] * 0.04 * H;
    put('toe_' + side, toe, ok ? 0.7 : 0.25);
  }

  // ---- arms: from the hand end to a shoulder inside the trunk
  for (const side of ['l', 'r']) {
    const s = (side === 'l' ? 1 : -1) * (Lf[0] * Lf0[0] + Lf[2] * Lf0[2] > 0 ? 1 : -1);
    let tip = null;
    if (hands) for (const k of [hands.a, hands.b]) if (duOf(tips[k].p) * s > 0) tip = tips[k];
    const half = Math.max(0.06 * H, 0.42 * Math.min(widthAt(shoulderY), tip ? 1.7 * Math.abs(duOf(tip.p)) : 1e9));
    const both = (q, rad) => { const a = inside(q, rad), b = mirrorP(inside(mirrorP(q), rad)); return a.map((x, k) => (x + b[k]) / 2); }; // left and right agree
    const shoulderP = both(toWorld0(s * half, bodyV, shoulderY), 0.04 * H);
    const tipP = tip ? tip.p : toWorld0(s * half * 1.5, bodyV, shoulderY - 0.22 * H);
    const armLen = dist(tipP, shoulderP) || 1, hlen = clamp(0.24 * armLen, 0.05 * H, 0.15 * H);
    const wristP = both(lerp(tipP, shoulderP, hlen / armLen), 0.04 * H);
    put('shoulder_' + side, shoulderP, tip ? 0.6 : 0.3);
    put('elbow_' + side, both(lerp(shoulderP, wristP, 0.5), 0.05 * H), tip ? 0.5 : 0.25);
    put('wrist_' + side, wristP, tip ? 0.8 : 0.25);
    put('hand_' + side, lerp(tipP, wristP, 0.35), tip ? 0.85 : 0.25);
  }
  // ---- hips and chest
  const hipY = Math.min(crotchY + 0.03 * H, neckY - 0.15 * H);
  // on the trunk's own middle: a tail or a pack must not pull the spine back (Sati)
  const mid = (y) => { const q = inside(toWorld0(0, bodyV, y), 0.05 * H), d = toWorld0(0, vOf(q), y); return d; };
  put('hips', mid(hipY), 0.8);
  put('chest', mid(hipY + 0.62 * (neckY - hipY)), 0.8);

  // ---- part borders: a closed ring within 15% of the limb pulls the joint
  if (PF && PF.length === nf) {
    const pull = applyBorders(joints, sure, PF, F, p, nv, G, H, { Lf, Fw });
    if (pull) notes.push(pull);
  }

  // ---- what was not found at all is placed by this body's proportions
  for (const nm of NAMES) if (!joints[nm]) {
    const base = nm.replace(/_[lr]$/, '');
    const s = nm.endsWith('_r') ? -1 : 1;
    const q = { head_top: [0, headTopY, 0], head: [0, headY, 0], neck: [0, neckY, 0], chest: [0, hipY + 0.6 * (neckY - hipY), 0], hips: [0, hipY, 0], shoulder: [0.12 * H * s, neckY - 0.06 * H, 0], elbow: [0.24 * H * s, neckY - 0.12 * H, 0], wrist: [0.34 * H * s, neckY - 0.18 * H, 0], hand: [0.37 * H * s, neckY - 0.2 * H, 0], hip: [0.07 * H * s, crotchY, 0], knee: [0.07 * H * s, (crotchY + ymin) / 2, 0], ankle: [0.07 * H * s, ymin + 0.06 * H, 0], toe: [0.07 * H * s, ymin + 0.01 * H, 0.06 * H] }[base] || [0, 0, 0];
    put(nm, [q[0] * Lf[0] + q[2] * Fw[0], q[1], q[0] * Lf[2] + q[2] * Fw[2]], 0.25);
  }

  // order of joints for a stable result
  const out = {};
  for (const nm of NAMES) out[nm] = joints[nm];
  const height = +(mx[1] - mn[1]).toFixed(6);
  return {
    joints: out, sure, facing: [Fw[0], 0, Fw[2]], height,
    ms: +(NOW() - t0).toFixed(1), notes,
    plane: { angle: plane.deg, offset: plane.c, fit: plane.score },
    legRadius: rows.length ? Math.sqrt(rows.map((q) => Math.min(q.l.n, q.r.n)).sort((a, b) => a - b)[rows.length >> 1] * gcell * gcell / PI) : 0.05 * H,
    hasPartner: (q) => solidNear(mirrorP(q), 0.05 * H), left: [Lf0[0], 0, Lf0[2]].map((x) => x * (fwd0 > 0 ? 1 : -1)),
    _V: V, _prof: L, _tips: tips, _pairs: pairs, _feet: feet, _hands: hands, _headTip: headTip, _headTopY: headTopY, _neckY: neckY, _shoulderY: shoulderGuess, _crotchY: crotchY, _amax: amax,
  };
}

/* ---------------------------------------------------------------- part borders */
function applyBorders(joints, sure, PF, F, p, nv, G, H, frame) {
  // border edges: shared by two faces of different parts
  const key = (a, b) => a < b ? a * 67108864 + b : b * 67108864 + a;
  const seen = new Map();
  for (let f = 0; f < PF.length; f++) for (let k = 0; k < 3; k++) {
    const a = F[f * 3 + k], b = F[f * 3 + (k + 1) % 3];
    const kk = key(a, b);
    const o = seen.get(kk);
    if (o === undefined) seen.set(kk, f);
    else if (o >= 0 && PF[o] !== PF[f]) { seen.set(kk, -1 - f); }
  }
  const edges = [];
  for (const [kk, v] of seen) if (v < 0) edges.push(kk);
  if (!edges.length) return null;
  let pulled = 0;
  for (const nm of Object.keys(joints)) {
    if (!/_(l|r)$/.test(nm)) continue;
    const base = nm.replace(/_[lr]$/, '');
    if (!['elbow', 'knee', 'wrist', 'ankle'].includes(base)) continue;
    const parent = PARENT[nm], child = Object.keys(PARENT).find((k) => PARENT[k] === nm);
    if (!child) continue;
    const j = joints[nm], pa = joints[parent], ch = joints[child];
    const limb = sub(ch, pa), limbLen = len(limb);
    if (limbLen < 0.02 * H) continue;
    const axis = norm(limb);
    // border points within 15% of the limb length of the joint
    const pts = [];
    for (const kk of edges) {
      const a = Math.floor(kk / 67108864), b = kk - a * 67108864;
      const q = [(p[a * 3] + p[b * 3]) / 2, (p[a * 3 + 1] + p[b * 3 + 1]) / 2, (p[a * 3 + 2] + p[b * 3 + 2]) / 2];
      if (dist(q, j) < 0.15 * limbLen) pts.push(q);
    }
    if (pts.length < 8) continue;
    // does the border run around the limb? project it on the plane across the axis
    const u0 = Math.abs(axis[0]) < 0.9 ? norm([1, 0, 0]) : norm([0, 1, 0]);
    const e1 = norm(sub(u0, mul(axis, dot(u0, axis)))), e2 = [axis[1] * e1[2] - axis[2] * e1[1], axis[2] * e1[0] - axis[0] * e1[2], axis[0] * e1[1] - axis[1] * e1[0]];
    const sectors = new Uint8Array(12);
    let along = 0;
    for (const q of pts) {
      const d = sub(q, j);
      const ang = Math.atan2(dot(d, e2), dot(d, e1));
      sectors[Math.floor(((ang + PI) / (2 * PI)) * 12) % 12] = 1;
      along += dot(d, axis);
    }
    let cover = 0; for (let i = 0; i < 12; i++) cover += sectors[i];
    if (cover < 8) continue;                       // not a ring: counts for nothing
    const t = along / pts.length;
    if (Math.abs(t) > 0.15 * limbLen) continue;
    const q = add(j, mul(axis, t));
    joints[nm] = q.map((x) => +x.toFixed(6));
    sure[nm] = Math.max(sure[nm] || 0, 0.9);
    pulled++;
  }
  return pulled ? 'a closed part border pulled ' + pulled + ' joint' + (pulled > 1 ? 's' : '') : null;
}

/* ---------------------------------------------------------------- the person's four dots */
function correct(result, name, q) {
  if (!result || !result.joints || !result.joints[name]) return result;
  result = { ...result, joints: { ...result.joints }, sure: { ...result.sure } };
  const S = [Math.cos((result.plane?.angle || 0) * PI / 180), 0, Math.sin((result.plane?.angle || 0) * PI / 180)];
  const refl = (v) => sub(v, mul(S, 2 * dot(v, S)));
  const move = (nm, d) => {
    const seen = new Set(), st = [nm];
    while (st.length) {
      const k = st.pop(); if (seen.has(k)) continue; seen.add(k);
      if (result.joints[k]) result.joints[k] = add(result.joints[k], d).map((x) => +x.toFixed(6));
      for (const c of Object.keys(PARENT)) if (PARENT[c] === k) st.push(c);
    }
  };
  const d = sub(q, result.joints[name]);
  move(name, d);
  const m = MIRROR[name];
  if (m) { move(m, refl(d)); result.sure[m] = 1; }
  result.sure[name] = 1;
  result.notes = [...(result.notes || []), 'the person moved ' + name + (m ? ' and ' + m : '')];
  return result;
}

return { joints, correct } })();
const { weights, walk, moving, TREE } = (() => {
// Bones, weights, a walk and one moving GLB from joints(). Ours, no dependencies, browser and node. (Sati, 25 Dec 2026)
// Every bone keeps the axes of the world, so a turn is written the way you see it.
const TREE = [['hips', null], ['chest', 'hips'], ['neck', 'chest'], ['head', 'neck'], ...['l', 'r'].flatMap((s) => [['shoulder_' + s, 'chest'], ['elbow_' + s, 'shoulder_' + s], ['wrist_' + s, 'elbow_' + s], ['hip_' + s, 'hips'], ['knee_' + s, 'hip_' + s], ['ankle_' + s, 'knee_' + s]])]
const END = { hips: 'chest', chest: 'neck', neck: 'head', head: 'head_top', shoulder: 'elbow', elbow: 'wrist', wrist: 'hand', hip: 'knee', knee: 'ankle', ankle: 'toe' }
const endOf = (n) => { const [a, s] = n.split('_'); return END[a] + (s ? '_' + s : '') }

function weights(position, r) {
  const V = r._V, { nx, ny, nz, grid, cell, org } = V, J = r.joints, H = r.height, N = nx * ny * nz, n = position.length / 3
  const cellOf = (q) => [0, 1, 2].map((k) => Math.max(0, Math.min([nx, ny, nz][k] - 1, Math.floor((q[k] - org[k]) / cell)))), at = (c) => V.at(c[0], c[1], c[2])
  const steps = []; for (let z = -1; z < 2; z++) for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) if (x || y || z) steps.push([x, y, z, Math.hypot(x, y, z)])
  // how far is every cell from each bone, walking INSIDE the body: a hand beside the hip is far from the hip
  const far = TREE.map(([name]) => {
    const d = new Float32Array(N).fill(1e9), B = []; const push = (i, v) => { const k = Math.round(v * 4); (B[k] ??= []).push(i) }
    const a = J[name], b = J[endOf(name)], m = Math.max(2, Math.ceil(Math.hypot(...a.map((x, k) => x - b[k])) / cell * 2))
    for (let i = 0; i <= m; i++) { const c = at(cellOf(a.map((x, k) => x + (b[k] - x) * i / m))); if (d[c]) { d[c] = 0; push(c, 0) } }
    for (let k = 0; k < B.length; k++) for (const i of B[k] ?? []) { if (Math.round(d[i] * 4) !== k) continue
      const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0; for (const [dx, dy, dz, w] of steps) { const X = x + dx, Y = y + dy, Z = z + dz; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue; const j = V.at(X, Y, Z), v = d[i] + w * (grid[j] ? 1 : 4); if (v < d[j] - 1e-4) { d[j] = v; push(j, v) } } }
    return d })
  const id = Object.fromEntries(TREE.map(([a], i) => [a, i])), ji = new Uint16Array(n * 4), jw = new Float32Array(n * 4), neckY = J.neck[1], cache = new Map()
  for (let v = 0; v < n; v++) {
    const q = [position[v * 3], position[v * 3 + 1], position[v * 3 + 2]], key = q.join(); let w = cache.get(key)
    if (!w) {
      w = new Float32Array(TREE.length)
      const up = Math.max(0, Math.min(1, (q[1] - (neckY - 0.02 * H)) / (0.05 * H))) // above the neck all is head: a face never bends
      if (up < 1) {
        const f = cellOf(q).map((c, k) => (q[k] - org[k]) / cell - 0.5), b = f.map(Math.floor), D = far.map(() => 0); let sum = 0
        for (let c = 0; c < 8; c++) { const g = [b[0] + (c & 1), b[1] + ((c >> 1) & 1), b[2] + (c >> 2)]; if (g.some((x, k) => x < 0 || x >= [nx, ny, nz][k])) continue; const t = g.reduce((s, x, k) => s * (1 - Math.abs(f[k] - x)), 1), i = at(g); sum += t; for (let k = 0; k < D.length; k++) D[k] += t * Math.min(far[k][i], 200) }
        const leg = /^(hip|knee|ankle)_/, alone = q[1] < J.shoulder_l[1] && !r.hasPartner(q) // a tail or a sword hangs on the hips
        let near = 1e9; for (let k = 0; k < D.length; k++) near = Math.min(near, D[k] / (sum || 1))
        for (let k = 0; k < D.length; k++) { const d = D[k] / (sum || 1); w[k] = 1 / (0.6 + d) ** 4 * (TREE[k][0] === 'head' ? 0 : 1) * (d > near + 0.16 * H / cell ? 0 : 1) }
        if (alone) { w.fill(0); w[id.hips] = 1 }
        // clearly behind the leg is no leg: a tail hangs on the hips and does not swing with the steps
        const y = q[1], K = ['ankle_l', 'knee_l', 'hip_l'].map((a) => J[a]), F = r.facing, fwd = (p) => p[0] * F[0] + p[2] * F[2], legV = y < K[0][1] ? fwd(K[0]) : y < K[1][1] ? fwd(K[0]) + (fwd(K[1]) - fwd(K[0])) * (y - K[0][1]) / (K[1][1] - K[0][1]) : fwd(K[1]) + (fwd(K[2]) - fwd(K[1])) * Math.min(1, (y - K[1][1]) / (K[2][1] - K[1][1])), R = Math.max(r.legRadius, 0.04 * H)
        const back = Math.max(0, Math.min(1, (legV - fwd(q) - 1.15 * R) / (0.5 * R))); if (back) for (const [a] of TREE) if (leg.test(a)) { const x = w[id[a]] * back; w[id[a]] -= x; w[id.hips] += x }
        // a leg moves nothing above the hip's height, so a coat hangs still
        const over = Math.max(0, Math.min(1, (q[1] - J.hip_l[1]) / (0.05 * H) + 0.5)); if (over) for (const [a] of TREE) if (leg.test(a)) { const x = w[id[a]] * over; w[id[a]] -= x; w[id.hips] += x }
      }
      let s = 0; for (const x of w) s += x; for (let k = 0; k < w.length; k++) w[k] = w[k] / (s || 1) * (1 - up); w[id.head] += up; cache.set(key, w)
    }
    const top = [...w.keys()].sort((a, b) => w[b] - w[a]).slice(0, 4), s = top.reduce((a, k) => a + w[k], 0)
    top.forEach((k, i) => { ji[v * 4 + i] = w[k] ? k : 0; jw[v * 4 + i] = w[k] / s })
  }
  return { ji, jw }
}
const turn = (axis, a) => [axis[0] * Math.sin(a / 2), axis[1] * Math.sin(a / 2), axis[2] * Math.sin(a / 2), Math.cos(a / 2)]
function walk(r, { seconds = 1.1, frames = 24, swing = 0.5 } = {}) {
  const J = r.joints, L = r.left, F = r.facing, U = [0, 1, 0], leg = J.hip_l[1] - J.ankle_l[1], times = [], rot = {}, move = [], out = Math.abs(J.hand_l[1] - J.shoulder_l[1]) < 0.7 * Math.hypot(J.hand_l[0] - J.shoulder_l[0], J.hand_l[2] - J.shoulder_l[2])
  const set = (n, q) => (rot[n] ??= []).push(...q)
  for (let i = 0; i <= frames; i++) { const p = i / frames * 2 * Math.PI; times.push(i / frames * seconds)
    for (const [s, k] of [['l', 0], ['r', Math.PI]]) { const h = -swing * Math.sin(p + k), n = 0.8 * swing * Math.max(0, Math.cos(p + k)) ** 1.5, m = s === 'l' ? 1 : -1
      set('hip_' + s, turn(L, h)); set('knee_' + s, turn(L, n)); set('ankle_' + s, turn(L, -0.7 * (h + n)))
      set('shoulder_' + s, out ? turn(F, m * 0.22 * Math.sin(p * 2)) : turn(L, 0.7 * swing * Math.sin(p + k))); set('elbow_' + s, out ? turn(F, m * 0.12 * Math.sin(p * 2 - 0.6)) : turn(L, -0.25 - 0.15 * Math.sin(p + k))) }
    set('chest', turn(U, -0.06 * Math.sin(p))); set('neck', turn(U, 0.06 * Math.sin(p))); set('hips', turn(F, 0.035 * Math.cos(p)))
    move.push(J.hips[0], J.hips[1] - leg * (1 - Math.cos(swing * Math.sin(p))) * 0.8, J.hips[2]) }
  return { times, rot, move }
}
// Puts bones, weights and the walk INTO the GLB it came from: triangles, skin and paint stay byte for byte.
function moving(glb, r, W, w) {
  const u = new Uint8Array(glb), dv = new DataView(u.buffer, u.byteOffset, u.byteLength), n = dv.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(u.subarray(20, 20 + n))), bl = dv.getUint32(20 + n, true), parts = [u.subarray(28 + n, 28 + n + bl)]; let size = bl
  const add = (a, type, ct, extra = {}) => { const pad = -size & 3; if (pad) { parts.push(new Uint8Array(pad)); size += pad } const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); j.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: b.length }); parts.push(b); size += b.length; j.accessors.push({ bufferView: j.bufferViews.length - 1, componentType: ct, type, count: a.length / { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type], ...extra }); return j.accessors.length - 1 }
  const mesh = j.nodes.findIndex((x) => x.mesh === 0), first = j.nodes.length, at = Object.fromEntries(TREE.map(([a], i) => [a, first + i])), J = r.joints
  for (const [a, up] of TREE) j.nodes.push({ name: a, translation: J[a].map((x, k) => x - (up ? J[up][k] : 0)), ...(TREE.some((t) => t[1] === a) ? { children: TREE.filter((t) => t[1] === a).map((t) => at[t[0]]) } : {}) })
  const inv = new Float32Array(TREE.flatMap(([a]) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -J[a][0], -J[a][1], -J[a][2], 1])), p = j.meshes[0].primitives[0]
  p.attributes.JOINTS_0 = add(W.ji, 'VEC4', 5123); p.attributes.WEIGHTS_0 = add(W.jw, 'VEC4', 5126)
  j.skins = [{ inverseBindMatrices: add(inv, 'MAT4', 5126), joints: TREE.map(([a]) => at[a]), skeleton: first }]; j.nodes[mesh].skin = 0; j.scenes[j.scene ?? 0].nodes.push(first)
  const T = add(new Float32Array(w.times), 'SCALAR', 5126, { min: [w.times[0]], max: [w.times.at(-1)] }), an = { name: 'walk', samplers: [], channels: [] }
  const ch = (node, path, a, type) => { an.samplers.push({ input: T, output: add(new Float32Array(a), type, 5126), interpolation: 'LINEAR' }); an.channels.push({ sampler: an.samplers.length - 1, target: { node: at[node], path } }) }
  for (const [a, q] of Object.entries(w.rot)) ch(a, 'rotation', q, 'VEC4'); ch('hips', 'translation', w.move, 'VEC3'); j.animations = [an]
  size += -size & 3; j.buffers[0].byteLength = size; let js = new TextEncoder().encode(JSON.stringify(j)); const jl = (js.length + 3) & ~3, o = new Uint8Array(28 + jl + size), od = new DataView(o.buffer); o.fill(32, 20 + js.length, 20 + jl); o.set(js, 20)
  od.setUint32(0, 0x46546c67, true); od.setUint32(4, 2, true); od.setUint32(8, o.length, true); od.setUint32(12, jl, true); od.setUint32(16, 0x4e4f534a, true); od.setUint32(20 + jl, size, true); od.setUint32(24 + jl, 0x004e4942, true)
  let k = 28 + jl; for (const b of parts) { o.set(b, k); k += b.length } return o
}

return { weights, walk, moving, TREE } })();
let r = null, position = null;
self.onmessage = ({ data }) => { const { n } = data; try {
  if (data.do === 'find') { position = data.position; r = joints({ position, index: data.index }); postMessage({ n, joints: r.joints, sure: r.sure, legs: !r.notes.some((t) => /no two legs/.test(t)) }); }
  if (data.do === 'pull') { r = correct(r, data.name, data.q); postMessage({ n, joints: r.joints, sure: r.sure }); }
  if (data.do === 'tie') postMessage({ n, W: weights(position, r), walk: walk(r, { swing: data.swing }), tree: TREE });
  if (data.do === 'file') { const big = { ...r, joints: Object.fromEntries(Object.entries(r.joints).map(([k, v]) => [k, v.map((x) => x * data.s)])) }; const glb = moving(data.glb, big, data.W, walk(big, { swing: data.swing, seconds: data.seconds })); postMessage({ n, glb }, [glb.buffer]); }
} catch (e) { postMessage({ n, error: String(e?.message ?? e) }); } };
