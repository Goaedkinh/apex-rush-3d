import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* ------------------------------------------------------------------ *
 *  APEX RUSH 3D — vehicle library, arcade physics, AI and wheels
 * ------------------------------------------------------------------ */

const ENGINE = 19;
const BRAKE = 34;
const REVERSE = 9;
const MAX_SPEED = 82; // m/s, approximately 295 km/h
const GRID_ORDER = ['ai0', 'ai1', 'player', 'ai2', 'ai3'];

export const CAR_MODELS = [
  { id: 'apex', name: 'APEX GT', description: 'Blender-built GT', url: 'models/car.glb', kind: 'apex', scale: 1 },
  { id: 'race', name: 'CC0 RACER', description: 'Kenney open-source racer', url: 'models/kenney/race.glb', kind: 'kenney', scale: 1.35 },
  { id: 'future', name: 'CC0 FUTURE', description: 'Kenney future racer', url: 'models/kenney/race-future.glb', kind: 'kenney', scale: 1.35 },
  { id: 'sports', name: 'CC0 SPORTS', description: 'Kenney sports car', url: 'models/kenney/hatchback-sports.glb', kind: 'kenney', scale: 1.35 },
  { id: 'sedan', name: 'CC0 SEDAN', description: 'Kenney sport sedan', url: 'models/kenney/sedan-sports.glb', kind: 'kenney', scale: 1.35 },
];

function tuneBaseMaterials(base, kind) {
  base.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = false;
    o.frustumCulled = false;
    const m = o.material;
    if (!m) return;
    if (kind === 'apex' && m.name === 'Paint') {
      const p = new THREE.MeshPhysicalMaterial({
        color: m.color.clone(), metalness: 0.28, roughness: 0.24,
        clearcoat: 1.0, clearcoatRoughness: 0.045, envMapIntensity: 1.45,
      });
      p.name = 'Paint';
      o.material = p;
    } else if (kind === 'apex' && m.name === 'Taillight') {
      m.emissive = new THREE.Color(0xff1a2a);
      m.emissiveIntensity = 2.8;
      m.color.set(0x330008);
    } else if (kind === 'apex' && m.name === 'Headlight') {
      m.emissive = new THREE.Color(0xdff4ff);
      m.emissiveIntensity = 1.8;
    } else if (kind === 'apex' && m.name === 'Glass') {
      m.roughness = 0.05;
      m.metalness = 0.35;
      m.envMapIntensity = 1.7;
    } else if (kind === 'apex' && m.name === 'Nitro') {
      m.emissive = new THREE.Color(0x338cff);
      m.emissiveIntensity = 5.0;
      m.transparent = true;
      m.opacity = 0.88;
    } else if (kind === 'kenney' && m.name === 'colormap') {
      m.roughness = 0.42;
      m.metalness = 0.12;
      m.envMapIntensity = 1.1;
    }
  });
}

export async function loadCarLibrary() {
  const loader = new GLTFLoader();
  const loaded = await Promise.all(CAR_MODELS.map(async (def) => {
    try {
      const gltf = await loader.loadAsync(def.url);
      tuneBaseMaterials(gltf.scene, def.kind);
      return { ...def, base: gltf.scene };
    } catch (error) {
      console.warn(`Could not load car model ${def.url}`, error);
      return null;
    }
  }));
  const library = loaded.filter(Boolean);
  if (!library.length) throw new Error('No vehicle models could be loaded');
  return library;
}

// Kept for small tools that only need the original Blender car.
export async function loadCarBase() {
  const library = await loadCarLibrary();
  return library.find((m) => m.id === 'apex')?.base || library[0].base;
}

