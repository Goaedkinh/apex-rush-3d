# APEX RUSH 3D

A 3D arcade car-racing game built with Three.js, Vite, and Capacitor. Race four AI rivals around a circuit for three laps.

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
- **Space:** drift
- **Touch controls:** available on mobile devices

Choose a paint color in the main menu, then start the race.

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

- `src/main.js` — renderer, camera, input, HUD, audio, and race states
- `src/track.js` — circuit, scenery, textures, and track helpers
- `src/vehicle.js` — vehicle physics, AI, collisions, and lap logic
- `public/models/car.glb` — Blender-created car model
- `tools/make_car.py` — procedural car-model source script
- `android/` — Capacitor Android native project

## GitHub Codespaces

The repository can be opened in GitHub Codespaces. The web project installs and builds with the commands above. Android APK builds additionally require a Java JDK and Android SDK in the Codespace environment.
