/**
 * Pure keyboard mapping shared by the input controller and unit tests.
 * Arrow keys are aliases for WASD so both produce identical movement vectors.
 */

export interface KeyMovement {
  moveX: number;
  moveZ: number;
  boost: boolean;
  brake: boolean;
  jump: boolean;
}

export const MOVE_KEYS: readonly string[] = [
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'KeyB',
  'Space',
];

export const ARROW_KEYS: readonly string[] = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export function isArrowCode(code: string): boolean {
  return ARROW_KEYS.includes(code);
}

/** Arrow keys must not call preventDefault when a control is focused or a panel is open. */
export function shouldPreventKeyDefault(
  code: string,
  ctx: { worldActive: boolean; typing: boolean; interactiveActivation: boolean },
): boolean {
  if (!ctx.worldActive || ctx.typing || ctx.interactiveActivation) return false;
  return isArrowCode(code) || code === 'Space';
}

/** Map a set of held key codes to a movement frame (arrows and WASD are equivalent). */
export function movementFromKeys(has: (code: string) => boolean): KeyMovement {
  let moveX = 0;
  let moveZ = 0;
  if (has('KeyW') || has('ArrowUp')) moveZ += 1;
  if (has('KeyS') || has('ArrowDown')) moveZ -= 1;
  if (has('KeyA') || has('ArrowLeft')) moveX -= 1;
  if (has('KeyD') || has('ArrowRight')) moveX += 1;
  return {
    moveX,
    moveZ,
    boost: has('ShiftLeft') || has('ShiftRight'),
    brake: has('ControlLeft') || has('ControlRight') || has('KeyB'),
    jump: has('Space'),
  };
}

/** Normalise a 2D vector to unit length when it exceeds 1. */
export function clampVector(x: number, z: number): { x: number; z: number } {
  const len = Math.hypot(x, z);
  if (len > 1) return { x: x / len, z: z / len };
  return { x, z };
}
