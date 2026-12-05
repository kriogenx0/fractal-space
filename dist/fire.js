// MIT License — Copyright (c) 2026 Alex Vaos. See LICENSE.txt.
// Fire, ported from the flame renderer of Alex's game Killcraft (render3d/burn3d.ts) to raw WebGL.
// Flames are camera-facing point sprites shaded in the fragment shader: a flickering tongue whose
// edge is eaten by scrolling noise, white-yellow at the core cooling to orange and deep red at the
// tips. Embers twinkle on the hot air, a soft glow lights the ground, and smoke starts lit orange
// from below before it darkens and billows. One fixed particle pool, drawn in two draw calls.
const CAP = 2400;
export const FIRE_KINDS = { FLAME: 0, SMOKE: 1, BLACK: 2, EMBER: 5, GLOW: 6 };
const { FLAME, SMOKE, BLACK, EMBER, GLOW } = FIRE_KINDS;
const isFlame = k => k === FLAME || k === EMBER || k === GLOW;
// Killcraft's plain fire, the Dragon's hotter red and the Phoenix's gold, plus two stranger fires.
// hue: a color matrix (column-major) applied after the blackbody ramp; the strange fires swap channels so
// white-hot cores stay white while the cooler edges turn green or blue.
const SAME = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const FIRE_TINTS = [
  { name: 'Campfire', rgb: [1, 0.62, 0.3], hue: SAME },
  { name: 'Dragonfire', rgb: [1, 0.42, 0.2], hue: SAME },
  { name: 'Phoenix gold', rgb: [1, 0.8, 0.38], hue: SAME },
  { name: 'Witchfire', rgb: [1, 0.62, 0.3], hue: [0, 0.72, 0, 0.1, 0.1, 0.55, 0.75, 0.15, 0.1] },
  { name: 'Spirit flame', rgb: [1, 0.62, 0.3], hue: [0, 0, 1, 0, 1, 0, 1, 0, 0] }
];
export const tintOf = palette => FIRE_TINTS[((palette % FIRE_TINTS.length) + FIRE_TINTS.length) % FIRE_TINTS.length];
/** Apply a tint's color matrix to an rgb triple. */
export function hued(tint, [r, g, b]) { const m = tint.hue; return [m[0] * r + m[3] * g + m[6] * b, m[1] * r + m[4] * g + m[7] * b, m[2] * r + m[5] * g + m[8] * b]; }
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
function hash(a, b) { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }

/** Where the bonfire burns: a seeded ring of hotspots, like the logs of a pyre. */
export function fireHotspots(seed = 1, n = 7) {
  const spots = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n + hash(seed, k) * 0.12) * Math.PI * 2, r = k === 0 ? 0 : 0.18 + hash(k, seed * 1.7) * 0.32;
    spots.push([Math.cos(a) * r, 0.04 + hash(seed * 2.3, k + 0.5) * 0.22, Math.sin(a) * r]);
  }
  return spots;
}

