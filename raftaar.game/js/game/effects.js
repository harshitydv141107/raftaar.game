"use strict";

(() => {
  const R = window.Raftaar;
  if (!R || !R.renderer) return;

  const { scene } = R;

  // Web Audio engine & SFX with reusable noise buffer and voice limiting
  let ac = null;
  let eng = null;
  let gain = null;
  let noiseBuffer = null;
  let activeVoices = 0;
  const MAX_VOICES = 6;

  function buildNoiseBuffer(ctx) {
    const len = Math.floor(ctx.sampleRate * 0.48);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    }
    return buf;
  }

  function initAudio() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!ac) {
      ac = new AudioCtx();
      noiseBuffer = buildNoiseBuffer(ac);
      eng = ac.createOscillator();
      eng.type = "sawtooth";
      const filt = ac.createBiquadFilter();
      filt.frequency.value = 500;
      gain = ac.createGain();
      gain.gain.value = 0;
      eng.connect(filt).connect(gain).connect(ac.destination);
      eng.start();
    }
    if (ac.state === "suspended") ac.resume().catch(() => {});
  }

  function setEngine(freq, level) {
    if (!ac || !eng || !gain) return;
    const now = ac.currentTime;
    if (freq != null) eng.frequency.setTargetAtTime(freq, now, 0.03);
    gain.gain.setTargetAtTime(level, now, 0.03);
  }

  function muteEngine() {
    setEngine(null, 0);
  }

  function beep(f, len = 0.15, type = "square") {
    if (!ac || ac.state !== "running") return;
    const now = ac.currentTime;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + len);
    o.connect(g).connect(ac.destination);
    o.start(now);
    o.stop(now + len);
  }

  function crashSound(power = 1) {
    if (!ac || ac.state !== "running" || power <= 0 || activeVoices >= MAX_VOICES)
      return;
    const now = ac.currentTime;
    const len = Math.min(0.45, 0.18 + power * 0.16);
    if (!noiseBuffer) noiseBuffer = buildNoiseBuffer(ac);
    activeVoices += 2;
    const noise = ac.createBufferSource();
    noise.buffer = noiseBuffer;
    const filt = ac.createBiquadFilter();
    filt.type = "lowpass";
    filt.frequency.setValueAtTime(900 + power * 900, now);
    filt.frequency.exponentialRampToValueAtTime(140, now + len);
    const g = ac.createGain();
    g.gain.setValueAtTime(Math.min(0.35, 0.16 + power * 0.14), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + len);
    noise.connect(filt).connect(g).connect(ac.destination);
    noise.onended = () => {
      activeVoices = Math.max(0, activeVoices - 1);
    };
    noise.start(now, 0, len);

    const thud = ac.createOscillator();
    const tg = ac.createGain();
    thud.type = "triangle";
    thud.frequency.setValueAtTime(125 + power * 30, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    tg.gain.setValueAtTime(Math.min(0.32, 0.14 + power * 0.1), now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    thud.connect(tg).connect(ac.destination);
    thud.onended = () => {
      activeVoices = Math.max(0, activeVoices - 1);
    };
    thud.start(now);
    thud.stop(now + 0.2);
  }

  // Instanced spark, smoke, dust, spray & rain splash pools
  const MAX_SPARKS = 140;
  const MAX_SMOKE = 90;
  const MAX_SPLASH = 64;
  const sparkData = [];
  const smokeData = [];
  const splashData = [];

  const splashMesh = new T.InstancedMesh(
    new T.RingGeometry(0.11, 0.22, 12).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({
      color: 0xcbe4ff,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    }),
    MAX_SPLASH,
  );
  splashMesh.frustumCulled = false;
  splashMesh.visible = false;
  scene.add(splashMesh);

  const sparkMesh = new T.InstancedMesh(
    new T.BoxGeometry(0.16, 0.16, 0.52),
    new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    MAX_SPARKS,
  );
  sparkMesh.frustumCulled = false;
  scene.add(sparkMesh);

  const smokeMesh = new T.InstancedMesh(
    new T.PlaneGeometry(1.8, 1.8),
    new T.MeshBasicMaterial({
      map: R.radialGlowTexture([
        [0, "#ffffffbc"],
        [0.5, "#dde6ff70"],
        [1, "#ccd0e000"],
      ]),
      color: 0xd2d9e3,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    }),
    MAX_SMOKE,
  );
  smokeMesh.frustumCulled = false;
  scene.add(smokeMesh);

  sparkMesh.visible = smokeMesh.visible = false;
  const sparkTmp = new T.Object3D();
  const sparkColor = new T.Color();
  const lookTarget = new T.Vector3();
  const scratchOffset = new T.Vector3();
  let sparkCursor = 0;
  let smokeCursor = 0;
  let splashCursor = 0;

  sparkColor.setHex(0xffffff);
  for (let i = 0; i < MAX_SPARKS; i++) {
    sparkTmp.scale.setScalar(0);
    sparkTmp.updateMatrix();
    sparkMesh.setMatrixAt(i, sparkTmp.matrix);
    sparkMesh.setColorAt(i, sparkColor);
    sparkData.push({
      life: 0,
      maxLife: 1,
      p: new T.Vector3(),
      v: new T.Vector3(),
    });
  }
  for (let i = 0; i < MAX_SMOKE; i++) {
    sparkTmp.scale.setScalar(0);
    sparkTmp.updateMatrix();
    smokeMesh.setMatrixAt(i, sparkTmp.matrix);
    smokeMesh.setColorAt(i, sparkColor);
    smokeData.push({
      life: 0,
      maxLife: 1,
      p: new T.Vector3(),
      v: new T.Vector3(),
      s: 1,
    });
  }
  for (let i = 0; i < MAX_SPLASH; i++) {
    sparkTmp.scale.setScalar(0);
    sparkTmp.updateMatrix();
    splashMesh.setMatrixAt(i, sparkTmp.matrix);
    splashData.push({ life: 0, maxLife: 1, p: new T.Vector3(), s: 1 });
  }

  function resetCrashFX() {
    sparkTmp.scale.setScalar(0);
    sparkTmp.updateMatrix();
    for (let i = 0; i < MAX_SPARKS; i++) {
      sparkData[i].life = 0;
      sparkMesh.setMatrixAt(i, sparkTmp.matrix);
    }
    for (let i = 0; i < MAX_SMOKE; i++) {
      smokeData[i].life = 0;
      smokeMesh.setMatrixAt(i, sparkTmp.matrix);
    }
    for (let i = 0; i < MAX_SPLASH; i++) {
      splashData[i].life = 0;
      splashMesh.setMatrixAt(i, sparkTmp.matrix);
    }
    sparkMesh.instanceMatrix.needsUpdate = true;
    smokeMesh.instanceMatrix.needsUpdate = true;
    splashMesh.instanceMatrix.needsUpdate = true;
    sparkMesh.visible = smokeMesh.visible = splashMesh.visible = false;
    sparkCursor = 0;
    smokeCursor = 0;
    splashCursor = 0;
  }

  function spawnSparks(pos, count = 16, speed = 14) {
    const scale = R.getActiveTuning ? R.getActiveTuning().particle.fxScale : 1;
    const n = Math.max(1, Math.round(count * scale));
    for (let i = 0; i < n; i++) {
      const idx = sparkCursor;
      const sp = sparkData[idx];
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
      sp.life = sp.maxLife = 0.28 + Math.random() * 0.36;
      scratchOffset.set(
        (Math.random() - 0.5) * 1.1,
        0.6 + Math.random() * 0.8,
        (Math.random() - 0.5) * 1.1,
      );
      sp.p.copy(pos).add(scratchOffset);
      sp.v.set(
        (Math.random() - 0.5) * speed * 1.4,
        3.5 + Math.random() * speed * 0.8,
        (Math.random() - 0.5) * speed * 1.4,
      );
      sparkColor.setHex(Math.random() > 0.35 ? 0xffbb44 : 0xfff0b0);
      sparkMesh.setColorAt(idx, sparkColor);
    }
    if (sparkMesh.instanceColor) sparkMesh.instanceColor.needsUpdate = true;
  }

  function spawnSmoke(pos, count = 6, scale = 1.2) {
    const fxScale = R.getActiveTuning
      ? R.getActiveTuning().particle.fxScale
      : 1;
    const n = Math.max(1, Math.round(count * fxScale));
    for (let i = 0; i < n; i++) {
      const idx = smokeCursor;
      const sm = smokeData[idx];
      smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
      sm.kind = "smoke";
      sm.life = sm.maxLife = 0.65 + Math.random() * 0.6;
      scratchOffset.set(
        (Math.random() - 0.5) * 1.4,
        0.6 + Math.random() * 0.9,
        (Math.random() - 0.5) * 1.4,
      );
      sm.p.copy(pos).add(scratchOffset);
      sm.v.set(
        (Math.random() - 0.5) * 3.5,
        2.2 + Math.random() * 3.2,
        (Math.random() - 0.5) * 3.5,
      );
      sm.s = scale * (0.7 + Math.random() * 0.7);
      if (smokeMesh.instanceColor) {
        sparkColor.setHex(0xffffff);
        smokeMesh.setColorAt(idx, sparkColor);
        smokeMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  function spawnDust(pos, scale = 0.65, kind = "smoke") {
    const pt = R.getActiveTuning ? R.getActiveTuning().particle : null;
    if (pt && !pt.dust) return;
    const idx = smokeCursor;
    const sm = smokeData[idx];
    smokeCursor = (smokeCursor + 1) % MAX_SMOKE;
    sm.kind = kind;
    sm.life = sm.maxLife = 0.38 + Math.random() * 0.28;
    scratchOffset.set(
      (Math.random() - 0.5) * 0.45,
      0.18 + Math.random() * 0.16,
      (Math.random() - 0.5) * 0.45,
    );
    sm.p.copy(pos).add(scratchOffset);
    sm.v.set(
      (Math.random() - 0.5) * 1.8,
      0.9 + Math.random() * 1.2,
      (Math.random() - 0.5) * 1.8,
    );
    if (kind === "spray") {
      sm.life = sm.maxLife = 0.24 + Math.random() * 0.12;
      sm.v.y *= 1.5;
      sm.v.x *= 1.7;
      sm.v.z *= 1.7;
    }
    sm.s = scale * (0.65 + Math.random() * 0.5);
    sparkColor.setHex(
      kind === "dust" ? 0xffc087 : kind === "spray" ? 0xbcd9ff : 0xffffff,
    );
    smokeMesh.setColorAt(idx, sparkColor);
    if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
  }

  function spawnSplash(pos, scale = 1) {
    const sl = splashData[splashCursor];
    splashCursor = (splashCursor + 1) % MAX_SPLASH;
    sl.life = sl.maxLife = 0.28 + Math.random() * 0.18;
    sl.p.set(pos.x, 0.04, pos.z);
    sl.s = scale * (0.7 + Math.random() * 0.8);
  }

  let activeSparks = 0;
  let activeSmoke = 0;
  let activeSplashes = 0;

  function stepCrashFX(dt) {
    let dirtySp = false;
    let dirtySm = false;
    let dirtySl = false;
    let spCount = 0;
    let smCount = 0;
    let slCount = 0;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = sparkData[i];
      if (sp.life <= 0) continue;
      dirtySp = true;
      sp.life -= dt;
      if (sp.life <= 0) {
        sparkTmp.scale.setScalar(0);
      } else {
        spCount++;
        sp.v.y -= 24 * dt;
        sp.p.addScaledVector(sp.v, dt);
        if (sp.p.y < 0.08) {
          sp.p.y = 0.08;
          sp.v.y *= -0.35;
        }
        const k = sp.life / sp.maxLife;
        sparkTmp.position.copy(sp.p);
        lookTarget.copy(sp.p).add(sp.v);
        sparkTmp.lookAt(lookTarget);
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
        smCount++;
        sm.p.addScaledVector(sm.v, dt);
        sm.v.multiplyScalar(Math.exp(-dt * 2.2));
        const t = 1 - sm.life / sm.maxLife;
        sparkTmp.position.copy(sm.p);
        sparkTmp.quaternion.copy(R.cam.quaternion);
        sparkTmp.rotateZ(i + t * 1.8);
        sparkTmp.scale.setScalar(sm.s * (0.55 + t * 1.5) * (1 - t * 0.65));
      }
      sparkTmp.updateMatrix();
      smokeMesh.setMatrixAt(i, sparkTmp.matrix);
    }
    sparkMesh.visible = dirtySp;
    smokeMesh.visible = dirtySm;
    if (dirtySp) sparkMesh.instanceMatrix.needsUpdate = true;
    if (dirtySm) smokeMesh.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < MAX_SPLASH; i++) {
      const sl = splashData[i];
      if (sl.life <= 0) continue;
      dirtySl = true;
      sl.life -= dt;
      if (sl.life <= 0) {
        sparkTmp.scale.setScalar(0);
      } else {
        slCount++;
        const t = 1 - sl.life / sl.maxLife;
        sparkTmp.position.copy(sl.p);
        sparkTmp.rotation.set(0, 0, 0);
        sparkTmp.scale.setScalar(sl.s * (0.4 + t * 2.2) * (1 - t * 0.35));
      }
      sparkTmp.updateMatrix();
      splashMesh.setMatrixAt(i, sparkTmp.matrix);
    }
    splashMesh.visible = dirtySl;
    if (dirtySl) splashMesh.instanceMatrix.needsUpdate = true;
    activeSparks = spCount;
    activeSmoke = smCount;
    activeSplashes = slCount;
  }

  R.fxStats = () => ({
    sparks: activeSparks,
    sparksMax: MAX_SPARKS,
    smoke: activeSmoke,
    smokeMax: MAX_SMOKE,
    splashes: activeSplashes,
    splashesMax: MAX_SPLASH,
  });
  R.audioStats = () => ({ activeVoices, maxVoices: MAX_VOICES });

  R.initAudio = initAudio;
  R.setEngine = setEngine;
  R.muteEngine = muteEngine;
  R.beep = beep;
  R.crashSound = crashSound;
  R.spawnSparks = spawnSparks;
  R.spawnSmoke = spawnSmoke;
  R.spawnDust = spawnDust;
  R.spawnSplash = spawnSplash;
  R.stepCrashFX = stepCrashFX;
  R.resetCrashFX = resetCrashFX;
})();
