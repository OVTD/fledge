// Collision world. The rock is a map of hexagonal columns (one height per cell);
// everything built or floating is a box or a drum whose top may slope.
import { clamp } from './util.js';

export const S = 0.7,
  W = S * Math.sqrt(3),
  H = S * 1.5;
export const cellKey = (q, r) => (q + 2048) * 4096 + (r + 2048);
export const cellX = (q, r) => W * (q + r / 2);
export const cellZ = r => H * r;
export const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [-1, 1],
];
const NX = [1, -1, 0.5, -0.5, 0.5, -0.5],
  NZ = [0, 0, 0.8660254, -0.8660254, -0.8660254, 0.8660254];
const AP = W / 2; // centre to flat side

let hq = 0,
  hr = 0;
export function hexAt(x, z) {
  const r = z / H,
    q = x / W - r / 2,
    y = -q - r;
  let rq = Math.round(q),
    rr = Math.round(r);
  const ry = Math.round(y);
  const dq = Math.abs(rq - q),
    dr = Math.abs(rr - r),
    dy = Math.abs(ry - y);
  if (dq > dr && dq > dy) rq = -rr - ry;
  else if (dr > dy) rr = -rq - ry;
  hq = rq;
  hr = rr;
  return cellKey(rq, rr);
}
export const lastHex = () => [hq, hr];

const NONE = [];
const G = 4;
const gridKey = (x, z) => (Math.floor(x / G) + 4096) * 8192 + Math.floor(z / G) + 4096;

// kind: r set = drum, else box. y is the centre. sx, sz slope the top and bottom faces.
export function shape(o) {
  o.yaw ??= 0;
  o.sx ??= 0;
  o.sz ??= 0;
  o.mat ??= 2;
  o.hy ??= 0.2;
  o.c = Math.cos(o.yaw);
  o.s = Math.sin(o.yaw);
  o.px = o.x;
  o.py = o.y;
  o.pz = o.z;
  o.pyaw = o.yaw;
  o.rad = o.r ?? Math.hypot(o.hx, o.hz);
  o.off ??= false;
  return o;
}

let LX = 0,
  LZ = 0;
function local(o, x, z) {
  const dx = x - o.x,
    dz = z - o.z;
  LX = dx * o.c - dz * o.s;
  LZ = dx * o.s + dz * o.c;
}

function faceAt(o, x, z, pad, hy) {
  if (o.r !== undefined) {
    const dx = x - o.x,
      dz = z - o.z,
      R = o.r + pad;
    if (dx * dx + dz * dz > R * R) return NaN;
    return o.y + hy + dx * o.sx + dz * o.sz;
  }
  local(o, x, z);
  if (Math.abs(LX) > o.hx + pad || Math.abs(LZ) > o.hz + pad) return NaN;
  return o.y + hy + clamp(LX, -o.hx, o.hx) * o.sx + clamp(LZ, -o.hz, o.hz) * o.sz;
}

export class Space {
  constructor() {
    this.cells = new Map();
    this.over = new Map();
    this.grid = new Map();
    this.statics = [];
    this.dyn = [];
    this.near = [];
    this.fy = -1e9;
    this.fref = null;
    this.fmat = 1;
    this.nx = 0;
    this.nz = 0;
    this.top = 0;
    this.hit = null;
  }
  addStatic(o) {
    shape(o);
    this.statics.push(o);
    const R = o.rad + 1.2;
    for (let x = Math.floor((o.x - R) / G); x <= Math.floor((o.x + R) / G); x++)
      for (let z = Math.floor((o.z - R) / G); z <= Math.floor((o.z + R) / G); z++) {
        const k = (x + 4096) * 8192 + z + 4096;
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        l.push(o);
      }
    return o;
  }
  addDyn(o) {
    shape(o);
    o.dyn = true;
    this.dyn.push(o);
    return o;
  }

  around(x, z) {
    const n = this.near;
    n.length = 0;
    const l = this.grid.get(gridKey(x, z)) || NONE;
    for (const o of l) if (!o.off) n.push(o);
    for (const o of this.dyn) {
      if (o.off) continue;
      const dx = o.x - x,
        dz = o.z - z,
        R = o.rad + 1.2;
      if (dx * dx + dz * dz < R * R) n.push(o);
    }
    return n;
  }

  // Highest surface under the footprint that is not above `max`.
  floor(x, z, max, pad = 0.24) {
    this.fy = -1e9;
    this.fref = null;
    this.fmat = 1;
    for (let i = 0; i < 7; i++) {
      const a = i * 1.0471975512,
        px = i ? x + Math.cos(a) * pad : x,
        pz = i ? z + Math.sin(a) * pad : z;
      const k = hexAt(px, pz);
      let c = this.cells.get(k);
      if (c && c.top <= max && c.top > this.fy) {
        this.fy = c.top;
        this.fmat = c.mat;
        this.fref = null;
      }
      c = this.over.get(k);
      if (c && c.top <= max && c.top > this.fy) {
        this.fy = c.top;
        this.fmat = c.mat;
        this.fref = null;
      }
    }
    for (const o of this.around(x, z)) {
      const y = faceAt(o, x, z, pad, o.hy);
      if (y <= max && y > this.fy) {
        this.fy = y;
        this.fref = o;
        this.fmat = o.mat;
      }
    }
    return this.fy;
  }

