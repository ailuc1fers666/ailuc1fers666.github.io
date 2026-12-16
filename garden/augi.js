// Koki un krūmi: sugu zemo poligonu modeļi (procedurāli, bez trešo pušu failiem) un to zīmēšana.
// Modeļa koordinātas šeit: x austrumi, y ziemeļi, z augšup (kā build_seta.py), metri.
import * as THREE from 'three';

// block = rādiuss ap stumbru / biezo apakšu, kam nevar iziet cauri (m, pie mēroga 1)
export const SPECIES = [
  { key: 'egle', name: 'Liela egle', block: 1.5 },
  { key: 'eglite', name: 'Neliela eglīte', block: 0.55 },
  { key: 'berzs', name: 'Liels bērzs', block: 0.2 },
  { key: 'abele', name: 'Ābele', block: 0.2 },
  { key: 'kirsis', name: 'Ķirsis', block: 0.18 },
  { key: 'piladzis', name: 'Pīlādzis', block: 0.16 },
  { key: 'ozols', name: 'Ozols', block: 0.6 },
  { key: 'kastanis', name: 'Kastanis', block: 0.4 },
  { key: 'plume', name: 'Plūme', block: 0.15 },
  { key: 'goba', name: 'Goba', block: 0.45 },
  { key: 'liepa', name: 'Liepa', block: 0.38 },
  { key: 'cidonija', name: 'Cidoniju krūms', block: 0.55 },
  { key: 'erkskoga', name: 'Ērkšķogu krūms', block: 0.55 },
  { key: 'avenes', name: 'Aveņu krūmi', block: 0.7 },
  { key: 'upene', name: 'Upeņu krūms', block: 0.6 },
  { key: 'tuja_z', name: 'Zaļa liela tūja', block: 1.4 },
  { key: 'tuja_dz', name: 'Dzeltenīga liela tūja', block: 1.4 },
  { key: 'etikkoks_l', name: 'Liels etiķkoks', block: 0.22 },
  { key: 'etikkoks_n', name: 'Neliels etiķkoks', block: 0.12 },
  // tikai jau esošie: sarakstā netiek piedāvāti, bet tos var noņemt
  { key: 'vecais_koks', name: 'Vecais lielais koks', block: 0.35, existing: true },
  { key: 'koks', name: 'Neliels koks', block: 0.22, existing: true },
  { key: 'krums', name: 'Dekoratīvs krūms', block: 1.0, existing: true },
];
export const BY_KEY = Object.fromEntries(SPECIES.map((s) => [s.key, s]));

// ------------------------------------------------------------------ būvētājs
function mulberry(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const unitCache = new Map();
function unit(kind) {                         // vienības daudzskaldnis: virsotnes + trijstūri
  if (unitCache.has(kind)) return unitCache.get(kind);
  const g = kind === 'oct' ? new THREE.OctahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, kind);
  const p = g.attributes.position, verts = [], index = [], seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(4)).join();
    if (!seen.has(key)) { seen.set(key, verts.length); verts.push([p.getX(i), p.getY(i), p.getZ(i)]); }
    index.push(seen.get(key));
  }
  g.dispose();
  const u = { verts, index };
  unitCache.set(kind, u);
  return u;
}

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const lerp = (a, b, t) => add(a, mul(sub(b, a), t));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => mul(a, 1 / (Math.hypot(...a) || 1));

