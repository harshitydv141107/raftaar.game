# RAFTAAR graphics and performance report

**Start with Medium.** To tune a particular display, open **Choose weather → Graphics Settings → Auto Detect** with the tab visible. It tests the current weather and saves the highest stable tier. From a paused race it leaves the race paused. Manual edits take effect with **Apply Settings**. Reset immediately saves Medium, turns adaptive graphics on and hides the monitor.

## Measured results

Chrome 159.0.8154.113, headless on macOS, ANGLE Metal on Apple M5, WebGL 2, 1280 × 720 CSS pixels, device pixel ratio 1, approximately 60 Hz. The baseline was repository revision `5a580d5`. The updated game used the same car, weather, screen and render sizes. These are brief samples on one machine.

| Preset | Internal size | FPS before → after | P95 ms before → after | Main-view draws before → after | Main-view triangles before → after |
|---|---|---|---|---|---|
| Low | 768 × 432 | 59.5 → 60.0 | 16.8 → 16.7 | 221 → 112 | 1,171,986 → 221,506 |
| Medium | 1024 × 576 | 60.0 → 60.0 | 16.7 → 16.7 | 256 → 122 | 2,049,608 → 301,741 |
| High | 1280 × 720 | 51.0 → 60.0 | 33.4 → 16.8 | 282 → 142 | 2,834,258 → 401,633 |
| Ultra | 1536 × 864 | 44.3 → 60.0 | 49.9 → 16.7 | 283 → 150 | 2,834,389 → 535,502 |

The median was 16.7 ms in all eight samples. The clearer result on Low and Medium is the reduction in submitted work. At 60 Hz, these runs cannot establish how much faster the device could render.

**Method.** Each build ran Low then Medium in one fresh Chrome session and High then Ultra in another. The test started Hyper GT and four AI cars in Sunset at 55 game units/s, with normal simulation, default trackside props and adaptive adjustment disabled. It allowed two seconds of warm-up and sampled approximately four seconds per preset. A test-only seeded random stream reduced variation, though builds consume different numbers of random values. The test counted animation-frame timestamps with a main-camera render. Draws and triangles are per-view means, excluding other cameras, shadow passes and full-screen effects. The in-game monitor counts the whole frame. Neither method measures physical display scanout.

Run-to-run variation was significant. Preliminary runs with a different session order measured 43.1 FPS on original High and 54.5 on original Ultra. An early updated run measured 60.0 and 59.5 before the offline tree views were fixed. The comparison table uses the matched sessions after that fix. The original four-preset session stopped before reporting Ultra, so the matched runs split the workload equally across both builds.

### Auto Detect results from a separate run

The benchmark used the in-game moving pack and the available GPU timer extension. It **saved High**. Ultra missed the stability threshold in this run, illustrating why a single average cannot guarantee smoothness.

| Preset | Frames | Average FPS | Median ms | P95 ms | Mean of recent GPU times, ms | Stable |
|---|---|---|---|---|---|---|
| Low | 145 | 60.0 | 16.7 | 16.7 | 1.01 | Yes |
| Medium | 144 | 60.0 | 16.7 | 16.7 | 3.21 | Yes |
| High | 144 | 59.6 | 16.7 | 16.8 | 6.16 | Yes |
| Ultra | 134 | 55.8 | 16.7 | 33.3 | 14.66 | No |

## Preset comparison

**Auto Detect** selects one of the four columns below. It can be rerun at any time from the graphics panel. It saves the selected settings locally, so launch does not repeat the test. Custom adjustments inherit the parent profile's lighting, distance bands and rendering budget.

