// Drawing for Apex Circuit GP. The static track (grass, asphalt, kerbs,
// start gantry, trees, grandstand) is painted once onto an offscreen
// canvas at world size; each frame blits the camera window of it, then
// skid marks, smoke, cars and the HUD. Title, pause and results screens
// are drawn over the same canvas.

import { ROAD_HALF, seededRng } from './tracks.js';
import { carSpeed } from './car.js';
import { standings, playerPosition, formatTime, TOTAL_LAPS } from './race.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;
const FONT = 'Verdana, Geneva, sans-serif';

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  let trackCanvas = null;
  let trackFor = null;
  const cam = { x: 0, y: 0, init: false };

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    view.scale = Math.min(canvas.width / VIEW_W, canvas.height / VIEW_H);
    view.x = (canvas.width - VIEW_W * view.scale) / 2;
    view.y = (canvas.height - VIEW_H * view.scale) / 2;
  }
  resize();
  window.addEventListener('resize', resize);

  function text(value, x, y, size, color, align = 'left', weight = 'bold') {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(value, x, y);
  }

  function panel(x, y, w, h, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.fill();
  }

  // ---- static track painting -------------------------------------------

  function paintTrack(track) {
    const { bounds, samples, count, def } = track;
    const w = Math.ceil(bounds.maxX - bounds.minX);
    const h = Math.ceil(bounds.maxY - bounds.minY);
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const g = off.getContext('2d');
    g.translate(-bounds.minX, -bounds.minY);

    // Grass with a seeded speckle so the infield never looks flat.
    g.fillStyle = def.grass;
    g.fillRect(bounds.minX, bounds.minY, w, h);
    const rng = seededRng(4242);
    g.fillStyle = def.grassDark;
    for (let i = 0; i < 2600; i += 1) {
      const x = bounds.minX + rng() * w;
      const y = bounds.minY + rng() * h;
      g.fillRect(x, y, 5 + rng() * 9, 3 + rng() * 5);
    }

    const path = (offset) => {
      g.beginPath();
      for (let i = 0; i <= count; i += 1) {
        const s = samples[i % count];
        const x = s.x + s.nx * offset;
        const y = s.y + s.ny * offset;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
    };

    // Sand runoff, then asphalt.
    g.lineJoin = 'round';
    g.lineCap = 'round';
    path(0);
    g.strokeStyle = '#c9b183';
    g.lineWidth = (ROAD_HALF + 17) * 2;
    g.stroke();
    path(0);
    g.strokeStyle = '#3c4048';
    g.lineWidth = ROAD_HALF * 2;
    g.stroke();
    path(0);
    g.strokeStyle = 'rgba(255,255,255,0.05)';
    g.lineWidth = ROAD_HALF * 1.2;
    g.stroke();

    // Kerbs: alternating red and white dashes on both edges.
    for (const side of [-1, 1]) {
      path(side * (ROAD_HALF - 3));
      g.strokeStyle = '#e8e8e8';
      g.lineWidth = 7;
      g.setLineDash([16, 16]);
      g.stroke();
      g.strokeStyle = '#c93b32';
      g.lineDashOffset = 16;
      g.stroke();
      g.setLineDash([]);
      g.lineDashOffset = 0;
    }

    // Centre dashes.
    path(0);
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.lineWidth = 3;
    g.setLineDash([20, 26]);
    g.stroke();
    g.setLineDash([]);

    // Grid slots behind the line.
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineWidth = 3;
    for (let slot = 0; slot < 6; slot += 1) {
      const row = Math.floor(slot / 2);
      const col = slot % 2 === 0 ? -1 : 1;
      const idx = ((Math.round(-14 - row * 7) % count) + count) % count;
      const s = samples[idx];
      g.save();
      g.translate(s.x + s.nx * col * 21, s.y + s.ny * col * 21);
      g.rotate(s.angle);
      g.strokeRect(-19, -11, 38, 22);
      g.restore();
    }

    // Checkered start/finish line.
    const s0 = samples[0];
    g.save();
    g.translate(s0.x, s0.y);
    g.rotate(s0.angle);
    const cell = 9;
    for (let r = 0; r < 2; r += 1) {
      for (let c = 0; c < 10; c += 1) {
        g.fillStyle = (r + c) % 2 === 0 ? '#f4f4f4' : '#15161a';
        g.fillRect(-cell + r * cell, -ROAD_HALF + c * (ROAD_HALF * 2 / 10), cell, ROAD_HALF * 2 / 10);
      }
    }
    g.restore();

    // Start gantry with the circuit name.
    g.save();
    g.translate(s0.x, s0.y);
    g.rotate(s0.angle);
    g.fillStyle = '#23252c';
    g.fillRect(-5, -ROAD_HALF - 26, 10, 22);
    g.fillRect(-5, ROAD_HALF + 4, 10, 22);
    g.fillStyle = '#e2483d';
    g.fillRect(-9, -ROAD_HALF - 8, 18, ROAD_HALF * 2 + 16);
    g.fillStyle = '#ffffff';
    g.font = `bold 17px ${FONT}`;
    g.textAlign = 'center';
    g.save();
    g.rotate(Math.PI / 2);
    g.fillText('APEX CIRCUIT GP', 0, 6);
    g.restore();
    g.restore();

    // Grandstand along the start straight, crowd as seeded dots.
    const gs = samples[6];
    g.save();
    g.translate(gs.x + gs.nx * (ROAD_HALF + 66), gs.y + gs.ny * (ROAD_HALF + 66));
    g.rotate(gs.angle);
    g.fillStyle = '#4a4f5c';
    g.fillRect(-95, -26, 190, 52);
    g.fillStyle = '#39404d';
    g.fillRect(-95, -26, 190, 12);
    const crowd = seededRng(99);
    const crowdColors = ['#e8e3d8', '#d9534f', '#5bc0de', '#f0ad4e', '#9ccc65', '#ba68c8'];
    for (let i = 0; i < 260; i += 1) {
      g.fillStyle = crowdColors[Math.floor(crowd() * crowdColors.length)];
      g.fillRect(-90 + crowd() * 180, -10 + crowd() * 32, 4, 4);
    }
    g.restore();

    // Tire stacks on the outside of the tightest corners.
    for (let i = 0; i < count; i += 6) {
      const s = samples[i];
      if (s.curv < 0.0042) continue;
      const ahead = samples[(i + 4) % count];
      let d = ahead.angle - s.angle;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      const side = d > 0 ? 1 : -1; // turning left -> stack on the right
      const x = s.x + s.nx * side * (ROAD_HALF + 22);
      const y = s.y + s.ny * side * (ROAD_HALF + 22);
      for (let k = 0; k < 3; k += 1) {
        g.fillStyle = '#1d1f24';
        g.beginPath();
        g.arc(x + (k - 1) * 13, y + (k % 2) * 6, 8, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#cfd3da';
        g.lineWidth = 2;
        g.stroke();
      }
    }

    // Trees.
    for (const t of track.trees) {
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.beginPath();
      g.arc(t.x + 4, t.y + 5, t.r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = t.tone > 0.5 ? '#2f7a3d' : '#256b32';
      g.beginPath();
      g.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.beginPath();
      g.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.55, 0, Math.PI * 2);
      g.fill();
    }

    trackCanvas = off;
    trackFor = track;
  }

  // ---- cars --------------------------------------------------------------

  function drawCar(car, number) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.scale(1.28, 1.28);
    // Soft shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(2, 3, 19, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(car.angle);

    // Wheels; the fronts turn with the steering.
    ctx.fillStyle = '#141519';
    const wheel = (x, y, front) => {
      ctx.save();
      ctx.translate(x, y);
      if (front) ctx.rotate(car.steerVisual * 0.42);
      ctx.fillRect(-5, -2.6, 10, 5.2);
      ctx.restore();
    };
    wheel(11, -9.5, true);
    wheel(11, 9.5, true);
    wheel(-11, -9.5, false);
    wheel(-11, 9.5, false);

    // Body by silhouette.
    ctx.fillStyle = car.color;
    ctx.beginPath();
    if (car.type.shape === 'wedge') {
      ctx.moveTo(19, 0);
      ctx.lineTo(8, -8.5);
      ctx.lineTo(-16, -9);
      ctx.lineTo(-18, 0);
      ctx.lineTo(-16, 9);
      ctx.lineTo(8, 8.5);
    } else if (car.type.shape === 'rally') {
      ctx.roundRect(-17, -9.5, 34, 19, 4);
    } else {
      ctx.roundRect(-17, -9, 35, 18, 7);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Cabin, stripe and spoiler. The cabin stays small so the body
    // colour reads at a glance, even shrunk into a contact sheet.
    ctx.fillStyle = '#20242e';
    if (car.type.shape === 'rally') ctx.roundRect(-7, -5.5, 12, 11, 3);
    else ctx.roundRect(-6, -5, 11, 10, 4);
    ctx.fill();
    ctx.fillStyle = car.type.accent;
    ctx.fillRect(-15, -1.1, 30, 2.2);
    ctx.fillStyle = car.color;
    ctx.fillRect(-19, -10, 4, 20);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-19, -10, 4, 20);

    // Brake lights.
    if (car.brakeInput > 0) {
      ctx.fillStyle = '#ff4d4d';
      ctx.fillRect(-17.5, -7.5, 2.5, 4);
      ctx.fillRect(-17.5, 3.5, 2.5, 4);
    }

    // Number roundel.
    ctx.fillStyle = '#f5f5f5';
    ctx.beginPath();
    ctx.arc(1, 0, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22242b';
    ctx.font = `bold 8px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), 1, 0.5);
    ctx.restore();
  }

  // ---- HUD ----------------------------------------------------------------

  function drawMinimap(race, x, y, w, h) {
    const { track } = race;
    const { bounds } = track;
    panel(x - 6, y - 6, w + 12, h + 12, 'rgba(10,12,16,0.55)');
    const sx = w / (bounds.maxX - bounds.minX);
    const sy = h / (bounds.maxY - bounds.minY);
    const s = Math.min(sx, sy);
    const ox = x + (w - (bounds.maxX - bounds.minX) * s) / 2;
    const oy = y + (h - (bounds.maxY - bounds.minY) * s) / 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= track.count; i += 2) {
      const p = track.samples[i % track.count];
      const px = ox + (p.x - bounds.minX) * s;
      const py = oy + (p.y - bounds.minY) * s;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    for (const car of race.cars) {
      const px = ox + (car.x - bounds.minX) * s;
      const py = oy + (car.y - bounds.minY) * s;
      ctx.fillStyle = car.isPlayer ? '#ffffff' : car.color;
      ctx.beginPath();
      ctx.arc(px, py, car.isPlayer ? 4.4 : 3.4, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#e2483d';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  function drawHud(race) {
    const player = race.player;
    const kmh = Math.round(carSpeed(player) * 0.52);
    const pos = playerPosition(race);

    panel(18, 16, 252, 104, 'rgba(10,12,16,0.55)');
    text(`LAP ${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 34, 52, 30, '#ffffff');
    text(`POS ${pos}/${race.cars.length}`, 34, 90, 30, '#ffd34d');
    text(race.track.def.name, 150, 48, 15, '#c8cedb', 'left', 'normal');
    text(`BEST ${formatTime(player.bestLap)}`, 150, 72, 15, '#c8cedb', 'left', 'normal');
    text(`LAST ${formatTime(player.lastLap)}`, 150, 94, 15, '#c8cedb', 'left', 'normal');

    panel(VIEW_W / 2 - 92, 16, 184, 52, 'rgba(10,12,16,0.55)');
    text(formatTime(race.time), VIEW_W / 2, 54, 30, '#ffffff', 'center');

    // Speedometer, bottom right.
    panel(VIEW_W - 236, VIEW_H - 128, 218, 110, 'rgba(10,12,16,0.55)');
    text(String(kmh), VIEW_W - 84, VIEW_H - 58, 52, '#ffffff', 'right');
    text('km/h', VIEW_W - 72, VIEW_H - 58, 18, '#c8cedb', 'left', 'normal');
    const frac = Math.min(1, carSpeed(player) / player.type.topSpeed);
    ctx.fillStyle = '#2c3038';
    ctx.fillRect(VIEW_W - 218, VIEW_H - 44, 182, 10);
    ctx.fillStyle = frac > 0.85 ? '#e2483d' : '#ffd34d';
    ctx.fillRect(VIEW_W - 218, VIEW_H - 44, 182 * frac, 10);

    drawMinimap(race, 24, VIEW_H - 196, 196, 150);

    text('WASD / arrows drive · SPACE handbrake · R reset · P pause · M mute',
      VIEW_W / 2, VIEW_H - 16, 14, 'rgba(255,255,255,0.65)', 'center', 'normal');

    if (player.offRoad && race.phase === 'racing') {
      text('OFF TRACK', VIEW_W / 2, 118, 24, '#ffb84d', 'center');
    }
    if (player.wrongWay && race.phase === 'racing') {
      text('WRONG WAY!', VIEW_W / 2, 148, 28, '#ff5b4d', 'center');
    }

    if (race.phase === 'countdown') {
      for (let i = 0; i < 3; i += 1) {
        ctx.fillStyle = i < race.lights ? '#e2483d' : '#3a3d45';
        ctx.beginPath();
        ctx.arc(VIEW_W / 2 - 52 + i * 52, 128, 20, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#101216';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      text('Get ready…', VIEW_W / 2, 186, 22, '#ffffff', 'center');
    }

    if (race.banner && race.time < race.bannerUntil) {
      text(race.banner, VIEW_W / 2, 210, 64, race.banner === 'GO!' ? '#7ee787' : '#ffd34d', 'center');
    }
  }

  // ---- screens --------------------------------------------------------------

  function drawTrackOutline(track, x, y, w, h, color) {
    const { bounds } = track;
    const s = Math.min(w / (bounds.maxX - bounds.minX), h / (bounds.maxY - bounds.minY));
    const ox = x + (w - (bounds.maxX - bounds.minX) * s) / 2;
    const oy = y + (h - (bounds.maxY - bounds.minY) * s) / 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i <= track.count; i += 2) {
      const p = track.samples[i % track.count];
      const px = ox + (p.x - bounds.minX) * s;
      const py = oy + (p.y - bounds.minY) * s;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  }

  function statBar(x, y, w, label, frac) {
    text(label, x, y + 4, 12, '#c8cedb', 'left', 'normal');
    ctx.fillStyle = '#2c3038';
    ctx.fillRect(x + 52, y - 6, w, 9);
    ctx.fillStyle = '#ffd34d';
    ctx.fillRect(x + 52, y - 6, w * Math.max(0, Math.min(1, frac)), 9);
  }

  function drawTitle(viewState) {
    const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    grad.addColorStop(0, '#171a26');
    grad.addColorStop(1, '#0d0f16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    text('APEX CIRCUIT GP', VIEW_W / 2, 108, 72, '#ffffff', 'center');
    text('Three laps. Six cars. No mercy in the hairpins.', VIEW_W / 2, 146, 20, '#ffd34d', 'center', 'normal');

    // Track cards.
    viewState.tracks.forEach((track, i) => {
      const x = 190 + i * 470;
      const y = 186;
      const selected = viewState.trackIndex === i;
      panel(x, y, 430, 196, selected ? 'rgba(226,72,61,0.22)' : 'rgba(255,255,255,0.06)');
      ctx.strokeStyle = selected ? '#e2483d' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = selected ? 3 : 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, 430, 196, 14);
      ctx.stroke();
      drawTrackOutline(track, x + 24, y + 16, 382, 104, selected ? '#ffffff' : '#9aa3b5');
      text(track.def.name, x + 215, y + 152, 26, '#ffffff', 'center');
      text(track.def.tagline, x + 215, y + 178, 15, '#c8cedb', 'center', 'normal');
    });
    text('← → choose track', VIEW_W / 2, 414, 15, '#8b93a5', 'center', 'normal');

    // Car cards.
    viewState.carTypes.forEach((type, i) => {
      const x = 150 + i * 340;
      const y = 438;
      const selected = viewState.carIndex === i;
      panel(x, y, 310, 150, selected ? 'rgba(255,211,77,0.16)' : 'rgba(255,255,255,0.06)');
      ctx.strokeStyle = selected ? '#ffd34d' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = selected ? 3 : 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, 310, 150, 14);
      ctx.stroke();
      const ghost = { x: x + 58, y: y + 44, angle: 0, color: type.color, type, steerVisual: 0, brakeInput: 0 };
      ctx.save();
      ctx.translate(ghost.x, ghost.y);
      ctx.scale(1.5, 1.5);
      ctx.translate(-ghost.x, -ghost.y);
      drawCar(ghost, 7);
      ctx.restore();
      text(type.name, x + 104, y + 40, 21, '#ffffff');
      text(type.blurb, x + 104, y + 62, 12.5, '#c8cedb', 'left', 'normal');
      statBar(x + 18, y + 92, 200, 'SPEED', type.topSpeed / 380);
      statBar(x + 18, y + 114, 200, 'ACCEL', type.accel / 200);
      statBar(x + 18, y + 136, 200, 'GRIP', type.grip / 9);
    });
    text('↑ ↓ choose car', VIEW_W / 2, 618, 15, '#8b93a5', 'center', 'normal');

    text('ENTER — RACE', VIEW_W / 2, 664, 30, '#7ee787', 'center');
    text('Drive: WASD / arrows · Handbrake: SPACE · Reset: R · Pause: P · Mute: M',
      VIEW_W / 2, 694, 15, '#c8cedb', 'center', 'normal');
  }

  function drawResults(race) {
    ctx.fillStyle = 'rgba(6,8,12,0.72)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const rows = standings(race);
    const playerPos = rows.indexOf(race.player) + 1;
    text(playerPos === 1 ? 'VICTORY!' : `FINISH — P${playerPos}`, VIEW_W / 2, 150, 56,
      playerPos === 1 ? '#ffd34d' : '#ffffff', 'center');
    text(`${race.track.def.name} · ${TOTAL_LAPS} laps`, VIEW_W / 2, 186, 19, '#c8cedb', 'center', 'normal');

    const x = VIEW_W / 2 - 330;
    let y = 224;
    panel(x - 18, y - 34, 696, rows.length * 44 + 52, 'rgba(14,16,22,0.9)');
    text('POS', x + 8, y, 16, '#8b93a5');
    text('DRIVER', x + 84, y, 16, '#8b93a5');
    text('TIME', x + 380, y, 16, '#8b93a5');
    text('BEST LAP', x + 520, y, 16, '#8b93a5');
    y += 16;
    rows.forEach((car, i) => {
      y += 44;
      if (car.isPlayer) {
        ctx.fillStyle = 'rgba(255,211,77,0.18)';
        ctx.fillRect(x - 10, y - 28, 680, 38);
      }
      ctx.fillStyle = car.color;
      ctx.fillRect(x + 56, y - 16, 18, 12);
      text(String(i + 1), x + 16, y, 22, '#ffffff');
      text(car.name, x + 84, y, 22, car.isPlayer ? '#ffd34d' : '#ffffff');
      const timeText = car.finished
        ? formatTime(car.finishTime)
        : `+${Math.max(0, Math.round((rows[0].progress - car.progress) / race.track.count * 10) / 10)} lap`;
      text(timeText, x + 380, y, 20, '#c8cedb', 'left', 'normal');
      text(formatTime(car.bestLap), x + 520, y, 20, '#c8cedb', 'left', 'normal');
    });
    text('ENTER — race again · T — title screen', VIEW_W / 2, y + 64, 20, '#7ee787', 'center');
  }

  // ---- main draw --------------------------------------------------------------

  function draw(viewState) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#265c2c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);

    if (viewState.screen === 'title') {
      drawTitle(viewState);
      return;
    }

    const race = viewState.race;
    if (!race) return;
    if (trackFor !== race.track) paintTrack(race.track);

    const player = race.player;
    const lookX = player.x + player.vx * 0.35;
    const lookY = player.y + player.vy * 0.35;
    if (!cam.init) { cam.x = lookX; cam.y = lookY; cam.init = true; }
    cam.x += (lookX - cam.x) * 0.12;
    cam.y += (lookY - cam.y) * 0.12;
    const shake = player.rumble > 0 ? (Math.random() - 0.5) * 5 * player.rumble : 0;
    const b = race.track.bounds;
    const camX = Math.max(b.minX, Math.min(b.maxX - VIEW_W, cam.x - VIEW_W / 2)) + shake;
    const camY = Math.max(b.minY, Math.min(b.maxY - VIEW_H, cam.y - VIEW_H / 2)) + shake;

    ctx.save();
    ctx.translate(-camX, -camY);
    ctx.drawImage(trackCanvas, race.track.bounds.minX, race.track.bounds.minY);

    // Skid marks.
    ctx.strokeStyle = 'rgba(18,18,20,0.5)';
    ctx.lineWidth = 4;
    for (const s of race.skids) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.globalAlpha = Math.max(0, 0.55 - s.age * 0.06);
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.lineTo(6, 0);
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    // Smoke and dust.
    for (const s of race.smoke) {
      ctx.fillStyle = s.dust ? 'rgba(196,170,120,0.35)' : 'rgba(230,230,235,0.4)';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    race.cars.forEach((car, i) => {
      if (!car.isPlayer) drawCar(car, i + 1);
    });
    drawCar(player, 7);
    ctx.restore();

    if (viewState.screen !== 'results') drawHud(race);

    if (viewState.screen === 'paused') {
      ctx.fillStyle = 'rgba(6,8,12,0.66)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      text('PAUSED', VIEW_W / 2, VIEW_H / 2 - 10, 56, '#ffffff', 'center');
      text('P — resume · R — restart race · T — title', VIEW_W / 2, VIEW_H / 2 + 34, 19, '#c8cedb', 'center', 'normal');
    }
    if (viewState.screen === 'results') drawResults(race);
  }

  return { draw };
}
