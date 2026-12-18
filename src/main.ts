// ============================================================================
// MARS WALKER ENTRY POINT (src/main.ts)
// Coordinates the HTML overlay, Babylon.js engine, Havok WebAssembly physics,
// animated character capsule, follow camera, coins and swappable environments.
// ============================================================================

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
import { destinations, type Environment, type LandscapeId } from './environments';
import { Input } from './input';
import { loadCoins } from './coins';

// === Section 1: HUD Elements & Controls Help Toggle ===
// Grab the HTML overlay elements layered above the 3D canvas and wire up the
// "Show/Hide controls" button while keeping its `aria-expanded` state accurate.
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

// === Section 2: Engine, Scene & Havok Physics Initialisation ===
// Build the Babylon engine and scene once; switching landscapes later swaps
// environment meshes and gravity inside this single persistent scene.
async function start() {
    // Large-world rendering improves floating-point precision across large coordinates.
    const engine = new Engine(canvas, true, { useLargeWorldRendering: true });
    // Cap the render resolution at two device pixels per CSS pixel to limit the GPU load on phones.
    engine.setHardwareScalingLevel(1 / Math.min(devicePixelRatio, 2));
    const scene = new Scene(engine);
    // Right-handed coordinates match glTF models and streamed 3D Tiles geometry.
    scene.useRightHandedSystem = true;
    // Initialise the Havok WebAssembly physics plugin. Worlds use metres with +Y pointing up.
    if (!scene.enablePhysics(new Vector3(0, -3.71, 0), new HavokPlugin(true, await HavokPhysics())))
        throw new Error('Havok physics could not initialise');

    // === Section 3: Landscape Menu & Orbit Follow Camera ===
    // Populate the dropdown from the destination registry and support direct URLs like `?landscape=city`.
    const selector = document.querySelector<HTMLSelectElement>('#landscape')!;
    for (const [id, destination] of Object.entries(destinations)) {
        selector.add(new Option(destination.label, id));
    }
    const requested = new URLSearchParams(location.search).get('landscape');
    let selected: LandscapeId = requested && Object.hasOwn(destinations, requested) ? requested as LandscapeId : 'mars';
    selector.value = selected;
    const camera = new ArcRotateCamera('follow', -Math.PI / 2, 1.05, 7, destinations[selected].start.clone(), scene);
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

    // === Section 4: Scene Lighting & Character Physics Capsule (tinManA2c.glb) ===
    // Combine ambient sky/ground bounce light (`HemisphericLight`) with a sun (`DirectionalLight`),
    // then import the animated glTF character, scale him to 1.8 m tall, and parent him inside an
    // invisible 1.9 m upright Havok physics capsule.
    const light = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
    light.intensity = 1.2;
    light.groundColor = new Color3(.32, .2, .13);
    const sun = new DirectionalLight('sun', new Vector3(-.4, -1, .3), scene);
    sun.intensity = 1.6;
    status.textContent = 'Loading character…';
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
    // Zero rotational inertia locks the capsule upright on rocky slopes so it never topples over;
    // turning the visible character mesh (`visual.rotation.y`) is handled separately below.
    body.body.setMassProperties({ inertia: Vector3.Zero() });

    // === Section 5: Character Animations, Ground Raycasting & Coin Setup ===
    // Index the glTF animation clips (`idleAction`, `walkAction`, `jogAction`) by name,
    // provide a downward raycast helper (`groundAt`) against the active environment's ground
    // meshes, and lazily load the shared collectible coin system.
    let landed = false;
    let spawn: Vector3 | null = null;
    let animation: AnimationGroup | undefined;
    const animations = new Map(loaded.animationGroups.map(a => [a.name, a]));
    loaded.animationGroups.forEach(a => a.stop());
    // The update loop asks for an animation every frame. Keep the current clip playing until the movement state changes.
    function play(name: string) { const next = animations.get(name); if (next === animation)
        return; animation?.stop(); next?.start(true); animation = next; }
    // Cast a ray straight down at a world X/Z coordinate to find the current terrain surface there.
    let environment: Environment;
    function groundAt(x: number, z: number) {
        return scene.pickWithRay(new Ray(new Vector3(x, 1000, z), new Vector3(0, -1, 0), 2000), m => environment.ground.has(m as Mesh) && m.isEnabled());
    }
    const counter = document.querySelector<HTMLElement>('#coin-count')!;
    let coins: Awaited<ReturnType<typeof loadCoins>> | undefined;
    let loadingCoins = false;
    async function prepareCoins() {
        if (coins) {
            coins.enter(selected);
            return;
        }
        if (loadingCoins) return;
        counter.textContent = 'Loading coins...';
        loadingCoins = true;
        try {
            coins = await loadCoins(scene, counter);
            coins.enter(selected);
        } catch (error) {
            console.error('Coin load failed', error);
            counter.textContent = 'Coins unavailable';
        } finally {
            loadingCoins = false;
        }
    }
    const groundHeight = (x: number, z: number) => groundAt(x, z)?.pickedPoint?.y;

    // === Section 6: Safe Physics Teleportation & Spawn Reset ===
    // Setting `disablePreStep = false` tells Havok to sync the physics rigid body to the
    // mesh's new transform on the next step, while zeroing velocity stops residual momentum.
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

    // === Section 7: Switching Landscapes (enterLandscape) & URL Sync ===
    // Tears down the previous environment, parks the hidden character 500 m above the new
    // starting point until terrain is ready, switches between Martian (3.71 m/s²) and Earth
    // (9.81 m/s²) gravity and sky colours, refreshes HUD labels, and activates that world's coins.
    function enterLandscape(id: LandscapeId) {
        environment?.dispose();
        selected = id;
        const destination = destinations[id];
        const mars = id === 'mars';
        input.clear();
        stopMouse();
        landed = false;
        spawn = null;
        visual.setEnabled(false);
        visual.rotation.y = 0;
        teleport(destination.start.add(new Vector3(0, 500, 0)));
        camera.setTarget(destination.start.clone());
        camera.alpha = -Math.PI / 2;
        // Keep the Mars coin sightlines and look farther along the streets in the generated worlds.
        camera.beta = mars ? 1.05 : 1.36;
        camera.radius = 7;
        camera.inertialAlphaOffset = camera.inertialBetaOffset = camera.inertialRadiusOffset = 0;
        camera.getViewMatrix(true);
        scene.getPhysicsEngine()!.setGravity(new Vector3(0, mars ? -3.71 : -9.81, 0));
        scene.clearColor = mars ? new Color4(.34, .22, .16, 1) : new Color4(.56, .74, .86, 1);
        light.groundColor = mars ? new Color3(.32, .2, .13) : new Color3(.38, .40, .32);
        light.intensity = mars ? 1.2 : .85;
        sun.intensity = mars ? 1.6 : .8;
        environment = destination.create(scene);
        document.querySelector<HTMLElement>('header p')!.textContent = mars ? 'Dingo Gap · Gale Crater' : destination.label;
        document.querySelector<HTMLElement>('#terrain-info')!.textContent = mars ? 'GRAVITY 3.71 m/s² · NASA TERRAIN' : 'GRAVITY 9.81 m/s²';
        document.querySelector<HTMLElement>('#terrain-credit')!.hidden = !mars;
        document.querySelector<HTMLElement>('#help h2')!.textContent = mars ? 'Explore the red planet' : 'Explore the ' + destination.label.toLowerCase();
        document.querySelector<HTMLButtonElement>('#reset')!.textContent = mars ? 'Return to landing' : 'Return to start';
        status.textContent = 'Loading ' + destination.label;
        hint.textContent = mars ? 'Waiting for the Martian surface.' : 'Preparing the landscape.';
        void prepareCoins();
    }
    enterLandscape(selected);
    selector.disabled = false;
    selector.addEventListener('change', () => {
        enterLandscape(selector.value as LandscapeId);
        const url = new URL(location.href);
        url.searchParams.set('landscape', selected);
        history.replaceState(null, '', url);
        canvas.focus({ preventScroll: true });
    });
    if (import.meta.env.DEV)
        Object.assign(window, { marsDebug: { scene, capsule, body, input, camera, groundAt, get tiles() { return environment.tiles; }, get landed() { return landed; }, get spawn() { return spawn; }, get colliderCount() { return environment.colliderCount; } } });

    // === Section 8: Per-Frame Render & Gameplay Loop ===
    // Runs before every rendered frame to stream/sync terrain, land the character once
    // ground appears, spin/collect coins, apply camera-relative movement, and track the camera.
    let time = 0;
    scene.onBeforeRenderObservable.add(() => {
        // Step 8a: Update environment (on Mars, streams 3D Tiles and syncs LOD Havok colliders).
        environment.update?.();

        // Step 8b: Landing check — hold the character stationary until a downward raycast hits ground.
        if (!landed) {
            const target = destinations[selected].start;
            const hit = groundAt(target.x, target.z);
            if (hit?.pickedPoint) {
                spawn = hit.pickedPoint.add(new Vector3(0, 1.3, 0));
                teleport(spawn);
                landed = true;
                visual.setEnabled(true);
                hint.textContent = selected === 'mars' ? 'Landing complete. Explore the terrain and walk through the three spinning coins.' : 'Find the three spinning coins.';
                play('idleAction');
            }
        }
        if (!landed) {
            status.textContent = environment.status(false);
            body.body.setLinearVelocity(Vector3.Zero());
            return;
        }
        // Step 8c: Update coin heights, rotation and player pickup distance, then read player input.
        coins?.update(capsule.position, groundHeight);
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
            status.textContent = environment.status(Boolean(safe));
            time = 0;
        }
    });
    engine.runRenderLoop(() => scene.render());
    window.addEventListener('resize', () => engine.resize());
}
start().catch(error => { console.error(error); status.textContent = 'Unable to start expedition'; hint.textContent = error instanceof Error ? error.message : String(error); });
