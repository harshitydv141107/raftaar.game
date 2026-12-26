"use strict";

(() => {
  const R = window.Raftaar;
  if (!R || !R.renderer) return;

  const { scene, mat, add, texture, grit, at, place, LEN, track } = R;

  const groups = {
    Janwar: new T.Group(),
    Ped: new T.Group(),
    Buildings: new T.Group(),
  };
  Object.values(groups).forEach((g) => scene.add(g));

  const asphalt = grit([78, 79, 84], 46);
  const grass = grit([84, 98, 52], 56);
  const puddleMap = texture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = "#5c5c5c";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 65; i++) {
      const px = Math.random() * w;
      const py = Math.random() * h;
      const rx = 26 + Math.random() * 110;
      const ry = 48 + Math.random() * 190;
      const g = ctx.createRadialGradient(px, py, 6, px, py, Math.max(rx, ry));
      g.addColorStop(0, "#0a0a0a");
      g.addColorStop(0.55, "#161616cc");
      g.addColorStop(1, "#5c5c5c00");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, (Math.random() - 0.5) * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  grass.repeat.set(95, 95);

  const road = mat(0xffffff, {
    map: asphalt,
    bumpMap: asphalt,
    bumpScale: 0.028,
    roughness: 0.54,
    metalness: 0.12,
    envMapIntensity: 1.2,
  });

  const ground = add(
    new T.PlaneGeometry(1800, 1800).rotateX(-Math.PI / 2),
    mat(0xffffff, { map: grass, roughness: 1 }),
    150,
    -0.07,
    -60,
  );
  ground.castShadow = false;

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
  const white = mat(0xf2ede0);
  const red = mat(0xc53118);
  const steel = mat(0xbfc7cf, {
    metalness: 0.86,
    roughness: 0.2,
    envMapIntensity: 1.9,
  });

  for (const s of [-1, 1]) {
    strip(s * 4 - 0.08, s * 4 + 0.08, 0.016, white, 11);
    strip(s * 11.44 - 0.105, s * 11.44 + 0.105, 0.02, white);
    strip(s * 12.04 - 0.39, s * 12.04 + 0.39, 0.028, white);
    strip(s * 12.04 - 0.39, s * 12.04 + 0.39, 0.031, red, 4);
  }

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
      if (color) mesh.setColorAt(i, new T.Color(color));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  const cube = new T.BoxGeometry();
  const rails = [];
  const posts = [];
  const treeSpots = [[], [], [], []];
  const lights = [];
  const towers = [];
  const edges = [];
  const lamp = new T.MeshBasicMaterial({ color: 0xffe0a3 });

  const windows = texture(256, 512, (ctx) => {
    ctx.fillStyle = "#3f5060";
    ctx.fillRect(0, 0, 256, 512);
    for (let y = 0; y < 512; y += 20) {
      for (let x = 0; x < 256; x += 16) {
        ctx.fillStyle = Math.random() < 0.24 ? "#ffdfa1" : "#203445";
        ctx.fillRect(x + 2, y + 3, 11, 11);
      }
    }
  });

  function pushTree(d, offset, minScaleMul = 1, maxScaleMul = 1.08) {
    const p = at(d, offset).p;
    const species = Math.floor(Math.random() * treeSpots.length);
    const scaleRange = [
      [10.5, 5.5], // Walnut_L (wide autumn)
      [14.0, 7.5], // Bottom_T (tall forest)
      [11.0, 6.0], // Bark___S (conical spruce)
      [13.0, 7.0], // Bark___0 (tiered evergreen/gold)
    ][species];
    const mul = minScaleMul + Math.random() * (maxScaleMul - minScaleMul);
    const h = (scaleRange[0] + Math.random() * scaleRange[1]) * mul;
    const shade = 0.82 + Math.random() * 0.28;
    treeSpots[species].push([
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
      if (i % 2 === 0) edges.push([a.clone().setY(0.94), 0.15, 0.13, 0.25, yaw]);
      if (i % 8 === 0) {
        const p = at(d, s * 14).p;
        posts.push([p.clone().setY(4), 0.14, 8, 0.14, yaw]);
        lights.push([p.clone().setY(8), 1.8, 0.15, 0.5, yaw]);
      }
      const nearGate = d < 14 || d > LEN - 14;
      if (!nearGate) {
        if (i % 2 === 0) {
          pushTree(
            d + (Math.random() - 0.5) * 3.2,
            s * (18.5 + Math.random() * 8.5),
            0.9,
            1.12,
          );
        }
        if (i % 2 === 1) {
          pushTree(
            d + (Math.random() - 0.5) * 4.5,
            s * (27 + Math.random() * 14),
            1.0,
            1.28,
          );
        }
        if (i % 3 === 0 && (s === -1 || i % 13 > 2)) {
          pushTree(
            d + (Math.random() - 0.5) * 6,
            s * (42 + Math.random() * 24),
            1.12,
            1.45,
          );
        }
      }
      if (i % 13 === 0 && s === 1) {
        const h = 9 + Math.random() * 26;
        towers.push([at(d, s * 46).p.setY(h / 2), 12, h, 11, yaw]);
      }
    }
  }

  instances(cube, steel, rails);
  instances(cube, steel, posts);
  instances(cube, lamp, lights);
  instances(cube, lamp, edges);

  if (Array.isArray(window.TREES)) {
    const texLoader = new T.TextureLoader();
    const maxAniso = Math.min(8, R.renderer.capabilities.getMaxAnisotropy());
    window.TREES.forEach((def, idx) => {
      const items = treeSpots[idx];
      if (!items || !items.length) return;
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
      tex.anisotropy = maxAniso;
      tex.wrapS = tex.wrapT = T.ClampToEdgeWrapping;
      const treeMat = new T.MeshStandardMaterial({
        map: tex,
        alphaTest: 0.42,
        side: T.DoubleSide,
        roughness: 0.88,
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
      }
    });
  }

  const towerMat = mat(0xffffff, {
    map: windows,
    emissiveMap: windows,
    emissive: 0xffffff,
    metalness: 0.72,
    roughness: 0.2,
    envMapIntensity: 2.0,
  });
  instances(cube, towerMat, towers, groups.Buildings);

  // Start / finish gantry
  const gate = new T.Group();
  scene.add(gate);
  place(gate, 0, 0);
  for (const side of [-13, 13]) {
    add(new T.BoxGeometry(0.48, 7, 0.6), steel, side, 3.5, 0, gate);
  }
  const banner = texture(2048, 160, (ctx) => {
    ctx.fillStyle = "#10161c";
    ctx.fillRect(0, 0, 2048, 160);
    ctx.fillStyle = "#ff662b";
    ctx.fillRect(0, 145, 2048, 15);
    ctx.font = "italic 900 114px Arial";
    ctx.textAlign = "center";
    ctx.fillStyle = "white";
    ctx.fillText("RAFTAAR", 1024, 111);
    for (const x of [0, 1672]) {
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 3; j++) {
          if ((i + j) % 2 === 0) ctx.fillRect(x + i * 47, j * 47, 47, 47);
        }
      }
    }
  });
  add(
    new T.BoxGeometry(26.5, 2, 0.55),
    new T.MeshBasicMaterial({ map: banner }),
    0,
    7,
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
    mat(0xffffff, { map: flag }),
    0,
    0.025,
    0,
    gate,
  ).castShadow = false;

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
    14,
  );
  const blue = mat(0x22d3ee, { emissive: 0x1199aa, metalness: 0.8 });
  const cans = Array.from({ length: R.CONSTANTS.NITRO_COUNT }, () => {
    const m = add(bg, blue, 0, 0.4, 0);
    add(new T.CylinderGeometry(0.22, 0.22, 0.2), lamp, 0, 1.7, 0, m);
    m.visible = false;
    return { m, d: 0, x: 0, lap: -1, shownLap: -1 };
  });

  // Rain particle lines
  const rainPoints = new Float32Array(6 * 1600);
  for (let i = 0; i < rainPoints.length; i += 6) {
    const x = Math.random() * 55 - 27;
    const y = Math.random() * 24;
    const z = Math.random() * 55 - 27;
    rainPoints.set([x, y, z, x + 0.09, y - 0.82, z - 0.11], i);
  }
  const rg = new T.BufferGeometry();
  rg.setAttribute("position", new T.BufferAttribute(rainPoints, 3));
  const rain = new T.LineSegments(
    rg,
    new T.LineBasicMaterial({
      color: 0xdeeaff,
      transparent: true,
      opacity: 0.39,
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
  R.puddleMap = puddleMap;
  R.towerMat = towerMat;
  R.lamp = lamp;
  R.zoo = zoo;
  R.cans = cans;
  R.rain = rain;
  R.rainPoints = rainPoints;
  R.rainGeo = rg;
  R.mapPoints = mapPoints;
  R.mapProject = mapProject;
})();