class Builder {
  constructor(seed, low) { this.rand = mulberry(seed); this.low = low; this.P = []; this.C = []; this.n = 0; }
  U(a, b) { return a + (b - a) * this.rand(); }
  // krāsa: skaitlis vai [no, līdz] (jaukums), ar nelielu gaišuma izkliedi
  color(c, spread = 0.12) {
    const col = Array.isArray(c) ? new THREE.Color(c[0]).lerp(new THREE.Color(c[1]), this.rand()) : new THREE.Color(c);
    return col.multiplyScalar(1 + this.U(-spread, spread));
  }
  tri(a, b, c, col) {
    for (const v of [a, b, c]) { this.P.push(v[0], v[2], -v[1]); this.C.push(col.r, col.g, col.b); }
  }
  tube(p0, p1, r0, r1, c, seg = 9) {
    if (this.low) { if (Math.max(r0, r1) < 0.045) return; seg = Math.max(3, Math.round(seg / 2)); }
    const axis = norm(sub(p1, p0));
    const side = norm(cross(axis, Math.abs(axis[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
    const up = cross(axis, side);
    const ring = (p, r) => Array.from({ length: seg }, (_, i) => {
      const a = i / seg * Math.PI * 2;
      return add(p, add(mul(side, Math.cos(a) * r), mul(up, Math.sin(a) * r)));
    });
    const A = ring(p0, r0), B = ring(p1, r1);
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg, col = this.color(c, 0.08);
      this.tri(A[i], A[j], B[j], col);
      this.tri(A[i], B[j], B[i], col);
      if (r1 > 0.05) this.tri(B[i], B[j], p1, col);
    }
  }
  cone(p0, height, radius, c, seg = 14) {      // konuss ar dibenu (egles stāvi)
    const top = add(p0, [0, 0, height]);
    if (this.low) seg = Math.max(7, Math.round(seg * 0.6));
    for (let i = 0; i < seg; i++) {
      const a = i / seg * Math.PI * 2, b = (i + 1) / seg * Math.PI * 2;
      const A = add(p0, [Math.cos(a) * radius, Math.sin(a) * radius, 0]);
      const B = add(p0, [Math.cos(b) * radius, Math.sin(b) * radius, 0]);
      this.tri(A, B, top, this.color(c, 0.1));
      this.tri(B, A, p0, this.color(c, 0.05).multiplyScalar(0.6));
    }
  }
  // kušķis / oga; r: skaitlis vai [rx, ry, rz]
  blob(p, r, c, { detail = 0, jitter = 0.18, noisy = false, turn = true, keep = false } = {}) {
    let s = Array.isArray(r) ? r : [r, r, r];
    let kind = detail;
    if (this.low) {
      if (!keep && Math.max(...s) < 0.5) {      // tālumā: katrs trešais, lielāks un vienkāršāks
        if (this.n++ % 3) return;
        s = mul(s, 1.95); kind = 'oct';
      } else kind = Math.max(0, detail - 2);
    }
    const u = unit(kind), angle = this.U(0, 6.28), ca = Math.cos(angle), sa = Math.sin(angle);
    const tip = turn && !Array.isArray(r) ? this.U(0, 6.28) : 0, ct = Math.cos(tip), st = Math.sin(tip);
    const V = u.verts.map(([x, y, z]) => {
      const k = 1 + this.U(-jitter, jitter);
      const y1 = y * ct - z * st, z1 = y * st + z * ct;
      return add(p, [(x * ca - y1 * sa) * s[0] * k, (x * sa + y1 * ca) * s[1] * k, z1 * s[2] * k]);
    });
    const base = this.color(c);
    for (let i = 0; i < u.index.length; i += 3) {
      // IcosahedronGeometry ir Y-augšup; kā z-augšup lietojam tās pašas virsotnes, orientācija saglabājas
      this.tri(V[u.index[i]], V[u.index[i + 1]], V[u.index[i + 2]], noisy ? this.color(c, 0.1) : base);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
  // nejaušs virziens uz sfēras
  dir() {
    const z = this.U(-1, 1), a = this.U(0, 6.28), k = Math.sqrt(1 - z * z);
    return [k * Math.cos(a), k * Math.sin(a), z];
  }
  // punkts uz elipsoīda čaulas
  shell(center, rx, rz, inner = 0.72) {
    const d = this.dir(), k = this.U(inner, 1);
    return add(center, [d[0] * rx * k, d[1] * rx * k, d[2] * rz * k]);
  }
}

// ------------------------------------------------------------------ krāsas (tās pašas, kas build_seta.py)
const BARK = [0x42382e, 0x5a4c3e], LEAF = 0x8aa845, BIRCH_LEAF = 0x9fb653, BLOSSOM = 0xe6ded6;
const SPRUCE = [0x233f2b, 0x31503a], THUJA = [0x33552a, 0x47672f], THUJA_Y = [0x8a8a34, 0x6c7430];
const SUMAC = 0x7d2f2c;

// build_seta.py tree() pārnesums
function tree(b, { th, cr, trunk = BARK, leaf = LEAF, n = 14, leafs = 7, tr = 0.2, flowers = 0, ends = null }) {
  const top = th + cr * 0.9;
  b.tube([0, 0, 0], [0, 0, th], tr, tr * 0.7, trunk);
  b.tube([0, 0, th], [0, 0, top], tr * 0.7, 0.03, trunk);
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + b.rand(), z0 = th * 0.7 + (top - th * 0.7) * (i / n) * 0.8;
    const r = cr * b.U(0.6, 1) * (1 - 0.35 * i / n);
    const end = [Math.cos(a) * r, Math.sin(a) * r, z0 + r * b.U(0.35, 0.8)];
    const base = [0, 0, z0];
    b.tube(base, end, tr * 0.3, 0.02, trunk, 5);
    if (ends) ends.push(end);
    for (let k = 0; k < leafs; k++) {
      const q = add(lerp(base, end, b.U(0.45, 1.1)), [b.U(-0.45, 0.45), b.U(-0.45, 0.45), b.U(-0.45, 0.45)]);
      b.blob(q, b.U(0.07, 0.17), b.rand() < flowers * 0.7 ? BLOSSOM : leaf);
      b.blob(add(q, [b.U(-0.3, 0.3), b.U(-0.3, 0.3), b.U(-0.3, 0.3)]), b.U(0.06, 0.13), leaf);
    }
  }
}
function thuja(b, color) {
  const ht = 6.8, r = 1.8;
  b.blob([0, 0, ht * 0.42], [r, r, ht * 0.45], color, { detail: 3, noisy: true });
  b.blob([0, 0, ht * 0.74], [r * 0.55, r * 0.55, ht * 0.28], color, { detail: 3, noisy: true });
}
function spruce(b, ht, radius, tiers, colors, stem) {
  b.tube([0, 0, 0], [0, 0, ht * 0.12], stem, stem, BARK);
  for (let i = 0; i < tiers; i++) {
    const z = ht * 0.07 + i * (ht * 0.84) / tiers;
    const h = Math.min(ht * 0.27, ht - z);
    b.cone([0, 0, z], h, radius * (1 - i / (tiers + 1)), colors);
  }
}
// stumbra mizas joslas: krāso īsos posmos
function banded(b, height, r0, r1, base, mark, chance, step = 0.22) {
  const n = Math.ceil(height / step);
  for (let i = 0; i < n; i++) {
    const z0 = i * height / n, z1 = (i + 1) * height / n;
    const a = r0 + (r1 - r0) * i / n, c = r0 + (r1 - r0) * (i + 1) / n;
    b.tube([0, 0, z0], [0, 0, z1], a, c, b.rand() < chance ? mark : base);
  }
}
function limb(b, points, radii, color, seg = 7) {
  for (let i = 0; i + 1 < points.length; i++) b.tube(points[i], points[i + 1], radii[i], radii[i + 1], color, seg);
}
function clump(b, center, spread, count, size, color, opt) {
  for (let i = 0; i < count; i++) b.blob(b.shell(center, spread[0], spread[1], 0.15), b.U(size[0], size[1]), color, opt);
}
// krūma stīgas no zemes ar loku
function canes(b, count, reach, height, droop, color, radius = 0.022) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + b.U(-0.3, 0.3), r = reach * b.U(0.65, 1), z = height * b.U(0.75, 1);
    const p0 = [b.U(-0.08, 0.08), b.U(-0.08, 0.08), 0];
    const p1 = [Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, z];
    const p2 = [Math.cos(a) * r, Math.sin(a) * r, z * (1 - droop)];
    b.tube(p0, p1, radius, radius * 0.8, color, 5);
    b.tube(p1, p2, radius * 0.8, radius * 0.4, color, 4);
    out.push([p0, p1, p2]);
  }
  return out;
}
const along = (cane, t) => (t < 0.5 ? lerp(cane[0], cane[1], t * 2) : lerp(cane[1], cane[2], t * 2 - 1));
const jit = (b, p, k) => add(p, [b.U(-k, k), b.U(-k, k), b.U(-k, k)]);

// ------------------------------------------------------------------ sugas
const BUILD = {
  egle: (b) => spruce(b, 11, 2.5, 8, SPRUCE, 0.24),
  eglite: (b) => spruce(b, 2.4, 0.75, 7, [0x35643c, 0x5b8a4c], 0.08),

  berzs(b) {
    const white = [0xe4e2db, 0xcfccc2], dark = 0x302c28, th = 6.05, cr = 2.2;
    banded(b, th, 0.2, 0.13, white, dark, 0.2);
    b.tube([0, 0, th], [0, 0, th + cr * 1.7], 0.13, 0.02, white);
    for (let i = 0; i < 18; i++) {
      const a = i * 2.4 + b.rand(), z0 = th * 0.72 + (th * 0.55) * (i / 18);
      const r = cr * b.U(0.55, 1) * (1 - 0.35 * i / 18);
      const end = [Math.cos(a) * r, Math.sin(a) * r, z0 + r * b.U(0.7, 1.2)];
      limb(b, [[0, 0, z0], end], [0.055, 0.015], white, 5);
      for (let k = 0; k < 8; k++) b.blob(jit(b, lerp([0, 0, z0], end, b.U(0.45, 1.1)), 0.4), b.U(0.09, 0.19), BIRCH_LEAF);
      // nokarenie zariņi
      for (let k = 1; k <= 6; k++) b.blob(jit(b, add(end, [0, 0, -k * 0.27]), 0.12), [0.07, 0.07, 0.14], BIRCH_LEAF);
    }
    clump(b, [0, 0, th + cr * 1.55], [0.7, 0.9], 20, [0.1, 0.2], BIRCH_LEAF);
  },

  abele: (b) => tree(b, { th: 1.4, cr: 2.4, n: 11, leafs: 8, tr: 0.17, flowers: 0.25 }),

  kirsis(b) {
    const bark = [0x6e2f24, 0x7d3a2a];
    banded(b, 1.9, 0.17, 0.13, bark, 0xb7927e, 0.28, 0.14);
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + b.U(-0.2, 0.2);
      limb(b, [[0, 0, 1.7], [Math.cos(a) * 0.9, Math.sin(a) * 0.9, 3], [Math.cos(a) * 1.3, Math.sin(a) * 1.3, 3.9]], [0.08, 0.045, 0.02], bark);
    }
    const c = [0, 0, 3.35];
    for (let i = 0; i < 330; i++) b.blob(b.shell(c, 1.75, 1.45, 0.55), b.U(0.14, 0.24), [0x2c5524, 0x477a30]);
    for (let i = 0; i < 90; i++) {           // ķirši pa pāriem
      const p = b.shell(c, 1.95, 1.62, 0.96);
      b.blob(p, 0.082, 0xd4102c, { keep: i % 3 === 0 });
      b.blob(add(p, [0.11, 0.05, -0.05]), 0.082, 0xa80c24);
    }
  },

  piladzis(b) {
    const bark = [0x77726a, 0x8a847a], green = [0x547d2e, 0x6f9a3a];
    b.tube([0, 0, 0], [0, 0, 2.3], 0.14, 0.11, bark);
    const centers = [];
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, r = i === 8 ? 0.1 : b.U(0.6, 1.25), z = i === 8 ? 5.9 : b.U(3.7, 5.3);
      const end = [Math.cos(a) * r, Math.sin(a) * r, z];
      limb(b, [[0, 0, 1.8 + i * 0.1], [end[0] * 0.55, end[1] * 0.55, z - 1.1], end], [0.07, 0.04, 0.015], bark, 5);
      centers.push(end);
    }
    for (const c of centers) {
      for (let k = 0; k < 24; k++) b.blob(b.shell(add(c, [0, 0, -0.35]), 0.7, 0.75, 0.2), [0.2, 0.09, 0.05], green);
      for (let u = 0; u < 3; u++) {          // plakani ogu ķekari
        const q = add(c, [b.U(-0.65, 0.65), b.U(-0.65, 0.65), b.U(-0.3, 0.25)]);
        for (let k = 0; k < 7; k++) b.blob(add(q, [b.U(-0.17, 0.17), b.U(-0.17, 0.17), b.U(-0.05, 0.05)]), 0.085, [0xe8420f, 0xf0701a]);
      }
    }
  },

