// Rendering for Comet Kart Cup: one canvas, drawn in world space under a
// follow camera, then a screen-space HUD. No images — every tree, kart and
// banner is vector shapes, so the game ships as pure code and stays crisp at
// any window size.

import {
  HALF_WIDTH, TOTAL_LAPS, boostPads, pointAt, samples, scenery, shortcut,
  startS, totalLength, worldBounds,
} from './track.js';
import { ITEM_INFO, formatTime, standings } from './race.js';

const ASPHALT = '#3d4451';
const ASPHALT_LIGHT = '#48505e';

export function ordinal(n) {
  return ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'][n - 1] || `${n}th`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function trackRibbonPath(ctx, halfWidth) {
  ctx.beginPath();
  for (let i = 0; i < samples.length; i++) {
    const p = samples[i];
    const x = p.x + p.nx * halfWidth;
    const y = p.y + p.ny * halfWidth;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  for (let i = samples.length - 1; i >= 0; i--) {
    const p = samples[i];
    const x = p.x - p.nx * halfWidth;
    const y = p.y - p.ny * halfWidth;
    if (i === samples.length - 1) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawGrass(ctx, cam, view) {
  // Mown checkerboard in world space: two greens, big soft tiles. The base
  // fill covers the whole visible world rectangle, not the screen, because
  // this runs under the camera transform.
  const tile = 190;
  const minX = cam.x - view.w / 2 / cam.zoom - tile;
  const maxX = cam.x + view.w / 2 / cam.zoom + tile;
  const minY = cam.y - view.h / 2 / cam.zoom - tile;
  const maxY = cam.y + view.h / 2 / cam.zoom + tile;
  ctx.fillStyle = '#57a64b';
  ctx.fillRect(minX, minY, maxX - minX, maxY - minY);
  ctx.fillStyle = '#5fb254';
  for (let gx = Math.floor(minX / tile); gx * tile < maxX; gx++) {
    for (let gy = Math.floor(minY / tile); gy * tile < maxY; gy++) {
      if ((gx + gy) % 2 === 0) ctx.fillRect(gx * tile, gy * tile, tile, tile);
    }
  }
  // Flower meadows.
  for (const f of scenery.flowers) {
    if (f.x < minX || f.x > maxX || f.y < minY || f.y > maxY) continue;
    ctx.fillStyle = f.hue < 0.4 ? '#ffd6e8' : f.hue < 0.75 ? '#fff3b0' : '#e0c3fc';
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + f.hue * 4;
      ctx.beginPath();
      ctx.arc(f.x + Math.cos(a) * f.r, f.y + Math.sin(a) * f.r, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawShortcut(ctx) {
  const pts = shortcut.points;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#a97c50';
  ctx.lineWidth = shortcut.width + 14;
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();
  ctx.strokeStyle = '#c49a68';
  ctx.lineWidth = shortcut.width;
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();
  // Wheel ruts down the dirt.
  ctx.strokeStyle = 'rgba(122,84,50,0.55)';
  ctx.lineWidth = 7;
  ctx.setLineDash([26, 30]);
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();
  ctx.setLineDash([]);
  // A hand-painted sign where the dirt leaves the asphalt.
  const sign = pts[3];
  ctx.save();
  ctx.translate(sign.x + 58, sign.y - 30);
  ctx.rotate(-0.12);
  ctx.fillStyle = '#6d4c2f';
  ctx.fillRect(-3, 0, 6, 34);
  ctx.fillStyle = '#f4e3c1';
  roundRect(ctx, -52, -30, 104, 32, 6);
  ctx.fill();
  ctx.strokeStyle = '#6d4c2f';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#5b3a1e';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SHORTCUT →', 0, -13);
  ctx.restore();
}

function drawTrackSurface(ctx, time) {
  // Kerbs: a red ribbon under a white ribbon under the asphalt leaves a
  // red/white edge once the dashes are painted over it.
  trackRibbonPath(ctx, HALF_WIDTH + 15);
  ctx.fillStyle = '#d90429';
  ctx.fill();
  trackRibbonPath(ctx, HALF_WIDTH + 8);
  ctx.fillStyle = '#f8f9fa';
  ctx.fill();
  trackRibbonPath(ctx, HALF_WIDTH);
  ctx.fillStyle = ASPHALT;
  ctx.fill();
  // A lighter racing surface down the middle.
  trackRibbonPath(ctx, HALF_WIDTH - 26);
  ctx.fillStyle = ASPHALT_LIGHT;
  ctx.fill();

  // Kerb dashes, alternating along both edges.
  ctx.lineWidth = 10;
  for (let i = 0; i < samples.length; i += 6) {
    const p = samples[i];
    const q = samples[(i + 6) % samples.length];
    ctx.strokeStyle = (i / 6) % 2 === 0 ? '#d90429' : '#f8f9fa';
    for (const side of [1, -1]) {
      ctx.beginPath();
      ctx.moveTo(p.x + p.nx * side * (HALF_WIDTH + 8), p.y + p.ny * side * (HALF_WIDTH + 8));
      ctx.lineTo(q.x + q.nx * side * (HALF_WIDTH + 8), q.y + q.ny * side * (HALF_WIDTH + 8));
      ctx.stroke();
    }
  }
  // Edge lines and centre dashes.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 4;
  for (const side of [1, -1]) {
    ctx.beginPath();
    samples.forEach((p, i) => {
      const x = p.x + p.nx * side * (HALF_WIDTH - 7);
      const y = p.y + p.ny * side * (HALF_WIDTH - 7);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 5;
  ctx.setLineDash([34, 42]);
  ctx.beginPath();
  samples.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);

  // Start/finish checkerboard across the full width of the road.
  const cols = 10;
  const cellW = (HALF_WIDTH * 2) / cols;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < cols; c++) {
      const p = pointAt(startS - 13 + r * 13, -HALF_WIDTH + cellW * (c + 0.5));
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      ctx.fillStyle = (r + c) % 2 === 0 ? '#111111' : '#ffffff';
      ctx.fillRect(-6.5, -cellW / 2, 13, cellW);
      ctx.restore();
    }
  }
  // Painted grid slots behind the line.
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 4;
  for (let slot = 0; slot < 8; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -42 : 42;
    const p = pointAt(startS - 64 - row * 74, col);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.heading);
    ctx.strokeRect(-30, -27, 60, 54);
    ctx.restore();
  }

  // Boost pads: glowing chevrons pointing up the road.
  for (const pad of boostPads) {
    ctx.save();
    ctx.translate(pad.x, pad.y);
    ctx.rotate(pad.heading);
    const pulse = 0.72 + 0.28 * Math.sin(time * 6 + pad.s * 0.01);
    ctx.fillStyle = `rgba(255,140,0,${0.32 * pulse})`;
    roundRect(ctx, -34, -30, 68, 60, 10);
    ctx.fill();
    ctx.fillStyle = `rgba(255,183,3,${pulse})`;
    for (let k = 0; k < 3; k++) {
      const x = -22 + k * 20;
      ctx.beginPath();
      ctx.moveTo(x, -19);
      ctx.lineTo(x + 15, 0);
      ctx.lineTo(x, 19);
      ctx.lineTo(x + 7, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawItemBoxes(ctx, race, time) {
  for (const box of race.boxes) {
    if (!box.active) continue;
    const bob = Math.sin(time * 3 + box.spin) * 4;
    ctx.save();
    ctx.translate(box.x, box.y + bob);
    // Glow and shadow.
    const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, 46);
    glow.addColorStop(0, 'rgba(123,241,211,0.55)');
    glow.addColorStop(1, 'rgba(123,241,211,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(0, 24 - bob, 20, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(Math.sin(time * 2.2 + box.spin) * 0.35);
    const grad = ctx.createLinearGradient(-20, -20, 20, 20);
    grad.addColorStop(0, '#a7f3ea');
    grad.addColorStop(0.55, '#2ec4b6');
    grad.addColorStop(1, '#0e7c86');
    ctx.fillStyle = grad;
    roundRect(ctx, -21, -21, 42, 42, 10);
    ctx.fill();
    ctx.strokeStyle = '#e8fffb';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 2);
    ctx.restore();
  }
}

function drawSlicks(ctx, race) {
  for (const slick of race.slicks) {
    const fade = Math.min(1, (slick.life - slick.age) / 2);
    ctx.save();
    ctx.translate(slick.x, slick.y);
    ctx.fillStyle = `rgba(24,16,40,${0.82 * fade})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, 27, 20, 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(179,136,255,${0.5 * fade})`;
    ctx.beginPath();
    ctx.ellipse(-7, -5, 11, 6, 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawScenery(ctx, cam, view) {
  const minX = cam.x - view.w / 2 / cam.zoom - 120;
  const maxX = cam.x + view.w / 2 / cam.zoom + 120;
  const minY = cam.y - view.h / 2 / cam.zoom - 120;
  const maxY = cam.y + view.h / 2 / cam.zoom + 120;
  const visible = (x, y) => x > minX && x < maxX && y > minY && y < maxY;

  // Tyre stacks on corner exits.
  for (const t of scenery.tyres) {
    if (!visible(t.x, t.y)) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(t.x + 4, t.y + 6, t.r, t.r * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    for (const [dx, dy, c] of [[-8, 4, '#e63946'], [8, 4, '#f1faee'], [0, -7, '#e63946']]) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(t.x + dx, t.y + dy, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#22252b';
      ctx.beginPath();
      ctx.arc(t.x + dx, t.y + dy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Grandstand by the start line: roof, tiers of coloured seats, flags.
  const stand = scenery.stand;
  if (visible(stand.x, stand.y)) {
    ctx.save();
    ctx.translate(stand.x, stand.y);
    ctx.rotate(stand.heading);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    roundRect(ctx, -196, -46, 400, 118, 14);
    ctx.fill();
    ctx.fillStyle = '#e9ecef';
    roundRect(ctx, -200, -58, 400, 118, 14);
    ctx.fill();
    const seatColors = ['#ef476f', '#ffd166', '#06d6a0', '#118ab2', '#f78c6b'];
    for (let row = 0; row < 4; row++) {
      for (let seat = 0; seat < 26; seat++) {
        ctx.fillStyle = seatColors[(row * 7 + seat * 3) % seatColors.length];
        ctx.beginPath();
        ctx.arc(-182 + seat * 14.6, -38 + row * 21, 5.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = '#173f5f';
    roundRect(ctx, -212, -86, 424, 34, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 21px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('☄ COMET KART CUP ☄', 0, -68);
    ctx.restore();
  }

  // Banner poles along the start straight.
  const bannerColors = ['#ef476f', '#ffd166', '#06d6a0', '#4cc9f0', '#f78c6b', '#b388ff', '#ffd60a'];
  scenery.banners.forEach((b, i) => {
    if (!visible(b.x, b.y)) return;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.heading);
    ctx.fillStyle = '#5b4a36';
    ctx.fillRect(-2.5, -6, 5, 42);
    ctx.fillStyle = bannerColors[i % bannerColors.length];
    ctx.beginPath();
    ctx.moveTo(0, -34);
    ctx.lineTo(46, -24);
    ctx.lineTo(0, -12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });

  // Start gantry over the line.
  const gantry = pointAt(startS, 0);
  if (visible(gantry.x, gantry.y)) {
    ctx.save();
    ctx.translate(gantry.x, gantry.y);
    ctx.rotate(gantry.heading);
    ctx.fillStyle = '#343a40';
    ctx.fillRect(-7, -HALF_WIDTH - 34, 14, 40);
    ctx.fillRect(-7, HALF_WIDTH - 6, 14, 40);
    ctx.fillStyle = '#173f5f';
    roundRect(ctx, -20, -HALF_WIDTH - 26, 40, (HALF_WIDTH + 26) * 2, 10);
    ctx.fill();
    ctx.save();
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 25px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SUNPETAL CIRCUIT', 0, 1);
    ctx.restore();
    ctx.restore();
  }

  // Trees: pines as layered triangles, round trees as clustered canopies.
  const trees = scenery.trees
    .filter((t) => visible(t.x, t.y))
    .sort((a, b) => a.y - b.y);
  for (const t of trees) {
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath();
    ctx.ellipse(t.x + t.r * 0.35, t.y + t.r * 0.45, t.r * 0.95, t.r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    if (t.pine) {
      ctx.fillStyle = t.hue < 0.5 ? '#1b6a43' : '#14532d';
      for (let layer = 0; layer < 3; layer++) {
        const w = t.r * (1.25 - layer * 0.3);
        const yBase = t.y + t.r * 0.55 - layer * t.r * 0.52;
        ctx.beginPath();
        ctx.moveTo(t.x - w, yBase);
        ctx.lineTo(t.x + w, yBase);
        ctx.lineTo(t.x, yBase - t.r * 1.05);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      const greens = ['#2d8a4e', '#37a05c', '#43b06a'];
      ctx.fillStyle = greens[Math.floor(t.hue * 3) % 3];
      for (const [dx, dy, rr] of [[0, 0, 1], [-0.55, 0.3, 0.68], [0.55, 0.3, 0.68], [0, -0.5, 0.72]]) {
        ctx.beginPath();
        ctx.arc(t.x + dx * t.r, t.y + dy * t.r, t.r * rr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.arc(t.x - t.r * 0.3, t.y - t.r * 0.42, t.r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawKart(ctx, kart, time) {
  ctx.save();
  ctx.translate(kart.x, kart.y);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(4, 9, 30, 17, kart.angle, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(kart.angle);

  // Wheels, fronts turned with the steering.
  const wheel = (x, y, steer) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(steer);
    ctx.fillStyle = '#191c22';
    roundRect(ctx, -10, -6.5, 20, 13, 5);
    ctx.fill();
    ctx.fillStyle = '#9aa5b1';
    ctx.beginPath();
    ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  wheel(17, -19, kart.steerVisual * 0.5);
  wheel(17, 19, kart.steerVisual * 0.5);
  wheel(-17, -20, 0);
  wheel(-17, 20, 0);

  // Body: tapered nose, wide side pods, rear wing.
  ctx.fillStyle = kart.body;
  ctx.beginPath();
  ctx.moveTo(31, 0);
  ctx.quadraticCurveTo(28, -13, 12, -15);
  ctx.lineTo(-8, -19);
  ctx.quadraticCurveTo(-26, -19, -26, -9);
  ctx.lineTo(-26, 9);
  ctx.quadraticCurveTo(-26, 19, -8, 19);
  ctx.lineTo(12, 15);
  ctx.quadraticCurveTo(28, 13, 31, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Nose stripe and side-pod trim.
  ctx.fillStyle = kart.trim;
  ctx.beginPath();
  ctx.moveTo(30, 0);
  ctx.quadraticCurveTo(24, -6, 8, -6.5);
  ctx.lineTo(8, 6.5);
  ctx.quadraticCurveTo(24, 6, 30, 0);
  ctx.closePath();
  ctx.fill();
  roundRect(ctx, -20, -20, 26, 7, 3.5);
  ctx.fill();
  roundRect(ctx, -20, 13, 26, 7, 3.5);
  ctx.fill();
  // Cockpit and driver.
  ctx.fillStyle = '#22252b';
  ctx.beginPath();
  ctx.ellipse(-6, 0, 14, 11.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = kart.helmet;
  ctx.beginPath();
  ctx.arc(-6, 0, 9.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#173f5f';
  ctx.beginPath();
  ctx.ellipse(-1.5, 0, 5.5, 7.5, 0, -Math.PI / 2, Math.PI / 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.arc(-9.5, -3.5, 3, 0, Math.PI * 2);
  ctx.fill();
  // Rear wing and exhausts.
  ctx.fillStyle = kart.body;
  roundRect(ctx, -34, -21, 9, 42, 4);
  ctx.fill();
  ctx.fillStyle = kart.trim;
  roundRect(ctx, -34, -21, 9, 42, 4);
  ctx.globalAlpha = 0.35;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#6c757d';
  ctx.beginPath();
  ctx.arc(-27, -8, 3.4, 0, Math.PI * 2);
  ctx.arc(-27, 8, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Shield bubble and comet aura sit above the kart, unrotated.
  if (kart.shieldT > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    ctx.strokeStyle = 'rgba(76,201,240,0.9)';
    ctx.fillStyle = 'rgba(76,201,240,0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 40 + Math.sin(time * 7) * 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  if (kart.cometT > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    const aura = ctx.createRadialGradient(0, 0, 8, 0, 0, 58);
    aura.addColorStop(0, 'rgba(255,214,10,0.5)');
    aura.addColorStop(1, 'rgba(255,214,10,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  if (kart.spinT > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y - 34);
    ctx.fillStyle = '#ffd60a';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let k = 0; k < 3; k++) {
      const a = time * 9 + (k / 3) * Math.PI * 2;
      ctx.fillText('★', Math.cos(a) * 17, Math.sin(a) * 6);
    }
    ctx.restore();
  }

  // Name tag; the player's gets a bouncing marker arrow instead.
  ctx.save();
  ctx.translate(kart.x, kart.y);
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  if (kart.isPlayer) {
    const bob = Math.sin(time * 5) * 3;
    ctx.fillStyle = '#ffd60a';
    ctx.beginPath();
    ctx.moveTo(0, -40 + bob);
    ctx.lineTo(-10, -56 + bob);
    ctx.lineTo(10, -56 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 3;
    ctx.strokeText('YOU', 0, -62 + bob);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('YOU', 0, -62 + bob);
  } else {
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 3;
    ctx.strokeText(kart.name, 0, -34);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(kart.name, 0, -34);
  }
  ctx.restore();
}

function drawParticles(ctx, race) {
  for (const p of race.particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / (p.maxLife || 0.5)));
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---- HUD ----

function panel(ctx, x, y, w, h, r = 14) {
  ctx.fillStyle = 'rgba(13,27,42,0.78)';
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawMinimap(ctx, race, x, y, w, h) {
  panel(ctx, x, y, w, h, 14);
  const pad = 16;
  const sx = (w - pad * 2) / (worldBounds.maxX - worldBounds.minX);
  const sy = (h - pad * 2) / (worldBounds.maxY - worldBounds.minY);
  const scale = Math.min(sx, sy);
  const ox = x + w / 2 - ((worldBounds.minX + worldBounds.maxX) / 2) * scale;
  const oy = y + h / 2 - ((worldBounds.minY + worldBounds.maxY) / 2) * scale;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  samples.forEach((p, i) => {
    const px = ox + p.x * scale;
    const py = oy + p.y * scale;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = '#3d4451';
  ctx.lineWidth = 4;
  ctx.stroke();
  // Shortcut hint on the map.
  ctx.strokeStyle = '#e0aa6e';
  ctx.lineWidth = 3;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  shortcut.points.forEach((p, i) => {
    const px = ox + p.x * scale;
    const py = oy + p.y * scale;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  for (const kart of race.karts) {
    ctx.fillStyle = kart.body;
    ctx.strokeStyle = kart.isPlayer ? '#ffd60a' : 'rgba(0,0,0,0.55)';
    ctx.lineWidth = kart.isPlayer ? 3 : 1.5;
    ctx.beginPath();
    ctx.arc(ox + kart.x * scale, oy + kart.y * scale, kart.isPlayer ? 6.5 : 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

function drawHud(ctx, race, view, ui) {
  const player = race.player;
  ctx.textBaseline = 'middle';

  // Position, lap and clock, top-left.
  panel(ctx, 18, 16, 238, 104);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd60a';
  ctx.font = '900 52px system-ui, sans-serif';
  ctx.fillText(ordinal(player.position), 36, 52);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillText('/ 8', 138, 62);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 25px system-ui, sans-serif';
  ctx.fillText(`LAP ${player.lap}/${TOTAL_LAPS}`, 36, 98);
  ctx.font = 'bold 19px ui-monospace, monospace';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(formatTime(race.time), 150, 98);

  // Live standings, top-right.
  const order = standings(race);
  panel(ctx, view.w - 196, 16, 178, 34 + order.length * 27);
  ctx.font = '900 15px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillText('STANDINGS', view.w - 178, 36);
  order.forEach((kart, i) => {
    const y = 64 + i * 27;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,214,10,0.22)';
      roundRect(ctx, view.w - 188, y - 12, 162, 24, 7);
      ctx.fill();
    }
    ctx.fillStyle = kart.body;
    ctx.beginPath();
    ctx.arc(view.w - 166, y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(`${i + 1}. ${kart.name}`, view.w - 150, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText(kart.finished ? formatTime(kart.finishTime) : `L${kart.lap}`, view.w - 34, y);
    ctx.textAlign = 'left';
  });

  // Item slot, bottom-left above the touch buttons.
  const slotX = 18;
  const slotY = view.h - 196;
  panel(ctx, slotX, slotY, 150, 84);
  ctx.font = '900 13px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillText('ITEM  [SPACE]', slotX + 14, slotY + 18);
  if (player.item) {
    const info = ITEM_INFO[player.item];
    ctx.fillStyle = info.color;
    roundRect(ctx, slotX + 14, slotY + 30, 44, 44, 10);
    ctx.fill();
    ctx.fillStyle = '#14202e';
    ctx.font = '900 27px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(info.glyph, slotX + 36, slotY + 54);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 15px system-ui, sans-serif';
    const words = info.label.split(' ');
    words.forEach((word, i) => ctx.fillText(word, slotX + 68, slotY + 44 + i * 19));
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.setLineDash([6, 6]);
    roundRect(ctx, slotX + 14, slotY + 30, 44, 44, 10);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText('grab a ?', slotX + 68, slotY + 45);
    ctx.fillText('box!', slotX + 68, slotY + 64);
  }
  if (player.shieldT > 0 || player.boostT > 0) {
    ctx.font = '900 14px system-ui, sans-serif';
    ctx.fillStyle = player.cometT > 0 ? '#ffd60a' : player.shieldT > 0 ? '#4cc9f0' : '#ff9f1c';
    ctx.fillText(
      player.cometT > 0 ? '★ COMET!' : player.shieldT > 0 ? '◍ SHIELDED' : '» BOOST!',
      slotX + 14, slotY - 14,
    );
  }

  // Speedometer, bottom-right above the touch buttons.
  const cx = view.w - 104;
  const cy = view.h - 128;
  panel(ctx, cx - 86, cy - 74, 172, 118);
  const kmh = Math.max(0, Math.round(player.speed * 0.29));
  const frac = Math.min(1, kmh / 175);
  ctx.lineWidth = 13;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.arc(cx, cy + 16, 56, Math.PI * 0.85, Math.PI * 2.15);
  ctx.stroke();
  ctx.strokeStyle = player.boostT > 0 ? '#ff8500' : '#06d6a0';
  ctx.beginPath();
  ctx.arc(cx, cy + 16, 56, Math.PI * 0.85, Math.PI * (0.85 + 1.3 * frac));
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(kmh), cx, cy + 8);
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillText('km/h', cx, cy + 34);
  ctx.textAlign = 'left';

  drawMinimap(ctx, race, view.w / 2 - 118, view.h - 196, 236, 160);

  // Controls reminder, small, bottom-centre under the minimap.
  ctx.font = 'bold 13.5px system-ui, sans-serif';
  const hint = '←→ steer · ↑ accelerate · ↓ brake · SHIFT drift · SPACE item · P pause';
  const hintW = ctx.measureText(hint).width + 30;
  ctx.fillStyle = 'rgba(13,27,42,0.72)';
  roundRect(ctx, view.w / 2 - hintW / 2, view.h - 32, hintW, 24, 12);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.textAlign = 'center';
  ctx.fillText(hint, view.w / 2, view.h - 19);
  ctx.textAlign = 'left';

  if (ui && ui.muted) {
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText('🔇 M', 24, 142);
  }
}

function drawCountdown(ctx, race, view) {
  const shown = Math.ceil(race.countT - 0.4);
  const label = shown >= 1 ? String(shown) : 'GO!';
  const frac = 1 - ((race.countT - 0.4) % 1);
  const scale = 1 + Math.max(0, frac - 0.75) * 1.6;
  ctx.save();
  ctx.translate(view.w / 2, view.h * 0.2);
  ctx.scale(scale, scale);
  ctx.font = '900 128px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 16;
  ctx.strokeStyle = 'rgba(13,27,42,0.85)';
  ctx.strokeText(label, 0, 0);
  ctx.fillStyle = label === 'GO!' ? '#06d6a0' : '#ffd60a';
  ctx.fillText(label, 0, 0);
  ctx.restore();
  // Start lights.
  const lit = shown >= 3 ? 1 : shown === 2 ? 2 : 3;
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < lit ? (shown <= 0 ? '#06d6a0' : '#ef476f') : 'rgba(13,27,42,0.75)';
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(view.w / 2 - 62 + i * 62, view.h * 0.2 + 84, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

function drawBanner(ctx, race, view) {
  if (!race.banner || race.bannerT <= 0) return;
  const alpha = Math.min(1, race.bannerT / 0.35);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(view.w / 2, view.h * 0.3);
  ctx.font = '900 74px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 13;
  ctx.strokeStyle = 'rgba(13,27,42,0.88)';
  ctx.strokeText(race.banner, 0, 0);
  ctx.fillStyle = '#ffd60a';
  ctx.fillText(race.banner, 0, 0);
  ctx.restore();
}

function drawResults(ctx, race, view) {
  const order = standings(race);
  const player = race.player;
  ctx.fillStyle = 'rgba(10,20,34,0.55)';
  ctx.fillRect(0, 0, view.w, view.h);
  const w = 560;
  const h = 470;
  const x = view.w / 2 - w / 2;
  const y = view.h / 2 - h / 2 - 16;
  panel(ctx, x, y, w, h, 22);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.fillStyle = '#ffd60a';
  const headline = player.position === 1 ? '🏆 YOU WIN!' : `FINISHED ${ordinal(player.position).toUpperCase()}`;
  ctx.fillText(headline, view.w / 2, y + 52);
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText(
    `Sunpetal Circuit · ${TOTAL_LAPS} laps · best lap ${formatTime(player.bestLapTime)}`,
    view.w / 2, y + 90,
  );
  order.forEach((kart, i) => {
    const rowY = y + 132 + i * 40;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,214,10,0.2)';
      roundRect(ctx, x + 26, rowY - 17, w - 52, 35, 9);
      ctx.fill();
    }
    ctx.fillStyle = i === 0 ? '#ffd60a' : 'rgba(255,255,255,0.85)';
    ctx.font = '900 21px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${i + 1}.`, x + 48, rowY);
    ctx.fillStyle = kart.body;
    ctx.beginPath();
    ctx.arc(x + 104, rowY, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 21px system-ui, sans-serif';
    ctx.fillText(kart.isPlayer ? 'YOU (Nova)' : kart.driver, x + 130, rowY);
    ctx.textAlign = 'right';
    ctx.font = 'bold 19px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    const gap = kart.finished
      ? formatTime(kart.finishTime)
      : `+${Math.max(0, (order[0].progress - kart.progress) / 380).toFixed(1)}s`;
    ctx.fillText(gap, x + w - 48, rowY);
    ctx.textAlign = 'center';
  });
}

export function drawFrame(ctx, race, cam, view, ui = {}) {
  const time = ui.time || 0;
  ctx.save();
  ctx.translate(view.w / 2, view.h / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);
  drawGrass(ctx, cam, view);
  drawShortcut(ctx);
  drawTrackSurface(ctx, time);
  drawSlicks(ctx, race);
  drawItemBoxes(ctx, race, time);
  drawScenery(ctx, cam, view);
  const kartsByY = [...race.karts].sort((a, b) => a.y - b.y);
  for (const kart of kartsByY) drawKart(ctx, kart, time);
  drawParticles(ctx, race);
  ctx.restore();

  if (ui.showHud !== false && !ui.showResults) drawHud(ctx, race, view, ui);
  if (race.phase === 'countdown') drawCountdown(ctx, race, view);
  else drawBanner(ctx, race, view);
  if (ui.showResults) drawResults(ctx, race, view);
  if (ui.paused) {
    ctx.fillStyle = 'rgba(10,20,34,0.55)';
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.font = '900 64px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('PAUSED', view.w / 2, view.h / 2 - 30);
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText('P resume · R restart · M mute', view.w / 2, view.h / 2 + 24);
  }
}

export { totalLength };
