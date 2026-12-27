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
    grit,
    radialGlowTexture,
    at,
    place,
    LEN,
    track,
  } = R;

  const groups = {
    Janwar: new T.Group(),
    Ped: new T.Group(),
    Buildings: new T.Group(),
  };
  Object.values(groups).forEach((g) => scene.add(g));

  const initial = R.getActiveTuning().texture;
  let asphalt = grit([72, 74, 80], 44, true, initial.size, false);
  let grass = grit([78, 94, 48], 50, false, initial.size, false);
  let gravel = grit(
    [104, 100, 92],
    42,
    false,
    Math.max(256, initial.size / 2),
    false,
  );
  let asphaltNormal =
    initial.size > 256 ? R.buildNormalFromCanvas(asphalt.image, 1.9) : null;
  let grassNormal =
    initial.size > 256 ? R.buildNormalFromCanvas(grass.image, 1.2) : null;
  let gravelNormal =
    initial.size > 256 ? R.buildNormalFromCanvas(gravel.image, 2.2) : null;
  if (grassNormal) grassNormal.repeat.set(82, 82);
  if (gravelNormal) gravelNormal.repeat.set(1, 3);
  function makePuddleMap(size) {
    return texture(
      size,
      size,
      (ctx, w, h) => {
        ctx.fillStyle = "#5c5c5c";
        ctx.fillRect(0, 0, w, h);
        const sScale = w / 1024;
        const count = Math.round(80 * Math.max(0.35, sScale));
        for (let i = 0; i < count; i++) {
          const px = Math.random() * w;
          const py = Math.random() * h;
          const rx = (24 + Math.random() * 110) * sScale;
          const ry = (46 + Math.random() * 195) * sScale;
          const g = ctx.createRadialGradient(
            px,
            py,
            6 * sScale,
            px,
            py,
            Math.max(rx, ry),
          );
          g.addColorStop(0, "#050505");
          g.addColorStop(0.55, "#141414cc");
          g.addColorStop(1, "#5c5c5c00");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(
            px,
            py,
            rx,
            ry,
            (Math.random() - 0.5) * 0.4,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      },
      false,
    );
  }
  let puddleMap = makePuddleMap(initial.size);
  grass.repeat.set(82, 82);
  gravel.repeat.set(1, 3);

  // Unified road shader: rubber tire wear + animated GPU wet puddles & rain ripples
  const emptyWear = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  emptyWear.needsUpdate = true;
  const roadUniforms = {
    uWetness: { value: 0 },
    uTime: { value: 0 },
    uRipples: { value: 0 },
    uUseWear: { value: 0 },
    uWearMap: { value: emptyWear },
  };

  const road = mat(0xffffff, {
    map: asphalt,
    normalMap: asphaltNormal,
    normalScale: new T.Vector2(0.75, 0.75),
    bumpMap: asphaltNormal ? null : asphalt,
    bumpScale: 0.036,
    roughness: 0.52,
    metalness: 0.14,
    envMapIntensity: 1.3,
  });

  road.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, roadUniforms);
    shader.vertexShader =
      "varying vec3 vWetWorldPos;\n" +
      shader.vertexShader.replace(
        "#include <worldpos_vertex>",
        "#include <worldpos_vertex>\nvWetWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
      );
    shader.fragmentShader =
      `uniform float uWetness, uTime, uRipples, uUseWear;
       uniform sampler2D uWearMap;
       varying vec3 vWetWorldPos;
       float wHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
       float wNoise(vec2 p){
         vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
         return mix(mix(wHash(i),wHash(i+vec2(1.,0.)),f.x),mix(wHash(i+vec2(0.,1.)),wHash(i+vec2(1.,1.)),f.x),f.y);
       }
       vec2 wRipple(vec2 wp, float t){
         vec2 c=floor(wp*0.52), l=fract(wp*0.52)-0.5;
         float ph=fract(t*1.12+wHash(c)), d=length(l);
         float r=sin((d-ph*0.48)*50.0)*exp(-d*6.2)*(1.0-ph);
         return normalize(l+0.0001)*r;
       }\n` +
      shader.fragmentShader
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
           float wearFactor = 1.0;
           if (uUseWear > 0.5) {
             wearFactor = texture2D(uWearMap, vMapUv * vec2(1.0, 0.25)).r;
             diffuseColor.rgb *= mix(0.42, 1.0, wearFactor);
           }
           float wetMask = smoothstep(0.42, 0.7, wNoise(vWetWorldPos.xz*0.055)*0.7 + wNoise(vWetWorldPos.xz*0.14)*0.3);
           if (uWetness > 0.005) {
             diffuseColor.rgb *= mix(1.0, mix(0.68, 0.40, wetMask), uWetness);
           }`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
           if (uUseWear > 0.5) {
             roughnessFactor = clamp(roughnessFactor * (0.84 + 0.16 * wearFactor) + 0.06, 0.1, 0.94);
           }
           if (uWetness > 0.005) {
             roughnessFactor = mix(roughnessFactor, mix(0.28, 0.048, wetMask), uWetness);
           }`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
           if (uWetness > 0.01 && uRipples > 0.5) {
             vec2 rg = wRipple(vWetWorldPos.xz, uTime) + wRipple(vWetWorldPos.xz + vec2(3.7, 1.9), uTime * 1.29);
             normal = normalize(normal + vec3(rg.x, 0.0, rg.y) * (0.09 * wetMask * uWetness));
           }`,
        );
  };
  road.customProgramCacheKey = () => "raftaar-road-pbr-v1";

  const shoulderMat = mat(0xffffff, {
    map: gravel,
    normalMap: gravelNormal,
    normalScale: new T.Vector2(0.75, 0.75),
    bumpMap: gravelNormal ? null : gravel,
    bumpScale: 0.024,
    roughness: 0.94,
    metalness: 0.02,
  });

  const groundMat = mat(0xffffff, {
    map: grass,
    normalMap: grassNormal,
    normalScale: new T.Vector2(0.45, 0.45),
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

  for (const tex of [asphalt, grass, gravel, puddleMap])
    applyTexProps(tex, initial);
  for (const ntex of [asphaltNormal, grassNormal, gravelNormal]) {
    if (ntex) applyTexProps(ntex, initial);
  }
  puddleMap.colorSpace = T.NoColorSpace;
  if (initial.size <= 256) road.bumpMap = shoulderMat.bumpMap = null;

  function rebuildWorldTextures(tx) {
    const size = tx.size || 1024;
    const oldAsphalt = asphalt;
    const oldGrass = grass;
    const oldGravel = gravel;
    const oldPuddle = puddleMap;
    const oldAN = asphaltNormal;
    const oldGN = grassNormal;
    const oldGrN = gravelNormal;

    asphalt = grit([72, 74, 80], 44, true, size, false);
    grass = grit([78, 94, 48], 50, false, size, false);
    gravel = grit([104, 100, 92], 42, false, Math.max(256, size / 2), false);
    puddleMap = makePuddleMap(size);
    puddleMap.colorSpace = T.NoColorSpace;

    const useNorm = size > 256;
    asphaltNormal = useNorm ? R.buildNormalFromCanvas(asphalt.image, 1.9) : null;
    grassNormal = useNorm ? R.buildNormalFromCanvas(grass.image, 1.2) : null;
    gravelNormal = useNorm ? R.buildNormalFromCanvas(gravel.image, 2.2) : null;

    grass.repeat.set(82, 82);
    gravel.repeat.set(1, 3);
    if (grassNormal) grassNormal.repeat.set(82, 82);
    if (gravelNormal) gravelNormal.repeat.set(1, 3);
    for (const tex of [asphalt, grass, gravel, puddleMap, asphaltNormal, grassNormal, gravelNormal]) {
      if (tex) applyTexProps(tex, tx);
    }

    road.map = asphalt;
    road.normalMap = asphaltNormal;
    road.bumpMap = !useNorm ? null : asphaltNormal ? null : asphalt;
    if (road.roughnessMap === oldPuddle) road.roughnessMap = puddleMap;
    road.needsUpdate = true;

    groundMat.map = grass;
    groundMat.normalMap = grassNormal;
    groundMat.needsUpdate = true;

    shoulderMat.map = gravel;
    shoulderMat.normalMap = gravelNormal;
    shoulderMat.bumpMap = !useNorm ? null : gravelNormal ? null : gravel;
    shoulderMat.needsUpdate = true;

    R.puddleMap = puddleMap;

    oldAsphalt.dispose();
    oldGrass.dispose();
    oldGravel.dispose();
    oldPuddle.dispose();
    oldAN?.dispose();
    oldGN?.dispose();
    oldGrN?.dispose();
  }

  // Distant alpine mountain ring surrounding the circuit horizon
  function buildMountainRing() {
    const group = new T.Group();
    const segs = 320;
    const innerR = 540;
    const outerR = 900;
    const positions = [];
    const colors = [];
    const indices = [];
    const lowCol = new T.Color(0x3a4858);
    const midCol = new T.Color(0x566474);
    const snowCol = new T.Color(0xdce5ee);
    const tmpCol = new T.Color();
    const cx = 165;
    const cz = -70;

    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ridge =
        Math.sin(a * 5 + 0.4) * 32 +
        Math.sin(a * 11 + 1.7) * 20 +
        Math.cos(a * 19 + 0.9) * 11 +
        Math.sin(a * 31) * 6 +
        Math.cos(a * 72) * 5 +
        Math.sin(a * 134) * 3;
      const h = Math.max(22, 68 + ridge);
      const rPeak = innerR + 120 + Math.sin(a * 7) * 35;

      // Inner skirt
      positions.push(cx + Math.cos(a) * innerR, -4, cz + Math.sin(a) * innerR);
      colors.push(lowCol.r, lowCol.g, lowCol.b);

      // Peak
      positions.push(cx + Math.cos(a) * rPeak, h, cz + Math.sin(a) * rPeak);
      if (h > 88) {
        tmpCol.copy(midCol).lerp(snowCol, Math.min(1, (h - 88) / 28));
      } else {
        tmpCol.copy(lowCol).lerp(midCol, (h - 22) / 66);
      }
      colors.push(tmpCol.r, tmpCol.g, tmpCol.b);

      // Outer slope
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
    // Fade the ridge into the sky without flattening it to a solid fog color.
    mesh.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <fog_fragment>",
        "gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, .44 + .38*smoothstep(250.,1100.,vFogDepth));",
      );
    };
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    group.add(mesh);
    scene.add(group);
    return group;
  }
  const mountains = buildMountainRing();

  function strip(left, right, height, material, dash = 0) {
    if (left > right) [left, right] = [right, left];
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
  const white = mat(0xf4efe3, { roughness: 0.42, metalness: 0.05 });
  const red = mat(0xd13318, { roughness: 0.36, metalness: 0.08 });
  const steel = mat(0xc7d0d9, {
    metalness: 0.88,
    roughness: 0.18,
    envMapIntensity: 2.0,
  });

  for (const s of [-1, 1]) {
    // Track gravel shoulder apron outside curbs
    strip(s * 12.42, s * 14.3, -0.025, shoulderMat);
    strip(s * 4 - 0.08, s * 4 + 0.08, 0.016, white, 11);
    strip(s * 11.44 - 0.105, s * 11.44 + 0.105, 0.02, white);
    strip(s * 12.04 - 0.39, s * 12.04 + 0.39, 0.028, white);
    strip(s * 12.04 - 0.39, s * 12.04 + 0.39, 0.032, red, 4);
  }

  // Keep matrices in immutable source buffers. Compact the visible ranges only
  // when distance bands change. One draw per species and detail level.
  const batches = [];
  const temp = new T.Object3D();
  function batch(items, parent, variants, density = null, minLevel = 0) {
    const source = new Float32Array(items.length * 16);
    const colors = new Float32Array(items.length * 3);
    const color = new T.Color();
    items.forEach(([pos, w, h, d, angle = 0, tint], i) => {
      temp.position.copy(pos);
      temp.rotation.y = angle;
      temp.scale.set(w, h, d);
      temp.updateMatrix();
      temp.matrix.toArray(source, i * 16);
      color.setHex(tint ?? 0xffffff).toArray(colors, i * 3);
    });
    const meshes = variants.map(([geometry, material, shadows = false]) => {
      const mesh = new T.InstancedMesh(geometry, material, items.length);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      if (items[0][5])
        mesh.instanceColor = new T.InstancedBufferAttribute(
          new Float32Array(colors.length),
          3,
        );
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows && density !== "treeRatio";
      mesh.count = 0;
      parent.add(mesh);
      return mesh;
    });
    batches.push({
      items,
      source,
      colors,
      meshes,
      density,
      minLevel,
      levels: new Int8Array(items.length).fill(-1),
    });
    return meshes;
  }

  R.detailLevel = (d2, last, near, mid) => {
    const a = near * (last === 0 ? 1.1 : 1);
    const b = mid * (last === 1 ? 1.1 : 1);
    return d2 <= a * a ? 0 : d2 <= b * b ? 1 : 2;
  };
  const lastPos = new T.Vector3(Infinity, 0, 0);
  let lastTuning, lastFar;
  R.updateScenery = (pos, t) => {
    const far = scene.fog.far;
    if (
      t === lastTuning &&
      far === lastFar &&
      pos.distanceToSquared(lastPos) < 16
    )
      return;
    lastPos.copy(pos);
    lastTuning = t;
    lastFar = far;
    const near = t.profile.near * t.detail;
    const mid = t.profile.mid * t.detail;
    let index = 0;
    for (const {
      items,
      source,
      colors,
      meshes,
      density,
      levels,
      minLevel,
    } of batches) {
      if (index++ >= coreBatchCount && !t.realistic) break;
      const count = density
        ? Math.ceil(items.length * t.env[density] * t.detail)
        : items.length;
      let dirty = false;
      for (let i = 0; i < items.length; i++) {
        const d2 = items[i][0].distanceToSquared(pos);
        const level = R.detailLevel(d2, levels[i], near, mid);
        const limit = far + 10;
        const next =
          i < count &&
          !(t.realistic && density && R.inPaddock(items[i][0])) &&
          d2 < limit * limit &&
          level <= minLevel + meshes.length - 1
            ? Math.max(minLevel, level) - minLevel
            : -1;
        if (levels[i] !== next) dirty = true;
        levels[i] = next;
      }
      if (!dirty) continue;
      for (const mesh of meshes) mesh.count = 0;
      for (let i = 0; i < count; i++) {
        const mesh = meshes[levels[i]];
        if (!mesh) continue;
        const j = mesh.count++;
        const out = mesh.instanceMatrix.array;
        for (let k = 0; k < 16; k++) out[j * 16 + k] = source[i * 16 + k];
        if (mesh.instanceColor) {
          for (let k = 0; k < 3; k++)
            mesh.instanceColor.array[j * 3 + k] = colors[i * 3 + k];
        }
      }
      for (const mesh of meshes) {
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.boundingSphere = null;
      }
    }
    const skylineRange = (far + 30) ** 2;
    for (const tower of groups.Buildings.children) {
      tower.visible =
        tower.userData.density < t.env.towerRatio * t.detail &&
        tower.position.distanceToSquared(pos) < skylineRange &&
        !(t.realistic && R.inPaddock(tower.position));
    }
    if (beaconGroup) {
      beaconGroup.visible = groups.Buildings.visible;
      for (const sp of beaconGroup.children) {
        if (sp.userData.tower) sp.visible = sp.userData.tower.visible;
      }
    }
    const gateLevel = R.detailLevel(
      gate.position.distanceToSquared(pos),
      gate.level,
      near,
      mid,
    );
    gate.level = gateLevel;
    gate.children.forEach((part, i) => {
      part.visible =
        gateLevel === 0 ||
        i >= 5 ||
        i === 0 ||
        i === 2 ||
        (gateLevel === 1 && i === 4);
    });
    if (lampGlowGroup.visible) {
      const lampRangeSq = near * near * 2;
      for (const sp of lampGlowGroup.children) {
        sp.visible = sp.position.distanceToSquared(pos) < lampRangeSq;
      }
    }
  };

  R.sceneryStats = () => {
    let visibleInstances = 0;
    let totalInstances = 0;
    for (const b of batches) {
      totalInstances += b.items.length;
      for (const m of b.meshes) visibleInstances += m.count;
    }
    let towersVisible = 0;
    for (const tw of groups.Buildings.children) {
      if (tw.visible) towersVisible++;
    }
    return {
      visibleInstances,
      culledInstances: Math.max(0, totalInstances - visibleInstances),
      totalInstances,
      batches: batches.length,
      towersVisible,
      towersTotal: groups.Buildings.children.length,
    };
  };

  const cube = new T.BoxGeometry();
  const rails = [];
  const posts = [];
  const treeFront = [[], [], [], []];
  const treeMid = [[], [], [], []];
  const treeDeep = [[], [], [], []];
  const lights = [];
  const lampGlowPositions = [];
  const towerSites = [];
  const edges = [];
  const lamp = new T.MeshBasicMaterial({ color: 0xffe0a3, toneMapped: false });

  function pushTree(bucket, d, offset, minScaleMul = 1, maxScaleMul = 1.08) {
    const p = at(d, offset).p;
    const species = Math.floor(Math.random() * bucket.length);
    const scaleRange = [
      [10.5, 5.5], // Walnut_L
      [14.0, 7.5], // Bottom_T
      [11.0, 6.0], // Bark___S
      [13.0, 7.0], // Bark___0
    ][species];
    const mul = minScaleMul + Math.random() * (maxScaleMul - minScaleMul);
    const h = (scaleRange[0] + Math.random() * scaleRange[1]) * mul;
    const shade = 0.82 + Math.random() * 0.28;
    bucket[species].push([
      p.clone().setY(-0.08),
      h * (0.93 + Math.random() * 0.16),
      h,
      h * (0.93 + Math.random() * 0.16),
      Math.random() * Math.PI * 2,
      new T.Color(
        shade,
        shade * (0.96 + Math.random() * 0.07),
        shade * (0.92 + Math.random() * 0.09),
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
      if (i % 2 === 0)
        edges.push([a.clone().setY(0.94), 0.15, 0.13, 0.25, yaw]);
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
      }
      const nearGate = d < 14 || d > LEN - 14;
      if (!nearGate) {
        if (i % 2 === 0) {
          pushTree(
            treeFront,
            d + (Math.random() - 0.5) * 3.2,
            s * (18.5 + Math.random() * 8.5),
            0.9,
            1.12,
          );
        }
        if (i % 2 === 1) {
          pushTree(
            treeMid,
            d + (Math.random() - 0.5) * 4.5,
            s * (27 + Math.random() * 14),
            1.0,
            1.28,
          );
        }
        if (i % 3 === 0 && (s === -1 || i % 13 > 2)) {
          pushTree(
            treeDeep,
            d + (Math.random() - 0.5) * 6,
            s * (42 + Math.random() * 24),
            1.12,
            1.45,
          );
        }
      }
      if (i % 12 === (s === 1 ? 0 : 6)) {
        const site = at(d, s * (41 + (i % 5) * 2));
        towerSites.push(site);
      }
    }
  }

  const panel = new T.PlaneGeometry().rotateY(Math.PI / 2);
  const distantSteel = new T.MeshLambertMaterial({
    color: 0x9aabbc,
    side: T.DoubleSide,
  });
  const simple = [panel, distantSteel];
  batch(rails, scene, [[cube, steel, true], simple, simple]);
  batch(posts, scene, [[cube, steel, true], simple]);
  batch(lights, scene, [
    [cube, lamp],
    [cube, lamp],
  ]);
  batch(edges, scene, [[cube, lamp]]);

  // Soft additive halo billboards under each trackside lamp for night/sunset mood
  const lampGlowGroup = new T.Group();
  const lampGlowTex = radialGlowTexture([
    [0.0, "rgba(255,232,175,0.95)"],
    [0.35, "rgba(255,190,115,0.32)"],
    [1.0, "rgba(255,150,70,0.0)"],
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
    sp.scale.set(5.4, 5.4, 1);
    lampGlowGroup.add(sp);
  }
  scene.add(lampGlowGroup);

  // Single GPU-instanced volumetric light shaft cone batch under streetlamps
  const lampBeamTex = texture(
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
  lampBeamTex.wrapS = lampBeamTex.wrapT = T.ClampToEdgeWrapping;
  const lampBeamMat = new T.MeshBasicMaterial({
    map: lampBeamTex,
    color: 0xffd596,
    transparent: true,
    opacity: 0.08,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    toneMapped: false,
  });
  const lampBeams = new T.InstancedMesh(
    new T.ConeGeometry(4.2, 8.2, 12, 1, true),
    lampBeamMat,
    lampGlowPositions.length,
  );
  lampGlowPositions.forEach((pos, i) => {
    temp.position.set(pos.x, 4.05, pos.z);
    temp.rotation.set(0, 0, 0);
    temp.scale.set(1, 1, 1);
    temp.updateMatrix();
    lampBeams.setMatrixAt(i, temp.matrix);
  });
  lampBeams.castShadow = false;
  lampBeams.receiveShadow = false;
  lampBeams.visible = false;
  scene.add(lampBeams);

  function foliage(planes) {
    const vertices = [],
      uv = [],
      indices = [];
    for (let i = 0; i < planes; i++) {
      const angle = (i * Math.PI) / planes;
      const x = Math.cos(angle) * 0.56,
        z = Math.sin(angle) * 0.56;
      vertices.push(-x, -0.1, -z, x, -0.1, z, x, 1.02, z, -x, 1.02, -z);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      const n = i * 4;
      indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }
  const grove = foliage(3),
    distantGrove = foliage(2);
  if (Array.isArray(window.TREES)) {
    const texLoader = new T.TextureLoader();
    window.TREES.forEach((def, idx) => {
      // Order front row first, then mid, then deep so graphics density scaling
      // cleanly trims distant trees instead of leaving gaps beside the road.
      const items = [...treeFront[idx], ...treeMid[idx], ...treeDeep[idx]];
      if (!items.length) return;
      const geo = new T.BufferGeometry();
      const posBuf = R.decodeB64Bytes(def.pos).buffer;
      const uvBuf = R.decodeB64Bytes(def.uv).buffer;
      const nrmBuf = R.decodeB64Bytes(def.nrm).buffer;
      const idxBuf = R.decodeB64Bytes(def.idx).buffer;
      geo.setAttribute(
        "position",
        new T.BufferAttribute(new Float32Array(posBuf), 3),
      );
      geo.setAttribute("uv", new T.BufferAttribute(new Float32Array(uvBuf), 2));
      geo.setAttribute(
        "normal",
        new T.BufferAttribute(new Float32Array(nrmBuf), 3),
      );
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
      const lodTex = texLoader.load(window.TREE_VIEWS[idx]);
      lodTex.colorSpace = T.SRGBColorSpace;
      const foliageMat = new T.MeshLambertMaterial({
        map: lodTex,
        side: T.DoubleSide,
        alphaTest: 0.16,
      });
      const [mesh] = batch(
        items,
        groups.Ped,
        [
          [geo, treeMat, true],
          [grove, foliageMat],
          [distantGrove, foliageMat],
        ],
        "treeRatio",
      );
      mesh.customDepthMaterial = new T.MeshDepthMaterial({
        depthPacking: T.RGBADepthPacking,
        map: tex,
        alphaTest: 0.42,
      });
    });
  }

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

  const facades = new Set();
  R.lightBuildings = (weather) => {
    const glow = weather === "Night" ? 0.46 : weather === "Sunset" ? 0.15 : 0.04;
    for (const material of facades) material.emissiveIntensity = glow;
  };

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
  scene.add(beaconGroup);

  function buildSkyline(city) {
    city.traverse((part) => {
      if (!part.isMesh || !part.material.map) return;
      const material = part.material;
      registerTexture(material.map);
      material.roughness = 0.42;
      material.metalness = 0.14;
      material.emissive.setHex(0xffddb2);
      material.emissiveMap = material.map;
      facades.add(material);
    });
    R.lightBuildings(R.state.weather);
    const buildings = groups.Buildings;
    const boxMeasure = new T.Box3();
    for (const { p, h } of towerSites) {
      // Curves can put a site across a different section of the circuit.
      if (mapPoints.some((point) => point.distanceToSquared(p) < 32 ** 2)) continue;
      if (buildings.children.some((other) => other.position.distanceToSquared(p) < 29 ** 2))
        continue;
      const index = buildings.children.length;
      const tower = city.children[(index * 7) % city.children.length].clone();
      tower.position.copy(p).setY(-0.1);
      tower.rotation.y = h;
      tower.userData.density = (index * 0.618034) % 1;
      buildings.add(tower);
      boxMeasure.setFromObject(tower);
      if (boxMeasure.max.y > 26) {
        const sp = new T.Sprite(beaconMat);
        sp.position.set(p.x, boxMeasure.max.y + 0.6, p.z);
        sp.scale.set(2.4, 2.4, 1);
        sp.userData.tower = tower;
        beaconGroup.add(sp);
      }
    }
    lastTuning = null;
    R.markEnvDirty();
  }

  const zoo = [];
  const cans = Array.from({ length: R.CONSTANTS.NITRO_COUNT }, () => {
    const m = new T.Group();
    m.visible = false;
    scene.add(m);
    return { m, d: 0, x: 0, lap: -1, shownLap: -1 };
  });

  let trackModels;
  R.loadTrackModels = () => (trackModels ||= Promise.all([
    R.loadModel("animals"), R.loadModel("nitro"), R.loadModel("buildings"),
  ]).then(([animals, bottle, city]) => {
    buildSkyline(city);
    for (const model of [animals, bottle]) model.traverse((part) => {
      if (part.isMesh) part.castShadow = part.receiveShadow = true;
    });
    for (let d = 25, i = 0; d < LEN; d += 23, i++) {
      const side = i % 2 ? 1 : -1;
      const spot = at(d, side * (17 + ((i * 3) % 6)));
      const animal = animals.children[i % animals.children.length].clone();
      animal.position.copy(spot.p);
      animal.rotation.y = spot.h + (side > 0 ? Math.PI : 0);
      groups.Janwar.add(animal);
      zoo.push(animal);
    }
    for (const can of cans) can.m.add(bottle.clone());
    R.state.needsRender = true;
  }).catch((error) => {
    trackModels = null;
    throw error;
  }));
  R.loadTrackModels().catch(() => R.showNotice("Could not load the trackside models."));

  const MAX_RAIN = R.GRAPHICS_TABLES.particle.Ultra.rainCount;
  const rainPoints = new Float32Array(6 * MAX_RAIN);
  for (let i = 0; i < rainPoints.length; i += 6) {
    const x = Math.random() * 58 - 29;
    const y = Math.random() * 26;
    const z = Math.random() * 58 - 29;
    rainPoints.set([x, y, z, x + 0.1, y - 0.9, z - 0.12], i);
  }
  const rg = new T.BufferGeometry();
  rg.setAttribute("position", new T.BufferAttribute(rainPoints, 3));
  const rain = new T.LineSegments(
    rg,
    new T.LineBasicMaterial({
      color: 0xdeeaff,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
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

  const coreBatchCount = batches.length;
  R.inPaddock = (p) => p.z < 0 && p.z > -152 && Math.abs(p.x) < 45;
  R.setCircuitQuality = (t) => {
    if (t.realistic && !R.circuit)
      R.circuit = R.createCircuit(
        batch,
        cube,
        road,
        white,
        red,
        groundMat,
        steel,
        lampGlowMat,
      );
    R.circuit?.set(t.realistic);
  };
  R.groups = groups;
  R.road = road;
  R.roadUniforms = roadUniforms;
  R.puddleMap = puddleMap;
  R.lamp = lamp;
  R.lampGlows = lampGlowGroup;
  R.lampBeams = lampBeams;
  R.lampBeamMat = lampBeamMat;
  R.beaconGroup = beaconGroup;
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
