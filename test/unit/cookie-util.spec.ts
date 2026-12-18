import { parseCookieHeader } from '../../src/utils/cookie.util';

// The parser of the Cookie header, which replaced the cookie package: each case below gives the result that cookie
// 2.0.2 gave, so that @CookieParam() and @CookieParams() read headers as before.

describe('parseCookieHeader', () => {
  it('reads the name=value pairs of a header', () => {
    expect({ ...parseCookieHeader('session=abc; theme=dark') }).toEqual({ session: 'abc', theme: 'dark' });
  });

  it('drops the spaces and tabs around names and values', () => {
    expect({ ...parseCookieHeader(' session = abc ;\ttheme=\tdark\t') }).toEqual({ session: 'abc', theme: 'dark' });
  });

  it('keeps the first cookie of a name', () => {
    expect({ ...parseCookieHeader('session=specific; session=general') }).toEqual({ session: 'specific' });
  });

  it('keeps the double quotes of a value and every = after the first', () => {
    expect({ ...parseCookieHeader('quoted="a b"; token=YWJj==') }).toEqual({ quoted: '"a b"', token: 'YWJj==' });
  });

  it('percent-decodes a value, and keeps one that is not valid percent-encoding as it is', () => {
    expect({ ...parseCookieHeader('name=J%C3%B6rg; broken=%E0%A4%A; plus=a+b') }).toEqual({
      name: 'Jörg',
      broken: '%E0%A4%A',
      plus: 'a+b',
    });
  });

  it('skips the pairs without =, and keeps empty values and names', () => {
    expect({ ...parseCookieHeader('flag; empty=; =nameless; last=1') }).toEqual({
      empty: '',
      '': 'nameless',
      last: '1',
    });
    expect({ ...parseCookieHeader('') }).toEqual({});
  });

  it('reads a cookie named like a member of Object.prototype as any other', () => {
    const cookies = parseCookieHeader('__proto__=x; constructor=y; toString=z');
    expect(Object.getPrototypeOf(cookies)).toBeNull();
    expect(Object.entries(cookies)).toEqual([
      ['__proto__', 'x'],
      ['constructor', 'y'],
      ['toString', 'z'],
    ]);
    expect(parseCookieHeader('session=abc').constructor).toBeUndefined();
  });

  it('reads a header with a long run of spaces in linear time', () => {
    const header = `a=${' '.repeat(200_000)}x${' '.repeat(200_000)}`;
    const started = performance.now();
    expect(parseCookieHeader(header).a).toBe('x');
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
