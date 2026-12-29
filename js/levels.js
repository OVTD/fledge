// The five places, laid out in code. -z is "away from the camera" at the start of each.
// Route points steer the camera, and the test player follows them too.
import { cellKey, cellX, cellZ, hexAt, lastHex, W, H } from './physics.js';
import {
  World,
  Raft,
  Mover,
  Crumble,
  Bell,
  Buoy,
  Geyser,
  Crate,
  Crab,
  Skua,
  Urchin,
  Lamp,
  Feather,
  Nest,
} from './world.js';
import { hash2, noise2, lerp, clamp, TAU } from './util.js';

const PI = Math.PI;

class Kit {
  constructor(w) {
    this.w = w;
    this.s = w.space;
    this.lamps = 0;
    this.puffins = [];
    this.far = null;
  }
  tide(o) {
    Object.assign(this.w.tide, o);
  }
  spawn(x, y, z, yaw = PI) {
    Object.assign(this.w.spawn, { x, y, z, yaw });
  }
  go(x, y, z, o = {}) {
    this.w.route.push({ x, y, z, ...o });
  }

  cell(q, r, top, mat, grass, map = this.s.cells, bot = -30) {
    const k = cellKey(q, r),
      c = map.get(k);
    if (c && c.top >= top) return;
    map.set(k, { q, r, top, bot, mat, grass, rnd: hash2(q * 3 + 11, r * 5 - 7) });
  }
  each(x, z, R, fn) {
    hexAt(x, z);
    const [q0, r0] = lastHex(),
      n = Math.ceil(R / H) + 2;
    for (let r = r0 - n; r <= r0 + n; r++)
      for (let q = q0 - 2 * n; q <= q0 + 2 * n; q++) {
        const cx = cellX(q, r),
          cz = cellZ(r),
          dx = cx - x,
          dz = cz - z;
        if (dx * dx + dz * dz < R * R) fn(q, r, dx, dz, hash2(q, r));
      }
  }
  // A clump of basalt columns: flat-ish top, broken skirt stepping into the sea.
  isle(
    x,
    z,
    r,
    h,
    { grass = false, rough = 0.2, skirt = 2.1, mat = 1, wob = 0.15, drop = 1.5, stretch = 1, turn = 0 } = {},
  ) {
    const c = Math.cos(turn),
      s = Math.sin(turn),
      sd = hash2(x * 13, z * 17) * 90;
    this.each(x, z, r * Math.max(1, stretch) + skirt + 1, (q, k, dx, dz, rnd) => {
      const u = (dx * c - dz * s) / stretch,
        v = dx * s + dz * c,
        d = Math.hypot(u, v) || 0.01;
      const rr = Math.max(0.75, r * (1 + wob * (2 * noise2((u / d) * 1.6 + sd, (v / d) * 1.6 + sd) - 1)));
      if (d <= rr)
        this.cell(q, k, h + (rnd - 0.5) * rough * (d < rr - 1.3 ? 1 : 1.7), mat, grass && d < rr - 0.5 * rnd);
      else if (d < rr + skirt) {
        const t = (d - rr) / skirt;
        this.cell(q, k, h - drop - t * (Math.min(h, 7) + 2) * (0.35 + rnd * 0.9), mat, false);
      }
    });
  }
  stack(x, z, r, h, o = {}) {
    this.isle(x, z, r, h, { skirt: 1.6, drop: 2.6, wob: 0.1, ...o });
  }
  // Natural bridge: columns hanging in an arch.
  arch(
    x0,
    z0,
    x1,
    z1,
    y0,
    y1,
    w,
    { mat = 1, thick = 1.3, rise = 0.8, grass = false, from = 0, to = 1 } = {},
  ) {
    const L = Math.hypot(x1 - x0, z1 - z0),
      ux = (x1 - x0) / L,
      uz = (z1 - z0) / L;
    this.each((x0 + x1) / 2, (z0 + z1) / 2, L / 2 + w, (q, r, dx, dz, rnd) => {
      const px = dx + (x0 + x1) / 2 - x0,
        pz = dz + (z0 + z1) / 2 - z0,
        t = (px * ux + pz * uz) / L,
        d = Math.abs(px * uz - pz * ux);
      if (t < from || t > to || d > w * (0.85 + rnd * 0.3)) return;
      const top = lerp(y0, y1, t) + Math.sin(t * PI) * rise + (rnd - 0.5) * 0.16,
        a = Math.abs(t - 0.5) * 2;
      this.cell(q, r, top, mat, grass, this.s.over, top - thick - a * a * a * 7 - rnd * 0.8);
    });
  }

  box(x, y, z, w, h, d, o = {}) {
    return this.s.addStatic({ x, y, z, hx: w / 2, hy: h / 2, hz: d / 2, look: 'stone', ...o });
  }
  // Flat platform whose top is at y
  plat(x, y, z, w, d, o = {}) {
    const t = o.t ?? 0.3;
    return this.box(x, y - t / 2, z, w, t, d, { look: 'planks', oneway: true, thin: true, ...o });
  }
  jetty(x0, z0, x1, z1, y, w = 2.4, o = {}) {
    const L = Math.hypot(x1 - x0, z1 - z0);
    return this.plat((x0 + x1) / 2, y, (z0 + z1) / 2, w, L, {
      yaw: Math.atan2(x1 - x0, z1 - z0),
      posts: true,
      ...o,
    });
  }
  post(x, z, r, y0, y1, o = {}) {
    return this.s.addStatic({ x, z, y: (y0 + y1) / 2, hy: (y1 - y0) / 2, r, look: 'post', ...o });
  }
  deco(type, o) {
    this.w.deco.push({ type, ...o });
  }
  puffin(x, y, z, yaw = 0) {
    this.puffins.push({ x, y, z, yaw });
  }

