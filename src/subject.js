/*
 * Subject resolution for elements that carry RDFa assertions but do
 * not establish their own subject.
 *
 * The enhanced-forms README's principles say a resource is usually
 * mentioned several times in a document, and which mention "is the
 * one" comes down to the outermost block element earliest in document
 * order, `typeof=`, and `id=` matching a URI fragment. In practice,
 * the overwhelmingly common job is: an `<input property="…">` sits
 * inside an ancestor that carries `about="…"`, and the input's triple
 * belongs to that ancestor's subject.
 */

import { INITIAL_PREFIXES, baseOf } from './walker.js';
import { RDFaProcessor, graph } from 'rdflib';

const ELEMENT_NODE = 1;

/**
 * Attributes that establish a subject on the element carrying them.
 *
 * `id` is deliberately not in this list: an `id` on the element being
 * resolved is usually a DOM label target (`<label for="…">`), not a
 * statement about a resource, and treating it as a subject silently
 * hijacks every control in a form.
 *
 * `typeof` is likewise absent. `typeof=` *types* a subject rather than
 * naming one: an element carrying only `typeof="foaf:Person"` is
 * describing the document, which the walker already does, so it does
 * not establish a distinct subject here.
 */
const SUBJECT_ATTRIBUTES = ['about', 'resource', 'href', 'src'];

/**
 * Resolve the subject an element's RDFa assertions belong to.
 *
 * Walks up from the element looking for the nearest ancestor that
 * establishes a subject, and resolves that against the document base.
 *
 * Two passes, because the two kinds of evidence are not equally
 * strong. An explicit `about`/`resource`/`href`/`src` anywhere in the
 * ancestry beats an `id` anywhere in the ancestry; only when there is
 * no explicit subject at all does an ancestor's `id` get read as a
 * fragment of the document URI, which is how the README's
 * `id=`-matches-URI-fragment principle cashes out. The element's own
 * `id` never counts.
 *
 * The fallback is the document URI, never null: that is what RDFa 1.1
 * says happens at the tree root, and an element without a subject is
 * still an assertion about the page.
 *
 * @param {Element} element - The element to resolve a subject for.
 * @param {object} [options] - Resolution options.
 * @param {?string} [options.base] - An explicit base URI.
 * @returns {string} The absolute subject URI.
 */
export const subjectOf = function (element, options = {}) {
    if (!element || element.nodeType !== ELEMENT_NODE) {
        throw new TypeError('subjectOf() needs an Element to resolve from');
    }

    const base = options.base || baseOf(element, null);
    const processor = new RDFaProcessor(graph(), { base });
    const prefixes = Object.assign({}, INITIAL_PREFIXES, collectPrefixes(element));

    // First pass: an explicit subject, nearest first.
    for (let node = element; node && node.nodeType === ELEMENT_NODE;
        node = node.parentNode) {
        const subject = subjectOn(node, processor, prefixes, base);

        if (subject) return subject;
    }

    // Second pass: an ancestor's id, read as a document fragment. The
    // element's own id is skipped, since it identifies the control
    // rather than describing a resource.
    for (let node = element.parentNode; node && node.nodeType === ELEMENT_NODE;
        node = node.parentNode) {
        const id = (node.getAttribute('id') || '').trim();

        if (id) return base.replace(/#.*$/, '') + '#' + id;
    }

    // Nothing in the ancestry establishes a subject; fall back to the
    // document itself, which is what RDFa does at the tree root.
    return base ? base.replace(/#.*$/, '') : null;
};

/**
 * Does this element establish a subject, and if so what is it?
 *
 * @param {Element} element - The element to inspect.
 * @param {RDFaProcessor} processor - A resolution helper.
 * @param {object} prefixes - The active prefix map.
 * @param {string} base - The absolute base URI.
 * @returns {?string} The subject URI, or null.
 */
const subjectOn = function (element, processor, prefixes, base) {
    for (const name of SUBJECT_ATTRIBUTES) {
        const raw = element.getAttribute(name);

        if (raw === null) continue;

        const value = raw.trim();

        if (!value) {
            // An empty about= is the document itself.
            if (name === 'about') return base.replace(/#.*$/, '');

            continue;
        }

        return processor.parseSafeCURIEOrCURIEOrURI(value, prefixes, base);
    }

    return null;
};

/**
 * Gather the prefix declarations in scope for an element.
 *
 * `prefix=` on any ancestor, and the older `xmlns:` form, innermost
 * last so the nearest declaration wins. Exported because a consumer
 * that emits CURIEs — a form builder deciding how to render a term —
 * has to resolve them the same way extraction does.
 *
 * @param {Element} element - The element to gather from.
 * @returns {object} A prefix map.
 */
export const collectPrefixes = function (element) {
    const chain = [];

    for (let node = element; node && node.nodeType === ELEMENT_NODE;
        node = node.parentNode) {
        chain.unshift(node);
    }

    const prefixes = {};

    for (const node of chain) {
        for (const attribute of node.attributes) {
            if (attribute.name.indexOf('xmlns:') === 0) {
                prefixes[attribute.name.substring(6)] = attribute.value.trim();
            }
        }

        const declared = node.getAttribute('prefix');

        if (declared) {
            const processor = new RDFaProcessor(graph(), {});
            processor.parsePrefixMappings(declared, prefixes);
        }
    }

    return prefixes;
};

/**
 * The attribute an element uses to assert a predicate, if any.
 *
 * @param {Element} element - The element to test.
 * @returns {?string} `'property'`, `'rel'`, `'rev'`, or null.
 */
export const assertionAttribute = function (element) {
    for (const name of ['property', 'rel', 'rev']) {
        if (element.getAttribute(name) !== null) return name;
    }

    return null;
};

/**
 * Does this element assert a predicate against a literal value, the
 * way a form control does?
 *
 * @param {Element} element - The element to test.
 * @returns {boolean} True when it carries `property=`.
 */
export const hasProperty = function (element) {
    return element.getAttribute('property') !== null;
};
