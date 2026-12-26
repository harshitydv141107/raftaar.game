// No DOM or GPU needed. Exercise the real simulation and tuning functions.
const assert = require("node:assert/strict");
const test = require("node:test");
const elements = {};
const noop = () => {};
global.window = global;
Object.defineProperty(global, "localStorage", {
  value: { getItem: () => "{malformed" },
});
global.document = { getElementById: (id) => (elements[id] ??= {}) };
require("../raftaar.game/vendor/engine.js");
require("../raftaar.game/js/game/config.js");
const R = window.Raftaar;
const S = R.state;
let frame;
global.requestAnimationFrame = (fn) => (frame = fn);
global.readPhone = () => ({});
Object.assign(R, {
  renderer: {
    getContext: () => ({ getExtension: () => null }),
    info: {},
    domElement: { addEventListener: noop },
  },
  scene: { remove: noop },
  keys: new Set(),
  cans: [],
  createCar: () => ({}),
  loadGrid: async () => {},
  write: noop,
  show: (page) => (S.page = page),
  updateHUD: noop,
  initAudio: noop,
  setEngine: noop,
  beep: noop,
  crashSound: noop,
  spawnSparks: noop,
  spawnSmoke: noop,
  spawnDust: noop,
  stepCrashFX: noop,
  resetCrashFX: noop,
  adapt: (level) => R.setTuning(S.graphicsSettings, level),
});
require("../raftaar.game/js/game/performance.js");
require("../raftaar.game/js/game/main.js");

test("Medium default, malformed storage and cap validation", () => {
  assert.equal(S.graphicsPreset, "Medium");
  const s = R.sanitizeSettings({
    textureQuality: "__proto__",
    shadowQuality: "constructor",
    resolutionScale: NaN,
    adaptive: "false",
    fpsLimit: 87,
  });
  assert.deepEqual(s, R.GRAPHICS_PRESETS.Medium);
  for (const fpsLimit of [0, 30, 60, 90, 120, 144])
    assert.equal(R.sanitizeSettings({ fpsLimit }).fpsLimit, fpsLimit);
  for (const [name, preset] of Object.entries(R.GRAPHICS_PRESETS)) {
    assert.equal(R.detectPresetName(R.sanitizeSettings(preset)), name);
  }
});

test("rolling average, slow frames and hysteresis", () => {
  S.page = "race";
  S.elapsed = 10;
  S.graphicsSettings = { ...R.GRAPHICS_PRESETS.Ultra };
  R.adapt(0);
  let now = 10;
  const simulate = (frames, ms) => {
    for (let i = 0; i < frames; i++) R.performance.sample((now += ms));
  };
  simulate(52, 40);
  assert.equal(R.getActiveTuning().level, 1);
  simulate(40, 40);
  assert.equal(R.getActiveTuning().level, 1);
  simulate(700, 10);
  assert.equal(R.getActiveTuning().level, 0);
  assert.deepEqual(S.graphicsSettings, R.GRAPHICS_PRESETS.Ultra);
  S.graphicsSettings.adaptive = false;
  simulate(400, 50);
  assert.equal(R.getActiveTuning().level, 0);
  const stats = R.performance.stats([
    ...Array(95).fill(10),
    ...Array(5).fill(40),
  ]);
  assert.equal(stats.p95, 10);
  assert.equal(stats.low, 25);
  assert.equal(stats.avgMs, 11.5);
});

test("adaptive changes occur in cost order, with a floor", () => {
  const levels = Array.from({ length: 10 }, (_, i) =>
    R.setTuning(R.GRAPHICS_PRESETS.Ultra, i),
  );
  assert.ok(levels[3].scale < levels[0].scale);
  assert.ok(levels[4].particle.rainCount < levels[3].particle.rainCount);
  assert.ok(levels[5].reflectionInterval > levels[4].reflectionInterval);
  assert.ok(levels[6].shadowStride > levels[5].shadowStride);
  assert.ok(levels[7].range < levels[6].range);
  assert.equal(levels[8].bloomStrength, 0);
  assert.ok(levels[9].detail < levels[8].detail);
  assert.equal(R.setTuning(R.GRAPHICS_PRESETS.Low, 9).scale, 0.5);
});

test("same movement at different refresh rates and bounded catch-up", async () => {
  let expected;
  for (const hz of [30, 60, 90, 120, 144]) {
    S.graphicsSettings = { ...R.GRAPHICS_PRESETS.Medium, fpsLimit: hz };
    await elements.start.onclick();
    for (let i = 0; i <= hz * 8; i++) frame(100 + (i * 1000) / hz);
    const result = [
      S.elapsed,
      S.me.s,
      S.me.d,
      S.me.x,
      ...S.opponents.map((o) => o.d),
    ];
    if (expected) assert.deepEqual(result, expected);
    expected = result;
    const before = S.elapsed;
    frame(1e6);
    assert.ok(S.elapsed - before <= 12 / 90 + 1e-9);
    assert.ok(Math.abs(before - 5) < 1e-8);
  }
});
