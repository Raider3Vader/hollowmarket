/** Game actions. Keys are only mentioned in this file, so touch buttons can
 *  drive the same actions later. */
export type Action = 'forward' | 'back' | 'left' | 'right' | 'run' | 'sneak' | 'act' | 'jump' | 'aim' | 'view' | 'debug' | 'reset';

const KEYS: Record<string, Action> = {
  KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right',
  ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right',
  ShiftLeft: 'run', ShiftRight: 'run', KeyC: 'sneak', KeyE: 'act', Space: 'jump',
  KeyV: 'view', Backquote: 'debug', KeyR: 'reset',
};
const BUTTONS: Record<number, Action> = { 2: 'aim' };

export class Input {
  private held = new Set<Action>();
  private pressed = new Set<Action>();
  private dx = 0;
  private dy = 0;
  private dragging = false;
  active = false;

  constructor(private el: HTMLElement) {
    addEventListener('keydown', (e) => {
      const a = KEYS[e.code];
      if (!this.active || e.metaKey || e.ctrlKey) return;
      if (e.code === 'Tab') e.preventDefault();
      if (!a) return;
      e.preventDefault();
      if (!e.repeat) this.press(a);
    });
    addEventListener('keyup', (e) => { const a = KEYS[e.code]; if (a) this.release(a); });
    el.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      const a = BUTTONS[e.button];
      if (a) this.press(a);
      else this.dragging = true;
    });
    addEventListener('mouseup', (e) => {
      this.dragging = false;
      const a = BUTTONS[e.button];
      if (a) this.release(a);
    });
    addEventListener('mousemove', (e) => {
      // Without mouse capture, dragging still turns the view.
      if (!this.active || !(this.locked || this.dragging)) return;
      // Some browsers report one huge jump when capture starts.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('blur', () => this.clear());
  }

  get locked() { return document.pointerLockElement === this.el; }
  capture() {
    try {
      const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch { /* dragging still works */ }
  }

  press(a: Action) { this.held.add(a); this.pressed.add(a); }
  release(a: Action) { this.held.delete(a); }
  isHeld(a: Action) { return this.held.has(a); }
  /** True once per press. */
  take(a: Action) { return this.pressed.delete(a); }
  clear() { this.held.clear(); this.pressed.clear(); this.dragging = false; this.dx = this.dy = 0; }
  takeLook() { const r = { x: this.dx, y: this.dy }; this.dx = this.dy = 0; return r; }
}