  fish(x, y, z) {
    this.w.fish.push({ x, y, z, got: false, t: 0 });
  }
  line(x0, y0, z0, x1, y1, z1, n, arc = 0) {
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;
      this.fish(lerp(x0, x1, t), lerp(y0, y1, t) + Math.sin(t * PI) * arc, lerp(z0, z1, t));
    }
  }
  ring(x, y, z, r, n) {
    for (let i = 0; i < n; i++)
      this.fish(x + Math.cos((i / n) * TAU) * r, y, z + Math.sin((i / n) * TAU) * r);
  }

  lamp(x, y, z, yaw = PI, o = {}) {
    return new Lamp({
      x,
      y,
      z,
      yaw,
      n: ++this.lamps,
      sx: x + Math.sin(yaw + 1.4) * 1.3,
      sz: z + Math.cos(yaw + 1.4) * 1.3,
      ...o,
    }).join(this.w);
  }
  bell(x, y, z, yaw = 0) {
    return new Bell({ x, y, z, yaw }).join(this.w);
  }
  crab(x, y, z, dir = PI / 2, range = 2.4, o = {}) {
    return new Crab({ x, y, z, dir, range, ...o }).join(this.w);
  }
  skua(x, y, z, o = {}) {
    return new Skua({ x, y, z, ...o }).join(this.w);
  }
  urchin(x, y, z) {
    return new Urchin({ x, y, z }).join(this.w);
  }
  crate(x, y, z, o = {}) {
    return new Crate({ x, y, z, yaw: hash2(x * 9, z * 9) * 1.2 - 0.6, ...o }).join(this.w);
  }
  feather(x, y, z, o = {}) {
    return new Feather({ x, y, z, i: this.w.feathers.length, ...o }).join(this.w);
  }
  buoy(x, z, o = {}) {
    return new Buoy({ x, z, ...o }).join(this.w);
  }
  geyser(x, y, z, h, o = {}) {
    return new Geyser({ x, y, z, h, ...o }).join(this.w);
  }
  raft(o) {
    return new Raft(o).join(this.w);
  }
  mover(o) {
    return new Mover(o).join(this.w);
  }
  crumble(x, y, z, hx, hz, o = {}) {
    return new Crumble({ x, y, z, hx, hz, ...o }).join(this.w);
  }
  nest(x, y, z) {
    return new Nest({ x, y, z }).join(this.w);
  }
  top(x, z) {
    return this.s.floor(x, z, 1e9, 0.05);
  }
}

const boat = (x, z, yaw, o = {}) => ({
  look: 'boat',
  x,
  z,
  yaw,
  hx: 1.6,
  hz: 3.7,
  hy: 0.3,
  draft: 0.75,
  lean: 0.07,
  rest: 0.55,
  parts: [{ x: 0, y: 1.28, z: -1.5, hx: 1.05, hy: 1, hz: 1.05 }],
  ...o,
});

/* ------------------------------------------------------------------ 1 */
function causeway(k) {
  k.tide({ mode: 'bell', low: 0, high: 3.2, up: false });
  k.isle(0, 0, 7.4, 4, { grass: true });
  k.isle(-5.5, 3.5, 3.4, 5.4, { grass: true });
  k.spawn(0, 4.2, 3.2);
  k.puffin(-5, 5.5, 3, 1.4);
  k.puffin(-6.4, 5.5, 4.6, 0.9);
  k.puffin(4.6, 4.1, 2.6, -2.2);
  k.go(0, 4, 3);
  k.go(0, 4, -5.6);
  k.line(0, 4.9, -1, 0, 4.9, -5, 4);
  k.isle(0.4, -11, 1.9, 3.3);
  k.isle(-1.6, -16.4, 1.7, 2.8);
  k.isle(1.4, -21.8, 1.8, 3.2);
  k.line(0, 5, -7.4, 0.4, 4.3, -10.4, 3, 0.9);
  k.line(-0.2, 4.4, -12.4, -1.5, 3.8, -15.6, 3, 1);
  k.go(0.4, 3.3, -11);
  k.go(-1.6, 2.8, -16.4);
  k.go(1.4, 3.2, -21.8);

  // First meadow: a crab, crates, then two steps up
  k.isle(0, -33, 7, 4, { grass: true });
  k.isle(1, -38, 4.6, 6, { grass: true });
  k.isle(3, -43.5, 4.2, 9.2, { grass: true });
  k.crab(-1, 4, -30.5, PI / 2, 2.6);
  k.crate(4.2, 4, -31);
  k.crate(5.2, 4, -32.6);
  k.crate(-4.6, 4, -34, { n: 6 });
  k.lamp(3.2, 4.1, -28.4);
  k.puffin(5.6, 9.3, -44.4, -1.5);
  k.puffin(4.9, 9.3, -42.2, -1.9);
  k.line(1, 7, -35.4, 1, 7, -38.4, 3);
  k.line(1.6, 9.1, -40, 2.5, 10.3, -42.4, 3);
  k.go(1.2, 4, -29);
  k.go(0.8, 6, -37);
  k.go(2.6, 9.2, -42);
  k.go(3.6, 9.2, -46);

  // Long glide down
  k.isle(6, -64, 6.4, 4, { grass: true });
  k.line(3.8, 10.2, -48.4, 5.4, 5.6, -58.4, 8, 0.8);
  k.go(5.4, 4, -60, { glide: true });
  k.lamp(3.4, 4.1, -61.4);
  const bell = k.bell(7.6, 4.05, -65.6, 0.3);
  k.crab(4.4, 4, -66, 0.4, 2);
  k.go(7.6, 4, -65.6, { bell, up: true });
  // Only at low water: a shelf under the cliff
  k.isle(-3.6, -65, 1.7, 0.75, { skirt: 1 });
  k.isle(-2.2, -61.6, 1.2, 0.8, { skirt: 1 });
  k.feather(-3.7, 1.5, -65.4);
  k.line(-1.4, 2.4, -61.4, -2.8, 1.6, -63.2, 3);

  // Rafts lift with the tide
  const r1 = k.raft({ x: 8, z: -74.6, hx: 1.8, hz: 1.8 }),
    r2 = k.raft({ x: 10, z: -81.6, hx: 1.8, hz: 1.8, yaw: 0.3 });
  k.go(8, 3.5, -74.6, { ride: r1 });
  k.go(10, 3.5, -81.6, { ride: r2 });
  k.fish(8, 4.6, -74.6);
  k.fish(10, 4.6, -81.6);
  k.line(10.2, 6.6, -84, 10.6, 7.8, -86, 3);
  k.isle(12, -92, 7.2, 6.4, { grass: true });
  k.go(11.4, 6.4, -88);
  k.lamp(8.6, 6.5, -90.4);
  k.crab(13, 6.4, -92.5, PI / 2, 2.8);
  k.crab(11, 6.4, -96, PI / 2, 2.2);
  k.crate(17, 6.4, -92);
  k.crate(16.2, 6.4, -93.8, { n: 7 });
  k.puffin(16.6, 6.5, -90, -2);
  // The causeway itself: only there when the sea is out
  const bell2 = k.bell(9, 6.4, -95.4, 0.6);
  k.go(9, 6.4, -95.4, { bell: bell2, up: false });
  k.go(11.6, 6.4, -98);
  [
    [12, -102.4],
    [9.4, -106.6],
    [7.4, -111.4],
    [9, -116.4],
    [12.8, -120.2],
    [15.6, -124.4],
  ].forEach(([x, z], i) => {
    k.isle(x, z, 1.75, 0.8 + (i % 2) * 0.15, { skirt: 1 });
    k.go(x, 0.9, z);
    k.fish(x, 1.9, z);
    k.fish(x + 0.9, 1.9, z - 0.9);
  });
  k.crab(7.4, 0.9, -111.4, PI / 2, 1);
  k.isle(2, -113, 1.3, 0.8, { skirt: 1 });
  k.isle(-2.4, -115.2, 1.6, 0.9, { skirt: 1 });
  k.crate(-2.6, 0.9, -115.4, { n: 9 });
  k.isle(16, -131.6, 4.6, 4.2, { grass: true, skirt: 1.4 });
  k.go(15.8, 4.2, -128.8);
  k.lamp(13.4, 4.3, -130.4);
  k.puffin(18.8, 4.3, -129.6, -2.6);
  const bell3 = k.bell(17.4, 4.2, -132.6, -0.4);
  k.go(17.4, 4.2, -132.6, { bell: bell3, up: true });
  const b1 = k.buoy(16.4, -141);
  k.buoy(24, -139.4);
  k.go(16, 4.2, -135);
  k.go(16.4, 4, -141, { buoy: b1 });
  k.line(16.4, 6.5, -141, 16.4, 11, -141, 4);
  k.isle(16, -152.6, 7.6, 10.6, { grass: true });
  k.isle(15, -156, 3.8, 12.3, { grass: true });
  k.crab(13, 10.6, -149.4, PI / 2, 2.4);
  k.go(16.4, 10.6, -147);
  k.go(15.4, 12.3, -154.8);
  k.stack(28.5, -146.5, 1.5, 13.2, { grass: true });
  k.feather(28.5, 14.1, -146.5);
  k.line(24, 7.5, -139.4, 24, 11.5, -139.4, 4);
  k.feather(-10.4, 1.7, 7.2);
  k.isle(-10.6, 7, 1.6, 0.8, { skirt: 1 });
  k.nest(15, k.top(15, -156.5), -156.5);
  k.puffin(12.4, 12.4, -155.6, 0.6);
  k.puffin(17.4, 12.4, -157.2, -0.6);
  k.puffin(19.6, 10.7, -150.4, -0.4);
  k.puffin(11.6, 10.7, -150.2, 0.4);
}

