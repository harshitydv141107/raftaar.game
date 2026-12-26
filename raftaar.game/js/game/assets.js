"use strict";

(() => {
  const R = window.Raftaar;
  if (!R || !R.renderer) return;

  const { scene, texture, radialGlowTexture, add, CARS, showNotice } = R;
  const cache = [];
  const paintMaterials = new Set();
  const surfaceMaps = new WeakMap();

  function setCarQuality(tuning) {
    const refl = tuning.reflection;
    const isSimplified = refl.mode === "none";
    for (const m of paintMaterials) {
      if (!surfaceMaps.has(m))
        surfaceMaps.set(m, {
          onBeforeCompile: m.onBeforeCompile,
          clearcoatRoughness: m.clearcoatRoughness,
          reflectivity: m.reflectivity,
          normalMap: m.normalMap,
          roughnessMap: m.roughnessMap,
        });
      Object.assign(m, surfaceMaps.get(m));
      if (isSimplified) {
        m.normalMap = m.roughnessMap = null;
        m.clearcoat = 0.0;
        m.metalness = 0.2;
        m.roughness = 0.45;
        m.envMapIntensity = 0.18;
      } else {
        m.clearcoat = tuning.settings.reflectionQuality === "Low" ? 0.55 : 1.0;
        m.metalness = m.userData.baseMetal ?? 0.45;
        m.roughness = m.userData.baseRough ?? 0.22;
        m.envMapIntensity = (m.userData.baseEnv || 2.1) * refl.envScale;
      }
      R.setFinish(m, tuning, surfaceMaps.get(m));
      m.needsUpdate = true;
    }
  }

  function fit(o, i) {
    o.updateMatrixWorld(true);
    const shared = new Map();
    let front;
    let rear;
    o.traverse((n) => {
      if (/Front/i.test(n.name)) front = n;
      if (/Rear/i.test(n.name)) rear = n;
      if (!n.isMesh) return;
      n.castShadow = true;
      n.receiveShadow = true;
      const old = n.material;
      const section = (n.name + " " + (old?.name || "")).match(
        /tire|wheel|rubber|black|exhaust|grille|glass|window|windshield/i,
      );
      const key = (old?.uuid || "") + (section?.[0] || "");
      if (i === 4) n.geometry.computeVertexNormals();
      if (shared.has(key)) {
        n.material = shared.get(key);
        return;
      }
      if (i < 3 && old) {
        const isDarkTrim = /tire|wheel|rubber|black|exhaust|grille/i.test(
          n.name + " " + (old.name || ""),
        );
        const isGlass = /glass|window|windshield/i.test(
          n.name + " " + (old.name || ""),
        );
        if (isGlass) {
          n.material = new T.MeshPhysicalMaterial({
            color: old.color ? old.color.clone() : 0x102030,
            map: old.map || null,
            metalness: 0.85,
            roughness: 0.05,
            clearcoat: 1.0,
            clearcoatRoughness: 0.03,
            envMapIntensity: 2.6,
          });
          n.material.userData.baseEnv = 2.6;
          n.material.userData.baseMetal = 0.85;
          n.material.userData.baseRough = 0.05;
          paintMaterials.add(n.material);
        } else if (!isDarkTrim) {
          n.material = new T.MeshPhysicalMaterial({
            color: old.color ? old.color.clone() : 0xffffff,
            map: old.map || null,
            normalMap: old.normalMap || null,
            roughnessMap: old.roughnessMap || null,
            metalness: 0.45,
            roughness: 0.22,
            clearcoat: 1.0,
            clearcoatRoughness: 0.04,
            reflectivity: 1.0,
            envMapIntensity: 2.2,
          });
          n.material.userData.baseEnv = 2.2;
          n.material.userData.baseMetal = 0.45;
          n.material.userData.baseRough = 0.22;
          paintMaterials.add(n.material);
        } else {
          old.roughness = 0.55;
          old.metalness = 0.25;
        }
      } else if (i === 3 && old) {
        const bMetal = Math.max(old.metalness ?? 0.3, 0.42);
        n.material = new T.MeshPhysicalMaterial({
          color: old.color ? old.color.clone() : 0xffffff,
          map: old.map || null,
          normalMap: old.normalMap || null,
          roughnessMap: old.roughnessMap || null,
          metalness: bMetal,
          roughness: 0.24,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 2.1,
        });
        n.material.userData.baseEnv = 2.1;
        n.material.userData.baseMetal = bMetal;
        n.material.userData.baseRough = 0.24;
        paintMaterials.add(n.material);
      } else if (i === 4) {
        n.material = new T.MeshPhysicalMaterial({
          color: 0xc0121e,
          metalness: 0.84,
          roughness: 0.16,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          reflectivity: 1.0,
          envMapIntensity: 2.4,
          side: T.DoubleSide,
        });
        n.material.userData.baseEnv = 2.4;
        n.material.userData.baseMetal = 0.84;
        n.material.userData.baseRough = 0.16;
        paintMaterials.add(n.material);
      }
      n.material.userData.carId = i;
      n.material.userData.sourceName = old.name;
      shared.set(key, n.material);
    });

    const box = new T.Box3().setFromObject(o);
    const s = box.getSize(new T.Vector3());
    let turn = s.x > s.z ? Math.PI / 2 : Math.PI;
    if (front && rear) {
      const v = front
        .getWorldPosition(new T.Vector3())
        .sub(rear.getWorldPosition(new T.Vector3()));
      turn = Math.atan2(v.x, v.z) * -1 + Math.PI;
    }
    const c = box.getCenter(new T.Vector3());
    const k = 5 / Math.max(s.x, s.z);
    const a = new T.Group();
    const b = new T.Group();
    o.position.sub(new T.Vector3(c.x, box.min.y, c.z));
    a.add(o);
    b.add(a);
    a.scale.setScalar(k);
    b.rotation.y = i === 4 ? turn + Math.PI : turn;
    b.updateMatrixWorld(true);
    return buildLevels(b);
  }

  // The supplied cars are static. Bake node transforms once and combine parts
  // by material, retaining the original vertices, normals, UVs and paint.
  function buildLevels(root) {
    const parts = new Map();
    root.traverse((node) => {
      if (!node.isMesh) return;
      const geo = node.geometry.clone().applyMatrix4(node.matrixWorld);
      if (!geo.attributes.normal) geo.computeVertexNormals();
      if (!parts.has(node.material)) parts.set(node.material, []);
      parts.get(node.material).push(geo);
    });
    const levels = [new T.Group(), new T.Group(), new T.Group()];
    for (const [material, geos] of parts) {
      const positions = [],
        normals = [],
        uvs = [],
        indices = [];
      for (const geo of geos) {
        const { position, normal, uv } = geo.attributes;
        const start = positions.length / 3;
        for (let i = 0; i < position.count; i++) {
          positions.push(position.getX(i), position.getY(i), position.getZ(i));
          normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
          uvs.push(uv?.getX(i) ?? 0, uv?.getY(i) ?? 0);
        }
        const count = geo.index?.count ?? position.count;
        for (let i = 0; i < count; i++)
          indices.push(start + (geo.index?.getX(i) ?? i));
      }
      const attributes = {
        axleId: R.labelWheels(
          material.userData.carId,
          levels[0].children.length,
          positions,
          indices,
        ),
        position: new T.Float32BufferAttribute(positions, 3),
        normal: new T.Float32BufferAttribute(normals, 3),
        uv: new T.Float32BufferAttribute(uvs, 2),
      };
      for (const [level, cell] of [0, 0.055, 0.155].entries()) {
        const triangles = cell ? clustered(positions, indices, cell) : indices;
        if (!triangles.length) continue;
        const geometry = new T.BufferGeometry();
        for (const [name, attr] of Object.entries(attributes))
          geometry.setAttribute(name, attr);
        geometry.setIndex(triangles);
        const mesh = new T.Mesh(geometry, material);
        mesh.castShadow = mesh.receiveShadow = level !== 2;
        levels[level].add(mesh);
      }
    }
    return levels;
  }

  // Vertex clustering changes only the index buffer for distant opponents.
  function clustered(p, indices, cell) {
    const cells = new Map(),
      remap = [],
      out = [];
    for (let i = 0; i < p.length; i += 3) {
      const key =
        Math.round(p[i] / cell) * 1048576 +
        Math.round(p[i + 1] / cell) * 1024 +
        Math.round(p[i + 2] / cell);
      if (!cells.has(key)) cells.set(key, i / 3);
      remap.push(cells.get(key));
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = remap[indices[i]],
        b = remap[indices[i + 1]],
        c = remap[indices[i + 2]];
      if (a !== b && b !== c && a !== c) out.push(a, b, c);
    }
    return out;
  }

  function loadCar(i) {
    if (cache[i]) return cache[i];
    cache[i] = new Promise((ok, no) => {
      const parseLoaded = () => {
        if (!window.GLB || !window.GLB[i]) {
          no(new Error("Missing car model data for " + CARS[i]));
          return;
        }
        try {
          const u = R.decodeB64Bytes(window.GLB[i]);
          delete window.GLB[i];
          new T.GLTFLoader().parse(
            u.buffer,
            "",
            (g) => {
              try {
                const model = fit(g.scene, i);
                setCarQuality(R.getActiveTuning());
                fleet[i] = model;
                ok(model);
              } catch (error) {
                no(error);
              }
            },
            no,
          );
        } catch (error) {
          no(error);
        }
      };
      if (window.GLB && window.GLB[i]) {
        parseLoaded();
        return;
      }
      const s = document.createElement("script");
      s.src = "assets/cars/c" + i + ".js";
      s.onerror = () => {
        s.remove();
        no(new Error("Failed to load " + CARS[i]));
      };
      s.onload = () => {
        s.remove();
        parseLoaded();
      };
      document.head.append(s);
    }).catch((e) => {
      cache[i] = null;
      throw e;
    });
    return cache[i];
  }

  const contact = texture(256, 256, (ctx) => {
    const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 128);
    g.addColorStop(0, "#000e");
    g.addColorStop(0.66, "#0009");
    g.addColorStop(1, "#0000");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  });

  const tailGlowTex = radialGlowTexture([
    [0.0, "rgba(255,45,35,0.95)"],
    [0.35, "rgba(255,20,15,0.45)"],
    [1.0, "rgba(180,0,0,0.0)"],
  ]);
  const tailGlowMat = new T.SpriteMaterial({
    map: tailGlowTex,
    blending: T.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  });
  const flameGeo = new T.ConeGeometry(0.16, 1.5, 10);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.75);
  const flameMat = new T.MeshBasicMaterial({
    color: 0x3ef2ff,
    transparent: true,
    opacity: 0.9,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  // A bright exhaust core fades to blue at the plume tip.
  flameMat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "varying float plume;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n plume = clamp(position.z/1.5,0.,1.);",
      );
    shader.fragmentShader =
      "varying float plume;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
        diffuseColor.rgb = mix(vec3(1.35,3.2,4.),vec3(.025,.28,1.),sqrt(clamp(plume,0.,1.)));
        diffuseColor.a *= 1. - smoothstep(.18,1.,plume);
      `,
      );
  };
  const contactGeo = new T.PlaneGeometry(4.2, 6.6).rotateX(-Math.PI / 2);
  const contactMat = new T.MeshBasicMaterial({
    map: contact,
    transparent: true,
    depthWrite: false,
  });
  const beam = new T.SpriteMaterial({
    map: radialGlowTexture([
      [0, "#f4ffff"],
      [0.23, "#bfeaff99"],
      [1, "#70baff00"],
    ]),
    blending: T.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  const fleet = [];
  function createCar(i) {
    const g = new T.Group();
    scene.add(g);
    const shadow = add(contactGeo, contactMat, 0, 0.056, 0, g);
    shadow.castShadow = false;
    g.userData.shadow = shadow;
    g.userData.originalContact = contact;
    g.userData.carId = i;
    const lights = new T.Group();
    for (const x of [-0.72, 0.72]) {
      const sp = new T.Sprite(beam);
      sp.position.set(x, 0.69, -2.47);
      sp.scale.set(1.15, 0.57, 1);
      lights.add(sp);
    }
    lights.visible = false;
    g.add(lights);
    g.userData.lights = lights;

    const tailGroup = new T.Group();
    for (const sx of [-0.68, 0.68]) {
      const sp = new T.Sprite(tailGlowMat);
      sp.position.set(sx, 0.8, 2.52);
      sp.scale.set(0.95, 0.52, 1);
      tailGroup.add(sp);
    }
    tailGroup.visible = false;
    g.add(tailGroup);

    const flameGroup = new T.Group();
    for (const sx of [-0.42, 0.42]) {
      const f = new T.Mesh(flameGeo, flameMat);
      f.position.set(sx, 0.4, 2.48);
      flameGroup.add(f);
    }
    flameGroup.visible = false;
    g.add(flameGroup);

    g.userData.tails = tailGroup;
    g.userData.flames = flameGroup;

    g.ready = loadCar(i)
      .then((model) => {
        if (!g.parent) return;
        g.levels = model.map((level) => level.clone());
        g.add(...g.levels);
        R.setCarLOD(g, 0);
        R.markEnvDirty();
        R.state.needsRender = true;
      })
      .catch(() => {
        showNotice(
          CARS[i] + " failed to load. Make sure all files are extracted.",
        );
      });
    return g;
  }

  R.setCarLOD = (g, level) => {
    if (!g.levels || g.level === level) return;
    g.level = level;
    for (let i = 0; i < 3; i++) g.levels[i].visible = i === level;
  };

  R.loadGrid = async (progress) => {
    let loaded = 0;
    await Promise.all(
      CARS.map(async (_, i) => {
        fleet[i] = await loadCar(i);
        progress?.(++loaded, CARS.length);
      }),
    );
  };

  // Retain the bounded CPU cache for replay. Evict unselected GPU buffers
  // together because the three levels share attributes and materials.
  R.releaseGrid = (all = false) => {
    for (const [i, levels] of fleet.entries()) {
      if (!levels || (!all && i === R.state.selectedCar)) continue;
      const resources = new Set();
      for (const level of levels)
        level.traverse((node) => {
          if (!node.isMesh) return;
          resources.add(node.geometry);
          resources.add(node.material);
          for (const value of Object.values(node.material)) {
            if (value?.isTexture) resources.add(value);
          }
        });
      resources.forEach((resource) => resource.dispose());
    }
  };
  R.loadCar = loadCar;
  R.createCar = createCar;
  R.setCarQuality = setCarQuality;
})();
