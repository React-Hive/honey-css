import type { HoneyCssStringQuote, HoneyCssToken } from './types';

/**
 * Determines whether a character should terminate a plain text read.
 *
 * These characters represent structural boundaries in CSS:
 * - Blocks: `{` `}`
 * - Declarations: `:` `;`
 * - At-rules: `@`
 * - Params: `(`
 * - Strings: `'` `"`
 *
 * A `/` is not among them: it ends a text read only where it opens a comment, which the
 * tokenizer checks with the character after it (see `isCommentStart` in {@link tokenizeCss}).
 */
const isBoundaryChar = (ch: string): boolean =>
  ch === '{' ||
  ch === '}' ||
  ch === ':' ||
  ch === ';' ||
  ch === '@' ||
  ch === '(' ||
  ch === '"' ||
  ch === "'";

/**
 * Whether a character opens (and closes) a CSS string.
 */
const isQuote = (ch: string | undefined): ch is HoneyCssStringQuote => ch === '"' || ch === "'";

/**
 * Whether a character is a newline, which CSS does not allow unescaped inside a string.
 */
const isNewline = (ch: string | undefined): boolean => ch === '\n' || ch === '\r' || ch === '\f';

/**
 * Tokenizes a CSS-like input string into a sequence of Honey CSS tokens.
 *
 * This function is the first stage of the Honey CSS compilation pipeline.
 * It performs a single-pass lexical scan and produces a flat stream of tokens
 * that can later be consumed by the recursive-descent parser.
 *
 * Unlike a strict CSS tokenizer, this implementation is intentional:
 *
 * - Lightweight (no external dependencies)
 * - Tolerant (fails safely on malformed input)
 * - Extended for CSS-in-JS use cases
 *
 * In addition to standard CSS constructs, it supports:
 *
 * - Custom at-rules (`@honey-media`, `@honey-stack`, etc.)
 * - Nested selectors (`&:hover`, `& > .child`)
 * - CSS variables (`--color: red`)
 * - JavaScript-style single-line comments (`// comment`)
 * - Multiline block comments (`/* comment *\/`)
 * - Nested parentheses groups (`calc(...)`, `var(...)`)
 * - Escaped characters inside strings
 *
 * The tokenizer:
 *
 * - Skips all whitespace, marking the tokens it kept apart (see below)
 * - Skips both block (`/* *\/`) and single-line (`//`) comments
 * - Preserves balanced parentheses as a single `params` token; a parenthesis inside a quoted
 *   string (`url("a(b.png")`, `:not([title=")"])`) does not count toward the balance
 * - Preserves quoted strings as `string` tokens (without quotes), recording which quote
 *   delimited each one
 * - Keeps an escaped character (`\@`, `\:`, `\{`) inside the surrounding text, so escaped
 *   class names such as `.md\:flex` or `.\@lg\:flex` stay one selector fragment
 * - Keeps a `/` that does not open a comment inside the surrounding text
 *   (`1 / span 4`, `16/9`, `12px/1.5`)
 * - Emits structural tokens (`braceOpen`, `braceClose`, `colon`, `semicolon`, `at`)
 * - Emits all other text as trimmed `text` tokens
 *
 * Safety guarantees:
 *
 * - Unterminated comments do not crash tokenization
 * - Unterminated strings do not throw
 * - Infinite loops are prevented by fallback index advancement
 *
 * Whitespace is dropped, but a gap between two value tokens is marked on the token that
 * follows it with `hasLeadingWhitespace`, so readers can tell `@media (a) and (b)` from
 * `@media (a)and(b)` - see {@link HoneyCssToken}.
 *
 * The returned token stream is order-preserving and does not perform
 * semantic validation. Structural correctness is handled by the parser stage.
 *
 * @param input - Raw CSS string to tokenize.
 *
 * @returns Ordered array of {@link HoneyCssToken} objects.
 */
