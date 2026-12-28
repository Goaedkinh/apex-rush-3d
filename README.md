# APEX RUSH 3D — CC0 Asset Edition

A 3D arcade car-racing game built with Three.js, Vite, Blender, and Capacitor. Race four AI rivals around the Apex Circuit.

## Upgrade highlights

- Blender-generated APEX GT with separate steering and spin pivots for every wheel
- Five selectable cars, including CC0 Kenney racer models
- CC0 Kenney trees, rocks, bushes, and grass loaded around the circuit
- Nitro boost with a recharge meter, exhaust flames, camera FOV kick, and particles
- Garage lobby with paint, car, lap-count, and difficulty selection
- Fullscreen/landscape controls and mobile touch controls
- Improved PBR paint, lighting, shadows, sky, bloom, and color grading
- Day, sunset, and night lighting presets with player headlights and taillights
- AI name tags and a live competitor leaderboard
- Standard left/right steering calibration and animated, pointer-captured buttons
- Arcade acceleration, braking/reverse, drifting, off-track drag, barrier collisions, and car collisions

## Play in a browser

```bash
npm ci
npm run dev
```

Open the local Vite URL. For a production web build:

```bash
npm run build
```

The production files are written to `dist/`.

## Controls

- **W / Up arrow:** accelerate
- **S / Down arrow:** brake / reverse
- **A, D / Left, Right arrows:** steer
- **Space:** drift / handbrake
- **Shift or N:** nitro
- **R:** reset the player car to the track
- **F:** fullscreen
- **Touch controls:** steering, gas, brake, drift, and nitro on mobile

Choose a car and paint color in the garage, select laps and difficulty, then start the race. Landscape orientation is recommended on phones.

## Android APK

The repository includes the Capacitor Android project. With Node.js, a Java JDK, and the Android SDK installed:

```bash
npm ci
npm run build
npx cap sync
cd android
export ANDROID_HOME=/path/to/android-sdk
./gradlew assembleDebug
```

The debug APK is generated at:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

## Project structure

- `src/main.js` — renderer, lobby, camera, input, HUD, audio, particles, and race states
- `src/track.js` — circuit, road, barriers, start gantry, and track helpers
- `src/scenery.js` — CC0 nature-model placement
- `src/vehicle.js` — model library, wheel pivots, physics, nitro, AI, and laps
- `public/models/car.glb` — Blender-generated APEX GT
- `public/models/kenney/` — CC0 racing-car models
- `public/models/nature/` — CC0 nature models
- `tools/make_car.py` — Blender car-source script
- `android/` — Capacitor Android native project

See `ASSETS.md` for asset sources and licenses.

## GitHub Codespaces

The repository includes `.devcontainer/devcontainer.json`; its post-create command installs dependencies and builds the web game. Android APK builds additionally require a Java JDK and Android SDK in the Codespace environment.
