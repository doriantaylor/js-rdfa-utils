/*
 * Node-side tests for the parts of rdfa-utils that do not need a DOM.
 *
 * Anything that walks a document lives in the Playwright suites, since
 * the contract there is about real DOM behaviour. What remains here is
 * the export surface and the pure helpers.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { EXPECTED_EXPORTS } from './expected-exports.js';

/**
 * Import the built bundle. The package ships `dist/`, and the house
 * rule is to test what ships.
 *
 * @returns {Promise<object>} The module namespace.
 */
const load = async function () {
    return import('../dist/rdfa-utils.js');
};

test('the built bundle exports exactly the documented API', async () => {
    const mod = await load();

    assert.deepEqual(Object.keys(mod).sort(), EXPECTED_EXPORTS);
});

test('isRoot rejects anything that is not a Document or Element', async () => {
    const { isRoot } = await load();

    for (const value of [null, undefined, 0, '', 'div', {}, [], () => {}]) {
        assert.equal(isRoot(value), false, 'rejected: ' + String(value));
    }

    assert.equal(isRoot({ nodeType: 1 }), true);
    assert.equal(isRoot({ nodeType: 9 }), true);
});

test('INITIAL_PREFIXES carries the common RDFa 1.1 prefixes', async () => {
    const { INITIAL_PREFIXES } = await load();

    assert.equal(INITIAL_PREFIXES.xsd,
        'http://www.w3.org/2001/XMLSchema#');
    assert.equal(INITIAL_PREFIXES.rdf,
        'http://www.w3.org/1999/02/22-rdf-syntax-ns#');

    // Every namespace that takes local names ends with a delimiter,
    // so appending one never needs to invent it. `xml:` is the
    // exception: the XML namespace is a fixed URI with no delimiter.
    for (const [prefix, namespace] of Object.entries(INITIAL_PREFIXES)) {
        if (prefix === 'xml') continue;

        assert.match(namespace, /[#/]$/, prefix + ' namespace');
    }

    assert.equal(INITIAL_PREFIXES.xml,
        'http://www.w3.org/XML/1998/namespace');

    assert.equal(Object.isFrozen(INITIAL_PREFIXES), true);
});

test('deriveDateTimeType infers the XSD datatype from a lexical form', async () => {
    const { deriveDateTimeType } = await load();
    const XSD = 'http://www.w3.org/2001/XMLSchema#';

    assert.equal(deriveDateTimeType('2026-12-20'), XSD + 'date');
    assert.equal(deriveDateTimeType('2026-12-20T10:30:00Z'), XSD + 'dateTime');
    assert.equal(deriveDateTimeType('10:30:00'), XSD + 'time');
    assert.equal(deriveDateTimeType('P1Y2M3D'), XSD + 'duration');

    // Not a date, and a near-miss that must not be accepted as one.
    assert.equal(deriveDateTimeType('10'), null);
    assert.equal(deriveDateTimeType('2026-12-20 and more'), null);

    // The duration pattern has every group optional and so matches
    // the empty string; unguarded, `content=""` became
    // '""^^xsd:duration'.
    assert.equal(deriveDateTimeType(''), null);
});

test('baseOf prefers an explicit base over the root', async () => {
    const { baseOf } = await load();

    assert.equal(baseOf({ baseURI: 'http://example.com/a' },
        'http://example.com/b'), 'http://example.com/b');
    assert.equal(baseOf({ baseURI: 'http://example.com/a' }),
        'http://example.com/a');

    // No base anywhere falls back to a well-formed absolute URI
    // rather than throwing, so extraction can still report what it
    // can.
    assert.equal(baseOf({ ownerDocument: null }), 'about:blank');
});
