"use strict";

(() => {
  const R = window.Raftaar;
  if (!R || !R.renderer) return;

  const { scene, texture, radialGlowTexture, add, CARS, showNotice } = R;
  const cache = [];
  const surfaces = new Map();

  function setCarQuality(tuning) {
    const simplified = tuning.reflection.mode === "none";
    for (const [material, source] of surfaces) {
      if (source.quality === tuning.settings.reflectionQuality) continue;
      source.quality = tuning.settings.reflectionQuality;
      material.normalMap = simplified ? null : source.normalMap;
      if (material.isMeshPhysicalMaterial)
        material.clearcoat = simplified ? 0 : source.clearcoat;
      material.envMapIntensity = source.envMapIntensity * tuning.reflection.envScale;
      material.needsUpdate = true;
    }
  }

  // The imported meshes are already fitted and grouped around the four wheel hubs.
  // Share all vertex streams and textures between detail levels.
  function buildLevels(model) {
    model.traverse((node) => {
      if (!node.isMesh) return;
      const material = node.material;
      const interior = /^(INT_|Interior)|2021Interior/i.test(material.name);
      node.castShadow = !material.transparent && !interior && node.geometry.index.count > 450;
      node.receiveShadow = !material.transparent;
      if (surfaces.has(material)) return;
      // Tinted, reflective glass avoids rendering the full track a second time
      // for refraction through tiny headlamp lenses and windows.
      if (material.transmission > 0) {
        material.transmission = 0;
        material.transparent = true;
        material.depthWrite = false;
        material.opacity = Math.max(material.opacity, 0.26);
        material.roughness = 0.14;
      }
      if (material.transparent) material.forceSinglePass = true;
      if (material.isMeshPhysicalMaterial && material.clearcoat > 0)
        material.clearcoatRoughness = Math.max(0.095, material.clearcoatRoughness);
      if (material.map) R.registerTexture(material.map);
      surfaces.set(material, {
        normalMap: material.normalMap,
        clearcoat: material.clearcoat,
        envMapIntensity: material.envMapIntensity,
      });
    });
    return [model, ...[0.055, 0.155].map((cell) => {
      const level = model.clone();
      level.traverse((node) => {
        if (!node.isMesh) return;
        const source = node.geometry;
        if (cell > 0.1 && /^(INT_|Interior)|2021Interior/i.test(node.material.name)) {
          node.visible = false;
          return;
        }
        const indices = clustered(source.attributes.position, source.index.array, cell);
        if (!indices.length) {
          node.visible = false;
          return;
        }
        const geometry = new T.BufferGeometry();
        for (const [name, attribute] of Object.entries(source.attributes))
          geometry.setAttribute(name, attribute);
        geometry.setIndex(indices);
        node.geometry = geometry;
        node.castShadow = node.castShadow && cell < 0.1 && indices.length > 600;
        node.receiveShadow = cell < 0.1;
      });
      return level;
    })];
  }

  // Vertex clustering changes only the index buffer for distant opponents.
  function clustered(position, indices, cell) {
    const cells = new Map(),
      remap = new Uint32Array(position.count),
      out = [];
    for (let i = 0; i < position.count; i++) {
      const key =
        Math.round(position.getX(i) / cell) * 1048576 +
        Math.round(position.getY(i) / cell) * 1024 +
        Math.round(position.getZ(i) / cell);
      if (!cells.has(key)) cells.set(key, i);
      remap[i] = cells.get(key);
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
    cache[i] = R.loadModel("cars/c" + i).then((scene) => {
      const levels = buildLevels(scene);
      fleet[i] = levels;
      setCarQuality(R.getActiveTuning());
      return levels;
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
  const headConeTex = texture(
    64,
    256,
    (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0.0, "rgba(235,248,255,0.68)");
      g.addColorStop(0.28, "rgba(205,236,255,0.24)");
      g.addColorStop(1.0, "rgba(180,225,255,0.0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    },
    false,
  );
  headConeTex.wrapS = headConeTex.wrapT = T.ClampToEdgeWrapping;
  const headConeGeo = new T.ConeGeometry(2.1, 13, 10, 1, true);
  headConeGeo.rotateX(Math.PI / 2);
  headConeGeo.translate(0, 0, -6.5);
  const headConeMat = new T.MeshBasicMaterial({
    map: headConeTex,
    color: 0xdff2ff,
    transparent: true,
    opacity: 0.2,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
    toneMapped: false,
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
      const cone = new T.Mesh(headConeGeo, headConeMat);
      cone.position.set(x, 0.62, -2.42);
      cone.rotation.x = -0.06;
      lights.add(cone);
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
        g.wheels = g.levels.map((root) =>
          root.children.filter((node) => node.userData.wheelRadius),
        );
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

  R.loadGrid = async (progress, prepare = false) => {
    let loaded = 0;
    await Promise.all(
      CARS.map(async (_, i) => {
        fleet[i] = await loadCar(i);
        if (prepare && R.state.page === "connect" && i !== R.state.selectedCar)
          R.prepareCar(fleet[i][0]);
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
