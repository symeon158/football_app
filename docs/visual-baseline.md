# The 3D match: measured before and after (26 December 2026)

What one picture of the 3D match cost before the work on light, footballers and movement, and what it
costs now.

| Picture | Shows |
|---|---|
| [line-up.jpg](screenshots/line-up.jpg), [footballers.jpg](screenshots/footballers.jpg) | Faces, hair, kits and the background out of focus |
| [match.jpg](screenshots/match.jpg), [stadium.jpg](screenshots/stadium.jpg) | The same moments of the same match, before and after |
| [turn.jpg](screenshots/turn.jpg) | A sharp turn, picture by picture (upper two rows before, lower two after) |
| [real-page.jpg](screenshots/real-page.jpg) | The real page on a desktop, before and after |
| [real-phone.jpg](screenshots/real-phone.jpg), [phone.jpg](screenshots/phone.jpg) | The real page played by touch, and three moments at a phone's size |
| [levels.jpg](screenshots/levels.jpg) | The four quality levels |

## In short

| | Before | After |
|---|---|---|
| Weak laptop chip (Intel UHD), live play | 21–24 ms a picture | 14–18 ms (22–33 % less) |
| The same chip, picture as on a phone | 17–20 ms | 13–15 ms (13–35 % less) |
| No graphics card at all, live play | 131–155 ms | 78–100 ms (35–44 % less) |
| Gaming card (RTX 2070 Max-Q), 1080p, live play | 6.3–6.9 ms | 5.5–6.2 ms (6–13 % less) |
| Close-up of the line-up, Intel | 29 ms (phone size 21 ms) | 27 ms (phone size 23 ms) |
| Close-up of the line-up, gaming card | 5.9 ms | 7.5 ms |
| Our script alone, phone size, run with the ball | 5.6–6.8 ms | 2.5–4.4 ms |
| Draw calls in live play, medium level | 129–162 | 54–70 |
| Feet slipping while they are planted (95 % stay below) | 1.25 m/s | 0.18 m/s |
| Footballer files | 3.88 MB | 3.42 MB |

## How it was measured

- A small test page (not part of the project) runs the game's own `Show` class with its real files. It plays
  one and the same match (fixed seed, fixed buttons), so old and new code show exactly the same moments.
- Old and new are open side by side and take turns: 4 rounds of 12 pictures each at every moment (6 rounds
  of 4 without a graphics card). The table shows the middle value. This matters: the Intel chip gets up to
  1.7 times slower when it is warm, so numbers from different days cannot be compared.
- *Whole picture* is everything: the match, the poses, our script and the graphics card until it is done.
  *Card* is the card's own clock.
- Laptop with Windows 11, Intel Core i7-10750H, 8 GB memory, Edge 159.

## Before and after

Each cell: before → after.

### Level 3, NVIDIA RTX 2070 Max-Q, 1920 × 1080

| Moment | Whole picture (ms) | Card (ms) | Draw calls | Triangles |
|---|---|---|---|---|
| Stadium, wide | 10.1 → 10.6 | 2.5 → 2.3 | 168 → 163 | 430k → 277k |
| Line-up, close | 5.9 → 7.5 | 2.6 → 3.8 | 101 → 114 | 252k → 858k |
| Kick-off | 6.9 → 6.1 | 2.2 → 1.8 | 174 → 133 | 326k → 248k |
| Open play | 6.9 → 6.2 | 2.1 → 1.9 | 207 → 146 | 372k → 258k |
| Run with the ball | 6.6 → 5.9 | 2.4 → 2.0 | 153 → 130 | 310k → 265k |
| In the box | 6.3 → 5.5 | 2.3 → 2.0 | 177 → 142 | 348k → 270k |
| Shot | 6.4 → 6.0 | 2.3 → 2.2 | 144 → 117 | 271k → 250k |
| After a goal | 6.1 → 6.1 | 2.4 → 2.1 | 165 → 131 | 318k → 263k |
| Play goes on | 6.3 → 6.6 | 2.5 → 2.2 | 163 → 146 | 367k → 279k |

The card has little to do here, most of the time is script. The triangles of the close-up are blades of grass.

### Level 2, Intel UHD, 1280 × 720

