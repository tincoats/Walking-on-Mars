// ============================================================================
// ENVIRONMENT REGISTRY (src/environments/index.ts)
// Defines a shared interface so the main game loop can treat streamed NASA
// Mars terrain and locally generated Earth landscapes identically.
// ============================================================================

import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TilesRenderer } from '3d-tiles-renderer/babylonjs';
import { createMars } from './mars';
import { createLandscape } from './landscape';

// === Section 1: The Common Environment Contract ===
// Every playable world returns an Environment object containing:
// - ground: meshes that downward raycasts can hit to find the walkable surface.
// - colliderCount: active Havok static physics bodies (useful for debug/tests).
// - tiles: optional 3D Tiles renderer instance (used only on Mars).
// - update(): optional per-frame hook (Mars uses this to stream and sync LOD tiles).
// - status(): human-readable HUD telemetry message.
// - dispose(): cleans up meshes, textures and Havok colliders when switching worlds.
export interface Environment {
    ground: Set<Mesh>;
    colliderCount: number;
    tiles?: TilesRenderer;
    update?(): void;
    status(supported: boolean): string;
    dispose(): void;
}

// === Section 2: Destination Catalogue & Coin Trail Offsets ===
// Each entry configures one option in the Landscape menu:
// - start: initial X/Y/Z landing coordinates in metres (Y is refined by raycasting).
// - coinOffsets: [dx, dz] metre offsets from `start` for the three collectible coins.
// - create(): factory function that builds the world inside the active Babylon scene.
interface Destination {
    label: string;
    start: Vector3;
    coinOffsets: readonly (readonly [number, number])[];
    create(scene: Scene): Environment;
}

export const destinations = {
    mars: { label: 'Mars', start: new Vector3(14, 3, -7), coinOffsets: [[-2, 22], [0, 13], [2, -13]], create: createMars },
    city: { label: 'City', start: new Vector3(27, 3, 12), coinOffsets: [[0, 15], [-18, 15], [0, -12]], create: scene => createLandscape(scene, 'city') },
    suburbs: { label: 'Suburbs', start: new Vector3(36, 3, 18), coinOffsets: [[0, 18], [24, 18], [0, -18]], create: scene => createLandscape(scene, 'suburbs') },
    countryside: { label: 'Countryside', start: new Vector3(0, 3, 0), coinOffsets: [[0, 9], [-8, 22], [20, -23]], create: scene => createLandscape(scene, 'countryside') },
} satisfies Record<string, Destination>;

export type LandscapeId = keyof typeof destinations;
