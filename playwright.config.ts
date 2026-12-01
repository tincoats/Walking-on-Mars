import { defineConfig } from '@playwright/test';
export default defineConfig({
    testDir: './tests', timeout: 180000, workers: 1,
    use: { baseURL: 'http://127.0.0.1:5174', headless: true, viewport: { width: 1280, height: 800 } },
    webServer: { command: 'npm run dev -- --host 127.0.0.1 --port 5174 --strictPort', url: 'http://127.0.0.1:5174', reuseExistingServer: true },
});
