/**
 * Procedural Earth landscapes (registered for `city`, `suburbs`, and `countryside` in ./index.ts).
 *
 * Adapted from the local `landscape-mesh-generation-code` project (all distances in metres).
 *
 * How three complete 240 m × 240 m worlds are generated offline with zero external textures:
 * 1. A seeded random number generator (`random(42)`) and layered sine/cosine waves (`height()`)
 *    produce identical hills, towers, houses, and trees on every browser and reload.
 * 2. `createGround()` builds a 64 × 64 custom `VertexData` terrain mesh and paints grass,
 *    pavements, roads, lane markings, or a country track onto a 1024 × 1024 2D HTML5 Canvas
 *    `DynamicTexture` — draping roads smoothly over hills with zero Z-fighting flicker.
 * 3. `createLandscape()` populates the terrain with primitive Babylon.js meshes (ponds, trees,
 *    repeating-window buildings, and pitched suburban roofs), attaches static Havok colliders,
 *    and disposes every mesh, physics body, material, and dynamic texture cleanly on world switch.
 */

import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import type { Scene } from '@babylonjs/core/scene';
import type { Environment } from './index';

type Style = 'city' | 'suburbs' | 'countryside';

// Width and depth of each procedural world in metres (-120 m to +120 m on X and Z).
const size = 240;
// Number of grid subdivisions along each terrain edge (64 × 64 cells = 8,192 triangles).
const segments = 64;

// #region Seeded Randomness & Terrain Height Maths
/**
 * Returns a deterministic pseudo-random generator yielding numbers in `[0, 1)`.
 * Using a fixed seed (unlike `Math.random()`) guarantees that random building heights
 * and tree positions never shift onto roads or cover fixed coin coordinates.
 */
