// Comet Kart Cup — game shell: input, camera, menus, sound and the main loop.
//
// The simulation lives in race.js, the drawing in render.js, the circuit in
// track.js; this file wires them to the page. It also implements the
// deterministic screenshot scenes (?shot=start|play|items|end&seed=N): the
// race is simulated headlessly with the autopilot driving every kart for a
// fixed number of steps, then one frame is drawn — so the screenshots in the
// repository are real renders of exactly this code, reproducible by anyone.

import { createRace, stepRace } from './race.js';
import { drawFrame } from './render.js';
import { pointAt, startS, worldBounds } from './track.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const view = { w: canvas.width, h: canvas.height };
const menuEl = document.getElementById('menu');
const againEl = document.getElementById('again');
const touchEl = document.getElementById('touch');

const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');
const seed = Number(params.get('seed') || 7);

let race = createRace(seed);
let mode = 'menu'; // menu -> racing (countdown inside race) -> results
let paused = false;
let muted = false;
let resultsShownAt = null;
let wallTime = 0;
const camera = { x: 0, y: 0, zoom: 0.34 };

// ---- Input ----

const keys = new Set();
const touch = { left: false, right: false, gas: false, brake: false, drift: false, item: false };
let itemQueued = false;

addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  if (event.repeat) return;
  keys.add(key);
  if (key === ' ' || key === 'e') itemQueued = true;
  if (key === 'p' || key === 'escape') togglePause();
  if (key === 'm') muted = !muted;
  if (key === 'r' && mode !== 'menu') startRace();
  if (key === 'enter' && mode !== 'racing') startRace();
});
addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));

for (const button of touchEl.querySelectorAll('button')) {
  const name = button.dataset.hold;
  const press = (event) => {
    event.preventDefault();
    touch[name] = true;
    if (name === 'item') itemQueued = true;
    button.classList.add('held');
  };
  const release = (event) => {
    event.preventDefault();
    touch[name] = false;
    button.classList.remove('held');
  };
  button.addEventListener('pointerdown', press);
  button.addEventListener('pointerup', release);
  button.addEventListener('pointerleave', release);
  button.addEventListener('pointercancel', release);
}

function playerInput() {
  const left = keys.has('arrowleft') || keys.has('a') || touch.left;
  const right = keys.has('arrowright') || keys.has('d') || touch.right;
  const input = {
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    throttle: keys.has('arrowup') || keys.has('w') || touch.gas,
    brake: keys.has('arrowdown') || keys.has('s') || touch.brake,
    drift: keys.has('shift') || touch.drift,
    useItem: itemQueued,
  };
  itemQueued = false;
  return input;
}

// ---- Sound: tiny WebAudio blips, no audio files ----

let audio = null;
function ensureAudio() {
  if (!audio) {
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; }
  }
  if (audio && audio.state === 'suspended') audio.resume();
}
function blip(freq, seconds, type = 'square', gain = 0.05, slideTo = null) {
  if (!audio || muted) return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + seconds);
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  osc.connect(amp).connect(audio.destination);
  osc.start(t);
  osc.stop(t + seconds);
}
function playEventSounds() {
  for (const event of race.events.splice(0)) {
    if (event.type === 'count') blip(event.value === 0 ? 880 : 440, 0.16);
    else if (event.type === 'go') blip(880, 0.4, 'square', 0.06, 1320);
    else if (event.type === 'pickup' && event.kart.isPlayer) blip(990, 0.14, 'sine', 0.07, 1480);
    else if (event.type === 'useItem' && event.kart.isPlayer) blip(520, 0.22, 'sawtooth', 0.045, 1040);
    else if (event.type === 'pad' && event.kart.isPlayer) blip(660, 0.2, 'sawtooth', 0.04, 1180);
    else if (event.type === 'driftBoost' && event.kart.isPlayer) blip(740, 0.18, 'sawtooth', 0.04, 1240);
    else if (event.type === 'spin' && event.kart.isPlayer) {
      blip(420, 0.5, 'square', 0.055, 110);
      race.banner = 'SPUN OUT!';
      race.bannerT = 1.2;
    } else if (event.type === 'shieldBlock' && event.kart.isPlayer) blip(1180, 0.18, 'sine', 0.06);
    else if (event.type === 'bump') blip(150, 0.1, 'triangle', 0.06, 90);
    else if (event.type === 'lap') blip(784, 0.16, 'sine', 0.06, 1046);
    else if (event.type === 'finish' && event.kart.isPlayer) {
      blip(659, 0.18, 'square', 0.055);
      setTimeout(() => blip(880, 0.18, 'square', 0.055), 170);
      setTimeout(() => blip(1175, 0.42, 'square', 0.06), 340);
    }
  }
}

// ---- Flow ----

function startRace() {
  ensureAudio();
  race = createRace(shotMode ? seed : Math.floor(Math.random() * 100000));
  mode = 'racing';
  paused = false;
  resultsShownAt = null;
  menuEl.hidden = true;
  againEl.hidden = true;
  snapCameraToPlayer(0.8);
}
document.getElementById('start').addEventListener('click', startRace);
againEl.addEventListener('click', startRace);

function togglePause() {
  if (mode === 'racing' && race.phase !== 'finished') paused = !paused;
}

