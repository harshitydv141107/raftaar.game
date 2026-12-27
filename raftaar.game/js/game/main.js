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
  const rearTyre = new T.Vector3();
  function spray(car) {
    if (car.s < 14 || car.crashTimer > 0) return;
    const scale = Math.min(0.76, car.s * 0.012);
    spawnDust(
      R.trackPoint(car.d - 1.85, car.x - 0.92, rearTyre),
      scale,
      "spray",
    );
    spawnDust(
      R.trackPoint(car.d - 1.85, car.x + 0.92, rearTyre),
      scale,
      "spray",
    );
  }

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

  const scratchPt = new T.Vector3();
  const scratchTan = new T.Vector3();
  function placeBottleMesh(c) {
    R.trackPoint(c.d, c.x, scratchPt);
    c.m.position.set(scratchPt.x, 0.4, scratchPt.z);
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
        if (!lapLayouts[targetLap])
          lapLayouts[targetLap] = generateNitroLayout();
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
    const wp = R.trackPoint(o.d, o.x, scratchPt);
    spawnSparks(wp, 30, 18);
    spawnSmoke(wp, 10, 1.5);
  }

  function resolveCollisions(dt) {
    for (const [k, v] of pairCooldown) {
      if (v - dt <= 0) pairCooldown.delete(k);
      else pairCooldown.set(k, v - dt);
    }
    const me = state.me;
    const racers = state.racers;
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
          const side =
            dx === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dx);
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

        const midP = R.trackPoint(a.d + dd * 0.5, (a.x + b.x) * 0.5, scratchPt);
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

  async function startRace() {
    if (state.loading || state.contextLost) return;
    initAudio();
    state.loading = true;
    const button = state.page === "finish" ? $("again") : $("start");
    const original = button.innerHTML;
    const page = state.page;
    button.disabled = true;
    try {
      await R.loadTrackModels?.();
      await R.loadGrid(
        (n, total) =>
          (button.textContent = "Loading cars · " + n + " / " + total),
      );
      if (state.page !== page || state.contextLost) return;
      if (state.body && !state.body.levels) {
        R.selectCar(state.selectedCar);
        await state.body.ready;
      }
      showNotice("");
    } catch {
      showNotice("A race model failed to load. Check the game files and try again.");
      return;
    } finally {
      button.innerHTML = original;
      button.disabled = state.loading = false;
    }
    R.adapt(0);
    resetClock();
    R.performance.reset();
    state.phoneRace = !!window.phoneStatus?.().connected;
    state.braking = false;
    $("disconnect").hidden = true;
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
    state.racers = [state.me, ...state.opponents];
    pairCooldown.clear();
    resetCrashFX();
    chase.d = NaN;
    dustTimer = 0;
    splashTimer = 0;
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

  function update(dt, phone) {
    state.elapsed += dt;
    if (state.elapsed < 0) {
      const n = Math.ceil(-state.elapsed);
      if (n !== state.countdown) {
        state.countdown = n;
        beep(440);
      }
      R.write("call", n);
      return;
    }
    if (state.countdown) {
      state.countdown = 0;
      beep(880, 0.5);
    }
    dt = Math.min(state.elapsed, dt);
    R.write("call", state.elapsed < 0.8 ? "GO!" : "");

    const me = state.me;
    const right = keys.has("ArrowRight") || keys.has("KeyD");
    const left = keys.has("ArrowLeft") || keys.has("KeyA");
    const brake = keys.has("ArrowDown") || keys.has("KeyS") || phone.brake;
    state.braking = brake;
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

    let bend = R.heading(me.d + 6) - R.heading(me.d);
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
    if (dustTimer <= 0 && R.getActiveTuning().particle.dust) {
      const tuning = R.getActiveTuning();
      if (tuning.realistic && rain.visible) {
        dustTimer = tuning.level >= 4 ? 0.1 : 0.05;
        spray(me);
        for (const car of state.opponents)
          if (
            car.finish === Infinity &&
            Math.abs(wrappedDiff(car.d, me.d)) < 48
          )
            spray(car);
      } else if (hardTurn || (brake && me.s > 18) || onCurb) {
        dustTimer = me.boost ? 0.045 : 0.08;
        const kind = tuning.realistic && onCurb ? "dust" : "smoke";
        spawnDust(
          R.trackPoint(me.d - 2.3, me.x - 0.8, rearTyre),
          onCurb ? 0.9 : 0.6,
          kind,
        );
        spawnDust(
          R.trackPoint(me.d - 2.3, me.x + 0.8, rearTyre),
          onCurb ? 0.9 : 0.6,
          kind,
        );
      }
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
          R.trackPoint(o.d + o.crashD, o.crashX, scratchPt).setY(
            Math.max(0.3, o.crashY),
          );
          spawnSmoke(scratchPt, 1, 1.0);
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

  const sunOffset = new T.Vector3();
  const sunDir = new T.Vector3();
  const sight = new T.Vector3();
  const step = 1 / 90;
  let splashTimer = 0;
  let lastBeaconScale = -1;
  let previous,
    lastRender,
    deadline,
    accumulator,
    frameIndex = 0;
  function resetClock() {
    previous = lastRender = deadline = accumulator = 0;
  }
  resetClock();
  R.resetClock = resetClock;

  function frame(now) {
    requestAnimationFrame(frame);
    if (
      document.hidden ||
      state.contextLost ||
      state.benchmarking ||
      state.page === "home"
    )
      return;
    const delta = previous ? Math.max(0, now - previous) : 0;
    previous = now;
    if (state.page === "race" && !state.paused) {
      const phone = readPhone();
      if (state.paused) return;
      accumulator = Math.min(
        12 * step,
        accumulator + Math.min(0.125, delta / 1000),
      );
      let simulated = 0;
      while (accumulator + 1e-10 >= step && state.page === "race") {
        state.me.previousX = state.me.x;
        update(step, phone);
        accumulator -= step;
        simulated += step;
      }
      if (simulated) stepCrashFX(simulated);
      if (state.page === "race") {
        updateHUD(now);
        if (state.elapsed >= 0)
          setEngine(45 + (state.me.s % 21) * 5 + state.me.s, 0.06);
      }
    }

    const cap = state.graphicsSettings.fpsLimit;
    if (!state.needsRender && (state.paused || (cap && now + 0.5 < deadline)))
      return;
    if (!state.body || !state.body.levels) return;
    const period = cap ? 1000 / cap : 0;
    deadline = (Math.abs(now - deadline) > period ? now : deadline) + period;
    const dt = lastRender ? Math.min(0.1, (now - lastRender) / 1000) : step;
    lastRender = now;
    draw(now, dt);
    R.performance.sample(now);
  }

  const chase = {
    d: NaN,
    speed: 0,
    load: 0,
    boost: 0,
    pace: 0,
    rotation: new T.Quaternion(),
  };
  function follow(d, x, dt, s) {
    const speed = state.me.s,
      boost = Number(!!state.me.boost);
    const snap = !Number.isFinite(chase.d) || Math.abs(d - chase.d) > 12;
    const rate =
      s.cameraResponse === "Smooth"
        ? 6
        : s.cameraResponse === "Direct"
          ? 15
          : 9;
    const blend = snap ? 1 : 1 - Math.exp(-dt * rate);
    const response = snap ? 1 : 1 - Math.exp(-dt * 4.2);
    const accel = snap
      ? 0
      : clamp((speed - chase.speed) / (Math.max(dt, 0.001) * 32), 1);
    chase.d = d;
    chase.speed = speed;
    chase.load += (accel - chase.load) * blend;
    chase.pace += (Math.min(1, speed / MAX_SPEED) - chase.pace) * response;
    chase.boost += (boost - chase.boost) * response;
    state.cameraX += (x - state.cameraX) * blend;
    const pull =
      7.95 + chase.pace * 0.79 + chase.boost * 0.36 + chase.load * 0.16;
    const lane = state.cameraX * 0.93;
    R.trackPoint(d - pull, lane, cam.position).setY(
      2.75 + chase.pace * 0.22 - chase.load * 0.085,
    );
    cam.lookAt(R.trackPoint(d + 10 + chase.pace * 3, lane, sight).setY(0.84));
    if (snap) chase.rotation.copy(cam.quaternion);
    else chase.rotation.slerp(cam.quaternion, 1 - Math.exp(-dt * rate * 2.5));
    cam.quaternion.copy(chase.rotation);
    cam.fov = s.speedFov ? 54 + 6 * chase.pace + 6 * chase.boost : 60;
  }

  // Stabilize the racing shadow map in the two light-space axes.
  const shadowX = new T.Vector3(),
    shadowY = new T.Vector3(),
    up = new T.Vector3(0, 1, 0);
  function focusShadow(d, x) {
    const target = R.trackPoint(d + 9, x, sun.target.position);
    shadowX.crossVectors(up, sunOffset).normalize();
    shadowY.crossVectors(sunOffset, shadowX).normalize();
    const unit = (2 * sun.shadow.camera.right) / sun.shadow.mapSize.x;
    const u = target.dot(shadowX),
      v = target.dot(shadowY);
    target.addScaledVector(shadowX, Math.round(u / unit) * unit - u);
    target.addScaledVector(shadowY, Math.round(v / unit) * unit - v);
  }

  function draw(now, rDt, preview = false) {
    const tuning = R.getActiveTuning();
    const s = tuning.settings;
    const racing = preview || state.page === "race";
    // Project the fractional physics step for display only. The camera and
    // cars advance together on screens whose refresh rate differs from 90 Hz.
    const remainder = racing && !preview && !state.paused && state.elapsed > 0
      ? accumulator : 0;
    const d = racing ? state.me.d + state.me.s * remainder : 33;
    const x = racing
      ? state.me.x + (state.me.x - (state.me.previousX ?? state.me.x)) * remainder / step
      : 0;
    const body = state.body;
    if (!body) return;
    R.performance.begin();
    try {
      renderer.shadowMap.autoUpdate = tuning.shadowStride === 1;
      if (++frameIndex % tuning.shadowStride === 0)
        renderer.shadowMap.needsUpdate = true;

      place(body, d, x, racing ? state.steer * 0.16 - state.me.wobble : 0);
      if (tuning.realistic && racing) follow(d, x, rDt, s);
      else chase.d = NaN;
      const lowLight =
        state.weather === "Night" ||
        state.weather === "Thunderstorm" ||
        state.weather === "Sunset" ||
        state.weather === "Fog";
      const braking = racing && state.braking;
      R.poseCar(
        body,
        tuning.realistic,
        racing ? d : 0,
        racing ? state.steer : 0,
        braking,
        racing ? chase.load : 0,
      );
      body.userData.lights.visible = head.visible;
      if (body.userData.tails) {
        body.userData.tails.visible = lowLight || braking;
        const tailScale = tuning.realistic
          ? braking
            ? 0.98
            : 0.54
          : braking
            ? 1.4
            : 1.0;
        body.userData.tails.children.forEach((sp) =>
          sp.scale.set(
            0.95 * tailScale,
            (tuning.realistic ? 0.38 : 0.52) * tailScale,
            1,
          ),
        );
      }
      if (body.userData.flames) {
        const boosting = racing && state.me.boost;
        body.userData.flames.visible = boosting;
        if (boosting) {
          const flicker = 0.85 + Math.random() * 0.5;
          body.userData.flames.children.forEach((f) =>
            f.scale.set(
              1,
              1,
              flicker *
                (tuning.realistic
                  ? 0.66
                  : 0.85 + tuning.particle.fxScale * 0.38),
            ),
          );
        }
        if (nitroLight) {
          nitroLight.intensity = boosting ? 14 + Math.random() * 6 : 0;
          if (boosting) R.trackPoint(d - 2.8, x, nitroLight.position).setY(0.8);
        }
      }
      for (const o of state.opponents) {
        o.m.visible = racing && o.finish === Infinity;
        if (!o.m.visible) continue;
        const opponentD = o.d + (o.s || 0) * remainder;
        const distance = Math.abs(wrappedDiff(opponentD, d));
        const lod = R.detailLevel(
          distance * distance,
          o.m.level,
          tuning.profile.near * 0.55 * tuning.detail,
          tuning.profile.mid * 0.8 * tuning.detail,
        );
        R.setCarLOD(o.m, lod);
        const turn =
          tuning.realistic && !lod
            ? clamp(-Math.sin(R.heading(o.d + 4) - R.heading(o.d)) * 2, 1)
            : 0;
        R.poseCar(o.m, tuning.realistic, opponentD, turn, false, 0);
        o.m.userData.lights.visible = head.visible && lod < 2;
        if (o.m.userData.tails)
          o.m.userData.tails.visible = lowLight && lod < 2;
        if (o.m.userData.flames) o.m.userData.flames.visible = false;
        if (o.crashTimer > 0) {
          R.trackPoint(o.d + o.crashD, o.crashX, scratchPt, scratchTan);
          const qh = Math.atan2(-scratchTan.x, -scratchTan.z);
          o.m.position.set(scratchPt.x, scratchPt.y + o.crashY, scratchPt.z);
          o.m.rotation.set(o.crashRotX, qh + o.crashRotY, o.crashRotZ);
        } else {
          place(o.m, opponentD, o.x, -o.wobble);
          o.m.rotation.x = 0;
          o.m.rotation.z = 0;
          if (o.immuneTimer > 0) {
            o.m.visible = Math.floor(now / 80) % 2 === 0;
          }
        }
      }

      const curLapVis = Math.floor(d / LEN);
      const modDVis = ((d % LEN) + LEN) % LEN;
      const fogFarSq = scene.fog.far * scene.fog.far;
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
        c.m.visible =
          (thisLapReady || nextLapIncoming) &&
          c.m.position.distanceToSquared(body.position) < fogFarSq;
        c.m.rotation.y = now / 400;
      }

      const pos = body.position;
      R.updateScenery(pos, tuning);
      const animalDistSq = tuning.env.animalDist * tuning.env.animalDist;
      for (const a of zoo) {
        a.visible =
          !(tuning.realistic && R.inPaddock(a.position)) &&
          a.position.distanceToSquared(pos) < animalDistSq;
      }

      if (head.visible) {
        R.trackPoint(d + 2, x, head.position).setY(1.45);
        R.trackPoint(d + 25, x, head.target.position);
      }
      sun.target.position.copy(pos);
      const sunY = state.weather === "Sunset" ? 19 : 46;
      sunOffset.set(-34, sunY, -42);
      if (tuning.realistic && tuning.shadow.enabled) focusShadow(d, x);
      sun.position.copy(sun.target.position).add(sunOffset);
      refreshLiveReflections(now);

      // Smooth wetness transition + animated GPU ripple clock
      const targetWet = state.targetWetness || 0;
      state.wetness += (targetWet - state.wetness) * (1 - Math.exp(-rDt * 1.4));
      if (R.roadUniforms) {
        R.roadUniforms.uWetness.value = state.wetness;
        R.roadUniforms.uTime.value = now * 0.001;
      }

      // Pulse aviation warning beacons on tall skyline towers (skip if unchanged/hidden)
      if (R.beaconGroup && R.beaconGroup.visible && R.beaconGroup.children.length) {
        const pulse = Math.sin(now * 0.0038) > 0.35 ? 2.5 : 0.35;
        if (pulse !== lastBeaconScale) {
          lastBeaconScale = pulse;
          for (const sp of R.beaconGroup.children) sp.scale.setScalar(pulse);
        }
      }

      if (rain.visible && (!state.paused || preview)) {
        rain.position.copy(pos);
        const speedTilt = racing ? Math.min(2.2, state.me.s / 26) : 0.3;
        const fallStep = rDt * (30 + speedTilt * 7);
        const dxTilt = 0.12 + speedTilt * 0.16;
        const baseLen = (tuning.realistic ? 0.5 : 0.9) + speedTilt * 0.28;
        const activeRain = tuning.particle.rainCount;
        for (let i = 0; i < activeRain * 6; i += 6) {
          let y = rainPoints[i + 1] - fallStep;
          if (y < 0) y += 26;
          rainPoints[i + 1] = y;
          rainPoints[i + 3] = rainPoints[i] + dxTilt;
          rainPoints[i + 4] = y - baseLen;
        }
        rainGeo.attributes.position.needsUpdate = true;

        splashTimer -= rDt;
        if (splashTimer <= 0 && tuning.particle.fxScale > 0.25 && R.spawnSplash) {
          splashTimer = 0.032 / Math.max(0.4, tuning.particle.fxScale);
          const sd = d + (Math.random() - 0.15) * 42;
          const sx = (Math.random() * 2 - 1) * 11;
          R.spawnSplash(R.trackPoint(sd, sx, sight), 0.9);
        }

        if (Math.random() < rDt / 7) state.flash = 0.16;
        state.flash = Math.max(0, state.flash - rDt);
        hemi.intensity =
          R.WEATHER_MODES[state.weather][4] * (tuning.realistic ? 0.95 : 1) +
          state.flash * (tuning.realistic ? 5 : 10);
        sun.intensity =
          R.WEATHER_MODES[state.weather][3] * (tuning.realistic ? 0.6 : 1) +
          state.flash * (tuning.realistic ? 9 : 16);
      }

      if (cam.view?.enabled) cam.clearViewOffset();
      let motionAmount = 0;
      if (racing) {
        if (!tuning.realistic) {
          state.cameraX += (x - state.cameraX) * (1 - Math.exp(-rDt * 8));
          R.trackPoint(d - 8.6, state.cameraX * 0.9, cam.position).setY(3.05);
          cam.lookAt(
            R.trackPoint(d + 11, state.cameraX * 0.9, sight).setY(0.88),
          );
        }
        if (tuning.env.cameraRoll > 0) {
          cam.rotateZ(
            -state.steer * tuning.env.cameraRoll * Math.min(1, state.me.s / 28),
          );
        }
        if (s.cameraShake && state.shake > 0.001) {
          const amt = state.shake * (tuning.realistic ? 0.44 : 0.95);
          cam.position.x += (Math.random() - 0.5) * amt;
          cam.position.y += (Math.random() - 0.5) * amt * 0.7;
          cam.position.z += (Math.random() - 0.5) * amt;
        }
        if (!tuning.realistic)
          cam.fov +=
            ((state.me.boost ? 79 : 60) - cam.fov) * (1 - Math.exp(-rDt * 5));
        motionAmount =
          Math.max(0, (state.me.s - 26) / (MAX_SPEED * 1.4)) *
          (state.me.boost ? 1.0 : 0.42);
      } else {
        const narrow = innerWidth <= 740;
        const angle =
          R.heading(d) + Math.PI + 0.91 + 0.18 * Math.sin(now / 4300);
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
        sunDir
          .copy(sunOffset)
          .normalize()
          .multiplyScalar(Math.min(780, cam.far * 0.72));
        sunGlow.position.copy(cam.position).add(sunDir);
        if (sunHaze && sunHaze.visible) {
          sunHaze.position
            .copy(cam.position)
            .add(sunDir)
            .setY(sunDir.y * 0.32 + cam.position.y);
        }
      }
      state.needsRender = false;

      renderFrame(motionAmount, racing ? state.steer : 0);
    } finally {
      R.performance.end();
    }
  }

  // Run the normal rendering path against a moving pack without advancing
  // the real simulation, consuming pickups or touching race results.
  R.runGraphicsBenchmark = async (progress = () => {}) => {
    if (state.benchmarking || state.contextLost) return;
    state.benchmarking = true;
    const saved = {};
    for (const key of [
      "me",
      "opponents",
      "graphicsSettings",
      "cameraX",
      "flash",
      "steer",
      "shake",
      "braking",
    ]) {
      saved[key] = state[key];
    }
    const fov = cam.fov;
    const pack = [];
    const results = [];
    let recommended = "Low";
    let complete = false;
    const nextFrame = () => new Promise(requestAnimationFrame);
    try {
      await R.loadTrackModels();
      await R.loadGrid((i, n) => progress("Loading cars · " + i + " / " + n));
      saved.opponents.forEach((o) => (o.m.visible = false));
      for (let id = 0; id < R.CARS.length; id++) {
        if (id === state.selectedCar) continue;
        pack.push({
          m: createCar(id),
          finish: Infinity,
          wobble: 0,
          x: [-6, 5, -3, 7][pack.length],
        });
      }
      await Promise.all(pack.map((o) => o.m.ready));
      state.opponents = pack;
      state.me = { d: 0, s: 56, x: 0, wobble: 0 };
      state.cameraX = state.steer = state.shake = 0;
      state.braking = false;
      const candidates = Object.keys(R.GRAPHICS_PRESETS);
      for (const name of candidates) {
        if (state.contextLost || document.hidden) throw Error("Interrupted");
        progress("Warming up · " + name);
        R.applyGraphics(name, false);
        cam.fov = 60;
        const samples = [];
        let prev = await nextFrame();
        const warm = prev;
        let start = 0,
          frames = 0;
        for (;;) {
          const now = await nextFrame();
          // A cold GPU may spend several seconds compiling the first frame
          // after the shadow or reflection preset changes.
          if (state.contextLost || document.hidden || (start && now - prev > 2500))
            throw Error("Interrupted");
          const dt = now - prev;
          prev = now;
          if (start) samples.push(dt);
          if (!start && now - warm >= 650 && frames >= 8) {
            start = now;
            progress(
              "Testing " +
                name +
                " · " +
                (results.length + 1) +
                " / " +
                candidates.length,
            );
          }
          if (
            start &&
            now - start >= 2400 &&
            (samples.length >= 40 || now - start >= 4200)
          )
            break;
          state.me.d = 33 + ((now - (start || warm)) / 1000) * 56;
          pack.forEach((o, i) => (o.d = state.me.d + 7 + i * 12));
          draw(now, Math.min(0.1, dt / 1000), true);
          frames++;
        }
        const m = R.performance.stats(samples);
        const budget = 1000 / R.getActiveTuning().target;
        const stable =
          m.fps >= (0.94 * 1000) / budget &&
          m.medianMs <= budget * 1.12 &&
          m.p95 <= budget * 1.5 &&
          (m.gpuMs == null || m.gpuMs < budget * 1.1);
        results.push({ name, ...m, stable });
        if (stable) recommended = name;
        // Avoid loading heavier targets when the current tier is already overloaded.
        if (!stable && m.fps < 40) break;
      }
      complete = true;
      return {
        recommended,
        results,
        dpr: devicePixelRatio,
        capabilities: R.capabilities,
      };
    } finally {
      pack.forEach((o) => scene.remove(o.m));
      Object.assign(state, saved);
      state.benchmarking = false;
      cam.fov = fov;
      resetClock();
      // Keep renderer resources and preset state consistent for both UI and API callers.
      R.applyGraphics(
        {
          ...R.GRAPHICS_PRESETS[
            complete ? recommended : R.DEFAULT_GRAPHICS_PRESET
          ],
          adaptive: saved.graphicsSettings.adaptive,
        },
        false,
      );
      if (state.page !== "race") R.releaseGrid();
      state.needsRender = true;
    }
  };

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
