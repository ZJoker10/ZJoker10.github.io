/**
 * Unified input: keyboard (WASD + equivalent arrows), mouse / touch drag to
 * orbit, wheel / pinch zoom, on-screen joystick, and gamepad polling.
 */

import { clampVector, MOVE_KEYS, movementFromKeys, shouldPreventKeyDefault } from './controls';

export interface InputOptions {
  canvas: HTMLCanvasElement;
  joystick: HTMLElement;
  knob: HTMLElement;
  isBlocked: () => boolean;
  onInteract: () => void;
  onStationsMenu: () => void;
  onHonk?: () => void;
  onRespawn?: () => void;
}

export interface MoveFrame {
  moveX: number;
  moveZ: number;
  boost: boolean;
  brake: boolean;
  jump: boolean;
}

export interface InputController {
  yaw: number;
  pitch: number;
  dist: number;
  sample(dt: number): MoveFrame;
  setCamera(yaw: number, pitch?: number, dist?: number): void;
  dispose(): void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function createInput(opts: InputOptions): InputController {
  const { canvas, joystick, knob } = opts;
  const keys = new Set<string>();
  let queuedJump = false;
  const cleanups: (() => void)[] = [];

  const state = {
    yaw: 0.35,
    pitch: 0.62,
    dist: 12.5,
    joyX: 0,
    joyY: 0,
    joyPointer: null as number | null,
    dragPointer: null as number | null,
    lastX: 0,
    lastY: 0,
    pinchDist: 0,
    pinchStartDist: 12.5,
    padInteract: false,
    padMenu: false,
    padHonk: false,
  };

  const pointers = new Map<number, { x: number; y: number }>();

  const on = <K extends string>(
    target: EventTarget,
    type: K,
    handler: (ev: any) => void,
    options?: AddEventListenerOptions,
  ) => {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  };

  /* ---------------------------- keyboard ------------------------------- */

  const isTyping = (ev: KeyboardEvent) => {
    const t = ev.target as HTMLElement | null;
    if (!t) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  };

  // Don't steal Enter/Space/arrows from a focused button or link (those keys
  // activate it natively), but keep letting WASD/E drive the rover.
  const isControlActivation = (ev: KeyboardEvent) => {
    const t = ev.target as HTMLElement | null;
    if (!t) return false;
    const interactive = t.tagName === 'BUTTON' || t.tagName === 'A' || t.getAttribute('role') === 'button';
    if (!interactive) return false;
    return ev.code === 'Enter' || ev.code === 'Space' || ev.code.startsWith('Arrow');
  };

  const clearKeys = () => {
    keys.clear();
    queuedJump = false;
    state.joyX = 0;
    state.joyY = 0;
    knob.style.transform = 'translate(0px, 0px)';
  };

  on(window, 'keydown', (ev: KeyboardEvent) => {
    if (isTyping(ev) || isControlActivation(ev)) return;
    if (opts.isBlocked()) {
      clearKeys();
      return;
    }
    if (MOVE_KEYS.includes(ev.code)) {
      keys.add(ev.code);
      if (ev.code === 'Space' && !ev.repeat) queuedJump = true;
      if (shouldPreventKeyDefault(ev.code, { worldActive: !opts.isBlocked(), typing: false, interactiveActivation: false })) {
        ev.preventDefault();
      }
    }
    if (ev.code === 'KeyE' || ev.code === 'Enter') {
      if (!ev.repeat) {
        opts.onInteract();
        if (ev.code === 'Enter') ev.preventDefault();
      }
    }
    if (ev.code === 'KeyH' && !ev.repeat) opts.onHonk?.();
    if (ev.code === 'KeyR' && !ev.repeat) opts.onRespawn?.();
  });
  on(window, 'keyup', (ev: KeyboardEvent) => {
    keys.delete(ev.code);
  });
  on(window, 'blur', clearKeys);
  on(document, 'visibilitychange', () => {
    if (document.hidden) clearKeys();
  });

  /* ------------------------- drag / orbit / zoom ----------------------- */

  on(canvas, 'pointerdown', (ev: PointerEvent) => {
    if (opts.isBlocked()) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    if (pointers.size === 1) {
      state.dragPointer = ev.pointerId;
      state.lastX = ev.clientX;
      state.lastY = ev.clientY;
      canvas.style.cursor = 'grabbing';
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      state.pinchDist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      state.pinchStartDist = state.dist;
      state.dragPointer = null;
    }
  });

  on(canvas, 'pointermove', (ev: PointerEvent) => {
    if (!pointers.has(ev.pointerId)) return;
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (state.pinchDist > 0) {
        state.dist = clamp((state.pinchStartDist * state.pinchDist) / Math.max(d, 1), 6.5, 18);
      }
      return;
    }
    if (state.dragPointer !== ev.pointerId) return;
    const dx = ev.clientX - state.lastX;
    const dy = ev.clientY - state.lastY;
    state.lastX = ev.clientX;
    state.lastY = ev.clientY;
    state.yaw -= dx * 0.0046;
    state.pitch = clamp(state.pitch + dy * 0.004, 0.16, 1.24);
  });

