// Race simulation for Comet Kart Cup: eight karts, one player and seven AI
// rivals, over three laps of Sunpetal Circuit.
//
// Every kart — player included — is driven through the same physics step
// from an input record {steer, throttle, brake, drift, useItem}. The player
// fills that record from the keyboard, touch buttons or (in screenshot mode)
// the autopilot; each AI rival fills it from its racing-line controller. That
// symmetry keeps the AI honest: it wins by line and timing, not by physics
// the player does not have.

import {
  HALF_WIDTH, TOTAL_LAPS, boostPads, itemRows, mulberry32, nearestOnTrack,
  pointAt, sDelta, shortcut, shortcutDistance, startS, totalLength,
} from './track.js';

export const ITEM_INFO = {
  turbo: { label: 'TURBO', color: '#ff9f1c', glyph: '»' },
  comet: { label: 'COMET BOOST', color: '#ffd60a', glyph: '★' },
  shield: { label: 'AEGIS SHIELD', color: '#4cc9f0', glyph: '◍' },
  slick: { label: 'OIL SLICK', color: '#b388ff', glyph: '●' },
};

const ROSTER = [
  { name: 'YOU', driver: 'Nova', body: '#00b4a2', trim: '#e8fffb', helmet: '#ffd60a' },
  { name: 'PIP', driver: 'Pip', body: '#ef476f', trim: '#ffe3ec', helmet: '#ffffff' },
  { name: 'ZARA', driver: 'Zara', body: '#7b2ff7', trim: '#e9dcff', helmet: '#ffd60a' },
  { name: 'MILO', driver: 'Milo', body: '#ff8500', trim: '#ffedd5', helmet: '#173f5f' },
  { name: 'FERN', driver: 'Fern', body: '#38b000', trim: '#e6ffd9', helmet: '#ffffff' },
  { name: 'OTTO', driver: 'Otto', body: '#4361ee', trim: '#dbe4ff', helmet: '#ef476f' },
  { name: 'LUX', driver: 'Lux', body: '#f72585', trim: '#ffe0ef', helmet: '#4361ee' },
  { name: 'BRAM', driver: 'Bram', body: '#8d6e63', trim: '#f3e5dc', helmet: '#38b000' },
];

const BASE_TOP_SPEED = 448;
const KART_RADIUS = 21;

function makeKart(spec, slot, rng) {
  // Grid: two columns behind the line, pole position front-left.
  const row = Math.floor(slot / 2);
  const col = slot % 2 === 0 ? -42 : 42;
  const s = startS - 64 - row * 74;
  const p = pointAt(s, col);
  return {
    ...spec,
    isPlayer: slot === 0,
    slot,
    x: p.x, y: p.y, vx: 0, vy: 0,
    angle: p.heading,
    steerVisual: 0,
    speed: 0,
    s, lateral: col, trackIndex: p.index,
    progress: -64 - row * 74,
    lap: 1,
    position: slot + 1,
    item: null,
    boostT: 0, shieldT: 0, spinT: 0, cometT: 0,
    drifting: 0, driftCharge: 0,
    offTrack: false, onDirt: false,
    finished: false, finishTime: null,
    lapStartTime: 0, lastLapTime: null, bestLapTime: null,
    skill: slot === 0 ? 1 : 0.925 + rng() * 0.062,
    lanePhase: rng() * Math.PI * 2,
    laneWander: 10 + rng() * 22,
    itemHoldT: 0,
    padCooldown: 0,
    bumpCooldown: 0,
  };
}

export function createRace(seed = 7) {
  const rng = mulberry32(seed * 7919 + 13);
  // Player starts on pole in the menu race; the field order behind is shuffled
  // by seed so rematches do not always face the same neighbours.
  const aiSpecs = ROSTER.slice(1);
  for (let i = aiSpecs.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [aiSpecs[i], aiSpecs[j]] = [aiSpecs[j], aiSpecs[i]];
  }
  const karts = [makeKart(ROSTER[0], 0, rng),
    ...aiSpecs.map((spec, i) => makeKart(spec, i + 1, rng))];
  const boxes = itemRows.flatMap((row) => row.lanes.map((lane) => {
    const p = pointAt(row.s, lane);
    return { x: p.x, y: p.y, s: row.s, lane, active: true, respawnT: 0, spin: rng() * 6 };
  }));
  return {
    seed,
    rng,
    karts,
    player: karts[0],
    boxes,
    slicks: [],
    particles: [],
    events: [],
    phase: 'countdown', // countdown -> racing -> finished (player done)
    countT: 3.4,
    lastCountShown: 4,
    time: 0,
    banner: null,
    bannerT: 0,
  };
}

