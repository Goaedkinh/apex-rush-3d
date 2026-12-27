import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createTrack } from './track.js';
import { loadCarBase, buildRacers } from './vehicle.js';

/* ------------------------------------------------------------------ *
 *  APEX RUSH 3D — main game: renderer, camera, input, HUD, race flow
 * ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;

const canvas = $('app');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe4f7, 140, 850);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 4000);
camera.position.set(30, 12, 30);

/* ---------------- environment / lighting ---------------- */
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;

const SUN_DIR = new THREE.Vector3(0.45, 0.62, 0.35).normalize();
const sun = new THREE.DirectionalLight(0xfff2dd, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -60; sun.shadow.camera.right = 60;
sun.shadow.camera.top = 60; sun.shadow.camera.bottom = -60;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 400;
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xbfe3ff, 0x3d6038, 0.55));

/* gradient sky dome with sun glow */
{
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(0x2f6fd0) },
      mid: { value: new THREE.Color(0x8ec8f2) },
      bot: { value: new THREE.Color(0xe8f4ff) },
      sunDir: { value: SUN_DIR },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 top, mid, bot, sunDir; varying vec3 vDir;
      void main(){
        float h = clamp(vDir.y, -0.08, 1.0);
        vec3 col = h > 0.22 ? mix(mid, top, pow((h - 0.22) / 0.78, 0.65)) : mix(bot, mid, (h + 0.08) / 0.30);
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        col += vec3(1.0, 0.85, 0.55) * pow(s, 220.0) * 1.4;   // sun disc
        col += vec3(1.0, 0.75, 0.45) * pow(s, 6.0) * 0.16;    // haze glow
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1600, 32, 16), skyMat));
}

/* ---------------- post-processing (bloom) ---------------- */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.32, 0.55, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ---------------- track + cars ---------------- */
const track = createTrack(scene);

function upgradeCarMaterials(base) {
  base.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.name === 'Paint') {
      const p = new THREE.MeshPhysicalMaterial({
        color: m.color.clone(), metalness: 0.18, roughness: 0.3,
        clearcoat: 1.0, clearcoatRoughness: 0.06, envMapIntensity: 1.35,
      });
      p.name = 'Paint';
      o.material = p;
    } else if (m.name === 'Taillight') {
      m.emissive = new THREE.Color(0xff1a2a); m.emissiveIntensity = 2.4; m.color.set(0x330008);
    } else if (m.name === 'Headlight') {
      m.emissive = new THREE.Color(0xdff4ff); m.emissiveIntensity = 1.6;
    } else if (m.name === 'Glass') {
      m.roughness = 0.06; m.metalness = 0.4; m.envMapIntensity = 1.6;
    }
  });
}

let cars = [], player = null;
const carColors = [];

const base = await loadCarBase();
upgradeCarMaterials(base);
({ cars, player } = buildRacers(track, base));
for (const c of cars) {
  c._allCars = cars;
  scene.add(c.root);
  c.placeOnGrid(c.slot);
  let hex = 0xffffff;
  c.model.traverse((o) => { if (o.isMesh && o.material.name === 'Paint') hex = o.material.color.getHex(); });
  carColors.push(hex);
}

/* ---------------- input ---------------- */
const input = { left: false, right: false, gas: false, brake: false, drift: false };
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake',
  Space: 'drift', ShiftLeft: 'drift', ShiftRight: 'drift',
};
window.addEventListener('keydown', (e) => {
  const k = KEYMAP[e.code];
  if (k) { input[k] = true; e.preventDefault(); }
});
window.addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (k) input[k] = false;
});
function bindPad(id, key) {
  const el = $(id);
  const on = (e) => { input[key] = true; el.classList.add('on'); e.preventDefault(); };
  const off = () => { input[key] = false; el.classList.remove('on'); };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointerleave', off);
  el.addEventListener('pointercancel', off);
}
bindPad('btnLeft', 'left'); bindPad('btnRight', 'right');
bindPad('btnGas', 'gas'); bindPad('btnBrake', 'brake'); bindPad('btnDrift', 'drift');

function playerControl() {
  return {
    steer: (input.left ? -1 : 0) + (input.right ? 1 : 0),
    throttle: input.gas ? 1 : 0,
    brake: input.brake ? 1 : 0,
    handbrake: input.drift,
  };
}

