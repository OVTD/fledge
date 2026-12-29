// Controls, camera, screens and the frame loop.
import { Gfx, V3 } from './gfx.js';
import { View } from './view.js';
import { LEVELS, buildLevel, buildFlight } from './levels.js';
import { Sound } from './audio.js';
import { clamp, damp, dampAngle, lerp, wrap, smooth } from './util.js';

const $ = id => document.getElementById(id),
  body = document.body;
const touchFirst = matchMedia('(pointer: coarse)').matches,
  calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const portrait = () => innerWidth < innerHeight;

/* ---------- what is remembered in this browser ---------- */
const KEY = 'fledge.v1';
const save = { places: {}, last: 0, music: 0.8, fx: 1, seen: {} };
try {
  Object.assign(save, JSON.parse(localStorage.getItem(KEY)));
} catch {
  /* start fresh */
}
const store = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    /* private window */
  }
};
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

let gfx,
  world = null,
  view = null,
  state = 'load',
  index = 0,
  busy = false,
  doneFor = 0;
const sound = new Sound();
sound.volumes(save.music, save.fx);

/* ---------- picture size ---------- */
const budget = touchFirst ? 1.25e6 : 2.4e6;
let detail = touchFirst ? 1 : 2,
  scale = 1;
function fit() {
  const W = innerWidth,
    H = innerHeight,
    k = Math.min(devicePixelRatio || 1, 2.5, Math.sqrt(budget / (W * H))) * scale;
  gfx.size(W * k, H * k);
  gfx.cam.fov = portrait() ? 64 : 48;
  gfx.cam.updateProjectionMatrix();
}
// Keep it smooth: give up pixels first, then effects. If that buys no speed the display
// itself is slow, so put everything back.
const pace = { avg: 16, wait: 1.5, before: null, off: false };
function keepPace(ms) {
  if (busy || pace.off || !(state === 'play' || state === 'flight')) return;
  pace.avg += (ms - pace.avg) * 0.05;
  pace.wait -= ms / 1000;
  if (pace.wait > 0) return;
  if (pace.avg < 21.5) {
    if (pace.avg < 18) pace.before = null;
    return;
  }
  const b = (pace.before ??= { ms: pace.avg, scale, detail, tries: 0 });
  if (b.tries >= 2 && pace.avg > b.ms * 0.93) {
    scale = b.scale;
    detail = b.detail;
    pace.off = true;
  } else {
    b.tries++;
    pace.wait = 1.6;
    if (scale > 0.62) scale *= 0.84;
    else if (detail > 0) detail--;
    else pace.off = true;
  }
  gfx.setDetail(detail);
  fit();
}

/* ---------- controls ---------- */
const keys = new Set(),
  input = { x: 0, z: 0, jump: false, held: false, dive: false };
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 },
  drag = { id: null, x: 0, y: 0 },
  tapped = { jump: false, dive: false, held: false };
let mode = touchFirst ? 'touch' : 'keys',
  pads = {},
  pilot = null;
const playing = () => state === 'play' || state === 'flight';
function setMode(m) {
  if (m === mode) return;
  mode = m;
  body.dataset.input = m;
  if (hint) say(hint.text[mode] ?? hint.text);
}

addEventListener('keydown', e => {
  if (e.target.matches?.('input')) return;
  const k = e.code;
  if (playing() && (k === 'Space' || k.startsWith('Arrow'))) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  setMode('keys');
  if (k === 'Escape' || k === 'KeyP') {
    if (state === 'play') pause(true);
    else if (state === 'pause') pause(false);
  }
  if (!playing()) return;
  if (k === 'Space') tapped.jump = true;
  if (['ShiftLeft', 'ShiftRight', 'KeyE', 'KeyJ', 'KeyX'].includes(k)) tapped.dive = true;
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => {
  keys.clear();
  tapped.held = false;
  if (state === 'play' && mode === 'keys') pause(true);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (state !== 'title') sound.start();
    return;
  }
  if (state === 'play') pause(true);
  sound.ctx?.suspend().catch(() => {});
});

