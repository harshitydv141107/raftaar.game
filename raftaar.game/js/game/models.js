"use strict";

(() => {
  const R = window.Raftaar;
  const pending = new Map();

  // Classic scripts can also load the embedded GLBs when index.html is opened locally.
  R.loadModel = (name) => {
    if (pending.has(name)) return pending.get(name);
    const request = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "assets/" + name + ".js";
      script.onload = async () => {
        script.remove();
        try {
          const bytes = R.decodeB64Bytes(window.RaftaarModelData[name]);
          delete window.RaftaarModelData[name];
          const gltf = await new T.GLTFLoader().parseAsync(bytes.buffer, "");
          resolve(gltf.scene);
        } catch (error) {
          reject(error);
        }
      };
      script.onerror = () => {
        script.remove();
        reject(new Error("Could not load " + name));
      };
      document.head.append(script);
    }).catch((error) => {
      pending.delete(name);
      throw error;
    });
    pending.set(name, request);
    return request;
  };
})();
