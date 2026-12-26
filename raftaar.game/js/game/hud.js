"use strict";

(() => {
  const R = window.Raftaar;
  if (!R || !R.renderer) return;

  const {
    $,
    ord,
    scene,
    groups,
    WEATHER_MODES,
    GRAPHICS_PRESETS,
    CARS,
    state,
    at,
    mapPoints,
    mapProject,
    setWeather,
    applyGraphics,
    loadCar,
    createCar,
    renderThumbnail,
    muteEngine,
  } = R;

  const keys = new Set();
  const RACE_KEYS = new Set([
    "ArrowLeft",
    "ArrowRight",
    "ArrowDown",
    "ArrowUp",
    "Space",
    "KeyA",
    "KeyD",
    "KeyS",
  ]);

  function markOption(id, value) {
    for (const b of $(id).children) {
      b.setAttribute("aria-pressed", String(value) === b.value);
    }
  }
  R.markOption = markOption;

  function option(id, label, value, click) {
    const b = document.createElement("button");
    b.textContent = label;
    b.value = value;
    b.onclick = click;
    $(id).append(b);
    return b;
  }

  function show(name) {
    state.page = name;
    muteEngine();
    state.paused = false;
    keys.clear();
    $("paused").hidden = true;
    document.body.className = name;
    $("menu").hidden = name === "race";
    $("race").hidden = name !== "race";
    $("shade").hidden = name === "race";
    for (const panel of $("menu").children) {
      panel.hidden = panel.id !== name;
    }
    $("menu").scrollTop = 0;
    state.needsRender = true;
    if (name === "connect" && typeof pairPhone === "function") pairPhone();
    if (name === "home") {
      state.opponents.forEach((o) => scene.remove(o.m));
      state.opponents = [];
      R.resetCrashFX();
    }
  }

  function togglePause() {
    if (state.page !== "race") return;
    state.paused = !state.paused;
    muteEngine();
    keys.clear();
    $("paused").hidden = !state.paused;
  }

  function selectCar(i) {
    if (state.body) scene.remove(state.body);
    state.selectedCar = i;
    state.body = createCar(i);
    state.needsRender = true;
    markOption("cars", i);
  }

  // Build menu options
  for (const laps of [1, 2, 3, 5, 10]) {
    option("laps", laps, laps, () => {
      state.lapsTarget = laps;
      markOption("laps", laps);
    });
  }
  markOption("laps", state.lapsTarget);

  for (const [name, mode] of Object.entries(WEATHER_MODES)) {
    const b = option("weather", name, name, () => setWeather(name));
    const swatch = document.createElement("i");
    swatch.style.background = "linear-gradient(" + mode[7] + ")";
    b.prepend(swatch);
  }

  for (const [key, label] of Object.entries({
    Ped: "Trees",
    Buildings: "Buildings",
    Janwar: "Animals",
  })) {
    const g = groups[key];
    const b = option("props", label, key, () => {
      g.visible = !g.visible;
      b.setAttribute("aria-pressed", g.visible);
      state.needsRender = true;
    });
    b.setAttribute("aria-pressed", g.visible);
  }

  for (const level of Object.keys(GRAPHICS_PRESETS)) {
    option("graphics", level, level, () => applyGraphics(level));
    option("graphics-pause", level, level, () => applyGraphics(level));
  }

  applyGraphics(state.graphics);

  CARS.forEach((name, i) => {
    const b = option("cars", name, i, () => selectCar(i));
    b.disabled = true;
    const img = document.createElement("img");
    img.alt = "";
    b.prepend(img);
    loadCar(i)
      .then((model) => {
        b.disabled = false;
        renderThumbnail(model, img);
      })
      .catch(() => {
        b.textContent = name + " · unavailable";
      });
  });
  selectCar(0);

  // Navigation & pause listeners
  for (const b of document.querySelectorAll("[data-page]")) {
    b.onclick = () => show(b.dataset.page);
  }
  $("begin").onclick = () => show("garage");
  $("pause").onclick = $("resume").onclick = togglePause;

  window.addEventListener("keydown", (e) => {
    if (state.page !== "race") return;
    if (e.code === "Escape" && !e.repeat) {
      e.preventDefault();
      togglePause();
      return;
    }
    if (RACE_KEYS.has(e.code)) {
      e.preventDefault();
      keys.add(e.code);
    }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state.page === "race" && !state.paused) togglePause();
  });

  for (const b of document.querySelectorAll("[data-key]")) {
    b.onpointerdown = (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      keys.add(b.dataset.key);
    };
    b.onlostpointercapture =
      b.onpointercancel =
      b.onpointerup =
        () => keys.delete(b.dataset.key);
  }

  // Minimap & HUD updater
  const mc = $("map").getContext("2d");
  const startPt = mapProject(at(0, 0).p);

  function updateHUD() {
    const me = state.me;
    if (!me) return;
    $("lap").textContent =
      Math.min(state.lapsTarget, state.laps.length + 1) + " / " + state.lapsTarget;
    $("place").textContent =
      ord(1 + state.opponents.filter((o) => o.d > me.d).length) + " / 5";
    $("clock").textContent = R.formatTime(Math.max(state.elapsed, 0));
    $("speed").textContent = Math.round(me.s * 3.6);
    $("fill").style.width = me.nitro * 20 + "%";
    $("fill").style.background =
      me.nitro >= R.CONSTANTS.NITRO_MAX || me.boost ? "#ff723f" : "#68e9ff";
    $("nitro").textContent = me.boost
      ? "BOOSTING"
      : me.nitro >= R.CONSTANTS.NITRO_MAX
        ? "BOOST READY"
        : "BOOST";

    mc.clearRect(0, 0, 210, 210);
    mc.beginPath();
    mapPoints.forEach((p, i) => mc[i ? "lineTo" : "moveTo"](...mapProject(p)));
    mc.closePath();
    mc.strokeStyle = "#ffffffa6";
    mc.lineWidth = 6;
    mc.lineJoin = "round";
    mc.stroke();

    // Start/finish marker
    mc.beginPath();
    mc.arc(startPt[0], startPt[1], 4, 0, Math.PI * 2);
    mc.fillStyle = "#ffe0a3";
    mc.fill();

    for (const o of [...state.opponents, me]) {
      const [px, py] = mapProject(at(o.d, 0).p);
      mc.beginPath();
      mc.arc(px, py, o === me ? 8 : 5, 0, Math.PI * 2);
      mc.fillStyle = o === me ? "#ff652d" : "#ecffff";
      mc.fill();
    }
  }

  R.keys = keys;
  R.show = show;
  R.togglePause = togglePause;
  R.updateHUD = updateHUD;
})();