function cloneModel(modelDef, color) {
  const model = modelDef.base.clone(true);
  const paintMeshes = [];

  if (modelDef.kind === 'apex') {
    // Blender front is +X; the vehicle root forward is +Z.
    model.rotation.y = -Math.PI / 2;
  } else {
    model.scale.setScalar(modelDef.scale || 1);
  }

  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = false;
    o.frustumCulled = false;
    const isPaint = modelDef.kind === 'apex'
      ? o.material?.name === 'Paint'
      : o.name === 'body';
    if (isPaint) {
      o.material = o.material.clone();
      o.material.color.set(color);
      if (modelDef.kind === 'kenney') {
        o.material.metalness = 0.24;
        o.material.roughness = 0.32;
        o.material.envMapIntensity = 1.25;
      }
      paintMeshes.push(o);
    }
  });

  const wheels = [];
  const nitroFlames = [];

  if (modelDef.kind === 'apex') {
    model.traverse((o) => {
      const match = /^WheelSteer(FL|FR|RL|RR)$/.exec(o.name);
      if (match) {
        const label = match[1];
        const spin = o.getObjectByName(`WheelSpin${label}`);
        if (spin) wheels.push({ steer: o, spin, front: label[0] === 'F', axis: 'z' });
      }
      if (/^NitroFlame/.test(o.name)) {
        o.visible = false;
        o.userData.baseScale = o.scale.clone();
        nitroFlames.push(o);
      }
    });
  } else {
    normalizeKenneyWheels(model, wheels);
  }

  return { model, wheels, paintMeshes, nitroFlames };
}

/*
 * Kenney's wheel nodes have their origin at the inner edge of the tyre.
 * Build a center pivot while preserving the original transform. The outer
 * group steers around Y; the inner group spins around the tyre's local axle.
 */
function normalizeKenneyWheels(model, wheels) {
  const meshes = [];
  model.traverse((o) => {
    if (o.isMesh && /wheel-(front|back)-(left|right)/i.test(o.name)) meshes.push(o);
  });

  for (const mesh of meshes) {
    const parent = mesh.parent;
    if (!parent || !mesh.geometry) continue;
    mesh.geometry.computeBoundingBox();
    const center = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
    const oldPosition = mesh.position.clone();
    const oldQuaternion = mesh.quaternion.clone();
    const oldScale = mesh.scale.clone();
    const centerOffset = center.clone().applyQuaternion(oldQuaternion).multiply(oldScale);

    const steer = new THREE.Group();
    steer.name = `KenneySteer_${mesh.name}`;
    steer.position.copy(oldPosition).add(centerOffset);

    const orient = new THREE.Group();
    orient.quaternion.copy(oldQuaternion);
    orient.scale.copy(oldScale);
    steer.add(orient);

    const spin = new THREE.Group();
    spin.name = `KenneySpin_${mesh.name}`;
    orient.add(spin);

    parent.remove(mesh);
    parent.add(steer);
    spin.add(mesh);
    mesh.position.copy(center).multiplyScalar(-1);
    mesh.quaternion.identity();
    mesh.scale.set(1, 1, 1);

    wheels.push({ steer, spin, front: /front/i.test(mesh.name), axis: 'x' });
  }
}

function makeKenneyNitroFlames(lean) {
  const flames = [];
  const material = new THREE.MeshBasicMaterial({
    color: 0x66aaff, transparent: true, opacity: 0.88,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  for (const x of [-0.28, 0.28]) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.72, 16), material.clone());
    flame.position.set(x, 0.38, -1.75);
    flame.rotation.x = -Math.PI / 2;
    flame.visible = false;
    flame.userData.baseScale = flame.scale.clone();
    lean.add(flame);
    flames.push(flame);
  }
  return flames;
}

export class Vehicle {
  constructor({ track, modelDef, color, name, isPlayer, skill = 1, lane = 0, seed = 0 }) {
    this.track = track;
    this.modelDef = modelDef;
    this.isPlayer = isPlayer;
    this.skill = skill;
    this.lane = lane;
    this.seed = seed;
    this.name = name;
    this.color = new THREE.Color(color).getHex();
    this.maxSpeed = MAX_SPEED * (0.92 + 0.08 * skill);
    this.totalLaps = 3;

    this.root = new THREE.Group();
    this.lean = new THREE.Group();
    this.root.add(this.lean);

    const cloned = cloneModel(modelDef, color);
    this.model = cloned.model;
    this.wheels = cloned.wheels;
    this.paintMeshes = cloned.paintMeshes;
    this.nitroFlames = cloned.nitroFlames;
    if (modelDef.kind === 'kenney') this.nitroFlames.push(...makeKenneyNitroFlames(this.lean));
    this.lean.add(this.model);

    this.nitroLight = null;
    if (isPlayer) {
      this.nitroLight = new THREE.PointLight(0x338cff, 0, 9, 2);
      this.nitroLight.position.set(0, 0.5, -1.8);
      this.lean.add(this.nitroLight);
    }

    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.vel = new THREE.Vector3();
    this.steerVis = 0;
    this.rollVis = 0;
    this.pitchVis = 0;
    this.nitro = 100;
    this.nitroActive = false;
    this.driftAmount = 0;

    this.idx = 0;
    this.prevIdx = 0;
    this.lat = 0;
    this.lapCount = 0;
    this.progress = 0;
    this.lapStartT = 0;
    this.lapTimes = [];
    this.finished = false;
    this.finishTime = 0;
    this.onGrass = false;
    this.wrongWay = false;
    this.racing = false;

    this._v = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._fwd2 = new THREE.Vector3();
    this._lat = new THREE.Vector3();
  }

