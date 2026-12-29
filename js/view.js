// Turns a World into something to look at, and keeps it moving.
import * as THREE from 'three';
import { U, V3, surface, bladeMaterial, sprayMaterial } from './gfx.js';
import * as M from './models.js';
import { cellX, cellZ } from './physics.js';
import { clamp, damp, lerp, smooth, noise2, hash2, wrap, rng, TAU } from './util.js';

const m4 = new THREE.Matrix4(),
  q4 = new THREE.Quaternion(),
  e3 = new THREE.Euler(),
  v3 = new V3(),
  s3 = new V3(),
  c3 = new THREE.Color();
const materials = {},
  geometries = {};
const material = name =>
  (materials[name] ??= { solid: () => surface(), column: () => surface({ hex: true }), blade: bladeMaterial }[
    name
  ]());
const geo = (key, make) => (geometries[key] ??= make());

function mesh(g, shadow = true) {
  const m = new THREE.Mesh(g, material('solid'));
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}
function put(inst, i, x, y, z, yaw = 0, sx = 1, sy = sx, sz = sx, pitch = 0, roll = 0) {
  q4.setFromEuler(e3.set(pitch, yaw, roll, 'YXZ'));
  inst.setMatrixAt(i, m4.compose(v3.set(x, y, z), q4, s3.set(sx, sy, sz)));
}

/* ---------- the puffin ---------- */
export class Puffin {
  constructor(isPlayer) {
    const G = M.puffinGeometry(),
      group = (...kids) => {
        const g = new THREE.Group();
        if (kids.length) g.add(...kids);
        return g;
      };
    const at = (m, x, y, z) => {
      m.position.set(x, y, z);
      return m;
    };
    this.body = mesh(G.body);
    this.billT = at(mesh(G.billT), 0, 0.085, 0.235);
    this.billB = at(mesh(G.billB), 0, 0.085, 0.235);
    this.head = at(group(mesh(G.head), this.billT, this.billB), 0, 0.74, 0.03);
    this.wings = [-1, 1].map(s => at(mesh(G.wing), s * 0.262, 0.62, 0.02));
    this.feet = [mesh(G.foot), mesh(G.foot)];
    // root places it, stretch squashes it, lean tips it about its middle
    this.lean = at(
      group(at(group(this.body, this.head, ...this.wings, ...this.feet), 0, -0.38, 0)),
      0,
      0.38,
      0,
    );
    this.stretch = group(this.lean);
    this.root = group(this.stretch);
    this.catch = isPlayer
      ? Array.from({ length: 6 }, (_, i) => {
          const f = at(mesh(G.fish, false), 0, 0.083 - (i % 2) * 0.006, 0.255 + i * 0.03);
          f.scale.setScalar(0.66);
          f.rotation.set(0.35 - i * 0.05, (Math.PI / 2) * (i % 2 ? 1 : -1), 0);
          f.visible = false;
          this.head.add(f);
          return f;
        })
      : [];
    Object.assign(this, {
      step: 0,
      sy: 1,
      sv: 0,
      pitch: 0,
      roll: 0,
      wing: 0.1,
      t: Math.random() * 20,
      call: 0,
      look: 0,
      lookAt: 0,
      held: 0,
      cheer: 0,
      lag: 0,
    });
  }
  squash(v) {
    this.sv += v;
  }

  pose(
    dt,
    {
      x,
      y,
      z,
      yaw,
      speed = 0,
      vy = 0,
      grounded = true,
      sliding = false,
      diving = false,
      gliding = false,
      flapT = 9,
      stun = 0,
      idle = 0,
      turn = 0,
      out = 0,
      slope = 0,
    },
  ) {
    const t = (this.t += dt);
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;

    this.sv += (-240 * (this.sy - 1) - 17 * this.sv) * dt;
    this.sy = clamp(this.sy + this.sv * dt, 0.6, 1.4);
    const wide = 1 / Math.sqrt(this.sy);
    this.stretch.scale.set(wide, this.sy, wide);

    const run = grounded && !sliding ? clamp(speed / 7.4, 0, 1.2) : 0,
      belly = sliding || diving;
    if (run > 0.03) this.step += dt * (5 + speed * 2.05);
    const s = Math.sin(this.step),
      c = Math.cos(this.step);

    let pitch = 0.2 * run;
    if (belly) pitch = 1.38 + (diving ? clamp(-vy * 0.03, -0.35, 0.4) : slope);
    else if (gliding) pitch = 0.75;
    else if (!grounded) pitch = clamp(-vy * 0.012, -0.12, 0.3) + (speed > 5 ? 0.12 : 0);
    this.pitch = damp(this.pitch, pitch, belly ? 20 : 12, dt);
    this.roll = damp(this.roll, clamp(-turn * 0.09, -0.35, 0.35), 8, dt);
    this.lean.rotation.set(this.pitch, 0, this.roll + s * 0.16 * run);
    this.lean.position.y =
      lerp(0.38, 0.27, clamp(this.pitch / 1.4, 0, 1) * (sliding ? 1 : 0.2)) + Math.abs(c) * 0.075 * run;
    this.body.scale.setScalar(1 + Math.sin(t * 2.1) * 0.007);

    this.feet.forEach((f, i) => {
      const side = i ? 1 : -1,
        a = this.step + i * Math.PI,
        up = Math.max(0, Math.sin(a));
      if (belly) {
        f.position.set(side * 0.11, 0.16, -0.12);
        f.rotation.set(damp(f.rotation.x, 2.7, 14, dt), side * -0.12, 0);
      } else if (!grounded) {
        f.position.set(side * 0.12, 0.13, 0);
        f.rotation.set(
          damp(f.rotation.x, gliding ? 0.9 : 0.55 + clamp(vy * 0.03, -0.4, 0.4), 12, dt),
          side * 0.1,
          0,
        );
      } else {
        f.position.set(side * 0.115, 0.135 + up * 0.13 * run, 0.03 + Math.cos(a) * 0.19 * run);
        f.rotation.set(up * 0.7 * run, side * 0.16, 0);
      }
    });

    let wing = 0.1 + 0.42 * run + Math.sin(this.step * 2) * 0.1 * run,
      sweep = 0,
      k = 16;
    if (diving) {
      wing = 0.35;
      sweep = 0.5;
    } else if (sliding) {
      wing = 1.25 + Math.sin(t * 9) * 0.1;
      sweep = 0.25;
    } else if (gliding) {
      wing = 1.55 + Math.sin(t * 42) * 0.5;
      k = 60;
    } else if (!grounded) wing = vy > 0 ? 0.95 : 1.25 + Math.sin(t * 24) * 0.2;
    if (flapT < 0.36) {
      wing = 1.35 + Math.cos((flapT / 0.18) * Math.PI) * 1.05;
      k = 70;
    }
    if (out > 0) {
      wing = 1.6 + Math.sin(t * 30) * 0.7;
      k = 60;
    }
    if (this.cheer > 0) {
      this.cheer -= dt;
      wing = 1.6 + Math.sin(t * 26) * 0.8;
      k = 50;
    }
    if (idle > 5 && idle % 7 < 0.7) {
      wing = 0.9 + Math.sin(t * 34) * 0.35;
      k = 40;
    }
    this.wing = damp(this.wing, wing, k, dt);
    this.wings.forEach((g, i) => g.rotation.set(sweep, 0, i ? this.wing : -this.wing));

    // The head stays level, looks about, and dips now and then
    const wander = idle > 1.4 ? Math.sin(t * 0.7) * Math.sin(t * 1.9 + 1) * 0.9 : 0,
      dip = idle > 9 && idle % 11 < 1.2 ? 0.5 : 0;
    this.look = damp(this.look, clamp(this.lookAt || wander, -1.2, 1.2), 7, dt);
    this.head.rotation.set(
      -this.pitch * (belly ? 0.82 : 0.75) + dip + 0.05 * Math.abs(s) * run,
      this.look,
      -this.roll * 0.6 - s * 0.13 * run,
    );
    this.head.position.z = 0.03 + c * c * 0.035 * run;

    this.call = Math.max(0, this.call - dt);
    const open =
      this.call > 0
        ? 0.32 * Math.abs(Math.sin(this.call * 16))
        : stun > 0 || out > 0
          ? 0.4
          : this.held > 0
            ? 0.05
            : 0;
    this.billT.rotation.x = -open * 0.6;
    this.billB.rotation.x = open;
  }
  carry(n) {
    this.held = n;
    this.catch.forEach((f, i) => {
      f.visible = i < n;
    });
  }
}

