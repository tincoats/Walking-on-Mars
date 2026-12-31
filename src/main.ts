/**
 * Main 3D application module (linked from index.html via `<script type="module" src="/src/main.ts">`).
 *
 * How this file sets up and runs the 3D game:
 * 1. Links `style.css` so Vite applies the CSS box-model layout to the 2D HTML user interface.
 * 2. Connects the 2D HTML interface elements (`#world`, `#instructions`, `#landscape`, `#reset`,
 *    status and coin readouts) to the game logic.
 * 3. Creates one persistent Babylon.js `Engine`, `Scene`, and Havok physics simulation on
 *    `<canvas id="world">`.
 * 4. Sets up the orbiting follow camera, lights, and animated 3D character (`tinManA2c.glb`)
 *    parented inside an invisible upright physics capsule.
 * 5. Switches between the four landscapes (streamed NASA Mars terrain and three procedural
 *    Earth worlds) and runs the per-frame game loop for movement, animations, and coins.
 */

// #region Imports
// Links the stylesheet mentioned in index.html; Vite injects these CSS rules into the page.
import './style.css';

// Specific @babylonjs/core subpaths are imported (instead of the entire library)
// so Vite can tree-shake unused Babylon.js modules out of the production bundle.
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

// Side-effect imports attach Physics V2 methods to Scene and register the .glb/.gltf file loader.
import '@babylonjs/core/Physics/v2/physicsEngineComponent';
import '@babylonjs/core/Physics/joinedPhysicsEngineComponent';
import '@babylonjs/loaders/glTF';
import HavokPhysics from '@babylonjs/havok';

// Project modules for the four environments, keyboard/touch input, and collectible coins.
import { destinations, type Environment, type LandscapeId } from './environments';
import { Input } from './input';
import { loadCoins } from './coins';
// #endregion

// #region 2D HTML Interface Elements
// Grab references to the 3D canvas and 2D interface elements declared in index.html.
// The `!` non-null assertion tells TypeScript each element exists in index.html.
const status = document.querySelector<HTMLElement>('#status')!;
const hint = document.querySelector<HTMLElement>('#hint')!;
const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const help = document.querySelector<HTMLElement>('#help')!;

// Toggle the #help controls card and update aria-expanded for screen-reader accessibility.
document.querySelector('#instructions')!.addEventListener('click', e => {
    help.hidden = !help.hidden;
    const button = e.currentTarget as HTMLButtonElement;
    button.textContent = help.hidden ? 'Show controls' : 'Hide controls';
    button.setAttribute('aria-expanded', String(!help.hidden));
});
// #endregion

/**
 * Asynchronously initialises the Babylon.js engine, Havok WebAssembly physics,
 * character model, active landscape, and per-frame update loop.
 */
