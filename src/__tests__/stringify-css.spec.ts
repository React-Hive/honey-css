import type { HoneyCssAstStylesheetNode } from '../types';
import { stringifyCss } from '../stringify-css';
import { parseCss } from '../parse-css';

describe('[stringifyCss]: stringify AST back into CSS', () => {
  it('should return empty string for empty stylesheet', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [],
    };

    expect(stringifyCss(ast)).toBe('');
  });

  it('should stringify a single declaration', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'declaration',
          prop: 'color',
          value: 'red',
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('color:red;');
  });

  it('should stringify multiple top-level nodes in order', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'declaration',
          prop: 'color',
          value: 'red',
        },
        {
          type: 'rule',
          selector: '.btn',
          body: [
            {
              type: 'declaration',
              prop: 'padding',
              value: '8px',
            },
          ],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('color:red;.btn{padding:8px;}');
  });

  it('should ignore unknown node types safely', () => {
    const ast = {
      type: 'stylesheet',
      body: [
        {
          type: 'weirdNode',
        },
      ],
    } as unknown as HoneyCssAstStylesheetNode;

    expect(stringifyCss(ast)).toBe('');
  });

  it('should stringify a simple rule', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'rule',
          selector: '.btn',
          body: [
            {
              type: 'declaration',
              prop: 'padding',
              value: '12px',
            },
          ],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('.btn{padding:12px;}');
  });

  it('should stringify multiple declarations inside a rule', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'rule',
          selector: '.box',
          body: [
            {
              type: 'declaration',
              prop: 'width',
              value: '100%',
            },
            {
              type: 'declaration',
              prop: 'height',
              value: '50px',
            },
          ],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('.box{width:100%;height:50px;}');
  });

  it('should stringify nested rules', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'rule',
          selector: '.parent',
          body: [
            {
              type: 'rule',
              selector: '.child',
              body: [
                {
                  type: 'declaration',
                  prop: 'opacity',
                  value: '0.5',
                },
              ],
            },
          ],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('.parent{.child{opacity:0.5;}}');
  });

  it('should stringify block at-rule without params', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'atRule',
          name: 'supports',
          body: [
            {
              type: 'declaration',
              prop: 'display',
              value: 'block',
            },
          ],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('@supports{display:block;}');
  });

  it('should stringify block at-rule with params', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'atRule',
          name: 'media',
          params: '(max-width:768px)',
          body: [
            {
              type: 'rule',
              selector: '.btn',
              body: [
                {
                  type: 'declaration',
                  prop: 'font-size',
                  value: '14px',
                },
              ],
            },
          ],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('@media (max-width:768px){.btn{font-size:14px;}}');
  });

  it('should stringify nested at-rules', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'atRule',
          name: 'media',
          params: '(max-width:768px)',
          body: [
            {
              type: 'atRule',
              name: 'supports',
              params: '(display:grid)',
              body: [
                {
                  type: 'declaration',
                  prop: 'gap',
                  value: '12px',
                },
              ],
            },
          ],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('@media (max-width:768px){@supports (display:grid){gap:12px;}}');
  });

  it('should stringify directive at-rule with params', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'atRule',
          name: 'charset',
          params: '"UTF-8"',
          body: null,
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('@charset "UTF-8";');
  });

  it('should stringify directive at-rule without params', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'atRule',
          name: 'custom',
          body: null,
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('@custom;');
  });

  it('should stringify @import correctly', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'atRule',
          name: 'import',
          params: 'url("file.css")',
          body: null,
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('@import url("file.css");');
  });

  it('should remove empty declaration', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'declaration',
          prop: 'color',
          value: '   ',
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('');
  });

  it('should remove rule with empty body', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'rule',
          selector: '.empty',
          body: [],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('');
  });

  it('should remove block at-rule with empty body', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'atRule',
          name: 'media',
          params: '(min-width: 100px)',
          body: [],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('');
  });

  it('should remove nested empty rules recursively', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'rule',
          selector: '.parent',
          body: [
            {
              type: 'rule',
              selector: '.child',
              body: [],
            },
          ],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('');
  });

  it('should keep valid nodes while removing empty ones', () => {
    const ast: HoneyCssAstStylesheetNode = {
      type: 'stylesheet',
      body: [
        {
          type: 'rule',
          selector: '.empty',
          body: [],
        },
        {
          type: 'rule',
          selector: '.valid',
          body: [
            {
              type: 'declaration',
              prop: 'margin',
              value: '0',
            },
          ],
        },
      ],
    };

    expect(stringifyCss(ast)).toBe('.valid{margin:0;}');
  });
});