function snapCameraToPlayer(zoom) {
  camera.x = race.player.x;
  camera.y = race.player.y;
  camera.zoom = zoom;
}

function updateCamera(dt) {
  if (mode === 'menu') {
    camera.x = (worldBounds.minX + worldBounds.maxX) / 2;
    camera.y = (worldBounds.minY + worldBounds.maxY) / 2;
    camera.zoom = Math.min(view.w / (worldBounds.maxX - worldBounds.minX),
      view.h / (worldBounds.maxY - worldBounds.minY)) * 1.04;
    return;
  }
  const player = race.player;
  // Look ahead along the velocity so corners arrive with warning; pull the
  // zoom back a touch as speed (and boost) builds.
  const targetX = player.x + player.vx * 0.34;
  const targetY = player.y + player.vy * 0.34;
  const ease = Math.min(1, dt * 4.2);
  camera.x += (targetX - camera.x) * ease;
  camera.y += (targetY - camera.y) * ease;
  const speedFrac = Math.min(1, Math.abs(player.speed) / 560);
  const targetZoom = race.phase === 'countdown' ? 0.8 : 1.02 - speedFrac * 0.13;
  camera.zoom += (targetZoom - camera.zoom) * Math.min(1, dt * 2.2);
}

// ---- Screenshot scenes (deterministic, autopilot-driven) ----

function simulate(seconds, dt = 1 / 60) {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    stepRace(race, dt, null);
    race.events.length = 0;
  }
}

function setupShot(kind) {
  menuEl.hidden = true;
  touchEl.hidden = true;
  mode = 'racing';
  if (kind === 'start') {
    simulate(0.55); // countdown showing 3, full grid in frame
    const gridCentre = pointAt(startS - 120, 0);
    camera.x = gridCentre.x + 60;
    camera.y = gridCentre.y;
    camera.zoom = 0.82;
  } else if (kind === 'play') {
    // Countdown plus a chosen slice of racing (default ~15 s, pack still
    // close); ?t= overrides the slice when re-taking the screenshot.
    simulate(3.4 + Number(params.get('t') || 11));
    snapCameraToPlayer(0.97);
    camera.x += race.player.vx * 0.3;
    camera.y += race.player.vy * 0.3;
  } else if (kind === 'items') {
    // Race until the player is holding an item with rivals and a fresh item
    // row in view — the comeback moment the items exist for.
    simulate(3.4 + 9);
    for (let t = 0; t < 55; t += 1 / 60) {
      stepRace(race, 1 / 60, null);
      race.events.length = 0;
      const player = race.player;
      const rivalsNear = race.karts.filter((k) => k !== player
        && Math.hypot(k.x - player.x, k.y - player.y) < 470).length;
      const boxAhead = race.boxes.some((b) => {
        if (!b.active) return false;
        const dx = b.x - player.x;
        const dy = b.y - player.y;
        const dist = Math.hypot(dx, dy);
        return dist < 500
          && (dx * Math.cos(player.angle) + dy * Math.sin(player.angle)) / dist > 0.25;
      });
      if (player.item && rivalsNear >= 3 && boxAhead && player.speed > 270 && race.time > 13) break;
    }
    snapCameraToPlayer(0.97);
    camera.x += race.player.vx * 0.3;
    camera.y += race.player.vy * 0.3;
  } else if (kind === 'end') {
    // Whole race at double step rate, then let the tail finish for the table.
    for (let t = 0; t < 300 && !race.karts.every((k) => k.finished); t += 1 / 30) {
      stepRace(race, 1 / 30, null);
      race.events.length = 0;
    }
    simulate(0.4);
    mode = 'results';
    snapCameraToPlayer(0.9);
  }
  drawFrame(ctx, race, camera, view, {
    time: 12.34, muted: false, showResults: kind === 'end',
  });
  window.__shotReady = true;
}

// ---- Main loop ----

let lastTimestamp = null;
let accumulator = 0;
function frame(timestamp) {
  requestAnimationFrame(frame);
  if (lastTimestamp == null) lastTimestamp = timestamp;
  const elapsed = Math.min(0.1, (timestamp - lastTimestamp) / 1000);
  lastTimestamp = timestamp;
  wallTime += elapsed;

  if (mode !== 'menu' && !paused) {
    accumulator += elapsed;
    const step = 1 / 60;
    let guard = 0;
    while (accumulator >= step && guard < 6) {
      const input = race.phase === 'finished' ? null : playerInput();
      stepRace(race, step, input);
      accumulator -= step;
      guard++;
    }
    if (guard === 6) accumulator = 0;
    playEventSounds();
    if (race.phase === 'finished' && mode === 'racing') {
      if (resultsShownAt == null) resultsShownAt = wallTime + 1.4;
      if (wallTime >= resultsShownAt) {
        mode = 'results';
        againEl.hidden = false;
      }
    }
  }
  updateCamera(elapsed);
  drawFrame(ctx, race, camera, view, {
    time: wallTime,
    muted,
    paused,
    showHud: mode !== 'menu',
    showResults: mode === 'results',
  });
}

window.__race = () => race;
if (shotMode) setupShot(shotMode);
else requestAnimationFrame(frame);
