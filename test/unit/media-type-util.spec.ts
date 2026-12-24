import { utf8MediaType } from '../../src/utils/media-type.util';

// The Content-Type of an error, from that of an errorFormatter. The drivers send it in
// test/functional/error-headers.spec.ts.

describe('the media type of the body of an error', () => {
  it.each([
    ['text/csv', 'text/csv; charset=utf-8'],
    ['application/vnd.api+json', 'application/vnd.api+json; charset=utf-8'],
    ['text/csv;charset=UTF-8', 'text/csv; charset=utf-8'],
    ['text/csv ; \theader=present ;Charset="iso-8859-1"', 'text/csv; header=present; charset=utf-8'],
    [
      'text/csv; header="a; charset=\\"b\\""; note="é"',
      'text/csv; header="a; charset=\\"b\\""; note="é"; charset=utf-8',
    ],
    ['text/csv; x-charset=latin1', 'text/csv; x-charset=latin1; charset=utf-8'],
  ])('%s is in UTF-8, as %s', (contentType, sent) => {
    expect(utf8MediaType(contentType)).toBe(sent);
  });

  it.each([
    'text/csv;',
    'text/csv; header',
    'text/csv; a b=c',
    'text/csv; é=1',
    'text/csv; header="a',
    'text/csv; header="a\tb"',
  ])('%j goes without what is no parameter, on which Express would fail', contentType => {
    expect(utf8MediaType(contentType)).toBe('text/csv; charset=utf-8');
  });

  it.each(['', 'csv', 'text/', '/csv', 'text/csv, text/plain', 'text /csv', 'a text/csv', 'text/csv charset=utf-8'])(
    '%j is not one',
    contentType => {
      expect(utf8MediaType(contentType)).toBeUndefined();
    },
  );
});
