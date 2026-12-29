// Every model is built here from simple solids. No image files.
// Surface numbers: 0 plain 1 basalt 2 wood 3 ice 4 sand 5 turf 6 feathers 7 light 8 iron 9 painted boards 10 plaster
import * as THREE from 'three';
import { rng, TAU, lerp, clamp, smooth } from './util.js';

const M4 = THREE.Matrix4,
  V3 = THREE.Vector3;

const colours = new Map();
const col = h => {
  let c = colours.get(h);
  if (!c) colours.set(h, (c = new THREE.Color(h)));
  return c;
};
const blend = new THREE.Color();
const mix = (a, b, t) => blend.copy(col(a)).lerp(col(b), t);

export function place(x, y, z, yaw = 0, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx) {
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
  return new M4().compose(new V3(x, y, z), turn, new V3(sx, sy, sz));
}

/* ---------- geometry kit ---------- */

// A box with softened edges: four corners per face, joined by bevels
const BOX = (() => {
  const corners = [],
    id = {},
    index = [];
  const others = a => [0, 1, 2].filter(k => k !== a);
  for (let a = 0; a < 3; a++)
    for (const s of [1, -1])
      for (const p of [1, -1])
        for (const q of [1, -1]) {
          id[[a, s, p, q]] = corners.length;
          corners.push([a, s, p, q]);
        }
  const at = i => {
    const [a, s, p, q] = corners[i],
      r = [0, 0, 0],
      [u, v] = others(a);
    r[a] = s;
    r[u] = p * 0.8;
    r[v] = q * 0.8;
    return new V3(...r);
  };
  const tri = (a, b, c) => {
    const A = at(a),
      B = at(b),
      D = at(c),
      n = B.clone().sub(A).cross(D.clone().sub(A));
    if (n.dot(A.add(B).add(D)) < 0) index.push(a, c, b);
    else index.push(a, b, c);
  };
  const quad = (a, b, c, d) => {
    tri(a, b, c);
    tri(a, c, d);
  };
  const corner = (a, s) => {
    const [u, v] = others(a);
    return id[[a, s[a], s[u], s[v]]];
  };
  for (let a = 0; a < 3; a++)
    for (const s of [1, -1]) quad(id[[a, s, 1, 1]], id[[a, s, 1, -1]], id[[a, s, -1, -1]], id[[a, s, -1, 1]]);
  for (const [a, b, c] of [
    [0, 1, 2],
    [0, 2, 1],
    [1, 2, 0],
  ])
    for (const sa of [1, -1])
      for (const sb of [1, -1]) {
        const p = [0, 0, 0],
          q = [0, 0, 0];
        p[a] = q[a] = sa;
        p[b] = q[b] = sb;
        p[c] = 1;
        q[c] = -1;
        quad(corner(a, p), corner(a, q), corner(b, q), corner(b, p));
      }
  for (const x of [1, -1])
    for (const y of [1, -1]) for (const z of [1, -1]) tri(...[0, 1, 2].map(a => corner(a, [x, y, z])));
  return { corners, index };
})();

export class Buf {
  constructor(seed = 1) {
    this.p = [];
    this.n = [];
    this.c = [];
    this.m = [];
    this.g = [];
    this.i = [];
    this.rand = rng(seed);
  }
  get count() {
    return this.p.length / 3;
  }

  // Half sizes hx, hy, hz. sx and sz slope the top. vary is the difference in tone between pieces.
  // Each box carries its own grain, running along its longest side.
  box(
    x,
    y,
    z,
    hx,
    hy,
    hz,
    {
      yaw = 0,
      pitch = 0,
      roll = 0,
      sx = 0,
      sz = 0,
      mat = 2,
      c = '#7a6a58',
      vary = 0.12,
      m = null,
      b = 0.035,
    } = {},
  ) {
    const h = [hx, hy, hz],
      edge = Math.min(b, hx * 0.45, hy * 0.45, hz * 0.45),
      base = this.count,
      r = this.rand;
    const e = place(x, y, z, yaw, pitch, roll),
      P = new V3(),
      N = new V3();
    if (m) e.premultiply(m);
    const L = hx >= hy && hx >= hz ? 0 : hz >= hy ? 2 : 1,
      s1 = r() * 40,
      s2 = r() * 40,
      k = 1 + (r() - 0.5) * 2 * vary,
      paint = col(c);
    for (const [a, s, p, q] of BOX.corners) {
      const l = [0, 0, 0],
        n = [0, 0, 0],
        [u, v] = [0, 1, 2].filter(i => i !== a);
      l[a] = s * h[a];
      l[u] = p * (h[u] - edge);
      l[v] = q * (h[v] - edge);
      n[a] = s;
      l[1] += l[0] * sx + l[2] * sz;
      if (a === 1) {
        n[0] = -sx * s;
        n[2] = -sz * s;
      }
      P.set(...l).applyMatrix4(e);
      N.set(...n).transformDirection(e);
      this.vertex(
        P,
        N,
        paint.r * k,
        paint.g * k,
        paint.b * k,
        mat,
        l[L] + s1,
        (L === 0 ? l[1] + l[2] : L === 2 ? l[0] + l[1] : l[0] + l[2]) + s2,
      );
    }
    for (const i of BOX.index) this.i.push(base + i);
    return this;
  }
  vertex(P, N, r, g, b, mat, along = 0, across = 0) {
    this.p.push(P.x, P.y, P.z);
    this.n.push(N.x, N.y, N.z);
    this.c.push(r, g, b);
    this.m.push(mat);
    this.g.push(along, across);
    return this.count - 1;
  }
  beam(a, b, r, o = {}) {
    const d = new V3(b[0] - a[0], b[1] - a[1], b[2] - a[2]),
      L = d.length();
    return this.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, r, r, L / 2, {
      yaw: Math.atan2(d.x, d.z),
      pitch: -Math.asin(clamp(d.y / L, -1, 1)),
      b: r * 0.3,
      ...o,
    });
  }
  // c is a colour, or a function of the point that returns one
  add(geo, { m = null, c = '#888888', mat = 0, vary = 0 } = {}) {
    const p = geo.attributes.position,
      n = geo.attributes.normal,
      base = this.count,
      P = new V3(),
      N = new V3();
    const k = 1 + (this.rand() - 0.5) * 2 * vary,
      s = this.rand() * 30,
      nm = m && new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      P.fromBufferAttribute(p, i);
      N.fromBufferAttribute(n, i);
      const q = typeof c === 'function' ? c(P) : col(c),
        r = q.r * k,
        g = q.g * k,
        b = q.b * k,
        along = P.y + s,
        across = P.x + P.z + s;
      if (m) {
        P.applyMatrix4(m);
        N.applyMatrix3(nm).normalize();
      }
      this.vertex(P, N, r, g, b, mat, along, across);
    }
    const index = geo.index ? geo.index.array : Array.from({ length: p.count }, (_, i) => i);
    for (const i of index) this.i.push(base + i);
    return this;
  }
  ball(x, y, z, rx, ry, rz, o = {}) {
    const s = o.seg ?? 14;
    return this.add(new THREE.SphereGeometry(1, s, Math.max(6, (s * 0.7) | 0)), {
      m: place(x, y, z, o.yaw, o.pitch, o.roll, rx, ry, rz),
      ...o,
    });
  }
  tube(x, y, z, r0, r1, h, o = {}) {
    return this.add(new THREE.CylinderGeometry(r1, r0, h, o.seg ?? 10), {
      m: place(x, y, z, o.yaw, o.pitch, o.roll),
      ...o,
    });
  }
  ring(x, y, z, R, r, o = {}) {
    return this.add(new THREE.TorusGeometry(R, r, 6, o.seg ?? 14), {
      m: place(x, y, z, o.yaw, o.pitch),
      ...o,
    });
  }
  // Flat many-sided slab with a bevelled rim
  slab(pts, y0, y1, { b = 0.05, c = '#888888', mat = 0, taper = 1, m = null } = {}) {
    const n = pts.length,
      paint = col(c),
      P = new V3(),
      N = new V3();
    let cx = 0,
      cz = 0;
    for (const [x, z] of pts) {
      cx += x / n;
      cz += z / n;
    }
    const put = (x, y, z, nx, ny, nz) => {
      P.set(x, y, z);
      N.set(nx, ny, nz);
      if (m) {
        P.applyMatrix4(m);
        N.transformDirection(m);
      }
      return this.vertex(P, N, paint.r, paint.g, paint.b, mat, x, z);
    };
    const low = ([x, z]) => [cx + (x - cx) * taper, cz + (z - cz) * taper];
    const top = pts.map(([x, z]) => {
      const l = Math.hypot(x - cx, z - cz) || 1;
      return put(x - ((x - cx) / l) * b, y1, z - ((z - cz) / l) * b, 0, 1, 0);
    });
    const bottom = pts.map(q => {
      const [x, z] = low(q);
      return put(x, y0, z, 0, -1, 0);
    });
    const mid = put(cx, y1, cz, 0, 1, 0),
      under = put(cx, y0, cz, 0, -1, 0);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n,
        A = pts[i],
        B = pts[j],
        l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
      let nx = (B[1] - A[1]) / l,
        nz = (A[0] - B[0]) / l;
      if (nx * (A[0] - cx) + nz * (A[1] - cz) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const la = low(A),
        lb = low(B);
      const s = [
        put(A[0], y1 - b, A[1], nx, 0, nz),
        put(B[0], y1 - b, B[1], nx, 0, nz),
        put(la[0], y0, la[1], nx, 0, nz),
        put(lb[0], y0, lb[1], nx, 0, nz),
      ];
      this.face(mid, top[i], top[j]);
      this.face(top[i], top[j], s[1]);
      this.face(top[i], s[1], s[0]);
      this.face(s[0], s[1], s[3]);
      this.face(s[0], s[3], s[2]);
      this.face(under, bottom[i], bottom[j]);
    }
    return this;
  }
  // Adds a triangle facing the way its corners' normals point
  face(a, b, c) {
    const at = (list, i) => new V3(list[i * 3], list[i * 3 + 1], list[i * 3 + 2]);
    const A = at(this.p, a),
      side = at(this.p, b).sub(A).cross(at(this.p, c).sub(A));
    const n = at(this.n, a).add(at(this.n, b)).add(at(this.n, c));
    if (side.dot(n) < 0) this.i.push(a, c, b);
    else this.i.push(a, b, c);
  }
  // Skin stretched over cross-sections; ring(i, j) gives a point
  loft(rows, cols, ring, c, mat) {
    const g = new THREE.BufferGeometry(),
      p = [],
      index = [];
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) p.push(...ring(i, j));
    for (let i = 0; i < rows - 1; i++)
      for (let j = 0; j < cols - 1; j++) {
        const a = i * cols + j,
          d = a + cols;
        index.push(a, d, a + 1, a + 1, d, d + 1);
      }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return this.add(g, { c, mat });
  }
  build() {
    const g = new THREE.BufferGeometry(),
      set = (name, a, k) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, k));
    set('position', this.p, 3);
    set('normal', this.n, 3);
    set('color', this.c, 3);
    set('aMat', this.m, 1);
    set('aGr', this.g, 2);
    g.setIndex(this.i);
    return g;
  }
}

