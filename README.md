# ☄ Comet Kart Cup

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/adjcjh/makefun-kart-racer-20261223/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/adjcjh/makefun-kart-racer-20261223/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

Eight karts, three laps of Sunpetal Circuit, one very smug winner. A complete
top-down kart racer in plain canvas JavaScript — no libraries, no images, no
network requests; every tree, kart and banner is drawn from code.

## Play

- **← → / A D** steer, **↑ / W** accelerate, **↓ / S** brake or reverse
- **SHIFT** drift — hold it through a corner and release for a mini-boost
- **SPACE / E** use the item you are holding; **P** pause, **R** restart, **M** mute
- On-screen buttons work with mouse and touch too

Grab the glowing **?** boxes for a turbo, a comet boost, an aegis shield or an
oil slick to drop for whoever is tailgating you. Items are weighted by
position, so the back of the field draws speed and the leader draws defence.
Orange pads on corner exits give a free boost, the grass is slow, and there is
a hand-signed dirt **shortcut** through the north-east hairpin if you are
brave about the exit. Seven AI rivals race the same physics you do — they win
by line, drift timing and item use, with a gentle rubber-band to keep the pack
honest.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

or serve `game/` with any static file server and open `index.html`.
Screenshot scenes are deterministic: `?shot=start|play|items|end&seed=7`
simulates the race with the autopilot and draws one frame.

## Layout

- `game/index.html` — page, menu and touch controls
- `game/src/track.js` — Sunpetal Circuit spline, item rows, boost pads, shortcut, scenery
- `game/src/race.js` — kart physics, drift, AI rivals, items, laps and standings
- `game/src/render.js` — all drawing: circuit, karts, HUD, minimap, results
- `game/src/main.js` — input, camera, sound, menus, screenshot scenes
- `main.ts` — hand-in program: copies `game/` + `screenshots/` out and writes `dossier.json`
- `screenshots/` — real browser renders of the game (cover first)

MIT licensed. Original names, art and track throughout.
