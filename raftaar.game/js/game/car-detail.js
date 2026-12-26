"use strict";

(() => {
  const R = window.Raftaar;
  if (!R?.renderer) return;
  // Half track, rolling radius, longitudinal position in fitted model space.
  // The fourth value locates the disc behind the spokes, or the hub on car 4.
  const axles = [
    [
      [0.975, 0.398, -1.529, 1.067],
      [0.962, 0.434, 1.315, 1.06],
    ],
    [
      [0.854, 0.4, -1.526, 1.005],
      [0.854, 0.4, 1.375, 1.005],
    ],
    [
      [0.852, 0.403, -1.515, 0.955],
      [0.852, 0.403, 1.368, 0.955],
    ],
    [
      [1.031, 0.359, -1.272, 1.09],
      [1.032, 0.359, 1.472, 1.09],
    ],
    [
      [0.73, 0.355, -1.715, 0.843],
      [0.87, 0.35, 1.35, 0.965],
    ],
  ];
  // There is one entry of each model in the grid. Share its pose between
  // materials and LODs so changing level never resets the rotation.
  const rigs = axles.map(([a, b]) => ({
    frontAxle: { value: new T.Vector3(...a) },
    rearAxle: { value: new T.Vector3(...b) },
    wheelPose: { value: new T.Vector4() },
    loadTransfer: { value: new T.Vector2() },
  }));

  // Label whole indexed islands once. A fender can pass through a wheel's
  // bounding cylinder, but must never be pulled along with its rotation.
  R.labelWheels = (id, part, positions, indices) => {
    const ids = new Uint8Array(positions.length / 3);
    if (
      id === 4 ||
      (id === 3 && ![6, 17, 20, 21].includes(part)) ||
      ((id === 1 || id === 2) && part !== 1)
    )
      return new T.BufferAttribute(ids, 1);
    const parent = Int32Array.from(ids, (_, i) => i);
    function root(i) {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = root(indices[i]);
      parent[root(indices[i + 1])] = a;
      parent[root(indices[i + 2])] = a;
    }
    ids.fill(3);
    for (let i = 0; i < ids.length; i++) {
      const x = Math.abs(positions[i * 3]),
        y = positions[i * 3 + 1],
        z = positions[i * 3 + 2];
      const j = z < 0 ? 0 : 1;
      const [track, r, center] = axles[id][j];
      ids[root(i)] &=
        Math.abs(x - track) < (id === 3 ? 0.171 : 0.323) &&
        Math.hypot(y - r, z - center) < r + 0.007
          ? j + 1
          : 0;
    }
    for (let i = 0; i < ids.length; i++) ids[i] = ids[root(i)];
    return new T.BufferAttribute(ids, 1);
  };

  // Use the original atlas and paint tint. Split surface response in the
  // shader so tyres, lacquer and glazing do not need additional paint draws.
  function finish(shader) {
    const id = this.userData.carId;
    Object.assign(shader.uniforms, rigs[id]);
    const shared = `
      uniform vec3 frontAxle, rearAxle;
      uniform vec4 wheelPose;
      varying vec3 restPoint;
      varying float wheelRadius;
    `;
    shader.vertexShader =
      shared +
      `
      attribute float axleId;
      uniform vec2 loadTransfer;
    ` +
      shader.vertexShader
        .replace(
          "#include <beginnormal_vertex>",
          `
      #include <beginnormal_vertex>
      restPoint=position;
      wheelRadius=-1.;
      vec3 hub=axleId<1.5?frontAxle:rearAxle;
      hub.x*=sign(position.x);
      mat3 wheelBasis=mat3(1.);
      if(axleId>.5){
        float angle=axleId<1.5?wheelPose.x:wheelPose.y;
        float steer=axleId<1.5?wheelPose.z:0.;
        float c=cos(angle),s=sin(angle),u=cos(steer),v=sin(steer);
        wheelBasis=mat3(u,0.,-v,v*s,c,u*s,v*c,-s,u*c);
        objectNormal=wheelBasis*objectNormal;
        wheelRadius=length(position.yz-hub.yz)/hub.y;
      }
    `,
        )
        .replace(
          "#include <begin_vertex>",
          `
      #include <begin_vertex>
      if(axleId>.5) transformed=hub+wheelBasis*(position-hub);
      else transformed.y+=dot(position.zx,loadTransfer);
    `,
        );
    shader.fragmentShader =
      shared +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
        #include <color_fragment>
        float radial=wheelRadius;
        #ifdef FUSED_BODY
          vec3 hub=restPoint.z<0.?frontAxle:rearAxle;
          float distanceToAxle=length(restPoint.yz-hub.yz)/hub.y;
          if(abs(abs(restPoint.x)-hub.x)<.19 && distanceToAxle<1.025 &&
             (restPoint.z<0. || restPoint.y<.47))radial=distanceToAxle;
        #endif
        bool rubber=radial>.68;
        bool alloy=radial>=0.&&!rubber;
        bool windowPane=false;
        #ifdef ATLAS_PAINT
          windowPane=restPoint.y>1.02 && diffuseColor.b>diffuseColor.r*1.45 &&
            diffuseColor.g>diffuseColor.r*1.25 && diffuseColor.b>.12;
        #endif
        if(rubber)diffuseColor.rgb=vec3(.012,.014,.017)+.035*diffuseColor.rgb;
        if(alloy)diffuseColor.rgb=mix(vec3(.16,.18,.2),vec3(.63,.68,.73),clamp(diffuseColor.g*2.,0.,1.));
        if(windowPane)diffuseColor.rgb=vec3(.009,.025,.039)+diffuseColor.rgb*.022;
      `,
        )
        .replace(
          "#include <metalnessmap_fragment>",
          `
        #include <metalnessmap_fragment>
        if(rubber || windowPane)metalnessFactor=0.;
        if(alloy)metalnessFactor=.86;
      `,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `
        #include <roughnessmap_fragment>
        if(rubber)roughnessFactor=.82;
        if(alloy)roughnessFactor=.28;
        if(windowPane)roughnessFactor=.105;
      `,
        )
        .replace(
          "#include <lights_physical_fragment>",
          `
        #include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          if(rubber || alloy)material.clearcoat=0.;
        #endif
      `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `
        #include <emissivemap_fragment>
        #ifdef ATLAS_PAINT
          if(restPoint.z>2.24 && abs(restPoint.x)>.29 && restPoint.y>.55 &&
             restPoint.y<.97 && diffuseColor.r>diffuseColor.g*2. && diffuseColor.g>diffuseColor.b*.85)
            totalEmissiveRadiance+=vec3(1.8,.04,.008)*wheelPose.w;
        #endif
      `,
        );
  }
  R.setFinish = (m, tuning, original) => {
    const id = m.userData.carId;
    if (!tuning.realistic) {
      m.onBeforeCompile = original.onBeforeCompile;
      delete m.defines.FUSED_BODY;
      delete m.defines.ATLAS_PAINT;
      return;
    }
    if (id < 3) m.defines.ATLAS_PAINT = 1;
    if (id === 4) m.defines.FUSED_BODY = 1;
    m.onBeforeCompile = finish;
    if (tuning.reflection.mode === "none") return;
    const name = m.userData.sourceName;
    const glazing = /glass|windshield/i.test(name);
    const metal = /aluminum|steel|chrome/i.test(name);
    const trim = /leather|fabric|rubber|plastic/i.test(name);
    m.metalness = glazing || trim ? 0.015 : metal ? 0.87 : 0.51;
    m.roughness = glazing ? 0.09 : trim ? 0.64 : metal ? 0.32 : 0.27;
    m.clearcoat = trim || metal ? 0 : glazing ? 0.43 : 0.71;
    m.clearcoatRoughness = 0.11;
    m.reflectivity = 0.51;
    m.envMapIntensity = (glazing ? 1.12 : 0.83) * tuning.reflection.envScale;
  };

  let disc, hubcap, contact, windshield;
  // Fill the two open windshield frames of the convertible, keeping its
  // original body shell, roof rails and interior visible through the glass.
  function glazing() {
    if (windshield) return windshield;
    const geometry = new T.BufferGeometry();
    const vertices = [],
      indices = [];
    for (let i = -6; i <= 6; i++) {
      const u = i / 6;
      vertices.push(
        u * 0.75,
        1,
        -1.056 + 0.15 * u * u,
        u * 0.74,
        1.398 - 0.055 * u * u,
        -0.71 + 0.14 * u * u,
      );
      const a = (i + 6) * 2;
      if (i < 6) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute(vertices, 3),
    );
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    windshield = new T.Mesh(
      geometry,
      new T.MeshPhysicalMaterial({
        color: 0x1b3646,
        roughness: 0.13,
        metalness: 0.06,
        transparent: true,
        opacity: 0.62,
        side: T.DoubleSide,
        depthWrite: false,
        envMapIntensity: 1.3,
      }),
    );
    return windshield;
  }
  const pivot = new T.Object3D();
  const tailHeight = [0.92, 0.86, 0.84, 0.77, 0.78];
  function insert(fused) {
    if (fused ? hubcap : disc) return fused ? hubcap : disc;
    const map = R.texture(128, 128, (c) => {
      c.translate(64, 64);
      c.fillStyle = fused ? "#15191e" : "#8b8e92";
      c.fillRect(-64, -64, 128, 128);
      c.fillStyle = "#31353a";
      for (let i = 0; i < 24; i++) {
        c.beginPath();
        c.arc(51, 0, 2.4, 0, Math.PI * 2);
        c.fill();
        c.rotate(Math.PI / 12);
      }
      if (fused) {
        c.strokeStyle = "#c6c9ce";
        c.lineWidth = 6;
        c.beginPath();
        c.arc(0, 0, 59, 0, Math.PI * 2);
        c.stroke();
        c.fillStyle = "#a1a6ab";
        for (let i = 0; i < 10; i++) {
          c.fillRect(0, -4, 57, 8);
          c.rotate(Math.PI / 5);
        }
      }
      c.fillStyle = "#e1e5ed";
      c.beginPath();
      c.arc(0, 0, 16, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#1e2227";
      c.fillRect(-6, -6, 12, 12);
    });
    const mesh = {
      geometry: new T.CircleGeometry(1, 32).rotateY(Math.PI / 2),
      material: new T.MeshStandardMaterial({
        map,
        metalness: 0.7,
        roughness: 0.39,
        side: T.DoubleSide,
      }),
    };
    if (fused) hubcap = mesh;
    else disc = mesh;
    return mesh;
  }
  function contactMap() {
    return (contact ??= R.texture(256, 256, (c) => {
      c.filter = "blur(13px)";
      c.fillStyle = "#000b";
      c.fillRect(58, 42, 140, 174);
      c.filter = "blur(5px)";
      c.fillStyle = "#0008";
      c.fillRect(73, 63, 110, 136);
      for (const x of [68, 188])
        for (const y of [71, 182]) {
          c.fillStyle = "#000e";
          c.fillRect(x - 13, y - 10, 26, 20);
        }
    }));
  }
  R.poseCar = (g, active, d, steer, brake, load) => {
    const data = g.userData,
      id = data.carId;
    if (data.realistic !== active) {
      data.realistic = active;
      const shadow = data.shadow.material;
      const next = active ? contactMap() : data.originalContact;
      if (shadow.map !== next) shadow.map = next;
      if (data.inserts) data.inserts.visible = active;
      if (data.glass) data.glass.visible = active;
      for (const sp of data.tails.children)
        sp.position.y = active ? tailHeight[id] : 0.8;
      if (id === 3 && g.levels) {
        // Tiny trim pieces add almost nothing to the shadow silhouette.
        for (let i = 0; i < 2; i++)
          for (const part of g.levels[i].children) {
            if (part.material.userData.carId === id)
              part.castShadow = !active || part.geometry.index.count > 2300;
          }
      }
    }
    if (!active) return;
    const [front, rear] = axles[id],
      rig = rigs[id];
    const pose = rig.wheelPose.value.set(
      -d / front[1],
      -d / rear[1],
      -steer * 0.29,
      brake ? 1 : 0,
    );
    rig.loadTransfer.value.set(
      id === 4 ? 0 : -load * 0.008,
      id === 4 ? 0 : -steer * 0.012,
    );
    if (!g.levels || g.level !== 0) return;
    if (!data.inserts) {
      const source = insert(id === 4);
      const inserts = (data.inserts = new T.InstancedMesh(
        source.geometry,
        source.material,
        4,
      ));
      inserts.instanceMatrix.setUsage(T.DynamicDrawUsage);
      inserts.boundingSphere = new T.Sphere(new T.Vector3(), 2.65);
      g.levels[0].add(inserts);
      // The geometry and material belong to the cache. Each instance buffer
      // belongs to the car that is removed on garage changes or race restarts.
      g.addEventListener("removed", () => inserts.dispose());
      if (id === 4) {
        data.glass = glazing().clone();
        g.levels[0].add(data.glass);
      }
    }
    for (let i = 0; i < 4; i++) {
      const [x, r, z, face] = i < 2 ? front : rear;
      const yaw = i < 2 ? pose.z : 0,
        side = i % 2 ? 1 : -1;
      pivot.scale.setScalar(r * (id === 4 ? 0.64 : 0.52));
      pivot.rotation.set(i < 2 ? pose.x : pose.y, yaw, 0, "YXZ");
      pivot.position.set(
        side * (x + (face - x) * Math.cos(yaw)),
        r,
        z - side * (face - x) * Math.sin(yaw),
      );
      pivot.updateMatrix();
      data.inserts.setMatrixAt(i, pivot.matrix);
    }
    data.inserts.instanceMatrix.needsUpdate = true;
  };
  R.disposeDetail = () => {
    contact?.dispose();
    for (const mesh of [disc, hubcap, windshield])
      if (mesh) {
        mesh.geometry.dispose();
        mesh.material.map?.dispose();
        mesh.material.dispose();
      }
  };
})();
