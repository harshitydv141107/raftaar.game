// Paste into the desktop game's console from the home screen in a fresh tab.
// This starts test races and replaces the current race. Preferences are not saved.
(async () => {
  const R = window.Raftaar;
  const S = R.state;
  if (S.page !== "home") throw Error("Reload and start this test from Home.");
  const renderer = R.renderer;
  const gl = renderer.getContext();
  const autoReset = renderer.info.autoReset;
  const frame = () => new Promise(requestAnimationFrame);
  const rows = [];
  const saved = { ...S.graphicsSettings };
  const original = renderer.render;
  const mean = (values) =>
    Math.round(values.reduce((s, x) => s + x, 0) / values.length);
  await Promise.all(R.CARS.map((_, i) => R.loadCar(i)));
  try {
    // Count only the main camera, comparable with the original per-pass counters.
    renderer.info.autoReset = true;
    for (const quality of ["Low", "Medium", "High", "Ultra"]) {
      R.applyGraphics(quality, false);
      S.graphicsSettings.adaptive = false;
      R.setWeather("Sunset");
      const old = S.me;
      R.$("start").click();
      while (S.page !== "race" || S.me === old) await frame();
      S.elapsed = 0;
      S.me.s = 55;
      S.opponents.forEach((o) => (o.s = 55));
      const end = performance.now() + 2000;
      while (performance.now() < end) await frame();
      const times = [],
        calls = [],
        tris = [];
      renderer.render = function (scene, camera) {
        original.call(this, scene, camera);
        if (camera === R.cam) {
          calls.push(this.info.render.calls);
          tris.push(this.info.render.triangles);
        }
      };
      const start = await frame();
      let now = start,
        previous = start,
        count = calls.length;
      while (now - start < 4000) {
        now = await frame();
        if (calls.length > count) {
          times.push(now - previous);
          previous = now;
          count = calls.length;
        }
        if (document.hidden || S.paused) throw Error("Test interrupted");
      }
      renderer.render = original;
      R.togglePause();
      times.sort((a, b) => a - b);
      const row = {
        quality,
        frames: times.length,
        fps: (times.length * 1000) / (previous - start),
        median: times[Math.floor(times.length / 2)],
        p95: times[Math.ceil(times.length * 0.95) - 1],
        draws: mean(calls),
        triangles: mean(tris),
        resolution: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        error: gl.getError(),
      };
      console.log(row);
      rows.push(row);
    }
    console.table(rows);
    return rows;
  } finally {
    renderer.render = original;
    renderer.info.autoReset = autoReset;
    R.show("home");
    R.applyGraphics(saved, false);
  }
})();
