import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { createTrack } from './track.js';
import { addOpenSourceScenery } from './scenery.js';
import { loadCarLibrary, buildRacers } from './vehicle.js';

/* ------------------------------------------------------------------ *
 *  APEX RUSH 3D — lobby, rendering, input, race flow and effects
 * ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;

const canvas = $('app');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xcfe4f7, 150, 900);
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 4000);
camera.position.set(30, 12, 30);

/* ---------------- environment / lighting ---------------- */
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.65;

const SUN_DIR = new THREE.Vector3(0.45, 0.62, 0.35).normalize();
const sun = new THREE.DirectionalLight(0xfff2dd, 3.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -65; sun.shadow.camera.right = 65;
sun.shadow.camera.top = 65; sun.shadow.camera.bottom = -65;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 420;
sun.shadow.bias = -0.00035;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x3d6038, 0.7);
scene.add(hemi);
const fill = new THREE.DirectionalLight(0x8fc8ff, 0.35);
fill.position.set(-80, 50, -60);
scene.add(fill);

/* gradient sky dome with sun glow and subtle high clouds */
let skyMaterial;
{
  skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color(0x245fc4) },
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
        float cloudBand = sin(vDir.x * 18.0 + vDir.z * 11.0) * sin(vDir.z * 23.0 - vDir.x * 7.0);
        float clouds = smoothstep(0.72, 1.0, cloudBand) * smoothstep(0.08, 0.5, h) * 0.12;
        col = mix(col, vec3(1.0), clouds);
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        col += vec3(1.0, 0.85, 0.55) * pow(s, 220.0) * 1.5;
        col += vec3(1.0, 0.75, 0.45) * pow(s, 6.0) * 0.16;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1600, 32, 16), skyMaterial));
}

