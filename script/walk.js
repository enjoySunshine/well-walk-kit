"use strict";

const { spawn } = require("child_process");
const { NavMeshLoader, Vector3 } = require("..");

const quads = [
  [[0, 0, 0], [2, 0, 0], [2, 0, -4], [0, 0, -4]],
  [[4, 0, 0], [6, 0, 0], [6, 0, -4], [4, 0, -4]],
  [[0, 0, -4], [2, 0, -4], [2, 0, -6], [0, 0, -6]],
  [[2, 0, -4], [4, 0, -4], [4, 0, -6], [2, 0, -6]],
  [[4, 0, -4], [6, 0, -4], [6, 0, -6], [4, 0, -6]]
];

function packGlb(json, bin) {
  const jsonBuf = Buffer.from(JSON.stringify(json));
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  const jsonChunk = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const binPad = (4 - (bin.length % 4)) % 4;
  const binChunk = Buffer.concat([Buffer.from(bin), Buffer.alloc(binPad, 0)]);
  const total = 12 + 8 + jsonChunk.length + 8 + binChunk.length;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546C67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonChunk.length, 12);
  out.writeUInt32LE(0x4E4F534A, 16);
  jsonChunk.copy(out, 20);
  const b0 = 20 + jsonChunk.length;
  out.writeUInt32LE(binChunk.length, b0);
  out.writeUInt32LE(0x004E4942, b0 + 4);
  binChunk.copy(out, b0 + 8);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

function yardParts(interleaved) {
  const vmap = new Map();
  const verts = [];
  const indices = [];
  const vid = (p) => {
    const k = p.join(",");
    if (!vmap.has(k)) {
      vmap.set(k, verts.length);
      verts.push(p);
    }
    return vmap.get(k);
  };
  for (const q of quads) {
    const id = q.map(vid);
    indices.push(id[0], id[1], id[2], id[0], id[2], id[3]);
  }
  const idx = new Uint16Array(indices);
  if (!interleaved) {
    const pos = new Float32Array(verts.length * 3);
    verts.forEach((v, i) => pos.set(v, i * 3));
    return {
      bin: Buffer.concat([Buffer.from(pos.buffer), Buffer.from(idx.buffer)]),
      posLen: pos.byteLength,
      idxLen: idx.byteLength,
      count: verts.length,
      indexCount: indices.length,
      stride: 0
    };
  }
  const pos = new Float32Array(verts.length * 6);
  verts.forEach((v, i) => {
    pos.set(v, i * 6);
    pos.set([0, 1, 0], i * 6 + 3);
  });
  return {
    bin: Buffer.concat([Buffer.from(pos.buffer), Buffer.from(idx.buffer)]),
    posLen: pos.byteLength,
    idxLen: idx.byteLength,
    count: verts.length,
    indexCount: indices.length,
    stride: 24
  };
}

function meshDoc(bin, views, accessors, meshes) {
  return packGlb({
    asset: { version: "2.0" },
    buffers: [{ byteLength: bin.length }],
    bufferViews: views,
    accessors,
    meshes,
    nodes: meshes.map((_, i) => ({ mesh: i })),
    scenes: [{ nodes: meshes.map((_, i) => i) }]
  }, bin);
}

function yardOnly(interleaved) {
  const c = yardParts(interleaved);
  const view = { buffer: 0, byteOffset: 0, byteLength: c.posLen };
  if (c.stride) view.byteStride = c.stride;
  return meshDoc(c.bin, [
    view,
    { buffer: 0, byteOffset: c.posLen, byteLength: c.idxLen }
  ], [
    { bufferView: 0, componentType: 5126, count: c.count, type: "VEC3" },
    { bufferView: 1, componentType: 5123, count: c.indexCount, type: "SCALAR" }
  ], [
    { name: "yard", primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] }
  ]);
}

function lidAndYard() {
  const lid = new Float32Array([20, 0, 20, 22, 0, 20, 20, 0, 18]);
  const lidIdx = new Uint16Array([0, 1, 2]);
  const c = yardParts(true);
  const bin = Buffer.concat([Buffer.from(lid.buffer), Buffer.from(lidIdx.buffer), c.bin]);
  const o1 = lid.byteLength;
  const o2 = o1 + lidIdx.byteLength;
  const o3 = o2 + c.posLen;
  return meshDoc(bin, [
    { buffer: 0, byteOffset: 0, byteLength: lid.byteLength },
    { buffer: 0, byteOffset: o1, byteLength: lidIdx.byteLength },
    { buffer: 0, byteOffset: o2, byteLength: c.posLen, byteStride: 24 },
    { buffer: 0, byteOffset: o3, byteLength: c.idxLen }
  ], [
    { bufferView: 0, componentType: 5126, count: 3, type: "VEC3" },
    { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    { bufferView: 2, componentType: 5126, count: c.count, type: "VEC3" },
    { bufferView: 3, componentType: 5123, count: c.indexCount, type: "SCALAR" }
  ], [
    { name: "lid", primitives: [{ attributes: { POSITION: 0 }, indices: 1, mode: 4 }] },
    { name: "yard", primitives: [{ attributes: { POSITION: 2 }, indices: 3, mode: 4 }] }
  ]);
}

function lineOf(mesh) {
  const path = mesh.findPath(new Vector3(1, 0, -1), new Vector3(5, 0, -1));
  const pts = path.map((p) => [p.x, p.y, p.z].map((n) => +n.toFixed(4)).join(",")).join(" | ");
  return "regions " + mesh.regions.length + " path " + pts;
}

function runCase(name) {
  const buf = name === "井盖" ? lidAndYard() : yardOnly(name === "交错");
  return new NavMeshLoader().parse(buf, "", {}).then((mesh) => {
    console.log(lineOf(mesh));
  }).catch((err) => {
    console.log(err && err.message ? err.message : err);
  });
}

function once(name) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (text) => {
      if (settled) return;
      settled = true;
      resolve(text);
    };
    const child = spawn(process.execPath, [__filename, name], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done("HUNG");
    }, 2500);
    child.stdout.on("data", (d) => { out += d; });
    child.on("exit", () => {
      clearTimeout(timer);
      done(out.trim() || "HUNG");
    });
  });
}

if (process.argv[2]) {
  runCase(process.argv[2]);
} else {
  const names = ["直铺", "交错", "井盖"];
  names.reduce((chain, name) => chain.then(() => once(name).then((text) => {
    console.log(name, text);
  })), Promise.resolve());
}
