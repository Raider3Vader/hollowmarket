import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Vector3, WebGLRenderer } from 'three';
import { Character } from '../src/character/character';
import { MODELS } from '../src/character/models';
import { initPhysics, Physics } from '../src/core/physics';
import { compileMap } from '../src/maps/compile';
import { hollowmarket } from '../src/maps/hollowmarket';
import type { BoxDef, MapDef } from '../src/maps/types';
import { motionOf, surroundings } from '../src/player/motion';
import { idle, Player, type Command } from '../src/player/player';
import { WorldView } from '../src/render/world';

// A small course: open ground, ladders, a ledge to climb, and walls to vault.
const LANES = [-1.95, -0.65, 0.65, 1.95];
const course: MapDef = {
  ...hollowmarket, id: 'studio', extent: 330, sky: { ...hollowmarket.sky, fogDensity: 0.022 },
  houses: [
    { id: 'tall', x: [94, 106], z: [-12, -4], h: 6.2, roof: 'flat', wall: 'stone' },
    { id: 'low', x: [194, 206], z: [-12, -4], h: 2.75, roof: 'flat', wall: 'stone' },
  ],
  climbs: LANES.map((x) => ({ house: 'tall', side: 's' as const, at: 100 + x, kind: 'ladder' as const })),
  trims: [], stairs: [],
  boxes: Array.from({ length: 30 }, (_, i): BoxDef => ({ at: [300, 0, -7 - i * 9], size: [6, 0.95, 0.35], mat: 'stone' })),
};

type Move = { id: string; name: string; at: (x: number) => Vector3; plan: (t: number, p: Player) => Partial<Command>; again: (p: Player, t: number) => boolean; near?: number };
const flat = (x: number) => new Vector3(x, 0, 280);
const far = (p: Player) => p.pos.z < -280;
/** True on the one frame when time passes a mark. */
const tap = (t: number, mark: number) => t >= mark && t < mark + 1 / 60;
const MOVES: Move[] = [
  { id: 'stand', name: 'Stand', at: flat, plan: () => ({}), again: () => false },
  { id: 'walk', name: 'Walk', at: flat, plan: () => ({ y: 0.5 }), again: far },
  { id: 'back', name: 'Back away', at: (x) => new Vector3(x, 0, -280), plan: () => ({ y: -1, first: true }), again: (p) => p.pos.z > 280 },
  { id: 'jog', name: 'Jog', at: flat, plan: () => ({ y: 1 }), again: far },
  { id: 'run', name: 'Run', at: flat, plan: () => ({ y: 1, run: true }), again: far },
  { id: 'sneak', name: 'Sneak', at: flat, plan: (t) => ({ y: t > 0.6 ? 1 : 0, sneak: tap(t, 0.2) }), again: far },
  { id: 'jump', name: 'Jump', at: flat, plan: (t) => ({ y: 1, run: true, jump: t > 1 && t % 1.6 < 1 / 60 }), again: far },
  { id: 'vault', name: 'Vault', at: (x) => new Vector3(300 + x, 0, 0), plan: (_, p) => ({ y: 1, run: true, act: p.prompt === 'E  Vault' }), again: (p) => p.pos.z < -255 },
  { id: 'ladder', name: 'Ladder', at: (x) => new Vector3(100 + x, 0, -3), plan: (t) => ({ act: tap(t, 0.4), y: t > 0.9 ? 1 : 0 }), again: (p, t) => p.pos.y > 6 && t > 6.8 },
  { id: 'ledge', name: 'Climb a ledge', at: (x) => new Vector3(200 + x, 0, -3.1), plan: (t) => ({ act: tap(t, 0.5) || tap(t, 3.4), x: t > 1.7 && t < 2.2 ? 1 : t > 2.4 && t < 2.9 ? -1 : 0 }), again: (_, t) => t > 5.6 },
];

const $ = (id: string) => document.getElementById(id)!;
const canvas = $('view') as HTMLCanvasElement;