| Setting | Low | Medium (default) | High | Ultra |
|---|---|---|---|---|
| Scale | 60% | 80% | 100% | 120% |
| Base DPR ceiling | 1.00 | 1.25 | 1.50 | 1.75 |
| Pixel budget | 1.3 MP | 2.1 MP | 3.7 MP | 5.2 MP |
| FPS cap / adaptive target | 60 / 60 | 60 / 50 | Unlimited / 60 | Unlimited / 60 |
| Sun shadows | Contact only | PCF 1024 | Soft PCF 2048 | Soft PCF 4096 |
| Road and terrain textures / anisotropy | 256 / 1× | 512 / 4× | 1024 / 8× | 2048 / 16× |
| Mipmaps on quality-controlled textures | Off | On | On | On |
| Paint | Reduced maps, no coat | Partial coat | Metallic, full coat | Full coat, denser live reflections |
| Reflections | Off | Filtered sky | Live 128, 1.1 s | Live 256, 0.65 s |
| Anti-aliasing | Off | FXAA | FXAA | Up to 4× MSAA |
| Post-processing | Bypassed | FXAA, subtle bloom | FXAA, bloom, grading | MSAA, bloom, grading, depth occlusion, speed blur |
| Bloom strength | 0 | 0.18 | 0.26 | 0.32 |
| Lighting | Sun, hemisphere | Adds rim and headlight | Richer grading | Strongest grading |
| Exposure | 1.02 | 1.06 | 1.10 | 1.12 |
| Camera shake / roll factor | Off / 0.008 | On / 0.018 | On / 0.028 | On / 0.030 |
| Spark and smoke multiplier | 0.2× | 0.6× | 1.2× | 1.65× |
| Tyre dust | Off | On | On | On |
| Weather effects / storm streaks | On / 380 | On / 1,000 | On / 2,200 | On / 4,200 |
| Tree / tower density | 35% / 42% | 68% / 75% | 88% / 90% | 100% / 100% |
| Mountain mesh / lamp halos | Off / off | On / on | On / on | On / on |
| Animal range | 45 | 85 | 155 | 185 |
| Near / middle LOD boundaries | 26 / 70 | 42 / 115 | 64 / 170 | 90 / 230 |
| Camera far plane / fog multiplier | 420 / 0.60 | 880 / 0.90 | 1250 / 1.16 | 1600 / 1.40 |
| Adaptive graphics | On | On | On | On |

Distances are in game units. Weather limits visibility independently. The mountain mesh gives way to haze in fog and storms. Texture settings apply to generated surfaces, leaving supplied car textures at source resolution. Device limits can reduce the listed settings. The cap choices are 30, 60, 90, 120, 144 FPS and Unlimited, with nominal budgets of 33.3, 16.7, 11.1, 8.3 and 6.9 ms for the numeric choices.

## Changes and fixes

