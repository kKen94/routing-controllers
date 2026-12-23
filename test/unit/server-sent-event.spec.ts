import * as fc from 'fast-check';
import { serverSentEvent } from '../../src/driver/server-sent-event';

// The text of an event of a `text/event-stream` response, which the client reads with the format of the HTML standard.

/** Writes an event, whose data are plain JSON. */
function write(value: unknown): Promise<string> {
  return serverSentEvent(value, data => Promise.resolve(JSON.stringify(data)), 'PriceController.events');
}

/** An event as the client dispatches it. */
interface DispatchedEvent {
  type: string;
  data: string;
  lastEventId: string;
}

/** The events that a client makes of a text, as section 9.2.6 of the HTML standard says. */
function read(text: string): DispatchedEvent[] {
  const events: DispatchedEvent[] = [];
  let [type, data, lastEventId] = ['', '', ''];
  // The text ends with a line end, which begins no other line.
  for (const line of text.split(/\r\n|\r|\n/).slice(0, -1)) {
    const [, name = '', value = ''] = /^([^:]*)(?:: ?)?(.*)$/s.exec(line) ?? [];
    if (line === '') {
      if (data !== '') events.push({ type: type || 'message', data: data.slice(0, -1), lastEventId });
      [type, data] = ['', ''];
    } else if (name === 'data') {
      data += `${value}\n`;
    } else if (name === 'event') {
      type = value;
    } else if (name === 'id' && !value.includes('\0')) {
      lastEventId = value;
    }
  }
  return events;
}

describe('the text of a server-sent event', () => {
  it.each([
    ['a string, which is its data', 'hello', 'data: hello\n\n'],
    ['an empty string', '', 'data: \n\n'],
    ['data that are a string', { data: 'hello' }, 'data: hello\n\n'],
    ['data that are no string, as JSON', { data: { price: 5 } }, 'data: {"price":5}\n\n'],
    ['data that are null', { data: null }, 'data: null\n\n'],
    ['a comment alone', { comment: 'open' }, ': open\n\n'],
    ['an id alone', { id: 7 }, 'id: 7\n\n'],
    ['an empty id, which makes the client forget the last one', { id: '' }, 'id: \n\n'],
    ['a time to reconnect', { retry: 5000 }, 'retry: 5000\n\n'],
    ['a field without a value', { event: 'price', id: undefined, data: 5 }, 'event: price\ndata: 5\n\n'],
    [
      'every field, whatever the order of the object',
      { data: 'hello', retry: 0, id: 'a1', event: 'greeting', comment: 'first' },
      ': first\nevent: greeting\nid: a1\nretry: 0\ndata: hello\n\n',
    ],
    [
      'data of several lines',
      { data: 'one\r\ntwo\rthree\n\nfive' },
      'data: one\ndata: two\ndata: three\ndata: \ndata: five\n\n',
    ],
    ['a comment of several lines', { comment: 'one\ndata: two' }, ': one\n: data: two\n\n'],
  ])('is written for %s', async (_kind, value, text) => {
    expect(await write(value)).toBe(text);
  });

  it.each([
    ['an object that is the data', { temperature: 5 }, 'one with temperature'],
    ['a field that the format does not have', { data: 5, name: 'price' }, 'one with name'],
    ['an empty object', {}, 'one without any of them'],
    ['an object without a value', { data: undefined }, 'one without any of them'],
    [
      'an instance whose fields are private',
      new (class Temperature {
        readonly #celsius = 5;

        get celsius(): number {
          return this.#celsius;
        }
      })(),
      'one without any of them',
    ],
    ['a number', 5, 'a number'],
    ['a list', ['a'], 'an array'],
    ['a date', new Date(0), 'one without any of them'],
    ['a map', new Map([['data', 5]]), 'one without any of them'],
    ['null', null, 'null'],
    ['undefined', undefined, 'undefined'],
  ])('is refused for %s, which the client would drop in silence', async (_kind, value, given) => {
    await expect(write(value)).rejects.toThrow(
      new TypeError(
        'PriceController.events: a value of a text/event-stream response must be a string, or an object with some of the fields ' +
          `comment, event, id, retry, data, not ${given}: put the value in data.`,
      ),
    );
  });

  it.each([
    [{ event: 'price\ndata: 0' }, 'PriceController.events: the event of a server-sent event must be text on one line.'],
    [{ event: 'price\rdata: 0' }, 'PriceController.events: the event of a server-sent event must be text on one line.'],
    [{ event: 'price\n' }, 'PriceController.events: the event of a server-sent event must be text on one line.'],
    [
      { id: '7\n\ndata: 0' },
      'PriceController.events: the id of a server-sent event must be text on one line, without NUL characters.',
    ],
    [
      { id: '7\0' },
      'PriceController.events: the id of a server-sent event must be text on one line, without NUL characters.',
    ],
    [
      { retry: 1.5 },
      'PriceController.events: the retry of a server-sent event must be a whole number of milliseconds.',
    ],
    [{ retry: -1 }, 'PriceController.events: the retry of a server-sent event must be a whole number of milliseconds.'],
    [
      { retry: '5\ndata: 0' },
      'PriceController.events: the retry of a server-sent event must be a whole number of milliseconds.',
    ],
  ])('is refused for %j, whose field could write others, or that the client ignores', async (value, message) => {
    await expect(write({ data: 5, ...value })).rejects.toThrow(new TypeError(message));
  });

  /** Strings with many characters that mean something in the format. */
  const text = fc.oneof(
    fc.string({ unit: 'binary' }),
    fc.string({ unit: fc.constantFrom('\r', '\n', ':', ' ', 'data', 'event', 'id', '\0', 'é') }),
  );

  it('gives the client the data of each event, and nothing that they make up', async () => {
    const event = fc.record({ comment: text, event: text, id: text, data: text }, { requiredKeys: ['data'] });
    await fc.assert(
      fc.asyncProperty(fc.array(event), async events => {
        const expected: DispatchedEvent[] = [];
        let [stream, lastEventId] = ['', ''];
        for (const given of events) {
          // A name and an id that the format cannot hold are refused, so that nothing of the event goes out.
          const isValid = !/[\r\n]/.test(given.event ?? '') && !/[\r\n\0]/.test(given.id ?? '');
          const written = await write(given).catch(() => undefined);
          expect(written !== undefined).toBe(isValid);
          if (written === undefined) continue;
          stream += written;
          lastEventId = given.id ?? lastEventId;
          // The client reads every line end as \n.
          const data = given.data.replaceAll(/\r\n|\r/g, '\n');
          expected.push({ type: given.event || 'message', data, lastEventId });
        }
        expect(read(stream)).toEqual(expected);
      }),
    );
  });
});
