/**
 * Collectible coin hunt system (loaded lazily by src/main.ts).
 *
 * How coins work across the four landscapes:
 * 1. Loads `stylized_coin.glb` once into a Babylon.js `AssetContainer` in memory and
 *    stamps out lightweight copies for each world's coin coordinates.
 * 2. Stores a separate `Set` of uncollected coins per `LandscapeId` so switching between
 *    Mars, City, Suburbs, and Countryside preserves which coins you have already found.
 * 3. Re-measures terrain height every 400 ms so coins stay hidden until streamed Mars
 *    tiles arrive and adjust smoothly when finer detail tiles swap in.
 * 4. Spins visible coins at a frame-rate-independent speed and collects them with a fast
 *    cylinder distance check against the player capsule (no physics collider needed).
 */

import type { Scene } from '@babylonjs/core/scene';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';

import { destinations, type LandscapeId } from './environments';

/**
 * Parses the shared coin 3D model once and returns `{ enter, update }` hooks for
 * switching between per-landscape coin hunts and updating coins each frame.
 */
export async function loadCoins(scene: Scene, counter: HTMLElement) {
    // #region Shared Coin Asset & Per-Landscape Hunt State
    // LoadAssetContainerAsync parses the .glb file into memory without placing it straight
    // into the scene, letting `container.instantiateModelsToScene()` clone coins cheaply.
    const container = await SceneLoader.LoadAssetContainerAsync(
        `${import.meta.env.BASE_URL}assets/`, 'stylized_coin.glb', scene);

    // Maps each visited landscape ID to its set of still-uncollected coin root nodes.
    const hunts = new Map<LandscapeId, Set<TransformNode>>();
    let remaining = new Set<TransformNode>();
    let total = 0;
    let nextGroundCheck = 0;

    /** Updates the `#coin-count` HUD readout (declared with `role="status"` in index.html). */
    function updateCounter() {
        counter.textContent = remaining.size
            ? `Coins: ${total - remaining.size} / ${total}`
            : `All ${total} coins collected!`;
    }
    // #endregion

    // #region Entering or Restoring a Landscape Hunt
    /**
     * Hides the previous world's coins, spawns the 3 coins for `id` on first visit
     * (or retrieves the uncollected set on return visits), and refreshes the HUD score.
     */
    function enter(id: LandscapeId) {
        // Hide uncollected coins from the world we are leaving so they stay in memory for later.
        for (const coin of remaining) coin.setEnabled(false);

        const { start, coinOffsets } = destinations[id];
        let hunt = hunts.get(id);
        if (!hunt) {
            hunt = new Set();
            for (const [i, [dx, dz]] of coinOffsets.entries()) {
                // Place a parent TransformNode at each coin's horizontal offset from the start point.
                const coin = new TransformNode(`${id}-coin-${i + 1}`, scene);
                coin.position.set(start.x + dx, 0, start.z + dz);
                const copy = container.instantiateModelsToScene();
                for (const root of copy.rootNodes) root.parent = coin;
                // Keep hidden until `update()` measures a loaded ground height beneath this (x, z).
                coin.setEnabled(false);
                hunt.add(coin);
            }
            hunts.set(id, hunt);
        }

        // Point `remaining` at this world's Set so deleting a collected coin updates `hunts` too.
        remaining = hunt;
        total = coinOffsets.length;
        // Reset timer to 0 so ground heights are checked immediately on the next rendered frame.
        nextGroundCheck = 0;
        updateCounter();
    }
    // #endregion

    // #region Per-Frame Ground Snapping, Spin & Collection
    /**
     * Periodically aligns uncollected coins to the terrain surface, rotates visible coins,
     * and disposes any coin the player walks through.
     */
    function update(player: Vector3, groundHeight: (x: number, z: number) => number | undefined) {
        // Throttle downward ground raycasts to once every 400 ms rather than every frame.
        const now = performance.now();
        const checkGround = now >= nextGroundCheck;
        if (checkGround) nextGroundCheck = now + 400;

        for (const coin of remaining) {
            if (checkGround) {
                const y = groundHeight(coin.position.x, coin.position.z);
                // Hide the coin if its terrain tile has not streamed in yet (`y === undefined`).
                coin.setEnabled(y !== undefined);
                // The coin geometry starts 0.4 m above its local origin, so `y - 0.3` floats it 0.1 m above ground.
                if (y !== undefined) coin.position.y = y - 0.3;
            }
            if (!coin.isEnabled()) continue;

            // Scale rotation by frame delta time (ms) so spin speed (~1.4 rad/s) matches on 60 Hz and 120 Hz screens.
            coin.rotation.y += scene.getEngine().getDeltaTime() * 0.0014;

            // Test pickup inside an upright cylinder (0.85 m horizontal radius, ±1 m vertical height).
            // The coin mesh is visually centred 0.8 m above its local origin (`p.y + 0.8`).
            const p = coin.position;
            if (Math.hypot(player.x - p.x, player.z - p.z) <= 0.85 && Math.abs(player.y - (p.y + 0.8)) <= 1) {
                remaining.delete(coin);
                coin.dispose();
                updateCounter();
            }
        }
    }
    // #endregion

    return { enter, update };
}
