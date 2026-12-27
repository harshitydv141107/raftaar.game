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

  // Lighting rig: hemisphere fill + shadow-casting sun/moon + cool rim + player headlight + nitro glow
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
    left: -58,
    right: 58,
    top: 58,
    bottom: -58,
    near: 0.3,
    far: 220,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.024;
  sun.shadow.bias = -0.00014;
  sun.shadow.radius = 2.0;

  const head = new T.SpotLight(0xe4f5ff, 0, 145, 0.58, 0.62, 1);
  scene.add(head, head.target);

  // Localized dynamic nitro exhaust bounce light (intensity 0 when not boosting)
  const nitroLight = new T.PointLight(0x3be8ff, 0, 22, 1.6);
  scene.add(nitroLight);

  scene.fog = new T.Fog(0xb2bbcc, 48, 380);

  // Procedural sky dome + alpine panorama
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
      [0.0, "rgba(255,252,240,0.98)"],
      [0.12, "rgba(255,222,165,0.72)"],
      [0.36, "rgba(255,152,82,0.28)"],
      [0.7, "rgba(255,120,60,0.08)"],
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

  // Subtle volumetric atmospheric haze band hugging the horizon
  const horizonGlowMat = new T.SpriteMaterial({
    map: radialGlowTexture([
      [0.0, "rgba(255,196,142,0.34)"],
      [0.5, "rgba(255,160,104,0.12)"],
      [1.0, "rgba(255,130,80,0.0)"],
    ]),
    blending: T.AdditiveBlending,
    depthWrite: false,
    fog: false,
    transparent: true,
    toneMapped: false,
  });
  const sunHaze = new T.Sprite(horizonGlowMat);
  sunHaze.scale.set(760, 340, 1);
  sunHaze.renderOrder = -8;
  scene.add(sunHaze);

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
    const prevSunGlowVis = sunGlow.visible;
    const prevSunHazeVis = sunHaze.visible;
    const prevAutoShadow = ren.shadowMap.autoUpdate;

    body.visible = false;
    sunGlow.visible = false;
    sunHaze.visible = false;
    scene.environment = skyEnvRT ? skyEnvRT.texture : null;
    cubeCam.position.copy(body.position).setY(1.35);
    sky.position.copy(cubeCam.position);
    ren.shadowMap.autoUpdate = false;

    cubeCam.update(ren, scene);

    ren.shadowMap.autoUpdate = prevAutoShadow;
    sky.position.copy(prevSkyPos);
    body.visible = prevVis;
    sunGlow.visible = prevSunGlowVis;
    sunHaze.visible = prevSunHazeVis;

    const nextRT = pmrem.fromCubemap(cubeRT.texture);
    scene.environment = nextRT.texture;
    if (R.studio && R.studio.environment === prevEnv) {
      R.studio.environment = skyEnvRT ? skyEnvRT.texture : nextRT.texture;
    }
    if (liveEnvRT) liveEnvRT.dispose();
    liveEnvRT = nextRT;
  }

  // Unified Post-Processing Pipeline:
  // Two-scale cinematic Bloom + Speed/Steer Motion Blur + FXAA + ACES Filmic +
  // Weather-aware Color Grading + Subtle Vignette + sRGB encoding.
  const postScene = new T.Scene();
  const postCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new T.PlaneGeometry(2, 2);
  const quadMesh = new T.Mesh(quadGeo, null);
  postScene.add(quadMesh);

  let sceneRT = null;
  let bloomA = null;
  let bloomB = null;
  let bloomC = null;
  let bloomD = null;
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
        float knee = uThreshold * 0.45;
        float soft = clamp(lum - uThreshold + knee, 0.0, 2.0 * knee);
        soft = (soft * soft) / (4.0 * knee + 0.0001);
        float contrib = max(soft, lum - uThreshold) / max(lum, 0.0001);
        gl_FragColor = vec4(min(col * contrib, vec3(8.0)), 1.0);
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

  // Weather-specific color grading presets (subtle filmic lift/gain, contrast, saturation)
  const GRADE_PRESETS = {
    Day: {
      shadow: new T.Color(0.97, 0.99, 1.03),
      highlight: new T.Color(1.03, 1.01, 0.97),
      saturation: 1.08,
      contrast: 1.06,
    },
    Sunset: {
      shadow: new T.Color(0.96, 0.92, 1.08),
      highlight: new T.Color(1.08, 0.97, 0.87),
      saturation: 1.14,
      contrast: 1.09,
    },
    Night: {
      shadow: new T.Color(0.84, 0.95, 1.12),
      highlight: new T.Color(1.12, 1.02, 0.88),
      saturation: 1.06,
      contrast: 1.12,
    },
    Thunderstorm: {
      shadow: new T.Color(0.88, 0.95, 1.04),
      highlight: new T.Color(0.96, 1.0, 1.05),
      saturation: 0.9,
      contrast: 1.1,
    },
  };

  const compositeMat = new T.ShaderMaterial({
    vertexShader: VERT_PASS,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform sampler2D tBloom;
      uniform sampler2D tBloomWide;
      uniform vec2 uTexel;
      uniform float uBloomStrength;
      uniform float uMotionBlur;
      uniform float uSteer;
      uniform float uFxaa;
      uniform float uExposure;
      uniform float uVignette;
      uniform float uContrast;
      uniform float uSaturation;
      uniform vec3 uGradeShadow;
      uniform vec3 uGradeHighlight;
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
          vec2 vel = center * (uMotionBlur * 0.022 * radial) + vec2(uSteer * uMotionBlur * 0.0085, 0.0);
          vec3 acc = col * 0.42;
          acc += texture2D(tDiffuse, clamp(vUv - vel * 0.35, 0.0, 1.0)).rgb * 0.22;
          acc += texture2D(tDiffuse, clamp(vUv - vel * 0.70, 0.0, 1.0)).rgb * 0.15;
          acc += texture2D(tDiffuse, clamp(vUv - vel * 1.05, 0.0, 1.0)).rgb * 0.11;
          acc += texture2D(tDiffuse, clamp(vUv + vel * 0.30, 0.0, 1.0)).rgb * 0.10;
          col = acc;
        }

        if (uBloomStrength > 0.001) {
          vec3 bTight = texture2D(tBloom, vUv).rgb;
          vec3 bWide = texture2D(tBloomWide, vUv).rgb;
          col += (bTight * 0.58 + bWide * 0.42) * uBloomStrength;
        }

        // ACES filmic tone mapping
        col = acesFilm(col * uExposure);

        // Subtle cinematic split-tone color grading (cool shadows / warm highlights)
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 grade = mix(uGradeShadow, uGradeHighlight, smoothstep(0.18, 0.85, lum));
        col *= grade;

        // Restrained contrast & saturation
        col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);
        float gl = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = clamp(mix(vec3(gl), col, uSaturation), 0.0, 1.0);

        // Soft filmic vignette to frame the road without darkening gameplay sightlines
        if (uVignette > 0.001) {
          vec2 d = (vUv - 0.5) * vec2(1.18, 1.05);
          float vig = 1.0 - smoothstep(0.55, 1.18, length(d)) * uVignette;
          col *= vig;
        }

        gl_FragColor = vec4(linearToSrgb(col), 1.0);
      }
    `,
    uniforms: {
      tDiffuse: { value: null },
      tBloom: { value: null },
      tBloomWide: { value: null },
      uTexel: { value: new T.Vector2(1 / 1280, 1 / 720) },
      uBloomStrength: { value: 0 },
      uMotionBlur: { value: 0 },
      uSteer: { value: 0 },
      uFxaa: { value: 0 },
      uExposure: { value: 1.1 },
      uVignette: { value: 0.2 },
      uContrast: { value: 1.08 },
      uSaturation: { value: 1.12 },
      uGradeShadow: { value: new T.Color(1, 1, 1) },
      uGradeHighlight: { value: new T.Color(1, 1, 1) },
    },
    depthTest: false,
    depthWrite: false,
  });

  function disposePostTargets() {
    for (const rt of [sceneRT, bloomA, bloomB, bloomC, bloomD]) {
      if (rt) rt.dispose();
    }
    sceneRT = bloomA = bloomB = bloomC = bloomD = null;
    rtW = rtH = 0;
    rtSamples = -1;
  }

  function needsPostPass() {
    const s = R.state.graphicsSettings;
    return (
      s.bloom ||
      s.motionBlur ||
      s.antiAliasing === "FXAA" ||
      R.state.graphicsPreset !== "Low"
    );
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

    const bOpts = {
      type: rtType,
      minFilter: T.LinearFilter,
      magFilter: T.LinearFilter,
      depthBuffer: false,
    };
    bloomA = new T.WebGLRenderTarget(Math.max(1, Math.floor(w / 4)), Math.max(1, Math.floor(h / 4)), bOpts);
    bloomB = new T.WebGLRenderTarget(bloomA.width, bloomA.height, bOpts);
    bloomC = new T.WebGLRenderTarget(Math.max(1, Math.floor(w / 8)), Math.max(1, Math.floor(h / 8)), bOpts);
    bloomD = new T.WebGLRenderTarget(bloomC.width, bloomC.height, bOpts);
  }

  const curGradeShadow = new T.Color(1, 1, 1);
  const curGradeHighlight = new T.Color(1, 1, 1);
  let curContrast = 1.08;
  let curSaturation = 1.12;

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

    if (s.bloom && bloomA && bloomB && bloomC && bloomD) {
      // Bright pass
      brightMat.uniforms.tDiffuse.value = sceneRT.texture;
      brightMat.uniforms.uThreshold.value = tuning.bloomThreshold;
      quadMesh.material = brightMat;
      ren.setRenderTarget(bloomA);
      ren.render(postScene, postCam);

      // Tight bloom pass (1/4 res)
      quadMesh.material = blurMat;
      blurMat.uniforms.tDiffuse.value = bloomA.texture;
      blurMat.uniforms.uDir.value.set(1.3 / bloomA.width, 0);
      ren.setRenderTarget(bloomB);
      ren.render(postScene, postCam);

      blurMat.uniforms.tDiffuse.value = bloomB.texture;
      blurMat.uniforms.uDir.value.set(0, 1.3 / bloomA.height);
      ren.setRenderTarget(bloomA);
      ren.render(postScene, postCam);

      // Wide bloom pass (1/8 res) for soft cinematic halo
      blurMat.uniforms.tDiffuse.value = bloomA.texture;
      blurMat.uniforms.uDir.value.set(2.2 / bloomC.width, 0);
      ren.setRenderTarget(bloomD);
      ren.render(postScene, postCam);

      blurMat.uniforms.tDiffuse.value = bloomD.texture;
      blurMat.uniforms.uDir.value.set(0, 2.2 / bloomC.height);
      ren.setRenderTarget(bloomC);
      ren.render(postScene, postCam);
    }

    const gradeTarget = GRADE_PRESETS[R.state.weather] || GRADE_PRESETS.Sunset;
    curGradeShadow.lerp(gradeTarget.shadow, 0.12);
    curGradeHighlight.lerp(gradeTarget.highlight, 0.12);
    curContrast += (gradeTarget.contrast - curContrast) * 0.12;
    curSaturation += (gradeTarget.saturation - curSaturation) * 0.12;

    compositeMat.uniforms.tDiffuse.value = sceneRT.texture;
    compositeMat.uniforms.tBloom.value = bloomA ? bloomA.texture : null;
    compositeMat.uniforms.tBloomWide.value = bloomC ? bloomC.texture : null;
    compositeMat.uniforms.uTexel.value.set(1 / rtW, 1 / rtH);
    compositeMat.uniforms.uBloomStrength.value = tuning.bloomStrength;
    compositeMat.uniforms.uMotionBlur.value = s.motionBlur ? motionAmount : 0;
    compositeMat.uniforms.uSteer.value = steerAmount;
    compositeMat.uniforms.uFxaa.value = s.antiAliasing === "FXAA" ? 1 : 0;
    compositeMat.uniforms.uExposure.value = ren.toneMappingExposure;
    compositeMat.uniforms.uVignette.value = tuning.vignette || 0;
    compositeMat.uniforms.uContrast.value = curContrast;
    compositeMat.uniforms.uSaturation.value = curSaturation;
    compositeMat.uniforms.uGradeShadow.value.copy(curGradeShadow);
    compositeMat.uniforms.uGradeHighlight.value.copy(curGradeHighlight);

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

  function texture(w, h, draw, track = true, isColor = true) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext("2d"), w, h);
    const tex = new T.CanvasTexture(canvas);
    tex.colorSpace = isColor ? T.SRGBColorSpace : T.NoColorSpace;
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    return track ? registerTexture(tex) : tex;
  }

  // Convert a grayscale height buffer (0..255) into a tileable tangent-space normal map
  function buildNormalTexture(heights, size, strength = 2.0, track = false) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(size, size);
    const d = img.data;
    const mask = size - 1;
    const pow2 = (size & mask) === 0;
    const sample = (x, y) => {
      const wx = pow2 ? x & mask : (x + size) % size;
      const wy = pow2 ? y & mask : (y + size) % size;
      return heights[wy * size + wx] / 255;
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const tl = sample(x - 1, y - 1);
        const t = sample(x, y - 1);
        const tr = sample(x + 1, y - 1);
        const l = sample(x - 1, y);
        const r = sample(x + 1, y);
        const bl = sample(x - 1, y + 1);
        const b = sample(x, y + 1);
        const br = sample(x + 1, y + 1);
        const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
        const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
        const inv = 1 / Math.hypot(dx, dy, 1);
        const idx = (y * size + x) * 4;
        d[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
        d[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
        d[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new T.CanvasTexture(canvas);
    tex.colorSpace = T.NoColorSpace;
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    return track ? registerTexture(tex) : tex;
  }

  // Full PBR map bundle (albedo, normalMap, roughnessMap) for asphalt, grass, and gravel
  function buildPBRSurface(kind, size = 1024, track = false) {
    const rng = R.createRng(kind === "asphalt" ? 101 : kind === "grass" ? 202 : 303);
    const isRoad = kind === "asphalt";
    const isGrass = kind === "grass";
    const base = isRoad ? [68, 70, 76] : isGrass ? [76, 94, 46] : [108, 102, 92];
    const grain = isRoad ? 38 : isGrass ? 44 : 48;
    const heights = new Uint8Array(size * size);
    const sScale = size / 1024;

    const albedoCanvas = document.createElement("canvas");
    albedoCanvas.width = albedoCanvas.height = size;
    const actx = albedoCanvas.getContext("2d");
    const aImg = actx.createImageData(size, size);

    const roughCanvas = document.createElement("canvas");
    roughCanvas.width = roughCanvas.height = size;
    const rctx = roughCanvas.getContext("2d");
    const rImg = rctx.createImageData(size, size);

    const baseRough = isRoad ? 196 : isGrass ? 236 : 230;
    for (let i = 0; i < size * size; i++) {
      const n = (rng() + rng() - 1) * grain;
      const sparkle = isRoad && rng() > 0.985 ? 28 : 0;
      const pebble = !isRoad && rng() > 0.97 ? 20 : 0;
      const h = Math.max(0, Math.min(255, 128 + n * 1.8 + sparkle + pebble));
      heights[i] = h;
      const idx = i * 4;
      for (let c = 0; c < 3; c++) {
        aImg.data[idx + c] = Math.max(
          0,
          Math.min(255, base[c] + n + sparkle + (isGrass && c === 1 ? 6 : 0)),
        );
      }
      aImg.data[idx + 3] = 255;

      const rv = Math.max(
        40,
        Math.min(255, baseRough - sparkle * 1.8 - n * 0.45),
      );
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
    actx.putImageData(aImg, 0, 0);
    rctx.putImageData(rImg, 0, 0);

    if (isRoad) {
      // Subtle tar repair seams & weathered asphalt patches
      actx.strokeStyle = "rgba(18,18,22,0.42)";
      rctx.strokeStyle = "rgb(115,115,115)";
      for (let i = 0; i < 8; i++) {
        let cx = rng() * size;
        let cy = rng() * size;
        actx.lineWidth = (1.5 + rng() * 2) * sScale;
        rctx.lineWidth = actx.lineWidth * 1.8;
        actx.beginPath();
        rctx.beginPath();
        actx.moveTo(cx, cy);
        rctx.moveTo(cx, cy);
        for (let s = 0; s < 7; s++) {
          cx += (rng() - 0.5) * 90 * sScale;
          cy += (rng() * 0.8 + 0.2) * 80 * sScale;
          actx.lineTo(cx, cy);
          rctx.lineTo(cx, cy);
        }
        actx.stroke();
        rctx.stroke();
      }
      // Aggregate longitudinal streaking
      const strokes = Math.round(4200 * ((size * size) / (1024 * 1024)));
      for (let i = 0; i < strokes; i++) {
        actx.fillStyle = rng() > 0.5 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.045)";
        actx.fillRect(
          rng() * size,
          rng() * size,
          (2 + rng() * 4) * sScale,
          (8 + rng() * 46) * sScale,
        );
      }
      // Polished tire-worn grooves (slightly darker & smoother in roughnessMap)
      for (const lane of [1 / 6, 0.5, 5 / 6]) {
        for (const side of [-1, 1]) {
          const x = size * lane + side * 48 * sScale;
          const gw = 40 * sScale;
          const ga = actx.createLinearGradient(x - gw, 0, x + gw, 0);
          ga.addColorStop(0, "rgba(0,0,0,0)");
          ga.addColorStop(0.5, "rgba(0,0,0,0.28)");
          ga.addColorStop(1, "rgba(0,0,0,0)");
          actx.fillStyle = ga;
          actx.fillRect(x - gw, 0, gw * 2, size);

          const gr = rctx.createLinearGradient(x - gw, 0, x + gw, 0);
          gr.addColorStop(0, "rgba(105,105,105,0)");
          gr.addColorStop(0.5, "rgba(105,105,105,0.8)");
          gr.addColorStop(1, "rgba(105,105,105,0)");
          rctx.fillStyle = gr;
          rctx.fillRect(x - gw, 0, gw * 2, size);
        }
      }
    } else if (isGrass) {
      // Soft macro turf blotches to eliminate visible tiling
      for (let i = 0; i < 85; i++) {
        const px = rng() * size;
        const py = rng() * size;
        const rad = (44 + rng() * 140) * sScale;
        const g = actx.createRadialGradient(px, py, 8 * sScale, px, py, rad);
        const warm = rng() > 0.44;
        g.addColorStop(
          0,
          warm ? "rgba(122,134,58,0.18)" : "rgba(38,56,26,0.2)",
        );
        g.addColorStop(1, "rgba(0,0,0,0)");
        actx.fillStyle = g;
        actx.beginPath();
        actx.arc(px, py, rad, 0, Math.PI * 2);
        actx.fill();
      }
    }

    const map = new T.CanvasTexture(albedoCanvas);
    map.colorSpace = T.SRGBColorSpace;
    map.wrapS = map.wrapT = T.RepeatWrapping;

    const roughnessMap = new T.CanvasTexture(roughCanvas);
    roughnessMap.colorSpace = T.NoColorSpace;
    roughnessMap.wrapS = roughnessMap.wrapT = T.RepeatWrapping;

    const normalMap = buildNormalTexture(
      heights,
      size,
      isRoad ? 1.85 : isGrass ? 1.35 : 2.3,
      track,
    );

    if (track) {
      registerTexture(map);
      registerTexture(roughnessMap);
    }
    return { map, roughnessMap, normalMap };
  }

  function grit(base, grain, lanes = true, size = 1024, track = true) {
    return buildPBRSurface(lanes ? "asphalt" : "grass", size, track).map;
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
    scene.fog.near = Math.min(44, scene.fog.far * 0.22);
    cam.far = tuning.distance.camFar;
    cam.updateProjectionMatrix();

    sun.color.setHex(light);
    sun.intensity = power;
    hemi.intensity = ambient;
    rim.intensity = tuning.env.headlights
      ? n === "Night"
        ? 0.48
        : n === "Thunderstorm"
          ? 0.66
          : 0.72
      : 0.25;
    rim.color.setHex(
      n === "Sunset" ? 0x7b96ff : n === "Night" ? 0x4b94c9 : 0xcbe2ff,
    );
    scene.environmentIntensity = env * tuning.reflection.envScale;

    if (n === "Day") {
      sunGlow.visible = true;
      sunGlowMat.color.setHex(0xfff1cf);
      sunGlowMat.opacity = 0.75;
      sunGlow.scale.set(220, 220, 1);
      sunHaze.visible = tuning.volumetricIntensity > 0;
      horizonGlowMat.color.setHex(0xd8ecff);
      horizonGlowMat.opacity = 0.35 * tuning.volumetricIntensity;
    } else if (n === "Sunset") {
      sunGlow.visible = true;
      sunGlowMat.color.setHex(0xff9d5c);
      sunGlowMat.opacity = 0.95;
      sunGlow.scale.set(320, 320, 1);
      sunHaze.visible = tuning.volumetricIntensity > 0;
      horizonGlowMat.color.setHex(0xff8e52);
      horizonGlowMat.opacity = 0.62 * tuning.volumetricIntensity;
    } else if (n === "Night") {
      sunGlow.visible = true;
      sunGlowMat.color.setHex(0x9fb8ff);
      sunGlowMat.opacity = 0.36;
      sunGlow.scale.set(140, 140, 1);
      sunHaze.visible = false;
    } else {
      sunGlow.visible = false;
      sunHaze.visible = false;
    }

    const stormWeather = n === "Thunderstorm";
    const activeRain = stormWeather && s.weatherEffects;
    R.state.targetWetness = activeRain ? 1.0 : 0.0;
    if (R.rain) R.rain.visible = activeRain;
    if (R.road) {
      R.road.roughnessMap = activeRain ? R.puddleMap : R.asphaltRoughness || null;
      R.road.roughness = activeRain ? 1.0 : 0.86;
      R.road.metalness = activeRain ? 0.58 : 0.08;
      R.road.envMapIntensity =
        (activeRain ? 3.1 : 1.35) * tuning.reflection.envScale;
      R.road.needsUpdate = true;
    }
    if (R.roadShaderUniforms) {
      R.roadShaderUniforms.uRipples.value =
        activeRain && tuning.env.wetRipples ? 1.0 : 0.0;
    }
    if (R.towerMat) {
      R.towerMat.emissiveIntensity =
        n === "Night" ? 2.1 : n === "Sunset" ? 0.52 : 0.12;
    }
    if (R.lamp) {
      R.lamp.color.setHex(
        n === "Night" || stormWeather ? 0xffe6a8 : 0xffd78e,
      );
    }
    const lowLight = n === "Night" || stormWeather || n === "Sunset";
    if (R.lampGlows) {
      R.lampGlows.visible = tuning.env.lampGlows && lowLight;
    }
    if (R.lampBeams) {
      R.lampBeams.visible =
        tuning.volumetricIntensity > 0 && (n === "Night" || stormWeather || n === "Sunset");
      if (R.lampBeamMat) {
        R.lampBeamMat.opacity =
          (n === "Night" ? 0.16 : stormWeather ? 0.12 : 0.055) *
          tuning.volumetricIntensity;
      }
    }
    if (R.headBeams) {
      R.headBeams.visible =
        tuning.volumetricIntensity > 0 &&
        tuning.env.headlights &&
        (n === "Night" || stormWeather);
    }
    head.intensity =
      tuning.env.headlights && (n === "Night" || stormWeather) ? 165 : 0;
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

    ren.toneMappingExposure =
      R.state.graphicsPreset === "Ultra"
        ? 1.15
        : R.state.graphicsPreset === "High"
          ? 1.11
          : R.state.graphicsPreset === "Medium"
            ? 1.07
            : 1.02;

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
    if (R.shrubMesh) {
      const full = R.shrubMesh.userData.fullCount || 0;
      R.shrubMesh.count = Math.round(full * env.shrubRatio);
      R.shrubMesh.visible = env.shrubRatio > 0;
    }
    if (R.chevronMesh) {
      const full = R.chevronMesh.userData.fullCount || 0;
      R.chevronMesh.count = Math.max(1, Math.round(full * env.chevronRatio));
    }
    if (R.roofMesh) {
      const full = R.roofMesh.userData.fullCount || 0;
      R.roofMesh.count = Math.round(full * env.towerRatio);
    }
    if (R.grandstands) R.grandstands.visible = env.grandstands;
    if (R.mountains) R.mountains.visible = env.mountains;

    if (R.rainGeo && R.maxRainCount) {
      const count = Math.min(R.maxRainCount, pt.rainCount);
      R.rainGeo.setDrawRange(0, count * 2);
    }

    if (R.setCarQuality) R.setCarQuality(tuning);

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
  R.nitroLight = nitroLight;
  R.sky = sky;
  R.sunGlow = sunGlow;
  R.sunGlowMat = sunGlowMat;
  R.sunHaze = sunHaze;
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
  R.buildNormalTexture = buildNormalTexture;
  R.buildPBRSurface = buildPBRSurface;
  R.grit = grit;
  R.radialGlowTexture = radialGlowTexture;
  R.setWeather = setWeather;
  R.applyGraphics = applyGraphics;
  R.getSkyEnvTexture = () => (skyEnvRT ? skyEnvRT.texture : null);
})();
