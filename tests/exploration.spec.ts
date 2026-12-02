import { test, expect } from '@playwright/test';
test('lands on real terrain, walks with Havok, resets, and handles touch strokes', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/');
    await expect(page.locator('#hint')).toContainText('Landing complete', { timeout: 120000 });
    await page.waitForTimeout(2500);
    const position = () => page.evaluate(() => { const p = (window as any).marsDebug.capsule.position; return { x: p.x, y: p.y, z: p.z }; });
    const start = await position();
    const ground = await page.evaluate(() => { const d = (window as any).marsDebug; return { y: d.groundAt(d.capsule.position.x, d.capsule.position.z)?.pickedPoint?.y, colliders: d.colliderCount }; });
    expect(ground.colliders).toBeGreaterThan(0);
    expect(start.y - ground.y).toBeGreaterThan(.6);
    expect(start.y - ground.y).toBeLessThan(1.5);
    const facingYaw = () => page.evaluate(() =>
        (window as any).marsDebug.scene.getTransformNodeByName('character-visual').rotation.y as number);
    const landingYaw = await facingYaw();
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(1600);
    await page.keyboard.up('ArrowUp');
    expect(Math.cos(await facingYaw() - landingYaw)).toBeGreaterThan(.99);
    const walked = await position();
    const forwardDistance = (walked.x - start.x) * Math.sin(landingYaw) + (walked.z - start.z) * Math.cos(landingYaw);
    expect(forwardDistance).toBeGreaterThan(.5);
    await page.keyboard.press('r');
    await page.waitForTimeout(1300);
    const reset = await position();
    expect(Math.hypot(reset.x - start.x, reset.z - start.z)).toBeLessThan(.5);
    await page.setViewportSize({ width: 390, height: 844 });
    const touch = await page.context().newCDPSession(page);
    for (const [dx, dy, x, z] of [[0, -70, 0, 1], [0, 70, 0, -1], [-70, 0, -1, 0], [70, 0, 1, 0]]) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 220, y: 300 }] });
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 220 + dx, y: 300 + dy }] });
        expect(await page.evaluate(() => { const i = (window as any).marsDebug.input; return [i.x, i.z]; })).toEqual([x, z]);
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        expect(await page.evaluate(() => { const i = (window as any).marsDebug.input; return [i.x, i.z]; })).toEqual([0, 0]);
    }
    const movement = () => page.evaluate(() => (window as any).marsDebug.input.movement());
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 220, y: 300 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 250, y: 260 }] });
    const walking = await movement();
    expect(walking.running).toBe(false);
    expect(walking.x).toBeCloseTo(0.6);
    expect(walking.z).toBeCloseTo(0.8);
    await expect.poll(async () => (await movement()).running).toBe(true);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await movement()).toEqual({ x: 0, z: 0, running: false });
    await page.keyboard.down('w');
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    expect(await page.evaluate(() => (window as any).marsDebug.input.keys.size)).toBe(0);
    expect(errors).toEqual([]);
});

test('collects the three Mars coins once and keeps progress on return to landing', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#hint')).toContainText('Landing complete', { timeout: 120000 });
    const counter = page.locator('#coin-count');
    await expect(counter).toHaveText('Coins: 0 / 3');
    const targets = [[0, 3], [-3, 3], [-3, 7]];

    // Drive through the ordinary keyboard controls, releasing each key at the target.
    async function walkTo(key: string, axis: 'x' | 'z', offset: number) {
        await page.keyboard.down(key);
        try {
            await page.waitForFunction(({ axis, offset }) => {
                const { capsule, spawn } = (window as any).marsDebug;
                return Math.abs(capsule.position[axis] - spawn[axis] - offset) < 0.3;
            }, { axis, offset }, { timeout: 20000, polling: 'raf' });
        } finally {
            await page.keyboard.up(key);
        }
    }
    await walkTo('ArrowUp', 'z', targets[0][1]);
    await expect(counter).toHaveText('Coins: 1 / 3');
    await page.keyboard.press('r');
    await expect(counter).toHaveText('Coins: 1 / 3');
    await walkTo('ArrowUp', 'z', targets[0][1]);
    await expect(counter).toHaveText('Coins: 1 / 3');
    await walkTo('ArrowRight', 'x', targets[1][0]);
    await expect(counter).toHaveText('Coins: 2 / 3');
    await walkTo('ArrowUp', 'z', targets[2][1]);
    await expect(counter).toHaveText('All 3 coins collected!');
});
