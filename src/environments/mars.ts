import type { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { TilesRenderer } from '3d-tiles-renderer/babylonjs';
import type { Environment } from './index';

export function createMars(scene: Scene): Environment {
    // This NASA tileset describes the Dingo Gap surface. The renderer streams more detailed tiles as the camera approaches.
    const url = 'https://raw.githubusercontent.com/NASA-AMMOS/3DTilesSampleData/master/msl-dingo-gap/0528_0260184_to_s64o256_colorize/0528_0260184_to_s64o256_colorize/0528_0260184_to_s64o256_colorize_tileset.json';
    const tiles = new TilesRenderer(url, scene);
    tiles.group.rotation.x = Math.PI / 2;
    tiles.errorTarget = 4;
    const colliders = new Map<Mesh, PhysicsAggregate>();
    const terrain = new Set<Mesh>();
    // Keep collision geometry exactly in step with the visible terrain LOD.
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
