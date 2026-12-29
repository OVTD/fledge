// The puffling: run, jump, flap, glide, dive and belly-slide.
import { clamp, damp, wrap, lerp } from './util.js';

export const R = 0.36,
  TALL = 1.05,
  LOW = 0.5,
  STEP = 0.42;
export const RUN = 7.4;
const G_UP = 27,
  G_DOWN = 38,
  V_JUMP = 11,
  V_FLAP = 9.9,
  FALL = 2.5,
  GLIDE_T = 1.3,
  V_SLIDE = 12.6;

export class Player {
  constructor(w) {
    this.w = w;
    this.reset(0, 0, 0, 0);
    this.fish = 0;
  }

  reset(x, y, z, yaw) {
    Object.assign(this, {
      x,
      y,
      z,
      yaw,
      vx: 0,
      vy: 0,
      vz: 0,
      h: TALL,
      grounded: false,
      ref: null,
      mat: 1,
      gx: 0,
      gz: 0,
      groundY: y,
      coy: 0,
      jb: 0,
      db: 0,
      airT: 0,
      flap: 1,
      dives: 1,
      glideT: GLIDE_T,
      gliding: false,
      diving: false,
      sliding: false,
      slideT: 0,
      slideCd: 0,
      rising: false,
      inv: 0,
      stun: 0,
      out: 0,
      grabT: 0,
      pvx: 0,
      pvz: 0,
      pvy: 0,
      stepT: 0,
      speed: 0,
      idle: 0,
      flapT: 9,
      wallT: 0,
      fishHurt: false,
    });
  }

  emit(n, d) {
    this.w.emit(n, d);
  }

  carry(dt) {
    const o = this.ref;
    this.pvx = this.pvy = this.pvz = 0;
    if (!this.grounded || !o || !o.dyn || o.off) return;
    const dx = this.x - o.px,
      dz = this.z - o.pz,
      a = o.yaw - o.pyaw;
    const c = Math.cos(a),
      s = Math.sin(a);
    const nx = o.x + dx * c + dz * s,
      nz = o.z - dx * s + dz * c;
    this.pvx = (nx - this.x) / dt;
    this.pvz = (nz - this.z) / dt;
    this.pvy = (o.y - o.py) / dt;
    this.x = nx;
    this.z = nz;
    this.y += o.y - o.py;
    this.yaw += a;
  }

