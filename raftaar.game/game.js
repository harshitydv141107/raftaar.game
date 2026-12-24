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
ren.setPixelRatio(Math.min(devicePixelRatio, 1.65));
ren.shadowMap.enabled = true;
ren.shadowMap.type = T.PCFSoftShadowMap;
ren.toneMapping = T.ACESFilmicToneMapping;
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
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, {
  left: -29,
  right: 29,
  top: 29,
  bottom: -29,
  near: 0.3,
  far: 140,
});
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.normalBias = 0.035;
sun.shadow.bias = -0.00022;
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
const panorama = new T.TextureLoader().load(window.alpine, (tex) => {
  tex.colorSpace = T.SRGBColorSpace;
  tex.mapping = T.EquirectangularReflectionMapping;
  scene.environment = tex;
  sky.material.map = tex.clone();
  sky.material.map.mapping = T.UVMapping;
  sky.material.map.needsUpdate = true;
  sky.material.needsUpdate = true;
});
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
const asphalt = grit([81, 82, 86], 48),
  grass = grit([86, 98, 54], 57);
grass.repeat.set(95, 95);
road = mat(0xffffff, {
  map: asphalt,
  bumpMap: asphalt,
  bumpScale: 0.024,
  roughness: 0.78,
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
  steel = mat(0xabb2b9, { metalness: 0.56 });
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
  trees = [],
  trunks = [],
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
    if (i % 3 === 0) {
      const p = at(d, s * (22 + Math.random() * 11)).p,
        h = 6 + Math.random() * 12;
      trunks.push([p.clone().setY(h * 0.28), 0.3, h * 0.56, 0.3]);
      for (let j = 0; j < 4; j++)
        trees.push([
          p.clone().setY(h * (0.32 + j * 0.15)),
          h * (0.27 - j * 0.038),
          h * 0.48,
          h * (0.27 - j * 0.038),
          i + j,
          [0x143a2c, 0x265338, 0x264633, 0x35563e][j],
        ]);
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
instances(
  new T.CylinderGeometry(0.5, 0.8, 1, 6),
  mat(0x493626),
  trunks,
  groups.Ped,
);
instances(
  new T.ConeGeometry(1, 1, 11),
  mat(0xffffff, { roughness: 1, flatShading: true }),
  trees,
  groups.Ped,
);
const towerMat = mat(0xffffff, {
  map: windows,
  emissiveMap: windows,
  emissive: 0xffffff,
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
        n.material.roughness = 0.31;
        n.material.metalness = 0.3;
      }
      if (i == 4) {
        n.geometry.computeVertexNormals();
        n.material = new T.MeshStandardMaterial({
          color: 0xb0121b,
          metalness: 0.7,
          roughness: 0.3,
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
const cans = [...Array(20)].map((_, i) => {
  const d = 45 + (i * (LEN - 60)) / 20,
    x = (((i * 5 + 1) % 3) - 1) * 8,
    o = at(d, x),
    m = add(bg, blue, o.p.x, 0.4, o.p.z);
  add(new T.CylinderGeometry(0.22, 0.22, 0.2), lamp, 0, 1.7, 0, m);
  return { m, d, x, lap: -1 };
});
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
  Day: [0xffffff, 0xbcd2e2, 0xfff3d8, 3.4, 1.86, 1, 440, "#3994d4,#e8edec"],
  Sunset: [
    0xffb57e,
    0xd19b82,
    0xff9045,
    4.8,
    1.36,
    0.84,
    360,
    "#5a4c86,#ff875a",
  ],
  Night: [
    0x26335c,
    0x17213b,
    0x9aafff,
    0.54,
    0.53,
    0.24,
    260,
    "#101b39,#53769c",
  ],
  Thunderstorm: [
    0x858c95,
    0x778893,
    0xcbdeff,
    0.92,
    1.2,
    0.64,
    175,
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
  road.roughness = rain.visible ? 0.19 : 0.79;
  road.metalness = rain.visible ? 0.44 : 0.02;
  towerMat.emissiveIntensity = n === "Night" ? 1.75 : 0.05;
  head.intensity = n === "Night" || rain.visible ? 105 : 0;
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
  lapStart = 0;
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
    max: [54, 57, 60, 63][i],
    finish: Infinity,
  }));
  me = { d: 0, x: 0, s: 0, nitro: 0, boost: false };
  cans.forEach((c) => (c.lap = -1));
  elapsed = -3;
  steer = cameraX = lapStart = 0;
  laps = [];
  show("race");
  $("call").textContent = "3";
}
$("start").onclick = $("again").onclick = start;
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
  let bend = at(me.d + 6, 0).h - at(me.d, 0).h;
  bend = Math.atan2(Math.sin(bend), Math.cos(bend));
  me.x = clamp(
    me.x + (steer * 17 + bend * me.s * 0.52) * dt * Math.min(1, me.s / 15),
    10.95,
  );
  if (Math.abs(me.x) > 10.5) me.s *= 1 - 0.76 * dt;

  me.d += me.s * dt;
  if (gain) {
    eng.frequency.value = 45 + (me.s % 21) * 5 + me.s;
    gain.gain.value = 0.06;
  }
  for (const c of cans) {
    const lap = Math.floor(me.d / LEN);
    if (
      c.lap < lap &&
      Math.abs((me.d % LEN) - c.d) < 3 &&
      Math.abs(me.x - c.x) < 2
    ) {
      c.lap = lap;
      beep(1300);
      if (!me.boost) me.nitro = Math.min(5, me.nitro + 1);
    }
  }
  for (const o of opponents) {
    if (o.finish !== Infinity) continue;
    o.s = Math.min(o.max, o.s + 13 * dt);
    o.d += o.s * dt;
    if (o.d >= LEN * LAPS) o.finish = elapsed - (o.d - LEN * LAPS) / o.s;
  }
  if (me.d >= (laps.length + 1) * LEN) {
    const crossed = elapsed - (me.d - (laps.length + 1) * LEN) / me.s;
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
  place(body, d, x, racing ? steer * 0.16 : 0);
  for (const o of opponents) {
    o.m.visible = racing && o.finish === Infinity;
    place(o.m, o.d, o.x);
  }
  for (const c of cans) {
    c.m.visible = racing && c.lap < Math.floor(d / LEN);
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
    .add(new T.Vector3(-24, wx === "Sunset" ? 15 : 40, -32));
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

$("error").textContent = "";
