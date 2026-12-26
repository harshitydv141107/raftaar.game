"use strict";

(() => {
  const R = window.Raftaar;
  if (!R || !R.renderer) return;

  const { scene, renderer, texture, radialGlowTexture, add, CARS, showNotice } = R;
  const cache = [];
  const paintMaterials = [];

  function setCarQuality(tuning) {
    const refl = tuning.reflection;
    const isSimplified = refl.mode === "none";
    for (const m of paintMaterials) {
      if (isSimplified) {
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
      m.needsUpdate = true;
    }
  }

  function fit(o, i) {
    o.updateMatrixWorld(true);
    let front;
    let rear;
    o.traverse((n) => {
      if (/Front/i.test(n.name)) front = n;
      if (/Rear/i.test(n.name)) rear = n;
      if (!n.isMesh) return;
      n.castShadow = true;
      n.receiveShadow = true;
      const old = n.material;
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
          paintMaterials.push(n.material);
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
          paintMaterials.push(n.material);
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
        paintMaterials.push(n.material);
      } else if (i === 4) {
        n.geometry.computeVertexNormals();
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
        paintMaterials.push(n.material);
      }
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
    return b;
  }

  function loadCar(i) {
    if (cache[i]) return cache[i];
    cache[i] = new Promise((ok, no) => {
      const parseLoaded = () => {
        if (!window.GLB || !window.GLB[i]) {
          no(new Error("Missing car model data for " + CARS[i]));
          return;
        }
        const u = R.decodeB64Bytes(window.GLB[i]);
        new T.GLTFLoader().parse(u.buffer, "", (g) => ok(fit(g.scene, i)), no);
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
      s.onload = parseLoaded;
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

  function createCar(i) {
    const g = new T.Group();
    scene.add(g);
    const shadow = add(
      new T.PlaneGeometry(4.2, 6.6).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({
        map: contact,
        transparent: true,
        depthWrite: false,
      }),
      0,
      0.056,
      0,
      g,
    );
    shadow.castShadow = false;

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

    loadCar(i)
      .then((model) => {
        if (!g.parent) return;
        g.add(model.clone());
        if (R.getActiveTuning) setCarQuality(R.getActiveTuning());
        R.markEnvDirty();
        R.state.needsRender = true;
      })
      .catch(() => {
        showNotice(CARS[i] + " failed to load. Make sure all files are extracted.");
      });
    return g;
  }

  // Offscreen thumbnail studio — renders into a WebGLRenderTarget so the visible
  // game canvas is never resized or flashed black while cars finish loading.
  const studio = new T.Scene();
  const portrait = new T.PerspectiveCamera(33, 2, 0.1, 80);
  studio.add(new T.HemisphereLight(0xffffff, 0xabbadd, 2.25));
  const keyLight = new T.DirectionalLight(0xfff4ea, 3.1);
  keyLight.position.set(-3, 6, -4);
  studio.add(keyLight);
  portrait.position.set(4, 2.1, -5.2);
  portrait.lookAt(0, 0.82, 0);

  const THUMB_W = 280;
  const THUMB_H = 140;
  const thumbRT = new T.WebGLRenderTarget(THUMB_W, THUMB_H);
  const thumbPixels = new Uint8Array(THUMB_W * THUMB_H * 4);
  const thumbCanvas = document.createElement("canvas");
  thumbCanvas.width = THUMB_W;
  thumbCanvas.height = THUMB_H;
  const thumbCtx = thumbCanvas.getContext("2d");

  function linearToSrgbByte(v) {
    // ACES-like filmic curve matching renderer toneMappingExposure, then linear->sRGB
    const x = Math.max(0, (v / 255) * renderer.toneMappingExposure);
    const mapped = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    const clamped = Math.max(0, Math.min(1, mapped));
    const srgb =
      clamped <= 0.0031308
        ? clamped * 12.92
        : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(255, srgb * 255)));
  }

  function renderThumbnail(model, img) {
    const carModel = model.clone();
    studio.add(carModel);
    studio.environment = R.getSkyEnvTexture() || scene.environment;

    const prevRT = renderer.getRenderTarget();
    const prevAutoShadow = renderer.shadowMap.autoUpdate;
    const prevClearColor = renderer.getClearColor(new T.Color());
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(thumbRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(studio, portrait);
    renderer.readRenderTargetPixels(
      thumbRT,
      0,
      0,
      THUMB_W,
      THUMB_H,
      thumbPixels,
    );
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.setRenderTarget(prevRT);
    renderer.shadowMap.autoUpdate = prevAutoShadow;
    studio.remove(carModel);

    const out = thumbCtx.createImageData(THUMB_W, THUMB_H);
    const rowBytes = THUMB_W * 4;
    for (let y = 0; y < THUMB_H; y++) {
      const srcRow = (THUMB_H - 1 - y) * rowBytes;
      const dstRow = y * rowBytes;
      for (let x = 0; x < rowBytes; x += 4) {
        const a = thumbPixels[srcRow + x + 3];
        out.data[dstRow + x] = linearToSrgbByte(thumbPixels[srcRow + x]);
        out.data[dstRow + x + 1] = linearToSrgbByte(thumbPixels[srcRow + x + 1]);
        out.data[dstRow + x + 2] = linearToSrgbByte(thumbPixels[srcRow + x + 2]);
        out.data[dstRow + x + 3] = a;
      }
    }
    thumbCtx.putImageData(out, 0, 0);
    img.src = thumbCanvas.toDataURL();
  }

  R.studio = studio;
  R.loadCar = loadCar;
  R.createCar = createCar;
  R.renderThumbnail = renderThumbnail;
  R.setCarQuality = setCarQuality;
})();
