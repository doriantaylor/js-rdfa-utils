/*
 * The RDFa extraction walker.
 *
 * rdflib ships an RDFa processor, but its tree walk resolves
 * predicates with `parseTermOrCURIEOrAbsURI`, which requires an
 * absolute IRI. A fragment predicate — `property="#sbbn-lo"`, the
 * shape the enhanced-forms README makes the contract — matches
 * nothing, so the walker drops the triple without complaint.
 * Instrumenting `addTriple` confirmed zero calls on such markup.
 *
 * So this module walks the subtree itself, reusing the parts of
 * rdflib's processor that do work: prefix-map parsing and CURIE/term
 * resolution (see the salvage survey recorded in the package
 * history). Predicate resolution deliberately uses
 * `parseTermOrCURIEOrURI`, which resolves relative values against the
 * document base, so fragment predicates resolve instead of vanishing.
 * That is a documented deviation from strict RDFa 1.1, in service of
 * the markup authors actually write.
 */

import { Literal, RDFaProcessor, graph } from 'rdflib';
import { InvalidRootError, UnresolvedTermError } from './errors.js';

/**
 * The RDFa 1.1 initial context's commonly used prefixes.
 *
 * rdflib's processor starts with an empty prefix map, contrary to the
 * comment in its own source, so `datatype="xsd:integer"` resolves to
 * nothing unless the author declares `xsd:`. Restoring the core of the
 * initial context makes the common prefixes work as RDFa 1.1 says they
 * should. Authors override any of these with `prefix=`.
 */
export const INITIAL_PREFIXES = Object.freeze({
    xsd: 'http://www.w3.org/2001/XMLSchema#',
    rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
    rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
    owl: 'http://www.w3.org/2002/07/owl#',
    xhv: 'http://www.w3.org/1999/xhtml/vocab#',
    xml: 'http://www.w3.org/XML/1998/namespace',
    skos: 'http://www.w3.org/2004/02/skos/core#'
});

const XSD = INITIAL_PREFIXES.xsd;
const RDF_TYPE = INITIAL_PREFIXES.rdf + 'type';

/**
 * URL schemes that address resources without being CURIEs.
 *
 * `urn:uuid:…` is a resource, not a CURIE with the prefix `urn`.
 */
const NON_CURIE_SCHEMES = new Set([
    'urn', 'mailto', 'tel', 'data', 'javascript', 'file', 'about'
]);

const ELEMENT_NODE = 1;
const DOCUMENT_NODE = 9;

/**
 * Reject a term that is not actually absolute.
 *
 * rdflib's absolute-IRI test is `/[\w_-]+:\S+/`, which accepts `foo:bar`
 * for any undeclared prefix — so an unresolvable CURIE arrives as a
 * string that a store will happily hold but nothing can dereference.
 * A real scheme is followed by `//`, or is one of the well-known
 * opaque schemes; anything else is a CURIE whose prefix failed to
 * resolve.
 *
 * @param {string} uri - The candidate URI.
 * @param {string} original - The term as written, for the message.
 * @param {string} kind - What role the term plays.
 * @returns {string} The URI, when it is absolute.
 * @throws {UnresolvedTermError} When it is not.
 */
const assertAbsolute = function (uri, original, kind) {
    if (!uri) throw new UnresolvedTermError(original, kind);

    const colon = uri.indexOf(':');
    const scheme = colon < 0 ? '' : uri.substring(0, colon).toLowerCase();

    if (colon > 0 && (uri.startsWith(scheme + '://') ||
        NON_CURIE_SCHEMES.has(scheme))) {

        return uri;
    }

    throw new UnresolvedTermError(original, kind);
};

/**
 * Datatypes RDFa infers from a bare lexical form, used for `datetime=`
 * and for HTML `<time>`.
 */
const DATE_TIME_TYPES = [
    {
        pattern: /-?P(?:\d+Y)?(?:\d+M)?(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:\d+(?:\.\d+)?S)?)?/,
        type: XSD + 'duration'
    },
    {
        pattern: /-?\d{4}-\d\d-\d\dT(?:[01]\d|2[0-4]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?/,
        type: XSD + 'dateTime'
    },
    {
        pattern: /-?\d{4}-\d\d-\d\d(?:Z|[+-]\d\d:\d\d)?/,
        type: XSD + 'date'
    },
    {
        pattern: /(?:[01]\d|2[0-4]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)?/,
        type: XSD + 'time'
    }
];