function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function grantItem(race, kart) {
  // Comeback weighting: leaders mostly draw defence, the back of the field
  // draws speed. Nobody in first place gets a comet.
  const r = race.rng();
  const pos = kart.position;
  let item;
  if (pos <= 2) item = r < 0.42 ? 'slick' : r < 0.82 ? 'shield' : 'turbo';
  else if (pos <= 5) item = r < 0.45 ? 'turbo' : r < 0.68 ? 'shield' : r < 0.88 ? 'slick' : 'comet';
  else item = r < 0.5 ? 'comet' : r < 0.85 ? 'turbo' : 'shield';
  kart.item = item;
  kart.itemHoldT = 0.8 + race.rng() * 3.2;
  race.events.push({ type: 'pickup', kart, item });
}

function useItem(race, kart) {
  if (!kart.item || kart.spinT > 0) return;
  const item = kart.item;
  kart.item = null;
  if (item === 'turbo') kart.boostT = Math.max(kart.boostT, 1.7);
  else if (item === 'comet') { kart.boostT = Math.max(kart.boostT, 3.4); kart.cometT = 3.4; }
  else if (item === 'shield') kart.shieldT = 9;
  else if (item === 'slick') {
    race.slicks.push({
      x: kart.x - Math.cos(kart.angle) * 34,
      y: kart.y - Math.sin(kart.angle) * 34,
      owner: kart, age: 0, life: 26,
    });
  }
  race.events.push({ type: 'useItem', kart, item });
}

function spinOut(race, kart, cause) {
  if (kart.cometT > 0) return;
  if (kart.shieldT > 0) {
    kart.shieldT = 0;
    race.events.push({ type: 'shieldBlock', kart });
    burst(race, kart.x, kart.y, '#4cc9f0', 16, 130);
    return;
  }
  kart.spinT = 1.15;
  kart.boostT = 0;
  kart.drifting = 0;
  kart.driftCharge = 0;
  race.events.push({ type: 'spin', kart, cause });
  burst(race, kart.x, kart.y, '#ffffff', 14, 110);
}

export function burst(race, x, y, color, count, power) {
  for (let i = 0; i < count; i++) {
    const a = race.rng() * Math.PI * 2;
    const v = power * (0.35 + race.rng() * 0.85);
    race.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: 0.45 + race.rng() * 0.55, maxLife: 1, color, r: 2.5 + race.rng() * 3.5, drag: 2.4,
    });
  }
}

