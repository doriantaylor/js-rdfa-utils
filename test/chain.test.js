/*
 * The chain-materialisation helper, pinned structurally.
 *
 * The browser suite compares against rdflib's processor, which mints
 * its own blank node labels; nothing there can pin the *shape* of the
 * chain. That belongs here: head statement, one `rdf:first`/`rdf:rest`
 * pair per member, `rdf:nil` terminator, and the empty list as a bare
 * `rdf:nil` object.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { graph, Literal, NamedNode } from 'rdflib';

import { materialiseList } from '../dist/rdfa-utils.js';

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const FIRST = RDF + 'first';
const REST = RDF + 'rest';
const NIL = RDF + 'nil';

const SUBJECT = 'http://example.com/collection';
const PREDICATE = 'http://example.com/member';

/**
 * The statements about one subject, as comparable strings.
 *
 * @param {object} store - An rdflib store.
 * @param {string} subject - The subject value.
 * @returns {object[]} `{ predicate, object }` pairs, sorted.
 */
const about = function (store, subject) {
    return store.statements
        .filter((st) => st.subject.value === subject)
        .map((st) => ({
            predicate: st.predicate.value,
            object: st.object.termType === 'BlankNode' ?
                'blank' : st.object.value
        }))
        .sort((a, b) => a.predicate.localeCompare(b.predicate));
};

test('a non-empty list chains one cell per member', () => {
    const store = graph();
    const members = [
        'http://example.com/a',
        'http://example.com/b',
        'http://example.com/c'
    ];

    const head = materialiseList(store, SUBJECT, PREDICATE, members);

    // One statement hangs the list off its subject, and its object is
    // the head cell.
    const root = about(store, SUBJECT);

    assert.equal(root.length, 1);
    assert.equal(root[0].predicate, PREDICATE);
    assert.equal(root[0].object, 'blank');

    // Walk the chain: each cell has exactly one first and one rest,
    // the firsts are the members in order, the rests are the next
    // cell, and the last rest is rdf:nil.
    let cell = head;
    const seen = [];

    for (let i = 0; i < members.length; i++) {
        const statements = about(store, cell.value);

        assert.equal(statements.length, 2, 'cell ' + i + ' is a pair');

        const first = store.statements.find((st) =>
            st.subject.value === cell.value && st.predicate.value === FIRST);
        const rest = store.statements.find((st) =>
            st.subject.value === cell.value && st.predicate.value === REST);

        assert.equal(first.object.value, members[i]);
        assert.equal(first.object.termType, 'NamedNode');

        seen.push(cell.value);
        cell = rest.object;
    }

    assert.equal(cell.value, NIL, 'the chain terminates at rdf:nil');

    // Every cell is distinct, so the chain is a chain and not a knot.
    assert.equal(new Set(seen).size, members.length);

    // Three members produce exactly three cells: seven statements in
    // all, plus the head statement.
    assert.equal(store.statements.length, members.length * 2 + 1);
});

test('an empty list is a bare rdf:nil object', () => {
    const store = graph();

    const head = materialiseList(store, SUBJECT, PREDICATE, []);

    assert.equal(head.value, NIL);
    assert.equal(store.statements.length, 1);
    assert.equal(store.statements[0].object.value, NIL);
    assert.equal(store.statements[0].predicate.value, PREDICATE);
});

test('literals are members as literals, not as IRIs', () => {
    const store = graph();
    const literal = new Literal('42', '',
        new NamedNode('http://www.w3.org/2001/XMLSchema#integer'));

    const head = materialiseList(store, SUBJECT, PREDICATE, [literal]);
    const first = store.statements.find((st) =>
        st.subject.value === head.value && st.predicate.value === FIRST);

    assert.equal(first.object.termType, 'Literal');
    assert.equal(first.object.value, '42');
    assert.equal(first.object.datatype.value,
        'http://www.w3.org/2001/XMLSchema#integer');
});

test('an unusable call returns null and writes nothing', () => {
    const store = graph();

    assert.equal(materialiseList(store, null, PREDICATE, ['x']), null);
    assert.equal(materialiseList(store, SUBJECT, null, ['x']), null);
    assert.equal(materialiseList(null, SUBJECT, PREDICATE, ['x']), null);
    assert.equal(store.statements.length, 0);
});
