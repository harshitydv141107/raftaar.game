"use strict";

(() => {
  const R = window.Raftaar;
  if (!R || !R.renderer) return;

  const {
    scene,
    mat,
    add,
    texture,
    registerTexture,
    buildPBRSurface,
    radialGlowTexture,
    createRng,
    at,
    place,
    LEN,
    track,
  } = R;

  // Deterministic PRNG for reproducible environment layout
  const rng = createRng(20261227);

  const groups = {
    Janwar: new T.Group(),
    Ped: new T.Group(),
    Buildings: new T.Group(),
  };
  Object.values(groups).forEach((g) => scene.add(g));

  // Initial full PBR surface maps (albedo + tangent-space normalMap + roughnessMap)
  let asphaltMaps = buildPBRSurface("asphalt", 1024, false);
  let grassMaps = buildPBRSurface("grass", 1024, false);
  let gravelMaps = buildPBRSurface("gravel", 512, false);

  function makePuddleMap(size) {
    const prng = createRng(404);
    return texture(
      size,
      size,
      (ctx, w, h) => {
        ctx.fillStyle = "#5c5c5c";
        ctx.fillRect(0, 0, w, h);
        const sScale = w / 1024;
        const count = Math.round(90 * Math.max(0.35, sScale));
        for (let i = 0; i < count; i++) {
          const px = prng() * w;
          const py = prng() * h;
          const rx = (28 + prng() * 115) * sScale;
          const ry = (50 + prng() * 200) * sScale;
          const g = ctx.createRadialGradient(
            px,
            py,
            6 * sScale,
            px,
            py,
            Math.max(rx, ry),
          );
          g.addColorStop(0, "#040404");
          g.addColorStop(0.55, "#121212d0");
          g.addColorStop(1, "#5c5c5c00");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(px, py, rx, ry, (prng() - 0.5) * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }
      },
      false,
      false,
    );
  }
  let puddleMap = makePuddleMap(1024);
  grassMaps.map.repeat.set(82, 82);
  grassMaps.normalMap.repeat.set(82, 82);
  grassMaps.roughnessMap.repeat.set(82, 82);
  gravelMaps.map.repeat.set(1, 3);
  gravelMaps.normalMap.repeat.set(1, 3);
  gravelMaps.roughnessMap.repeat.set(1, 3);

  // GPU shader uniforms for dynamic wet asphalt, darkened puddles & animated rain ripples
  const roadShaderUniforms = {
    uWetness: { value: 0.0 },
    uTime: { value: 0.0 },
    uRipples: { value: 0.0 },
  };

  const road = mat(0xffffff, {
    map: asphaltMaps.map,
    normalMap: asphaltMaps.normalMap,
    normalScale: new T.Vector2(0.85, 0.85),
    roughnessMap: asphaltMaps.roughnessMap,
    roughness: 0.86,
    metalness: 0.08,
    envMapIntensity: 1.35,
  });

  road.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = roadShaderUniforms.uWetness;
    shader.uniforms.uTime = roadShaderUniforms.uTime;
    shader.uniforms.uRipples = roadShaderUniforms.uRipples;

    shader.vertexShader =
      `varying vec3 vWetWorldPos;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <worldpos_vertex>",
      `#include <worldpos_vertex>
       vWetWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
    );

    shader.fragmentShader =
      `uniform float uWetness;
       uniform float uTime;
       uniform float uRipples;
       varying vec3 vWetWorldPos;
       float wetHash(vec2 p) {
         return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
       }
       float wetNoise(vec2 p) {
         vec2 i = floor(p);
         vec2 f = fract(p);
         f = f * f * (3.0 - 2.0 * f);
         float a = wetHash(i);
         float b = wetHash(i + vec2(1.0, 0.0));
         float c = wetHash(i + vec2(0.0, 1.0));
         float d = wetHash(i + vec2(1.0, 1.0));
         return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
       }
       vec2 rippleGrad(vec2 wp, float t) {
         vec2 cell = floor(wp * 0.55);
         vec2 local = fract(wp * 0.55) - 0.5;
         float rnd = wetHash(cell);
         float phase = fract(t * 1.15 + rnd);
         float d = length(local);
         float ring = sin((d - phase * 0.48) * 52.0) * exp(-d * 6.5) * (1.0 - phase);
         return normalize(local + 0.0001) * ring;
       }\n` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
       float wetMask = smoothstep(0.42, 0.7, wetNoise(vWetWorldPos.xz * 0.055) * 0.7 + wetNoise(vWetWorldPos.xz * 0.14) * 0.3);
       if (uWetness > 0.005) {
         float darken = mix(0.66, 0.38, wetMask);
         diffuseColor.rgb *= mix(1.0, darken, uWetness);
       }`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
       if (uWetness > 0.005) {
         float wetRough = mix(0.30, 0.045, wetMask);
         roughnessFactor = mix(roughnessFactor, wetRough, uWetness);
       }`,
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
       if (uWetness > 0.01 && uRipples > 0.5) {
         vec2 rg = rippleGrad(vWetWorldPos.xz, uTime) + rippleGrad(vWetWorldPos.xz + vec2(3.7, 1.9), uTime * 1.31);
         normal = normalize(normal + vec3(rg.x, 0.0, rg.y) * (0.095 * wetMask * uWetness));
       }`,
    );
  };
  road.customProgramCacheKey = () => "raftaar-wet-asphalt-v1";

  const shoulderMat = mat(0xffffff, {
    map: gravelMaps.map,
    normalMap: gravelMaps.normalMap,
    normalScale: new T.Vector2(0.75, 0.75),
    roughnessMap: gravelMaps.roughnessMap,
    roughness: 0.94,
    metalness: 0.02,
  });

  const groundMat = mat(0xffffff, {
    map: grassMaps.map,
    normalMap: grassMaps.normalMap,
    normalScale: new T.Vector2(0.45, 0.45),
    roughnessMap: grassMaps.roughnessMap,
    roughness: 0.98,
    metalness: 0.0,
  });

  const ground = add(
    new T.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2),
    groundMat,
    150,
    -0.075,
    -60,
  );
  ground.castShadow = false;

  function applyTexProps(tex, tx) {
    const maxA = R.capabilities ? R.capabilities.maxAnisotropy : 4;
    tex.anisotropy = Math.min(tx.anisotropy, maxA);
    tex.generateMipmaps = tx.mipmaps;
    tex.minFilter = tx.mipmaps ? T.LinearMipmapLinearFilter : T.LinearFilter;
    tex.needsUpdate = true;
  }

  function disposeBundle(bundle) {
    if (!bundle) return;
    bundle.map.dispose();
    bundle.normalMap.dispose();
    bundle.roughnessMap.dispose();
  }

  function rebuildWorldTextures(tx) {
    const size = tx.size || 1024;
    const oldAsphalt = asphaltMaps;
    const oldGrass = grassMaps;
    const oldGravel = gravelMaps;
    const oldPuddle = puddleMap;

    asphaltMaps = buildPBRSurface("asphalt", size, false);
    grassMaps = buildPBRSurface("grass", size, false);
    gravelMaps = buildPBRSurface("gravel", Math.max(256, size / 2), false);
    puddleMap = makePuddleMap(size);

    grassMaps.map.repeat.set(82, 82);
    grassMaps.normalMap.repeat.set(82, 82);
    grassMaps.roughnessMap.repeat.set(82, 82);
    gravelMaps.map.repeat.set(1, 3);
    gravelMaps.normalMap.repeat.set(1, 3);
    gravelMaps.roughnessMap.repeat.set(1, 3);

    for (const bundle of [asphaltMaps, grassMaps, gravelMaps]) {
      applyTexProps(bundle.map, tx);
      applyTexProps(bundle.normalMap, tx);
      applyTexProps(bundle.roughnessMap, tx);
    }
    applyTexProps(puddleMap, tx);

    const low = tx.size <= 256;
    road.map = asphaltMaps.map;
    road.normalMap = low ? null : asphaltMaps.normalMap;
    if (road.roughnessMap === oldPuddle) road.roughnessMap = puddleMap;
    else road.roughnessMap = asphaltMaps.roughnessMap;
    road.needsUpdate = true;

    groundMat.map = grassMaps.map;
    groundMat.normalMap = low ? null : grassMaps.normalMap;
    groundMat.roughnessMap = grassMaps.roughnessMap;
    groundMat.needsUpdate = true;

    shoulderMat.map = gravelMaps.map;
    shoulderMat.normalMap = low ? null : gravelMaps.normalMap;
    shoulderMat.roughnessMap = gravelMaps.roughnessMap;
    shoulderMat.needsUpdate = true;

    R.asphaltRoughness = asphaltMaps.roughnessMap;
    R.puddleMap = puddleMap;

    disposeBundle(oldAsphalt);
    disposeBundle(oldGrass);
    disposeBundle(oldGravel);
    oldPuddle.dispose();
  }

  // Distant snow-tipped alpine mountain ring
  function buildMountainRing() {
    const group = new T.Group();
    const segs = 128;
    const innerR = 540;
    const outerR = 920;
    const positions = [];
    const colors = [];
    const indices = [];
    const lowCol = new T.Color(0x3a4858);
    const midCol = new T.Color(0x566678);
    const snowCol = new T.Color(0xe4edf5);
    const tmpCol = new T.Color();
    const cx = 165;
    const cz = -70;

    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ridge =
        Math.sin(a * 5 + 0.4) * 34 +
        Math.sin(a * 11 + 1.7) * 22 +
        Math.cos(a * 19 + 0.9) * 12 +
        Math.sin(a * 31) * 7;
      const h = Math.max(24, 70 + ridge);
      const rPeak = innerR + 120 + Math.sin(a * 7) * 35;

      positions.push(cx + Math.cos(a) * innerR, -4, cz + Math.sin(a) * innerR);
      colors.push(lowCol.r, lowCol.g, lowCol.b);

      positions.push(cx + Math.cos(a) * rPeak, h, cz + Math.sin(a) * rPeak);
      if (h > 88) {
        tmpCol.copy(midCol).lerp(snowCol, Math.min(1, (h - 88) / 28));
      } else {
        tmpCol.copy(lowCol).lerp(midCol, (h - 24) / 66);
      }
      colors.push(tmpCol.r, tmpCol.g, tmpCol.b);

      positions.push(cx + Math.cos(a) * outerR, -8, cz + Math.sin(a) * outerR);
      colors.push(lowCol.r * 0.85, lowCol.g * 0.85, lowCol.b * 0.9);
    }

    for (let i = 0; i < segs; i++) {
      const a = i * 3;
      const b = (i + 1) * 3;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
      indices.push(a + 1, a + 2, b + 1, b + 1, a + 2, b + 2);
    }

    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.95,
        metalness: 0.0,
        flatShading: true,
      }),
    );
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    group.add(mesh);
    scene.add(group);
    return group;
  }
  const mountains = buildMountainRing();

  function strip(left, right, height, material, dash = 0) {
    const vertices = [];
    const uv = [];
    const indices = [];
    const steps = Math.ceil(LEN / (dash || 1.6));
    for (let i = 0; i < steps; i++) {
      const d = (LEN * i) / steps;
      const e = d + (LEN / steps) * (dash ? 0.46 : 1);
      const base = vertices.length / 3;
      for (const dist of [d, e]) {
        for (const offset of [left, right]) {
          const p = at(dist, offset).p;
          vertices.push(p.x, height, p.z);
          uv.push(Number(offset === right), dist / 24);
        }
      }
      indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const surface = add(geo, material);
    surface.castShadow = false;
  }

  strip(-12, 12, 0, road);

  // Subtle weathered painted curb textures
  const curbWear = texture(128, 128, (ctx) => {
    const prng = createRng(707);
    ctx.fillStyle = "#e8e8e8";
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = prng() > 0.5 ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.06)";
      ctx.fillRect(prng() * 128, prng() * 128, 2 + prng() * 6, 4 + prng() * 18);
    }
  });
  const white = mat(0xf4efe3, { map: curbWear, roughness: 0.48, metalness: 0.04 });
  const red = mat(0xd13318, { map: curbWear, roughness: 0.42, metalness: 0.06 });
  const steel = mat(0xc7d0d9, {
    metalness: 0.88,
    roughness: 0.2,
    envMapIntensity: 2.0,
  });
  const concrete = mat(0x6d747e, { roughness: 0.88, metalness: 0.04 });

  for (const s of [-1, 1]) {
    strip(s * 12.42, s * 14.3, -0.025, shoulderMat);
    strip(s * 4 - 0.08, s * 4 + 0.08, 0.016, white, 11);
    strip(s * 11.44 - 0.105, s * 11.44 + 0.105, 0.02, white);
    strip(s * 12.04 - 0.39, s * 12.04 + 0.39, 0.028, white);
    strip(s * 12.04 - 0.39, s * 12.04 + 0.39, 0.032, red, 4);
  }
  // Subtle concrete sidewalk strip along the city tower side
  strip(14.3, 18.0, -0.015, concrete);

  function instances(geometry, material, items, parent = scene) {
    if (!items.length) return null;
    const mesh = new T.InstancedMesh(geometry, material, items.length);
    const tmp = new T.Object3D();
    items.forEach(([pos, w, h, d, angle = 0, color], i) => {
      tmp.position.copy(pos);
      tmp.rotation.y = angle;
      tmp.scale.set(w, h, d);
      tmp.updateMatrix();
      mesh.setMatrixAt(i, tmp.matrix);
      if (color != null) mesh.setColorAt(i, new T.Color(color));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.fullCount = items.length;
    parent.add(mesh);
    return mesh;
  }

  // Full PBR architectural facade texture set for city towers
  function buildFacadeMaps() {
    const prng = createRng(909);
    const w = 256;
    const h = 512;
    const aCan = document.createElement("canvas");
    const eCan = document.createElement("canvas");
    const rCan = document.createElement("canvas");
    const mCan = document.createElement("canvas");
    for (const c of [aCan, eCan, rCan, mCan]) {
      c.width = w;
      c.height = h;
    }
    const actx = aCan.getContext("2d");
    const ectx = eCan.getContext("2d");
    const rctx = rCan.getContext("2d");
    const mctx = mCan.getContext("2d");

    // Concrete/cladding base
    actx.fillStyle = "#394452";
    actx.fillRect(0, 0, w, h);
    ectx.fillStyle = "#000000";
    ectx.fillRect(0, 0, w, h);
    rctx.fillStyle = "#d8d8d8"; // matte concrete mullions
    rctx.fillRect(0, 0, w, h);
    mctx.fillStyle = "#181818"; // non-metal concrete
    mctx.fillRect(0, 0, w, h);

    for (let y = 0; y < h; y += 22) {
      // Subtle floor spandrel band
      actx.fillStyle = "#2b3542";
      actx.fillRect(0, y, w, 4);
      const bandLit = prng();
      for (let x = 0; x < w; x += 16) {
        const lit = prng() < (bandLit > 0.65 ? 0.55 : 0.2);
        const warm = prng() > 0.32;
        if (lit) {
          const glow = warm ? "#ffdd9c" : "#b8e6ff";
          actx.fillStyle = warm ? "#8b7350" : "#567890";
          ectx.fillStyle = glow;
        } else {
          actx.fillStyle = "#182838";
          ectx.fillStyle = "#000000";
        }
        actx.fillRect(x + 2, y + 5, 12, 13);
        ectx.fillRect(x + 2, y + 5, 12, 13);
        // Glass window = smooth & reflective
        rctx.fillStyle = "#242424";
        rctx.fillRect(x + 2, y + 5, 12, 13);
        mctx.fillStyle = "#cccccc";
        mctx.fillRect(x + 2, y + 5, 12, 13);
      }
    }

    const map = new T.CanvasTexture(aCan);
    map.colorSpace = T.SRGBColorSpace;
    const emissiveMap = new T.CanvasTexture(eCan);
    emissiveMap.colorSpace = T.SRGBColorSpace;
    const roughnessMap = new T.CanvasTexture(rCan);
    roughnessMap.colorSpace = T.NoColorSpace;
    const metalnessMap = new T.CanvasTexture(mCan);
    metalnessMap.colorSpace = T.NoColorSpace;

    for (const tex of [map, emissiveMap, roughnessMap, metalnessMap]) {
      tex.wrapS = tex.wrapT = T.RepeatWrapping;
      registerTexture(tex);
    }
    return { map, emissiveMap, roughnessMap, metalnessMap };
  }
  const facade = buildFacadeMaps();

  const cube = new T.BoxGeometry();
  const rails = [];
  const posts = [];
  const treeFront = [[], [], [], []];
  const treeMid = [[], [], [], []];
  const treeDeep = [[], [], [], []];
  const lights = [];
  const lampGlowPositions = [];
  const lampBeamItems = [];
  const towers = [];
  const roofs = [];
  const beacons = [];
  const edges = [];
  const chevrons = [];
  const shrubs = [];
  const lamp = new T.MeshBasicMaterial({ color: 0xffe0a3, toneMapped: false });

  function pushTree(bucket, d, offset, minScaleMul = 1, maxScaleMul = 1.08) {
    const p = at(d, offset).p;
    const species = Math.floor(rng() * bucket.length);
    const scaleRange = [
      [10.5, 5.5], // Walnut_L
      [14.0, 7.5], // Bottom_T
      [11.0, 6.0], // Bark___S
      [13.0, 7.0], // Bark___0
    ][species];
    const mul = minScaleMul + rng() * (maxScaleMul - minScaleMul);
    const h = (scaleRange[0] + rng() * scaleRange[1]) * mul;
    const shade = 0.82 + rng() * 0.28;
    bucket[species].push([
      p.clone().setY(-0.08),
      h * (0.93 + rng() * 0.16),
      h,
      h * (0.93 + rng() * 0.16),
      rng() * Math.PI * 2,
      new T.Color(
        shade,
        shade * (0.96 + rng() * 0.07),
        shade * (0.92 + rng() * 0.09),
      ).getHex(),
    ]);
  }

  for (const s of [-1, 1]) {
    for (let i = 0; i < Math.ceil(LEN / 4); i++) {
      const d = i * 4;
      const a = at(d, s * 13.35).p;
      const b = at(d + 4, s * 13.35).p;
      const mid = a.clone().lerp(b, 0.5);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      for (const y of [0.44, 0.76]) {
        rails.push([
          mid.clone().setY(y),
          0.13,
          0.21,
          a.distanceTo(b) + 0.12,
          yaw,
        ]);
      }
      posts.push([a.clone().setY(0.43), 0.15, 0.86, 0.15, yaw]);
      if (i % 2 === 0) edges.push([a.clone().setY(0.94), 0.15, 0.13, 0.25, yaw]);

      // Curvature-aware corner chevron boards along sharp bends
      const h0 = at(d, 0).h;
      const h1 = at(d + 10, 0).h;
      const curve = Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0));
      const outerSide = curve > 0 ? -1 : 1;
      if (Math.abs(curve) > 0.065 && s === outerSide && i % 3 === 0) {
        const cp = at(d, s * 13.95).p;
        chevrons.push([cp.setY(1.35), 0.14, 0.9, 1.35, yaw]);
      }

      if (i % 8 === 0) {
        const p = at(d, s * 14.1).p;
        const arm = at(d, s * 13.1).p;
        posts.push([p.clone().setY(4.2), 0.16, 8.4, 0.16, yaw]);
        posts.push([
          p.clone().lerp(arm, 0.5).setY(8.35),
          1.15,
          0.14,
          0.16,
          yaw,
        ]);
        const lampPos = arm.clone().setY(8.22);
        lights.push([lampPos, 1.35, 0.18, 0.52, yaw]);
        lampGlowPositions.push(lampPos);
        lampBeamItems.push([arm.clone().setY(4.05), 1, 1, 1, yaw]);
      }

      const nearGate = d < 18 || d > LEN - 18;
      if (!nearGate) {
        if (i % 2 === 0) {
          pushTree(
            treeFront,
            d + (rng() - 0.5) * 3.2,
            s * (18.5 + rng() * 8.5),
            0.9,
            1.12,
          );
          // Grounding shrub clusters along meadow edge behind guardrails
          const sp = at(d + (rng() - 0.5) * 2.5, s * (16.5 + rng() * 4.5)).p;
          const sc = 0.8 + rng() * 1.1;
          const grn = 0.72 + rng() * 0.35;
          shrubs.push([
            sp.setY(sc * 0.35),
            sc * 1.35,
            sc * 0.85,
            sc * 1.35,
            rng() * Math.PI * 2,
            new T.Color(0.24 * grn, 0.42 * grn, 0.18 * grn).getHex(),
          ]);
        }
        if (i % 2 === 1) {
          pushTree(
            treeMid,
            d + (rng() - 0.5) * 4.5,
            s * (27 + rng() * 14),
            1.0,
            1.28,
          );
        }
        if (i % 3 === 0 && (s === -1 || i % 13 > 2)) {
          pushTree(
            treeDeep,
            d + (rng() - 0.5) * 6,
            s * (42 + rng() * 24),
            1.12,
            1.45,
          );
        }
      }
      if (i % 13 === 0 && s === 1 && d > 55 && d < LEN - 40) {
        const w = 11.5 + rng() * 5.5;
        const h = 13 + rng() * 34;
        const dep = 10.5 + rng() * 4.5;
        const tp = at(d, s * 46).p;
        towers.push([tp.clone().setY(h / 2), w, h, dep, yaw]);
        // Architectural stepped rooftop mechanical penthouses
        const rw = w * (0.45 + rng() * 0.3);
        const rh = 1.8 + rng() * 3.4;
        const rd = dep * (0.45 + rng() * 0.3);
        roofs.push([tp.clone().setY(h + rh / 2), rw, rh, rd, yaw]);
        if (h > 28) {
          beacons.push(tp.clone().setY(h + rh + 0.5));
        }
      }
    }
  }

  instances(cube, steel, rails);
  instances(cube, steel, posts);
  instances(cube, lamp, lights);
  instances(cube, lamp, edges);

  // Corner chevron signage texture
  const chevronTex = texture(256, 128, (ctx) => {
    ctx.fillStyle = "#181818";
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = "#ffaa1d";
    for (let x = -40; x < 280; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 34, 0);
      ctx.lineTo(x + 68, 64);
      ctx.lineTo(x + 34, 128);
      ctx.lineTo(x, 128);
      ctx.lineTo(x + 34, 64);
      ctx.closePath();
      ctx.fill();
    }
  });
  const chevronMat = new T.MeshStandardMaterial({
    map: chevronTex,
    emissive: 0xff8800,
    emissiveMap: chevronTex,
    emissiveIntensity: 0.45,
    roughness: 0.35,
    metalness: 0.2,
  });
  const chevronMesh = instances(cube, chevronMat, chevrons);

  // Low instanced meadow shrubs
  const shrubGeo = new T.DodecahedronGeometry(0.65, 1);
  const shrubMat = new T.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
    flatShading: true,
  });
  const shrubMesh = instances(shrubGeo, shrubMat, shrubs, groups.Ped);
  if (shrubMesh) shrubMesh.castShadow = false;

  // Soft additive halo billboards under each trackside lamp
  const lampGlowGroup = new T.Group();
  const lampGlowTex = radialGlowTexture([
    [0.0, "rgba(255,232,175,0.96)"],
    [0.32, "rgba(255,186,108,0.34)"],
    [1.0, "rgba(255,148,68,0.0)"],
  ]);
  const lampGlowMat = new T.SpriteMaterial({
    map: lampGlowTex,
    blending: T.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  });
  for (const pos of lampGlowPositions) {
    const sp = new T.Sprite(lampGlowMat);
    sp.position.copy(pos).add(new T.Vector3(0, -0.2, 0));
    sp.scale.set(5.8, 5.8, 1);
    lampGlowGroup.add(sp);
  }
  scene.add(lampGlowGroup);

  // Volumetric street lamp light cones (single GPU-instanced draw call!)
  const beamTex = texture(
    64,
    256,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0.0, "rgba(255,222,165,0.95)");
      g.addColorStop(0.35, "rgba(255,198,125,0.42)");
      g.addColorStop(1.0, "rgba(255,180,105,0.0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
    false,
  );
  beamTex.wrapS = beamTex.wrapT = T.ClampToEdgeWrapping;
  const beamGeo = new T.ConeGeometry(4.4, 8.2, 14, 1, true);
  const lampBeamMat = new T.MeshBasicMaterial({
    map: beamTex,
    color: 0xffd596,
    transparent: true,
    opacity: 0.08,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    toneMapped: false,
  });
  const lampBeams = instances(beamGeo, lampBeamMat, lampBeamItems);
  if (lampBeams) {
    lampBeams.castShadow = false;
    lampBeams.receiveShadow = false;
  }

  const treeMeshes = [];
  if (Array.isArray(window.TREES)) {
    const texLoader = new T.TextureLoader();
    window.TREES.forEach((def, idx) => {
      const items = [...treeFront[idx], ...treeMid[idx], ...treeDeep[idx]];
      if (!items.length) return;
      const geo = new T.BufferGeometry();
      const posBuf = R.decodeB64Bytes(def.pos).buffer;
      const uvBuf = R.decodeB64Bytes(def.uv).buffer;
      const nrmBuf = R.decodeB64Bytes(def.nrm).buffer;
      const idxBuf = R.decodeB64Bytes(def.idx).buffer;
      geo.setAttribute("position", new T.BufferAttribute(new Float32Array(posBuf), 3));
      geo.setAttribute("uv", new T.BufferAttribute(new Float32Array(uvBuf), 2));
      geo.setAttribute("normal", new T.BufferAttribute(new Float32Array(nrmBuf), 3));
      geo.setIndex(
        new T.BufferAttribute(
          def.u32 ? new Uint32Array(idxBuf) : new Uint16Array(idxBuf),
          1,
        ),
      );
      const tex = texLoader.load(def.tex);
      tex.colorSpace = T.SRGBColorSpace;
      tex.flipY = false;
      tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
      registerTexture(tex);
      const treeMat = new T.MeshStandardMaterial({
        map: tex,
        alphaTest: 0.42,
        side: T.DoubleSide,
        roughness: 0.86,
        metalness: 0.0,
      });
      const mesh = instances(geo, treeMat, items, groups.Ped);
      if (mesh) {
        mesh.receiveShadow = false;
        mesh.customDepthMaterial = new T.MeshDepthMaterial({
          depthPacking: T.RGBADepthPacking,
          map: tex,
          alphaTest: 0.42,
        });
        treeMeshes.push(mesh);
      }
    });
  }

  // City skyscrapers + rooftops + aviation beacons
  const towerMat = mat(0xffffff, {
    map: facade.map,
    emissiveMap: facade.emissiveMap,
    emissive: 0xffffff,
    roughnessMap: facade.roughnessMap,
    metalnessMap: facade.metalnessMap,
    roughness: 1.0,
    metalness: 1.0,
    envMapIntensity: 2.1,
  });
  const towerMesh = instances(cube, towerMat, towers, groups.Buildings);
  const roofMat = mat(0x2a313b, { roughness: 0.85, metalness: 0.25 });
  const roofMesh = instances(cube, roofMat, roofs, groups.Buildings);

  const beaconMat = new T.SpriteMaterial({
    map: radialGlowTexture([
      [0.0, "rgba(255,40,40,1.0)"],
      [0.35, "rgba(255,20,20,0.45)"],
      [1.0, "rgba(200,0,0,0.0)"],
    ]),
    blending: T.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  });
  const beaconGroup = new T.Group();
  for (const pos of beacons) {
    const sp = new T.Sprite(beaconMat);
    sp.position.copy(pos);
    sp.scale.set(2.4, 2.4, 1);
    beaconGroup.add(sp);
  }
  groups.Buildings.add(beaconGroup);

  // Start / finish truss gantry
  const gate = new T.Group();
  scene.add(gate);
  place(gate, 0, 0);
  for (const side of [-13, 13]) {
    add(new T.BoxGeometry(0.55, 7.6, 0.72), steel, side, 3.8, 0, gate);
    add(new T.BoxGeometry(1.1, 0.4, 1.3), mat(0x28303a), side, 0.2, 0, gate);
  }
  add(new T.BoxGeometry(27.1, 0.22, 0.82), steel, 0, 8.12, 0, gate);
  const banner = texture(2048, 160, (ctx) => {
    ctx.fillStyle = "#0e141b";
    ctx.fillRect(0, 0, 2048, 160);
    ctx.fillStyle = "#ff662b";
    ctx.fillRect(0, 144, 2048, 16);
    ctx.fillRect(0, 0, 2048, 10);
    ctx.font = "italic 900 112px Arial";
    ctx.textAlign = "center";
    ctx.fillStyle = "white";
    ctx.fillText("RAFTAAR", 1024, 112);
    for (const x of [0, 1672]) {
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 3; j++) {
          if ((i + j) % 2 === 0) ctx.fillRect(x + i * 47, 10 + j * 44, 47, 44);
        }
      }
    }
  });
  add(
    new T.BoxGeometry(26.6, 2, 0.56),
    new T.MeshBasicMaterial({ map: banner, toneMapped: false }),
    0,
    7.05,
    0,
    gate,
  );
  const flag = texture(128, 128, (ctx) => {
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#15171b";
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillRect(64, 64, 64, 64);
  });
  flag.repeat.set(16, 1);
  add(
    new T.PlaneGeometry(23, 1.44).rotateX(-Math.PI / 2),
    mat(0xffffff, { map: flag, roughness: 0.45 }),
    0,
    0.025,
    0,
    gate,
  ).castShadow = false;

  // Trackside grandstands flanking the start/finish straight
  const grandstands = new T.Group();
  const seatColors = [0xff662b, 0x203448, 0xe8ecf2];
  for (const side of [-1, 1]) {
    const stand = new T.Group();
    place(stand, 14, side * 21.5, side > 0 ? Math.PI / 2 : -Math.PI / 2);
    add(new T.BoxGeometry(36, 1.2, 7.5), concrete, 0, 0.6, 0, stand);
    for (let tier = 0; tier < 4; tier++) {
      const seatMat = mat(seatColors[tier % seatColors.length], {
        roughness: 0.65,
        metalness: 0.1,
      });
      add(
        new T.BoxGeometry(34, 0.65, 1.25),
        seatMat,
        0,
        1.5 + tier * 0.85,
        -2.2 + tier * 1.4,
        stand,
      );
    }
    // Steel roof canopy
    add(new T.BoxGeometry(36.5, 0.25, 8.2), steel, 0, 7.4, 0.3, stand);
    for (const px of [-16, 0, 16]) {
      add(new T.BoxGeometry(0.4, 6.8, 0.4), steel, px, 3.8, 3.4, stand);
    }
    grandstands.add(stand);
  }
  scene.add(grandstands);

  // Animals alongside the circuit
  function animal(k) {
    const g = new T.Group();
    const [c, s] = [
      [0xeeeeee, 1.2],
      [0x9a6232, 1],
      [0x77777f, 2],
    ][k];
    const m = mat(c, { metalness: 0, roughness: 0.9 });
    const bx = (w, h, d, x, y, z) => add(new T.BoxGeometry(w, h, d), m, x, y, z, g);
    bx(1, 0.9, 1.8, 0, 1.3, 0);
    for (const x of [-0.35, 0.35]) {
      for (const z of [-0.65, 0.65]) bx(0.22, 0.9, 0.22, x, 0.45, z);
    }
    g.head = bx(0.6, 0.6, 0.7, 0, 1.9, -1.1);
    if (k === 1) {
      for (const x of [-0.2, 0.2]) bx(0.08, 0.6, 0.08, x, 2.45, -1.1);
    }
    if (k === 2) {
      bx(0.24, 1.2, 0.24, 0, 1.3, -1.5);
      for (const x of [-0.5, 0.5]) bx(0.45, 0.7, 0.1, x, 2, -1);
    }
    g.scale.setScalar(s);
    return g;
  }

  const zoo = [];
  for (let d = 25, i = 0; d < LEN; d += 23, i++) {
    const s = i % 2 ? 1 : -1;
    const o = at(d, s * (17 + ((i * 3) % 6)));
    const a = animal(i % 3);
    a.position.copy(o.p);
    a.rotation.y = o.h + s * 1.4;
    groups.Janwar.add(a);
    zoo.push(a);
  }

  // Nitro bottles
  const bg = new T.LatheGeometry(
    [
      [0, 0],
      [0.45, 0],
      [0.45, 1],
      [0.18, 1.3],
      [0.18, 1.6],
      [0, 1.6],
    ].map((p) => new T.Vector2(...p)),
    16,
  );
  const blue = new T.MeshPhysicalMaterial({
    color: 0x22d3ee,
    emissive: 0x0ea5b8,
    emissiveIntensity: 0.9,
    metalness: 0.78,
    roughness: 0.16,
    clearcoat: 1.0,
    envMapIntensity: 1.9,
  });
  const cans = Array.from({ length: R.CONSTANTS.NITRO_COUNT }, () => {
    const m = add(bg, blue, 0, 0.4, 0);
    add(new T.CylinderGeometry(0.22, 0.22, 0.2), lamp, 0, 1.7, 0, m);
    m.visible = false;
    return { m, d: 0, x: 0, lap: -1, shownLap: -1 };
  });

  // Scalable rain lines (max 2400 streaks; drawRange controls density live)
  const MAX_RAIN = 2400;
  const rainPoints = new Float32Array(6 * MAX_RAIN);
  for (let i = 0; i < rainPoints.length; i += 6) {
    const x = rng() * 58 - 29;
    const y = rng() * 26;
    const z = rng() * 58 - 29;
    rainPoints.set([x, y, z, x + 0.12, y - 0.95, z - 0.18], i);
  }
  const rg = new T.BufferGeometry();
  rg.setAttribute("position", new T.BufferAttribute(rainPoints, 3));
  const rain = new T.LineSegments(
    rg,
    new T.LineBasicMaterial({
      color: 0xdeeaff,
      transparent: true,
      opacity: 0.46,
    }),
  );
  scene.add(rain);

  // Aspect-ratio-preserving minimap bounds derived from track geometry
  const mapPoints = track.getSpacedPoints(180);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of mapPoints) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const mapSize = 210;
  const mapPad = 20;
  const spanX = maxX - minX || 1;
  const spanZ = maxZ - minZ || 1;
  const mapScale = Math.min(
    (mapSize - mapPad * 2) / spanX,
    (mapSize - mapPad * 2) / spanZ,
  );
  const offsetX = (mapSize - spanX * mapScale) * 0.5;
  const offsetZ = (mapSize - spanZ * mapScale) * 0.5;
  const mapProject = (p) => [
    offsetX + (p.x - minX) * mapScale,
    offsetZ + (p.z - minZ) * mapScale,
  ];

  R.groups = groups;
  R.road = road;
  R.roadShaderUniforms = roadShaderUniforms;
  R.asphaltRoughness = asphaltMaps.roughnessMap;
  R.puddleMap = puddleMap;
  R.towerMat = towerMat;
  R.towerMesh = towerMesh;
  R.roofMesh = roofMesh;
  R.beaconGroup = beaconGroup;
  R.chevronMesh = chevronMesh;
  R.shrubMesh = shrubMesh;
  R.grandstands = grandstands;
  R.lamp = lamp;
  R.lampGlows = lampGlowGroup;
  R.lampBeams = lampBeams;
  R.lampBeamMat = lampBeamMat;
  R.treeMeshes = treeMeshes;
  R.mountains = mountains;
  R.zoo = zoo;
  R.cans = cans;
  R.rain = rain;
  R.rainPoints = rainPoints;
  R.rainGeo = rg;
  R.maxRainCount = MAX_RAIN;
  R.mapPoints = mapPoints;
  R.mapProject = mapProject;
  R.rebuildWorldTextures = rebuildWorldTextures;
})();
