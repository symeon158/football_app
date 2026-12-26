import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MeshoptDecoder } from "meshoptimizer";
import { beforeAll, describe, expect, it } from "vitest";

import { unpackTriangles, unpackVertices } from "./meshopt";

/** The footballers that ship with the game. */
const DIR = join(__dirname, "../../../public/models/footballers");
const STRIDE = 24;
type Piece = { at: number; size: number };
type Mesh = Piece & { name?: string; verts: number; lods: (Piece & { n: number })[][] };

let file: Uint8Array;
let meshes: Mesh[];
const bytes = (p: Piece) => file.subarray(p.at, p.at + p.size);

beforeAll(async () => {
  await MeshoptDecoder.ready;
  const m = JSON.parse(readFileSync(join(DIR, "squad.json"), "utf8"));
  file = new Uint8Array(readFileSync(join(DIR, "squad.bin")));
  meshes = [{ name: "body", ...m.body }, ...m.heads];
});

describe("the footballers' packed geometry", () => {
  it("unpacks to the same bytes as with the original library", () => {
    expect(meshes.length).toBe(17);
    for (const m of meshes) {
      const right = new Uint8Array(m.verts * STRIDE);
      MeshoptDecoder.decodeVertexBuffer(right, m.verts, STRIDE, bytes(m));
      expect(Buffer.compare(unpackVertices(bytes(m), m.verts, STRIDE), right), m.name).toBe(0);
      for (const part of m.lods.flat()) {
        const list = new Uint16Array(part.n);
        MeshoptDecoder.decodeIndexBuffer(new Uint8Array(list.buffer), part.n, 2, bytes(part));
        expect(unpackTriangles(bytes(part), part.n), m.name).toEqual(list);
      }
    }
  });

  it("has whole people in it: every corner exists, nobody is taller than two metres, the simpler versions are simpler", () => {
    for (const m of meshes) {
      const raw = unpackVertices(bytes(m), m.verts, STRIDE), at = new DataView(raw.buffer);
      let top = 0, bottom = 9;
      for (let i = 0; i < m.verts; i++) {
        const y = at.getInt16(i * STRIDE + 2, true) / 16384;
        top = Math.max(top, y);
        bottom = Math.min(bottom, y);
      }
      expect(top, m.name).toBeLessThan(2);
      expect(bottom, m.name).toBeGreaterThan(-0.02);
      expect(m.lods.length, m.name).toBe(3);
      const sizes = m.lods.map((parts) => parts.reduce((s, p) => s + p.n / 3, 0));
      expect(sizes[1], m.name).toBeLessThan(sizes[0] * 0.5);
      expect(sizes[2], m.name).toBeLessThan(sizes[1] * 0.6);
      for (const part of m.lods.flat()) expect(Math.max(...unpackTriangles(bytes(part), part.n)), m.name).toBeLessThan(m.verts);
    }
  });

  it("refuses something else", () => {
    expect(() => unpackVertices(new Uint8Array(64), 1, STRIDE)).toThrow();
    expect(() => unpackTriangles(new Uint8Array(64), 3)).toThrow();
  });
});