$('play').addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse') {
    Object.assign(drag, { id: e.pointerId, x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture(e.pointerId);
    return;
  }
  setMode('touch');
  sound.start();
  if (e.clientX < innerWidth / 2 && stick.id === null) {
    Object.assign(stick, { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 });
    $('stick').style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    $('knob').style.transform = '';
    $('stick').classList.add('on');
  } else if (drag.id === null) Object.assign(drag, { id: e.pointerId, x: e.clientX, y: e.clientY });
});
addEventListener('pointermove', e => {
  if (e.pointerId === stick.id) {
    const dx = e.clientX - stick.ox,
      dy = e.clientY - stick.oy,
      l = Math.hypot(dx, dy) || 1,
      far = Math.min(1, l / 50),
      push = clamp((far - 0.16) / 0.6, 0, 1);
    $('knob').style.transform = `translate(${(dx / l) * far * 50}px, ${(dy / l) * far * 50}px)`;
    stick.x = (dx / l) * push;
    stick.y = (-dy / l) * push;
  } else if (e.pointerId === drag.id) {
    turnCamera(
      (e.clientX - drag.x) * (e.pointerType === 'mouse' ? 0.0052 : 0.0075),
      (e.clientY - drag.y) * (e.pointerType === 'mouse' ? 0.0036 : 0.005),
    );
    drag.x = e.clientX;
    drag.y = e.clientY;
  }
});
function letGo(e) {
  if (e.pointerId === stick.id) {
    stick.id = null;
    stick.x = stick.y = 0;
    $('stick').classList.remove('on');
  }
  if (e.pointerId === drag.id) drag.id = null;
}
addEventListener('pointerup', letGo);
addEventListener('pointercancel', letGo);
function hold(id, down, up = () => {}) {
  const el = $(id),
    release = () => {
      el.classList.remove('on');
      up();
    };
  el.addEventListener('pointerdown', e => {
    e.preventDefault();
    e.stopPropagation();
    setMode('touch');
    sound.start();
    el.classList.add('on');
    el.setPointerCapture(e.pointerId);
    down();
  });
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
}
hold(
  'jump',
  () => {
    tapped.jump = tapped.held = true;
  },
  () => {
    tapped.held = false;
  },
);
hold('dive', () => {
  tapped.dive = true;
});
document.addEventListener('contextmenu', e => {
  if (playing()) e.preventDefault();
});
document.addEventListener(
  'touchmove',
  e => {
    if (playing()) e.preventDefault();
  },
  { passive: false },
);
document.addEventListener('gesturestart', e => e.preventDefault());

function readPad() {
  const g = [...(navigator.getGamepads?.() ?? [])].find(p => p?.connected);
  if (!g) return { x: 0, y: 0, held: false };
  const stickAt = i => {
      const v = g.axes[i] ?? 0;
      return Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82;
    },
    on = i => !!g.buttons[i]?.pressed;
  const x = stickAt(0) + on(15) - on(14),
    y = -stickAt(1) + on(12) - on(13),
    now = { jump: on(0), dive: on(1) || on(2) || on(7), menu: on(9) };
  if (x || y || g.buttons.some(b => b.pressed)) setMode('pad');
  if (stickAt(2) || stickAt(3)) turnCamera(stickAt(2) * 0.045, stickAt(3) * 0.025);
  if (now.jump && !pads.jump) tapped.jump = true;
  if (now.dive && !pads.dive) tapped.dive = true;
  if (now.menu && !pads.menu)
    ({ title: () => go(index), play: () => pause(true), pause: () => pause(false), done: next })[state]?.();
  pads = now;
  return { x, y, held: now.jump };
}
function read() {
  if (pilot) return pilot(input, world);
  const down = (...k) => (k.some(c => keys.has(c)) ? 1 : 0),
    p = readPad();
  let x = down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft') + stick.x + p.x,
    y = down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown') + stick.y + p.y;
  const l = Math.hypot(x, y);
  if (l > 1) {
    x /= l;
    y /= l;
  }
  if (state === 'flight') {
    input.x = x;
    input.z = y;
  } else {
    const s = Math.sin(cam.yaw),
      c = Math.cos(cam.yaw);
    input.x = s * y - c * x;
    input.z = c * y + s * x;
  }
  input.held = tapped.held || p.held || !!down('Space');
  input.jump = tapped.jump;
  input.dive = tapped.dive;
  tapped.jump = tapped.dive = false;
}

/* ---------- camera ----------
   It looks along the level's route by itself. A drag turns it for a while. */
