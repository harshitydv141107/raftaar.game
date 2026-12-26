"use strict";

const byId = (id) => document.getElementById(id);
const limitInput = (v, low, high) => Math.max(low, Math.min(high, v));
const angleDelta = (a, b) => Math.atan2(Math.sin(((a - b) * Math.PI) / 180), Math.cos(((a - b) * Math.PI) / 180)) * (180 / Math.PI);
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

function readPhone() {
  return performance.now() - lastInput < 420 ? remoteInput : {};
}

function receive(data) {
  if (!Number.isFinite(data?.steer)) return;
  remoteInput = {
    steer: limitInput(data.steer, -1, 1),
    boost: data.boost === true,
    brake: data.brake === true,
  };
  lastInput = performance.now();
}

function closeLocalStream() {
  if (eventStream) {
    eventStream.close();
    eventStream = null;
  }
  localPair = null;
  streamHealthy = true;
}

async function pairPhone() {
  const status = byId("status");
  const hint = byId("help");
  const qr = byId("qr");
  if (!status || !hint || !qr) return;
  if (joining || (localPair && streamHealthy) || hostPeer?.open) return;

  if (location.protocol === "file:") {
    status.textContent = "Keyboard ready";
    hint.textContent =
      "For the phone QR code + gyro/tilt controls, run python3 server.py (or py server.py on Windows) in the raftaar.game folder and open the https://127.0.0.1:... address it prints. You can start with the keyboard now.";
    return;
  }

  joining = true;
  byId("retry").hidden = true;
  qr.hidden = true;
  status.textContent = "Preparing QR code…";
  let link = "";
  let code = "";

  try {
    const isLoopback = ["127.0.0.1", "localhost", "::1"].includes(
      location.hostname,
    );
    if (
      isLoopback &&
      (location.protocol === "http:" || location.protocol === "https:")
    ) {
      const res = await fetch("/session").catch(() => null);
      if (res && res.ok) {
        closeLocalStream();
        localPair = await res.json();
        code = localPair.pin;
        link = localPair.link;
        streamHealthy = true;
        eventStream = new EventSource("/events?token=" + encodeURIComponent(localPair.token));
        eventStream.onopen = () => {
          streamHealthy = true;
        };
        eventStream.onmessage = (e) => {
          streamHealthy = true;
          try {
            receive(JSON.parse(e.data));
          } catch {}
        };
        eventStream.onerror = () => {
          streamHealthy = false;
          status.textContent = "Reconnecting to your computer…";
          byId("retry").hidden = false;
        };
      } else if (location.protocol === "http:") {
        throw Error("Start the included server.py on your computer.");
      }
    }

    if (!localPair) {
      if (location.protocol !== "https:") {
        throw Error("Use the included server or open the game over HTTPS.");
      }
      const Peer = await loadPeer();
      for (let i = 0; i < 5; i++) {
        code = String(1000 + Math.floor(Math.random() * 9000));
        const peer = new Peer(prefix + code);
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
      let channel;
      hostPeer.on("connection", (c) => {
        c.on("open", () => {
          channel?.close();
          channel = c;
        });
        c.on("data", (data) => {
          if (channel === c) receive(data);
        });
      });
      hostPeer.on("disconnected", () => {
        if (hostPeer && !hostPeer.destroyed) hostPeer.reconnect();
      });
      hostPeer.on("error", () => {
        byId("retry").hidden = false;
      });
      link = new URL("phone.html?pin=" + code, location.href).href;
    }

    await QRCode.toCanvas(qr, link, { margin: 3, width: 256 });
    qr.hidden = false;
    hint.textContent = localPair
      ? (location.protocol === "https:"
          ? "Same Wi-Fi (HTTPS) · Scan for touch + tilt controls. Or open "
          : "Same Wi-Fi · Scan for touch controls. Or open ") +
        link.split("?")[0] +
        " and enter the code."
      : "Scan to pair, or open phone.html on this site and enter the code.";

    const update = () => {
      if (localPair && !streamHealthy) {
        status.textContent = "Reconnecting to your computer…";
        return;
      }
      status.textContent =
        performance.now() - lastInput < 1250
          ? "Phone connected"
          : "Pairing code · " + code;
    };
    update();
    clearInterval(window.pairTimer);
    window.pairTimer = setInterval(update, 400);
  } catch (e) {
    status.textContent = e.message;
    hint.textContent = "You can still race with the keyboard.";
    byId("retry").hidden = false;
  } finally {
    joining = false;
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
  let zero = null;
  let sample;
  let posting = false;
  let tiltListening = false;
  let sensorTimeout = null;

  const isLanHost =
    /^(127\.0\.0\.1|localhost|::1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
      location.hostname,
    ) || location.hostname.endsWith(".local");
  const local =
    location.protocol === "http:" ||
    params.get("mode") === "local" ||
    isLanHost;
  const prompt = (msg) => {
    message.textContent = msg;
    form.hidden = false;
  };

  async function connect() {
    const code = pin.value.trim();
    if (!/^\d{4}$/.test(code)) {
      prompt("Enter the 4-digit pairing code.");
      return;
    }
    message.textContent = "Connecting…";
    form.hidden = true;
    if (local) {
      localCode = code;
      send();
      return;
    }
    try {
      const Peer = await loadPeer();
      peer?.destroy();
      const attempt = new Peer();
      peer = attempt;
      const timeout = setTimeout(() => {
        if (peer === attempt && !channel?.open) {
          attempt.destroy();
          prompt("Check the code and try again.");
        }
      }, 12000);
      attempt.on("open", () => {
        const c = attempt.connect(prefix + code);
        channel = c;
        c.on("open", () => {
          clearTimeout(timeout);
          message.textContent = "Connected";
        });
        c.on("close", () => {
          if (channel === c) prompt("Disconnected. Pair again.");
        });
      });
      attempt.on("error", () => {
        if (peer === attempt) prompt("Check the pairing code and network.");
      });
    } catch (e) {
      prompt(e.message);
    }
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    connect();
  };

  async function send() {
    const right = keys.has("right");
    const left = keys.has("left");
    const data = {
      steer: right || left ? Number(right) - Number(left) : tilt,
      boost: keys.has("boost") || boost,
      brake: keys.has("brake"),
    };
    if (channel?.open) channel.send(data);
    if (!localCode || posting) return;
    posting = true;
    const ctrl =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 1500) : null;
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
        message.textContent = "Connected";
      }
    } catch {
      message.textContent = "Reconnecting…";
    } finally {
      if (timer) clearTimeout(timer);
      posting = false;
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
          keys.delete(b.dataset.key);
          b.classList.remove("held");
          send();
        };
  }

  if (!window.isSecureContext) {
    byId("tip").textContent =
      "Use the touch buttons on Wi-Fi. Tilt requires the HTTPS version.";
    byId("tilt").disabled = byId("center").disabled = true;
  }

  function orient(e) {
    if (e.gamma == null || e.beta == null) return;
    const angle =
      ((screen.orientation?.angle || window.orientation || 0) * Math.PI) / 180;
    const b = (e.beta * Math.PI) / 180;
    const g = (e.gamma * Math.PI) / 180;
    const x = -Math.cos(b) * Math.sin(g);
    const y = Math.sin(b);
    const z = Math.cos(b) * Math.cos(g);
    sample = {
      roll:
        (Math.asin(
          limitInput(-x * Math.cos(angle) + y * Math.sin(angle), -1, 1),
        ) *
          180) /
        Math.PI,
      pitch:
        (Math.atan2(x * Math.sin(angle) + y * Math.cos(angle), z) * 180) /
        Math.PI,
    };
    if (!zero) {
      zero = sample;
      clearTimeout(sensorTimeout);
      byId("tip").textContent =
        "Tilt active. Tip forward to boost. Tap Recenter after changing grip.";
    }
    const delta = angleDelta(sample.roll, zero.roll);
    tilt = Math.sign(delta) * limitInput((Math.abs(delta) - 2) / 23, 0, 1);
    boost = angleDelta(sample.pitch, zero.pitch) < -17;
  }

  byId("center").onclick = () => {
    zero = null;
    tilt = 0;
    boost = false;
  };

  byId("tilt").onclick = async () => {
    try {
      if (!window.DeviceOrientationEvent) throw Error();
      if (
        DeviceOrientationEvent.requestPermission &&
        (await DeviceOrientationEvent.requestPermission()) !== "granted"
      ) {
        throw Error();
      }
      if (!tiltListening) {
        tiltListening = true;
        addEventListener("deviceorientation", orient);
      }
      byId("tip").textContent = "Waiting for motion data…";
      clearTimeout(sensorTimeout);
      sensorTimeout = setTimeout(() => {
        if (!sample) {
          byId("tip").textContent = "No sensor data. Use the touch buttons.";
        }
      }, 2500);
    } catch {
      byId("tip").textContent = "Tilt unavailable. Use the touch buttons.";
    }
  };

  document.onvisibilitychange = () => {
    keys.clear();
    tilt = 0;
    boost = false;
    zero = null;
    send();
  };

  setInterval(() => {
    if (!document.hidden) send();
  }, 40);

  pin.value = params.get("pin") || "";
  if (pin.value) connect();

  const fsBtn = byId("fs-btn");
  if (fsBtn) {
    const getFs = () =>
      document.fullscreenElement || document.webkitFullscreenElement || null;
    const syncFs = () => {
      const active = Boolean(getFs());
      fsBtn.textContent = active ? "✕ Exit" : "⛶ Fullscreen";
      fsBtn.setAttribute("aria-pressed", String(active));
    };
    const root = document.documentElement;
    if (!root.requestFullscreen && !root.webkitRequestFullscreen) {
      fsBtn.onclick = () => {
        byId("tip").textContent =
          "Fullscreen is restricted by this mobile browser. Add this page to your Home Screen for fullscreen.";
      };
    } else {
      fsBtn.onclick = () => {
        try {
          if (getFs()) {
            const exit = document.exitFullscreen || document.webkitExitFullscreen;
            const res = exit?.call(document);
            if (res?.catch) res.catch(() => {});
          } else {
            const req = root.requestFullscreen || root.webkitRequestFullscreen;
            const res = req?.call(root);
            if (res?.catch) res.catch(() => {});
          }
        } catch {}
      };
      document.addEventListener("fullscreenchange", syncFs);
      document.addEventListener("webkitfullscreenchange", syncFs);
      syncFs();
    }
  }
}

if (byId("join")) {
  controller();
} else if (byId("retry")) {
  byId("retry").onclick = () => {
    hostPeer?.destroy();
    hostPeer = null;
    closeLocalStream();
    pairPhone();
  };
}
