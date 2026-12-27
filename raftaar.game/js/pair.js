"use strict";

const byId = (id) => document.getElementById(id);
const limitInput = (v, low, high) => Math.max(low, Math.min(high, v));
const angleDelta = (a, b) =>
  Math.atan2(
    Math.sin(((a - b) * Math.PI) / 180),
    Math.cos(((a - b) * Math.PI) / 180),
  ) *
  (180 / Math.PI);
const prefix = "raftaar-racer-pilot-v1-";
let peerLibrary;

function loadPeer() {
  if (!peerLibrary) {
    peerLibrary = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src =
        "https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js";
      const timeout = setTimeout(() => {
        script.remove();
        reject(new Error("Connection service timed out."));
      }, 9000);
      script.onload = () => {
        clearTimeout(timeout);
        if (window.Peer) resolve(window.Peer);
        else reject(new Error("Connection service did not load."));
      };
      script.onerror = () => {
        clearTimeout(timeout);
        script.remove();
        reject(new Error("Check your internet connection and try again."));
      };
      document.head.append(script);
    }).catch((error) => {
      peerLibrary = null;
      throw error;
    });
  }
  return peerLibrary;
}

const params = new URLSearchParams(location.search);
let remoteInput = {};
let lastInput = -Infinity;
let hostPeer = null;
let localPair = null;
let eventStream = null;
let streamHealthy = true;
let joining = false;

const neutral = Object.freeze({ steer: 0, brake: false, boost: false });
let hostChannel,
  lastPause,
  latency = null,
  echo,
  telemetryBusy = false;
function phoneStatus() {
  const connected = performance.now() - lastInput < 1000;
  return { connected, latency: connected ? latency : null };
}
function disconnectPhone() {
  lastInput = -Infinity;
  lastPause = undefined;
  remoteInput = neutral;
  latency = null;
  const game = window.Raftaar;
  const state = game?.state;
  if (state?.page === "race" && state.phoneRace) {
    state.phoneRace = false;
    state.steer = 0;
    if (!state.paused) game.togglePause();
    byId("disconnect").hidden = false;
  }
}
function readPhone() {
  const age = performance.now() - lastInput;
  if (age >= 1000 && window.Raftaar?.state.phoneRace) disconnectPhone();
  return age < 350 ? remoteInput : neutral;
}
function receive(data) {
  if (!Number.isFinite(data?.steer)) return;
  const game = window.Raftaar;
  const state = game?.state;
  remoteInput = {
    steer: limitInput(data.steer, -1, 1),
    boost: data.boost === true,
    brake: data.brake === true,
  };
  const justConnected = !phoneStatus().connected;
  lastInput = performance.now();
  echo = data.sent;
  latency = Number.isFinite(data.rtt) ? data.rtt : null;
  if (state?.page === "race") {
    if (remoteInput.steer || remoteInput.brake || remoteInput.boost)
      state.phoneRace = true;
    if (!justConnected && data.pause && data.pause !== lastPause && !document.hidden)
      game.togglePause();
    if (!byId("disconnect").hidden) byId("disconnect").hidden = true;
  }
  lastPause = data.pause;
  if (justConnected) telemetry();
}

// Telemetry is expendable. Never queue a second update behind a busy relay.
async function telemetry() {
  const state = window.Raftaar?.state;
  if (!state || !phoneStatus().connected || telemetryBusy) return;
  const data = {
    speed: Math.round((state.me?.s || 0) * 3.6),
    nitro: Math.floor(state.me?.nitro || 0),
    paused: state.paused,
    racing: state.page === "race",
    echo,
  };
  if (hostChannel?.open) {
    if (!hostChannel.bufferSize) hostChannel.send(data);
  } else if (localPair) {
    telemetryBusy = true;
    try {
      await fetch("/telemetry?token=" + encodeURIComponent(localPair.token), {
        method: "POST",
        body: JSON.stringify(data),
      });
    } catch {
    } finally {
      telemetryBusy = false;
    }
  }
}

