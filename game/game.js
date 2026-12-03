'use strict';
/* Velocity Drift — original top-down 2D racing game.
   All art is drawn in code, all sound is synthesised with WebAudio.
   No network requests, no image or audio files. */

var canvas = document.getElementById('game');
var ctx = canvas.getContext('2d');
var W = 1280, H = 900;

/* ---------- deterministic random ---------- */
function mulberry32(seed) {
  var a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- track ---------- */
var TRACK_HALF = 58;
var CONTROL = [
  [640, 118], [980, 108], [1150, 215], [1185, 470], [1090, 690],
  [885, 795], [640, 758], [385, 802], [185, 705], [108, 480],
  [148, 258], [330, 128]
];

function catmullRom(p0, p1, p2, p3, t) {
  var t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
  ];
}

var trackPts = [];
(function buildTrack() {
  var n = CONTROL.length, per = 42;
  for (var i = 0; i < n; i++) {
    var p0 = CONTROL[(i - 1 + n) % n], p1 = CONTROL[i];
    var p2 = CONTROL[(i + 1) % n], p3 = CONTROL[(i + 2) % n];
    for (var k = 0; k < per; k++) {
      trackPts.push(catmullRom(p0, p1, p2, p3, k / per));
    }
  }
})();

var trackCum = [0];
for (var ti = 1; ti <= trackPts.length; ti++) {
  var a = trackPts[ti - 1], b = trackPts[ti % trackPts.length];
  trackCum.push(trackCum[ti - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
}
var TRACK_LEN = trackCum[trackPts.length];

/* curvature per point (signed turn), used for curbs + AI braking */
var trackCurve = [];
(function () {
  var n = trackPts.length;
  for (var i = 0; i < n; i++) {
    var p = trackPts[(i - 6 + n) % n], q = trackPts[i], r = trackPts[(i + 6) % n];
    var a1 = Math.atan2(q[1] - p[1], q[0] - p[0]);
    var a2 = Math.atan2(r[1] - q[1], r[0] - q[0]);
    var d = a2 - a1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    trackCurve.push(d);
  }
})();

function wrapDist(d) {
  d %= TRACK_LEN;
  if (d < 0) d += TRACK_LEN;
  return d;
}
function trackPointAt(d) {
  d = wrapDist(d);
  var lo = 0, hi = trackCum.length - 1;
  while (lo < hi) {
    var mid = (lo + hi) >> 1;
    if (trackCum[mid] <= d) lo = mid + 1; else hi = mid;
  }
  var i = Math.max(0, lo - 1);
  var segLen = trackCum[i + 1] - trackCum[i] || 1;
  var f = (d - trackCum[i]) / segLen;
  var a = trackPts[i], b = trackPts[(i + 1) % trackPts.length];
  return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), index: i };
}
function nearestOnTrack(x, y) {
  var best = { dist: 1e9, d: 0, index: 0 };
  var n = trackPts.length;
  for (var i = 0; i < n; i++) {
    var a = trackPts[i], b = trackPts[(i + 1) % n];
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len2 = dx * dx + dy * dy || 1;
    var t = ((x - a[0]) * dx + (y - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    var px = a[0] + dx * t, py = a[1] + dy * t;
    var dd = Math.hypot(x - px, y - py);
    if (dd < best.dist) {
      best.dist = dd;
      best.d = trackCum[i] + Math.sqrt((px - a[0]) * (px - a[0]) + (py - a[1]) * (py - a[1]));
      best.index = i;
    }
  }
  return best;
}
function angleDiff(a, b) {
  var d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/* ---------- scenery (deterministic) ---------- */
var rng = mulberry32(20261202);
var grassDots = [];
for (var gi = 0; gi < 260; gi++) {
  grassDots.push([rng() * W, rng() * H, 1 + rng() * 2.2, rng()]);
}
var trees = [];
var tries = 0;
while (trees.length < 46 && tries < 900) {
  tries++;
  var tx = 30 + rng() * (W - 60), ty = 30 + rng() * (H - 60);
  if (nearestOnTrack(tx, ty).dist > TRACK_HALF + 78) {
    trees.push([tx, ty, 10 + rng() * 9]);
  }
}
var tireStacks = [];
for (var si = 0; si < 10; si++) {
  var sd = (si + 0.5) * TRACK_LEN / 10;
  var sp = trackPointAt(sd);
  var nx = Math.cos(sp.angle + Math.PI / 2), ny = Math.sin(sp.angle + Math.PI / 2);
  var side = si % 2 === 0 ? 1 : -1;
  tireStacks.push([sp.x + nx * (TRACK_HALF + 26) * side, sp.y + ny * (TRACK_HALF + 26) * side]);
}

/* ---------- state ---------- */
var TOTAL_LAPS = 3;
var MAX_SPEED = 540, BOOST_SPEED = 660;
var state = 'title';           /* title | countdown | racing | paused | finished */
var frozen = false;            /* staging mode: render a fixed scene */
var animT = 0;
var raceTime = 0, lapStartTime = 0, countdownT = 0;
var lapTimes = [], bestLap = null;
var finishPosition = 0, rivalFinished = false, rivalFinishTime = 0;
var keys = {};
var muted = false;
var buttons = {};
var particles = [];
var skidMarks = [];
var countdownShown = 3;

function makeCar(color, dark, num) {
  return {
    x: 0, y: 0, angle: 0, vx: 0, vy: 0, speed: 0,
    color: color, dark: dark, num: num,
    totalProgress: 0, lastD: 0, lap: 1, steerVis: 0,
    drifting: false, wasDrifting: false, boost: 0, boostTime: 0,
    laneOffset: 0
  };
}
var player = makeCar('#ffcf3f', '#8a6d00', 7);
var rival = makeCar('#e8442e', '#7d1d10', 21);
rival.laneOffset = 20;

function placeCarAtStart(car, lateral, back) {
  var sp = trackPointAt(-back);
  var nx = Math.cos(sp.angle + Math.PI / 2), ny = Math.sin(sp.angle + Math.PI / 2);
  car.x = sp.x + nx * lateral;
  car.y = sp.y + ny * lateral;
  car.angle = sp.angle;
  car.vx = 0; car.vy = 0; car.speed = 0;
  car.totalProgress = -back;
  car.lastD = wrapDist(-back);
  car.lap = 1;
  car.boost = 0; car.boostTime = 0; car.drifting = false;
}
function resetRace() {
  placeCarAtStart(player, -20, 26);
  placeCarAtStart(rival, 20, 52);
  raceTime = 0; lapStartTime = 0; lapTimes = []; bestLap = null;
  finishPosition = 0; rivalFinished = false; rivalFinishTime = 0;
  particles = []; skidMarks = [];
  countdownT = 3.4; countdownShown = 3;
  state = 'countdown';
}
function startRace() { resetRace(); }
function finishRace() {
  state = 'finished';
  var total = raceTime;
  if (lapTimes.length < TOTAL_LAPS) lapTimes.push(total - lapStartTime);
  bestLap = Math.min.apply(null, lapTimes);
  finishPosition = rivalFinished ? 2 : 1;
  fanfare();
}

/* ---------- audio (synthesised, WebAudio only) ---------- */
var AC = null, masterGain = null, engineOsc = null, engineOsc2 = null, engineGain = null, skidGain = null;
function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = AC.createGain();
    masterGain.gain.value = muted ? 0 : 0.9;
    masterGain.connect(AC.destination);
    engineOsc = AC.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 55;
    engineOsc2 = AC.createOscillator();
    engineOsc2.type = 'square';
    engineOsc2.frequency.value = 110;
    engineGain = AC.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineGain); engineOsc2.connect(engineGain);
    engineGain.connect(masterGain);
    engineOsc.start(); engineOsc2.start();
    var len = AC.sampleRate * 1;
    var buf = AC.createBuffer(1, len, AC.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    var src = AC.createBufferSource();
    src.buffer = buf; src.loop = true;
    var bp = AC.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.8;
    skidGain = AC.createGain(); skidGain.gain.value = 0;
    src.connect(bp); bp.connect(skidGain); skidGain.connect(masterGain);
    src.start();
  } catch (e) { AC = null; }
}
function beep(freq, dur, when) {
  if (!AC || muted) return;
  var t = AC.currentTime + (when || 0);
  var o = AC.createOscillator(), g = AC.createGain();
  o.type = 'square'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.14, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(masterGain);
  o.start(t); o.stop(t + dur + 0.02);
}
function fanfare() {
  if (!AC) return;
  var notes = [523, 659, 784, 1047];
  for (var i = 0; i < notes.length; i++) beep(notes[i], 0.22, i * 0.16);
}
function updateAudio() {
  if (!AC) return;
  var sp = player.speed;
  if (state === 'racing') {
    engineOsc.frequency.value = 55 + sp * 0.42;
    engineOsc2.frequency.value = 110 + sp * 0.85;
    engineGain.gain.value = 0.045 + Math.min(0.05, sp / 9000);
  } else {
    engineGain.gain.value = 0;
  }
  skidGain.gain.value = (player.drifting && state === 'racing') ? 0.10 : 0;
}

/* ---------- input ---------- */
var KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Space: 'drift'
};
window.addEventListener('keydown', function (e) {
  if (KEYMAP[e.code]) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.code === 'Space') e.preventDefault();
  initAudio();
  if (e.repeat) return;
  if (e.code === 'Enter') {
    if (state === 'title' || state === 'finished') startRace();
    else if (state === 'paused') state = 'racing';
  } else if (e.code === 'KeyP') {
    if (state === 'racing') state = 'paused';
    else if (state === 'paused') state = 'racing';
  } else if (e.code === 'KeyM') {
    muted = !muted;
    if (masterGain) masterGain.gain.value = muted ? 0 : 0.9;
  } else if (e.code === 'KeyR') {
    if (state !== 'title') startRace();
  }
});
window.addEventListener('keyup', function (e) {
  if (KEYMAP[e.code]) keys[KEYMAP[e.code]] = false;
});
canvas.addEventListener('mousedown', function (e) {
  initAudio();
  var r = canvas.getBoundingClientRect();
  var mx = (e.clientX - r.left) * (W / r.width);
  var my = (e.clientY - r.top) * (H / r.height);
  var b = null;
  if (state === 'title') b = buttons.start || buttons.titleStart;
  else if (state === 'finished') b = buttons.again;
  else if (state === 'paused') b = buttons.resume || buttons.restart;
  if (b && mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
    if (state === 'title' || state === 'finished') startRace();
    else if (state === 'paused') state = 'racing';
    return;
  }
  if (state === 'title') startRace();
  else if (state === 'finished' && buttons.again2) {
    var b2 = buttons.again2;
    if (mx >= b2.x && mx <= b2.x + b2.w && my >= b2.y && my <= b2.y + b2.h) startRace();
  }
});

