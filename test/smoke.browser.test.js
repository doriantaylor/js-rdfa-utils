/*
 * Export-surface assertions. Kept in the browser so the built bundle
 * is what gets checked: a build that drops or renames an export fails
 * here, which a node-side import of `src/` would not catch.
 */

import { test, expect } from '@playwright/test';
import { EXPECTED_EXPORTS } from './expected-exports.js';

test('the built bundle exports exactly the documented API', async ({ page }) => {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    expect(errors).toEqual([]);

    const keys = await page.evaluate(async () => {
        const mod = await import('/dist/rdfa-utils.js');

        return Object.keys(mod).sort();
    });

    expect(keys).toEqual(EXPECTED_EXPORTS);
});

test('the element base class is constructible and defaults to no graph', async ({ page }) => {
    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    const out = await page.evaluate(async () => {
        const { RDfaElement } = await import('/dist/rdfa-utils.js');
        const tag = 'ml-probe-element';

        if (!customElements.get(tag)) {
            customElements.define(tag, class extends RDfaElement {});
        }

        const element = document.createElement(tag);

        return {
            isHTMLElement: element instanceof HTMLElement,
            isBase: element instanceof RDfaElement,
            graph: element.graph,
            isSetUp: element.isSetUp
        };
    });

    expect(out.isHTMLElement).toBe(true);
    expect(out.isBase).toBe(true);
    expect(out.graph).toBeNull();
    expect(out.isSetUp).toBe(false);
});