const cam = {
  yaw: Math.PI,
  route: Math.PI,
  turn: 0,
  tilt: 0,
  rest: 0,
  x: 0,
  y: 0,
  z: 0,
  level: 0,
  s: 0,
  pitch: 0,
  dist: 1,
  lift: 0,
  clear: 1,
  shake: 0,
};
function turnCamera(dx, dy) {
  cam.turn -= dx;
  cam.tilt = clamp(cam.tilt + dy, -0.45, 0.6);
  cam.rest = 1.6;
}

function routeAt(d) {
  const R = world.route;
  let i = 0;
  while (i < R.length - 2 && R[i + 1].d < d) i++;
  const a = R[i],
    b = R[Math.min(i + 1, R.length - 1)],
    t = clamp((d - a.d) / Math.max(0.01, b.d - a.d), 0, 1);
  return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), a: a.cam ?? {}, b: b.cam ?? {}, t };
}
function findProgress(everywhere) {
  const R = world.route,
    p = world.player;
  let best = 1e9,
    s = cam.s;
  for (let i = 0; i < R.length - 1; i++) {
    const a = R[i],
      b = R[i + 1];
    if (!everywhere && (b.d < cam.s - 14 || a.d > cam.s + 34)) continue;
    const dx = b.x - a.x,
      dy = b.y - a.y,
      dz = b.z - a.z,
      l = dx * dx + dy * dy + dz * dz || 1;
    const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l, 0, 1);
    const d = (a.x + dx * t - p.x) ** 2 + (a.z + dz * t - p.z) ** 2 + 1.4 * (a.y + dy * t - p.y) ** 2;
    if (d < best) {
      best = d;
      s = a.d + (b.d - a.d) * t;
    }
  }
  cam.s = s;
}
function wanted() {
  const on = routeAt(cam.s + 9),
    back = routeAt(Math.max(0, cam.s - 4)),
    here = routeAt(cam.s),
    { a, b, t } = here;
  const between = (k, none) => lerp(a[k] ?? none, b[k] ?? none, t),
    dx = on.x - back.x,
    dz = on.z - back.z;
  let yaw = Math.hypot(dx, dz) > 0.5 ? Math.atan2(dx, dz) + between('turn', 0) : cam.route;
  if (b.yaw !== undefined && t > 0.4) yaw = b.yaw;
  else if (a.yaw !== undefined) yaw = a.yaw;
  return { yaw, pitch: between('pitch', 0), dist: between('dist', 1) };
}
function snapCamera() {
  const p = world.player;
  findProgress(true);
  const w = wanted();
  Object.assign(cam, {
    route: w.yaw,
    yaw: w.yaw,
    pitch: w.pitch,
    dist: w.dist,
    turn: 0,
    tilt: 0,
    lift: 0,
    x: p.x,
    y: p.y,
    z: p.z,
    level: p.y,
    clear: 1,
  });
}
// Where the camera sits for a given yaw and pitch, before anything gets in the way
function seat(yaw, pitch, D) {
  const c = Math.cos(pitch);
  return [
    cam.x - Math.sin(yaw) * c * D,
    Math.max(cam.y + 1.15 + Math.sin(pitch) * D, world.tide.y + 0.6),
    cam.z - Math.cos(yaw) * c * D,
  ];
}
// How much of the way from the bird's head to that seat is clear, 0 to 1
function clearance(yaw, pitch, D) {
  const p = world.player,
    [x, y, z] = seat(yaw, pitch, D),
    hy = p.y + 0.95,
    n = Math.ceil(Math.hypot(x - p.x, y - hy, z - p.z) / 0.35);
  for (let i = 2; i <= n; i++) {
    const f = i / n;
    if (world.space.solid(lerp(p.x, x, f), lerp(hy, y, f), lerp(p.z, z, f), 0.28))
      return Math.max(0, (i - 1.2) / n);
  }
  return 1;
}
function moveCamera(dt) {
  if (state === 'flight' || state === 'end') return chaseCamera(dt);
  const p = world.player,
    tall = portrait(),
    C = gfx.cam,
    moving = Math.hypot(input.x, input.z) > 0.15;
  findProgress(false);
  const w = wanted();
  cam.rest -= dt;
  if (cam.rest < 0 && moving) {
    cam.turn = damp(cam.turn, 0, 0.9, dt);
    cam.tilt = damp(cam.tilt, 0, 0.9, dt);
  }
  cam.turn = wrap(cam.turn);
  cam.route = dampAngle(cam.route, w.yaw, moving || !p.grounded ? 2.1 : 0.8, dt);
  cam.pitch = damp(cam.pitch, w.pitch, 1.6, dt);
  cam.dist = damp(cam.dist, w.dist, 1.6, dt);
  cam.yaw = cam.route + cam.turn;

  // Follow the ground the bird is on, not every hop
  p.lift = Math.max(0, (p.lift ?? 0) - dt);
  if (p.grounded || p.ref?.dyn || p.lift > 0) cam.level = p.y;
  else if (p.y > cam.level + 3.1) cam.level = p.y - 3.1;
  else if (world.space.floor(p.x, p.z, p.y + 0.3, 0.1) > cam.level + 0.5) cam.level = world.space.fy;
  else if (p.y < cam.level) cam.level = p.y;
  if (p.out <= 0) {
    cam.x = damp(cam.x, p.x + p.vx * 0.14, 9, dt);
    cam.z = damp(cam.z, p.z + p.vz * 0.14, 9, dt);
    cam.y = damp(cam.y, cam.level, p.y < cam.level + 0.1 && !p.grounded ? 9 : 5, dt);
  }

  const D = (tall ? 10.6 : 9.4) * cam.dist,
    high = p.grounded ? 0 : clamp((p.y - world.space.fy) * 0.018, 0, 0.18);
  const pitch = clamp((tall ? 0.36 : 0.28) + cam.pitch + cam.tilt + high, -0.12, 1.25);
  let best = clearance(cam.yaw, pitch + cam.lift, D),
    lift = cam.lift;
  if (best < 0.75)
    for (const e of [0.22, 0.45, 0.7, 0.95]) {
      const r = clearance(cam.yaw, Math.min(1.35, pitch + e), D);
      if (r > best + 0.08) {
        best = r;
        lift = e;
        if (r > 0.92) break;
      }
    }
  else if (cam.lift > 0.02 && clearance(cam.yaw, pitch + cam.lift * 0.4, D) > 0.9) lift = cam.lift * 0.4;
  cam.lift = damp(cam.lift, lift, lift > cam.lift ? 5 : 2.2, dt);
  const angle = Math.min(1.35, pitch + cam.lift),
    room = Math.max(0.28, clearance(cam.yaw, angle, D));
  cam.clear = damp(cam.clear, room, room < cam.clear ? 13 : 2.4, dt);
  cam.shake = damp(cam.shake, 0, 7, dt);

  const [x, y, z] = seat(cam.yaw, angle, D),
    hy = p.y + 0.95,
    f = cam.clear,
    close = 1 - smooth(0.45, 0.95, f),
    t = performance.now() / 1000,
    k = calm ? 0 : cam.shake * 0.08;
  C.position.set(
    lerp(p.x, x, f) + Math.sin(t * 61) * k,
    Math.max(lerp(hy, y, f), world.tide.y + 0.5) + Math.sin(t * 53) * k,
    lerp(p.z, z, f),
  );
  C.lookAt(lerp(cam.x, p.x, close), lerp(cam.y + (tall ? 1.7 : 1.9), hy, close), lerp(cam.z, p.z, close));
}
function chaseCamera(dt) {
  const p = world.player,
    C = gfx.cam,
    f = smooth(0, 4, world.time),
    D = lerp(3.2, portrait() ? 9.5 : 8, f),
    a = lerp(2.2, 0, f);
  cam.x = damp(cam.x, p.x, 5, dt);
  cam.y = damp(cam.y, p.y, 4, dt);
  C.position.set(cam.x * 0.92 + Math.sin(a) * D, cam.y + lerp(0.8, 2.2, f), p.z + Math.cos(a) * D);
  C.up.set(0, 1, 0);
  C.lookAt(lerp(p.x, cam.x, 0.3), lerp(p.y + 0.4, cam.y + 1.1, f), p.z - 6 * f);
  C.rotateZ((p.yaw - Math.PI) * 0.16);
}
// Behind the bird, low, with the way ahead and the lighthouse in view
function titleCamera() {
  const p = world.player,
    C = gfx.cam,
    a = routeAt(9),
    yaw = Math.atan2(a.x - p.x, a.z - p.z),
    s = Math.sin(yaw),
    c = Math.cos(yaw),
    tall = portrait();
  const back = tall ? 4.6 : 4.2,
    side = tall ? 0.5 : 0.2;
  C.position.set(p.x - s * back - c * side, p.y + 1.5, p.z - c * back + s * side);
  C.lookAt(
    p.x + s * 8 + c * (tall ? 0.6 : 3.4),
    p.y + (tall ? 2.5 : 1.7),
    p.z + c * 8 - s * (tall ? 0.6 : 3.4),
  );
}