/** The particle simulation, independent of WebGL so it can be tested on its own. */
export function createFireSim() {
  const px = new Float32Array(CAP), py = new Float32Array(CAP), pz = new Float32Array(CAP);
  const vx = new Float32Array(CAP), vy = new Float32Array(CAP), vz = new Float32Array(CAP);
  const age = new Float32Array(CAP), life = new Float32Array(CAP), base = new Float32Array(CAP), seed = new Float32Array(CAP);
  const kind = new Uint8Array(CAP);
  const sim = { count: 0, time: 0, debt: 0, glowDebt: 0, flights: [], patches: [], spots: fireHotspots(1), spotSeed: 1 };

  function emit(k, x, y, z, s, life0 = 0) {
    if (sim.count >= CAP) return -1;
    const i = sim.count++, r = Math.random;
    px[i] = x + (r() - 0.5) * 0.12; py[i] = y; pz[i] = z + (r() - 0.5) * 0.12;
    vx[i] = (r() - 0.5) * 0.15; vz[i] = (r() - 0.5) * 0.15;
    age[i] = 0; seed[i] = r();
    if (k === FLAME) { vy[i] = 0.55 + r() * 0.5; life[i] = 0.4 + r() * 0.35; }
    else if (k === EMBER) { vx[i] = (r() - 0.5) * 0.5; vz[i] = (r() - 0.5) * 0.5; vy[i] = 0.6 + r() * 0.9; life[i] = 1 + r() * 1.4; }
    else if (k === GLOW) { vx[i] = vz[i] = vy[i] = 0; life[i] = 0.18 + r() * 0.12; }
    else { vx[i] += 0.12; vz[i] += 0.05; vy[i] = 0.45 + r() * 0.3; life[i] = 2.2 + r() * 1.6; }
    if (life0) life[i] = life0 * (0.8 + r() * 0.4);
    base[i] = s * (0.7 + r() * 0.6);
    kind[i] = k;
    return i;
  }

  /** A fire shot bursts where it lands: a ball of flame, embers flung out, smoke rolling up. */
  function landed(x, y, z, r = 0.55) {
    const n = 40;
    emit(GLOW, x, y + 0.2, z, r * 5, 0.45);
    for (let j = 0; j < n; j++) {
      const a = Math.random() * 6.283, d = Math.random() * r * 0.7;
      const i = emit(FLAME, x + Math.cos(a) * d * 0.3, y, z + Math.sin(a) * d * 0.3, r * (0.5 + Math.random() * 0.6) + 0.15, 0.45 + Math.random() * 0.4);
      if (i >= 0) { const v = 0.6 + Math.random() * 1.6; vx[i] = Math.cos(a) * v * r; vz[i] = Math.sin(a) * v * r; vy[i] = 0.4 + Math.random() * 0.9; }
    }
    for (let j = n * 0.5; j > 0; j--) {
      const i = emit(EMBER, x, y + 0.1, z, 0.05);
      if (i >= 0) { const a = Math.random() * 6.283, v = 0.8 + Math.random() * 2.2; vx[i] = Math.cos(a) * v; vz[i] = Math.sin(a) * v; vy[i] = 1 + Math.random() * 2.5; }
    }
    for (let j = n * 0.25; j > 0; j--) emit(SMOKE, x + (Math.random() - 0.5) * r, y + 0.6 + Math.random() * 0.4, z + (Math.random() - 0.5) * r, r + 0.25, 1.6);
    sim.patches.push({ x, z, left: 1 });
  }

  /** Launch a fireball on a high arc from beyond the fire, landing somewhere near it. */
  function throwFireball() {
    const a = Math.random() * 6.283, d = 0.9 + Math.random() * 1.3, from = a + Math.PI + (Math.random() - 0.5);
    sim.flights.push({ x0: Math.cos(from) * 7, z0: Math.sin(from) * 7, x1: Math.cos(a) * d, z1: Math.sin(a) * d, t: 0, last: null });
  }

  /** The fireball in flight: a knot of hot flame at its head and a stream of fire and smoke behind it. */
  function inFlight(f, dt) {
    f.t = Math.min(1, f.t + dt / 1.2);
    const t = f.t, x = f.x0 + (f.x1 - f.x0) * t, z = f.z0 + (f.z1 - f.z0) * t, y = 0.15 + 4.5 * t * (1 - t) * 1.6 + (1 - t) * 0.5;
    const last = f.last, dx = last ? x - last[0] : 0, dy = last ? y - last[1] : 0, dz = last ? z - last[2] : 0, len = Math.hypot(dx, dy, dz), size = 0.34;
    for (let j = 0; j < 2; j++) { const i = emit(FLAME, x, y - size * 0.25, z, size * 1.1, 0.16); if (i >= 0) vy[i] = 0.4; }
    emit(GLOW, x, y, z, size * 4, 0.12);
    const n = Math.min(60, Math.round(len * 30 + Math.random()));
    for (let j = 0; j < n; j++) {
      const s = Math.random(), ax = x - dx * s, ay = y - dy * s, az = z - dz * s;
      emit(FLAME, ax, ay - size * 0.3, az, size * (0.55 + (1 - s) * 0.4), 0.3);
      if (Math.random() < 0.12) emit(EMBER, ax, ay, az, 0.04);
    }
    for (let j = Math.min(10, Math.round(len * 3 + Math.random() * 0.6)); j > 0; j--) { const s = Math.random(); emit(BLACK, x - dx * s, y - dy * s + size * 0.3, z - dz * s, size * 1.4, 1.4); }
    f.last = [x, y, z];
    return t >= 1;
  }

  /** Advance the fire by dt seconds. heat scales the blaze; wind pushes flames, embers and smoke sideways. */
  function step(dt, { heat = 1, wind = 0, seed: spotSeed = 1 } = {}) {
    if (!(dt > 0)) return;
    if (spotSeed !== sim.spotSeed) { sim.spotSeed = spotSeed; sim.spots = fireHotspots(spotSeed); }
    sim.time += dt;
    // the bonfire, burning like one of Killcraft's blazing buildings, spread over its hotspots
    const h = clamp(heat, 0, 3), flameRate = 160 * h, smokeRate = 10 + 10 * h, total = flameRate + smokeRate;
    let d = sim.debt + dt;
    const stepT = 1 / total;
    while (d >= stepT) {
      d -= stepT;
      const [x, y, z] = sim.spots[(Math.random() * sim.spots.length) | 0];
      if (Math.random() * total < flameRate) {
        const r = Math.random();
        if (r < 0.06) emit(EMBER, x, y + 0.1, z, 0.05);
        else emit(FLAME, x, y, z, 0.42 + h * 0.22, 0.55 + h * 0.08);
      } else emit(BLACK, x, y + 0.55 + h * 0.25, z, 0.38 + h * 0.14);
    }
    sim.debt = Math.min(d, 0.25);
    // the light it throws: a steady number of glows that grow with the fire, so heat doesn't wash out to white
    for (sim.glowDebt += dt * 14 * Math.min(1, h * 2); sim.glowDebt >= 1; sim.glowDebt--) {
      const [x, y, z] = sim.spots[(Math.random() * sim.spots.length) | 0];
      emit(GLOW, x, y + 0.1, z, 1.5 + h * 0.7);
    }
    // where fireballs landed, the ground keeps burning for a few seconds
    for (const p of sim.patches) {
      p.left -= dt / 4;
      const rate = 40 * Math.max(0, p.left);
      for (let n = Math.floor(rate * dt + Math.random()); n > 0; n--) {
        const a = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * 0.25, x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr, q = Math.random();
        if (q < 0.08) emit(EMBER, x, 0.1, z, 0.05);
        else if (q < 0.16) emit(BLACK, x, 0.5 + p.left * 0.4, z, 0.4, 2);
        else if (q < 0.25) emit(GLOW, x, 0.1, z, 1.1);
        else emit(FLAME, x, 0.02, z, 0.18 + 0.2 * p.left, 0.5);
      }
    }
    sim.patches = sim.patches.filter(p => p.left > 0);
    sim.flights = sim.flights.filter(f => { if (!inFlight(f, dt)) return true; landed(f.x1, 0.05, f.z1); return false; });
    const w = clamp(wind, -4, 4);
    for (let i = 0; i < sim.count; i++) {
      age[i] += dt;
      if (age[i] >= life[i]) { // swap-remove
        const j = --sim.count;
        px[i] = px[j]; py[i] = py[j]; pz[i] = pz[j]; vx[i] = vx[j]; vy[i] = vy[j]; vz[i] = vz[j];
        age[i] = age[j]; life[i] = life[j]; base[i] = base[j]; kind[i] = kind[j]; seed[i] = seed[j];
        i--;
        continue;
      }
      px[i] += vx[i] * dt; py[i] += vy[i] * dt; pz[i] += vz[i] * dt;
      const k = kind[i];
      if (k === FLAME) { const drag = 1 - 3 * dt; vx[i] = vx[i] * drag + w * 1.6 * dt; vz[i] *= drag; vy[i] += 0.9 * dt; } // flung flames slow, then rise
      else if (k === EMBER) { // embers ride the hot air, swirling
        vx[i] = vx[i] * (1 - 1.2 * dt) + (Math.random() - 0.5) * 3 * dt + (0.08 + w * 0.9) * dt;
        vz[i] = vz[i] * (1 - 1.2 * dt) + (Math.random() - 0.5) * 3 * dt;
        vy[i] = vy[i] * (1 - 1.5 * dt) + 0.5 * dt;
      } else if (k !== GLOW) { vx[i] += (0.05 + w * 0.5) * dt; vy[i] *= 1 - 0.25 * dt; } // smoke drifts downwind and slows
    }
  }

  /** Write the sprites into the two pools' attribute arrays (flames, smoke). */
  function fill(flames, smoke, tint = 0) {
    const tn = tintOf(tint), t = tn.rgb, lit = hued(tn, [0.55, 0.2, 0]);
    flames.n = smoke.n = 0;
    for (let i = 0; i < sim.count; i++) {
      const k = age[i] / life[i], kd = kind[i], p = isFlame(kd) ? flames : smoke, n = p.n++;
      p.pos[n * 3] = px[i]; p.pos[n * 3 + 1] = py[i]; p.pos[n * 3 + 2] = pz[i];
      let r, g, b, a, s;
      if (kd === FLAME) { [r, g, b] = t; a = Math.min(1, k * 8) * (1 - k * k); s = base[i] * (0.75 + k * 0.5 - k * k * 0.6); } // swells, then gutters out
      else if (kd === EMBER) { r = t[0]; g = t[1] * 0.97; b = t[2] * 0.67; a = (1 - k) * (k > 0.7 ? 0.6 : 1); s = base[i]; }
      else if (kd === GLOW) { r = t[0] * 0.9; g = t[1] * 0.55; b = t[2] * 0.35; a = Math.min(1, Math.sin(k * Math.PI) * 0.9 * (0.8 + hash(i, sim.time) * 0.4)); s = base[i]; }
      else {
        // fire's smoke starts lit by the flames below, then cools to soot; plain smoke stays grey
        const gr = kd === BLACK ? 0.16 + k * 0.18 : 0.45 + k * 0.15, glow = kd === BLACK ? Math.max(0, 1 - k * 5) : 0;
        r = gr + glow * lit[0]; g = gr + glow * lit[1]; b = gr * 0.96 + glow * lit[2];
        a = Math.min(1, k * 6) * (1 - k) * 0.42; s = base[i] * (1 + k * 2.2);
      }
      p.col[n * 4] = r; p.col[n * 4 + 1] = g; p.col[n * 4 + 2] = b; p.col[n * 4 + 3] = a;
      p.misc[n * 4] = kd === EMBER ? 1 : kd === GLOW ? 2 : 0; p.misc[n * 4 + 1] = seed[i]; p.misc[n * 4 + 2] = k;
      p.size[n] = s;
    }
  }
  return { sim, emit, step, fill, throwFireball, landed, cap: CAP };
}

