// Playwright config for js-rdfa-utils browser tests.
//
// The package ships a single esbuild bundle, so the browser test
// exercises what actually ships: the built dist/rdfa-utils.js is
// imported as a real ES module into a page served over HTTP. serve
// provides the static root so the bundle and the fixture pages
// resolve.
//
// Test discovery is Playwright's default (every `*.test.js` under
// test/), so `rdfa.browser.test.js` and `smoke.browser.test.js` are
// both picked up. Do not narrow this with a `testMatch` pattern that
// only admits `browser.test.js`.

import { defineConfig } from '@playwright/test';

const PORT = 3722;

export default defineConfig({
  testDir: './test',
  baseURL: `http://localhost:${PORT}`,

  // one modern engine faithfully reflects the deployment target
  projects: [
    { name: 'chromium', use: { browserName: 'chromium',
      baseURL: `http://localhost:${PORT}` } },
  ],

  webServer: {
    command: `pnpm exec serve -l ${PORT} .`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