function stepKart(race, kart, input, dt) {
  const fx = Math.cos(kart.angle);
  const fy = Math.sin(kart.angle);
  const forwardSpeed = kart.vx * fx + kart.vy * fy;
  kart.speed = forwardSpeed;

  // Surface under the kart decides grip and the speed ceiling.
  const near = nearestOnTrack(kart.x, kart.y, kart.trackIndex);
  kart.trackIndex = near.index;
  kart.lateral = near.lateral;
  const onAsphalt = near.distance <= HALF_WIDTH;
  const onDirt = !onAsphalt && shortcutDistance(kart.x, kart.y) <= shortcut.width / 2;
  kart.offTrack = !onAsphalt && !onDirt;
  kart.onDirt = onDirt;

  if (race.phase !== 'countdown') {
    const delta = Math.max(-70, Math.min(70, sDelta(kart.s, near.s)));
    if (!kart.finished) kart.progress += delta;
  }
  kart.s = near.s;

  const spinning = kart.spinT > 0;
  if (spinning) {
    kart.spinT -= dt;
    kart.angle += dt * 9.5;
    kart.vx *= Math.max(0, 1 - 3.2 * dt);
    kart.vy *= Math.max(0, 1 - 3.2 * dt);
    return;
  }
  if (race.phase === 'countdown') return;

  // Steering: turn rate grows with speed, then eases off at full pace so the
  // kart feels planted rather than twitchy. Drifting sharpens the turn and
  // lets the velocity lag the nose, which is where the slide comes from.
  const speedRatio = Math.min(1, Math.abs(forwardSpeed) / BASE_TOP_SPEED);
  const wantDrift = input.drift && Math.abs(input.steer) > 0.25 && forwardSpeed > 215;
  if (wantDrift && kart.drifting === 0) kart.drifting = Math.sign(input.steer);
  if (!input.drift || forwardSpeed < 130) {
    if (kart.drifting !== 0 && kart.driftCharge > 0.55) {
      kart.boostT = Math.max(kart.boostT, 0.55 + kart.driftCharge * 0.5);
      race.events.push({ type: 'driftBoost', kart });
    }
    kart.drifting = 0;
    kart.driftCharge = 0;
  }
  if (kart.drifting !== 0) kart.driftCharge = Math.min(1.6, kart.driftCharge + dt);

  const turnBase = kart.drifting !== 0 ? 2.55 : 1.92;
  const turn = input.steer * turnBase * (0.32 + 0.68 * Math.min(1, speedRatio * 2.4));
  kart.angle += turn * dt * (forwardSpeed < -4 ? -1 : 1);
  kart.steerVisual += (input.steer - kart.steerVisual) * Math.min(1, dt * 10);

  // Engine, brake and reverse, capped by surface and boost state.
  let topSpeed = BASE_TOP_SPEED * kart.skill;
  if (kart.offTrack) topSpeed *= 0.46;
  else if (onDirt) topSpeed *= 0.84;
  if (kart.boostT > 0) topSpeed *= 1.34;
  kart.boostT = Math.max(0, kart.boostT - dt);
  kart.cometT = Math.max(0, kart.cometT - dt);
  kart.shieldT = Math.max(0, kart.shieldT - dt);
  kart.padCooldown = Math.max(0, kart.padCooldown - dt);
  kart.bumpCooldown = Math.max(0, kart.bumpCooldown - dt);

  const nfx = Math.cos(kart.angle);
  const nfy = Math.sin(kart.angle);
  if (input.throttle) {
    const accel = kart.boostT > 0 ? 520 : 335;
    if (forwardSpeed < topSpeed) {
      kart.vx += nfx * accel * dt;
      kart.vy += nfy * accel * dt;
    }
  }
  if (input.brake) {
    if (forwardSpeed > 24) {
      kart.vx -= nfx * 560 * dt;
      kart.vy -= nfy * 560 * dt;
    } else if (forwardSpeed > -118) {
      kart.vx -= nfx * 210 * dt;
      kart.vy -= nfy * 210 * dt;
    }
  }

  // Grip: bleed off the sideways part of velocity. Less grip while drifting
  // or on grass; that single number is most of the kart's character.
  const fSpeed = kart.vx * nfx + kart.vy * nfy;
  const latX = kart.vx - nfx * fSpeed;
  const latY = kart.vy - nfy * fSpeed;
  const grip = kart.drifting !== 0 ? 2.1 : kart.offTrack ? 4.6 : 8.5;
  const keep = Math.exp(-grip * dt);
  kart.vx = nfx * fSpeed + latX * keep;
  kart.vy = nfy * fSpeed + latY * keep;

  // Rolling drag, stronger off the asphalt, plus a soft ceiling so boost
  // speed decays back to the surface limit instead of clipping.
  const drag = kart.offTrack ? 1.15 : onDirt ? 0.42 : 0.16;
  const dragKeep = Math.exp(-drag * dt);
  kart.vx *= dragKeep;
  kart.vy *= dragKeep;
  const totalSpeed = Math.hypot(kart.vx, kart.vy);
  const hardCap = topSpeed * 1.12;
  if (totalSpeed > hardCap) {
    kart.vx *= hardCap / totalSpeed;
    kart.vy *= hardCap / totalSpeed;
  }

  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;

  // Particles that sell speed: boost flame, drift sparks, grass dust.
  if (kart.boostT > 0 && race.rng() < 0.62) {
    race.particles.push({
      x: kart.x - nfx * 26, y: kart.y - nfy * 26,
      vx: -nfx * 190 + (race.rng() - 0.5) * 60, vy: -nfy * 190 + (race.rng() - 0.5) * 60,
      life: 0.26, maxLife: 0.26, color: kart.cometT > 0 ? '#ffd60a' : '#ff8500',
      r: 3.2 + race.rng() * 3.4, drag: 1.2,
    });
  }
  if (kart.drifting !== 0 && race.rng() < 0.8) {
    race.particles.push({
      x: kart.x - nfx * 16 + (race.rng() - 0.5) * 22,
      y: kart.y - nfy * 16 + (race.rng() - 0.5) * 22,
      vx: (race.rng() - 0.5) * 90, vy: (race.rng() - 0.5) * 90,
      life: 0.3, maxLife: 0.3,
      color: kart.driftCharge > 0.55 ? '#4cc9f0' : '#ffe8a3',
      r: 2.4 + race.rng() * 2.4, drag: 2,
    });
  }
  if (kart.offTrack && Math.abs(forwardSpeed) > 90 && race.rng() < 0.55) {
    race.particles.push({
      x: kart.x - nfx * 18, y: kart.y - nfy * 18,
      vx: (race.rng() - 0.5) * 70, vy: (race.rng() - 0.5) * 70,
      life: 0.6, maxLife: 0.6, color: '#9ccc65', r: 4 + race.rng() * 4, drag: 1.6,
    });
  }

  if (input.useItem) useItem(race, kart);
}

