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
    GRAPHICS_PRESET_META,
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
    cloneSettings,
    detectPresetName,
    saveGraphics,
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
    const el = $(id);
    if (!el) return;
    for (const b of el.children) {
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
    closeGraphicsMenu();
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

  // Dedicated Graphics Settings Modal
  let draftSettings = cloneSettings(state.graphicsSettings);
  let draftPerf = state.perfOverlay;
  const controlRefs = {};
  const presetCardRefs = {};

  function isDraftDirty() {
    if (draftPerf !== state.perfOverlay) return true;
    for (const k of Object.keys(state.graphicsSettings)) {
      if (draftSettings[k] !== state.graphicsSettings[k]) return true;
    }
    return false;
  }

  function syncDraftUI() {
    const presetName = detectPresetName(draftSettings);
    const pill = $("gfx-active-pill");
    if (pill) {
      pill.textContent = presetName.toUpperCase();
      pill.classList.toggle("is-custom", presetName === "Custom");
    }
    for (const [name, card] of Object.entries(presetCardRefs)) {
      const active = name === presetName;
      card.setAttribute("aria-pressed", String(active));
      const check = card.querySelector(".gfx-card-check");
      if (check) check.textContent = active ? "✓" : "";
    }
    for (const [key, ref] of Object.entries(controlRefs)) {
      if (key === "perfOverlay") {
        ref.set(draftPerf);
      } else {
        ref.set(draftSettings[key]);
      }
    }
    const unsaved = $("gfx-unsaved");
    if (unsaved) unsaved.hidden = !isDraftDirty();
  }

  function syncGraphicsUI() {
    const label = state.graphicsPreset.toUpperCase() + " ›";
    const menuBadge = $("gfx-badge-menu");
    const pauseBadge = $("gfx-badge-pause");
    if (menuBadge) menuBadge.textContent = label;
    if (pauseBadge) pauseBadge.textContent = label;
    const perfEl = $("perf");
    if (perfEl) perfEl.hidden = !state.perfOverlay;
    const perfPreset = $("perf-preset");
    if (perfPreset) perfPreset.textContent = state.graphicsPreset.toUpperCase();
  }
  R.syncGraphicsUI = syncGraphicsUI;

  function buildGraphicsMenu() {
    const presetHost = $("gfx-presets");
    presetHost.innerHTML = "";
    for (const [name, meta] of Object.entries(GRAPHICS_PRESET_META)) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "gfx-card";
      card.setAttribute("aria-pressed", "false");
      const bars = [1, 2, 3, 4]
        .map((n) => `<i class="${n <= meta.impactLevel ? "on" : ""}"></i>`)
        .join("");
      card.innerHTML = `
        <div class="gfx-card-top">
          <span class="gfx-card-title">${meta.label}</span>
          <span class="gfx-card-check"></span>
        </div>
        <div class="gfx-card-sub">${meta.subtitle}</div>
        <p class="gfx-card-desc">${meta.description}</p>
        <div class="gfx-impact">
          <span class="gfx-bars">${bars}</span>
          <span>${meta.impact}</span>
        </div>
      `;
      card.onclick = () => {
        draftSettings = cloneSettings(GRAPHICS_PRESETS[name]);
        syncDraftUI();
      };
      presetCardRefs[name] = card;
      presetHost.append(card);
    }

    const advHost = $("gfx-advanced");
    advHost.innerHTML = "";

    function makeRow(labelText, subText) {
      const row = document.createElement("div");
      row.className = "gfx-row";
      const label = document.createElement("label");
      label.textContent = labelText;
      if (subText) {
        const small = document.createElement("small");
        small.textContent = subText;
        label.append(small);
      }
      const ctrl = document.createElement("div");
      ctrl.className = "gfx-control";
      row.append(label, ctrl);
      advHost.append(row);
      return ctrl;
    }

    function addSelect(key, labelText, subText, options) {
      const ctrl = makeRow(labelText, subText);
      const sel = document.createElement("select");
      for (const opt of options) {
        const o = document.createElement("option");
        o.value = String(opt.value);
        o.textContent = opt.label;
        if (opt.disabled) o.disabled = true;
        sel.append(o);
      }
      sel.onchange = () => {
        draftSettings[key] =
          key === "fpsLimit" ? Number(sel.value) : sel.value;
        syncDraftUI();
      };
      ctrl.append(sel);
      controlRefs[key] = {
        set: (v) => {
          sel.value = String(v);
        },
      };
    }

    function addToggle(key, labelText, subText, isPerf = false) {
      const ctrl = makeRow(labelText, subText);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gfx-toggle";
      btn.onclick = () => {
        if (isPerf) draftPerf = !draftPerf;
        else draftSettings[key] = !draftSettings[key];
        syncDraftUI();
      };
      ctrl.append(btn);
      controlRefs[key] = {
        set: (v) => {
          btn.setAttribute("aria-pressed", String(Boolean(v)));
          btn.textContent = v ? "On" : "Off";
        },
      };
    }

    // 1. Resolution Scale (50%–150%)
    {
      const ctrl = makeRow("Resolution Scale", "Internal render sharpness");
      const range = document.createElement("input");
      range.type = "range";
      range.min = "50";
      range.max = "150";
      range.step = "5";
      const val = document.createElement("span");
      val.className = "gfx-range-val";
      range.oninput = () => {
        draftSettings.resolutionScale = Number(range.value);
        val.textContent = range.value + "%";
        syncDraftUI();
      };
      ctrl.append(range, val);
      controlRefs.resolutionScale = {
        set: (v) => {
          range.value = String(v);
          val.textContent = v + "%";
        },
      };
    }

    // 2. FPS Limit
    addSelect("fpsLimit", "FPS Limit", "Render cap (physics stays 90Hz)", [
      { value: 30, label: "30 FPS" },
      { value: 60, label: "60 FPS" },
      { value: 120, label: "120 FPS" },
      { value: 0, label: "Unlimited" },
    ]);

    // 3. Shadow Quality
    addSelect("shadowQuality", "Shadow Quality", "Dynamic sunlight shadows", [
      { value: "Off", label: "Off" },
      { value: "Low", label: "Low (512)" },
      { value: "Medium", label: "Medium (1K)" },
      { value: "High", label: "High (2K)" },
      { value: "Ultra", label: "Ultra (4K)" },
    ]);

    // 4. Texture Quality
    addSelect("textureQuality", "Texture Quality", "Road & terrain resolution", [
      { value: "Low", label: "Low" },
      { value: "Medium", label: "Medium" },
      { value: "High", label: "High" },
    ]);

    // 5. Reflection Quality
    addSelect(
      "reflectionQuality",
      "Reflection Quality",
      "Car paint & environment IBL",
      [
        { value: "Off", label: "Off" },
        { value: "Low", label: "Low (Sky)" },
        { value: "Medium", label: "Medium (Live)" },
        { value: "High", label: "High (Live HD)" },
      ],
    );

    // 6. Anti-Aliasing
    const msaaOk = R.capabilities && R.capabilities.supportsMSAA;
    addSelect(
      "antiAliasing",
      "Anti-Aliasing",
      msaaOk ? "FXAA or WebGL2 MSAA" : "MSAA unavailable on this GPU",
      [
        { value: "Off", label: "Off" },
        { value: "FXAA", label: "FXAA" },
        {
          value: "MSAA",
          label: msaaOk ? `MSAA ${R.capabilities.maxSamples}×` : "MSAA (N/A)",
          disabled: !msaaOk,
        },
      ],
    );

    // 7. Bloom
    addToggle("bloom", "Bloom", "Glow on sun, lamps & flames");
    // 8. Motion Blur
    addToggle("motionBlur", "Motion Blur", "Speed & boost radial blur");
    // 9. Particle Quality
    addSelect("particleQuality", "Particle Quality", "Sparks, smoke, dust & rain", [
      { value: "Low", label: "Low (−80%)" },
      { value: "Medium", label: "Medium" },
      { value: "High", label: "High" },
    ]);
    // 10. Environment Detail
    addSelect("envDetail", "Environment Detail", "Trees, towers & mountains", [
      { value: "Low", label: "Low" },
      { value: "Medium", label: "Medium" },
      { value: "High", label: "High" },
    ]);
    // 11. Weather Effects
    addToggle("weatherEffects", "Weather Effects", "Rain, puddles & lightning");
    // 12. Render Distance
    addSelect("renderDistance", "Render Distance", "View range & fog depth", [
      { value: "Low", label: "Low" },
      { value: "Medium", label: "Medium" },
      { value: "High", label: "High" },
    ]);
    // 13. Camera Shake
    addToggle("cameraShake", "Camera Shake", "Impact vibration feedback");
    // 14. Performance Monitor
    addToggle("perfOverlay", "Performance Monitor", "FPS, frame time & draw calls", true);
  }

  function openGraphicsMenu() {
    draftSettings = cloneSettings(state.graphicsSettings);
    draftPerf = state.perfOverlay;
    if (!Object.keys(presetCardRefs).length) buildGraphicsMenu();
    syncDraftUI();
    $("gfx-bench").hidden = true;
    $("gfx-overlay").hidden = false;
  }

  function closeGraphicsMenu() {
    const overlay = $("gfx-overlay");
    if (overlay) overlay.hidden = true;
  }

  $("open-gfx-menu").onclick = openGraphicsMenu;
  $("open-gfx-pause").onclick = openGraphicsMenu;
  $("gfx-back").onclick = closeGraphicsMenu;

  $("gfx-apply").onclick = () => {
    state.perfOverlay = draftPerf;
    if (!R.capabilities.supportsMSAA && draftSettings.antiAliasing === "MSAA") {
      draftSettings.antiAliasing = "FXAA";
    }
    applyGraphics(draftSettings, true);
    syncDraftUI();
    const bench = $("gfx-bench");
    const txt = $("gfx-bench-text");
    bench.hidden = false;
    txt.textContent =
      "Saved " +
      state.graphicsPreset.toUpperCase() +
      " graphics settings (" +
      draftSettings.resolutionScale +
      "% scale).";
  };

  $("gfx-reset").onclick = () => {
    draftSettings = cloneSettings(GRAPHICS_PRESETS[R.DEFAULT_GRAPHICS_PRESET]);
    draftPerf = false;
    state.perfOverlay = false;
    applyGraphics(draftSettings, true);
    syncDraftUI();
    $("gfx-bench").hidden = false;
    $("gfx-bench-text").textContent =
      "Reset to default preset (" + R.DEFAULT_GRAPHICS_PRESET.toUpperCase() + ").";
  };

  $("gfx-auto").onclick = async () => {
    const btn = $("gfx-auto");
    const bench = $("gfx-bench");
    const txt = $("gfx-bench-text");
    if (state.benchmarking || typeof R.runGraphicsBenchmark !== "function") return;
    btn.disabled = true;
    bench.hidden = false;
    txt.textContent = "Running short GPU benchmark…";
    try {
      const res = await R.runGraphicsBenchmark();
      draftSettings = cloneSettings(GRAPHICS_PRESETS[res.recommended]);
      syncDraftUI();
      txt.textContent =
        `Recommended: ${res.recommended.toUpperCase()} · ` +
        `Measured ${res.fps.toFixed(0)} FPS (${res.medianMs.toFixed(1)} ms/frame) · ` +
        `${res.info}. Click Apply Settings to save.`;
    } catch {
      txt.textContent = "Benchmark unavailable. Select a preset manually.";
    } finally {
      btn.disabled = false;
    }
  };

  // Performance monitor updater (called ~4x/sec from main.js)
  R.updatePerfOverlay = (m) => {
    if (!state.perfOverlay) return;
    const fpsEl = $("perf-fps");
    fpsEl.textContent = String(Math.round(m.fps));
    fpsEl.className =
      m.fps >= 55 ? "perf-good" : m.fps >= 30 ? "perf-mid" : "perf-low";
    $("perf-avg").textContent = String(Math.round(m.avgFps));
    $("perf-ms").textContent = m.frameMs.toFixed(1) + " ms";
    $("perf-res").textContent = m.width + "×" + m.height;
    $("perf-preset").textContent = state.graphicsPreset.toUpperCase();
    $("perf-draws").textContent = String(m.draws);
    $("perf-tris").textContent =
      m.tris >= 1000 ? (m.tris / 1000).toFixed(1) + "k" : String(m.tris);
  };

  // Build standard menu options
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

  buildGraphicsMenu();
  applyGraphics(state.graphicsSettings, false);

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

  // Desktop fullscreen toggle (menu + in-race HUD)
  const fsButtons = [$("fs-btn-menu"), $("fs-btn-race")].filter(Boolean);
  const getFullscreenEl = () =>
    document.fullscreenElement || document.webkitFullscreenElement || null;
  function syncFullscreenButtons() {
    const active = Boolean(getFullscreenEl());
    for (const btn of fsButtons) {
      btn.textContent = active ? "🗗" : "⛶";
      btn.setAttribute("aria-pressed", String(active));
      btn.setAttribute("aria-label", active ? "Exit fullscreen" : "Enter fullscreen");
    }
  }
  function toggleFullscreen() {
    try {
      if (getFullscreenEl()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        const res = exit?.call(document);
        if (res?.catch) res.catch(() => {});
      } else {
        const root = document.documentElement;
        const req = root.requestFullscreen || root.webkitRequestFullscreen;
        const res = req?.call(root);
        if (res?.catch) res.catch(() => {});
      }
    } catch {}
  }
  for (const btn of fsButtons) btn.onclick = toggleFullscreen;
  document.addEventListener("fullscreenchange", syncFullscreenButtons);
  document.addEventListener("webkitfullscreenchange", syncFullscreenButtons);
  syncFullscreenButtons();

  window.addEventListener("keydown", (e) => {
    if (e.code === "Escape" && !e.repeat) {
      if (!$("gfx-overlay").hidden) {
        e.preventDefault();
        closeGraphicsMenu();
        return;
      }
      if (state.page === "race") {
        e.preventDefault();
        togglePause();
        return;
      }
    }
    if (state.page !== "race" || !$("gfx-overlay").hidden) return;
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
      Math.min(state.lapsTarget, state.laps.length + 1) +
      " / " +
      state.lapsTarget;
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
