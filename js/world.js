// The living part of a level: tide, rafts, bells, crabs, birds, fish.
// No graphics in here, so the whole game can be run and tested without a screen.
import { Space, shape } from './physics.js';
import { Player, R } from './player.js';
import { clamp, damp, lerp, smooth, hash2, TAU, wrap } from './util.js';

const d2 = (a, b) => {
  const x = a.x - b.x,
    z = a.z - b.z;
  return x * x + z * z;
};

export class World {
  constructor() {
    this.space = new Space();
    this.ents = [];
    this.fish = [];
    this.loose = [];
    this.feathers = [];
    this.checks = [];
    this.t = 0;
    this.time = 0;
    this.events = [];
    this.tide = { mode: 'bell', low: 0, high: 3, up: false, y: 0, v: 0, rate: 1.7, period: 14 };
    this.route = [];
    this.deco = [];
    this.player = new Player(this);
    this.spawn = { x: 0, y: 1, z: 0, yaw: Math.PI };
    this.check = null;
    this.done = false;
    this.wet = 0;
    this.falls = 0;
    this.started = false;
    this.slow = 0;
  }
  emit(n, d) {
    this.events.push([n, d]);
    if (this.events.length > 200) this.events.shift();
  }
  add(e) {
    this.ents.push(e);
    return e;
  }

  start() {
    const s = this.spawn,
      T = this.tide;
    T.y = this.tideAt(0);
    this.wet = T.y;
    this.player.reset(s.x, s.y, s.z, s.yaw);
    this.check = { x: s.x, y: s.y, z: s.z, yaw: s.yaw, up: T.up, rise: T.y };
    for (const e of this.ents) e.update?.(0, this);
    for (const o of this.space.dyn) {
      o.px = o.x;
      o.py = o.y;
      o.pz = o.z;
      o.pyaw = o.yaw;
    }
  }

  tideAt() {
    const T = this.tide;
    if (T.mode === 'cycle') {
      const f = (this.t / T.period) % 1;
      return lerp(
        T.low,
        T.high,
        f < 0.3 ? 0 : f < 0.52 ? smooth(0.3, 0.52, f) : f < 0.8 ? 1 : 1 - smooth(0.8, 1, f),
      );
    }
    if (T.mode === 'rise') return T.y;
    return T.up ? T.high : T.low;
  }

  stepTide(dt) {
    const T = this.tide,
      o = T.y;
    if (T.mode === 'rise') {
      const p = this.player;
      if (this.started) {
        const gap = p.y - T.y;
        const k = gap > 13 ? 3 : gap > 9 ? 1.5 : gap > 5 ? 0.82 : 0.45;
        T.y = Math.min(T.high, T.y + T.rate * k * dt);
      }
      T.v = T.rate;
      this.wet = T.y;
      return;
    }
    const goal = this.tideAt();
    if (T.mode === 'cycle') {
      T.y = goal;
      T.v = (T.y - o) / Math.max(dt, 1e-4);
    } else {
      const d = goal - T.y,
        want = Math.sign(d) * Math.min(T.rate, Math.abs(d) * 2.2);
      T.v = damp(T.v, want, 5, dt);
      T.y += T.v * dt;
      if (Math.abs(d) < 0.004) {
        T.y = goal;
        T.v = 0;
      }
    }
    this.wet = Math.max(T.y, this.wet - 0.12 * dt);
  }
  // Which way the water is going: 1 rising or held high, 0 falling or low
  spouting() {
    const T = this.tide;
    if (T.mode === 'cycle') {
      const f = (this.t / T.period) % 1;
      return f > 0.33 && f < 0.8;
    }
    return T.mode === 'rise' ? true : T.up;
  }