| Moment | Whole picture (ms) | Card (ms) | Draw calls | Triangles |
|---|---|---|---|---|
| Stadium, wide | 30.0 → 26.3 | 23.5 → 16.6 | 153 → 90 | 426k → 192k |
| Line-up, close | 29.3 → 27.2 | 21.9 → 20.4 | 86 → 96 | 250k → 399k |
| Kick-off | 20.6 → 14.2 | 15.7 → 8.8 | 159 → 65 | 322k → 178k |
| Run with the ball | 21.8 → 16.9 | 16.7 → 10.6 | 138 → 63 | 307k → 183k |
| In the box | 21.2 → 14.1 | 15.1 → 8.5 | 162 → 70 | 346k → 177k |
| Shot | 24.1 → 18.0 | 17.7 → 10.9 | 129 → 54 | 267k → 178k |

### Level 2, Intel UHD, the size of a phone (412 × 915, 2.6 pixels per point)

| Moment | Whole picture (ms) | Card (ms) | Draw calls | Triangles |
|---|---|---|---|---|
| Line-up, close | 20.5 → 22.5 | 14.5 → 14.8 | 77 → 86 | 220k → 341k |
| Kick-off | 18.8 → 13.5 | 12.7 → 7.0 | 149 → 60 | 301k → 171k |
| Run with the ball | 19.9 → 12.9 | 14.1 → 7.9 | 124 → 51 | 272k → 170k |
| In the box | 17.0 → 14.8 | 11.8 → 8.0 | 150 → 57 | 302k → 170k |

This is a laptop chip with a phone's picture size, not a phone.

### Level 0, no graphics card (software), 640 × 360

| Moment | Whole picture (ms) | Card (ms) | Draw calls | Triangles |
|---|---|---|---|---|
| Kick-off | 130.5 → 84.8 | 58.3 → 37.4 | 57 → 56 | 111k → 37k |
| Run with the ball | 139.1 → 77.8 | 61.1 → 39.0 | 66 → 65 | 143k → 41k |
| In the box | 155.2 → 99.9 | 75.3 → 49.0 | 71 → 56 | 110k → 41k |

An earlier run, with little free memory, gave gains of the same size on the Intel chip and without a card, and
no clear difference on the gaming card.

### Script time

What a phone's processor feels: the match, all poses and the orders to the graphics card, measured with the
browser's profiler, each version alone in the browser (level 2, phone size).

| Moment | First the old version, then the new one | The other way round |
|---|---|---|
| Run with the ball | 5.6 → 2.5 ms | 6.8 → 4.4 ms |
| In the box | | 2.7 → 2.3 ms |

### The real page

The production build of the old and of the new version with the local database: sign up, "Kick off", line-up
(4 s) and playing with the keys (6 s). Every run is another match with other teams, and the laptop had only
a few hundred MB of free memory, so the times are only a rough check. Draw calls and triangles do not depend
on that.

| Where | Moment | A picture every … ms (middle) | Draw calls | Triangles |
|---|---|---|---|---|
| Desktop, NVIDIA, level 3 (1118 × 629) | Line-up | 13.4 → 14.2 | 99 → 117 | 246k → 835k |
| | Playing | 17.0 → 19.5 | 155 → 148 | 350k → 216k |
| Phone size, Intel, level 2 (515 × 1048) | Line-up | 20.2 → 18.4 | 83 → 94 | 241k → 346k |
| | Playing | 28.3 → 21.1 | 133 → 68 | 328k → 176k |

No errors or warnings in the browser's console in any of the four runs.

### Memory on the card (in the box, before → after)

| Level | Programs | Geometries | Textures |
|---|---|---|---|
| 3 | 39 → 50 | 137 → 90 | 106 → 110 |
| 2 | 30 → 37 | 136 → 85 | 93 → 94 |
| 0 | 27 → 28 | 72 → 71 | 86 → 86 |

## Movement

Two whole matches, one shown by the director ("managed") and one played by hand, with the bodies of all 22
players and the referee at 60 pictures a second.

