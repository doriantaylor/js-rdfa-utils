/*
 * Lint configuration. The rule set is deliberately narrow: adopting a
 * full recommended preset would fail on unrelated code and is a
 * separate policy decision. `no-var` is an AST rule and cannot see a
 * `var` inside a comment, so the grep check recorded in the house
 * style remains the stricter half of the invariant.
 *
 * `test/` is covered too, so a `var` cannot reappear in the tests.
 */
export default [
    {
        files: ['src/**/*.js', 'test/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module'
        },
        rules: {
            'no-var': 'error',
            'no-unused-vars': 'warn'
        }
    }
];
