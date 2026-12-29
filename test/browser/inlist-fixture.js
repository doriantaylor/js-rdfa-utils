/*
 * Runs both processors over each `inlist=` fixture and leaves their
 * normalised list renderings on window.__inlist for the Playwright
 * test to compare.
 *
 * Both stores are reduced to `subject predicate` → ordered member
 * sequence, because the two processors mint different blank node
 * labels: a statement-level comparison could never succeed.
 */

import { extract } from '/dist/rdfa-utils.js';
import { listsOf } from './chains.js';

const CASES = [
    'one-list',
    'two-lists',
    'literals',
    'resource-members',
    'property-resource',
    'fan-out',
    'nested',
    'chaining',
    'typed',
    'property-href',
    'language',
    'chain-subjects',
    'empty',
    'fragment'
];

const results = { base: document.baseURI, cases: {} };

for (const id of CASES) {
    const fixture = document.getElementById(id);
    const entry = {};

    try {
        entry.ours = listsOf(extract(fixture));
    }
    catch (e) {
        entry.oursError = String(e && e.stack || e);
    }

    try {
        const kb = $rdf.graph();

        $rdf.RDFaProcessor.parseRDFaDOM(fixture, kb, document.baseURI);
        entry.oracle = listsOf(kb);
    }
    catch (e) {
        entry.oracleError = String(e && e.stack || e);
    }

    results.cases[id] = entry;
}

window.__inlist = results;
window.__ready = true;
