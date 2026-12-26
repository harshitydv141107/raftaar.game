# raftaar.game

A 3D browser racing game that runs on your desktop and can be controlled with your keyboard or wirelessly from your smartphone via QR code (touch or tilt controls).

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
│       ├── config.js   # Constants, presets, track spline & shared helpers
│       ├── graphics.js # WebGL renderer, lighting, sky & IBL reflections
│       ├── world.js    # Road, curbs, guardrails, trees, towers, animals & rain
│       ├── assets.js   # Car model loader, materials & offscreen thumbnails
│       ├── effects.js  # Web Audio engine/SFX & spark/smoke particle pools
│       ├── hud.js      # Menu navigation, inputs, minimap & HUD
│       └── main.js     # Race simulation, nitro, collisions, AI & frame loop
├── vendor/
│   └── engine.js       # Bundled Three.js r180 + GLTFLoader + QRCode
├── assets/
│   ├── cover.jpg       # Home screen background
│   ├── alpine.js       # Sky panorama asset
│   ├── trees.js        # Trackside tree meshes & textures
│   └── cars/           # Optimized car GLB JS bundles (c0.js–c4.js)
└── glb_original/       # Source GLB files (not required for hosting)
```

## Quick Start

- **Keyboard only:** Open `raftaar.game/index.html` in a WebGL 2 browser (Chrome recommended).
- **Phone on same Wi-Fi (touch):** Run `raftaar.game/Start-Mac.command` or `python3 raftaar.game/server.py` (Windows: `py raftaar.game/server.py`).
- **Phone on same Wi-Fi (touch + tilt):** Run `python3 raftaar.game/server.py --https` (requires OpenSSL).
- **Static HTTPS hosting:** Upload everything inside `raftaar.game/` except `glb_original/`, `server.py`, and `Start-Mac.command`.
