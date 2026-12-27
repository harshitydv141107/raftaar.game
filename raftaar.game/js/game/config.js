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

  // Deterministic seeded PRNG (Mulberry32) for reproducible procedural generation
  R.createRng = (seed = 1337) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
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

  R.GRAPHICS_PRESET_META = {
    Low: {
      label: "LOW",
      subtitle: "Maximum Performance",
      description:
        "~60% resolution, no shadows or real-time reflections, reduced foliage and particles for integrated GPUs.",
      impact: "Low GPU",
      impactLevel: 1,
    },
    Medium: {
      label: "MEDIUM",
      subtitle: "Balanced Experience",
      description:
        "~80% resolution, basic shadows, simple reflections, FXAA, subtle bloom, and balanced world detail.",
      impact: "Moderate GPU",
      impactLevel: 2,
    },
    High: {
      label: "HIGH",
      subtitle: "Enhanced Visual Quality",
      description:
        "Full native resolution, crisp soft shadows, live reflections, bloom, rich weather, and high detail.",
      impact: "High GPU",
      impactLevel: 3,
    },
    Ultra: {
      label: "ULTRA",
      subtitle: "Maximum Visual Quality",
      description:
        "120% supersampling, 4K soft shadows, 512px live reflections, MSAA, bloom, motion blur, and full FX.",
      impact: "Very High GPU",
      impactLevel: 4,
    },
  };

  R.GRAPHICS_PRESETS = {
    Low: {
      resolutionScale: 60,
      fpsLimit: 60,
      shadowQuality: "Off",
      textureQuality: "Low",
      reflectionQuality: "Off",
      antiAliasing: "Off",
      bloom: false,
      motionBlur: false,
      particleQuality: "Low",
      envDetail: "Low",
      weatherEffects: false,
      renderDistance: "Low",
      cameraShake: false,
    },
    Medium: {
      resolutionScale: 80,
      fpsLimit: 60,
      shadowQuality: "Medium",
      textureQuality: "Medium",
      reflectionQuality: "Low",
      antiAliasing: "FXAA",
      bloom: true,
      motionBlur: false,
      particleQuality: "Medium",
      envDetail: "Medium",
      weatherEffects: true,
      renderDistance: "Medium",
      cameraShake: true,
    },
    High: {
      resolutionScale: 100,
      fpsLimit: 0,
      shadowQuality: "High",
      textureQuality: "High",
      reflectionQuality: "Medium",
      antiAliasing: "FXAA",
      bloom: true,
      motionBlur: false,
      particleQuality: "High",
      envDetail: "High",
      weatherEffects: true,
      renderDistance: "High",
      cameraShake: true,
    },
    Ultra: {
      resolutionScale: 120,
      fpsLimit: 0,
      shadowQuality: "Ultra",
      textureQuality: "High",
      reflectionQuality: "High",
      antiAliasing: "MSAA",
      bloom: true,
      motionBlur: true,
      particleQuality: "High",
      envDetail: "High",
      weatherEffects: true,
      renderDistance: "High",
      cameraShake: true,
    },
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
      Low: { size: 256, anisotropy: 1, mipmaps: false },
      Medium: { size: 512, anisotropy: 4, mipmaps: true },
      High: { size: 1024, anisotropy: 8, mipmaps: true },
    },
    reflection: {
      Off: { mode: "none", cubeSize: 0, interval: 0, envScale: 0.25 },
      Low: { mode: "sky", cubeSize: 0, interval: 0, envScale: 0.85 },
      Medium: { mode: "live", cubeSize: 128, interval: 1100, envScale: 1.04 },
      High: { mode: "live", cubeSize: 256, interval: 420, envScale: 1.22 },
    },
    particle: {
      Low: { fxScale: 0.2, dust: false, rainCount: 380 },
      Medium: { fxScale: 0.6, dust: true, rainCount: 1000 },
      High: { fxScale: 1.2, dust: true, rainCount: 2400 },
    },
    env: {
      Low: {
        treeRatio: 0.35,
        towerRatio: 0.42,
        shrubRatio: 0.0,
        chevronRatio: 0.4,
        mountains: false,
        lampGlows: false,
        volumetrics: "Off",
        wetRipples: false,
        grandstands: false,
        animalDist: 45,
        headlights: false,
        cameraRoll: 0.008,
      },
      Medium: {
        treeRatio: 0.68,
        towerRatio: 0.75,
        shrubRatio: 0.45,
        chevronRatio: 0.75,
        mountains: true,
        lampGlows: true,
        volumetrics: "Low",
        wetRipples: true,
        grandstands: true,
        animalDist: 85,
        headlights: true,
        cameraRoll: 0.018,
      },
      High: {
        treeRatio: 1.0,
        towerRatio: 1.0,
        shrubRatio: 1.0,
        chevronRatio: 1.0,
        mountains: true,
        lampGlows: true,
        volumetrics: "High",
        wetRipples: true,
        grandstands: true,
        animalDist: 155,
        headlights: true,
        cameraRoll: 0.028,
      },
    },
    distance: {
      Low: { camFar: 420, fogScale: 0.6 },
      Medium: { camFar: 880, fogScale: 0.9 },
      High: { camFar: 1600, fogScale: 1.26 },
    },
  };

  R.DEFAULT_GRAPHICS_PRESET = "High";
  R.GRAPHICS_STORAGE_KEY = "raftaar.graphics.v2";

  R.cloneSettings = (s) => ({ ...s });

  R.detectPresetName = (settings) => {
    for (const [name, preset] of Object.entries(R.GRAPHICS_PRESETS)) {
      let match = true;
      for (const k of Object.keys(preset)) {
        if (settings[k] !== preset[k]) {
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
    const scale = Number(raw.resolutionScale);
    if (Number.isFinite(scale)) {
      base.resolutionScale = Math.round(Math.max(50, Math.min(150, scale)) / 5) * 5;
    }
    if ([0, 30, 60, 120].includes(Number(raw.fpsLimit))) {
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
      if (raw[key] && table[raw[key]]) base[key] = raw[key];
    }
    if (["Off", "FXAA", "MSAA"].includes(raw.antiAliasing)) {
      base.antiAliasing = raw.antiAliasing;
    }
    for (const boolKey of ["bloom", "motionBlur", "weatherEffects", "cameraShake"]) {
      if (typeof raw[boolKey] === "boolean") base[boolKey] = raw[boolKey];
    }
    return base;
  };

  function loadStoredGraphics() {
    let settings = R.cloneSettings(R.GRAPHICS_PRESETS[R.DEFAULT_GRAPHICS_PRESET]);
    let perfOverlay = false;
    try {
      const v2 = localStorage.getItem(R.GRAPHICS_STORAGE_KEY);
      if (v2) {
        const parsed = JSON.parse(v2);
        settings = R.sanitizeSettings(parsed.settings);
        perfOverlay = parsed.perfOverlay === true;
      } else {
        const legacy = localStorage.getItem("raftaar.graphics");
        if (legacy === "Normal") {
          settings = R.cloneSettings(R.GRAPHICS_PRESETS.Medium);
        } else if (legacy && R.GRAPHICS_PRESETS[legacy]) {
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
    } catch {}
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

  R.getActiveTuning = () => {
    const s = R.state.graphicsSettings;
    const isUltra = R.state.graphicsPreset === "Ultra";
    return {
      settings: s,
      preset: R.state.graphicsPreset,
      shadow: R.GRAPHICS_TABLES.shadow[s.shadowQuality],
      texture: R.GRAPHICS_TABLES.texture[s.textureQuality],
      reflection: R.GRAPHICS_TABLES.reflection[s.reflectionQuality],
      particle: R.GRAPHICS_TABLES.particle[s.particleQuality],
      env: R.GRAPHICS_TABLES.env[s.envDetail],
      distance: R.GRAPHICS_TABLES.distance[s.renderDistance],
      bloomStrength: !s.bloom ? 0 : isUltra ? 0.56 : R.state.graphicsPreset === "Medium" ? 0.22 : 0.38,
      bloomThreshold: isUltra ? 0.8 : R.state.graphicsPreset === "Medium" ? 1.04 : 0.9,
      vignette: R.state.graphicsPreset === "Low" ? 0.0 : isUltra ? 0.28 : R.state.graphicsPreset === "Medium" ? 0.14 : 0.2,
      cubeSizeOverride: isUltra && s.reflectionQuality === "High" ? 512 : 0,
      volumetricIntensity:
        s.envDetail === "Low" ? 0 : isUltra ? 1.25 : s.envDetail === "Medium" ? 0.55 : 0.9,
    };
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
