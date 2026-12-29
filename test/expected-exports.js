/*
 * The expected public export key list, sorted. This is the single
 * source of truth for both layers' export-set assertions: the node
 * unit test imports it directly, and the browser smoke test imports
 * it over the served HTTP root, so the node and browser assertions
 * cannot drift apart.
 */

export const EXPECTED_EXPORTS = [
    'Extractor',
    'INITIAL_PREFIXES',
    'InvalidRootError',
    'RDfaElement',
    'UnresolvedTermError',
    'assertionAttribute',
    'baseOf',
    'collectPrefixes',
    'deriveDateTimeType',
    'extract',
    'hasProperty',
    'isRoot',
    'materialiseList',
    'subjectOf'
];

export default EXPECTED_EXPORTS;
