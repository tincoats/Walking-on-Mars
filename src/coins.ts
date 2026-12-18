// ============================================================================
// COLLECTIBLE COIN HUNTS (src/coins.ts)
// Loads the shared coin GLB once, spawns three spinning coins per landscape,
// snaps coins to the terrain height as tiles stream in, and preserves each
// landscape's uncollected coins when the player switches worlds.
// ============================================================================

import type { Scene } from '@babylonjs/core/scene';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';

import { destinations, type LandscapeId } from './environments';

export async function loadCoins(scene: Scene, counter: HTMLElement) {
    // === Section 1: Coin Asset Container & Per-Landscape Hunt State ===
    // LoadAssetContainerAsync parses stylized_coin.glb once into memory without adding
    // it straight to the scene, allowing cheap copies via `instantiateModelsToScene()`.
    const container = await SceneLoader.LoadAssetContainerAsync(
        `${import.meta.env.BASE_URL}assets/`, 'stylized_coin.glb', scene);
    // Keep the uncollected instances for each visited landscape so returning restores the hunt.
    const hunts = new Map<LandscapeId, Set<TransformNode>>();
    let remaining = new Set<TransformNode>();
    let total = 0;
    let nextGroundCheck = 0;

    function updateCounter() {
        counter.textContent = remaining.size
            ? `Coins: ${total - remaining.size} / ${total}`
            : `All ${total} coins collected!`;
    }

    // === Section 2: Entering or Restoring a Landscape's Coin Hunt ===
    // Hides the previous world's coins, creates the 3 coin instances on first visit
    // (or retrieves the surviving set on return visits), and refreshes the HUD score.
    function enter(id: LandscapeId) {
        for (const coin of remaining) coin.setEnabled(false);
        const { start, coinOffsets } = destinations[id];
        let hunt = hunts.get(id);
        if (!hunt) {
            hunt = new Set();
            for (const [i, [dx, dz]] of coinOffsets.entries()) {
                const coin = new TransformNode(`${id}-coin-${i + 1}`, scene);
                coin.position.set(start.x + dx, 0, start.z + dz);
                const copy = container.instantiateModelsToScene();
                for (const root of copy.rootNodes) root.parent = coin;
                coin.setEnabled(false);
                hunt.add(coin);
            }
            hunts.set(id, hunt);
        }
        remaining = hunt;
        total = coinOffsets.length;
        nextGroundCheck = 0;
        updateCounter();
    }
    // === Section 3: Per-Frame Ground Alignment, Spin & Pickup Check ===
    // Every 400 ms, raycast beneath each uncollected coin so coins adapt as Mars LOD
    // tiles refine (and remain hidden until their tile arrives). Visible coins spin
    // each frame and are collected by a fast cylinder-distance check against the player.
    function update(player: Vector3, groundHeight: (x: number, z: number) => number | undefined) {
        // Recheck heights as terrain detail changes. Keep coins hidden where tiles are missing.
        const now = performance.now();
        const checkGround = now >= nextGroundCheck;
        if (checkGround) nextGroundCheck = now + 400;
        for (const coin of remaining) {
            if (checkGround) {
                const y = groundHeight(coin.position.x, coin.position.z);
                coin.setEnabled(y !== undefined);
                // The model begins 0.4 m above its origin. Leave a 0.1 m gap above the ground.
                if (y !== undefined) coin.position.y = y - 0.3;
            }
            if (!coin.isEnabled()) continue;
            coin.rotation.y += scene.getEngine().getDeltaTime() * 0.0014;
            // The supplied mesh is centred 0.8 m above its origin, close to the capsule centre.
            const p = coin.position;
            if (Math.hypot(player.x - p.x, player.z - p.z) <= 0.85 && Math.abs(player.y - (p.y + 0.8)) <= 1) {
                remaining.delete(coin);
                coin.dispose();
                updateCounter();
            }
        }
    }
    return { enter, update };
}