/* ---------------- post-processing ---------------- */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.3, 0.55, 0.84);
composer.addPass(bloom);
const gradePass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, vignette: { value: 0.16 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float vignette; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float d = distance(vUv, vec2(0.5));
      c.rgb *= 1.0 - vignette * smoothstep(0.25, 0.78, d);
      gl_FragColor = c;
    }`,
});
composer.addPass(gradePass);
composer.addPass(new OutputPass());

/* ---------------- track, scenery and vehicle library ---------------- */
const track = createTrack(scene);
const sceneryCount = await addOpenSourceScenery(scene, track);
const library = await loadCarLibrary();

let cars = [], player = null;
let selectedModel = 'apex';
let selectedColor = '#e8102a';
let selectedLaps = 3;
let difficulty = 1;
let lightingPreset = 'day';

const shadowGeo = new THREE.PlaneGeometry(4.2, 2.5);
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false });
function addCarShadow(car) {
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.075;
  shadow.renderOrder = 1;
  car.root.add(shadow);
}

function addCarLights(car) {
  if (!car.isPlayer) return;
  const target = new THREE.Object3D();
  target.position.set(0, 0.2, 16);
  car.root.add(target);
  const headlight = new THREE.SpotLight(0xdff4ff, 0, 55, Math.PI / 5, 0.45, 1.2);
  headlight.position.set(0, 0.8, 1.8);
  headlight.target = target;
  car.root.add(headlight);
  car.headlight = headlight;
  const tailLight = new THREE.PointLight(0xff1a2a, 0, 6, 2);
  tailLight.position.set(0, 0.5, -1.8);
  car.root.add(tailLight);
  car.tailLight = tailLight;
}

function addNameTag(car) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(4,10,18,.82)';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#' + car.color.toString(16).padStart(6, '0');
  ctx.fillRect(0, 0, 10, 64);
  ctx.font = '900 28px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e9fbff';
  ctx.fillText(car.name, 138, 34);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, transparent: true, depthWrite: false, depthTest: false,
  }));
  sprite.position.set(0, car.modelDef.kind === 'kenney' ? 1.8 : 2.2, 0);
  sprite.scale.set(2.8, 0.7, 1);
  sprite.renderOrder = 20;
  car.root.add(sprite);
  car.nameTag = sprite;
}

function rebuildRacers() {
  for (const c of cars) scene.remove(c.root);
  const built = buildRacers(
    track, library, selectedModel, new THREE.Color(selectedColor).getHex(), selectedLaps, difficulty,
  );
  cars = built.cars;
  player = built.player;
  for (const c of cars) {
    c._allCars = cars;
    scene.add(c.root);
    c.placeOnGrid(c.slot);
    addCarShadow(c);
    addCarLights(c);
    if (!c.isPlayer) addNameTag(c);
  }
}
rebuildRacers();

/* ---------------- lobby ---------------- */
const carCards = $('carCards');
for (const def of library) {
  const button = document.createElement('button');
  button.className = 'car-card' + (def.id === selectedModel ? ' sel' : '');
  button.dataset.model = def.id;
  button.innerHTML = `<b>${def.name}</b><small>${def.description}</small>`;
  button.addEventListener('click', () => {
    selectedModel = def.id;
    carCards.querySelectorAll('.car-card').forEach((b) => b.classList.toggle('sel', b.dataset.model === selectedModel));
    rebuildRacers();
  });
  carCards.appendChild(button);
}

const PAINTS = ['#e8102a', '#1a6bff', '#ff7a1a', '#9b30ff', '#00e5a0', '#f5f5f5', '#151515', '#ffd166'];
const sw = $('swatches');
PAINTS.forEach((hex, i) => {
  const d = document.createElement('div');
  d.className = 'swatch' + (i === 0 ? ' sel' : '');
  d.style.background = hex;
  d.style.color = hex;
  d.addEventListener('click', () => {
    selectedColor = hex;
    sw.querySelectorAll('.swatch').forEach((s) => s.classList.remove('sel'));
    d.classList.add('sel');
    player?.setColor(hex);
  });
  sw.appendChild(d);
});

for (const button of $('lapsOptions').querySelectorAll('button')) {
  button.addEventListener('click', () => {
    selectedLaps = Number(button.dataset.laps);
    $('lapsOptions').querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b === button));
  });
}
for (const button of $('difficultyOptions').querySelectorAll('button')) {
  button.addEventListener('click', () => {
    difficulty = Number(button.dataset.difficulty);
    $('difficultyOptions').querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b === button));
  });
}

function applyLightingPreset(preset) {
  lightingPreset = preset;
  const presets = {
    day: { sun: 0xfff2dd, sunIntensity: 3.0, hemi: 0.7, hemiSky: 0xbfe3ff, hemiGround: 0x3d6038, fill: 0.35, fog: 0xcfe4f7, exposure: 1.16, skyTop: 0x245fc4, skyMid: 0x8ec8f2, skyBot: 0xe8f4ff, headlight: 0, tail: 0.35 },
    sunset: { sun: 0xff8a4c, sunIntensity: 2.2, hemi: 0.42, hemiSky: 0xffc0a0, hemiGround: 0x4a3040, fill: 0.25, fog: 0xd69a86, exposure: 1.05, skyTop: 0x403b82, skyMid: 0xf28c62, skyBot: 0xffd7a0, headlight: 15, tail: 0.8 },
    night: { sun: 0x8ea8ff, sunIntensity: 0.35, hemi: 0.16, hemiSky: 0x334b88, hemiGround: 0x101828, fill: 0.12, fog: 0x101a35, exposure: 0.82, skyTop: 0x020617, skyMid: 0x101c46, skyBot: 0x283b68, headlight: 45, tail: 2.0 },
  };
  const p = presets[preset] || presets.day;
  sun.color.set(p.sun); sun.intensity = p.sunIntensity;
  hemi.color.set(p.hemiSky); hemi.groundColor.set(p.hemiGround); hemi.intensity = p.hemi;
  fill.intensity = p.fill;
  scene.fog.color.set(p.fog);
  renderer.toneMappingExposure = p.exposure;
  skyMaterial.uniforms.top.value.set(p.skyTop);
  skyMaterial.uniforms.mid.value.set(p.skyMid);
  skyMaterial.uniforms.bot.value.set(p.skyBot);
  for (const car of cars) {
    if (car.headlight) car.headlight.intensity = p.headlight;
    if (car.tailLight) car.tailLight.intensity = p.tail;
  }
}

const timeOptions = $('timeOptions');
if (timeOptions) {
  for (const button of timeOptions.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      timeOptions.querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b === button));
      applyLightingPreset(button.dataset.time);
    });
  }
}

async function enterFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
  } catch (_) { /* Fullscreen can be unavailable in an embedded preview. */ }
  try {
    if (window.screen?.orientation?.lock) await window.screen.orientation.lock('landscape');
  } catch (_) { /* Orientation lock is browser/device dependent. */ }
}
$('fullscreenBtn').addEventListener('click', enterFullscreen);
$('hudFullscreen').addEventListener('click', enterFullscreen);

/* ---------------- input ---------------- */
const input = { left: false, right: false, gas: false, brake: false, drift: false, nitro: false };
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake',
  Space: 'drift', ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyN: 'nitro',
};
const CONTROL_BUTTONS = {
  left: 'btnLeft', right: 'btnRight', gas: 'btnGas', brake: 'btnBrake',
  drift: 'btnDrift', nitro: 'btnNitro',
};
function setControlVisual(key, on) {
  const el = $(CONTROL_BUTTONS[key]);
  if (!el) return;
  el.classList.toggle('on', on);
  el.setAttribute('aria-pressed', String(on));
}
function clearInputs() {
  for (const key of Object.keys(input)) {
    input[key] = false;
    setControlVisual(key, false);
  }
}
window.addEventListener('keydown', (e) => {
  const k = KEYMAP[e.code];
  if (k) { input[k] = true; setControlVisual(k, true); e.preventDefault(); }
  if (!e.repeat && e.code === 'KeyF') enterFullscreen();
  if (!e.repeat && e.code === 'KeyR' && state === 'race') resetPlayer();
});
window.addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (k) { input[k] = false; setControlVisual(k, false); }
});
window.addEventListener('blur', clearInputs);
function bindPad(id, key) {
  const el = $(id);
  const on = (e) => {
    input[key] = true;
    setControlVisual(key, true);
    try { el.setPointerCapture(e.pointerId); } catch (_) { /* older browsers */ }
    e.preventDefault();
  };
  const off = () => { input[key] = false; setControlVisual(key, false); };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointerleave', off);
  el.addEventListener('pointercancel', off);
  el.addEventListener('lostpointercapture', off);
}
bindPad('btnLeft', 'left'); bindPad('btnRight', 'right');
bindPad('btnGas', 'gas'); bindPad('btnBrake', 'brake');
bindPad('btnDrift', 'drift'); bindPad('btnNitro', 'nitro');

function playerControl() {
  return {
    // The chase camera looks along +Z. Positive heading turns toward +X,
    // which is screen-left in this view, so convert the screen controls.
    steer: (input.left ? 1 : 0) + (input.right ? -1 : 0),
    throttle: input.gas ? 1 : 0,
    brake: input.brake ? 1 : 0,
    handbrake: input.drift,
    nitro: input.nitro,
  };
}
function resetPlayer() {
  if (!player) return;
  const i = player.idx;
  player.pos.copy(track.samples[i]);
  player.heading = Math.atan2(track.tangents[i].x, track.tangents[i].z);
  player.vel.set(0, 0, 0);
  player.root.position.copy(player.pos);
  player.root.rotation.y = player.heading;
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
  update(rpm, throttle, nitro = false) {
    if (!this.ctx) return;
    const f = 42 + rpm * 175 + (nitro ? 45 : 0);
    this.osc.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.03);
    this.osc2.frequency.setTargetAtTime(f * 0.5 + 1.5, this.ctx.currentTime, 0.03);
    this.filter.frequency.setTargetAtTime(280 + rpm * 1400 + (nitro ? 500 : 0), this.ctx.currentTime, 0.05);
    this.gain.gain.setTargetAtTime(0.028 + throttle * 0.045 + rpm * 0.012 + (nitro ? 0.025 : 0), this.ctx.currentTime, 0.06);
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
  wrong: $('wrongWay'), nitro: $('nitroFill'), nitroState: $('nitroState'),
  leaderboard: $('leaderboardRows'),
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
  for (const c of cars) {
    mm.beginPath();
    mm.arc(mmX(c.pos.x), mmY(c.pos.z), c.isPlayer ? 7 : 5, 0, Math.PI * 2);
    mm.fillStyle = '#' + c.color.toString(16).padStart(6, '0');
    mm.fill();
    if (c.isPlayer) { mm.strokeStyle = '#fff'; mm.lineWidth = 2.5; mm.stroke(); }
  }
}

function rankOf(car) {
  return [...cars].sort((a, b) => b.progress - a.progress).indexOf(car) + 1;
}

/* ---------------- drift / nitro particles ---------------- */
const MAX_PARTICLES = 180;
const particlePositions = new Float32Array(MAX_PARTICLES * 3);
const particleLife = new Float32Array(MAX_PARTICLES);
for (let i = 0; i < MAX_PARTICLES; i++) particlePositions[i * 3 + 1] = -1000;
const particleGeometry = new THREE.BufferGeometry();
particleGeometry.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
const particles = new THREE.Points(particleGeometry, new THREE.PointsMaterial({
  color: 0x9fc8ff, size: 0.48, transparent: true, opacity: 0.38,
  depthWrite: false, blending: THREE.AdditiveBlending,
}));
particles.frustumCulled = false;
scene.add(particles);
let particleCursor = 0, particleAccumulator = 0;
function spawnParticle() {
  if (!player) return;
  const i = particleCursor++ % MAX_PARTICLES;
  const fwdX = Math.sin(player.heading), fwdZ = Math.cos(player.heading);
  particlePositions[i * 3] = player.pos.x - fwdX * 1.8 + (Math.random() - 0.5) * 1.2;
  particlePositions[i * 3 + 1] = 0.35 + Math.random() * 0.25;
  particlePositions[i * 3 + 2] = player.pos.z - fwdZ * 1.8 + (Math.random() - 0.5) * 1.2;
  particleLife[i] = 0.45 + Math.random() * 0.45;
}
function updateParticles(dt) {
  for (let i = 0; i < MAX_PARTICLES; i++) {
    if (particleLife[i] <= 0) continue;
    particleLife[i] -= dt;
    particlePositions[i * 3 + 1] += dt * 0.8;
    if (particleLife[i] <= 0) particlePositions[i * 3 + 1] = -1000;
  }
  particleGeometry.attributes.position.needsUpdate = true;
}

/* ---------------- race state machine ---------------- */
let state = 'menu'; // menu | countdown | race | finished
let paused = false;
let raceTime = 0;
let cdTimer = 0, cdStep = -1;
let finishDelay = -1;
let menuAngle = 0;
let wasNitro = false;
let leaderboardTimer = 0;

function resetRace() {
  raceTime = 0; finishDelay = -1; paused = false;
  for (const c of cars) { c.placeOnGrid(c.slot); c.resetProgress(); c.racing = false; }
  cdTimer = 0; cdStep = -1;
}

function startCountdown() {
  Sound.start();
  enterFullscreen();
  rebuildRacers();
  applyLightingPreset(lightingPreset);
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

$('startBtn').addEventListener('click', startCountdown);
$('againBtn').addEventListener('click', startCountdown);
$('lobbyBtn').addEventListener('click', () => {
  state = 'menu'; paused = false;
  $('finish').classList.add('hidden');
  $('hud').classList.add('hidden');
  $('controls').classList.add('hidden');
  $('menu').classList.remove('hidden');
  rebuildRacers();
});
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
  if (document.hidden) clearInputs();
  if (document.hidden && state === 'race' && !paused) $('pauseBtn').click();
});

/* ---------------- camera ---------------- */
const camPos = new THREE.Vector3(30, 12, 30);
const camLook = new THREE.Vector3();
let curFov = 62;

function updateCamera(dt) {
  if (state === 'menu') {
    menuAngle += dt * 0.22;
    const focus = player ? player.pos : track.startSample;
    const target = new THREE.Vector3(focus.x + Math.cos(menuAngle) * 8.5, 3.8, focus.z + Math.sin(menuAngle) * 8.5);
    camPos.lerp(target, 1 - Math.exp(-dt * 2.2));
    camLook.lerp(new THREE.Vector3(focus.x, 0.9, focus.z), 1 - Math.exp(-dt * 3));
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    if (Math.abs(curFov - 55) > 0.1) { curFov += (55 - curFov) * dt * 3; camera.fov = curFov; camera.updateProjectionMatrix(); }
    return;
  }
  const p = player;
  const fwd = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
  const speedRatio = clamp(p.vel.length() / p.maxSpeed, 0, 1);
  const dist = 9.2 + speedRatio * 2.6 + (p.nitroActive ? 1.4 : 0);
  const height = 3.3 + speedRatio * 0.5;
  const desired = p.pos.clone().addScaledVector(fwd, -dist).add(new THREE.Vector3(0, height, 0));
  camPos.lerp(desired, 1 - Math.exp(-dt * (state === 'countdown' ? 2.5 : 6)));
  camLook.lerp(p.pos.clone().addScaledVector(fwd, 9).add(new THREE.Vector3(0, 1.3, 0)), 1 - Math.exp(-dt * 8));
  camera.position.copy(camPos);
  if (p.nitroActive) {
    camera.position.x += (Math.random() - 0.5) * 0.07;
    camera.position.y += (Math.random() - 0.5) * 0.05;
  }
  camera.lookAt(camLook);
  const targetFov = 62 + speedRatio * 16 + (p.nitroActive ? 8 : 0);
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
      for (const c of cars) c.update(dt, { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false }, cars, raceTime);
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
      if (player.driftAmount > 0.25 && player.speedKmh > 25 || player.nitroActive) {
        particleAccumulator += dt * (player.nitroActive ? 38 : 18);
        while (particleAccumulator >= 1) { spawnParticle(); particleAccumulator -= 1; }
      }
    } else if (state === 'menu') {
      for (const c of cars) c.update(dt, { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false }, cars, raceTime);
    }
  }
  updateParticles(dt);

  const focus = state === 'menu' && player ? player.pos : (state === 'menu' ? track.startSample : player.pos);
  sun.position.copy(focus).addScaledVector(SUN_DIR, 160);
  sun.target.position.copy(focus);

  updateCamera(dt);

  if (state !== 'menu') {
    hud.speed.textContent = Math.round(player.speedKmh);
    hud.rpm.style.width = (player.gearRpm * 100).toFixed(1) + '%';
    hud.pos.innerHTML = ordinal(rankOf(player)).replace(/(\d+)(st|nd|rd|th)/, '$1<small>$2</small>');
    hud.lap.innerHTML = `${clamp(player.lapCount || 1, 1, player.totalLaps)}<small>/${player.totalLaps}</small>`;
    hud.time.textContent = fmtTime(raceTime);
    hud.wrong.classList.toggle('hidden', !(state === 'race' && player.wrongWay));
    hud.nitro.style.width = (player.nitroRatio * 100).toFixed(1) + '%';
    hud.nitroState.textContent = player.nitroActive ? 'BOOST' : (player.nitro > 95 ? 'READY' : `${Math.round(player.nitro)}%`);
    $('nitroPanel').classList.toggle('active', player.nitroActive);
    $('nitroVignette').classList.toggle('active', player.nitroActive);
    if (player.nitroActive && !wasNitro) Sound.beep(130, 0.22);
    wasNitro = player.nitroActive;
    drawMinimap();
    leaderboardTimer -= dt;
    if (leaderboardTimer <= 0) {
      leaderboardTimer = 0.25;
      const ordered = [...cars].sort((a, b) => b.progress - a.progress);
      hud.leaderboard.innerHTML = ordered.map((car, index) => `
        <div class="leader-row${car.isPlayer ? ' me' : ''}">
          <span class="leader-pos">${index + 1}</span>
          <span class="leader-dot" style="background:#${car.color.toString(16).padStart(6, '0')}"></span>
          <span>${car.name}</span>
        </div>`).join('');
    }
    Sound.update(player.gearRpm, input.gas ? 1 : 0, player.nitroActive);
  } else {
    $('nitroVignette').classList.remove('active');
  }

  composer.render();
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

applyLightingPreset(lightingPreset);
$('loading').classList.add('hidden');
console.info(`APEX RUSH 3D ready: ${library.length} cars, ${sceneryCount} CC0 scenery models`);
tick();
