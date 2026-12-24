import { BoxGeometry, BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, SphereGeometry, type Scene, type WebGLRenderer } from 'three';
import type { CameraRig } from '../camera/rig';
import type { Physics } from '../core/physics';
import type { Player } from '../player/player';

/** Frame rate and the hidden workings. Guard sight and townsfolk routes will
 *  be drawn here too once they exist (alpha 0.2 and 0.3). */
export class DebugView {
  on = false;
  private box = document.getElementById('debug')!;
  private group = new Group();
  private edge = new Mesh(new SphereGeometry(0.06), new MeshBasicMaterial({ color: '#ffcc33', depthTest: false }));
  private body = new Mesh(new BoxGeometry(0.6, 1, 0.6), new MeshBasicMaterial({ color: '#66ddff', wireframe: true }));
  private frames: number[] = [];
  private wait = 0;

  constructor(scene: Scene, phys: Physics) {
    const d = phys.world.debugRender();
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(d.vertices), 3));
    this.group.add(new LineSegments(g, new LineBasicMaterial({ color: '#7dffb0', transparent: true, opacity: 0.35 })), this.edge, this.body);
    this.group.visible = false;
    scene.add(this.group);
  }

  toggle() { this.on = this.group.visible = !this.on; this.box.hidden = !this.on; }

  update(ms: number, p: Player, rig: CameraRig, r: WebGLRenderer) {
    this.frames.push(ms);
    if (this.frames.length > 120) this.frames.shift();
    if (!this.on) return;
    this.edge.visible = !!p.ledge;
    if (p.ledge) this.edge.position.copy(p.ledge.edge);
    this.body.position.copy(p.pos).setY(p.pos.y + p.height / 2);
    this.body.scale.y = p.height;
    if ((this.wait -= ms) > 0) return;
    this.wait = 200;
    const avg = this.frames.reduce((a, b) => a + b, 0) / this.frames.length;
    this.box.textContent = [
      `${(1000 / avg).toFixed(0)} frames a second   slowest ${Math.max(...this.frames).toFixed(1)} ms`,
      `${r.info.render.calls} draw calls   ${(r.info.render.triangles / 1000).toFixed(1)}k triangles`,
      `move   ${p.state}${p.script ? ' / ' + p.script.clip : ''}${p.sneaking ? ' / sneaking' : ''}`,
      `speed  ${Math.hypot(p.vel.x, p.vel.z).toFixed(1)} m/s`,
      `at     ${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}`,
      `camera ${rig.gap.toFixed(2)} m from head   ${rig.isClear() ? 'clear' : 'INSIDE A WALL'}`,
      'guard sight and townsfolk routes: none yet',
    ].join('\n');
  }
}
