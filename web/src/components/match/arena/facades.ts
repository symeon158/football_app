/**
 * Painted pictures for the neighbourhoods: walls with windows, shop fronts, containers, leaves and
 * graffiti. Each is drawn once when a ground is built. A wall comes as two pictures: what it looks
 * like, and which of its windows are lit. Browser-only (three.js).
 */

import { canvas, dice, painted } from "./build";

type G = CanvasRenderingContext2D;
export type WallKind = "plaster" | "concrete" | "tower" | "shed" | "house";
/** Windows across and up in one print of a wall, and how wide and high each of its fields is (metres). */
export const GRID = 8, FIELD = 3;

/** Dirt, so that no wall is one flat colour. */
function grime(g: G, w: number, h: number, r: () => number, many: number, dark = "70,60,50") {
  for (let i = 0; i < many; i++) {
    const x = r() * w, y = r() * h, s = 10 + r() * 70, k = g.createRadialGradient(x, y, 0, x, y, s);
    k.addColorStop(0, `rgba(${dark},${0.03 + r() * 0.07})`);
    k.addColorStop(1, `rgba(${dark},0)`);
    g.fillStyle = k;
    g.fillRect(x - s, y - s, 2 * s, 2 * s);
  }
}

/** `lit`: how many windows have their light on (0–1). */
export function wallTextures(kind: WallKind, lit: number, seed = 77) {
  const N = 128, size = GRID * N, { c, g } = canvas(size, size), { c: lc, g: l } = canvas(size, size), r = dice(seed);
  l.fillStyle = "#000";
  l.fillRect(0, 0, size, size);
  g.fillStyle = { plaster: "#ece6da", concrete: "#cfcfca", tower: "#8a94a3", shed: "#c9cdd1", house: "#efe9dc" }[kind];
  g.fillRect(0, 0, size, size);
  if (kind !== "tower") grime(g, size, size, r, 90);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)];

  /** The light of a room behind a window: warm lamps, now and then a television. */
  const room = (x: number, y: number, w: number, h: number) => {
    const cool = r() < 0.12, k = 0.55 + r() * 0.45, glow = l.createLinearGradient(0, y, 0, y + h);
    glow.addColorStop(0, cool ? `rgba(150,190,255,${k})` : `rgba(255,${190 + r() * 30},${95 + r() * 55},${k})`);
    glow.addColorStop(1, cool ? `rgba(80,110,190,${k})` : `rgba(230,${130 + r() * 30},60,${k * 0.8})`);
    l.fillStyle = glow;
    l.fillRect(x, y, w, h);
    if (r() < 0.55) {
      // Curtains.
      l.fillStyle = "rgba(60,25,10,.45)";
      const s = w * (0.14 + r() * 0.16);
      l.fillRect(x, y, s, h);
      l.fillRect(x + w - s, y, s, h);
    }
  };
  const pane = (x: number, y: number, w: number, h: number, bars: number, frame: string) => {
    const sky = g.createLinearGradient(0, y, 0, y + h);
    sky.addColorStop(0, "#5d6c80");
    sky.addColorStop(1, "#1f2834");
    g.fillStyle = sky;
    g.fillRect(x, y, w, h);
    if (r() < lit) room(x, y, w, h);
    g.strokeStyle = l.strokeStyle = frame;
    for (const k of [g, l]) {
      k.strokeStyle = k === g ? frame : "#000";
      k.lineWidth = 4;
      k.strokeRect(x, y, w, h);
      k.lineWidth = 3;
      for (let i = 1; i < bars; i++) k.strokeRect(x + (i * w) / bars, y, 0.1, h);
    }
  };

  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const x = i * N, y = j * N;
    if (kind === "plaster" || kind === "house") {
      // A window with shutters, or a door to a balcony with an iron rail.
      const door = kind === "plaster" && (i * 5 + j * 3) % 7 < 2, w = 42, h = door ? 92 : 62, wx = x + (N - w) / 2, wy = y + (door ? 26 : 32);
      g.fillStyle = "rgba(255,252,240,.75)";
      g.fillRect(wx - 8, wy - 8, w + 16, h + 14);
      g.fillStyle = "rgba(90,75,60,.35)";
      g.fillRect(wx - 11, wy + h + 6, w + 22, 4);
      pane(wx, wy, w, h, 2, "#efe7d8");
      const shut = r() < 0.18, shade = pick(["#2f5d50", "#3a5876", "#6b3f2a", "#6f7748"]);
      for (const s of [0, 1]) {
        const sw = shut ? w / 2 : 19, sx = shut ? wx + (s * w) / 2 : s ? wx + w + 2 : wx - sw - 2;
        g.fillStyle = shade;
        g.fillRect(sx, wy, sw, h);
        if (shut) {
          l.fillStyle = "#000";
          l.fillRect(sx, wy, sw, h);
        }
        g.strokeStyle = "rgba(0,0,0,.28)";
        g.lineWidth = 1.5;
        for (let q = wy + 5; q < wy + h - 2; q += 5) g.strokeRect(sx + 2, q, sw - 4, 0.1);
      }
      if (door) {
        g.strokeStyle = l.strokeStyle = "#15181d";
        g.lineWidth = l.lineWidth = 2;
        for (const k of [g, l]) {
          k.strokeRect(x + 14, y + 84, N - 28, 0.1);
          for (let q = x + 14; q <= x + N - 14; q += 7) k.strokeRect(q, y + 84, 0.1, 36);
        }
        g.fillStyle = "#8f877a";
        g.fillRect(x + 10, y + 118, N - 20, 7);
      }
      g.fillStyle = "rgba(120,100,80,.16)";
      g.fillRect(x, y + N - 3, N, 3);
    } else if (kind === "concrete") {
      // A flat with a wide door behind its balcony, and an awning on some of them.
      g.fillStyle = "rgba(20,24,30,.38)";
      g.fillRect(x, y + 14, N, 96);
      pane(x + 16, y + 30, 58, 82, 2, "#dcdcd8");
      pane(x + 88, y + 38, 26, 34, 1, "#dcdcd8");
      if (r() < 0.42) {
        const cloth = pick(["#3f6e4e", "#c0683a", "#b9a77c", "#5a6f8f"]), long = 26 + r() * 24;
        g.fillStyle = cloth;
        g.fillRect(x + 4, y + 14, N - 8, long);
        l.fillStyle = "rgba(0,0,0,.55)";
        l.fillRect(x + 4, y + 14, N - 8, long);
        g.fillStyle = "rgba(255,255,255,.22)";
        for (let q = x + 4; q < x + N - 8; q += 16) g.fillRect(q, y + 14, 8, long);
      }
      if (r() < 0.3) {
        g.fillStyle = "#e6e6e2";
        g.fillRect(x + 92, y + 82, 24, 15);
        g.strokeStyle = "#8c8c88";
        g.lineWidth = 1;
        g.strokeRect(x + 95, y + 85, 11, 9);
      }
      g.fillStyle = "#e4e3de";
      g.fillRect(x, y, N, 13);
      g.fillStyle = "rgba(0,0,0,.25)";
      g.fillRect(x, y + 13, N, 3);
    } else if (kind === "tower") {
      // Offices: three storeys in a field, their lights on by the floor.
      for (let b = 0; b < 3; b++) {
        const busy = r() < 0.3 ? 0.75 : lit * 0.42, wy = y + b * 42.6 + 9;
        for (let a = 0; a < 4; a++) {
          const wx = x + a * 32 + 5;
          g.fillStyle = pick(["#1c2734", "#253243", "#2f3d50"]);
          g.fillRect(wx, wy, 23, 24);
          if (r() < busy) {
            l.fillStyle = pick(["rgba(255,206,140,.62)", "rgba(255,226,190,.5)", "rgba(170,200,245,.42)", "rgba(255,214,150,.36)"]);
            l.fillRect(wx, wy, 23, 24);
          }
        }
      }
    } else {
      // Sheet metal: ribs, rust, and a strip of windows high up.
      for (let q = 0; q < N; q += 8) {
        g.fillStyle = q % 16 ? "rgba(255,255,255,.14)" : "rgba(0,0,0,.16)";
        g.fillRect(x + q, y, 4, N);
      }
      if (r() < 0.4) {
        const k = g.createLinearGradient(0, y, 0, y + N), rx = x + r() * 90;
        k.addColorStop(0, "rgba(120,60,25,.4)");
        k.addColorStop(1, "rgba(120,60,25,0)");
        g.fillStyle = k;
        g.fillRect(rx, y, 6 + r() * 22, N);
      }
      if (j % 4 === 0) pane(x + 12, y + 34, N - 24, 38, 4, "#565d66");
    }
  }
  const lights = painted(lc);
  return { map: painted(c), lights };
}