/* ---------- words ---------- */
// Each line shows once, and goes when the player has done the thing
const HINTS = [
  {
    at: 0,
    id: 'walk',
    when: () => true,
    done: p => Math.hypot(p.x - world.spawn.x, p.z - world.spawn.z) > 2.5,
    text: {
      touch: 'Drag on the left to walk',
      keys: 'Walk with W A S D. Drag to look around',
      pad: 'Left stick to walk',
    },
  },
  {
    at: 0,
    id: 'jump',
    when: p => p.z < -2,
    done: p => !p.grounded && p.vy > 3,
    text: {
      touch: 'Hold Jump to go higher',
      keys: 'Space to jump. Hold it to go higher',
      pad: 'A to jump. Hold it to go higher',
    },
  },
  {
    at: 0,
    id: 'slide',
    when: p => p.z < -27 && p.z > -42,
    done: p => p.sliding,
    text: {
      touch: 'Slide breaks crates',
      keys: 'Shift slides. It breaks crates',
      pad: 'X slides. It breaks crates',
    },
  },
  { at: 0, id: 'flap', when: p => p.z < -34, done: p => p.flapT < 0.3, text: 'Jump again in the air' },
  {
    at: 0,
    id: 'glide',
    when: p => p.z < -43.5,
    done: p => p.gliding && hintAge > 0.6,
    text: 'Hold jump to glide',
  },
  {
    at: 0,
    id: 'bell',
    when: p => p.z < -58 && p.grounded,
    done: () => world.tide.up,
    text: 'Run into the bell',
  },
  {
    at: 1,
    id: 'under',
    when: p => p.x > 4 && p.x < 9 && p.z < -39 && p.z > -43,
    done: p => p.sliding,
    text: 'Slide under the timber',
  },
  { at: 2, id: 'spray', when: p => p.z < -42 && p.y < 6, done: p => p.y > 9, text: 'Hold jump in the spray' },
  { at: 4, id: 'rise', when: p => p.z < 45, done: () => hintAge > 4, text: 'The sea is rising' },
];
let hint = null,
  hintAge = 0,
  sayFor = 0;
