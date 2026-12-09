import type { Scene } from '@babylonjs/core/scene';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';

// Metres from landing: the distant marker, the hollow beyond the ridge, and the return route.
const offsets = [[-2, 22], [0, 13], [2, -13]] as const;

export async function loadCoins(scene: Scene, counter: HTMLElement) {
    const container = await SceneLoader.LoadAssetContainerAsync(
        `${import.meta.env.BASE_URL}assets/`, 'stylized_coin.glb', scene);
    const remaining = new Set<TransformNode>();
    for (const [i] of offsets.entries()) {
        const coin = new TransformNode(`mars-coin-${i + 1}`, scene);
        const copy = container.instantiateModelsToScene();
        for (const root of copy.rootNodes) root.parent = coin;
        coin.setEnabled(false);
        remaining.add(coin);
    }

    const total = remaining.size;
    function updateCounter() {
        counter.textContent = remaining.size
            ? `Coins: ${total - remaining.size} / ${total}`
            : `All ${total} coins collected!`;
    }
    updateCounter();

    let placed = false;
    let nextGroundCheck = 0;
    function update(landing: Vector3, player: Vector3, groundHeight: (x: number, z: number) => number | undefined) {
        if (!placed) {
            let i = 0;
            for (const coin of remaining) {
                const [dx, dz] = offsets[i++];
                coin.position.set(landing.x + dx, 0, landing.z + dz);
            }
            placed = true;
        }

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
    return {
        update,
        suspend() {
            for (const coin of remaining) coin.setEnabled(false);
            nextGroundCheck = 0;
        },
    };
}
