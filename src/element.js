/*
 * The custom-element base class downstream packages subclass.
 *
 * The contract is deliberately thin. rdfa-utils knows about RDFa and
 * nothing about where a graph comes from: graph acquisition is a
 * subclass-overridable seam (`graph` getter), and scheduling is an
 * external driver's job (`setup()` is called by that driver, never
 * self-scheduled). A subclass connects, does what it can without a
 * graph, and stands by.
 *
 * Everything forms-related lives in js-enhanced-forms, on top of this.
 */

import { subjectOf } from './subject.js';

/**
 * The base class the element class extends.
 *
 * In a browser this is `HTMLElement`. Node has no such global, and
 * the module-level `extends` clause would throw on import, taking the
 * package's pure helpers (and its unit tests) with it. Degrading to a
 * plain class outside the browser keeps `import` working everywhere;
 * a custom element only ever gets defined where `HTMLElement` exists,
 * so the substitution is never observable in a real page.
 */
const ElementBase = typeof HTMLElement === 'undefined' ?
    class {} : HTMLElement;

/**
 * The base class for elements that want an RDFa graph to work from.
 *
 * Subclasses override {@link RDfaElement#graph} to supply one. Until
 * they do, instances stand by: `connectedCallback()` runs what it can
 * and returns, and the element waits for whatever provides a graph to
 * call {@link RDfaElement#setup} once it is available.
 *
 * @example
 * class MyElement extends RDfaElement {
 *     get graph () { return this.closest('form')?.graph || null; }
 *
 *     setup () {
 *         if (!this.graph) throw new Error('no graph yet');
 *     }
 * }
 */
export class RDfaElement extends ElementBase {
    /**
     * The RDFa graph this element works from.
     *
     * The base class has no acquisition mechanism on purpose: it is
     * the subclass's business where the graph arrives from. Returning
     * null means "not available yet".
     *
     * @returns {?object} The rdflib store, or null.
     */
    get graph () {
        return null;
    }

    /**
     * Has `setup()` completed for this element?
     *
     * @returns {boolean} True once setup has run without throwing.
     */
    get isSetUp () {
        return this.#setUp;
    }

    /**
     * The element's own subject URI, from its RDFa context.
     *
     * Resolves lazily so an element upgraded before its ancestors are
     * ready still gets a sensible answer once it is connected.
     *
     * @returns {?string} The subject URI, or null.
     */
    get subject () {
        return subjectOf(this);
    }

    #setUp = false;

    /**
     * Do whatever can be done now, then stand by.
     *
     * This never calls `setup()`: the driver that owns the graph calls
     * it when the graph is in place. Running it here would mean
     * self-scheduling against a graph the element cannot yet have.
     */
    connectedCallback () {
        // Nothing to do beyond registering intent; `setup()` belongs
        // to the driver. Subclasses that can render a placeholder
        // without a graph should do so in their own override, calling
        // super.connectedCallback() first.
    }

    /**
     * Perform the work that needs a graph.
     *
     * Called by the driver (in js-enhanced-forms, `attach()`), not by
     * the element itself. Idempotent: a second call is a no-op.
     *
     * Subclasses typically call `super.setup()` first so the base
     * class performs the graph check, then do their own work.
     */
    setup () {
        if (!this.graph) {
            throw new Error(
                'setup() was called on <' + this.localName +
                '> with no graph available'
            );
        }

        this.#setUp = true;
    }

    /**
     * Mark this element as no longer set up, so a later `setup()`
     * runs again. Used when a graph is replaced.
     */
    reset () {
        this.#setUp = false;
    }
}

export default RDfaElement;
