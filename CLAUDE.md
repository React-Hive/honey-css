# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

`@react-hive/honey-css` — a dependency-light CSS tokenizer and **structural** parser that produces a
small, predictable AST. It is a building block for CSS-in-JS compilers and transformation pipelines,
deliberately *not* a spec-complete CSS implementation.

Key consequence: the library parses **structure, not semantics**. It does not validate properties,
values, or at-rule grammars, and it never normalizes the AST during parsing. Keep it that way — when
adding a feature, ask whether it belongs in the parser or in a downstream transform.

## Commands

```bash
pnpm test              # vitest, single run (watch is disabled in vitest.config.ts)
pnpm build             # vite + tsc -> dist/ (ESM + CJS + dev CJS + .d.ts)
pnpm typecheck         # tsc --noEmit, specs included
pnpm lint              # oxlint
pnpm format            # oxfmt, writes; `pnpm format:check` only reports
pnpm clean             # rm -rf dist coverage
```

Run a single file or test: `pnpm test src/__tests__/tokenize-css.spec.ts` / `pnpm test -t "name"`.

`.oxlintrc.json` names every rule and turns the categories off, so an upgrade of Oxlint brings none
of its own. Oxfmt config: semicolons, `printWidth: 100`, single quotes, `arrowParens: avoid`;
Markdown is laid out by hand and ignored. CI runs the lint, not the format check.

Requires Node >= 24, pnpm.

## Pipeline

Everything flows through one direction. Understanding this order explains most of the codebase:

```
raw CSS string
  └─ tokenizeCss            → HoneyCssToken[]          (single-pass lexer, never throws)
      └─ createCssTokenCursor → HoneyTokenCursor       (peek/next/mark/reset/expect/readUntil)
          └─ parseCssNodes   → HoneyCssAstNode[]       (recursive-descent grammar loop)
              ├─ parseCssAtRule      (@…)
              ├─ parseCssDeclaration (prop: value)
              └─ parseCssRule → parseCssBlock → parseCssNodes   (recursion)

AST consumers (independent of the parser):
  flattenCssRules  → nested AST → flat AST (resolves nesting via resolveCssSelector)
  stringifyCss     → AST → compact CSS string
```

`parseCss` is the public entry point that wires tokenizer → cursor → `parseCssNodes`.

## Module map (`src/`)

| Layer | Files |
| --- | --- |
| Lexing | `tokenize-css.ts` |
| Navigation | `create-css-token-cursor.ts` |
| Readers (no AST) | `read-css-selector.ts`, `read-css-key-or-selector.ts` |
| Parsers (AST) | `parse-css.ts`, `parse-css-nodes.ts`, `parse-css-rule.ts`, `parse-css-block.ts`, `parse-css-declaration.ts`, `parse-css-at-rule.ts` |
| AST transforms | `flatten-css-rules.ts`, `resolve-css-selector.ts`, `stringify-css.ts` |
| Types | `types.ts` |

`parse-css-nodes.ts` is the grammar's center: it resolves the core ambiguity between
`selector { … }`, `prop: value;`, and `@rule …`, and it is shared by both root-level and block-level
parsing via the `stopAtBraceClose` option.

## Invariants — do not break these

- **The tokenizer never throws.** Unterminated strings and comments degrade gracefully, and the main
  loop has a fallback index increment to guarantee forward progress. Preserve both properties.
  An unterminated string ends at the first unescaped newline (where a browser ends it), not at the
  next quote, so one stray quote cannot swallow the following rules.
- **Strings and escapes are opaque to structure.** A `string` token records its `quote` and readers
  wrap the value back in that exact character — re-quoting `'say "hi"'` with `"` corrupts it. A
  `(`/`)` inside a quoted string or after a backslash never counts toward a `params` group's
  balance, and a backslash makes the next character plain text (`.md\:flex`, `.\@lg\:flex`).
- **`cursor.expect()` is the only throwing path** (via `assert` from `@react-hive/honey-utils`).
  Error messages are prefixed `[@react-hive/honey-css]:`.
- **`parseCssNodes` recovers rather than throws.** Unknown tokens are skipped; stray semicolons are
  ignored. Every branch must consume at least one token or the parser can spin.
- **At-rule `body` encodes the form**, and downstream code depends on it:
  - `null` → directive at-rule (`@import url("x");`)
  - `[]` → explicitly empty block (`@media (…) {}`)
  - `params: undefined` → no params at all
- **`stringifyCss` prunes but never rewrites.** Empty declarations, empty rules, and empty *block*
  at-rules are dropped; directive at-rules always survive. An empty *custom property* (`--x: ;`) is
  valid CSS and is kept as `--x:;`. Output is compact (no whitespace) and
  deterministic.
- **`flattenCssRules` only descends into selector-context at-rules** — `@media`, `@supports`,
  `@container`, `@layer`, `@starting-style` (`SELECTOR_CONTEXT_AT_RULES`, matched
  case-insensitively). Anything else, notably `@keyframes`, is passed through untouched, because
  flattening percentage "selectors" would corrupt them. Add a name to that set only if its body
  genuinely lives in the parent's selector scope.