| | Managed | Played by hand |
|---|---|---|
| Planted feet slip, average | 0.144 → 0.081 m/s | 0.176 → 0.076 m/s |
| Planted feet slip, 95 % stay below | 0.99 → 0.24 m/s | 1.25 → 0.18 m/s |
| Joints that snap, per million | 297 → 21 | 839 → 82 |
| Strongest jerk after a change of movement (99.9 %) | 114 → 17 rad/s | 48 → 33 rad/s |
| Pictures in which a body stands frozen | 23 → 2 | 30 → 4 |
| Lowest toe under the grass | 2.2 → 2.2 cm | 8.5 → 0.6 cm |

The speeds and turns of the players are the same to the last digit: they belong to the match, which was not
touched. The unit test `footballer.test.ts` now demands the better values.

## Files

| | Before | After |
|---|---|---|
| `squad.bin` (body and heads) | 1,137,416 bytes | 654,654 bytes, with two simpler versions of every shape |
| `body.webp` (folds of the cloth) | 69,640 bytes | 95,460 bytes |
| The whole folder `public/models/footballers` | 3,877,429 bytes | 3,421,870 bytes (−12 %) |
| Script of the 3D view, compressed, without three.js | 36 KB | 51 KB |

## The very first numbers

Taken before anything was changed. Because of the heat problem described above they show the order of
magnitude, not a fair comparison.

| Where | Moment | Whole picture (ms) | Card (ms) | Draw calls | Triangles |
|---|---|---|---|---|---|
| Level 3, NVIDIA, 1080p | Line-up, close | 12.8 | 4.3 | 100 | 251k |
| | Open play | 7.1 | 3.0 | 190 | 379k |
| | In the box | 6.5 | 2.3 | 163 | 327k |
| Level 2, Intel, 720p | Line-up, close | 40.9 | 33.1 | 81 | 241k |
| | Run with the ball | 29.5 | 24.0 | 173 | 372k |
| | In the box | 35.0 | 28.8 | 137 | 305k |
| Level 2, Intel, phone size | Line-up, close | 27.6 | 20.4 | 71 | 203k |
| | Run with the ball | 26.2 | 19.8 | 165 | 339k |
| Level 0, software | Line-up, close | 102.8 | 95.1 | 38 | 85k |
| | Run with the ball | 69.0 | 58.9 | 62 | 126k |

## Where the time went

Card time of the line-up close-up on the Intel chip (12.6 ms in that run), when one thing is left out:

| Left out | Saves |
|---|---|
| All bodies / all heads | 7.1 ms / 2.3 ms |
| Full shapes (simpler ones instead) | 3.0 ms, so level 2 and below now change over earlier |
| Blades of grass | 2.6 ms |
| Reflections of the stadium | 2.1 ms |
| Shadows of people on people | 1.2 ms, so they are only on in close-ups there |

## Measuring on the real page

three.js counts for itself. To look at it, put this at the end of `draw()` in
`web/src/components/match/arena/show.ts` for a moment, and take it out again:

```ts
const { info } = this.gl;
info.autoReset = false; // several passes make one picture
if (Math.random() < 0.01) console.log("level", this.level, info.render.calls, "calls", info.render.triangles, "triangles", info.memory);
info.reset();
```

# Second round: movement and builds (30 December 2026)

Same method: old and new side by side, taking turns (8 rounds of 45 pictures) in the same seeded match,
Intel UHD, 1280 × 720, level 2. The knee and foot numbers come from 1,500 steps of that match, 22 players.
[builds.jpg](screenshots/builds.jpg) shows different builds, with sweat and grass stains turned up as after a long match.

| | Before | After |
|---|---|---|
| Knees that change their speed by more than 800°/s within a sixtieth of a second, per 1,000 | 28.4 | 5.3 |
| Knees that twitch (more than 150°/s) while somebody stands or shuffles, per 1,000 | 85.5 | 54.6 |
| Planted feet slip, 95 % stay below | 0.25 m/s | 0.27 m/s |
| Working out everybody's pose | 1.0 ms | 1.3 ms |
| Whole picture | 21.3 ms | 22.9 ms |

- Slipping is counted from the moment a foot stands firm. New: that is 0.06 s after it touches the grass
  (before, it was grabbed at once, and the knee jumped).
- The match is the same: after 2,220 steps the ball lies at the same place in both, to the last digit.