  step(dt, inp) {
    this.t += dt;
    if (!this.done && this.started) this.time += dt;
    if (!this.started && (inp.x || inp.z || inp.jump)) this.started = true;
    this.stepTide(dt);
    for (const o of this.space.dyn) {
      o.px = o.x;
      o.py = o.y;
      o.pz = o.z;
      o.pyaw = o.yaw;
    }
    for (const e of this.ents) e.update?.(dt, this);
    const p = this.player;
    p.step(dt, inp);
    if (p.out <= 0) {
      for (const e of this.ents) e.touch?.(p, this, dt);
      if (p.y < this.tide.y - 0.42 && !this.done) this.drown();
      else if (p.y < -20) this.drown();
    }
    this.stepFish(dt);
  }
  drown() {
    const p = this.player;
    if (p.out > 0) return;
    this.falls++;
    this.emit('splash', { x: p.x, y: this.tide.y, z: p.z, big: true });
    p.wash();
    this.emit('washed');
  }
  respawn() {
    const c = this.check,
      p = this.player,
      T = this.tide,
      f = p.fish;
    p.reset(c.x, c.y + 0.02, c.z, c.yaw);
    p.fish = f;
    p.inv = 1.2;
    if (T.mode === 'bell') {
      T.up = c.up;
      T.y = this.tideAt();
      T.v = 0;
      this.wet = T.y;
    }
    if (T.mode === 'rise') {
      T.y = Math.min(T.y, c.y - 4.5);
      this.started = false;
    }
    for (const e of this.ents) e.reset?.(this);
    this.emit('respawn');
  }

  stepFish(dt) {
    const p = this.player;
    for (const f of this.fish) {
      if (f.got) {
        f.t += dt;
        continue;
      }
      const dx = p.x - f.x,
        dy = p.y + 0.5 - f.y,
        dz = p.z - f.z,
        d = Math.hypot(dx, dy, dz);
      if (d > 2.2 || p.out > 0) continue;
      if (d < 0.75) {
        this.take(f);
        continue;
      }
      const k = Math.min(1, ((11 - d * 3) * dt) / d);
      f.x += dx * k;
      f.y += dy * k;
      f.z += dz * k;
    }
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const f = this.loose[i];
      f.t += dt;
      f.vy -= 24 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;
      if (f.vy < 0) {
        const g = this.space.floor(f.x, f.z, f.y + 0.4, 0.05);
        if (f.y < g + 0.3) {
          f.y = g + 0.3;
          f.vy = Math.abs(f.vy) * 0.45 + 1.5;
          f.vx *= 0.7;
          f.vz *= 0.7;
        }
      }
      if (f.t > 0.7 && p.out <= 0 && Math.hypot(p.x - f.x, p.y + 0.5 - f.y, p.z - f.z) < 1.1) {
        this.loose.splice(i, 1);
        p.fish++;
        this.emit('fish', f);
      } else if (f.t > 6 || f.y < this.tide.y - 1) this.loose.splice(i, 1);
    }
  }
  take(f) {
    f.got = true;
    f.t = 0;
    this.player.fish++;
    this.emit('fish', f);
  }
  dropFish() {
    const p = this.player,
      n = Math.min(8, p.fish);
    p.fish -= n;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + this.t;
      this.loose.push({
        x: p.x,
        y: p.y + 0.6,
        z: p.z,
        vx: Math.cos(a) * 4,
        vz: Math.sin(a) * 4,
        vy: 7 + (i % 3),
        t: 0,
      });
    }
    this.emit('hurt', { x: p.x, y: p.y, z: p.z });
  }
  spill(x, y, z, n) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + 0.4;
      this.loose.push({ x, y, z, vx: Math.cos(a) * 2.2, vz: Math.sin(a) * 2.2, vy: 7, t: 0.35 });
    }
  }
}

const wave = (x, z, t) => 0.09 * Math.sin(t * 1.3 + x * 0.35 + z * 0.2) + 0.05 * Math.sin(t * 2.1 - z * 0.5);

