# Professional 3D players

The 3D match can draw every player with a professional rigged model and motion-captured animations.
If none is installed, the built-in players are used, so nothing breaks.

Model files are **not stored in git**, because they are licensed assets. `web/public/models/players/` is ignored.
Put the files in that folder on each machine. For production, see "Going live" below.

## Folder layout

```
web/public/models/players/
  manifest.json      settings (below)
  player.glb         the rigged character (GLB / glTF, Mixamo-style skeleton)
  kick.fbx           extra animations (optional, any of them)
  tackle.fbx
  dive.fbx
  celebrate.fbx
```

`manifest.json` (each action can have several variants; players rotate between them):

```json
{
  "model": "player.glb",
  "kitMaterial": "HighLimbs",
  "diveTo": "right",
  "animations": {
    "run":  [{ "clip": "run" }],
    "pass": [{ "file": "Soccer Pass.fbx", "contact": 0.43 }, { "file": "Kick Soccerball.fbx", "contact": 0.23 }]
  }
}
```

The fields:

- `model`: the rigged character file.
- `kitMaterial`: part of the name of the material that is painted in the team colour.
- `diveTo`: the direction of the dive animation; it is mirrored for the other side.
- `clip`: an animation inside the model file.
- `file`: a separate animation file.
- `contact`: the second at which the foot, head or hands meet the ball. The game lines this moment up exactly with the ball, so measure it for every kick, header, dive and catch (see below).

Actions (all optional):

| Action | When it plays |
|---|---|
| idle, walk, run | standing, walking, running |
| dribble | running with the ball |
| jogBack, strafe, diagonal | defenders moving while watching the ball (the clips go back-right, left and forward-left; they are mirrored for the other direction) |
| pass, chip, shot, penalty | kicks |
| header, volley | headers and bicycle kicks from crosses |
| keeperKick | goalkeeper clearances |
| receive | controlling a pass while standing |
| tackle | sliding tackles |
| fall, getUp | a player knocked over by a tackle |
| dive, catch | goalkeeper saves |
| celebrate | goal celebrations (*not installed yet*) |

Animations are made "in place" automatically, because the match engine moves the players.

### Measuring contact times

Run `node scripts/anim-timing.mjs "Soccer Pass.fbx" …` from `web/`. It samples each animation and reports:

- the moment of peak foot speed for kicks;
- peak head speed for headers;
- peak sideways hip speed for dives.

## Prototype (local only)

The local prototype uses the free "X Bot" Mixamo character from the three.js examples, with idle, walk and run.

## Adding Mixamo animations (free)

1. Sign in at https://www.mixamo.com with an Adobe account.
2. **Animations** tab: search for each animation you want. Suggestions:
   - kick: "Soccer Pass" or "Strike Forward Jog"
   - tackle: "Soccer Tackle"
   - dive: "Goalkeeper Diving Save"
   - celebrate: "Victory" or "Cheering"
3. For each one:
   - tick **In Place** if the option is shown;
   - click **Download** and choose Format **FBX Binary**, Skin **Without Skin**, 30 fps;
   - save it as `kick.fbx`, `tackle.fbx`, `dive.fbx` or `celebrate.fbx` in the folder.
4. Add the files to `"files"` in `manifest.json` and reload the match.

## Using a bought or commissioned model

- **Format:** export GLB with the skeleton.
  - A Mixamo-compatible bone naming (`mixamorig:Hips` …) lets the Mixamo animations above work unchanged.
  - Characters uploaded to Mixamo get this skeleton automatically.
- **Size:** keep it under about 15k triangles and about 2k textures, because 22 players run in a browser.
- **Kit:** give the shirt and shorts their own material, and set `kitMaterial` to part of the shirt material's name.
- **Licence:** it must allow commercial, real-time and **web** use. Model files are downloaded by the browser, so the licence has to allow that.

## Going live

The folder is not in git, so production needs the files delivered separately. Choose one when the final assets are bought:

- Commit them, if the licence allows the files to be in the repository.
- Host them on Supabase Storage or a CDN and point `RIG_DIR` in `web/src/components/match/arena/rig.ts` there.
