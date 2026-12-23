import { isStream } from '../utils/is-stream.util.js';
import { kindOf } from '../utils/kind-of.util.js';
import type { ServerSentEvent } from '../interfaces/server-sent-event.interface.js';

/**
 * The fields of an event, in the order they go out: the data come last, as in the examples of the format.
 */
const FIELDS: readonly string[] = ['comment', 'event', 'id', 'retry', 'data'] satisfies (keyof ServerSentEvent)[];

/**
 * What the fields of one line hold, and how the error says it. A line end would let a value, such as a name that comes
 * from the request, write fields and events of its own; a client ignores an id with a NUL, and a retry that is not made
 * of digits.
 */
const ONE_LINE = {
  event: { pattern: /^[^\r\n]*$/, expected: 'text on one line' },
  id: { pattern: /^[^\r\n\0]*$/, expected: 'text on one line, without NUL characters' },
  retry: { pattern: /^\d+$/, expected: 'a whole number of milliseconds' },
};

/**
 * Writes a value as an event of a `text/event-stream` response: a string is its data, and an object gives its fields.
 * `json` gives the JSON of data that are no string, and `action` the name of the action for the errors.
 *
 * @throws TypeError when the value is no event, or when a field cannot hold what it has.
 */
export async function serverSentEvent(
  value: unknown,
  json: (data: unknown) => Promise<string>,
  action: string,
): Promise<string> {
  const { comment, event, id, retry, data } = eventOf(value, action);
  let text = '';
  if (comment !== undefined) text += linesOf('', comment);
  text += lineOf('event', event, action) + lineOf('id', id, action) + lineOf('retry', retry, action);
  if (data !== undefined) text += linesOf('data', typeof data === 'string' ? data : await json(data));
  // A blank line ends the event.
  return `${text}\n`;
}

/**
 * Refuses the result of a `text/event-stream` action that holds no events: the client would drop it in silence. The
 * events come from an async iterable; a text, bytes and a stream are events that the application wrote itself.
 *
 * @throws TypeError for any other value, such as a list, or an Observable.
 */
export function checkWrittenEvents(result: unknown, action: string): void {
  if (result === undefined || result === null || typeof result === 'string') return;
  if (ArrayBuffer.isView(result) || isStream(result)) return;
  throw new TypeError(
    `${action}: a text/event-stream response takes an async iterable of events, such as the result of an async * ` +
      `method, or events that are already written, in a text or a stream, not ${kindOf(result)}.`,
  );
}

/**
 * The event of a value: a string, or an object with nothing but the fields of an event, and a value in one of them.
 * Any other value would reach the client as an empty event, without an error on either side.
 */
function eventOf(value: unknown, action: string): ServerSentEvent {
  if (typeof value === 'string') return { data: value };
  const isRecord = typeof value === 'object' && value !== null && !Array.isArray(value);
  const fields = isRecord ? Object.entries(value) : [];
  const other = fields.find(([name]) => !FIELDS.includes(name))?.[0];
  if (other === undefined && fields.some(([, field]) => field !== undefined)) return value as ServerSentEvent;
  const given = isRecord ? (other === undefined ? 'one without any of them' : `one with ${other}`) : kindOf(value);
  throw new TypeError(
    `${action}: a value of a text/event-stream response must be a string, or an object with some of the fields ` +
      `${FIELDS.join(', ')}, not ${given}: put the value in data.`,
  );
}

/**
 * A field that takes several lines: a line of the event for each line of its text.
 */
function linesOf(name: string, text: string): string {
  return text
    .split(/\r\n|\r|\n/)
    .map(line => `${name}: ${line}\n`)
    .join('');
}

/**
 * A field that takes one line, or nothing when the event has no value for it.
 */
function lineOf(name: keyof typeof ONE_LINE, value: string | number | bigint | undefined, action: string): string {
  if (value === undefined) return '';
  const { pattern, expected } = ONE_LINE[name];
  if (!pattern.test(String(value))) {
    throw new TypeError(`${action}: the ${name} of a server-sent event must be ${expected}.`);
  }
  return `${name}: ${String(value)}\n`;
}