function random(seed: number) {
    return () => {
        // 32-bit Linear Congruential Generator (Numerical Recipes constants); `>>> 0` keeps unsigned uint32.
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

/**
 * Evaluates terrain elevation (Y in metres) at world coordinates `(x, z)`.
 * Combines broad rolling hills with finer diagonal ripples, scaled down to 18% in towns
 * so city and suburban streets have gentle gradients.
 */
function height(x: number, z: number, style: Style) {
    const broad = Math.sin(x * .035) * 2.4 + Math.cos(z * .027) * 1.8;
    const detail = Math.sin((x + z) * .11) * .7 + Math.cos((x - z) * .08) * .45;
    return (broad + detail) * (style === 'countryside' ? 1 : .18);
}
// #endregion

// #region Procedural Terrain Mesh & Painted Road Canvas
/**
 * Builds the 240 m × 240 m ground mesh from `height()` and paints grass and roads
 * onto a 1024 × 1024 2D canvas `DynamicTexture` wrapped directly across those triangles.
 */
function createGround(scene: Scene, style: Style, surface: StandardMaterial) {
    const positions: number[] = [], indices: number[] = [], uvs: number[] = [], normals: number[] = [];

    // Sample a (segments + 1) × (segments + 1) vertex grid across [-120 m, +120 m] and stitch two triangles per cell.
    for (let z = 0; z <= segments; z++) {
        for (let x = 0; x <= segments; x++) {
            const px = size * (x / segments - .5), pz = size * (z / segments - .5);
            positions.push(px, height(px, pz, style), pz);
            uvs.push(x / segments, z / segments);
            if (x < segments && z < segments) {
                const i = z * (segments + 1) + x;
                indices.push(i, i + 1, i + segments + 1, i + 1, i + segments + 2, i + segments + 1);
            }
        }
    }

    // Calculate smooth per-vertex normals for sunlight shading and apply geometry to a Babylon Mesh.
    VertexData.ComputeNormals(positions, indices, normals);
    const data = new VertexData();
    Object.assign(data, { positions, indices, uvs, normals });
    const ground = new Mesh('procedural-terrain', scene);
    data.applyToMesh(ground);

    // Create an in-memory 1024 × 1024 HTML5 2D canvas texture.
    // Scaling by `1024 / size` and translating to the centre lets us draw directly in world metres (-120..+120).
    const map = new DynamicTexture('roads and grass', 1024, scene, true);
    const ctx = map.getContext();
    ctx.scale(1024 / size, 1024 / size);
    ctx.translate(size / 2, size / 2);

    // Base grass fill across the whole 240 m × 240 m terrain.
    ctx.fillStyle = style === 'city' ? '#879678' : '#81995d';
    ctx.fillRect(-120, -120, size, size);

    // Paint a grid of side streets and pale pavement kerbs midway between building plots in City and Suburbs.
    if (style !== 'countryside') {
        const spacing = style === 'city' ? 18 : 24;
        const lane = style === 'city' ? 4 : 4.5;
        for (let street = spacing * 1.5; street < 106; street += spacing) {
            for (const centre of [-street, street]) {
                ctx.fillStyle = '#a6a396';
                ctx.fillRect(centre - lane / 2 - .65, -106, lane + 1.3, 212);
                ctx.fillRect(-106, centre - lane / 2 - .65, 212, lane + 1.3);
                ctx.fillStyle = '#666b6c';
                ctx.fillRect(centre - lane / 2, -106, lane, 212);
                ctx.fillRect(-106, centre - lane / 2, 212, lane);
            }
        }
    }

    // Paint either an angled dirt lane (countryside) or main crossroads with dashed centre lines (towns).
    if (style === 'countryside') ctx.rotate(.35);
    const width = style === 'city' ? 12 : style === 'suburbs' ? 8 : 5;
    ctx.fillStyle = style === 'countryside' ? '#ad9676' : '#585e63';
    ctx.fillRect(-width / 2, -170, width, 340);
    if (style !== 'countryside') {
        ctx.fillRect(-120, -width / 2, size, width);
        ctx.fillStyle = '#dbd1ac';
        for (let i = -116; i < 120; i += 10) {
            if (Math.abs(i) < width) continue;
            ctx.fillRect(-.12, i, .24, 4);
            ctx.fillRect(i, -.12, 4, .24);
        }
    }

    // Upload the 2D canvas pixels to WebGL (`invertY = false` matches canvas Y with mesh Z UVs).
    map.update(false);
    surface.diffuseTexture = map;
    surface.backFaceCulling = false;
    ground.material = surface;
    return ground;
}
// #endregion

/**
 * Generates the requested offline Earth environment (`'city'`, `'suburbs'`, or `'countryside'`)
 * with static Havok colliders and returns its `Environment` handle.
 */
export function createLandscape(scene: Scene, style: Style): Environment {
    // #region Shared Helpers, Ground Collider & Trees
    // Parent every mesh under `root` so `root.dispose()` removes all world geometry in one call.
    const root = new TransformNode(style, scene);
    const materials: StandardMaterial[] = [];
    const bodies: PhysicsAggregate[] = [];
    const rng = random(42);

    /** Creates a low-glare StandardMaterial and records it for disposal when leaving the world. */
    function material(name: string, hex: string) {
        const m = new StandardMaterial(name, scene);
        m.diffuseColor = Color3.FromHexString(hex);
        m.specularColor.setAll(.06);
        materials.push(m);
        return m;
    }

    /** Attaches an immovable (`mass: 0`) Havok collider to `mesh` and tracks it for cleanup. */
    function solid(mesh: Mesh, shape: PhysicsShapeType) {
        mesh.computeWorldMatrix(true);
        bodies.push(new PhysicsAggregate(mesh, shape, { mass: 0, friction: .9 }, scene));
    }

    // Build the terrain mesh with white base tint (so texture colours show unaltered) and make it solid.
    const terrain = createGround(scene, style, material('ground', '#ffffff'));
    terrain.parent = root;
    solid(terrain, PhysicsShapeType.MESH);

    const bark = material('bark', '#694c37');
    const leaves = material('leaves', '#447743');

    /** Places a tree rooted on the terrain at `(x, z)` with a solid trunk collider and low-poly foliage crown. */
    function tree(x: number, z: number, scale: number) {
        const y = height(x, z, style);
        const trunk = MeshBuilder.CreateCylinder('tree-trunk', { height: 2.5 * scale, diameter: .35 * scale, tessellation: 8 }, scene);
        trunk.parent = root;
        trunk.material = bark;
        trunk.position.set(x, y + 1.25 * scale, z);
        solid(trunk, PhysicsShapeType.CYLINDER);
        const crown = MeshBuilder.CreateSphere('tree-crown', { diameter: 3.5 * scale, segments: 6 }, scene);
        crown.parent = root;
        crown.material = leaves;
        crown.position.set(x, y + 3 * scale, z);
    }
    // #endregion

    // #region Countryside vs. City & Suburbs Layout Builders
    if (style === 'countryside') {
        // Place a flat water surface at y = 0.5 m across a natural valley around (45, -35) to form a pond.
        const pond = MeshBuilder.CreateGround('pond', { width: 48, height: 32 }, scene);
        pond.parent = root;
        pond.position.set(45, .5, -35);
        pond.material = material('water', '#4b89a1');

        // Scatter up to 85 trees, skipping coordinates on the 0.35 rad rotated dirt lane or inside the pond area.
        for (let i = 0; i < 85; i++) {
            const x = (rng() - .5) * 210, z = (rng() - .5) * 210;
            if (Math.abs(x + z * .35) < 7 || (x > 18 && x < 72 && z > -55 && z < -15)) continue;
            tree(x, z, .55 + rng() * .8);
        }
    } else {
        const city = style === 'city';
        const spacing = city ? 18 : 24, limit = city ? 90 : 96;
        const width = city ? 11 : 12, depth = city ? 11 : 10;

        // Paint a 128 × 128 tileable two-window facade texture (cool grey for city towers, warm buff for houses).
        const walls = material('facades', '#ffffff');
        const facade = new DynamicTexture('windows', 128, scene, true);
        facade.wrapU = Texture.WRAP_ADDRESSMODE;
        facade.wrapV = Texture.WRAP_ADDRESSMODE;
        const ctx = facade.getContext();
        ctx.fillStyle = city ? '#a3acaf' : '#d6b696';
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = city ? '#536c78' : '#506477';
        ctx.fillRect(14, 24, 44, 62);
        ctx.fillRect(70, 24, 44, 62);
        facade.update();
        walls.diffuseTexture = facade;

        const roof = material('roofs', '#925f4b');

        for (let x = -limit; x <= limit; x += spacing) {
            for (let z = -limit; z <= limit; z += spacing) {
                // Leave x = 0 and z = 0 clear for the main crossroads avenues running through the origin.
                if (!x || !z) continue;

                const h = city ? 8 + rng() * 28 : 4 + rng() * 2;
                // Tile 3 window pairs across each wall and ~1 row every 3 m of height; use a solid corner patch for top/bottom caps.
                const wallUV = new Vector4(0, 0, 3, Math.max(1, Math.round(h / 3)));
                const capUV = new Vector4(0, 0, .05, .05);
                // Add 1 m of extra foundation depth (`height: h + 1`) sunk below `height(x, z)` so bases never float on slopes.
                const box = MeshBuilder.CreateBox(city ? 'city-building' : 'suburban-house', {
                    width, depth, height: h + 1, faceUV: [wallUV, wallUV, wallUV, wallUV, capUV, capUV],
                }, scene);
                box.parent = root;
                box.material = walls;
                box.position.set(x, height(x, z, style) + (h - 1) / 2, z);
                solid(box, PhysicsShapeType.BOX);

                if (!city) {
                    // A 4-sided cone (`tessellation: 4`, `diameterBottom: √2 ≈ 1.4142`) rotated 45° creates a unit-square pyramid roof.
                    const top = MeshBuilder.CreateCylinder('house-roof', { height: 2.4, diameterTop: 0, diameterBottom: 1.4142, tessellation: 4 }, scene);
                    top.parent = root;
                    top.rotation.y = Math.PI / 4;
                    // Scale slightly wider than the house (`+ 0.8 m`) for overhanging eaves, and plant a garden tree nearby.
                    top.scaling.set(width + .8, 1, depth + .8);
                    top.position.set(x, height(x, z, style) + h + 1.2, z);
                    top.material = roof;
                    tree(x + 7, z + 6, .7 + rng() * .4);
                }
            }
        }
    }
    // #endregion

    // #region Environment Handle & Cleanup
    return {
        ground: new Set([terrain]),
        colliderCount: bodies.length,
        status: () => 'Exploring',
        dispose() {
            for (const body of bodies) body.dispose();
            root.dispose();
            // `dispose(false, true)` also frees any DynamicTextures (road map & window facade) owned by materials.
            for (const mat of materials) mat.dispose(false, true);
        },
    };
    // #endregion
}
