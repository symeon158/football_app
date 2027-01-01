/**
 * Cuts the match sounds out of free recordings (see public/sounds/LICENSE.txt):
 *
 *   node scripts/sounds/make.mjs <folder with <freesound id>.mp3> [out = public/sounds]
 *
 * Needs ffmpeg. The crowd and the whistles become mp3; the knocks (kicks, post, net, …) stay
 * plain wav, because an mp3 begins with a few hundredths of silence and a kick must not be late.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [from, out = "public/sounds"] = process.argv.slice(2);
if (!from) throw new Error("Where are the recordings?");
mkdirSync(out, { recursive: true });

const RATE = 44100, KNOCK_RATE = 24000;

/** A piece of a recording as one Float32Array per channel. */
function cut(id, at, seconds, { channels = 1, rate = RATE, filter = "anull" } = {}) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", join(from, `${id}.mp3`), "-af", `${filter},atrim=${at}:${at + seconds}`, "-ac", String(channels), "-ar", String(rate), "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length - (raw.length % (4 * channels))));
  return Array.from({ length: channels }, (_, c) => all.filter((_, i) => i % channels === c));
}
const rms = (x) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const gain = (sound, g) => sound.map((x) => x.map((v) => v * g));
/** Fades in and out (seconds), round at both ends. */
const fade = (sound, rate, into, outof) => sound.map((x) => x.map((v, i) => v * Math.sin((Math.PI / 2) * Math.min(1, i / (into * rate))) * Math.sin((Math.PI / 2) * Math.min(1, (x.length - 1 - i) / (outof * rate))) ** 2));
/** So loud on average (dB), but never over the top. */
function level(sound, db, top = -1.5) {
  const g = 10 ** (db / 20) / Math.max(...sound.map(rms)), limit = 10 ** (top / 20);
  return gain(sound, Math.min(g, limit / Math.max(...sound.map(peak))));
}
const topAt = (sound, db) => gain(sound, 10 ** (db / 20) / Math.max(...sound.map(peak)));

/** Takes most of the ups and downs out of a crowd: what is left sounds the same all the time, so nobody hears it start again. */
function even(sound, rate, amount) {
  const step = Math.round(rate / 20), half = 14, n = Math.ceil(sound[0].length / step);
  const power = Array.from({ length: n }, (_, b) => sound.reduce((s, x) => s + rms(x.subarray(b * step, (b + 1) * step)) ** 2, 0));
  const smooth = power.map((_, b) => { let s = 0, w = 0; for (let d = -half; d <= half; d++) if (power[b + d] !== undefined) { const k = Math.cos((d / (half + 1)) * (Math.PI / 2)) ** 2; s += power[b + d] * k; w += k; } return Math.sqrt(s / w); });
  const mean = smooth.reduce((a, b) => a + b, 0) / n, g = smooth.map((s) => (mean / s) ** amount);
  return sound.map((x) => x.map((v, i) => { const p = i / step - 0.5, b = Math.max(0, Math.min(n - 2, Math.floor(p))), f = Math.max(0, Math.min(1, p - b)); return v * (g[b] * (1 - f) + g[b + 1] * f); }));
}
/** One after the other, the end of the first going over into the start of the second. */
const join2 = (a, b, n) => a.map((x, c) => {
  const y = b[c], r = new Float32Array(x.length + y.length - n);
  r.set(x);
  for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * (Math.PI / 2); r[x.length - n + i] = x[x.length - n + i] * Math.cos(t) + y[i] * Math.sin(t); }
  r.set(y.subarray(n), x.length);
  return r;
});

const report = [];
function mp3(name, sound, kbit) {
  const n = sound[0].length, c = sound.length, b = new Float32Array(n * c);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) b[i * c + k] = sound[k][i];
  const data = execFileSync("ffmpeg", ["-v", "error", "-f", "f32le", "-ar", String(RATE), "-ac", String(c), "-i", "-", "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", `${kbit}k`, "-f", "mp3", "-"], { input: Buffer.from(b.buffer), maxBuffer: 1 << 28 });
  writeFileSync(join(out, `${name}.mp3`), data);
  report.push({ name, seconds: +(n / RATE).toFixed(2), kB: +(data.length / 1024).toFixed(1), rms: +(20 * Math.log10(Math.max(...sound.map(rms)))).toFixed(1), peak: +(20 * Math.log10(Math.max(...sound.map(peak)))).toFixed(1) });
}
function wav(name, [x]) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(KNOCK_RATE, 24); b.writeUInt32LE(KNOCK_RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  writeFileSync(join(out, `${name}.wav`), b);
  report.push({ name, seconds: +(x.length / KNOCK_RATE).toFixed(2), kB: +(b.length / 1024).toFixed(1), rms: +(20 * Math.log10(rms(x))).toFixed(1), peak: +(20 * Math.log10(peak(x))).toFixed(1) });
}

