"use strict";

(() => {
  const R = (window.Raftaar = window.Raftaar || {});

  R.$ = (id) => document.getElementById(id);
  R.clamp = (v, a) => Math.max(-a, Math.min(a, v));
  R.ord = (n) => n + (["", "st", "nd", "rd"][n] || "th");

  R.formatTime = (seconds) => {
    const cs = Math.round(Math.max(0, seconds) * 100);
    return (
      Math.floor(cs / 6000) +
      ":" +
      ((cs % 6000) / 100).toFixed(2).padStart(5, "0")
    );
  };

  R.decodeB64Bytes = (b64) => {
    const s = atob(b64);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  };

  R.CONSTANTS = {
    MAX_SPEED: 62,
    CAR_LEN: 4.8,
    CAR_WID: 2.2,
    ROAD_LIM: 10.95,
    MIN_SPEED: 2.0,
    CRASH_TIME: 2.5,
    IMMUNE_TIME: 1.0,
    PAIR_CD: 0.28,
    NITRO_COUNT: 20,
    NITRO_MAX: 5,
  };

  R.CARS = [
    "Hyper GT",
    "Mister Beef",
    "Fast Charger",
    "Sputnik Sport",
    "Wings of Freedom",
  ];

  // [skyTint, fogColor, sunColor, sunPower, hemiIntensity, envIntensity, fogFar, cssGradient]
  R.WEATHER_MODES = {
    Day: [
      0xffffff,
      0xbcd2e2,
      0xfff3d8,
      3.5,
      1.72,
      1.6,
      460,
      "#3994d4,#e8edec",
    ],
    Sunset: [
      0xffb57e,
      0xd19b82,
      0xff9045,
      5.0,
      1.28,
      1.55,
      380,
      "#5a4c86,#ff875a",
    ],
    Night: [
      0x26335c,
      0x17213b,
      0x9aafff,
      0.68,
      0.58,
      0.85,
      270,
      "#101b39,#53769c",
    ],
    Thunderstorm: [
      0x858c95,
      0x778893,
      0xcbdeff,
      1.1,
      1.25,
      1.45,
      190,
      "#283643,#95a0a8",
    ],
  };

  R.GRAPHICS_PRESETS = {
    Low: {
      pixelRatio: 0.75,
      shadows: false,
      shadowSize: 0,
      shadowRadius: 0,
      exposure: 1.02,
      liveEnv: false,
      envSize: 0,
      envInterval: 2000,
      envScale: 0.8,
      anisotropy: 1,
      treeRatio: 0.42,
      rainCount: 450,
      fogScale: 0.72,
      animalDist: 55,
      mountains: false,
      headlights: false,
      fxScale: 0.45,
      cameraRoll: 0.008,
    },
    Normal: {
      pixelRatio: 1.0,
      shadows: true,
      shadowSize: 1024,
      shadowRadius: 1.1,
      exposure: 1.06,
      liveEnv: false,
      envSize: 0,
      envInterval: 2000,
      envScale: 0.92,
      anisotropy: 2,
      treeRatio: 0.68,
      rainCount: 950,
      fogScale: 0.88,
      animalDist: 85,
      mountains: true,
      headlights: true,
      fxScale: 0.75,
      cameraRoll: 0.018,
    },
    High: {
      pixelRatio: 1.5,
      shadows: true,
      shadowSize: 2048,
      shadowRadius: 2.0,
      exposure: 1.1,
      liveEnv: true,
      envSize: 256,
      envInterval: 950,
      envScale: 1.04,
      anisotropy: 4,
      treeRatio: 1.0,
      rainCount: 1500,
      fogScale: 1.05,
      animalDist: 115,
      mountains: true,
      headlights: true,
      fxScale: 1.0,
      cameraRoll: 0.026,
    },
    Ultra: {
      pixelRatio: 2.0,
      shadows: true,
      shadowSize: 4096,
      shadowRadius: 2.8,
      exposure: 1.14,
      liveEnv: true,
      envSize: 512,
      envInterval: 380,
      envScale: 1.2,
      anisotropy: 8,
      treeRatio: 1.0,
      rainCount: 2400,
      fogScale: 1.28,
      animalDist: 165,
      mountains: true,
      headlights: true,
      fxScale: 1.3,
      cameraRoll: 0.032,
    },
  };

  let savedGraphics = "High";
  try {
    const raw = localStorage.getItem("raftaar.graphics");
    if (raw && R.GRAPHICS_PRESETS[raw]) savedGraphics = raw;
  } catch {}

  R.state = {
    lapsTarget: 3,
    page: "home",
    body: null,
    selectedCar: 0,
    weather: "Sunset",
    graphics: savedGraphics,
    paused: false,
    me: null,
    opponents: [],
    laps: [],
    elapsed: 0,
    steer: 0,
    cameraX: 0,
    lapStart: 0,
    shake: 0,
    flash: 0,
    countdown: 0,
    needsRender: false,
  };

  R.showNotice = (msg) => {
    const el = R.$("error");
    if (el) el.textContent = msg;
    const notice = R.$("notice");
    if (notice) {
      notice.textContent = msg;
      notice.hidden = !msg;
    }
  };

  // Closed racing circuit spline.
  // Set arcLengthDivisions and updateArcLengths() BEFORE caching LEN so
  // getLength(), getPointAt(u), and wrappedDiff() share the exact same table.
  const track = new T.CatmullRomCurve3(
    [
      [0, 0],
      [0, -160],
      [70, -250],
      [180, -220],
      [170, -110],
      [260, -40],
      [240, 80],
      [130, 70],
      [90, 140],
      [10, 110],
    ].map((p) => new T.Vector3(p[0] * 1.3, 0, p[1] * 1.3)),
    true,
  );
  track.arcLengthDivisions = 1800;
  track.updateArcLengths();

  R.track = track;
  R.LEN = track.getLength();

  R.wrappedDiff = (a, b) => {
    let d = (a - b) % R.LEN;
    if (d > R.LEN * 0.5) d -= R.LEN;
    if (d < -R.LEN * 0.5) d += R.LEN;
    return d;
  };

  R.at = (d, x) => {
    const u = (((d / R.LEN) % 1) + 1) % 1;
    const p = track.getPointAt(u);
    const t = track.getTangentAt(u);
    p.x -= t.z * x;
    p.z += t.x * x;
    return { p, h: Math.atan2(-t.x, -t.z), t };
  };

  R.place = (o, d, x, turn = 0) => {
    const q = R.at(d, x);
    o.position.copy(q.p);
    o.rotation.y = q.h - turn;
  };
})();