  setColor(color) {
    this.color = new THREE.Color(color).getHex();
    for (const mesh of this.paintMeshes) mesh.material.color.set(color);
  }

  placeOnGrid(slot) {
    const tr = this.track;
    const row = Math.floor(slot / 2);
    const col = slot % 2;
    const arc = tr.totalLength - 26 - row * 9;
    const i = tr.idxAtArc(arc);
    const lane = (col === 0 ? -1 : 1) * 2.7;
    this.pos.copy(tr.samples[i]).addScaledVector(tr.sides[i], lane);
    this.heading = Math.atan2(tr.tangents[i].x, tr.tangents[i].z);
    this.vel.set(0, 0, 0);
    this.idx = i;
    this.prevIdx = i;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.heading;
  }

  resetProgress() {
    this.lapCount = 0;
    this.progress = 0;
    this.lapStartT = 0;
    this.lapTimes = [];
    this.finished = false;
    this.finishTime = 0;
    this.prevIdx = this.idx;
    this.nitro = 100;
    this.nitroActive = false;
  }

  aiControl(dt, raceTime, player) {
    const tr = this.track;
    const speed = this.vel.length();
    const N = tr.N;
    const look = Math.round((7 + speed * 0.45) / tr.segLen);
    const ti = (this.idx + look) % N;
    const lane = this.lane + Math.sin(raceTime * 0.35 + this.seed * 7.3) * 0.7;
    const target = this._v.copy(tr.samples[ti]).addScaledVector(tr.sides[ti], lane);
    const desired = Math.atan2(target.x - this.pos.x, target.z - this.pos.z);
    let diff = desired - this.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    let steer = THREE.MathUtils.clamp(diff * 2.4, -1, 1);

    let maxK = 0;
    for (let k = 0; k < 34; k += 3) maxK = Math.max(maxK, tr.curvature[(this.idx + k) % N]);
    let vTarget = maxK > 1e-4 ? Math.sqrt(13 / maxK) : this.maxSpeed;
    vTarget = THREE.MathUtils.clamp(vTarget, 20, this.maxSpeed * this.skill);

    if (player && !this.finished) {
      const gap = player.progress - this.progress;
      vTarget *= 1 + THREE.MathUtils.clamp(gap * 0.00035, -0.07, 0.11);
    }

    for (const other of this._allCars || []) {
      if (other === this) continue;
      const dx = other.pos.x - this.pos.x, dz = other.pos.z - this.pos.z;
      const fwdD = dx * Math.sin(this.heading) + dz * Math.cos(this.heading);
      const latD = dx * Math.cos(this.heading) - dz * Math.sin(this.heading);
      if (fwdD > 0 && fwdD < 8 && Math.abs(latD) < 2.6) {
        steer += (latD >= 0 ? 1 : -1) * 0.45 * (1 - fwdD / 8);
        if (fwdD < 5) vTarget = Math.min(vTarget, other.vel.length() * 0.96);
      }
    }
    steer = THREE.MathUtils.clamp(steer, -1, 1);
    const throttle = speed < vTarget ? 1 : 0;
    const brake = speed > vTarget + 2.5 ? 0.85 : 0;
    const nitro = maxK < 0.002 && speed > this.maxSpeed * 0.55 && this.nitro > 25 && Math.sin(raceTime * 0.7 + this.seed) > 0.25;
    return { steer, throttle, brake, handbrake: false, nitro };
  }