/**
 * Is this value something an extraction can read?
 *
 * @param {*} value - The value to test.
 * @returns {boolean} True for a DOM Document or Element.
 */
export const isRoot = function (value) {
    if (!value || typeof value !== 'object') return false;

    return value.nodeType === DOCUMENT_NODE || value.nodeType === ELEMENT_NODE;
};

/**
 * The absolute base URI an extraction runs against.
 *
 * @param {Document|Element} root - The extraction root.
 * @param {?string} override - An explicit base, which wins.
 * @returns {string} An absolute base URI.
 */
export const baseOf = function (root, override) {
    if (override) return override;

    if (root.baseURI) return root.baseURI;

    const doc = root.nodeType === DOCUMENT_NODE ? root : root.ownerDocument;

    return (doc && doc.baseURI) || 'about:blank';
};

/**
 * Derive the datatype of a bare literal from its lexical form, as
 * RDFa 1.1 does for `datetime=` and for HTML `<time>`.
 *
 * An empty value is never a date: the duration pattern has every
 * group optional and would otherwise match the empty string, turning
 * `content=""` into a `xsd:duration`-typed literal.
 *
 * @param {string} value - The lexical form.
 * @returns {?string} The implied datatype URI, or null.
 */
export const deriveDateTimeType = function (value) {
    if (!value) return null;

    for (const candidate of DATE_TIME_TYPES) {
        const match = candidate.pattern.exec(value);

        if (match && match[0].length === value.length) return candidate.type;
    }

    return null;
};

/**
 * Read one element's attribute, treating an empty string as absent.
 *
 * @param {Element} element - The element to read.
 * @param {string} name - The attribute name.
 * @returns {?string} The trimmed value, or null when absent.
 */
const attr = function (element, name) {
    const value = element.getAttribute(name);

    if (value === null) return null;

    return value.trim();
};

/**
 * Does this element carry an empty attribute, which RDFa gives meaning
 * distinct from absence?
 *
 * @param {Element} element - The element to test.
 * @param {string} name - The attribute name.
 * @returns {boolean} True when the attribute is present but empty.
 */
const isEmptyAttr = function (element, name) {
    return attr(element, name) === '';
};

/**
 * The inherited RDFa context: subject, prefixes, language, vocabulary.
 *
 * Contexts are plain objects; a child derives its own rather than
 * mutating its parent's.
 *
 * @typedef {object} Context
 * @property {?string} subject - The current subject URI.
 * @property {object} prefixes - The active prefix map.
 * @property {?string} language - The active language tag.
 * @property {?string} vocab - The active default vocabulary.
 */

/**
 * One extraction run. Construct it, call `run()`, read `store`.
 */
export class Extractor {
    /**
     * @param {Document|Element} root - Where to start.
     * @param {object} [options] - Extraction options.
     * @param {string} [options.base] - An explicit base URI.
     * @param {object} [options.store] - A store to add into; a fresh
     *   rdflib graph is used when omitted.
     */
    constructor (root, options = {}) {
        if (!isRoot(root)) throw new InvalidRootError(root);

        this.root = root;
        this.base = baseOf(root, options.base);
        this.store = options.store || graph();

        // The processor is used purely as a bag of resolution
        // helpers; its own tree walk is never invoked.
        this.processor = new RDFaProcessor(this.store, { base: this.base });
    }