// Raft, boat, barrel deck or ice floe. Rides the tide and leans under weight.
export class Raft {
  constructor(o) {
    this.type = 'raft';
    Object.assign(this, {
      look: 'raft',
      draft: 0.18,
      lean: 0.1,
      sinks: 0,
      rest: -9,
      path: null,
      speed: 2,
      ...o,
    });
    this.home = { x: o.x, z: o.z };
    this.sink = 0;
    this.k = 0;
    this.u = this.phase ?? 0;
    this.dir = 1;
    this.wait = 0;
    this.load = 0;
    this.main = shape({
      x: o.x,
      y: o.y ?? 0,
      z: o.z,
      hx: o.hx,
      hz: o.hz,
      hy: o.hy ?? 0.22,
      r: o.r,
      yaw: o.yaw ?? 0,
      mat: o.mat ?? 2,
      float: true,
    });
    this.parts = (o.parts ?? []).map(p => ({
      ...p,
      s: shape({
        x: 0,
        y: 0,
        z: 0,
        hx: p.hx,
        hy: p.hy,
        hz: p.hz,
        mat: p.mat ?? 2,
        oneway: p.oneway,
        float: true,
      }),
    }));
  }
  join(w) {
    w.space.addDyn(this.main);
    for (const p of this.parts) w.space.addDyn(p.s);
    w.add(this);
    return this;
  }
  reset() {
    this.sink = 0;
  }
  update(dt, w) {
    const m = this.main,
      p = w.player,
      on = p.grounded && (p.ref === m || this.parts.some(q => q.s === p.ref));
    this.on = on;
    if (this.path) {
      const n = this.path.length;
      if (this.wait > 0) this.wait -= dt;
      else {
        const a = this.path[this.k],
          b = this.path[(this.k + 1) % n],
          L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        this.u += (this.speed * dt) / L;
        if (this.u >= 1) {
          this.u = 0;
          this.k = (this.k + 1) % n;
          this.wait = this.pause ?? 1.2;
        }
      }
      const a = this.path[this.k],
        b = this.path[(this.k + 1) % n],
        f = smooth(0, 1, this.u);
      m.x = lerp(a[0], b[0], f);
      m.z = lerp(a[1], b[1], f);
    }
    if (this.sinks) this.sink = clamp(this.sink + (on ? dt / this.sinks : -dt * 0.6), 0, 1);
    this.load = damp(this.load, on ? 1 : 0, 6, dt);
    const lx = on ? p.x - m.x : 0,
      lz = on ? p.z - m.z : 0,
      R = m.r ?? Math.max(m.hx, m.hz);
    const tx = (-lx / R) * this.lean,
      tz = (-lz / R) * this.lean,
      k = 3.5;
    // slopes are in the raft's own axes
    const ux = tx * m.c - tz * m.s,
      uz = tx * m.s + tz * m.c;
    m.sx = damp(m.sx, ux + 0.012 * Math.sin(w.t * 1.1 + m.x), k, dt);
    m.sz = damp(m.sz, uz + 0.012 * Math.cos(w.t * 1.3 + m.z), k, dt);
    const sunk = this.sink * this.sink * 1.7;
    m.y = Math.max(this.rest, w.tide.y + this.draft + wave(m.x, m.z, w.t) - this.load * 0.07 - sunk);
    for (const q of this.parts) {
      const s = q.s;
      s.x = m.x + q.x * m.c + q.z * m.s;
      s.z = m.z - q.x * m.s + q.z * m.c;
      s.y = m.y + q.y + q.x * m.sx + q.z * m.sz;
      s.yaw = m.yaw;
      s.c = m.c;
      s.s = m.s;
      s.sx = m.sx;
      s.sz = m.sz;
    }
  }
}

// Anything that moves on rails: crane loads, lifts, a turning crane arm.
export class Mover {
  constructor(o) {
    this.type = 'mover';
    Object.assign(this, { look: 'load', period: 6, phase: 0, ...o });
    this.main = shape({
      x: 0,
      y: 0,
      z: 0,
      hx: o.hx,
      hy: o.hy ?? 0.25,
      hz: o.hz,
      r: o.r,
      yaw: o.yaw ?? 0,
      mat: o.mat ?? 2,
      oneway: o.oneway ?? true,
    });
  }
  join(w) {
    w.space.addDyn(this.main);
    w.add(this);
    this.update(0, w);
    return this;
  }
  update(dt, w) {
    const m = this.main,
      f = (w.t / this.period + this.phase) % 1;
    if (this.mode === 'swing') {
      const a = Math.sin(f * TAU) * this.amp,
        L = this.len,
        s = Math.sin(a) * L;
      m.x = this.x + Math.sin(this.dir) * s;
      m.z = this.z + Math.cos(this.dir) * s;
      m.y = this.y + L - Math.cos(a) * L;
      this.ang = a;
    } else if (this.mode === 'wheel') {
      const a = f * TAU;
      m.x = this.x + Math.sin(this.dir) * Math.cos(a) * this.len;
      m.z = this.z + Math.cos(this.dir) * Math.cos(a) * this.len;
      m.y = this.y + Math.sin(a) * this.len;
    } else if (this.mode === 'turn') {
      const g = f < 0.5 ? smooth(0.1, 0.4, f) : 1 - smooth(0.6, 0.9, f);
      const a = lerp(this.a0, this.a1, g);
      m.yaw = a;
      m.c = Math.cos(a);
      m.s = Math.sin(a);
      m.x = this.x + Math.sin(a) * this.len;
      m.z = this.z + Math.cos(a) * this.len;
      m.y = this.y;
    } else {
      const g = f < 0.5 ? smooth(0.08, 0.42, f) : 1 - smooth(0.58, 0.92, f),
        a = this.a,
        b = this.b;
      m.x = lerp(a[0], b[0], g);
      m.y = lerp(a[1], b[1], g);
      m.z = lerp(a[2], b[2], g);
    }
  }
}

