# The 3D footballers

The 3D match shows realistic footballers: 16 different faces, team kits with crest, sponsor, name and
number, and motion-captured movement. They ship with the game in `web/public/models/footballers/`
(about 4 MB), so the live site and every computer show the same players. Nothing has to be installed.

## Sources and licences

| What | Source | Licence |
|---|---|---|
| Body, heads, textures, walking, running, standing, celebrating | [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) | MIT: free, also in products that are sold, as long as the licence text goes with it (`LICENSE.txt` in the folder) |
| Kicks, headers, tackles, saves, side and back steps | [Mixamo](https://www.mixamo.com) | Royalty-free in commercial games according to [Adobe's FAQ](https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html); the original files may not be passed on |
| Kits, crest, boards, grass, crowd, ball, sound | Made by the game itself | — |

The original Mixamo files therefore stay out of git: `web/public/models/players/` is ignored, and only a
rebuild of the movements needs it. The game never loads that folder.

## What is in the folder

- `squad.json`: the list of contents, and a version (a fingerprint of the other files). Browsers check
  only this file on every visit and keep the rest until the version changes.
- `squad.bin`: the body and the heads.
- `motion.bin`: 43 movements on the game's own 22-bone skeleton.
- `*.webp`: skin, face and hair textures.

## Where the code is

| File (in `web/src/`) | Does |
|---|---|
| `lib/match3d/director.ts` | Decides who runs where and when the ball is struck (never the result: that is the server's) |
| `lib/match3d/playback.ts` | Feeds the match events to the director: line-up, kick-off, scenes, pace, no spoilers |
| `lib/match3d/footballer.ts` | Turns "runs, kicks, dives" into a full-body pose: blended steps, planted feet, foot meets ball |
| `lib/match3d/motion.ts` | Skeleton, blending of movements, leg placement |
| `components/match/arena/squad.ts` | Loads this folder |
| `components/match/arena/people.ts`, `kits.ts` | The players on the pitch: faces, hair, cloth, kits |
| `components/match/arena/stadium.ts`, `crowd.ts`, `light.ts`, `extras.ts` | Ground, stands, fans, light and picture, ball, name tag, confetti |
| `components/match/arena/cameras.ts` | The TV cameras: line-up, kick-off, main stand, celebration, replays |
| `components/match/arena/show.ts` | Puts it together and picks the quality |
| `components/match/arena/arena-3d.tsx` | The React component with the TV graphics |

## Quality levels

`show.ts` starts with a level that suits the graphics card and steps down once if the picture is not smooth.

| Level | Picture |
|---|---|
| 3 | everything: glow, colour grading, blurred backgrounds, soft shadows |
| 2 | no picture effects |
| 1 | no shadows |
| 0 | for computers without a graphics card (and the automated tests) |

## Rebuilding the files

Only needed to change a face, the kit cut or a movement. You need Node and ffmpeg. Run from `web/`, with a
cache folder outside the project:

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
- `npx vitest run src/lib/match3d` checks the result: no sliding or sinking feet, no snapping joints, and
  the foot is at the ball when it is struck.
