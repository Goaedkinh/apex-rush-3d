import * as THREE from 'three';

/* ------------------------------------------------------------------ *
 *  APEX RUSH 3D — track, environment and scenery builder
 * ------------------------------------------------------------------ */

const CTRL = [
  [0, -70], [120, -70], [185, -25], [175, 55], [115, 110],
  [35, 105], [-15, 65], [-85, 75], [-165, 45], [-180, -35],
  [-125, -100], [-45, -112], [-12, -95],
];

function makeCanvasTexture(w, h, draw, { repeat = true, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function noise(ctx, w, h, n, alpha, dark = 0.5) {
  for (let i = 0; i < n; i++) {
    const g = Math.random() * 255 * dark + (1 - dark) * 60;
    ctx.fillStyle = `rgba(${g | 0},${g | 0},${g | 0},${alpha})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

export function createTrack(scene) {
  const pts = CTRL.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
  const N = 900;
  const raw = curve.getSpacedPoints(N);
  const samples = raw.slice(0, N);

  const tangents = [];
  const sides = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < N; i++) {
    const pNext = samples[(i + 1) % N];
    const pPrev = samples[(i - 1 + N) % N];
    const t = pNext.clone().sub(pPrev).normalize();
    tangents.push(t);
    sides.push(new THREE.Vector3().crossVectors(t, up).normalize());
  }

  const cumulative = new Float32Array(N + 1);
  for (let i = 0; i < N; i++) {
    cumulative[i + 1] = cumulative[i] + samples[i].distanceTo(samples[(i + 1) % N]);
  }
  const totalLength = cumulative[N];
  const segLen = totalLength / N;

  const curvature = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = tangents[i], b = tangents[(i + 1) % N];
    curvature[i] = Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)) / segLen;
  }

  const halfWidth = 6.5;
  const maxLat = 12.6;
  const wallOff = 13.8;

  /* ---------------- road surface ---------------- */
  const roadTex = makeCanvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#3b3c42';
    ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, 6000, 0.16, 0.75);
    // worn racing line bands
    ctx.fillStyle = 'rgba(20,20,24,0.20)';
    ctx.fillRect(130, 0, 70, h);
    ctx.fillRect(310, 0, 70, h);
    // expansion joints
    ctx.fillStyle = 'rgba(15,15,18,0.55)';
    ctx.fillRect(0, 126, w, 3);
    ctx.fillRect(0, 382, w, 3);
    // white edge lines
    ctx.fillStyle = '#e9ecef';
    ctx.fillRect(9, 0, 13, h);
    ctx.fillRect(w - 22, 0, 13, h);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(9, 0, 2, h);
    ctx.fillRect(w - 12, 0, 2, h);
  });
  roadTex.repeat.set(1, 1);

  const roadGeo = new THREE.BufferGeometry();
  {
    const pos = new Float32Array(N * 2 * 3);
    const uv = new Float32Array(N * 2 * 2);
    for (let i = 0; i < N; i++) {
      const p = samples[i], s = sides[i];
      pos.set([p.x + s.x * halfWidth, 0.05, p.z + s.z * halfWidth], i * 6);
      pos.set([p.x - s.x * halfWidth, 0.05, p.z - s.z * halfWidth], i * 6 + 3);
      const v = cumulative[i] / 8;
      uv.set([0, v], i * 4);
      uv.set([1, v], i * 4 + 2);
    }
    const idx = [];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const a = i * 2, b = i * 2 + 1, c = j * 2, d = j * 2 + 1;
      idx.push(a, c, b, b, c, d);
    }
    roadGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    roadGeo.setIndex(idx);
    roadGeo.computeVertexNormals();
  }
  const road = new THREE.Mesh(roadGeo, new THREE.MeshPhysicalMaterial({
    map: roadTex, roughness: 0.86, metalness: 0.0, side: THREE.DoubleSide,
    clearcoat: 0.18, clearcoatRoughness: 0.62, envMapIntensity: 0.35,
  }));
  road.receiveShadow = true;
  scene.add(road);

  /* ---------------- kerbs on corners ---------------- */
  const marked = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (curvature[i] > 0.0055) marked[i] = 1;
  const marked2 = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!marked[i]) continue;
    for (let k = -7; k <= 7; k++) marked2[(i + k + N) % N] = 1;
  }

  const kerbTex = makeCanvasTexture(128, 16, (ctx, w, h) => {
    ctx.fillStyle = '#d81f2a';
    ctx.fillRect(0, 0, w / 2, h);
    ctx.fillStyle = '#f4f4f6';
    ctx.fillRect(w / 2, 0, w / 2, h);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(0, 0, w, 2);
    ctx.fillRect(0, h - 2, w, 2);
  });

  {
    const P = [], U = [], I = [];
    let vi = 0;
    const addQuad = (a, b, c, d, u0, u1) => {
      P.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
      U.push(u0, 0, u0, 1, u1, 1, u1, 0);
      I.push(vi, vi + 2, vi + 1, vi, vi + 3, vi + 2);
      vi += 4;
    };
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      if (!(marked2[i] && marked2[j])) continue;
      const u0 = cumulative[i] / 1.1, u1 = cumulative[j] / 1.1;
      for (const sign of [1, -1]) {
        const p0 = samples[i], s0 = sides[i], p1 = samples[j], s1 = sides[j];
        const in0 = new THREE.Vector3(p0.x + s0.x * halfWidth * sign, 0.085, p0.z + s0.z * halfWidth * sign);
        const out0 = new THREE.Vector3(p0.x + s0.x * (halfWidth + 0.7) * sign, 0.085, p0.z + s0.z * (halfWidth + 0.7) * sign);
        const in1 = new THREE.Vector3(p1.x + s1.x * halfWidth * sign, 0.085, p1.z + s1.z * halfWidth * sign);
        const out1 = new THREE.Vector3(p1.x + s1.x * (halfWidth + 0.7) * sign, 0.085, p1.z + s1.z * (halfWidth + 0.7) * sign);
        if (sign === 1) addQuad(in0, out0, out1, in1, u0, u1);
        else addQuad(out0, in0, in1, out1, u0, u1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      map: kerbTex, roughness: 0.7, side: THREE.DoubleSide,
    })));
  }

  /* ---------------- barriers ---------------- */
  const barrierTex = makeCanvasTexture(512, 64, (ctx, w, h) => {
    ctx.fillStyle = '#dfe3e8';
    ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, 900, 0.12, 0.6);
    ctx.fillStyle = '#0c1626';
    ctx.fillRect(0, 0, w, 7);
    ctx.fillStyle = '#08243d';
    ctx.fillRect(0, h - 8, w, 8);
    ctx.fillStyle = '#00e5ff';
    ctx.fillRect(0, h - 16, w, 4);
    const words = [['APEX', '#0a2a4a'], ['NITRO', '#c0182f'], ['TURBO', '#0a2a4a'], ['RUSH', '#e8720c']];
    ctx.font = 'italic 900 30px sans-serif';
    ctx.textBaseline = 'middle';
    words.forEach(([word, color], i) => {
      ctx.fillStyle = color;
      ctx.fillText(word, 18 + i * 128, 30);
    });
  });

  {
    const P = [], U = [], I = [];
    let vi = 0;
    const addWall = (sign) => {
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const p0 = samples[i], s0 = sides[i], p1 = samples[j], s1 = sides[j];
        const x0 = p0.x + s0.x * wallOff * sign, z0 = p0.z + s0.z * wallOff * sign;
        const x1 = p1.x + s1.x * wallOff * sign, z1 = p1.z + s1.z * wallOff * sign;
        const u0 = cumulative[i] / 26, u1 = cumulative[j] / 26;
        P.push(x0, 0.06, z0, x0, 1.35, z0, x1, 1.35, z1, x1, 0.06, z1);
        U.push(u0, 0, u0, 1, u1, 1, u1, 0);
        I.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
        vi += 4;
      }
    };
    addWall(1); addWall(-1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      map: barrierTex, roughness: 0.85, side: THREE.DoubleSide,
    })));
  }

  /* ---------------- grass ---------------- */
  const grassTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#41743a';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const g = Math.random();
      ctx.fillStyle = g > 0.5
        ? `rgba(${40 + Math.random() * 40 | 0},${110 + Math.random() * 60 | 0},${45 + Math.random() * 35 | 0},0.5)`
        : `rgba(${30 + Math.random() * 30 | 0},${80 + Math.random() * 40 | 0},${35 + Math.random() * 25 | 0},0.5)`;
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2 + Math.random() * 3);
    }
  });
  grassTex.repeat.set(90, 90);
  const grass = new THREE.Mesh(
    new THREE.PlaneGeometry(1400, 1400),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 })
  );
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = 0;
  grass.receiveShadow = true;
  scene.add(grass);

  /* ---------------- start / finish line ---------------- */
  const checkerTex = makeCanvasTexture(256, 64, (ctx, w, h) => {
    const cols = 16, rows = 4;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 ? '#101114' : '#f2f3f5';
        ctx.fillRect((c * w) / cols, (r * h) / rows, w / cols, h / rows);
      }
    }
  }, { repeat: false });
  {
    const g = new THREE.PlaneGeometry(halfWidth * 2, 3.2);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      map: checkerTex, roughness: 0.8, side: THREE.DoubleSide,
    }));
    m.rotation.x = -Math.PI / 2;
    const p = samples[0], t = tangents[0];
    m.position.set(p.x, 0.075, p.z);
    m.rotation.z = -Math.atan2(t.x, t.z);
    scene.add(m);
  }

  /* ---------------- start gantry ---------------- */
  const gantryTex = makeCanvasTexture(1024, 128, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#060b16');
    grad.addColorStop(1, '#0b1a30');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#00e5ff';
    ctx.fillRect(0, h - 10, w, 6);
    ctx.font = 'italic 900 74px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#00e5ff';
    ctx.shadowBlur = 26;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('APEX RUSH 3D', w / 2, h / 2 - 4);
    ctx.shadowBlur = 0;
    ctx.font = 'italic 700 30px sans-serif';
    ctx.fillStyle = '#ffd166';
    ctx.fillText('START / FINISH', w / 2, h / 2 + 44);
  }, { repeat: false });
  {
    const p = samples[0], t = tangents[0];
    const yaw = Math.atan2(t.x, t.z);
    const gantry = new THREE.Group();
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x141a24, roughness: 0.5, metalness: 0.6 });
    const pillarGeo = new THREE.BoxGeometry(0.9, 7, 0.9);
    for (const sgn of [1, -1]) {
      const pl = new THREE.Mesh(pillarGeo, pillarMat);
      pl.position.set(sgn * (halfWidth + 1.6), 3.5, 0);
      pl.castShadow = true;
      gantry.add(pl);
    }
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry((halfWidth + 2) * 2, 1.7, 0.5),
      new THREE.MeshStandardMaterial({
        map: gantryTex, emissiveMap: gantryTex, emissive: 0xffffff,
        emissiveIntensity: 1.1, roughness: 0.6,
      })
    );
    beam.position.y = 6.4;
    beam.castShadow = true;
    gantry.add(beam);
    gantry.position.set(p.x, 0, p.z);
    gantry.rotation.y = yaw + Math.PI / 2;
    scene.add(gantry);
  }

  /* ---------------- grandstand ---------------- */
  const crowdTex = makeCanvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#171b22';
    ctx.fillRect(0, 0, w, h);
    const hues = ['#e85d4a', '#f2c14e', '#4ea8de', '#7bd389', '#c77dff', '#f8f9fa', '#ff8fab'];
    for (let row = 0; row < 8; row++) {
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(0, row * 16 + 13, w, 3);
      for (let i = 0; i < 40; i++) {
        if (Math.random() < 0.25) continue;
        ctx.fillStyle = hues[(Math.random() * hues.length) | 0];
        ctx.beginPath();
        ctx.arc(Math.random() * w, row * 16 + 5, 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  {
    const stand = new THREE.Group();
    const stepGeo = new THREE.BoxGeometry(46, 1.5, 3.4);
    const standMat = new THREE.MeshStandardMaterial({ map: crowdTex, roughness: 0.95 });
    for (let k = 0; k < 5; k++) {
      const step = new THREE.Mesh(stepGeo, standMat);
      step.position.set(0, 0.75 + k * 1.5, -k * 3.4);
      step.castShadow = true;
      step.receiveShadow = true;
      stand.add(step);
    }
    stand.position.set(70, 0, -92);
    stand.rotation.y = 0;
    scene.add(stand);
    const stand2 = stand.clone();
    stand2.position.set(-70, 0, -92);
    scene.add(stand2);
  }

  /* ---------------- trees ---------------- */
  {
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.8, 6);
    trunkGeo.translate(0, 0.9, 0);
    const leafGeo = new THREE.ConeGeometry(1.5, 3.6, 7);
    leafGeo.translate(0, 3.4, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2e6b35, roughness: 1, flatShading: true });
    const COUNT = 130;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, COUNT);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, COUNT);
    const mtx = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const posv = new THREE.Vector3();
    let placed = 0, guard = 0;
    while (placed < COUNT && guard++ < 4000) {
      const i = (Math.random() * N) | 0;
      const sign = Math.random() < 0.62 ? 1 : -1;
      const off = (17 + Math.random() * 16) * sign;
      const p = samples[i], s = sides[i];
      const x = p.x + s.x * off, z = p.z + s.z * off;
      // keep away from the road anywhere on the circuit
      let ok = true;
      for (let k = 0; k < N; k += 6) {
        const dx = samples[k].x - x, dz = samples[k].z - z;
        if (dx * dx + dz * dz < 16.5 * 16.5) { ok = false; break; }
      }
      if (!ok) continue;
      const s0 = 0.75 + Math.random() * 0.7;
      posv.set(x, 0, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2);
      sc.set(s0, s0 * (0.85 + Math.random() * 0.5), s0);
      mtx.compose(posv, q, sc);
      trunks.setMatrixAt(placed, mtx);
      leaves.setMatrixAt(placed, mtx);
      placed++;
    }
    trunks.count = placed;
    leaves.count = placed;
    trunks.castShadow = leaves.castShadow = true;
    trunks.receiveShadow = leaves.receiveShadow = true;
    scene.add(trunks, leaves);
  }

  /* ---------------- distant hills ---------------- */
  {
    const hillMat = [0x2c5a4a, 0x35655a, 0x3a5f6e, 0x2f5544].map(c =>
      new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
      const dist = 520 + Math.random() * 260;
      const r = 70 + Math.random() * 110;
      const hgt = 45 + Math.random() * 75;
      const hill = new THREE.Mesh(new THREE.ConeGeometry(r, hgt, 7 + ((Math.random() * 3) | 0)), hillMat[i % 4]);
      hill.position.set(Math.cos(a) * dist, hgt / 2 - 6, Math.sin(a) * dist);
      hill.rotation.y = Math.random() * Math.PI;
      scene.add(hill);
    }
  }

  /* ---------------- helpers ---------------- */
  function nearest(pos, hint = 0) {
    let best = hint, bestD = Infinity;
    for (let k = -70; k <= 70; k++) {
      const i = ((hint + k) % N + N) % N;
      const p = samples[i];
      const dx = pos.x - p.x, dz = pos.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    const p = samples[best], s = sides[best];
    const lat = (pos.x - p.x) * s.x + (pos.z - p.z) * s.z;
    return { idx: best, lat, side: s, tangent: tangents[best] };
  }

  function idxAtArc(arc) {
    arc = ((arc % totalLength) + totalLength) % totalLength;
    for (let i = 0; i < N; i++) if (cumulative[i + 1] >= arc) return i;
    return N - 1;
  }

  const map = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const p of samples) {
    map.minX = Math.min(map.minX, p.x); map.maxX = Math.max(map.maxX, p.x);
    map.minZ = Math.min(map.minZ, p.z); map.maxZ = Math.max(map.maxZ, p.z);
  }

  return {
    N, samples, tangents, sides, cumulative, curvature, totalLength, segLen,
    halfWidth, maxLat, wallOff, nearest, idxAtArc, map,
    startSample: samples[0],
    startTangent: tangents[0],
  };
}
