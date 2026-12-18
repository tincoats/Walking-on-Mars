// ============================================================================
// STREAMED MARS TERRAIN (src/environments/mars.ts)
// Streams real Curiosity Rover photogrammetry of Dingo Gap (Gale Crater) from
// NASA's 3D Tiles sample data and keeps Havok triangle-mesh colliders in sync
// as low-detail and high-detail terrain tiles swap in and out.
// ============================================================================

import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { TilesRenderer } from '3d-tiles-renderer/babylonjs';
import type { Environment } from './index';

export function createMars(scene: Scene): Environment {
    // === Section 1: Streamed NASA 3D Tiles Setup ===
    // This NASA tileset describes the Dingo Gap surface. The renderer downloads
    // coarser tiles first and streams finer tiles as the camera approaches.
    const url = 'https://raw.githubusercontent.com/NASA-AMMOS/3DTilesSampleData/master/msl-dingo-gap/0528_0260184_to_s64o256_colorize/0528_0260184_to_s64o256_colorize/0528_0260184_to_s64o256_colorize_tileset.json';
    const tiles = new TilesRenderer(url, scene);
    // Rotate +90 degrees around X to convert the tileset's Z-up orientation to Babylon's Y-up world.
    tiles.group.rotation.x = Math.PI / 2;
    // Lower screen-space error targets request sharper terrain detail sooner (4 pixels of allowed error).
    tiles.errorTarget = 4;

    const colliders = new Map<Mesh, PhysicsAggregate>();
    const terrain = new Set<Mesh>();

    // === Section 2: Synchronising Havok Colliders with Visible LOD Tiles ===
    // 3D Tiles constantly enable higher-detail meshes and disable coarser ones.
    // Every frame we:
    // 1. Attach a static (mass: 0) triangle-mesh collider to any newly visible tile mesh.
    // 2. Dispose the collider of any tile mesh that was hidden or unloaded so invisible
    //    old LOD geometry never blocks the character or leaks physics memory.
    function syncTerrain() {
        const visible = new Set<Mesh>();
        for (const mesh of tiles.group.getChildMeshes()) {
            if (!(mesh instanceof Mesh) || !mesh.isEnabled() || mesh.getTotalVertices() === 0)
                continue;
            visible.add(mesh);
            terrain.add(mesh);
            mesh.isPickable = true;
            if (!colliders.has(mesh)) {
                mesh.computeWorldMatrix(true);
                const aggregate = new PhysicsAggregate(mesh, PhysicsShapeType.MESH, { mass: 0, friction: .9, restitution: 0 }, scene);
                colliders.set(mesh, aggregate);
            }
        }
        for (const [mesh, aggregate] of colliders)
            if (!visible.has(mesh) || mesh.isDisposed()) {
                aggregate.dispose();
                colliders.delete(mesh);
                terrain.delete(mesh);
            }
    }
    // === Section 3: Tile Lifecycle Events & Environment Handle ===
    // Immediately free Havok colliders whenever the 3D Tiles LRU cache evicts a tile model.
    tiles.addEventListener('dispose-model', ({ scene: root }) => { for (const mesh of root.getChildMeshes()) {
        if (mesh instanceof Mesh) {
            colliders.get(mesh)?.dispose();
            colliders.delete(mesh);
            terrain.delete(mesh);
        }
    } });
    let terrainError = false;
    tiles.addEventListener('load-error', ({ error }) => {
        console.error('Terrain load failed', error);
        terrainError = true;
    });
    return {
        ground: terrain, tiles,
        get colliderCount() { return colliders.size; },
        update() { tiles.update(); syncTerrain(); },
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
}