/** How far (in sprite widths) a flame's tip leans on screen for a wind along world +x, seen through this view. */
export function flameLean(wind, view) { return clamp(wind, -4, 4) * 0.075 * view[0]; }

export function makePool() { return { pos: new Float32Array(CAP * 3), col: new Float32Array(CAP * 4), size: new Float32Array(CAP), misc: new Float32Array(CAP * 4), n: 0 }; }

/** Orbit camera round the fire: view and projection matrices (column-major), and the eye. */
export function fireCamera(state, width, height) {
  const pitch = clamp(state.pitch, 0.04, 1.1), dist = 5 / clamp(state.zoom, 0.4, 2.4), target = [0, 0.95, 0];
  const eye = [target[0] + dist * Math.cos(pitch) * Math.sin(state.yaw), target[1] + dist * Math.sin(pitch), target[2] + dist * Math.cos(pitch) * Math.cos(state.yaw)];
  let fx = target[0] - eye[0], fy = target[1] - eye[1], fz = target[2] - eye[2]; const fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
  let sx = fy * 0 - fz * 1, sy = fz * 0 - fx * 0, sz = fx * 1 - fy * 0; const sl = Math.hypot(sx, sy, sz); sx /= sl; sy /= sl; sz /= sl;
  const ux = sy * fz - sz * fy, uy = sz * fx - sx * fz, uz = sx * fy - sy * fx;
  const view = [sx, ux, -fx, 0, sy, uy, -fy, 0, sz, uz, -fz, 0, -(sx * eye[0] + sy * eye[1] + sz * eye[2]), -(ux * eye[0] + uy * eye[1] + uz * eye[2]), fx * eye[0] + fy * eye[1] + fz * eye[2], 1];
  const aspect = width / Math.max(1, height), fov = (width < height ? 62 : 45) * Math.PI / 180, f = 1 / Math.tan(fov / 2), near = 0.05, far = 100;
  const proj = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
  return { view, proj, eye };
}