// A plank or loose column that drops after you stand on it.
export class Crumble {
  constructor(o) {
    this.type = 'crumble';
    Object.assign(this, { look: 'plank', hold: 0.55, back: 2.6, ...o });
    this.state = 0;
    this.t = 0;
    this.fall = 0;
    this.vy = 0;
    this.main = shape({
      x: o.x,
      y: o.y - (o.hy ?? 0.12),
      z: o.z,
      hx: o.hx,
      hy: o.hy ?? 0.12,
      hz: o.hz,
      r: o.r,
      yaw: o.yaw ?? 0,
      mat: o.mat ?? 2,
      oneway: o.oneway ?? true,
    });
    this.y0 = this.main.y;
  }
  join(w) {
    w.space.addDyn(this.main);
    w.add(this);
    return this;
  }
  reset() {
    this.state = 0;
    this.main.off = false;
    this.main.y = this.y0;
    this.fall = 0;
  }
  update(dt, w) {
    const m = this.main,
      p = w.player;
    this.t += dt;
    if (this.state === 0) {
      if (p.grounded && p.ref === m) {
        this.state = 1;
        this.t = 0;
        w.emit('crack', m);
      }
    } else if (this.state === 1) {
      if (this.t > this.hold) {
        this.state = 2;
        this.t = 0;
        m.off = true;
        this.vy = 0;
        w.emit('break', m);
      }
    } else if (this.state === 2) {
      this.vy -= 26 * dt;
      this.fall += this.vy * dt;
      if (this.t > this.back) {
        this.state = 3;
        this.t = 0;
      }
    } else if (this.t > 0.35 && d2(p, m) + Math.abs(p.y - this.y0) > 1) {
      this.state = 0;
      this.fall = 0;
      m.off = false;
    }
  }
}

export class Bell {
  constructor(o) {
    this.type = 'bell';
    Object.assign(this, o);
    this.cd = 0;
    this.sw = 0;
    this.sv = 0;
    this.away = true;
    this.dirx = 0;
    this.dirz = 1;
  }
  join(w) {
    w.add(this);
    return this;
  }
  update(dt) {
    this.cd -= dt;
    this.sv += (-60 * this.sw - 1.6 * this.sv) * dt;
    this.sw += this.sv * dt;
  }
  touch(p, w) {
    const dx = p.x - this.x,
      dz = p.z - this.z,
      dy = p.y + p.h / 2 - (this.y + 1.45),
      near = dx * dx + dz * dz < 1.1 && Math.abs(dy) < 1.4;
    if (!near) {
      this.away = true;
      return;
    }
    if (this.cd > 0 || !this.away) return;
    this.away = false;
    this.cd = 1.4;
    const l = Math.hypot(p.vx, p.vz) || 1;
    this.dirx = p.vx / l;
    this.dirz = p.vz / l;
    this.sv = 7;
    if (w.tide.mode === 'bell') w.tide.up = !w.tide.up;
    w.emit('bell', { up: w.tide.up, x: this.x, y: this.y, z: this.z });
  }
}