function plainGeometry(p, n, index, c) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  if (c) g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.setIndex(index);
  return g;
}

/* ---------- rock ---------- */
export function columnGeometry(len, bottom) {
  const S = 0.7 * 0.988,
    out = [],
    p = [],
    n = [],
    index = [],
    cut = 0.055,
    bevel = 0.075;
  // Six sides with the corners cut, so light catches the edges
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3,
      b = a + Math.PI / 3,
      at = f => [lerp(Math.cos(a), Math.cos(b), f) * S, lerp(Math.sin(a), Math.sin(b), f) * S];
    out.push(at(cut), at(1 - cut));
  }
  const put = (x, y, z, a, b, c) => {
    p.push(x, y, z);
    n.push(a, b, c);
    return p.length / 3 - 1;
  };
  const mid = put(0, 0, 0, 0, 1, 0),
    top = out.map(([x, z]) => put(x * 0.9, 0, z * 0.9, 0, 1, 0));
  for (let i = 0; i < 12; i++) {
    const j = (i + 1) % 12,
      [x, z] = out[i],
      [u, v] = out[j],
      l = Math.hypot(x + u, z + v),
      nx = (x + u) / l,
      nz = (z + v) / l;
    const a = put(x, -bevel, z, nx * 0.9, 0.35, nz * 0.9),
      b = put(u, -bevel, v, nx * 0.9, 0.35, nz * 0.9);
    const a1 = put(x, -bevel - 0.03, z, nx, 0, nz),
      b1 = put(u, -bevel - 0.03, v, nx, 0, nz),
      c = put(x, -len, z, nx, 0, nz),
      d = put(u, -len, v, nx, 0, nz);
    index.push(
      mid,
      top[j],
      top[i],
      top[i],
      top[j],
      b,
      top[i],
      b,
      a,
      a,
      b,
      b1,
      a,
      b1,
      a1,
      a1,
      b1,
      d,
      a1,
      d,
      c,
    );
    if (bottom) index.push(put(0, -len, 0, 0, -1, 0), put(x, -len, z, 0, -1, 0), put(u, -len, v, 0, -1, 0));
  }
  return plainGeometry(p, n, index);
}

/* ---------- plants ---------- */
export function tuftGeometry() {
  const r = rng(3),
    p = [],
    c = [],
    n = [],
    index = [];
  for (let i = 0; i < 7; i++) {
    const a = r() * TAU,
      d = r() * 0.24,
      x = Math.cos(a) * d,
      z = Math.sin(a) * d,
      h = 0.2 + r() * 0.24,
      w = 0.024 + r() * 0.012,
      t = r() * TAU;
    const lx = Math.cos(a) * (0.05 + r() * 0.13),
      lz = Math.sin(a) * (0.05 + r() * 0.13),
      wx = Math.cos(t) * w,
      wz = Math.sin(t) * w,
      k = p.length / 3,
      tone = 0.3 + r() * 0.5;
    p.push(x - wx, -0.04, z - wz, x + wx, -0.04, z + wz);
    p.push(
      x - wx * 0.75 + lx * 0.4,
      h * 0.55,
      z - wz * 0.75 + lz * 0.4,
      x + wx * 0.75 + lx * 0.4,
      h * 0.55,
      z + wz * 0.75 + lz * 0.4,
      x + lx,
      h,
      z + lz,
    );
    for (let j = 0; j < 5; j++) {
      c.push(0, tone, 0);
      n.push(0, 1, 0);
    }
    index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4);
  }
  return plainGeometry(p, n, index, c);
}
// Sea thrift, the pink cushion flower of northern cliffs
export function thriftGeometry() {
  const p = [],
    c = [],
    n = [],
    index = [],
    r = rng(5),
    ico = new THREE.IcosahedronGeometry(1, 0).attributes.position;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + r(),
      d = 0.05 + r() * 0.15,
      x = Math.cos(a) * d,
      z = Math.sin(a) * d,
      h = 0.3 + r() * 0.12,
      k = p.length / 3;
    p.push(x - 0.01, 0, z, x + 0.01, 0, z, x * 1.3, h, z * 1.3);
    for (let j = 0; j < 3; j++) {
      c.push(0, 0.4, 0);
      n.push(0, 1, 0);
    }
    index.push(k, k + 1, k + 2);
    for (let j = 0; j < ico.count; j++) {
      p.push(x * 1.3 + ico.getX(j) * 0.052, h + ico.getY(j) * 0.036, z * 1.3 + ico.getZ(j) * 0.052);
      c.push(1, 0.3, 0.52);
      n.push(ico.getX(j), ico.getY(j) + 0.5, ico.getZ(j));
      index.push(p.length / 3 - 1);
    }
  }
  return plainGeometry(p, n, index, c);
}

/* ---------- puffin ---------- */
const INK = '#2a313c',
  WHITE = '#f2efe8',
  CHEEK = '#d9d8d4',
  ORANGE = '#f4541a',
  YELLOW = '#f5b43a',
  SLATE = '#5b6d7c';
