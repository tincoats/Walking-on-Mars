import { test, expect } from '@playwright/test';

test('walks between solid buildings and switches into the countryside without loading Mars', async ({ page }) => {
    const requests: string[] = [];
    const errors: string[] = [];
    page.on('request', request => requests.push(request.url()));
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('./?landscape=city');
    const chooser = page.getByRole('combobox', { name: 'Landscape' });
    async function checkSpawn() {
        await page.waitForFunction(() => (window as any).marsDebug?.landed);
        await expect(page.locator('#coin-count')).toHaveText('Coins: 0 / 3');
        await expect.poll(() => page.evaluate(() => {
            const d = (window as any).marsDebug;
            const p = d.capsule.position;
            const feet = p.y - .95;
            return Math.abs(feet - d.groundAt(p.x, p.z).pickedPoint.y);
        })).toBeLessThan(.15);
    }
    for (const [id, distanceToWall] of [['city', 3.5], ['suburbs', 6]] as const) {
        await chooser.selectOption(id);
        await checkSpawn();
        await page.locator('#world').focus();
        await page.keyboard.down('Shift');
        await page.keyboard.down('ArrowUp');
        await page.waitForFunction(() => {
            const d = (window as any).marsDebug;
            return d.capsule.position.z > d.spawn.z + 6;
        });
        await page.keyboard.up('ArrowUp');
        await page.keyboard.down('ArrowLeft');
        await page.waitForFunction(distance => {
            const d = (window as any).marsDebug;
            return d.capsule.position.x - d.spawn.x >= distance - .55;
        }, distanceToWall);
        // Keep walking against the wall for long enough to pass its face if the collider is missing.
        await page.waitForTimeout(650);
        await page.keyboard.up('ArrowLeft');
        await page.keyboard.up('Shift');
        const travelled = await page.evaluate(() => {
            const d = (window as any).marsDebug;
            return d.capsule.position.x - d.spawn.x;
        });
        expect(travelled).toBeLessThan(distanceToWall);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await chooser.selectOption('countryside');
    await checkSpawn();
    const touch = await page.context().newCDPSession(page);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 260, y: 380 }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 260, y: 305 }] });
    await page.waitForFunction(() => {
        const d = (window as any).marsDebug;
        return d.capsule.position.z > d.spawn.z + 2 && d.input.movement().running;
    });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.getByRole('button', { name: 'Return to start' }).click();
    await expect.poll(() => page.evaluate(() => {
        const d = (window as any).marsDebug;
        return Math.abs(d.capsule.position.z - d.spawn.z);
    })).toBeLessThan(.3);
    expect(requests.filter(url => /NASA-AMMOS/.test(url))).toEqual([]);
    expect(errors).toEqual([]);
});

test('collects each Earth trail and restores the right score after switching', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./?landscape=city');
    const chooser = page.getByRole('combobox', { name: 'Landscape' });
    const counter = page.locator('#coin-count');
    const touch = await page.context().newCDPSession(page);

    // Follow real streets and paths with the regular controls. Coordinates are metres from spawn.
    async function move(axis: 'x' | 'z', target: number) {
        const position = await page.evaluate(axis => {
            const d = (window as any).marsDebug;
            return d.capsule.position[axis] - d.spawn[axis];
        }, axis);
        const sign = Math.sign(target - position);
        const key = axis === 'x' ? (sign > 0 ? 'a' : 'd') : (sign > 0 ? 'w' : 's');
        await page.keyboard.down('Shift');
        await page.keyboard.down(key);
        try {
            await page.waitForFunction(({ axis, target, sign }) => {
                const d = (window as any).marsDebug;
                return sign * (d.capsule.position[axis] - d.spawn[axis] - target) >= -.18;
            }, { axis, target, sign }, { polling: 'raf', timeout: 25000 });
        } finally {
            await page.keyboard.up(key);
            await page.keyboard.up('Shift');
        }
    }

    for (const [id, forward, side, back] of [
        ['city', 15, -18, -12], ['suburbs', 18, 24, -18], ['countryside', 9, -8, -23],
    ] as const) {
        await chooser.selectOption(id);
        await expect(counter).toHaveText('Coins: 0 / 3');
        await page.locator('#world').focus();
        if (id === 'countryside') {
            await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 260, y: 380 }] });
            await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 260, y: 305 }] });
            await expect(counter).toHaveText('Coins: 1 / 3', { timeout: 15000 });
            await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
            await move('z', forward);
        }
        await expect(counter).toHaveText('Coins: 1 / 3');
        if (id === 'city') {
            await chooser.selectOption('suburbs');
            await expect(counter).toHaveText('Coins: 0 / 3');
            await chooser.selectOption('city');
            await expect(counter).toHaveText('Coins: 1 / 3');
            await move('z', forward);
            await expect(counter).toHaveText('Coins: 1 / 3');
        }
        if (id === 'countryside') await move('z', 22);
        await move('x', side);
        await expect(counter).toHaveText('Coins: 2 / 3');
        await page.keyboard.press('r');
        if (id === 'countryside') await move('x', 20);
        await move('z', back);
        await expect(counter).toHaveText('All 3 coins collected!');
    }
    await chooser.selectOption('city');
    await expect(counter).toHaveText('All 3 coins collected!');
});
