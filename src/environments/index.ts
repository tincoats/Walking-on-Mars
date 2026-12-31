/**
 * Environment contract and destination registry (imported by src/main.ts and src/coins.ts).
 *
 * Why this file exists:
 * - Streamed NASA Mars 3D Tiles (`./mars.ts`) and procedurally generated Earth worlds
 *   (`./landscape.ts`) are built in completely different ways, yet both return an object
 *   matching the `Environment` interface below.
 * - Because of that shared contract, `src/main.ts` and `src/coins.ts` can land the player,
 *   raycast ground height, update HUD status, and dispose worlds without special-casing
 *   how each world's geometry is produced.
 * - Adding a new playable world to the `<select id="landscape">` menu only requires adding
 *   one entry to `destinations`.
 */

import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TilesRenderer } from '3d-tiles-renderer/babylonjs';
import { createMars } from './mars';
import { createLandscape } from './landscape';

// #region Environment Interface
/**
 * Common handle returned by every playable landscape while it is active in the scene.
 */
export interface Environment {
    /** Walkable terrain/road meshes tested by downward ground raycasts (`groundAt` in main.ts). */
    ground: Set<Mesh>;

    /** Count of active static Havok physics colliders (exposed on `window.marsDebug` for tests). */
    colliderCount: number;

    /** Active 3D Tiles renderer instance, present only on streamed worlds such as Mars. */
    tiles?: TilesRenderer;

    /** Optional per-frame hook; Mars uses this to stream LOD tiles and sync physics colliders. */
    update?(): void;

    /** Returns the telemetry `#status` text (`supported` indicates whether ground exists beneath the player). */
    status(supported: boolean): string;

    /** Removes all meshes, materials, textures, and Havok colliders created by this world. */
    dispose(): void;
}
// #endregion

// #region Destinations Registry
/**
 * Static configuration for one selectable entry in the Landscape dropdown menu.
 */
interface Destination {
    /** Display name shown inside `<select id="landscape">` and HUD headings. */
    label: string;

    /** Starting world X/Y/Z coordinates in metres (exact landing Y is refined by raycasting). */
    start: Vector3;

    /** `[dx, dz]` horizontal offsets in metres from `start` for placing the world's three coins. */
    coinOffsets: readonly (readonly [number, number])[];

    /** Factory function that constructs the 3D environment inside the persistent Babylon.js scene. */
    create(scene: Scene): Environment;
}

/**
 * Catalogue of all playable landscapes, in the order they appear in `<select id="landscape">`.
 *
 * Using TypeScript's `satisfies` operator checks that every entry conforms to `Destination`
 * without widening the object keys to `string`, allowing `LandscapeId` below to infer the
 * exact union `'mars' | 'city' | 'suburbs' | 'countryside'`.
 */
export const destinations = {
    mars: {
        label: 'Mars',
        start: new Vector3(14, 3, -7),
        coinOffsets: [[-2, 22], [0, 13], [2, -13]],
        create: createMars
    },
    city: {
        label: 'City',
        start: new Vector3(27, 3, 12),
        coinOffsets: [[0, 15], [-18, 15], [0, -12]],
        create: scene => createLandscape(scene, 'city')
    },
    suburbs: {
        label: 'Suburbs',
        start: new Vector3(36, 3, 18),
        coinOffsets: [[0, 18], [24, 18], [0, -18]],
        create: scene => createLandscape(scene, 'suburbs')
    },
    countryside: {
        label: 'Countryside',
        start: new Vector3(0, 3, 0),
        coinOffsets: [[0, 9], [-8, 22], [20, -23]],
        create: scene => createLandscape(scene, 'countryside')
    },
} satisfies Record<string, Destination>;

/** Union of valid landscape keys (`'mars' | 'city' | 'suburbs' | 'countryside'`). */
export type LandscapeId = keyof typeof destinations;
// #endregion
