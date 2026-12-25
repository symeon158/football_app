// Downloads the originals the footballers are built from — Microsoft Rocketbox, MIT licence — into a
// cache folder outside the project (about 530 MB; the textures are kept as much smaller PNG files).
//
//   node scripts/footballers/fetch.mjs <cache folder> [part of a file name …]
//
// Files that are already there are skipped. Needs ffmpeg. The Mixamo clips cannot be fetched by a
// script; docs/3D-PLAYERS.md says which ones to download.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

import { CLIPS } from "./clips.mjs";
import { HEADS } from "./heads.mjs";

/** One exact version of the library, so a rebuild always starts from the same files. */
const COMMIT = "0943055db6ec570bcef9f2c8b41c9e5467c808f9";
const LIBRARY = `https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/${COMMIT}/Assets`;

const [cache, ...only] = process.argv.slice(2);
if (!cache) throw new Error("usage: node scripts/footballers/fetch.mjs <cache folder> [part of a file name …]");
for (const d of ["src", "tex", "anim"]) mkdirSync(join(cache, d), { recursive: true });

const jobs = [];
for (const h of HEADS) {
  const avatar = `Avatars/${h.file.startsWith("Sports_") ? "Professions" : "Adults"}/${h.file}`;
  jobs.push({ from: `${avatar}/Export/${h.file}.fbx`, to: join("src", `${h.file}.fbx`) });
  // Loose hair has its own texture; short hair is part of the head's. The body comes from one avatar.
  const kinds = ["head_color", "head_normal", "opacity_color", ...(h.file === "Sports_Male_02" ? ["body_color", "body_normal"] : [])];
  for (const k of kinds) jobs.push({ from: `${avatar}/Textures/${h.tex}_${k}.tga`, to: join("tex", `${h.tex}_${k}.png`), optional: k === "opacity_color" });
}
for (const clip of new Set(CLIPS.map((c) => c.rocketbox).filter(Boolean))) {
  // Walking and running travel across the floor; everything else stays on its spot.
  const kind = /^m_(walk|run)_/.test(clip) || clip === "m_cheer_02" ? "xy" : "static";
  jobs.push({ from: `Animations/all_animations_max_motextr_${kind}/${clip}.max.fbx`, to: join("anim", `${clip}.fbx`) });
}

const todo = jobs.filter((j) => (!only.length || only.some((s) => j.to.includes(s))) && !existsSync(join(cache, j.to)));
console.log(`${todo.length} files to download, ${jobs.length - todo.length} skipped`);

async function get(job) {
  const r = await fetch(`${LIBRARY}/${job.from}`);
  if (r.status === 404 && job.optional) return console.log("–", job.to, "(this avatar has no loose hair)");
  if (!r.ok) throw new Error(`${job.from}: ${r.status}`);
  const out = join(cache, job.to), image = out.endsWith(".png"), part = image ? `${out}.part.tga` : `${out}.part`;
  writeFileSync(part, Buffer.from(await r.arrayBuffer()));
  if (image) {
    const png = `${out}.part.png`;
    await promisify(execFile)("ffmpeg", ["-v", "error", "-y", "-i", part, "-frames:v", "1", png]);
    rmSync(part);
    renameSync(png, out);
  } else renameSync(part, out); // complete files only: an interrupted download starts again
  console.log("✓", job.to);
}
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let j = todo.shift(); j; j = todo.shift()) await get(j);
}));
