"use strict";

(() => {
  const R = window.Raftaar;
  if (!R || !R.renderer) return;

  const {
    $,
    clamp,
    ord,
    formatTime,
    CONSTANTS,
    LEN,
    wrappedDiff,
    at,
    place,
    scene,
    cam,
    renderer,
    hemi,
    sun,
    sunGlow,
    sunHaze,
    head,
    nitroLight,
    sky,
    cans,
    zoo,
    rain,
    rainPoints,
    rainGeo,
    maxRainCount,
    state,
    keys,
    show,
    updateHUD,
    createCar,
    refreshLiveReflections,
    renderFrame,
    initAudio,
    setEngine,
    beep,
    crashSound,
    spawnSparks,
    spawnSmoke,
    spawnDust,
    spawnSplash,
    spawnSpray,
    stepCrashFX,
    resetCrashFX,
    showNotice,
  } = R;

  const {
    MAX_SPEED,
    CAR_LEN,
    CAR_WID,
    ROAD_LIM,
    MIN_SPEED,
    CRASH_TIME,
    IMMUNE_TIME,
    PAIR_CD,
    NITRO_MAX,
  } = CONSTANTS;

  const pairCooldown = new Map();
  let lapLayouts = {};
  let dustTimer = 0;
  let sprayTimer = 0;
  let splashTimer = 0;
  let camBoostOffset = 0;
  let prevPlayerSpeed = 0;
  let accelKick = 0;

  function generateNitroLayout() {
    const startPad = Math.min(60, LEN * 0.055);
    const minD = startPad;
    const maxD = LEN - startPad;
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
      const start =
        lo <= hi
          ? lo + Math.random() * (hi - lo)
          : Math.min(maxD - span, prevEnd);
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
    for (let i = 0; i < cans.length; i++) {
      const c = cans[i];
      if (c.shownLap > curLap) continue;
      const behind = modD > c.d + 28 && curLap === c.shownLap;
      const oldLapDone = c.shownLap < curLap && wrappedDiff(c.d, modD) < -28;
      const collected = c.lap >= c.shownLap;
      if (collected || behind || oldLapDone) {
        if (curLap + 1 >= state.lapsTarget && c.shownLap === curLap) continue;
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
    const me = state.me;
    const racers = [me, ...state.opponents];
    for (let i = 0; i < racers.length; i++) {
      const a = racers[i];
      if (i > 0 && (a.finish !== Infinity || a.crashTimer > 0)) continue;
      for (let j = i + 1; j < racers.length; j++) {
        const b = racers[j];
        if (b.finish !== Infinity || b.crashTimer > 0) continue;
        const dd = wrappedDiff(b.d, a.d);
        const dx = b.x - a.x;
        if (Math.abs(dd) >= CAR_LEN || Math.abs(dx) >= CAR_WID) continue;

        if (i === 0 && me.boost) {
          if (b.immuneTimer > 0) continue;
          const side = dx === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dx);
          launchCrash(b, side, me.s);
          state.shake = Math.max(state.shake, 0.22);
          crashSound(1.2);
          continue;
        }
        if ((i > 0 && a.immuneTimer > 0) || b.immuneTimer > 0) continue;

        const penD = CAR_LEN - Math.abs(dd);
        const penX = CAR_WID - Math.abs(dx);
        const rearEnd = penD < penX * 1.3;
        const sideDir =
          dx === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dx);
        const alongDir = dd === 0 ? (a.s >= b.s ? 1 : -1) : Math.sign(dd);

        if (rearEnd) {
          const push = (penD + 0.08) * 0.5;
          a.d = Math.max(0.05, a.d - alongDir * push);
          b.d = Math.max(0.05, b.d + alongDir * push);
        } else {
          const push = (penX + 0.06) * 0.5;
          a.x = clamp(a.x - sideDir * push, ROAD_LIM);
          b.x = clamp(b.x + sideDir * push, ROAD_LIM);
          const remaining = CAR_WID + 0.05 - Math.abs(b.x - a.x);
          if (remaining > 0) {
            if (Math.abs(a.x) >= ROAD_LIM - 0.01) {
              b.x = clamp(b.x + sideDir * remaining, ROAD_LIM);
            } else if (Math.abs(b.x) >= ROAD_LIM - 0.01) {
              a.x = clamp(a.x - sideDir * remaining, ROAD_LIM);
            }
          }
        }

        const key = i + "-" + j;
        if (pairCooldown.has(key)) continue;
        pairCooldown.set(key, PAIR_CD);

        const relVx = Math.abs((a.vx || 0) - (b.vx || 0));
        let intensity = 0.5;
        if (rearEnd) {
          const rear = alongDir >= 0 ? a : b;
          const front = alongDir >= 0 ? b : a;
          const closing = Math.max(2.5, rear.s - front.s);
          const imp = Math.max(3.5, closing * 0.65);
          rear.s = Math.max(MIN_SPEED, rear.s - imp * 0.9);
          const frontCap = front === me ? MAX_SPEED * 1.45 : front.max * 1.18;
          front.s = Math.min(frontCap, front.s + imp * 0.55);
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
          state.shake = Math.max(state.shake, 0.2 + intensity * 0.28);
          crashSound(intensity);
        } else if (Math.abs(wrappedDiff(a.d, me.d)) < 55) {
          crashSound(intensity * 0.45);
        }
      }
    }
  }

  function startRace() {
    initAudio();
    state.countdown = 0;

    state.opponents.forEach((o) => scene.remove(o.m));
    const ids = [0, 1, 2, 3, 4].filter((i) => i !== state.selectedCar);
    const startX = [-8, 7, -4, 4];
    state.opponents = ids.map((id, i) => ({
      m: createCar(id),
      x: startX[i],
      homeX: startX[i],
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
    state.me = {
      d: 0,
      x: 0,
      s: 0,
      vx: 0,
      wobble: 0,
      wobbleVel: 0,
      nitro: 0,
      boost: false,
    };
    pairCooldown.clear();
    resetCrashFX();
    dustTimer = 0;
    sprayTimer = 0;
    splashTimer = 0;
    camBoostOffset = 0;
    prevPlayerSpeed = 0;
    accelKick = 0;
    state.shake = 0;
    state.flash = 0;
    resetNitroSpawns();
    state.elapsed = -3;
    state.steer = 0;
    state.cameraX = 0;
    state.lapStart = 0;
    state.laps = [];
    show("race");
    $("call").textContent = "3";
  }

  $("start").onclick = $("again").onclick = startRace;

  function update(dt) {
    state.elapsed += dt;
    if (state.elapsed < 0) {
      const n = Math.ceil(-state.elapsed);
      if (n !== state.countdown) {
        state.countdown = n;
        beep(440);
      }
      $("call").textContent = n;
      return;
    }
    if (state.countdown) {
      state.countdown = 0;
      beep(880, 0.5);
    }
    dt = Math.min(state.elapsed, dt);
    $("call").textContent = state.elapsed < 0.8 ? "GO!" : "";

    const me = state.me;
    const phone = typeof readPhone === "function" ? readPhone() : {};
    const right = keys.has("ArrowRight") || keys.has("KeyD");
    const left = keys.has("ArrowLeft") || keys.has("KeyA");
    const brake = keys.has("ArrowDown") || keys.has("KeyS") || phone.brake;
    const target =
      right || left ? Number(right) - Number(left) : phone.steer || 0;
    state.steer += (target - state.steer) * (1 - Math.exp(-dt * 10));

    if (
      (keys.has("Space") || keys.has("ArrowUp") || phone.boost) &&
      me.nitro >= NITRO_MAX
    ) {
      me.boost = true;
    }
    if (me.boost) {
      me.nitro = Math.max(0, me.nitro - dt * 1.4);
      if (!me.nitro) me.boost = false;
    }

    const top = brake ? 14 : me.boost ? MAX_SPEED * 1.4 : MAX_SPEED;
    me.s =
      me.s < top
        ? Math.min(top, me.s + (me.boost ? 40 : 14) * dt)
        : Math.max(top, me.s - (brake ? 45 : 20) * dt);
    if (state.elapsed > 0.15) me.s = Math.max(MIN_SPEED, me.s);

    let bend = at(me.d + 6, 0).h - at(me.d, 0).h;
    bend = Math.atan2(Math.sin(bend), Math.cos(bend));
    me.x = clamp(
      me.x +
        (state.steer * 17 + bend * me.s * 0.52) * dt * Math.min(1, me.s / 15) +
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

    // Rear-wheel tyre dust / curb smoke puffs on Medium/High/Ultra
    dustTimer -= dt;
    const hardTurn = Math.abs(state.steer) > 0.55 && me.s > 30;
    const onCurb = Math.abs(me.x) > 10.1 && me.s > 16;
    if (dustTimer <= 0 && (hardTurn || (brake && me.s > 18) || onCurb)) {
      dustTimer = me.boost ? 0.045 : 0.08;
      spawnDust(at(me.d - 2.3, me.x - 0.8).p, onCurb ? 0.9 : 0.6);
      spawnDust(at(me.d - 2.3, me.x + 0.8).p, onCurb ? 0.9 : 0.6);
    }

    // Wet-road wheel water spray when driving fast during rain
    sprayTimer -= dt;
    if (state.wetness > 0.25 && me.s > 22 && sprayTimer <= 0) {
      sprayTimer = 0.055;
      spawnSpray(at(me.d - 2.4, me.x - 0.85).p, 0.72 * state.wetness);
      spawnSpray(at(me.d - 2.4, me.x + 0.85).p, 0.72 * state.wetness);
    }

    setEngine(45 + (me.s % 21) * 5 + me.s, 0.06);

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
        me.nitro = Math.min(NITRO_MAX, me.nitro + 1);
      }
    }
    updateNitroSpawns(curLap, modD);

    for (const o of state.opponents) {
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
          spawnSmoke(
            at(o.d + o.crashD, o.crashX).p.setY(Math.max(0.3, o.crashY)),
            1,
            1.0,
          );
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
      if (state.elapsed > 0.15) o.s = Math.max(MIN_SPEED, o.s);
      const drift = clamp((o.homeX - o.x) * 0.55, 2.5);
      o.x = clamp(o.x + (o.vx + drift) * dt, ROAD_LIM);
      o.vx *= Math.exp(-dt * 6.5);
      o.wobbleVel += (-o.wobble * 48 - o.wobbleVel * 8.5) * dt;
      o.wobble = clamp(o.wobble + o.wobbleVel * dt, 0.55);
      o.d += o.s * dt;
      if (o.d >= LEN * state.lapsTarget) {
        o.finish =
          state.elapsed - (o.d - LEN * state.lapsTarget) / Math.max(o.s, 0.5);
      }
    }

    resolveCollisions(dt);
    state.shake = Math.max(0, state.shake - dt * 1.4);

    if (me.d >= (state.laps.length + 1) * LEN) {
      const crossed =
        state.elapsed -
        (me.d - (state.laps.length + 1) * LEN) / Math.max(me.s, 0.5);
      state.laps.push(crossed - state.lapStart);
      state.lapStart = crossed;
      if (state.laps.length === state.lapsTarget) {
        const position =
          1 + state.opponents.filter((o) => o.finish < crossed).length;
        $("rank").textContent = "You finished " + ord(position) + "!";
        $("total").textContent = formatTime(crossed);
        $("best").textContent = formatTime(Math.min(...state.laps));
        show("finish");
      }
    }
  }

  // Real-time GPU benchmark for Auto Detect
  R.runGraphicsBenchmark = async () => {
    state.benchmarking = true;
    const prevShow = state.body ? state.body.visible : true;
    const prevPage = state.page;
    const d = prevPage === "race" && state.me ? state.me.d : 33;
    const x = prevPage === "race" && state.me ? state.me.x : 0;
    const body = state.body;
    const sampleCount = 18;
    const times = [];

    try {
      if (body) place(body, d, x, 0);
      cam.position.copy(at(d - 8.6, x * 0.9).p).setY(3.05);
      cam.lookAt(at(d + 11, x * 0.9).p.setY(0.88));
      cam.updateProjectionMatrix();
      sky.position.copy(cam.position);

      // Warm up 2 frames to compile shaders
      for (let i = 0; i < 2; i++) {
        renderFrame(0, 0);
        await new Promise((r) => requestAnimationFrame(r));
      }

      for (let i = 0; i < sampleCount; i++) {
        const t0 = performance.now();
        renderFrame(0, 0);
        times.push(performance.now() - t0);
        await new Promise((r) => requestAnimationFrame(r));
      }
    } finally {
      if (body) body.visible = prevShow;
      state.benchmarking = false;
      state.needsRender = true;
    }

    times.sort((a, b) => a - b);
    const medianMs = times[Math.floor(times.length / 2)] || 16.7;
    const avgMs = times.reduce((a, b) => a + b, 0) / times.length;
    const fps = avgMs > 0 ? Math.min(240, 1000 / Math.max(4, medianMs)) : 60;
    const caps = R.capabilities || {};
    const pixels = (innerWidth || 1280) * (innerHeight || 720);
    const highResScreen = pixels * (devicePixelRatio || 1) > 2200000;

    // Score combining actual frame time + WebGL capabilities + screen pixel load
    let recommended = "Medium";
    if (!caps.isWebGL2 || medianMs > 24 || (caps.maxTextureSize || 2048) < 4096) {
      recommended = "Low";
    } else if (medianMs > 14.5) {
      recommended = "Medium";
    } else if (medianMs > 7.5 || !caps.floatRT || highResScreen && medianMs > 6.0) {
      recommended = "High";
    } else {
      recommended = "Ultra";
    }

    const info =
      `${caps.isWebGL2 ? "WebGL 2" : "WebGL 1"} · ` +
      `${innerWidth}×${innerHeight} @ ${(devicePixelRatio || 1).toFixed(1)}×`;
    return { recommended, fps, medianMs, avgMs, info };
  };

  // Frame loop with decoupled fixed-step physics + configurable FPS limiter + perf stats
  let prevSim = performance.now();
  let lastRender = 0;
  let lastPerfUI = 0;
  const frameWindow = [];
  const sunOffset = new T.Vector3();
  const sunDir = new T.Vector3();
  const bufSize = new T.Vector2();

  function frame(now) {
    requestAnimationFrame(frame);
    if (state.benchmarking) {
      prevSim = now;
      return;
    }

    const simDt = Math.min(0.15, Math.max(0, (now - prevSim) / 1000));
    prevSim = now;

    if (state.page === "home") return;

    // Step simulation independently of render FPS cap
    if (!state.paused && state.page === "race") {
      for (let left = simDt; left > 0 && state.page === "race"; left -= 1 / 90) {
        update(Math.min(left, 1 / 90));
      }
      stepCrashFX(simDt);
    }

    // Enforce user FPS limit (30 / 60 / 120 / 0=Unlimited)
    const fpsLimit = state.graphicsSettings.fpsLimit || 0;
    const minInterval = fpsLimit > 0 ? 1000 / fpsLimit - 0.8 : 0;
    if (
      !state.needsRender &&
      minInterval > 0 &&
      now - lastRender < minInterval
    ) {
      return;
    }

    if (state.paused && !state.needsRender) return;

    const rDt = Math.min(0.1, Math.max(0.001, (now - lastRender) / 1000));
    lastRender = now;

    const tuning = R.getActiveTuning();
    const s = tuning.settings;
    const racing = state.page === "race";
    const d = racing ? state.me.d : 33;
    const x = racing ? state.me.x : 0;
    const body = state.body;
    if (!body) return;

    place(body, d, x, racing ? state.steer * 0.16 - state.me.wobble : 0);
    const lowLight =
      state.weather === "Night" ||
      state.weather === "Thunderstorm" ||
      state.weather === "Sunset";
    const headLightOn =
      tuning.env.headlights &&
      (state.weather === "Night" || state.weather === "Thunderstorm");
    const braking = racing && (keys.has("ArrowDown") || keys.has("KeyS"));
    if (body.userData.tails) {
      body.userData.tails.visible = lowLight || braking;
      const tailScale = braking ? 1.45 : 1.0;
      body.userData.tails.children.forEach((sp) =>
        sp.scale.set(0.95 * tailScale, 0.52 * tailScale, 1),
      );
    }
    if (body.userData.heads) {
      body.userData.heads.visible =
        headLightOn && tuning.volumetricIntensity > 0;
    }
    if (body.userData.flames) {
      const boosting = racing && state.me.boost;
      body.userData.flames.visible = boosting;
      if (boosting) {
        const flicker = 0.85 + Math.random() * 0.5;
        body.userData.flames.children.forEach((f) =>
          f.scale.set(1, 1, flicker),
        );
      }
      if (nitroLight) {
        nitroLight.intensity = boosting ? 14 + Math.random() * 6 : 0;
        if (boosting) nitroLight.position.copy(at(d - 2.8, x).p).setY(0.8);
      }
    }
    for (const o of state.opponents) {
      o.m.visible = racing && o.finish === Infinity;
      if (!o.m.visible) continue;
      if (o.m.userData.tails) o.m.userData.tails.visible = lowLight;
      if (o.m.userData.heads) o.m.userData.heads.visible = headLightOn && tuning.volumetricIntensity > 0;
      if (o.m.userData.flames) o.m.userData.flames.visible = false;
      if (o.crashTimer > 0) {
        const q = at(o.d + o.crashD, o.crashX);
        o.m.position.set(q.p.x, q.p.y + o.crashY, q.p.z);
        o.m.rotation.set(o.crashRotX, q.h + o.crashRotY, o.crashRotZ);
      } else {
        place(o.m, o.d, o.x, -o.wobble);
        o.m.rotation.x = 0;
        o.m.rotation.z = 0;
        if (o.immuneTimer > 0) {
          o.m.visible = Math.floor(now / 80) % 2 === 0;
        }
      }
    }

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
        curLapVis + 1 < state.lapsTarget &&
        modDVis > LEN * 0.55 &&
        ahead > 0 &&
        ahead < 460;
      c.m.visible = thisLapReady || nextLapIncoming;
      c.m.rotation.y = now / 400;
    }

    const pos = body.position;
    const animalDistSq = tuning.env.animalDist * tuning.env.animalDist;
    for (const a of zoo) {
      a.visible = a.position.distanceToSquared(pos) < animalDistSq;
      if (a.visible) {
        a.head.position.y = 1.9 + Math.sin(now / 500 + a.position.x) * 0.15;
      }
    }

    head.position.copy(at(d + 2, x).p).setY(1.45);
    head.target.position.copy(at(d + 25, x).p);
    sun.target.position.copy(pos);
    const sunY = state.weather === "Sunset" ? 19 : 46;
    sunOffset.set(-34, sunY, -42);
    sun.position.copy(pos).add(sunOffset);
    refreshLiveReflections(now);

    // Smooth weather wetness transition + animated GPU ripple clock
    const targetWet = state.targetWetness || 0;
    state.wetness += (targetWet - state.wetness) * (1 - Math.exp(-rDt * 1.4));
    if (R.roadShaderUniforms) {
      R.roadShaderUniforms.uWetness.value = state.wetness;
      R.roadShaderUniforms.uTime.value = now * 0.001;
    }

    // Subtle aviation beacon pulse on tall skyscrapers
    if (R.beaconGroup && R.beaconGroup.visible) {
      const pulse = Math.sin(now * 0.0038) > 0.35 ? 1.0 : 0.12;
      R.beaconGroup.children.forEach((sp) => {
        sp.scale.setScalar(pulse * 2.6);
      });
    }

    if (rain.visible && !state.paused) {
      rain.position.copy(pos);
      const speedTilt = racing ? Math.min(2.2, state.me.s / 26) : 0.3;
      const activeRain = Math.min(maxRainCount, tuning.particle.rainCount);
      for (let i = 0; i < activeRain * 6; i += 6) {
        rainPoints[i + 1] -= rDt * (30 + speedTilt * 8);
        if (rainPoints[i + 1] < 0) rainPoints[i + 1] += 26;
        rainPoints[i + 3] = rainPoints[i] + 0.12 + speedTilt * 0.18;
        rainPoints[i + 4] = rainPoints[i + 1] - (0.9 + speedTilt * 0.35);
      }
      rainGeo.attributes.position.needsUpdate = true;

      // Ground rain splashes near the camera/track
      splashTimer -= rDt;
      if (splashTimer <= 0 && tuning.particle.fxScale > 0.25) {
        splashTimer = 0.032 / Math.max(0.4, tuning.particle.fxScale);
        const sd = d + (Math.random() - 0.15) * 42;
        const sx = (Math.random() * 2 - 1) * 11;
        spawnSplash(at(sd, sx).p, 0.9);
      }

      if (Math.random() < rDt / 7) state.flash = 0.18;
      state.flash = Math.max(0, state.flash - rDt);
      hemi.intensity = R.WEATHER_MODES[state.weather][4] + state.flash * 10;
      sun.intensity = R.WEATHER_MODES[state.weather][3] + state.flash * 18;
    }

    if (cam.view?.enabled) cam.clearViewOffset();
    let motionAmount = 0;
    if (racing) {
      updateHUD();
      state.cameraX += (x - state.cameraX) * (1 - Math.exp(-rDt * 8));
      const accel = (state.me.s - prevPlayerSpeed) / Math.max(rDt, 0.008);
      prevPlayerSpeed = state.me.s;
      accelKick += (clamp(accel * 0.012, 0.45) - accelKick) * (1 - Math.exp(-rDt * 5));
      camBoostOffset += ((state.me.boost ? -0.95 : 0) - camBoostOffset) * (1 - Math.exp(-rDt * 4.5));
      const chaseDist = 8.6 - camBoostOffset + accelKick * 0.35;
      cam.position.copy(at(d - chaseDist, state.cameraX * 0.9).p).setY(3.05 - accelKick * 0.08);
      cam.lookAt(at(d + 11.5, state.cameraX * 0.9).p.setY(0.88 + accelKick * 0.05));
      if (tuning.env.cameraRoll > 0) {
        cam.rotateZ(
          -state.steer * tuning.env.cameraRoll * Math.min(1, state.me.s / 28),
        );
      }
      if (s.cameraShake && state.shake > 0.001) {
        const amt = state.shake * 0.95;
        cam.position.x += (Math.random() - 0.5) * amt;
        cam.position.y += (Math.random() - 0.5) * amt * 0.7;
        cam.position.z += (Math.random() - 0.5) * amt;
      }
      const speedFov = Math.min(4, Math.max(0, (state.me.s - 30) / 8));
      const targetFov = state.me.boost ? 78 : 60 + speedFov;
      cam.fov += (targetFov - cam.fov) * (1 - Math.exp(-rDt * 5));
      motionAmount =
        Math.max(0, (state.me.s - 26) / (MAX_SPEED * 1.4)) *
        (state.me.boost ? 1.0 : 0.42);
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
      if (narrow) {
        cam.setViewOffset(
          innerWidth,
          innerHeight,
          0,
          innerHeight * 0.285,
          innerWidth,
          innerHeight,
        );
      }
    }

    cam.updateProjectionMatrix();
    sky.position.copy(cam.position);
    if (sunGlow.visible) {
      sunDir.copy(sunOffset).normalize().multiplyScalar(780);
      sunGlow.position.copy(cam.position).add(sunDir);
      if (sunHaze && sunHaze.visible) {
        sunHaze.position.copy(cam.position).add(sunDir).setY(sunDir.y * 0.35 + cam.position.y);
      }
    }
    state.needsRender = false;

    const drawStart = performance.now();
    renderFrame(motionAmount, racing ? state.steer : 0);
    const frameMs = Math.max(rDt * 1000, performance.now() - drawStart);

    // Update performance monitor overlay (~4x/sec)
    if (state.perfOverlay && R.updatePerfOverlay) {
      const instFps = frameMs > 0 ? Math.min(240, 1000 / frameMs) : 0;
      frameWindow.push(instFps);
      if (frameWindow.length > 40) frameWindow.shift();
      if (now - lastPerfUI >= 250) {
        lastPerfUI = now;
        const avgFps =
          frameWindow.reduce((a, b) => a + b, 0) / frameWindow.length;
        renderer.getDrawingBufferSize(bufSize);
        R.updatePerfOverlay({
          fps: instFps,
          avgFps,
          frameMs,
          width: Math.round(bufSize.x),
          height: Math.round(bufSize.y),
          draws: R.lastSceneCalls ?? renderer.info.render.calls,
          tris: R.lastSceneTris ?? renderer.info.render.triangles,
        });
      }
    }
  }

  requestAnimationFrame(frame);

  window.__raftaarState = () => ({
    page: state.page,
    elapsed: state.elapsed,
    wx: state.weather,
    graphicsPreset: state.graphicsPreset,
    graphicsSettings: { ...state.graphicsSettings },
    perfOverlay: state.perfOverlay,
    LAPS: state.lapsTarget,
    LEN,
    me: state.me ? { ...state.me } : null,
    opponents: state.opponents.map((o) => ({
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
    cans: cans.map((c) => ({
      d: c.d,
      x: c.x,
      lap: c.lap,
      shownLap: c.shownLap,
    })),
    laps: [...state.laps],
  });

  window.__raftaarSetBoost = () => {
    if (state.me) {
      state.me.nitro = NITRO_MAX;
      state.me.boost = true;
    }
  };

  showNotice("");
})();