  step(dt, inp) {
    const w = this.w,
      s = w.space;
    if (this.out > 0) {
      this.out -= dt;
      this.vy -= 6 * dt;
      this.y += Math.max(this.vy, -1.5) * dt * 0.4;
      if (this.out <= 0) w.respawn();
      return;
    }
    this.inv -= dt;
    this.stun -= dt;
    this.slideCd -= dt;
    this.jb -= dt;
    this.db -= dt;
    this.coy -= dt;
    this.grabT -= dt;
    this.flapT += dt;
    this.wallT -= dt;
    this.carry(dt);
    if (inp.jump) this.jb = 0.14;
    if (inp.dive) this.db = 0.14;

    let mx = inp.x,
      mz = inp.z,
      m = Math.hypot(mx, mz);
    if (m > 1) {
      mx /= m;
      mz /= m;
      m = 1;
    }
    if (this.stun > 0) m = mx = mz = 0;
    const ice = this.grounded && this.mat === 3;
    let sp = Math.hypot(this.vx, this.vz);

    // Belly slide
    if (this.sliding) {
      this.slideT += dt;
      const drag = ice ? 1.2 : this.gx || this.gz ? 3 : 8.5;
      let ns = Math.max(0, sp - drag * dt);
      if (sp > 0.1 && m > 0.2) {
        const cur = Math.atan2(this.vx, this.vz),
          want = Math.atan2(mx, mz);
        const a = cur + clamp(wrap(want - cur), -3.2 * dt, 3.2 * dt);
        this.vx = Math.sin(a) * ns;
        this.vz = Math.cos(a) * ns;
      } else if (sp > 0) {
        this.vx *= ns / sp;
        this.vz *= ns / sp;
      }
      if (this.grounded) {
        this.vx -= this.gx * 24 * dt;
        this.vz -= this.gz * 24 * dt;
        sp = Math.hypot(this.vx, this.vz);
        if (sp > 19) {
          this.vx *= 19 / sp;
          this.vz *= 19 / sp;
        }
      }
      const roof = s.ceil(this.x, this.z, this.y + 0.2) - this.y;
      const under = roof < TALL + 0.02;
      if (under && sp < 5) {
        const a = this.yaw;
        this.vx = Math.sin(a) * 5;
        this.vz = Math.cos(a) * 5;
      } else if (sp < 5.4 && this.grounded && !under) this.endSlide();
      if (!this.grounded && this.airT > 0.12 && !under) {
        this.sliding = false;
        this.diving = true;
      }
    } else {
      // Run or steer in the air
      const tx = mx * RUN,
        tz = mz * RUN;
      if (this.grounded) {
        const k = (m > 0.05 ? (ice ? 15 : 62) : ice ? 5 : 52) * dt;
        let dx = tx - this.vx,
          dz = tz - this.vz;
        const d = Math.hypot(dx, dz);
        if (d > k) {
          dx *= k / d;
          dz *= k / d;
        }
        this.vx += dx;
        this.vz += dz;
        if (ice) {
          this.vx -= this.gx * 10 * dt;
          this.vz -= this.gz * 10 * dt;
        }
      } else if (this.diving) {
        if (m > 0.2) {
          this.vx += (mx * V_SLIDE - this.vx) * 1.6 * dt;
          this.vz += (mz * V_SLIDE - this.vz) * 1.6 * dt;
        }
      } else {
        const fast = sp > RUN && this.vx * mx + this.vz * mz > 0;
        const k = (m > 0.05 ? 36 : 9) * dt;
        const lim = fast ? Math.max(RUN, sp - 5 * dt) : RUN;
        let dx = mx * lim - this.vx,
          dz = mz * lim - this.vz;
        const d = Math.hypot(dx, dz);
        if (d > k) {
          dx *= k / d;
          dz *= k / d;
        }
        this.vx += dx;
        this.vz += dz;
      }
    }
    sp = Math.hypot(this.vx, this.vz);

    // Jump, flap, dive
    if (this.jb > 0 && this.stun <= 0) {
      if (this.grounded || this.coy > 0) {
        const roof = s.ceil(this.x, this.z, this.y + 0.2) - this.y;
        if (roof > TALL + 0.25) {
          const long = this.sliding;
          this.vy = (long ? 10.2 : V_JUMP) + Math.max(0, this.pvy);
          if (long) {
            const a = Math.atan2(this.vx, this.vz),
              v = Math.max(sp, 11.5);
            this.vx = Math.sin(a) * v;
            this.vz = Math.cos(a) * v;
          }
          this.vx += this.pvx;
          this.vz += this.pvz;
          this.leave();
          this.jb = 0;
          this.rising = true;
          this.sliding = false;
          this.diving = false;
          this.emit('jump', { long });
        }
      } else if (this.flap > 0) {
        this.flap--;
        this.vy = Math.max(V_FLAP, this.vy);
        this.jb = 0;
        this.rising = true;
        this.diving = false;
        this.flapT = 0;
        this.emit('flap');
      }
    }
    if (this.db > 0 && this.stun <= 0) {
      const a = m > 0.2 ? Math.atan2(mx, mz) : this.yaw;
      if (this.grounded && !this.sliding && this.slideCd <= 0) {
        const v = Math.max(V_SLIDE, sp);
        this.vx = Math.sin(a) * v;
        this.vz = Math.cos(a) * v;
        this.yaw = a;
        this.sliding = true;
        this.slideT = 0;
        this.db = 0;
        this.emit('slide');
      } else if (!this.grounded && this.dives > 0) {
        this.dives--;
        this.diving = true;
        this.rising = false;
        this.db = 0;
        this.yaw = a;
        const v = Math.max(V_SLIDE, sp);
        this.vx = Math.sin(a) * v;
        this.vz = Math.cos(a) * v;
        this.vy = 4;
        this.emit('dive');
      }
    }

    // Gravity and gliding
    this.gliding = false;
    if (!this.grounded) {
      this.airT += dt;
      let g = this.vy > 0 ? G_UP : G_DOWN;
      if (this.rising && this.vy > 0 && !inp.held) g *= 2.1;
      if (Math.abs(this.vy) < 1.6 && inp.held && !this.diving) g *= 0.6;
      if (this.diving) g = 34;
      this.vy -= g * dt;
      if (this.vy < 0) this.rising = false;
      if (inp.held && this.vy < 0 && !this.diving && this.glideT > 0 && this.airT > 0.2) {
        this.gliding = true;
        this.glideT -= dt;
        if (this.vy < -FALL) this.vy = damp(this.vy, -FALL, 16, dt);
      }
      if (this.vy < -23) this.vy = -23;
    }

    this.h = this.sliding || this.diving ? LOW : TALL;
    // Move across the ground
    const oy = this.y;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const stepUp = this.grounded ? STEP : 0.34;
    if (s.push(this, R, this.y + stepUp, this.y + this.h)) {
      const l = Math.hypot(s.nx, s.nz) || 1,
        nx = s.nx / l,
        nz = s.nz / l,
        into = this.vx * nx + this.vz * nz;
      if (into < 0) {
        this.vx -= nx * into;
        this.vz -= nz * into;
      }
      if (into < -9 && (this.sliding || this.diving)) {
        this.vx = nx * 4;
        this.vz = nz * 4;
        if (this.sliding) this.endSlide();
        this.diving = false;
        this.emit('bonk');
      }
      this.wallT = 0.1;
      // Scramble over an edge that was only just missed
      const lift = s.top - this.y;
      if (
        !this.grounded &&
        this.grabT <= 0 &&
        lift < 0.98 &&
        lift > 0 &&
        this.vy < 4 &&
        this.vy > -12 &&
        m > 0.3 &&
        mx * nx + mz * nz < -0.25 &&
        s.ceil(this.x - nx * 0.5, this.z - nz * 0.5, s.top + 0.05) > s.top + TALL
      ) {
        this.vy = Math.sqrt(2 * G_UP * (lift + 0.18));
        this.rising = false;
        this.grabT = 0.4;
        this.flapT = 0;
        this.diving = false;
        this.emit('scramble');
      }
    }

    // Move up or down
    this.y += this.vy * dt;
    if (this.vy > 0) {
      const c = s.ceil(this.x, this.z, oy + this.h - 0.15);
      if (this.y + this.h > c) {
        this.y = Math.max(oy - 0.3, c - this.h);
        this.vy = -0.5;
      }
    }
    if (this.vy <= 0) {
      const f = s.floor(this.x, this.z, oy + stepUp);
      const snap = this.grounded ? 0.45 + (this.sliding ? 0.25 : 0) : 0;
      if (f > -1e8 && this.y <= f + snap) {
        const impact = -this.vy,
          was = this.grounded,
          up = f - oy;
        this.y = f;
        this.vy = 0;
        this.groundY = f;
        this.ref = s.fref;
        this.mat = s.fmat;
        const o = s.fref;
        this.gx = o ? o.sx * o.c + o.sz * o.s : 0;
        this.gz = o ? -o.sx * o.s + o.sz * o.c : 0;
        if (o && o.float) this.gx = this.gz = 0;
        if (!was) this.land(impact);
        else if (Math.abs(up) > 0.05) this.emit('step', up);
        this.grounded = true;
      } else if (this.grounded) {
        this.leave();
        this.coy = this.sliding ? 0.14 : 0.11;
      }
    }

    // Facing and footsteps
    sp = this.speed = Math.hypot(this.vx, this.vz);
    if (this.sliding || this.diving) {
      if (sp > 1) this.yaw = Math.atan2(this.vx, this.vz);
    } else if (m > 0.05)
      this.yaw += clamp(wrap(Math.atan2(mx, mz) - this.yaw) * Math.min(1, 18 * dt), -14 * dt, 14 * dt);
    if (this.grounded && !this.sliding && sp > 1) {
      this.stepT += sp * dt;
      if (this.stepT > 1.15) {
        this.stepT = 0;
        this.emit('foot', this.mat);
      }
    }
    this.idle = this.grounded && sp < 0.3 ? this.idle + dt : 0;
  }