const HEADER = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;
const VERT = `
  attribute vec3 position; attribute vec4 aColor; attribute float aSize; attribute vec4 aMisc;
  uniform mat4 uView, uProj; uniform float uScale, uMaxSize;
  varying vec4 vColor; varying vec4 vMisc;
  void main() {
    vColor = aColor; vMisc = aMisc;
    vec4 mv = uView * vec4(position, 1.0);
    gl_PointSize = min(aSize * uScale / max(0.05, -mv.z), uMaxSize);
    gl_Position = uProj * mv;
  }`;
const NOISE = `
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
  }`;
// Killcraft's flame shader, unchanged in substance. vMisc: x = shape (0 flame, 1 ember, 2 glow), y = seed, z = age 0..1
const FLAME_FRAG = HEADER + `
  uniform float uTime, uLean; uniform mat3 uHue;
  varying vec4 vColor; varying vec4 vMisc;
  ${NOISE}
  void main() {
    vec2 uv = gl_PointCoord - 0.5; uv.y = -uv.y;
    float seed = vMisc.y, k = vMisc.z;
    if (vMisc.x > 1.5) { // glow: the light a fire throws on what's round it
      float g = exp(-dot(uv, uv) * 14.0) * smoothstep(0.5, 0.38, length(uv));
      gl_FragColor = vec4(uHue * vColor.rgb * g * vColor.a, 0.0);
      return;
    }
    if (vMisc.x > 0.5) { // ember: a hot spark that twinkles
      float g = exp(-dot(uv, uv) * 60.0), tw = 0.55 + 0.45 * sin(uTime * 23.0 + seed * 61.0);
      gl_FragColor = vec4(uHue * vColor.rgb * g * tw * vColor.a * 2.2, 0.0);
      return;
    }
    // a tongue of flame: noise scrolls up through it, bending the tip and tearing ragged edges
    float t = uTime * 2.2 + seed * 13.0;
    float n = noise(vec2(uv.x * 3.5 + seed * 7.0, uv.y * 3.0 - t * 1.7)) * 0.65
            + noise(vec2(uv.x * 7.5 - seed * 3.0, uv.y * 6.5 - t * 3.1)) * 0.35;
    float up = clamp(uv.y + 0.5, 0.0, 1.0);
    vec2 p = uv;
    p.x += (n - 0.5) * 0.34 * up + sin(t * 1.3 + uv.y * 5.0) * 0.04 * up;
    // wind bends the tongue: the base stays put and the tip is swept downwind, more as it ages
    p.x -= uLean * up * up * (0.7 + 0.6 * k);
    // a teardrop: round at the base, drawn up to a point
    float wid = mix(0.34, 0.06, smoothstep(-0.25, 0.48, p.y));
    float d = length(vec2(p.x / wid, (p.y + 0.12) / (p.y < -0.12 ? 0.3 : 0.62)));
    float heat = (1.0 - d) * 1.3 - (n - 0.5) * 0.9 - k * 0.3;
    if (heat <= 0.0) discard;
    // blackbody ramp: deep red, then orange and yellow, then white at the hottest core
    vec3 c = clamp(vec3(heat * 2.4, heat * 2.4 - 0.75, heat * 2.4 - 1.7), 0.0, 1.0);
    c = mix(c, c * vColor.rgb * 1.6, 0.55);
    float a = smoothstep(0.0, 0.22, heat) * vColor.a;
    // mostly light, a little body: overlapping flames build up but don't wash out to white
    gl_FragColor = vec4(uHue * c * a * 1.35, a * 0.2);
  }`;
