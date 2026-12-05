// Fire (dist/fire.js): the particle simulation, tints, camera and page wiring, without WebGL.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const fire = await import('../dist/fire.js');
const { createFireSim, fireHotspots, fireCamera, FIRE_TINTS, tintOf, hued, makePool, createFireScene, flameLean } = fire;
// hotspots are seeded, stable and sit on the ground near the centre
assert.deepEqual(fireHotspots(3), fireHotspots(3)); assert.notDeepEqual(fireHotspots(3), fireHotspots(4));
for (const [x, y, z] of fireHotspots(7)) assert(Math.hypot(x, z) <= 0.5 && y >= 0 && y < 0.3);
// a burning fire reaches a steady state that grows with heat and never exceeds the pool
const burn = (heat, wind = 0, seconds = 4) => { const f = createFireSim(); for (let i = 0; i < seconds * 60; i++) f.step(1 / 60, { heat, wind }); return f; };
const low = burn(0.3), mid = burn(1), high = burn(3);
assert(low.sim.count > 20 && low.sim.count < mid.sim.count && mid.sim.count < high.sim.count, 'More heat, more fire');
assert(high.sim.count <= high.cap);
// paused (dt 0) freezes it exactly
const frozen = mid.sim.count, t = mid.sim.time; mid.step(0, { heat: 1 }); assert.equal(mid.sim.count, frozen); assert.equal(mid.sim.time, t);
// wind carries the fire downwind
const meanX = f => { const a = makePool(), b = makePool(); f.fill(a, b); let s = 0; for (let i = 0; i < b.n; i++) s += b.pos[i * 3]; return s / b.n; };
assert(meanX(burn(1, 3)) > meanX(burn(1, -3)) + 0.5, 'Wind pushes the smoke');
// a fireball flies, lands, and leaves the ground burning
const f = burn(1, 0, 1); f.throwFireball(); assert.equal(f.sim.flights.length, 1);
for (let i = 0; i < 80; i++) f.step(1 / 60, { heat: 1 });
assert.equal(f.sim.flights.length, 0); assert.equal(f.sim.patches.length, 1);
for (let i = 0; i < 300; i++) f.step(1 / 60, { heat: 1 });
assert.equal(f.sim.patches.length, 0, 'The burning patch goes out');
// sprites: finite positions, alpha in range, flames and smoke split between the pools
const a = makePool(), b = makePool(); high.fill(a, b, 1);
assert(a.n > 0 && b.n > 0 && a.n + b.n === high.sim.count);
for (const p of [a, b]) for (let i = 0; i < p.n; i++) { assert(p.pos.subarray(i * 3, i * 3 + 3).every(Number.isFinite)); assert(p.col[i * 4 + 3] >= 0 && p.col[i * 4 + 3] <= 1.0001); assert(p.size[i] > 0); }
// five fires; palette indices wrap; hue matrices keep white white for the stranger ones
assert.equal(FIRE_TINTS.length, 5); assert.equal(tintOf(7), FIRE_TINTS[2]); assert.equal(tintOf(-1), FIRE_TINTS[4]);
for (const tn of FIRE_TINTS) { const w = hued(tn, [1, 1, 1]); assert(Math.min(...w) > 0.5, `${tn.name} keeps a pale core`); }
// camera: finite at every limit, never below the ground, closer with zoom
for (const [w, h] of [[390, 844], [1600, 900]]) for (const pitch of [-1.1, 1.1]) for (const zoom of [0.4, 2.4]) {
  const c = fireCamera({ yaw: 1, pitch, zoom }, w, h); assert([...c.view, ...c.proj, ...c.eye].every(Number.isFinite)); assert(c.eye[1] > 0.95);
}
const dist = z => Math.hypot(...fireCamera({ yaw: 0, pitch: .38, zoom: z }, 100, 100).eye.map((v, i) => v - [0, .95, 0][i]));
assert(dist(2) < dist(1));
// flames lean with the wind: none when calm, downwind on screen, reversed from the other side, bounded
const front = fireCamera({ yaw: 0, pitch: .38, zoom: 1 }, 100, 100).view, back = fireCamera({ yaw: Math.PI, pitch: .38, zoom: 1 }, 100, 100).view, side = fireCamera({ yaw: Math.PI / 2, pitch: .38, zoom: 1 }, 100, 100).view;
assert.equal(flameLean(0, front), 0); assert(flameLean(2, front) > 0 && flameLean(-2, front) < 0);
assert(flameLean(2, back) < 0, 'Seen from behind, the lean flips'); assert(Math.abs(flameLean(2, side)) < 1e-9, 'Wind toward the camera does not lean sideways');
assert(Math.abs(flameLean(100, front)) <= 0.3 + 1e-9);
// without WebGL the scene throws, so the page can say so
assert.throws(() => createFireScene({ getContext: () => null }));
// wiring: catalog entry, page handles, index card and preview
const wild = readFileSync('dist/wild-scenes.js', 'utf8'), page = readFileSync('dist/wild.js', 'utf8'), index = readFileSync('dist/index.html', 'utf8');
assert(wild.includes("if (slug === 'fire') return createFireScene(canvas);") && /'fire': \{[^\n]*"webgl": true/.test(wild));
assert(page.includes("fire = slug === 'fire'") && page.includes('scene?.special(state)') && page.includes('needs WebGL'));
assert(index.includes('href="wild.html?work=fire"') && index.includes('thumbnails/fire.jpg'));
const jpeg = readFileSync('dist/thumbnails/fire.jpg'); assert.equal(jpeg[0], 0xff); assert.equal(jpeg[1], 0xd8);
console.log('PASS: fire — seeded hotspots, heat-scaled steady state, pool cap, exact pause, wind drift, fireball flight/landing/burnout, finite sprites, five tints with pale cores, wind lean, bounded camera, WebGL fallback and page wiring.');
