import type { HoneyCssAstNode, HoneyCssAstRuleNode, HoneyCssAstStylesheetNode } from './types';
import { resolveCssSelector } from './resolve-css-selector';

/**
 * Options for {@link flattenCssRules}.
 */
export interface HoneyCssFlattenOptions {
  /**
   * Selector that the root of the stylesheet is nested in.
   *
   * CSS-in-JS input is usually the *body* of a rule whose selector the engine generates:
   *
   * ```scss
   * color: red;
   *
   * &:hover {
   *   color: blue;
   * }
   * ```
   *
   * With `scope: '.c1'`, root-level declarations are wrapped in `.c1`, root-level rules are
   * resolved against it (`&:hover` → `.c1:hover`, `.icon` → `.c1 .icon`), and declarations
   * directly inside a root selector-context at-rule land in `.c1` too.
   *
   * Without a scope there is no selector to attach declarations to, so declarations at the
   * root - and directly inside a root selector-context at-rule - are dropped, and root rules
   * keep their selectors as written.
   */
  scope?: string;
}

/**
 * At-rules whose body lives in the selector scope of the rule they are nested in.
 *
 * Flattening hoists these out of the rule and moves the rule's selector inside them:
 * `.a { @media (x) { color: red } }` → `@media (x) { .a { color: red } }`.
 *
 * Anything else - notably `@keyframes`, whose percentage "selectors" would be corrupted by
 * selector resolution, and `@font-face` - is passed through untouched. Names are matched
 * case-insensitively, as CSS at-rule names are.
 */
const SELECTOR_CONTEXT_AT_RULES: ReadonlySet<string> = new Set([
  'media',
  'supports',
  'container',
  'layer',
  'starting-style',
]);

/**
 * Flattens a rule, resolving its selector against the parent selector (if any).
 */
const flattenRule = (node: HoneyCssAstRuleNode, parentSelector?: string): HoneyCssAstNode[] => {
  const fullSelector = parentSelector
    ? resolveCssSelector(node.selector, parentSelector)
    : node.selector;

  return flattenNodes(node.body, fullSelector);
};

/**
 * Flattens a list of sibling nodes nested in `parentSelector`.
 *
 * Consecutive declarations are buffered and emitted as one rule for the parent selector,
 * flushed whenever a non-declaration node interrupts them, which keeps source order intact.
 */
const flattenNodes = (nodes: HoneyCssAstNode[], parentSelector?: string): HoneyCssAstNode[] => {
  const result: HoneyCssAstNode[] = [];

  const declarationBuffer: HoneyCssAstNode[] = [];

  const flushDeclarations = () => {
    if (declarationBuffer.length === 0) {
      return;
    }

    // No selector to attach these declarations to: drop them
    if (parentSelector) {
      result.push({
        type: 'rule',
        selector: parentSelector,
        // Clone buffered declarations because the buffer is reused after flushing
        body: declarationBuffer.slice(),
      });
    }

    declarationBuffer.length = 0;
  };

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];

    if (node.type === 'declaration') {
      declarationBuffer.push(node);
      continue;
    }

    if (node.type === 'rule') {
      flushDeclarations();

      result.push(...flattenRule(node, parentSelector));
      continue;
    }

    if (node.type === 'atRule') {
      flushDeclarations();

      if (!SELECTOR_CONTEXT_AT_RULES.has(node.name.toLowerCase())) {
        result.push(node);
        continue;
      }

      result.push({
        ...node,
        body:
          node.body && node.body.length > 0 ? flattenNodes(node.body, parentSelector) : node.body,
      });

      continue;
    }

    flushDeclarations();

    result.push(node);
  }

  flushDeclarations();

  return result;
};

/**
 * Transforms a nested Honey CSS AST into a flat one, where every rule carries a fully
 * resolved selector and holds only declarations.
 *
 * Nested selectors are resolved with {@link resolveCssSelector}: `&` is replaced by the parent
 * selector, anything else becomes a descendant of it, and comma-separated lists expand into
 * every combination.
 *
 * ```scss
 * .btn {
 *   color: red;
 *
 *   &:hover {
 *     color: blue;
 *   }
 *
 *   @media (max-width: 600px) {
 *     display: none;
 *   }
 * }
 * ```
 *
 * → `.btn{color:red;}.btn:hover{color:blue;}@media (max-width: 600px){.btn{display:none;}}`
 * once stringified with {@link stringifyCss}.
 *
 * Behavior:
 *
 * - Preserves source order: declarations are grouped into one rule per uninterrupted run, so
 *   `color`, a nested rule, then `background` yields `.p{color}`, `.p .c{…}`, `.p{background}`.
 * - Hoists selector-context at-rules (`@media`, `@supports`, `@container`, `@layer`,
 *   `@starting-style`) out of the rule and moves the rule's selector inside them.
 * - Passes every other at-rule (`@keyframes`, `@font-face`, directives) through untouched.
 * - Drops rules whose body flattens to nothing.
 * - Drops declarations that have no selector to belong to - unless
 *   {@link HoneyCssFlattenOptions.scope} supplies one for the root.
 *
 * The input AST is not mutated.
 *
 * @param ast - Stylesheet AST, typically from {@link parseCss}.
 * @param options - See {@link HoneyCssFlattenOptions}.
 *
 * @returns A new stylesheet AST without nested rules.
 */
export const flattenCssRules = (
  ast: HoneyCssAstStylesheetNode,
  { scope }: HoneyCssFlattenOptions = {},
): HoneyCssAstStylesheetNode => ({
  ...ast,
  body: flattenNodes(ast.body, scope?.trim() || undefined),
});
