/*
 * Chain-walk helpers shared by the inlist browser fixture and its
 * test.
 *
 * Two processors never mint the same blank node labels, so comparing
 * two stores statement-by-statement is meaningless. What *is*
 * comparable is the ordered member sequence of each list: follow
 * `rdf:first`/`rdf:rest` from the head and render the members.
 *
 * The normalisation lives in the browser, where the stores are, and
 * leaves plain strings behind for the test to compare.
 */

export const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
export const RDF_FIRST = RDF + 'first';
export const RDF_REST = RDF + 'rest';
export const RDF_NIL = RDF + 'nil';

/**
 * The single statement with the given subject and predicate.
 *
 * @param {object} store - An rdflib store.
 * @param {string} subject - The subject value.
 * @param {string} predicate - The predicate value.
 * @returns {?object} The statement, or undefined.
 */
const findStatement = function (store, subject, predicate) {
    return store.statements.find((st) =>
        st.subject.value === subject && st.predicate.value === predicate);
};

/**
 * The cells of a store: the subjects that carry an `rdf:first`.
 *
 * @param {object} store - An rdflib store.
 * @returns {Set<string>} The blank node labels used as chain cells.
 */
const cellsOf = function (store) {
    return new Set(store.statements
        .filter((st) => st.predicate.value === RDF_FIRST)
        .map((st) => st.subject.value));
};

/**
 * Is this node a list head — either `rdf:nil`, or a chain cell?
 *
 * @param {Set<string>} cells - The store's chain cells.
 * @param {object} node - The candidate node.
 * @returns {boolean} True when the node heads a list.
 */
const isListHead = function (cells, node) {
    if (!node) return false;
    if (node.value === RDF_NIL) return true;

    return node.termType === 'BlankNode' && cells.has(node.value);
};

/**
 * Render a term comparably across stores.
 *
 * Literals by value/datatype/language, resources by IRI, nested lists
 * recursively. A blank node that is not a chain cell renders as `_:`,
 * since such labels differ between processors by construction and
 * carry no comparable meaning.
 *
 * @param {object} store - An rdflib store.
 * @param {Set<string>} cells - The store's chain cells.
 * @param {object} node - The term to render.
 * @returns {string} A comparable rendering.
 */
const renderTerm = function (store, cells, node) {
    if (node.termType === 'Literal') {
        let out = '"' + node.value + '"';

        if (node.language) out += '@' + node.language;
        else if (node.datatype) out += '^^' + node.datatype.value;

        return out;
    }

    if (node.value === RDF_NIL) return 'rdf:nil';
    if (isListHead(cells, node)) return renderChain(store, node);
    if (node.termType === 'BlankNode') return '_';

    return node.value;
};

/**
 * Follow a list's `rdf:first`/`rdf:rest` chain, in order.
 *
 * A chain that stops short of `rdf:nil`, or a cell missing one of its
 * two statements, renders `BROKEN-CHAIN` in place of the members it
 * could not read — a defect no correct extraction produces, and one
 * that must not compare equal to a short list.
 *
 * @param {object} store - An rdflib store.
 * @param {object} head - The list head.
 * @returns {string} The member sequence, as `(a b c)`.
 */
export const renderChain = function (store, head) {
    const cells = cellsOf(store);
    const members = [];
    let cell = head;

    while (cell && cell.value !== RDF_NIL) {
        const first = findStatement(store, cell.value, RDF_FIRST);
        const rest = findStatement(store, cell.value, RDF_REST);

        if (!first || !rest) {
            members.push('BROKEN-CHAIN');

            break;
        }

        members.push(renderTerm(store, cells, first.object));
        cell = rest.object;
    }

    return '(' + members.join(' ') + ')';
};

/**
 * Every list in a store, keyed by `subject predicate`, rendered as an
 * ordered member sequence.
 *
 * Statements whose subject is a chain cell are skipped: their `rdf:rest`
 * objects are the next cell, not a list of their own.
 *
 * @param {object} store - An rdflib store.
 * @returns {object} `"subject predicate"` → member sequence.
 */
export const listsOf = function (store) {
    const cells = cellsOf(store);
    const out = {};

    for (const st of store.statements) {
        if (cells.has(st.subject.value)) continue;
        if (!isListHead(cells, st.object)) continue;

        // A blank node subject is rendered as `_:`, like a blank node
        // member: the labels differ between processors by construction,
        // so comparing them literally would fail every `typeof=` case
        // for no reason that matters.
        const subject = st.subject.termType === 'BlankNode' ?
            '_:' : st.subject.value;

        out[subject + ' ' + st.predicate.value] =
            renderChain(store, st.object);
    }

    return out;
};
