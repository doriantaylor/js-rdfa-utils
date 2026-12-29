/*
 * `inlist=` extraction, checked against rdflib's own RDFaProcessor as
 * an oracle.
 *
 * Two processors never mint the same blank node labels, so the
 * comparison is structural rather than statement-by-statement: each
 * list is rendered as its ordered member sequence by following
 * `rdf:first`/`rdf:rest` from the head (see test/browser/chains.js).
 * Two stores agree when every list appears under the same
 * `subject predicate` with the same members in the same order.
 *
 * Three cases cannot be compared this way, and are asserted against
 * this walker alone, each with its reason:
 *
 *   - `language`: the oracle drops `lang=` on plain `property=`
 *     literals altogether, list or no list, so it is no oracle for
 *     the language tag.
 *   - `chaining` and `typed`: both agree with the oracle on the member
 *     sequences, but the oracle drops the `#s` head statement in the
 *     first and mints a different blank node label in the second, so
 *     those are compared structurally rather than literally.
 *   - `chain-subjects`: members contributed by incomplete triples
 *     (`rel=` with no object). RDFa 1.1 has them; this walker does
 *     not implement incomplete triples.
 *   - `empty`: the oracle emits `subject predicate rdf:nil` for a
 *     predicate with no members. This walker cannot tell that
 *     intention, because the declaration *is* the member element.
 *
 * `fragment` is the package's standing divergence: fragment
 * predicates resolve against the document base here and vanish in
 * the oracle.
 */

import { test, expect } from '@playwright/test';

const PAGE = '/test/browser/inlist.html';

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const EX = 'http://example.com/';

/**
 * Load the fixture and collect the normalised list renderings for
 * both processors, with the document base rewritten to `B` so the
 * expectations stay readable.
 *
 * @param {object} page - The Playwright page.
 * @returns {Promise<object>} The per-case results, and the base URI.
 */
