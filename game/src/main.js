// Boot and the one loop for Apex Circuit GP. Screens: title (pick a
// track and a car), race (countdown, three laps, finish), paused and
// results. The world advances in fixed 1/60 s steps; the renderer
// paints whatever state that leaves behind.
//
// ?shot=race|start|drift|finish (with &seed=N) stages that scene
// instead of running the loop and sets window.__shotReady once painted.

import { CAR_TYPES, carSpeed } from './car.js';
import { createRace, stepRace, resetCarToTrack, playerPosition } from './race.js';
import { TRACKS, buildTrack } from './tracks.js';
import { initInput, playerInput, wasPressed, clearPressed } from './input.js';
import {
  initAudio, resumeAudio, toggleMute, updateEngine, stopEngine,
  lightBeep, goBeep, bumpSound, finishJingle, uiClick,
} from './audio.js';
import { createRenderer } from './render.js';
import { stageShot, shotState } from './shots.js';

const STEP = 1 / 60;
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 7;

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);

// Pre-built tracks for the title-screen outlines; races build their own.
const titleTracks = TRACKS.map((def) => buildTrack(def, seed));

let screen = 'title';
let trackIndex = 0;
let carIndex = 0;
let race = null;

function announce(message) {
  status.textContent = message;
}

function startRace() {
  race = createRace(TRACKS[trackIndex], CAR_TYPES[carIndex], CAR_TYPES, seed);
  screen = 'race';
  announce(`Racing at ${TRACKS[trackIndex].name}. Watch the lights.`);
}

function handleRaceEvents() {
  for (const event of race.events) {
    if (event === 'light') lightBeep();
    else if (event === 'go') { goBeep(); announce('Go!'); }
    else if (event === 'bump') bumpSound();
    else if (event === 'finalLap') announce('Final lap.');
    else if (event === 'playerFinished') {
      finishJingle();
      announce(`Finished in position ${playerPosition(race)}.`);
    }
  }
}

function frame(now, last, accumulator) {
  requestAnimationFrame((t) => frame(t, now, accumulator));
  accumulator += Math.min((now - last) / 1000, MAX_FRAME);

  if (wasPressed('KeyM')) toggleMute();

  if (screen === 'title') {
    if (wasPressed('ArrowLeft') || wasPressed('KeyA')) { trackIndex = (trackIndex + TRACKS.length - 1) % TRACKS.length; uiClick(); }
    if (wasPressed('ArrowRight') || wasPressed('KeyD')) { trackIndex = (trackIndex + 1) % TRACKS.length; uiClick(); }
    if (wasPressed('ArrowUp') || wasPressed('KeyW')) { carIndex = (carIndex + CAR_TYPES.length - 1) % CAR_TYPES.length; uiClick(); }
    if (wasPressed('ArrowDown') || wasPressed('KeyS')) { carIndex = (carIndex + 1) % CAR_TYPES.length; uiClick(); }
    if (wasPressed('Enter')) startRace();
  } else if (screen === 'race') {
    if (wasPressed('KeyP') || wasPressed('Escape')) {
      screen = 'paused';
      stopEngine();
      announce('Paused.');
    } else if (wasPressed('KeyR')) {
      resetCarToTrack(race, race.player);
    }
  } else if (screen === 'paused') {
    if (wasPressed('KeyP') || wasPressed('Escape') || wasPressed('Enter')) {
      screen = 'race';
      announce('Racing.');
    } else if (wasPressed('KeyR')) {
      startRace();
    } else if (wasPressed('KeyT')) {
      screen = 'title';
      stopEngine();
    }
  } else if (screen === 'results') {
    if (wasPressed('Enter')) startRace();
    else if (wasPressed('KeyT')) screen = 'title';
  }
  clearPressed();

  if (screen === 'race' && race) {
    while (accumulator >= STEP) {
      stepRace(race, playerInput(), STEP);
      handleRaceEvents();
      accumulator -= STEP;
      if (race.phase === 'finished') {
        screen = 'results';
        stopEngine();
        break;
      }
    }
    const p = race.player;
    updateEngine(
      Math.min(1, carSpeed(p) / p.type.topSpeed),
      Math.min(1, p.driftAmount / 160),
      !p.offRoad,
    );
  } else {
    accumulator = 0;
  }

  renderer.draw({
    screen,
    race,
    tracks: titleTracks,
    carTypes: CAR_TYPES,
    trackIndex,
    carIndex,
  });
}

function runShot(name) {
  const scene = stageShot(name, seed);
  race = scene.race;
  screen = scene.screen;
  let painted = 0;
  function paint() {
    renderer.draw({
      screen,
      race,
      tracks: titleTracks,
      carTypes: CAR_TYPES,
      trackIndex,
      carIndex,
    });
    painted += 1;
    if (painted < 3) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

initInput(() => {
  initAudio();
  resumeAudio();
});

window.__apex = {
  state() {
    return {
      screen,
      trackIndex,
      carIndex,
      ...(race ? shotState(race) : {}),
      position: race ? playerPosition(race) : null,
    };
  },
  get race() { return race; },
};

if (shotName) {
  runShot(shotName);
} else {
  announce('Apex Circuit GP. Choose a track and a car, then press Enter to race.');
  requestAnimationFrame((t) => frame(t, t, 0));
}
