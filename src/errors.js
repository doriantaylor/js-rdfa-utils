/*
 * Error types for rdfa-utils.
 *
 * House style: fail loudly and early, with a distinct class per
 * failure mode rather than a bare `Error` or a string throw.
 */

/**
 * Thrown when a function is pointed at something that is not a DOM
 * Document or Element.
 */
export class InvalidRootError extends TypeError {
    /**
     * @param {*} root - The offending value.
     */
    constructor (root) {
        super(
            'Expected a Document or Element to extract from, got ' +
            (root === null ? 'null' : typeof root)
        );

        this.name = 'InvalidRootError';
        this.root = root;
    }
}

/**
 * Thrown when a property-bearing element has no resolvable subject and
 * the caller required one.
 */
export class MissingSubjectError extends Error {
    /**
     * @param {Element} element - The element with no subject.
     */
    constructor (element) {
        super(
            'No RDFa subject could be resolved for <' +
            (element && element.localName) + '>'
        );

        this.name = 'MissingSubjectError';
        this.element = element;
    }
}