async function start() {
  await initPhysics();
  const { solids, climbs } = compileMap(course), phys = new Physics(solids), env = surroundings(phys);
  const world = new WorldView(course, solids, climbs);
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.35;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const camera = new PerspectiveCamera(30, 1, 0.1, 400);

  const cast: { c: Character; p: Player; feet: Vector3 }[] = [];
  for (const [i, m] of MODELS.entries()) {
    $('wait').textContent = `Making ${m.name}, ${i + 1} of ${MODELS.length}`;
    await new Promise((r) => setTimeout(r, 20));
    const c = new Character(m);
    world.scene.add(c.group);
    cast.push({ c, p: new Player(phys, climbs), feet: new Vector3() });
  }
  $('wait').remove();

  let only = -1, move = MOVES[0], time = 0, spare = 0, yaw = Math.PI - 0.5, pitch = 0.1, zoom = 1, turning = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const eye = new Vector3(), goal = new Vector3();
  let cut = true;
  const reset = () => { time = 0; cut = true; cast.forEach(({ p }, i) => p.spawn(move.at(only < 0 ? LANES[i] : 0), 0)); };
  const shown = (i: number) => only < 0 || only === i;

  const buttons = (box: HTMLElement, names: string[], pick: (i: number) => void) => {
    const all = names.map((n, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.onclick = () => choose(i); box.append(b); return b; });
    const choose = (i: number) => { all.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))); pick(i); };
    return choose;
  };
  const intro = $('note').textContent;
  const who = buttons($('who'), ['All four', ...MODELS.map((m) => m.name)], (i) => { only = i - 1; $('note').textContent = only < 0 ? intro : MODELS[only].note; reset(); });
  const what = buttons($('what'), MOVES.map((m) => m.name), (i) => {
    move = MOVES[i];
    // Climbing is seen from behind, everything else from the front.
    yaw = ['ladder', 'ledge'].includes(move.id) ? 0.75 : move.id === 'stand' ? Math.PI - 0.45 : Math.PI - 1.0;
    reset();
  });
  who(0); what(0);

  const touch = new Map<number, [number, number]>();
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); touch.set(e.pointerId, [e.clientX, e.clientY]); turning = false; };
  canvas.onpointerup = canvas.onpointercancel = (e) => { touch.delete(e.pointerId); };
  canvas.onpointermove = (e) => {
    const was = touch.get(e.pointerId);
    if (!was) return;
    const spread = () => { const [a, b] = [...touch.values()]; return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0; }, d0 = spread();
    touch.set(e.pointerId, [e.clientX, e.clientY]);
    if (touch.size > 1) { zoom = Math.max(0.35, Math.min(1.6, (zoom * d0) / Math.max(1, spread()))); return; }
    yaw -= (e.clientX - was[0]) * 0.008;
    pitch = Math.max(-0.03, Math.min(1.2, pitch + (e.clientY - was[1]) * 0.006));
  };
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.max(0.35, Math.min(1.6, zoom * Math.exp(e.deltaY * 0.001))); }, { passive: false });

  const step = (dt: number) => {
    spare += dt;
    while (spare >= 1 / 60) {
      spare -= 1 / 60;
      time += 1 / 60;
      cast.forEach(({ p }, i) => { if (shown(i)) p.tick(1 / 60, { ...idle(0), ...move.plan(time, p) }); });
      const lead = cast.find((_, i) => shown(i))!.p;
      if (move.again(lead, time)) reset();
    }
    goal.set(0, 0, 0);
    let n = 0;
    cast.forEach(({ c, p, feet }, i) => {
      c.group.visible = shown(i);
      if (!shown(i)) return;
      feet.lerpVectors(p.prev, p.pos, spare * 60);
      c.update(dt, motionOf(p, feet, p.heading, spare), env, 1);
      goal.add(feet); n++;
    });
    goal.divideScalar(n).add(new Vector3(0, 0.92, 0));
    if (cut) { eye.copy(goal); cut = false; }
    eye.x = goal.x; eye.z = goal.z;
    eye.y += (goal.y - eye.y) * (1 - Math.exp(-7 * dt));
    if (turning && move.id === 'stand') yaw += dt * 0.12;
    const wide = only < 0 ? 5.6 : 1.9, tan = Math.tan((camera.fov * Math.PI) / 360);
    const dist = Math.max(2.75 / 2 / tan, (wide * (only < 0 ? Math.max(0.35, Math.abs(Math.cos(yaw))) : 1)) / 2 / tan / camera.aspect) * zoom;
    camera.position.set(eye.x + Math.sin(yaw) * Math.cos(pitch) * dist, Math.max(0.15, eye.y + Math.sin(pitch) * dist), eye.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(eye.x, eye.y - 0.06, eye.z);
    world.follow(eye, camera.position);
  };
  const size = () => { renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / Math.max(1, innerHeight); camera.updateProjectionMatrix(); };
  size();
  addEventListener('resize', size);
  let last = performance.now();
  const frame = (now: number) => { step(Math.min(0.1, (now - last) / 1000)); last = now; renderer.render(world.scene, camera); };
  renderer.setAnimationLoop(frame);
  Object.assign(window, { studio: {
    /** For testing: run to an exact moment and draw it. */
    shot: (w: number, m: string, t: number, y?: number, pt = 0.1, z = 1) => {
      renderer.setAnimationLoop(null); turning = false; who(w + 1); what(MOVES.findIndex((q) => q.id === m)); if (y !== undefined) yaw = y; pitch = pt; zoom = z; spare = 0;
      for (let i = 0; i < t * 60; i++) step(1 / 60);
      renderer.render(world.scene, camera);
    },
    play: () => { last = performance.now(); renderer.setAnimationLoop(frame); }, info: renderer.info,
  } });
}
start().catch((e) => { console.error(e); const w = $('wait') ?? document.body; w.textContent = 'This browser could not show the models. It needs WebGL 2.'; });