/* ---------- physics ---------- */
function stepCar(car, dt, isPlayer) {
  var steer = 0, throttle = false, brake = false, wantDrift = false;
  if (isPlayer) {
    steer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    throttle = !!keys.up; brake = !!keys.down;
    wantDrift = !!keys.drift;
  } else {
    var look = 70 + car.speed * 0.38;
    var tp = trackPointAt(car.totalProgress + look);
    var nx = Math.cos(tp.angle + Math.PI / 2), ny = Math.sin(tp.angle + Math.PI / 2);
    var gx = tp.x + nx * car.laneOffset, gy = tp.y + ny * car.laneOffset;
    var want = Math.atan2(gy - car.y, gx - car.x);
    var diff = angleDiff(want, car.angle);
    steer = Math.max(-1, Math.min(1, diff * 2.4));
    var ahead = trackCurve[(tp.index + 24) % trackPts.length] || 0;
    var corner = Math.abs(trackCurve[tp.index] || 0) + Math.abs(ahead);
    var target = 500 - Math.min(260, corner * 900);
    if (car.totalProgress < player.totalProgress - 420) target += 45;   /* mild rubber-band */
    if (car.totalProgress > player.totalProgress + 420) target -= 45;
    throttle = car.speed < target;
    brake = car.speed > target + 60;
    wantDrift = false;
  }
  car.steerVis = steer;
  var near = nearestOnTrack(car.x, car.y);
  var offTrack = near.dist > TRACK_HALF + 26;
  var fx = Math.cos(car.angle), fy = Math.sin(car.angle);
  var fs = car.vx * fx + car.vy * fy;
  var drifting = false;
  if (isPlayer && wantDrift && fs > 150 && steer !== 0 && state === 'racing') drifting = true;
  car.drifting = drifting;
  if (drifting) {
    car.boost = Math.min(100, car.boost + 30 * dt);
  } else if (car.wasDrifting && car.boost >= 30) {
    car.boostTime = 0.6 + (car.boost / 100) * 1.5;
    car.boost = 0;
    if (isPlayer) beep(880, 0.12);
  } else if (!drifting) {
    car.boost = Math.max(0, car.boost - 12 * dt);
  }
  car.wasDrifting = drifting;
  if (car.boostTime > 0) car.boostTime -= dt;
  var cap = car.boostTime > 0 ? BOOST_SPEED : MAX_SPEED;
  if (throttle) fs += (car.boostTime > 0 ? 520 : 300) * dt;
  if (brake) fs -= (fs > 0 ? 560 : 260) * dt;
  fs -= fs * 0.32 * dt;
  if (offTrack) fs -= fs * 0.85 * dt;
  if (fs > cap) fs = cap;
  if (fs < -130) fs = -130;
  if (!throttle && !brake && Math.abs(fs) < 6) fs = 0;
  var turn = 2.45 * (drifting ? 1.3 : 1) * Math.max(-1, Math.min(1, fs / 230));
  car.angle += steer * turn * dt;
  fx = Math.cos(car.angle); fy = Math.sin(car.angle);
  var lx = car.vx - fx * fs, ly = car.vy - fy * fs;
  var grip = drifting ? 1.5 : 9.5;
  var decay = Math.exp(-grip * dt);
  lx *= decay; ly *= decay;
  if (drifting) {
    lx += -fy * steer * 300 * dt;
    ly += fx * steer * 300 * dt;
  }
  car.vx = fx * fs + lx;
  car.vy = fy * fs + ly;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);
  /* progress along the track (only while near it, so cutting the infield gains nothing) */
  if (near.dist < TRACK_HALF + 70) {
    var d = near.d;
    var delta = d - car.lastD;
    if (delta < -TRACK_LEN / 2) delta += TRACK_LEN;
    if (delta > TRACK_LEN / 2) delta -= TRACK_LEN;
    if (Math.abs(delta) < 40) car.totalProgress += delta;
    car.lastD = d;
  }
  if (drifting) spawnDriftFx(car, dt);
  return { offTrack: offTrack, near: near };
}

