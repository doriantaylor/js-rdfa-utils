/*
 * Error types for rdfa-utils.
 *
 * House style: fail loudly and early, with a distinct class per
 * failure mode rather than a bare `Error` or a string throw. Both are
 * exported so a caller can tell "you pointed me at the wrong thing"
 * from "the markup could not be resolved".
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
 * Thrown when markup could not be resolved to an absolute URI.
 *
 * Silence is the wrong answer here: a dropped triple looks like an
 * absent assertion, so a typo in a prefix or a stray fragment goes
 * unnoticed until the data is missing downstream.
 */
export class UnresolvedTermError extends TypeError {
    /**
     * @param {string} value - The term as written.
     * @param {string} kind - What role the term plays, for the message.
     */
    constructor (value, kind) {
        super(
            'Unable to resolve ' + kind + ' "' + value + '" to an ' +
            'absolute URI; declare the prefix or use an absolute URI'
        );

        this.name = 'UnresolvedTermError';
        this.value = value;
        this.kind = kind;
    }
}
