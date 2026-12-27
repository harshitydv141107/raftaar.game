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
    profiles,
    GRAPHICS_PRESETS,
    CARS,
    state,
    at,
    mapPoints,
    mapProject,
    setWeather,
    applyGraphics,
    createCar,

    muteEngine,
    cloneSettings,
    detectPresetName,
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
    $("perf").hidden = !state.perfOverlay || name === "home";
    R.resetClock?.();
    R.performance.reset();
    if (name === "connect") R.loadGrid(undefined, true).catch(() => {});
    if (name === "finish") R.resetCrashFX();
    muteEngine();
    state.paused = false;
    R.syncMusic(name === "race");
    keys.clear();
    $("paused").hidden = true;
    closeGraphicsMenu();
    document.body.className = name;
    $("menu").hidden = name === "race";
    $("race").hidden = name !== "race";
    $("shade").hidden = name === "race";
    for (const panel of $("menu").children) {
      if (panel.tagName === "SECTION") panel.hidden = panel.id !== name;
    }
    $("menu").scrollTop = 0;
    state.needsRender = true;
    if (name === "connect" && typeof pairPhone === "function") pairPhone();
    if (name === "home") {
      state.opponents.forEach((o) => scene.remove(o.m));
      state.opponents = [];
      state.racers = [];
      state.phoneRace = false;
      R.adapt(0);
      R.releaseGrid();
      R.resetCrashFX();
    }
  }

  function togglePause() {
    if (state.page !== "race") return;
    if (
      (state.contextLost && state.paused) ||
      state.benchmarking ||
      !$("gfx-overlay").hidden
    )
      return;
    state.paused = !state.paused;
    R.syncMusic();
    if (!state.paused) {
      state.phoneRace = !!window.phoneStatus?.().connected;
      $("disconnect").hidden = true;
    }
    R.resetClock?.();
    R.performance.reset();
    muteEngine();
    keys.clear();
    $("paused").hidden = !state.paused;
  }

  function selectCar(i) {
    if (state.selectedCar === i && state.body?.levels) return;
    if (state.body) scene.remove(state.body);
    state.selectedCar = i;
    const selected = (state.body = createCar(i));
    $("car-progress").textContent = "Loading " + CARS[i] + "…";
    selected.ready.then(() => {
      if (state.body !== selected) return;
      $("car-progress").textContent = selected.levels ? "" : "Car unavailable";
      if (selected.levels && state.page === "garage" && !state.contextLost) {
        R.releaseGrid();
        R.prepareCar(selected.levels[0]);
      }
    });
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
    for (const row of $("gfx-advanced").querySelectorAll("[data-high]"))
      row.hidden = draftSettings.profile !== "High";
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
    if (perfEl) perfEl.hidden = !state.perfOverlay || state.page === "home";
    const perfPreset = $("perf-preset");
    if (perfPreset) perfPreset.textContent = state.graphicsPreset.toUpperCase();
  }
  R.syncGraphicsUI = syncGraphicsUI;

  function buildGraphicsMenu() {
    const presetHost = $("gfx-presets");
    presetHost.innerHTML = `<button id="gfx-auto" type="button" class="gfx-card">
      <span class="gfx-card-title">Auto Detect</span>
      <span class="gfx-card-sub">Run benchmark</span>
      <svg width="54" height="12" viewBox="0 0 54 12" fill="none" aria-hidden="true">
        <path d="M0 7h12l3-5 4 9 4-7 3 3h28" stroke="currentColor" stroke-width="1.7"/>
      </svg></button>`;
    for (const [name, meta] of Object.entries(profiles)) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "gfx-card";
      card.setAttribute("aria-pressed", "false");
      const bars = [1, 2, 3, 4]
        .map(
          (n) =>
            `<i class="${n <= Object.keys(profiles).indexOf(name) + 1 ? "on" : ""}"></i>`,
        )
        .join("");
      card.innerHTML = `
        <span class="gfx-card-top"><span class="gfx-card-title">${name}</span>
          <span class="gfx-card-check"></span></span>
        <span class="gfx-card-sub">${meta.label}</span>
        <span class="gfx-bars">${bars}</span>`;
      card.onclick = () => {
        draftSettings = {
          ...GRAPHICS_PRESETS[name],
          adaptive: draftSettings.adaptive,
        };
        $("gfx-bench").hidden = true;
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
      sel.setAttribute("aria-label", labelText);
      for (const opt of options) {
        const o = document.createElement("option");
        o.value = String(opt.value);
        o.textContent = opt.label;
        if (opt.disabled || !R.available(key, opt.value)) {
          o.disabled = true;
          o.textContent = opt.value + " (N/A)";
        }
        sel.append(o);
      }
      sel.onchange = () => {
        draftSettings[key] = key === "fpsLimit" ? Number(sel.value) : sel.value;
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
      btn.setAttribute("aria-label", labelText);
      btn.disabled = !R.available(key, true);
      btn.onclick = () => {
        if (isPerf) draftPerf = !draftPerf;
        else draftSettings[key] = !draftSettings[key];
        syncDraftUI();
      };
      ctrl.append(btn);
      controlRefs[key] = {
        set: (v) => {
          btn.setAttribute("aria-pressed", String(Boolean(v)));
          btn.textContent = btn.disabled ? "N/A" : v ? "On" : "Off";
        },
      };
    }

    // 1. Resolution Scale (50%–150%)
    {
      const ctrl = makeRow("Resolution Scale", "Internal render sharpness");
      const range = document.createElement("input");
      range.type = "range";
      range.setAttribute("aria-label", "Resolution scale");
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
      { value: 90, label: "90 FPS" },
      { value: 120, label: "120 FPS" },
      { value: 144, label: "144 FPS" },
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
    addSelect(
      "textureQuality",
      "Texture Quality",
      "Road & terrain resolution",
      [
        { value: "Low", label: "Low" },
        { value: "Medium", label: "Medium" },
        { value: "High", label: "High" },
        { value: "Ultra", label: "Ultra" },
      ],
    );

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
    addSelect(
      "particleQuality",
      "Particle Quality",
      "Sparks, smoke, dust & rain",
      [
        { value: "Low", label: "Low (−80%)" },
        { value: "Medium", label: "Medium" },
        { value: "High", label: "High" },
        { value: "Ultra", label: "Ultra" },
      ],
    );
    // 10. Environment Detail
    addSelect("envDetail", "Environment Detail", "Trees, towers & mountains", [
      { value: "Low", label: "Low" },
      { value: "Medium", label: "Medium" },
      { value: "High", label: "High" },
      { value: "Ultra", label: "Ultra" },
    ]);
    // 11. Weather Effects
    addToggle("weatherEffects", "Weather Effects", "Rain, puddles & lightning");
    // 12. Render Distance
    addSelect("renderDistance", "Render Distance", "View range & fog depth", [
      { value: "Low", label: "Low" },
      { value: "Medium", label: "Medium" },
      { value: "High", label: "High" },
      { value: "Ultra", label: "Ultra" },
    ]);
    // 13. Camera Shake
    addSelect(
      "cameraResponse",
      "Camera sensitivity",
      "Chase camera response",
      ["Smooth", "Balanced", "Direct"].map((value) => ({
        value,
        label: value,
      })),
    );
    advHost.lastChild.dataset.high = "";
    addToggle("speedFov", "Speed-sensitive FOV", "Widen the view at speed");
    advHost.lastChild.dataset.high = "";
    addToggle("cameraShake", "Camera Shake", "Impact vibration feedback");
    addToggle("ao", "Ambient Occlusion", "Depth-based contact shading");
    addToggle("adaptive", "Adaptive Graphics", "Adjust quality during racing");
    addToggle(
      "perfOverlay",
      "Performance Monitor",
      "FPS, frame time & draw calls",
      true,
    );
  }

  function openGraphicsMenu() {
    draftSettings = cloneSettings(state.graphicsSettings);
    draftPerf = state.perfOverlay;
    if (!Object.keys(presetCardRefs).length) buildGraphicsMenu();
    syncDraftUI();
    $("gfx-bench").hidden = true;
    $("gfx-overlay").hidden = false;
    $("menu").inert = $("race").inert = true;
    document.querySelector(".gfx-modal").scrollTop = 0;
    $("gfx-title").focus({ preventScroll: true });
  }

  function closeGraphicsMenu() {
    const overlay = $("gfx-overlay");
    if (state.benchmarking) return;
    if (overlay) overlay.hidden = true;
    $("menu").inert = $("race").inert = false;
  }

  $("open-gfx-menu").onclick = openGraphicsMenu;
  $("open-gfx-pause").onclick = openGraphicsMenu;
  $("gfx-back").onclick = closeGraphicsMenu;

  function report(message) {
    $("gfx-bench").hidden = false;
    $("gfx-bench-text").textContent = message;
    if (!state.benchmarking)
      $("gfx-bench").scrollIntoView({ block: "nearest" });
  }

  $("gfx-apply").onclick = () => {
    state.perfOverlay = draftPerf;
    const saved = applyGraphics(draftSettings);
    syncDraftUI();
    report(
      (saved ? "Saved" : "Applied for this session") +
        " · " +
        state.graphicsPreset +
        " · " +
        draftSettings.resolutionScale +
        "% scale",
    );
  };

  $("gfx-reset").onclick = () => {
    draftSettings = cloneSettings(GRAPHICS_PRESETS[R.DEFAULT_GRAPHICS_PRESET]);
    draftPerf = false;
    $("gfx-apply").click();
  };

  buildGraphicsMenu();
  $("gfx-auto").onclick = async () => {
    if (state.benchmarking || state.contextLost) return;
    const modal = document.querySelector(".gfx-modal");
    modal.inert = true;
    modal.scrollTop = 0;
    let result;
    try {
      result = await R.runGraphicsBenchmark(report);
      R.lastBenchmark = result;
    } catch (error) {
      console.warn("Benchmark interrupted", error);
    } finally {
      modal.inert = false;
    }
    const name = result?.recommended || R.DEFAULT_GRAPHICS_PRESET;
    const m = result?.results.find((row) => row.name === name);
    draftSettings = {
      ...GRAPHICS_PRESETS[name],
      adaptive: draftSettings.adaptive,
    };
    state.perfOverlay = draftPerf;
    state.graphicsSettings.adaptive = draftSettings.adaptive;
    const saved = R.saveGraphics(state.graphicsSettings, draftPerf);
    syncGraphicsUI();
    syncDraftUI();
    report(
      (m ? "Auto · " : "Benchmark interrupted · ") +
        name +
        (saved ? " saved" : " applied for this session") +
        (m
          ? ` · ${m.fps.toFixed(1)} FPS · median ${m.medianMs.toFixed(1)} ms · P95 ${m.p95.toFixed(1)} ms`
          : "") +
        (m && !m.stable ? " · Below target" : ""),
    );
  };

  function write(id, value) {
    const el = $(id);
    if (el.textContent !== String(value)) el.textContent = value;
  }
  R.write = write;
  R.updatePerfOverlay = (m) => {
    const t = R.getActiveTuning();
    const phone = window.phoneStatus?.();
    $("perf-fps").className =
      m.avgFps >= 0.94 * t.target
        ? "perf-good"
        : m.avgFps >= 0.7 * t.target
          ? "perf-mid"
          : "perf-low";
    for (const [key, value] of Object.entries({
      fps: Math.round(m.fps),
      avg: Math.round(m.avgFps),
      low: Math.round(m.low),
      ms: m.frameMs.toFixed(1) + " ms",
      cpu: m.cpuMs.toFixed(1) + " ms",
      gpu: m.gpuMs == null ? "N/A" : m.gpuMs.toFixed(1) + " ms",
      draws: m.draws,
      tris: Math.round(m.tris / 1000) + "k",
      tex: m.textures,
      geo: m.geometries,
      res: m.width + "×" + m.height,
      dpr: devicePixelRatio.toFixed(2),
      adaptive: t.settings.adaptive ? "On · " + t.level : "Off",
      phone: phone?.connected ? "Online" : "Offline",
      lag: phone?.latency == null ? "N/A" : Math.round(phone.latency) + " ms",
    }))
      write("perf-" + key, value);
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
      R.markEnvDirty();
      b.setAttribute("aria-pressed", g.visible);
      state.needsRender = true;
    });
    b.setAttribute("aria-pressed", g.visible);
  }

  applyGraphics(state.graphicsSettings, false);

  CARS.forEach((name, i) => {
    const b = option("cars", name, i, () => selectCar(i));
    const img = document.createElement("img");
    img.alt = "";
    img.src = "assets/previews/car" + i + ".png";
    b.prepend(img);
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
      btn.setAttribute(
        "aria-label",
        active ? "Exit fullscreen" : "Enter fullscreen",
      );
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
    if (state.page !== "race" || state.paused || !$("gfx-overlay").hidden)
      return;
    if (RACE_KEYS.has(e.code)) {
      e.preventDefault();
      keys.add(e.code);
    }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state.page === "race" && !state.paused)
      togglePause();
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
  const marker = new T.Vector3();

  const path = new Path2D();
  mapPoints.forEach((p, i) => path[i ? "lineTo" : "moveTo"](...mapProject(p)));
  path.closePath();
  mc.strokeStyle = "#ffffffa6";
  mc.lineWidth = 6;
  mc.lineJoin = "round";
  let lastHud = -Infinity,
    lastRank = -Infinity,
    lastNitro;
  function updateHUD(now) {
    const me = state.me;
    if (!me || now - lastHud < 39) return;
    lastHud = now;
    if (now - lastRank >= 190) {
      lastRank = now;
      write(
        "lap",
        Math.min(state.lapsTarget, state.laps.length + 1) +
          " / " +
          state.lapsTarget,
      );
      write(
        "place",
        ord(1 + state.opponents.filter((o) => o.d > me.d).length) + " / 5",
      );
    }
    write("clock", R.formatTime(Math.max(state.elapsed, 0)));
    write("speed", Math.round(me.s * 3.6));
    const maxNitro = R.CONSTANTS.NITRO_MAX;
    if (lastNitro !== me.nitro) {
      lastNitro = me.nitro;
      $("fill").style.transform = "scaleX(" + me.nitro / maxNitro + ")";
      $("bar").setAttribute("aria-valuenow", me.nitro.toFixed(2));
      $("nitro-panel").classList.toggle("ready", me.nitro >= maxNitro);
      $("nitro-panel").classList.toggle("active", me.boost);
      write("nitro-count", Math.ceil(me.nitro) + " / " + maxNitro);
    }
    write(
      "nitro",
      me.boost
        ? "BOOSTING"
        : me.nitro >= maxNitro
          ? "BOOST READY"
          : "NITRO",
    );
    mc.clearRect(0, 0, 210, 210);
    mc.stroke(path);

    mc.beginPath();
    mc.arc(startPt[0], startPt[1], 4, 0, Math.PI * 2);
    mc.fillStyle = "#ffe0a3";
    mc.fill();

    for (const o of state.racers) {
      const [px, py] = mapProject(
        R.track.getPointAt((((o.d / R.LEN) % 1) + 1) % 1, marker),
      );
      mc.beginPath();
      mc.arc(px, py, o === me ? 8 : 5, 0, Math.PI * 2);
      mc.fillStyle = o === me ? "#ff652d" : "#ecffff";
      mc.fill();
    }
  }

  R.keys = keys;
  R.show = show;
  R.togglePause = togglePause;
  R.selectCar = selectCar;
  R.updateHUD = updateHUD;
})();
