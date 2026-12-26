"use strict";

(() => {
  const R = window.Raftaar;
  if (!R) return;

  R.showNotice(
    "This game needs WebGL 2. Open Chrome with hardware acceleration enabled.",
  );

  let ren;
  try {
    ren = new T.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
  } catch {
    R.renderer = null;
    return;
  }

  ren.domElement.id = "view";
  document.body.prepend(ren.domElement);
  ren.shadowMap.enabled = true;
  ren.shadowMap.type = T.PCFSoftShadowMap;
  ren.toneMapping = T.ACESFilmicToneMapping;
  ren.toneMappingExposure = 1.1;

  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(55, 1, 0.12, 1600);
  const trackedTextures = [];

  function getPreset() {
    return R.GRAPHICS_PRESETS[R.state.graphics] || R.GRAPHICS_PRESETS.High;
  }

  function resize() {
    const p = getPreset();
    ren.setPixelRatio(Math.min(devicePixelRatio || 1, p.pixelRatio));
    ren.setSize(innerWidth, innerHeight);
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
    if (R.state.page !== "home") {
      R.state.needsRender = true;
      ren.render(scene, cam);
    }
  }
  addEventListener("resize", resize);

  const hemi = new T.HemisphereLight(0xdceaff, 0x8e7c6a, 1.5);
  const sun = new T.DirectionalLight(0xffebbd, 3);
  const rim = new T.DirectionalLight(0x88b4ff, 0.55);
  rim.position.set(42, 26, 48);
  scene.add(hemi, sun, sun.target, rim);

  const maxShadowCap = Math.min(4096, ren.capabilities.maxTextureSize || 2048);
  sun.castShadow = true;
  sun.shadow.mapSize.set(Math.min(2048, maxShadowCap), Math.min(2048, maxShadowCap));
  Object.assign(sun.shadow.camera, {
    left: -52,
    right: 52,
    top: 52,
    bottom: -52,
    near: 0.3,
    far: 200,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.026;
  sun.shadow.bias = -0.00016;
  sun.shadow.radius = 2.0;

  const head = new T.SpotLight(0xdff3ff, 0, 125, 0.56, 0.58, 1);
  scene.add(head, head.target);
  scene.fog = new T.Fog(0xb2bbcc, 48, 380);

  const sky = new T.Mesh(
    new T.SphereGeometry(950, 80, 36),
    new T.MeshBasicMaterial({
      side: T.BackSide,
      fog: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  sky.renderOrder = -10;
  scene.add(sky);

  // Soft procedural radial glow texture for sun halo & car exhaust flares
  function radialGlowTexture(stops) {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [offset, color] of stops) g.addColorStop(offset, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    return tex;
  }

  const sunGlowMat = new T.SpriteMaterial({
    map: radialGlowTexture([
      [0.0, "rgba(255,250,235,0.95)"],
      [0.14, "rgba(255,220,165,0.68)"],
      [0.42, "rgba(255,155,90,0.22)"],
      [1.0, "rgba(255,120,60,0.0)"],
    ]),
    blending: T.AdditiveBlending,
    depthWrite: false,
    fog: false,
    transparent: true,
    toneMapped: false,
  });
  const sunGlow = new T.Sprite(sunGlowMat);
  sunGlow.scale.set(220, 220, 1);
  sunGlow.renderOrder = -9;
  scene.add(sunGlow);

  // Environment reflections (IBL)
  const pmrem = new T.PMREMGenerator(ren);
  pmrem.compileEquirectangularShader();
  pmrem.compileCubemapShader();

  let skyEnvRT = null;
  let liveEnvRT = null;
  let lastEnvUpdate = -Infinity;
  let envDirty = true;
  let activeCubeSize = 0;
  let cubeRT = null;
  let cubeCam = null;
  const cubeType = ren.capabilities.isWebGL2
    ? T.HalfFloatType
    : T.UnsignedByteType;

  function ensureCubeCam(size) {
    if (size <= 0) return;
    if (cubeRT && activeCubeSize === size) return;
    if (cubeCam) scene.remove(cubeCam);
    if (cubeRT) cubeRT.dispose();
    activeCubeSize = size;
    cubeRT = new T.WebGLCubeRenderTarget(size, {
      type: cubeType,
      generateMipmaps: true,
      minFilter: T.LinearMipmapLinearFilter,
    });
    cubeCam = new T.CubeCamera(0.4, 1050, cubeRT);
    scene.add(cubeCam);
    envDirty = true;
  }

  if (window.alpine) {
    new T.TextureLoader().load(window.alpine, (tex) => {
      tex.colorSpace = T.SRGBColorSpace;
      tex.mapping = T.EquirectangularReflectionMapping;
      tex.anisotropy = Math.min(8, ren.capabilities.getMaxAnisotropy());
      if (skyEnvRT) skyEnvRT.dispose();
      skyEnvRT = pmrem.fromEquirectangular(tex);
      scene.environment = skyEnvRT.texture;
      if (R.studio) R.studio.environment = skyEnvRT.texture;
      const skyMap = tex.clone();
      skyMap.mapping = T.UVMapping;
      skyMap.colorSpace = T.SRGBColorSpace;
      skyMap.needsUpdate = true;
      sky.material.map = skyMap;
      sky.material.needsUpdate = true;
      envDirty = true;
    });
  }

  function refreshLiveReflections(now, force = false) {
    const p = getPreset();
    const body = R.state.body;
    if (!body || !sky.material.map) return;
    if (!p.liveEnv || p.envSize <= 0) {
      if (scene.environment !== (skyEnvRT ? skyEnvRT.texture : null)) {
        scene.environment = skyEnvRT ? skyEnvRT.texture : null;
      }
      return;
    }
    ensureCubeCam(p.envSize);
    const interval = R.state.page === "race" ? p.envInterval : Math.max(1500, p.envInterval * 2);
    if (!force && !envDirty && now - lastEnvUpdate < interval) return;
    lastEnvUpdate = now;
    envDirty = false;

    const prevVis = body.visible;
    const prevEnv = scene.environment;
    const prevSkyPos = sky.position.clone();
    const prevAutoShadow = ren.shadowMap.autoUpdate;

    body.visible = false;
    scene.environment = skyEnvRT ? skyEnvRT.texture : null;
    cubeCam.position.copy(body.position).setY(1.35);
    sky.position.copy(cubeCam.position);
    ren.shadowMap.autoUpdate = false;

    cubeCam.update(ren, scene);

    ren.shadowMap.autoUpdate = prevAutoShadow;
    sky.position.copy(prevSkyPos);
    body.visible = prevVis;

    const nextRT = pmrem.fromCubemap(cubeRT.texture);
    scene.environment = nextRT.texture;
    if (R.studio && R.studio.environment === prevEnv) {
      R.studio.environment = skyEnvRT ? skyEnvRT.texture : nextRT.texture;
    }
    if (liveEnvRT) liveEnvRT.dispose();
    liveEnvRT = nextRT;
  }

  function mat(c, o = {}) {
    return new T.MeshStandardMaterial({
      color: c,
      roughness: 0.6,
      metalness: 0.04,
      ...o,
    });
  }

  function add(geo, m, x = 0, y = 0, z = 0, parent = scene) {
    const mesh = new T.Mesh(geo, m);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function registerTexture(tex) {
    trackedTextures.push(tex);
    const p = getPreset();
    tex.anisotropy = Math.min(
      p.anisotropy,
      ren.capabilities.getMaxAnisotropy(),
    );
    return tex;
  }

  function texture(w, h, draw) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext("2d"), w, h);
    const tex = new T.CanvasTexture(canvas);
    tex.colorSpace = T.SRGBColorSpace;
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    return registerTexture(tex);
  }

  function grit(base, grain, lanes = true) {
    return texture(1024, 1024, (ctx, w, h) => {
      const pixels = ctx.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const noise = (Math.random() + Math.random() - 1) * grain;
        const sparkle = lanes && Math.random() > 0.985 ? 24 : 0;
        for (let c = 0; c < 3; c++) {
          pixels.data[4 * i + c] = Math.max(
            0,
            Math.min(255, base[c] + noise + sparkle),
          );
        }
        pixels.data[4 * i + 3] = 255;
      }
      ctx.putImageData(pixels, 0, 0);
      for (let i = 0; i < (lanes ? 5500 : 3200); i++) {
        ctx.fillStyle = Math.random() > 0.5 ? "#00000010" : "#ffffff0b";
        ctx.fillRect(
          Math.random() * w,
          Math.random() * h,
          2 + Math.random() * 5,
          Math.random() * (lanes ? 54 : 28),
        );
      }
      if (lanes) {
        // Tire-worn dark racing grooves for realistic depth
        for (const lane of [1 / 6, 0.5, 5 / 6]) {
          for (const side of [-1, 1]) {
            const x = w * lane + side * 48;
            const g = ctx.createLinearGradient(x - 36, 0, x + 36, 0);
            g.addColorStop(0, "#0000");
            g.addColorStop(0.5, "#0003");
            g.addColorStop(1, "#0000");
            ctx.fillStyle = g;
            ctx.fillRect(x - 36, 0, 72, h);
          }
        }
      } else {
        // Soft macro turf blotches to prevent visible flat tiling
        for (let i = 0; i < 80; i++) {
          const px = Math.random() * w;
          const py = Math.random() * h;
          const r = 40 + Math.random() * 140;
          const g = ctx.createRadialGradient(px, py, 8, px, py, r);
          const warm = Math.random() > 0.45;
          g.addColorStop(
            0,
            warm ? "rgba(116,128,58,0.16)" : "rgba(42,60,28,0.18)",
          );
          g.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });
  }

  function setWeather(n) {
    if (!R.WEATHER_MODES[n]) return;
    R.state.weather = n;
    R.state.flash = 0;
    const p = getPreset();
    const [tint, fog, light, power, ambient, env, far] = R.WEATHER_MODES[n];
    sky.material.color.setHex(tint);
    scene.fog.color.setHex(fog);
    scene.fog.far = far * p.fogScale;
    scene.fog.near = Math.min(48, scene.fog.far * 0.24);
    sun.color.setHex(light);
    sun.intensity = power;
    hemi.intensity = ambient;
    rim.intensity = n === "Night" ? 0.42 : n === "Thunderstorm" ? 0.6 : 0.72;
    rim.color.setHex(n === "Sunset" ? 0x7b96ff : n === "Night" ? 0x5c84d6 : 0xcbe2ff);
    scene.environmentIntensity = env * p.envScale;

    if (n === "Day") {
      sunGlow.visible = true;
      sunGlowMat.color.setHex(0xfff1cf);
      sunGlowMat.opacity = 0.75;
      sunGlow.scale.set(220, 220, 1);
    } else if (n === "Sunset") {
      sunGlow.visible = true;
      sunGlowMat.color.setHex(0xff9d5c);
      sunGlowMat.opacity = 0.95;
      sunGlow.scale.set(320, 320, 1);
    } else if (n === "Night") {
      sunGlow.visible = true;
      sunGlowMat.color.setHex(0x9fb8ff);
      sunGlowMat.opacity = 0.32;
      sunGlow.scale.set(130, 130, 1);
    } else {
      sunGlow.visible = false;
    }

    const raining = n === "Thunderstorm";
    if (R.rain) R.rain.visible = raining;
    if (R.road) {
      R.road.roughnessMap = raining ? R.puddleMap : null;
      R.road.roughness = raining ? 1.0 : 0.52;
      R.road.metalness = raining ? 0.72 : 0.14;
      R.road.bumpScale = raining ? 0.022 : 0.036;
      R.road.envMapIntensity = (raining ? 2.8 : 1.3) * p.envScale;
      R.road.needsUpdate = true;
    }
    if (R.towerMat) R.towerMat.emissiveIntensity = n === "Night" ? 1.95 : n === "Sunset" ? 0.45 : 0.1;
    if (R.lamp) {
      R.lamp.color.setHex(n === "Night" || raining ? 0xffe6a8 : 0xffd78e);
    }
    if (R.lampGlows) {
      R.lampGlows.visible = n === "Night" || raining || n === "Sunset";
    }
    head.intensity = p.headlights && (n === "Night" || raining) ? 145 : 0;
    envDirty = true;
    R.state.needsRender = true;
    if (R.markOption) R.markOption("weather", n);
  }

  function applyGraphics(level) {
    if (!R.GRAPHICS_PRESETS[level]) return;
    R.state.graphics = level;
    try {
      localStorage.setItem("raftaar.graphics", level);
    } catch {}
    const p = getPreset();
    const maxAniso = ren.capabilities.getMaxAnisotropy();

    ren.toneMappingExposure = p.exposure;
    ren.shadowMap.enabled = p.shadows;
    sun.castShadow = p.shadows;
    if (p.shadows) {
      const nextSize = Math.min(p.shadowSize, maxShadowCap);
      if (sun.shadow.mapSize.x !== nextSize) {
        if (sun.shadow.map) {
          sun.shadow.map.dispose();
          sun.shadow.map = null;
        }
        sun.shadow.mapSize.set(nextSize, nextSize);
        sun.shadow.camera.updateProjectionMatrix();
      }
      sun.shadow.radius = p.shadowRadius;
    }
    ren.shadowMap.needsUpdate = true;

    for (const tex of trackedTextures) {
      const target = Math.min(p.anisotropy, maxAniso);
      if (tex.anisotropy !== target) {
        tex.anisotropy = target;
        tex.needsUpdate = true;
      }
    }

    if (R.treeMeshes) {
      for (const mesh of R.treeMeshes) {
        const full = mesh.userData.fullCount || 0;
        mesh.count = Math.max(1, Math.round(full * p.treeRatio));
      }
    }

    if (R.rainGeo && R.maxRainCount) {
      const count = Math.min(R.maxRainCount, p.rainCount);
      R.rainGeo.setDrawRange(0, count * 2);
    }

    if (R.mountains) {
      R.mountains.visible = p.mountains;
    }

    if (R.setCarQuality) R.setCarQuality(p);

    if (p.liveEnv) {
      ensureCubeCam(p.envSize);
    } else if (skyEnvRT) {
      scene.environment = skyEnvRT.texture;
    }

    envDirty = true;
    resize();
    setWeather(R.state.weather);

    if (R.markOption) {
      R.markOption("graphics", level);
      if (R.$("graphics-pause")) R.markOption("graphics-pause", level);
    }
    R.state.needsRender = true;
  }

  R.renderer = ren;
  R.scene = scene;
  R.cam = cam;
  R.hemi = hemi;
  R.sun = sun;
  R.rim = rim;
  R.head = head;
  R.sky = sky;
  R.sunGlow = sunGlow;
  R.sunGlowMat = sunGlowMat;
  R.resize = resize;
  R.getPreset = getPreset;
  R.refreshLiveReflections = refreshLiveReflections;
  R.markEnvDirty = () => {
    envDirty = true;
  };
  R.mat = mat;
  R.add = add;
  R.registerTexture = registerTexture;
  R.texture = texture;
  R.grit = grit;
  R.radialGlowTexture = radialGlowTexture;
  R.setWeather = setWeather;
  R.applyGraphics = applyGraphics;
  R.getSkyEnvTexture = () => (skyEnvRT ? skyEnvRT.texture : null);
})();