  ozols(b) {
    b.tube([0, 0, 0], [0, 0, 0.6], 0.85, 0.58, 0x46392c, 11);
    b.tube([0, 0, 0.6], [0, 0, 3.2], 0.58, 0.45, 0x46392c, 11);
    b.tube([0, 0, 3.2], [0.3, 0.2, 8], 0.45, 0.1, 0x46392c);
    const green = [0x38561f, 0x55752c];
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + b.U(-0.25, 0.25), r = b.U(3.3, 4.6), z = b.U(5.2, 7.4);
      const mid = [Math.cos(a) * r * 0.45 + b.U(-0.3, 0.3), Math.sin(a) * r * 0.45 + b.U(-0.3, 0.3), z - 1.1];
      const end = [Math.cos(a) * r, Math.sin(a) * r, z];
      limb(b, [[0, 0, 2.4 + (i % 3) * 0.4], mid, end], [0.28, 0.18, 0.05], 0x46392c);
      clump(b, end, [1.4, 1.0], 22, [0.28, 0.46], green);
      clump(b, add(mid, [0, 0, 1.1]), [1.2, 0.9], 12, [0.28, 0.46], green);
    }
    for (let i = 0; i < 4; i++) clump(b, [b.U(-1.6, 1.6), b.U(-1.6, 1.6), b.U(8, 9.4)], [1.7, 1.2], 26, [0.3, 0.5], green);
  },

  kastanis(b) {
    b.tube([0, 0, 0], [0, 0, 2.6], 0.42, 0.32, [0x55483a, 0x66584a], 11);
    b.tube([0, 0, 2.6], [0, 0, 7], 0.32, 0.08, 0x5e5144);
    const c = [0, 0, 5.8], green = [0x2f5f27, 0x44762f];
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05;
      limb(b, [[0, 0, 2.4 + i * 0.3], [Math.cos(a) * 2.4, Math.sin(a) * 2.4, 4.6 + i * 0.35]], [0.14, 0.04], 0x5e5144);
    }
    for (let i = 0; i < 270; i++) b.blob(b.shell(c, 3.1, 3.5, 0.6), b.U(0.4, 0.62), green, { jitter: 0.3 });
    for (let i = 0; i < 75; i++) {           // stāvās ziedu "svecītes"
      let d = b.dir();
      if (d[2] < -0.3) d = [d[0], d[1], -d[2]];
      const p = add(c, [d[0] * 3.45, d[1] * 3.45, d[2] * 3.85]);
      b.tube(p, add(p, [0, 0, 0.62]), 0.17, 0.012, [0xf6efdc, 0xf0cfc0], 5);
    }
  },

  plume(b) {
    const bark = [0x3a2c2c, 0x4a3834], green = [0x55733a, 0x6d8a42];
    b.tube([0, 0, 0], [0, 0, 0.9], 0.14, 0.11, bark);
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + b.U(-0.2, 0.2), r = b.U(1.0, 1.55), z = b.U(2.9, 3.7);
      const end = [Math.cos(a) * r, Math.sin(a) * r, z];
      limb(b, [[0, 0, 0.8], [end[0] * 0.45, end[1] * 0.45, z * 0.6], end], [0.08, 0.045, 0.012], bark, 5);
      for (let k = 0; k < 34; k++) b.blob(jit(b, lerp([end[0] * 0.35, end[1] * 0.35, z * 0.55], end, b.U(0.2, 1.1)), 0.42), b.U(0.09, 0.17), green);
      for (let k = 0; k < 15; k++) b.blob(jit(b, lerp([end[0] * 0.5, end[1] * 0.5, z * 0.55], add(end, [0, 0, -0.35]), b.U(0.3, 1.1)), 0.5), [0.095, 0.095, 0.13], [0x4b2170, 0x75358a]);
    }
  },

  goba(b) {
    const bark = [0x5c5349, 0x6e6458], green = [0x4a6c28, 0x66883a];
    b.tube([0, 0, 0], [0, 0, 0.5], 0.62, 0.44, bark, 11);
    b.tube([0, 0, 0.5], [0, 0, 3.4], 0.44, 0.34, bark, 11);
    for (let i = 0; i < 7; i++) {            // augšup izplesti zari: vēdekļa siluets
      const a = i * 0.9 + b.U(-0.2, 0.2), r = i === 6 ? 0.6 : b.U(3.4, 4.7), z = i === 6 ? 11.6 : b.U(9, 10.6);
      const end = [Math.cos(a) * r, Math.sin(a) * r, z];
      const mid = [end[0] * 0.38, end[1] * 0.38, 6.6];
      limb(b, [[0, 0, 2.9 + (i % 3) * 0.25], mid, end], [0.22, 0.13, 0.03], bark);
      const out = [end[0] * 1.18, end[1] * 1.18, z - 0.7];
      limb(b, [end, out], [0.04, 0.012], bark, 4);
      for (let k = 0; k < 34; k++) b.blob(b.shell(end, 1.35, 0.65, 0.1), b.U(0.2, 0.38), green);
      for (let k = 0; k < 10; k++) b.blob(jit(b, lerp(end, out, b.U(0.3, 1.2)), 0.35), b.U(0.16, 0.28), green);
      for (let k = 0; k < 8; k++) b.blob(jit(b, lerp(mid, end, b.U(0.35, 0.8)), 0.6), b.U(0.2, 0.34), green);
    }
  },

  liepa(b) {
    const bark = [0x5c544a, 0x6e665a];
    b.tube([0, 0, 0], [0, 0, 2.5], 0.36, 0.3, bark, 11);
    b.tube([0, 0, 2.5], [0, 0, 9.5], 0.3, 0.04, bark);
    // olveida / sirdsveida vainags: plats apakšā, smails augšā
    const width = (t) => 3.1 * Math.pow(Math.sin(Math.PI * Math.min(0.97, 0.12 + t * 0.85)), 0.8) * (1 - 0.2 * t);
    const at = (inner) => {
      const t = b.rand(), a = b.U(0, 6.28), r = width(t) * b.U(inner, 1);
      return [Math.cos(a) * r, Math.sin(a) * r, 2.4 + t * 8.6];
    };
    for (let i = 0; i < 400; i++) b.blob(at(0.55), b.U(0.28, 0.46), [0x5d8a2e, 0x7ea83e]);
    for (let i = 0; i < 260; i++) b.blob(at(0.99), b.U(0.11, 0.17), [0xf2d62c, 0xf8ec80]);
    clump(b, [0, 0, 10.7], [0.5, 0.6], 14, [0.2, 0.3], [0x5d8a2e, 0x7ea83e]);
  },

  cidonija(b) {
    const stems = canes(b, 13, 0.95, 0.85, 0.35, 0x4a362a);
    for (const s of stems) {
      for (let k = 0; k < 11; k++) b.blob(jit(b, along(s, b.U(0.25, 1)), 0.14), b.U(0.07, 0.13), [0x3d5c24, 0x557a30]);
      for (let k = 0; k < 6; k++) b.blob(add(jit(b, along(s, b.U(0.35, 1)), 0.12), [0, 0, 0.08]), 0.082, [0xf2360f, 0xff6a1e]);
    }
    for (let i = 0; i < 11; i++) b.blob(jit(b, along(stems[i], b.U(0.3, 0.7)), 0.08), 0.09, 0xe8c420);
  },

  erkskoga(b) {
    const stems = canes(b, 12, 0.85, 1.1, 0.45, 0x9a8466);
    for (const s of stems) {
      for (let k = 0; k < 10; k++) b.blob(jit(b, along(s, b.U(0.2, 1)), 0.11), b.U(0.055, 0.095), [0x3f6a26, 0x5c8a30]);
      for (let k = 0; k < 6; k++) {          // lielas dzeltenzaļas ogas zem zariem, dažas sārtas
        b.blob(add(along(s, b.U(0.4, 1)), [b.U(-0.12, 0.12), b.U(-0.12, 0.12), -0.1]), [0.075, 0.075, 0.095],
          k === 0 ? [0xb8485a, 0xd06a58] : [0xe4ee5a, 0xcfe070], { detail: 1, jitter: 0.05 });
      }
    }
  },

  avenes(b) {
    for (let i = 0; i < 22; i++) {           // biezs stāvu dzinumu puduris, gali noliekti
      const a = i * 2.4, r = Math.sqrt((i + 0.5) / 22) * 0.62;
      const p0 = [Math.cos(a) * r, Math.sin(a) * r, 0];
      const h = b.U(1.15, 1.8), p1 = add(p0, [b.U(-0.14, 0.14), b.U(-0.14, 0.14), h]);
      const p2 = add(p1, [Math.cos(a) * 0.34, Math.sin(a) * 0.34, -0.32]);
      limb(b, [p0, p1, p2], [0.018, 0.012, 0.006], [0x8a5a40, 0xa0724c], 5);
      const cane = [p0, p1, p2];
      for (let k = 0; k < 15; k++) {
        const q = jit(b, along(cane, b.U(0.1, 1)), 0.14);
        b.blob(q, [0.11, 0.08, 0.055], b.rand() < 0.22 ? [0xa8bc90, 0xbccca4] : [0x5a8632, 0x7ea044]);
      }
      for (let k = 0; k < 4; k++) b.blob(jit(b, along(cane, b.U(0.45, 1)), 0.14), 0.062, [0xd81848, 0xf03c64]);
    }
  },

  upene(b) {
    const stems = canes(b, 10, 0.8, 1.35, 0.2, 0x55402e);
    for (const s of stems) {
      for (let k = 0; k < 20; k++) b.blob(jit(b, along(s, b.U(0.25, 1)), 0.2), b.U(0.08, 0.15), [0x274420, 0x3c5e2a]);
      for (let k = 0; k < 4; k++) {          // melno ogu ķekari ārpusē
        const p = along(s, b.U(0.5, 0.95));
        const q = [p[0] * 1.22, p[1] * 1.22, p[2]];
        for (let j = 0; j < 4; j++) b.blob(add(q, [b.U(-0.03, 0.03), b.U(-0.03, 0.03), -j * 0.085]), 0.057, [0x0d0916, 0x241838]);
      }
    }
  },

  tuja_z: (b) => thuja(b, THUJA),
  tuja_dz: (b) => thuja(b, THUJA_Y),

  etikkoks_l(b) { sumac(b, { th: 2.1, cr: 2.66, n: 11, tr: 0.17 }, 1.4); },
  etikkoks_n(b) { sumac(b, { th: 1.0, cr: 1.2, n: 8, tr: 0.08 }, 0.7); },

  vecais_koks: (b) => tree(b, { th: 4.2, cr: 3.6, n: 22, leafs: 2, tr: 0.32 }),
  koks: (b) => tree(b, { th: 2.6, cr: 2.0, n: 12, leafs: 9 }),
  krums(b) {
    const r = 1.2;
    for (let i = 0; i < 26; i++) {
      b.blob([b.U(-r, r) * 0.8, b.U(-r, r) * 0.8, b.U(0.25, r * 1.3)], b.U(0.2, 0.42) * r, LEAF, { keep: true });
    }
  },
};
// build_seta.py etiķkoks (sarkanīgi kušķi) + stāvās tumši sarkanās augļu vālītes
function sumac(b, shape, k) {
  const ends = [];
  tree(b, { ...shape, leafs: 3, leaf: SUMAC, trunk: [0x5a4034, 0x6e5040], ends });
  for (const e of ends) {
    // garas plūksnainas lapas ap zara galu: kāts ar sīkām lapiņām, nedaudz nokarens
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26 + b.U(-0.3, 0.3), out = [Math.cos(a), Math.sin(a), 0];
      const tip = add(e, [out[0] * 0.55 * k, out[1] * 0.55 * k, -0.2 * k]);
      b.tube(e, tip, 0.012 * k, 0.006, 0x6e4030, 4);
      for (let j = 1; j <= 4; j++) {
        const p = lerp(e, tip, j / 4.3);
        for (const side of [-1, 1]) {
          b.blob(add(p, [-out[1] * side * 0.07 * k, out[0] * side * 0.07 * k, -0.02 * k]), [0.075 * k, 0.075 * k, 0.028 * k], [SUMAC, 0xb4582a], { turn: false });
        }
      }
    }
    b.tube(e, add(e, [0, 0, 0.45 * k]), 0.12 * k, 0.015, 0x8c1220, 6);
  }
}

