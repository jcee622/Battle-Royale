# Last Drop

A first-person 3D battle royale built with Three.js. The island, houses, terrain, trees, grass, characters, and their materials are generated locally; the game does not depend on downloaded models or image assets.

Choose a starting weapon from the **Loadouts** screen before deploying or while parachuting. Your loadout locks once you land; after that, swap guns by picking up weapons found on the island or dropped by eliminated opponents. Walking over a copy of the gun you already carry takes its ammo. The arsenal includes the AK-45, M4, PKM, SCAR-H, MP5, and M24; each has its own damage, recoil, spread, ADS zoom, range, magazine size, reserve ammo, and reload time. Headshots deal extra damage, and bullets lose damage over distance. Aim down sights, preview grenade trajectories and blast radius, and steer your parachute drop. Opponents scavenge, seek cover and safety, and fight each other after you are eliminated.

Settings include sensitivity, volume, graphics quality, hold/toggle ADS, and rebindable keyboard controls. Recent match results and cumulative wins, eliminations, and best placement are stored in the browser.

## Run locally

Install Node.js 20.19+ or 22.12+, then run these commands in this folder:

```sh
npm install
npm run dev
```

Open the local URL Vite prints (normally `http://127.0.0.1:5173`). A local web server is required for the 3D module; opening `index.html` as a `file://` URL will not work.

Create a distributable build with `npm run build`. The production site is written to `dist`.

## Controls

- **WASD** — move
- **Mouse** — look and aim (click the game to capture the mouse)
- **Left click** — fire (hold for automatic fire)
- **Right click** — aim down sights
- **C** — aim down sights (also configurable in Settings)
- **Hold G, release to throw** — preview and throw a grenade
- **N / mouse wheel** — switch spectated opponent after elimination
- **Shift** — sprint
- **R** — reload
- **B** — switch fire mode (auto / semi) on guns that support it
- **E** — use a medkit
- **F** — swap your gun for the weapon on the ground
- **Loadouts** — open the weapon selector from the menu or match HUD (until you land)
- **Esc** — release the mouse and pause; click the game to resume
- **Settings** — rebind keyboard controls, change ADS mode, and reset preferences
- **Touchscreens** — use the left joystick to move, drag the right side to aim, and hold **FIRE** to shoot. On-screen buttons reload, use a medkit, aim, and throw a grenade; a **SWAP** button appears next to a weapon on the ground.

Eliminate all nine opponents while collecting ammo, medkits, armor plates, and grenades. Eliminated opponents drop loot. Listen for footsteps and gunfire; sounds are positioned left and right. Stay inside the shrinking safe zone.