function spawnDriftFx(car, dt) {
  var bx = Math.cos(car.angle + Math.PI), by = Math.sin(car.angle + Math.PI);
  var px = Math.cos(car.angle + Math.PI / 2), py = Math.sin(car.angle + Math.PI / 2);
  for (var s = -1; s <= 1; s += 2) {
    var wx = car.x + bx * 13 + px * 8 * s;
    var wy = car.y + by * 13 + py * 8 * s;
    if (skidMarks.length === 0 || skidMarks[skidMarks.length - 1].car !== car) {
      skidMarks.push({ car: car, pts: [[wx, wy]], alpha: 0.55 });
    } else {
      var last = skidMarks[skidMarks.length - 1];
      if (last.car === car) last.pts.push([wx, wy]);
      else skidMarks.push({ car: car, pts: [[wx, wy]], alpha: 0.55 });
    }
    if (skidMarks.length > 60) skidMarks.shift();
  }
  if (Math.random() < 0.85) {
    particles.push({
      x: car.x + bx * 15 + (Math.random() - 0.5) * 10,
      y: car.y + by * 15 + (Math.random() - 0.5) * 10,
      vx: -car.vx * 0.12 + (Math.random() - 0.5) * 30,
      vy: -car.vy * 0.12 + (Math.random() - 0.5) * 30,
      life: 0.9, max: 0.9, size: 7 + Math.random() * 6
    });
  }
  if (particles.length > 320) particles.splice(0, particles.length - 320);
}
function spawnBoostFlame(car) {
  if (car.boostTime > 0 && Math.random() < 0.7) {
    var bx = Math.cos(car.angle + Math.PI), by = Math.sin(car.angle + Math.PI);
    particles.push({
      x: car.x + bx * 18, y: car.y + by * 18,
      vx: bx * 120, vy: by * 120,
      life: 0.28, max: 0.28, size: 6 + Math.random() * 5, flame: true
    });
  }
}

