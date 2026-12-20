/*
 * Regression tests for the extraction contract's edge cases.
 *
 * Each of these pins a defect found in review, so the behaviour
 * cannot regress silently: `property=` combined with `resource=`,
 * unwrapped `property=` at document level, empty `content=`, and a
 * blank-node predicate.
 */

import { test, expect } from '@playwright/test';

const XSD = 'http://www.w3.org/2001/XMLSchema#';

/**
 * Build a page whose body is the given markup, then extract from it.
 *
 * The markup is injected rather than fetched so each case is
 * self-contained and the base URI is the test page's own.
 *
 * @param {object} page - The Playwright page.
 * @param {string} body - Markup to install.
 * @param {string} [selector] - Optional subtree to extract instead.
 * @returns {Promise<object[]>} Flattened statements.
 */
const extractMarkup = async function (page, body, selector) {
    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    return page.evaluate(async function ({ body, selector }) {
        const { extract } = await import('/dist/rdfa-utils.js');

        const holder = document.createElement('div');

        holder.id = 'case';
        holder.innerHTML = body;
        document.body.appendChild(holder);

        const root = selector ?
            holder.querySelector(selector) : holder;
        const store = extract(root);

        const out = store.statements.map(function (st) {
            const o = st.object;

            if (o.termType === 'Literal') {
                let rendered = '"' + o.value + '"';

                if (o.language) rendered += '@' + o.language;
                else if (o.datatype) rendered += '^^' + o.datatype.uri;

                return st.subject.value + ' ' + st.predicate.value +
                    ' ' + rendered;
            }

            return st.subject.value + ' ' + st.predicate.value + ' ' +
                (o.uri || o.value);
        });

        holder.remove();

        return out;
    }, { body, selector });
};

test('property= with resource= yields one resource triple', async ({ page }) => {
    // This crashed with "this.isEmptyAttr is not a function" before
    // the fix, aborting the whole extraction.
    const out = await extractMarkup(page,
        '<div about="#s"><span property="#p" resource="#o">x</span></div>');

    const base = await page.evaluate(() => document.baseURI);
    const origin = base.replace(/#.*$/, '');

    expect(out).toEqual([
        origin + '#s ' + origin + '#p ' + origin + '#o'
    ]);
});

test('the link-style property/resource form extracts', async ({ page }) => {
    const out = await extractMarkup(page,
        '<div about="#s"><link property="#canonical" resource="#target">' +
        '</div>');

    const base = await page.evaluate(() => document.baseURI);
    const origin = base.replace(/#.*$/, '');

    expect(out).toEqual([
        origin + '#s ' + origin + '#canonical ' + origin + '#target'
    ]);
});

test('an unwrapped property= is an assertion about the document', async ({ page }) => {
    // No about= anywhere in the ancestry. RDFa 1.1 makes the
    // document the subject; before the fix this yielded nothing,
    // which is the shape every form control in the README uses.
    const out = await extractMarkup(page,
        '<span property="#plain">text</span>');

    const base = await page.evaluate(() => document.baseURI);
    const document_ = base.replace(/#.*$/, '');

    // A plain literal carries the explicit xsd:string datatype.
    expect(out).toEqual([
        document_ + ' ' + document_ + '#plain "text"^^' + XSD + 'string'
    ]);
});

test('an empty content= is not a duration', async ({ page }) => {
    // The duration pattern matches the empty string, so this used to
    // produce '""^^xsd:duration'.
    const out = await extractMarkup(page,
        '<div about="#s"><span property="#p" content=""></span></div>');

    expect(out).toHaveLength(1);
    expect(out[0]).not.toContain(XSD + 'duration');
});

test('a blank-node predicate is refused', async ({ page }) => {
    const out = await extractMarkup(page,
        '<div about="#s"><span property="_:b">x</span></div>');

    expect(out).toEqual([]);
});

test('an unresolvable datatype fails loudly', async ({ page }) => {
    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    const failure = await page.evaluate(async function () {
        const { extract, UnresolvedTermError } =
            await import('/dist/rdfa-utils.js');

        const holder = document.createElement('div');

        holder.innerHTML =
            '<div about="#s"><span property="#p" datatype="foo:bar">x' +
            '</span></div>';
        document.body.appendChild(holder);

        try {
            extract(holder);
            return null;
        }
        catch (e) {
            return {
                name: e.name,
                isUnresolved: e instanceof UnresolvedTermError,
                kind: e.kind,
                value: e.value
            };
        }
        finally {
            holder.remove();
        }
    });

    expect(failure).not.toBeNull();
    expect(failure.isUnresolved).toBe(true);
    expect(failure.kind).toBe('datatype');
    expect(failure.value).toBe('foo:bar');
});

test('a non-DOM root throws the declared error class', async ({ page }) => {
    await page.goto('/test/browser/page.html');
    await page.waitForFunction('window.__ready === true');

    const out = await page.evaluate(async function () {
        const { extract, InvalidRootError } =
            await import('/dist/rdfa-utils.js');

        try {
            extract(null);
            return null;
        }
        catch (e) {
            return { name: e.name, isDeclared: e instanceof InvalidRootError };
        }
    });

    expect(out.isDeclared).toBe(true);
    expect(out.name).toBe('InvalidRootError');
});
