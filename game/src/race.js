// Race state for Apex Circuit GP: the grid, the start lights, lap and
// position tracking, the finish and the results table. Physics lives in
// car.js; this file only decides what the race means.

import { makeCar, stepCar, collideCars, carSpeed } from './car.js';
import { driveAI, makeDriver, AI_NAMES } from './ai.js';
import { buildTrack, nearestIndex, wrapDelta, pointAt, ROAD_HALF } from './tracks.js';

export const TOTAL_LAPS = 3;
export const FIELD_SIZE = 6;

const AI_COLORS = ['#7c4dff', '#26c6da', '#66bb6a', '#ec407a', '#8d6e63'];
const AI_TYPES = [0, 1, 2, 1, 0];

export function createRace(trackDef, playerType, carTypes, seed = 7) {
  const track = buildTrack(trackDef, seed);
  const cars = [];
  const player = makeCar(playerType, 'You');
  player.isPlayer = true;
  cars.push(player);
  const drivers = new Map();
  for (let i = 0; i < FIELD_SIZE - 1; i += 1) {
    const car = makeCar(carTypes[AI_TYPES[i]], AI_NAMES[i], AI_COLORS[i]);
    cars.push(car);
    drivers.set(car.id, makeDriver(i + 1, 0.55 + ((i * 29) % 40) / 100));
  }

  const race = {
    track,
    cars,
    player,
    drivers,
    phase: 'countdown', // countdown -> racing -> finished
    countdown: 0,
    lights: 0, // 0..3 reds lit, 4 = green
    time: 0,
    banner: '',
    bannerUntil: 0,
    smoke: [],
    skids: [],
    events: [],
  };
  placeOnGrid(race);
  return race;
}

/** Two-column grid behind the start line, player in the middle of it. */
export function placeOnGrid(race) {
  const order = [race.cars[1], race.cars[2], race.player, race.cars[3], race.cars[4], race.cars[5]];
  order.forEach((car, slot) => {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -1 : 1;
    const progress = -14 - row * 7;
    const p = pointAt(race.track, progress, col * 21);
    car.x = p.x;
    car.y = p.y;
    car.angle = p.angle;
    car.vx = 0;
    car.vy = 0;
    car.index = ((Math.round(progress) % race.track.count) + race.track.count) % race.track.count;
    car.progress = progress;
    car.lap = 1;
    car.lapStart = 0;
    car.lastLap = null;
    car.bestLap = null;
    car.finished = false;
    car.finishTime = null;
  });
}

function surfaceAt(race, car) {
  const near = nearestIndex(race.track, car.x, car.y, car.index);
  car.index = near.index;
  return near.dist <= ROAD_HALF + 6 ? 'road' : 'grass';
}

function updateProgress(race, car, dt) {
  const near = nearestIndex(race.track, car.x, car.y, car.index);
  const delta = wrapDelta(car.index, near.index, race.track.count);
  car.index = near.index;
  car.roadDist = near.dist;
  // Progress only counts near the road: cutting across the infield
  // between two straights gains nothing until the car rejoins.
  const clamped = near.dist <= ROAD_HALF + 62
    ? Math.max(-6, Math.min(60, delta))
    : Math.max(-6, Math.min(0, delta));
  const before = Math.floor(car.progress / race.track.count);
  car.progress += clamped;
  const after = Math.floor(car.progress / race.track.count);
  if (after > before && race.phase === 'racing') {
    car.lap = after + 1;
    const lapTime = race.time - car.lapStart;
    car.lapStart = race.time;
    if (car.lap > 1) {
      car.lastLap = lapTime;
      if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
    }
    if (car.isPlayer && car.lap === TOTAL_LAPS) {
      race.banner = 'FINAL LAP';
      race.bannerUntil = race.time + 2.4;
      race.events.push('finalLap');
    }
    if (car.lap > TOTAL_LAPS && !car.finished) {
      car.finished = true;
      car.finishTime = race.time;
      race.events.push(car.isPlayer ? 'playerFinished' : 'aiFinished');
      if (car.isPlayer) race.phase = 'finished';
    }
  }
  car.wrongWay = clamped < -0.4 && carSpeed(car) > 60;
}

/** Standings: finished cars by time, the rest by progress. */
export function standings(race) {
  return [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

export function playerPosition(race) {
  return standings(race).indexOf(race.player) + 1;
}

/** Put a car back on the centerline at its current progress, facing forward. */
export function resetCarToTrack(race, car) {
  const p = pointAt(race.track, car.progress, 0);
  car.x = p.x;
  car.y = p.y;
  car.angle = p.angle;
  car.vx = 0;
  car.vy = 0;
  car.index = ((Math.round(car.progress) % race.track.count) + race.track.count) % race.track.count;
}

/**
 * Advance the whole race by dt.
 * playerInput comes from input.js; audio hooks read race.events.
 */
export function stepRace(race, playerInput, dt) {
  race.events.length = 0;

  if (race.phase === 'countdown') {
    race.countdown += dt;
    const lit = Math.min(3, Math.floor(race.countdown / 0.8));
    if (lit > race.lights) {
      race.lights = lit;
      race.events.push('light');
    }
    if (race.countdown >= 3.2) {
      race.phase = 'racing';
      race.lights = 4;
      race.time = 0;
      race.banner = 'GO!';
      race.bannerUntil = 1.1;
      race.events.push('go');
      for (const car of race.cars) car.lapStart = 0;
    }
    return;
  }

  race.time += dt;

  const locked = race.phase === 'finished';
  for (const car of race.cars) {
    let input;
    if (car.isPlayer) {
      input = locked
        ? { throttle: 0, brake: 0.6, steer: 0, handbrake: false }
        : playerInput;
    } else {
      input = driveAI(car, race.drivers.get(car.id), {
        track: race.track,
        playerProgress: race.player.progress,
        others: race.cars,
        time: race.time,
      });
      if (car.finished) input = { throttle: 0.35, brake: 0, steer: input.steer, handbrake: false };
    }
    const surface = surfaceAt(race, car);
    stepCar(car, input, dt, surface);
    updateProgress(race, car, dt);

    // Tire smoke and skid marks when the car is sliding.
    if (car.driftAmount > 55 && carSpeed(car) > 70) {
      const back = { x: car.x - Math.cos(car.angle) * 14, y: car.y - Math.sin(car.angle) * 14 };
      race.skids.push({ x: back.x, y: back.y, angle: car.angle, age: 0 });
      if (race.skids.length > 500) race.skids.shift();
      if (race.smoke.length < 90) {
        race.smoke.push({
          x: back.x + (Math.random() - 0.5) * 10,
          y: back.y + (Math.random() - 0.5) * 10,
          r: 5 + Math.random() * 6,
          age: 0,
          life: 0.55 + Math.random() * 0.4,
        });
      }
    }
    if (car.offRoad && carSpeed(car) > 90 && race.smoke.length < 90) {
      race.smoke.push({ x: car.x, y: car.y, r: 6, age: 0, life: 0.5, dust: true });
    }
  }

  for (let i = 0; i < race.cars.length; i += 1) {
    for (let j = i + 1; j < race.cars.length; j += 1) {
      if (collideCars(race.cars[i], race.cars[j])) race.events.push('bump');
    }
  }

  for (const s of race.smoke) { s.age += dt; s.r += dt * 14; }
  race.smoke = race.smoke.filter((s) => s.age < s.life);
  for (const s of race.skids) s.age += dt;
  race.skids = race.skids.filter((s) => s.age < 9);
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