// ------------------------------------------------------------------ prototipi
const protos = new Map();
export function prototype(key, low = false) {
  const id = key + (low ? ':low' : '');
  if (!protos.has(id)) {
    const seed = 101 + SPECIES.findIndex((s) => s.key === key) * 977;
    const b = new Builder(seed, low);
    BUILD[key](b);
    protos.set(id, b.geometry());
  }
  return protos.get(id);
}
// augstums, vainaga rādiuss un vainaga apakša (atlasīšanai)
const sizes = new Map();
export function size(key) {
  if (!sizes.has(key)) {
    const p = prototype(key).attributes.position;
    let h = 0, r = 0, low = Infinity;
    for (let i = 0; i < p.count; i++) h = Math.max(h, p.getY(i));
    for (let i = 0; i < p.count; i++) {
      const d = Math.hypot(p.getX(i), p.getZ(i));
      r = Math.max(r, d);
    }
    for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i), p.getZ(i)) > r * 0.6) low = Math.min(low, p.getY(i));
    sizes.set(key, { h, r: r * 0.92, low: Number.isFinite(low) ? low : 0 });
  }
  return sizes.get(key);
}

// ------------------------------------------------------------------ zīmēšana: instances pa sugām
export const rotationOf = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return (s - Math.floor(s)) * Math.PI * 2;
};

