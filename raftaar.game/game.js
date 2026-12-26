"use strict";
const $ = (id) => document.getElementById(id);
const clamp = (v, a) => Math.max(-a, Math.min(a, v));
const MAX = 62;
let LAPS = 3,
  page = "home",
  body,
  my = 0,
  wx = "Sunset",
  paused = false;
document.body.className = "home";
$("error").textContent =
  "This game needs WebGL 2. Open Chrome with hardware acceleration enabled.";
const ren = new T.WebGLRenderer({ antialias: true, alpha: true });
ren.domElement.id = "view";
document.body.prepend(ren.domElement);
ren.setPixelRatio(Math.min(devicePixelRatio, 2));
ren.shadowMap.enabled = true;
ren.shadowMap.type = T.PCFSoftShadowMap;
ren.toneMapping = T.ACESFilmicToneMapping;
ren.toneMappingExposure = 1.08;
const scene = new T.Scene(),
  cam = new T.PerspectiveCamera(55, 1, 0.12, 1300);
function resize() {
  ren.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();
const hemi = new T.HemisphereLight(0xdceaff, 0x968472, 1.5),
  sun = new T.DirectionalLight(0xffebbd, 3);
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
const pmrem = new T.PMREMGenerator(ren);
pmrem.compileEquirectangularShader();
pmrem.compileCubemapShader();
let skyEnvRT = null,
  liveEnvRT = null,
  lastEnvUpdate = -Infinity,
  envDirty = true;
const cubeRT = new T.WebGLCubeRenderTarget(512, {
  type: T.HalfFloatType,
  generateMipmaps: true,
  minFilter: T.LinearMipmapLinearFilter,
});
const cubeCam = new T.CubeCamera(0.4, 900, cubeRT);
scene.add(cubeCam);
const panorama = new T.TextureLoader().load(window.alpine, (tex) => {
  tex.colorSpace = T.SRGBColorSpace;
  tex.mapping = T.EquirectangularReflectionMapping;
  tex.anisotropy = Math.min(8, ren.capabilities.getMaxAnisotropy());
  if (skyEnvRT) skyEnvRT.dispose();
  skyEnvRT = pmrem.fromEquirectangular(tex);
  scene.environment = skyEnvRT.texture;
  sky.material.map = tex.clone();
  sky.material.map.mapping = T.UVMapping;
  sky.material.map.colorSpace = T.SRGBColorSpace;
  sky.material.map.needsUpdate = true;
  sky.material.needsUpdate = true;
  envDirty = true;
});
function refreshLiveReflections(now, force = false) {
  if (!body || !sky.material.map) return;
  const interval = page === "race" ? 280 : 1200;
  if (!force && !envDirty && now - lastEnvUpdate < interval) return;
  lastEnvUpdate = now;
  envDirty = false;
  const prevVis = body.visible;
  body.visible = false;
  cubeCam.position.copy(body.position).setY(1.35);
  cubeCam.update(ren, scene);
  body.visible = prevVis;
  const nextRT = pmrem.fromCubemap(cubeRT.texture);
  if (liveEnvRT) liveEnvRT.dispose();
  liveEnvRT = nextRT;
  scene.environment = liveEnvRT.texture;
  if (typeof studio !== "undefined") studio.environment = liveEnvRT.texture;
}
const mat = (c, o = {}) =>
  new T.MeshStandardMaterial({
    color: c,
    roughness: 0.6,
    metalness: 0.04,
    ...o,
  });
function add(geo, m, x = 0, y = 0, z = 0, parent = scene) {
  const mesh = new T.Mesh(geo, m);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
const track = new T.CatmullRomCurve3(
  [
    [0, 0],
    [0, -160],
    [70, -250],
    [180, -220],
    [170, -110],
    [260, -40],
    [240, 80],
    [130, 70],
    [90, 140],
    [10, 110],
  ].map((p) => new T.Vector3(p[0] * 1.3, 0, p[1] * 1.3)),
  true,
);
const LEN = track.getLength();
function at(d, x) {
  const u = (((d / LEN) % 1) + 1) % 1,
    p = track.getPointAt(u),
    t = track.getTangentAt(u);
  p.x -= t.z * x;
  p.z += t.x * x;
  return { p, h: Math.atan2(-t.x, -t.z), t };
}
let road;
const groups = {
  Janwar: new T.Group(),
  Ped: new T.Group(),
  Buildings: new T.Group(),
};
Object.values(groups).forEach((g) => scene.add(g));
track.arcLengthDivisions = 1800;
track.updateArcLengths();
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
      for (let c = 0; c < 3; c++) pixels.data[4 * i + c] = base[c] + noise;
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
    for (let lane of [1 / 6, 0.5, 5 / 6])
      for (let side of [-1, 1]) {
        const x = w * lane + side * 48;
        const g = ctx.createLinearGradient(x - 29, 0, x + 29, 0);
        g.addColorStop(0, "#0000");
        g.addColorStop(0.5, "#0002");
        g.addColorStop(1, "#0000");
        ctx.fillStyle = g;
        ctx.fillRect(x - 29, 0, 58, h);
      }
  });
}
const asphalt = grit([78, 79, 84], 46),
  grass = grit([84, 98, 52], 56),
  puddleMap = texture(1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = "#5c5c5c";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 65; i++) {
      const px = Math.random() * w,
        py = Math.random() * h,
        rx = 26 + Math.random() * 110,
        ry = 48 + Math.random() * 190;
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
road = mat(0xffffff, {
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
  const vertices = [],
    uv = [],
    indices = [];
  const steps = Math.ceil(LEN / (dash || 1.6));
  for (let i = 0; i < steps; i++) {
    const d = (LEN * i) / steps,
      e = d + (LEN / steps) * (dash ? 0.46 : 1),
      base = vertices.length / 3;
    for (const dist of [d, e])
      for (const offset of [left, right]) {
        const p = at(dist, offset).p;
        vertices.push(p.x, height, p.z);
        uv.push(Number(offset === right), dist / 24);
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
const white = mat(0xf2ede0),
  red = mat(0xc53118),
  steel = mat(0xbfc7cf, { metalness: 0.86, roughness: 0.2, envMapIntensity: 1.9 });
for (const s of [-1, 1]) {
  strip(s * 4 - 0.08, s * 4 + 0.08, 0.016, white, 11);
  strip(s * 11.44 - 0.105, s * 11.44 + 0.105, 0.02, white);
  strip(s * 12.04 - 0.39, s * 12.04 + 0.39, 0.028, white);
  strip(s * 12.04 - 0.39, s * 12.04 + 0.39, 0.045, red, 4);
}
function instances(geometry, material, items, parent = scene) {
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
const cube = new T.BoxGeometry(),
  rails = [],
  posts = [],
  treeSpots = [[], [], [], []],
  lights = [],
  towers = [],
  edges = [];
const lamp = new T.MeshBasicMaterial({ color: 0xffe0a3 });
const windows = texture(256, 512, (ctx) => {
  ctx.fillStyle = "#3f5060";
  ctx.fillRect(0, 0, 256, 512);
  for (let y = 0; y < 512; y += 20)
    for (let x = 0; x < 256; x += 16) {
      ctx.fillStyle = Math.random() < 0.24 ? "#ffdfa1" : "#203445";
      ctx.fillRect(x + 2, y + 3, 11, 11);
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
    new T.Color(shade, shade * (0.96 + Math.random() * 0.07), shade * (0.92 + Math.random() * 0.09)).getHex(),
  ]);
}
for (let s of [-1, 1]) {
  for (let i = 0; i < Math.ceil(LEN / 4); i++) {
    const d = i * 4,
      a = at(d, s * 13.35).p,
      b = at(d + 4, s * 13.35).p;
    const mid = a.clone().lerp(b, 0.5),
      yaw = Math.atan2(b.x - a.x, b.z - a.z);
    for (let y of [0.44, 0.76])
      rails.push([
        mid.clone().setY(y),
        0.13,
        0.21,
        a.distanceTo(b) + 0.12,
        yaw,
      ]);
    posts.push([a.clone().setY(0.43), 0.15, 0.86, 0.15, yaw]);
    if (i % 2 === 0) edges.push([a.clone().setY(0.94), 0.15, 0.13, 0.25, yaw]);
    if (i % 8 === 0) {
      const p = at(d, s * 14).p;
      posts.push([p.clone().setY(4), 0.14, 8, 0.14, yaw]);
      lights.push([p.clone().setY(8), 1.8, 0.15, 0.5, yaw]);
    }
    const nearGate = d < 14 || d > LEN - 14;
    if (!nearGate) {
      // Front lush row right behind the guardrail
      if (i % 2 === 0) {
        pushTree(d + (Math.random() - 0.5) * 3.2, s * (18.5 + Math.random() * 8.5), 0.9, 1.12);
      }
      // Mid overlapping canopy row
      if (i % 2 === 1) {
        pushTree(d + (Math.random() - 0.5) * 4.5, s * (27 + Math.random() * 14), 1.0, 1.28);
      }
      // Deep alpine forest backdrop row (skip directly inside tower footprints on s===1)
      if (i % 3 === 0 && (s === -1 || i % 13 > 2)) {
        pushTree(d + (Math.random() - 0.5) * 6, s * (42 + Math.random() * 24), 1.12, 1.45);
      }
    }
    if (i % 13 === 0 && s === 1) {
      let h = 9 + Math.random() * 26;
      towers.push([at(d, s * 46).p.setY(h / 2), 12, h, 11, yaw]);
    }
  }
}
instances(cube, steel, rails);
instances(cube, steel, posts);
instances(cube, lamp, lights);
instances(cube, lamp, edges);
function decodeB64Bytes(b64) {
  const s = atob(b64),
    u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
if (Array.isArray(window.TREES)) {
  const texLoader = new T.TextureLoader();
  const maxAniso = Math.min(8, ren.capabilities.getMaxAnisotropy());
  window.TREES.forEach((def, idx) => {
    const items = treeSpots[idx];
    if (!items || !items.length) return;
    const geo = new T.BufferGeometry();
    const posBuf = decodeB64Bytes(def.pos).buffer;
    const uvBuf = decodeB64Bytes(def.uv).buffer;
    const nrmBuf = decodeB64Bytes(def.nrm).buffer;
    const idxBuf = decodeB64Bytes(def.idx).buffer;
    geo.setAttribute("position", new T.BufferAttribute(new Float32Array(posBuf), 3));
    geo.setAttribute("uv", new T.BufferAttribute(new Float32Array(uvBuf), 2));
    geo.setAttribute("normal", new T.BufferAttribute(new Float32Array(nrmBuf), 3));
    geo.setIndex(new T.BufferAttribute(def.u32 ? new Uint32Array(idxBuf) : new Uint16Array(idxBuf), 1));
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
    mesh.receiveShadow = false;
    mesh.customDepthMaterial = new T.MeshDepthMaterial({
      depthPacking: T.RGBADepthPacking,
      map: tex,
      alphaTest: 0.42,
    });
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
const gate = new T.Group();
scene.add(gate);
place(gate, 0, 0);
for (let side of [-13, 13])
  add(new T.BoxGeometry(0.48, 7, 0.6), steel, side, 3.5, 0, gate);
const banner = texture(2048, 160, (ctx) => {
  ctx.fillStyle = "#10161c";
  ctx.fillRect(0, 0, 2048, 160);
  ctx.fillStyle = "#ff662b";
  ctx.fillRect(0, 145, 2048, 15);
  ctx.font = "italic 900 114px Arial";
  ctx.textAlign = "center";
  ctx.fillStyle = "white";
  ctx.fillText("RAFTAAR", 1024, 111);
  for (let x of [0, 1672])
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 3; j++)
        if ((i + j) % 2 === 0) ctx.fillRect(x + i * 47, j * 47, 47, 47);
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
const CARS = [
    "Hyper GT",
    "Mister Beef",
    "Fast Charger",
    "Sputnik Sport",
    "Wings of Freedom",
  ],
  cache = [];
function fit(o, i) {
  o.updateMatrixWorld(true);
  let front, rear;
  o.traverse((n) => {
    if (/Front/i.test(n.name)) front = n;
    if (/Rear/i.test(n.name)) rear = n;
    if (n.isMesh) {
      n.castShadow = true;
      n.receiveShadow = true;
      if (i < 3) {
        const old = n.material;
        const isDarkTrim = /tire|wheel|rubber|black|exhaust|grille/i.test(n.name + " " + (old.name || ""));
        const isGlass = /glass|window|windshield/i.test(n.name + " " + (old.name || ""));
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
        } else {
          old.roughness = 0.55;
          old.metalness = 0.25;
        }
      }
      if (i === 3 && n.material) {
        const old = n.material;
        n.material = new T.MeshPhysicalMaterial({
          color: old.color ? old.color.clone() : 0xffffff,
          map: old.map || null,
          metalness: Math.max(old.metalness ?? 0.3, 0.42),
          roughness: 0.24,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 2.1,
        });
      }
      if (i == 4) {
        n.geometry.computeVertexNormals();
        n.material = new T.MeshPhysicalMaterial({
          color: 0xc0121e,
          metalness: 0.84,
          roughness: 0.16,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          reflectivity: 1.0,
          envMapIntensity: 2.4,
          side: 2,
        });
      }
    }
  });
  let box = new T.Box3().setFromObject(o),
    s = box.getSize(new T.Vector3()),
    turn = s.x > s.z ? Math.PI / 2 : Math.PI;
  if (front && rear) {
    const v = front
      .getWorldPosition(new T.Vector3())
      .sub(rear.getWorldPosition(new T.Vector3()));
    turn = Math.atan2(v.x, v.z) * -1 + Math.PI;
  }
  const c = box.getCenter(new T.Vector3()),
    k = 5 / Math.max(s.x, s.z),
    a = new T.Group(),
    b = new T.Group();
  o.position.sub(new T.Vector3(c.x, box.min.y, c.z));
  a.add(o);
  b.add(a);
  a.scale.setScalar(k);
  b.rotation.y = i === 4 ? turn + Math.PI : turn;
  return b;
}
function load(i) {
  return (
    cache[i] ||
    (cache[i] = new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = "c" + i + ".js";
      s.onerror = no;
      s.onload = () => {
        const t = atob(GLB[i]),
          u = new Uint8Array(t.length);
        for (let n = 0; n < t.length; n++) u[n] = t.charCodeAt(n);
        new T.GLTFLoader().parse(u.buffer, "", (g) => ok(fit(g.scene, i)), no);
      };
      document.head.append(s);
    }).catch((e) => {
      cache[i] = null;
      throw e;
    }))
  );
}
const contact = texture(256, 256, (ctx) => {
  const g = ctx.createRadialGradient(128, 128, 18, 128, 128, 128);
  g.addColorStop(0, "#000e");
  g.addColorStop(0.66, "#0009");
  g.addColorStop(1, "#0000");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
});
function car(i) {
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
  load(i)
    .then((model) => g.add(model.clone()))
    .catch(() => {
      $("error").textContent =
        CARS[i] + " failed to load. Extract the complete ZIP.";
    });
  return g;
}
// animals
function animal(k) {
  const g = new T.Group(),
    [c, s] = [
      [0xeeeeee, 1.2],
      [0x9a6232, 1],
      [0x77777f, 2],
    ][k],
    m = mat(c, { metalness: 0, roughness: 0.9 }),
    bx = (w, h, d, x, y, z) => add(new T.BoxGeometry(w, h, d), m, x, y, z, g);
  bx(1, 0.9, 1.8, 0, 1.3, 0);
  for (const x of [-0.35, 0.35])
    for (const z of [-0.65, 0.65]) bx(0.22, 0.9, 0.22, x, 0.45, z);
  g.head = bx(0.6, 0.6, 0.7, 0, 1.9, -1.1);
  if (k == 1) for (const x of [-0.2, 0.2]) bx(0.08, 0.6, 0.08, x, 2.45, -1.1);
  if (k == 2) {
    bx(0.24, 1.2, 0.24, 0, 1.3, -1.5);
    for (const x of [-0.5, 0.5]) bx(0.45, 0.7, 0.1, x, 2, -1);
  }
  g.scale.setScalar(s);
  return g;
}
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
  ),
  blue = mat(0x22d3ee, { emissive: 0x1199aa, metalness: 0.8 });
const cans = [...Array(20)].map(() => {
  const m = add(bg, blue, 0, 0.4, 0);
  add(new T.CylinderGeometry(0.22, 0.22, 0.2), lamp, 0, 1.7, 0, m);
  m.visible = false;
  return { m, d: 0, x: 0, lap: -1, shownLap: -1 };
});
let lapLayouts = {};
function generateNitroLayout() {
  const startPad = Math.min(60, LEN * 0.055);
  const minD = startPad,
    maxD = LEN - startPad;
  const usable = maxD - minD;
  const total = cans.length;
  const clusters = [];
  let rem = total;
  while (rem > 0) {
    let size = 1;
    const r = Math.random();
    if (rem >= 3 && r < 0.2) size = 3;
    else if (rem >= 2 && r < 0.42) size = 2;
    clusters.push(size);
    rem -= size;
  }
  const num = clusters.length;
  const trailStep = 14;
  const minGap = 24;
  const slotLen = usable / num;
  const slots = [];
  for (let i = 0; i < num; i++) {
    const size = clusters[i];
    const span = (size - 1) * trailStep;
    const slotStart = minD + i * slotLen;
    const free = Math.max(0, slotLen - span - minGap);
    const prevEnd =
      i > 0
        ? slots[i - 1].start + (clusters[i - 1] - 1) * trailStep + minGap
        : minD;
    const lo = Math.max(slotStart + minGap * 0.25, prevEnd);
    const hi = Math.min(maxD - span, slotStart + minGap * 0.25 + free * 0.85);
    const start = lo <= hi ? lo + Math.random() * (hi - lo) : Math.min(maxD - span, prevEnd);
    const baseX = (Math.random() * 2 - 1) * 8.6;
    const drift = (Math.random() * 2 - 1) * 1.4;
    slots.push({ start, size, baseX, drift });
  }
  const out = [];
  for (const s of slots) {
    for (let k = 0; k < s.size; k++) {
      const d = Math.min(maxD, Math.max(minD, s.start + k * trailStep));
      const x = Math.max(-9, Math.min(9, s.baseX + k * s.drift));
      out.push({ d, x });
    }
  }
  return out;
}
function placeBottleMesh(c) {
  const o = at(c.d, c.x);
  c.m.position.set(o.p.x, 0.4, o.p.z);
}
function resetNitroSpawns() {
  lapLayouts = {
    0: generateNitroLayout(),
    1: generateNitroLayout(),
  };
  cans.forEach((c, i) => {
    const p = lapLayouts[0][i];
    c.d = p.d;
    c.x = p.x;
    c.lap = -1;
    c.shownLap = 0;
    placeBottleMesh(c);
  });
}
function updateNitroSpawns(curLap, modD) {
  if (!lapLayouts[curLap + 1]) lapLayouts[curLap + 1] = generateNitroLayout();
  const next = lapLayouts[curLap + 1];
  for (let i = 0; i < cans.length; i++) {
    const c = cans[i];
    if (c.shownLap > curLap) continue;
    // Relocate to next lap only after collected or safely behind the player (never while visible)
    const behind = modD > c.d + 28 && curLap === c.shownLap;
    const oldLapDone = c.shownLap < curLap && wrappedDiff(c.d, modD) < -28;
    const collected = c.lap >= c.shownLap;
    if (collected || behind || oldLapDone) {
      if (curLap + 1 >= LAPS && c.shownLap === curLap) continue;
      const targetLap = c.shownLap < curLap ? curLap : curLap + 1;
      if (!lapLayouts[targetLap]) lapLayouts[targetLap] = generateNitroLayout();
      const target = lapLayouts[targetLap][i];
      c.d = target.d;
      c.x = target.x;
      c.shownLap = targetLap;
      c.lap = targetLap - 1;
      placeBottleMesh(c);
    }
  }
}
function place(o, d, x, turn = 0) {
  const q = at(d, x);
  o.position.copy(q.p);
  o.rotation.y = q.h - turn;
}
const zoo = [];
for (let d = 25, i = 0; d < LEN; d += 23, i++) {
  const s = i % 2 ? 1 : -1,
    o = at(d, s * (17 + ((i * 3) % 6))),
    a = animal(i % 3);
  a.position.copy(o.p);
  a.rotation.y = o.h + s * 1.4;
  groups.Janwar.add(a);
  zoo.push(a);
}
const rainPoints = new Float32Array(6 * 1600);
for (let i = 0; i < rainPoints.length; i += 6) {
  const x = Math.random() * 55 - 27,
    y = Math.random() * 24,
    z = Math.random() * 55 - 27;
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
const modes = {
  Day: [0xffffff, 0xbcd2e2, 0xfff3d8, 3.5, 1.72, 1.6, 460, "#3994d4,#e8edec"],
  Sunset: [
    0xffb57e,
    0xd19b82,
    0xff9045,
    5.0,
    1.28,
    1.55,
    380,
    "#5a4c86,#ff875a",
  ],
  Night: [
    0x26335c,
    0x17213b,
    0x9aafff,
    0.68,
    0.58,
    0.85,
    270,
    "#101b39,#53769c",
  ],
  Thunderstorm: [
    0x858c95,
    0x778893,
    0xcbdeff,
    1.1,
    1.25,
    1.45,
    190,
    "#283643,#95a0a8",
  ],
};
function weather(n) {
  wx = n;
  const [tint, fog, light, power, ambient, env, far] = modes[n];
  sky.material.color.setHex(tint);
  scene.fog.color.setHex(fog);
  scene.fog.far = far;
  sun.color.setHex(light);
  sun.intensity = power;
  hemi.intensity = ambient;
  scene.environmentIntensity = env;
  rain.visible = n === "Thunderstorm";
  road.roughnessMap = rain.visible ? puddleMap : null;
  road.roughness = rain.visible ? 1.0 : 0.56;
  road.metalness = rain.visible ? 0.68 : 0.12;
  road.envMapIntensity = rain.visible ? 2.6 : 1.15;
  road.needsUpdate = true;
  towerMat.emissiveIntensity = n === "Night" ? 1.75 : 0.08;
  head.intensity = n === "Night" || rain.visible ? 120 : 0;
  envDirty = true;
  mark("weather", n);
}
function mark(id, value) {
  for (const b of $(id).children)
    b.setAttribute("aria-pressed", String(value) === b.value);
}
function option(id, label, value, click) {
  const b = document.createElement("button");
  b.textContent = label;
  b.value = value;
  b.onclick = click;
  $(id).append(b);
  return b;
}
for (const laps of [1, 2, 3, 5, 10])
  option("laps", laps, laps, () => {
    LAPS = laps;
    mark("laps", laps);
  });
mark("laps", LAPS);
for (const [name, mode] of Object.entries(modes)) {
  const b = option("weather", name, name, () => weather(name));
  const swatch = document.createElement("i");
  swatch.style.background = "linear-gradient(" + mode[7] + ")";
  b.prepend(swatch);
}
for (const [key, label] of Object.entries({
  Ped: "Trees",
  Buildings: "Buildings",
  Janwar: "Animals",
})) {
  const g = groups[key],
    b = option("props", label, key, () => {
      g.visible = !g.visible;
      b.setAttribute("aria-pressed", g.visible);
    });
  b.setAttribute("aria-pressed", g.visible);
}
weather(wx);
function select(i) {
  if (body) scene.remove(body);
  my = i;
  body = car(i);
  mark("cars", i);
}
const studio = new T.Scene(),
  portrait = new T.PerspectiveCamera(33, 2, 0.1, 80);
studio.add(new T.HemisphereLight(0xffffff, 0xabbadd, 2.25));
const keyLight = new T.DirectionalLight(0xfff4ea, 3.1);
keyLight.position.set(-3, 6, -4);
studio.add(keyLight);
portrait.position.set(4, 2.1, -5.2);
portrait.lookAt(0, 0.82, 0);
function thumb(model, img) {
  const car = model.clone();
  studio.add(car);
  studio.environment = scene.environment;
  ren.setSize(280, 140, false);
  ren.render(studio, portrait);
  img.src = ren.domElement.toDataURL();
  studio.remove(car);
  resize();
}
CARS.forEach((name, i) => {
  const b = option("cars", name, i, () => select(i));
  b.disabled = true;
  const img = document.createElement("img");
  img.alt = "";
  b.prepend(img);
  load(i)
    .then((model) => {
      b.disabled = false;
      thumb(model, img);
    })
    .catch(() => {
      b.textContent = name + " · unavailable";
    });
});
select(0);
let me,
  opponents = [],
  laps = [],
  elapsed = 0,
  steer = 0,
  cameraX = 0,
  lapStart = 0,
  shake = 0;
const CAR_LEN = 4.8,
  CAR_WID = 2.2,
  ROAD_LIM = 10.95,
  MIN_SPEED = 2.0,
  CRASH_TIME = 2.5,
  IMMUNE_TIME = 1.0,
  PAIR_CD = 0.28;
const pairCooldown = new Map();
function wrappedDiff(a, b) {
  let d = (a - b) % LEN;
  if (d > LEN * 0.5) d -= LEN;
  if (d < -LEN * 0.5) d += LEN;
  return d;
}
function crashSound(power = 1) {
  if (!AC) return;
  const now = AC.currentTime;
  const len = Math.min(0.45, 0.18 + power * 0.16);
  const buf = AC.createBuffer(1, Math.floor(AC.sampleRate * len), AC.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++)
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (data.length * 0.28));
  const noise = AC.createBufferSource();
  noise.buffer = buf;
  const filt = AC.createBiquadFilter();
  filt.type = "lowpass";
  filt.frequency.setValueAtTime(900 + power * 900, now);
  filt.frequency.exponentialRampToValueAtTime(140, now + len);
  const g = AC.createGain();
  g.gain.setValueAtTime(Math.min(0.35, 0.16 + power * 0.14), now);
  g.gain.exponentialRampToValueAtTime(0.001, now + len);
  noise.connect(filt).connect(g).connect(AC.destination);
  noise.start(now);
  const thud = AC.createOscillator(),
    tg = AC.createGain();
  thud.type = "triangle";
  thud.frequency.setValueAtTime(125 + power * 30, now);
  thud.frequency.exponentialRampToValueAtTime(34, now + 0.18);
  tg.gain.setValueAtTime(Math.min(0.32, 0.14 + power * 0.1), now);
  tg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
  thud.connect(tg).connect(AC.destination);
  thud.start(now);
  thud.stop(now + 0.2);
}
const MAX_SPARKS = 140,
  sparkData = [],
  sparkMesh = new T.InstancedMesh(
    new T.BoxGeometry(0.16, 0.16, 0.52),
    new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    MAX_SPARKS,
  );
sparkMesh.frustumCulled = false;
scene.add(sparkMesh);
const sparkTmp = new T.Object3D(),
  sparkColor = new T.Color();
const MAX_SMOKE = 90,
  smokeData = [],
  smokeMesh = new T.InstancedMesh(
    new T.DodecahedronGeometry(0.55, 0),
    new T.MeshBasicMaterial({
      color: 0xb8bec8,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    }),
    MAX_SMOKE,
  );
smokeMesh.frustumCulled = false;
scene.add(smokeMesh);
for (let i = 0; i < MAX_SPARKS; i++) {
  sparkTmp.scale.setScalar(0);
  sparkTmp.updateMatrix();
  sparkMesh.setMatrixAt(i, sparkTmp.matrix);
  sparkData.push({ life: 0, maxLife: 1, p: new T.Vector3(), v: new T.Vector3() });
}
for (let i = 0; i < MAX_SMOKE; i++) {
  sparkTmp.scale.setScalar(0);
  sparkTmp.updateMatrix();
  smokeMesh.setMatrixAt(i, sparkTmp.matrix);
  smokeData.push({ life: 0, maxLife: 1, p: new T.Vector3(), v: new T.Vector3(), s: 1 });
}
let sparkCursor = 0,
  smokeCursor = 0;
function spawnSparks(pos, count = 16, speed = 14) {
  for (let i = 0; i < count; i++) {
    const sp = sparkData[sparkCursor];
    sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
    sp.life = sp.maxLife = 0.28 + Math.random() * 0.36;
    sp.p.copy(pos).add(new T.Vector3((Math.random() - 0.5) * 1.1, 0.6 + Math.random() * 0.8, (Math.random() - 0.5) * 1.1));
    sp.v.set(
      (Math.random() - 0.5) * speed * 1.4,
      3.5 + Math.random() * speed * 0.8,
      (Math.random() - 0.5) * speed * 1.4,
    );
    sparkColor.setHex(Math.random() > 0.35 ? 0xffbb44 : 0xfff0b0);
    sparkMesh.setColorAt(sparkCursor ? sparkCursor - 1 : MAX_SPARKS - 1, sparkColor);
  }
  if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
}
function spawnSmoke(pos, count = 6, scale = 1.2) {
  for (let i = 0; i < count; i++) {
    const sm = smokeData[smokeCursor];
    smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
    sm.life = sm.maxLife = 0.65 + Math.random() * 0.6;
    sm.p.copy(pos).add(new T.Vector3((Math.random() - 0.5) * 1.4, 0.6 + Math.random() * 0.9, (Math.random() - 0.5) * 1.4));
    sm.v.set((Math.random() - 0.5) * 3.5, 2.2 + Math.random() * 3.2, (Math.random() - 0.5) * 3.5);
    sm.s = scale * (0.7 + Math.random() * 0.7);
  }
}
function stepCrashFX(dt) {
  let dirtySp = false,
    dirtySm = false;
  for (let i = 0; i < MAX_SPARKS; i++) {
    const sp = sparkData[i];
    if (sp.life <= 0) continue;
    dirtySp = true;
    sp.life -= dt;
    if (sp.life <= 0) {
      sparkTmp.scale.setScalar(0);
    } else {
      sp.v.y -= 24 * dt;
      sp.p.addScaledVector(sp.v, dt);
      if (sp.p.y < 0.08) {
        sp.p.y = 0.08;
        sp.v.y *= -0.35;
      }
      const k = sp.life / sp.maxLife;
      sparkTmp.position.copy(sp.p);
      sparkTmp.lookAt(sp.p.clone().add(sp.v));
      sparkTmp.scale.set(k * 0.9, k * 0.9, k * 1.5);
    }
    sparkTmp.updateMatrix();
    sparkMesh.setMatrixAt(i, sparkTmp.matrix);
  }
  for (let i = 0; i < MAX_SMOKE; i++) {
    const sm = smokeData[i];
    if (sm.life <= 0) continue;
    dirtySm = true;
    sm.life -= dt;
    if (sm.life <= 0) {
      sparkTmp.scale.setScalar(0);
    } else {
      sm.p.addScaledVector(sm.v, dt);
      sm.v.multiplyScalar(Math.exp(-dt * 2.2));
      const t = 1 - sm.life / sm.maxLife;
      sparkTmp.position.copy(sm.p);
      sparkTmp.rotation.set(t * 1.8, i, t);
      sparkTmp.scale.setScalar(sm.s * (0.55 + t * 1.5) * (1 - t * 0.65));
    }
    sparkTmp.updateMatrix();
    smokeMesh.setMatrixAt(i, sparkTmp.matrix);
  }
  if (dirtySp) sparkMesh.instanceMatrix.needsUpdate = true;
  if (dirtySm) smokeMesh.instanceMatrix.needsUpdate = true;
}
const keys = new Set();
const ord = (n) => n + (["", "st", "nd", "rd"][n] || "th");
function timer(seconds) {
  const cs = Math.round(seconds * 100);
  return (
    Math.floor(cs / 6000) +
    ":" +
    ((cs % 6000) / 100).toFixed(2).padStart(5, "0")
  );
}
function show(name) {
  page = name;
  if (gain) gain.gain.value = 0;
  paused = false;
  keys.clear();
  $("paused").hidden = true;
  document.body.className = name;
  $("menu").hidden = name === "race";
  $("race").hidden = name !== "race";
  $("shade").hidden = name === "race";
  for (const panel of $("menu").children) panel.hidden = panel.id !== name;
  $("menu").scrollTop = 0;
  if (name === "connect") pairPhone();
  if (name === "home") {
    opponents.forEach((o) => scene.remove(o.m));
    opponents = [];
  }
}
for (const b of document.querySelectorAll("[data-page]"))
  b.onclick = () => show(b.dataset.page);
$("begin").onclick = () => show("garage");
function togglePause() {
  if (page === "race") {
    paused = !paused;
    if (gain) gain.gain.value = 0;
    keys.clear();
    $("paused").hidden = !paused;
  }
}
$("pause").onclick = $("resume").onclick = togglePause;
window.addEventListener("keydown", (e) => {
  if (page !== "race") return;
  if (e.code === "Escape" && !e.repeat) togglePause();
  if (
    [
      "ArrowLeft",
      "ArrowRight",
      "ArrowDown",
      "ArrowUp",
      "Space",
      "KeyA",
      "KeyD",
      "KeyS",
    ].includes(e.code)
  ) {
    e.preventDefault();
    keys.add(e.code);
  }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => keys.clear());
document.addEventListener("visibilitychange", () => {
  if (document.hidden && page === "race" && !paused) togglePause();
});
for (const b of document.querySelectorAll("[data-key]")) {
  b.onpointerdown = (e) => {
    b.setPointerCapture(e.pointerId);
    keys.add(b.dataset.key);
  };
  b.onlostpointercapture =
    b.onpointercancel =
    b.onpointerup =
      () => keys.delete(b.dataset.key);
}
let AC, eng, gain, countdown;
function beep(f, len = 0.15, type = "square") {
  if (!AC) return;
  const o = AC.createOscillator(),
    g = AC.createGain();
  o.type = type;
  o.frequency.value = f;
  g.gain.setValueAtTime(0.15, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + len);
  o.connect(g).connect(AC.destination);
  o.start();
  o.stop(AC.currentTime + len);
}
function start() {
  if (window.AudioContext || window.webkitAudioContext) {
    if (!AC) {
      AC = new (window.AudioContext || window.webkitAudioContext)();
      eng = AC.createOscillator();
      eng.type = "sawtooth";
      const f = AC.createBiquadFilter();
      f.frequency.value = 500;
      gain = AC.createGain();
      eng.connect(f).connect(gain).connect(AC.destination);
      gain.gain.value = 0;
      eng.start();
    }
    AC.resume();
  }
  countdown = 0;

  opponents.forEach((o) => scene.remove(o.m));
  const ids = [0, 1, 2, 3, 4].filter((i) => i !== my);
  opponents = ids.map((id, i) => ({
    m: car(id),
    x: [-8, 7, -4, 4][i],
    d: i < 2 ? 0 : 8,
    s: 0,
    vx: 0,
    wobble: 0,
    wobbleVel: 0,
    crashTimer: 0,
    immuneTimer: 0,
    crashY: 0,
    crashVy: 0,
    crashX: 0,
    crashVx: 0,
    crashD: 0,
    crashVd: 0,
    crashRotX: 0,
    crashRotY: 0,
    crashRotZ: 0,
    crashSpinX: 0,
    crashSpinY: 0,
    crashSpinZ: 0,
    smokeTick: 0,
    max: [54, 57, 60, 63][i],
    finish: Infinity,
  }));
  me = { d: 0, x: 0, s: 0, vx: 0, wobble: 0, wobbleVel: 0, nitro: 0, boost: false };
  pairCooldown.clear();
  shake = 0;
  resetNitroSpawns();
  elapsed = -3;
  steer = cameraX = lapStart = 0;
  laps = [];
  show("race");
  $("call").textContent = "3";
}
$("start").onclick = $("again").onclick = start;
function launchCrash(o, side, impactSpeed) {
  o.crashTimer = CRASH_TIME;
  o.immuneTimer = 0;
  o.crashY = 0.08;
  o.crashVy = 11.5 + Math.random() * 4.5;
  o.crashX = o.x;
  o.crashVx = side * (16 + Math.random() * 8);
  o.crashD = 0;
  o.crashVd = Math.max(8, impactSpeed * 0.45);
  o.crashRotX = 0;
  o.crashRotY = 0;
  o.crashRotZ = 0;
  o.crashSpinX = (Math.random() > 0.5 ? 1 : -1) * (5 + Math.random() * 4);
  o.crashSpinY = side * (8 + Math.random() * 5);
  o.crashSpinZ = -side * (7 + Math.random() * 5);
  o.smokeTick = 0;
  o.vx = 0;
  o.wobble = 0;
  o.wobbleVel = 0;
  const wp = at(o.d, o.x).p;
  spawnSparks(wp, 30, 18);
  spawnSmoke(wp, 10, 1.5);
}
function resolveCollisions(dt) {
  for (const [k, v] of pairCooldown) {
    if (v - dt <= 0) pairCooldown.delete(k);
    else pairCooldown.set(k, v - dt);
  }
  const racers = [me, ...opponents];
  for (let i = 0; i < racers.length; i++) {
    const a = racers[i];
    if (i > 0 && (a.finish !== Infinity || a.crashTimer > 0)) continue;
    for (let j = i + 1; j < racers.length; j++) {
      const b = racers[j];
      if (b.finish !== Infinity || b.crashTimer > 0) continue;
      const dd = wrappedDiff(b.d, a.d);
      const dx = b.x - a.x;
      if (Math.abs(dd) >= CAR_LEN || Math.abs(dx) >= CAR_WID) continue;
      // Case (a): Player in nitro rams an opponent — only enemy crashes!
      if (i === 0 && me.boost) {
        if (b.immuneTimer > 0) continue;
        const side = dx === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dx);
        launchCrash(b, side, me.s);
        shake = Math.max(shake, 0.22);
        crashSound(1.2);
        continue;
      }
      // Respect 1s post-respawn immunity on opponents
      if ((i > 0 && a.immuneTimer > 0) || b.immuneTimer > 0) continue;

      const penD = CAR_LEN - Math.abs(dd);
      const penX = CAR_WID - Math.abs(dx);
      const rearEnd = penD < penX * 1.3;
      const sideDir = dx === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dx);
      const alongDir = dd === 0 ? (a.s >= b.s ? 1 : -1) : Math.sign(dd);

      // Positional separation so cars never stick or pass through
      if (rearEnd) {
        const push = (penD + 0.08) * 0.5;
        a.d = Math.max(0.05, a.d - alongDir * push);
        b.d = Math.max(0.05, b.d + alongDir * push);
      } else {
        const push = (penX + 0.06) * 0.5;
        a.x = clamp(a.x - sideDir * push, ROAD_LIM);
        b.x = clamp(b.x + sideDir * push, ROAD_LIM);
        // If one car is pinned at wall, push the other car out cleanly
        const remaining = CAR_WID + 0.05 - Math.abs(b.x - a.x);
        if (remaining > 0) {
          if (Math.abs(a.x) >= ROAD_LIM - 0.01) b.x = clamp(b.x + sideDir * remaining, ROAD_LIM);
          else if (Math.abs(b.x) >= ROAD_LIM - 0.01) a.x = clamp(a.x - sideDir * remaining, ROAD_LIM);
        }
      }

      const key = i + "-" + j;
      if (pairCooldown.has(key)) continue;
      pairCooldown.set(key, PAIR_CD);

      const relS = Math.abs(a.s - b.s);
      const relVx = Math.abs((a.vx || 0) - (b.vx || 0));
      let intensity = 0.5;
      if (rearEnd) {
        const rear = alongDir >= 0 ? a : b;
        const front = alongDir >= 0 ? b : a;
        const closing = Math.max(2.5, rear.s - front.s);
        const imp = Math.max(3.5, closing * 0.65);
        rear.s = Math.max(MIN_SPEED, rear.s - imp * 0.9);
        const frontCap = front === me ? MAX * 1.45 : front.max * 1.18;
        front.s = Math.min(frontCap, front.s + imp * 0.55);
        // Off-centre rear hit imparts lateral shove + yaw wobble to both cars
        const off = Math.min(1, Math.abs(dx) / (CAR_WID * 0.7));
        if (Math.abs(dx) > 0.2) {
          const wob = 1.6 + off * 3.4;
          rear.wobbleVel += sideDir * wob;
          front.wobbleVel -= sideDir * wob;
          rear.vx -= sideDir * (2.5 + off * 4.5);
          front.vx += sideDir * (2.5 + off * 4.5);
        } else {
          rear.wobbleVel += (Math.random() - 0.5) * 2.0;
          front.wobbleVel += (Math.random() - 0.5) * 2.0;
        }
        intensity = Math.min(1.15, 0.35 + closing / 24);
      } else {
        const impX = Math.max(6.0, relVx * 0.65 + 4.8);
        a.vx -= sideDir * impX * 0.68;
        b.vx += sideDir * impX * 0.68;
        a.s = Math.max(MIN_SPEED, a.s * 0.94);
        b.s = Math.max(MIN_SPEED, b.s * 0.94);
        const wob = 2.6 + Math.min(2.6, relVx * 0.16);
        a.wobbleVel -= sideDir * wob;
        b.wobbleVel += sideDir * wob;
        intensity = Math.min(1.1, 0.4 + relVx / 20);
      }

      const midP = at(a.d + dd * 0.5, (a.x + b.x) * 0.5).p;
      spawnSparks(midP, 12, 11);
      if (i === 0) {
        shake = Math.max(shake, 0.2 + intensity * 0.28);
        crashSound(intensity);
      } else if (Math.abs(wrappedDiff(a.d, me.d)) < 55) {
        crashSound(intensity * 0.45);
      }
    }
  }
}
function update(dt) {
  elapsed += dt;
  if (elapsed < 0) {
    const n = Math.ceil(-elapsed);
    if (n !== countdown) {
      countdown = n;
      beep(440);
    }
    $("call").textContent = n;
    return;
  }
  if (countdown) {
    countdown = 0;
    beep(880, 0.5);
  }
  dt = Math.min(elapsed, dt);
  $("call").textContent = elapsed < 0.8 ? "GO!" : "";
  const phone = readPhone();
  const right = keys.has("ArrowRight") || keys.has("KeyD"),
    left = keys.has("ArrowLeft") || keys.has("KeyA");
  const brake = keys.has("ArrowDown") || keys.has("KeyS") || phone.brake;
  const target = Number(right) - Number(left) || phone.steer || 0;
  steer += (target - steer) * (1 - Math.exp(-dt * 10));
  if (
    (keys.has("Space") || keys.has("ArrowUp") || phone.boost) &&
    me.nitro >= 5
  )
    me.boost = true;
  if (me.boost) {
    me.nitro = Math.max(0, me.nitro - dt * 1.4);
    if (!me.nitro) me.boost = false;
  }
  const top = brake ? 14 : me.boost ? MAX * 1.4 : MAX;
  me.s =
    me.s < top
      ? Math.min(top, me.s + (me.boost ? 40 : 14) * dt)
      : Math.max(top, me.s - (brake ? 45 : 20) * dt);
  if (elapsed > 0.15) me.s = Math.max(MIN_SPEED, me.s);
  let bend = at(me.d + 6, 0).h - at(me.d, 0).h;
  bend = Math.atan2(Math.sin(bend), Math.cos(bend));
  me.x = clamp(
    me.x +
      (steer * 17 + bend * me.s * 0.52) * dt * Math.min(1, me.s / 15) +
      me.vx * dt,
    ROAD_LIM,
  );
  if (Math.abs(me.x) > 10.5) {
    me.s = Math.max(MIN_SPEED, me.s * (1 - 0.76 * dt));
    me.vx *= Math.exp(-dt * 4);
  }
  me.vx *= Math.exp(-dt * 6.5);
  me.wobbleVel += (-me.wobble * 48 - me.wobbleVel * 8.5) * dt;
  me.wobble = clamp(me.wobble + me.wobbleVel * dt, 0.55);

  me.d += me.s * dt;
  if (gain) {
    eng.frequency.value = 45 + (me.s % 21) * 5 + me.s;
    gain.gain.value = 0.06;
  }
  const curLap = Math.floor(me.d / LEN);
  const modD = ((me.d % LEN) + LEN) % LEN;
  for (const c of cans) {
    if (
      c.shownLap === curLap &&
      c.lap < curLap &&
      Math.abs(wrappedDiff(modD, c.d)) < 3.2 &&
      Math.abs(me.x - c.x) < 2.2
    ) {
      c.lap = curLap;
      beep(1300);
      // Every bottle adds 1 unit (max 5), including during boost; boost never switches off early.
      me.nitro = Math.min(5, me.nitro + 1);
    }
  }
  updateNitroSpawns(curLap, modD);
  for (const o of opponents) {
    if (o.finish !== Infinity) continue;
    if (o.crashTimer > 0) {
      o.crashTimer -= dt;
      o.crashVy -= 26 * dt;
      o.crashY += o.crashVy * dt;
      if (o.crashY < 0) {
        o.crashY = 0;
        o.crashVy = Math.abs(o.crashVy) * 0.36;
        o.crashVx *= 0.65;
        o.crashVd *= 0.62;
      }
      o.crashX += o.crashVx * dt;
      o.crashD += o.crashVd * dt;
      o.crashVx *= Math.exp(-dt * 1.1);
      o.crashVd *= Math.exp(-dt * 1.35);
      o.crashRotX += o.crashSpinX * dt;
      o.crashRotY += o.crashSpinY * dt;
      o.crashRotZ += o.crashSpinZ * dt;
      o.smokeTick -= dt;
      if (o.smokeTick <= 0) {
        o.smokeTick = 0.09;
        spawnSmoke(at(o.d + o.crashD, o.crashX).p.setY(Math.max(0.3, o.crashY)), 1, 1.0);
      }
      if (o.crashTimer <= 0) {
        o.crashTimer = 0;
        o.crashY = 0;
        o.crashD = 0;
        o.crashRotX = o.crashRotY = o.crashRotZ = 0;
        o.x = clamp(o.x, 8.2);
        o.s = 14;
        o.vx = 0;
        o.wobble = 0;
        o.wobbleVel = 0;
        o.immuneTimer = IMMUNE_TIME;
      }
      continue;
    }
    if (o.immuneTimer > 0) o.immuneTimer = Math.max(0, o.immuneTimer - dt);
    o.s = Math.min(o.max, o.s + 13 * dt);
    if (elapsed > 0.15) o.s = Math.max(MIN_SPEED, o.s);
    o.x = clamp(o.x + o.vx * dt, ROAD_LIM);
    o.vx *= Math.exp(-dt * 6.5);
    o.wobbleVel += (-o.wobble * 48 - o.wobbleVel * 8.5) * dt;
    o.wobble = clamp(o.wobble + o.wobbleVel * dt, 0.55);
    o.d += o.s * dt;
    if (o.d >= LEN * LAPS)
      o.finish = elapsed - (o.d - LEN * LAPS) / Math.max(o.s, 0.5);
  }
  resolveCollisions(dt);
  shake = Math.max(0, shake - dt * 1.4);
  if (me.d >= (laps.length + 1) * LEN) {
    const crossed =
      elapsed - (me.d - (laps.length + 1) * LEN) / Math.max(me.s, 0.5);
    laps.push(crossed - lapStart);
    lapStart = crossed;
    if (laps.length === LAPS) {
      const position = 1 + opponents.filter((o) => o.finish < crossed).length;
      $("rank").textContent = "You finished " + ord(position) + "!";
      $("total").textContent = timer(crossed);
      $("best").textContent = timer(Math.min(...laps));
      show("finish");
    }
  }
}
const mc = $("map").getContext("2d"),
  points = track.getSpacedPoints(180);
const mp = (p) => [27 + p.x * 0.44, 137 + p.z * 0.36];
function hud() {
  $("lap").textContent = Math.min(LAPS, laps.length + 1) + " / " + LAPS;
  $("place").textContent =
    ord(1 + opponents.filter((o) => o.d > me.d).length) + " / 5";
  $("clock").textContent = timer(Math.max(elapsed, 0));
  $("speed").textContent = Math.round(me.s * 3.6);
  $("fill").style.width = me.nitro * 20 + "%";
  $("fill").style.background =
    me.nitro >= 5 || me.boost ? "#ff723f" : "#68e9ff";
  $("nitro").textContent = me.boost
    ? "BOOSTING"
    : me.nitro >= 5
      ? "BOOST READY"
      : "BOOST";
  mc.clearRect(0, 0, 210, 210);
  mc.beginPath();
  points.forEach((p, i) => mc[i ? "lineTo" : "moveTo"](...mp(p)));
  mc.strokeStyle = "#ffffffa6";
  mc.lineWidth = 6;
  mc.stroke();
  for (const o of [...opponents, me]) {
    mc.beginPath();
    mc.arc(...mp(at(o.d, 0).p), o === me ? 8 : 5, 0, 7);
    mc.fillStyle = o === me ? "#ff652d" : "#ecffff";
    mc.fill();
  }
}
let previous = performance.now(),
  flash = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - previous) / 1000);
  previous = now;
  if (page === "home" || paused) return;
  if (page === "race")
    for (let left = dt; left > 0 && page === "race"; left -= 1 / 90)
      update(Math.min(left, 1 / 90));
  const racing = page === "race",
    d = racing ? me.d : 33,
    x = racing ? me.x : 0;
  place(body, d, x, racing ? steer * 0.16 - me.wobble : 0);
  for (const o of opponents) {
    o.m.visible = racing && o.finish === Infinity;
    if (!o.m.visible) continue;
    if (o.crashTimer > 0) {
      const q = at(o.d + o.crashD, o.crashX);
      o.m.position.set(q.p.x, q.p.y + o.crashY, q.p.z);
      o.m.rotation.set(o.crashRotX, q.h + o.crashRotY, o.crashRotZ);
    } else {
      place(o.m, o.d, o.x, -o.wobble);
      o.m.rotation.x = 0;
      o.m.rotation.z = 0;
      if (o.immuneTimer > 0)
        o.m.visible = Math.floor(now / 80) % 2 === 0;
    }
  }
  stepCrashFX(dt);
  const curLapVis = Math.floor(d / LEN);
  const modDVis = ((d % LEN) + LEN) % LEN;
  for (const c of cans) {
    if (!racing) {
      c.m.visible = false;
      continue;
    }
    const thisLapReady = c.shownLap === curLapVis && c.lap < curLapVis;
    const ahead = wrappedDiff(c.d, modDVis);
    const nextLapIncoming =
      c.shownLap === curLapVis + 1 &&
      c.lap < curLapVis + 1 &&
      curLapVis + 1 < LAPS &&
      modDVis > LEN * 0.55 &&
      ahead > 0 &&
      ahead < 460;
    c.m.visible = thisLapReady || nextLapIncoming;
    c.m.rotation.y = now / 400;
  }
  const pos = body.position;
  for (const animal of zoo) {
    animal.visible = animal.position.distanceToSquared(pos) < 110 * 110;
    if (animal.visible)
      animal.head.position.y =
        1.9 + Math.sin(now / 500 + animal.position.x) * 0.15;
  }
  head.position.copy(at(d + 2, x).p).setY(1.45);
  head.target.position.copy(at(d + 25, x).p);
  sun.target.position.copy(pos);
  sun.position
    .copy(pos)
    .add(new T.Vector3(-34, wx === "Sunset" ? 19 : 46, -42));
  refreshLiveReflections(now);
  if (rain.visible) {
    rain.position.copy(pos);
    for (let i = 1; i < rainPoints.length; i += 6) {
      rainPoints[i] -= dt * 31;
      if (rainPoints[i] < 0) rainPoints[i] += 24;
      rainPoints[i + 3] = rainPoints[i] - 0.82;
    }
    rg.attributes.position.needsUpdate = true;
    if (Math.random() < dt / 7) flash = 0.16;
    flash = Math.max(0, flash - dt);
    hemi.intensity = 1.2 + flash * 10;
  }
  if (cam.view?.enabled) cam.clearViewOffset();
  if (racing) {
    hud();
    cameraX += (x - cameraX) * (1 - Math.exp(-dt * 8));
    cam.position.copy(at(d - 8.6, cameraX * 0.9).p).setY(3.05);
    cam.lookAt(at(d + 11, cameraX * 0.9).p.setY(0.88));
    if (shake > 0.001) {
      const amt = shake * 0.95;
      cam.position.x += (Math.random() - 0.5) * amt;
      cam.position.y += (Math.random() - 0.5) * amt * 0.7;
      cam.position.z += (Math.random() - 0.5) * amt;
    }
    cam.fov += ((me.boost ? 79 : 60) - cam.fov) * (1 - Math.exp(-dt * 5));
  } else {
    const narrow = innerWidth <= 740;
    const angle = at(d, x).h + Math.PI + 0.91 + 0.18 * Math.sin(now / 4300);
    const distance = narrow
      ? Math.max(9, 5.8 / cam.aspect)
      : Math.max(7.1, 11 / cam.aspect);
    cam.position.set(
      pos.x + distance * Math.sin(angle),
      2.02,
      pos.z + distance * Math.cos(angle),
    );
    cam.fov = narrow ? 58 : 43;
    cam.lookAt(pos.x, 1, pos.z);
    cam.translateX(narrow ? 0 : -distance * 0.27 * cam.aspect * 0.48);
    if (narrow)
      cam.setViewOffset(
        innerWidth,
        innerHeight,
        0,
        innerHeight * 0.285,
        innerWidth,
        innerHeight,
      );
  }
  cam.updateProjectionMatrix();
  sky.position.copy(cam.position);
  ren.render(scene, cam);
}
requestAnimationFrame(frame);

window.__raftaarState = () => ({
  page,
  elapsed,
  wx,
  LAPS,
  LEN,
  me: me ? { ...me } : null,
  opponents: opponents.map((o) => ({
    d: o.d,
    x: o.x,
    s: o.s,
    max: o.max,
    vx: o.vx,
    wobble: o.wobble,
    crashTimer: o.crashTimer,
    immuneTimer: o.immuneTimer,
    crashY: o.crashY,
    crashX: o.crashX,
    finish: o.finish,
  })),
  cans: cans.map((c) => ({ d: c.d, x: c.x, lap: c.lap, shownLap: c.shownLap })),
  laps: [...laps],
});
window.__raftaarSetBoost = () => {
  if (me) {
    me.nitro = 5;
    me.boost = true;
  }
};
$("error").textContent = "";