/* ------------------------------------------------------------------ 2 */
function harbour(k) {
  k.tide({ mode: 'bell', low: 0, high: 3.4, up: false });
  k.isle(0, 3, 7.6, 4.2, { rough: 0.12 });
  k.deco('house', { x: 5.2, y: 4.1, z: 7.2, w: 4.4, d: 5, h: 2.6, yaw: -0.3, paint: 0 });
  k.box(5.2, 5.4, 7.2, 4.4, 2.6, 5, { yaw: -0.3, look: 'none' });
  k.spawn(0.8, 4.4, 5.4);
  k.go(0.6, 4.2, 5);
  k.go(0, 4.2, -5);
  k.jetty(0, -3.4, 0, -13, 4.25);
  k.jetty(0, -16.4, 0, -25, 4.25);
  k.line(0, 5.15, -7, 0, 5.15, -12, 4);
  k.line(0, 5.4, -13.4, 0, 5.4, -16, 3, 0.9);
  k.crab(0, 4.25, -21, 0, 2.8);
  k.go(0, 4.25, -12);
  k.go(0, 4.25, -17.6);
  k.go(0, 4.25, -24.2);
  for (let i = 0; i < 3; i++) {
    k.crumble(i % 2 ? 0.8 : -0.4, 4.4 + i * 0.12, -27.6 - i * 3.1, 1.05, 1.05);
    k.fish(i % 2 ? 0.8 : -0.4, 5.5 + i * 0.12, -27.6 - i * 3.1);
    k.go(i % 2 ? 0.8 : -0.4, 4.4 + i * 0.12, -27.6 - i * 3.1);
  }
  k.isle(-6.2, -30, 1.6, 0.8, { skirt: 1 });
  k.feather(-6.2, 1.6, -30);
  k.plat(0, 4.6, -41, 8.4, 9, { posts: true, t: 0.35 });
  k.lamp(-2.6, 4.6, -39.4, PI / 2 + 0.6);
  k.go(0, 4.6, -38.6);
  k.go(2.6, 4.6, -41);
  k.crate(-3, 4.6, -43.6, { n: 6 });
  k.crate(-1.6, 4.6, -44.4);
  k.deco('pots', { x: 2.9, y: 4.6, z: -44.2 });

  // Belly-slide under the timber
  k.jetty(3.8, -41, 18.4, -41, 4.6, 2.8);
  k.box(11.2, 7.4, -41, 5.4, 4, 4.6, { look: 'timber', thin: true });
  k.line(8.6, 5, -41, 13.8, 5, -41, 5);
  const side = { yaw: 2.2, pitch: -0.2 };
  k.go(6.4, 4.6, -41, { cam: side });
  k.go(16.6, 4.6, -41, { slide: true, cam: side });
  k.feather(11.2, 10.4, -41);

  // Crane loads
  const lift = k.mover({ a: [21.6, 4.8, -41], b: [21.6, 9.8, -41], hx: 1.5, hz: 1.5, period: 7, crane: 22 });
  k.go(21.6, 9.6, -41, { ride: lift, until: 9, cam: { yaw: 2, pitch: -0.05 } });
  const s1 = k.mover({
    mode: 'swing',
    x: 28.6,
    y: 8.8,
    z: -41,
    len: 11,
    amp: 0.26,
    dir: 0,
    period: 4.4,
    hx: 1.5,
    hz: 1.5,
    crane: 22,
  });
  const s2 = k.mover({
    mode: 'swing',
    x: 35.4,
    y: 8.8,
    z: -42,
    len: 11,
    amp: 0.26,
    dir: 0,
    period: 4.4,
    phase: 0.4,
    hx: 1.5,
    hz: 1.5,
    crane: 22,
  });
  k.go(28.6, 8.8, -41, { ride: s1, cam: { yaw: 1.9, pitch: 0 } });
  k.go(35.4, 8.8, -42, { ride: s2 });
  k.fish(28.6, 10.2, -41);
  k.fish(35.4, 10.2, -42);
  k.line(30.6, 11.4, -41, 33.4, 11.4, -42, 3, 0.5);
  k.deco('crane', { x: 32, z: -33.6, y: 0, h: 21, yaw: 0, jib: 15 });

  // Stone quay, the bell, and boats that need water
  k.box(46, 3.2, -44, 13, 8.4, 11, { look: 'quay' });
  k.go(42.4, 7.4, -43);
  k.lamp(43.4, 7.4, -40.8, PI);
  const bell = k.bell(48, 7.4, -42.4, PI / 2);
  k.go(48, 7.4, -42.4, { bell, up: true });
  k.crate(51, 7.4, -40.4);
  k.crate(50.4, 7.4, -41.8);
  k.crab(45, 7.4, -47.4, PI / 2, 2.6);
  k.deco('bollard', { x: 41, y: 7.4, z: -48.6 });
  k.deco('bollard', { x: 51, y: 7.4, z: -48.6 });
  k.go(47.4, 7.4, -48.6);
  const b1 = k.raft(boat(48, -55.4, 0.1)),
    b2 = k.raft(boat(51, -65.6, -0.12, { paint: 1 }));
  k.go(48, 4.2, -53, { ride: b1 });
  k.go(51, 4.2, -63.4, { ride: b2 });
  k.line(48.2, 5.4, -56, 50.8, 7.2, -62, 5, 1.2);

  // Along the turf roofs
  const house = (x, z, yaw, paint, h = 8.1) => {
    k.isle(x, z, 5.6, 4.2, { rough: 0.1, skirt: 1.5 });
    const w = 6.4,
      d = 9,
      c = Math.cos(yaw),
      s = Math.sin(yaw),
      sl = 0.5;
    k.box(x, (h + 3.6) / 2, z, w, h - 3.6, d, { yaw, look: 'none' });
    for (const e of [-1, 1]) {
      const ox = ((e * w) / 4) * 1.06;
      k.box(x + ox * c, h - 0.05, z - ox * s, (w / 2) * 1.06, 2, d + 0.8, {
        yaw,
        sx: -e * sl,
        look: 'turf',
        mat: 5,
        skin: 0.34,
      });
    }
    k.deco('house', { x, y: 3.6, z, w, d, h: h - 3.6, yaw, paint, noroof: true });
  };
  house(52, -77.4, 0.05, 0);
  house(56, -91.6, -0.12, 1);
  house(52, -106, 0.1, 2);
  k.box(53.3, 10.4, -80, 0.9, 2.4, 0.9, { look: 'chimney' });
  k.box(54.4, 10.4, -94.6, 0.9, 2.4, 0.9, { look: 'chimney' });
  k.go(51.2, 6.4, -67.1);
  k.go(51.8, 9.7, -74.6);
  k.go(52, 9.7, -80.6);
  k.line(52, 10.6, -75, 52, 10.6, -79, 4);
  k.go(56, 9.7, -88);
  k.go(56, 9.7, -95);
  k.line(52.6, 10.8, -82.4, 55.4, 10.8, -86.6, 4, 1);
  k.line(56, 10.6, -89.4, 56, 10.6, -94, 4);
  k.skua(56, 9.7, -92);
  k.lamp(56, 9.75, -89.2, PI, { reach: 2.6 });
  k.go(52.2, 9.7, -102.6);
  k.go(52, 9.7, -109.4);
  k.line(55, 10.8, -96.6, 52.4, 10.8, -101.2, 4, 1);
  k.lamp(52, 9.75, -104, PI, { reach: 2.6 });
  k.box(61.2, 5, -90, 2.6, 3, 3.4, { look: 'shed' });
  k.box(47, 5, -77, 2.6, 3, 3.2, { look: 'shed' });
  k.box(47, 5, -106, 2.6, 3, 3.2, { look: 'shed' });
  const b3 = k.raft(boat(69, -97, 0.7, { paint: 2 }));
  k.feather(69 + Math.sin(0.7) * -1.5, 0, 97 * -1 + Math.cos(0.7) * -1.5, { on: b3 });

  // Crane arm swings you across to the ship
  const arm = k.mover({
    mode: 'turn',
    look: 'arm',
    x: 52,
    y: 9.3,
    z: -125,
    len: 7,
    hx: 0.9,
    hz: 6,
    a0: 0,
    a1: -PI / 2,
    period: 11,
    oneway: true,
  });
  k.deco('pivot', { x: 52, z: -125, y: 9.3 });
  k.go(52, 9.5, -114, { ride: arm, until: () => arm.main.yaw < -1.5 });
  k.fish(48, 10.6, -120);
  k.fish(45, 10.6, -122.6);
  k.fish(42.6, 10.6, -124);
  k.box(30, 3.4, -125, 10.4, 7.2, 6.1, { look: 'none' });
  k.box(30, 3.4, -125, 14.4, 7.2, 3.6, { look: 'none' });
  k.deco('ship', { x: 30, y: 0, z: -125 });
  k.post(30, -125, 0.32, 7, 25.4, { thin: true, look: 'none' });
  k.go(35.4, 7, -125);
  k.lamp(35.4, 7, -123.2, -PI / 2);
  const ycam = { yaw: -PI / 2 - 0.25, dist: 1.2, pitch: -0.06 };
  k.w.route.at(-1).cam = ycam;
  const yard = (y, z) => {
    k.plat(30, y, z, 6.4, 1.5, { look: 'yard' });
    k.go(30 + (z > -125 ? 1.6 : -1.4), y, z, { cam: ycam });
    k.fish(31.8, y + 1, z);
    k.fish(28.4, y + 1, z);
  };
  yard(10.2, -123.6);
  yard(13.4, -126.4);
  yard(16.6, -123.6);
  yard(19.8, -126.4);
  k.s.addStatic({ x: 30, z: -125, y: 22.75, hy: 0.15, r: 1.8, oneway: true, look: 'top', thin: true });
  k.go(30, 22.9, -124.2, { cam: ycam });
  k.nest(30, 22.9, -125.0);
}