/* ---------------- engine sound ---------------- */
const Sound = {
  ctx: null, osc: null, osc2: null, gain: null, filter: null,
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.osc = this.ctx.createOscillator(); this.osc.type = 'sawtooth';
    this.osc2 = this.ctx.createOscillator(); this.osc2.type = 'square';
    this.filter = this.ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.Q.value = 2;
    this.gain = this.ctx.createGain(); this.gain.gain.value = 0;
    this.osc.connect(this.filter); this.osc2.connect(this.filter);
    this.filter.connect(this.gain); this.gain.connect(this.ctx.destination);
    this.osc.start(); this.osc2.start();
  },
  update(rpm, throttle) {
    if (!this.ctx) return;
    const f = 42 + rpm * 175;
    this.osc.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.03);
    this.osc2.frequency.setTargetAtTime(f * 0.5 + 1.5, this.ctx.currentTime, 0.03);
    this.filter.frequency.setTargetAtTime(280 + rpm * 1400, this.ctx.currentTime, 0.05);
    this.gain.gain.setTargetAtTime(0.028 + throttle * 0.045 + rpm * 0.012, this.ctx.currentTime, 0.06);
  },
  beep(freq, dur = 0.16) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.22, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(); o.stop(this.ctx.currentTime + dur);
  },
  suspend() { this.ctx && this.ctx.suspend(); },
  resume() { this.ctx && this.ctx.resume(); },
};

/* ---------------- HUD helpers ---------------- */
const hud = {
  speed: $('speedNum'), rpm: $('rpmFill'),
  pos: document.querySelector('#posVal .val'),
  lap: document.querySelector('#lapVal .val'),
  time: document.querySelector('#timeVal .val'),
  wrong: $('wrongWay'),
};
const mm = $('minimap').getContext('2d');
const mmScale = 240 / Math.max(track.map.maxX - track.map.minX, track.map.maxZ - track.map.minZ);
const mmX = (x) => 10 + (x - track.map.minX) * mmScale;
const mmY = (z) => 10 + (z - track.map.minZ) * mmScale;

function fmtTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}
const ORD = ['1st', '2nd', '3rd', '4th', '5th'];
function ordinal(n) { return ORD[n - 1] || n + 'th'; }

function drawMinimap() {
  mm.clearRect(0, 0, 260, 260);
  mm.beginPath();
  for (let i = 0; i < track.N; i += 3) {
    const p = track.samples[i];
    i === 0 ? mm.moveTo(mmX(p.x), mmY(p.z)) : mm.lineTo(mmX(p.x), mmY(p.z));
  }
  mm.closePath();
  mm.strokeStyle = 'rgba(0,229,255,0.85)'; mm.lineWidth = 5; mm.stroke();
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    mm.beginPath();
    mm.arc(mmX(c.pos.x), mmY(c.pos.z), c.isPlayer ? 7 : 5, 0, Math.PI * 2);
    mm.fillStyle = '#' + carColors[i].toString(16).padStart(6, '0');
    mm.fill();
    if (c.isPlayer) { mm.strokeStyle = '#fff'; mm.lineWidth = 2.5; mm.stroke(); }
  }
}

function rankOf(car) {
  return [...cars].sort((a, b) => b.progress - a.progress).indexOf(car) + 1;
}

/* ---------------- race state machine ---------------- */
let state = 'menu';           // menu | countdown | race | finished
let paused = false;
let raceTime = 0;
let cdTimer = 0, cdStep = -1;
let finishDelay = -1;
let menuAngle = 0;

function resetRace() {
  raceTime = 0; finishDelay = -1;
  for (const c of cars) { c.placeOnGrid(c.slot); c.resetProgress(); c.racing = false; }
  cdTimer = 0; cdStep = -1;
}

function startCountdown() {
  resetRace();
  state = 'countdown';
  $('menu').classList.add('hidden');
  $('finish').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (window.matchMedia('(pointer: coarse)').matches) $('controls').classList.remove('hidden');
  $('countdown').classList.remove('hidden');
  $('cdText').textContent = '3';
}

function beginRace() {
  state = 'race';
  for (const c of cars) c.racing = true;
  $('countdown').classList.add('hidden');
}

function showFinish() {
  state = 'finished';
  const pos = rankOf(player);
  $('finishTitle').textContent = pos === 1 ? '🏆 VICTORY!' : 'FINISH!';
  const best = player.lapTimes.length ? Math.min(...player.lapTimes) : 0;
  let html = `POSITION&nbsp;&nbsp;<b>${ordinal(pos)}</b><br>TOTAL TIME&nbsp;&nbsp;<b>${fmtTime(player.finishTime)}</b>`;
  if (best) html += `<br>BEST LAP&nbsp;&nbsp;<b>${fmtTime(best)}</b>`;
  player.lapTimes.forEach((t, i) => { html += `<br>LAP ${i + 1}&nbsp;&nbsp;${fmtTime(t)}`; });
  $('finishStats').innerHTML = html;
  $('finish').classList.remove('hidden');
  $('controls').classList.add('hidden');
}

/* ---------------- menu wiring ---------------- */
const PAINTS = ['#e8102a', '#1a6bff', '#ff7a1a', '#9b30ff', '#00e5a0', '#f5f5f5', '#151515', '#ffd166'];
const sw = $('swatches');
PAINTS.forEach((hex, i) => {
  const d = document.createElement('div');
  d.className = 'swatch' + (i === 0 ? ' sel' : '');
  d.style.background = hex; d.style.color = hex;
  d.addEventListener('click', () => {
    sw.querySelectorAll('.swatch').forEach((s) => s.classList.remove('sel'));
    d.classList.add('sel');
    player.model.traverse((o) => {
      if (o.isMesh && o.material.name === 'Paint') o.material.color.set(hex);
    });
    const idx = cars.indexOf(player);
    carColors[idx] = new THREE.Color(hex).getHex();
  });
  sw.appendChild(d);
});