export const tokenizeCss = (input: string): HoneyCssToken[] => {
  const tokens: HoneyCssToken[] = [];

  let index = 0;

  /** Whether whitespace or a comment has been consumed since the last emitted token. */
  let hasPendingWhitespace = false;

  const isEof = (): boolean => index >= input.length;

  /**
   * Returns the current character without consuming it.
   */
  const peek = (): string | undefined => (isEof() ? undefined : input[index]);

  /**
   * Returns the next character without consuming it.
   */
  const peekNext = (): string | undefined =>
    index + 1 >= input.length ? undefined : input[index + 1];

  /**
   * Whether a comment opens at the cursor: `//` or `/*`.
   *
   * A slash on its own is value syntax rather than structure - `grid-column: 1 / span 4`,
   * `aspect-ratio: 16/9`, `font: 12px/1.5 serif` - so a text read stops at a slash only where
   * it starts one of these. Stopping at every slash would leave a lone one for the main loop,
   * which is no comment to skip, and the fallback advance would drop it from the value.
   */
  const isCommentStart = (): boolean =>
    peek() === '/' && (peekNext() === '/' || peekNext() === '*');

  /**
   * Advances the cursor past any whitespace characters, remembering that it did.
   */
  const skipWhitespace = () => {
    while (true) {
      const ch = peek();

      if (!ch || !/\s/.test(ch)) {
        return;
      }

      hasPendingWhitespace = true;
      index++;
    }
  };

  /**
   * Skips single-line comments of the form:
   *
   * ```css
   * // comment text
   * ```
   *
   * The comment is skipped until a newline character (`\n`)
   * or the end of input is reached.
   *
   * @returns `true` if a single-line comment was detected and skipped, otherwise `false`.
   */
  const skipSingleLineComment = (): boolean => {
    if (peek() !== '/' || peekNext() !== '/') {
      return false;
    }

    index += 2; // skip "//"

    while (!isEof()) {
      if (peek() === '\n') {
        index++; // consume newline
        break;
      }

      index++;
    }

    return true;
  };

  /**
   * Skips block comments of the form:
   *
   * ```css
   * /* comment *\/
   * ```
   *
   * If the comment is unterminated, tokenization stops safely.
   *
   * @returns `true` if a comment was skipped.
   */
  const skipMultiLineComment = (): boolean => {
    if (peek() !== '/' || peekNext() !== '*') {
      return false;
    }

    index += 2; // skip "/*"

    while (!isEof()) {
      if (peek() === '*' && peekNext() === '/') {
        index += 2; // skip "*/"

        return true;
      }

      index++;
    }

    return true;
  };

  /**
   * Reads a quoted string token.
   *
   * Supports:
   * - Double quotes: `"text"`
   * - Single quotes: `'text'`
   * - Escaped characters: `"a\\\"b"`
   *
   * An unterminated string ends at the first unescaped newline, which is left unconsumed -
   * the same place a browser ends it. Reading on to the next quote instead would swallow
   * every line up to it, rules included. A backslash-newline pair is a line continuation and
   * stays part of the string.
   *
   * @returns The unwrapped string contents.
   */
  const readString = (): string => {
    const quote = peek();
    if (!quote) {
      return '';
    }

    index++; // skip opening quote
    let result = '';

    while (!isEof()) {
      const ch = peek();
      if (!ch) {
        break;
      }

      // Handle escape sequences
      if (ch === '\\') {
        result += ch;
        index++;

        const escaped = peek();
        if (escaped) {
          result += escaped;
          index++;
        }

        continue;
      }

      // Closing quote
      if (ch === quote) {
        index++;
        break;
      }

      // Unterminated string: end it before the newline
      if (isNewline(ch)) {
        break;
      }

      result += ch;
      index++;
    }

    return result;
  };

  /**
   * Reads a quoted string inside a params group verbatim, quotes and escapes included.
   *
   * The cursor must sit on the opening quote. Reading stops after the matching closing quote,
   * or - when the string is unterminated - before the first unescaped newline or at EOF,
   * exactly like {@link readString}.
   *
   * @returns The raw string literal as written in the source.
   */
  const readRawString = (): string => {
    const quote = peek();
    let result = quote ?? '';

    index++; // skip opening quote

    while (!isEof()) {
      const ch = input[index];

      if (isNewline(ch)) {
        break;
      }

      result += ch;
      index++;

      if (ch === '\\') {
        if (!isEof()) {
          result += input[index];
          index++;
        }

        continue;
      }

      if (ch === quote) {
        break;
      }
    }

    return result;
  };

  /**
   * Reads a balanced parentheses group.
   *
   * Examples:
   * - `(sm:down)`
   * - `(min-width: calc(100% - 1px))`
   * - `("a(b.png")`
   *
   * Nested parentheses are supported. Quoted strings and escaped characters are copied
   * verbatim and never count toward the balance: a `)` inside `url("a)b.png")` or `:not([title=")"])` would
   * otherwise close the group early, and an unmatched `(` inside a string would leave it open
   * and swallow the rest of the stylesheet.
   *
   * @returns The full params string including parentheses.
   */
  const readParamsGroup = (): string => {
    let depth = 0;
    let result = '';

    while (!isEof()) {
      const ch = peek();
      if (!ch) {
        break;
      }

      if (isQuote(ch)) {
        result += readRawString();
        continue;
      }

      // An escaped parenthesis (`:not(.a\))`) is part of an identifier, not the balance
      if (ch === '\\') {
        result += ch;
        index++;

        if (!isEof()) {
          result += input[index];
          index++;
        }

        continue;
      }

      if (ch === '(') {
        depth++;
      } else if (ch === ')') {
        depth--;
      }

      result += ch;
      index++;

      if (depth === 0) {
        break;
      }
    }

    return result;
  };

  /**
   * Reads a contiguous plain-text segment until a structural boundary
   * character is encountered.
   *
   * This function is responsible for collecting free-form CSS text such as:
   *
   * - Selectors (`.btn`, `&:hover`, `.parent > .child`)
   * - Property names (`color`, `border-bottom-width`)
   * - Values (`red`, `12px`, `100%`, `red!important`)
   *
   * Reading stops when a boundary character is reached.
   * Boundary characters represent structural syntax in CSS and include:
   *
   * - Block delimiters: `{` `}`
   * - Declaration delimiters: `:` `;`
   * - At-rule marker: `@`
   * - Parentheses start: `(`
   * - String delimiters: `'` `"`
   * - The start of a comment: `//` or `/*` (a lone `/`, as in `1 / span 4`, is read as text)
   *
   * A backslash escapes the character after it, which is then read as text whatever it is:
   * `.md\:flex` and `.\@lg\:flex` are single class names, and stopping at their escaped
   * `:` or `@` would read the `@` as an at-rule and drop part of the selector.
   *
   * The boundary character itself is NOT consumed here —
   * it is handled separately by the main tokenizer loop.
   *
   * The segment is returned raw: the caller trims it, because the trailing whitespace a
   * trim removes - `and ` in `@media screen and (min-width: 600px)` - still separates this
   * run from the token after the boundary.
   *
   * Safety:
   * - Stops at EOF safely
   * - Never throws
   * - Prevents infinite loops via boundary checks
   *
   * @returns Raw text segment, or an empty string if no text was read.
   */
  const readText = (): string => {
    let result = '';

    while (!isEof()) {
      const ch = peek();
      if (!ch) {
        break;
      }

      if (ch === '\\') {
        result += ch;
        index++;

        if (!isEof()) {
          result += input[index];
          index++;
        }

        continue;
      }

      if (isBoundaryChar(ch) || isCommentStart()) {
        break;
      }

      result += ch;
      index++;
    }

    return result;
  };

  /**
   * Whether a token carries text that readers append when rebuilding a selector, a
   * declaration value or an at-rule prelude.
   */
  const isValueToken = (token: HoneyCssToken | undefined): boolean =>
    token?.type === 'text' || token?.type === 'params' || token?.type === 'string';

  /**
   * Appends a token to the stream and consumes any pending whitespace.
   *
   * The gap is recorded only between two tokens a reader concatenates - `(a)` + `and` +
   * `(b)`, `:is(.a)` + `.b`, or a `colon`, since `.a :hover` differs from `.a:hover` by
   * nothing else. After `{`, `}`, `;` or `@` readers start a fresh fragment, so the gap is
   * dropped rather than marked with something no reader would use.
   */
  const pushToken = (token: HoneyCssToken) => {
    const isSeparable = isValueToken(token) || token.type === 'colon';

    if (hasPendingWhitespace && isSeparable && isValueToken(tokens[tokens.length - 1])) {
      token.hasLeadingWhitespace = true;
    }

    hasPendingWhitespace = false;

    tokens.push(token);
  };

  // ============================
  // Main Token Loop
  // ============================
  while (!isEof()) {
    skipWhitespace();

    if (isEof()) {
      break;
    }

    if (skipSingleLineComment() || skipMultiLineComment()) {
      // A comment keeps two tokens apart exactly like whitespace does
      hasPendingWhitespace = true;
      continue;
    }

    const ch = peek();
    if (!ch) {
      break;
    }

    if (ch === '{') {
      pushToken({
        type: 'braceOpen',
      });

      index++;
      continue;
    }

    if (ch === '}') {
      pushToken({
        type: 'braceClose',
      });

      index++;
      continue;
    }

    if (ch === ':') {
      pushToken({
        type: 'colon',
      });

      index++;
      continue;
    }

    if (ch === ';') {
      pushToken({
        type: 'semicolon',
      });

      index++;
      continue;
    }

    if (ch === '@') {
      pushToken({
        type: 'at',
      });

      index++;
      continue;
    }

    // Params group
    if (ch === '(') {
      pushToken({
        type: 'params',
        value: readParamsGroup(),
      });

      continue;
    }

    // Strings
    if (isQuote(ch)) {
      pushToken({
        type: 'string',
        value: readString(),
        quote: ch,
      });

      continue;
    }

    // Text chunk
    const text = readText();
    const value = text.trim();

    if (value) {
      pushToken({
        type: 'text',
        value,
      });

      // `readText` stops at a boundary character, so whitespace sitting in front of that
      // boundary is trimmed off here - it still separates this run from the next token
      if (text !== text.trimEnd()) {
        hasPendingWhitespace = true;
      }
    } else {
      // Safety fallback to prevent infinite loops
      index++;
    }
  }

  return tokens;
};