describe('[stringifyCss]: round-trip hand-written CSS through parseCss', () => {
  const roundTrip = (css: string): string => stringifyCss(parseCss(css));

  it('should keep the whitespace between the parts of an at-rule prelude', () => {
    expect(roundTrip('@media (min-width: 400px) and (max-width: 800px) { color: red; }')).toBe(
      '@media (min-width: 400px) and (max-width: 800px){color:red;}',
    );

    expect(roundTrip('@media screen and (min-width: 600px) { color: red; }')).toBe(
      '@media screen and (min-width: 600px){color:red;}',
    );

    expect(roundTrip('@media (min-width: 400px) or (orientation: landscape) { color: red; }')).toBe(
      '@media (min-width: 400px) or (orientation: landscape){color:red;}',
    );

    expect(roundTrip('@media not (min-width: 400px) { color: red; }')).toBe(
      '@media not (min-width: 400px){color:red;}',
    );

    expect(roundTrip('@supports (display: grid) and (gap: 1px) { color: red; }')).toBe(
      '@supports (display: grid) and (gap: 1px){color:red;}',
    );

    expect(roundTrip('@container (min-width: 400px) and (max-width: 800px) { color: red; }')).toBe(
      '@container (min-width: 400px) and (max-width: 800px){color:red;}',
    );

    expect(roundTrip('@scope (.card) to (.title) { color: red; }')).toBe(
      '@scope (.card) to (.title){color:red;}',
    );
  });

  it('should not insert whitespace the source did not have', () => {
    expect(roundTrip('color: var(--c);')).toBe('color:var(--c);');
    expect(roundTrip('width: calc(100% - 1px);')).toBe('width:calc(100% - 1px);');
    expect(roundTrip('.a:hover { color: red; }')).toBe('.a:hover{color:red;}');
    expect(roundTrip(':is(.a).b { color: red; }')).toBe(':is(.a).b{color:red;}');
  });

  it('should keep the whitespace between the parts of a declaration value', () => {
    expect(roundTrip('transform: translate(1px, 2px) rotate(3deg);')).toBe(
      'transform:translate(1px, 2px) rotate(3deg);',
    );

    expect(roundTrip('background: url(a.png) no-repeat;')).toBe('background:url(a.png) no-repeat;');

    expect(roundTrip('grid-template-columns: repeat(2, 1fr) 10px;')).toBe(
      'grid-template-columns:repeat(2, 1fr) 10px;',
    );
  });

  it('should keep the descendant combinator in a selector', () => {
    expect(roundTrip(':is(.a) .b { color: red; }')).toBe(':is(.a) .b{color:red;}');
    expect(roundTrip('.a :hover { color: red; }')).toBe('.a :hover{color:red;}');
  });

  it('should keep a custom property with an empty value', () => {
    expect(roundTrip(':root { --empty: ; }')).toBe(':root{--empty:;}');
  });

  it('should still drop a regular property with an empty value', () => {
    expect(roundTrip('.a { color: ; padding: 0; }')).toBe('.a{padding:0;}');
  });

  it('should keep the quote style of strings', () => {
    expect(roundTrip(`.a::after { content: 'say "hi"'; }`)).toBe(`.a::after{content:'say "hi"';}`);
  });

  it('should keep the colons of an at-rule prelude and a declaration value', () => {
    expect(roundTrip('@page :first { margin: 1in; }')).toBe('@page :first{margin:1in;}');
    expect(roundTrip(':root { --x: a:b; }')).toBe(':root{--x:a:b;}');
  });
});
