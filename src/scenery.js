import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* CC0 Kenney Nature Kit models add detailed, varied scenery to the circuit. */
const NATURE_MODELS = [
  { file: 'tree_oak.glb', count: 7, scale: [1.4, 2.1], offset: [20, 31], kind: 'tree' },
  { file: 'tree_default.glb', count: 6, scale: [1.3, 2.0], offset: [19, 30], kind: 'tree' },
  { file: 'tree_fat.glb', count: 5, scale: [1.2, 1.8], offset: [20, 32], kind: 'tree' },
  { file: 'tree_pineTallA.glb', count: 6, scale: [1.3, 2.0], offset: [21, 34], kind: 'tree' },
  { file: 'tree_pineSmallC.glb', count: 5, scale: [1.1, 1.7], offset: [19, 29], kind: 'tree' },
  { file: 'rock_largeA.glb', count: 7, scale: [0.8, 1.5], offset: [15, 21], kind: 'rock' },
  { file: 'plant_bush.glb', count: 9, scale: [0.8, 1.4], offset: [15, 22], kind: 'bush' },
  { file: 'grass.glb', count: 12, scale: [0.7, 1.2], offset: [14, 19], kind: 'grass' },
];

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export async function addOpenSourceScenery(scene, track) {
  const loader = new GLTFLoader();
  const random = seededRandom(0xA9E5);
  let placed = 0;

  const clearOfTrack = (x, z, minDistance) => {
    for (let i = 0; i < track.N; i += 5) {
      const p = track.samples[i];
      const dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz < minDistance * minDistance) return false;
    }
    return true;
  };

  for (let m = 0; m < NATURE_MODELS.length; m++) {
    const def = NATURE_MODELS[m];
    let base;
    try {
      const gltf = await loader.loadAsync(`models/nature/${def.file}`);
      base = gltf.scene;
    } catch (error) {
      console.warn(`Could not load nature model ${def.file}`, error);
      continue;
    }

    for (let n = 0; n < def.count; n++) {
      let placedOne = false;
      for (let attempt = 0; attempt < 30 && !placedOne; attempt++) {
        const index = Math.floor((m * 137 + n * 83 + attempt * 41) % track.N);
        const side = (n % 2 === 0 ? 1 : -1) * (random() < 0.5 ? 1 : -1);
        const offset = side * (def.offset[0] + random() * (def.offset[1] - def.offset[0]));
        const p = track.samples[index];
        const s = track.sides[index];
        const x = p.x + s.x * offset;
        const z = p.z + s.z * offset;
        const minDistance = def.kind === 'tree' ? 17 : 14.5;
        if (!clearOfTrack(x, z, minDistance)) continue;

        const object = base.clone(true);
        const scale = def.scale[0] + random() * (def.scale[1] - def.scale[0]);
        object.position.set(x, 0, z);
        object.rotation.y = random() * Math.PI * 2;
        object.scale.setScalar(scale);
        object.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = def.kind === 'tree';
          o.receiveShadow = true;
        });
        scene.add(object);
        placed++;
        placedOne = true;
      }
    }
  }
  return placed;
}
