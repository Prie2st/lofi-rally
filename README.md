# Lofi Rally

[![Lofi the Yeti and his rivals racing through the snow](share.jpg)](https://lofi-snow-rally.onrender.com)

**[▶ Play it now](https://lofi-snow-rally.onrender.com)** in any browser, on a computer or a phone. Free, nothing to install.
(The free server naps when nobody is playing, so the first load can take up to a minute.)

A 3D arcade kart racer starring **Lofi the Yeti**, built for **CLAY Hackathon III**. Drift through snowy forests, throw
snowballs, race friends online, and sign in with Google to put your best laps on **Sui**: no wallet, seed phrase or gas needed.

| | |
| --- | --- |
| ![Drifting past a rival on Snow Trail](docs/drift.jpg) | ![Climbing the bridge on Bridge Circuit](docs/bridge.jpg) |
| ![Choosing a kart and driver in the garage](docs/garage.jpg) | ![The daily challenge, drawn on Sui](docs/daily.jpg) |

## Try it in two minutes

1. Press **Play → Race → Start race** and finish a race on Snow Trail.
2. On the results screen, tap **Sign in** and use a Google account. That creates your Sui wallet.
3. Your best lap is saved by itself in about 15 seconds. Tap **View on Sui** to see the transaction.
4. Open **Ranks** and press **Race** next to anyone's name to race their ghost, loaded from Walrus.

## How Sui is used

```mermaid
flowchart LR
  P([Player]) -->|Google sign-in| Z[zkLogin<br/>Sui wallet]
  P -->|drives a lap| R[Lap replay]
  R --> S{Game server<br/>checks the replay}
  S -->|stores the ghost| W[(Walrus)]
  S -->|signs the result| T[Transaction]
  Z -->|signs| T
  G[Shinami<br/>pays the gas] --> T
  T --> M[Move contract<br/>on Sui]
  M --> L[Global leaderboard]
  M --> N[Trophy NFTs]
  X[sui::random] --> D[Daily challenge]
  W -->|race this ghost| P
```

| What | Why it matters to the player | See it on Sui testnet |
| --- | --- | --- |
| **zkLogin** | A Sui wallet from a Google account, with no seed phrase | |
| **Sponsored gas** | Saving a lap costs nothing | |
| **Move contract** | One leaderboard for everyone, which only accepts laps the server has checked and signed | [Package](https://suiscan.xyz/testnet/object/0xbe5bad508d0dc2a6130bc84cd1c25f8c6bd2e3e63c29fe4cd0345ab49454850f) · [Leaderboard](https://suiscan.xyz/testnet/object/0x6c8ed3d55fc1e6bbee8d89224ae4fb6b6255e07aeda5909b147ac3ee5d6c1792) |
| **Soulbound trophies** | Gold medals, track records and cup wins stay with whoever earned them | [A trophy](https://suiscan.xyz/testnet/object/0xdf7c9b68031315bb16f2d1fd6155a5bbed31fa5097cd0cede865b90dc911a62b) |
| **`sui::random`** | Nobody, not even us, can pick the daily challenge | [Daily draw](https://suiscan.xyz/testnet/object/0x8900808f48b892412d5e2640f1de86ac8d041747b31066c410bbfb37701709ad) |
| **Walrus** | Every record's replay is stored, so anyone can race it | |
| **SuiNS** | Players show up by their `.sui` name | |

The details are in [On Sui and Walrus](#on-sui-and-walrus).

## Race from the garage

Use **Change kart** or **Change driver** to browse the collection. Drag a preview to rotate it. Locked karts show their unlock conditions. Select **Play** for a single race, time trial or Snow Cup. Single races and time trials let you choose a course and change your driver or kart before starting.

**Online** opens the room lobby. **Daily** shows the current challenge. **Ranks** contains the leaderboard and sign-in options. Use the gear to change the camera, graphics and controls.

On touchscreens, the first race asks how you want to steer: **slide**, **arrows** or **tilt** (change it any time in Settings → Controls). Drift and brake sit on the opposite side. Tap the large power-up to use it. If you get stuck or lost in deep snow, tap **Back to track** (R on a keyboard). The smaller icons show queued items. The checkered strip shows each racer's progress across all laps.

## Features

- **Three tracks**: Snow Trail (wide and easy), Bridge Circuit (a tight figure-of-eight with a bridge), Circuit C (3.3 km of hills).
- **Five drivers** including Lofi, Chilly, Boulder, Wally and Slush. Choose a driver independently of your kart in solo and online races.
- **Karts** with real stats (top speed, acceleration, handling, drift, off-road) and a turntable kart selector.
- **Arcade driving**: drift to charge boosts (blue, gold, pink sparks), rocket starts, slipstreaming, ramps and air tricks,
  powder snow you sink into off the road, flagged packed-snow shortcuts.
- **Items** (carry up to 3): cocoa boost, homing snowball, triple snowball, ice patch, fake crystal, snow shield, blizzard.
  Item odds depend on how far behind you are.
- **Rivals with personality**: Blizz, Mochi and Tundra race, taunt and hold grudges.
- **Modes**: Race, Time Trial (with your best-lap ghost and gold/silver/bronze medals), and the three-race **Snow Cup**.
- **Unlockables**: karts and fur colours earned by winning races, medals and cups.
- **Online rooms**: up to 4 players join with a room code or invite link; empty grid spots are filled by rivals.
- **Sui zkLogin** (testnet): sign in with Google and get a Sui address with no seed phrase, via Shinami.
- Synthesised lofi soundtrack and sound effects (Web Audio, no audio files): a new loop each race, then its own music
  after the finish, bright for a win and slow and cosy otherwise.

## Display and graphics

Phones and tablets require landscape orientation. Turning upright pauses solo play.
Online races continue while the rotation prompt is visible. Desktop windows can use either orientation.
Choose a preset in **Settings → Graphics**.

- **Sharp** keeps the race at the screen's resolution within the GPU limits, up to 4× pixel density and 8.3 million pixels. It adjusts shadow detail under load.
- **Balanced** adjusts both shadows and resolution for smoother play.
- **Battery saver** uses a smaller drawing buffer and soft shadows under the karts.

## On Sui and Walrus

- **Move package `lofi_rally`** (Sui testnet): `0xbe5bad508d0dc2a6130bc84cd1c25f8c6bd2e3e63c29fe4cd0345ab49454850f`
  - A global top-10 leaderboard per track in a shared `Rally` object (`0x6c8ed3d55fc1e6bbee8d89224ae4fb6b6255e07aeda5909b147ac3ee5d6c1792`).
  - **Cheat-resistant results**: the game server checks each lap's ghost replay (sample count matches the time, no teleporting,
    one full lap of distance, ends where it started), then signs an attestation. The contract only accepts results with a
    valid ed25519 signature from that key, for the transaction's sender, once (nonce), before it expires.
  - **Snow Cup trophies need a driven cup**: the server gives the player a ticket when the cup begins, and only signs the
    trophy for replays of all three races that follow every lap, in the real time since then. Rivals run in the player's
    game, so the finishing places are still taken from it.
  - **Soulbound trophy NFTs** (Display V2): Gold medal, Track record and Snow Cup champion, minted straight to the player.
  - **Daily challenge drawn by `sui::random`** (`daily` module): once per UTC day a number from Sui's random beacon picks
    the day's track, kart and weather, so nobody (not even the game server) can choose an easy challenge. The server
    sends the draw for the first player of the day; anyone can check it on chain. Added by an upgrade: package version
    `0x4d812c776be0033cc4ce86339cc00f5bea140dfa15fcbdc3c896d5f497f007d8`, shared `Daily` object
    `0x8900808f48b892412d5e2640f1de86ac8d041747b31066c410bbfb37701709ad`.
  - Source and unit tests in `move/` (`sui move test`).
- **Every race counts**: signed-in players' best laps from any mode go on the board (the gold-medal trophy stays with Time
  Trial, where nobody has items). A lap is kept on the device until it is confirmed saved, so laps driven offline or before
  signing in go up at the next chance, and the results screen shows what happened.
- **Walrus**: every leaderboard lap's ghost replay is stored on Walrus; the leaderboard's 👻 Race button downloads it from a
  Walrus aggregator so you can race anyone on the board. The 🔗 button (and "Challenge a friend" after a saved lap) makes
  a link such as `/?ghost=<blob id>` that opens straight into a race against that exact replay.
- **SuiNS**: players who set a `.sui` name see it on the leaderboard instead of their address.
- **Walrus Site**: `node scripts/walrus-site.mjs` builds `walrus-site/` (the page and its public assets, pointed at the
  game server for sign-in, rooms and the leaderboard), ready for `site-builder deploy ./walrus-site --epochs 30`.
- **zkLogin + gasless**: players sign in with Google (zkLogin via Shinami) and Shinami Gas Station sponsors every
  transaction, so nobody needs SUI or a wallet extension.

## Code layout

The game is one page, `lofi-snow-rally.html`, built from the sources in `src/`: `src/css/game.css`, the page markup in
`src/10-body.html`, and the game script split by feature in `src/js/` (scene, tracks, karts and AI, items, physics, HUD,
race flow, online races, daily challenge, Sui and Walrus…). Edit `src/`, then run `node scripts/build.mjs` (or
`--watch` while working; `--check` fails if the page is out of date). No packages needed. The built page is committed,
so the server needs no build step.

The game is installable (web app manifest and `sw.js`): after one visit it starts and races offline; sign-in, online
rooms and the leaderboard need a connection.

Online races stay peer-driven (each game runs its own kart), with the server refusing what no real kart can do:
malformed or flooding states, teleports, item spam, and acting for someone else's kart. A finish only reaches the other
players once the server has followed that kart past the checkpoints of every lap (`server/race.mjs`, `server/course.mjs`),
and its time must agree with the server's clock. `node scripts/test-fairplay.mjs` checks these rules. Other karts are drawn slightly in the past with a delay that adapts to each connection's lag and jitter,
continue along their last motion briefly when updates are late, and glide (not snap) to corrections.

If a player's connection drops mid-race, the server keeps their place while the race is running. Their game shows a prompt
that retries by itself, with **Retry** and **Quit to menu**, and puts them back where they stopped (the race clock keeps
running). If the player whose game drives the AI rivals drops out, another player's game takes over.
`node scripts/test-reconnect.mjs` checks this. Rooms live in the server's memory, so a restart or deploy ends running races.

## Run it locally

Needs Node 20 or newer. No packages to install.

```bash
node server/zklogin-server.mjs
# open http://localhost:8787/
```

The game runs without any keys. Google sign-in needs two values in a `.env` file (copy `.env.example`):

| Variable | Where it comes from |
| --- | --- |
| `SHINAMI_WALLET_KEY` | [Shinami](https://app.shinami.com) > Access Keys > new key for **Sui Testnet** with **Wallet Services**. Server only: never put it in the HTML. |
| `GOOGLE_CLIENT_ID` | Google Cloud Console > APIs & Services > Credentials > OAuth client ID (Web application). Add your site's URL with a trailing `/` (for example `http://localhost:8787/`) as an authorized redirect URI. |

## Deploy (Render)

1. In [Render](https://render.com): **New > Blueprint**, pick this repository. `render.yaml` sets up one free web service.
2. Enter `SHINAMI_WALLET_KEY` and `GOOGLE_CLIENT_ID` when Render asks.
3. Add the service URL (for example `https://lofi-snow-rally.onrender.com/`) as an authorized redirect URI of the Google OAuth client.

Free Render services sleep after 15 minutes without visitors; the first visit after that takes about a minute.

## How it works

- `lofi-snow-rally.html`: the game (Three.js r128, toon shading, physics, AI, online client and interface logic).
- `alpine.css` styles the menus and race overlays. The build stamps its version into the page's link, so the two always match. `lodge.jpg` is the garage backdrop. The kart and course previews are rendered from the game assets.
- `server/zklogin-server.mjs`: a dependency-free Node server that serves the game, runs online rooms over WebSocket
  (rooms, start time, relaying kart states and item events), and forwards exactly two zkLogin calls to Shinami
  (`shinami_zkw_getOrCreateZkLoginWallet`, `shinami_zkp_createZkLoginProof`) so the access key never reaches the browser.
- `blender/`: the headless Blender scripts that built the yeti, converted the karts and tracks, and slimmed the trees.
- `*-model.txt`: the 3D models as base64 GLB.

## Credits

- Karts: "Golf Kart | DAE IGP | MoustacheKart" by Félicien Lebegge, "Race Kart Pink Style" by Zackery S,
  "Modular Go-kart" by Jungle Jim, "Cartoonish Go-Kart" by CaptCaviness, "Go-Kart" by oliogam, "Sugar rush karts | Storybook" by Razy (Peppermint, Sprinkles, Strawberry, Fudge Bruiser, Mint Cake), all
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modified.
- Bridge Circuit: "Lowpoly Racetrack" by FSkala, CC BY 4.0, modified.
- Trees: "Realistic fir trees pack (LODS, gameready)" by LOLIPOP, CC BY 4.0, modified.
- Circuit C: "Race Track - C .001 - 3.3km" by Kristo.V, [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
  (non-commercial use only), modified.
- The Scooter kart ("Vespa-Kart" by Lux87) is under the Sketchfab Standard licence and is **not included** in this repository;
  the game hides it when the model file is absent.
- Lofi the Yeti is the hackathon host's character; the in-game yeti is an original 3D model built from its reference art.