// Red mooring buoy: throws you upwards.
export class Buoy {
  constructor(o) {
    this.type = 'buoy';
    Object.assign(this, { r: 0.95, power: 18.5, rest: -9, ...o });
    this.sq = 0;
    this.sv = 0;
  }
  join(w) {
    w.add(this);
    this.update(0, w);
    return this;
  }
  update(dt, w) {
    this.py = Math.max(
      this.rest,
      (this.fixed ?? w.tide.y) + 0.35 + (this.fixed === undefined ? wave(this.x, this.z, w.t) * 1.6 : 0),
    );
    this.sv += (-160 * this.sq - 7 * this.sv) * dt;
    this.sq += this.sv * dt;
  }
  touch(p, w) {
    const dx = p.x - this.x,
      dz = p.z - this.z,
      d = Math.hypot(dx, dz),
      top = this.py + this.r;
    if (d > this.r + R || p.y > top + 0.12 || p.y + p.h < this.py - this.r) return;
    if (p.y > this.py - 0.1 && p.vy <= 1) {
      p.y = top + 0.13;
      p.bounce(this.power);
      p.vx *= 0.8;
      p.vz *= 0.8;
      this.sv = 9;
      w.emit('boing', this);
    } else if (d > 1e-3) {
      const m = this.r + R - d;
      p.x += (dx / d) * m;
      p.z += (dz / d) * m;
    }
  }
}

// Blowhole: a column of spray that lifts open wings.
export class Geyser {
  constructor(o) {
    this.type = 'geyser';
    Object.assign(this, { r: 1.5, h: 9, ...o });
    this.level = 0;
    this.on = false;
  }
  join(w) {
    w.add(this);
    return this;
  }
  update(dt, w) {
    const on = this.always ? true : w.spouting();
    if (on && !this.on) w.emit('spout', this);
    this.on = on;
    this.level = damp(this.level, on ? 1 : 0, on ? 3.2 : 4, dt);
  }
  touch(p, w, dt) {
    const dx = p.x - this.x,
      dz = p.z - this.z,
      top = this.y + this.h * this.level;
    if (this.level < 0.15 || dx * dx + dz * dz > this.r * this.r || p.y > top || p.y < this.y - 2) return;
    const near = clamp((top - p.y) / 2.5, 0, 1),
      want = 2 + 9 * near;
    if (p.grounded && near < 0.3) return;
    p.vy = damp(p.vy, want, 9, dt);
    if (p.grounded) p.leave();
    p.refill();
    p.rising = false;
    p.diving = p.sliding = false;
    p.lift = 0.15;
    p.airT = 1;
  }
}

export class Crate {
  constructor(o) {
    this.type = 'crate';
    Object.assign(this, { n: 5, size: 0.6, ...o });
    this.gone = false;
  }
  join(w) {
    this.s = w.space.addStatic({
      x: this.x,
      y: this.y + this.size,
      z: this.z,
      hx: this.size,
      hy: this.size,
      hz: this.size,
      yaw: this.yaw ?? 0,
      mat: 2,
      thin: true,
    });
    w.add(this);
    return this;
  }
  touch(p, w) {
    if (this.gone) return;
    const dx = p.x - this.x,
      dz = p.z - this.z,
      r = this.size + R + 0.16;
    if (dx * dx + dz * dz > r * r * 1.25 || p.y > this.y + this.size * 2 + 0.1 || p.y + p.h < this.y) return;
    if (p.sliding || p.diving) {
      this.gone = true;
      this.s.off = true;
      w.emit('crate', this);
      if (this.feather) {
        this.feather.hidden = false;
      } else w.spill(this.x, this.y + 0.7, this.z, this.n);
    }
  }
}

