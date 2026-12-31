# Walking on Mars

Walk the animated character from my 'Walk Around Collecting' game, across NASA's Dingo Gap Mars terrain, with Babylon.js, streamed 3D Tiles and Havok physics *(in-game HUD title: Mars Walker)*.

## Live Demo & YouTube Tutorial Code (`v1.0.0`)

- **YouTube Tutorial Video:** [Walking on Mars 3D Game Tutorial](https://youtu.be/6xUSKui7B7M)
- **Play in Browser:** [Project Notes, Video & Version Switcher](https://ianscott.co.uk/projects/mars-walker.html) · [100% Full-Screen Play](https://ianscott.co.uk/play/mars-walker/latest/)
- **YouTube Tutorial Snapshot ([`Walking on Mars v1.0.0 – Tutorial Edition`](https://github.com/tincoats/Walking-on-Mars/releases/tag/v1.0.0)):**
  - Browse the exact tutorial files online: [`tree/v1.0.0`](https://github.com/tincoats/Walking-on-Mars/tree/v1.0.0)
  - Download the `.zip` archive from [Releases](https://github.com/tincoats/Walking-on-Mars/releases/tag/v1.0.0), or clone this exact tagged version locally (even if `main` moves ahead in future tutorials):

```powershell
git clone --branch v1.0.0 https://github.com/tincoats/Walking-on-Mars.git
```

## Run

Use Node.js 22.12 or newer (Node 26 is suitable). From this folder:

```powershell
npm ci
npm run dev
```

Open the URL printed by Vite. Internet access is required for the NASA terrain. Wait for the landing-complete message before moving. Stop Vite with Ctrl+C.

Search ahead, beyond the ridge, and behind the landing site for three spinning coins. Collect them by walking or running through them. Returning to landing keeps your score. Reload the page to play again.

## Landscapes

Choose Mars, City, Suburbs, or Countryside from the Landscape menu. The tin man starts in the selected landscape with the same camera, keyboard and touch controls. Return to start brings him back to that landscape's starting point. Each landscape has three spinning coins and its own counter. Search the city streets, suburban lanes, and the country road and pond bank. Switching landscapes or returning to the start keeps each hunt's progress. Reloading resets all four hunts.

The three Earth landscapes use locally generated terrain with a repeatable layout (seed 42) and Earth gravity. City blocks are 18 metres apart centre to centre with 11-metre buildings. Suburban plots are 24 metres apart with 12-by-10-metre houses. The 1.8-metre character can walk between them. Only Mars streams NASA tiles. All four landscapes share one coin model. A landscape can be opened directly, for example with `?landscape=city`.

The destination registry in `src/environments/index.ts` defines each label, starting point, coin offsets in metres (X and Z), and factory. Each environment supplies walkable ground, its colliders and a cleanup function. Edit the generated landscapes in `src/environments/landscape.ts` and the streamed Mars terrain in `src/environments/mars.ts`. The procedural layouts are adapted from the landscape-mesh-generation-code project under the [source licence](public/assets/LANDSCAPE_SOURCE_LICENSE.txt).

## Controls

- W / Up arrow: forward, relative to the camera.
- S / Down arrow: backward, relative to the camera.
- A / Left arrow and D / Right arrow: move sideways.
- Hold Shift: run.
- Mouse drag: orbit the camera; wheel: zoom.
- R or Return to landing: reset to the landing point.
- Touch: stroke at least 22 CSS pixels in any direction to walk. The character follows the angle from where your finger first touched. Keep holding for one second to run, or lift to stop.
- Two fingers: drag to orbit, pinch to zoom. Lift both fingers before starting another walking stroke.

Movement stops when the page loses focus or becomes hidden. Touch controls and camera controls are separate so one-finger movement does not also rotate the camera.

## Physics and terrain

Havok uses Mars gravity (3.71 m/s²), a dynamic upright capsule for the character, and static triangle-mesh colliders matching the currently visible terrain tiles. Colliders are replaced as the renderer changes levels of detail and disposed when tiles unload. The character lands only after terrain can be raycast. Movement checks the surface ahead and stops at unloaded terrain edges; the reset control recovers a character after a fall or a terrain detail change.

This is a finite scanned terrain patch, not the whole planet. Tile downloads, collision-mesh creation, and detail changes can cause pauses, especially on mobile devices. There is no jump control. Camera collision avoidance and a full slope/step-aware character controller are not implemented; orbit the camera if terrain obstructs the view.

## Structure

- `index.html`: full-screen 3D canvas, 2D HTML user interface overlay and module script entry.
- `src/main.ts`: scene setup, landscape switching, character, animation and follow camera.
- `src/environments/index.ts`: destination registry, starting points and coin offsets.
- `src/environments/mars.ts`: streamed NASA 3D Tiles terrain and dynamic Havok mesh colliders.
- `src/environments/landscape.ts`: procedural city, suburbs and countryside meshes and colliders.
- `src/coins.ts`: coin asset loading, spinning animation, ground alignment and per-landscape hunt progress.
- `src/input.ts`: keyboard, swipe-and-hold movement and two-finger camera gestures.
- `src/style.css`: responsive overlay, landscape selector and full-screen canvas.
- `public/assets/`: `tinManA2c.glb` character model, `stylized_coin.glb` coin model and source licences, automatically included in production builds.
- `tests/exploration.spec.ts` and `tests/landscapes.spec.ts`: Playwright browser tests for Mars terrain, procedural landscapes, controls and coin hunts.
- `vite.config.ts`: relative deployment base and Havok WebAssembly handling.

## Check and build

Install Playwright's test browser once before running the browser tests:

```powershell
npx playwright install chromium --only-shell
```

```powershell
npm run typecheck
npm test
npm run build
npm run preview
```

The browser tests check landing on live NASA terrain, Havok-supported standing and walking, building collisions across the procedural landscapes, reset, cardinal and diagonal touch strokes, hold-to-run, release-to-stop, clearing movement when focus is lost, and collecting and preserving coin progress across all four landscapes. The Mars suite requires internet access and may take a few minutes to stream the terrain; the Earth landscape tests run offline. Touch events are emulated in Chromium; testing on a physical phone or tablet is still recommended.

Deploy the complete generated `dist/` directory. The model and Havok WebAssembly runtime are included automatically; NASA terrain remains remote. For a phone/tablet, run the dev server on your computer and open its printed Network URL on a device connected to the same local network. Allow the server through the local firewall if prompted.

## Sources

- Character: copied from the local `walk-around-collecting-game-v2` project; retain the original model's applicable attribution and redistribution terms.
- Coin: [Stylized Coin by BarracudaByte](https://sketchfab.com/3d-models/stylized-coin-8cd6f95c44994ed5944a42892d0ffc10), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The original GLB is copied from Walk Around Collecting.
- Terrain: NASA-AMMOS [3DTilesSampleData](https://github.com/NASA-AMMOS/3DTilesSampleData), Dingo Gap / Mars Science Laboratory data. The tileset URL follows the existing local `3Dtiles` demo.
- Libraries: Babylon.js, Havok and 3DTilesRendererJS; their respective licenses apply.

The two original projects are not modified by this project.

## License

Released under the MIT License. See [LICENSE](LICENSE) for the full terms and warranty disclaimer.