const SMOKE_FRAG = HEADER + `
  uniform float uTime;
  varying vec4 vColor; varying vec4 vMisc;
  ${NOISE}
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float seed = vMisc.y, r = seed * 6.283;
    vec2 q = mat2(cos(r), -sin(r), sin(r), cos(r)) * uv;
    float n = noise(q * 3.2 + seed * 17.0 + vec2(0.0, uTime * 0.25)) * 0.6 + noise(q * 7.0 - seed * 5.0) * 0.4;
    float d = length(uv) * 2.0 + (n - 0.5) * 0.7;
    float a = smoothstep(1.0, 0.25, d) * smoothstep(0.5, 0.36, length(uv)) * vColor.a;
    if (a < 0.004) discard;
    // billows: lighter on the bulges, darker in the folds
    gl_FragColor = vec4(vColor.rgb * (0.72 + n * 0.55), a);
  }`;
// The ground: dark earth, lit warm near the fire and fading into the night.
const GROUND_VERT = `
  attribute vec3 position; uniform mat4 uView, uProj; varying vec2 vXZ;
  void main() { vXZ = position.xz; gl_Position = uProj * uView * vec4(position, 1.0); }`;
const GROUND_FRAG = HEADER + `
  uniform vec3 uTint; uniform mat3 uHue; uniform float uLight, uTime; uniform vec3 uSky;
  varying vec2 vXZ;
  ${NOISE}
  void main() {
    float r = length(vXZ), grain = noise(vXZ * 9.0) * 0.5 + noise(vXZ * 2.3) * 0.5;
    vec3 earth = vec3(0.05, 0.04, 0.035) * (0.7 + grain * 0.6);
    float light = uLight * exp(-r * r * 0.22) * (0.9 + 0.1 * sin(uTime * 13.0 + r * 3.0));
    float ash = smoothstep(0.85, 0.2, r) * (0.5 + 0.5 * grain);
    vec3 c = earth * (1.0 - ash * 0.6) + uHue * (uTint * vec3(1.0, 0.62, 0.38)) * light * (0.55 + grain * 0.3);
    gl_FragColor = vec4(mix(c, uSky, smoothstep(5.0, 16.0, r)), 1.0);
  }`;