- **Frame measurement.** The previous test timed the CPU submission of 18 renders of one setup. Auto Detect now drives the race renderer using a temporary five-car pack. Each tier gets at least eight warm-up frames and 650 ms, followed by 2.4 seconds of animation-frame intervals, extended to 4.2 seconds for slow devices. Average FPS must reach 94% of target, median and P95 must stay within 1.12× and 1.5× the budget, and measured GPU time, when available, must stay within 1.1×. Testing stops early below 40 FPS on a failing tier. If no tier passes, Low wins. Interrupted tests fall back to Medium. Inspect `Raftaar.lastBenchmark` for the last successful run, including capabilities, viewport DPR and browser-exposed hardware hints.
- **Adaptive graphics.** The manager samples the last three seconds of rendered frames once per second. It requires sustained pressure, uses separate restoration thresholds and waits three seconds after reducing quality or nine after restoring it. At a refresh ceiling it requires GPU timing evidence for restoration. Three resolution steps precede reductions to particles, reflection frequency, shadow update frequency, fog range, expensive effects and scenery. Recovery reverses the order. Resolution bottoms out at 50% of the capped base DPR or the device pixel budget. The post pipeline reuses its targets with a smaller viewport. Menus, HUD and minimap remain independent. Changes never rewrite saved settings or AI parameters.
- **Rendering.** The former canvas always requested AA, including Low. AA now belongs to the selected pipeline. MSAA works with bloom and blur off. Unsupported choices are disabled based on renderbuffer formats, sample counts and texture limits. Bloom uses a luminance threshold and quarter-size blur buffers. Ultra adds an optional eight-tap screen-space depth shading approximation. Rain uses a roughness map and environment lighting. Live cubemaps reuse filtered targets and skip shadow updates during capture. The old 512-pixel Ultra probe was reduced to 256 to reduce spikes. No hardware ray tracing is used.
- **Visibility.** The previous scene submitted complete tree populations to the GPU, along with expensive distant cars. Trackside batches now compact visible instances by distance and use a 10% outward hysteresis band. Nearby trees retain the original meshes. Middle and far trees use three and two intersecting planes with baked views. Rail, post, lamp, tower, gantry and animal details fall away with distance. Opponents use the original full model nearby and two reduced index buffers farther away. Nitro pickups and opponent physics are independent of scenery density. The sky and sun now fit short camera ranges. Both gravel shoulders face upward.
- **Assets and effects.** The garage formerly loaded every model and synchronously read thumbnails back from the GPU. It now uses baked previews, loads the selected car on demand and prepares the grid at Connect. Loading and race start share promises. Original static meshes are batched by material, with shared attributes across detail levels. In testing, Sputnik Sport went from 117,573 to 24,396 and 6,382 triangles across its three levels. The CPU cache holds at most five cars. Unselected GPU resources are released on menu return. Contact shadows, light sprites and particle pools are shared. Exhaust gradients, softer tyre smoke, brake feedback, fog and weather lighting respond to quality. The shader clamps interpolated plume values to prevent dark bloom artifacts at MSAA edges.
- **Race timing.** The former variable last substep is gone. A 90 Hz accumulator clamps incoming time to 125 ms, limits catch-up to 12 steps and resets at pauses. Input is sampled before frame limiting. HUD and minimap updates run at most about 25 times per second, rank about five times per second, and unchanged text is skipped. Track positioning reuses scratch vectors and the minimap caches its route.
- **Diagnostics and recovery.** The monitor reports recent and rolling FPS, inverse P99 frame time as a 1% low estimate, interval, CPU draw work, recent valid asynchronous GPU timings, resource counts, draw calls, triangles, internal resolution, DPR, profile, adaptation level, connection and round-trip estimate. Green, amber and red reflect rolling FPS relative to target. Unsupported measurements show N/A. Context loss pauses play and releases stale handles before rebuilding targets on restoration.
- **Phone.** The original controller sent unchanged packets every 40 ms and dropped touch changes during an in-flight request. Input transitions now send immediately or replace the pending state, tilt samples coalesce at up to 40 Hz, and idle heartbeats run near 5 Hz. At 350 ms inputs go neutral. After one second without input a phone-controlled race pauses. A closed WebRTC channel or failed relay stream clears inputs immediately. The phone can pause, resume and display speed and nitro. Telemetry is capped at 5 Hz. LAN latency is the phone-to-relay HTTP round trip. WebRTC estimates include the telemetry echo interval. Neither is a touch-to-display measurement.

## Verification and limitations

| Scenario | Result |
|---|---|
| Chrome on macOS, WebGL 2, local files and loopback HTTP | Startup, all four manual tiers, Auto Detect, saved 144 FPS setting, adaptive toggle and reset verified |
| All five cars, rapid switching, four AI opponents | Verified. The selection test ended without GL errors |
| Day, Sunset, Night, Fog, Thunderstorm | Rendered. Checked wet surfaces, headlights, high speed, boost and a forced AI collision |
| Replay and return home | Seven consecutive Low restarts held at 112 geometries and 55 textures. Also checked finish by moving the car near the line, replay and menu return |
| Resize, fullscreen and tab inactivity | Checked 1280 × 720 and 375 × 740 layouts, browser fullscreen, automatic pause and unchanged elapsed time across a tab switch |
| WebGL loss and recovery | Simulated with WEBGL_lose_context. Race paused, restored and resumed with no post-restore GL errors |
| Controller | Two visible Chrome windows on loopback verified QR generation, PIN link, synthetic orientation, recenter, braking, boost, telemetry, pause, disconnect, reconnect and explicit resume |
| Physics and adaptive logic | Node tests matched movement at simulated 30, 60, 90, 120 and 144 Hz, and checked bounded catch-up, malformed storage, thresholds and adjustment order |

