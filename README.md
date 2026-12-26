# RAFTAAR — The Racing Game

A 3D browser racing game built with Three.js that runs on your desktop and can be controlled with your keyboard or wirelessly from your smartphone via QR code (touch or tilt controls).

##game - link
https://raftaargame2304.vercel.app/
## Features

- **5 playable cars** — Hyper GT, Mister Beef, Fast Charger, Sputnik Sport, and Wings of Freedom (race against the other four opponents)
- **4 weather modes** — Day, Sunset, Night, and Thunderstorm (wet puddle reflections, rain streaks, headlights, and lightning flashes)
- **Advanced graphics quality system** — **LOW**, **MEDIUM**, **HIGH** (default), and **ULTRA** presets plus **Custom** mode with 13 individual settings (resolution scale 50–150%, FPS limit, shadows, textures, reflections, anti-aliasing FXAA/MSAA, bloom, motion blur, particles, environment detail, weather effects, render distance, camera shake), **Auto Detect** GPU benchmark, and toggleable real-time **Performance Monitor** (persisted in `localStorage`)
- **Trackside props** — Toggle Trees, Buildings, and Animals individually
- **Enhanced 3D visuals** — Snow-tipped alpine mountain ring, gravel shoulders, glossy painted curbs, illuminated street lamps, start/finish truss gantry, dynamic sun/moon halo, live cubemap reflections, twin tail lights, flickering cyan nitro exhaust flames, and speed-scaled camera roll
- **Wireless phone controller** — Scan a QR code or enter the 4-digit pairing code over local Wi-Fi (SSE relay via `server.py`) or static HTTPS hosting (WebRTC via PeerJS)
- **Nitro & collisions** — Collect 5 cyan bottles to trigger Boost, ram opponents off the road during Boost, with sparks, smoke, shake, and Web Audio engine/crash effects
- **Works offline & from `file://`** — Uses classic `<script>` loading with bundled Three.js r180, `GLTFLoader`, `QRCode`, sky panorama, trees, and car models

## Controls

### Keyboard
| Action | Keys |
|---|---|
| Steer Left / Right | `A` / `D` or `←` / `→` |
| Brake | `S` or `↓` |
| Boost (at 5 bottles) | `Space` or `↑` |
| Pause / Resume | `Esc` |

*Acceleration is automatic.*

### Smartphone Controller
- **Touch buttons:** Left (`←`), Right (`→`), **Brake**, and **Boost**
- **Tilt controls (HTTPS required):** Tap **Enable tilt**, allow motion access, hold your phone at a comfortable angle, and tap **Recenter**. Tilt left/right to steer and tip forward to boost.

## Graphics Presets

| Preset | Scale | Shadows | Reflections | AA | Bloom | Motion Blur | Particles | Environment |
|---|---|---|---|---|---|---|---|---|
| **LOW** | `60%` | Off | Off | Off | Off | Off | Low (−80%) | Low |
| **MEDIUM** | `80%` | `1024` (PCF) | Sky IBL | FXAA | Subtle | Off | Medium | Medium |
| **HIGH** *(default)* | `100%` | `2048` (Soft) | Live `128` | FXAA | On | Off | High | High |
| **ULTRA** | `120%` | `4096` (Soft) | Live `512` | MSAA | On | On | High | High |

Open **Graphics Settings** from either the **Weather** menu or the **Pause** menu to choose a preset, run **Auto Detect**, tweak any individual setting (**Custom**), or enable the live **Performance Monitor**.

## Quick Start

Requires a browser with **WebGL 2** (Chrome recommended).

### 1. Keyboard Only
Open `raftaar.game/index.html` directly in your browser. Choose laps, car, weather, and graphics quality, then click **Start race**.

### 2. Phone Controller on the Same Wi-Fi (Touch)
- **macOS:** Double-click `raftaar.game/Start-Mac.command` (or run `python3 server.py` inside `raftaar.game/`)
- **Windows:** Run `py server.py` inside `raftaar.game/`
- **Linux:** Run `python3 server.py` inside `raftaar.game/`

Open the printed `http://127.0.0.1:<port>/` address on your computer, continue to **Connect phone**, and scan the QR code with your phone on the same Wi-Fi. Press `Ctrl+C` in Terminal to stop the server.

### 3. Phone Controller with Tilt (Local HTTPS)
Run with `--https` (requires OpenSSL installed):

```bash
python3 server.py --https   # macOS / Linux
py server.py --https        # Windows
```

Accept the self-signed certificate warning on both your computer and phone, then tap **Enable tilt**.

### 4. Static HTTPS Hosting
Upload everything inside `raftaar.game/` **except** `glb_original/`, `server.py`, and `Start-Mac.command`, preserving the folder layout (`index.html`, `phone.html`, `css/`, `js/`, `vendor/`, and `assets/`). Over HTTPS hosting, phone pairing uses PeerJS signaling over WebRTC.

## Project Structure

```text
raftaar.game/
├── index.html          # Desktop game entry point
├── phone.html          # Smartphone controller page
├── server.py           # Local HTTP/HTTPS server + SSE relay for phone controls
├── Start-Mac.command   # macOS one-click launcher
├── README.txt          # Quick-start & hosting guide
├── LICENSES.txt        # Third-party license notices
├── css/
│   ├── style.css       # Shared & desktop styles
│   └── phone.css       # Smartphone controller styles
├── js/
│   ├── pair.js         # QR pairing, local SSE relay & WebRTC/PeerJS controller
│   └── game/
│       ├── config.js   # Constants, weather/graphics presets, track spline & helpers
│       ├── graphics.js # WebGL renderer, lighting, sky, sun halo & IBL reflections
│       ├── world.js    # Road, shoulders, curbs, mountains, lamps, trees, towers & rain
│       ├── assets.js   # Car model loader, materials, lights/flames & thumbnails
│       ├── effects.js  # Web Audio engine/SFX & spark/smoke particle pools
│       ├── hud.js      # Menu navigation, graphics/options UI, inputs, minimap & HUD
│       └── main.js     # Race simulation, nitro, collisions, AI, camera & frame loop
├── vendor/
│   └── engine.js       # Bundled Three.js r180 + GLTFLoader + QRCode
├── assets/
│   ├── cover.jpg       # Home screen background
│   ├── alpine.js       # Sky panorama asset
│   ├── trees.js        # Trackside tree meshes & alpha textures
│   └── cars/           # Optimized car GLB JS bundles (c0.js–c4.js)
└── glb_original/       # Source GLB files (not required for hosting)
```

## Third-Party Licenses

See [raftaar.game/LICENSES.txt](raftaar.game/LICENSES.txt) for bundled library notices (`three`, `qrcode`, `dijkstrajs`).