function say(text, seconds = 0) {
  $('say').textContent = text;
  $('say').classList.add('on');
  sayFor = seconds;
}
function hush() {
  $('say').classList.remove('on');
  sayFor = 0;
}
function words(dt) {
  const p = world.player;
  hintAge += dt;
  if (sayFor > 0 && (sayFor -= dt) <= 0) {
    if (hint) say(hint.text[mode] ?? hint.text);
    else hush();
  }
  if (hint) {
    const optional = hint.id !== 'walk' && hint.id !== 'jump';
    if (hint.done(p) || (optional && hintAge > 14)) {
      save.seen[hint.id] = 1;
      hint = null;
      store();
      if (sayFor <= 0) hush();
      known();
    }
    return;
  }
  hint = HINTS.find(h => h.at === index && !save.seen[h.id] && h.when(p)) ?? null;
  if (hint) {
    hintAge = 0;
    if (sayFor <= 0) say(hint.text[mode] ?? hint.text);
  }
}
// The button names fade once both have been used
function known() {
  $('play').classList.toggle('known', !!(save.seen.jump && save.seen.slide));
}

const feathers = () => world.feathers.filter(f => f.got || f.had).length;

/* ---------- screens ---------- */
const nextFrames = n =>
  new Promise(ok => {
    const f = () => (n-- > 0 ? requestAnimationFrame(f) : ok());
    f();
  });