  update(dt, ctl, cars, raceTime) {
    const tr = this.track;
    ctl = { steer: 0, throttle: 0, brake: 0, handbrake: false, nitro: false, ...ctl };

    let near = tr.nearest(this.pos, this.idx);
    this.idx = near.idx;
    this.lat = near.lat;
    this.onGrass = Math.abs(this.lat) > tr.halfWidth + 0.45;

    const fwd = this._fwd.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    const speedF = this.vel.dot(fwd);
    const wantsNitro = !!ctl.nitro && this.nitro > 0 && speedF > 4 && ctl.throttle > 0 && !this.onGrass && !this.finished;
    this.nitroActive = wantsNitro;
    if (wantsNitro) this.nitro = Math.max(0, this.nitro - 30 * dt);
    else this.nitro = Math.min(100, this.nitro + 4.5 * dt);

    const speedCap = this.maxSpeed * (wantsNitro ? 1.22 : 1);
    let accel = 0;
    if (ctl.throttle > 0) accel += ENGINE * ctl.throttle * Math.max(0.1, 1 - speedF / speedCap);
    if (wantsNitro) accel += 25 * Math.max(0.15, 1 - speedF / speedCap);
    if (ctl.brake > 0) accel -= (speedF > 0.6 ? BRAKE : REVERSE) * ctl.brake;
    if (this.onGrass) accel *= 0.45;
    if (this.finished) accel = Math.min(accel, 0);
    this.vel.addScaledVector(fwd, accel * dt);

    const sp = this.vel.length();
    const drag = (this.onGrass ? 2.4 : 0.32) + (this.onGrass ? 0.035 : 0.0072) * sp;
    this.vel.multiplyScalar(Math.max(0, 1 - drag * dt));

    const dir = speedF >= -0.5 ? 1 : -1;
    const sf = Math.min(1, Math.abs(speedF) / 13) * (1 - 0.4 * Math.min(1, Math.abs(speedF) / this.maxSpeed));
    const targetSteer = ctl.steer * 0.48;
    this.steerVis += (targetSteer - this.steerVis) * Math.min(1, dt * 10);
    this.heading += this.steerVis * 4.4 * sf * dir * dt;

    const fwd2 = this._fwd2.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    const forwardSpeed = this.vel.dot(fwd2);
    const latV = this._lat.copy(this.vel).sub(fwd2.clone().multiplyScalar(forwardSpeed));
    const grip = ctl.handbrake ? 1.3 : (this.onGrass ? 3.2 : 7.5);
    this.vel.addScaledVector(latV, -Math.min(1, grip * dt));
    this.driftAmount = THREE.MathUtils.clamp(latV.length() / 12 + (ctl.handbrake ? 0.35 : 0), 0, 1);
    if (ctl.handbrake) this.vel.multiplyScalar(Math.max(0, 1 - 1.3 * dt));

    this.pos.addScaledVector(this.vel, dt);

    near = tr.nearest(this.pos, this.idx);
    this.idx = near.idx;
    this.lat = near.lat;
    if (Math.abs(this.lat) > tr.maxLat) {
      const sign = Math.sign(this.lat);
      const over = Math.abs(this.lat) - tr.maxLat;
      this.pos.addScaledVector(near.side, -sign * over);
      const latDir = this._v.copy(near.side).multiplyScalar(sign);
      const vOut = this.vel.dot(latDir);
      if (vOut > 0) this.vel.addScaledVector(latDir, -vOut * 1.55);
      this.vel.multiplyScalar(0.9);
    }

    for (const other of cars) {
      if (other === this) continue;
      const dx = this.pos.x - other.pos.x;
      const dz = this.pos.z - other.pos.z;
      const d2 = dx * dx + dz * dz;
      const minD = 3.1;
      if (d2 < minD * minD && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const nx = dx / d, nz = dz / d;
        const push = (minD - d) * 0.5;
        this.pos.x += nx * push;
        this.pos.z += nz * push;
        other.pos.x -= nx * push;
        other.pos.z -= nz * push;
        const rel = (this.vel.x - other.vel.x) * nx + (this.vel.z - other.vel.z) * nz;
        if (rel < 0) {
          const imp = rel * 0.7;
          this.vel.x -= nx * imp; this.vel.z -= nz * imp;
          other.vel.x += nx * imp; other.vel.z += nz * imp;
          this.vel.multiplyScalar(0.985);
          other.vel.multiplyScalar(0.985);
        }
      }
    }

    const N = tr.N;
    let d = this.idx - this.prevIdx;
    if (d > N / 2) d -= N;
    if (d < -N / 2) d += N;
    if (this.racing && !this.finished && this.prevIdx > N * 0.75 && this.idx < N * 0.25 && d > 0) {
      this.lapCount++;
      if (this.lapCount >= 2) this.lapTimes.push(raceTime - this.lapStartT);
      this.lapStartT = raceTime;
      if (this.lapCount > this.totalLaps) {
        this.finished = true;
        this.finishTime = raceTime;
      }
    }
    this.prevIdx = this.idx;
    this.progress = this.lapCount * tr.totalLength + tr.cumulative[this.idx];

    const t = tr.tangents[this.idx];
    this.wrongWay = this.vel.x * t.x + this.vel.z * t.z < -6;

    const targetRoll = -ctl.steer * sf * Math.min(1, Math.abs(speedF) / 30) * 0.09;
    const targetPitch = THREE.MathUtils.clamp((ctl.brake > 0 ? 0.03 : 0) - (ctl.throttle > 0 ? 0.025 : 0), -0.05, 0.05);
    this.rollVis += (targetRoll - this.rollVis) * Math.min(1, dt * 6);
    this.pitchVis += (targetPitch - this.pitchVis) * Math.min(1, dt * 6);

    const spin = (speedF / 0.42) * dt;
    for (const w of this.wheels) {
      if (w.steer) w.steer.rotation.y = w.front ? this.steerVis : 0;
      if (w.spin) w.spin.rotation[w.axis] -= spin;
    }

    for (const flame of this.nitroFlames) {
      flame.visible = wantsNitro;
      if (wantsNitro) {
        const base = flame.userData.baseScale || new THREE.Vector3(1, 1, 1);
        flame.scale.copy(base).multiplyScalar(0.8 + Math.random() * 0.55);
      }
    }
    if (this.nitroLight) this.nitroLight.intensity = wantsNitro ? 2.2 : 0;

    this.root.position.copy(this.pos);
    this.root.rotation.y = this.heading;
    this.lean.rotation.z = this.rollVis;
    this.lean.rotation.x = this.pitchVis;
    this.lean.position.y = Math.sin(raceTime * 19 + this.seed) * 0.012 * Math.min(1, sp / 25);
  }

