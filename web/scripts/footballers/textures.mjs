// Texture work with ffmpeg (reads the avatars' TGA files, writes small WebP files).
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export function readRgb(file, size) {
  const b = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `scale=${size}:${size}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 });
  return { size, data: b, at: (x, y, c) => b[(Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))) * 3 + c] };
}

/** How opaque a picture is (0–1) at a place on it. */
export function readAlpha(file, size) {
  const b = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `scale=${size}:${size}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 1 << 28 });
  const px = (x) => Math.min(size - 1, Math.max(0, Math.floor(x * size)));
  return (u, v) => b[(px(v) * size + px(u)) * 4 + 3] / 255;
}

export async function toWebp(file, out, size, quality, filter = "") {
  await run("ffmpeg", ["-v", "error", "-y", "-i", file, "-vf", `scale=${size}:${size}:flags=lanczos${filter}`, "-c:v", "libwebp", "-quality", String(quality), "-compression_level", "6", out]);
}

export function rawToWebp(data, size, fmt, out, quality) {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", fmt, "-s", `${size}x${size}`, "-i", "-", "-c:v", "libwebp", "-quality", String(quality), "-compression_level", "6", out], { input: data });
}

/** Which way a normal map's green channel points: +1 = down the image (DirectX), −1 = up (OpenGL). */
export function greenDirection(file) {
  const m = readRgb(file, 1024);
  let s = 0;
  for (let y = 2; y < 1022; y += 2) for (let x = 2; x < 1022; x += 2) {
    const dRdy = m.at(x, y + 2, 0) - m.at(x, y - 2, 0), dGdx = m.at(x + 2, y, 1) - m.at(x - 2, y, 1);
    if (Math.abs(dRdy) < 30 && Math.abs(dGdx) < 30) s += Math.sign(dRdy * dGdx);
  }
  return Math.sign(s);
}
