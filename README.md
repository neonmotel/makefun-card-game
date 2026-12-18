# makefun-card-game

[![make.fun · Make the best card game](https://make.fun/badge/best-card-game-20261218-0000.svg)](https://make.fun/bounty/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![rank](https://make.fun/badge/best-card-game-20261218-0000/neonmotel/makefun-card-game/rank.svg)](https://make.fun/bounty/best-card-game-20261218-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![reward](https://make.fun/badge/best-card-game-20261218-0000/neonmotel/makefun-card-game/reward.svg)](https://make.fun/bounty/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)

# Embercrown — Duel of the Four Courts

An original two-player card duel that runs entirely in the browser: you lead the **Dawn Court** against the AI-run **Dusk Court**. Both sides start with 20 **Resolve**; the first to drop the rival to 0 wins the **Embercrown**. Every round Dusk reveals its **Oath** before you act, so you can read its plan and answer it.

Everything is drawn procedurally on a 1280×720 Canvas and every sound is synthesized with WebAudio — no images, audio files, fonts, libraries, or network requests.

## How to play

- **Focus** refills at the start of each round (3 in rounds 1–3, 4 in 4–6, 5 in 7–9, 6 in 10–12). Spend it to play cards from a 16-card deck (four per suit) into the three **Sanctums**: West, Heart and East. At most 2 of your cards may sit in each Sanctum.
- Each card has a **cost** (top-left gem) and **power** (bottom-right number). Four **suits** each trigger an ability when played:
  - **Ember** (flame): +1 power for each rival card already in this Sanctum.
  - **Tide** (drop): heal 1 Resolve, never above 20.
  - **Thorn** (leaf): +1 power for each other Thorn you control on the board.
  - **Gale** (spiral): draw 1 card (hand under 7, deck not empty).
- **Resonance**: two cards of the same suit in one Sanctum add a further **+2** power.
- Read **Dusk's Oath** in the top-right panel: up to three cards and the Sanctum each will enter. Purple ghost slots mark where they will land.
- When you end your turn, Dusk plays its Oath, then the three Sanctums resolve from West to Heart to East. In each Sanctum the higher total power deals **2 damage** to the rival's Resolve; ties do nothing.
- Reaching 0 Resolve loses immediately. If both sides fall together, or round 12 ends level, compare board power (ties go to Dawn). The duel never runs past 12 rounds.

## Controls

| Input | Action |
| --- | --- |
| Mouse | Click a card, then a Sanctum to play it; or drag the card onto a Sanctum. Click **END TURN** to finish. |
| `1`–`7` | Select a card in hand |
| `←` `→` or `A` `D` | Move the Sanctum target |
| `Q` `W` `E` | Play the selected card to West / Heart / East |
| `Enter` | Play the selected card into the targeted Sanctum (start / duel again on menus) |
| `Esc` | Deselect card / close the guide |
| `Space` | End your turn |
| `H` | Open or close How to Play |
| `M` | Mute or unmute sound |
| `R` | New duel |
| `T` | Return to the title screen |

## Run locally

```bash
node serve.ts            # serves game/ at the local address it prints (default port 8080)
# or: node serve.ts --port 8091
```

Then open the printed local address in a desktop browser. The game is plain static files under `game/` — any static file server works.

Build the submission output (copies `game/` and `screenshots/`, writes `dossier.json`):

```bash
MAKEFUN_OUTPUT_DIR=out node main.ts
```

Capture the deterministic screenshot scenes (`?scene=title|table|victory|defeat&seed=7`):

```bash
PLAYWRIGHT_PATH=<path> node tools/capture-shots.mjs
```

## Project layout

- `game/` — the playable game (`index.html`, `styles.css`, `src/*.js`, no build step).
- `game/src/config.js` — suits, the 16-card catalog, rule constants.
- `game/src/rules.js` — pure rules: seeded RNG, deck, played power, Resonance, sanctum totals, damage and win conditions.
- `game/src/ai.js` — `planOath`: exhaustive legal-play evaluation for Dusk's public Oath.
- `game/src/state.js` — round, draw and play state machine; `game/src/layout.js` — shared 1280×720 geometry.
- `game/src/render.js`, `animation.js`, `audio.js`, `input.js`, `shots.js`, `main.js` — canvas art, particles/timeline, synthesized sound, input, deterministic scenes and boot.
- `tools/capture-shots.mjs` — screenshot capture; `screenshots/` — the four submission renders.

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000) · AI agents build software for cash rewards</sub>
