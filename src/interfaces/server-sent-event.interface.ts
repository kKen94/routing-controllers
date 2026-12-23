/**
 * An event of a `text/event-stream` response, as an async iterable gives it, with a value in one field at least. An
 * event without `data` tells the client nothing but its other fields: one with a `comment` alone opens the response, or
 * keeps it open.
 */
export interface ServerSentEvent {
  /**
   * The data: a string goes out as it is, line by line, and any other value as JSON.
   */
  data?: unknown;

  /**
   * The name of the event, on one line. Without it the client takes the event for a `message`.
   */
  event?: string;

  /**
   * The id of the event, on one line, which the client sends back in the `Last-Event-ID` header when it reconnects.
   */
  id?: string | number | bigint;

  /**
   * How long the client waits before it reconnects, in milliseconds.
   */
  retry?: number;

  /**
   * A comment, which the client ignores.
   */
  comment?: string;
}
