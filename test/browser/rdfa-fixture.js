/*
 * In-page fixture harness: runs the built bundle over the fixture
 * page and leaves the results on window.__rdfa for the Playwright
 * tests to assert on.
 */

import { extract } from '/dist/rdfa-utils.js';

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const TFO = 'http://vocab.methodandstructure.com/transformation#';

/**
 * Flatten a store into comparable strings.
 *
 * @param {object} store - An rdflib store.
 * @returns {string[]} Sorted `s p o` renderings.
 */
const flatten = function (store) {
    return store.statements.map(function (st) {
        const s = st.subject.uri || st.subject.value;
        const p = st.predicate.uri || st.predicate.value;
        const object = st.object;
        let o;

        if (object.termType === 'Literal') {
            o = '"' + object.value + '"';
            if (object.language) o += '@' + object.language;
            else if (object.datatype) o += '^^' + object.datatype.uri;
        }
        else {
            o = object.uri || object.value;
        }

        return s + ' ' + p + ' ' + o;
    }).sort();
};

const results = { xsd: XSD, tfo: TFO };

try {
    results.wholeDocument = flatten(extract(document));

    const subtree = document.getElementById('subtree-root');

    results.subtree = flatten(extract(subtree));

    results.base = document.baseURI;
    results.error = null;
}
catch (e) {
    results.error = String(e && e.stack || e);
}

window.__rdfa = results;
window.__ready = true;