// The AI controller, also used as the player's autopilot in screenshot mode.
// Aim at a point up the road on a racing line that leans into corners, brake
// when the road ahead bends harder than the current speed allows, drift the
// tight ones, and spend items with a little patience.
export function autopilotInput(race, kart, dt) {
  const speed = Math.max(0, kart.speed);
  const lookahead = 105 + speed * 0.62;
  const ahead = pointAt(kart.s + lookahead, 0);
  const farAhead = pointAt(kart.s + lookahead + 190, 0);
  const bend = Math.max(Math.abs(ahead.curvature), Math.abs(farAhead.curvature) * 0.92);

  // Racing line: swing wide of the bend, plus a personal wander so the field
  // does not run in single file. Slip back toward the middle on straights.
  let lane = Math.max(-58, Math.min(58, -ahead.curvature * 165));
  lane += Math.sin(race.time * 0.45 + kart.lanePhase) * kart.laneWander * (bend < 0.25 ? 1 : 0.35);

  // Overtaking: if a kart sits just ahead in our lane, pick the other side.
  for (const other of race.karts) {
    if (other === kart) continue;
    const gap = other.progress - kart.progress;
    if (gap > 6 && gap < 95 && Math.abs(other.lateral - kart.lateral) < 34) {
      lane = Math.max(-62, Math.min(62, other.lateral + (kart.lateral >= other.lateral ? 52 : -52)));
    }
  }
  // Slick avoidance, when there is time to react.
  for (const slick of race.slicks) {
    const dx = slick.x - kart.x;
    const dy = slick.y - kart.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 150 && dx * Math.cos(kart.angle) + dy * Math.sin(kart.angle) > 40) {
      lane = Math.max(-64, Math.min(64, kart.lateral + (kart.lateral > 0 ? -46 : 46)));
    }
  }

  const target = pointAt(kart.s + lookahead, lane);
  const desired = Math.atan2(target.y - kart.y, target.x - kart.x);
  const steer = Math.max(-1, Math.min(1, angleDiff(kart.angle, desired) * 2.5));

  const cornerSpeed = BASE_TOP_SPEED * Math.max(0.4, Math.min(1, 1.12 - bend * 0.78));
  // Tailgating: lift off briefly when boxed in behind a slower kart in the
  // same lane, instead of shoving it through the corner. The lane change
  // above usually opens a gap first; this is the patience behind it.
  let boxedIn = false;
  for (const other of race.karts) {
    if (other === kart) continue;
    const gap = other.progress - kart.progress;
    if (gap > 26 && gap < 74 && Math.abs(other.lateral - kart.lateral) < 30
      && speed > Math.max(0, other.speed) + 18) boxedIn = true;
  }
  const throttle = (speed < cornerSpeed + 26 || kart.boostT > 0) && !boxedIn;
  const brake = speed > cornerSpeed + 95 && bend > 0.42;
  const drift = bend > 0.52 && speed > 265 && Math.abs(steer) > 0.45;

  let useItemNow = false;
  if (kart.item && race.phase === 'racing') {
    kart.itemHoldT -= dt;
    if (kart.item === 'slick') {
      const chaser = race.karts.some((o) => o !== kart
        && kart.progress - o.progress > 0 && kart.progress - o.progress < 260);
      useItemNow = chaser && kart.itemHoldT < 1.6;
    } else if (kart.item === 'shield') {
      useItemNow = kart.itemHoldT < 0.4;
    } else {
      useItemNow = kart.itemHoldT <= 0 && bend < 0.5;
    }
  }
  return { steer, throttle, brake, drift, useItem: useItemNow };
}