/** Eight shop fronts in a row, each 6 m wide and 3.4 m high: small places every neighbourhood has. */
export function shopsTexture(words: string[], seed = 5) {
  const W = 256, H = 150, { c, g } = canvas(8 * W, H), r = dice(seed);
  for (let i = 0; i < 8; i++) {
    const x = i * W, hue = [18, 205, 120, 345, 42, 265, 175, 8][i];
    g.fillStyle = `hsl(${hue} 32% 22%)`;
    g.fillRect(x, 0, W, H);
    // The sign over the window.
    g.fillStyle = `hsl(${hue} 55% ${i % 2 ? 30 : 16}%)`;
    g.fillRect(x + 6, 6, W - 12, 36);
    g.fillStyle = i % 2 ? "#fff6df" : `hsl(${(hue + 40) % 360} 95% 72%)`;
    g.font = "800 27px Arial, Helvetica, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.save();
    g.translate(x + W / 2, 25);
    g.scale(Math.min(1, (W - 30) / g.measureText(words[i % words.length]).width), 1);
    g.fillText(words[i % words.length], 0, 0);
    g.restore();
    // A window full of light and things, and a door.
    const glow = g.createLinearGradient(0, 50, 0, H);
    glow.addColorStop(0, "#ffe9b8");
    glow.addColorStop(1, "#c98b45");
    g.fillStyle = glow;
    g.fillRect(x + 14, 50, W - 90, H - 62);
    g.fillRect(x + W - 64, 50, 48, H - 54);
    for (let k = 0; k < 16; k++) {
      g.fillStyle = `hsla(${r() * 360} 45% ${20 + r() * 45}% / .75)`;
      const h = 8 + r() * 30;
      g.fillRect(x + 18 + r() * (W - 112), H - 14 - h - (k % 2) * 34, 6 + r() * 14, h);
    }
    g.fillStyle = "#1b1e24";
    g.fillRect(x + W - 72, 48, 6, H - 48);
    g.fillRect(x + 14 + (W - 90) / 2, 50, 4, H - 62);
    // An awning.
    for (let k = 0; k < 11; k++) {
      g.fillStyle = k % 2 ? "rgba(245,240,228,.95)" : `hsl(${hue} 55% 38%)`;
      g.fillRect(x + 8 + k * 22, 43, 22, 13 + (k % 2) * 3);
    }
  }
  return painted(c, true, false);
}

