/*
 * js-rdfa-utils — RDFa extraction and custom-element support.
 *
 * Two things live here and nothing else: a static extraction routine
 * that reads an RDF graph out of whatever DOM subtree it is pointed
 * at, and a custom-element base class that gives downstream elements
 * their RDFa context without knowing where a graph comes from.
 */

export { extract, Extractor, INITIAL_PREFIXES, isRoot, baseOf,
    deriveDateTimeType, materialiseList } from './walker.js';

export { subjectOf, assertionAttribute, hasProperty, collectPrefixes }
    from './subject.js';

export { RDfaElement } from './element.js';

export { InvalidRootError, UnresolvedTermError } from './errors.js';