function collideKarts(race) {
  const karts = race.karts;
  for (let i = 0; i < karts.length; i++) {
    for (let j = i + 1; j < karts.length; j++) {
      const a = karts[i];
      const b = karts[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = KART_RADIUS * 2 - 4;
      if (dist === 0 || dist >= minDist) continue;
      const push = (minDist - dist) / 2;
      const ux = dx / dist;
      const uy = dy / dist;
      a.x -= ux * push; a.y -= uy * push;
      b.x += ux * push; b.y += uy * push;
      // A comet-boosting kart shoves rivals aside; equal karts trade a nudge.
      const aComet = a.cometT > 0;
      const bComet = b.cometT > 0;
      if (aComet && !bComet) { b.vx += ux * 190; b.vy += uy * 190; }
      else if (bComet && !aComet) { a.vx -= ux * 190; a.vy -= uy * 190; }
      else {
        const rel = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
        if (rel < 0) {
          a.vx += ux * rel * 0.42; a.vy += uy * rel * 0.42;
          b.vx -= ux * rel * 0.42; b.vy -= uy * rel * 0.42;
        }
      }
      if ((a.isPlayer || b.isPlayer) && a.bumpCooldown <= 0) {
        race.events.push({ type: 'bump', kart: a.isPlayer ? a : b });
        a.bumpCooldown = 0.35;
        b.bumpCooldown = 0.35;
      }
    }
  }
}

function updateStandings(race) {
  const sorted = [...race.karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((kart, i) => { kart.position = i + 1; });
  return sorted;
}

export function standings(race) {
  return updateStandings(race);
}

// Advance the whole race. `playerInput` drives the player's kart; pass null
// to let the autopilot drive it (screenshot scenes, post-finish coast).
export function stepRace(race, dt, playerInput) {
  if (race.phase === 'countdown') {
    race.countT -= dt;
    const shown = Math.ceil(race.countT - 0.4);
    if (shown !== race.lastCountShown && shown >= 0) {
      race.lastCountShown = shown;
      race.events.push({ type: 'count', value: shown });
    }
    if (race.countT <= 0) {
      race.phase = 'racing';
      race.time = 0;
      for (const kart of race.karts) kart.lapStartTime = 0;
      race.banner = 'GO!';
      race.bannerT = 0.9;
      race.events.push({ type: 'go' });
    }
  } else {
    race.time += dt;
  }
  race.bannerT = Math.max(0, race.bannerT - dt);

  // Rubber-banding, kept gentle: rivals far behind the player find a little
  // pace, rivals far ahead ease off, so the pack stays in the same postcode
  // without ever feeling scripted.
  const playerProgress = race.player.progress;
  for (const kart of race.karts) {
    if (kart.isPlayer) continue;
    const gap = playerProgress - kart.progress;
    kart.rubberBand = 1 + Math.max(-0.035, Math.min(0.05, gap / 9000));
  }

  for (const kart of race.karts) {
    const baseSkill = kart.skill;
    if (!kart.isPlayer && kart.rubberBand) kart.skill = baseSkill * kart.rubberBand;
    const input = kart.isPlayer && playerInput
      ? playerInput
      : autopilotInput(race, kart, dt);
    stepKart(race, kart, input, dt);
    kart.skill = baseSkill;
  }
  collideKarts(race);

  // Item boxes: pickup on touch, respawn after a few seconds.
  for (const box of race.boxes) {
    if (!box.active) {
      box.respawnT -= dt;
      if (box.respawnT <= 0) box.active = true;
      continue;
    }
    for (const kart of race.karts) {
      if (kart.item || kart.finished) continue;
      if (Math.hypot(kart.x - box.x, kart.y - box.y) < 36) {
        box.active = false;
        box.respawnT = 5.5;
        grantItem(race, kart);
        burst(race, box.x, box.y, '#7bf1d3', 12, 105);
        break;
      }
    }
  }

  // Boost pads on corner exits.
  for (const kart of race.karts) {
    if (kart.padCooldown > 0 || kart.spinT > 0) continue;
    for (const pad of boostPads) {
      if (Math.hypot(kart.x - pad.x, kart.y - pad.y) < 48) {
        kart.boostT = Math.max(kart.boostT, 0.95);
        kart.padCooldown = 1.4;
        race.events.push({ type: 'pad', kart });
        burst(race, pad.x, pad.y, '#ffb703', 10, 95);
        break;
      }
    }
  }

  // Oil slicks: the owner is immune while pulling away from their own drop.
  for (let i = race.slicks.length - 1; i >= 0; i--) {
    const slick = race.slicks[i];
    slick.age += dt;
    if (slick.age > slick.life) { race.slicks.splice(i, 1); continue; }
    for (const kart of race.karts) {
      if (kart.spinT > 0 || kart.finished) continue;
      if (kart === slick.owner && slick.age < 1.6) continue;
      if (Math.hypot(kart.x - slick.x, kart.y - slick.y) < 30) {
        spinOut(race, kart, 'slick');
        race.slicks.splice(i, 1);
        break;
      }
    }
  }

  // Laps and the finish. Progress is unwrapped distance from the start line,
  // so lap and finish are plain thresholds — no checkpoint bookkeeping.
  for (const kart of race.karts) {
    const lapNow = Math.min(TOTAL_LAPS, Math.max(1, Math.floor(kart.progress / totalLength) + 1));
    if (lapNow > kart.lap && !kart.finished) {
      kart.lastLapTime = race.time - kart.lapStartTime;
      kart.lapStartTime = race.time;
      if (!kart.bestLapTime || kart.lastLapTime < kart.bestLapTime) kart.bestLapTime = kart.lastLapTime;
      kart.lap = lapNow;
      if (kart.isPlayer) {
        race.banner = lapNow === TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${lapNow}`;
        race.bannerT = 1.6;
        race.events.push({ type: 'lap', kart, lap: lapNow });
      }
    }
    if (!kart.finished && kart.progress >= TOTAL_LAPS * totalLength) {
      kart.finished = true;
      kart.finishTime = race.time;
      kart.lastLapTime = race.time - kart.lapStartTime;
      if (!kart.bestLapTime || kart.lastLapTime < kart.bestLapTime) kart.bestLapTime = kart.lastLapTime;
      race.events.push({ type: 'finish', kart });
      burst(race, kart.x, kart.y, kart.body, 30, 220);
      if (kart.isPlayer) race.phase = 'finished';
    }
  }

  // Particles drift, drag and fade.
  for (let i = race.particles.length - 1; i >= 0; i--) {
    const p = race.particles[i];
    p.life -= dt;
    if (p.life <= 0) { race.particles.splice(i, 1); continue; }
    const keep = Math.exp(-(p.drag || 2) * dt);
    p.vx *= keep; p.vy *= keep;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }

  updateStandings(race);
}

export function formatTime(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