let puffin = null;
export function puffinGeometry() {
  if (puffin) return puffin;
  const body = new Buf(3),
    head = new Buf(4),
    wing = new Buf(7),
    foot = new Buf(8);
  body.add(new THREE.SphereGeometry(1, 52, 36), {
    mat: 6,
    m: place(0, 0.44, 0, 0, 0.1, 0, 0.3, 0.355, 0.3),
    c: p => mix(INK, WHITE, smooth(0.12, 0.22, p.z - Math.abs(p.x) * 0.22 - Math.max(0, p.y - 0.35) * 1.1)),
  });
  body.ball(0, 0.27, -0.27, 0.1, 0.05, 0.16, { c: INK, mat: 6, pitch: 0.5 });

  head.add(new THREE.SphereGeometry(1, 64, 44), {
    mat: 6,
    m: place(0, 0.1, 0.02, 0, 0, 0, 0.2303, 0.2397, 0.2444),
    c: p => {
      const side = Math.abs(p.x) * 0.93 + p.z * 0.3,
        e = Math.hypot((p.y + 0.02) * 1.2, (1 - side) * 1.35);
      return mix(CHEEK, INK, smooth(0.64, 0.72, e));
    },
  });
  for (const s of [-1, 1]) {
    const x = s * 0.198,
      y = 0.135,
      z = 0.13,
      yaw = s * 0.95;
    head.ball(x, y, z, 0.034, 0.046, 0.046, { c: '#ea4d1c', yaw, seg: 12 });
    head.ball(x + s * 0.012, y, z + 0.008, 0.034, 0.036, 0.036, { c: '#0b0d10', yaw, seg: 12 });
    head.ball(x + s * 0.036, y + 0.016, z + 0.022, 0.011, 0.011, 0.011, { c: '#ffffff', mat: 7, seg: 6 });
    head.box(x + s * 0.006, y + 0.055, z - 0.004, 0.012, 0.018, 0.03, { c: SLATE, mat: 0, yaw, b: 0.006 });
  }
  // The bill in its breeding colours: slate, a yellow rib, then orange. Two halves, so it can open.
  const Z = [0, 0.045, 0.0451, 0.068, 0.0681, 0.12, 0.17, 0.215, 0.245];
  const top = [0.105, 0.125, 0.13, 0.13, 0.125, 0.112, 0.082, 0.036, -0.02],
    low = [-0.1, -0.105, -0.108, -0.106, -0.104, -0.09, -0.07, -0.05, -0.036];
  const wide = [0.07, 0.068, 0.076, 0.075, 0.066, 0.055, 0.042, 0.026, 0.008];
  const bill = up =>
    new Buf(6)
      .loft(
        Z.length,
        11,
        (i, j) => {
          const a = (j / 10) * Math.PI,
            s = Math.sin(a),
            flat = Math.pow(Math.max(0.001, 1 - Math.pow(s, 6) * 0.75), 0.6);
          return [Math.cos(a) * wide[i] * (up ? 1 : -1) * flat, s * (up ? top[i] : low[i]), Z[i]];
        },
        p => (p.z < 0.04509 ? col(SLATE) : p.z < 0.06805 ? col(YELLOW) : mix(ORANGE, '#d63a10', p.z * 2)),
        0,
      )
      .build();

  wing.add(new THREE.SphereGeometry(1, 16, 12), {
    mat: 6,
    m: place(0, -0.19, -0.02, 0, 0.12, 0, 0.035, 0.22, 0.115),
    c: p => mix('#3d4653', WHITE, smooth(-0.62, -0.72, p.y + Math.max(0, p.z) * 0.25)),
  });
  foot.tube(0, -0.055, 0, 0.026, 0.03, 0.13, { c: ORANGE, seg: 8 });
  foot.slab(
    [
      [0, -0.05],
      [-0.095, 0.12],
      [-0.05, 0.135],
      [0, 0.17],
      [0.05, 0.135],
      [0.095, 0.12],
    ],
    -0.135,
    -0.105,
    { c: ORANGE, b: 0.012 },
  );
  return (puffin = {
    body: body.build(),
    head: head.build(),
    billT: bill(true),
    billB: bill(false),
    wing: wing.build(),
    foot: foot.build(),
    fish: fishGeometry(),
  });
}

export function fishGeometry() {
  const b = new Buf(9),
    upright = place(0, 0, 0, -Math.PI / 2).multiply(place(0, 0, 0, 0, Math.PI / 2));
  b.add(new THREE.SphereGeometry(1, 14, 10), {
    m: place(0, 0, 0.02, 0, 0, 0, 0.045, 0.075, 0.23),
    c: p => mix('#e6eef2', '#3c6f86', smooth(0.05, 0.45, p.y)),
  });
  for (const s of [-1, 1]) b.ball(s * 0.034, 0.018, 0.17, 0.014, 0.018, 0.018, { c: '#0a0c0e', seg: 8 });
  b.slab(
    [
      [-0.2, 0],
      [-0.31, 0.09],
      [-0.27, 0],
      [-0.31, -0.09],
    ],
    -0.008,
    0.008,
    { c: '#7fa6b6', b: 0.003, m: upright },
  );
  return b.build();
}

export function featherGeometry() {
  const b = new Buf(10),
    n = 15,
    P = new V3(),
    N = new V3(),
    bend = t => Math.sin(t * 1.9) * 0.16 - 0.06;
  const width = t => 0.17 * Math.pow(Math.sin(Math.PI * Math.pow(clamp(t, 0, 1), 0.62)), 0.7);
  for (const s of [-1, 1])
    for (const f of [-1, 1]) {
      const base = b.count;
      for (let i = 0; i <= n; i++) {
        const t = i / n,
          notch = 1 - 0.13 * ((i * 7 + (s > 0 ? 3 : 0)) % 5 === 0),
          w = t < 0.12 ? 0.004 : width((t - 0.1) / 0.9) * (s > 0 ? 1 : 0.72) * notch;
        const c = mix('#fbf8f0', '#2b3138', smooth(0.8, 0.95, t));
        for (const e of [0, 1])
          b.vertex(
            P.set(s * w * e + bend(t), t - 0.42 - e * 0.07, -e * 0.03 + f * 0.003),
            N.set(0, 0.25, f),
            c.r,
            c.g,
            c.b,
            6,
          );
      }
      for (let i = 0; i < n; i++) {
        const k = base + i * 2;
        b.face(k, k + 1, k + 2);
        b.face(k + 1, k + 3, k + 2);
      }
    }
  for (let i = 0; i < 9; i++)
    b.beam(
      [bend(i / 9), i / 9 - 0.42, 0],
      [bend((i + 1) / 9), (i + 1) / 9 - 0.42, 0],
      0.013 * (1 - (i / 9) * 0.7),
      { c: '#e8d9b8', mat: 6 },
    );
  return b.build();
}