/* ---------- a level ---------- */
export class View {
  constructor(gfx, world, detail) {
    this.g = gfx;
    this.w = world;
    this.detail = detail;
    this.t = 0;
    this.root = new THREE.Group();
    gfx.scene.add(this.root);
    this.fx = new THREE.Group();
    gfx.fx.add(this.fx);
    this.own = [];
    this.moving = [];
    U.uHigh.value = world.tide.mode === 'rise' ? -4 : world.tide.high;
    gfx.env(world.level.env);

    this.ground();
    this.built();
    this.grass();
    this.seabed();
    this.horizon();
    this.shoreline();
    this.things();
    this.fishes();
    this.drops();

    this.bird = new Puffin(true);
    this.root.add(this.bird.root);
    this.others = world.puffins.map(at => {
      const b = new Puffin(false);
      Object.assign(b, { at, facing: at.yaw, hopV: 0, hop: 0 });
      b.root.scale.setScalar(0.94 + hash2(at.x * 5, at.z * 5) * 0.14);
      this.root.add(b.root);
      return b;
    });
    this.lastYaw = world.player.yaw;
  }
  dispose() {
    this.g.scene.remove(this.root);
    this.g.fx.remove(this.fx);
    for (const o of this.own) o.dispose();
  }
  keep(o) {
    this.own.push(o);
    return o;
  }