export class PlantField {
  constructor(scene, groundHeight, nearDistance) {
    this.group = new THREE.Group();
    this.group.name = 'augi';
    scene.add(this.group);
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.ground = groundHeight;
    this.near = nearDistance;
    this.plants = [];
    this.meshes = new Map();                  // atslēga -> InstancedMesh
    this.levels = '';
    this.last = new THREE.Vector3(1e9, 0, 0);
  }
  set(plants, camera) {
    this.plants = plants;
    this.levels = '';
    this.update(camera.position, true);
  }
  // tuvie augi pilnā detaļā, tālie vienkāršotā; atgriež true, ja kas mainījās
  update(eye, force = false) {
    if (!force && this.last.distanceToSquared(eye) < 9) return false;
    this.last.copy(eye);
    const levels = this.plants.map(([, x, y]) => (Math.hypot(x - eye.x, eye.y, -y - eye.z) < this.near ? '1' : '0')).join('');
    if (!force && levels === this.levels) return false;
    this.levels = levels;
    const lists = new Map();
    this.plants.forEach((p, i) => {
      const id = p[0] + (levels[i] === '1' ? '' : ':low');
      if (!lists.has(id)) lists.set(id, []);
      lists.get(id).push(p);
    });
    for (const [id, mesh] of this.meshes) if (!lists.has(id)) { mesh.count = 0; mesh.visible = false; }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3(), scale = new THREE.Vector3();
    for (const [id, list] of lists) {
      let mesh = this.meshes.get(id);
      if (!mesh || mesh.instanceMatrix.count < list.length) {
        if (mesh) { this.group.remove(mesh); mesh.dispose(); }
        const [key, low] = id.split(':');
        mesh = new THREE.InstancedMesh(prototype(key, !!low), this.material, Math.max(8, Math.ceil(list.length * 1.5)));
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        this.meshes.set(id, mesh);
        this.group.add(mesh);
      }
      list.forEach(([, x, y, sx, sz], i) => {
        pos.set(x, this.ground(x, y), -y);
        q.setFromAxisAngle(up, rotationOf(x, y));
        scale.set(sx, sz, sx);
        mesh.setMatrixAt(i, m.compose(pos, q, scale));
      });
      mesh.count = list.length;
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
    }
    return true;
  }
}
