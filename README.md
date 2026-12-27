<div align="center">

<img src="raftaar.game/assets/cover.jpg" alt="RAFTAAR — The Racing Game banner" width="100%" />

# RAFTAAR — The Racing Game

**A 3D browser racing game powered by Three.js and WebGL 2 — play with your keyboard or pair your smartphone wirelessly via QR code for touch or tilt steering.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel-ff662b?style=for-the-badge&logo=vercel&logoColor=white)](https://raftaargame2304.vercel.app/)
[![Three.js](https://img.shields.io/badge/Three.js-r180-000000?style=for-the-badge&logo=three.js&logoColor=white)](https://threejs.org/)
[![WebGL 2](https://img.shields.io/badge/WebGL-2.0-990000?style=for-the-badge&logo=webgl&logoColor=white)](https://get.webgl.org/)
[![JavaScript](https://img.shields.io/badge/JavaScript-ES2020+-f7df1e?style=for-the-badge&logo=javascript&logoColor=black)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)
[![Python 3](https://img.shields.io/badge/Local_Relay-Python_3-3776ab?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![WebRTC](https://img.shields.io/badge/Phone_Sync-SSE_%2F_WebRTC-22d3ee?style=for-the-badge)](https://webrtc.org/)

[Play Now](https://raftaargame2304.vercel.app/) · [Features](#features) · [Installation & Setup](#installation-and-setup) · [Performance Report](PERFORMANCE.md) · [Testing](#testing-and-quality-assurance) · [Deployment](#deployment)

</div>

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Playable Cars](#playable-cars)
- [Gameplay & Controls](#gameplay--controls)
- [Graphics & Performance](#graphics--performance)
- [Technology Stack](#technology-stack)
- [Project Architecture](#project-architecture)
- [Installation and Setup](#installation-and-setup)
- [Environment Variables](#environment-variables)
- [Testing and Quality Assurance](#testing-and-quality-assurance)
- [Deployment](#deployment)
- [Contributing](#contributing)
- [Credits & Licenses](#credits--licenses)

---

## Overview

**RAFTAAR** is a zero-build, static 3D racing game designed for desktop browsers with **WebGL 2**. Pick your lap count (`1`, `2`, `3`, `5`, or `10`), choose one of five GT/concept cars, select a weather condition, and race against **four AI opponents** around a closed alpine circuit — no physical game controller or app installation required.

Its standout feature is **wireless smartphone control**: scan the QR code displayed on the desktop screen (or enter the 4-digit pairing code) to turn your phone into a dedicated controller with **touch buttons**, **motion/tilt steering**, **live speed & nitro telemetry**, and **remote pause/resume**.

> **Who it's for:** Casual players who want instant browser racing with phone-as-controller gameplay, and developers/reviewers exploring practical Three.js rendering, LOD instancing, adaptive graphics, WebGL context recovery, and low-latency local SSE / WebRTC pairing.

---

## Features

- **Single-Player Circuit Racing vs. 4 AI Opponents** — Choose `1`, `2`, `3`, `5`, or `10` laps on a closed circuit with lap/best-lap timing, live position tracking, and a minimap. *(Note: This is single-player racing with wireless phone control — not online PvP multiplayer.)*
- **5 Playable Cars** — Imported GLB models with wheel rotation, steering pivots, suspension pitch/roll, glass/clearcoat materials, contact shadows, brake/tail lights, and 3-tier vertex-clustered LODs.
- **5 Weather Modes** — **Day**, **Sunset**, **Night**, **Fog**, and **Thunderstorm** featuring dynamic fog density, headlights, illuminated city windows, wet-road puddle reflections, rain streaks, ground splashes, and lightning flashes.
- **Nitro & Collision Mechanics** — Collect 5 nitro bottles to unlock **Boost** (`Space` / `↑` / phone **Boost**). Ram opponents off the track during Boost with cyan exhaust plumes, sparks, smoke, camera shake, and synthesized Web Audio impact effects.
- **Trackside World & Modular Props** — Toggle **Trees**, **Buildings**, and **Animals** individually. Features distance-LOD GPU-instanced foliage with baked mid/far billboards, skyline towers with aviation beacons, snow-tipped alpine mountains, volumetric street lamp cones, and (on **High** / **Ultra**) a motorsport grandstand, pit complex, race-control bridge, turn chevrons, distance markers, catch fences, and layered asphalt tire wear.
- **Wireless Smartphone Controller** —
  - **Same Wi-Fi (Local Relay):** Python HTTP/HTTPS server with Server-Sent Events (SSE) for low-latency control on your LAN.
  - **Different Networks / Static Hosting (WebRTC):** PeerJS signaling over WebRTC with optional TURN relay credentials.
  - **Motion / Tilt Steering (HTTPS):** Uses `DeviceOrientationEvent` with auto-recentering and one-tap fallback to touch buttons.
  - **Live Telemetry & Safety:** Displays real-time speed (`km/h`) and nitro gauge on the phone, supports remote **Pause / Resume**, and auto-pauses the race if the controller disconnects.
- **Phonk Music Soundtrack** — 5 bundled local MP3 tracks shuffled from random starting positions; quieter in menus and louder during races, with volume and play/pause controls.
- **Fullscreen Support** — Dedicated fullscreen toggle buttons for both the desktop game (menu and in-race HUD) and the phone controller.
- **Adaptive Graphics & Offline Support** — Runs without a build step, works offline from `file://` for keyboard play, and includes **Auto Detect** benchmarking, **Adaptive Graphics**, **WebGL context loss recovery**, and an optional developer **Performance Monitor**.

---

## Playable Cars

All five garage previews below are baked directly from the bundled 3D models in `raftaar.game/assets/previews/`.

| <img src="raftaar.game/assets/previews/car0.png" alt="Ford Mustang GT3" width="140" /> | <img src="raftaar.game/assets/previews/car1.png" alt="BMW M4 GT3 Evo" width="140" /> | <img src="raftaar.game/assets/previews/car2.png" alt="Porsche Mission S GT3" width="140" /> | <img src="raftaar.game/assets/previews/car3.png" alt="BMW M4 Widebody Modified" width="140" /> | <img src="raftaar.game/assets/previews/car4.png" alt="2023 Porsche Mission X Concept" width="140" /> |
| :---: | :---: | :---: | :---: | :---: |
| **Ford Mustang GT3** | **BMW M4 GT3 Evo** | **Porsche Mission S GT3** | **BMW M4 Widebody Modified** | **2023 Porsche Mission X Concept** |

---

## Gameplay & Controls

Open the game, select **Number of laps → Choose car → Choose weather → Connect phone** (or jump straight into **Start race** with the keyboard). Acceleration is **automatic** on both desktop and phone.

### Keyboard Controls

| Action | Keys |
| :--- | :--- |
| Steer Left / Right | `A` / `D` or `←` / `→` |
| Brake | `S` or `↓` |
| Boost *(at 5 nitro bottles)* | `Space` or `↑` |
| Pause / Resume | `Esc` |

### Smartphone Controller (`phone.html`)

| Control | Behavior |
| :--- | :--- |
| **← / →** | Touch steering buttons with pointer capture |
| **Brake** | Slows the car and flares brake lights |
| **Boost** | Triggers nitro boost when 5/5 bottles are charged |
| **Enable tilt** *(HTTPS)* | Enables gyro/orientation steering; tip forward to boost |
| **Recenter** | Resets neutral tilt angle to your current grip |
| **Pause / Resume** | Remotely pauses or resumes the desktop race |
| **Fullscreen** | Toggles fullscreen where supported by the mobile browser |

---

## Graphics & Performance

Open **Graphics Settings** from **Choose weather** or the **Pause** menu to choose a preset, customize individual options, enable the **Performance Monitor**, or run **Auto Detect** (a live moving-pack benchmark that saves the highest stable tier to `localStorage`).

| Preset | Scale | Sun Shadows | Reflections | AA | Bloom | Motion Blur | Rain Streaks | Realistic Circuit |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Low** *(Performance)* | `60%` | Off | Off | Off | Off | Off | 380 | Off |
| **Medium** *(Default)* | `80%` | `1024` PCF | Sky IBL | FXAA | Subtle | Off | 1,000 | Off |
| **High** *(Realistic)* | `100%` | `2048` Soft | Live `128` | FXAA | On | Off | 2,200 | On |
| **Ultra** *(Cinematic)* | `120%` | `4096` Soft | Live `256` | MSAA *(if supported)* | On | On | 4,200 | On |

**Highlights of the optimization architecture:**
- Decoupled fixed **`90 Hz` physics accumulator** independent of display refresh rate (`30`/`60`/`90`/`120`/`144`/Unlimited FPS cap).
- **Distance-LOD GPU instancing** with hysteresis and compact dynamic instance buffers (`InstancedMesh`), plus baked mid/far tree billboards (`assets/previews/trees.js`).
- **3-level vertex-clustered car LODs** sharing vertex streams and materials.
- **Spread-over-6-frames live `CubeCamera` probe** with smooth cross-fade blending and zero shadow rebuilds during capture.
- **GPU wet-road shader** (darkened puddles, Fresnel reflections, animated rain ripples) unified with circuit rubber tire wear.
- **Adaptive Graphics** that dynamically scales resolution, particles, reflection/shadow cadence, fog range, and scenery if frame times slip, without altering saved settings.
- **Reusable object pools** (sparks, smoke/dust/spray, rain splashes) and a reusable Web Audio noise buffer with a 6-voice cap.
- **Verified baseline** (Chrome 159 headless on Apple M5, WebGL 2, 1280×720): see [PERFORMANCE.md](PERFORMANCE.md) for the complete before/after benchmark table, Auto Detect measurements, and methodology.

---

## Technology Stack

| Layer | Technology |
| :--- | :--- |
| **3D Rendering** | [Three.js r180](https://threejs.org/) (`vendor/engine.js`), WebGL 2, custom GLSL shaders (post-processing, wet asphalt, exhaust plumes) |
| **Asset Loading** | Bundled `GLTFLoader` with classic `<script>` base64 GLB bundles (works offline & on `file://`) |
| **QR Generation** | Bundled `qrcode` + `dijkstrajs` (`vendor/engine.js`) |
| **Audio** | HTML5 `<audio>` (local Phonk MP3 soundtrack) + Web Audio API (procedural engine synth & SFX) |
| **Phone Controller** | Server-Sent Events (SSE) + HTTP POST relay (`server.py`); WebRTC via [PeerJS 1.5.5](https://peerjs.com/) (`cdn.jsdelivr.net`) for remote/HTTPS pairing; `DeviceOrientationEvent` for tilt |
| **Local Server** | Python 3 standard library (`http.server`, `ssl`, `threading`) + OpenSSL (for local HTTPS self-signed certs) |
| **Frontend** | Vanilla HTML5, CSS3, ES2020+ JavaScript (no bundler or framework required) |
| **Hosting & Testing** | [Vercel](https://vercel.com/) static hosting, Node.js built-in test runner (`node:test`) |

---

## Project Architecture

```text
raftaar.game/
├── README.md                 # Project overview and documentation
├── PERFORMANCE.md            # Recorded benchmarks, preset matrix & test report
├── tests/
│   ├── regression.cjs        # Deterministic Node.js regression & physics tests
│   └── benchmark.js          # In-browser console benchmark script
└── raftaar.game/             # Static web root (set as Vercel Root Directory)
    ├── index.html            # Desktop game entry point
    ├── phone.html            # Smartphone controller page
    ├── server.py             # Local HTTP/HTTPS server + SSE relay & TURN config
    ├── Start-Mac.command     # macOS launcher (runs python3 server.py)
    ├── Start-Windows.cmd     # Windows launcher (runs server.py --https --open)
    ├── README.txt            # Offline quick-start instructions
    ├── LICENSES.txt          # Library licenses & 3D model attribution
    ├── .vercelignore         # Excludes server scripts, certs & temp files
    ├── css/
    │   ├── style.css         # Desktop UI, menu, HUD, graphics modal & monitor styles
    │   └── phone.css         # Responsive portrait/landscape phone controller styles
    ├── js/
    │   ├── pair.js           # QR pairing, local SSE relay, WebRTC/PeerJS & tilt input
    │   └── game/
    │       ├── config.js     # Constants, car list, weather/graphics presets & track spline
    │       ├── graphics.js   # WebGL 2 renderer, lighting, IBL probe, post-processing & Sobel normals
    │       ├── performance.js# Async GPU timer queries, frame stats, adaptation & context recovery
    │       ├── circuit.js    # Modular grandstands, pit complex, bridge, chevrons, fences & wear
    │       ├── models.js     # Lazy GLB script loader for trackside models
    │       ├── world.js      # Road wet shader, LOD instancing, mountains, lamps & skyline beacons
    │       ├── car-detail.js # Wheel rotation, front steering & suspension pitch/roll
    │       ├── assets.js     # Car loader, 3-level LODs, materials, lights, plumes & memory cleanup
    │       ├── effects.js    # Web Audio engine/SFX (pooled noise buffer) & particle pools
    │       ├── music.js      # Shuffled local Phonk MP3 playback with volume & fade mixing
    │       ├── hud.js        # Menu navigation, graphics settings modal, minimap, fullscreen & HUD
    │       └── main.js       # 90 Hz simulation, AI, nitro, collisions, benchmark & render loop
    ├── vendor/
    │   └── engine.js         # Bundled Three.js r180 + GLTFLoader + QRCode
    └── assets/
        ├── cover.jpg         # Home screen banner image
        ├── alpine.js         # Equirectangular sky panorama
        ├── trees.js          # Trackside tree meshes & alpha textures
        ├── animals.js        # Trackside wildlife GLB bundle
        ├── buildings.js      # Skyline buildings GLB bundle
        ├── nitro.js          # Collectible nitro bottle GLB bundle
        ├── music/            # 5 bundled Phonk MP3 tracks
        ├── previews/         # Baked garage car PNGs (car0–car4) & tree LOD views
        └── cars/             # Optimized car GLB JS bundles (c0.js–c4.js)
```

---

## Installation and Setup

**Prerequisites:**
- A modern browser with **WebGL 2** (Chrome recommended)
- **Python 3** *(only needed for local Wi-Fi phone controller hosting)*
- **OpenSSL** *(optional — required for local HTTPS and smartphone tilt/gyro controls)*
- **Node.js** *(optional — only needed to run `tests/regression.cjs`)*

There are **no npm packages or build steps** to install. Clone the repository first:

```bash
git clone https://github.com/harshitydv141107/raftaar.game.git
cd raftaar.game
```

### Option 1 — Keyboard Only (Instant / Offline)
Open `raftaar.game/index.html` directly in your browser. Choose laps, car, weather, and graphics quality, then click **Start race**.

### Option 2 — Local Wi-Fi Phone Controller with Tilt (HTTPS, Default)
- **macOS:** Double-click `raftaar.game/Start-Mac.command`
- **Windows:** Double-click `raftaar.game/Start-Windows.cmd`
- **Terminal (macOS / Linux / Windows):**
  ```bash
  cd raftaar.game
  python3 server.py --https --open   # macOS / Linux
  py -3 server.py --https --open     # Windows
  ```

Open the printed `https://127.0.0.1:<port>/` URL on your computer, accept the self-signed certificate warning on both your computer and your phone (**Advanced → Proceed**), scan the QR code on **Connect phone**, and tap **Enable tilt**. *(If OpenSSL is unavailable, the server falls back to HTTP for touch controls.)*

### Option 3 — Local Wi-Fi Phone Controller (HTTP, Touch Only)
```bash
cd raftaar.game
python3 server.py --http   # macOS / Linux
py -3 server.py --http     # Windows
```

Open the printed `http://127.0.0.1:<port>/` address on your computer and scan the QR code with your phone on the same Wi-Fi. Press `Ctrl+C` in Terminal to stop the server.

### Option 4 — Different Networks (Remote WebRTC Relay)
Start the desktop launcher as above, switch to **Different networks** on the **Connect phone** screen, and scan the new QR code while both devices are online. Pairing uses WebRTC via PeerJS signaling against the public controller page.

---

## Environment Variables

Optional environment variables used only by `raftaar.game/server.py` when pairing across strict NATs/firewalls in **Different networks** mode:

| Variable | Description |
| :--- | :--- |
| `RAFTAAR_TURN_URLS` | Comma-separated TURN server URLs (e.g. `turn:host:3478,turns:host:5349`) |
| `RAFTAAR_TURN_USERNAME` | Client username for the TURN service |
| `RAFTAAR_TURN_PASSWORD` | Client credential/password for the TURN service |

These credentials are delivered only to the desktop page via the loopback `/session` endpoint; the QR code itself contains only the controller URL and 4-digit pairing code.

---

## Testing and Quality Assurance

### Automated Regression Tests
Run the deterministic Node.js test suite from the repository root (no browser or package install required):

```bash
node --test tests/regression.cjs
```

Verifies:
- `Medium` default preset, malformed `localStorage` sanitization, and FPS cap validation (`0`, `30`, `60`, `90`, `120`, `144`)
- Rolling average, slow-frame detection, and adaptive quality hysteresis
- Adaptive degradation cost order and minimum resolution floor (`0.5×`)
- Fixed `90 Hz` physics determinism across simulated `30`, `60`, `90`, `120`, and `144 Hz` refresh rates and bounded catch-up

### Syntax Validation
```bash
for f in raftaar.game/js/pair.js raftaar.game/js/game/*.js; do node --check "$f"; done
python3 -m py_compile raftaar.game/server.py
```

### In-Browser Performance Benchmark
Open a fresh home screen in Chrome at your desired viewport and paste the contents of [tests/benchmark.js](tests/benchmark.js) into the DevTools Console while keeping the tab visible. It runs a standardized moving-pack test across presets and reports per-view FPS, frame times, draw calls, and triangle counts.

### Tested Coverage & Known Untested Areas
As documented in [PERFORMANCE.md](PERFORMANCE.md):
- **Verified:** All 4 graphics presets, Auto Detect, adaptive toggle/reset, all 5 cars, all 5 weather modes, 7 consecutive restarts, resize/fullscreen/tab-inactivity auto-pause, simulated `WEBGL_lose_context` recovery, and loopback two-window QR/PIN/synthetic-tilt/disconnect/reconnect phone controller flows.
- **Not yet verified on physical hardware:** Physical smartphones, camera QR scanning, real iOS/Android motion permissions and sensors, LAN HTTPS certificate trust on mobile, public PeerJS/TURN across cellular networks, Safari/Firefox/Edge/Windows rendering, low-end integrated GPUs, and high-refresh monitors.

---

## Deployment

RAFTAAR is deployed as a static site on **Vercel**: **https://raftaargame2304.vercel.app/**

### Deploy Your Own Copy on Vercel
1. Import this repository in [Vercel](https://vercel.com/new).
2. Set **Root Directory** to `raftaar.game`.
3. Select **Framework Preset: Other**.
4. Leave the **Build Command** empty and serve the directory directly as static output.
5. `raftaar.game/.vercelignore` automatically excludes local-only files (`server.py`, `Start-Mac.command`, `Start-Windows.cmd`, `.ssl/`, `__pycache__/`, `glb_original/`).

### Any Other Static HTTPS Host
Upload `index.html`, `phone.html`, `css/`, `js/`, `vendor/`, and `assets/` from inside `raftaar.game/` preserving the exact directory layout. Static HTTPS hosting automatically uses PeerJS signaling over WebRTC for phone pairing (requires internet access to `cdn.jsdelivr.net` and a network allowing WebRTC).

### Post-Deployment Checklist
- Verify `index.html`, `phone.html`, `assets/previews/trees.js`, `assets/previews/car0.png`–`car4.png`, `assets/cars/c0.js`–`c4.js`, and `js/game/performance.js` return `200 OK`.
- Open the HTTPS game URL on desktop, start a race, and test **Graphics Settings → Performance Monitor**.
- Ensure deployment preview protection (if enabled) does not block your phone from opening `phone.html`.

---

## Contributing

Contributions are welcome:
1. Fork the repository and create a feature branch.
2. Keep changes compatible with classic `<script>` loading (no build step required) and avoid modifying bundled libraries unless necessary.
3. Run `node --test tests/regression.cjs` and syntax-check modified JS/Python files before opening a pull request.
4. For visual or performance changes, include measurements from `tests/benchmark.js` or the in-game Performance Monitor.

---

## Credits & Licenses

- **Repository:** [github.com/harshitydv141107/raftaar.game](https://github.com/harshitydv141107/raftaar.game)
- **Live Site:** [raftaargame2304.vercel.app](https://raftaargame2304.vercel.app/)
- **Third-Party Libraries & 3D Model Credits:** See [raftaar.game/LICENSES.txt](raftaar.game/LICENSES.txt) for full license texts and attribution:
  - Libraries: `three` (MIT), `qrcode` (MIT), `dijkstrajs` (MIT)
  - 3D Models: Ford Mustang GT3 & BMW M4 GT3 EVO (VTX), Porsche Mission S GT3 (toddeppe), BMW M4 Widebody Modified (VTDAT23), 2023 Porsche Mission X Concept (Ddiaz Design), Ultimate Animal Pack (WildMesh 3D), Car Nitro Bottle (ion.fbx), New York Buildings (sumitmangela) — *check individual CC-BY / CC-BY-NC / CC-BY-NC-SA terms in `LICENSES.txt` before commercial use.*
- **Project License:** No standalone root `LICENSE` file is currently included in this repository. Add one if you wish to define reuse terms for the game's source code.