// ---- The crowd between events: two calm stretches without songs, drums or whistles, made into a ring.
// Softer at the top: a stand some way off, not in your ear.
{
  const far = { channels: 2, filter: "highpass=f=90,treble=g=-5:f=3000,lowpass=f=6500" }, over = Math.round(2.5 * RATE);
  const one = even(cut(829454, 274, 22, far), RATE, 0.85), two = even(cut(829454, 297.8, 14.5, far), RATE, 0.85);
  const same = level(two, 20 * Math.log10(Math.max(...one.map(rms))), 0);
  // First the second piece's end into the first's start, then the whole goes round without a seam.
  const line = join2(join2(one, same, over), one.map((x) => x.subarray(0, over)), over), round = line[0].length - over;
  // Half a second more on either side: wherever a browser's mp3 decoder begins, the ring is whole (see sound.ts).
  const extra = RATE;
  const ring = line.map((x) => { const r = new Float32Array(round + extra); for (let i = 0; i < r.length; i++) r[i] = x[over + ((i + round - over) % round)]; return r; });
  mp3("crowd", level(ring, -24), 80);
  console.log("crowd: one round is", (round / RATE).toFixed(4), "s");
}

// ---- What the crowd does. (Goal: from the moment it breaks out.)
const near = { channels: 2, filter: "highpass=f=80,treble=g=-3:f=4000,lowpass=f=9000" };
mp3("goal-1", level(fade(cut(829455, 0.75, 9.5, near), RATE, 0.12, 5), -17), 80);
mp3("goal-2", level(fade(cut(829455, 59.4, 8, near), RATE, 0.12, 4), -17), 80);
mp3("ooh", level(fade(cut(494362, 2.8, 3.4, near), RATE, 0.25, 1.9), -20), 64);
mp3("applause", level(fade(cut(397434, 10, 3.7, near), RATE, 0.35, 2.4), -22), 64);

// ---- The whistle: one real one. The long one is the same breath, held.
{
  const soft = { filter: "highpass=f=700,lowpass=f=7000,treble=g=-4:f=4500" };
  const [x] = cut(218318, 0.06, 1.1, soft);
  const a = Math.round(0.34 * RATE), n = Math.round(0.03 * RATE), back = Math.round(0.2 * RATE);
  // Where in the breath does it go on as if nothing had happened? (The tone and the pea have to meet.)
  let best = -2, lag = 0;
  for (let d = back; d < back + 0.05 * RATE; d++) {
    let s = 0, p = 0, q = 0;
    for (let i = 0; i < n; i++) { const u = x[a + i], v = x[a - d + i]; s += u * v; p += u * u; q += v * v; }
    if (s / Math.sqrt(p * q) > best) { best = s / Math.sqrt(p * q); lag = d; }
  }
  const held = (times) => { let r = [x.slice(0, a + n)]; for (let t = 0; t < times; t++) r = join2Linear(r, [x.slice(a - lag, t === times - 1 ? x.length : a + n)], n); return r; };
  const short = fade([x], RATE, 0.004, 0.6);
  mp3("whistle", topAt(short, -4), 64);
  const pause = Math.round(0.62 * RATE), long = fade(held(4), RATE, 0.004, 0.6)[0], both = new Float32Array(pause + long.length);
  both.set(short[0]);
  for (let i = 0; i < long.length; i++) both[pause + i] += long[i];
  mp3("whistle-long", topAt([both], -4), 64);
  console.log("whistle: the breath meets itself with", best.toFixed(3), "after", (lag / RATE).toFixed(3), "s");
}
/** For two pieces of the same tone in step: straight, not round, or it gets louder in between. */
function join2Linear(a, b, n) {
  return a.map((x, c) => { const y = b[c], r = new Float32Array(x.length + y.length - n); r.set(x); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; r[x.length - n + i] = x[x.length - n + i] * (1 - t) + y[i] * t; } r.set(y.subarray(n), x.length); return r; });
}

// ---- Knocks. Each begins with the knock itself.
function knock(name, id, at, seconds, { top = -4, from: start = 0.18, filter = "highpass=f=60,lowpass=f=5000", tail = seconds * 0.7 } = {}) {
  const [x] = cut(id, at, seconds + 0.12, { rate: KNOCK_RATE, filter }), loud = peak(x) * start, first = Math.max(0, x.findIndex((v) => Math.abs(v) > loud) - 24);
  wav(name, topAt(fade([x.slice(first, first + Math.round(seconds * KNOCK_RATE))], KNOCK_RATE, 0.0008, tail), top));
}
knock("kick-1", 555042, 0.072, 0.16, { from: 0.5 });
knock("kick-2", 261267, 0.05, 0.16);
knock("kick-3", 418552, 0.8, 0.18);
knock("kick-4", 813402, 0.56, 0.2);
knock("wall", 543167, 0.86, 0.3, { filter: "highpass=f=60,lowpass=f=2500" });
knock("post", 336000, 0.02, 0.42, { filter: "highpass=f=120,lowpass=f=5000", tail: 0.38 });
knock("glove", 164536, 0.24, 0.2, { filter: "highpass=f=60,lowpass=f=3500" });
knock("net", 518048, 1.6, 0.3, { filter: "highpass=f=200,lowpass=f=7000", tail: 0.2 });
console.table(report);
console.log("all together", report.reduce((s, r) => s + r.kB, 0).toFixed(0), "kB");