export class Crab {
  constructor(o) {
    this.type = 'crab';
    Object.assign(this, { r: 0.52, speed: 1.7, range: 2.5, dir: 0, ...o });
    this.ox = this.x;
    this.oz = this.z;
    this.u = hash2(this.x * 7, this.z * 7) * 2 - 1;
    this.sgn = 1;
    this.dead = 0;
    this.yaw = 0;
    this.alert = 0;
  }
  join(w) {
    w.add(this);
    return this;
  }
  update(dt, w) {
    if (this.dead) {
      this.dead += dt;
      this.vy = (this.vy ?? 6) - 24 * dt;
      this.y += this.vy * dt;
      this.x += (this.kx ?? 0) * dt;
      this.z += (this.kz ?? 0) * dt;
      return;
    }
    const p = w.player;
    this.u += ((this.sgn * this.speed) / this.range) * dt;
    if (Math.abs(this.u) > 1) {
      this.u = Math.sign(this.u);
      this.sgn = -this.sgn;
    }
    this.x = this.ox + Math.sin(this.dir) * this.u * this.range;
    this.z = this.oz + Math.cos(this.dir) * this.u * this.range;
    const f = w.space.floor(this.x, this.z, this.y + 0.9, 0.1);
    if (f > -1e8) this.y = damp(this.y, f, 14, dt);
    const near = d2(p, this) < 20;
    this.alert = damp(this.alert, near ? 1 : 0, 6, dt);
    const want = near ? Math.atan2(p.x - this.x, p.z - this.z) : this.dir + Math.PI / 2;
    this.yaw += wrap(want - this.yaw) * Math.min(1, 6 * dt);
  }
  touch(p, w) {
    if (this.dead) return;
    const dx = p.x - this.x,
      dz = p.z - this.z,
      r = this.r + R;
    if (dx * dx + dz * dz > r * r || p.y > this.y + 0.75 || p.y + p.h < this.y) return;
    if ((p.vy < -0.5 && p.y > this.y + 0.2) || p.sliding || p.diving) {
      this.dead = 0.001;
      this.vy = 7;
      this.kx = p.vx * 0.5;
      this.kz = p.vz * 0.5;
      w.emit('stomp', this);
      w.spill(this.x, this.y + 0.4, this.z, 2);
      if (!p.sliding && !p.diving) p.bounce(11.5);
    } else p.hurt(dx, dz);
  }
}

// Great skua. Circles, screams, then dives along a straight line.
export class Skua {
  constructor(o) {
    this.type = 'skua';
    Object.assign(this, { rad: 6, high: 6, sight: 13, ...o });
    this.cx = o.x;
    this.cy = o.y;
    this.cz = o.z;
    this.st = 0;
    this.t = 2;
    this.a = hash2(o.x, o.z) * 6;
    this.yaw = 0;
    this.pitch = 0;
    this.dead = 0;
    this.roll = 0;
    this.flap = 0;
    this.place();
  }
  place() {
    this.x = this.cx + Math.cos(this.a) * this.rad;
    this.z = this.cz + Math.sin(this.a) * this.rad;
    this.y = this.cy + this.high;
  }
  join(w) {
    w.add(this);
    return this;
  }
  reset() {
    this.st = 0;
    this.t = 2;
  }
  update(dt, w) {
    const p = this.t,
      pl = w.player;
    this.t -= dt;
    if (this.dead) {
      this.dead += dt;
      this.y -= 9 * dt * this.dead;
      return;
    }
    const ox = this.x,
      oy = this.y,
      oz = this.z;
    if (this.st === 0) {
      this.a += dt * 0.75;
      const tx = this.cx + Math.cos(this.a) * this.rad,
        tz = this.cz + Math.sin(this.a) * this.rad,
        ty = this.cy + this.high;
      this.x = damp(this.x, tx, 2.2, dt);
      this.z = damp(this.z, tz, 2.2, dt);
      this.y = damp(this.y, ty, 1.8, dt);
      const dx = pl.x - this.cx,
        dz = pl.z - this.cz;
      if (
        this.t < 0 &&
        dx * dx + dz * dz < this.sight * this.sight &&
        pl.out <= 0 &&
        Math.abs(pl.y - this.cy) < 6
      ) {
        this.st = 1;
        this.t = 0.85;
        w.emit('skua', this);
      }
    } else if (this.st === 1) {
      this.y += dt * 1.6;
      if (this.t < 0) {
        const lead = 0.35;
        this.tx = pl.x + pl.vx * lead;
        this.tz = pl.z + pl.vz * lead;
        this.ty = pl.y + 0.55;
        const dx = this.tx - this.x,
          dy = this.ty - this.y,
          dz = this.tz - this.z,
          l = Math.hypot(dx, dy, dz) || 1,
          v = 13;
        this.vx = (dx / l) * v;
        this.vy = (dy / l) * v;
        this.vz = (dz / l) * v;
        this.st = 2;
        this.t = l / v + 0.15;
      }
    } else if (this.st === 2) {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.z += this.vz * dt;
      if (this.t < 0.25) this.vy = damp(this.vy, 5, 9, dt);
      if (this.t < -0.5) {
        this.st = 0;
        this.t = 2.8;
        this.a = Math.atan2(this.z - this.cz, this.x - this.cx);
      }
    }
    if (dt > 0) {
      const vx = (this.x - ox) / dt,
        vy = (this.y - oy) / dt,
        vz = (this.z - oz) / dt;
      const face = this.st === 1 ? Math.atan2(pl.x - this.x, pl.z - this.z) : Math.atan2(vx, vz),
        d = wrap(face - this.yaw);
      this.yaw += d * Math.min(1, 7 * dt);
      this.roll = damp(this.roll, clamp(-d * 1.5, -0.8, 0.8), 5, dt);
      this.pitch = damp(this.pitch, clamp(-Math.atan2(vy, Math.hypot(vx, vz) + 1), -1, 1), 7, dt);
    }
  }
  touch(p, w) {
    if (this.dead || this.st !== 2) return;
    const dx = p.x - this.x,
      dz = p.z - this.z,
      dy = p.y + p.h / 2 - this.y;
    if (dx * dx + dz * dz > 0.95 || Math.abs(dy) > 0.95) return;
    if ((p.vy < -1 && p.y > this.y - 0.1) || p.diving) {
      this.dead = 0.01;
      w.emit('stomp', this);
      w.spill(this.x, this.y, this.z, 4);
      if (!p.diving) p.bounce(13);
    } else p.hurt(this.vx, this.vz);
  }
}

