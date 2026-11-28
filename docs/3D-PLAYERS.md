# Professional 3D players

The 3D match can draw every player with professional rigged characters and motion-captured animations.
If none is installed, the built-in players are used, so nothing breaks.

Model files are **not stored in git**, because they are licensed assets. `web/public/models/players/` is ignored.
Put the files in that folder on each machine. For production, see "Going live" below.

## Folder layout

```
web/public/models/players/
  manifest.json        settings (below)
  Striker.fbx          one or more rigged characters (FBX with skin, or GLB), Mixamo skeleton
  Defender.fbx
  Soccer Pass.fbx      animations (FBX "without skin", or GLB)
  …
```

## manifest.json

Each action can have several variants; players rotate between them. Players are spread across the characters for variety.

```json
{
  "models": [
    { "file": "Striker.fbx" },
    { "file": "Defender.fbx", "kitMaterial": "Top" }
  ],
  "diveTo": "right",
  "animations": {
    "run":  [{ "clip": "run" }],
    "pass": [{ "file": "Soccer Pass.fbx", "contact": 0.43 }, { "file": "Kick Soccerball.fbx", "contact": 0.23 }]
  }
}
```

The fields:

- `models`: the characters.
  - By default, real characters get a **team kit painted over their clothes**: shirt with short sleeves, shorts and socks, worked out from the T-pose (see `kit.ts`). Faces, skin, hair and boots stay as they are, and the fabric shading is kept.
  - `kitMaterial` (optional): instead of painting, recolour the material whose name contains this text, for example a separate shirt material.
  - `autoKit: false`: keep the character exactly as it is.
  - `tintOthers: true` also paints the remaining materials. This is only for plain mannequins.
  - `animationsOnly: true`: the file only lends its animations (for example run and walk) and does not appear on the pitch.
  - Every player also stands on a ring in the team colour, so the sides are always clear.
  - Character materials are made matte (cloth and skin, not glossy plastic).
- `diveTo`: the direction of the dive animation; it is mirrored for the other side.
- `clip`: an animation inside a model file, taken from whichever character has it.
- `file`: a separate animation file.
- `contact`: the second at which the foot, head or hands meet the ball. The game lines this moment up exactly with the ball (see "Measuring contact times").

Every animation is retargeted to each character's own skeleton, so characters with different rest poses all work. Animations are also made "in place", because the match engine moves the players.

### Actions

All actions are optional.

| Action | When it plays |
|---|---|
| idle, walk, run | standing, walking, running |
| dribble | running with the ball |
| jogBack, strafe, diagonal | defenders moving while watching the ball (the clips go back-right, left and forward-left; they are mirrored for the other direction) |
| pass, chip, shot, penalty | kicks |
| header | headers from crosses |
| keeperKick | goalkeeper clearances |
| receive | controlling a pass while standing |
| tackle | sliding tackles |
| dive, catch | goalkeeper saves |
| celebrate | goal celebrations (*not installed yet*) |

### Measuring contact times

Run `node scripts/anim-timing.mjs "Soccer Pass.fbx" …` from `web/`. It samples each animation and reports:

- the moment of peak foot speed for kicks;
- peak head speed for headers;
- peak sideways hip speed for dives.

## Real human characters from Mixamo (free)

1. Sign in at https://www.mixamo.com with an Adobe account.
2. Open the **Characters** tab and pick 2–4 realistic people **wearing a T-shirt and shorts** (or sportswear).
   - The team kit is painted onto the shirt, shorts and socks areas, so long trousers or dresses end up with coloured bands instead of a kit.
   - Make sure the character has a body (it shows in the preview): a file of about 1 MB or less with no textures is an animation, not a character.
3. Download each character:
   - Format **FBX Binary (.fbx)**
   - Pose **T-pose**
   - this includes the skin and textures.
4. Save each one in `web/public/models/players/` with a simple name, for example `Striker.fbx`.
5. List them under `"models"` in `manifest.json`, keep `{ "file": "player.glb", "animationsOnly": true }` for the run and walk animations, and reload the match with Ctrl+F5.

Textures embedded in model files are read from in-page `blob:` URLs, which the Content Security Policy allows (`connect-src` in `next.config.ts`).

## Adding Mixamo animations (free)

1. On the **Animations** tab, search for each animation you want.
2. For each one:
   - tick **In Place** if the option is shown;
   - click **Download** and choose Format **FBX Binary**, Skin **Without Skin**, 30 fps.
3. Add the files under `"animations"` in `manifest.json`.

## Using a bought or commissioned model

- **Format:** GLB or FBX with the skeleton.
  - A Mixamo-compatible bone naming (`mixamorig:Hips` …) lets the Mixamo animations work unchanged.
  - Characters uploaded to Mixamo get this skeleton automatically.
- **Size:** keep it under about 15k triangles and about 2k textures, because 22 players run in a browser.
- **Kit:** give the shirt its own material and set `kitMaterial` to part of its name.
- **Licence:** it must allow commercial, real-time and **web** use. Model files are downloaded by the browser, so the licence has to allow that.

## Going live

The folder is not in git, so production needs the files delivered separately. Choose one when the final assets are chosen:

- Commit them, if the licence allows the files to be in the repository.
- Host them on Supabase Storage or a CDN and point `RIG_DIR` in `web/src/components/match/arena/rig.ts` there.