/* ---------- animals ---------- */
export function crabGeometry() {
  const RED = '#c8401f',
    DARK = '#7e2412',
    PALE = '#e9b27c',
    body = new Buf(11),
    claw = new Buf(12);
  body.add(new THREE.SphereGeometry(1, 22, 14), {
    m: place(0, 0.33, 0, 0, 0, 0, 0.44, 0.19, 0.31),
    c: p => mix(p.y < -0.15 ? PALE : RED, DARK, clamp(0.5 - p.z * 0.6, 0, 0.7)),
  });
  for (let i = 0; i < 6; i++)
    body.ball(Math.cos(i * 1.1) * 0.24, 0.5 - (i % 3) * 0.02, Math.sin(i * 1.7) * 0.14, 0.035, 0.03, 0.035, {
      c: '#e2673a',
      seg: 6,
    });
  for (const s of [-1, 1]) {
    body.tube(s * 0.13, 0.52, 0.22, 0.022, 0.018, 0.17, { c: RED, seg: 6, pitch: 0.15 });
    body.ball(s * 0.13, 0.63, 0.235, 0.06, 0.065, 0.06, { c: '#fbf7ef', seg: 12 });
    body.ball(s * 0.125, 0.635, 0.285, 0.027, 0.034, 0.02, { c: '#08090a', seg: 8 });
    body.box(s * 0.13, 0.69, 0.25, 0.062, 0.016, 0.05, { c: DARK, mat: 0, roll: -s * 0.42, b: 0.01 });
  }
  claw.beam([0, 0, 0], [0.1, 0.05, 0.17], 0.04, { c: RED, mat: 0 });
  claw.ball(0.12, 0.09, 0.28, 0.11, 0.09, 0.15, { c: RED });
  claw.ball(0.17, 0.1, 0.42, 0.04, 0.05, 0.13, { c: PALE, yaw: -0.25, seg: 10 });
  claw.ball(0.05, 0.12, 0.42, 0.034, 0.045, 0.12, { c: DARK, yaw: 0.3, seg: 10 });
  const legs = set => {
    const b = new Buf(13);
    for (const s of [-1, 1])
      for (let i = 0; i < 3; i++)
        if ((i + (s > 0 ? 1 : 0)) % 2 === set) {
          const a = (i - 1) * 0.5,
            z = (i - 1) * 0.15 - 0.03,
            knee = [s * 0.6, 0.42, z + a * 0.3];
          b.beam([s * 0.36, 0.3, z], knee, 0.03, { c: RED, mat: 0 });
          b.beam(knee, [s * 0.72, 0.01, z + a * 0.5], 0.022, { c: DARK, mat: 0 });
        }
    return b.build();
  };
  return { body: body.build(), claw: claw.build(), legA: legs(0), legB: legs(1) };
}
export function skuaGeometry() {
  const BROWN = '#5e4b3b',
    DARK = '#33291f',
    b = new Buf(14),
    inner = new Buf(15),
    outer = new Buf(16);
  b.ball(0, 0, 0, 0.23, 0.21, 0.52, { mat: 6, seg: 20, c: p => mix(BROWN, '#8f7a60', smooth(0, -0.7, p.y)) });
  b.ball(0, 0.08, 0.52, 0.155, 0.15, 0.18, { mat: 6, c: BROWN });
  b.ball(0, 0.05, 0.71, 0.05, 0.05, 0.14, { c: '#1a1a1c', seg: 10 });
  b.ball(0, 0.02, 0.82, 0.032, 0.06, 0.04, { c: '#1a1a1c', seg: 8 });
  for (const s of [-1, 1]) b.ball(s * 0.125, 0.12, 0.6, 0.02, 0.026, 0.026, { c: '#f7d25a', seg: 8 });
  b.slab(
    [
      [-0.09, -0.4],
      [0.09, -0.4],
      [0.17, -0.82],
      [-0.17, -0.82],
    ],
    -0.02,
    0.02,
    { c: DARK, mat: 6, b: 0.01 },
  );
  inner.slab(
    [
      [0, 0.24],
      [0.62, 0.2],
      [0.62, -0.22],
      [0, -0.26],
    ],
    -0.025,
    0.03,
    { c: BROWN, mat: 6, b: 0.02 },
  );
  outer.slab(
    [
      [0, 0.2],
      [0.2, 0.17],
      [0.2, -0.24],
      [0, -0.22],
    ],
    -0.02,
    0.025,
    { c: '#efe8da', mat: 6, b: 0.01 },
  );
  outer.slab(
    [
      [0.2, 0.17],
      [0.86, -0.12],
      [0.8, -0.24],
      [0.2, -0.24],
    ],
    -0.018,
    0.022,
    { c: DARK, mat: 6, b: 0.01 },
  );
  return { body: b.build(), inner: inner.build(), outer: outer.build() };
}

/* ---------- things ---------- */
const WOOD = '#8d7458',
  FRAME = '#6d573f',
  IRON = '#4b5055',
  PAINT = ['#a8281c', '#d9a33a', '#2f5d78', '#e8e4da'],
  GLOW = '#f5ad55';
const iron = { c: IRON, mat: 8 };

export function bellGeometry() {
  const f = new Buf(20),
    b = new Buf(21);
  for (const s of [-1, 1]) {
    f.box(s * 0.82, 1.2, 0, 0.09, 1.25, 0.09, { c: WOOD });
    f.beam([s * 0.82, 0.35, 0], [s * 0.82, 0.02, 0.5], 0.05, { c: WOOD });
    f.beam([s * 0.82, 0.35, 0], [s * 0.82, 0.02, -0.5], 0.05, { c: WOOD });
  }
  f.box(0, 2.42, 0, 1.05, 0.1, 0.11, { c: WOOD });
  for (const s of [-1, 1])
    f.box(0, 2.62, s * 0.17, 1.15, 0.03, 0.24, { c: PAINT[0], mat: 9, pitch: s * 0.6 });
  const profile = [
    [0, -0.3],
    [0.24, -0.45],
    [0.38, -0.74],
    [0.45, -0.78],
    [0.46, -0.74],
    [0.35, -0.62],
    [0.28, -0.42],
    [0.24, -0.16],
    [0.19, -0.05],
    [0.1, 0],
    [0, 0],
  ];
  b.add(
    new THREE.LatheGeometry(
      profile.map(q => new THREE.Vector2(...q)),
      28,
    ),
    { c: '#c98f35', mat: 8 },
  );
  b.tube(0, 0.08, 0, 0.05, 0.05, 0.2, iron);
  b.ball(0, -0.76, 0, 0.09, 0.09, 0.09, iron);
  b.beam([0, -0.3, 0], [0, -0.7, 0], 0.02, { c: IRON });
  return { frame: f.build(), bell: b.build() };
}
export function buoyGeometry() {
  return new Buf(22)
    .add(new THREE.SphereGeometry(1, 30, 22), {
      m: place(0, 0, 0, 0, 0, 0, 0.95),
      c: p => mix('#e2371c', '#f3efe6', smooth(0.17, 0.14, Math.abs(p.y - 0.02))),
    })
    .tube(0, 0.95, 0, 0.2, 0.16, 0.12, iron)
    .ring(0, 1.08, 0, 0.12, 0.035, { ...iron, seg: 18 })
    .tube(0, -1, 0, 0.1, 0.2, 0.2, iron)
    .build();
}
export function crateGeometry(s) {
  const b = new Buf(23),
    c = '#a5804f',
    t = 0.05,
    e = s - t;
  b.box(0, s, 0, s * 0.9, s * 0.9, s * 0.9, { c: '#5f4830' });
  for (const y of [t + 0.03, s * 2 - t - 0.03])
    for (const [x, z, w, d] of [
      [0, e, s, t],
      [0, -e, s, t],
      [e, 0, t, s],
      [-e, 0, t, s],
    ])
      b.box(x, y, z, w, 0.09, d, { c });
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(x * e, s, z * e, 0.075, s * 0.98, 0.075, { c });
  for (const [x, z] of [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ]) {
    const u = z ? 1 : 0,
      L = s * 0.78,
      at = (k, y) => [k * L * u + x * (e - 0.01), y, k * L * (1 - u) + z * (e - 0.01)];
    b.beam(at(-1, 0.14 * s + 0.12), at(1, s * 1.86 - 0.08), 0.045, { c });
  }
  for (let i = -1; i <= 1; i++) b.box(i * s * 0.62, s * 2 - 0.02, 0, s * 0.29, 0.03, s * 0.97, { c });
  return b.build();
}
export function lampGeometry() {
  const b = new Buf(24);
  b.tube(0, 0.05, 0, 0.24, 0.2, 0.12, iron);
  b.tube(0, 0.95, 0, 0.055, 0.045, 1.8, iron);
  b.box(0, 1.86, 0, 0.17, 0.025, 0.17, iron);
  for (const x of [-1, 1])
    for (const z of [-1, 1]) b.box(x * 0.145, 2.06, z * 0.145, 0.016, 0.19, 0.016, { ...iron, b: 0.004 });
  b.add(new THREE.ConeGeometry(0.27, 0.2, 4), { m: place(0, 2.35, 0, Math.PI / 4), ...iron });
  b.ball(0, 2.48, 0, 0.035, 0.05, 0.035, iron);
  return {
    post: b.build(),
    flame: new Buf(25).ball(0, 2.05, 0, 0.1, 0.14, 0.1, { c: '#ffffff', seg: 10 }).build(),
  };
}
export function nestGeometry() {
  const b = new Buf(26),
    r = b.rand;
  for (let i = 0; i < 90; i++) {
    const a = r() * TAU,
      d = 0.72 + r() * 0.34,
      y = 0.04 + r() * 0.3 * (1 - Math.abs(d - 0.9) * 1.5),
      t = a + Math.PI / 2 + (r() - 0.5) * 0.9,
      L = 0.25 + r() * 0.35;
    const x = Math.cos(a) * d,
      z = Math.sin(a) * d,
      u = Math.cos(t) * L,
      v = Math.sin(t) * L;
    b.beam(
      [x - u, y + (r() - 0.5) * 0.12, z - v],
      [x + u, y + (r() - 0.5) * 0.16, z + v],
      0.018 + r() * 0.014,
      { c: r() < 0.3 ? '#b9a06a' : '#6e5638', vary: 0.3 },
    );
  }
  return b.tube(0, 0.03, 0, 0.8, 0.7, 0.06, { c: '#b3a372', mat: 2, seg: 16 }).build();
}