  // columns: [x, top, z, scale, height, surface, turf, random, colour]
  columns(list, shape) {
    const g = this.keep(shape.clone()),
      im = this.keep(new THREE.InstancedMesh(g, material('column'), list.length)),
      info = new Float32Array(list.length * 4);
    list.forEach(([x, y, z, scale, height, mat, turf, rnd, colour], i) => {
      put(im, i, x, y, z, 0, scale, height, scale);
      info.set([mat, turf ? 1 : 0, rnd, 0], i * 4);
      im.setColorAt(i, c3.setRGB(...colour));
    });
    g.setAttribute('iInfo', new THREE.InstancedBufferAttribute(info, 4));
    this.root.add(im);
    return im;
  }
  ground() {
    const shapes = {
        rock: geo('rock', () => M.columnGeometry(30, false)),
        over: geo('over', () => M.columnGeometry(1, true)),
      },
      chunks = new Map();
    // Basalt runs from blue-black to brown-black, column by column
    const colour = c => {
      const v = 0.075 + hash2(c.q * 7 + 3, c.r * 11) * 0.05;
      return c.mat === 1
        ? [v * lerp(0.98, 1.16, c.rnd), v, v * lerp(1.12, 0.9, c.rnd)]
        : c.mat === 4
          ? [0.05, 0.05, 0.055]
          : [0.5, 0.5, 0.5];
    };
    const add = (c, kind) => {
      const x = cellX(c.q, c.r),
        z = cellZ(c.r);
      if (kind === 'rock' && c.top < -6) return;
      const key = `${kind} ${Math.floor(x / 24)} ${Math.floor(z / 24)}`;
      if (!chunks.has(key)) chunks.set(key, { kind, list: [] });
      chunks
        .get(key)
        .list.push([x, c.top, z, 1, kind === 'over' ? c.top - c.bot : 1, c.mat, c.grass, c.rnd, colour(c)]);
    };
    for (const c of this.w.space.cells.values()) add(c, 'rock');
    for (const c of this.w.space.over.values()) add(c, 'over');
    for (const { kind, list } of chunks.values()) {
      const im = this.columns(list, shapes[kind]),
        n = list.length;
      const cx = list.reduce((a, l) => a + l[0], 0) / n,
        cz = list.reduce((a, l) => a + l[2], 0) / n,
        top = Math.max(...list.map(l => l[1]));
      const R = Math.max(...list.map(l => Math.hypot(l[0] - cx, l[2] - cz))) + 1,
        h = (top + 8) / 2;
      im.boundingSphere = new THREE.Sphere(new V3(cx, top - h, cz), Math.hypot(R, h));
      im.castShadow = im.receiveShadow = true;
    }
  }
  built() {
    const parts = new Map();
    const near = o => {
      const key = `${Math.floor(o.x / 40)} ${Math.floor(o.z / 40)}`;
      if (!parts.has(key)) parts.set(key, new M.Buf(parts.size + 60));
      return parts.get(key);
    };
    for (const o of this.w.space.statics) if (o.look) M.drawStatic(near(o), o);
    for (const d of this.w.deco) M.drawDeco(near(d), d);
    for (const b of parts.values()) if (b.count) this.root.add(mesh(this.keep(b.build())));
  }
  // Grass thick and thin in drifts, sea thrift here and there, and turf on the roofs
  grass() {
    const n = [2, 4, 6][Math.min(2, this.detail)],
      r = rng(77),
      chunks = new Map(),
      { cells, over, statics } = this.w.space;
    for (const c of [...cells.values(), ...over.values()]) {
      if (!c.grass) continue;
      const x = cellX(c.q, c.r),
        z = cellZ(c.r),
        key = `${Math.floor(x / 20)} ${Math.floor(z / 20)}`,
        lush = noise2(x * 0.22 + 40, z * 0.22);
      if (!chunks.has(key)) chunks.set(key, { tufts: [], flowers: [] });
      const { tufts, flowers } = chunks.get(key);
      for (let i = 0; i < n * (0.35 + lush * 1.1); i++) {
        const a = r() * TAU,
          d = Math.sqrt(r()) * 0.6;
        tufts.push([
          x + Math.cos(a) * d,
          c.top,
          z + Math.sin(a) * d,
          r() * TAU,
          0.65 + lush * 0.75 + r() * 0.35,
        ]);
      }
      if (noise2(x * 0.35 + 9, z * 0.35 + 70) > 0.6 && r() < 0.55)
        flowers.push([
          x + (r() - 0.5) * 0.8,
          c.top - 0.02,
          z + (r() - 0.5) * 0.8,
          r() * TAU,
          0.85 + r() * 0.5,
        ]);
    }
    for (const o of statics) {
      if (o.look !== 'turf') continue;
      const tufts = [],
        flowers = [];
      for (let i = 0; i < o.hx * o.hz * n * 3; i++) {
        const u = (r() * 2 - 1) * (o.hx - 0.1),
          v = (r() * 2 - 1) * (o.hz - 0.1),
          x = o.x + u * o.c + v * o.s,
          z = o.z - u * o.s + v * o.c,
          y = o.y + o.hy + u * o.sx - 0.02;
        if (r() < 0.03) flowers.push([x, y - 0.05, z, r() * TAU, 0.8]);
        else tufts.push([x, y, z, r() * TAU, 0.45 + noise2(x * 0.5, z * 0.5) * 0.65]);
      }
      chunks.set(`roof ${o.x} ${o.z}`, { tufts, flowers });
    }
    for (const { tufts, flowers } of chunks.values())
      for (const [list, shape] of [
        [tufts, geo('tuft', M.tuftGeometry)],
        [flowers, geo('thrift', M.thriftGeometry)],
      ]) {
        if (!list.length) continue;
        const im = this.keep(new THREE.InstancedMesh(shape, material('blade'), list.length));
        list.forEach((l, i) => put(im, i, ...l));
        im.receiveShadow = true;
        this.root.add(im);
      }
  }
  bounds() {
    let x0 = 1e9,
      x1 = -1e9,
      z0 = 1e9,
      z1 = -1e9;
    for (const c of this.w.space.cells.values()) {
      const x = cellX(c.q, c.r),
        z = cellZ(c.r);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    return { x0, x1, z0, z1 };
  }
  seabed() {
    const { x0, x1, z0, z1 } = this.bounds(),
      pad = 60,
      n = 90,
      dx = (x1 - x0 + pad * 2) / n,
      dz = (z1 - z0 + pad * 2) / n;
    const rocks = [...this.w.space.cells.values()]
      .filter((c, i) => i % 3 === 0 && c.top > -2)
      .map(c => [cellX(c.q, c.r), cellZ(c.r)]);
    const p = [],
      colour = [],
      mat = [],
      index = [],
      sand = c3.set(this.g.e.sand);
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const x = x0 - pad + i * dx,
          z = z0 - pad + j * dz,
          tone = 0.55 + 0.7 * noise2(x * 0.16 + 5, z * 0.16);
        let m = 1e9;
        for (const [u, v] of rocks) m = Math.min(m, (u - x) ** 2 + (v - z) ** 2);
        m = Math.sqrt(m);
        p.push(
          x,
          -9.5 + 7.6 * Math.exp(-m / 7) + (noise2(x * 0.07, z * 0.07) - 0.5) * 2.6 - smooth(20, 60, m) * 8,
          z,
        );
        colour.push(sand.r * tone, sand.g * tone, sand.b * tone);
        mat.push(4);
        if (i < n && j < n) {
          const k = j * (n + 1) + i;
          index.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2);
        }
      }
    const g = this.keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(mat, 1));
    g.setAttribute('aGr', new THREE.Float32BufferAttribute(mat.length * 2, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    this.root.add(mesh(g, false));
  }
  // Sea stacks near and far, and the lighthouse, closer in every place
  horizon() {
    const w = this.w,
      { x0, x1, z0, z1 } = this.bounds(),
      cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2,
      span = Math.hypot(x1 - x0, z1 - z0) / 2,
      r = rng(200 + w.index * 13);
    const R = w.route,
      end = R[R.length - 1],
      ahead = Math.atan2(end.x - R[0].x, end.z - R[0].z),
      icy = w.level.env === 'aurora',
      bare = w.level.env === 'storm',
      list = [];
    const clump = (x, z, n, s, h) => {
      for (let i = 0; i < n; i++) {
        const e = Math.sqrt(r()) * s * Math.sqrt(n) * 0.62,
          t = r() * TAU,
          f = Math.max(0, 1 - e / (s * Math.sqrt(n) * 0.75)),
          y = Math.max(-1, h * (0.1 + 0.9 * Math.pow(f, 1.15)) * (0.86 + r() * 0.24)),
          size = s * (0.8 + r() * 0.5),
          rnd = r(),
          v = 0.08 + rnd * 0.05;
        list.push([
          x + Math.cos(t) * e * 1.5,
          y,
          z + Math.sin(t) * e,
          size,
          1,
          icy ? 3 : 1,
          !icy && !bare && y > 8,
          rnd,
          icy ? [0.5, 0.5, 0.5] : [v, v, v * 1.06],
        ]);
      }
    };
    for (let i = 0; i < 20; i++) {
      const t = (i / 20) * TAU + r() * 0.25,
        D = span + 60 + r() * 260,
        k = 0.5 + D / 260;
      clump(cx + Math.sin(t) * D, cz + Math.cos(t) * D, (18 + r() * 34) | 0, 3.1 * k, (9 + r() * 24) * k);
    }
    for (let i = 0; i < 9; i++) {
      const e = [w.spawn, ...R][Math.floor(r() * (R.length + 1))],
        s = r() < 0.5 ? -1 : 1,
        x = e.x + Math.cos(ahead) * s * (17 + r() * 26),
        z = e.z - Math.sin(ahead) * s * (17 + r() * 26);
      if (R.every(q => Math.hypot(q.x - x, q.z - z) >= 14))
        clump(x, z, (7 + r() * 13) | 0, 1.15 + r() * 0.7, 3 + r() * 9);
    }
    if (w.index < 4) {
      const D = span + [250, 215, 170, 130][w.index],
        t = ahead + 0.13,
        x = cx + Math.sin(t) * D,
        z = cz + Math.cos(t) * D,
        tower = mesh(geo('far tower', M.farTowerGeometry), false);
      tower.position.set(x, 13, z);
      clump(x, z, 26, 8, 15);
      this.root.add(tower);
    }
    this.columns(
      list,
      geo('rock', () => M.columnGeometry(30, false)),
    ).frustumCulled = false;
  }

  // Distance from rock at four water levels, so the line of foam follows the tide
  shoreline() {
    const { x0, x1, z0, z1 } = this.bounds(),
      pad = 5,
      X = x1 - x0 + pad * 2,
      Z = z1 - z0 + pad * 2,
      k = Math.max(0.3, Math.max(X, Z) / 640);
    const s = (this.shore = { x: x0 - pad, z: z0 - pad, k, nx: Math.ceil(X / k), nz: Math.ceil(Z / k) }),
      T = this.w.tide,
      u = this.g.sea;
    s.data = new Uint8Array(s.nx * s.nz * 4);
    s.tex = this.keep(new THREE.DataTexture(s.data, s.nx, s.nz, THREE.RGBAFormat));
    s.tex.minFilter = s.tex.magFilter = THREE.LinearFilter;
    s.rocks = [...this.w.space.cells.values()].map(c => [cellX(c.q, c.r), cellZ(c.r), c.top, 0.6]);
    for (const o of this.w.space.statics)
      if (o.r > 0.3 && !o.oneway) s.rocks.push([o.x, o.z, o.y + o.hy, o.r]);
    this.drawShore(T.low, T.mode === 'rise' ? 1.2 : Math.max(0.1, (T.high - T.low) / 3));
    u.uShore.value = s.tex;
    u.uShB.value.set(s.x, s.z, 1 / (s.nx * k), 1 / (s.nz * k));
  }
  drawShore(base, step) {
    const s = this.shore,
      reach = 3;
    s.base = base;
    s.step = step;
    s.data.fill(255);
    for (const [x, z, top, r] of s.rocks) {
      let levels = 0;
      while (levels < 4 && top > base + step * levels) levels++;
      if (!levels) continue;
      const i0 = Math.max(0, ((x - r - reach - s.x) / s.k) | 0),
        i1 = Math.min(s.nx - 1, ((x + r + reach - s.x) / s.k) | 0);
      const j0 = Math.max(0, ((z - r - reach - s.z) / s.k) | 0),
        j1 = Math.min(s.nz - 1, ((z + r + reach - s.z) / s.k) | 0);
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const v =
              clamp((Math.hypot(s.x + (i + 0.5) * s.k - x, s.z + (j + 0.5) * s.k - z) - r) / reach, 0, 1) *
              255,
            o = (j * s.nx + i) * 4;
          for (let c = 0; c < levels; c++) if (v < s.data[o + c]) s.data[o + c] = v;
        }
    }
    s.tex.needsUpdate = true;
  }

  /* ---------- moving things ---------- */
  add(o) {
    this.root.add(o);
    return o;
  }
  things() {
    for (const e of this.w.ents) this[e.type]?.(e);
  }

  raft(e) {
    const m = e.main,
      o = this.add(
        mesh(
          e.look === 'boat'
            ? geo(`boat ${e.paint ?? 0}`, () => M.boatGeometry(e.paint ?? 0))
            : e.look === 'floe'
              ? this.keep(M.floeGeometry(m.r, 90 + ((m.x * 7) | 0)))
              : geo(`raft ${m.hx} ${m.hz}`, () => M.raftGeometry(m.hx, m.hz)),
        ),
      );
    this.moving.push(() => {
      o.position.set(m.x, m.y, m.z);
      o.rotation.set(-m.sz, m.yaw, m.sx, 'YXZ');
    });
  }
  mover(e) {
    const m = e.main,
      arm = e.look === 'arm',
      up = new V3(0, 1, 0),
      d = new V3();
    const o = this.add(
      mesh(
        arm
          ? geo('arm', () => M.armGeometry(m.hz))
          : geo(`load ${m.hx}`, () => M.loadGeometry(m.hx, m.hz, 2.4)),
      ),
    );
    const rope = arm ? null : this.add(mesh(geo('rope', M.ropeGeometry)));
    this.moving.push(() => {
      o.position.set(m.x, m.y, m.z);
      o.rotation.y = m.yaw;
      if (!rope) return;
      const swing = e.mode === 'swing';
      d.set(swing ? e.x : m.x, swing ? e.y + e.len : (e.crane ?? 22), swing ? e.z : m.z);
      rope.position.set(m.x, m.y + 2.6, m.z);
      const L = d.sub(rope.position).length();
      rope.quaternion.setFromUnitVectors(up, d.divideScalar(L));
      rope.scale.set(1, L, 1);
    });
  }
  crumble(e) {
    const m = e.main,
      o = this.add(
        mesh(
          e.look === 'column'
            ? geo('loose', () => M.looseColumnGeometry(m.r, m.hy))
            : geo(`plank ${m.hx} ${m.hz}`, () => M.plankGeometry(m.hx, m.hz)),
        ),
      );
    this.moving.push((dt, t) => {
      const shake = e.state === 1 ? 0.035 : 0,
        falling = e.state === 2,
        back = e.state === 3;
      o.visible = !back || e.t > 0.1;
      o.position.set(
        m.x + Math.sin(t * 71) * shake,
        e.y0 + (back ? 0 : e.fall) - (shake ? 0.05 : 0),
        m.z + Math.cos(t * 83) * shake,
      );
      o.rotation.set(falling ? e.t * 1.1 : Math.sin(t * 60) * shake, m.yaw, falling ? e.t * 0.6 : 0);
      o.scale.setScalar(back ? Math.max(0.01, smooth(0, 0.4, e.t)) : 1);
    });
  }
  bell(e) {
    const g = geo('bell', M.bellGeometry),
      o = this.add(mesh(g.frame)),
      b = mesh(g.bell);
    o.position.set(e.x, e.y, e.z);
    o.rotation.y = e.yaw;
    b.position.y = 2.26;
    o.add(b);
    this.moving.push(() => {
      b.rotation.x = e.sw * 1.1;
    });
  }
  buoy(e) {
    const o = this.add(mesh(geo('buoy', M.buoyGeometry)));
    this.moving.push((dt, t) => {
      const s = 1 - clamp(e.sq, -0.5, 0.5) * 0.9,
        wide = 1 / Math.sqrt(s);
      o.position.set(e.x, e.py, e.z);
      o.scale.set(wide, s, wide);
      o.rotation.set(Math.sin(t * 1.1 + e.x) * 0.12, 0.4, Math.cos(t * 0.9 + e.z) * 0.12);
    });
  }
  geyser(e) {
    const { e: env } = this.g,
      w = this.w,
      o = new THREE.Group();
    const mats = [
      [0.62, 1.04],
      [1.05, 1],
    ].map(([r, tall], i) => {
      const m = this.keep(sprayMaterial(this.g)),
        g = this.keep(
          new THREE.CylinderGeometry(r * 1.05, r * 0.8, e.h * tall, 24, 26, true).translate(
            0,
            (e.h * tall) / 2,
            0,
          ),
        ),
        shell = new THREE.Mesh(g, m);
      m.uniforms.uSeed.value = i * 0.37 + e.x * 0.01;
      m.uniforms.uAmb.value
        .set(env.sky)
        .multiplyScalar(env.hemi * 0.4)
        .add(c3.set(env.sunCol).multiplyScalar(env.sunI * 0.12));
      shell.renderOrder = i;
      shell.frustumCulled = false;
      o.add(shell);
      return m;
    });
    this.fx.add(o);
    this.moving.push((dt, t) => {
      o.visible = e.level > 0.03;
      o.position.set(e.x, Math.max(e.y, w.tide.y) - 0.3, e.z);
      for (const m of mats) m.uniforms.uLevel.value = e.level * (1 + Math.sin(t * 7 + e.x) * 0.02);
      const a = Math.random() * TAU,
        ca = Math.cos(a),
        sa = Math.sin(a);
      if (e.level > 0.3 && Math.random() < dt * 34) {
        const r = Math.random() * 1.1;
        this.drop(
          e.x + ca * r,
          e.y + e.h * e.level * (0.86 + Math.random() * 0.16),
          e.z + sa * r,
          ca * 2,
          1.5 + Math.random() * 2.5,
          sa * 2,
          0.05 + Math.random() * 0.07,
          0.9,
          0,
          9,
        );
      }
      if (Math.random() < dt * (e.level > 0.3 ? 12 : 2.5))
        this.drop(e.x + ca * 1.1, w.tide.y + 0.1, e.z + sa * 1.1, ca * 1.6, 1.9, sa * 1.6, 0.075, 0.6, 0, 7);
      if (Math.random() < dt * 1.4) this.g.ripple(e.x, e.z, 0.6);
    });
  }
  crate(e) {
    const o = this.add(mesh(geo('crate', () => M.crateGeometry(e.size))));
    o.position.set(e.x, e.y, e.z);
    o.rotation.y = e.yaw ?? 0;
    this.moving.push(() => {
      o.visible = !e.gone;
    });
  }
  crab(e) {
    const g = geo('crab', M.crabGeometry),
      o = this.add(new THREE.Group()),
      legs = [mesh(g.legA), mesh(g.legB)],
      claws = [mesh(g.claw), mesh(g.claw)];
    claws.forEach((c, i) => {
      c.position.set(i ? -0.3 : 0.3, 0.3, 0.2);
      c.scale.x = i ? -1 : 1;
    });
    o.add(mesh(g.body), ...legs, ...claws);
    this.moving.push((dt, t) => {
      const s = Math.sin(t * 16 + e.ox),
        up = e.alert * (0.75 + Math.sin(t * 8) * 0.18);
      o.visible = e.dead < 1.4;
      o.position.set(e.x, e.y, e.z);
      o.rotation.set(0, e.yaw, e.dead ? Math.min(Math.PI, e.dead * 9) : 0);
      legs.forEach((l, i) => l.position.set(i ? -s * 0.03 : s * 0.03, Math.max(0, i ? -s : s) * 0.05, 0));
      claws.forEach((c, i) => c.rotation.set(-up, i ? 0.15 : -0.15, 0));
    });
  }
  skua(e) {
    const g = geo('skua', M.skuaGeometry),
      o = this.add(new THREE.Group());
    o.rotation.order = 'YXZ';
    o.add(mesh(g.body));
    const wings = [-1, 1].map(s => {
      const inner = new THREE.Group(),
        outer = new THREE.Group(),
        a = mesh(g.inner),
        b = mesh(g.outer);
      a.scale.x = b.scale.x = s;
      inner.position.set(s * 0.16, 0.08, 0.1);
      outer.position.x = s * 0.6;
      outer.add(b);
      inner.add(a, outer);
      o.add(inner);
      return { s, inner, outer };
    });
    this.moving.push((dt, t) => {
      const dive = e.st === 2,
        rate = e.st === 1 ? 19 : 6,
        beat = dive ? 0.12 : e.st === 1 ? 0.75 : 0.3;
      o.visible = e.dead < 2.2;
      o.position.set(e.x, e.y, e.z);
      o.rotation.set(e.pitch, e.yaw, e.dead ? e.dead * 7 : e.roll);
      for (const { s, inner, outer } of wings) {
        inner.rotation.set(0, dive ? s * 0.5 : 0, s * (Math.sin(t * rate) * beat + (dive ? -0.35 : 0.12)));
        outer.rotation.set(0, dive ? s * 0.6 : 0, s * (Math.sin(t * rate - 0.9) * beat * 0.9 - 0.12));
      }
    });
  }
  lamp(e) {
    const g = geo('lamp', M.lampGeometry),
      o = this.add(mesh(g.post)),
      m = this.keep(new THREE.MeshBasicMaterial()),
      flame = new THREE.Mesh(g.flame, m);
    o.position.set(e.x, e.y, e.z);
    o.add(flame);
    e.lx = e.x;
    e.ly = e.y + 2.05;
    e.lz = e.z;
    this.moving.push((dt, t) => {
      const k = e.glow * (0.9 + 0.1 * Math.sin(t * 13 + e.x) * Math.sin(t * 7.3)),
        s = 0.75 + 0.35 * k;
      m.color.setRGB(0.06 + 7 * k, 0.06 + 3.4 * k, 0.05 + 1.1 * k);
      flame.scale.y = s;
      flame.position.y = 2.05 * (1 - s);
    });
  }
  feather(e) {
    const o = this.add(mesh(geo('feather', M.featherGeometry))),
      near = () => (Math.random() - 0.5) * 0.8;
    this.moving.push((dt, t) => {
      const k = e.got ? 1 - smooth(0.1, 0.55, e.gt) : 1;
      o.visible = k > 0.01 && !e.hidden;
      o.position.set(e.x, e.y + 0.18 + Math.sin(t * 2 + e.x) * 0.1 + (e.got ? e.gt * 3.4 : 0), e.z);
      o.rotation.set(0, t * (e.got ? 14 : 1.4), 0.32);
      o.scale.setScalar(1.05 * k + 0.001);
      if (o.visible && !e.got && Math.random() < dt * 2.2)
        this.drop(e.x + near(), e.y + Math.random() * 0.9 - 0.1, e.z + near(), 0, 0.4, 0, 0.035, 0.9, 2, 0);
    });
  }
  nest(e) {
    const n = this.add(mesh(geo('nest', M.nestGeometry))),
      f = this.add(mesh(geo('feather', M.featherGeometry)));
    n.position.set(e.x, e.y, e.z);
    f.scale.setScalar(1.75);
    this.moving.push((dt, t) => {
      if (this.w.done) f.scale.setScalar(damp(f.scale.x, 0.001, 5, dt));
      f.position.set(e.x, e.y + 1.35 + Math.sin(t * 1.7) * 0.12, e.z);
      f.rotation.set(0, t * 1.1, 0.32);
      if (Math.random() < dt * 7) {
        const a = Math.random() * TAU,
          r = 0.4 + Math.random() * 0.9;
        this.drop(e.x + Math.cos(a) * r, e.y + 0.2, e.z + Math.sin(a) * r, 0, 1.3, 0, 0.04, 1.6, 2, 0);
      }
    });
  }
  fishes() {
    this.maxFish = this.w.fish.length + 40;
    const im = (this.fishMesh = this.keep(
      new THREE.InstancedMesh(geo('fish', M.fishGeometry), material('solid'), this.maxFish),
    ));
    im.castShadow = true;
    im.frustumCulled = false;
    this.root.add(im);
  }

  /* ---------- spray, dust, sparks and splinters ---------- */
  drops() {
    const n = (this.maxDrops = [120, 200, 300][Math.min(2, this.detail)]),
      { e: env } = this.g,
      m = geo('drop material', () => new THREE.MeshLambertMaterial());
    this.pool = Array.from({ length: n }, () => ({ life: 0 }));
    this.next = 0;
    const im = (this.dropMesh = this.keep(
      new THREE.InstancedMesh(
        geo('drop', () => new M.Buf(1).add(new THREE.IcosahedronGeometry(1, 1), { c: '#ffffff' }).build()),
        m,
        n,
      ),
    ));
    m.emissive.set(env.sky).multiplyScalar(env.hemi * 0.07);
    im.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      im.setColorAt(i, c3.set('#fff'));
      put(im, i, 0, -99, 0, 0, 0.0001);
    }
    this.root.add(im);
  }
  // kind: 0 spray, 1 dust, 2 spark, 3 wood, 4 orange, 5 ink
  drop(x, y, z, vx, vy, vz, r, life, kind = 0, g = 6) {
    const i = this.next,
      dust = { 2: '#b09a7c', 3: '#ffffff', 4: '#6f6a62', 5: '#8d9a55' }[this.w.player.mat] ?? '#9a948a';
    this.next = (i + 1) % this.maxDrops;
    Object.assign(this.pool[i], {
      x,
      y,
      z,
      vx,
      vy,
      vz,
      r,
      life,
      full: life,
      g,
      kind,
      spin: Math.random() * 6,
    });
    c3.set(['#ffffff', dust, '#fff3c4', '#a5804f', '#f4541a', '#2a3037'][kind]);
    if (kind === 2) c3.multiplyScalar(3.2);
    this.dropMesh.setColorAt(i, c3);
    this.dropMesh.instanceColor.needsUpdate = true;
  }
  burst(x, y, z, n, out, up, r, life, kind, g = 9) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + Math.random() * 0.6,
        s = out * (0.6 + Math.random() * 0.7);
      this.drop(
        x + Math.cos(a) * 0.15,
        y,
        z + Math.sin(a) * 0.15,
        Math.cos(a) * s,
        up * (0.5 + Math.random() * 0.8),
        Math.sin(a) * s,
        r * (0.6 + Math.random() * 0.8),
        life * (0.7 + Math.random() * 0.5),
        kind,
        g,
      );
    }
  }
  flyDrops(dt, cam) {
    this.pool.forEach((o, i) => {
      if (o.life <= 0) {
        if (o.life > -9) {
          put(this.dropMesh, i, 0, -99, 0, 0, 0.0001);
          o.life = -10;
        }
        return;
      }
      o.life -= dt;
      o.vy -= o.g * dt;
      const drag = 1 - [0.6, 3, 1.5, 0.6, 0.6, 0.6][o.kind] * dt,
        f = o.life / o.full;
      o.vx *= drag;
      o.vz *= drag;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.z += o.vz * dt;
      const near = smooth(1.2, 4.5, Math.abs(o.x - cam.x) + Math.abs(o.y - cam.y) + Math.abs(o.z - cam.z));
      const size = Math.max(
        0.0001,
        o.r * near * (o.kind === 1 ? (1.6 - f) * smooth(0, 0.35, f) * 1.2 : smooth(0, 0.5, f)),
      );
      const tall = o.kind === 3 ? 0.35 : o.kind === 0 ? 1 + Math.min(2.2, Math.abs(o.vy) * 0.3) : 1;
      put(this.dropMesh, i, o.x, o.y, o.z, o.kind ? o.spin + this.t * 3 : 0, size, size * tall, size);
    });
    this.dropMesh.instanceMatrix.needsUpdate = true;
  }

  event(name, d) {
    const p = this.w.player,
      b = this.bird,
      g = this.g,
      wet = p.y < this.w.tide.y + 0.25,
      k = wet ? 0 : 1;
    const cheer = (o, t) => {
      o.cheer = t + Math.random();
    };
    switch (name) {
      case 'jump':
        b.squash(d.long ? 3 : 5);
        this.burst(p.x, p.y + 0.08, p.z, 6, 1.6, 0.8, 0.06, 0.4, k, 2);
        break;
      case 'flap':
        b.squash(4);
        this.burst(p.x, p.y + 0.3, p.z, 5, 2, -1.4, 0.06, 0.35, 1, 0);
        break;
      case 'scramble':
        b.squash(3);
        break;
      case 'dive':
        b.squash(-2.5);
        break;
      case 'slide':
        this.burst(p.x, p.y + 0.1, p.z, 8, 2.4, 1.2, 0.06, 0.45, k, 4);
        break;
      case 'step':
        b.lag = clamp(b.lag - d, -0.45, 0.45);
        break;
      case 'land': {
        const hard = clamp(d / 16, 0, 1.4);
        b.squash(-3 - 6 * hard);
        if (hard > 0.3)
          this.burst(
            p.x,
            p.y + 0.08,
            p.z,
            (5 + hard * 7) | 0,
            2.2 + hard * 2,
            0.9,
            0.055 + 0.045 * hard,
            0.45,
            k,
            2.5,
          );
        if (wet) g.ripple(p.x, p.z, 0.8);
        break;
      }
      case 'foot':
        if (wet) {
          this.burst(p.x, p.y + 0.1, p.z, 3, 1.3, 1.8, 0.05, 0.35, 0);
          g.ripple(p.x, p.z, 0.45);
        } else if (Math.random() < 0.6)
          this.drop(p.x, p.y + 0.06, p.z, -p.vx * 0.1, 0.5, -p.vz * 0.1, 0.05, 0.35, 1, 0.5);
        break;
      case 'splash':
        this.burst(d.x, d.y + 0.1, d.z, 40, 2.6, 7, 0.05, 0.9, 0, 15);
        this.burst(d.x, d.y + 0.1, d.z, 20, 0.9, 10, 0.045, 1, 0, 16);
        g.ripple(d.x, d.z, 1.4);
        break;
      case 'fish':
        this.burst(d.x, d.y, d.z, 5, 1.6, 1.4, 0.04, 0.4, 2, 1);
        break;
      case 'feather':
        this.burst(d.x, d.y + 0.3, d.z, 22, 3.2, 3.4, 0.06, 1, 2, 3);
        b.call = 0.7;
        b.cheer = 0.8;
        break;
      case 'crate':
        this.burst(d.x, d.y + 0.6, d.z, 16, 4, 5, 0.13, 0.8, 3, 18);
        this.burst(d.x, d.y + 0.5, d.z, 8, 2, 2, 0.12, 0.5, 1, 2);
        break;
      case 'stomp':
        this.burst(d.x, d.y + 0.4, d.z, 12, 3.4, 3, 0.08, 0.5, 4, 10);
        break;
      case 'crack':
        this.burst(d.x, d.y, d.z, 5, 1.2, -0.5, 0.06, 0.5, 1, 6);
        break;
      case 'break':
        this.burst(d.x, d.y, d.z, 8, 1.6, 1, 0.09, 0.6, d.mat === 1 ? 1 : 3, 12);
        break;
      case 'hurt':
        this.burst(d.x, d.y + 0.6, d.z, 12, 3, 4, 0.07, 0.7, 5, 6);
        b.squash(-6);
        b.call = 0.5;
        break;
      case 'boing':
        b.squash(8);
        this.burst(d.x, d.py + 0.9, d.z, 10, 3, 2, 0.06, 0.5, 0);
        g.ripple(d.x, d.z, 1.1);
        break;
      case 'bell':
        b.squash(-4);
        this.burst(d.x, d.y + 1.6, d.z, 14, 4, 0.4, 0.05, 0.7, 2, 0);
        break;
      case 'lamp':
        this.burst(d.x, d.y + 2.1, d.z, 12, 1.6, 1.6, 0.05, 0.8, 2, 1);
        for (const o of this.others) if (Math.hypot(o.at.x - d.x, o.at.z - d.z) < 14) cheer(o, 1.2);
        break;
      case 'done':
        this.burst(p.x, p.y + 0.8, p.z, 34, 4, 6, 0.07, 1.6, 2, 5);
        for (const o of this.others) cheer(o, 4);
        b.cheer = 1.4;
        b.call = 1.2;
        break;
      case 'spout':
        g.ripple(d.x, d.z, 1.3);
        break;
      case 'respawn':
        b.lag = 0;
        b.sy = 1;
        b.sv = 0;
        break;
    }
  }

  company(dt) {
    const { w } = this,
      p = w.player;
    for (const o of this.others) {
      const a = o.at;
      if (w.flight) {
        const bank = clamp(a.b ?? 0, -0.6, 0.6);
        o.pose(dt, {
          x: a.x,
          y: a.y,
          z: a.z,
          yaw: Math.PI - bank,
          speed: 14,
          grounded: false,
          gliding: true,
          turn: bank * 3,
        });
        continue;
      }
      const d = Math.hypot(p.x - a.x, p.z - a.z),
        shadow = d < 24;
      o.root.visible = d < 52;
      if (!o.root.visible) continue;
      if (shadow !== o.shadow) {
        o.shadow = shadow;
        o.root.traverse(m => {
          if (m.isMesh) m.castShadow = shadow;
        });
      }
      o.lookAt = d < 11 ? clamp(wrap(Math.atan2(p.x - a.x, p.z - a.z) - o.facing), -1.2, 1.2) : 0;
      if (d < 3 && !o.met) {
        o.met = true;
        o.cheer = Math.max(o.cheer, 0.7);
        o.hopV = 3.4;
        o.call = 0.5;
      }
      if (d > 6) o.met = false;
      if (o.cheer > 0 && o.hop <= 0) o.hopV = 3;
      o.hopV -= 18 * dt;
      o.hop = Math.max(0, o.hop + o.hopV * dt);
      if (o.hop <= 0) o.hopV = 0;
      o.pose(dt, {
        x: a.x,
        y: a.y + o.hop,
        z: a.z,
        yaw: o.facing,
        grounded: o.hop <= 0.01,
        idle: d < 11 ? 0 : 3 + (o.t % 40),
      });
    }
  }

  update(dt) {
    const { w, bird: b, g } = this,
      p = w.player,
      T = w.tide,
      t = (this.t += dt),
      cam = g.cam.position;
    const turn = dt > 0 ? wrap(p.yaw - this.lastYaw) / dt : 0;
    this.lastYaw = p.yaw;
    b.lag = damp(b.lag, 0, 16, dt);
    b.pose(dt, {
      x: p.x,
      y: p.y + b.lag,
      z: p.z,
      yaw: p.yaw,
      speed: p.speed,
      vy: p.vy,
      grounded: p.grounded,
      sliding: p.sliding,
      diving: p.diving,
      gliding: p.gliding,
      flapT: p.flapT,
      stun: p.stun,
      idle: p.idle,
      turn,
      out: p.out,
      slope: p.sliding ? Math.atan(-(p.gx * Math.sin(p.yaw) + p.gz * Math.cos(p.yaw))) : 0,
    });
    b.root.visible = !(p.inv > 0 && p.stun <= 0 && p.fishHurt && Math.sin(t * 40) > 0.2);
    b.carry(p.fish > 0 ? Math.min(6, 1 + Math.floor((p.fish / Math.max(1, w.total)) * 6)) : 0);
    this.company(dt);
    for (const move of this.moving) move(dt, t);

    if (p.sliding && p.grounded && Math.random() < dt * 40) {
      this.drop(
        p.x + (Math.random() - 0.5) * 0.4,
        p.y + 0.08,
        p.z + (Math.random() - 0.5) * 0.4,
        -p.vx * 0.12,
        1,
        -p.vz * 0.12,
        0.042,
        0.34,
        p.mat === 3 || p.y < T.y + 0.25 ? 0 : 1,
        3,
      );
    }
    let n = 0;
    for (const f of w.fish) {
      if ((f.got && f.t > 0.18) || Math.abs(f.x - p.x) + Math.abs(f.z - p.z) > 85) continue;
      const size =
          1.45 *
          (f.got ? 1 - f.t / 0.18 : 1) *
          smooth(2.2, 6, Math.hypot(f.x - cam.x, f.y - cam.y, f.z - cam.z)),
        a = t * 2.1 + f.x * 0.5 + f.z * 0.5;
      if (size < 0.2 && !f.got) continue;
      put(
        this.fishMesh,
        n++,
        f.x,
        f.y + Math.sin(t * 2.4 + f.x + f.z) * 0.07,
        f.z,
        a,
        size,
        size,
        size,
        0.25 + Math.sin(a * 3) * 0.1,
        Math.sin(t * 6 + f.x) * 0.2,
      );
    }
    for (const f of w.loose)
      if (n < this.maxFish && !(f.t > 4.5 && Math.sin(f.t * 30) > 0))
        put(this.fishMesh, n++, f.x, f.y, f.z, f.t * 5, 1.3, 1.3, 1.3, f.t * 6);
    this.fishMesh.count = n;
    this.fishMesh.instanceMatrix.needsUpdate = true;
    this.flyDrops(dt, cam);

    U.uTime.value = t;
    U.uWater.value = T.y;
    U.uWet.value = w.wet;
    if (T.mode === 'rise' && T.y > this.shore.base + this.shore.step * 2.4) this.drawShore(T.y - 0.2, 1.2);
    g.sea.uLvl.value = (T.y - this.shore.base) / this.shore.step;
    const floor = w.space.floor(p.x, p.z, p.y + 0.3, 0.1),
      high = p.y - floor;
    U.uPl.value.set(p.x, p.y, p.z);
    U.uBlob.value.set(
      floor,
      clamp(0.34 + high * 0.035, 0.34, 0.62),
      p.out > 0 || floor < -50 ? 0 : clamp(0.62 + high * 0.05, 0.62, 0.8),
    );

    const lit = w.checks
      .filter(c => c.glow > 0.02)
      .sort((a, c) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(c.x - p.x, c.z - p.z));
    U.uLamp.value.forEach((v, i) => {
      const c = lit[i];
      if (c) v.set(c.lx, c.ly, c.lz, c.glow * (3.4 * (g.e.sunI < 2.4 ? 1.1 : 0.7)));
      else v.set(0, -99, 0, 0);
    });
    if (g.e.beam) {
      const a = t * 0.55;
      g.sea.uBeamP.value.set(0, 49.1, 0, 1);
      g.sea.uBeamD.value.set(Math.sin(a), -0.03, Math.cos(a)).normalize();
    }
  }
}