const load = async function (page) {
    const errors = [];

    page.on('pageerror', (e) => errors.push(String(e)));

    await page.goto(PAGE);
    await page.waitForFunction('window.__ready === true');

    const out = await page.evaluate(() => window.__inlist);

    expect(errors).toEqual([]);

    const base = out.base.replace(/#.*$/, '');

    const cases = {};

    for (const [id, entry] of Object.entries(out.cases)) {
        expect(entry.oursError, id + ' extraction failed').toBeUndefined();
        expect(entry.oracleError, id + ' oracle parse failed').toBeUndefined();

        const rewrite = (lists) => Object.fromEntries(
            Object.entries(lists).map(([key, value]) => [
                key.replaceAll(base, 'B'), value.replaceAll(base, 'B')
            ])
        );

        cases[id] = {
            ours: rewrite(entry.ours),
            oracle: rewrite(entry.oracle)
        };
    }

    return { cases, base };
};

/**
 * Assert that this walker and the oracle agree on a fixture.
 *
 * @param {object} loaded - The result of `load()`.
 * @param {string} id - The fixture id.
 */
const assertAgreesWithOracle = function (loaded, id) {
    const entry = loaded.cases[id];

    expect(entry.ours, id + ' versus the oracle').toEqual(entry.oracle);

    // A comparison of two empty objects would pass vacuously, so the
    // fixture is also required to have produced something.
    expect(Object.keys(entry.ours).length).toBeGreaterThan(0);
};

test('a single-predicate list becomes one ordered chain', async ({ page }) => {
    const loaded = await load(page);

    expect(loaded.cases['one-list'].ours).toEqual({
        ['B#one ' + EX + 'member']: '(B#a B#b B#c)'
    });

    assertAgreesWithOracle(loaded, 'one-list');
});

test('members of one predicate accumulate across siblings', async ({ page }) => {
    const loaded = await load(page);

    assertAgreesWithOracle(loaded, 'two-lists');
});

test('two predicates on one subject stay separate lists', async ({ page }) => {
    const loaded = await load(page);

    expect(loaded.cases['two-lists'].ours).toEqual({
        ['B#two ' + EX + 'member']: '(B#a B#b)',
        ['B#two ' + EX + 'other']: '(B#x B#y)'
    });
});

test('property=-borne literals keep their datatype and order', async ({ page }) => {
    const loaded = await load(page);

    expect(loaded.cases.literals.ours).toEqual({
        ['B#three ' + EX + 'count']:
            '("10"^^' + XSD + 'integer "20"^^' + XSD + 'integer ' +
            '"30"^^' + XSD + 'integer)'
    });

    assertAgreesWithOracle(loaded, 'literals');
});

test('rel= members resolve from resource= and href=', async ({ page }) => {
    const loaded = await load(page);

    expect(loaded.cases['resource-members'].ours).toEqual({
        ['B#five ' + EX + 'member']: '(B#a B#b)'
    });

    assertAgreesWithOracle(loaded, 'resource-members');
});

test('property= with a resource object yields resource members', async ({ page }) => {
    const loaded = await load(page);

    expect(loaded.cases['property-resource'].ours).toEqual({
        ['B#six ' + EX + 'link']: '(B#r1 B#r2)'
    });

    assertAgreesWithOracle(loaded, 'property-resource');
});

test('several predicates on one inlist element fan out per predicate', async ({ page }) => {
    const loaded = await load(page);

    expect(loaded.cases['fan-out'].ours).toEqual({
        ['B#seven ' + EX + 'left']:
            '("7"^^' + XSD + 'integer "8"^^' + XSD + 'integer)',
        ['B#seven ' + EX + 'right']:
            '("7"^^' + XSD + 'integer "8"^^' + XSD + 'integer)'
    });

    assertAgreesWithOracle(loaded, 'fan-out');
});

test('a nested subject opens its own list scope', async ({ page }) => {
    const loaded = await load(page);

    expect(loaded.cases.nested.ours).toEqual({
        ['B#inner ' + EX + 'member']: '(B#p B#q)',
        ['B#eight ' + EX + 'member']: '(B#outer)'
    });

    assertAgreesWithOracle(loaded, 'nested');
});

test('a rel= with a resource object chains its subject to the children', async ({ page }) => {
    const loaded = await load(page);

    // The nested member belongs to a list of #a, not to #s's list.
    // This is a regression: before the fix it was appended to #s.
    expect(loaded.cases.chaining.ours).toEqual({
        ['B#s ' + EX + 'member']: '(B#a)',
        ['B#a ' + EX + 'member']: '(B#c)'
    });

    // The oracle loses the head statement here — it emits only the
    // nested list — so only the member sequence is compared, which is
    // the part that carries the meaning.
    expect(loaded.cases.chaining.oracle).toEqual({
        ['B#a ' + EX + 'member']: '(B#c)'
    });
});

test('typeof= with no URI of its own mints a subject for the list', async ({ page }) => {
    const loaded = await load(page);

    // RDFa types a fresh blank node, so the list hangs off that node
    // rather than off the ancestor #outer. A regression here typed
    // #outer and attached the list to it.
    expect(loaded.cases.typed.ours).toEqual({
        ['_: ' + EX + 'member']: '(B#m1 B#m2)'
    });

    expect(loaded.cases.typed.oracle).toEqual(loaded.cases.typed.ours);
});

test('property= with href= yields a resource member', async ({ page }) => {
    const loaded = await load(page);

    // `href=` names a resource object for `property=` as `resource=`
    // does. Before the fix this contributed the literal text "r1".
    expect(loaded.cases['property-href'].ours).toEqual({
        ['B#s13 ' + EX + 'link']: '(B#r1 B#r2)'
    });

    assertAgreesWithOracle(loaded, 'property-href');
});

test('a property= with a resource object inside a list is a resource member', async ({ page }) => {
    // The walker's resource path for `property=` predates `inlist=`
    // and is exercised here for the first time, from inside a list.
    const loaded = await load(page);

    expect(loaded.cases['property-resource'].ours[
        'B#six ' + EX + 'link'
    ]).toBe('(B#r1 B#r2)');
});

test('language-tagged members keep their language, as the oracle does not', async ({ page }) => {
    const loaded = await load(page);

    // Documented divergence: rdflib's processor discards `lang=` on
    // plain `property=` literals, so only this walker is asserted.
    expect(loaded.cases.language.ours).toEqual({
        ['B#four ' + EX + 'label']: '("one"@en "deux"@fr)'
    });
});

test('the empty list is not emitted, because the intention is invisible', async ({ page }) => {
    const loaded = await load(page);

    // Documented divergence: RDFa 1.1 and the oracle emit
    // `subject predicate rdf:nil` here. This walker has no member
    // element to learn the predicate from — the `inlist=` element
    // produced no object — so it emits nothing rather than guessing.
    // See the module docblock's scope guard.
    expect(loaded.cases.empty.ours).toEqual({});
    expect(loaded.cases.empty.oracle).toEqual({
        ['B#ten ' + EX + 'nothing']: '()'
    });
});

test('incomplete-triple list members are not implemented', async ({ page }) => {
    const loaded = await load(page);

    // Documented gap: `rel=` with no object, where the child
    // establishes the subject. The oracle implements the chaining;
    // this walker does not, so the list is absent entirely rather
    // than present and wrong. The ordinary statements the children
    // make still come through, which the fixture exercises.
    expect(loaded.cases['chain-subjects'].ours).toEqual({});
    expect(loaded.cases['chain-subjects'].oracle).toEqual({
        ['B#nine ' + EX + 'member']: '(B#n1 B#n2)'
    });
});

test('a fragment predicate in a list resolves against the document base', async ({ page }) => {
    const loaded = await load(page);

    // The standing divergence: the oracle drops fragment predicates
    // silently, so there is nothing to compare against.
    expect(loaded.cases.fragment.ours).toEqual({
        ['B#eleven B#frag']:
            '("5"^^' + XSD + 'integer "6"^^' + XSD + 'integer)'
    });
    expect(loaded.cases.fragment.oracle).toEqual({});
});
