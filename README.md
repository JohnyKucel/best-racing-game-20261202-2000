# Velocity Drift

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/JohnyKucel/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/JohnyKucel/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

Entry for the make.fun bounty [Make the best racing game](https://make.fun/bounty/best-racing-game-20261202-2000) — referral code `jy3a6hm3`.

## The game

**Velocity Drift** is an original top-down 2D racing game. Race a nimble drift car around a winding circuit: steer with the keyboard, feather the throttle, drift through corners to build boost, and chase the lap timer across three laps. A rival AI car races the same line, and the finish line decides the race.

- Lap counter, speed readout, race timer and best lap on the HUD
- Title screen, pause (P), race-complete screen with results and restart
- Synthesized WebAudio engine and skid sounds — no audio files
- All art drawn in code (canvas shapes, gradients, particles) — no image files
- Runs offline from static files, no network requests

## Controls

- **Arrow keys / WASD** — steer, accelerate, brake
- **Space** — drift boost
- **P** — pause, **M** — mute, **R** — restart, **Enter** — start

## Run it

Serve `game/` with any static server and open it in a desktop browser:

```sh
cd game
python3 -m http.server 8080
```

Then open http://localhost:8080 in Chrome.

## Hand in

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/` to the output directory and writes `dossier.json` via `buildDossier` from `vendor/makefun-game.ts`:

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — page and canvas shell
- `game/` — game code (track, car physics, HUD, AI rival, audio)
- `screenshots/` — real renders of the game
- `vendor/makefun-game.ts` — make.fun dossier library (kit copy, unchanged)
