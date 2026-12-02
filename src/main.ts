import './style.css';
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { Ray } from '@babylonjs/core/Culling/ray';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { HavokPlugin } from '@babylonjs/core/Physics/v2/Plugins/havokPlugin';
import '@babylonjs/core/Physics/v2/physicsEngineComponent';
import '@babylonjs/core/Physics/joinedPhysicsEngineComponent';
import '@babylonjs/loaders/glTF';
import HavokPhysics from '@babylonjs/havok';
import { TilesRenderer } from '3d-tiles-renderer/babylonjs';
import { Input } from './input';
import { loadCoins } from './coins';
const status = document.querySelector<HTMLElement>('#status')!;
const hint = document.querySelector<HTMLElement>('#hint')!;
const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const help = document.querySelector<HTMLElement>('#help')!;
document.querySelector('#instructions')!.addEventListener('click', e => {
    help.hidden = !help.hidden;
    const button = e.currentTarget as HTMLButtonElement;
    button.textContent = help.hidden ? 'Show controls' : 'Hide controls';
    button.setAttribute('aria-expanded', String(!help.hidden));
});
// Build the scene once. The render loop below then updates the terrain, character and camera each frame.
async function start() {
    const engine = new Engine(canvas, true, { useLargeWorldRendering: true });
    // Cap the render resolution at two device pixels per CSS pixel to limit the GPU load on phones.
    engine.setHardwareScalingLevel(1 / Math.min(devicePixelRatio, 2));
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.clearColor = new Color4(0.34, 0.22, 0.16, 1);
    // The scene uses metres and Y points up, so Martian gravity acts along negative Y.
    if (!scene.enablePhysics(new Vector3(0, -3.71, 0), new HavokPlugin(true, await HavokPhysics())))
        throw new Error('Havok physics could not initialise');
    const camera = new ArcRotateCamera('follow', -Math.PI / 2, 1.05, 7, new Vector3(0, 2, 0), scene);
    camera.minZ = .1;
    camera.maxZ = 3000;
    camera.lowerRadiusLimit = 3;
    camera.upperRadiusLimit = 35;
    camera.lowerBetaLimit = .2;
    camera.upperBetaLimit = 1.45;
    // Keep wheel zoom. Custom handlers below handle mouse orbit, and Input handles keyboard and touch.
    camera.attachControl(canvas, true);
    camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
    camera.inputs.removeByType('ArcRotateCameraPointersInput');
    let mouse: {
        x: number;
        y: number;
    } | null = null;
    canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && e.button === 0) {
        mouse = { x: e.clientX, y: e.clientY };
        canvas.setPointerCapture(e.pointerId);
    } });
    canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && mouse) {
        camera.alpha -= (e.clientX - mouse.x) * .007;
        camera.beta = Math.max(.2, Math.min(1.45, camera.beta + (e.clientY - mouse.y) * .007));
        mouse = { x: e.clientX, y: e.clientY };
    } });
    const stopMouse = () => { mouse = null; };
    canvas.addEventListener('pointerup', stopMouse);
    canvas.addEventListener('pointercancel', stopMouse);
    window.addEventListener('blur', stopMouse);
    const light = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
    light.intensity = 1.2;
    light.groundColor = new Color3(.32, .2, .13);
    const sun = new DirectionalLight('sun', new Vector3(-.4, -1, .3), scene);
    sun.intensity = 1.6;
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
    tiles.addEventListener('load-error', ({ error }) => { console.error('Terrain load failed', error); terrainError = true; status.textContent = 'Terrain failed to load — check internet and reload'; });
    status.textContent = 'Loading character and Mars terrain…';
    const loaded = await SceneLoader.ImportMeshAsync('', `${import.meta.env.BASE_URL}assets/`, 'tinManA2c.glb', scene);
    const visual = new TransformNode('character-visual', scene);
    // Parent the complete GLB root to preserve its handedness conversion and skeleton.
    for (const mesh of loaded.meshes)
        if (!mesh.parent)
            mesh.parent = visual;
    const bounds = visual.getHierarchyBoundingVectors(true);
    const height = bounds.max.y - bounds.min.y;
    if (!Number.isFinite(height) || height <= 0)
        throw new Error('Character model has invalid bounds');
    // Scale the model to 1.8 metres, then align its feet with the bottom of the 1.9-metre physics capsule.
    visual.scaling.setAll(1.8 / height);
    visual.computeWorldMatrix(true);
    const aligned = visual.getHierarchyBoundingVectors(true);
    visual.position.y = -.95 - aligned.min.y;
    const capsule = MeshBuilder.CreateCapsule('character-body', { height: 1.9, radius: .35 }, scene);
    capsule.isVisible = false;
    visual.parent = capsule;
    capsule.position.set(0, 500, 0);
    visual.setEnabled(false);
    const body = new PhysicsAggregate(capsule, PhysicsShapeType.CAPSULE, { mass: 70, friction: .8, restitution: 0 }, scene);
    // Keep the capsule upright on slopes. Turning the visible character is handled independently below.
    body.body.setMassProperties({ inertia: Vector3.Zero() });
    let landed = false;
    let spawn: Vector3 | null = null;
    let animation: AnimationGroup | undefined;
    const animations = new Map(loaded.animationGroups.map(a => [a.name, a]));
    loaded.animationGroups.forEach(a => a.stop());
    // The update loop asks for an animation every frame. Keep the current clip playing until the movement state changes.
    function play(name: string) { const next = animations.get(name); if (next === animation)
        return; animation?.stop(); next?.start(true); animation = next; }
    // Cast a ray straight down at a world X/Z coordinate to find the current terrain surface there.
    function groundAt(x: number, z: number) {
        return scene.pickWithRay(new Ray(new Vector3(x, 1000, z), new Vector3(0, -1, 0), 2000), m => terrain.has(m as Mesh) && m.isEnabled());
    }
    const updateCoins = await loadCoins(scene, document.querySelector<HTMLElement>('#coin-count')!);
    const groundHeight = (x: number, z: number) => groundAt(x, z)?.pickedPoint?.y;

    function teleport(point: Vector3) {
        capsule.position.copyFrom(point);
        body.body.disablePreStep = false;
        body.body.setLinearVelocity(Vector3.Zero());
        body.body.setAngularVelocity(Vector3.Zero());
    }
    function reset() { if (spawn) {
        // A more detailed tile may have loaded since landing, so measure the ground height again before returning.
        const hit = groundAt(spawn.x, spawn.z);
        teleport(hit?.pickedPoint ? hit.pickedPoint.add(new Vector3(0, 1.3, 0)) : spawn);
        input.clear();
    } }
    const input = new Input(canvas, camera, reset);
    document.querySelector('#reset')!.addEventListener('click', reset);
    if (import.meta.env.DEV)
        Object.assign(window, { marsDebug: { scene, capsule, body, tiles, input, camera, groundAt, get landed() { return landed; }, get spawn() { return spawn; }, get colliderCount() { return colliders.size; } } });
    let time = 0;
    scene.onBeforeRenderObservable.add(() => {
        tiles.update();
        syncTerrain();
        if (!landed && terrain.size) {
            // Prefer the origin, then search the loaded patch for a valid surface.
            let hit = groundAt(0, 0);
            if (!hit?.hit) {
                for (const mesh of terrain) {
                    const center = mesh.getBoundingInfo().boundingBox.centerWorld;
                    hit = groundAt(center.x, center.z);
                    if (hit?.hit)
                        break;
                }
            }
            if (hit?.pickedPoint) {
                spawn = hit.pickedPoint.add(new Vector3(0, 1.3, 0));
                teleport(spawn);
                landed = true;
                visual.setEnabled(true);
                hint.textContent = 'Landing complete. Follow the three spinning coins. Walk through each one to collect it.';
                play('idleAction');
            }
        }
        if (!landed) {
            body.body.setLinearVelocity(Vector3.Zero());
            return;
        }
        if (spawn) updateCoins(spawn, capsule.position, groundHeight);
        const movement = input.movement();
        // Project the camera view onto the ground so an upward stroke walks away from the camera at any orbit angle.
        const forward = camera.target.subtract(camera.position);
        forward.y = 0;
        forward.normalize();
        const right = Vector3.Cross(forward, Vector3.Up()).normalize();
        let direction = forward.scale(movement.z).add(right.scale(movement.x));
        // Two keys held diagonally should cover the same distance per second as a single key.
        if (direction.length() > 1)
            direction.normalize();
        const surface = groundAt(capsule.position.x, capsule.position.z);
        // Freeze at a streaming boundary rather than falling through an unloaded tile.
        const safe = surface?.hit && surface.pickedPoint;
        const speed = movement.running ? 4 : 2;
        const velocity = body.body.getLinearVelocity();
        if (safe) {
            if (direction.lengthSquared() > .001) {
                const ahead = groundAt(capsule.position.x + direction.x * .65, capsule.position.z + direction.z * .65);
                if (!ahead?.hit)
                    direction = Vector3.Zero();
            }
            // Input controls horizontal speed. Keep the vertical velocity that Havok calculated for gravity and ground contact.
            body.body.setLinearVelocity(new Vector3(direction.x * speed, velocity.y, direction.z * speed));
            const moving = direction.lengthSquared() > .001;
            // The imported character faces +Z at zero yaw.
            if (moving)
                visual.rotation.y = Math.atan2(direction.x, direction.z);
            play(moving ? (movement.running ? 'jogAction' : 'walkAction') : 'idleAction');
            if (capsule.position.y < surface.pickedPoint!.y - 2)
                reset();
        }
        else {
            body.body.setLinearVelocity(Vector3.Zero());
            play('idleAction');
        }
        if (capsule.position.y < -300)
            reset();
        // Move the orbit centre with the character so the player keeps their chosen camera angle and zoom.
        camera.target.copyFrom(capsule.position).addInPlace(new Vector3(0, .5, 0));
        time += engine.getDeltaTime();
        if (time > 500) {
            if (!terrainError)
                status.textContent = `${safe ? 'Exploring' : 'Waiting for terrain'} · ${tiles.visibleTiles.size} tiles`;
            time = 0;
        }
    });
    engine.runRenderLoop(() => scene.render());
    window.addEventListener('resize', () => engine.resize());
}
start().catch(error => { console.error(error); status.textContent = 'Unable to start expedition'; hint.textContent = error instanceof Error ? error.message : String(error); });