function closeLocalStream() {
  if (eventStream) {
    eventStream.close();
    eventStream = null;
  }
  localPair = null;
  streamHealthy = true;
}

const isLoopback = (host) => ["127.0.0.1", "localhost", "[::1]"].includes(host);
const localDesktop = isLoopback(location.hostname) || location.protocol === "file:";
const privateHost = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[)/i;
let network = "internet";
const publicController = "https://raftaargame2304.vercel.app/phone.html";

function phonePageForInternet() {
  const hosted = location.protocol === "https:" && !localDesktop &&
    location.hostname.includes(".") && !location.hostname.endsWith(".local") &&
    !privateHost.test(location.hostname);
  return hosted ? new URL("phone.html", location.href) : new URL(publicController);
}
async function desktopSession() {
  try {
    const response = await fetch("/session", { cache: "no-store" });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
function showLauncher(status, hint) {
  const launcher = navigator.platform.startsWith("Win")
    ? "double-click Start-Windows.cmd"
    : navigator.platform.startsWith("Mac")
      ? "double-click Start-Mac.command"
      : "run python3 server.py --https";
  status.textContent = "Start phone pairing";
  hint.textContent =
    "In the raftaar.game folder, " + launcher +
    ". Open Connect phone in the new game window to scan your QR code.";
}

async function pairPhone() {
  const status = byId("status");
  const hint = byId("help");
  const qr = byId("qr");
  const address = byId("controller-url");
  if (!status || !hint || !qr) return;
  if (joining || (localPair && streamHealthy) || hostPeer?.open) return;
  const modes = byId("pair-modes");
  if (modes) modes.hidden = true;
  const buttons = modes ? modes.querySelectorAll("button") : [];
  for (const button of buttons) {
    button.setAttribute("aria-pressed", String(button.dataset.network === network));
    button.disabled = true;
  }
  joining = true;
  address.hidden = true;
  hint.textContent = "";
  byId("retry").hidden = true;
  qr.hidden = true;
  status.textContent = "Preparing QR code…";
  let link = "";
  let code = "";

  try {
    if (network === "local" && location.protocol === "file:") {
      showLauncher(status, hint);
      return;
    }
    if (network === "local") {
      const session = await desktopSession();
      if (session?.token && session.link && session.pin) {
        closeLocalStream();
        code = session.pin;
        link = session.link;
        if (isLoopback(new URL(link).hostname))
          throw Error("Join Wi-Fi and restart the phone launcher.");
        localPair = session;
        streamHealthy = true;
        eventStream = new EventSource(
          "/events?token=" + encodeURIComponent(localPair.token),
        );
        eventStream.onopen = () => {
          streamHealthy = true;
          byId("retry").hidden = true;
        };
        eventStream.onmessage = (e) => {
          streamHealthy = true;
          try {
            receive(JSON.parse(e.data));
          } catch {}
        };
        eventStream.onerror = () => {
          streamHealthy = false;
          disconnectPhone();
          status.textContent = "Reconnecting to your computer…";
          byId("retry").hidden = false;
        };
      } else {
        showLauncher(status, hint);
        return;
      }
    }

    if (!localPair) {
      const Peer = await loadPeer();
      const session = isLoopback(location.hostname) ? await desktopSession() : null;
      const peerOptions = session?.turn ? {
        config: { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, session.turn] },
      } : {};
      hostPeer?.destroy();
      hostPeer = null;
      for (let i = 0; i < 5; i++) {
        code = String(1000 + Math.floor(Math.random() * 9000));
        const peer = new Peer(prefix + code, peerOptions);
        try {
          await new Promise((resolve, reject) => {
            const timeout = setTimeout(
              () => reject(Error("Pairing timed out")),
              9000,
            );
            peer.once("open", () => {
              clearTimeout(timeout);
              resolve();
            });
            peer.once("error", (e) => {
              clearTimeout(timeout);
              reject(e);
            });
          });
          hostPeer = peer;
          break;
        } catch (e) {
          peer.destroy();
          if (e.type !== "unavailable-id") throw e;
        }
      }
      if (!hostPeer) throw Error("Unable to reserve a code.");
      const activePeer = hostPeer;
      activePeer.on("connection", (c) => {
        c.on("open", () => {
          if (hostPeer !== activePeer || hostChannel?.open) {
            c.close();
            return;
          }
          hostChannel = c;
        });
        c.on("data", (data) => {
          if (hostChannel === c) receive(data);
        });
        const closed = () => {
          if (hostChannel === c) {
            hostChannel = null;
            disconnectPhone();
          }
        };
        c.on("close", closed);
        c.on("error", closed);
      });
      activePeer.on("disconnected", () => {
        if (hostPeer === activePeer && !activePeer.destroyed) activePeer.reconnect();
      });
      activePeer.on("error", () => {
        if (hostPeer === activePeer) byId("retry").hidden = false;
      });
      const controllerURL = phonePageForInternet();
      controllerURL.searchParams.set("pin", code);
      controllerURL.searchParams.set("mode", "peer");
      link = controllerURL.href;
    }

    const manual = new URL(link);
    manual.searchParams.delete("pin");
    address.href = manual.href;
    address.textContent = manual.href;
    address.hidden = false;
    address.target = "_blank";
    address.rel = "noopener";
    const scanHint = localPair ? "Use the same Wi-Fi. " : "Mobile data or any Wi-Fi. ";
    const tiltHint = manual.protocol === "https:"
      ? " Tap Enable tilt on your phone."
      : " Touch only. Use HTTPS for tilt.";
    try {
      await QRCode.toCanvas(qr, link, { margin: 4, scale: 8, errorCorrectionLevel: "Q" });
      qr.hidden = false;
      hint.textContent = scanHint + "Scan to connect, or enter the code at the link below." + tiltHint;
    } catch {
      hint.textContent = scanHint + "Open this address on your phone and enter the code." + tiltHint;
    }

    const update = () => {
      if (localPair && !streamHealthy) {
        status.textContent = "Reconnecting to your computer…";
        return;
      }
      const label = phoneStatus().connected
        ? "Phone connected"
        : "Pairing code · " + code;
      if (status.textContent !== label) status.textContent = label;
    };
    update();
    clearInterval(window.pairTimer);
    window.pairTimer = setInterval(update, 250);
    clearInterval(window.telemetryTimer);
    window.telemetryTimer = setInterval(telemetry, 200);
  } catch (e) {
    status.textContent = e.message;
    hint.textContent = network === "internet"
      ? "Check your internet connection and try again."
      : "Use Different networks if your phone is on mobile data.";
    byId("retry").hidden = false;
  } finally {
    joining = false;
    for (const button of buttons) button.disabled = false;
  }
}

function controller() {
  const keys = new Set();
  const message = byId("state");
  const pin = byId("pin");
  const form = byId("join");
  let peer;
  let channel;
  let localCode = null;
  let tilt = 0;
  let boost = false;
  let posting = false,
    queued = false;
  let pause = 0,
    rtt = null,
    previous = "",
    sentAt = -Infinity;
  let reconnect, timeout;
  const toggle = byId("phone-pause");
  toggle.onclick = () => {
    pause = Date.now();
    send();
  };
  function display(data) {
    if (typeof data?.racing !== "boolean") {
      message.hidden = false;
      message.textContent = "Waiting for the game…";
      byId("telemetry").hidden = true;
      toggle.disabled = true;
      return;
    }
    message.hidden = !!data.racing;
    byId("telemetry").hidden = !data.racing;
    if (data.racing) {
      const charge = limitInput(data.nitro || 0, 0, 5);
      byId("phone-speed").textContent = data.speed;
      byId("phone-charge").textContent = charge + " / 5";
      byId("phone-fill").style.transform = "scaleX(" + charge / 5 + ")";
    } else if (message.textContent !== "Connected") {
      message.textContent = "Connected";
    }
    toggle.disabled = !data.racing;
    const label = data.paused ? "Resume" : "Pause";
    if (toggle.textContent !== label) toggle.textContent = label;
  }
  const isLanHost =
    /^(127\.0\.0\.1|localhost|::1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
      location.hostname,
    ) || location.hostname.endsWith(".local");
  const local = params.get("mode") !== "peer" &&
    (location.protocol === "http:" || params.get("mode") === "local" || isLanHost);
  const prompt = (msg) => {
    message.hidden = false;
    byId("telemetry").hidden = true;
    toggle.disabled = true;
    message.textContent = msg;
    form.hidden = false;
  };

  async function connect() {
    const code = pin.value.trim();
    if (!/^\d{4}$/.test(code)) {
      prompt("Enter the 4-digit pairing code.");
      return;
    }
    clearTimeout(reconnect);
    clearTimeout(timeout);
    release();
    pause = 0;
    message.textContent = "Connecting…";
    form.hidden = true;
    if (local) {
      localCode = code;
      send();
      return;
    }
    try {
      const Peer = await loadPeer();
      channel = null;
      peer?.destroy();
      const attempt = new Peer();
      peer = attempt;
      timeout = setTimeout(() => {
        if (peer === attempt && !channel?.open) {
          attempt.destroy();
          prompt("Check the code and try again.");
        }
      }, 12000);
      attempt.on("open", () => {
        if (peer !== attempt || channel?.open) return;
        const c = attempt.connect(prefix + code);
        channel = c;
        c.on("open", () => {
          if (channel !== c) return;
          clearTimeout(timeout);
          message.textContent = "Connected";
          send();
        });
        c.on("data", (data) => {
          if (channel !== c) return;
          if (Number.isFinite(data?.echo))
            rtt = Math.max(0, performance.now() - data.echo);
          display(data);
        });
        const disconnected = () => {
          if (channel !== c) return;
          channel = null;
          clearTimeout(timeout);
          release();
          prompt("Disconnected. Reconnecting…");
          reconnect = setTimeout(connect, 1200);
        };
        c.on("close", disconnected);
        c.on("error", disconnected);
      });
      attempt.on("error", () => {
        if (peer === attempt && !channel?.open) {
          clearTimeout(timeout);
          prompt("Check the pairing code and network.");
        }
      });
    } catch (e) {
      prompt(e.message);
    }
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    connect();
  };

  async function send(force = true) {
    if (!channel?.open && !localCode) return;
    const right = keys.has("right");
    const left = keys.has("left");
    const data = {
      steer: right || left ? Number(right) - Number(left) : tilt,
      boost: keys.has("boost") || boost,
      brake: keys.has("brake"),
    };
    const now = performance.now();
    const key = [
      Math.round(data.steer * 100),
      data.boost,
      data.brake,
      pause,
    ].join("/");
    if (!force && key === previous && now - sentAt < 180) return;
    if (posting) {
      queued = true;
      return;
    }
    previous = key;
    sentAt = now;
    Object.assign(data, { sent: now, rtt, pause });
    if (channel?.open && (!channel.bufferSize || force)) channel.send(data);
    if (!localCode) return;
    posting = true;
    const ctrl =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 550) : null;
    try {
      const response = await fetch(
        "/control?pin=" + encodeURIComponent(localCode),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
          signal: ctrl?.signal,
        },
      );
      if (!response.ok) {
        localCode = null;
        prompt("Check the code on the race screen.");
      } else {
        rtt = performance.now() - now;
        display(await response.json());
      }
    } catch {
      release();
      message.hidden = false;
      byId("telemetry").hidden = true;
      toggle.disabled = true;
      message.textContent = "Reconnecting…";
    } finally {
      if (timer) clearTimeout(timer);
      posting = false;
      if (queued) {
        queued = false;
        send();
      }
    }
  }

  for (const b of document.querySelectorAll("[data-key]")) {
    b.onpointerdown = (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      keys.add(b.dataset.key);
      b.classList.add("held");
      send();
    };
    b.onlostpointercapture =
      b.onpointerup =
      b.onpointercancel =
        () => {
          if (!keys.delete(b.dataset.key)) return;
          b.classList.remove("held");
          send();
        };
  }

  const tiltButton = byId("tilt");
  const centerButton = byId("center");
  const tip = byId("tip");
  let listening = false;
  let source = "";
  let sample = null;
  let zero = null;
  let motionSign = 1;
  let sensorTimeout;
  let lastFilterTime = 0;
  let pitch = 0;

  function resetTilt(center = null) {
    zero = center;
    sample = center;
    tilt = pitch = 0;
    boost = false;
    lastFilterTime = performance.now();
    centerButton.disabled = !center;
    tiltButton.style.setProperty("--steering", "50%");
  }

  function readGravity(x, y, z, sensor) {
    if (document.hidden || !listening) return;
    const degrees = screen.orientation?.angle ?? window.orientation ?? 0;
    const angle = degrees * Math.PI / 180;
    // Rotate gravity into the screen's axes before measuring the grip angle.
    const horizontal = -x * Math.cos(angle) + y * Math.sin(angle);
    const vertical = x * Math.sin(angle) + y * Math.cos(angle);
    if (!sample || degrees !== sample.degrees || source !== sensor) {
      resetTilt();
      source = sensor;
      // Motion sensors on some phones report gravity with reversed polarity.
      motionSign = sensor === "motion" && (Math.abs(vertical) > Math.abs(z) ? vertical : z) < 0
        ? -1 : 1;
    }
    sample = {
      degrees,
      roll: Math.atan2(horizontal * motionSign, Math.hypot(vertical, z)) * 180 / Math.PI,
      pitch: Math.atan2(vertical * motionSign, z * motionSign) * 180 / Math.PI,
    };
    if (!zero) {
      clearTimeout(sensorTimeout);
      resetTilt(sample);
      tip.textContent = "Tilt to steer. Tip forward to boost. Recenter after changing grip.";
    }
  }

  function orient(event) {
    if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;
    const beta = event.beta * Math.PI / 180;
    const gamma = event.gamma * Math.PI / 180;
    readGravity(-Math.cos(beta) * Math.sin(gamma), Math.sin(beta),
      Math.cos(beta) * Math.cos(gamma), "orientation");
  }

  function motion(event) {
    if (source === "orientation") return;
    const gravity = event.accelerationIncludingGravity;
    if (!gravity) return;
    const { x, y, z } = gravity;
    if (![x, y, z].every(Number.isFinite) || Math.hypot(x, y, z) < 1) return;
    readGravity(x, y, z, "motion");
  }

  // Filter at the input packet cadence, independent of the phone's sensor rate.
  function smoothTilt(now) {
    if (!zero || !sample) return;
    const dt = limitInput(now - lastFilterTime, 0, 75);
    lastFilterTime = now;
    const roll = angleDelta(sample.roll, zero.roll);
    const amount = limitInput((Math.abs(roll) - 2.4) / 22, 0, 1);
    const target = Math.sign(roll) * amount * (0.65 + 0.35 * amount);
    const timeConstant = target === 0 ? 36 : 55;
    tilt += (target - tilt) * (1 - Math.exp(-dt / timeConstant));
    if (Math.abs(tilt) < 0.005) tilt = 0;
    pitch += (angleDelta(sample.pitch, zero.pitch) - pitch) * (1 - Math.exp(-dt / 75));
    boost = pitch < (boost ? -11 : -18);
    tiltButton.style.setProperty("--steering", Math.round(50 + 42 * tilt) + "%");
  }

  function stopTilt(reason) {
    clearTimeout(sensorTimeout);
    removeEventListener("deviceorientation", orient);
    removeEventListener("devicemotion", motion);
    listening = false;
    source = "";
    resetTilt();
    tiltButton.setAttribute("aria-pressed", "false");
    tiltButton.textContent = "Enable tilt";
    tip.textContent = reason;
    send();
  }

  centerButton.onclick = () => {
    resetTilt(sample);
    send();
  };

  if (!window.isSecureContext) {
    tip.textContent = "For tilt, open the HTTPS QR code. Touch controls are available here.";
    tiltButton.disabled = true;
  }
  tiltButton.onclick = async () => {
    if (listening) {
      stopTilt("Tilt off. Use the steering buttons or enable tilt again.");
      return;
    }
    tiltButton.disabled = true;
    try {
      const orientation = window.DeviceOrientationEvent;
      const motionEvents = window.DeviceMotionEvent;
      if (!orientation && !motionEvents) {
        tip.textContent = "Motion sensors unavailable. Use the steering buttons.";
        return;
      }
      const permission = orientation?.requestPermission ? orientation : motionEvents;
      if (permission?.requestPermission && await permission.requestPermission() !== "granted") {
        tip.textContent = "Allow motion access in your browser, then tap Enable tilt.";
        return;
      }
      listening = true;
      tiltButton.setAttribute("aria-pressed", "true");
      tiltButton.textContent = "Tilt on";
      tip.textContent = "Hold the phone steady to center steering…";
      addEventListener("deviceorientation", orient);
      addEventListener("devicemotion", motion);
      sensorTimeout = setTimeout(() => {
        if (!sample) stopTilt("No sensor data. Check motion access and retry.");
      }, 3000);
    } catch {
      stopTilt("Motion access failed. Open in your phone browser and allow motion.");
    } finally {
      tiltButton.disabled = false;
    }
  };

  screen.orientation?.addEventListener?.("change", () => {
    if (!listening) return;
    resetTilt();
    send();
  });

  function release() {
    document
      .querySelectorAll(".held")
      .forEach((b) => b.classList.remove("held"));
    keys.clear();
    resetTilt();
    pause = 0;
  }
  document.onvisibilitychange = () => {
    release();
    send();
  };
  addEventListener("pagehide", () => {
    release();
    send();
  });

  setInterval(() => {
    if (document.hidden) return;
    smoothTilt(performance.now());
    send(false);
  }, 25);

  pin.value = params.get("pin") || "";
  if (pin.value) connect();

  const fsBtn = byId("fs-btn");
  const root = document.documentElement;
  const fullscreen = () => document.fullscreenElement || document.webkitFullscreenElement;
  function syncFullscreen() {
    const active = Boolean(fullscreen());
    fsBtn.setAttribute("aria-pressed", String(active));
    byId("fs-label").textContent = active ? "Exit" : "Fullscreen";
    if (active) byId("fs-help").hidden = true;
  }
  fsBtn.onclick = async () => {
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    const help = byId("fs-help");
    try {
      if (fullscreen()) await exit.call(document);
      else if (request) await request.call(root);
      else {
        help.hidden = !help.hidden;
        help.textContent = "For fullscreen, add this page to your Home Screen and open it there.";
      }
    } catch {
      help.hidden = false;
      help.textContent = "Fullscreen blocked. Open the controller directly in your browser.";
    }
    syncFullscreen();
  };
  document.addEventListener("fullscreenchange", syncFullscreen);
  document.addEventListener("webkitfullscreenchange", syncFullscreen);
  syncFullscreen();
}

if (byId("join")) {
  controller();
} else if (byId("retry")) {
  function restartPairing() {
    if (joining) return;
    clearInterval(window.pairTimer);
    clearInterval(window.telemetryTimer);
    disconnectPhone();
    const previous = hostPeer;
    hostPeer = null;
    hostChannel = null;
    previous?.destroy();
    closeLocalStream();
    pairPhone();
  }
  byId("retry").onclick = restartPairing;
  for (const button of byId("pair-modes").querySelectorAll("button")) {
    button.onclick = () => {
      if (joining || network === button.dataset.network) return;
      network = button.dataset.network;
      restartPairing();
    };
  }
}