    /**
     * Resolve a type or datatype reference, refusing an undeclared
     * prefix.
     *
     * `parseTermOrCURIEOrAbsURI` returns `null` for an unresolvable
     * term, but it also treats anything matching `/[\w_-]+:\S+/` as an
     * absolute IRI — so `foo:bar` with no `foo:` declared comes back
     * as the string `foo:bar`, and lands in the store as a
     * non-dereferenceable relative URI. Rejecting a bare CURIE whose
     * prefix is undeclared and whose scheme is not a real one is what
     * makes the failure loud instead of silent.
     *
     * @param {string} value - The attribute value.
     * @param {Context} ctx - The active context.
     * @param {string} kind - What role the term plays, for the message.
     * @returns {?string} An absolute URI, or null when the term is
     *   legitimately absent.
     * @throws {UnresolvedTermError} When the term cannot be resolved.
     */
    strictTerm (value, ctx, kind) {
        if (!value) return null;

        const uri = this.processor.parseTermOrCURIEOrAbsURI(
            value, ctx.vocab, {}, ctx.prefixes, this.base
        );

        if (!uri) throw new UnresolvedTermError(value, kind);

        return assertAbsolute(uri, value, kind);
    }

    /**
     * Resolve a predicate reference, allowing fragment-relative forms.
     *
     * A fragment-relative predicate (`#sbbn-lo`) is resolved against
     * the base URI, *not* against the default vocabulary: joining a
     * fragment onto a vocabulary namespace produces `ns##term`.
     *
     * @param {string} value - The attribute value.
     * @param {Context} ctx - The active context.
     * @returns {?string} An absolute predicate URI, or null.
     */
    resolvePredicate (value, ctx) {
        if (!value) return null;

        if (value.charAt(0) === '#') {
            return this.processor.resolveAndNormalize(this.base, value);
        }

        const uri = this.processor.parseTermOrCURIEOrURI(
            value, ctx.vocab, {}, ctx.prefixes, this.base
        );

        // A blank node is never a valid predicate. rdflib's own
        // walker guards this; the helper it exposes does not, and
        // `_:b` would otherwise land in the store as a predicate.
        if (uri && uri.indexOf('_:') === 0) return null;

        return uri;
    }

    /**
     * Resolve a resource reference, including the safe-CURIE bracket
     * form.
     *
     * @param {string} value - The attribute value.
     * @param {Context} ctx - The active context.
     * @returns {?string} An absolute resource URI, or null.
     */
    resolveResource (value, ctx) {
        return this.processor.parseSafeCURIEOrCURIEOrURI(
            value, ctx.prefixes, this.base
        );
    }

    /**
     * Resolve a `typeof=` term.
     *
     * @param {string} value - The attribute value.
     * @param {Context} ctx - The active context.
     * @returns {?string} An absolute type URI, or null.
     */
    resolveType (value, ctx) {
        return this.strictTerm(value, ctx, 'type');
    }

    /**
     * Derive a child context from an element's prefix, language, and
     * vocabulary attributes.
     *
     * @param {Element} element - The element supplying the context.
     * @param {Context} ctx - The parent context.
     * @returns {Context} The child context.
     */
    childContext (element, ctx) {
        let prefixes = ctx.prefixes;
        let language = ctx.language;
        let vocab = ctx.vocab;

        const prefixAttr = attr(element, 'prefix');
        const xmlnsPrefixes = this.xmlnsPrefixes(element);

        if (prefixAttr !== null || xmlnsPrefixes) {
            prefixes = Object.assign({}, ctx.prefixes);

            if (xmlnsPrefixes) Object.assign(prefixes, xmlnsPrefixes);

            if (prefixAttr) this.processor.parsePrefixMappings(
                prefixAttr, prefixes
            );
        }

        const langAttr = attr(element, 'lang') ??
            element.getAttribute('xml:lang');

        if (langAttr !== null && langAttr !== undefined) {
            language = langAttr.length ? langAttr : null;
        }

        if (isEmptyAttr(element, 'vocab')) {
            vocab = null;
        }
        else if (attr(element, 'vocab') !== null) {
            vocab = this.resolveResource(attr(element, 'vocab'), ctx) ||
                attr(element, 'vocab');
        }

        return { subject: ctx.subject, prefixes, language, vocab };
    }

    /**
     * Collect `xmlns:` declarations, which older RDFa uses in place of
     * `prefix=`.
     *
     * @param {Element} element - The element to read.
     * @returns {?object} A prefix map, or null when there are none.
     */
    xmlnsPrefixes (element) {
        let out = null;

        for (const attribute of element.attributes) {
            if (attribute.name.indexOf('xmlns:') !== 0) continue;

            out = out || {};

            out[attribute.name.substring(6)] = attribute.value.trim();
        }

        return out;
    }

