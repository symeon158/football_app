/**
 * Football kits, painted by the game itself: a design in the team's colours (stripes, hoops, a
 * sash…), a crest, the "Football Legends" mark on the chest, and a name and number on every back.
 * All drawn into the body's texture layout, so nothing has to be downloaded. Browser-only.
 */
import * as THREE from "three";

export type Design = "plain" | "stripes" | "hoops" | "sash" | "halves" | "pinstripes" | "band" | "yoke";
export const DESIGNS: Design[] = ["stripes", "sash", "plain", "hoops", "yoke", "band", "halves", "pinstripes"];

export type Kit = {
  design: Design;
  shirt: string;
  /** Second colour: stripes, cuffs, collar. */
  second: string;
  shorts: string;
  socks: string;
  /** Name and number, and their outline. */
  ink: string;
  outline: string;
  /** Goalkeepers and the referee: long sleeves in this colour; gloves for goalkeepers. */
  sleeves: string | null;
  gloves: string | null;
};

/** A stable number from a name, so a team always wears the same design and a player keeps his face. */
export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  return Math.imul(h, 0x5bd1e995) >>> 0;
}

/** Brightness of a colour as the eye sees it, 0–1. */
export function brightness(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

const mixHex = (a: string, b: string, t: number) => {
  const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
  const m = (sh: number) => Math.round(((x >> sh) & 255) * (1 - t) + ((y >> sh) & 255) * t);
  return `#${((m(16) << 16) | (m(8) << 8) | m(0)).toString(16).padStart(6, "0")}`;
};

const WHITE = "#f5f7fa", DARK = "#10151f";

/**
 * Both teams' kits. The two outfield kits never share a design, and shorts differ (white at home,
 * dark away), so the sides can be told apart at a glance and without relying on colour alone.
 */
export function kitsFor(homeTeam: string, awayTeam: string, homeColor: string, awayColor: string) {
  const h = hash(homeTeam) % DESIGNS.length;
  let a = hash(awayTeam) % DESIGNS.length;
  if (a === h) a = (a + 3) % DESIGNS.length;
  const outfield = (design: Design, colour: string, home: boolean): Kit => {
    const second = home ? WHITE : DARK;
    return { design, shirt: colour, second, shorts: second, socks: colour, ink: "#ffffff", outline: home ? mixHex(colour, "#000000", 0.6) : DARK, sleeves: null, gloves: null };
  };
  const keeper = (colour: string): Kit => ({
    design: "yoke", shirt: colour, second: mixHex(colour, "#000000", 0.6), shorts: mixHex(colour, "#000000", 0.55), socks: colour,
    ink: DARK, outline: mixHex(colour, "#ffffff", 0.4), sleeves: mixHex(colour, "#000000", 0.6), gloves: WHITE,
  });
  return {
    home: outfield(DESIGNS[h], homeColor, true),
    away: outfield(DESIGNS[a], awayColor, false),
    homeKeeper: keeper("#e9d22b"),
    awayKeeper: keeper("#46c46a"),
    referee: { design: "plain", shirt: "#14161c", second: "#e6e94a", shorts: "#14161c", socks: "#14161c", ink: "#e6e94a", outline: DARK, sleeves: null, gloves: null } satisfies Kit,
  };
}

/* ------------------------------------------------------------------ drawing */

const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

const finish = (c: HTMLCanvasElement, colour = true) => {
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; // the body's texture coordinates start at the top left
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
};

/** Where things are in the body's texture (fractions of its size; the back is upside down). */
const FRONT = { x0: 0.355, x1: 0.645, neck: 0.49, hem: 0.81 };
const BACK = { x0: 0.355, x1: 0.645, neck: 0.455, hem: 0.108 };

/** Team crest: a shield with the club's initials. */
function crest(g: CanvasRenderingContext2D, x: number, y: number, s: number, kit: Kit, letters: string) {
  const fill = brightness(kit.shirt) > 0.55 ? mixHex(kit.shirt, "#000000", 0.62) : "#ffffff";
  const ink = brightness(kit.shirt) > 0.55 ? "#ffffff" : mixHex(kit.shirt, "#000000", 0.45);
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.moveTo(-s * 0.5, -s * 0.52);
  g.quadraticCurveTo(0, -s * 0.68, s * 0.5, -s * 0.52);
  g.lineTo(s * 0.5, s * 0.08);
  g.quadraticCurveTo(s * 0.46, s * 0.46, 0, s * 0.68);
  g.quadraticCurveTo(-s * 0.46, s * 0.46, -s * 0.5, s * 0.08);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = s * 0.07;
  g.strokeStyle = "#e8c04a";
  g.stroke();
  g.fillStyle = ink;
  g.font = `900 ${s * 0.46}px Arial, Helvetica, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(letters, 0, -s * 0.04, s * 0.8);
  g.restore();
}

/** Cloth has a pattern woven into it in its own colour, a different one for every club: seen only from close by. */
function weave(g: CanvasRenderingContext2D, size: number, kit: Kit, kind: number) {
  const s = Math.round(size / 40), tile = canvas(s, s), t = tile.getContext("2d")!;
  t.lineWidth = s * 0.16;
  t.strokeStyle = t.fillStyle = "#ffffff";
  t.beginPath();
  if (kind === 0) for (const y of [-0.5, 0, 0.5, 1]) { t.moveTo(-s * 0.1, (y + 0.05) * s); t.lineTo(s / 2, (y + 0.45) * s); t.lineTo(s * 1.1, (y + 0.05) * s); } // arrows
  else if (kind === 1) for (const x of [-1, -0.5, 0, 0.5, 1]) { t.moveTo(x * s, s * 1.05); t.lineTo((x + 1.05) * s, -s * 0.05); } // slanted lines
  else if (kind === 2) { t.moveTo(s / 2, s * 0.08); t.lineTo(s * 0.92, s / 2); t.lineTo(s / 2, s * 0.92); t.lineTo(s * 0.08, s / 2); t.closePath(); } // diamonds
  else for (const [x, y] of [[0.25, 0.25], [0.75, 0.75]]) { t.moveTo((x + 0.17) * s, y * s); t.arc(x * s, y * s, s * 0.17, 0, Math.PI * 2); } // dots
  if (kind === 3) t.fill();
  else t.stroke();
  g.save();
  g.globalAlpha = brightness(kit.shirt) > 0.6 ? 0.1 : 0.075;
  g.globalCompositeOperation = brightness(kit.shirt) > 0.6 ? "multiply" : "source-over";
  if (brightness(kit.shirt) > 0.6) { t.globalCompositeOperation = "source-in"; t.fillStyle = "#000000"; t.fillRect(0, 0, s, s); }
  g.fillStyle = g.createPattern(tile, "repeat")!;
  g.fillRect(0.355 * size, 0.1 * size, 0.29 * size, 0.72 * size);
  g.restore();
}

const initials = (team: string) => {
  const w = team.split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w[0][0] + w[1][0] : team.slice(0, 2)).toUpperCase();
};

/** Paints a whole kit (shirt, shorts, socks) into the body's texture layout. */
export function paintKit(kit: Kit, team: string, size = 1024, sponsor = true): THREE.CanvasTexture {
  const c = canvas(size, size);
  const g = c.getContext("2d")!;
  const rect = (x0: number, y0: number, x1: number, y1: number, colour: string) => {
    g.fillStyle = colour;
    g.fillRect(Math.min(x0, x1) * size, Math.min(y0, y1) * size, Math.abs(x1 - x0) * size, Math.abs(y1 - y0) * size);
  };
  // Shirt everywhere first; shorts and socks on top in their own areas.
  rect(0, 0, 1, 1, kit.shirt);
  const panels = [FRONT, BACK];
  const w = FRONT.x1 - FRONT.x0, kind = hash(team) % 4;
  /** A seam: a fine dark line with the light catching the edge next to it. */
  const seam = (x0: number, y0: number, x1: number, y1: number) => {
    const l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = ((y1 - y0) / l) * 0.0013, ny = (-(x1 - x0) / l) * 0.0013;
    for (const [o, style] of [[0, "rgba(0,0,0,.26)"], [1, "rgba(255,255,255,.14)"]] as const) {
      g.strokeStyle = style;
      g.lineWidth = size * 0.0012;
      g.beginPath();
      g.moveTo((x0 + nx * o) * size, (y0 + ny * o) * size);
      g.lineTo((x1 + nx * o) * size, (y1 + ny * o) * size);
      g.stroke();
    }
  };
  for (const p of panels) {
    const down = Math.sign(p.hem - p.neck); // towards the hem
    const y = (f: number) => p.neck + (p.hem - p.neck) * f;
    switch (kit.design) {
      case "stripes":
        for (let i = 0; i < 7; i += 2) rect(p.x0 + (w * i) / 7, y(-0.1), p.x0 + (w * (i + 1)) / 7, y(1.05), kit.second);
        break;
      case "pinstripes":
        for (let i = 1; i < 14; i++) rect(p.x0 + (w * i) / 14 - 0.0012, y(-0.1), p.x0 + (w * i) / 14 + 0.0012, y(1.05), kit.second);
        break;
      case "hoops":
        for (let i = 0; i < 3; i++) rect(p.x0 - 0.01, y(0.3 + i * 0.27), p.x1 + 0.01, y(0.42 + i * 0.27), kit.second);
        break;
      case "band":
        rect(p.x0 - 0.01, y(0.33), p.x1 + 0.01, y(0.52), kit.second);
        break;
      case "halves":
        rect(0.5, y(-0.1), p.x1 + 0.01, y(1.05), kit.second);
        break;
      case "sash": {
        g.fillStyle = kit.second;
        g.beginPath();
        const a = (f: number, x: number) => [x * size, y(f) * size] as const;
        g.moveTo(...a(0.05, p.x1));
        g.lineTo(...a(0.27, p.x1 + 0.01));
        g.lineTo(...a(1.0, p.x0 + 0.04));
        g.lineTo(...a(0.78, p.x0 - 0.01));
        g.closePath();
        g.fill();
        break;
      }
      case "yoke":
        rect(p.x0 - 0.02, y(-0.1), p.x1 + 0.02, y(0.17), kit.second);
        rect(p.x0 - 0.02, y(0.19), p.x1 + 0.02, y(0.205), kit.second);
        break;
    }
    // Hem and a fine side piping.
    rect(p.x0 - 0.01, y(1.0) - down * 0.008, p.x1 + 0.01, y(1.0) + down * 0.02, kit.design === "halves" ? kit.shirt : kit.second);
  }
  weave(g, size, kit, kind);
  for (const m of [0, 1]) {
    // Thin air panels down the sides, and the seams around them, over the shoulders and at the hems.
    const x = (u: number) => (m ? 1 - u : u);
    rect(x(0.286), 0.055, x(0.352), 0.3, mixHex(kit.shirt, "#000000", 0.13));
    for (const [a, b] of [[0.11, 0.3], [0.6, 0.805]]) seam(x(0.3555), a, x(0.3555), b);
    seam(x(0.36), 0.452, x(0.45), 0.452);
  }
  for (const p of panels) seam(p.x0, p.neck + (p.hem - p.neck) * 0.968, p.x1, p.neck + (p.hem - p.neck) * 0.968);
  // Collar: a ring around the neck opening.
  g.strokeStyle = kit.design === "yoke" ? kit.shirt : kit.second;
  g.lineWidth = size * 0.016;
  g.beginPath();
  g.ellipse(0.5 * size, 0.473 * size, 0.052 * size, 0.043 * size, 0, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = size * 0.0012;
  for (const [r, style] of [[0.0085, "rgba(0,0,0,.3)"], [-0.0085, "rgba(0,0,0,.2)"]] as const) {
    g.strokeStyle = style;
    g.beginPath();
    g.ellipse(0.5 * size, 0.473 * size, (0.052 + r) * size, (0.043 + r) * size, 0, 0, Math.PI * 2);
    g.stroke();
  }
  // Sleeves: cuffs on the outer edges, and a stripe down the shoulder.
  for (const m of [0, 1]) {
    const x = (u: number) => (m ? 1 - u : u);
    if (kit.design === "yoke") rect(x(0.262), 0.3, x(0.352), 0.61, kit.second);
    rect(x(0.262), 0.3, x(0.279), 0.61, kit.design === "yoke" ? kit.shirt : kit.second);
    rect(x(0.283), 0.3, x(0.287), 0.61, kit.design === "yoke" ? kit.shirt : kit.second);
    seam(x(0.2805), 0.3, x(0.2805), 0.61);
    if (sponsor) {
      // The competition's badge on the sleeve.
      g.fillStyle = "#0c1430";
      g.beginPath();
      g.arc(x(0.313) * size, 0.455 * size, 0.0125 * size, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "#e8c04a";
      g.lineWidth = size * 0.0016;
      g.stroke();
      g.fillStyle = "#e8c04a";
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5, r = (i % 2 ? 0.0034 : 0.0082) * size;
        g.lineTo(x(0.313) * size - Math.cos(a) * r * (m ? -1 : 1), 0.455 * size + Math.sin(a) * r);
      }
      g.fill();
    }
  }
  // Shorts with a side stripe and a hem.
  const accent = kit.shorts === kit.shirt ? kit.second : kit.shirt;
  for (const m of [0, 1]) {
    const x = (u: number) => (m ? 1 - u : u);
    rect(x(0), 0, x(0.32), 0.206, kit.shorts);
    rect(x(0.29), 0, x(0.318), 0.3, kit.shorts);
    rect(x(0.0), 0.194, x(0.275), 0.206, accent);
    // A stripe down the side in the shirt's colour, and stitching.
    rect(x(0.1), 0.004, x(0.126), 0.206, accent);
    rect(x(0.106), 0.004, x(0.11), 0.206, kit.shorts);
    seam(x(0), 0.1885, x(0.275), 0.1885);
    seam(x(0.13), 0.004, x(0.13), 0.19);
    // Socks: coloured, with two hoops at the turnover.
    rect(x(0), 0.31, x(0.262), 0.56, kit.socks);
    const ring = kit.socks === kit.shirt ? kit.second : kit.shirt;
    rect(x(0), 0.328, x(0.262), 0.346, ring);
    rect(x(0), 0.356, x(0.262), 0.364, ring);
  }
  // Crest (over the heart: the player's left) and the mark on the chest.
  if (sponsor) {
    crest(g, 0.553 * size, 0.585 * size, 0.034 * size, kit, initials(team));
    crest(g, 0.81 * size, 0.158 * size, 0.026 * size, kit, initials(team)); // and on the shorts
    g.save();
    g.textAlign = "center";
    g.textBaseline = "middle";
    const text = (s: string, x: number, y: number, px: number, squeeze = 1) => {
      g.save();
      g.translate(x * size, y * size);
      g.scale(squeeze, 1);
      g.font = `italic 900 ${px * size}px Arial, Helvetica, sans-serif`;
      g.lineWidth = px * size * 0.16;
      g.strokeStyle = kit.outline;
      g.lineJoin = "round";
      g.strokeText(s, 0, 0);
      g.fillStyle = kit.ink;
      g.fillText(s, 0, 0);
      g.restore();
    };
    text("FOOTBALL", 0.5, 0.645, 0.03, 0.92);
    text("LEGENDS", 0.5, 0.676, 0.034, 0.92);
    // A small maker's mark on the right of the chest: three gold bars.
    for (let i = 0; i < 3; i++) {
      g.save();
      g.translate((0.44 + i * 0.0075) * size, 0.585 * size);
      g.transform(1, 0, -0.45, 1, 0, 0);
      g.fillStyle = kit.ink;
      g.fillRect(-0.0022 * size, -0.011 * size * (0.6 + i * 0.25), 0.0045 * size, 0.022 * size * (0.6 + i * 0.25));
      g.restore();
    }
    g.restore();
  }
  return finish(c);
}

/** Cells of the printed names and numbers: 4 across, 3 down. */
export const PRINT = { cols: 4, rows: 3, x0: 0.375, x1: 0.625, top: 0.425, bottom: 0.15 } as const;

/**
 * Names and numbers for a whole team in one texture: red = letters, green = their outline (the
 * shader colours them, so they stay crisp at the edges).
 */
export function paintPrints(players: { name: string; number: number }[], size = 1024): THREE.CanvasTexture {
  const c = canvas(size, size);
  const g = c.getContext("2d")!;
  g.fillStyle = "#000000";
  g.fillRect(0, 0, size, size);
  const cw = size / PRINT.cols, ch = size / PRINT.rows;
  g.textAlign = "center";
  g.lineJoin = "round";
  players.slice(0, PRINT.cols * PRINT.rows).forEach((p, i) => {
    const x = ((i % PRINT.cols) + 0.5) * cw, y = Math.floor(i / PRINT.cols) * ch;
    const name = (p.name.trim().split(/\s+/).pop() ?? "").toUpperCase();
    const draw = (s: string, base: number, px: number, room: number) => {
      g.font = `900 ${px}px Arial, Helvetica, sans-serif`;
      const w = g.measureText(s).width;
      g.save();
      g.beginPath();
      g.rect(x - cw / 2, y, cw, ch);
      g.clip();
      g.translate(x, y + base);
      g.scale(Math.min(1, room / w), 1);
      g.lineWidth = px * 0.13;
      g.strokeStyle = "#00ff00";
      g.strokeText(s, 0, 0);
      g.fillStyle = "#ffff00";
      g.fillText(s, 0, 0);
      g.restore();
    };
    draw(name, ch * 0.195, ch * 0.125, cw * 0.78);
    if (p.number > 0) draw(String(p.number), ch * 0.87, ch * 0.72, cw * 0.8);
  });
  return finish(c, false);
}
