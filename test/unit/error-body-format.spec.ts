import type { Action, ErrorResponse } from '../../src';
import { ExpressDriver } from '../../src/express';

// The format of the errors that no action answers, on a server with JSON actions and other ones, follows the Accept
// header of the request. A driver of your own may give requests without accepts(), as Express and Koa have: their
// errors are then JSON.

class FormatProbe extends ExpressDriver {
  formatOf(response: ErrorResponse, options: Action): unknown {
    return this.errorBodyFormat(response, undefined, options);
  }
}

describe('the format of an error that no action answers', () => {
  const probe = new FormatProbe();
  probe.unansweredErrorFormat = 'negotiated';

  it('is JSON when the request cannot say what it accepts', () => {
    expect(probe.formatOf({ status: 400, body: 'Bad Request' }, { request: {}, response: {} })).toEqual({
      contentType: 'application/json; charset=utf-8',
      json: true,
    });
  });

  it('is text when the request prefers it', () => {
    const request = { accepts: (types: string[]) => (types.includes('text/plain') ? 'text/plain' : false) };
    expect(probe.formatOf({ status: 400, body: 'Bad Request' }, { request, response: {} })).toEqual({
      contentType: 'text/plain; charset=utf-8',
      json: false,
    });
  });
});