async function start() {
    // #region Engine, Scene & Havok Physics
    // Attach the WebGL rendering engine to <canvas id="world">. Large-world rendering
    // avoids floating-point jitter across large terrain coordinates.
    const engine = new Engine(canvas, true, { useLargeWorldRendering: true });
    // Cap resolution at 2 device pixels per CSS pixel to keep mobile GPUs responsive.
    engine.setHardwareScalingLevel(1 / Math.min(devicePixelRatio, 2));

    // Create one persistent 3D scene; switching landscapes swaps meshes and gravity inside it.
    const scene = new Scene(engine);
    // Right-handed coordinates (+Y up) match standard glTF models and NASA 3D Tiles geometry.
    scene.useRightHandedSystem = true;

    // Load Havok WebAssembly physics and start in metres with Martian gravity (-3.71 m/s²).
    if (!scene.enablePhysics(new Vector3(0, -3.71, 0), new HavokPlugin(true, await HavokPhysics())))
        throw new Error('Havok physics could not initialise');
    // #endregion

    // #region Landscape Menu & Follow Camera
    // Populate <select id="landscape"> with all worlds from src/environments/index.ts.
    const selector = document.querySelector<HTMLSelectElement>('#landscape')!;
    for (const [id, destination] of Object.entries(destinations)) {
        selector.add(new Option(destination.label, id));
    }

    // Allow direct URL links such as `?landscape=city`, defaulting to `'mars'`.
    const requested = new URLSearchParams(location.search).get('landscape');
    let selected: LandscapeId = requested && Object.hasOwn(destinations, requested) ? requested as LandscapeId : 'mars';
    selector.value = selected;

    // ArcRotateCamera orbits around a target point using horizontal angle (alpha),
    // vertical tilt from straight up (beta), and zoom distance in metres (radius).
    const camera = new ArcRotateCamera('follow', -Math.PI / 2, 1.05, 7, destinations[selected].start.clone(), scene);
    camera.minZ = .1;
    camera.maxZ = 3000;
    camera.lowerRadiusLimit = 3;
    camera.upperRadiusLimit = 35;
    // Keep the camera above the ground (1.45 rad) and prevent flipping directly overhead (0.2 rad).
    camera.lowerBetaLimit = .2;
    camera.upperBetaLimit = 1.45;

    // Keep Babylon's built-in mouse-wheel zoom, but remove its default keyboard and pointer
    // camera inputs so arrow keys move the character and touch gestures are handled by Input.
    camera.attachControl(canvas, true);
    camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
    camera.inputs.removeByType('ArcRotateCameraPointersInput');

    // Custom left-button mouse drag handler to orbit the camera around the character on desktop.
    let mouse: { x: number; y: number; } | null = null;
    canvas.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button === 0) {
            mouse = { x: e.clientX, y: e.clientY };
            canvas.setPointerCapture(e.pointerId);
        }
    });
    canvas.addEventListener('pointermove', e => {
        if (e.pointerType === 'mouse' && mouse) {
            camera.alpha -= (e.clientX - mouse.x) * .007;
            camera.beta = Math.max(.2, Math.min(1.45, camera.beta + (e.clientY - mouse.y) * .007));
            mouse = { x: e.clientX, y: e.clientY };
        }
    });
    const stopMouse = () => { mouse = null; };
    canvas.addEventListener('pointerup', stopMouse);
    canvas.addEventListener('pointercancel', stopMouse);
    window.addEventListener('blur', stopMouse);
    // #endregion

    // #region Lighting & Character Physics Capsule
    // HemisphericLight provides soft sky light from above and warm reflected ground light below.
    const light = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
    light.intensity = 1.2;
    light.groundColor = new Color3(.32, .2, .13);
    // DirectionalLight simulates parallel sunlight across the surface and character.
    const sun = new DirectionalLight('sun', new Vector3(-.4, -1, .3), scene);
    sun.intensity = 1.6;

    status.textContent = 'Loading character…';
    const loaded = await SceneLoader.ImportMeshAsync('', `${import.meta.env.BASE_URL}assets/`, 'tinManA2c.glb', scene);

    // Parent the imported glTF root node(s) under a single TransformNode to keep its skeleton intact.
    const visual = new TransformNode('character-visual', scene);
    for (const mesh of loaded.meshes)
        if (!mesh.parent)
            mesh.parent = visual;

    // Measure the raw model height and scale it uniformly to 1.8 metres tall.
    const bounds = visual.getHierarchyBoundingVectors(true);
    const height = bounds.max.y - bounds.min.y;
    if (!Number.isFinite(height) || height <= 0)
        throw new Error('Character model has invalid bounds');
    visual.scaling.setAll(1.8 / height);
    visual.computeWorldMatrix(true);

    // Offset the visual character so its feet rest at -0.95 m (the base of a 1.9 m tall capsule).
    const aligned = visual.getHierarchyBoundingVectors(true);
    visual.position.y = -.95 - aligned.min.y;

    // Create an invisible 1.9 m tall capsule mesh as the character's smooth physical collider.
    // Park it 500 m in the air and keep the visual mesh hidden until the ground loads beneath it.
    const capsule = MeshBuilder.CreateCapsule('character-body', { height: 1.9, radius: .35 }, scene);
    capsule.isVisible = false;
    visual.parent = capsule;
    capsule.position.set(0, 500, 0);
    visual.setEnabled(false);

    // Attach a 70 kg dynamic Havok capsule body with friction and zero bounce (restitution: 0).
    const body = new PhysicsAggregate(capsule, PhysicsShapeType.CAPSULE, { mass: 70, friction: .8, restitution: 0 }, scene);
    // Zero rotational inertia prevents the capsule from tipping over on uneven terrain;
    // character turning is applied separately to the child `visual` node (`visual.rotation.y`).
    body.body.setMassProperties({ inertia: Vector3.Zero() });
    // #endregion

    // #region Animations, Ground Raycasting & Coins
    let landed = false;
    let spawn: Vector3 | null = null;
    let animation: AnimationGroup | undefined;

    // Index the character's skeletal animations ('idleAction', 'walkAction', 'jogAction') by name.
    const animations = new Map(loaded.animationGroups.map(a => [a.name, a]));
    loaded.animationGroups.forEach(a => a.stop());

    /** Loops the named skeletal animation clip, leaving it running if already active. */
    function play(name: string) {
        const next = animations.get(name);
        if (next === animation)
            return;
        animation?.stop();
        next?.start(true);
        animation = next;
    }

    let environment: Environment;

    /**
     * Fires a ray straight down from y = 1000 m to y = -1000 m at world coordinates (x, z),
     * checking only enabled ground meshes belonging to the active environment.
     */
    function groundAt(x: number, z: number) {
        return scene.pickWithRay(
            new Ray(new Vector3(x, 1000, z), new Vector3(0, -1, 0), 2000),
            m => environment.ground.has(m as Mesh) && m.isEnabled()
        );
    }

    const counter = document.querySelector<HTMLElement>('#coin-count')!;
    let coins: Awaited<ReturnType<typeof loadCoins>> | undefined;
    let loadingCoins = false;

    /** Lazily loads the shared 3D coin asset once, then activates the current world's 3-coin hunt. */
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
    // #endregion

    // #region Physics Teleportation & Spawn Reset
    /**
     * Moves the physics capsule directly to `point` and zeroes its velocity.
     * Setting `disablePreStep = false` tells Havok to copy the mesh's new position into
     * the physics engine on the next step (Havok normally ignores manual mesh moves).
     */
    function teleport(point: Vector3) {
        capsule.position.copyFrom(point);
        body.body.disablePreStep = false;
        body.body.setLinearVelocity(Vector3.Zero());
        body.body.setAngularVelocity(Vector3.Zero());
    }

    /** Teleports back to the start spot, re-checking ground height in case finer Mars tiles streamed in. */
    function reset() {
        if (spawn) {
            const hit = groundAt(spawn.x, spawn.z);
            teleport(hit?.pickedPoint ? hit.pickedPoint.add(new Vector3(0, 1.3, 0)) : spawn);
            input.clear();
        }
    }

    const input = new Input(canvas, camera, reset);
    document.querySelector('#reset')!.addEventListener('click', reset);
    // #endregion

    // #region Switching Landscapes
    /**
     * Tears down the previous environment and configures gravity, sky/lighting colours,
     * camera pitch, 2D HTML labels, and collectible coins for the selected landscape.
     */
    function enterLandscape(id: LandscapeId) {
        environment?.dispose();
        selected = id;
        const destination = destinations[id];
        const mars = id === 'mars';

        // Reset input state and suspend the hidden character 500 m above the new start coordinates.
        input.clear();
        stopMouse();
        landed = false;
        spawn = null;
        visual.setEnabled(false);
        visual.rotation.y = 0;
        teleport(destination.start.add(new Vector3(0, 500, 0)));

        // Position the camera behind the start point; use a slightly flatter angle on Earth streets.
        camera.setTarget(destination.start.clone());
        camera.alpha = -Math.PI / 2;
        camera.beta = mars ? 1.05 : 1.36;
        camera.radius = 7;
        camera.inertialAlphaOffset = camera.inertialBetaOffset = camera.inertialRadiusOffset = 0;
        camera.getViewMatrix(true);

        // Apply Mars (3.71 m/s², dusty butterscotch sky) or Earth (9.81 m/s², blue sky) physics and lighting.
        scene.getPhysicsEngine()!.setGravity(new Vector3(0, mars ? -3.71 : -9.81, 0));
        scene.clearColor = mars ? new Color4(.34, .22, .16, 1) : new Color4(.56, .74, .86, 1);
        light.groundColor = mars ? new Color3(.32, .2, .13) : new Color3(.38, .40, .32);
        light.intensity = mars ? 1.2 : .85;
        sun.intensity = mars ? 1.6 : .8;

        // Create the 3D environment and update the 2D HTML overlay text to match the chosen world.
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

    // Load the initial world and enable the <select id="landscape"> dropdown once ready.
    enterLandscape(selected);
    selector.disabled = false;
    selector.addEventListener('change', () => {
        enterLandscape(selector.value as LandscapeId);
        // Sync `?landscape=...` in the browser URL bar without triggering a page reload.
        const url = new URL(location.href);
        url.searchParams.set('landscape', selected);
        history.replaceState(null, '', url);
        // Return focus to <canvas tabindex="-1"> so keyboard controls keep working immediately.
        canvas.focus({ preventScroll: true });
    });

    // Expose live internals on `window.marsDebug` in development mode for inspection and Playwright tests.
    if (import.meta.env.DEV)
        Object.assign(window, {
            marsDebug: {
                scene,
                capsule,
                body,
                input,
                camera,
                groundAt,
                get tiles() { return environment.tiles; },
                get landed() { return landed; },
                get spawn() { return spawn; },
                get colliderCount() { return environment.colliderCount; }
            }
        });
    // #endregion

    // #region Per-Frame Game Loop & Render Loop
    let time = 0;
    scene.onBeforeRenderObservable.add(() => {
        // 1. Update the environment (on Mars, streams 3D Tiles and syncs Havok terrain colliders).
        environment.update?.();

        // 2. Hold the character aloft until a downward raycast detects loaded ground at the start point.
        if (!landed) {
            const target = destinations[selected].start;
            const hit = groundAt(target.x, target.z);
            if (hit?.pickedPoint) {
                spawn = hit.pickedPoint.add(new Vector3(0, 1.3, 0));
                teleport(spawn);
                landed = true;
                visual.setEnabled(true);
                hint.textContent = selected === 'mars'
                    ? 'Landing complete. Explore the terrain and walk through the three spinning coins.'
                    : 'Find the three spinning coins.';
                play('idleAction');
            }
        }
        if (!landed) {
            status.textContent = environment.status(false);
            body.body.setLinearVelocity(Vector3.Zero());
            return;
        }

        // 3. Spin and ground-snap coins, test coin pickups, and poll keyboard/touch movement input.
        coins?.update(capsule.position, groundHeight);
        const movement = input.movement();

        // 4. Project the camera's viewing direction onto the horizontal X/Z plane so "forward"
        //    always walks away from the camera regardless of the current orbit angle.
        const forward = camera.target.subtract(camera.position);
        forward.y = 0;
        forward.normalize();
        const right = Vector3.Cross(forward, Vector3.Up()).normalize();
        let direction = forward.scale(movement.z).add(right.scale(movement.x));
        // Normalise diagonal input so diagonal walking is not faster than straight-line walking.
        if (direction.length() > 1)
            direction.normalize();

        // 5. Verify ground exists below and 0.65 m ahead so the character pauses safely at tile edges.
        const surface = groundAt(capsule.position.x, capsule.position.z);
        const safe = surface?.hit && surface.pickedPoint;
        const speed = movement.running ? 4 : 2;
        const velocity = body.body.getLinearVelocity();

        if (safe) {
            if (direction.lengthSquared() > .001) {
                const ahead = groundAt(capsule.position.x + direction.x * .65, capsule.position.z + direction.z * .65);
                if (!ahead?.hit)
                    direction = Vector3.Zero();
            }
            // Set horizontal X/Z speed from input while keeping Havok's vertical Y velocity (gravity).
            body.body.setLinearVelocity(new Vector3(direction.x * speed, velocity.y, direction.z * speed));

            const moving = direction.lengthSquared() > .001;
            // Turn the visual model towards the travel direction (model faces +Z at 0 radians).
            if (moving)
                visual.rotation.y = Math.atan2(direction.x, direction.z);
            play(moving ? (movement.running ? 'jogAction' : 'walkAction') : 'idleAction');

            // Recover to spawn if a tile detail swap ever leaves the capsule more than 2 m underground.
            if (capsule.position.y < surface.pickedPoint!.y - 2)
                reset();
        }
        else {
            body.body.setLinearVelocity(Vector3.Zero());
            play('idleAction');
        }
        if (capsule.position.y < -300)
            reset();

        // 6. Move the camera's orbit target with the character while keeping the player's angle and zoom.
        camera.target.copyFrom(capsule.position).addInPlace(new Vector3(0, .5, 0));

        // 7. Update the #status HUD text every 500 ms instead of every frame.
        time += engine.getDeltaTime();
        if (time > 500) {
            status.textContent = environment.status(Boolean(safe));
            time = 0;
        }
    });

    // Render the 3D scene every animation frame and resize the WebGL buffer if the window resizes.
    engine.runRenderLoop(() => scene.render());
    window.addEventListener('resize', () => engine.resize());
    // #endregion
}

// Show any startup error in the 2D HUD if WebGL or WebAssembly fails to load.
start().catch(error => {
    console.error(error);
    status.textContent = 'Unable to start expedition';
    hint.textContent = error instanceof Error ? error.message : String(error);
});