    /**
     * Add a triple about a subject.
     *
     * @param {?string} subject - The subject URI.
     * @param {string} predicate - The predicate URI.
     * @param {*} object - A URI string, or a `Literal`.
     */
    add (subject, predicate, object) {
        if (!subject || !predicate) return;

        const s = this.store.sym(subject);
        const p = this.store.sym(predicate);

        this.store.add(s, p, object);
    }

    /**
     * Read an element's literal value, following RDFa's precedence:
     * `content=`, then `datetime=`, then the element's text.
     *
     * @param {Element} element - The element to read.
     * @returns {string} The lexical form.
     */
    literalValue (element) {
        const content = attr(element, 'content');

        if (content !== null) return content;

        const datetime = attr(element, 'datetime');

        if (datetime !== null) return datetime;

        // A form control's value is what the author marked up in its
        // `value=` attribute — not its live `.value` property, since
        // extraction reads a static document, and not its text
        // content, which for a control is empty. `<textarea>` and
        // `<select>` have no meaningful `value=` in markup at all.
        if (element.localName === 'input') {
            const value = attr(element, 'value');

            if (value !== null) return value;
        }

        return element.textContent.replace(/\s+/g, ' ').trim();
    }

    /**
     * Build the literal for a property value, honouring `datatype=`.
     *
     * @param {Element} element - The element carrying `property=`.
     * @param {Context} ctx - The active context.
     * @returns {Literal} The object literal.
     */
    literalFor (element, ctx) {
        const datatypeAttr = element.getAttribute('datatype');
        const value = this.literalValue(element);

        if (datatypeAttr !== null && datatypeAttr.trim() === '') {
            // An explicit empty datatype is a plain literal.
            return new Literal(value, ctx.language || '', null);
        }

        if (datatypeAttr !== null) {
            const datatype = this.strictTerm(
                datatypeAttr.trim(), ctx, 'datatype'
            );

            return new Literal(value, '', this.store.sym(datatype));
        }

        const derived = deriveDateTimeType(value);

        if (derived) return new Literal(value, '', this.store.sym(derived));

        return new Literal(value, ctx.language || '', null);
    }

    /**
     * Establish the subject for this element, following RDFa's
     * precedence and the README's subject-resolution principles:
     * `about=`, then `resource=`, then `href=`/`src=`, then whatever
     * the parent established, then the document URI.
     *
     * @param {Element} element - The element to read.
     * @param {Context} ctx - The active context.
     * @returns {?string} The subject URI.
     */
    subjectFor (element, ctx) {
        const about = attr(element, 'about');

        if (about !== null) {
            return about === '' ? this.base : this.resolveResource(about, ctx);
        }

        // `resource=`/`href=`/`src=` can name either the element's own
        // subject (the tag-minimized `<div resource="#r">` form) or
        // the *object* of its `property=` triple. When the element
        // asserts a property with a resource object, the object wins
        // and the subject stays inherited — otherwise
        // `<span about="#s" property="#p" resource="#o">` would
        // describe `#o` rather than `#s`.
        const objectIsResource = this.propertyObjectIsResource(element);

        if (!objectIsResource) {
            for (const name of ['resource', 'href', 'src']) {
                const value = attr(element, name);

                if (value !== null) return this.resolveResource(value, ctx);
            }
        }

        // Nothing local establishes a subject, so it is whatever the
        // ancestry did. At the tree root that is the document itself,
        // which is what RDFa 1.1 says: without this, an unwrapped
        // `property=` — the shape every form control in the README
        // uses — would resolve to no subject and be dropped silently.
        return ctx.subject ?? this.base;
    }

