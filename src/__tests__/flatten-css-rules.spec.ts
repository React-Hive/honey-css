import type {
  HoneyCssAstAtRuleNode,
  HoneyCssAstDeclarationNode,
  HoneyCssAstNode,
  HoneyCssAstRuleNode,
  HoneyCssAstStylesheetNode,
} from '../types';
import { flattenCssRules } from '../flatten-css-rules';

const decl = (prop: string, value: string): HoneyCssAstDeclarationNode => ({
  type: 'declaration',
  prop,
  value,
});

const rule = (selector: string, body: HoneyCssAstNode[]): HoneyCssAstRuleNode => ({
  type: 'rule',
  selector,
  body,
});

const at = (
  name: string,
  params: string | undefined,
  body: HoneyCssAstNode[] | null,
): HoneyCssAstAtRuleNode => ({
  type: 'atRule',
  name,
  params,
  body,
});

const sheet = (body: HoneyCssAstNode[]): HoneyCssAstStylesheetNode => ({
  type: 'stylesheet',
  body,
});

describe('[flattenCssRules]: flatten nested selectors and preserve at-rules', () => {
  it('should flatten descendant nesting', () => {
    const input = sheet([rule('.parent', [rule('.child', [decl('color', 'red')])])]);

    const expected = sheet([rule('.parent .child', [decl('color', 'red')])]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should resolve "&" selectors', () => {
    const input = sheet([rule('.btn', [rule('&:hover', [decl('opacity', '0.5')])])]);

    const expected = sheet([rule('.btn:hover', [decl('opacity', '0.5')])]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should preserve parent declarations', () => {
    const input = sheet([
      rule('.parent', [decl('color', 'red'), rule('.child', [decl('padding', '8px')])]),
    ]);

    const expected = sheet([
      rule('.parent', [decl('color', 'red')]),
      rule('.parent .child', [decl('padding', '8px')]),
    ]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should preserve declaration order around nested rules', () => {
    const input = sheet([
      rule('.parent', [
        decl('color', 'red'),
        rule('.child', [decl('padding', '8px')]),
        decl('background', 'blue'),
      ]),
    ]);

    const expected = sheet([
      rule('.parent', [decl('color', 'red')]),
      rule('.parent .child', [decl('padding', '8px')]),
      rule('.parent', [decl('background', 'blue')]),
    ]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should flatten deep selector chains', () => {
    const input = sheet([rule('.a', [rule('.b', [rule('.c', [decl('color', 'blue')])])])]);

    const expected = sheet([rule('.a .b .c', [decl('color', 'blue')])]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should flatten selector-context at-rules', () => {
    const input = sheet([
      rule('.btn', [at('media', '(max-width: 600px)', [decl('display', 'none')])]),
    ]);

    const expected = sheet([
      at('media', '(max-width: 600px)', [rule('.btn', [decl('display', 'none')])]),
    ]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should resolve nested "&" selectors inside selector-context at-rules', () => {
    const input = sheet([
      rule('.btn', [
        at('media', '(max-width: 600px)', [rule('&:hover', [decl('opacity', '0.5')])]),
      ]),
    ]);

    const expected = sheet([
      at('media', '(max-width: 600px)', [rule('.btn:hover', [decl('opacity', '0.5')])]),
    ]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should preserve declarations and nested rules inside selector-context at-rules', () => {
    const input = sheet([
      rule('.btn', [
        at('media', '(max-width: 600px)', [
          decl('display', 'none'),
          rule('&:hover', [decl('opacity', '0.5')]),
        ]),
      ]),
    ]);

    const expected = sheet([
      at('media', '(max-width: 600px)', [
        rule('.btn', [decl('display', 'none')]),
        rule('.btn:hover', [decl('opacity', '0.5')]),
      ]),
    ]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should support nested selector-context at-rules', () => {
    const input = sheet([
      rule('.box', [
        at('media', '(max-width: 600px)', [
          at('supports', '(display: grid)', [decl('display', 'grid')]),
        ]),
      ]),
    ]);

    const expected = sheet([
      at('media', '(max-width: 600px)', [
        at('supports', '(display: grid)', [rule('.box', [decl('display', 'grid')])]),
      ]),
    ]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should preserve empty selector-context at-rules', () => {
    const input = sheet([rule('.btn', [at('media', '(max-width: 600px)', [])])]);

    const expected = sheet([at('media', '(max-width: 600px)', [])]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should preserve non-selector at-rules (font-face)', () => {
    const input = sheet([
      rule('.wrapper', [at('font-face', undefined, [decl('font-family', 'Test')])]),
    ]);

    const expected = sheet([at('font-face', undefined, [decl('font-family', 'Test')])]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should preserve directive at-rules (body: null)', () => {
    const input = sheet([at('import', 'url("file.css")', null)]);

    expect(flattenCssRules(input)).toStrictEqual(input);
  });

  it('should remove top-level declarations', () => {
    const input = sheet([decl('color', 'red')]);

    const expected = sheet([]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should remove empty rules', () => {
    const input = sheet([rule('.empty', [])]);

    const expected = sheet([]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should flatten "@starting-style" as a selector-context at-rule', () => {
    const input = sheet([
      rule('.a', [decl('opacity', '1'), at('starting-style', undefined, [decl('opacity', '0')])]),
    ]);

    const expected = sheet([
      rule('.a', [decl('opacity', '1')]),
      at('starting-style', undefined, [rule('.a', [decl('opacity', '0')])]),
    ]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should match selector-context at-rule names case-insensitively', () => {
    const input = sheet([rule('.a', [at('MEDIA', '(x)', [decl('color', 'red')])])]);

    const expected = sheet([at('MEDIA', '(x)', [rule('.a', [decl('color', 'red')])])]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should not treat inherited object keys as selector-context at-rules', () => {
    const input = sheet([rule('.a', [at('constructor', undefined, [decl('color', 'red')])])]);

    const expected = sheet([at('constructor', undefined, [decl('color', 'red')])]);

    expect(flattenCssRules(input)).toStrictEqual(expected);
  });

  it('should wrap root declarations in the scope selector', () => {
    const input = sheet([
      decl('color', 'red'),
      rule('&:hover', [decl('color', 'blue')]),
      rule('.icon', [decl('opacity', '0.5')]),
      decl('padding', '8px'),
    ]);

    const expected = sheet([
      rule('.c1', [decl('color', 'red')]),
      rule('.c1:hover', [decl('color', 'blue')]),
      rule('.c1 .icon', [decl('opacity', '0.5')]),
      rule('.c1', [decl('padding', '8px')]),
    ]);

    expect(flattenCssRules(input, { scope: '.c1' })).toStrictEqual(expected);
  });

  it('should wrap declarations of a root selector-context at-rule in the scope selector', () => {
    const input = sheet([at('media', '(x)', [decl('color', 'red')])]);

    const expected = sheet([at('media', '(x)', [rule('.c1', [decl('color', 'red')])])]);

    expect(flattenCssRules(input, { scope: '.c1' })).toStrictEqual(expected);
  });

  it('should ignore a blank scope', () => {
    const input = sheet([decl('color', 'red'), rule('.a', [decl('color', 'blue')])]);

    const expected = sheet([rule('.a', [decl('color', 'blue')])]);

    expect(flattenCssRules(input, { scope: '  ' })).toStrictEqual(expected);
  });

  it('should not mutate the input AST', () => {
    const input = sheet([
      rule('.a', [decl('color', 'red'), rule('&:hover', [decl('color', 'blue')])]),
    ]);
    const snapshot = JSON.parse(JSON.stringify(input));

    flattenCssRules(input, { scope: '.c1' });

    expect(input).toStrictEqual(snapshot);
  });
});