**Untested.** Physical phones, camera scanning, actual motion permission and sensors, mobile touch hardware, LAN HTTPS, public PeerJS signaling, WAN reconnection, Safari, Firefox, Edge, Windows, Android, iOS, low-end GPUs, high-refresh hardware and a live Vercel deployment remain unverified. No long endurance run, complete unassisted race, thermal test or memory profiler trace was performed. Seven restarts provide a bounded resource check only. The game requires WebGL 2. GPU timing and some effects depend on extensions. Distant foliage and vehicle simplification can be visible. Live reflections are periodically sampled, and screen-space depth shading can miss off-camera detail. A display capped at target without GPU timing may hold a reduced tier until the next race.

## Run and test locally

1. From the repository root run `node --test tests/regression.cjs` with a recent Node installation. No package installation is required. The tests use the bundled engine and simulate frame timestamps.
2. Open `raftaar.game/index.html` for keyboard-only play. For phone controls run `cd raftaar.game` and `python3 server.py --http` (Windows `py server.py --http`). Use the printed loopback address. For tilt use `python3 server.py --https` with OpenSSL and trust only the local certificate you generated. Connect both devices to the same Wi-Fi.
3. Choose laps, car and weather. Open Graphics Settings, run Auto Detect, then enable Performance Monitor and apply. Start a race. Use A/D or arrows, S or Down to brake and Space or Up after collecting five bottles. Escape pauses. Check the phone status, leave the controller page and reconnect before resuming.
4. To repeat the render comparison, open a fresh home screen at the desired viewport and run [tests/benchmark.js](tests/benchmark.js) in the browser developer console. Keep the game visible. It starts test races and reports per-view results, then returns home. For matched two-session testing use Low/Medium and High/Ultra separately by narrowing the preset list in the test. Normal game randomness and machine load will vary the figures.

## Redeploy to Vercel

1. Commit the complete game folder, including the new previews and performance script. In the connected Vercel project's [build settings](https://vercel.com/docs/builds/configure-a-build), set the Root Directory to `raftaar.game` inside this repository. Choose **Other**. Leave the build command empty and serve the project root as static output. A static export needs only `index.html`, `phone.html`, `assets/`, `css/`, `js/` and `vendor/`. Keep local certificates, Python, source GLBs and desktop launchers out of the public output.
2. Push the changes to a preview branch. Open the preview over HTTPS, verify that `assets/previews/trees.js`, the five PNGs, car scripts and `js/game/performance.js` load, then test both game and phone links. Preview access controls must also allow the phone to open the page.
3. Merge the tested commit into the configured production branch and verify the production URL. For an existing commit, use the relevant deployment's **Redeploy** action in [Vercel Deployments](https://vercel.com/docs/deployments/managing-deployments). Redeploying an old commit will not include local edits.
4. Static HTTPS uses the existing PeerJS/WebRTC path. It needs access to jsDelivr, signaling and a network that allows WebRTC. The Python relay is for local play. No production deployment was made.

## File inventory

| Files | Responsibility |
|---|---|
| `README.md`, `PERFORMANCE.md`, `raftaar.game/README.txt` | Player guidance, measurements and deployment |
| `tests/benchmark.js`, `tests/regression.cjs` | Browser comparison and deterministic checks |
| `raftaar.game/index.html`, `css/style.css` | Graphics panel, load status, HUD and monitor |
| `js/game/config.js`, `graphics.js`, `performance.js` | Profiles, validation, renderer, timers, adaptation and context recovery |
| `js/game/world.js`, `assets.js`, `effects.js` | Instancing, LOD, car cache, lighting details and particles |
| `js/game/main.js`, `hud.js` | Simulation, benchmark, controls, menus and HUD |
| `assets/previews/car0.png` through `car4.png`, `assets/previews/trees.js` | Views rendered from the supplied models |
| `phone.html`, `js/pair.js`, `server.py` | Phone UI, input transport, telemetry and the local asset allowlist |
| `.vercelignore` | Local-only file exclusions |

Game-relative paths above are inside `raftaar.game/`. The bundled engine and original models were preserved.
