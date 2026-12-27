"use strict";

(() => {
  const R = window.Raftaar;
  if (!R.renderer) return;
  const { renderer, state } = R;
  const gl = renderer.getContext();
  let ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  let active, started, cpuMs, lastUI, lastFrame, nextChange;
  const pending = [];
  const timings = [];
  const intervals = [];
  let windowMs = 0,
    recentFrames = 0,
    recentMs = 0;
  const size = new T.Vector2();
  renderer.info.autoReset = false;

  // Read only completed timer queries. Never wait on GPU work or nest queries.
  function pollGPU() {
    if (!ext || !pending.length) return;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    if (disjoint) {
      timings.length = 0;
    }
    while (pending.length) {
      const q = pending[0];
      if (!disjoint && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE))
        break;
      if (!disjoint) {
        const gpuMs = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
        timings.push(gpuMs);
        if (timings.length > 120) timings.shift();
      }
      gl.deleteQuery(pending.shift());
    }
  }

  function begin() {
    renderer.info.reset();
    if (state.perfOverlay || state.benchmarking || R.getActiveTuning().level) {
      pollGPU();
      if (ext && pending.length < 6 && !gl.isContextLost()) {
        active = gl.createQuery();
        if (active) gl.beginQuery(ext.TIME_ELAPSED_EXT, active);
      }
    }
    started = performance.now();
  }

  function end() {
    cpuMs = performance.now() - started;
    if (active) {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push(active);
      active = null;
    }
  }

  function stats(samples) {
    const sorted = samples.slice().sort((a, b) => a - b);
    const percentile = (p) => sorted[Math.ceil(sorted.length * p) - 1];
    const avgMs = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    return {
      fps: 1000 / avgMs,
      avgMs,
      medianMs: percentile(0.5),
      p95: percentile(0.95),
      low: 1000 / percentile(0.99),
      frames: samples.length,
      gpuMs: timings.length
        ? timings.reduce((a, b) => a + b, 0) / timings.length
        : null,
    };
  }

  function reset() {
    intervals.length = 0;
    windowMs = recentFrames = recentMs = 0;
    lastUI = lastFrame = nextChange = 0;
    timings.length = 0;
    for (const q of pending) gl.deleteQuery(q);
    pending.length = 0;
  }
  reset();

  function sample(now) {
    const dt = now - lastFrame;
    const previous = lastFrame;
    lastFrame = now;
    if (!previous || dt <= 0 || state.paused) return;
    intervals.push(dt);
    recentFrames++;
    recentMs += dt;
    windowMs += dt;
    while (windowMs - intervals[0] >= 3000) windowMs -= intervals.shift();
    if (now - lastUI < 1000) return;
    lastUI = now;
    const t = R.getActiveTuning();
    const m = stats(intervals);
    const recent = (1000 * recentFrames) / recentMs;
    recentFrames = recentMs = 0;
    if (state.perfOverlay) {
      renderer.getDrawingBufferSize(size);
      R.updatePerfOverlay({
        ...m,
        avgFps: m.fps,
        fps: recent,
        frameMs: dt,
        cpuMs,
        width: R.internalWidth || size.x,
        height: R.internalHeight || size.y,
        draws: renderer.info.render.calls,
        tris: renderer.info.render.triangles,
        ...renderer.info.memory,
      });
    }
    if (
      !t.settings.adaptive ||
      state.page !== "race" ||
      state.elapsed < 0 ||
      now < nextChange ||
      windowMs < 1900
    )
      return;
    const budget = 1000 / t.target;
    const slow =
      recent < t.target * 0.93 &&
      (m.fps < t.target * 0.89 || m.p95 > budget * 1.65);
    // At a refresh ceiling, require measured GPU headroom to upgrade.
    const fast =
      (m.fps > t.target * 1.09 ||
        (m.fps >= t.target * 0.98 &&
          m.gpuMs != null &&
          m.gpuMs < budget * 0.7)) &&
      m.p95 < budget * 1.16;
    const level = Math.max(
      0,
      Math.min(9, t.level + (slow ? 1 : fast ? -1 : 0)),
    );
    if (level === t.level) return;
    R.adapt(level);
    intervals.length = windowMs = 0;
    nextChange = now + (slow ? 3000 : 9000);
  }

  renderer.domElement.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    state.contextLost = true;
    pending.length = 0;
    active = ext = null;
    if (state.page === "race" && !state.paused) R.togglePause();
    R.releaseGraphics();
    R.showNotice("Graphics interrupted. Waiting for WebGL to recover…");
  });
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
    renderer.info.autoReset = false;
    state.contextLost = false;
    R.restoreGraphics();
    R.showNotice("");
  });

  function diagnostics() {
    return {
      pool: R.fxStats?.() || null,
      scenery: R.sceneryStats?.() || null,
      audio: R.audioStats?.() || null,
      memory: { ...renderer.info.memory },
      render: {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      },
      adaptiveLevel: R.getActiveTuning().level,
    };
  }

  R.performance = { begin, end, sample, reset, stats, diagnostics };
})();