/* ------------------------------------------------------------------ 3 */
function blowholes(k) {
  k.tide({ mode: 'cycle', low: 0, high: 2.8, period: 13.5 });
  k.isle(0, 1, 6.6, 3.6, { grass: true });
  k.spawn(0, 3.8, 4);
  k.go(0, 3.6, 4);
  k.go(0, 3.6, -4.6);
  k.puffin(-4, 3.7, 1, 2.2);
  k.puffin(4.2, 3.7, 3.4, -2.4);
  const low = w => w.tide.y < 0.5 && ((w.t / w.tide.period) % 1 < 0.16 || (w.t / w.tide.period) % 1 > 0.94);
  k.isle(0.4, -11, 1.5, 1.45, { skirt: 1 });
  k.isle(-1.2, -15.6, 1.4, 1.35, { skirt: 1 });
  k.isle(0.6, -20.6, 2, 3.7);
  k.isle(2.2, -26, 1.4, 1.4, { skirt: 1 });
  k.isle(0.6, -30.6, 1.4, 1.45, { skirt: 1 });
  k.go(0.4, 1.5, -11, { when: low });
  k.go(-1.2, 1.4, -15.6);
  k.go(0.6, 3.7, -20.6);
  k.go(2.2, 1.4, -26, { when: low });
  k.go(0.6, 1.5, -30.6);
  for (const [x, z] of [
    [0.4, -11],
    [-1.2, -15.6],
    [2.2, -26],
    [0.6, -30.6],
  ])
    k.fish(x, 2.4, z);
  k.ring(0.6, 4.7, -20.6, 1.1, 5);

  k.isle(0, -40, 6.6, 4.3, { grass: true, skirt: 1 });
  k.lamp(2.8, 4.4, -37.6);
  k.crab(-1, 4.3, -41, PI / 2, 2.6);
  k.go(0, 4.3, -36.4);
  k.go(0, 4.3, -44.6);
  k.isle(-9.4, -38, 1.5, 0.8, { skirt: 0.8 });
  k.feather(-9.4, 1.6, -38);
  const up = g => ({
    geyser: g,
    when: w => {
      const f = (w.t / w.tide.period) % 1;
      return f > 0.36 && f < 0.55;
    },
  });
  const g1 = k.geyser(0, 0, -50.4, 13.5);
  k.line(0, 6.5, -50.4, 0, 12.5, -50.4, 5);
  k.isle(0, -60.6, 7, 11.2, { grass: true, skirt: 1 });
  k.go(0, 12, -50.4, up(g1));
  k.go(0, 11.2, -56.4);
  k.lamp(-3, 11.3, -57.4, PI / 2 + 0.7);
  k.skua(0, 11.2, -61, { rad: 5 });
  k.crate(-4, 11.2, -62.6, { n: 6 });
  k.crate(-2.8, 11.2, -64);
  k.crab(1, 11.2, -63.4, PI / 2, 2.4);
  k.go(5, 11.2, -60);

  // East over open water, spout to spout
  const g2 = k.geyser(12, 0, -60, 13),
    g3 = k.geyser(23.6, 0, -60.4, 15.5),
    g4 = k.geyser(35.4, 0, -60, 14.5);
  k.stack(17.8, -60.4, 1.6, 9.2);
  k.stack(29.6, -60, 1.6, 9.8);
  for (const g of [g2, g3, g4]) k.ring(g.x, 11.5, g.z, 1, 4);
  k.go(12, 11, -60, up(g2));
  k.go(17.8, 9.2, -60.4);
  k.go(23.6, 11, -60.4, up(g3));
  k.go(29.6, 9.8, -60);
  k.go(35.4, 11, -60, up(g4));
  k.stack(23.4, -71, 1.6, 14.6, { grass: true });
  k.feather(23.4, 15.5, -71);
  k.isle(45, -60, 6.8, 12, { grass: true, skirt: 1.2 });
  k.go(41, 12, -60);
  k.lamp(42.4, 12.1, -57.4, PI / 2);
  k.puffin(46, 12.1, -55.6, 3);
  k.puffin(47.8, 12.1, -56.4, 2.7);

  // The arch, with its middle missing
  k.arch(50, -61.4, 72, -66, 11.8, 11.4, 1.9, { to: 0.34, rise: 0.4 });
  k.arch(50, -61.4, 72, -66, 11.8, 11.4, 1.9, { from: 0.68, rise: 0.4 });
  for (let i = 0; i < 3; i++) {
    const t = 0.42 + i * 0.09;
    k.crumble(lerp(50, 72, t), 12.05, lerp(-61.4, -66, t), 0, 0, {
      r: 0.95,
      hy: 0.6,
      look: 'column',
      mat: 1,
      oneway: false,
    });
    k.go(lerp(50, 72, t), 12, lerp(-61.4, -66, t));
    k.fish(lerp(50, 72, t), 13.1, lerp(-61.4, -66, t));
  }
  k.w.route.splice(-3, 0, { x: 50.4, y: 11.9, z: -61.4 }, { x: 56, y: 12, z: -62.7 });
  k.isle(75.4, -67, 6.4, 11.4, { grass: true, skirt: 1.2 });
  k.go(67, 12, -65);
  k.go(73, 11.4, -66.4);
  k.crab(75, 11.4, -65.6, 0.4, 2.6);
  k.crab(77.4, 11.4, -69, 1.2, 2);
  k.lamp(72.6, 11.5, -69, 2.6);
  k.isle(61, -74.6, 1.8, 3.8);
  k.feather(61, 4.7, -74.6);
  k.geyser(64.6, 0, -72.4, 14);

  // Down to the tide line and up the big one
  k.isle(76, -78.4, 2.3, 7.2);
  k.isle(72.6, -84.8, 2.2, 3.8);
  k.go(76, 11.4, -71.6);
  k.go(76, 7.2, -78.4);
  k.go(72.6, 3.8, -84.8);
  k.isle(69, -90.4, 1.5, 1.45, { skirt: 1 });
  k.isle(65, -94, 1.5, 1.4, { skirt: 1 });
  k.go(69, 1.5, -90.4, { when: low });
  k.go(65, 1.4, -94);
  k.fish(69, 2.4, -90.4);
  k.fish(65, 2.4, -94);
  k.line(76, 9, -80.6, 73, 5.4, -83.4, 3, 0.6);
  k.isle(58, -100, 4.4, 4.3, { grass: true, skirt: 1 });
  k.go(60, 4.3, -98);
  k.go(57.4, 4.3, -101.4);
  k.lamp(59.6, 4.4, -101.8, 2.9);
  const g5 = k.geyser(56, 0, -107.8, 21);
  k.line(56, 7, -107.8, 56, 18, -107.8, 8);
  k.isle(56, -117.6, 6.8, 17.6, { grass: true, skirt: 1 });
  k.isle(55, -120, 3.4, 19.3, { grass: true });
  k.go(56, 18.4, -107.8, up(g5));
  k.go(56, 17.6, -113.4);
  k.go(55.2, 19.3, -119);
  k.nest(55, k.top(55, -120.6), -120.6);
  k.puffin(58, 17.7, -115, -0.6);
  k.puffin(52.6, 17.7, -115.4, 0.5);
  k.puffin(57.6, 19.4, -121, -0.8);
}

