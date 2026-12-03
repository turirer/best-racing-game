// AI drivers for Apex Circuit GP.
// Each driver chases a lookahead point on the centerline, offset sideways
// by a personal racing line, and brakes to the corner speed the track
// table promises. A gentle rubber-band keeps the field in touch with the
// player for the whole race without ever teleporting anyone.

import { carSpeed } from './car.js';
import { pointAt } from './tracks.js';

export const AI_NAMES = ['Vex', 'Marla', 'Oskar', 'Priya', 'Dune'];

export function makeDriver(seedOffset, skill) {
  return {
    // skill 0..1: how close to the ideal corner speed the driver dares go.
    skill,
    linePhase: seedOffset * 1.7,
    lineAmp: 10 + (seedOffset % 3) * 6,
    aggression: 0.4 + ((seedOffset * 37) % 10) / 18,
    wobble: seedOffset * 2.3,
  };
}

function angleDelta(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Produce this frame's input for an AI car.
 * ctx: { track, playerProgress, others: [cars], time }
 */
export function driveAI(car, driver, ctx) {
  const { track } = ctx;
  const speed = carSpeed(car);
  // Lookahead in samples, from a distance in pixels: far enough to be
  // smooth at speed, near enough that the car follows the road's bends
  // instead of aiming across the infield at a point a quarter lap away.
  const ds = track.length / track.count;
  const lookahead = (95 + speed * 0.5) / ds;

  // Personal line: a slow sine across the road, narrowed in fast corners.
  const here = track.samples[car.index];
  const corneriness = Math.min(1, here.curv * 2600);
  let lateral = Math.sin(car.progress * 0.004 + driver.linePhase) * driver.lineAmp * (1 - corneriness * 0.7);

  // Overtaking: if a slower car sits just ahead on our line, step aside.
  for (const other of ctx.others) {
    if (other === car) continue;
    const gap = other.progress - car.progress;
    if (gap > 0 && gap < 9 && Math.abs(carSpeed(other) - speed) < 90) {
      const side = Math.sign((other.x - car.x) * -Math.sin(car.angle) + (other.y - car.y) * Math.cos(car.angle)) || 1;
      lateral -= side * 20 * driver.aggression;
    }
  }

  const target = pointAt(track, car.progress + lookahead, lateral);
  const desired = Math.atan2(target.y - car.y, target.x - car.x);
  const steer = Math.max(-1, Math.min(1, angleDelta(car.angle, desired) * 1.9));

  // Lost off the road? Aim straight back at the centerline first.
  const offBy = car.roadDist ?? Math.hypot(track.samples[car.index].x - car.x, track.samples[car.index].y - car.y);
  if (offBy > 62) {
    const home = pointAt(track, car.progress + 6, 0);
    const homeAngle = Math.atan2(home.y - car.y, home.x - car.x);
    return {
      throttle: speed < 150 ? 0.8 : 0,
      brake: speed > 190 ? 0.5 : 0,
      steer: Math.max(-1, Math.min(1, angleDelta(car.angle, homeAngle) * 2.6)),
      handbrake: false,
    };
  }

  // Corner speed from the table ahead, scaled by skill and rubber-band.
  let limit = Infinity;
  for (let k = 0; k < 46; k += 3) {
    const s = track.samples[(car.index + k) % track.count];
    if (s.speedLimit < limit) limit = s.speedLimit;
  }
  const gapToPlayer = car.progress - ctx.playerProgress;
  const band = Math.max(0.9, Math.min(1.09, 1 - gapToPlayer * 0.00045));
  const targetSpeed = limit * (0.86 + driver.skill * 0.17) * band * (1 - 0.22 * Math.abs(steer));

  let throttle = 0;
  let brake = 0;
  if (speed < targetSpeed - 6) throttle = 1;
  else if (speed > targetSpeed + 10) brake = Math.min(1, (speed - targetSpeed) / 70);

  // A dab of handbrake into the tightest corners, for show.
  const handbrake = corneriness > 0.75 && speed > targetSpeed * 0.9 && Math.abs(steer) > 0.7;

  return { throttle, brake, steer, handbrake };
}
