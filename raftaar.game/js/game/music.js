"use strict";

(() => {
  const R = window.Raftaar;
  if (!R?.renderer) return;

  const tracks = [
    "sub_clair-phonk-hard-624946",
    "the_mountain-phonk-567414",
    "mickeyscat-run-phonk-energy-no-copyright-637997",
    "sub_clair-phonk-610035",
    "apalonbeats-phonk-music-652040",
  ];
  const music = R.$("bgm");
  const controls = R.$("music-controls");
  const toggle = R.$("music-toggle");
  const volume = R.$("music-volume");
  const unavailable = new Set();
  let remaining = [];
  let current;
  let fade;
  let enabled = true;
  let lastVolume = volume.value;

  function mix(immediate = false) {
    cancelAnimationFrame(fade);
    const racing = R.state.page === "race" && !R.state.paused;
    const target = (Number(volume.value) / 100) * (racing ? 1 : 0.18);
    if (immediate || music.paused || music.volume === target) {
      music.volume = target;
      return;
    }
    const initial = music.volume;
    const start = performance.now();
    function step(now) {
      const fraction = T.MathUtils.clamp((now - start) / (racing ? 850 : 350), 0, 1);
      music.volume = initial + (target - initial) * fraction;
      if (fraction < 1) fade = requestAnimationFrame(step);
    }
    fade = requestAnimationFrame(step);
  }

  function showPlayback(playing) {
    toggle.textContent = playing ? "Ⅱ Phonk" : "▶ Play phonk";
    toggle.setAttribute("aria-label", playing ? "Pause phonk" : "Play phonk");
  }

  async function play() {
    if (document.hidden || !enabled || !current) return;
    const requested = current;
    music.muted = false;
    try {
      await music.play();
    } catch (error) {
      if (current !== requested || error.name === "AbortError") return;
      // A blocked autoplay needs a fresh tap. Keep the same song and offset.
      if (!music.error) showPlayback(false);
    }
  }

  function nextTrack() {
    if (!remaining.length) {
      remaining = tracks.filter((name) => !unavailable.has(name));
      if (!remaining.length) {
        current = null;
        toggle.textContent = "Retry phonk";
        toggle.setAttribute("aria-label", "Music failed to load. Retry phonk");
        return;
      }
    }
    const choices = remaining.length > 1
      ? remaining.filter((name) => name !== current)
      : remaining;
    current = choices[Math.floor(Math.random() * choices.length)];
    remaining.splice(remaining.indexOf(current), 1);
    music.src = "assets/music/" + current + ".mp3";
    play();
  }

  music.onloadedmetadata = () => {
    // Leave enough music for the countdown even on a late random start.
    const span = Math.max(0, music.duration - 15);
    if (Number.isFinite(span) && span > 0) {
      try {
        music.currentTime = Math.random() * span;
      } catch {}
    }
  };
  music.onplaying = () => showPlayback(true);
  music.onpause = () => {
    if (current && music.paused) showPlayback(false);
  };
  music.onended = nextTrack;
  music.onerror = () => {
    unavailable.add(current);
    nextTrack();
  };
  function activate(event) {
    if (controls.contains(event.target) || !enabled || event.repeat) return;
    if (!current || music.error) {
      unavailable.clear();
      nextTrack();
    } else if (music.paused) {
      play();
    }
  }
  toggle.onclick = () => {
    if (!music.paused && enabled) {
      enabled = false;
      music.pause();
      showPlayback(false);
      return;
    }
    enabled = true;
    if (Number(volume.value) === 0) volume.value = lastVolume;
    mix(true);
    if (current) play();
    else {
      unavailable.clear();
      nextTrack();
    }
  };
  volume.oninput = () => {
    enabled = Number(volume.value) > 0;
    mix(true);
    if (!enabled) {
      music.pause();
      showPlayback(false);
      return;
    }
    lastVolume = volume.value;
    if (music.paused) play();
  };
  window.addEventListener("pointerdown", activate, true);
  window.addEventListener("touchstart", activate, true);
  window.addEventListener("click", activate, true);
  window.addEventListener("keydown", activate, true);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) music.pause();
    else {
      mix(true);
      play();
    }
  });
  R.syncMusic = (newRace = false) => {
    mix();
    if (newRace && current && enabled) nextTrack();
  };
  controls.hidden = false;
  mix(true);
  nextTrack();
})();
