// ============================================================================
// PLAYER & TOUCH CAMERA INPUT (src/input.ts)
// Unifies WASD/Arrow keyboard controls with mobile touch gestures while keeping
// one-finger walking separate from two-finger camera orbit and pinch-to-zoom.
// ============================================================================

import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
const TOUCH_RUN_DELAY_MS = 1000;

// === Section 1: Input State & Focus-Loss Safety ===
// Tracks held keys, active touch pointers and swipe timing. The render loop reads
// `movement()` each frame and converts it into camera-relative world motion.
export class Input {
    keys = new Set<string>();
    x = 0;
    z = 0;
    private points = new Map<number, {
        x: number;
        y: number;
    }>();
    private origin = { x: 0, y: 0 };
    private multitouch = false;
    private strokeStartedAt: number | null = null;

    private stopStroke() {
        this.x = this.z = 0;
        this.strokeStartedAt = null;
    }

    clear() {
        this.keys.clear();
        this.stopStroke();
        this.points.clear();
        this.previous = null;
        this.multitouch = false;
    }

    private previous: {
        x: number;
        y: number;
        distance: number;
    } | null = null;
    constructor(canvas: HTMLCanvasElement, camera: ArcRotateCamera, reset: () => void) {
        // The browser can lose focus before it delivers a keyup or pointerup. Clear held inputs when the player leaves.
        const clear = () => this.clear();
        window.addEventListener('blur', clear);
        document.addEventListener('visibilitychange', () => { if (document.hidden)
            clear(); });
        // === Section 2: Keyboard Movement & Reset Listeners ===
        // Ignore key presses while interacting with UI elements like the Landscape dropdown,
        // prevent arrow keys from scrolling the page, and trigger spawn reset on `R`.
        window.addEventListener('keydown', e => {
            if (/^(INPUT|TEXTAREA|BUTTON|SELECT)$/.test((e.target as HTMLElement)?.tagName))
                return;
            const key = e.key.toLowerCase();
            if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', 'r'].includes(key))
                e.preventDefault();
            this.keys.add(key);
            if (key === 'r' && !e.repeat)
                reset();
        });
        window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
        // === Section 3: Touch Gestures (One-Finger Walk/Run & Two-Finger Camera) ===
        // Mouse pointers are skipped here because left-drag mouse orbit is handled in main.ts.
        // - 1 finger: drag at least 22 CSS pixels from initial contact to walk in that 360°
        //   screen direction; hold for 1 second (TOUCH_RUN_DELAY_MS) to switch to running.
        // - 2 fingers: midpoint movement orbits the camera; finger separation pinches zoom.
        // The midpoint of two fingers controls the orbit. Their separation controls the zoom.
        const pair = () => {
            const [a, b] = [...this.points.values()];
            return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
        };
        canvas.addEventListener('pointerdown', e => {
            if (e.pointerType === 'mouse')
                return;
            e.preventDefault();
            // Capture the pointer so the canvas still receives the release if the finger moves outside it.
            canvas.setPointerCapture(e.pointerId);
            this.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (this.points.size === 1) {
                this.origin = { x: e.clientX, y: e.clientY };
                this.multitouch = false;
            }
            else {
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
            if (this.points.size >= 2) {
                const next = pair();
                if (this.previous) {
                    camera.alpha -= (next.x - this.previous.x) * 0.008;
                    camera.beta = Math.max(0.2, Math.min(1.45, camera.beta + (next.y - this.previous.y) * 0.006));
                    camera.radius = Math.max(3, Math.min(35, camera.radius * this.previous.distance / Math.max(next.distance, 1)));
                }
                this.previous = next;
                return;
            }
            // After a pinch or orbit, wait for both fingers to lift before accepting another walking stroke.
            if (this.multitouch)
                return;
            const dx = e.clientX - this.origin.x, dy = e.clientY - this.origin.y;
            // Measure from the first contact. The 22-pixel threshold keeps taps and small finger movements from starting a walk.
            const distance = Math.hypot(dx, dy);
            if (distance < 22) {
                this.stopStroke();
                return;
            }
            // Divide by the stroke length to keep speed constant at every angle. Screen Y increases downward, so invert it for forward movement.
            this.x = dx / distance;
            this.z = dy === 0 ? 0 : -dy / distance;
            // Start the hold timer when walking begins. Changing direction during the stroke keeps that start time.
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
    }
    // === Section 4: Combining Inputs for the Render Loop ===
    // Sums touch and keyboard axes (`x` sideways, `z` forward/back) and flags whether
    // Shift or a 1-second touch hold is active so main.ts can select walk vs. run speed.
    movement() {
        const has = (...keys: string[]) => keys.some(k => this.keys.has(k));
        // Check elapsed time each frame so holding a finger still can switch walking to running.
        const heldStroke = this.strokeStartedAt !== null && performance.now() - this.strokeStartedAt >= TOUCH_RUN_DELAY_MS;
        return {
            x: this.x + Number(has('d', 'arrowright')) - Number(has('a', 'arrowleft')),
            z: this.z + Number(has('w', 'arrowup')) - Number(has('s', 'arrowdown')),
            running: this.keys.has('shift') || heldStroke,
        };
    }
}