/* ------------------------------------------------------------------ 4 */
function lagoon(k) {
  const ice = { mat: 3, rough: 0.14, drop: 1.1 };
  k.tide({ mode: 'bell', low: 0, high: 3.3, up: false });
  k.isle(0, 2, 8.4, 1.8, { mat: 4, rough: 0.1, drop: 0.7 });
  k.spawn(0, 2, 5.6);
  k.go(0, 1.8, 5);
  k.go(0, 1.8, -5);
  for (const [x, z, r, h] of [
    [-5, 1, 0.8, 3],
    [5.4, 4.6, 0.9, 3.6],
    [6.6, -1, 0.7, 2.7],
  ])
    k.isle(x, z, r, h, { ...ice, skirt: 0.6 });
  k.isle(-11.4, -5, 1.6, 0.8, { mat: 4, skirt: 1 });
  k.feather(-11.4, 1.6, -5);
  const floe = (x, z, r, o = {}) =>
    k.raft({
      look: 'floe',
      x,
      z,
      r,
      hx: r,
      hz: r,
      hy: 0.35,
      draft: 0.12,
      mat: 3,
      lean: 0.16,
      sinks: 1.7,
      ...o,
    });
  [
    [0, -12, 2.1],
    [-2.8, -17.8, 1.9],
    [0.6, -23.4, 2.1],
    [4, -28.8, 1.8],
    [1, -34.6, 2],
  ].forEach(([x, z, r], i) => {
    const f = floe(x, z, r);
    k.go(x, 0.5, z, { ride: f });
    k.fish(x, 1.6, z);
  });

  k.isle(0, -46, 7.4, 4.2, ice);
  k.go(0.6, 4.2, -41.4);
  k.lamp(-2.6, 4.3, -42.6, 2.6);
  k.crab(1, 4.2, -47.4, PI / 2, 2.8);
  k.isle(5.8, -51.6, 4, 7.2, ice);
  k.isle(10.4, -57, 3.8, 10.3, ice);
  k.isle(7.4, -64, 4.2, 13.4, ice);
  k.isle(0, -69, 5.2, 16.4, ice);
  k.go(5, 7.2, -50.4);
  k.go(9.6, 10.3, -55.8);
  k.go(8, 13.4, -62.6);
  k.go(1.4, 16.4, -68);
  k.lamp(1, 16.5, -71, -PI / 2);
  k.line(3, 8, -48.8, 5, 8.4, -50.6, 3, 0.6);
  k.line(7.6, 11, -53.4, 9.4, 11.4, -55.4, 3, 0.6);
  k.line(9, 14.2, -59.6, 8, 14.6, -62, 3, 0.6);
  k.skua(8, 13.4, -60, { rad: 6, sight: 11 });

  // The long slide
  const chute = (pts, w) => {
    const P = [];
    const n = pts.length;
    const at = (i, t) => {
      const a = pts[Math.max(0, i - 1)],
        b = pts[i],
        c = pts[i + 1],
        d = pts[Math.min(n - 1, i + 2)];
      return [0, 1, 2].map(
        j =>
          0.5 *
          (2 * b[j] +
            (c[j] - a[j]) * t +
            (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t +
            (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t),
      );
    };
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < 4; j++) P.push(at(i, j / 4));
    P.push(pts[n - 1]);
    for (let i = 0; i < P.length - 1; i++) {
      const [x0, y0, z0] = P[i],
        [x1, y1, z1] = P[i + 1],
        L = Math.hypot(x1 - x0, z1 - z0),
        yaw = Math.atan2(x1 - x0, z1 - z0),
        sz = (y1 - y0) / L;
      const x = (x0 + x1) / 2,
        y = (y0 + y1) / 2,
        z = (z0 + z1) / 2,
        c = Math.cos(yaw),
        s = Math.sin(yaw);
      k.box(x, y - 0.5, z, w, 1, L + 0.7, { yaw, sz, mat: 3, look: 'ice', thin: true });
      for (const e of [-1, 1])
        k.box(x + e * (w / 2 + 0.25) * c, y - 0.1, z - e * (w / 2 + 0.25) * s, 0.6, 1.5, L + 0.8, {
          yaw,
          sz,
          mat: 3,
          look: 'ice',
          thin: true,
        });
      if (i % 2 === 0) {
        const o = Math.sin(i * 0.8) * w * 0.28;
        k.fish(x + o * c, y + 0.65, z - o * s);
      }
      if (i % 4 === 1) k.go(x, y, z, { slide: true });
    }
  };
  chute(
    [
      [-4, 16.3, -69],
      [-12, 14, -70],
      [-21, 11.2, -74.6],
      [-28, 9, -83],
      [-30.4, 7.4, -93],
    ],
    4.6,
  );
  k.go(-30.4, 7.4, -92.6, { slide: true });
  chute(
    [
      [-30.6, 6.4, -101],
      [-29.6, 5.6, -108],
      [-24.6, 4.8, -114.6],
      [-18.4, 4.3, -118],
    ],
    4.6,
  );
  k.line(-30.4, 8.8, -94.4, -30.6, 8.2, -100, 4, 1.4);
  k.isle(-39.6, -98, 1.7, 7.6, ice);
  k.feather(-39.6, 8.5, -98);
  k.line(-32.6, 9.4, -94.4, -37.4, 9, -97, 4, 1);

  k.isle(-12, -121, 6.8, 4, ice);
  k.go(-14.6, 4, -120);
  k.lamp(-13.6, 4.1, -117.4, PI / 2);
  const bell = k.bell(-9.4, 4, -122, 1.2);
  k.go(-9.4, 4, -122, { bell, up: true });
  k.crab(-13, 4, -124, PI / 2, 2.4);
  const f1 = floe(-1.6, -124, 2.1, { sinks: 0 }),
    f2 = floe(4, -128, 1.9, { sinks: 0 });
  k.go(-1.6, 3.7, -124, { ride: f1 });
  k.go(4, 3.7, -128, { ride: f2 });
  k.fish(-1.6, 5, -124);
  k.fish(4, 5, -128);
  k.line(6, 6.2, -131, 7, 7.6, -133, 3, 0.4);
  k.isle(9, -138.6, 6, 7, ice);
  k.go(8, 7, -134.6);
  k.lamp(11, 7.1, -136.4);
  k.crab(9, 7, -139.6, PI / 2, 2.8);
  k.go(9.4, 7, -143);
  const d1 = floe(9, -149, 2.3, {
    sinks: 0,
    path: [
      [9, -147.6],
      [9, -160],
    ],
    speed: 3,
  });
  k.go(9, 3.7, -147.6, { ride: d1, until: () => d1.main.z < -159 });
  const d2 = floe(20, -164, 2.3, {
    sinks: 0,
    path: [
      [11, -165.4],
      [23, -165.4],
    ],
    speed: 3,
    phase: 0.3,
  });
  k.go(14, 3.7, -165.4, { ride: d2, until: () => d2.main.x > 22 });
  k.line(9, 5, -150, 9, 5, -157, 4);
  k.line(13, 5, -165.4, 21, 5, -165.4, 4);
  k.isle(-1.6, -159, 1.7, 5.4, ice);
  k.feather(-1.6, 6.3, -159);
  k.isle(31, -165, 4.4, 6.9, ice);
  k.go(28.6, 6.9, -165.2);
  k.lamp(31.4, 7, -162.4, PI / 2);
  k.isle(37.4, -168.4, 3, 10, ice);
  k.go(36.6, 10, -168);
  k.isle(39, -176, 3.4, 13, ice);
  k.go(38.8, 13, -174.6);
  k.skua(37, 11, -171, { rad: 5, sight: 10 });
  k.arch(38.6, -178, 26.6, -190, 13, 14.6, 1.8, { mat: 3, rise: 1.6 });
  k.go(36, 14, -180.6);
  k.go(29, 15.2, -187.6);
  k.line(36.4, 15.6, -180.2, 28.6, 16.8, -188, 6, 0.9);
  k.isle(23, -193, 5, 14.6, ice);
  k.go(24.6, 14.6, -191.4);
  k.nest(22.4, k.top(22.4, -193.6), -193.6);
  k.puffin(20, 14.7, -191, 1);
  k.puffin(25.6, 14.7, -195, -0.4);
}

/* ------------------------------------------------------------------ 5 */
function lighthouse(k) {
  k.tide({ mode: 'rise', low: 0, high: 40.5, y: 0, rate: 1.05 });
  k.isle(0, 44, 6.4, 3, { grass: true });
  k.spawn(0, 3.2, 47);
  k.go(0, 3, 46);
  k.go(0, 3, 39);
  // Old breakwater
  k.isle(0.6, 33, 1.9, 3.6);
  k.go(0.6, 3.6, 33);
  k.crumble(-0.4, 4, 28.4, 1.1, 1.1);
  k.go(-0.4, 4, 28.4);
  k.crumble(0.8, 4.4, 24.8, 1.1, 1.1);
  k.go(0.8, 4.4, 24.8);
  k.isle(0, 18.4, 3.2, 4.6);
  k.go(0, 4.6, 20.4);
  k.crab(0, 4.6, 18, PI / 2, 1.8);
  k.lamp(1.9, 4.7, 17.4);
  k.go(0, 4.6, 16);
  const b0 = k.buoy(0.4, 11, { fixed: 2.6, rest: -99 });
  k.go(0.4, 3, 11, { buoy: b0 });
  k.line(0.4, 5.4, 11, 0.4, 9, 11, 3);
  k.isle(0, 0, 9.4, 7.4, { skirt: 2.6 });
  k.go(0.8, 7.4, 7);
  k.isle(11.4, 17, 1.6, 5.4);
  k.feather(11.4, 6.3, 17);
  k.line(3.6, 6.6, 17.6, 9, 7, 17.2, 3, 1);
  k.s.addStatic({ x: 0, z: 0, y: 26, hy: 20, r: 4.3, look: 'none' });
  k.deco('tower', { x: 0, z: 0, y: 7, h: 39 });
  const P = 7.7,
    at = (deg, r = P) => {
      const a = (deg * PI) / 180;
      return [Math.sin(a) * r, Math.cos(a) * r];
    };
  const go = (deg, y, o = {}, r = P) => {
    const [x, z] = at(deg, r);
    k.go(x, y, z, { cam: { turn: 0.5, dist: 1.2, pitch: -0.02 }, ...o });
  };
  const rock = (deg, y, r = 1.7) => {
    const [x, z] = at(deg);
    k.isle(x, z, r, y, { skirt: 1, drop: 1.2 });
    go(deg, y);
    k.fish(x, y + 1, z);
  };
  rock(42, 9.8);
  rock(76, 12.2);
  rock(110, 14.8);
  {
    const [x, z] = at(148, 8);
    k.isle(x, z, 2.5, 17, { skirt: 1.2 });
    go(148, 17);
    const [lx, lz] = at(152, 9.4);
    k.lamp(lx, 17.05, lz, (148 * PI) / 180 + PI / 2 + 0.4);
    k.crab(...[at(158)[0], 17, at(158)[1]], 0.6, 1.1);
  }
  // Scaffolding
  const plank = (deg, y, w = 1.5, o = {}) => {
    const [x, z] = at(deg),
      yaw = (deg * PI) / 180;
    k.plat(x, y, z, 2.9, w * 2, { yaw: yaw + PI / 2, look: 'planks', brace: true, ...o });
    go(deg, y);
  };
  const loose = (deg, y) => {
    const [x, z] = at(deg);
    k.crumble(x, y, z, 1.1, 1.25, { yaw: (deg * PI) / 180 + PI / 2, hold: 0.7 });
    go(deg, y);
    k.fish(x, y + 1, z);
  };
  plank(184, 19.2);
  loose(212, 21.4);
  loose(238, 23.4);
  plank(266, 25.4);
  {
    const [x, z] = at(196, 13.4);
    k.mover({
      mode: 'swing',
      x,
      y: 20.4,
      z,
      len: 8,
      amp: 0.3,
      dir: (196 * PI) / 180,
      period: 4,
      hx: 1.3,
      hz: 1.3,
    });
    k.deco('davit', { x, z, y: 28.6 });
    k.feather(x + Math.sin(3.42) * 4.8, 23.4, z + Math.cos(3.42) * 4.8);
  }
  plank(300, 27, 2.2);
  {
    const [x, z] = at(306, 8.2);
    k.lamp(x, 27, z, (306 * PI) / 180 + PI / 2 + 0.4, { reach: 2.6 });
  }
  {
    const [x, z] = at(332);
    const l = k.mover({
      a: [x, 27.4, z],
      b: [x, 33.6, z],
      hx: 1.4,
      hz: 1.4,
      period: 7.5,
      phase: 0.05,
      crane: 42,
      yaw: (332 * PI) / 180,
    });
    k.deco('davit', { x, z, y: 42.2 });
    go(332, 33.2, { ride: l, until: 32.6 });
    for (let i = 0; i < 4; i++) k.fish(x, 29.4 + i * 1.4, z);
  }
  k.skua(0, 33, 6, { rad: 12, high: 6, sight: 16 });
  {
    const [x, z] = at(345, 13.6);
    k.mover({
      mode: 'swing',
      x,
      y: 30.6,
      z,
      len: 9,
      amp: 0.3,
      dir: (345 * PI) / 180,
      period: 4.4,
      hx: 1.3,
      hz: 1.3,
    });
    k.feather(x + Math.sin((345 * PI) / 180) * 5, 34, z + Math.cos((345 * PI) / 180) * 5);
    k.deco('davit', { x, z, y: 39.8 });
  }
  plank(5, 34.6);
  loose(33, 36.6);
  plank(62, 38.6);
  {
    const [x, z] = at(66, 8.2);
    k.lamp(x, 38.6, z, (66 * PI) / 180 + PI / 2 + 0.4, { reach: 2.6 });
  }
  loose(92, 40.6);
  loose(120, 42.4);
  plank(148, 44.2);
  k.s.addStatic({ x: 0, z: 0, y: 46.2, hy: 0.3, r: 6.2, look: 'none', oneway: true, thin: true });
  k.s.addStatic({ x: 0, z: 0, y: 49, hy: 2.5, r: 2.1, look: 'none', thin: true });
  go(166, 46.5, {}, 5);
  go(182, 46.5, { cam: { turn: 0.75, dist: 1.15, pitch: 0 } }, 4.6);
  const [nx, nz] = at(196, 4.4);
  go(196, 46.5, { cam: { turn: 0.75, dist: 1.15, pitch: 0 } }, 4.4);
  k.nest(nx, 46.5, nz);
}

export const LEVELS = [
  { id: 'causeway', name: 'Causeway', env: 'morning', build: causeway },
  { id: 'harbour', name: 'Harbour', env: 'evening', build: harbour },
  { id: 'blowholes', name: 'Blowholes', env: 'mist', build: blowholes },
  { id: 'lagoon', name: 'Ice lagoon', env: 'aurora', build: lagoon },
  { id: 'lighthouse', name: 'Lighthouse', env: 'storm', build: lighthouse },
];

// The last flight: no goal to reach, only sea, stacks and company.
export function buildFlight() {
  const w = new World(),
    k = new Kit(w),
    p = w.player;
  w.level = { id: 'flight', name: 'Out to sea', env: 'dawn' };
  w.index = 5;
  w.flight = true;
  w.length = 760;
  k.tide({ mode: 'bell', low: 0, high: 0 });
  for (let i = 0; i < 26; i++) {
    const s = i % 2 ? 1 : -1,
      x = s * (13 + hash2(i, 4) * 46),
      z = -60 - i * 27,
      h = 7 + hash2(i, 9) * 26;
    k.stack(x, z, 2.2 + hash2(i, 2) * 3.4, h, { grass: h > 12 });
  }
  k.arch(-15, -330, 15, -336, 17, 17, 3.2, { rise: 7, thick: 2.4, grass: true });
  k.stack(-17, -330, 4.5, 18, { grass: true });
  k.stack(17, -336, 4.5, 18, { grass: true });
  for (let i = 0; i < 15; i++) {
    const z = -50 - i * 44,
      x = Math.sin(i * 1.1) * 11,
      y = 9 + Math.sin(i * 0.8) * 5;
    k.ring(x, y, z, 1.4, 5);
  }
  k.go(0, 12, 0);
  k.go(0, 12, -760);
  w.total = w.fish.length;
  w.puffins = [];
  for (let i = 0; i < 9; i++)
    w.puffins.push({
      x: 0,
      y: 0,
      z: 0,
      yaw: PI,
      ox: (i % 2 ? 1 : -1) * (1.7 + (i >> 1) * 1.35),
      oy: Math.sin(i * 2.4) * 0.9,
      oz: -1.6 - (i >> 1) * 2.3,
    });
  w.start();
  p.reset(0, 13, 8, PI);
  let pitch = 0,
    bank = 0;
  w.step = function (dt, inp) {
    this.t += dt;
    this.time += dt;
    p.flapT += dt;
    const v = 16.5;
    bank += (inp.x - bank) * Math.min(1, 4 * dt);
    pitch += ((inp.held ? 0.5 : 0) + inp.z * 0.55 - pitch) * Math.min(1, 3 * dt);
    p.yaw = PI - bank * 0.5;
    p.vx = Math.sin(p.yaw) * v;
    p.vz = -v;
    p.vy = pitch * 13 + Math.sin(this.t * 1.3) * 0.5;
    if (inp.jump) p.flapT = 0;
    if (p.y < 3.2) p.vy = Math.max(p.vy, (3.2 - p.y) * 6);
    if (p.y > 26) p.vy = Math.min(p.vy, (26 - p.y) * 3);
    if (Math.abs(p.x) > 34) p.vx -= Math.sign(p.x) * (Math.abs(p.x) - 34) * 2;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    this.space.push(p, 0.8, p.y - 0.4, p.y + 1);
    p.grounded = false;
    p.gliding = true;
    p.speed = v;
    p.out = 0;
    this.puffins.forEach((o, i) => {
      const f = Math.min(1, dt * (2.2 - i * 0.1));
      o.x += (p.x + o.ox - o.x) * f;
      o.y += (p.y + o.oy + Math.sin(this.t * 1.4 + i) * 0.5 - o.y) * f;
      o.z = p.z + o.oz + Math.sin(this.t * 0.7 + i * 2) * 0.8;
      o.b = (p.x + o.ox - o.x) * 0.12;
    });
    if (p.z < -this.length && !this.done) {
      this.done = true;
      this.emit('home');
    }
    this.stepFish(dt);
  };
  for (const o of w.puffins) {
    o.x = o.ox;
    o.y = 13 + o.oy;
    o.z = 8 + o.oz;
  }
  let d = 0;
  w.route.forEach((q, j) => {
    if (j) d += 760;
    q.d = d;
  });
  return w;
}

export function buildLevel(i) {
  const L = LEVELS[i],
    w = new World(),
    k = new Kit(w);
  L.build(k);
  w.level = L;
  w.puffins = k.puffins;
  w.index = i;
  // seat things that stand on rock exactly on it
  const seat = e => {
    const f = w.space.floor(e.x, e.z, e.y + 1.2, 0.05);
    if (f > e.y - 1.2) e.y = f;
  };
  for (const e of w.ents) if (['lamp', 'bell', 'crab', 'urchin'].includes(e.type)) seat(e);
  for (const e of w.ents)
    if (e.type === 'crate') {
      seat2(e, w);
    }
  for (const p of w.puffins) seat(p);
  w.total = w.fish.length;
  // distances along the route, for the camera
  let d = 0;
  w.route.forEach((p, j) => {
    if (j) {
      const o = w.route[j - 1];
      d += Math.hypot(p.x - o.x, p.z - o.z);
    }
    p.d = d;
  });
  w.start();
  return w;
}
function seat2(e, w) {
  e.s.off = true;
  const f = w.space.floor(e.x, e.z, e.y + 1.2, 0.3);
  e.s.off = false;
  if (f > e.y - 1.2) {
    e.y = f - 0.04;
    e.s.y = e.y + e.size;
  }
}
