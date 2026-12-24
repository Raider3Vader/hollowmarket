import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Vector3, WebGLRenderer } from 'three';
import { CameraRig } from './camera/rig';
import { Input } from './core/input';
import { initPhysics, Physics } from './core/physics';
import { loadSettings, saveSettings } from './core/settings';
import { compileMap } from './maps/compile';
import { hollowmarket } from './maps/hollowmarket';
import { Player, wrap } from './player/player';
import { Character } from './character/character';
import { MODELS } from './character/models';
import { loadPeople } from './character/person';
import { motionOf, surroundings } from './player/motion';
import { WorldView } from './render/world';
import { DebugView } from './ui/debug';

const TICK = 1 / 60;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view'), menu = $('menu'), play = $<HTMLButtonElement>('play');

async function start() {
  await initPhysics();
  const settings = loadSettings();
  const map = hollowmarket;
  const { solids, climbs } = compileMap(map);
  const phys = new Physics(solids);
  const world = new WorldView(map, solids, climbs);
  const player = new Player(phys, climbs);
  const rig = new CameraRig(phys);
  const wanted = new URLSearchParams(location.search).get('look');
  const look = MODELS.find((m) => m.id === wanted) ?? MODELS[0];
  await loadPeople([look.id]);
  const avatar = new Character(look);
  const env = surroundings(phys);
  world.scene.add(avatar.group);
  const camera = new PerspectiveCamera(62, 1, 0.08, 400);
  camera.rotation.order = 'YXZ';
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.type = PCFShadowMap;
  const input = new Input(canvas);
  const debug = new DebugView(world.scene, phys);

  const respawn = () => { player.spawn(new Vector3(...map.spawn.at), map.spawn.yaw); rig.reset(map.spawn.yaw); };
  respawn();

  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, settings.quality === 'high' ? 1.75 : 1));
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / Math.max(1, innerHeight);
    camera.updateProjectionMatrix();
  };
  const applyQuality = () => { renderer.shadowMap.enabled = world.sun.castShadow = settings.quality === 'high'; resize(); };
  applyQuality();
  addEventListener('resize', resize);

  // ---- Menu ----
  const sens = $<HTMLInputElement>('sens'), invert = $<HTMLInputElement>('invert'), low = $<HTMLInputElement>('low');
  sens.value = String(settings.sensitivity);
  invert.checked = settings.invertY;
  low.checked = settings.quality === 'low';
  const changed = () => {
    settings.sensitivity = +sens.value;
    settings.invertY = invert.checked;
    settings.quality = low.checked ? 'low' : 'high';
    saveSettings(settings);
    applyQuality();
  };
  for (const el of [sens, invert, low]) el.addEventListener('input', changed);

  const setPlaying = (on: boolean) => {
    input.clear();
    input.active = on;
    menu.hidden = on;
    if (on) { play.blur(); input.capture(); }
    else { play.textContent = 'Resume'; $('prompt').textContent = ''; if (input.locked) document.exitPointerLock(); }
  };
  play.addEventListener('click', () => setPlaying(true));
  document.addEventListener('pointerlockchange', () => { if (!input.locked && input.active) setPlaying(false); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape' && input.active) setPlaying(false); });
  // If the browser refused to capture the mouse, a click tries again.
  canvas.addEventListener('mousedown', () => { if (input.active && !input.locked) input.capture(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && input.active) setPlaying(false); });

  // ---- Loop ----
  let last = performance.now(), spare = 0, first = false;
  const feet = new Vector3();

  function advance(dt: number) {
    const playing = input.active;
    if (playing) {
      const look = input.takeLook(), k = 0.0021 * settings.sensitivity * (1 - 0.35 * rig.first);
      rig.look(look.x * k, look.y * k * (settings.invertY ? -1 : 1));
      if (input.take('view')) first = !first;
      if (input.take('debug')) debug.toggle();
      if (input.take('reset')) respawn();
      spare = Math.min(spare + dt, 0.1);
      while (spare >= TICK) {
        spare -= TICK;
        const h = (a: Parameters<Input['isHeld']>[0]) => (input.isHeld(a) ? 1 : 0);
        player.tick(TICK, {
          x: h('right') - h('left'), y: h('forward') - h('back'), yaw: rig.yaw,
          run: !!h('run'), aim: !!h('aim'), first,
          sneak: input.take('sneak'), jump: input.take('jump'), act: input.take('act'),
        });
      }
    }
    const a = spare / TICK;
    feet.lerpVectors(player.prev, player.pos, a);
    const heading = player.prevHeading + wrap(player.heading - player.prevHeading) * a;
    const isFirst = playing && (first || player.aiming);
    const speed = Math.hypot(player.vel.x, player.vel.z);
    rig.update(dt, {
      feet, height: player.height, sneaking: player.sneaking, first: isFirst,
      running: speed > 4.4, climbing: player.state === 'hang' || player.state === 'climb',
    });
    avatar.update(playing ? dt : 0, motionOf(player, feet, heading, spare), env);
    avatar.fade(Math.max(0, Math.min(1, (rig.gap - 0.45) / 0.55)));
    camera.position.copy(rig.pos);
    camera.rotation.set(rig.pitch, rig.yaw, 0);
    if (Math.abs(camera.fov - rig.fov) > 0.01) { camera.fov = rig.fov; camera.updateProjectionMatrix(); }
    world.follow(feet, camera.position);
    $('dot').hidden = !isFirst;
    const tip = playing ? player.prompt : '';
    if ($('prompt').textContent !== tip) $('prompt').textContent = tip;
  }

  renderer.setAnimationLoop((now) => {
    const ms = now - last;
    last = now;
    advance(Math.min(ms / 1000, 0.1));
    renderer.render(world.scene, camera);
    debug.update(ms, player, rig, renderer);
  });

  // For testing from the browser console.
  Object.assign(window, { hm: { avatar, player, rig, input, renderer, camera, world, advance, setPlaying, draw: () => renderer.render(world.scene, camera) } });
  play.disabled = false;
  play.textContent = 'Play';
}

start().catch((e) => {
  console.error(e);
  play.textContent = 'Could not start';
  const box = $('error');
  box.hidden = false;
  box.textContent = 'This browser could not start the game. It needs WebGL 2; try an up-to-date Chrome, Edge, Firefox or Safari.';
});
