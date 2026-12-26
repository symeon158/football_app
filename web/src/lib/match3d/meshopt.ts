/**
 * Unpacks the footballers' geometry (scripts/footballers/build.mjs packs it with meshoptimizer). In plain
 * JavaScript, because the page's security rules allow no WebAssembly. Only what the game's files use:
 * version 0 of the vertex codec, and the triangle codec.
 *
 * Ported from the reference decoder by Jasper St. Pierre in https://github.com/zeux/meshoptimizer:
 *
 * MIT License — Copyright (c) 2016-2026 Arseny Kapoulkine
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
 * associated documentation files (the "Software"), to deal in the Software without restriction,
 * including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
 * and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial
 * portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
 * LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
 * NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
 * WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 * SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

/** Small numbers of either sign, stored as 0, −1, 1, −2, 2 … */
const signed = (v: number) => (v & 1 ? ~(v >>> 1) : v >>> 1);

/** `count` vertices of `stride` bytes each. Every byte is stored as the difference from the vertex before. */
export function unpackVertices(src: Uint8Array, count: number, stride: number): Uint8Array<ArrayBuffer> {
  if (src[0] !== 0xa0) throw new Error("Not a packed vertex buffer.");
  const out = new Uint8Array(count * stride);
  const block = Math.min((0x2000 / stride) & ~15, 256), step = new Uint8Array(block * stride);
  const last = src.slice(src.length - stride); // the first vertex starts from here
  let at = 1;
  for (let from = 0; from < count; from += block) {
    const n = Math.min(count - from, block), groups = (n + 15) >> 4;
    step.fill(0);
    for (let b = 0; b < stride; b++) {
      const head = at;
      at += (groups + 3) >> 2;
      for (let g = 0; g < groups; g++) {
        const mode = (src[head + (g >> 2)] >> ((g & 3) << 1)) & 3, to = b * block + g * 16;
        if (mode === 0) continue; // sixteen times "the same"
        if (mode === 3) {
          for (let i = 0; i < 16; i++) step[to + i] = src[at++];
          continue;
        }
        // 2 or 4 bits each; the highest value says that the number follows as a whole byte.
        const bits = mode * 2, most = (1 << bits) - 1, per = 8 / bits, small = at;
        at += 16 / per;
        for (let i = 0; i < 16; i++) {
          const v = (src[small + Math.floor(i / per)] >> (8 - bits - (i % per) * bits)) & most;
          step[to + i] = v === most ? src[at++] : v;
        }
      }
    }
    for (let i = 0; i < n; i++) for (let b = 0; b < stride; b++) out[(from + i) * stride + b] = last[b] = last[b] + signed(step[b * block + i]);
  }
  return out;
}

/** The corners of `count / 3` triangles. Most are described by an edge or a corner used shortly before. */
export function unpackTriangles(src: Uint8Array, count: number): Uint16Array<ArrayBuffer> {
  if (src[0] !== 0xe1) throw new Error("Not a packed index buffer.");
  const out = new Uint16Array(count), codes = src.length - 16;
  const edgeA = new Uint16Array(16), edgeB = new Uint16Array(16), recent = new Uint16Array(16);
  let edges = 0, corners = 0, next = 0, last = 0, data = 1 + count / 3;
  const edge = (a: number, b: number) => {
    edgeA[edges] = a;
    edgeB[edges] = b;
    edges = (edges + 1) & 15;
  };
  const corner = (v: number) => {
    recent[corners] = v;
    corners = (corners + 1) & 15;
    return v;
  };
  const used = (back: number) => recent[(corners - 1 - back) & 15];
  const far = () => {
    let n = 0;
    for (let shift = 0; ; shift += 7) {
      const b = src[data++];
      n |= (b & 127) << shift;
      if (b < 128) return (last += signed(n));
    }
  };
  for (let i = 0; i < count; i += 3) {
    const code = src[1 + i / 3], hi = code >> 4, lo = code & 15;
    let a: number, b: number, c: number;
    if (hi < 15) {
      const e = (edges - 1 - hi) & 15;
      a = edgeA[e];
      b = edgeB[e];
      if (lo === 0) c = corner(next++);
      else if (lo < 13) c = used(lo);
      else c = corner(lo === 13 ? --last : lo === 14 ? ++last : far());
    } else {
      const known = lo < 14, e = known ? src[codes + lo] : src[data++];
      if (!known && e === 0) next = 0;
      const z = e >> 4, w = e & 15;
      a = known || lo === 14 ? next++ : far();
      b = z === 0 ? next++ : z === 15 && !known ? far() : used(z - 1);
      c = w === 0 ? next++ : w === 15 && !known ? far() : used(w - 1);
      corner(a);
      if (z === 0 || (z === 15 && !known)) corner(b);
      if (w === 0 || (w === 15 && !known)) corner(c);
      edge(b, a);
    }
    edge(c, b);
    edge(a, c);
    out[i] = a;
    out[i + 1] = b;
    out[i + 2] = c;
  }
  return out;
}