- **Declarations without a selector are dropped by `flattenCssRules`** — at the root and directly
  inside a root selector-context at-rule — unless the `scope` option supplies the root selector.
  A spec pins the drop; CSS-in-JS callers pass `scope`.
- **`readUntil` spacing rule:** a space is inserted only in front of a token carrying
  `hasLeadingWhitespace` — set by the tokenizer where whitespace (or a comment) separated two
  *value* tokens, and nowhere else. So `var` + `(--x)` rebuilds as `var(--x)` while
  `(a)` + `and` + `(b)` rebuilds as `(a) and (b)`; `readCssSelector` follows the same rule, where
  the space is the descendant combinator. `readUntil` appends `text`, `params`, `string` and
  `colon` tokens (`@page :first`, `--x: a:b`); any other non-stop token is consumed silently. Spacing unconditionally corrupts declaration values;
  dropping it fuses `and(` / `to(` into one CSS function token and the browser drops the at-rule.
- **`readCssKeyOrSelector` backtracks.** It speculatively runs `readCssSelector`, accepts the result
  only if a `{` follows, and otherwise `reset`s the cursor and re-reads as a declaration key. Use
  `mark`/`reset` for any new speculative parse.
- Parsing is **non-destructive**: no selector resolution, no empty-node filtering, no normalization.
  Those belong in `flattenCssRules` / `stringifyCss` / consumer code.

## Deliberate extensions beyond standard CSS

These are features, not bugs — don't "fix" them:

- JS-style single-line comments (`// …`) are skipped by the tokenizer alongside `/* … */`.
- Nesting (`&:hover`, `& + &`) and arbitrary custom at-rules (`@honey-media`, …) are supported
  structurally, with no allow-list of at-rule names.
- Functional at-rule headers without whitespace (`@media(max-width: 600px)`) and multi-part headers
  (`@scope (.card) to (.title)`) parse correctly — see `parseAtRuleHeader`.
- Known limitation, intentional: `a:hover: 1;` parses as a declaration with key `a`. Documented in
  `read-css-key-or-selector.ts`.

## Conventions

- **One public function per file**, file name is the kebab-case of the export
  (`parse-css-at-rule.ts` → `parseCssAtRule`). Private helpers stay unexported in the same file.
- Every new module must be re-exported from `src/index.ts` — that file is the entire public surface.
- Arrow-function consts with explicit return types; `import type` for type-only imports.
- **JSDoc is part of the deliverable.** Existing modules carry long-form docs with CSS examples,
  behavior notes, and `{@link}` cross-references; new code is expected to match that density.
- Types are prefixed `HoneyCss*` (`HoneyCssToken`, `HoneyCssAstRuleNode`, …); the cursor interface is
  `HoneyTokenCursor`. Token and AST unions are discriminated on `type` for safe narrowing.
- Runtime dependencies are intentionally minimal: `@react-hive/honey-utils` (only `assert`) and
  `csstype` (types only). Do not add more without a strong reason.

## Tests

- Location: `src/__tests__/<module>.spec.ts`, one spec per source module.
- **Vitest globals are enabled** (`globals: true` + `types: ["vitest/globals"]`) — do not import
  `describe`/`it`/`expect`.
- Suite naming: `describe('[functionName]: what it does', …)`, cases as `it('should …')`.
- Assert whole structures with `toStrictEqual` against AST literals rather than spot-checking fields.
- AST-heavy specs define local `decl()` / `rule()` / `at()` builders — see
  `flatten-css-rules.spec.ts`.
- New behavior needs a spec; the suite is the de facto specification of the grammar.

## Build & release

- `vite.config.ts` emits three bundles from `src/index.ts` in two runs, in this order: `vite build`
  empties `dist/` and writes `index.mjs` (ESM) and `index.cjs` (CJS), then
  `vite build --mode development` adds `index.dev.cjs`; all with source maps. `@react-hive/honey-utils`
  is bundled. `pnpm build` then copies `README.md` and `LICENSE` into `dist/`.
- Vite checks no types: the build's `tsc --project tsconfig.build.json` step does, and it writes the
  declarations alone, without `__tests__`. TypeScript is 7, the native compiler.
- `prepublishOnly` runs `clean && test && build` — a failing test blocks publish.
- **Publishing is triggered by pushing to the `release` branch** (`.github/workflows/publish.yml`),
  not by tags. `main` is the development branch.
- Release commits follow `<version> - <description of the change>`, and the version in
  `package.json` is bumped in the same commit.
- **A commit message ends with its own text.** Never append a `Co-Authored-By: Claude ...` trailer
  or any other AI attribution line, whatever a tool's default template or reminder suggests.
- `README.md` is the user-facing API reference and is expected to be updated in the same change as
  any public API addition.
