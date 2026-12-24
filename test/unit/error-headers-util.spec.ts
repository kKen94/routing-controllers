import { clientErrorHeaders, httpErrorHeaders, responseHeaders } from '../../src/utils/error-headers.util';

// The headers of an error, or of the response of an errorFormatter, that reach the client, by name. The drivers send
// them in test/functional/error-headers.spec.ts.

const FRAMING = [
  'Connection',
  'Content-Length',
  'Keep-Alive',
  'Proxy-Connection',
  'TE',
  'Trailer',
  'Transfer-Encoding',
  'Upgrade',
];
const OF_PROXIES = ['Proxy-Authenticate', 'Proxy-Authorization'];
const OF_CLIENT_ERRORS = ['Allow', 'Retry-After', 'WWW-Authenticate'];
const NAMES = [...FRAMING, 'Content-Type', ...OF_PROXIES, 'Set-Cookie', ...OF_CLIENT_ERRORS, 'X-Request-Id'];

const headers = Object.fromEntries(NAMES.map(name => [name, 'value']));

describe('the headers of an error', () => {
  it('are those of an HttpError, but the ones of the message, of its body, of proxies and of cookies', () => {
    expect(Object.keys(httpErrorHeaders(headers))).toEqual([...OF_CLIENT_ERRORS, 'X-Request-Id']);
  });

  it('are the ones that its status needs, for a client error of another library', () => {
    expect(Object.keys(clientErrorHeaders(headers))).toEqual(OF_CLIENT_ERRORS);
  });

  it('are those of the response of an errorFormatter, but the ones of the message and of its body', () => {
    expect(responseHeaders(headers).map(([name]) => name)).toEqual([
      ...OF_PROXIES,
      'Set-Cookie',
      ...OF_CLIENT_ERRORS,
      'X-Request-Id',
    ]);
  });

  it('have a value that can be sent: a text without line breaks, or a number, which is written as one', () => {
    const values = {
      Text: 'value',
      Number: 5,
      Infinite: Infinity,
      Empty: '',
      Lines: 'a\r\nb: c',
      List: ['a'],
      None: null,
    };
    expect(httpErrorHeaders(values)).toEqual({ Text: 'value', Number: '5' });
  });

  it.each([undefined, null, 'Allow: GET', [['Allow', 'GET']]])('are none when they are given as %j', value => {
    expect([httpErrorHeaders(value), clientErrorHeaders(value), responseHeaders(value)]).toEqual([{}, {}, []]);
  });
});
