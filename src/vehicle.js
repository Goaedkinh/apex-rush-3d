import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* ------------------------------------------------------------------ *
 *  APEX RUSH 3D — vehicles: loading, physics, AI
 * ------------------------------------------------------------------ */

const ENGINE = 17;
const BRAKE = 32;
const REVERSE = 8;
const MAX_SPEED = 78;          // m/s ≈ 280 km/h
const GRID_ORDER = ['ai0', 'ai1', 'player', 'ai2', 'ai3'];

export async function loadCarBase() {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('models/car.glb');
  const base = gltf.scene;
  base.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = false;
      o.frustumCulled = false;
    }
  });
  return base;
}

function cloneForColor(base, colorHex) {
  const c = base.clone(true);
  c.traverse((o) => {
    if (o.isMesh && o.material && o.material.name === 'Paint') {
      o.material = o.material.clone();
      o.material.color.set(colorHex);
    }
  });
  return c;
}

export class Vehicle {
  constructor({ track, base, color, name, isPlayer, skill = 1, lane = 0, seed = 0 }) {
    this.track = track;
    this.isPlayer = isPlayer;
    this.skill = skill;
    this.lane = lane;
    this.seed = seed;
    this.name = name;
    this.maxSpeed = MAX_SPEED * (0.92 + 0.08 * skill);

    this.root = new THREE.Group();
    this.lean = new THREE.Group();
    this.model = cloneForColor(base, color);
    this.model.rotation.y = -Math.PI / 2;   // model nose (+X) → root forward (+Z)
    this.lean.add(this.model);
    this.root.add(this.lean);

    this.wheels = [];
    this.model.traverse((o) => {
      if (o.isMesh && /^(Tire|Rim|Hub)/.test(o.name)) this.wheels.push(o);
    });

    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.vel = new THREE.Vector3();
    this.steerVis = 0;
    this.rollVis = 0;
    this.pitchVis = 0;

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
  }

  /* ---- AI brain: returns control inputs ---- */
  aiControl(dt, raceTime, player) {
    const tr = this.track;
    const speed = this.vel.length();
    const N = tr.N;

    // steering — aim at a look-ahead point on the racing line
    const look = Math.round((7 + speed * 0.45) / tr.segLen);
    const ti = (this.idx + look) % N;
    const lane = this.lane + Math.sin(raceTime * 0.35 + this.seed * 7.3) * 0.7;
    const target = this._v.copy(tr.samples[ti]).addScaledVector(tr.sides[ti], lane);
    const desired = Math.atan2(target.x - this.pos.x, target.z - this.pos.z);
    let diff = desired - this.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    let steer = THREE.MathUtils.clamp(diff * 2.4, -1, 1);

    // corner speed from upcoming curvature
    let maxK = 0;
    for (let k = 0; k < 34; k += 3) {
      maxK = Math.max(maxK, tr.curvature[(this.idx + k) % N]);
    }
    let vTarget = maxK > 1e-4 ? Math.sqrt(13 / maxK) : this.maxSpeed;
    vTarget = THREE.MathUtils.clamp(vTarget, 20, this.maxSpeed * this.skill);

    // gentle rubber-band so the race stays close
    if (player && !this.finished) {
      const gap = player.progress - this.progress;
      vTarget *= 1 + THREE.MathUtils.clamp(gap * 0.00035, -0.07, 0.11);
    }

    // avoid the car directly ahead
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
    return { steer, throttle, brake, handbrake: false };
  }