const pauseFor = ms => new Promise(ok => setTimeout(ok, ms));
function show(s) {
  state = s;
  body.dataset.state = s;
}
async function fade(change) {
  busy = true;
  body.classList.add('dark');
  await pauseFor(calm ? 30 : 260);
  change();
  await nextFrames(2);
  body.classList.remove('dark');
  busy = false;
}
function load(i, flight = false) {
  view?.dispose();
  index = i;
  world = flight ? buildFlight() : buildLevel(i);
  const had = save.places[world.level.id]?.feathers ?? [];
  world.feathers.forEach((f, j) => {
    f.had = !!had[j];
  });
  view = new View(gfx, world, detail);
  const e = gfx.e,
    root = document.documentElement.style;
  root.setProperty('--ink', e.ui);
  root.setProperty('--paper', e.paper);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', e.paper);
  hint = null;
  hush();
  known();
  world.events.length = 0;
  snapCamera();
  view.update(0.016);
  aimSun();
  gfx.r.compile(gfx.scene, gfx.cam);
}
function go(i) {
  if (busy) return;
  sound.start();
  fade(() => {
    if (i !== index || world.started || world.flight || state !== 'title') load(i);
    else snapCamera();
    world.player.yaw = world.spawn.yaw;
    save.last = i;
    store();
    show('play');
    sound.hush(false);
    sound.play(LEVELS[i].id);
  });
}
function fly() {
  sound.start();
  fade(() => {
    load(5, true);
    show('flight');
    sound.hush(false);
    sound.play('flight');
  });
}
function next() {
  if (index + 1 < LEVELS.length) go(index + 1);
  else fly();
}
function home() {
  if (!busy)
    fade(() => {
      load(save.last);
      title();
    });
}
function pause(on) {
  if (on) {
    if (state !== 'play') return;
    show('pause');
    sound.hush(true);
    $('pausedName').textContent = world.level.name;
    $('resume').focus({ preventScroll: true });
    return;
  }
  show('play');
  sound.start();
  sound.hush(false);
  keys.clear();
  last = performance.now();
}
function title() {
  const p = world.player;
  p.yaw = world.spawn.yaw + 1.85;
  p.y = world.space.floor(p.x, p.z, p.y + 0.4);
  show('title');
  sound.hush(true);
  const list = $('places');
  list.textContent = '';
  LEVELS.forEach((l, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'place-' + l.id;
    b.textContent = l.name;
    b.setAttribute('aria-pressed', i === index);
    b.onclick = () => {
      if (i !== index && !busy) {
        save.last = i;
        store();
        fade(() => {
          load(i);
          title();
        });
      }
    };
    list.append(b);
  });
  const best = save.places[LEVELS[index].id];
  $('record').textContent = best
    ? `${clock(best.time)}, ${best.feathers.filter(Boolean).length} of 3 feathers`
    : '';
}
function finish() {
  const id = world.level.id,
    old = save.places[id],
    fish = world.player.fish,
    got = world.feathers.map(f => !!(f.got || f.had));
  save.places[id] = {
    feathers: got,
    fish: Math.max(old?.fish ?? 0, fish),
    total: world.total,
    time: Math.min(old?.time ?? 1e9, world.time),
  };
  save.last = Math.min(index + 1, LEVELS.length - 1);
  store();
  $('doneName').textContent = world.level.name;
  $('doneText').textContent =
    `${clock(world.time)}, ${fish} of ${world.total} fish, ${feathers()} of 3 feathers`;
  $('next').textContent = index + 1 < LEVELS.length ? LEVELS[index + 1].name : 'Fly';
  show('done');
}
function ending() {
  const all = Object.values(save.places),
    found = all.reduce((n, p) => n + p.feathers.filter(Boolean).length, 0);
  $('endText').textContent =
    `${found} of 15 feathers. Best times add up to ${clock(all.reduce((t, p) => t + p.time, 0))}.`;
  show('end');
}
const restart = () => {
  world.started = true;
  go(index);
};
const on = (id, f) => {
  $(id).onclick = f;
};
on('start', () => go(index));
on('pause', () => pause(true));
on('resume', () => pause(false));
on('again', restart);
on('replay', restart);
on('next', next);
on('quit', home);
on('doneQuit', home);
on('endQuit', home);
on('lamp', () => {
  if (!busy)
    fade(() => {
      world.respawn();
      snapCamera();
      show('play');
      sound.hush(false);
    });
});
for (const id of ['music', 'fx']) {
  $(id).value = save[id];
  $(id).oninput = e => {
    save[id] = +e.target.value;
    sound.start();
    sound.volumes(save.music, save.fx);
    store();
  };
}

/* ---------- frame ---------- */
let last = performance.now(),
  manual = false;
