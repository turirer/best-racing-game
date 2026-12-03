// Keyboard input for Apex Circuit GP. Tracks held keys for driving and
// one-shot presses for menus, pause and mute.

const held = new Set();
const pressed = new Set();

const DRIVE_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];

export function initInput(onFirstGesture) {
  window.addEventListener('keydown', (e) => {
    if (DRIVE_KEYS.includes(e.code)) e.preventDefault();
    if (!held.has(e.code)) pressed.add(e.code);
    held.add(e.code);
    if (onFirstGesture) onFirstGesture();
  });
  window.addEventListener('keyup', (e) => {
    held.delete(e.code);
  });
  window.addEventListener('blur', () => held.clear());
  window.addEventListener('pointerdown', () => {
    if (onFirstGesture) onFirstGesture();
  });
}

export function wasPressed(code) {
  return pressed.has(code);
}

export function clearPressed() {
  pressed.clear();
}

/** The player's driving input for this frame. */
export function playerInput() {
  const up = held.has('ArrowUp') || held.has('KeyW');
  const down = held.has('ArrowDown') || held.has('KeyS');
  const left = held.has('ArrowLeft') || held.has('KeyA');
  const right = held.has('ArrowRight') || held.has('KeyD');
  return {
    throttle: up ? 1 : 0,
    brake: down ? 1 : 0,
    steer: (left ? -1 : 0) + (right ? 1 : 0),
    handbrake: held.has('Space'),
  };
}
