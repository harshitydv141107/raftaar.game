"use strict";

(() => {
  const R = window.Raftaar;
  if (!R) return;

  R.showNotice(
    "RAFTAAR needs WebGL 2. Enable hardware acceleration or try another compatible browser.",
  );

  let ren;
  try {
    ren = new T.WebGLRenderer({
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    });
  } catch {
    R.renderer = null;
    R.$("begin").disabled = true;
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
  const sampleCounts =
    gl.getInternalformatParameter(
      gl.RENDERBUFFER,
      floatRT ? gl.RGBA16F : gl.RGBA8,
      gl.SAMPLES,
    ) || [];
  const maxSamples = Math.max(
    0,
    ...Array.from(sampleCounts).filter((n) => n <= 4),
  );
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
    threads: navigator.hardwareConcurrency || null,
    memoryGB: navigator.deviceMemory || null,
    maxCube: gl.getParameter(gl.MAX_CUBE_MAP_TEXTURE_SIZE),
    maxRender: Math.min(maxTexSize, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)),
    timer: !!gl.getExtension("EXT_disjoint_timer_query_webgl2"),
  };

  const caps = R.capabilities;
  R.available = (key, v) => {
    if (key === "shadowQuality")
      return R.GRAPHICS_TABLES.shadow[v].size <= caps.maxRender;
    if (key === "textureQuality")
      return R.GRAPHICS_TABLES.texture[v].size <= maxTexSize;
    if (key === "antiAliasing") return supportedAA.includes(v);
    if (key === "reflectionQuality")
      return (
        v === "Off" ||
        (floatRT && R.GRAPHICS_TABLES.reflection[v].cubeSize <= caps.maxCube)
      );
    if (key === "ao") return !v || (floatRT && caps.maxRender >= 4096);
    return true;
  };
  R.supportedSettings = (raw) => {
    const s = R.sanitizeSettings(raw);
    for (const key of [
      "shadowQuality",
      "textureQuality",
      "reflectionQuality",
    ]) {
      while (!R.available(key, s[key])) {
        s[key] = { Ultra: "High", High: "Medium", Medium: "Low", Low: "Off" }[
          s[key]
        ];
      }
    }
    if (!R.available("antiAliasing", s.antiAliasing)) s.antiAliasing = "FXAA";
    if (!R.available("ao", true)) s.ao = false;
    return s;
  };
  for (const [name, preset] of Object.entries(R.GRAPHICS_PRESETS)) {
    R.GRAPHICS_PRESETS[name] = R.supportedSettings(preset);
  }

  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(55, 1, 0.12, 1600);
  const trackedTextures = new Set();

  // Lighting
  const hemi = new T.HemisphereLight(0xdceaff, 0x8e7c6a, 1.5);
  const sun = new T.DirectionalLight(0xffebbd, 3);
  const rim = new T.DirectionalLight(0x88b4ff, 0.55);
  rim.position.set(42, 26, 48);
  scene.add(hemi, sun, sun.target, rim);

  const maxShadowCap = Math.min(4096, caps.maxRender);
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

  const head = new T.SpotLight(0xdff3ff, 0, 145, 0.56, 0.6, 1);
  scene.add(head, head.target);
  // Localized dynamic nitro exhaust bounce light (intensity 0 when idle)
  const nitroLight = new T.PointLight(0x3be8ff, 0, 22, 1.6);
  scene.add(nitroLight);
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
  const haze = { value: 0 };
  const horizon = { value: scene.fog.color };
  sky.material.onBeforeCompile = (shader) => {
    shader.uniforms.haze = haze;
    shader.uniforms.horizon = horizon;
    shader.fragmentShader =
      "uniform float haze; uniform vec3 horizon;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
        #include <map_fragment>
        #ifdef USE_MAP
        float elevation = abs(vMapUv.y-.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, horizon, haze*(1.-smoothstep(.0,.22,elevation)));
        #endif
      `,
      );
  };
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

  // Soft volumetric horizon atmospheric haze band aligned with sun azimuth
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
  sunHaze.scale.set(760, 320, 1);
  sunHaze.renderOrder = -8;
  sunHaze.visible = false;
  scene.add(sunHaze);

  // Environment reflections (IBL)
  let pmrem = floatRT ? new T.PMREMGenerator(ren) : null;
  function ensureSkyEnv() {
    if (
      skyEnvRT ||
      !sky.material.map ||
      !pmrem ||
      R.getActiveTuning().reflection.mode === "none"
    )
      return;
    skyEnvRT = pmrem.fromEquirectangular(sky.material.map);
    scene.environment = skyEnvRT.texture;
  }

  let skyEnvRT = null;
  let liveEnvRT = null;
  let previousEnvRT = null;
  let blendedEnvRT = null;
  let blendStarted = 0;
  let probeFace = 0;
  let lastEnvUpdate = -Infinity;
  let envDirty = true;
  let activeCubeSize = 0;
  let cubeRT = null;
  let cubeCam = null;

  function disposeCubeCam() {
    probeFace = 0;
    if (scene.environment === blendedEnvRT?.texture ||
        scene.environment === previousEnvRT?.texture)
      scene.environment = skyEnvRT?.texture || null;
    blendedEnvRT?.dispose();
    previousEnvRT?.dispose();
    blendedEnvRT = previousEnvRT = null;
    blendMaterial.uniforms.before.value = blendMaterial.uniforms.after.value = null;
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
      generateMipmaps: false,
      minFilter: T.LinearFilter,
    });
    cubeCam = new T.CubeCamera(0.4, 1050, cubeRT);
    cubeCam.coordinateSystem = ren.coordinateSystem;
    cubeCam.updateCoordinateSystem();
    scene.add(cubeCam);
    envDirty = true;
  }

  if (window.alpine) {
    new T.TextureLoader().load(window.alpine, (tex) => {
      tex.colorSpace = T.SRGBColorSpace;
      tex.anisotropy = Math.min(8, maxAniso);
      tex.mapping = T.UVMapping;
      sky.material.map = tex;
      sky.material.needsUpdate = true;
      ensureSkyEnv();
      envDirty = true;
    });
  }

  const skyPosition = new T.Vector3();
  const hiddenCars = [];
  // Interpolate the prefiltered lighting atlas once for all reflective surfaces.
  const blendMaterial = new T.ShaderMaterial({
    uniforms: {
      before: { value: null },
      after: { value: null },
      fraction: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D before, after;
      uniform float fraction;
      void main() {
        gl_FragColor = mix(texture2D(before, vUv), texture2D(after, vUv), fraction);
      }`,
    depthTest: false,
    depthWrite: false,
  });
  function blendReflections(now) {
    if (!previousEnvRT || !liveEnvRT) return;
    const fraction = T.MathUtils.smoothstep(now - blendStarted, 0, 360);
    if (fraction >= 1) {
      scene.environment = liveEnvRT.texture;
      return;
    }
    if (!blendedEnvRT) {
      blendedEnvRT = new T.WebGLRenderTarget(liveEnvRT.width, liveEnvRT.height, {
        type: rtType,
        depthBuffer: false,
      });
      blendedEnvRT.texture.mapping = T.CubeUVReflectionMapping;
    }
    blendMaterial.uniforms.before.value = previousEnvRT.texture;
    blendMaterial.uniforms.after.value = liveEnvRT.texture;
    blendMaterial.uniforms.fraction.value = fraction;
    const target = ren.getRenderTarget();
    quadMesh.material = blendMaterial;
    ren.setRenderTarget(blendedEnvRT);
    ren.render(postScene, postCam);
    ren.setRenderTarget(target);
    scene.environment = blendedEnvRT.texture;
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

    const cubeSize = refl.cubeSize;
    ensureCubeCam(cubeSize);
    const interval =
      R.state.page === "race" || R.state.benchmarking
        ? tuning.reflectionInterval
        : Math.max(1400, refl.interval * 2);
    blendReflections(now);
    if (force || envDirty) probeFace = 0;
    if (probeFace === 0) {
      if (!force && !envDirty && now - lastEnvUpdate < interval) return;
      if (!force && !envDirty && body.position.distanceToSquared(cubeCam.position) < 9)
        return;
      // Hold the origin fixed while spreading the six views over six frames.
      cubeCam.position.copy(body.position).setY(1.35);
      envDirty = false;
    }
    if (probeFace === 6) {
      const next = pmrem.fromCubemap(cubeRT.texture, previousEnvRT);
      previousEnvRT = liveEnvRT;
      liveEnvRT = next;
      scene.environment = previousEnvRT?.texture || next.texture;
      probeFace = 0;
      lastEnvUpdate = blendStarted = now;
      return;
    }

    const previous = scene.environment;
    const target = ren.getRenderTarget();
    const shadowUpdate = ren.shadowMap.autoUpdate;
    const shadowDirty = ren.shadowMap.needsUpdate;
    const position = skyPosition.copy(sky.position);
    const visible = body.visible;
    const prevSunGlow = sunGlow.visible;
    const prevSunHaze = sunHaze.visible;
    try {
      body.visible = false;
      sunGlow.visible = false;
      sunHaze.visible = false;
      for (const opponent of R.state.opponents) {
        if (!opponent.m.visible) continue;
        hiddenCars.push(opponent.m);
        opponent.m.visible = false;
      }
      scene.environment = skyEnvRT?.texture || null;
      sky.position.copy(cubeCam.position);
      ren.shadowMap.autoUpdate = ren.shadowMap.needsUpdate = false;
      if (tuning.realistic) R.circuit?.excludeFromProbe(true);
      ren.setRenderTarget(cubeRT, probeFace);
      ren.render(scene, cubeCam.children[probeFace]);
      probeFace++;
    } finally {
      ren.setRenderTarget(target);
      for (const car of hiddenCars) car.visible = true;
      hiddenCars.length = 0;
      if (tuning.realistic) R.circuit?.excludeFromProbe(false);
      ren.shadowMap.autoUpdate = shadowUpdate;
      ren.shadowMap.needsUpdate = shadowDirty;
      sky.position.copy(position);
      body.visible = visible;
      sunGlow.visible = prevSunGlow;
      sunHaze.visible = prevSunHaze;
      scene.environment = previous;
    }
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
      uniform vec2 uViewport;
      varying vec2 vUv;
      void main() {
        vec3 col = texture2D(tDiffuse, vUv * uViewport).rgb;
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float knee = uThreshold * 0.45;
        float soft = clamp(lum - uThreshold + knee, 0.0, 2.0 * knee);
        soft = (soft * soft) / (4.0 * knee + 0.0001);
        float contrib = max(soft, lum - uThreshold) / max(lum, 0.0001);
        gl_FragColor = vec4(min(col * contrib, vec3(6.5)), 1.0);
      }
    `,
    uniforms: {
      tDiffuse: { value: null },
      uThreshold: { value: 0.9 },
      uViewport: { value: new T.Vector2(1, 1) },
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

  // Weather-aware cinematic split-tone color grading presets
  const GRADE_PRESETS = {
    Day: {
      shadow: new T.Color(0.95, 0.99, 1.04),
      highlight: new T.Color(1.03, 1.01, 0.97),
      saturation: 1.08,
    },
    Sunset: {
      shadow: new T.Color(0.94, 0.91, 1.12),
      highlight: new T.Color(1.08, 0.98, 0.88),
      saturation: 1.14,
    },
    Night: {
      shadow: new T.Color(0.82, 0.95, 1.15),
      highlight: new T.Color(1.12, 1.02, 0.86),
      saturation: 1.07,
    },
    Fog: {
      shadow: new T.Color(0.92, 0.97, 1.04),
      highlight: new T.Color(1.01, 1.02, 1.03),
      saturation: 0.92,
    },
    Thunderstorm: {
      shadow: new T.Color(0.86, 0.95, 1.06),
      highlight: new T.Color(0.96, 1.01, 1.06),
      saturation: 0.88,
    },
  };
  const curGradeShadow = new T.Color(0.94, 0.91, 1.12);
  const curGradeHighlight = new T.Color(1.08, 0.98, 0.88);
  let curGradeSat = 1.12;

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
      uniform vec2 uViewport;
      uniform float uGrade;
      uniform vec3 uGradeShadow;
      uniform vec3 uGradeHighlight;
      uniform float uGradeSat;
      uniform sampler2D tDepth;
      uniform vec2 uClip;
      uniform float uOcclusion;

      float eyeDepth(vec2 uv) {
        float z = texture2D(tDepth, uv).r;
        return uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x));
      }
      // Paired depth taps reject flat slopes and distant silhouettes.
      float occlusion(vec2 uv, float z, vec2 axis) {
        float a = z - eyeDepth(uv + axis);
        float b = z - eyeDepth(uv - axis);
        return smoothstep(.02,.24,a+b) * (1.0-smoothstep(.35,1.6,max(abs(a),abs(b))));
      }
      varying vec2 vUv;

      vec3 sampleScene(vec2 uv) {
        vec3 rgbM = texture2D(tDiffuse, uv).rgb;
        if (uFxaa > 0.5) {
          vec3 rgbNW = texture2D(tDiffuse, uv + vec2(-1.0, -1.0) * uTexel).rgb;
          vec3 rgbNE = texture2D(tDiffuse, uv + vec2( 1.0, -1.0) * uTexel).rgb;
          vec3 rgbSW = texture2D(tDiffuse, uv + vec2(-1.0,  1.0) * uTexel).rgb;
          vec3 rgbSE = texture2D(tDiffuse, uv + vec2( 1.0,  1.0) * uTexel).rgb;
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
          vec3 filtered = (lumaB < lumaMin || lumaB > lumaMax) ? rgbA : rgbB;
          float edge = (lumaMax - lumaMin) / max(.15, lumaMax);
          rgbM = mix(rgbM, filtered, smoothstep(.08, .25, edge));
        }
        return rgbM;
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
        vec2 uv = vUv * uViewport;
        vec3 col = sampleScene(uv);
        if (uOcclusion > .5) {
          float z = eyeDepth(uv);
          vec2 r = uTexel * clamp(65.0/z, 2.0, 11.0);
          float ao = occlusion(uv,z,vec2(r.x,0.0)) + occlusion(uv,z,vec2(0.0,r.y))
                   + occlusion(uv,z,r*.48) + occlusion(uv,z,vec2(r.x,-r.y)*.48);
          col *= 1.0 - ao*.074*(1.0-smoothstep(18.,42.,z));
        }

        if (uMotionBlur > 0.002) {
          vec2 center = vUv - vec2(0.5, 0.45);
          float radial = length(center);
          vec2 vel = center * (uMotionBlur * 0.022 * radial) + vec2(uSteer * uMotionBlur * 0.009, 0.0);
          vec3 acc = col * 0.4;
          acc += texture2D(tDiffuse, uViewport * clamp(vUv - vel * 0.35, 0.0, 1.0)).rgb * 0.22;
          acc += texture2D(tDiffuse, uViewport * clamp(vUv - vel * 0.70, 0.0, 1.0)).rgb * 0.16;
          acc += texture2D(tDiffuse, uViewport * clamp(vUv - vel * 1.05, 0.0, 1.0)).rgb * 0.12;
          acc += texture2D(tDiffuse, uViewport * clamp(vUv + vel * 0.30, 0.0, 1.0)).rgb * 0.10;
          col = acc;
        }

        if (uBloomStrength > 0.001) {
          col += texture2D(tBloom, vUv).rgb * uBloomStrength;
        }

        col = acesFilm(col * uExposure);
        float luma = dot(col, vec3(.2126, .7152, .0722));
        vec3 graded = mix(vec3(luma), col, uGradeSat);
        graded *= mix(uGradeShadow, uGradeHighlight, smoothstep(.08, .82, luma));
        graded = mix(graded, smoothstep(vec3(0.), vec3(1.), graded), .14);
        col = mix(col, graded, uGrade);
        col *= 1.0 - uGrade*.24*dot(vUv-.5,vUv-.5);
        col = linearToSrgb(col);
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
      uViewport: { value: new T.Vector2(1, 1) },
      uGrade: { value: 0 },
      uGradeShadow: { value: new T.Color(0.94, 0.91, 1.12) },
      uGradeHighlight: { value: new T.Color(1.08, 0.98, 0.88) },
      uGradeSat: { value: 1.12 },
      tDepth: { value: null },
      uClip: { value: new T.Vector2() },
      uOcclusion: { value: 0 },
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
    return s.bloom || s.motionBlur || s.ao || s.antiAliasing !== "Off";
  }

  function ensurePostTargets() {
    const s = R.state.graphicsSettings;
    const size = ren.getDrawingBufferSize(bufferSize);
    const w = Math.max(1, Math.floor(size.x));
    const h = Math.max(1, Math.floor(size.y));
    const wantSamples =
      s.antiAliasing === "MSAA" && supportsMSAA ? maxSamples : 0;

    if (
      sceneRT &&
      rtW === w &&
      rtH === h &&
      rtSamples === wantSamples &&
      Boolean(sceneRT.depthTexture) === s.ao &&
      Boolean(bloomA) === s.bloom
    )
      return;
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

    if (s.ao) sceneRT.depthTexture = new T.DepthTexture(w, h);
    if (!s.bloom) return;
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
      ren.setRenderTarget(null);
      ren.render(scene, cam);
      return;
    }

    const prevTone = ren.toneMapping;
    ren.toneMapping = T.NoToneMapping;
    ren.setRenderTarget(sceneRT);
    ren.render(scene, cam);

    if (tuning.bloomStrength && bloomA && bloomB) {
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

    const gTarget = GRADE_PRESETS[R.state.weather] || GRADE_PRESETS.Sunset;
    curGradeShadow.lerp(gTarget.shadow, 0.14);
    curGradeHighlight.lerp(gTarget.highlight, 0.14);
    curGradeSat += (gTarget.saturation - curGradeSat) * 0.14;

    const uniforms = compositeMat.uniforms;
    uniforms.uGrade.value = tuning.profile.grade;
    uniforms.uGradeShadow.value.copy(curGradeShadow);
    uniforms.uGradeHighlight.value.copy(curGradeHighlight);
    uniforms.uGradeSat.value = curGradeSat;
    uniforms.tDepth.value = sceneRT.depthTexture;
    uniforms.uClip.value.set(cam.near, cam.far);
    uniforms.uOcclusion.value = tuning.ao ? 1 : 0;
    uniforms.tDiffuse.value = sceneRT.texture;
    compositeMat.uniforms.tBloom.value = bloomA ? bloomA.texture : null;
    compositeMat.uniforms.uTexel.value.set(1 / rtW, 1 / rtH);
    compositeMat.uniforms.uBloomStrength.value = tuning.bloomStrength;
    compositeMat.uniforms.uMotionBlur.value = tuning.motionBlur
      ? motionAmount
      : 0;
    compositeMat.uniforms.uSteer.value = steerAmount;
    compositeMat.uniforms.uFxaa.value = s.antiAliasing === "FXAA" ? 1 : 0;
    compositeMat.uniforms.uExposure.value = ren.toneMappingExposure;

    quadMesh.material = compositeMat;
    ren.toneMapping = T.NoToneMapping;
    ren.setRenderTarget(null);
    ren.render(postScene, postCam);
    ren.toneMapping = prevTone;
  }

  const bufferSize = new T.Vector2();
  function resize() {
    if (R.state.contextLost) return;
    const { profile, settings, scale } = R.getActiveTuning();
    const w = Math.max(1, innerWidth),
      h = Math.max(1, innerHeight);
    const post = needsPostPass();
    const base = settings.resolutionScale / 100;
    const ceiling = Math.min(
      Math.min(devicePixelRatio || 1, profile.dpr) * base,
      caps.maxRender / Math.max(w, h),
      Math.sqrt(profile.pixels / (w * h)),
    );
    const ratio = (ceiling * scale) / base;
    R.internalWidth = Math.max(1, Math.floor(w * ratio));
    R.internalHeight = Math.max(1, Math.floor(h * ratio));
    const output = post ? ceiling : ratio;
    if (
      ren.domElement.width !== Math.floor(w * output) ||
      ren.domElement.height !== Math.floor(h * output)
    ) {
      ren.setDrawingBufferSize(w, h, output);
    }
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    if (post) {
      ensurePostTargets();
      // Keep allocations at the chosen ceiling, shrink only the active viewport.
      sceneRT.viewport.set(0, 0, R.internalWidth, R.internalHeight);
      sceneRT.scissor.copy(sceneRT.viewport);
      sceneRT.scissorTest = true;
      for (const mat of [brightMat, compositeMat]) {
        mat.uniforms.uViewport.value.set(
          R.internalWidth / rtW,
          R.internalHeight / rtH,
        );
      }
    } else if (sceneRT) disposePostTargets();
    R.state.needsRender = true;
  }
  let resizePending = false;
  addEventListener("resize", () => {
    if (resizePending) return;
    resizePending = true;
    requestAnimationFrame(() => {
      resizePending = false;
      resize();
    });
  });

  function applyRange(tuning) {
    const far = R.WEATHER_MODES[R.state.weather][6];
    scene.fog.far = far * tuning.distance.fogScale * tuning.range;
    if (tuning.realistic && R.state.weather === "Thunderstorm")
      scene.fog.far *= 0.84;
    scene.fog.near = Math.min(48, scene.fog.far * 0.24);
    cam.far = tuning.distance.camFar * tuning.range;
    sky.scale.setScalar(Math.min(1, cam.far / 1000));
    cam.updateProjectionMatrix();
    if (R.rainGeo) R.rainGeo.setDrawRange(0, tuning.particle.rainCount * 2);
  }

  R.adapt = (level) => {
    const tuning = R.setTuning(R.state.graphicsSettings, level);
    applyRange(tuning);
    resize();
  };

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
    trackedTextures.add(tex);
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

  // Build a tileable tangent-space normal map from a grayscale canvas (Sobel)
  function buildNormalFromCanvas(srcCanvas, strength = 1.8) {
    const size = srcCanvas.width;
    const h = srcCanvas.height;
    const sctx = srcCanvas.getContext("2d");
    const src = sctx.getImageData(0, 0, size, h).data;
    const outCanvas = document.createElement("canvas");
    outCanvas.width = size;
    outCanvas.height = h;
    const octx = outCanvas.getContext("2d");
    const img = octx.createImageData(size, h);
    const d = img.data;
    const lum = (x, y) => {
      const wx = ((x % size) + size) % size;
      const wy = ((y % h) + h) % h;
      const i = (wy * size + wx) * 4;
      return (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255;
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < size; x++) {
        const dx =
          (lum(x + 1, y - 1) +
            2 * lum(x + 1, y) +
            lum(x + 1, y + 1) -
            (lum(x - 1, y - 1) + 2 * lum(x - 1, y) + lum(x - 1, y + 1))) *
          strength;
        const dy =
          (lum(x - 1, y + 1) +
            2 * lum(x, y + 1) +
            lum(x + 1, y + 1) -
            (lum(x - 1, y - 1) + 2 * lum(x, y - 1) + lum(x + 1, y - 1))) *
          strength;
        const inv = 1 / Math.hypot(dx, dy, 1);
        const idx = (y * size + x) * 4;
        d[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
        d[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
        d[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        d[idx + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    const tex = new T.CanvasTexture(outCanvas);
    tex.colorSpace = T.NoColorSpace;
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    return tex;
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
    const [tint, fog, light, power, ambient, env] = R.WEATHER_MODES[n];

    haze.value = n === "Fog" ? 1 : n === "Thunderstorm" ? 0.85 : 0.28;
    sky.material.color.setHex(tint);
    scene.fog.color.setHex(fog);
    applyRange(tuning);
    rim.visible = s.profile !== "Low";
    head.visible =
      tuning.env.headlights && ["Night", "Thunderstorm", "Fog"].includes(n);
    sun.color.setHex(light);
    sun.intensity = power;
    hemi.intensity = ambient;
    rim.intensity = tuning.env.headlights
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
      sunHaze.visible = tuning.level < 8 && s.profile !== "Low";
      horizonGlowMat.color.setHex(0xd8ecff);
      horizonGlowMat.opacity = 0.34;
    } else if (n === "Sunset") {
      sunGlow.visible = true;
      sunGlowMat.color.setHex(0xff9d5c);
      sunGlowMat.opacity = 0.95;
      sunGlow.scale.set(320, 320, 1);
      sunHaze.visible = tuning.level < 8 && s.profile !== "Low";
      horizonGlowMat.color.setHex(0xff8e52);
      horizonGlowMat.opacity = 0.58;
    } else if (n === "Night") {
      sunGlow.visible = true;
      sunGlowMat.color.setHex(0x9fb8ff);
      sunGlowMat.opacity = 0.34;
      sunGlow.scale.set(130, 130, 1);
      sunHaze.visible = false;
    } else {
      sunGlow.visible = false;
      sunHaze.visible = false;
    }

    const stormWeather = n === "Thunderstorm";
    const activeRain = stormWeather && s.weatherEffects;
    R.state.targetWetness = activeRain ? 1.0 : 0.0;
    if (R.rain) R.rain.visible = activeRain;
    if (R.roadUniforms) {
      R.roadUniforms.uRipples.value =
        activeRain && s.profile !== "Low" ? 1.0 : 0.0;
    }
    if (R.lampBeams) {
      const showBeams =
        tuning.level < 8 &&
        s.profile !== "Low" &&
        (n === "Night" || stormWeather || n === "Sunset" || n === "Fog");
      R.lampBeams.visible = showBeams;
      if (R.lampBeamMat) {
        R.lampBeamMat.opacity =
          n === "Night"
            ? 0.16
            : stormWeather || n === "Fog"
              ? 0.11
              : 0.05;
      }
    }
    if (R.mountains)
      R.mountains.visible =
        tuning.env.mountains && n !== "Fog" && !stormWeather;
    if (R.road) {
      R.road.roughnessMap = activeRain ? R.puddleMap : null;
      R.road.roughness = activeRain ? 0.9 : 0.58;
      R.road.metalness = activeRain ? 0.48 : 0.08;
      R.road.bumpScale = activeRain
        ? 0.022
        : s.textureQuality === "Low"
          ? 0
          : 0.036;
      R.road.envMapIntensity =
        (activeRain ? 2.9 : 1.3) * tuning.reflection.envScale;
      R.road.needsUpdate = true;
    }
    R.lightBuildings?.(n);
    if (R.lamp) {
      R.lamp.color.setHex(n === "Night" || stormWeather ? 0xffe6a8 : 0xffd78e);
    }
    if (R.lampGlows) {
      R.lampGlows.visible =
        tuning.env.lampGlows &&
        (n === "Night" || stormWeather || n === "Sunset");
    }
    head.intensity = head.visible ? 148 : 0;
    if (tuning.realistic) {
      const night = n === "Night",
        mist = n === "Fog";
      // Reduce the cool fill and the specular response of dry asphalt.
      rim.intensity *= 0.52;
      scene.environmentIntensity *= night ? 0.68 : 0.72;
      sky.material.color.setHex(
        stormWeather ? 0x52606d : night ? 0x293759 : tint,
      );
      haze.value = mist ? 1 : stormWeather ? 0.98 : night ? 0.48 : 0.19;
      if (stormWeather || mist) {
        sun.intensity *= 0.6;
        sun.castShadow = tuning.shadow.enabled;
        hemi.intensity *= 0.95;
      } else sun.castShadow = tuning.shadow.enabled;
      if (night) {
        hemi.intensity = 0.91;
        sun.intensity = 0.72;
      }
      if (head.visible) head.intensity = night ? 172 : 98;
      R.road.roughness = activeRain ? 1 : 0.82;
      R.road.metalness = activeRain ? 0.19 : 0.015;
      R.road.bumpScale = activeRain ? 0.012 : 0.022;
      R.road.color.setHex(activeRain ? 0x989fa8 : 0xc5c4c0);
      R.road.envMapIntensity =
        (activeRain ? 1.32 : 0.54) * tuning.reflection.envScale;
      sunGlowMat.opacity *= 0.65;
      ren.toneMappingExposure = night ? 1.04 : tuning.profile.exposure;
    } else {
      R.road.color.setHex(0xffffff);
      sun.castShadow = tuning.shadow.enabled;
    }
    R.circuit?.weather(n, tuning.realistic);
    if (R.rain) R.rain.material.opacity = tuning.realistic ? 0.24 : 0.38;
    envDirty = true;
    R.state.needsRender = true;
    if (R.markOption) R.markOption("weather", n);
  }

  let appliedTexQuality = R.state.graphicsSettings.textureQuality;

  function applyGraphics(settingsOrPreset, persist = true) {
    let next;
    if (typeof settingsOrPreset === "string") {
      const preset = R.GRAPHICS_PRESETS[settingsOrPreset];
      if (!Object.hasOwn(R.profiles, settingsOrPreset)) return;
      next = R.cloneSettings(preset);
    } else {
      next = R.sanitizeSettings(settingsOrPreset);
    }
    next = R.supportedSettings(next);
    R.state.graphicsSettings = next;
    R.state.graphicsPreset = R.detectPresetName(next);
    const saved = persist && R.saveGraphics(next, R.state.perfOverlay);
    R.performance?.reset();
    const tuning = R.setTuning(next);
    if (R.state.contextLost) return saved;
    const sh = tuning.shadow;
    const tx = tuning.texture;

    const rf = tuning.reflection;

    ren.toneMappingExposure = tuning.profile.exposure;
    ren.domElement.style.filter = needsPostPass()
      ? "none"
      : "contrast(1.04) saturate(1.08)";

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
    const span = tuning.realistic ? 46 : 52;
    Object.assign(sun.shadow.camera, {
      left: -span,
      right: span,
      top: span,
      bottom: -span,
    });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = tuning.realistic ? -0.00011 : -0.00016;
    sun.shadow.normalBias = tuning.realistic ? 0.032 : 0.026;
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

    ensureSkyEnv();

    R.setCircuitQuality?.(tuning);

    // Car material simplification vs PBR glossy reflections
    if (R.setCarQuality) R.setCarQuality(tuning);

    // Reflection pipeline
    if (rf.mode === "live") {
      ensureCubeCam(rf.cubeSize);
    } else {
      disposeCubeCam();
      scene.environment =
        rf.mode === "sky" && skyEnvRT ? skyEnvRT.texture : null;
    }

    envDirty = true;
    resize();
    setWeather(R.state.weather);

    if (R.syncGraphicsUI && !R.state.benchmarking) R.syncGraphicsUI();
    R.state.needsRender = true;
    return saved;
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
  // Compile against the same target as the race so the color-space and
  // tone-mapping shader variants are ready before the countdown.
  R.prepareCar = (model) => {
    if (R.state.contextLost) return;
    const target = ren.getRenderTarget();
    try {
      ren.setRenderTarget(sceneRT);
      ren.compile(model, cam, scene);
    } finally {
      ren.setRenderTarget(target);
    }
  };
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
  R.buildNormalFromCanvas = buildNormalFromCanvas;
  R.radialGlowTexture = radialGlowTexture;
  R.setWeather = setWeather;
  R.applyGraphics = applyGraphics;
  // Release listeners and stale GPU handles while their original context is
  // lost. CPU geometry, textures and the active race remain available.
  R.releaseGraphics = () => {
    const resources = new Set([quadGeo, brightMat, blurMat, compositeMat, blendMaterial]);
    scene.traverse((node) => {
      if (node.geometry) resources.add(node.geometry);
      if (node.isInstancedMesh) resources.add(node);
      if (node.customDepthMaterial) resources.add(node.customDepthMaterial);
      if (node.material) {
        resources.add(node.material);
        for (const v of Object.values(node.material)) {
          if (v?.isTexture) resources.add(v);
        }
      }
    });
    resources.forEach((resource) => resource.dispose());
    R.circuit?.dispose();
    R.disposeDetail?.();
    R.releaseGrid?.(true);
    pmrem?.dispose();
    pmrem = null;
    disposePostTargets();
    disposeCubeCam();
    skyEnvRT?.dispose();
    skyEnvRT = scene.environment = null;
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  };
  R.restoreGraphics = () => {
    pmrem = floatRT ? new T.PMREMGenerator(ren) : null;
    applyGraphics(R.state.graphicsSettings, false);
    ren.shadowMap.needsUpdate = true;
  };
})();