export class Urchin {
  constructor(o) {
    this.type = 'urchin';
    Object.assign(this, { r: 0.42, ...o });
  }
  join(w) {
    w.add(this);
    return this;
  }
  touch(p) {
    const dx = p.x - this.x,
      dz = p.z - this.z,
      r = this.r + R - 0.06;
    if (dx * dx + dz * dz < r * r && p.y < this.y + 0.62 && p.y + p.h > this.y) p.hurt(dx, dz);
  }
}

export class Lamp {
  constructor(o) {
    this.type = 'lamp';
    Object.assign(this, o);
    this.lit = false;
    this.glow = 0;
  }
  join(w) {
    w.add(this);
    w.checks.push(this);
    return this;
  }
  update(dt) {
    this.glow = damp(this.glow, this.lit ? 1 : 0, 5, dt);
  }
  touch(p, w) {
    if (this.lit || !p.grounded) return;
    const dx = p.x - this.x,
      dz = p.z - this.z;
    if (dx * dx + dz * dz > (this.reach ?? 3.4) ** 2 || Math.abs(p.y - this.y) > 2.2) return;
    for (const c of w.checks) if (c.n < this.n) c.lit = true;
    this.lit = true;
    w.check = {
      x: this.sx ?? this.x,
      y: this.y,
      z: this.sz ?? this.z,
      yaw: this.yaw,
      up: w.tide.up,
      rise: w.tide.y,
    };
    w.emit('lamp', this);
  }
}

export class Feather {
  constructor(o) {
    this.type = 'feather';
    Object.assign(this, o);
    this.got = false;
    this.gt = 0;
  }
  join(w) {
    w.add(this);
    w.feathers.push(this);
    return this;
  }
  update(dt) {
    if (this.got) this.gt += dt;
    if (this.on) {
      const s = this.on.parts[0].s;
      this.x = s.x;
      this.z = s.z;
      this.y = s.y + s.hy + 0.9;
    }
  }
  touch(p, w) {
    if (this.got || this.hidden) return;
    if (Math.hypot(p.x - this.x, p.y + 0.5 - this.y, p.z - this.z) < 1.05) {
      this.got = true;
      w.emit('feather', this);
    }
  }
}

export class Nest {
  constructor(o) {
    this.type = 'nest';
    Object.assign(this, o);
  }
  join(w) {
    w.add(this);
    w.nest = this;
    return this;
  }
  touch(p, w) {
    if (w.done) return;
    if (Math.hypot(p.x - this.x, p.z - this.z) < 1.5 && p.y > this.y - 0.6 && p.y < this.y + 3) {
      w.done = true;
      w.emit('done');
    }
  }
}
