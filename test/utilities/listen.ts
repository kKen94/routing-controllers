import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * An application that listens on a port, as Express and Koa applications do.
 */
export interface Listenable {
  listen(port: number, host: string): Server;
}

/**
 * A server listening on a port of its own.
 */
export interface Listening {
  /** The base URL, such as `http://127.0.0.1:54321`. */
  url: string;
  /** The Node.js server, for the tests that watch its connections. */
  server: Server;
  close(): Promise<void>;
}

/**
 * Starts an Express or Koa application on a port the system gives, so that tests never wait for a fixed port and the
 * test files can run in parallel. The server listens on the loopback address only, and the tests call that address
 * rather than `localhost`: a server on every interface can get a port that another program holds on `::1`, where
 * `localhost` resolves first, and that program would answer the tests.
 */
export async function listen(app: Listenable): Promise<Listening> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    server,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close(error => (error ? reject(error) : resolve()));
        // close() waits for every open connection: a response that a test left unread would keep it waiting.
        server.closeAllConnections();
      }),
  };
}

/**
 * Starts the application that `create` builds before the tests of the enclosing block, and closes it after them.
 *
 * @returns The base URL of the server, which the tests of the block read while they run.
 */
export function serve(create: () => Listenable | Promise<Listenable>): { readonly url: string } {
  let listening: Listening | undefined;

  beforeAll(async () => {
    listening = await listen(await create());
  });

  afterAll(async () => {
    await listening?.close();
    listening = undefined;
  });

  return {
    get url(): string {
      if (listening === undefined) throw new Error('The server of this block listens only while its tests run.');
      return listening.url;
    },
  };
}