    /**
     * Record the triples contributed by one element, and return the
     * context its children inherit.
     *
     * @param {Element} element - The element to process.
     * @param {Context} ctx - The inherited context.
     * @returns {Context} The context for this element's children.
     */
    element (element, ctx) {
        const own = this.childContext(element, ctx);
        const subject = this.subjectFor(element, own);

        own.subject = subject;

        const property = attr(element, 'property');
        const rel = attr(element, 'rel');
        const rev = attr(element, 'rev');
        const typeOf = attr(element, 'typeof');

        // `typeof=` types the about/resource URI, or, absent one, a
        // fresh subject that descendants inherit.
        let typed = typeOf !== null ? subject : null;

        if (typeOf !== null && !subject) {
            typed = this.base;
            own.subject = typed;
        }

        let objectResource = null;
        const resource = attr(element, 'resource');

        if (resource !== null) {
            objectResource = this.resolveResource(resource, own);
        }
        else if (attr(element, 'href') !== null && rel !== null) {
            objectResource = this.resolveResource(attr(element, 'href'), own);
        }

        if (typed) {
            for (const term of typeOf.split(/\s+/)) {
                const uri = this.resolveType(term, own);

                if (uri) this.add(typed, RDF_TYPE, this.store.sym(uri));
            }
        }

        if (rel !== null) {
            for (const predicate of rel.split(/\s+/)) {
                const uri = this.resolvePredicate(predicate, own);

                if (uri && objectResource) {
                    this.add(typed || subject, uri,
                        this.store.sym(objectResource));
                }
            }
        }

        if (rev !== null && objectResource) {
            for (const predicate of rev.split(/\s+/)) {
                const uri = this.resolvePredicate(predicate, own);

                if (uri) this.add(objectResource, uri,
                    this.store.sym(typed || subject));
            }
        }

        if (property !== null) {
            const target = typed || subject;
            const objectIsResource = this.propertyObjectIsResource(element);

            for (const predicate of property.split(/\s+/)) {
                const uri = this.resolvePredicate(predicate, own);

                if (!uri) continue;

                if (objectIsResource && objectResource) {
                    this.add(target, uri, this.store.sym(objectResource));
                }
                else {
                    this.add(target, uri, this.literalFor(element, own));
                }
            }

            return own;
        }

        return own;
    }

    /**
     * Is the object of this element's `property=` a resource rather
     * than a literal?
     *
     * RDFa 1.1 lets `property=` name a literal or a resource. An
     * explicit `content=` (or `datetime=`) always means a literal;
     * otherwise `resource=` or `href=` supplies the object resource,
     * as in the common `<link property="…" resource="…">` form.
     * Without a resource attribute there is only text, so the object
     * is a literal.
     *
     * @param {Element} element - The element carrying `property=`.
     * @returns {boolean} True when the object is a resource.
     */
    propertyObjectIsResource (element) {
        if (attr(element, 'content') !== null) return false;
        if (attr(element, 'datetime') !== null) return false;

        return attr(element, 'resource') !== null ||
            attr(element, 'href') !== null;
    }

    /**
     * Walk the subtree in document order.
     *
     * @param {Node} node - The node to start from.
     * @param {Context} ctx - The inherited context.
     */
    walk (node, ctx) {
        if (node.nodeType !== ELEMENT_NODE) return;

        const child = this.element(node, ctx);

        for (const el of node.children) this.walk(el, child);
    }

    /**
     * Run the extraction.
     *
     * @returns {object} The rdflib store the statements landed in.
     */
    run () {
        const root = this.root.nodeType === DOCUMENT_NODE ?
            this.root.documentElement : this.root;

        if (!root) return this.store;

        // Language and vocabulary at the document root seed every
        // descendant's context; the walk refreshes them per element.
        const start = {
            subject: null,
            prefixes: Object.assign({}, INITIAL_PREFIXES),
            language: attr(root, 'lang') ??
                root.getAttribute('xml:lang') ?? null,
            vocab: null
        };

        this.walk(root, start);

        return this.store;
    }
}

/**
 * Extract the RDFa statements from a document or subtree.
 *
 * @param {Document|Element} root - Where to read from.
 * @param {object} [options] - Extraction options.
 * @param {string} [options.base] - An explicit base URI.
 * @param {object} [options.store] - A store to add into.
 * @returns {object} The rdflib store holding the extracted statements.
 */
export const extract = function (root, options) {
    return new Extractor(root, options).run();
};