  get speedKmh() { return this.vel.length() * 3.6; }
  get nitroRatio() { return this.nitro / 100; }

  get gearRpm() {
    const sp = this.vel.length();
    const step = this.maxSpeed / 6;
    const gear = Math.min(5, Math.floor(sp / step));
    const inGear = (sp - gear * step) / step;
    return THREE.MathUtils.clamp(0.14 + inGear * 0.86, 0.1, 1);
  }
}

export function buildRacers(track, library, playerModel = 'apex', playerColor = 0xe8102a, totalLaps = 3, difficulty = 1) {
  const byId = new Map(library.map((m) => [m.id, m]));
  const defs = [
    { key: 'ai0', name: 'BLAZE', color: 0xff7a1a, model: 'race', skill: 1.0, lane: -3.0, seed: 1 },
    { key: 'ai1', name: 'VIPER', color: 0x1a6bff, model: 'future', skill: 0.99, lane: 0.4, seed: 2 },
    { key: 'player', name: 'YOU', color: playerColor, model: playerModel, isPlayer: true, skill: 1.0, lane: 0, seed: 0 },
    { key: 'ai2', name: 'NOVA', color: 0x9b30ff, model: 'sports', skill: 0.985, lane: -1.2, seed: 3 },
    { key: 'ai3', name: 'GHOST', color: 0x00e5a0, model: 'sedan', skill: 0.98, lane: 2.2, seed: 4 },
  ];
  const cars = [];
  let player = null;
  for (const d of defs) {
    const modelDef = byId.get(d.model) || byId.get(playerModel) || library[0];
    const v = new Vehicle({ track, modelDef, ...d, isPlayer: !!d.isPlayer });
    if (!v.isPlayer) {
      v.skill *= difficulty;
      v.maxSpeed = MAX_SPEED * (0.92 + 0.08 * v.skill);
    }
    v.totalLaps = totalLaps;
    v.slot = GRID_ORDER.indexOf(d.key);
    cars.push(v);
    if (v.isPlayer) player = v;
  }
  return { cars, player };
}