export function raftGeometry(hx, hz) {
  const b = new Buf(30),
    n = Math.round((hx * 2) / 0.42),
    w = hx / n,
    lying = { pitch: Math.PI / 2, seg: 14 };
  for (const z of [-0.65, 0.65]) b.box(0, 0.02, z * hz, hx * 0.98, 0.08, 0.1, { c: FRAME });
  for (let i = 0; i < n; i++)
    b.box(
      -hx + w * (2 * i + 1),
      0.15,
      (b.rand() - 0.5) * 0.12,
      w - 0.018,
      0.07,
      hz * (0.97 + b.rand() * 0.04),
      { c: WOOD, vary: 0.2 },
    );
  for (const x of [-1, 1])
    for (const z of [-0.5, 0.5]) {
      b.tube(x * hx * 0.62, -0.2, z * hz, 0.27, 0.27, hz * 0.8, { ...lying, c: '#2d6d84', mat: 9 });
      for (const e of [-0.24, 0.24])
        b.tube(x * hx * 0.62, -0.2, (z + e) * hz, 0.285, 0.285, 0.06, { ...lying, ...iron });
    }
  return b.build();
}
export function floeGeometry(r, seed) {
  const b = new Buf(seed),
    n = 9,
    pts = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + (b.rand() - 0.5) * 0.5) / n) * TAU,
      d = r * (0.9 + b.rand() * 0.16);
    pts.push([Math.cos(a) * d, Math.sin(a) * d]);
  }
  return b.slab(pts, -1.5, 0.35, { c: '#8fb7c6', mat: 3, b: 0.13, taper: 0.72 }).build();
}
export function boatGeometry(paint) {
  const b = new Buf(32),
    c = PAINT[paint % 3],
    N = 13,
    K = 11,
    white = '#efebe1',
    line = { c: IRON };
  const half = t =>
    1.62 *
    Math.pow(Math.sin(Math.PI * clamp(0.16 + t * 0.84, 0, 1) * 0.98 + 0.02), 0.55) *
    (t > 0.86 ? 1 - (t - 0.86) * 3.2 : 1);
  const sheer = t => 0.62 + Math.pow(Math.abs(t - 0.42) * 1.7, 2) * 0.5;
  b.loft(
    N,
    K,
    (i, j) => {
      const t = i / (N - 1),
        a = (j / (K - 1) - 0.5) * 2,
        q = Math.abs(a),
        y = lerp(-1.15 + t * t * 0.35, sheer(t), Math.pow(q, 1.7));
      return [
        -Math.sign(a) * Math.max(0.06, half(t)) * Math.pow(q, 0.42),
        y,
        -3.75 + t * 7.7 + (y > 0 ? t * y * 0.3 : 0),
      ];
    },
    p => col(p.y < -0.28 ? '#5d1d16' : p.y > 0.42 ? white : c),
    9,
  );
  b.loft(
    N,
    K,
    (i, j) => {
      const t = i / (N - 1),
        a = (j / (K - 1) - 0.5) * 2,
        q = Math.abs(a);
      return [
        Math.sign(a) * Math.max(0.05, half(t) - 0.09) * Math.pow(q, 0.42),
        lerp(-0.6, sheer(t) - 0.01, Math.pow(q, 3)),
        -3.68 + t * 7.5,
      ];
    },
    '#c9b48f',
    9,
  );
  for (let i = 0; i < N - 1; i++)
    for (const s of [-1, 1]) {
      const at = t => [s * half(t), sheer(t) + 0.02, -3.75 + t * 7.7 + t * sheer(t) * 0.3];
      b.beam(at(i / (N - 1)), at((i + 1) / (N - 1)), 0.065, { c: WOOD });
    }
  for (let i = 0; i < 9; i++) {
    const x = -1.42 + i * 0.355;
    b.box(x, 0.24, -0.1, 0.165, 0.05, 3.1 - Math.abs(x) * 0.5, { c: '#9a8465', vary: 0.16 });
  }
  b.box(0, 1.18, -1.5, 1, 0.94, 1, { c: white, mat: 9 });
  b.box(0, 2.19, -1.5, 1.14, 0.09, 1.14, { c, mat: 9 });
  for (const [x, z, w, d] of [
    [-0.45, -0.49, 0.3, 0.03],
    [0.45, -0.49, 0.3, 0.03],
    [1, -1.5, 0.03, 0.4],
    [-1, -1.5, 0.03, 0.4],
  ]) {
    b.box(x, 1.55, z, w + 0.05, 0.3, d, { c: '#3d3a35', mat: 0 });
    b.box(x * 1.012, 1.55, z + (d < 0.1 ? 0.012 : 0), w, 0.25, d + 0.005, { c: '#f7b861', mat: 7, vary: 0 });
  }
  b.tube(0, 1.9, 1.5, 0.07, 0.045, 3.4, { c: WOOD, mat: 2 });
  b.beam([0, 3.5, 1.5], [0, 2.3, -0.5], 0.012, line);
  b.beam([0, 3.5, 1.5], [0, 1, 3.9], 0.012, line);
  b.ball(0, 3.66, 1.5, 0.07, 0.07, 0.07, { c: ORANGE, mat: 7 });
  for (const [x, z] of [
    [-1, 1.9],
    [0.9, 2.3],
  ])
    b.ring(x, 0.35, z, 0.2, 0.06, { pitch: Math.PI / 2, c: '#b08b45', mat: 2 });
  return b.build();
}

function boards(b, x, y, z, w, d, { yaw = 0, t = 0.1, c = WOOD } = {}) {
  const n = Math.max(1, Math.round(d / 0.36)),
    k = d / n,
    r = b.rand;
  for (let i = 0; i < n; i++) {
    const lz = -d / 2 + k * (i + 0.5);
    b.box(
      x + lz * Math.sin(yaw),
      y - t / 2 - r() * 0.012,
      z + lz * Math.cos(yaw),
      (w / 2) * (0.965 + r() * 0.05),
      t / 2,
      k / 2 - 0.016,
      { yaw: yaw + (r() - 0.5) * 0.012, c, vary: 0.22, b: 0.02 },
    );
  }
}
export function loadGeometry(hx, hz, high) {
  const b = new Buf(34);
  boards(b, 0, 0.25, 0, hx * 2, hz * 2, { t: 0.09 });
  for (const z of [-0.8, 0, 0.8]) b.box(0, -0.02, z * hz, hx, 0.13, 0.09, { c: FRAME });
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      b.beam([x * hx * 0.94, 0.2, z * hz * 0.94], [0, high, 0], 0.022, { c: '#3a332b', mat: 0 });
  return b.ring(0, high + 0.1, 0, 0.16, 0.05, iron).build();
}
export const ropeGeometry = () =>
  new Buf(35).box(0, 0.5, 0, 0.03, 0.5, 0.03, { c: '#3a332b', mat: 0, b: 0.005 }).build();
