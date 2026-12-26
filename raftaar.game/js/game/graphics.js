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
      alpha: false,
      powerPreference: "high-performance",
    });
  } catch {
    R.renderer = null;
    return;
  }

  ren.domElement.id = "view";
  document.body.prepend(ren.domElement);
  ren.setClearColor(0x0a101a, 1);
  ren.shadowMap.enabled = true;
  ren.shadowMap.type = T.PCFSoftShadowMap;
  ren.toneMapping = T.ACESFilmicToneMapping;
  ren.toneMappingExposure = 1.1;

  // Detect real GPU & WebGL capabilities once
  const gl = ren.getContext();
  const isWebGL2 = ren.capabilities.isWebGL2 === true;
  const maxTexSize = ren.capabilities.maxTextureSize || 2048;
  const maxAniso = ren.capabilities.getMaxAnisotropy() || 1;
  const floatRT =
    isWebGL2 &&
    Boolean(
      ren.extensions.has("EXT_color_buffer_float") ||
        ren.extensions.has("EXT_color_buffer_half_float"),
    );
  const maxSamples = isWebGL2
    ? Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0)
    : 0;
  const supportsMSAA = maxSamples >= 2;
  const supportedAA = supportsMSAA ? ["Off", "FXAA", "MSAA"] : ["Off", "FXAA"];
  const rtType = floatRT ? T.HalfFloatType : T.UnsignedByteType;

  R.capabilities = {
    isWebGL2,
    maxTextureSize: maxTexSize,
    maxAnisotropy: maxAniso,
    floatRT,
    maxSamples,
    supportsMSAA,
    supportedAA,
  };

  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(55, 1, 0.12, 1600);
  const trackedTextures = [];

  // Lighting
  const hemi = new T.HemisphereLight(0xdceaff, 0x8e7c6a, 1.5);
  const sun = new T.DirectionalLight(0xffebbd, 3);
  const rim = new T.DirectionalLight(0x88b4ff, 0.55);
  rim.position.set(42, 26, 48);
  scene.add(hemi, sun, sun.target, rim);

  const maxShadowCap = Math.min(4096, maxTexSize);
  sun.castShadow = true;
  sun.shadow.mapSize.set(
    Math.min(2048, maxShadowCap),
    Math.min(2048, maxShadowCap),
  );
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

  function disposeCubeCam() {
    if (cubeCam) {
      scene.remove(cubeCam);
      cubeCam = null;
    }
    if (cubeRT) {
      cubeRT.dispose();
      cubeRT = null;
    }
    if (liveEnvRT) {
      if (scene.environment === liveEnvRT.texture) {
        scene.environment = skyEnvRT ? skyEnvRT.texture : null;
      }
      liveEnvRT.dispose();
      liveEnvRT = null;
    }
    activeCubeSize = 0;
  }

  function ensureCubeCam(size) {
    if (size <= 0) {
      disposeCubeCam();
      return;
    }
    if (cubeRT && activeCubeSize === size) return;
    disposeCubeCam();
    activeCubeSize = size;
    cubeRT = new T.WebGLCubeRenderTarget(size, {
      type: rtType,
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
      tex.anisotropy = Math.min(8, maxAniso);
      if (skyEnvRT) skyEnvRT.dispose();
      skyEnvRT = pmrem.fromEquirectangular(tex);
      const t = R.getActiveTuning();
      scene.environment = t.reflection.mode === "none" ? null : skyEnvRT.texture;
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
    const tuning = R.getActiveTuning();
    const refl = tuning.reflection;
    const body = R.state.body;
    if (!body || !sky.material.map) return;

    if (refl.mode === "none") {
      if (scene.environment !== null) scene.environment = null;
      return;
    }
    if (refl.mode === "sky") {
      const target = skyEnvRT ? skyEnvRT.texture : null;
      if (scene.environment !== target) scene.environment = target;
      return;
    }

    const cubeSize = tuning.cubeSizeOverride || refl.cubeSize;
    ensureCubeCam(cubeSize);
    const interval =
      R.state.page === "race" ? refl.interval : Math.max(1400, refl.interval * 2);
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

  // Zero-dependency Post-Processing Pipeline (Bloom + Motion Blur + FXAA + ACES/sRGB)
  const postScene = new T.Scene();
  const postCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new T.PlaneGeometry(2, 2);
  const quadMesh = new T.Mesh(quadGeo, null);
  postScene.add(quadMesh);

  let sceneRT = null;
  let bloomA = null;
  let bloomB = null;
  let rtW = 0;
  let rtH = 0;
  let rtSamples = -1;

  const VERT_PASS = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;

  const brightMat = new T.ShaderMaterial({
    vertexShader: VERT_PASS,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uThreshold;
      varying vec2 vUv;
      void main() {
        vec3 col = texture2D(tDiffuse, vUv).rgb;
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float soft = smoothstep(uThreshold * 0.72, uThreshold * 1.35, lum);
        gl_FragColor = vec4(col * soft, 1.0);
      }
    `,
    uniforms: {
      tDiffuse: { value: null },
      uThreshold: { value: 0.9 },
    },
    depthTest: false,
    depthWrite: false,
  });

  const blurMat = new T.ShaderMaterial({
    vertexShader: VERT_PASS,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec2 uDir;
      varying vec2 vUv;
      void main() {
        vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
        sum += texture2D(tDiffuse, vUv + uDir * 1.384615).rgb * 0.316216;
        sum += texture2D(tDiffuse, vUv - uDir * 1.384615).rgb * 0.316216;
        sum += texture2D(tDiffuse, vUv + uDir * 3.230769).rgb * 0.070270;
        sum += texture2D(tDiffuse, vUv - uDir * 3.230769).rgb * 0.070270;
        gl_FragColor = vec4(sum, 1.0);
      }
    `,
    uniforms: {
      tDiffuse: { value: null },
      uDir: { value: new T.Vector2(1, 0) },
    },
    depthTest: false,
    depthWrite: false,
  });

  const compositeMat = new T.ShaderMaterial({
    vertexShader: VERT_PASS,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform sampler2D tBloom;
      uniform vec2 uTexel;
      uniform float uBloomStrength;
      uniform float uMotionBlur;
      uniform float uSteer;
      uniform float uFxaa;
      uniform float uExposure;
      varying vec2 vUv;

      vec3 sampleScene(vec2 uv) {
        if (uFxaa > 0.5) {
          vec3 rgbNW = texture2D(tDiffuse, uv + vec2(-1.0, -1.0) * uTexel).rgb;
          vec3 rgbNE = texture2D(tDiffuse, uv + vec2( 1.0, -1.0) * uTexel).rgb;
          vec3 rgbSW = texture2D(tDiffuse, uv + vec2(-1.0,  1.0) * uTexel).rgb;
          vec3 rgbSE = texture2D(tDiffuse, uv + vec2( 1.0,  1.0) * uTexel).rgb;
          vec3 rgbM  = texture2D(tDiffuse, uv).rgb;
          vec3 luma = vec3(0.299, 0.587, 0.114);
          float lumaNW = dot(rgbNW, luma);
          float lumaNE = dot(rgbNE, luma);
          float lumaSW = dot(rgbSW, luma);
          float lumaSE = dot(rgbSE, luma);
          float lumaM  = dot(rgbM,  luma);
          float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
          float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
          vec2 dir = vec2(
            -((lumaNW + lumaNE) - (lumaSW + lumaSE)),
             ((lumaNW + lumaSW) - (lumaNE + lumaSE))
          );
          float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125);
          float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
          dir = clamp(dir * rcpDirMin, vec2(-6.0), vec2(6.0)) * uTexel;
          vec3 rgbA = 0.5 * (
            texture2D(tDiffuse, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
            texture2D(tDiffuse, uv + dir * (2.0 / 3.0 - 0.5)).rgb
          );
          vec3 rgbB = rgbA * 0.5 + 0.25 * (
            texture2D(tDiffuse, uv + dir * -0.5).rgb +
            texture2D(tDiffuse, uv + dir * 0.5).rgb
          );
          float lumaB = dot(rgbB, luma);
          return (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
        }
        return texture2D(tDiffuse, uv).rgb;
      }

      vec3 acesFilm(vec3 x) {
        x = max(vec3(0.0), x);
        return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
      }

      vec3 linearToSrgb(vec3 c) {
        vec3 lo = c * 12.92;
        vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
        return mix(lo, hi, step(vec3(0.0031308), c));
      }

      void main() {
        vec3 col = sampleScene(vUv);

        if (uMotionBlur > 0.002) {
          vec2 center = vUv - vec2(0.5, 0.45);
          float radial = length(center);
          vec2 vel = center * (uMotionBlur * 0.022 * radial) + vec2(uSteer * uMotionBlur * 0.009, 0.0);
          vec3 acc = col * 0.4;
          acc += texture2D(tDiffuse, clamp(vUv - vel * 0.35, 0.0, 1.0)).rgb * 0.22;
          acc += texture2D(tDiffuse, clamp(vUv - vel * 0.70, 0.0, 1.0)).rgb * 0.16;
          acc += texture2D(tDiffuse, clamp(vUv - vel * 1.05, 0.0, 1.0)).rgb * 0.12;
          acc += texture2D(tDiffuse, clamp(vUv + vel * 0.30, 0.0, 1.0)).rgb * 0.10;
          col = acc;
        }

        if (uBloomStrength > 0.001) {
          col += texture2D(tBloom, vUv).rgb * uBloomStrength;
        }

        col = linearToSrgb(acesFilm(col * uExposure));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    uniforms: {
      tDiffuse: { value: null },
      tBloom: { value: null },
      uTexel: { value: new T.Vector2(1 / 1280, 1 / 720) },
      uBloomStrength: { value: 0 },
      uMotionBlur: { value: 0 },
      uSteer: { value: 0 },
      uFxaa: { value: 0 },
      uExposure: { value: 1.1 },
    },
    depthTest: false,
    depthWrite: false,
  });

  function disposePostTargets() {
    if (sceneRT) {
      sceneRT.dispose();
      sceneRT = null;
    }
    if (bloomA) {
      bloomA.dispose();
      bloomA = null;
    }
    if (bloomB) {
      bloomB.dispose();
      bloomB = null;
    }
    rtW = rtH = 0;
    rtSamples = -1;
  }

  function needsPostPass() {
    const s = R.state.graphicsSettings;
    return s.bloom || s.motionBlur || s.antiAliasing === "FXAA";
  }

  function ensurePostTargets() {
    const s = R.state.graphicsSettings;
    const size = ren.getDrawingBufferSize(new T.Vector2());
    const w = Math.max(1, Math.floor(size.x));
    const h = Math.max(1, Math.floor(size.y));
    const wantSamples = s.antiAliasing === "MSAA" && supportsMSAA ? maxSamples : 0;

    if (sceneRT && rtW === w && rtH === h && rtSamples === wantSamples) return;
    disposePostTargets();
    rtW = w;
    rtH = h;
    rtSamples = wantSamples;

    const opts = {
      type: rtType,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      depthBuffer: true,
    };
    if (wantSamples > 0) opts.samples = wantSamples;
    sceneRT = new T.WebGLRenderTarget(w, h, opts);

    const bw = Math.max(1, Math.floor(w / 4));
    const bh = Math.max(1, Math.floor(h / 4));
    const bOpts = {
      type: rtType,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      depthBuffer: false,
    };
    bloomA = new T.WebGLRenderTarget(bw, bh, bOpts);
    bloomB = new T.WebGLRenderTarget(bw, bh, bOpts);
  }

  function renderFrame(motionAmount = 0, steerAmount = 0) {
    const tuning = R.getActiveTuning();
    const s = tuning.settings;

    if (!needsPostPass()) {
      disposePostTargets();
      ren.setRenderTarget(null);
      ren.render(scene, cam);
      R.lastSceneCalls = ren.info.render.calls;
      R.lastSceneTris = ren.info.render.triangles;
      return;
    }

    ensurePostTargets();

    const prevTone = ren.toneMapping;
    ren.toneMapping = T.NoToneMapping;
    ren.setRenderTarget(sceneRT);
    ren.render(scene, cam);
    R.lastSceneCalls = ren.info.render.calls;
    R.lastSceneTris = ren.info.render.triangles;

    if (s.bloom && bloomA && bloomB) {
      brightMat.uniforms.tDiffuse.value = sceneRT.texture;
      brightMat.uniforms.uThreshold.value = tuning.bloomThreshold;
      quadMesh.material = brightMat;
      ren.setRenderTarget(bloomA);
      ren.render(postScene, postCam);

      const bw = bloomA.width;
      const bh = bloomA.height;
      quadMesh.material = blurMat;

      blurMat.uniforms.tDiffuse.value = bloomA.texture;
      blurMat.uniforms.uDir.value.set(1.2 / bw, 0);
      ren.setRenderTarget(bloomB);
      ren.render(postScene, postCam);

      blurMat.uniforms.tDiffuse.value = bloomB.texture;
      blurMat.uniforms.uDir.value.set(0, 1.2 / bh);
      ren.setRenderTarget(bloomA);
      ren.render(postScene, postCam);
    }

    compositeMat.uniforms.tDiffuse.value = sceneRT.texture;
    compositeMat.uniforms.tBloom.value = bloomA ? bloomA.texture : null;
    compositeMat.uniforms.uTexel.value.set(1 / rtW, 1 / rtH);
    compositeMat.uniforms.uBloomStrength.value = tuning.bloomStrength;
    compositeMat.uniforms.uMotionBlur.value = s.motionBlur ? motionAmount : 0;
    compositeMat.uniforms.uSteer.value = steerAmount;
    compositeMat.uniforms.uFxaa.value = s.antiAliasing === "FXAA" ? 1 : 0;
    compositeMat.uniforms.uExposure.value = ren.toneMappingExposure;

    quadMesh.material = compositeMat;
    ren.toneMapping = T.NoToneMapping;
    ren.setRenderTarget(null);
    ren.render(postScene, postCam);
    ren.toneMapping = prevTone;
  }

  function computeEffectivePixelRatio() {
    const scale = (R.state.graphicsSettings.resolutionScale || 100) / 100;
    const baseDpr = Math.min(devicePixelRatio || 1, 2);
    let dpr = baseDpr * scale;
    // Prevent exceeding GPU max texture size or safe pixel budget on huge monitors
    const maxDim = Math.max(innerWidth || 1, innerHeight || 1);
    if (maxDim * dpr > maxTexSize * 0.9) dpr = (maxTexSize * 0.9) / maxDim;
    return Math.max(0.45, dpr);
  }

  function resize() {
    ren.setPixelRatio(computeEffectivePixelRatio());
    ren.setSize(innerWidth, innerHeight);
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
    if (needsPostPass()) ensurePostTargets();
    else disposePostTargets();
    if (R.state.page !== "home") {
      R.state.needsRender = true;
      renderFrame(0, 0);
    }
  }
  addEventListener("resize", resize);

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
    const t = R.getActiveTuning().texture;
    tex.anisotropy = Math.min(t.anisotropy, maxAniso);
    return tex;
  }

  function texture(w, h, draw, track = true) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext("2d"), w, h);
    const tex = new T.CanvasTexture(canvas);
    tex.colorSpace = T.SRGBColorSpace;
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    return track ? registerTexture(tex) : tex;
  }

  function grit(base, grain, lanes = true, size = 1024, track = true) {
    return texture(
      size,
      size,
      (ctx, w, h) => {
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
        const density = (w * h) / (1024 * 1024);
        const strokes = Math.round((lanes ? 5500 : 3200) * density);
        const sScale = w / 1024;
        for (let i = 0; i < strokes; i++) {
          ctx.fillStyle = Math.random() > 0.5 ? "#00000010" : "#ffffff0b";
          ctx.fillRect(
            Math.random() * w,
            Math.random() * h,
            (2 + Math.random() * 5) * sScale,
            Math.random() * (lanes ? 54 : 28) * sScale,
          );
        }
        if (lanes) {
          for (const lane of [1 / 6, 0.5, 5 / 6]) {
            for (const side of [-1, 1]) {
              const x = w * lane + side * 48 * sScale;
              const gw = 36 * sScale;
              const g = ctx.createLinearGradient(x - gw, 0, x + gw, 0);
              g.addColorStop(0, "#0000");
              g.addColorStop(0.5, "#0003");
              g.addColorStop(1, "#0000");
              ctx.fillStyle = g;
              ctx.fillRect(x - gw, 0, gw * 2, h);
            }
          }
        } else {
          for (let i = 0; i < 80; i++) {
            const px = Math.random() * w;
            const py = Math.random() * h;
            const r = (40 + Math.random() * 140) * sScale;
            const g = ctx.createRadialGradient(px, py, 8 * sScale, px, py, r);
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
      },
      track,
    );
  }

  function setWeather(n) {
    if (!R.WEATHER_MODES[n]) return;
    R.state.weather = n;
    R.state.flash = 0;
    const tuning = R.getActiveTuning();
    const s = tuning.settings;
    const [tint, fog, light, power, ambient, env, far] = R.WEATHER_MODES[n];

    sky.material.color.setHex(tint);
    scene.fog.color.setHex(fog);
    scene.fog.far = far * tuning.distance.fogScale;
    scene.fog.near = Math.min(48, scene.fog.far * 0.24);
    cam.far = tuning.distance.camFar;
    cam.updateProjectionMatrix();

    sun.color.setHex(light);
    sun.intensity = power;
    hemi.intensity = ambient;
    rim.intensity =
      tuning.env.headlights
        ? n === "Night"
          ? 0.42
          : n === "Thunderstorm"
            ? 0.62
            : 0.72
        : 0.25;
    rim.color.setHex(
      n === "Sunset" ? 0x7b96ff : n === "Night" ? 0x5c84d6 : 0xcbe2ff,
    );
    scene.environmentIntensity = env * tuning.reflection.envScale;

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
      sunGlowMat.opacity = 0.34;
      sunGlow.scale.set(130, 130, 1);
    } else {
      sunGlow.visible = false;
    }

    const stormWeather = n === "Thunderstorm";
    const activeRain = stormWeather && s.weatherEffects;
    if (R.rain) R.rain.visible = activeRain;
    if (R.road) {
      R.road.roughnessMap = activeRain ? R.puddleMap : null;
      R.road.roughness = activeRain ? 1.0 : 0.52;
      R.road.metalness = activeRain ? 0.74 : 0.14;
      R.road.bumpScale = activeRain ? 0.022 : s.textureQuality === "Low" ? 0 : 0.036;
      R.road.envMapIntensity =
        (activeRain ? 2.9 : 1.3) * tuning.reflection.envScale;
      R.road.needsUpdate = true;
    }
    if (R.towerMat) {
      R.towerMat.emissiveIntensity =
        n === "Night" ? 1.95 : n === "Sunset" ? 0.45 : 0.1;
    }
    if (R.lamp) {
      R.lamp.color.setHex(
        n === "Night" || stormWeather ? 0xffe6a8 : 0xffd78e,
      );
    }
    if (R.lampGlows) {
      R.lampGlows.visible =
        tuning.env.lampGlows &&
        (n === "Night" || stormWeather || n === "Sunset");
    }
    head.intensity =
      tuning.env.headlights && (n === "Night" || stormWeather) ? 148 : 0;
    envDirty = true;
    R.state.needsRender = true;
    if (R.markOption) R.markOption("weather", n);
  }

  let appliedTexQuality = null;

  function applyGraphics(settingsOrPreset, persist = true) {
    let next;
    if (typeof settingsOrPreset === "string") {
      const preset = R.GRAPHICS_PRESETS[settingsOrPreset];
      if (!preset) return;
      next = R.cloneSettings(preset);
    } else {
      next = R.sanitizeSettings(settingsOrPreset);
    }
    R.state.graphicsSettings = next;
    R.state.graphicsPreset = R.detectPresetName(next);
    if (persist) R.saveGraphics(next, R.state.perfOverlay);

    const tuning = R.getActiveTuning();
    const sh = tuning.shadow;
    const tx = tuning.texture;
    const env = tuning.env;
    const pt = tuning.particle;
    const rf = tuning.reflection;

    // Tone mapping exposure tailored per quality level
    ren.toneMappingExposure =
      R.state.graphicsPreset === "Ultra"
        ? 1.14
        : R.state.graphicsPreset === "High"
          ? 1.1
          : R.state.graphicsPreset === "Medium"
            ? 1.06
            : 1.02;

    // Shadows (dispose old map when size/type changes)
    const desiredType =
      sh.type === "Basic"
        ? T.BasicShadowMap
        : sh.type === "PCF"
          ? T.PCFShadowMap
          : T.PCFSoftShadowMap;
    const typeChanged = ren.shadowMap.type !== desiredType;
    ren.shadowMap.enabled = sh.enabled;
    sun.castShadow = sh.enabled;
    if (sh.enabled) {
      const nextSize = Math.min(sh.size, maxShadowCap);
      if (sun.shadow.mapSize.x !== nextSize || typeChanged) {
        if (sun.shadow.map) {
          sun.shadow.map.dispose();
          sun.shadow.map = null;
        }
        ren.shadowMap.type = desiredType;
        sun.shadow.mapSize.set(nextSize, nextSize);
        sun.shadow.camera.updateProjectionMatrix();
      }
      sun.shadow.radius = sh.radius;
    } else if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
    ren.shadowMap.needsUpdate = true;

    // Texture quality (rebuilds procedural asphalt/grass/gravel cleanly only on change)
    const texChanged = appliedTexQuality !== next.textureQuality;
    appliedTexQuality = next.textureQuality;
    if (texChanged && R.rebuildWorldTextures) {
      R.rebuildWorldTextures(tx);
    }
    for (const tex of trackedTextures) {
      const targetAniso = Math.min(tx.anisotropy, maxAniso);
      const targetMin = tx.mipmaps
        ? T.LinearMipmapLinearFilter
        : T.LinearFilter;
      let dirty = false;
      if (tex.anisotropy !== targetAniso) {
        tex.anisotropy = targetAniso;
        dirty = true;
      }
      if (tex.generateMipmaps !== tx.mipmaps) {
        tex.generateMipmaps = tx.mipmaps;
        tex.minFilter = targetMin;
        dirty = true;
      }
      if (dirty) tex.needsUpdate = true;
    }

    // Environment detail
    if (R.treeMeshes) {
      for (const mesh of R.treeMeshes) {
        const full = mesh.userData.fullCount || 0;
        mesh.count = Math.max(1, Math.round(full * env.treeRatio));
      }
    }
    if (R.towerMesh) {
      const full = R.towerMesh.userData.fullCount || 0;
      R.towerMesh.count = Math.max(1, Math.round(full * env.towerRatio));
    }
    if (R.mountains) R.mountains.visible = env.mountains;

    // Rain particle draw range
    if (R.rainGeo && R.maxRainCount) {
      const count = Math.min(R.maxRainCount, pt.rainCount);
      R.rainGeo.setDrawRange(0, count * 2);
    }

    // Car material simplification vs PBR glossy reflections
    if (R.setCarQuality) R.setCarQuality(tuning);

    // Reflection pipeline
    if (rf.mode === "live") {
      ensureCubeCam(tuning.cubeSizeOverride || rf.cubeSize);
    } else {
      disposeCubeCam();
      scene.environment =
        rf.mode === "sky" && skyEnvRT ? skyEnvRT.texture : null;
    }

    envDirty = true;
    resize();
    setWeather(R.state.weather);

    if (R.syncGraphicsUI) R.syncGraphicsUI();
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
  R.renderFrame = renderFrame;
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
