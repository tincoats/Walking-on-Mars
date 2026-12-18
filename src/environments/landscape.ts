// ============================================================================
// PROCEDURAL EARTH LANDSCAPES (src/environments/landscape.ts)
// Generates three repeatable 240 m x 240 m offline environments (City, Suburbs
// and Countryside) from mathematical height waves, 2D canvas DynamicTextures
// and primitive Babylon meshes with static Havok physics colliders.
// Adapted from the local landscape-mesh-generation-code project. Distances are in metres.
// ============================================================================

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
const size = 240;
const segments = 64;

// === Section 1: Seeded Randomness & Terrain Height Maths ===
// A deterministic Linear Congruential Generator (LCG) ensures seed 42 always produces
// the exact same building heights and tree positions on every reload and device.
function random(seed: number) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

// Combines broad hills with finer diagonal ripples. Full height is used in the
// countryside, while city and suburbs scale elevation down to 18% for gentle streets.
function height(x: number, z: number, style: Style) {
    const broad = Math.sin(x * .035) * 2.4 + Math.cos(z * .027) * 1.8;
    const detail = Math.sin((x + z) * .11) * .7 + Math.cos((x - z) * .08) * .45;
    return (broad + detail) * (style === 'countryside' ? 1 : .18);
}

// === Section 2: Procedural Terrain Mesh & Painted Road Texture ===
// Builds a 64 x 64 grid of triangles from `height()` and paints grass, pavements,
// side lanes and main roads onto a 1024 x 1024 2D canvas DynamicTexture. Painting
// roads onto the terrain texture avoids Z-fighting and lets roads follow the hills.
function createGround(scene: Scene, style: Style, surface: StandardMaterial) {
    const positions: number[] = [], indices: number[] = [], uvs: number[] = [], normals: number[] = [];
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
    VertexData.ComputeNormals(positions, indices, normals);
    const data = new VertexData();
    Object.assign(data, { positions, indices, uvs, normals });
    const ground = new Mesh('procedural-terrain', scene);
    data.applyToMesh(ground);

    const map = new DynamicTexture('roads and grass', 1024, scene, true);
    const ctx = map.getContext();
    ctx.scale(1024 / size, 1024 / size);
    ctx.translate(size / 2, size / 2);
    ctx.fillStyle = style === 'city' ? '#879678' : '#81995d';
    ctx.fillRect(-120, -120, size, size);
    // The side streets run halfway between the original building plots.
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
    map.update(false);
    surface.diffuseTexture = map;
    surface.backFaceCulling = false;
    ground.material = surface;
    return ground;
}

// === Section 3: Populating the World & Attaching Havok Colliders ===
// Assembles the chosen Earth style under one root TransformNode, tracks every
// material and static PhysicsAggregate, and returns a clean `dispose()` teardown.
export function createLandscape(scene: Scene, style: Style): Environment {
    const root = new TransformNode(style, scene);
    const materials: StandardMaterial[] = [];
    const bodies: PhysicsAggregate[] = [];
    const rng = random(42);
    function material(name: string, hex: string) {
        const m = new StandardMaterial(name, scene);
        m.diffuseColor = Color3.FromHexString(hex);
        m.specularColor.setAll(.06);
        materials.push(m);
        return m;
    }
    function solid(mesh: Mesh, shape: PhysicsShapeType) {
        mesh.computeWorldMatrix(true);
        bodies.push(new PhysicsAggregate(mesh, shape, { mass: 0, friction: .9 }, scene));
    }

    const terrain = createGround(scene, style, material('ground', '#ffffff'));
    terrain.parent = root;
    solid(terrain, PhysicsShapeType.MESH);
    const bark = material('bark', '#694c37');
    const leaves = material('leaves', '#447743');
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

    // === Section 4: Countryside vs. City & Suburbs Layout Builders ===
    // Countryside places a flat water pond and scatters 85 trees away from the road and water.
    // City (18 m grid) and Suburbs (24 m grid) tile a procedural window texture onto solid box
    // buildings, adding pitched pyramid roofs and garden trees to suburban plots.
    if (style === 'countryside') {
        const pond = MeshBuilder.CreateGround('pond', { width: 48, height: 32 }, scene);
        pond.parent = root;
        pond.position.set(45, .5, -35);
        pond.material = material('water', '#4b89a1');
        for (let i = 0; i < 85; i++) {
            const x = (rng() - .5) * 210, z = (rng() - .5) * 210;
            if (Math.abs(x + z * .35) < 7 || (x > 18 && x < 72 && z > -55 && z < -15)) continue;
            tree(x, z, .55 + rng() * .8);
        }
    } else {
        const city = style === 'city';
        const spacing = city ? 18 : 24, limit = city ? 90 : 96;
        const width = city ? 11 : 12, depth = city ? 11 : 10;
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
                if (!x || !z) continue;
                const h = city ? 8 + rng() * 28 : 4 + rng() * 2;
                const wallUV = new Vector4(0, 0, 3, Math.max(1, Math.round(h / 3)));
                const capUV = new Vector4(0, 0, .05, .05);
                const box = MeshBuilder.CreateBox(city ? 'city-building' : 'suburban-house', {
                    width, depth, height: h + 1, faceUV: [wallUV, wallUV, wallUV, wallUV, capUV, capUV],
                }, scene);
                box.parent = root;
                box.material = walls;
                box.position.set(x, height(x, z, style) + (h - 1) / 2, z);
                solid(box, PhysicsShapeType.BOX);
                if (!city) {
                    const top = MeshBuilder.CreateCylinder('house-roof', { height: 2.4, diameterTop: 0, diameterBottom: 1.4142, tessellation: 4 }, scene);
                    top.parent = root;
                    top.rotation.y = Math.PI / 4;
                    top.scaling.set(width + .8, 1, depth + .8);
                    top.position.set(x, height(x, z, style) + h + 1.2, z);
                    top.material = roof;
                    tree(x + 7, z + 6, .7 + rng() * .4);
                }
            }
        }
    }
    return {
        ground: new Set([terrain]), colliderCount: bodies.length,
        status: () => 'Exploring',
        dispose() {
            for (const body of bodies) body.dispose();
            root.dispose();
            for (const mat of materials) mat.dispose(false, true);
        },
    };
}
