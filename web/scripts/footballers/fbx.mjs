// Reads FBX files in Node (no textures needed: those are converted separately).
import { readFileSync } from "node:fs";

import * as THREE from "three";

globalThis.self ??= globalThis;
globalThis.window ??= globalThis;
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }) };
const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");

export function readFbx(file) {
  const b = readFileSync(file);
  const warn = console.warn;
  console.warn = () => {}; // missing textures etc. (not used here)
  try {
    const g = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), "");
    g.updateMatrixWorld(true);
    return g;
  } finally {
    console.warn = warn;
  }
}

/** Finds a bone by name, ignoring Mixamo's "mixamorig" prefix. */
export function boneFinder(root) {
  const map = new Map();
  root.traverse((o) => {
    const n = o.name.replace(/^.*mixamorig[^A-Za-z]*\d*/, "");
    if (!map.has(n)) map.set(n, o);
  });
  return (name) => map.get(name) ?? null;
}
export { THREE };
