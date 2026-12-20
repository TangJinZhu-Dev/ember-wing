// Keyboard and mouse. W/S throttle, Up/Down pitch, Left/Right or A/D bank, Space drops water,
// Enter starts or restarts, P or Esc pauses, M mutes, I inverts pitch, the mouse steers like a
// virtual stick (distance from the screen centre = how hard), left click drops water.

import { clamp } from './random.js';

export const ACTION_CONFIRM = 'confirm';
export const ACTION_PAUSE = 'pause';
export const ACTION_MUTE = 'mute';

export function createInput(target, canvas) {
  const down = new Set();
  const pressed = [];
  const mouse = { x: 0, y: 0, active: false, lastMove: 0, button: false };
  let invert = false;
  let keyboardSteerAt = 0;

  const STEER_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD']);
  const BLOCK = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab']);

  target.addEventListener('keydown', (e) => {
    if (BLOCK.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    down.add(e.code);
    if (STEER_KEYS.has(e.code)) { keyboardSteerAt = performance.now(); mouse.active = false; }
    if (e.code === 'Enter') pressed.push(ACTION_CONFIRM);
    else if (e.code === 'KeyP' || e.code === 'Escape') pressed.push(ACTION_PAUSE);
    else if (e.code === 'KeyM') pressed.push(ACTION_MUTE);
    else if (e.code === 'KeyI') invert = !invert;
    else if (e.code === 'Space') pressed.push('drop');
  });
  target.addEventListener('keyup', (e) => { down.delete(e.code); });
  target.addEventListener('blur', () => { down.clear(); mouse.button = false; });
  canvas.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.x = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
    mouse.y = clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
    mouse.lastMove = performance.now();
    if (performance.now() - keyboardSteerAt > 150) mouse.active = true;
  });
  canvas.addEventListener('mouseleave', () => { mouse.active = false; });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0) { mouse.button = true; pressed.push('click'); }
  });
  window.addEventListener('mouseup', () => { mouse.button = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const key = (...codes) => codes.some((c) => down.has(c));

  /** Controls for this frame. */
  function read() {
    let pitch = 0;
    let bank = 0;
    const sign = invert ? -1 : 1;
    if (key('ArrowUp')) pitch += sign;
    if (key('ArrowDown')) pitch -= sign;
    if (key('ArrowRight', 'KeyD')) bank += 1;
    if (key('ArrowLeft', 'KeyA')) bank -= 1;
    if (mouse.active && pitch === 0 && bank === 0) {
      const dz = (v) => (Math.abs(v) < 0.07 ? 0 : (Math.abs(v) - 0.07) / 0.93 * Math.sign(v));
      bank = clamp(dz(mouse.x) * 1.5, -1, 1);
      pitch = clamp(-dz(mouse.y) * 1.5 * sign, -1, 1);
    }
    const throttle = (key('KeyW') ? 1 : 0) - (key('KeyS') ? 1 : 0);
    return {
      throttle, pitch, bank,
      brake: key('KeyS'),
      drop: key('Space') || mouse.button,
    };
  }

  /** Discrete actions pressed since the last call. */
  function actions() {
    return pressed.splice(0, pressed.length);
  }

  return { read, actions, mouse, isInverted: () => invert, anyKey: () => down.size > 0 };
}
