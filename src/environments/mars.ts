/**
 * Streamed Martian terrain environment (registered under `destinations.mars` in ./index.ts).
 *
 * How real NASA terrain becomes walkable in the browser:
 * 1. Uses `TilesRenderer` (`3d-tiles-renderer/babylonjs`) to stream NASA Curiosity Rover
 *    photogrammetry of Dingo Gap (Gale Crater) in the hierarchical OGC 3D Tiles format.
 *    Coarse overview tiles download first, and higher-detail child tiles stream in as the
 *    camera moves closer.
 * 2. Because `TilesRenderer` only manages visual meshes (not physics), `syncTerrain()`
 *    bridges graphics and Havok on every frame:
 *      • Attaches a static (`mass: 0`) triangle-mesh Havok collider to each newly visible tile.
 *      • Immediately disposes the collider of any tile disabled by a Level-of-Detail (LOD)
 *        swap so invisible coarse geometry never blocks the player or leaks physics memory.
 */

import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { TilesRenderer } from '3d-tiles-renderer/babylonjs';
import type { Environment } from './index';

/**
 * Creates the streamed Mars 3D Tiles renderer, keeps Havok triangle colliders synchronised
 * with visible LOD tiles, and returns the shared `Environment` handle.
 */
export function createMars(scene: Scene): Environment {
    // #region NASA 3D Tiles Streamer Setup
    // Root tileset JSON describing the bounding volumes and LOD hierarchy for Dingo Gap.
    const url = 'https://raw.githubusercontent.com/NASA-AMMOS/3DTilesSampleData/master/msl-dingo-gap/0528_0260184_to_s64o256_colorize/0528_0260184_to_s64o256_colorize/0528_0260184_to_s64o256_colorize_tileset.json';
    const tiles = new TilesRenderer(url, scene);

    // Geospatial 3D Tiles datasets use +Z as up; rotating +90° around X aligns the surface with Babylon's +Y up axis.
    tiles.group.rotation.x = Math.PI / 2;

    // Maximum screen-space geometric error in pixels before refined child tiles are requested (lower = sharper sooner).
    tiles.errorTarget = 4;

    // Active Havok triangle-mesh colliders keyed by their corresponding visible Babylon Mesh.
    const colliders = new Map<Mesh, PhysicsAggregate>();
    // Enabled terrain meshes exposed as `environment.ground` for downward raycasts in main.ts and coins.ts.
    const terrain = new Set<Mesh>();
    // #endregion

    // #region LOD Havok Collider Synchronisation
    /**
     * Reconciles Havok static mesh colliders and `terrain` raycast targets with whichever
     * LOD tile meshes `TilesRenderer` has enabled for the current frame.
     */
    function syncTerrain() {
        const visible = new Set<Mesh>();

        // Pass 1: Ensure every non-empty, currently enabled tile mesh is pickable and has a Havok collider.
        for (const mesh of tiles.group.getChildMeshes()) {
            if (!(mesh instanceof Mesh) || !mesh.isEnabled() || mesh.getTotalVertices() === 0)
                continue;
            visible.add(mesh);
            terrain.add(mesh);
            // Allow `scene.pickWithRay` (`groundAt` in main.ts) to intersect this tile mesh.
            mesh.isPickable = true;

            if (!colliders.has(mesh)) {
                // Force the world matrix (including `tiles.group.rotation.x`) up to date before Havok reads the vertices.
                mesh.computeWorldMatrix(true);
                const aggregate = new PhysicsAggregate(
                    mesh,
                    PhysicsShapeType.MESH,
                    { mass: 0, friction: .9, restitution: 0 },
                    scene
                );
                colliders.set(mesh, aggregate);
            }
        }

        // Pass 2: Remove colliders for tiles that were hidden by an LOD swap or disposed since the last frame.
        for (const [mesh, aggregate] of colliders)
            if (!visible.has(mesh) || mesh.isDisposed()) {
                aggregate.dispose();
                colliders.delete(mesh);
                terrain.delete(mesh);
            }
    }
    // #endregion

    // #region Cache Eviction, Error Handling & Environment Handle
    // Also free Havok colliders immediately when the 3D Tiles LRU cache unloads distant off-screen models.
    tiles.addEventListener('dispose-model', ({ scene: root }) => {
        for (const mesh of root.getChildMeshes()) {
            if (mesh instanceof Mesh) {
                colliders.get(mesh)?.dispose();
                colliders.delete(mesh);
                terrain.delete(mesh);
            }
        }
    });

    // Flag network failures so the `#status` HUD can prompt offline players to switch to an Earth landscape.
    let terrainError = false;
    tiles.addEventListener('load-error', ({ error }) => {
        console.error('Terrain load failed', error);
        terrainError = true;
    });

    return {
        ground: terrain,
        tiles,
        get colliderCount() {
            return colliders.size;
        },
        update() {
            tiles.update();
            syncTerrain();
        },
        status(supported) {
            if (terrainError) return 'Terrain failed to load. Check your connection or choose another landscape.';
            return `${supported ? 'Exploring' : 'Waiting for terrain'} · ${tiles.visibleTiles.size} tiles`;
        },
        dispose() {
            for (const collider of colliders.values()) collider.dispose();
            colliders.clear();
            terrain.clear();
            tiles.dispose();
        },
    };
    // #endregion
}