export function armGeometry(hz) {
  const b = new Buf(36),
    steel = { c: PAINT[1], mat: 8 };
  boards(b, 0, 0.25, 0, 1.8, hz * 2, { t: 0.07 });
  for (const s of [-0.82, 0.82]) {
    b.box(s, 0.02, 0, 0.07, 0.1, hz, steel);
    b.box(s, -0.85, 0, 0.06, 0.06, hz * 0.97, steel);
    for (let i = 0; i < 12; i++) {
      const z = -hz + (i * hz) / 6;
      b.beam([s, 0, z], [s, -0.85, z + hz / 12], 0.035, steel);
      b.beam([s, -0.85, z + hz / 12], [s, 0, z + hz / 6], 0.035, steel);
    }
  }
  return b.build();
}
export function plankGeometry(hx, hz) {
  const b = new Buf(37);
  boards(b, 0, 0.12, 0, hx * 2, hz * 2, { t: 0.09, c: '#b0a08a' });
  for (const s of [-1, 1]) b.box(s * hx * 0.7, -0.03, 0, 0.07, 0.07, hz, { c: '#7d705f' });
  return b.build();
}
export function looseColumnGeometry(r, hy) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + (i * Math.PI) / 3;
    pts.push([Math.cos(a) * r * 1.06, Math.sin(a) * r * 1.06]);
  }
  return new Buf(41).slab(pts, -hy - 0.9, hy, { c: '#5a5d63', mat: 1, b: 0.08, taper: 0.8 }).build();
}

/* ---------- built parts of a level ---------- */
function truss(b, x, z, y0, y1, w) {
  const steel = { c: PAINT[1], mat: 8 },
    n = Math.max(1, Math.round((y1 - y0) / (w * 2.2))),
    h = (y1 - y0) / n;
  for (const a of [-1, 1])
    for (const e of [-1, 1]) b.box(x + a * w, (y0 + y1) / 2, z + e * w, 0.075, (y1 - y0) / 2, 0.075, steel);
  for (let i = 0; i < n; i++) {
    const p = y0 + i * h,
      q = p + h,
      f = i % 2 ? w : -w;
    for (const e of [-w, w]) {
      b.beam([x - f, p, z + e], [x + f, q, z + e], 0.035, steel);
      b.beam([x + e, p, z + f], [x + e, q, z - f], 0.035, steel);
      b.box(x, q, z + e, w, 0.035, 0.035, steel);
      b.box(x + e, q, z, 0.035, 0.035, w, steel);
    }
  }
}

const LOOKS = {
  planks(b, o, top) {
    const w = o.hx,
      d = o.hz,
      c = Math.cos(o.yaw),
      s = Math.sin(o.yaw),
      at = (lx, lz) => [o.x + lx * c + lz * s, o.z - lx * s + lz * c];
    boards(b, o.x, top, o.z, w * 2, d * 2, { yaw: o.yaw });
    for (const e of [-0.72, 0.72]) {
      const [x, z] = at(e * w, 0);
      b.box(x, top - 0.24, z, 0.1, 0.13, d * 0.98, { yaw: o.yaw, c: FRAME });
    }
    if (o.posts) {
      const n = Math.max(1, Math.round((d * 2) / 4.4));
      for (let i = 0; i <= n; i++)
        for (const e of [-1, 1]) {
          const lz = -d * 0.94 + (d * 1.88 * i) / n,
            [x, z] = at(e * w * 0.86, lz),
            up = (i + (e > 0 ? 1 : 0)) % 2 ? 0.55 : -0.3;
          b.tube(x, (top + up - 9) / 2, z, 0.17, 0.14, top + up + 9, {
            c: '#75624c',
            mat: 2,
            seg: 9,
            vary: 0.15,
          });
          if (e > 0) {
            const [u, v] = at(-w * 0.86, lz);
            b.beam([x, top - 0.6, z], [u, top - 2.3, v], 0.055, { c: FRAME });
          }
        }
    }
    if (o.brace) {
      const l = Math.hypot(o.x, o.z),
        ux = o.x / l,
        uz = o.z / l;
      for (const e of [-0.8, 0.8]) {
        const px = o.x - uz * e * d,
          pz = o.z + ux * e * d;
        b.beam([px + ux * 1.2, top - 0.3, pz + uz * 1.2], [px - ux * 3.4, top - 0.3, pz - uz * 3.4], 0.08, {
          c: FRAME,
        });
        b.beam([px + ux, top - 0.35, pz + uz], [px - ux * 3.3, top - 2.7, pz - uz * 3.3], 0.07, { c: FRAME });
      }
    }
  },
  quay(b, o, top) {
    const w = o.hx,
      d = o.hz,
      r = b.rand,
      high = 1.05,
      nx = Math.round(w / 0.8),
      nz = Math.round(d / 0.8);
    b.box(o.x, top - 0.45, o.z, w - 0.12, 0.33, d - 0.12, { c: '#55534e', mat: 10 });
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        b.box(
          o.x - w + ((i + 0.5) * w * 2) / nx,
          top - 0.12 - r() * 0.015,
          o.z - d + ((j + 0.5) * d * 2) / nz,
          w / nx - 0.025,
          0.12,
          d / nz - 0.025,
          { c: '#8d8b83', mat: 10, vary: 0.13, b: 0.05 },
        );
      }
    for (let y = top; y > -7; y -= high)
      for (const [turned, L, off, side] of [
        [0, w, d, 1],
        [0, w, d, -1],
        [1, d, w, 1],
        [1, d, w, -1],
      ]) {
        const n = Math.round((L * 2) / 1.7),
          k = (L * 2) / n;
        for (let i = 0; i < n; i++) {
          const u = -L + k * (i + 0.5),
            v = side * (off - 0.4 + r() * 0.05),
            stone = { c: '#7f7d76', mat: 10, vary: 0.16, b: 0.06 };
          if (turned) b.box(o.x + v, y - high / 2, o.z + u, 0.42, high / 2 - 0.02, k / 2 - 0.02, stone);
          else b.box(o.x + u, y - high / 2, o.z + v, k / 2 - 0.02, high / 2 - 0.02, 0.42, stone);
        }
      }
  },
  timber(b, o) {
    const r = b.rand,
      R = 0.4,
      rows = Math.round((o.hy * 2) / (R * 1.86)),
      across = Math.round((o.hz * 2) / (R * 2)),
      base = o.y - o.hy,
      lying = { roll: Math.PI / 2, mat: 2, seg: 10 };
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < across - (j % 2); i++) {
        const z = o.z - o.hz + R + i * 2 * R + (j % 2) * R,
          y = base + R * 0.9 + j * R * 1.86,
          L = o.hx * 2 * (0.95 + r() * 0.08);
        b.tube(o.x + (r() - 0.5) * 0.2, y, z, R, R * 0.96, L, { ...lying, c: '#7b5f42', vary: 0.2 });
        for (const e of [-1, 1])
          b.tube(o.x + (e * L) / 2, y, z, R * 0.86, R * 0.86, 0.04, { ...lying, c: '#c9a472', vary: 0.12 });
      }
    for (const f of [-0.8, 0.8]) {
      for (const e of [-0.86, 0.86])
        b.box(o.x + f * o.hx, (base - 8) / 2 + 0.05, o.z + e * o.hz, 0.16, (base + 8) / 2, 0.16, {
          c: FRAME,
        });
      b.box(o.x + f * o.hx, base - 0.02, o.z, 0.13, 0.1, o.hz, { c: FRAME });
    }
  },
  turf(b, o, top) {
    const t = o.skin / 2,
      slope = { yaw: o.yaw, sx: o.sx };
    b.box(o.x, top - t, o.z, o.hx, t, o.hz, { ...slope, c: '#6f8a30', mat: 5, b: 0.12 });
    b.box(o.x, top - o.skin - 0.05, o.z, o.hx + 0.05, 0.06, o.hz + 0.06, { ...slope, c: PAINT[3], mat: 9 });
  },
  chimney(b, o, top) {
    b.box(o.x, o.y, o.z, o.hx, o.hy, o.hz, { c: '#dcd7ca', mat: 10, b: 0.05 });
    b.box(o.x, top - 0.08, o.z, o.hx + 0.09, 0.1, o.hz + 0.09, { c: '#8a8780', mat: 10 });
    b.tube(o.x, top + 0.14, o.z, 0.18, 0.15, 0.3, { c: '#a5522e', mat: 10 });
  },
  shed(b, o, top) {
    const n = 7,
      blue = { c: PAINT[2], mat: 9, vary: 0.1 };
    for (let i = 0; i < n; i++)
      for (const e of [-1, 1]) {
        const u = -1 + ((i + 0.5) * 2) / n;
        b.box(o.x + u * o.hx, o.y, o.z + e * (o.hz - 0.05), o.hx / n - 0.012, o.hy - 0.06, 0.05, blue);
        b.box(o.x + e * (o.hx - 0.05), o.y, o.z + u * o.hz, 0.05, o.hy - 0.06, o.hz / n - 0.012, blue);
      }
    b.box(o.x, top - 0.06, o.z, o.hx + 0.16, 0.07, o.hz + 0.16, { c: '#4a4642', mat: 0 });
  },
  ice(b, o) {
    b.box(o.x, o.y, o.z, o.hx, o.hy, o.hz, {
      yaw: o.yaw,
      sx: o.sx,
      sz: o.sz,
      c: '#8fb7c6',
      mat: 3,
      vary: 0.05,
      b: 0.1,
    });
  },
  yard(b, o, top) {
    b.tube(o.x, top - 0.28, o.z, 0.19, 0.19, o.hx * 2 + 1.6, { roll: Math.PI / 2, c: '#7a5c3c', mat: 2 });
    boards(b, o.x, top, o.z, o.hz * 2, o.hx * 2, { yaw: Math.PI / 2 });
    for (let i = 0; i < 9; i++)
      b.ball(
        o.x - o.hx + ((i + 0.5) * o.hx) / 4.5,
        top - 0.62 - (i % 2) * 0.03,
        o.z - 0.1,
        0.42,
        0.26,
        0.27,
        { c: '#e9e1cd', seg: 10, vary: 0.06 },
      );
  },
  top(b, o) {
    b.tube(o.x, o.y, o.z, 1.7, 1.8, 0.26, { c: '#7a5c3c', mat: 2, seg: 20 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      b.box(o.x + Math.cos(a) * 1.72, o.y + 0.42, o.z + Math.sin(a) * 1.72, 0.04, 0.32, 0.04, { c: FRAME });
    }
    b.ring(o.x, o.y + 0.74, o.z, 1.72, 0.05, { pitch: Math.PI / 2, c: '#7a5c3c', mat: 2, seg: 28 });
  },
};
export const drawStatic = (b, o) => LOOKS[o.look]?.(b, o, o.y + o.hy);

