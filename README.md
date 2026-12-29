# RDFa Utilities

An ES module for working with RDFa in live documents: extracting an RDF
graph from whatever DOM subtree you point it at, and giving custom
elements their RDFa context without making them care where the graph
came from.

This is the thin substrate package. It knows about RDFa and nothing
else — no forms, no field expansion, no graph acquisition. Those live
downstream, in [`js-enhanced-forms`](https://github.com/doriantaylor/js-enhanced-forms).

## Extraction

```js
import { extract } from '@methodandstructure/rdfa-utils';

const store = extract(document);        // the whole document
const sub = extract(someElement);       // just that subtree
const based = extract(document, { base: 'https://example.com/page' });
```

`extract()` returns an [rdflib](https://linkeddata.github.io/rdflib.js/doc/)
`Store`: `match`, `add`, `holdsStatement`, `remove`, and `statements`
are all available on it. That matters downstream, because
[RDF-KV](https://github.com/doriantaylor/js-rdf-kv)'s `Delta.apply()`
requires exactly that store contract.

Given markup like:

```html
<div about="#dwell-time">
  <span property="#sbbn-lo" datatype="xsd:integer">10</span>
</div>
```

extraction yields `<page#dwell-time> <page#sbbn-lo> "10"^^xsd:integer`.

## Why there is a hand-rolled walker

rdflib ships an RDFa processor, and it is the only maintained
DOM-native RDFa parser in JavaScript, so this package depends on it.
But its tree walk resolves predicates with `parseTermOrCURIEOrAbsURI`,
which demands an absolute IRI. A fragment predicate — `property="#term"`,
the shape the enhanced-forms README makes the contract — matches
nothing, and the walker silently drops the triple.

So `extract()` walks the subtree itself and reuses the parts of the
processor that do work: prefix-map parsing and CURIE/term resolution.
Two deliberate consequences, both documented in the source:

- **Fragment predicates resolve against the document base** rather
  than being discarded. Strict RDFa 1.1 would drop them.
- **The RDFa 1.1 initial context is restored.** rdflib's processor
  starts with an empty prefix map despite a comment claiming
  otherwise, so `datatype="xsd:integer"` would not resolve without an
  explicit `prefix=` declaration. The common prefixes (`xsd`, `rdf`,
  `rdfs`, `owl`, `xhv`, `xml`, `skos`) work out of the box;
  authors override any of them.

Extraction is otherwise conservative: `about`, `property`, `rel`,
`rev`, `typeof`, `datatype`, `content`, `resource`, `href`, `src`,
`datetime`, `vocab`, `prefix`, `xmlns:`, `lang`, and `inlist` are
read, with the literal-value precedence RDFa specifies (`content=`,
then `datetime=`, then text — and for form controls, their `value=`).

### `inlist=` and ordered collections

An element carrying `inlist=` contributes its object to a list rather
than asserting it, and the list is written out as an
`rdf:first`/`rdf:rest` chain when its subject's scope ends:

```html
<div about="#recipe">
  <span rel="ex:step" resource="#chop" inlist=""></span>
  <span rel="ex:step" resource="#fry" inlist=""></span>
</div>
```

yields `<page#recipe> <ex:step> _:l1`, `_:l1 rdf:first <page#chop>`,
`_:l1 rdf:rest _:l2`, `_:l2 rdf:first <page#fry>`, `_:l2 rdf:rest
rdf:nil`. Members are in document order.

A list belongs to the subject its members belong to, so the accumulator
is shared by every descendant contributing to that subject and replaced
when the subject changes. Two things change it, and both are the
subject chaining RDFa describes: a `rel=` with a resource object passes
that object to its children, and a `typeof=` with no URI of its own
types a fresh blank node. So

```html
<div about="#recipe" rel="ex:step" resource="#s1" inlist="">
  <span rel="ex:part" resource="#p1" inlist=""></span>
</div>
```

puts `#s1` in `#recipe`'s list and `#p1` in `#s1`'s, not both in
`#recipe`'s.

`property=` members may be literals or resources — `resource=` and
`href=` both name a resource object. `rel=` members must be resources.
`materialiseList()` is exported for callers that need the same chain
shape from members they assembled themselves.

Not implemented, and deliberately out of scope for this milestone:
`rel=`/`rev=` without an object (the incomplete-triple chaining RDFa
uses to complete lists, in which a child element supplies the member),
and `@vocab`-scoped term lookup. `inlist=` on such an element
contributes nothing at all, rather than contributing something wrong.
The walker reads the subset the author's markup uses, not all of RDFa
1.1; see `TODO.org` for the escape hatch if full conformance is ever
needed.

## Custom elements

`RDfaElement` is the base class downstream packages subclass. It is
deliberately thin, and one thing it does *not* do is acquire a graph:

```js
import { RDfaElement } from '@methodandstructure/rdfa-utils';

class MyElement extends RDfaElement {
    // Where the graph comes from is the subclass's business.
    get graph () {
        return this.closest('form')?.graph ?? null;
    }

    setup () {
        super.setup();          // throws when there is no graph
        // …do work that needs this.graph…
    }
}

customElements.define('ml-thing', MyElement);
```

The contract:

- `graph` is a subclass-overridable seam returning `null` by default.
  This package has no acquisition mechanism.
- `connectedCallback()` does what it can and stands by. It never
  schedules `setup()`.
- `setup()` is called by an external driver — downstream,
  `attach(form, graph)` — and throws when no graph is available.
  It is idempotent.
- `subject` resolves the element's own subject URI from its RDFa
  context, lazily.

## Supporting helpers

- `subjectOf(element)` — the subject an element's assertions belong
  to, walking up to the nearest `about=`/`typeof=`/`resource=`/
  `href=`/`src=`/`id=`. An `id=` is read as a fragment of the
  document URI.
- `assertionAttribute(element)`, `hasProperty(element)` — what
  predicate the element asserts.
- `INITIAL_PREFIXES`, `deriveDateTimeType`, `baseOf`, `isRoot` — the
  pieces the walker is built from, exported because downstream code
  needs the same answers.

## Tests

```sh
pnpm check      # lint, build, playwright, node:test
```

Unit tests cover the pure helpers and the export surface; Playwright
suite runs against the built `dist/` bundle in headless Chromium, so
what is tested is what ships.