  // Lowest underside at or above `from`.
  ceil(x, z, from, pad = 0.2) {
    let best = 1e9;
    for (let i = 0; i < 7; i++) {
      const a = i * 1.0471975512,
        k = hexAt(i ? x + Math.cos(a) * pad : x, i ? z + Math.sin(a) * pad : z);
      const c = this.over.get(k);
      if (c && c.bot >= from && c.bot < best) best = c.bot;
    }
    for (const o of this.around(x, z)) {
      if (o.oneway) continue;
      const y = faceAt(o, x, z, pad, -o.hy);
      if (y >= from && y < best) best = y;
    }
    return best;
  }

  // Slide a circle out of anything solid between feet and head.
  push(p, R, feet, head) {
    this.nx = this.nz = 0;
    this.top = 1e9;
    this.hit = null;
    for (let pass = 0; pass < 2; pass++) {
      hexAt(p.x, p.z);
      const q0 = hq,
        r0 = hr;
      for (let i = -1; i < 6; i++) {
        const q = i < 0 ? q0 : q0 + NEIGHBOURS[i][0],
          r = i < 0 ? r0 : r0 + NEIGHBOURS[i][1];
        this.pushCell(p, R, feet, head, q, r, this.cells, false);
        if (this.over.size) this.pushCell(p, R, feet, head, q, r, this.over, true);
      }
    }
    for (const o of this.around(p.x, p.z)) {
      if (o.oneway) continue;
      if (o.r !== undefined) {
        const dx = p.x - o.x,
          dz = p.z - o.z,
          d = Math.hypot(dx, dz),
          m = o.r + R;
        if (d >= m) continue;
        const top = o.y + o.hy + dx * o.sx + dz * o.sz;
        if (top <= feet || o.y - o.hy >= head) continue;
        const nx = d > 1e-4 ? dx / d : 1,
          nz = d > 1e-4 ? dz / d : 0;
        p.x = o.x + nx * m;
        p.z = o.z + nz * m;
        this.note(nx, nz, top, o);
      } else {
        local(o, p.x, p.z);
        const cx = clamp(LX, -o.hx, o.hx),
          cz = clamp(LZ, -o.hz, o.hz);
        const ddx = LX - cx,
          ddz = LZ - cz,
          d2 = ddx * ddx + ddz * ddz;
        if (d2 >= R * R) continue;
        const sl = cx * o.sx + cz * o.sz,
          top = o.y + o.hy + sl;
        if (top <= feet || o.y - o.hy + sl >= head) continue;
        let nx, nz, m;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          nx = ddx / d;
          nz = ddz / d;
          m = R - d;
        } else {
          const ex = o.hx - Math.abs(LX),
            ez = o.hz - Math.abs(LZ);
          if (ex < ez) {
            nx = Math.sign(LX) || 1;
            nz = 0;
            m = ex + R;
          } else {
            nx = 0;
            nz = Math.sign(LZ) || 1;
            m = ez + R;
          }
        }
        const wx = nx * o.c + nz * o.s,
          wz = -nx * o.s + nz * o.c;
        p.x += wx * m;
        p.z += wz * m;
        this.note(wx, wz, top, o);
      }
    }
    return this.hit !== null;
  }
  note(nx, nz, top, o) {
    this.nx += nx;
    this.nz += nz;
    if (top < this.top) this.top = top;
    this.hit = o;
  }
  blocks(map, q, r, feet, head, over) {
    const c = map.get(cellKey(q, r));
    return !!c && c.top > feet && (!over || c.bot < head);
  }
  pushCell(p, R, feet, head, q, r, map, over) {
    if (!this.blocks(map, q, r, feet, head, over)) return;
    const dx = p.x - cellX(q, r),
      dz = p.z - cellZ(r);
    let m = -1e9,
      b = -1,
      outside = false;
    for (let i = 0; i < 6; i++) {
      const d = dx * NX[i] + dz * NZ[i];
      if (d - AP >= R) {
        outside = true;
        break;
      }
      const n = NEIGHBOURS_BY_NORMAL[i];
      if (d > m && !this.blocks(map, q + n[0], r + n[1], feet, head, over)) {
        m = d;
        b = i;
      }
    }
    if (outside || b < 0) return;
    const push = R - (m - AP);
    if (push <= 0 || push > 1.2) return;
    p.x += NX[b] * push;
    p.z += NZ[b] * push;
    this.note(NX[b], NZ[b], map.get(cellKey(q, r)).top, map.get(cellKey(q, r)));
  }

  // Is a point inside something? Used by the camera.
  solid(x, y, z, pad) {
    const k = hexAt(x, z);
    let c = this.cells.get(k);
    if (c && y < c.top + pad) return true;
    c = this.over.get(k);
    if (c && y < c.top + pad && y > c.bot - pad) return true;
    for (const o of this.grid.get(gridKey(x, z)) || NONE) {
      if (o.off || o.thin) continue;
      const t = faceAt(o, x, z, pad, o.hy);
      if (t === t && y < t + pad && y > t - o.hy * 2 - pad) return true;
    }
    return false;
  }
}
// Neighbour across each side, in the order of NX/NZ.
const NEIGHBOURS_BY_NORMAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [-1, 1],
];
