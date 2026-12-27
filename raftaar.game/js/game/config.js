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
    "Ford Mustang GT3",
    "BMW M4 GT3 Evo",
    "Porsche Mission S GT3",
    "BMW M4 Widebody Modified",
    "2023 Porsche Mission X Concept",
  ];

  // [skyTint, fogColor, sunColor, sunPower, hemiIntensity, envIntensity, fogFar, cssGradient]
  R.WEATHER_MODES = {
    Day: [0xffffff, 0xbcd2e2, 0xfff3d8, 3.5, 1.72, 1.6, 460, "#3994d4,#e8edec"],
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
    Fog: [
      0xb2c1cd,
      0xb5c5cf,
      0xffefdf,
      1.45,
      1.75,
      1.1,
      118,
      "#687f90,#d4e1e8",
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

  // Profile data is separate from player overrides and transient race tuning.
  R.profiles = {
    Low: {
      label: "Performance",
      dpr: 1,
      pixels: 1300000,
      target: 60,
      near: 26,
      mid: 70,
      exposure: 1.02,
      glow: 0.15,
      threshold: 1,
      grade: 0.32,
    },
    Medium: {
      label: "Balanced",
      dpr: 1.25,
      pixels: 2100000,
      target: 50,
      near: 42,
      mid: 115,
      exposure: 1.06,
      glow: 0.18,
      threshold: 1.12,
      grade: 0.58,
    },
    High: {
      label: "Realistic",
      dpr: 1.5,
      pixels: 3700000,
      target: 60,
      near: 64,
      mid: 170,
      exposure: 0.91,
      glow: 0.14,
      threshold: 1.42,
      grade: 0.62,
      realistic: true,
      probeInterval: 1000,
      particleDensity: 0.75,
      sceneryDensity: 0.8,
    },
    Ultra: {
      label: "Cinematic",
      dpr: 1.75,
      pixels: 5200000,
      target: 60,
      near: 90,
      mid: 230,
      exposure: 1.04,
      glow: 0.28,
      threshold: 1.18,
      grade: 0.84,
      realistic: true,
      probeInterval: 650,
      particleDensity: 1,
      sceneryDensity: 1,
    },
  };

  function preset(
    profile,
    resolutionScale,
    fpsLimit,
    reflectionQuality,
    antiAliasing,
  ) {
    const low = profile === "Low";
    return {
      profile,
      resolutionScale,
      fpsLimit,
      reflectionQuality,
      antiAliasing,
      shadowQuality: low ? "Off" : profile,
      textureQuality: profile,
      particleQuality: profile,
      envDetail: profile,
      renderDistance: profile,
      weatherEffects: true,
      cameraShake: !low,
      bloom: !low,
      motionBlur: profile === "Ultra",
      ao: profile === "Ultra",
      adaptive: true,
    };
  }

  R.GRAPHICS_PRESETS = {
    Low: preset("Low", 60, 60, "Off", "Off"),
    Medium: preset("Medium", 80, 60, "Low", "FXAA"),
    High: {
      ...preset("High", 100, 0, "High", "FXAA"),
      cameraResponse: "Balanced",
      speedFov: true,
    },
    Ultra: preset("Ultra", 120, 0, "High", "MSAA"),
  };

  R.GRAPHICS_TABLES = {
    shadow: {
      Off: { enabled: false, size: 0, radius: 0, type: "PCF" },
      Low: { enabled: true, size: 512, radius: 0.8, type: "Basic" },
      Medium: { enabled: true, size: 1024, radius: 1.2, type: "PCF" },
      High: { enabled: true, size: 2048, radius: 2.0, type: "PCFSoft" },
      Ultra: { enabled: true, size: 4096, radius: 2.9, type: "PCFSoft" },
    },
    texture: {
      Low: { size: 256, anisotropy: 2, mipmaps: true },
      Medium: { size: 1024, anisotropy: 8, mipmaps: true },
      High: { size: 1024, anisotropy: 8, mipmaps: true },
      Ultra: { size: 2048, anisotropy: 16, mipmaps: true },
    },
    reflection: {
      Off: { mode: "none", cubeSize: 0, interval: 0, envScale: 0.25 },
      Low: { mode: "sky", cubeSize: 0, interval: 0, envScale: 0.85 },
      Medium: { mode: "live", cubeSize: 128, interval: 1100, envScale: 1.04 },
      High: { mode: "live", cubeSize: 256, interval: 650, envScale: 1.22 },
    },
    particle: {
      Low: { fxScale: 0.2, dust: false, rainCount: 380 },
      Medium: { fxScale: 0.6, dust: true, rainCount: 1000 },
      High: { fxScale: 1.2, dust: true, rainCount: 2200 },
      Ultra: { fxScale: 1.65, dust: true, rainCount: 4200 },
    },
    env: {
      Low: {
        treeRatio: 0.35,
        towerRatio: 0.42,
        mountains: false,
        lampGlows: false,
        animalDist: 45,
        headlights: false,
        cameraRoll: 0.008,
      },
      Medium: {
        treeRatio: 0.68,
        towerRatio: 0.75,
        mountains: true,
        lampGlows: true,
        animalDist: 85,
        headlights: true,
        cameraRoll: 0.018,
      },
      High: {
        treeRatio: 0.88,
        towerRatio: 0.9,
        mountains: true,
        lampGlows: true,
        animalDist: 155,
        headlights: true,
        cameraRoll: 0.028,
      },
      Ultra: {
        treeRatio: 1,
        towerRatio: 1,
        mountains: true,
        lampGlows: true,
        animalDist: 185,
        headlights: true,
        cameraRoll: 0.03,
      },
    },
    distance: {
      Low: { camFar: 420, fogScale: 0.6 },
      Medium: { camFar: 880, fogScale: 0.9 },
      High: { camFar: 1250, fogScale: 1.16 },
      Ultra: { camFar: 1600, fogScale: 1.4 },
    },
  };

  R.DEFAULT_GRAPHICS_PRESET = "Medium";
  R.GRAPHICS_STORAGE_KEY = "raftaar.graphics.v2";

  R.cloneSettings = (s) => ({ ...s });

  R.detectPresetName = (settings) => {
    for (const [name, preset] of Object.entries(R.GRAPHICS_PRESETS)) {
      let match = true;
      for (const k of Object.keys(preset)) {
        if (
          !["adaptive", "cameraResponse", "speedFov"].includes(k) &&
          settings[k] !== preset[k]
        ) {
          match = false;
          break;
        }
      }
      if (match) return name;
    }
    return "Custom";
  };

  R.sanitizeSettings = (raw) => {
    const base = R.cloneSettings(R.GRAPHICS_PRESETS[R.DEFAULT_GRAPHICS_PRESET]);
    if (!raw || typeof raw !== "object") return base;
    if (
      typeof raw.profile === "string" &&
      Object.hasOwn(R.profiles, raw.profile)
    ) {
      Object.assign(base, R.GRAPHICS_PRESETS[raw.profile]);
    }
    const scale = raw.resolutionScale;
    if (Number.isFinite(scale)) {
      base.resolutionScale =
        Math.round(Math.max(50, Math.min(150, scale)) / 5) * 5;
    }
    if ([0, 30, 60, 90, 120, 144].includes(raw.fpsLimit)) {
      base.fpsLimit = Number(raw.fpsLimit);
    }
    for (const [key, table] of [
      ["shadowQuality", R.GRAPHICS_TABLES.shadow],
      ["textureQuality", R.GRAPHICS_TABLES.texture],
      ["reflectionQuality", R.GRAPHICS_TABLES.reflection],
      ["particleQuality", R.GRAPHICS_TABLES.particle],
      ["envDetail", R.GRAPHICS_TABLES.env],
      ["renderDistance", R.GRAPHICS_TABLES.distance],
    ]) {
      if (typeof raw[key] === "string" && Object.hasOwn(table, raw[key]))
        base[key] = raw[key];
    }
    if (["Off", "FXAA", "MSAA"].includes(raw.antiAliasing)) {
      base.antiAliasing = raw.antiAliasing;
    }
    for (const boolKey of [
      "bloom",
      "motionBlur",
      "weatherEffects",
      "cameraShake",
      "adaptive",
      "ao",
    ]) {
      if (typeof raw[boolKey] === "boolean") base[boolKey] = raw[boolKey];
    }
    if (base.profile === "High") {
      if (["Smooth", "Balanced", "Direct"].includes(raw.cameraResponse))
        base.cameraResponse = raw.cameraResponse;
      if (typeof raw.speedFov === "boolean") base.speedFov = raw.speedFov;
    }
    return base;
  };

  function loadStoredGraphics() {
    let settings = R.cloneSettings(
      R.GRAPHICS_PRESETS[R.DEFAULT_GRAPHICS_PRESET],
    );
    let perfOverlay = false;
    try {
      const v2 = localStorage.getItem(R.GRAPHICS_STORAGE_KEY);
      if (v2) {
        const parsed = JSON.parse(v2);
        const stored = parsed?.settings;
        if (stored && !stored.profile) {
          // Migrate the old four presets without discarding customized values.
          const profile = Object.keys(R.profiles).find(
            (name) =>
              R.GRAPHICS_PRESETS[name].resolutionScale ===
              stored.resolutionScale,
          );
          if (profile) stored.profile = profile;
        }
        if (
          stored?.profile === "High" &&
          !("cameraResponse" in stored) &&
          stored.reflectionQuality === "Medium" &&
          Object.entries(R.GRAPHICS_PRESETS.High).every(
            ([key, v]) =>
              [
                "cameraResponse",
                "speedFov",
                "adaptive",
                "reflectionQuality",
              ].includes(key) || stored[key] === v,
          )
        ) {
          stored.reflectionQuality = "High";
        }
        settings = R.sanitizeSettings(stored);
        perfOverlay = parsed.perfOverlay === true;
      } else {
        const legacy = localStorage.getItem("raftaar.graphics");
        if (legacy === "Normal") {
          settings = R.cloneSettings(R.GRAPHICS_PRESETS.Medium);
        } else if (legacy && Object.hasOwn(R.profiles, legacy)) {
          settings = R.cloneSettings(R.GRAPHICS_PRESETS[legacy]);
        }
      }
    } catch {}
    return {
      settings,
      presetName: R.detectPresetName(settings),
      perfOverlay,
    };
  }

  R.saveGraphics = (settings, perfOverlay) => {
    try {
      localStorage.setItem(
        R.GRAPHICS_STORAGE_KEY,
        JSON.stringify({
          settings,
          perfOverlay: perfOverlay === true,
        }),
      );
      return true;
    } catch {
      return false;
    }
  };

  const initialGfx = loadStoredGraphics();

  R.state = {
    lapsTarget: 3,
    page: "home",
    body: null,
    selectedCar: 0,
    weather: "Sunset",
    graphicsSettings: initialGfx.settings,
    graphicsPreset: initialGfx.presetName,
    perfOverlay: initialGfx.perfOverlay,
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
    wetness: 0,
    targetWetness: 0,
    countdown: 0,
    needsRender: false,
    benchmarking: false,
  };

  let tuning;
  R.getActiveTuning = () => tuning;
  R.setTuning = (s, level = 0) => {
    const table = R.GRAPHICS_TABLES;
    const profile = R.profiles[s.profile];
    const particle = table.particle[s.particleQuality];
    const env = table.env[s.envDetail];
    const realistic = profile.realistic === true;
    const density =
      (level >= 4 ? 0.55 : 1) *
      (realistic && s.particleQuality === "High" ? profile.particleDensity : 1);
    const interval =
      realistic && s.reflectionQuality === "High"
        ? profile.probeInterval
        : table.reflection[s.reflectionQuality].interval;
    const post = level < 8;
    tuning = {
      profile,
      realistic,
      level,
      settings: s,
      target: Math.min(s.fpsLimit || Infinity, profile.target),
      scale: Math.max(
        0.5,
        (s.resolutionScale / 100) * (1 - Math.min(level, 3) * 0.08),
      ),
      shadow: table.shadow[s.shadowQuality],
      texture: table.texture[s.textureQuality],
      reflection: table.reflection[s.reflectionQuality],
      reflectionInterval: interval * (level >= 5 ? 3 : 1),
      shadowStride: level >= 6 ? 3 : 1,
      particle: {
        ...particle,
        fxScale: particle.fxScale * density,
        rainCount: Math.floor(particle.rainCount * density),
      },
      env:
        realistic && s.envDetail === "High"
          ? {
              ...env,
              treeRatio: profile.sceneryDensity,
              towerRatio: profile.sceneryDensity,
              cameraRoll: 0.014,
            }
          : env,
      detail: level >= 9 ? 0.7 : 1,
      distance: table.distance[s.renderDistance],
      range: level >= 7 ? 0.8 : 1,
      bloomStrength: post && s.bloom ? profile.glow : 0,
      bloomThreshold: profile.threshold,
      motionBlur: post && s.motionBlur,
      ao: post && s.ao,
    };
    return tuning;
  };
  R.setTuning(initialGfx.settings);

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

  const trackU = (d) => (((d / R.LEN) % 1) + 1) % 1;
  const tangent = new T.Vector3();
  R.heading = (d) => {
    track.getTangentAt(trackU(d), tangent);
    return Math.atan2(-tangent.x, -tangent.z);
  };
  R.trackPoint = (d, x, p, t = tangent) => {
    const u = trackU(d);
    track.getPointAt(u, p);
    track.getTangentAt(u, t);
    p.x -= t.z * x;
    p.z += t.x * x;
    return p;
  };
  R.at = (d, x) => {
    const t = new T.Vector3();
    const p = R.trackPoint(d, x, new T.Vector3(), t);
    return { p, h: Math.atan2(-t.x, -t.z), t };
  };
  R.place = (o, d, x, turn = 0) => {
    R.trackPoint(d, x, o.position);
    o.rotation.y = Math.atan2(-tangent.x, -tangent.z) - turn;
  };
})();