  leave() {
    this.grounded = false;
    this.ref = null;
    this.coy = 0;
    this.airT = 0;
    this.gx = this.gz = 0;
  }
  refill() {
    this.flap = 1;
    this.dives = 1;
    this.glideT = GLIDE_T;
  }
  land(impact) {
    this.refill();
    this.airT = 0;
    this.rising = false;
    if (this.diving) {
      this.diving = false;
      this.sliding = true;
      this.slideT = 0;
      this.emit('slide');
    }
    this.emit('land', impact);
  }
  endSlide() {
    this.sliding = false;
    this.slideCd = 0.25;
  }

  bounce(v) {
    this.vy = v;
    this.leave();
    this.refill();
    this.rising = false;
    this.sliding = this.diving = false;
  }

  hurt(dx, dz) {
    if (this.inv > 0 || this.out > 0) return false;
    const l = Math.hypot(dx, dz) || 1;
    this.vx = (dx / l) * 8;
    this.vz = (dz / l) * 8;
    this.vy = 7.5;
    this.leave();
    this.sliding = this.diving = false;
    this.inv = 1.8;
    this.stun = 0.35;
    this.fishHurt = true;
    this.w.dropFish();
    return true;
  }
  wash() {
    if (this.out > 0) return;
    this.out = 0.75;
    this.vx = this.vz = 0;
    this.vy = 0;
    this.sliding = this.diving = this.gliding = false;
    this.grounded = false;
  }
}