const DECO = {
  // Painted boards, white corners and lit windows
  house(b, o) {
    const m = place(o.x, o.y, o.z, o.yaw),
      w = o.w / 2,
      d = o.d / 2,
      h = o.h,
      c = PAINT[o.paint ?? 0],
      rise = w * 0.53,
      wall = { m, c, mat: 9, vary: 0.08, b: 0.014 },
      trim = { m, c: PAINT[3], mat: 9 };
    b.box(0, -0.6, 0, w + 0.12, 0.8, d + 0.12, { m, c: '#8a877e', mat: 10 });
    const n = Math.round(o.d / 0.34),
      k = o.d / n,
      nw = Math.round(o.w / 0.34),
      kw = o.w / nw;
    for (let i = 0; i < n; i++)
      for (const e of [-1, 1])
        b.box(e * w, h / 2 + 0.1, -d + k * (i + 0.5), 0.05, h / 2, k / 2 - 0.008, wall);
    for (let i = 0; i < nw; i++) {
      const x = -w + kw * (i + 0.5),
        tall = h + rise * (1 - Math.abs(x) / w) + 0.15;
      for (const e of [-1, 1]) b.box(x, tall / 2 + 0.1, e * d, kw / 2 - 0.008, tall / 2, 0.05, wall);
    }
    for (const x of [-w, w]) for (const z of [-d, d]) b.box(x, h / 2 + 0.1, z, 0.1, h / 2, 0.1, trim);
    const pane = (x, y, z, side) => {
      const box = (a, up, t, paint) => b.box(x, y, z, side ? t : a, up, side ? a : t, paint);
      box(0.41, 0.49, 0.08, trim);
      box(0.34, 0.42, 0.095, { m, c: GLOW, mat: 7, vary: 0 });
      box(0.022, 0.42, 0.12, trim);
      box(0.34, 0.02, 0.12, trim);
    };
    const y = Math.min(h * 0.58, 1.7);
    for (const e of [-1, 1]) {
      for (let z = -d + 1.4; z < d - 0.8; z += 2.4) {
        pane(e * w, y, z, true);
        if (h > 3.4) pane(e * w, h - 0.9, z, true);
      }
      for (const x of [-w * 0.5, w * 0.5]) pane(x, y, e * d, false);
    }
    b.box(0, 1.02, d + 0.04, 0.46, 1, 0.05, { m, c: '#2c4a3f', mat: 9 });
    if (!o.noroof)
      for (const e of [-1, 1]) {
        b.box(e * w * 0.53, h + 0.62, 0, w * 0.56, 0.16, d + 0.35, {
          m,
          sx: -e * 0.5,
          c: '#6f8a30',
          mat: 5,
          b: 0.1,
        });
        b.box(e * w * 0.53, h + 0.42, 0, w * 0.57, 0.05, d + 0.4, { ...trim, sx: -e * 0.5 });
      }
  },
  crane(b, o) {
    const steel = { c: PAINT[1], mat: 8 },
      y = o.h;
    truss(b, o.x, o.z, -6, y, 0.9);
    b.box(o.x, y - 0.4, o.z, 1.1, 0.5, 1.1, { c: '#d9d5c9', mat: 9 });
    b.box(o.x, y - 0.1, o.z + 3.4, 0.7, 0.7, 0.6, { c: '#6b6962', mat: 10 });
    for (const s of [-0.4, 0.4]) b.box(o.x + s, y + 0.4, o.z - 5, 0.07, 0.07, 9, steel);
    b.box(o.x, y + 1.2, o.z - 4.4, 0.07, 0.07, 8.2, steel);
    for (let i = 0; i < 12; i++) {
      const z = o.z + 3.4 - i * 1.4;
      for (const s of [-0.4, 0.4]) b.beam([o.x + s, y + 0.4, z], [o.x, y + 1.2, z - 0.7], 0.03, steel);
    }
    for (const s of [-5, 5]) b.box(o.x + s, y + 0.3, o.z - 7.7, 6, 0.1, 0.1, steel);
  },
  davit(b, o) {
    const steel = { c: PAINT[1], mat: 8 },
      l = Math.hypot(o.x, o.z),
      ux = o.x / l,
      uz = o.z / l;
    for (const e of [-0.25, 0.25])
      b.beam([ux * 3.8 - uz * e, o.y, uz * 3.8 + ux * e], [o.x - uz * e, o.y, o.z + ux * e], 0.09, steel);
    b.beam([ux * 3.8, o.y - 3, uz * 3.8], [ux * l * 0.72, o.y - 0.1, uz * l * 0.72], 0.09, steel);
    b.tube(o.x, o.y, o.z, 0.16, 0.16, 0.3, iron);
  },
  pivot(b, o) {
    truss(b, o.x, o.z, -6, o.y - 0.9, 0.85);
    b.tube(o.x, o.y - 0.62, o.z, 1.15, 1.15, 0.5, { ...iron, seg: 20 });
  },
  // Lobster pots
  pots(b, o) {
    for (let i = 0; i < 5; i++) {
      const x = o.x + (i % 2) - 0.3,
        z = o.z + ((i / 2) | 0) * 0.5 - 0.4,
        y = o.y + (i === 4 ? 0.56 : 0.26);
      for (let j = 0; j < 4; j++)
        b.ring(x - 0.33 + j * 0.22, y, z, 0.24, 0.022, { yaw: Math.PI / 2, c: FRAME, mat: 2, seg: 12 });
      for (let j = 0; j < 7; j++) {
        const a = (j / 7) * TAU,
          v = y + Math.sin(a) * 0.24,
          u = z + Math.cos(a) * 0.24;
        b.beam([x - 0.36, v, u], [x + 0.36, v, u], 0.012, { c: '#2d6d84', mat: 0 });
      }
    }
  },
  bollard(b, o) {
    b.tube(o.x, o.y + 0.25, o.z, 0.2, 0.16, 0.5, { c: '#2c3034', mat: 8 });
    b.ball(o.x, o.y + 0.52, o.z, 0.27, 0.12, 0.27, { c: '#2c3034', mat: 8 });
  },
  ship(b, o) {
    const N = 17,
      K = 13,
      L = 17,
      X = t => o.x + 8.2 - t * L,
      white = '#eae4d6',
      rope = { c: '#2b2620', mat: 0 };
    const half = t => 3.3 * Math.pow(Math.max(0, Math.sin(Math.PI * clamp(0.004 + t * 0.95, 0, 1))), 0.36),
      sheer = t => 7.75 + Math.pow(Math.abs(t - 0.45) * 1.8, 2.2) * 1.5;
    for (const inner of [0, 1])
      b.loft(
        N,
        K,
        (i, j) => {
          const t = i / (N - 1),
            a = (j / (K - 1) - 0.5) * 2,
            q = Math.abs(a),
            w = Math.max(0.08, half(t) - inner * 0.14);
          return [
            X(t),
            lerp(inner ? 6.5 : -3, sheer(t), Math.pow(q, inner ? 4 : 1.5)),
            o.z + Math.sign(a) * w * Math.pow(q, 0.4) * (inner ? 1 : -1),
          ];
        },
        p =>
          col(
            inner ? '#9a8465' : p.y > 6.9 ? white : p.y > 6.2 ? PAINT[0] : p.y < 1.2 ? '#5d1d16' : '#23303a',
          ),
        9,
      );
    for (let i = 0; i < N - 1; i++)
      for (const s of [-1, 1]) {
        const at = t => [X(t), sheer(t) + 0.05, o.z + s * half(t)];
        b.beam(at(i / (N - 1)), at((i + 1) / (N - 1)), 0.11, { c: WOOD });
      }
    for (let i = 0; i < 44; i++) {
      const x = o.x + 7.7 - i * 0.36,
        w = half((o.x + 8.2 - x) / L) - 0.16;
      if (w > 0.3) b.box(x, 6.97, o.z, 0.165, 0.05, w, { c: WOOD, vary: 0.22, b: 0.02 });
    }
    b.tube(o.x, 16, o.z, 0.34, 0.2, 19, { c: '#8a6844', mat: 2, seg: 14 });
    b.box(o.x - 4.6, 7.9, o.z, 1.3, 0.9, 1.7, { c: white, mat: 9 });
    b.box(o.x - 4.6, 8.86, o.z, 1.5, 0.08, 1.9, { c: PAINT[0], mat: 9 });
    for (const s of [-1, 1])
      for (let i = 0; i < 4; i++)
        b.beam([o.x - 1.5 + i, 7.8, o.z + s * 3.2], [o.x, 22, o.z + s * 0.2], 0.026, rope);
    b.beam([o.x + 9.2, 9.4, o.z], [o.x, 24.5, o.z], 0.026, rope);
    b.beam([o.x - 8.6, 9.2, o.z], [o.x, 24.5, o.z], 0.026, rope);
    b.beam([X(0) - 1.4, 8.6, o.z], [X(0) + 3.6, 10.6, o.z], 0.16, { c: '#8a6844' });
  },
  // White tower with two red bands
  tower(b, o) {
    const y0 = o.y - 1.5,
      y1 = o.y + o.h - 0.4,
      radius = y => lerp(4.28, 3.9, (y - y0) / (y1 - y0)),
      n = 40,
      G = 46.2,
      RED = '#d8401f',
      pts = [],
      m = place(o.x, 0, o.z);
    for (let i = 0; i <= n; i++) {
      const y = lerp(y0, y1, i / n);
      pts.push(new THREE.Vector2(radius(y), y));
      if ([12, 20, 28, 36].includes(i)) pts.push(new THREE.Vector2(radius(y) - 0.001, y + 0.002));
    }
    b.add(new THREE.LatheGeometry(pts, 44), {
      mat: 10,
      m,
      c: p => {
        const f = ((p.y - y0) / (y1 - y0)) * n;
        return col((f > 12.0005 && f < 20.0001) || (f > 28.0005 && f < 36.0001) ? RED : '#e9e3d4');
      },
    });
    b.tube(o.x, G - 0.65, o.z, 4.2, 6, 1, { c: '#d6d0c2', mat: 10, seg: 40 });
    b.tube(o.x, G + 0.05, o.z, 6.2, 6.2, 0.5, { c: '#c9c4b8', mat: 10, seg: 40 });
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * TAU,
        e = a + TAU / 28,
        at = (q, h) => [o.x + Math.sin(q) * 6, G + h, o.z + Math.cos(q) * 6];
      if (a > 2.4 && a < 3) continue; // the gap where the stair arrives
      b.box(o.x + Math.sin(a) * 6, G + 0.78, o.z + Math.cos(a) * 6, 0.035, 0.5, 0.035, iron);
      if (e > 2.4 && e < 3) continue;
      for (const h of [0.75, 1.24]) b.beam(at(a, h), at(e, h), 0.03, iron);
    }
    b.tube(o.x, G + 0.95, o.z, 2.1, 2.1, 1.4, { c: RED, mat: 10, seg: 24 });
    b.tube(o.x, G + 2.9, o.z, 1.1, 1.1, 2.2, { c: '#ffd48a', mat: 7, seg: 16 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      b.box(o.x + Math.sin(a) * 2, G + 2.8, o.z + Math.cos(a) * 2, 0.05, 1.2, 0.05, { c: '#2c3034', mat: 8 });
    }
    b.add(new THREE.SphereGeometry(2.3, 28, 10, 0, TAU, 0, Math.PI / 2), {
      m: place(o.x, G + 3.95, o.z, 0, 0, 0, 1, 0.75, 1),
      c: RED,
      mat: 10,
    });
    b.tube(o.x, G + 5.9, o.z, 0.06, 0.04, 1, iron);
    b.ball(o.x, G + 5.7, o.z, 0.22, 0.22, 0.22, iron);
    for (let i = 0; i < 9; i++) {
      const y = 11 + i * 3.9,
        a = 0.6 + i * 0.7,
        r = radius(y);
      b.box(o.x + Math.sin(a) * r, y, o.z + Math.cos(a) * r, 0.42, 0.62, 0.1, {
        yaw: a,
        c: '#cfc8b8',
        mat: 10,
      });
      b.box(o.x + Math.sin(a) * (r + 0.03), y, o.z + Math.cos(a) * (r + 0.03), 0.3, 0.5, 0.1, {
        yaw: a,
        c: '#f5b055',
        mat: 7,
        vary: 0,
      });
    }
  },
};
export const drawDeco = (b, o) => DECO[o.type]?.(b, o);

// The same lighthouse from far off
export function farTowerGeometry() {
  const b = new Buf(50),
    RED = '#d8401f';
  b.tube(0, 20, 0, 5, 4, 40, { c: '#e9e3d4', mat: 10, seg: 16 });
  for (const y of [12, 28]) b.tube(0, y, 0, 4.9, 4.7, 7, { c: RED, mat: 10, seg: 16 });
  b.tube(0, 41, 0, 6, 6, 1, { c: '#8a877e', seg: 16 });
  b.tube(0, 44, 0, 2.4, 2.4, 5, { c: '#ffd48a', mat: 7, seg: 12 });
  return b.tube(0, 48, 0, 3.2, 0.3, 3, { c: RED, seg: 14 }).build();
}
