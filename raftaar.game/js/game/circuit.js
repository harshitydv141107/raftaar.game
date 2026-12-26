"use strict";

(() => {
  const R = window.Raftaar;
  if (!R?.renderer) return;
  const { at, LEN, texture } = R;

  // The circuit artwork is reproducible and independent of racing randomness.
  function randomStream() {
    let seed = 1977;
    return () =>
      ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  }

  function asphaltDetail() {
    const rand = randomStream();
    const map = texture(512, 2048, (ctx, w, h) => {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.lineCap = "round";
      for (let i = 0; i < 42; i++) {
        let x = rand() * w,
          y = rand() * h;
        const dx = rand() * 6 - 3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 18; k++) {
          x += dx + rand() * 6 - 3;
          y += rand() * 4 - 1;
          ctx.lineTo(x, y);
        }
        ctx.lineWidth = 0.55 + rand() * 0.6;
        ctx.strokeStyle = "rgba(30,24,16,.32)";
        ctx.stroke();
      }
      // Paired rubber traces, feathered at the braking and release points.
      for (let i = 0; i < 13; i++) {
        const x = 65 + rand() * 380,
          y = rand() * 1550,
          h = 125 + rand() * 360,
          dx = rand() * 85 - 42;
        const g = ctx.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, "#1b141000");
        g.addColorStop(0.34, "#1b141021");
        g.addColorStop(0.7, "#1b141012");
        g.addColorStop(1, "#1b141000");
        ctx.strokeStyle = g;
        for (let offset of [-20, 20])
          for (let j = 0; j < 4; j++) {
            const a = x + offset + j * 1.15;
            ctx.beginPath();
            ctx.moveTo(a, y);
            ctx.quadraticCurveTo(a + dx, y + h * 0.65, a + dx * 0.7, y + h);
            ctx.lineWidth = 1.65;
            ctx.stroke();
          }
      }
    });
    return map;
  }

  R.createCircuit = (
    batch,
    cube,
    road,
    white,
    red,
    ground,
    steel,
    lampGlowMat,
  ) => {
    const root = new T.Group(),
      detail = new T.Group();
    root.name = "RAFTAAR · trackside";
    root.add(detail);
    R.scene.add(root);
    const rand = randomStream(),
      plane = new T.PlaneGeometry();
    const rubber = asphaltDetail();
    let enabled = false;
    const previous = road.onBeforeCompile;
    const typed = new Map();
    function material(map, options = {}) {
      return new T.MeshLambertMaterial({ map, ...options });
    }
    function faces(mat, items, near = false) {
      if (!items?.length) return;
      const variant = [plane, mat];
      batch(items, near ? detail : root, near ? [variant] : [variant, variant]);
    }
    const boxes = [],
      trim = [],
      glass = [],
      spectators = [],
      flags = [],
      boards = [],
      fences = [],
      grass = [],
      poles = [],
      markers = [],
      pools = [];
    const point = (d, x, y) => at(d, x).p.setY(y);
    const box = (list, d, x, y, w, h, l, color) =>
      list.push([point(d, x, y), w, h, l, R.heading(d), color]);
    const sign = (list, d, x, y, w, h, yaw) =>
      list.push([point(d, x, y), w, h, 1, yaw]);

    function graphic(text, bg, fg, accent, ratio = 5) {
      const key = [text, bg, fg, accent, ratio].join();
      if (typed.has(key)) return typed.get(key);
      const map = texture(128 * ratio, 128, (c, w, h) => {
        c.fillStyle = bg;
        c.fillRect(0, 0, w, h);
        c.fillStyle = accent;
        c.fillRect(0, h - 7, w, 7);
        c.transform(1, 0, -0.18, 1, 10, 0);
        c.fillStyle = fg;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.font = "900 " + (ratio === 1 ? 66 : 85) + "px Arial";
        c.fillText(text, w * 0.5, 68, w * 0.86);
        if (ratio > 2) {
          c.fillStyle = accent;
          for (let i = 0; i < 3; i++) c.fillRect(w * 0.047 + i * 11, 35, 6, 58);
        }
      });
      const mat = material(map);
      typed.set(key, mat);
      return mat;
    }

    // Modular grandstand and pit complex along the existing straight.
    for (let d = 10; d <= 140; d += 10) {
      box(boxes, d, -25, 2.2, 8, 4.4, 10.1, 0x37434e);
      box(boxes, d, -28, 7, 0.48, 10, 10.2, 0x263344);
      box(boxes, d, -22.9, 11.65, 12.4, 0.34, 10.1, 0xd5d9d9);
      box(trim, d, -16.75, 11.45, 0.21, 0.58, 10.2, 0xe84521);
      box(poles, d, -18, 5.8, 0.16, 11.6, 0.16);
      box(poles, d, -22, 11.08, 10, 0.35, 0.26);
      for (let row = 0; row < 7; row++) {
        const x = -18.9 - row * 1.19,
          y = 2.35 + row * 0.85;
        box(boxes, d, x, y / 2, 1.26, y, 10.1, 0x52616d);
        for (let k = 0; k < 13; k++) {
          if (rand() < 0.17) continue;
          const a = d + k * 0.74 - 4.45;
          const color = [
            0x1f344e, 0xdc4528, 0x97c3d5, 0xe1d8b9, 0x4276a8, 0x28272a,
          ][Math.floor(rand() * 6)];
          box(
            spectators,
            a,
            x,
            y + 0.45,
            0.44,
            0.72 + rand() * 0.24,
            0.44,
            color,
          );
          box(
            spectators,
            a,
            x,
            y + 1,
            0.24,
            0.29,
            0.24,
            rand() < 0.5 ? 0x674231 : 0xb48969,
          );
        }
      }
      box(boxes, d, 24, 3.4, 11, 6.8, 10.06, 0xb6b8b2);
      box(trim, d, 18.1, 4.4, 1.6, 0.37, 10.1, 0x38434d);
      box(glass, d, 18.44, 5.63, 0.24, 1.98, 9.77);
      box(glass, d, 18.41, 1.95, 0.25, 3.8, 8.8);
      box(boxes, d, 23.6, 7.2, 12.8, 0.54, 10.1, 0xeeeeea);
      box(trim, d, 17.12, 7.04, 0.32, 0.45, 10.1, 0x242e37);
      for (let side of [-1, 1]) {
        box(poles, d, side * 16, 4.9, 0.065, 9.8, 0.065);
        sign(
          flags,
          d - 1.3,
          side * 16,
          9.05,
          2.58,
          1.32,
          R.heading(d) - side * 1.18,
        );
      }
    }
    // Race-control bridge. Clearance exceeds the existing gantry.
    const bridge = 109;
    for (const x of [-14, 14])
      box(boxes, bridge, x, 4, 0.74, 8, 1.55, 0x2e3741);
    box(boxes, bridge, 0, 8.24, 29.6, 2.7, 1.28, 0x172334);
    box(trim, bridge, 0, 6.84, 29.8, 0.17, 1.48, 0xff5b24);
    const header = [];
    sign(header, bridge - 0.66, 0, 8.24, 28, 2.67, R.heading(bridge));
    faces(
      graphic(
        "RAFTAAR     /     MOTORSPORT",
        "#142033",
        "#f6f4ed",
        "#ff5a22",
        11,
      ),
      header,
    );
    faces(graphic("R", "#e84920", "#fff", "#111e2f", 2), flags);

    // Outside of each turn, the board normal points back toward approaching cars.
    const arrows = [[], []];
    for (const d of [188, 344, 500, 635, 794, 957, 1100, 1212, 1330]) {
      const bend = R.heading(d + 32) - R.heading(d);
      const side = Math.sign(Math.sin(bend));
      for (let k = 0; k < 4; k++) {
        const a = d + k * 8;
        sign(
          arrows[side > 0 ? 0 : 1],
          a,
          side * 14.7,
          2.5,
          3,
          2.8,
          R.heading(a) - side * 0.58,
        );
        box(poles, a, side * 14.7, 1.2, 0.13, 2.4, 0.13);
      }
      if (Math.abs(Math.sin(bend)) > 0.35) {
        for (const [i, distance] of [100, 50].entries()) {
          sign(
            (markers[i] ??= []),
            d - distance,
            side * 14.6,
            2,
            1.85,
            1.62,
            R.heading(d - distance) - side * 0.22,
          );
          box(poles, d - distance, side * 14.6, 0.69, 0.15, 1.38, 0.15);
        }
      }
    }
    for (let i = 0; i < 2; i++) {
      const chevron = texture(128, 128, (c, w, h) => {
        c.fillStyle = "#18202c";
        c.fillRect(0, 0, w, h);
        if (!i) {
          c.translate(w, 0);
          c.scale(-1, 1);
        }
        c.strokeStyle = "#ffcb46";
        c.lineWidth = 28;
        c.beginPath();
        c.moveTo(38, 5);
        c.lineTo(97, 64);
        c.lineTo(38, 123);
        c.stroke();
      });
      faces(material(chevron), arrows[i]);
      faces(
        graphic(i ? "50" : "100", "#f4f3ea", "#131920", "#ed4822", 1),
        markers[i],
      );
    }
    const mesh = texture(128, 128, (c) => {
      c.strokeStyle = "#535b61";
      c.lineWidth = 2.4;
      for (let i = -128; i <= 128; i += 32) {
        c.beginPath();
        c.moveTo(i, 0);
        c.lineTo(i + 128, 128);
        c.moveTo(i + 128, 0);
        c.lineTo(i, 128);
        c.stroke();
      }
    });
    mesh.repeat.set(13, 7);
    const wire = material(mesh, { alphaTest: 0.32, side: T.DoubleSide });
    const blades = texture(256, 64, (c) => {
      for (let i = 0; i < 1100; i++) {
        const x = rand() * 256,
          h = rand() * 55 + 7;
        c.fillStyle = ["#857d43", "#425826", "#67763e", "#959753"][
          Math.floor(rand() * 4)
        ];
        c.beginPath();
        c.moveTo(x, 64);
        c.lineTo(x + rand() * 22 - 11, 64 - h);
        c.lineTo(x + 3, 64);
        c.fill();
      }
    });
    const moss = material(blades, { alphaTest: 0.48, side: T.DoubleSide });
    for (let side of [-1, 1]) {
      for (let d = 0; d < LEN; d += 6) {
        const p = point(d, side * 14.05, 0.01),
          q = point(d + 6, side * 14.05, 0.01);
        const yaw = Math.atan2(q.x - p.x, q.z - p.z) + (side * Math.PI) / 2;
        const length = p.distanceTo(q) + 0.04;
        const middle = p.clone().lerp(q, 0.5);
        if (d < 156 || d % 180 < 60) {
          fences.push([middle.clone().setY(2.37), length, 3.15, 1, yaw]);
          box(poles, d, side * 14.05, 1.98, 0.095, 3.96, 0.095);
          if (d % 12 === 0)
            sign(
              boards,
              d + 3,
              side * 13.73,
              1.03,
              Math.min(9, length * 1.5),
              1.38,
              yaw,
            );
        }
        for (let i = 0; i < 4; i++) {
          const a = d + rand() * 6;
          sign(
            grass,
            a,
            side * (14.45 + rand() * 2),
            0.15,
            2.76,
            0.32 + rand() * 0.32,
            yaw + rand() * 0.92 - 0.46,
          );
        }
      }
      for (let d = 0; d < LEN; d += 32)
        box(pools, d, side * 10, 0.043, 9, 1, 15);
    }
    faces(graphic("RAFTAAR", "#172334", "#ffffff", "#ff571d"), boards);
    faces(wire, fences, true);
    faces(moss, grass, true);

    const concrete = new T.MeshLambertMaterial();
    const windows = R.mat(0x294153, {
      roughness: 0.2,
      metalness: 0.62,
      emissive: 0xffd695,
      emissiveIntensity: 0,
    });
    const canopy = [cube, concrete, true],
      structure = [cube, concrete];
    batch(boxes, root, [canopy, structure, structure]);
    batch(trim, root, [structure, structure]);
    batch(poles, root, [
      [cube, steel, true],
      [cube, steel],
    ]);
    batch(glass, root, [
      [cube, windows],
      [cube, windows],
    ]);
    batch(spectators, detail, [
      [new T.DodecahedronGeometry(0.62, 0), concrete],
      [cube, concrete],
    ]);
    const glow = new T.MeshBasicMaterial({
      map: R.radialGlowTexture([
        [0, "#ffd99969"],
        [0.55, "#ffbc6c26"],
        [1, "#ffcc7700"],
      ]),
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    });
    const spill = new T.Group();
    detail.add(spill);
    batch(pools, spill, [[new T.PlaneGeometry().rotateX(-Math.PI / 2), glow]]);

    return {
      set(active) {
        root.visible = active;
        if (active === enabled) return;
        enabled = active;
        // Use road UVs to layer wear over the quality-controlled asphalt.
        road.onBeforeCompile = active
          ? (shader) => {
              shader.uniforms.wear = { value: rubber };
              shader.fragmentShader =
                "uniform sampler2D wear;\n" +
                shader.fragmentShader
                  .replace(
                    "#include <map_fragment>",
                    `
              #include <map_fragment>
              float wearFactor=texture2D(wear, vMapUv*vec2(1.,.25)).r;
              diffuseColor.rgb *= mix(.38,1.,wearFactor);
            `,
                  )
                  .replace(
                    "#include <roughnessmap_fragment>",
                    `
              #include <roughnessmap_fragment>
              roughnessFactor=clamp(roughnessFactor*(.84+.16*wearFactor)+.08,.1,.94);
            `,
                  );
            }
          : previous;
        road.needsUpdate = true;
        white.color.setHex(active ? 0xe0ded4 : 0xf4efe3);
        red.color.setHex(active ? 0xbc3024 : 0xd13318);
        steel.roughness = active ? 0.38 : 0.18;
        steel.metalness = active ? 0.67 : 0.88;
        ground.color.setHex(active ? 0xd3e3ba : 0xffffff);
        lampGlowMat.opacity = active ? 0.36 : 1;
      },
      weather(name, active) {
        windows.emissiveIntensity =
          name === "Night" ? 0.36 : name === "Sunset" ? 0.12 : 0;
        spill.visible = active && (name === "Night" || name === "Thunderstorm");
        glow.opacity = name === "Night" ? 0.4 : 0.16;
      },
      excludeFromProbe(skip) {
        detail.visible = !skip;
      },
      dispose() {
        rubber.dispose();
      },
    };
  };
})();