/* ---------- race update ---------- */
function update(dt) {
  animT += dt;
  if (state === 'countdown') {
    countdownT -= dt;
    var shown = Math.ceil(countdownT - 0.4);
    if (shown !== countdownShown && shown >= 0) {
      countdownShown = shown;
      if (shown > 0) beep(440, 0.14); else beep(880, 0.3);
    }
    if (countdownT <= 0) { state = 'racing'; raceTime = 0; lapStartTime = 0; beep(880, 0.3); }
    return;
  }
  if (state !== 'racing') return;
  raceTime += dt;
  stepCar(player, dt, true);
  stepCar(rival, dt, false);
  spawnBoostFlame(player);
  spawnBoostFlame(rival);
  /* simple car-car collision */
  var dx = rival.x - player.x, dy = rival.y - player.y;
  var dist = Math.hypot(dx, dy);
  if (dist > 0.01 && dist < 30) {
    var push = (30 - dist) / 2, ux = dx / dist, uy = dy / dist;
    player.x -= ux * push; player.y -= uy * push;
    rival.x += ux * push; rival.y += uy * push;
    /* soft bump: keep most of the speed so cars slide past each other
       instead of locking bumper to bumper */
    player.vx *= 0.985; player.vy *= 0.985;
    rival.vx *= 0.985; rival.vy *= 0.985;
    /* nudge the player sideways off the rival's rear so overtaking works */
    player.x += -uy * 2.2; player.y += ux * 2.2;
  }
  /* laps */
  var lapNow = Math.floor(player.totalProgress / TRACK_LEN) + 1;
  if (lapNow > player.lap && player.lap <= TOTAL_LAPS) {
    var lt = raceTime - lapStartTime;
    lapTimes.push(lt);
    lapStartTime = raceTime;
    player.lap = lapNow;
    beep(660, 0.15);
  }
  if (!rivalFinished && rival.totalProgress >= TOTAL_LAPS * TRACK_LEN) {
    rivalFinished = true;
    rivalFinishTime = raceTime;
  }
  if (player.totalProgress >= TOTAL_LAPS * TRACK_LEN) finishRace();
  /* particles */
  for (var i = particles.length - 1; i >= 0; i--) {
    var p = particles[i];
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.size += 14 * dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
  for (var j = 0; j < skidMarks.length; j++) skidMarks[j].alpha -= dt * 0.03;
  updateAudio();
}

/* ---------- drawing ---------- */
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function traceTrack() {
  ctx.beginPath();
  ctx.moveTo(trackPts[0][0], trackPts[0][1]);
  for (var i = 1; i < trackPts.length; i++) ctx.lineTo(trackPts[i][0], trackPts[i][1]);
  ctx.closePath();
}
function drawWorld() {
  /* grass */
  ctx.fillStyle = '#2f7a33';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  for (var y = 0; y < H; y += 90) ctx.fillRect(0, y, W, 45);
  for (var i = 0; i < grassDots.length; i++) {
    var g = grassDots[i];
    ctx.fillStyle = g[3] > 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.06)';
    ctx.beginPath(); ctx.arc(g[0], g[1], g[2], 0, 6.2832); ctx.fill();
  }
  /* infield title */
  ctx.save();
  ctx.translate(640, 470);
  ctx.rotate(-0.03);
  ctx.font = 'bold 44px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillText('VELOCITY DRIFT', 0, 0);
  ctx.font = 'bold 20px Verdana, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillText('DRIFT PARK CIRCUIT', 0, 32);
  ctx.restore();
  /* trees */
  for (var t = 0; t < trees.length; t++) {
    var tr = trees[t];
    ctx.fillStyle = '#1d5c22';
    ctx.beginPath(); ctx.arc(tr[0], tr[1], tr[2], 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#2e8b34';
    ctx.beginPath(); ctx.arc(tr[0] - 3, tr[1] - 3, tr[2] * 0.72, 0, 6.2832); ctx.fill();
  }
  /* tire stacks */
  for (var s = 0; s < tireStacks.length; s++) {
    var ts = tireStacks[s];
    ctx.fillStyle = '#15181c';
    ctx.beginPath(); ctx.arc(ts[0], ts[1], 9, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#2c313a';
    ctx.beginPath(); ctx.arc(ts[0], ts[1], 4.5, 0, 6.2832); ctx.fill();
  }
  /* runoff gravel, then asphalt */
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  traceTrack();
  ctx.strokeStyle = '#9a8a68'; ctx.lineWidth = TRACK_HALF * 2 + 34; ctx.stroke();
  traceTrack();
  ctx.strokeStyle = '#3a3f46'; ctx.lineWidth = TRACK_HALF * 2; ctx.stroke();
  /* curbs on the sharpest corners only */
  var maxCurve = 0;
  for (var cc = 0; cc < trackPts.length; cc++) maxCurve = Math.max(maxCurve, Math.abs(trackCurve[cc]));
  var curbAt = maxCurve * 0.55;
  for (var c = 0; c < trackPts.length; c += 2) {
    if (Math.abs(trackCurve[c]) < curbAt) continue;
    var p = trackPts[c];
    var a = Math.atan2(trackPts[(c + 1) % trackPts.length][1] - p[1], trackPts[(c + 1) % trackPts.length][0] - p[0]);
    var nx = Math.cos(a + Math.PI / 2), ny = Math.sin(a + Math.PI / 2);
    for (var side = -1; side <= 1; side += 2) {
      ctx.fillStyle = ((c / 2) | 0) % 2 === 0 ? '#d23b2e' : '#f2ede2';
      ctx.beginPath();
      ctx.arc(p[0] + nx * TRACK_HALF * side, p[1] + ny * TRACK_HALF * side, 5, 0, 6.2832);
      ctx.fill();
    }
  }
  /* edge lines */
  traceTrack();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3; ctx.stroke();
  /* centre dashes */
  ctx.save();
  traceTrack();
  ctx.strokeStyle = 'rgba(255,214,64,0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([26, 34]);
  ctx.stroke();
  ctx.restore();
  /* start / finish checker line */
  var sp = trackPointAt(0);
  ctx.save();
  ctx.translate(sp.x, sp.y);
  ctx.rotate(sp.angle);
  for (var row = 0; row < 2; row++) {
    for (var col = 0; col < 8; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#111' : '#fff';
      ctx.fillRect(-7 + row * 7, -TRACK_HALF + col * (TRACK_HALF * 2 / 8), 7, TRACK_HALF * 2 / 8);
    }
  }
  ctx.restore();
  /* grandstand on the infield grass just above the bottom straight (clear of the HUD) */
  ctx.save();
  ctx.translate(640, 685);
  ctx.fillStyle = '#5b6572';
  roundRect(-150, -12, 300, 22, 4); ctx.fill();
  ctx.fillStyle = '#ffcf3f';
  ctx.font = 'bold 13px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MAIN GRANDSTAND', 0, 3);
  ctx.restore();
  /* skid marks */
  for (var m = 0; m < skidMarks.length; m++) {
    var mk = skidMarks[m];
    if (mk.alpha <= 0 || mk.pts.length < 2) continue;
    ctx.strokeStyle = 'rgba(20,20,20,' + mk.alpha.toFixed(3) + ')';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(mk.pts[0][0], mk.pts[0][1]);
    for (var q = 1; q < mk.pts.length; q++) ctx.lineTo(mk.pts[q][0], mk.pts[q][1]);
    ctx.stroke();
  }
  /* smoke / flames */
  for (var pi = 0; pi < particles.length; pi++) {
    var pt = particles[pi];
    var al = Math.max(0, pt.life / pt.max) * 0.5;
    ctx.fillStyle = pt.flame ? 'rgba(255,140,40,' + al.toFixed(3) + ')' : 'rgba(220,220,220,' + al.toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, 6.2832); ctx.fill();
  }
}
function drawCar(car, isPlayer) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  roundRect(-17, -11, 38, 24, 7); ctx.fill();
  /* wheels */
  ctx.fillStyle = '#101216';
  var wy = [-11, 11];
  for (var w = 0; w < 2; w++) {
    ctx.fillRect(9, wy[w] - 3, 9, 6);
    ctx.save();
    ctx.translate(-10, wy[w]);
    ctx.rotate(isPlayer ? car.steerVis * 0.35 : car.steerVis * 0.3);
    ctx.fillRect(-4, -3, 9, 6);
    ctx.restore();
  }
  /* body */
  var grad = ctx.createLinearGradient(0, -11, 0, 11);
  grad.addColorStop(0, car.color);
  grad.addColorStop(1, car.dark);
  ctx.fillStyle = grad;
  roundRect(-18, -10, 36, 20, 6); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1.5;
  roundRect(-18, -10, 36, 20, 6); ctx.stroke();
  /* cabin + windshield */
  ctx.fillStyle = '#18202c';
  roundRect(-4, -7, 11, 14, 3); ctx.fill();
  ctx.fillStyle = 'rgba(160,210,255,0.85)';
  ctx.fillRect(5, -6, 3, 12);
  /* spoiler */
  ctx.fillStyle = car.dark;
  ctx.fillRect(-19, -11, 3, 22);
  /* number + nose stripe */
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 11px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(car.num), -8, 4);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillRect(12, -2, 5, 4);
  /* boost flame */
  if (car.boostTime > 0) {
    ctx.fillStyle = '#ff8c28';
    ctx.beginPath();
    ctx.moveTo(-19, -6); ctx.lineTo(-30 - Math.random() * 8, 0); ctx.lineTo(-19, 6);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  if (isPlayer) {
    ctx.save();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(car.x, car.y, 24, 0, 6.2832); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('YOU', car.x, car.y - 30);
    ctx.restore();
  }
}
function fmtTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.--';
  var m = Math.floor(t / 60), s = t - m * 60;
  return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
}
function panel(x, y, w, h, alpha) {
  ctx.fillStyle = 'rgba(10,14,24,' + (alpha || 0.72) + ')';
  roundRect(x, y, w, h, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  roundRect(x, y, w, h, 8); ctx.stroke();
}
function drawHUD() {
  var kmh = Math.round(player.speed * 0.55);
  var pos = player.totalProgress >= rival.totalProgress ? 1 : 2;
  panel(16, 14, 250, 64, 0.72);
  ctx.fillStyle = '#ffcf3f';
  ctx.font = 'bold 26px Verdana, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('LAP ' + Math.min(player.lap, TOTAL_LAPS) + '/' + TOTAL_LAPS, 30, 44);
  ctx.fillStyle = '#dfe6f2';
  ctx.font = '13px Verdana, sans-serif';
  ctx.fillText('Best ' + fmtTime(bestLap), 30, 66);
  panel(516, 14, 248, 64, 0.72);
  ctx.fillStyle = '#dfe6f2';
  ctx.font = 'bold 26px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(fmtTime(raceTime), 640, 44);
  ctx.font = '12px Verdana, sans-serif';
  ctx.fillStyle = '#8fa0b8';
  ctx.fillText('RACE TIME', 640, 64);
  panel(1014, 14, 250, 64, 0.72);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 30px Verdana, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(kmh), 1190, 46);
  ctx.font = '13px Verdana, sans-serif';
  ctx.fillStyle = '#8fa0b8';
  ctx.fillText('km/h', 1246, 46);
  ctx.fillStyle = pos === 1 ? '#37d67a' : '#ffcf3f';
  ctx.font = 'bold 22px Verdana, sans-serif';
  ctx.fillText('P' + pos, 1040, 46);
  /* boost meter */
  panel(440, 836, 400, 48, 0.72);
  ctx.fillStyle = '#8fa0b8';
  ctx.font = 'bold 12px Verdana, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('DRIFT BOOST  [SPACE]', 456, 856);
  ctx.fillStyle = '#222a38';
  roundRect(456, 862, 368, 12, 6); ctx.fill();
  var bw = 368 * (player.boost / 100);
  if (bw > 0) {
    var bg = ctx.createLinearGradient(456, 0, 824, 0);
    bg.addColorStop(0, '#ff9d00'); bg.addColorStop(1, '#ffe14d');
    ctx.fillStyle = bg;
    roundRect(456, 862, bw, 12, 6); ctx.fill();
  }
  if (player.boostTime > 0) {
    ctx.fillStyle = '#ff8c28';
    ctx.font = 'bold 13px Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BOOST!', 640, 856);
  }
  /* rival gap */
  var gapM = Math.abs(player.totalProgress - rival.totalProgress) / 10;
  ctx.fillStyle = '#dfe6f2';
  ctx.font = '13px Verdana, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText((pos === 1 ? 'Ahead of rival by ' : 'Behind rival by ') + gapM.toFixed(0) + ' m', 16, 856);
  /* minimap */
  var mw = 190, mh = 132, mx0 = W - mw - 16, my0 = H - mh - 16;
  panel(mx0 - 8, my0 - 8, mw + 16, mh + 16, 0.6);
  ctx.save();
  ctx.translate(mx0, my0);
  ctx.scale(mw / W, mh / H);
  ctx.strokeStyle = '#cfd6e2';
  ctx.lineWidth = 26;
  ctx.lineJoin = 'round';
  traceTrack(); ctx.stroke();
  ctx.fillStyle = '#e8442e';
  ctx.beginPath(); ctx.arc(rival.x, rival.y, 26, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#ffcf3f';
  ctx.beginPath(); ctx.arc(player.x, player.y, 26, 0, 6.2832); ctx.fill();
  ctx.restore();
}
function drawCountdown() {
  var n = Math.ceil(countdownT - 0.4);
  ctx.fillStyle = 'rgba(10,14,24,0.35)';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = n > 0 ? '#ffcf3f' : '#37d67a';
  ctx.font = 'bold 150px Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(n > 0 ? String(n) : 'GO!', 640, 480);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 24px Verdana, sans-serif';
  ctx.fillText('3 LAPS  ·  BEAT THE RED RIVAL', 640, 540);
}
function drawTitle() {
  ctx.fillStyle = 'rgba(8,12,22,0.62)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffcf3f';
  ctx.font = 'bold 92px Verdana, sans-serif';
  ctx.fillText('VELOCITY DRIFT', 640, 300);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 30px Verdana, sans-serif';
  ctx.fillText('Top-down drift racing  ·  3 laps  ·  1 rival', 640, 352);
  ctx.fillStyle = '#c7d2e4';
  ctx.font = '19px Verdana, sans-serif';
  ctx.fillText('Drift through corners with SPACE to charge boost — then blast past the red rival.', 640, 402);
  ctx.font = '17px Verdana, sans-serif';
  ctx.fillText('Arrows / WASD drive   ·   SPACE drift boost   ·   P pause   ·   M mute   ·   R restart', 640, 440);
  buttons.start = { x: 490, y: 500, w: 300, h: 72 };
  ctx.fillStyle = '#ffcf3f';
  roundRect(490, 500, 300, 72, 10); ctx.fill();
  ctx.fillStyle = '#141414';
  ctx.font = 'bold 30px Verdana, sans-serif';
  ctx.fillText('START RACE', 640, 546);
  ctx.fillStyle = '#8fa0b8';
  ctx.font = '16px Verdana, sans-serif';
  ctx.fillText('or press Enter — click also works', 640, 606);
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '15px Verdana, sans-serif';
  ctx.fillText('Drift Park Circuit — an original track. No downloads, no network, just driving.', 640, 850);
}
function drawPaused() {
  ctx.fillStyle = 'rgba(8,12,22,0.6)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 64px Verdana, sans-serif';
  ctx.fillText('PAUSED', 640, 380);
  ctx.font = '20px Verdana, sans-serif';
  ctx.fillStyle = '#c7d2e4';
  ctx.fillText('Press P to resume, or R to restart the race', 640, 424);
  buttons.resume = { x: 490, y: 470, w: 300, h: 60 };
  ctx.fillStyle = '#ffcf3f';
  roundRect(490, 470, 300, 60, 10); ctx.fill();
  ctx.fillStyle = '#141414';
  ctx.font = 'bold 24px Verdana, sans-serif';
  ctx.fillText('RESUME', 640, 508);
}
function drawFinished() {
  ctx.fillStyle = 'rgba(8,12,22,0.68)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = finishPosition === 1 ? '#37d67a' : '#ffcf3f';
  ctx.font = 'bold 76px Verdana, sans-serif';
  ctx.fillText(finishPosition === 1 ? 'YOU WIN!' : '2ND PLACE', 640, 240);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 26px Verdana, sans-serif';
  ctx.fillText('Total time  ' + fmtTime(raceTime), 640, 292);
  ctx.font = '20px Verdana, sans-serif';
  ctx.fillStyle = '#c7d2e4';
  var y = 350;
  for (var i = 0; i < lapTimes.length; i++) {
    var best = lapTimes[i] === bestLap;
    ctx.fillStyle = best ? '#ffcf3f' : '#c7d2e4';
    ctx.fillText('Lap ' + (i + 1) + '   ' + fmtTime(lapTimes[i]) + (best ? '   ★ best' : ''), 640, y);
    y += 34;
  }
  ctx.fillStyle = '#c7d2e4';
  ctx.fillText('Best lap  ' + fmtTime(bestLap) + (rivalFinished ? '   ·   Rival finished in ' + fmtTime(rivalFinishTime) : '   ·   Rival beaten'), 640, y + 14);
  buttons.again = { x: 490, y: 540, w: 300, h: 72 };
  ctx.fillStyle = '#ffcf3f';
  roundRect(490, 540, 300, 72, 10); ctx.fill();
  ctx.fillStyle = '#141414';
  ctx.font = 'bold 28px Verdana, sans-serif';
  ctx.fillText('RACE AGAIN', 640, 586);
  ctx.fillStyle = '#8fa0b8';
  ctx.font = '16px Verdana, sans-serif';
  ctx.fillText('or press Enter / R', 640, 646);
}
function render() {
  ctx.clearRect(0, 0, W, H);
  drawWorld();
  if (state !== 'title') {
    drawCar(rival, false);
    drawCar(player, true);
  } else {
    /* parked cars on the grid for the title shot */
    drawCar(rival, false);
    drawCar(player, true);
  }
  if (state === 'countdown') { drawHUD(); drawCountdown(); }
  else if (state === 'racing') drawHUD();
  else if (state === 'paused') { drawHUD(); drawPaused(); }
  else if (state === 'finished') { drawHUD(); drawFinished(); }
  else if (state === 'title') drawTitle();
}

