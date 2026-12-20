/*
 * Browser tests for RDFa extraction, per the README-as-spec rule: the
 * fixture page encodes the shapes the enhanced-forms README documents
 * (declared prefixes, working subject and predicate markup), and the
 * assertions pin the statements that markup must yield.
 *
 * These run against the built bundle in the served page, not the
 * sources, so a bundle that mangles the walk fails here.
 */

import { test, expect } from '@playwright/test';

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const TFO = 'http://vocab.methodandstructure.com/transformation#';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

const go = async (page, path = '/test/browser/page.html') => {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto(path);
    await page.waitForFunction('window.__ready === true');

    return errors;
};

const origin = async (page) => {
    const base = await page.evaluate(() => document.baseURI);

    return base.replace(/#.*$/, '');
};

test('whole-document extraction yields the documented statements', async ({ page }) => {
    const errors = await go(page);

    expect(errors).toEqual(await page.evaluate(() => []));

    const out = await page.evaluate(() => window.__rdfa);

    expect(out.error).toBeNull();

    const base = await origin(page);
    const subject = base + '#dwell-time';

    const expected = [
        subject + ' ' + base + '#sbbn-lo "10"^^' + XSD + 'integer',
        subject + ' ' + base + '#sbbn-hi "20"^^' + XSD + 'integer',
        subject + ' ' + base + '#bn-alpha "1.0"^^' + XSD + 'decimal',
        subject + ' ' + base + '#bn-beta "1.0"^^' + XSD + 'decimal',
        subject + ' ' + RDF_TYPE + ' ' + TFO + 'Partial'
    ];

    for (const statement of expected) {
        expect(out.wholeDocument).toContain(statement);
    }
});

test('fragment predicates resolve against the base, not the vocabulary', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(() => window.__rdfa);
    const base = await origin(page);

    // The doubled-fragment regression: joining '#term' onto a
    // vocabulary namespace would produce 'namespace##term'.
    for (const statement of out.wholeDocument) {
        expect(statement).not.toContain('##');
        expect(statement).not.toContain(TFO + '#' + base);
    }
});

test('an undeclared datatype CURIE resolves from the initial context', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(() => window.__rdfa);
    const base = await origin(page);

    // The fixture declares no `xsd:` prefix anywhere; the datatype
    // still resolves because the RDFa 1.1 initial context is
    // restored. rdflib's own processor starts with an empty map, so
    // this assertion pins the wrapper's repair.
    expect(out.wholeDocument).toContain(
        base + '#dwell-time ' + base + '#sbbn-lo "10"^^' + XSD + 'integer'
    );
});

test('subtree extraction yields only what the subtree carries', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(() => window.__rdfa);
    const base = await origin(page);

    // Pointed at #subtree-root, extraction sees that element and its
    // descendants only: no #dwell-time statements, and not the
    // document-level #outside property.
    expect(out.subtree).toEqual([
        base + '#other-thing ' + base + '#marker "7"^^' + XSD + 'integer'
    ]);
});

test('extraction rejects a non-DOM root loudly', async ({ page }) => {
    await go(page);

    const failure = await page.evaluate(async () => {
        const { extract } = await import('/dist/rdfa-utils.js');

        try {
            extract(null);
            return null;
        }
        catch (e) {
            return { name: e.name, message: e.message };
        }
    });

    expect(failure).not.toBeNull();
    expect(failure.name).toBe('InvalidRootError');
    expect(failure.message).toContain('Document or Element');
});

test('extract() accepts an element as its root', async ({ page }) => {
    await go(page);

    const out = await page.evaluate(async () => {
        const { extract } = await import('/dist/rdfa-utils.js');
        const element = document.getElementById('doc-fixture');
        const store = extract(element);

        return {
            count: store.statements.length,
            hasMatch: typeof store.match === 'function'
        };
    });

    expect(out.count).toBeGreaterThan(0);
    expect(out.hasMatch).toBe(true);
});