  const endPointer = (ev: PointerEvent) => {
    pointers.delete(ev.pointerId);
    if (state.dragPointer === ev.pointerId) {
      state.dragPointer = null;
      canvas.style.cursor = '';
    }
    if (pointers.size < 2) state.pinchDist = 0;
    try {
      canvas.releasePointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
  };
  on(canvas, 'pointerup', endPointer);
  on(canvas, 'pointercancel', endPointer);

  on(
    canvas,
    'wheel',
    (ev: WheelEvent) => {
      if (opts.isBlocked()) return;
      ev.preventDefault();
      state.dist = clamp(state.dist * Math.exp(ev.deltaY * 0.0011), 6.5, 18);
    },
    { passive: false },
  );

  /* ----------------------------- joystick ------------------------------ */

  const updateJoy = (clientX: number, clientY: number) => {
    const rect = joystick.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.34;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > maxR) {
      dx = (dx / len) * maxR;
      dy = (dy / len) * maxR;
    }
    knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    state.joyX = dx / maxR;
    state.joyY = -dy / maxR;
  };
  const resetJoy = () => {
    state.joyPointer = null;
    state.joyX = 0;
    state.joyY = 0;
    knob.style.transform = 'translate(0px, 0px)';
  };
  on(joystick, 'pointerdown', (ev: PointerEvent) => {
    if (opts.isBlocked()) return;
    ev.preventDefault();
    state.joyPointer = ev.pointerId;
    try {
      joystick.setPointerCapture(ev.pointerId);
    } catch {
      /* ignore */
    }
    updateJoy(ev.clientX, ev.clientY);
  });
  on(joystick, 'pointermove', (ev: PointerEvent) => {
    if (state.joyPointer !== ev.pointerId) return;
    updateJoy(ev.clientX, ev.clientY);
  });
  on(joystick, 'pointerup', (ev: PointerEvent) => {
    if (state.joyPointer === ev.pointerId) resetJoy();
  });
  on(joystick, 'pointercancel', (ev: PointerEvent) => {
    if (state.joyPointer === ev.pointerId) resetJoy();
  });

  /* ------------------------------ sample ------------------------------- */

  const controller: InputController = {
    get yaw() {
      return state.yaw;
    },
    set yaw(v: number) {
      state.yaw = v;
    },
    get pitch() {
      return state.pitch;
    },
    set pitch(v: number) {
      state.pitch = clamp(v, 0.16, 1.24);
    },
    get dist() {
      return state.dist;
    },
    set dist(v: number) {
      state.dist = clamp(v, 6.5, 18);
    },
    setCamera(yaw: number, pitch?: number, dist?: number) {
      state.yaw = yaw;
      if (pitch !== undefined) state.pitch = clamp(pitch, 0.16, 1.24);
      if (dist !== undefined) state.dist = clamp(dist, 6.5, 18);
    },
    sample(dt: number): MoveFrame {
      if (opts.isBlocked()) {
        state.joyX = 0;
        state.joyY = 0;
        state.padInteract = true;
        return { moveX: 0, moveZ: 0, boost: false, brake: false, jump: false };
      }

      const keyboard = movementFromKeys((code) => keys.has(code));
      let moveX = keyboard.moveX;
      let moveZ = keyboard.moveZ;
      let boost = keyboard.boost;
      let brake = keyboard.brake;
      // A quick Space tap can land between two frames; latch it until sampled.
      let jump = keyboard.jump || queuedJump;
      queuedJump = false;

      // touch joystick
      moveX += state.joyX;
      moveZ += state.joyY;
      if (Math.hypot(state.joyX, state.joyY) > 0.86) boost = true;

      // gamepad
      const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
      let pad: Gamepad | null = null;
      for (const p of pads) {
        if (p && p.connected) {
          pad = p;
          break;
        }
      }
      if (pad) {
        const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : (v - Math.sign(v) * 0.18) / 0.82);
        const lx = dz(pad.axes[0] ?? 0);
        const ly = dz(pad.axes[1] ?? 0);
        moveX += lx;
        moveZ -= ly;
        const rx = dz(pad.axes[2] ?? 0);
        const ry = dz(pad.axes[3] ?? 0);
        state.yaw -= rx * 2.3 * dt;
        state.pitch = clamp(state.pitch + ry * 1.6 * dt, 0.16, 1.24);
        if (pad.buttons[7]?.pressed || pad.buttons[6]?.value > 0.5) boost = true;
        if (pad.buttons[1]?.pressed) brake = true;
        if (pad.buttons[2]?.pressed) jump = true;
        const aPressed = !!pad.buttons[0]?.pressed;
        if (aPressed && !state.padInteract) opts.onInteract();
        state.padInteract = aPressed;
        const startPressed = !!pad.buttons[9]?.pressed;
        if (startPressed && !state.padMenu) opts.onStationsMenu();
        state.padMenu = startPressed;
        const honkPressed = !!pad.buttons[3]?.pressed;
        if (honkPressed && !state.padHonk) opts.onHonk?.();
        state.padHonk = honkPressed;
      }

      const normalised = clampVector(moveX, moveZ);
      return { moveX: normalised.x, moveZ: normalised.z, boost, brake, jump };
    },
    dispose() {
      for (const fn of cleanups) fn();
      cleanups.length = 0;
    },
  };

  return controller;
}