  /* ---- shared physics step ---- */
  update(dt, ctl, cars, raceTime) {
    const tr = this.track;

    let near = tr.nearest(this.pos, this.idx);
    this.idx = near.idx;
    this.lat = near.lat;
    this.onGrass = Math.abs(this.lat) > tr.halfWidth + 0.45;

    const fwd = this._fwd.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    const speedF = this.vel.dot(fwd);
    let accel = 0;

    if (ctl.throttle > 0) {
      accel += ENGINE * ctl.throttle * Math.max(0.12, 1 - speedF / this.maxSpeed);
    }
    if (ctl.brake > 0) {
      accel -= (speedF > 0.6 ? BRAKE : REVERSE) * ctl.brake;
    }
    if (this.onGrass) accel *= 0.45;
    if (this.finished) accel = Math.min(accel, 0);

    this.vel.addScaledVector(fwd, accel * dt);

    // drag
    const sp = this.vel.length();
    const drag = (this.onGrass ? 2.4 : 0.32) + (this.onGrass ? 0.035 : 0.0072) * sp;
    this.vel.multiplyScalar(Math.max(0, 1 - drag * dt));

    // steering (speed sensitive)
    const dir = speedF >= -0.5 ? 1 : -1;
    const sf = Math.min(1, Math.abs(speedF) / 13) * (1 - 0.4 * Math.min(1, Math.abs(speedF) / this.maxSpeed));
    this.heading += ctl.steer * 2.15 * sf * dir * dt;

    // lateral grip / drift
    const fwd2 = this._fwd2.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    const latV = this._lat.copy(this.vel).sub(fwd2.clone().multiplyScalar(this.vel.dot(fwd2)));
    const grip = ctl.handbrake ? 1.3 : (this.onGrass ? 3.2 : 7.5);
    this.vel.addScaledVector(latV, -Math.min(1, grip * dt));
    if (ctl.handbrake) this.vel.multiplyScalar(Math.max(0, 1 - 1.3 * dt));

    this.pos.addScaledVector(this.vel, dt);

    // barrier clamp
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

    // car–car collisions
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
        // exchange a bit of momentum along the collision normal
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

    // lap / progress bookkeeping
    const N = tr.N;
    let d = this.idx - this.prevIdx;
    if (d > N / 2) d -= N;
    if (d < -N / 2) d += N;
    if (this.racing && !this.finished &&
        this.prevIdx > N * 0.75 && this.idx < N * 0.25 && d > 0) {
      this.lapCount++;
      if (this.lapCount >= 2) {
        this.lapTimes.push(raceTime - this.lapStartT);
      }
      this.lapStartT = raceTime;
      if (this.lapCount > 3) {
        this.finished = true;
        this.finishTime = raceTime;
      }
    }
    this.prevIdx = this.idx;
    this.progress = this.lapCount * tr.totalLength + tr.cumulative[this.idx];

    // wrong-way detection
    const t = tr.tangents[this.idx];
    this.wrongWay = this.vel.x * t.x + this.vel.z * t.z < -6;

    // visual lean / pitch
    const targetRoll = -ctl.steer * sf * Math.min(1, Math.abs(speedF) / 30) * 0.09;
    const targetPitch = THREE.MathUtils.clamp((ctl.brake > 0 ? 0.03 : 0) - (ctl.throttle > 0 ? 0.025 : 0), -0.05, 0.05);
    this.rollVis += (targetRoll - this.rollVis) * Math.min(1, dt * 6);
    this.pitchVis += (targetPitch - this.pitchVis) * Math.min(1, dt * 6);

    // wheel spin
    const spin = (speedF / 0.42) * dt;
    for (const w of this.wheels) w.rotation.z -= spin;

    // sync transforms
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.heading;
    this.lean.rotation.z = this.rollVis;
    this.lean.rotation.x = this.pitchVis;
  }

  get speedKmh() { return this.vel.length() * 3.6; }

  get gearRpm() {
    const sp = this.vel.length();
    const step = this.maxSpeed / 6;
    const gear = Math.min(5, Math.floor(sp / step));
    const inGear = (sp - gear * step) / step;
    return THREE.MathUtils.clamp(0.14 + inGear * 0.86, 0.1, 1);
  }
}

export function buildRacers(track, base) {
  const defs = [
    { key: 'ai0', name: 'BLAZE', color: 0xff7a1a, skill: 1.0, lane: -3.0, seed: 1 },
    { key: 'ai1', name: 'VIPER', color: 0x1a6bff, skill: 0.99, lane: 0.4, seed: 2 },
    { key: 'player', name: 'YOU', color: 0xe8102a, isPlayer: true, skill: 1.0, lane: 0, seed: 0 },
    { key: 'ai2', name: 'NOVA', color: 0x9b30ff, skill: 0.985, lane: -1.2, seed: 3 },
    { key: 'ai3', name: 'GHOST', color: 0x00e5a0, skill: 0.98, lane: 2.2, seed: 4 },
  ];
  const cars = [];
  let player = null;
  for (const d of defs) {
    const v = new Vehicle({ track, base, ...d, isPlayer: !!d.isPlayer });
    v.slot = GRID_ORDER.indexOf(d.key);
    cars.push(v);
    if (v.isPlayer) player = v;
  }
  return { cars, player };
}
