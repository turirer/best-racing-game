// Screenshot scenes behind ?shot=race|start|drift|finish. Each scene
// builds a real race and plays the real rules forward with an autopilot
// at the player's wheel, so the frame is what a short race really looks
// like and the same seed always gives the same frame.

import { CAR_TYPES, carSpeed } from './car.js';
import { createRace, stepRace } from './race.js';
import { driveAI, makeDriver } from './ai.js';
import { TRACKS, pointAt } from './tracks.js';

const STEP = 1 / 60;
const pilot = makeDriver(3, 0.92);

function autopilotInput(race) {
  return driveAI(race.player, pilot, {
    track: race.track,
    playerProgress: race.player.progress,
    others: race.cars,
    time: race.time,
  });
}

function skipCountdown(race) {
  race.phase = 'racing';
  race.lights = 4;
  race.time = 0;
  for (const car of race.cars) car.lapStart = 0;
}

/** Build the named scene; returns { screen, race } for the renderer. */
export function stageShot(name, seed = 7) {
  const race = createRace(TRACKS[0], CAR_TYPES[0], CAR_TYPES, seed);

  if (name === 'start') {
    // Two reds lit on the grid, gantry overhead.
    for (let i = 0; i < Math.round(1.7 / STEP); i += 1) {
      stepRace(race, { throttle: 0, brake: 0, steer: 0, handbrake: false }, STEP);
    }
    return { screen: 'race', race };
  }

  if (name === 'drift') {
    skipCountdown(race);
    // Park the player just before the tightest corner, already rolling,
    // then hold full lock and the handbrake through it so the frame
    // catches the slide, smoke and all.
    let hairpin = 0;
    for (let i = 0; i < race.track.count; i += 1) {
      if (race.track.samples[i].curv > race.track.samples[hairpin].curv) hairpin = i;
    }
    const count = race.track.count;
    const place = (car, progress, lateral, speed) => {
      const p = pointAt(race.track, progress, lateral);
      car.x = p.x;
      car.y = p.y;
      car.angle = p.angle;
      car.vx = Math.cos(p.angle) * speed;
      car.vy = Math.sin(p.angle) * speed;
      car.progress = progress;
      car.index = ((Math.round(progress) % count) + count) % count;
      car.lap = 2;
      car.lapStart = 12.4;
    };
    place(race.player, hairpin - 16, 6, 260);
    race.cars.forEach((other, i) => {
      if (other.isPlayer) return;
      place(other, hairpin - 44 + i * 10, (i % 2 === 0 ? -1 : 1) * 15, 215);
    });
    race.time = 41.2;
    // Which way does the hairpin turn?
    let turn = race.track.samples[(hairpin + 8) % count].angle - race.track.samples[hairpin].angle;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    const steerSign = turn > 0 ? 1 : -1;
    for (let i = 0; i < Math.round(0.6 / STEP); i += 1) {
      stepRace(race, { throttle: 0.7, brake: 0, steer: steerSign * 0.7, handbrake: true }, STEP);
    }
    return { screen: 'race', race };
  }

  if (name === 'finish') {
    skipCountdown(race);
    let guard = 0;
    while (race.phase !== 'finished' && guard < 60 * 240) {
      stepRace(race, autopilotInput(race), STEP);
      guard += 1;
    }
    return { screen: 'results', race };
  }

  // Default 'race': the field at full speed on the start straight,
  // lap 2 of 3, player mid-pack with rivals ahead and alongside.
  skipCountdown(race);
  const count = race.track.count;
  race.time = 66.4;
  const place = (car, progress, lateral, speed) => {
    const p = pointAt(race.track, progress, lateral);
    car.x = p.x;
    car.y = p.y;
    car.angle = p.angle;
    car.vx = Math.cos(p.angle) * speed;
    car.vy = Math.sin(p.angle) * speed;
    car.progress = progress;
    car.index = ((Math.round(progress) % count) + count) % count;
    car.lap = 2;
    car.lapStart = race.time - 13.8;
    car.lastLap = 52.0;
    car.bestLap = 51.2;
  };
  place(race.player, count + 58, -8, 308);
  const aiSpots = [
    [count + 86, 10, 318],
    [count + 74, -14, 312],
    [count + 60, 16, 305],
    [count + 44, -4, 300],
    [count + 30, 12, 296],
  ];
  race.cars.forEach((other, i) => {
    if (other.isPlayer) return;
    const [prog, lat, spd] = aiSpots[i - 1];
    place(other, prog, lat, spd);
  });
  for (let i = 0; i < Math.round(0.7 / STEP); i += 1) {
    stepRace(race, autopilotInput(race), STEP);
  }
  return { screen: 'race', race };
}

export function shotState(race) {
  const p = race.player;
  return {
    phase: race.phase,
    speed: Math.round(carSpeed(p)),
    lap: p.lap,
    progress: Math.round(p.progress),
    x: Math.round(p.x),
    y: Math.round(p.y),
  };
}
