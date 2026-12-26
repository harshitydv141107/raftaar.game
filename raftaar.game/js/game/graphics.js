"use strict";

(() => {
  const R = window.Raftaar;
  if (!R) return;

  R.showNotice(
    "This game needs WebGL 2. Open Chrome with hardware acceleration enabled.",
  );

  let ren;
  try {
    ren = new T.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    R.renderer = null;
    return;
  }

  ren.domElement.id = "view";
  document.body.prepend(ren.domElement);
  ren.setPixelRatio(Math.min(devicePixelRatio, 2));
  ren.shadowMap.enabled = true;
  ren.shadowMap.type = T.PCFSoftShadowMap;
  ren.toneMapping = T.ACESFilmicToneMapping;
  ren.toneMappingExposure = 1.08;

  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(55, 1, 0.12, 1300);

  function resize() {
    ren.setSize(innerWidth, innerHeight);
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
    if (R.state.page !== "home") {
      R.state.needsRender = true;
      ren.render(scene, cam);
    }
  }
  addEventListener("resize", resize);
  resize();

  const hemi = new T.HemisphereLight(0xdceaff, 0x968472, 1.5);
  const sun = new T.DirectionalLight(0xffebbd, 3);
  scene.add(hemi, sun, sun.target);

  const maxShadowSize = Math.min(4096, ren.capabilities.maxTextureSize || 2048);
  sun.castShadow = true;
  sun.shadow.mapSize.set(maxShadowSize, maxShadowSize);
  Object.assign(sun.shadow.camera, {
    left: -48,
    right: 48,
    top: 48,
    bottom: -48,
    near: 0.3,
    far: 185,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.028;
  sun.shadow.bias = -0.00018;
  sun.shadow.radius = 2.2;

  const head = new T.SpotLight(0xdaf1ff, 0, 100, 0.55, 0.54, 1);
  scene.add(head, head.target);
  scene.fog = new T.Fog(0xb2bbcc, 45, 340);

  const sky = new T.Mesh(
    new T.SphereGeometry(800, 80, 36),
    new T.MeshBasicMaterial({
      side: T.BackSide,
      fog: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  sky.renderOrder = -10;
  scene.add(sky);

  // Environment reflections (IBL)
  const pmrem = new T.PMREMGenerator(ren);
  pmrem.compileEquirectangularShader();
  pmrem.compileCubemapShader();

  let skyEnvRT = null;
  let liveEnvRT = null;
  let lastEnvUpdate = -Infinity;
  let envDirty = true;

  const cubeType = ren.capabilities.isWebGL2 ? T.HalfFloatType : T.UnsignedByteType;
  const cubeRT = new T.WebGLCubeRenderTarget(256, {
    type: cubeType,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  });
  const cubeCam = new T.CubeCamera(0.4, 900, cubeRT);
  scene.add(cubeCam);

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
    const body = R.state.body;
    if (!body || !sky.material.map) return;
    const interval = R.state.page === "race" ? 900 : 2000;
    if (!force && !envDirty && now - lastEnvUpdate < interval) return;
    lastEnvUpdate = now;
    envDirty = false;

    const prevVis = body.visible;
    const prevEnv = scene.environment;
    const prevSkyPos = sky.position.clone();
    const prevAutoShadow = ren.shadowMap.autoUpdate;

    // Avoid self-reflection feedback loop & skip shadow map rebuild during capture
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

  function texture(w, h, draw) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext("2d"), w, h);
    const tex = new T.CanvasTexture(canvas);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = Math.min(8, ren.capabilities.getMaxAnisotropy());
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    return tex;
  }

  function grit(base, grain) {
    return texture(1024, 1024, (ctx, w, h) => {
      const pixels = ctx.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        const noise = (Math.random() + Math.random() - 1) * grain;
        for (let c = 0; c < 3; c++) {
          pixels.data[4 * i + c] = Math.max(0, Math.min(255, base[c] + noise));
        }
        pixels.data[4 * i + 3] = 255;
      }
      ctx.putImageData(pixels, 0, 0);
      for (let i = 0; i < 4500; i++) {
        ctx.fillStyle = Math.random() > 0.5 ? "#0000000d" : "#ffffff09";
        ctx.fillRect(
          Math.random() * w,
          Math.random() * h,
          2 + Math.random() * 5,
          Math.random() * 47,
        );
      }
      for (const lane of [1 / 6, 0.5, 5 / 6]) {
        for (const side of [-1, 1]) {
          const x = w * lane + side * 48;
          const g = ctx.createLinearGradient(x - 29, 0, x + 29, 0);
          g.addColorStop(0, "#0000");
          g.addColorStop(0.5, "#0002");
          g.addColorStop(1, "#0000");
          ctx.fillStyle = g;
          ctx.fillRect(x - 29, 0, 58, h);
        }
      }
    });
  }

  function setWeather(n) {
    if (!R.WEATHER_MODES[n]) return;
    R.state.weather = n;
    R.state.flash = 0;
    const [tint, fog, light, power, ambient, env, far] = R.WEATHER_MODES[n];
    sky.material.color.setHex(tint);
    scene.fog.color.setHex(fog);
    scene.fog.far = far;
    sun.color.setHex(light);
    sun.intensity = power;
    hemi.intensity = ambient;
    scene.environmentIntensity = env;
    const raining = n === "Thunderstorm";
    if (R.rain) R.rain.visible = raining;
    if (R.road) {
      R.road.roughnessMap = raining ? R.puddleMap : null;
      R.road.roughness = raining ? 1.0 : 0.56;
      R.road.metalness = raining ? 0.68 : 0.12;
      R.road.envMapIntensity = raining ? 2.6 : 1.15;
      R.road.needsUpdate = true;
    }
    if (R.towerMat) R.towerMat.emissiveIntensity = n === "Night" ? 1.75 : 0.08;
    head.intensity = n === "Night" || raining ? 120 : 0;
    envDirty = true;
    R.state.needsRender = true;
    if (R.markOption) R.markOption("weather", n);
  }

  R.renderer = ren;
  R.scene = scene;
  R.cam = cam;
  R.hemi = hemi;
  R.sun = sun;
  R.head = head;
  R.sky = sky;
  R.resize = resize;
  R.refreshLiveReflections = refreshLiveReflections;
  R.markEnvDirty = () => {
    envDirty = true;
  };
  R.mat = mat;
  R.add = add;
  R.texture = texture;
  R.grit = grit;
  R.setWeather = setWeather;
  R.getSkyEnvTexture = () => (skyEnvRT ? skyEnvRT.texture : null);
})();
