// Car physics for Apex Circuit GP: an arcade bicycle-flavoured model.
// Velocity is split into forward and lateral parts; lateral velocity is
// damped by grip, so cutting grip (handbrake, grass) makes the car drift
// and scrub speed. Everything is in world pixels and seconds.

export const CAR_TYPES = [
  {
    id: 'falcon',
    name: 'Falcon GT',
    blurb: 'Balanced coupe. Forgiving everywhere.',
    topSpeed: 342,
    accel: 168,
    brake: 265,
    grip: 7.2,
    steerRate: 2.55,
    color: '#e2483d',
    accent: '#ffd9d4',
    shape: 'coupe',
  },
  {
    id: 'viper',
    name: 'Viper R',
    blurb: 'Top-end missile. Twitchy in the tight stuff.',
    topSpeed: 372,
    accel: 152,
    brake: 250,
    grip: 6.1,
    steerRate: 2.7,
    color: '#2f7fe0',
    accent: '#cfe8ff',
    shape: 'wedge',
  },
  {
    id: 'badger',
    name: 'Badger 4x4',
    blurb: 'Rally box. Launches hard, shrugs off grass.',
    topSpeed: 322,
    accel: 192,
    brake: 280,
    grip: 8.4,
    steerRate: 2.4,
    color: '#f2a81d',
    accent: '#fff0cf',
    shape: 'rally',
  },
];

let nextCarId = 1;

export function makeCar(type, name, colorOverride) {
  return {
    id: nextCarId++,
    type,
    name,
    color: colorOverride || type.color,
    x: 0,
    y: 0,
    angle: 0,
    vx: 0,
    vy: 0,
    steerVisual: 0,
    throttle: 0,
    brakeInput: 0,
    handbrake: false,
    // Race bookkeeping, filled in by race.js.
    index: 0,
    progress: 0,
    lap: 1,
    lapStart: 0,
    lastLap: null,
    bestLap: null,
    finished: false,
    finishTime: null,
    offRoad: false,
    driftAmount: 0,
    rumble: 0,
  };
}

export function carSpeed(car) {
  return Math.hypot(car.vx, car.vy);
}

export function forwardSpeed(car) {
  return car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
}

/**
 * Advance one car by dt seconds.
 * input: { throttle: 0..1, brake: 0..1, steer: -1..1, handbrake: bool }
 * surface: 'road' | 'grass' | 'gravel'
 */
export function stepCar(car, input, dt, surface) {
  const t = car.type;
  car.throttle = input.throttle;
  car.brakeInput = input.brake;
  car.handbrake = input.handbrake;

  const onGrass = surface !== 'road';
  const topSpeed = t.topSpeed * (onGrass ? 0.42 : 1);
  const grip = t.grip * (onGrass ? 0.55 : 1) * (input.handbrake ? 0.3 : 1);

  // Steering first: the heading turns, and the world-space velocity is
  // then split into the NEW forward/lateral frame, so turning at speed
  // genuinely creates lateral velocity for grip to fight. That is what
  // makes a handbrake slide a slide instead of a pivot.
  const vfBefore = car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle);
  const speedFactor = Math.min(1, Math.abs(vfBefore) / 60) * (1 - 0.35 * Math.min(1, Math.abs(vfBefore) / t.topSpeed));
  const dir = vfBefore < -2 ? -1 : 1;
  car.angle += input.steer * t.steerRate * speedFactor * dir * dt;
  car.steerVisual += (input.steer - car.steerVisual) * Math.min(1, dt * 10);

  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const rx = -fy;
  const ry = fx;
  let vf = car.vx * fx + car.vy * fy;
  let vr = car.vx * rx + car.vy * ry;

  // Engine and brakes work on the forward component.
  if (input.throttle > 0) {
    const falloff = Math.max(0, 1 - vf / (topSpeed * 1.12));
    vf += t.accel * input.throttle * falloff * dt;
  }
  if (input.brake > 0) {
    if (vf > 4) vf -= t.brake * input.brake * dt;
    else vf -= 62 * input.brake * dt; // reverse
  }
  if (input.handbrake && vf > 0) vf -= 120 * dt;

  // Drag: gentle on road, heavy on grass, so cutting corners never pays.
  const drag = onGrass ? 1.5 : 0.22;
  vf -= vf * drag * dt;
  if (Math.abs(vf) < 1.5 && input.throttle === 0 && input.brake === 0) vf = 0;
  vf = Math.max(-70, Math.min(vf, topSpeed * 1.05));

  // Grip eats lateral velocity; what survives is the drift.
  vr *= Math.exp(-grip * dt);
  car.driftAmount = Math.abs(vr);

  car.vx = fx * vf + rx * vr;
  car.vy = fy * vf + ry * vr;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.offRoad = onGrass;
  car.rumble = onGrass && Math.abs(vf) > 40 ? Math.min(1, Math.abs(vf) / 220) : 0;
}

/** Push two overlapping cars apart and trade a little momentum. */
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = 30;
  if (dist === 0 || dist >= minDist) return false;
  const nx = dx / dist;
  const ny = dy / dist;
  const push = (minDist - dist) / 2;
  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    const impulse = -rel * 0.55;
    a.vx -= nx * impulse;
    a.vy -= ny * impulse;
    b.vx += nx * impulse;
    b.vy += ny * impulse;
  }
  return true;
}