function handleEvents() {
  for (const [name, d] of world.events) {
    view.event(name, d);
    sound.event(name, d);
    if (name === 'washed') setTimeout(() => body.classList.add('dark'), 300);
    if (name === 'respawn') {
      snapCamera();
      body.classList.remove('dark');
    }
    if (name === 'hurt' || name === 'bonk') {
      cam.shake = 1;
      navigator.vibrate?.(30);
    }
    if (name === 'fish') say(`${world.player.fish} fish`, 1.8);
    if (name === 'feather') say(`${feathers()} of 3 feathers`, 2.6);
    if (name === 'done') {
      doneFor = 0;
      hush();
    }
    if (name === 'home') ending();
  }
  world.events.length = 0;
}
// After the end of a level the bird settles in the nest by itself
function settle() {
  const p = world.player,
    n = world.nest,
    dx = n.x - p.x,
    dz = n.z - p.z,
    l = Math.hypot(dx, dz);
  Object.assign(input, {
    x: l > 0.25 ? (dx / l) * 0.4 : 0,
    z: l > 0.25 ? (dz / l) * 0.4 : 0,
    jump: false,
    held: false,
    dive: false,
  });
}
function aimSun() {
  const p = world.player,
    d = gfx.cam.getWorldDirection(new V3()),
    f = state === 'title' ? 4 : 7;
  gfx.aim(p.x + d.x * f, p.y - (world.flight ? 6 : 0), p.z + d.z * f);
}
function ambience() {
  const p = world.player;
  let spout = 0;
  for (const e of world.ents)
    if (e.type === 'geyser' && e.level > 0.2)
      spout = Math.max(spout, 1 - Math.hypot(e.x - p.x, e.z - p.z) / 22);
  const air = world.flight
    ? 0.5
    : p.grounded
      ? 0
      : clamp(Math.hypot(p.vx, p.vy, p.vz) / 24, 0, 1) * (p.gliding ? 1 : 0.6);
  sound.bed({ air, slide: p.sliding && p.grounded ? 1 : 0, tide: clamp(world.tide.v / 1.7, -1, 1), spout });
}
function advance(dt) {
  if (state === 'title') {
    world.t += dt;
    world.stepTide(dt);
    for (const e of world.ents) if (e.type !== 'crab') e.update?.(dt, world);
    world.player.grounded = true;
    world.player.idle += dt;
    view.update(dt);
    titleCamera();
  } else {
    if (world.done && !world.flight) settle();
    else if (playing()) read();
    else Object.assign(input, { x: 0, z: 0, jump: false, held: false, dive: false });
    const n = Math.max(1, Math.ceil(dt * 120 - 0.01));
    for (let i = 0; i < n; i++) {
      world.step(dt / n, input);
      input.jump = input.dive = false;
    }
    handleEvents();
    if (world.done && !world.flight) {
      cam.rest = 1;
      cam.turn += dt * 0.12;
      cam.tilt = damp(cam.tilt, -0.2, 1.2, dt);
      if (state === 'play' && (doneFor += dt) > 2) finish();
    } else if (state === 'play') words(dt);
    else if (state === 'flight' && sayFor > 0 && (sayFor -= dt) <= 0) hush();
    view.update(dt);
    moveCamera(dt);
    ambience();
  }
  aimSun();
  sound.tick();
}
function loop(now) {
  requestAnimationFrame(loop);
  if (manual || document.hidden) return;
  const ms = now - last;
  last = now;
  if (ms > 0 && ms < 200) keepPace(ms);
  const dt = clamp(ms / 1000, 0.001, 0.05);
  if (state === 'pause') sound.tick();
  else advance(dt);
  gfx.render(state === 'pause' ? 0 : dt);
}

function begin() {
  try {
    gfx = new Gfx($('c'));
    gfx.setDetail(detail);
    fit();
    addEventListener('resize', fit);
    load(clamp(save.last, 0, LEVELS.length - 1));
    title();
    requestAnimationFrame(t => {
      last = t;
      body.classList.remove('dark');
      loop(t);
    });
  } catch (e) {
    console.error(e);
    $('fail').style.display = 'flex';
  }
}
body.dataset.input = mode;
begin();

// Open the page with #test at the end of its address to drive it from the console
if (location.hash === '#test')
  window.fledge = {
    cam,
    save,
    LEVELS,
    load,
    show,
    title,
    advance,
    finish,
    fly,
    get gfx() {
      return gfx;
    },
    get w() {
      return world;
    },
    get state() {
      return state;
    },
    manual: v => {
      manual = v;
    },
    pilot: f => {
      pilot = f;
    },
    detail: d => {
      detail = d;
      gfx.setDetail(d);
    },
  };
