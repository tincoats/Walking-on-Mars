/**
 * Keyboard and touchscreen input handler (instantiated by src/main.ts).
 *
 * How input is divided across the game:
 * - Desktop keyboard (`WASD` / arrow keys to walk, `Shift` to run, `R` to reset) is tracked here.
 * - Touchscreen gestures on `<canvas id="world">` (enabled by `touch-action: none` in style.css)
 *   are split here by finger count:
 *     • One finger: stroke at least 22 px to walk in any 360° direction; hold 1 second to run.
 *     • Two fingers: drag midpoint to orbit the camera; spread or pinch fingers to zoom.
 * - Desktop mouse orbit and mouse-wheel zoom are handled separately in src/main.ts.
 *
 * On every rendered frame, src/main.ts calls `input.movement()` to read the combined
 * `{ x, z, running }` state.
 */

import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';

// Holding a one-finger walking stroke for 1,000 ms (1 second) switches from walk to run speed.
const TOUCH_RUN_DELAY_MS = 1000;

/**
 * Tracks active keyboard keys and multi-touch pointers on the 3D canvas, updating
 * two-finger camera orbit/zoom directly and exposing player movement via `movement()`.
 */
export class Input {
    // #region State & Reset Helpers
    /** Lowercase names of currently held keyboard keys (e.g. `'w'`, `'arrowup'`, `'shift'`). */
    keys = new Set<string>();

    /** Normalised horizontal touch walk component (-1 = left, +1 = right). */
    x = 0;

    /** Normalised forward/backward touch walk component (+1 = away from camera, -1 = towards camera). */
    z = 0;

    // Active touch/pen pointers keyed by PointerEvent.pointerId -> latest client coordinates.
    private points = new Map<number, {
        x: number;
        y: number;
    }>();

    // Screen position where the first finger touched down for a single-finger walking stroke.
    private origin = { x: 0, y: 0 };

    // Latch set when 2+ fingers touch down; blocks walking until all fingers leave the screen.
    private multitouch = false;

    // Timestamp (from performance.now()) when the current walking stroke exceeded the 22 px deadzone.
    private strokeStartedAt: number | null = null;

    private stopStroke() {
        this.x = this.z = 0;
        this.strokeStartedAt = null;
    }

    /** Clears all held keys and active touch gestures (called on reset, world switch, or focus loss). */
    clear() {
        this.keys.clear();
        this.stopStroke();
        this.points.clear();
        this.previous = null;
        this.multitouch = false;
    }

    // Midpoint and separation distance of two fingers from the previous pointermove event.
    private previous: {
        x: number;
        y: number;
        distance: number;
    } | null = null;
    // #endregion

    constructor(canvas: HTMLCanvasElement, camera: ArcRotateCamera, reset: () => void) {
        // #region Focus-Loss Safety & Keyboard Controls
        // If the player switches browser tabs or windows while holding a key or finger,
        // `keyup` / `pointerup` may never fire — clear everything so movement never gets stuck.
        const clear = () => this.clear();
        window.addEventListener('blur', clear);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden)
                clear();
        });

        window.addEventListener('keydown', e => {
            // Ignore key presses aimed at 2D form controls such as <select id="landscape"> or buttons.
            if (/^(INPUT|TEXTAREA|BUTTON|SELECT)$/.test((e.target as HTMLElement)?.tagName))
                return;
            const key = e.key.toLowerCase();
            // Prevent arrow keys from scrolling the page while controlling the character.
            if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', 'r'].includes(key))
                e.preventDefault();
            this.keys.add(key);
            // `!e.repeat` triggers reset once per key press rather than repeatedly while R is held.
            if (key === 'r' && !e.repeat)
                reset();
        });
        window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
        // #endregion

        // #region Touch Gestures (One-Finger Walk/Run & Two-Finger Camera)
        // Compute the centre point (for camera orbit) and pixel distance (for pinch zoom) between two fingers.
        const pair = () => {
            const [a, b] = [...this.points.values()];
            return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
        };

        canvas.addEventListener('pointerdown', e => {
            // Skip mouse clicks here; desktop left-mouse camera dragging is handled in src/main.ts.
            if (e.pointerType === 'mouse')
                return;
            e.preventDefault();
            // Capture the pointer so `pointerup` still reaches the canvas if the finger slides off-screen.
            canvas.setPointerCapture(e.pointerId);
            this.points.set(e.pointerId, { x: e.clientX, y: e.clientY });

            if (this.points.size === 1) {
                this.origin = { x: e.clientX, y: e.clientY };
                this.multitouch = false;
            }
            else {
                // A second finger arrived: cancel any walk stroke and begin two-finger orbit/pinch tracking.
                this.multitouch = true;
                this.stopStroke();
                this.previous = pair();
            }
        });

        canvas.addEventListener('pointermove', e => {
            if (!this.points.has(e.pointerId))
                return;
            e.preventDefault();
            this.points.set(e.pointerId, { x: e.clientX, y: e.clientY });

            // Two or more fingers: orbit camera from midpoint motion and pinch-zoom from finger separation.
            if (this.points.size >= 2) {
                const next = pair();
                if (this.previous) {
                    camera.alpha -= (next.x - this.previous.x) * 0.008;
                    camera.beta = Math.max(0.2, Math.min(1.45, camera.beta + (next.y - this.previous.y) * 0.006));
                    // Spreading fingers apart (`next.distance > previous.distance`) reduces `camera.radius` to zoom in.
                    camera.radius = Math.max(3, Math.min(35, camera.radius * this.previous.distance / Math.max(next.distance, 1)));
                }
                this.previous = next;
                return;
            }

            // After a two-finger gesture, wait until ALL fingers lift so the last remaining finger doesn't start a walk.
            if (this.multitouch)
                return;

            // Single-finger stroke: measure displacement from initial touch down (`origin`).
            const dx = e.clientX - this.origin.x, dy = e.clientY - this.origin.y;
            const distance = Math.hypot(dx, dy);
            // Ignore taps and tiny finger jitter smaller than 22 CSS pixels.
            if (distance < 22) {
                this.stopStroke();
                return;
            }

            // Normalise to a unit direction vector; screen Y grows downward, so negate `dy` for forward (+Z) motion.
            this.x = dx / distance;
            this.z = dy === 0 ? 0 : -dy / distance;

            // `??=` starts the 1-second run timer only once when movement begins, preserving it while steering.
            this.strokeStartedAt ??= performance.now();
        });

        const end = (e: PointerEvent) => {
            if (!this.points.delete(e.pointerId)) return;
            this.stopStroke();
            this.previous = null;
            if (this.points.size === 0)
                this.multitouch = false;
        };
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
        canvas.addEventListener('lostpointercapture', end);
        // #endregion
    }

    // #region Per-Frame Movement Readout
    /**
     * Returns combined horizontal (`x`), forward (`z`), and `running` state for the current frame.
     * Evaluating `performance.now() - this.strokeStartedAt` here lets a stationary held finger
     * transition smoothly from walking to running once 1 second has elapsed.
     */
    movement() {
        const has = (...keys: string[]) => keys.some(k => this.keys.has(k));
        const heldStroke = this.strokeStartedAt !== null && performance.now() - this.strokeStartedAt >= TOUCH_RUN_DELAY_MS;
        return {
            x: this.x + Number(has('d', 'arrowright')) - Number(has('a', 'arrowleft')),
            z: this.z + Number(has('w', 'arrowup')) - Number(has('s', 'arrowdown')),
            running: this.keys.has('shift') || heldStroke,
        };
    }
    // #endregion
}