$('startBtn').addEventListener('click', () => { Sound.start(); startCountdown(); });
$('againBtn').addEventListener('click', () => { Sound.resume(); startCountdown(); });
$('pauseBtn').addEventListener('click', () => {
  if (state !== 'race' || paused) return;
  paused = true;
  Sound.suspend();
  $('cdText').textContent = '❚❚';
  $('countdown').classList.remove('hidden');
});
$('countdown').addEventListener('click', () => {
  if (!paused) return;
  paused = false;
  Sound.resume();
  $('countdown').classList.add('hidden');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state === 'race' && !paused) $('pauseBtn').click();
});

/* ---------------- camera ---------------- */
const camPos = new THREE.Vector3(30, 12, 30);
const camLook = new THREE.Vector3();
let curFov = 62;

function updateCamera(dt) {
  if (state === 'menu') {
    menuAngle += dt * 0.16;
    const s = track.startSample;
    const target = new THREE.Vector3(s.x + Math.cos(menuAngle) * 24, 8.5, s.z + Math.sin(menuAngle) * 24);
    camPos.lerp(target, 1 - Math.exp(-dt * 2.2));
    camLook.lerp(new THREE.Vector3(s.x, 1.4, s.z), 1 - Math.exp(-dt * 3));
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    if (Math.abs(curFov - 55) > 0.1) { curFov += (55 - curFov) * dt * 3; camera.fov = curFov; camera.updateProjectionMatrix(); }
    return;
  }
  const p = player;
  const fwd = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
  const speedRatio = clamp(p.vel.length() / p.maxSpeed, 0, 1);
  const dist = 9.2 + speedRatio * 2.6;
  const height = 3.3 + speedRatio * 0.5;
  const desired = p.pos.clone().addScaledVector(fwd, -dist).add(new THREE.Vector3(0, height, 0));
  camPos.lerp(desired, 1 - Math.exp(-dt * (state === 'countdown' ? 2.5 : 6)));
  camLook.lerp(p.pos.clone().addScaledVector(fwd, 9).add(new THREE.Vector3(0, 1.3, 0)), 1 - Math.exp(-dt * 8));
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  const targetFov = 62 + speedRatio * 16;
  if (Math.abs(curFov - targetFov) > 0.05) {
    curFov += (targetFov - curFov) * Math.min(1, dt * 4);
    camera.fov = curFov; camera.updateProjectionMatrix();
  }
}

/* ---------------- main loop ---------------- */
const clock = new THREE.Clock();

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (!paused) {
    if (state === 'countdown') {
      cdTimer += dt;
      const step = Math.floor(cdTimer / 0.9);
      if (step !== cdStep) {
        cdStep = step;
        if (step < 3) { $('cdText').textContent = String(3 - step); Sound.beep(440, 0.15); }
        else if (step === 3) { $('cdText').textContent = 'GO!'; Sound.beep(880, 0.5); beginRace(); }
      }
      for (const c of cars) c.update(dt, { steer: 0, throttle: 0, brake: 0, handbrake: false }, cars, raceTime);
    } else if (state === 'race' || state === 'finished') {
      raceTime += dt;
      for (const c of cars) {
        const ctl = c.isPlayer ? playerControl() : c.aiControl(dt, raceTime, player);
        c.update(dt, ctl, cars, raceTime);
      }
      if (state === 'race' && player.finished) {
        finishDelay = 1.1;
        state = 'finished';
      }
      if (finishDelay > 0) {
        finishDelay -= dt;
        if (finishDelay <= 0) showFinish();
      }
    } else if (state === 'menu') {
      for (const c of cars) c.update(dt, { steer: 0, throttle: 0, brake: 0, handbrake: false }, cars, raceTime);
    }
  }

  /* sun follows the player so shadows stay crisp */
  const focus = state === 'menu' ? track.startSample : player.pos;
  sun.position.copy(focus).addScaledVector(SUN_DIR, 160);
  sun.target.position.copy(focus);

  updateCamera(dt);

  /* HUD */
  if (state !== 'menu') {
    hud.speed.textContent = Math.round(player.speedKmh);
    hud.rpm.style.width = (player.gearRpm * 100).toFixed(1) + '%';
    hud.pos.innerHTML = ordinal(rankOf(player)).replace(/(\d+)(st|nd|rd|th)/, '$1<small>$2</small>');
    hud.lap.innerHTML = `${clamp(player.lapCount, 1, 3)}<small>/3</small>`;
    hud.time.textContent = fmtTime(raceTime);
    hud.wrong.classList.toggle('hidden', !(state === 'race' && player.wrongWay));
    drawMinimap();
    Sound.update(player.gearRpm, input.gas ? 1 : 0);
  }

  composer.render();
}
tick();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});