/** The side of a shipping container, in light grey: the tint of each one gives it its colour. */
export function containerTexture() {
  const { c, g } = canvas(256, 128), r = dice(9);
  g.fillStyle = "#e9ebed";
  g.fillRect(0, 0, 256, 128);
  for (let x = 6; x < 250; x += 10) {
    g.fillStyle = "rgba(0,0,0,.24)";
    g.fillRect(x, 8, 4, 112);
    g.fillStyle = "rgba(255,255,255,.5)";
    g.fillRect(x + 4, 8, 2, 112);
  }
  grime(g, 256, 128, r, 26, "80,45,20");
  g.strokeStyle = "rgba(0,0,0,.45)";
  g.lineWidth = 7;
  g.strokeRect(2, 2, 252, 124);
  g.fillStyle = "rgba(255,255,255,.85)";
  g.font = "900 26px Arial, Helvetica, sans-serif";
  g.fillText("SEALINE", 122, 44);
  return painted(c, false);
}

/** Curved clay tiles in rows, in light grey. One print is 2.4 m wide and high. */
export function tilesTexture() {
  const { c, g } = canvas(256, 256), r = dice(21);
  for (let j = 0; j < 8; j++) for (let i = 0; i < 12; i++) {
    const x = i * 21.33, y = j * 32, v = 150 + r() * 85, k = g.createLinearGradient(x, 0, x + 21.33, 0);
    k.addColorStop(0, `rgb(${v * 0.5},${v * 0.5},${v * 0.5})`);
    k.addColorStop(0.45, `rgb(${v},${v},${v})`);
    k.addColorStop(1, `rgb(${v * 0.55},${v * 0.55},${v * 0.55})`);
    g.fillStyle = k;
    g.fillRect(x, y, 21.4, 32);
    g.fillStyle = "rgba(0,0,0,.42)";
    g.fillRect(x, y + 28, 21.4, 4);
  }
  return painted(c);
}

/** A bunch of leaves with nothing in between, in light grey-green. `palm`: one long frond. */
export function leafTexture(kind: "round" | "needle" | "palm") {
  const { c, g } = canvas(256, 256), r = dice(31);
  g.clearRect(0, 0, 256, 256);
  const leaf = (x: number, y: number, a: number, long: number, wide: number, l: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = `hsl(${84 + r() * 24} ${20 + r() * 14}% ${l}%)`;
    g.beginPath();
    g.ellipse(0, 0, long, wide, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  if (kind === "palm") {
    // The stem runs along the middle, from the left.
    for (let i = 0; i < 60; i++) {
      const t = i / 60, x = 6 + t * 240, s = Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.12)) * 58 + 6;
      for (const q of [-1, 1]) leaf(x + s * 0.35, 128 + q * s * 0.5, q * 0.95, s * 0.62, 3.6, 42 + r() * 28);
    }
    g.fillStyle = "#8b8a4d";
    g.fillRect(0, 125, 250, 6);
  } else {
    const many = kind === "round" ? 760 : 620;
    for (let i = 0; i < many; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 108, shade = 34 + (i / many) * 34 + r() * 10;
      if (kind === "round") leaf(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, r() * Math.PI, 6 + r() * 5, 3 + r() * 2.6, shade);
      else leaf(128 + Math.cos(a) * d * 0.8, 128 + Math.sin(a) * d, Math.PI / 2 + (r() - 0.5) * 1.1, 13 + r() * 9, 2 + r() * 1.6, shade * 0.86);
    }
  }
  const t = painted(c, false);
  t.anisotropy = 4;
  return t;
}

