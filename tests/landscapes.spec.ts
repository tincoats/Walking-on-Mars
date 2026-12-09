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
        await expect(page.locator('#coin-count')).toBeHidden();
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
    expect(requests.filter(url => /NASA-AMMOS|stylized_coin/.test(url))).toEqual([]);
    expect(errors).toEqual([]);
});