/* ---------- staging mode (deterministic screenshots) ---------- */
function setupStage(stage) {
  frozen = true;
  if (stage === 'title') {
    placeCarAtStart(player, -20, 26);
    placeCarAtStart(rival, 20, 52);
    state = 'title';
  } else if (stage === 'race') {
    state = 'racing';
    raceTime = 52.40; lapStartTime = 47.10;
    lapTimes = [48.21]; bestLap = 48.21;
    var pp = trackPointAt(0.42 * TRACK_LEN);
    player.x = pp.x; player.y = pp.y - 18; player.angle = pp.angle;
    player.vx = Math.cos(pp.angle) * 320; player.vy = Math.sin(pp.angle) * 320;
    player.speed = 320; player.totalProgress = 0.42 * TRACK_LEN; player.lap = 2;
    player.boost = 55;
    var rp = trackPointAt(0.45 * TRACK_LEN);
    rival.x = rp.x; rival.y = rp.y + 20; rival.angle = rp.angle;
    rival.vx = Math.cos(rp.angle) * 300; rival.vy = Math.sin(rp.angle) * 300;
    rival.speed = 300; rival.totalProgress = 0.45 * TRACK_LEN; rival.lap = 2;
  } else if (stage === 'drift') {
    state = 'racing';
    raceTime = 71.15; lapStartTime = 66.40;
    lapTimes = [48.21]; bestLap = 48.21;
    var bi = 0, bc = 0;
    for (var i = 0; i < trackPts.length; i++) {
      if (i > trackPts.length / 2 && Math.abs(trackCurve[i]) > bc) { bc = Math.abs(trackCurve[i]); bi = i; }
    }
    var dp = trackPointAt(trackCum[bi]);
    player.x = dp.x; player.y = dp.y; player.angle = dp.angle + 0.35;
    player.vx = Math.cos(dp.angle) * 380; player.vy = Math.sin(dp.angle) * 380;
    player.speed = 380; player.totalProgress = trackCum[bi]; player.lap = 2;
    player.drifting = true; player.boost = 78; player.steerVis = 1;
    var rp2 = trackPointAt(trackCum[bi] - 260);
    rival.x = rp2.x; rival.y = rp2.y; rival.angle = rp2.angle;
    rival.vx = Math.cos(rp2.angle) * 330; rival.vy = Math.sin(rp2.angle) * 330;
    rival.speed = 330; rival.totalProgress = trackCum[bi] - 260; rival.lap = 2;
    var bx0 = Math.cos(dp.angle + Math.PI), by0 = Math.sin(dp.angle + Math.PI);
    var px0 = Math.cos(dp.angle + Math.PI / 2), py0 = Math.sin(dp.angle + Math.PI / 2);
    var ptsA = [], ptsB = [];
    for (var k = 0; k < 26; k++) {
      var d0 = 14 + k * 5;
      ptsA.push([player.x + bx0 * d0 + px0 * 8, player.y + by0 * d0 + py0 * 8]);
      ptsB.push([player.x + bx0 * d0 - px0 * 8, player.y + by0 * d0 - py0 * 8]);
      particles.push({
        x: player.x + bx0 * (16 + k * 5) + (k % 3 - 1) * 8,
        y: player.y + by0 * (16 + k * 5) + (k % 2) * 10,
        vx: 0, vy: 0, life: 0.7, max: 0.9, size: 8 + (k % 5) * 2
      });
    }
    skidMarks.push({ car: player, pts: ptsA, alpha: 0.5 });
    skidMarks.push({ car: player, pts: ptsB, alpha: 0.5 });
  } else if (stage === 'finish') {
    state = 'finished';
    raceTime = 140.11; lapStartTime = 95.08;
    lapTimes = [48.21, 46.87, 45.03]; bestLap = 45.03;
    finishPosition = 1; rivalFinished = false;
    var fp = trackPointAt(300);
    player.x = fp.x; player.y = fp.y - 18; player.angle = fp.angle;
    player.speed = 0; player.totalProgress = 3 * TRACK_LEN; player.lap = 3;
    var fr = trackPointAt(-160);
    rival.x = fr.x; rival.y = fr.y + 20; rival.angle = fr.angle;
    rival.speed = 0; rival.totalProgress = 3 * TRACK_LEN - 160; rival.lap = 3;
  }
}

/* ---------- test hooks ---------- */
window.__VD = {
  get state() { return state; },
  get raceTime() { return raceTime; },
  get lap() { return player.lap; },
  get lapTimes() { return lapTimes.slice(); },
  get bestLap() { return bestLap; },
  get position() { return player.totalProgress >= rival.totalProgress ? 1 : 2; },
  get finishPosition() { return finishPosition; },
  get trackLength() { return TRACK_LEN; },
  player: player,
  rival: rival,
  start: startRace,
  aheadAngle: function () {
    var tp = trackPointAt(player.totalProgress + 130);
    return Math.atan2(tp.y - player.y, tp.x - player.x);
  },
  angleDiff: angleDiff,
  nearest: function () { return nearestOnTrack(player.x, player.y); }
};

/* ---------- boot ---------- */
(function boot() {
  placeCarAtStart(player, -20, 26);
  placeCarAtStart(rival, 20, 52);
  var params = new URLSearchParams(window.location.search);
  var stage = params.get('stage');
  if (stage) setupStage(stage);
  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!frozen) update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