export function createFireScene(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: true });
  if (!gl || typeof gl.createShader !== 'function') throw new Error('WebGL is unavailable.');
  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'Shader failed to compile.');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'Shader failed to link.');
    return p;
  }
  const maxSize = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)?.[1] ?? 64;
  const sprites = [FLAME_FRAG, SMOKE_FRAG].map(fs => {
    const prog = program(VERT, fs), pool = makePool(), buffers = {};
    for (const [name, size] of [['position', 3], ['aColor', 4], ['aSize', 1], ['aMisc', 4]]) {
      const b = gl.createBuffer(), data = { position: pool.pos, aColor: pool.col, aSize: pool.size, aMisc: pool.misc }[name];
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
      buffers[name] = { b, data, size, loc: gl.getAttribLocation(prog, name) };
    }
    const u = name => gl.getUniformLocation(prog, name);
    return { prog, pool, buffers, uView: u('uView'), uProj: u('uProj'), uScale: u('uScale'), uMax: u('uMaxSize'), uTime: u('uTime'), uHue: u('uHue'), uLean: u('uLean') };
  });
  const [flames, smoke] = sprites;
  const groundProg = program(GROUND_VERT, GROUND_FRAG), groundBuf = gl.createBuffer(), G = 18;
  gl.bindBuffer(gl.ARRAY_BUFFER, groundBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-G, 0, -G, G, 0, -G, -G, 0, G, G, 0, G]), gl.STATIC_DRAW);
  const gu = name => gl.getUniformLocation(groundProg, name), gPos = gl.getAttribLocation(groundProg, 'position');
  const sky = [0.027, 0.024, 0.04];

  const fire = createFireSim();
  // reduced motion and the first frame show a fire that is already burning
  for (let i = 0; i < 150; i++) fire.step(1 / 60);
  let lean = null; // the wind the flames lean in, eased so a gust bends them rather than snapping them
  const params = state => ({ heat: state.a, wind: state.b + state.pointer[0] * 1.2, seed: state.seed });

  function drawPool(sp, cam, scale, tint) {
    const n = sp.pool.n;
    if (!n) return;
    gl.useProgram(sp.prog);
    gl.uniformMatrix4fv(sp.uView, false, cam.view); gl.uniformMatrix4fv(sp.uProj, false, cam.proj);
    gl.uniform1f(sp.uScale, scale); gl.uniform1f(sp.uMax, maxSize); gl.uniform1f(sp.uTime, fire.sim.time); if (sp.uHue) gl.uniformMatrix3fv(sp.uHue, false, tint.hue);
    // the wind blows along world +x; lean by how much of that shows sideways on screen
    if (sp.uLean) gl.uniform1f(sp.uLean, flameLean(lean, cam.view));
    for (const a of Object.values(sp.buffers)) {
      if (a.loc < 0) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, a.b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, a.data.subarray(0, n * a.size));
      gl.enableVertexAttribArray(a.loc); gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, 0, 0);
    }
    gl.drawArrays(gl.POINTS, 0, n);
    for (const a of Object.values(sp.buffers)) if (a.loc >= 0) gl.disableVertexAttribArray(a.loc);
  }

  function draw(state) {
    const W = canvas.width, H = canvas.height, cam = fireCamera(state, W, H), tint = tintOf(state.palette);
    gl.viewport(0, 0, W, H);
    gl.clearColor(sky[0], sky[1], sky[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    // the ground
    gl.useProgram(groundProg);
    gl.uniformMatrix4fv(gu('uView'), false, cam.view); gl.uniformMatrix4fv(gu('uProj'), false, cam.proj);
    gl.uniform3fv(gu('uTint'), tint.rgb); gl.uniformMatrix3fv(gu('uHue'), false, tint.hue); gl.uniform3fv(gu('uSky'), sky);
    gl.uniform1f(gu('uLight'), 0.35 + 0.3 * Math.min(3, state.a)); gl.uniform1f(gu('uTime'), fire.sim.time);
    gl.bindBuffer(gl.ARRAY_BUFFER, groundBuf); gl.enableVertexAttribArray(gPos); gl.vertexAttribPointer(gPos, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disableVertexAttribArray(gPos);
    // smoke under normal blending, then the flames premultiplied: mostly added light, with a little cover
    if (lean === null) lean = params(state).wind;
    fire.fill(flames.pool, smoke.pool, state.palette);
    const scale = H * 0.5 * cam.proj[5];
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); drawPool(smoke, cam, scale, tint);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); drawPool(flames, cam, scale, tint);
    return `${tint.name.toUpperCase()} · ${fire.sim.count} PARTICLES`;
  }
  return {
    draw,
    step(state, dt) { const p = params(state); fire.step(dt, p); lean = lean === null ? p.wind : lean + (p.wind - lean) * Math.min(1, dt * 4); },
    special() { fire.throwFireball(); },
    sim: fire
  };
}