/** A long wall the neighbourhood has painted: its own name in big letters, a ball, stars and waves. */
export function graffitiTexture(name: string, colour: string) {
  const W = 2048, H = 192, { c, g } = canvas(W, H), r = dice(name.length * 131 + 17);
  g.fillStyle = "#8b8d8d";
  g.fillRect(0, 0, W, H);
  grime(g, W, H, r, 120, "40,40,45");
  g.strokeStyle = "rgba(0,0,0,.25)";
  for (let x = 0; x < W; x += 128) g.strokeRect(x, 0, 0.5, H);
  const paint = ["#ff3d6e", "#ffc22e", "#21c7d9", "#7c4dff", "#4cd264", "#ff7a1a", "#f4f4f4", colour];
  const pick = () => paint[Math.floor(r() * paint.length)];
  g.lineCap = g.lineJoin = "round";
  for (let i = 0; i < 26; i++) {
    // Waves and tags in the background.
    g.strokeStyle = pick();
    g.globalAlpha = 0.35 + r() * 0.4;
    g.lineWidth = 4 + r() * 16;
    const x = r() * W, y = 40 + r() * 130, w = 60 + r() * 160;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 1; k < 5; k++) g.quadraticCurveTo(x + (k - 0.5) * (w / 4), y + (k % 2 ? -1 : 1) * (20 + r() * 40), x + (k * w) / 4, y + (r() - 0.5) * 24);
    g.stroke();
  }
  g.globalAlpha = 1;
  /** Fat letters with an outline, a second colour and a highlight. */
  const letters = (text: string, x: number, size: number, a: string, b: string) => {
    g.save();
    g.translate(x, 104);
    g.rotate((r() - 0.5) * 0.06);
    g.transform(1, 0, -0.16, 1, 0, 0);
    g.font = `900 ${size}px "Arial Black", Impact, Arial, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = size * 0.3;
    g.strokeStyle = "#101216";
    g.strokeText(text, 5, 5);
    g.lineWidth = size * 0.16;
    g.strokeStyle = "#ffffff";
    g.strokeText(text, 0, 0);
    const fill = g.createLinearGradient(0, -size / 2, 0, size / 2);
    fill.addColorStop(0, a);
    fill.addColorStop(1, b);
    g.fillStyle = fill;
    g.fillText(text, 0, 0);
    g.restore();
    return g.measureText(text).width;
  };
  const ball = (x: number, y: number, s: number) => {
    g.fillStyle = "#101216";
    g.beginPath();
    g.arc(x, y, s + 6, 0, 7);
    g.fill();
    g.fillStyle = "#f4f4f4";
    g.beginPath();
    g.arc(x, y, s, 0, 7);
    g.fill();
    g.fillStyle = "#101216";
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI * 2) / 5, q = k === 5 ? 0 : s * 0.78;
      g.beginPath();
      for (let i = 0; i < 5; i++) g.lineTo(x + Math.cos(a) * q + Math.cos((i * Math.PI * 2) / 5 + a) * s * 0.3, y + Math.sin(a) * q + Math.sin((i * Math.PI * 2) / 5 + a) * s * 0.3);
      g.fill();
    }
  };
  const star = (x: number, y: number, s: number) => {
    g.fillStyle = pick();
    g.strokeStyle = "#101216";
    g.lineWidth = 6;
    g.beginPath();
    for (let i = 0; i < 10; i++) g.lineTo(x + Math.sin((i * Math.PI) / 5) * s * (i % 2 ? 0.45 : 1), y - Math.cos((i * Math.PI) / 5) * s * (i % 2 ? 0.45 : 1));
    g.closePath();
    g.stroke();
    g.fill();
  };
  const size = Math.min(118, 900 / Math.max(4, name.length));
  letters(name, W * 0.235, size, "#ffd23e", "#ff4d6d");
  letters("STREET KINGS", W * 0.77, 78, "#58e0ff", "#6a5cff");
  ball(W * 0.475, 104, 62);
  for (const x of [0.03, 0.42, 0.53, 0.97]) star(W * x, 70 + r() * 60, 24 + r() * 14);
  return painted(c, false);
}
