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

`manifest.json`:

```json
{
  "model": "player.glb",
  "kitMaterial": "HighLimbs",
  "clips": { "idle": "idle", "walk": "walk", "run": "run" },
  "files": { "kick": "kick.fbx", "tackle": "tackle.fbx", "dive": "dive.fbx", "celebrate": "celebrate.fbx" },
  "diveTo": "right"
}
```

The fields:

- `model`: the rigged character file.
- `kitMaterial`: part of the name of the material that is painted in the team colour. Every other material gets the shorts colour.
- `clips`: animations already inside the model file, given by name.
- `files`: animations in separate files. The game uses seven of them: idle, walk, run, kick, tackle, dive (goalkeepers) and celebrate.
  - Any of them can be missing. A player without a kick animation keeps running, for example.
- `diveTo`: the direction the dive animation goes. The game mirrors it for the other side.

Animations are made "in place" automatically, because the match engine moves the players itself.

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
