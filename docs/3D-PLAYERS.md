# The 3D footballers

The 3D match shows realistic footballers: 16 different faces, team kits with crest, sponsor, name and
number, and motion-captured movement. They ship with the game in `web/public/models/footballers/`
(about 3.4 MB), so the live site and every computer show the same players. Nothing has to be installed.

What a picture of the match costs on strong and weak devices is in [visual-baseline.md](visual-baseline.md).

## Sources and licences

| What | Source | Licence |
|---|---|---|
| Body, heads, textures, walking, running, standing, celebrating | [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) | MIT: free, also in products that are sold, as long as the licence text goes with it (`LICENSE.txt` in the folder) |
| Kicks, headers, tackles, saves, side and back steps | [Mixamo](https://www.mixamo.com) | Royalty-free in commercial games according to [Adobe's FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html); the original files may not be passed on |
| The code that unpacks the shapes (`lib/match3d/meshopt.ts`) | [meshoptimizer](https://github.com/zeux/meshoptimizer) | MIT: the licence text stands at the top of the file |
| Kits, crest, boards, grass, crowd, ball, sound | Made by the game itself | — |

The original Mixamo files therefore stay out of git: `web/public/models/players/` is ignored, and only a
rebuild of the movements needs it. The game never loads that folder.

## What is in the folder

- `squad.json`: the list of contents, and a version (a fingerprint of the other files). Browsers check
  only this file on every visit and keep the rest until the version changes.
- `squad.bin`: the body and the heads, packed. Every shape is there three times: in full, and with about 35 %
  and 13 % of the triangles for people further away. The points of a face also say how much they move with
  the jaw, the corners of the mouth and the eyebrows.
- `motion.bin`: 43 movements on the game's own 22-bone skeleton.
- `*.webp`: skin, face and hair textures, and the folds of the cloth.

## Where the code is

| File (in `web/src/`) | Does |
|---|---|
| `lib/match3d/director.ts` | Decides who runs where and when the ball is struck (never the result: that is the server's) |
| `lib/match3d/playback.ts` | Feeds the match events to the director: line-up, kick-off, scenes, pace, no spoilers |
| `lib/match3d/footballer.ts` | Turns "runs, kicks, dives" into a full-body pose: blended steps, planted feet, foot meets ball, eyes on the play, what the face shows; also sweat, grass stains and how far cloth and hair lag behind (`wear`) |
| `lib/match3d/motion.ts` | Skeleton, blending of movements, leg placement; one movement hands its momentum over to the next (`HandOver`, `Follow`); a foot rolls up onto its toes when the leg gets too short (`rollUp`) |
| `lib/match3d/meshopt.ts` | Unpacks `squad.bin` in plain JavaScript (the site's security rules allow no WebAssembly) |
| `components/match/arena/squad.ts` | Loads this folder |
| `components/match/arena/people.ts` | The players on the pitch: who has which face, and which of the three shapes is enough for their size in the picture |
| `components/match/arena/looks.ts` | What they are made of: skin, eyes, mouth, hair, fluttering cloth, slim and strong builds, sweat and stains |
| `components/match/arena/kits.ts` | Paints the kits: colours, crest, sponsor, seams, woven pattern, names and numbers |
| `components/match/arena/grass.ts` | The pitch: mown bands, wear, lines, single blades near the camera, the rings under the players |
| `components/match/arena/shade.ts` | Everybody's shadows on the grass, one for each floodlight |
| `components/match/arena/stadium.ts`, `crowd.ts`, `extras.ts` | Goals, stands, boards, fans and flags, ball, name tag, confetti |
| `components/match/arena/light.ts`, `lens.ts` | Floodlights, reflections and the TV picture: glow, colours, a background out of focus |
| `components/match/arena/cameras.ts` | The TV cameras: line-up, kick-off, main stand, celebration, replays |
| `components/match/arena/show.ts` | Puts it together and picks the quality |
| `components/match/arena/arena-3d.tsx` | The React component with the TV graphics |

## Quality levels

`show.ts` starts with a level that suits the graphics card and steps down once if the picture is not smooth.

| Level | Picture |
|---|---|
| 3 | everything: glow, colour grading, a background out of focus in close-ups, thick grass near the camera |
| 2 | no picture effects and less grass; people throw shadows on each other only in close-ups; simpler shapes from closer by |
| 1 | shadows on the grass only, no single blades, half the crowd |
| 0 | for computers without a graphics card (and the automated tests): round spots instead of shadows, no reflections, a small crowd |

## Rebuilding the files

Only needed to change a face, the kit cut or a movement. You need Node, ffmpeg and the project's own
packages (`npm install`; `meshoptimizer` packs the shapes). Run from `web/`, with a cache folder outside
the project:

```
node scripts/footballers/fetch.mjs C:/temp/rocketbox      # downloads the originals (about 530 MB)
node scripts/footballers/build.mjs C:/temp/rocketbox      # or only: meshes | textures | motion
```

`motion` also needs the Mixamo files named in `scripts/footballers/clips.mjs`. Download each one from
Mixamo as FBX Binary, 30 fps, without skin, and save it under that name in `web/public/models/players/`.

- **Another face:** add a line to `heads.mjs` (the Rocketbox avatar and its texture prefix) and build
  `meshes textures`.
- **Another movement:** add a line to `clips.mjs`. For kicks, headers and saves, `contact` is the second at
  which the foot, head or hands meet the ball. Then build `motion` and use the name in `footballer.ts`.
- `npx vitest run src/lib/match3d` checks the result: no sliding or sinking feet, no snapping joints, the
  foot is at the ball when it is struck, and `squad.bin` unpacks to the same bytes as with the original library.
