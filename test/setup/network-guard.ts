import net from 'node:net';

// The guard that keeps the tests on the machine: a socket connects only to the loopback address, or to a pipe or a
// Unix socket. Any other connection fails, as a refused one would, before any DNS lookup, and is recorded, so that the
// test that made it fails even when the code under test swallows the error. no-network.ts installs the guard before
// every other setup file, and network-check.ts fails the tests that were refused a connection.

/** Where a socket connects: a pipe or a Unix socket, or a host and a port. */
export interface ConnectTarget {
  readonly path?: string;
  readonly host?: string;
  readonly port?: unknown;
}

/** The state of the guard. */
interface NetworkGuard {
  /** The connections refused since they were last taken, as `host:port`. */
  readonly refused: string[];
}

/**
 * The key of the guard on the prototype of the sockets. Jest runs the setup files for each test file of a worker, with
 * modules of their own, but the net module is the worker's: its sockets get the guard once, and keep its state.
 */
const GUARD = Symbol.for('@kken94/routing-controllers.tests.network-guard');

/** The addresses of the machine itself. */
const LOOPBACK = new net.BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

/**
 * Reads where `socket.connect()` connects, from its arguments in each form that Node.js accepts: `(options)`,
 * `(path)` and `(port, host)`, each with a listener after them, and the array of arguments that `net.connect()` has
 * already normalized.
 */
export function targetOf(args: readonly unknown[]): ConnectTarget {
  const [first, second] = args;
  if (Array.isArray(first)) return targetOf(first);
  if (typeof first === 'object' && first !== null) {
    const { path, host, port } = first as Record<string, unknown>;
    return {
      ...(typeof path === 'string' ? { path } : {}),
      ...(typeof host === 'string' ? { host } : {}),
      port,
    };
  }
  // As in Node.js, a string that is no port number names a pipe or a Unix socket.
  if (typeof first === 'string' && !(Number(first) >= 0)) return { path: first };
  return { ...(typeof second === 'string' ? { host: second } : {}), port: first };
}

/**
 * Tells whether a connection stays on the machine: a pipe or a Unix socket, `localhost`, where Node.js also connects
 * when no host is given, or a loopback address.
 */
export function isLocal({ path, host = 'localhost' }: ConnectTarget): boolean {
  if (path !== undefined || host === 'localhost') return true;
  const family = net.isIP(host);
  return family !== 0 && LOOPBACK.check(host, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * The guard on the sockets of this worker.
 *
 * @returns Its state, or undefined before installNetworkGuard() runs.
 */
function installedGuard(): NetworkGuard | undefined {
  return (net.Socket.prototype as net.Socket & { [GUARD]?: NetworkGuard })[GUARD];
}

/**
 * Puts the guard on the sockets of this worker, unless they have it.
 */
export function installNetworkGuard(): void {
  if (installedGuard() !== undefined) return;
  const prototype = net.Socket.prototype;
  const guard: NetworkGuard = { refused: [] };
  const connect = Reflect.get(prototype, 'connect') as (...args: unknown[]) => net.Socket;
  function guardedConnect(this: net.Socket, ...args: unknown[]): net.Socket {
    const target = targetOf(args);
    if (isLocal(target)) return connect.apply(this, args);
    const address = `${target.host ?? 'localhost'}:${String(target.port)}`;
    guard.refused.push(address);
    const error = new Error(`The tests do not reach the network: the connection to ${address} was refused.`);
    process.nextTick(() => this.destroy(error));
    return this;
  }
  Object.defineProperty(prototype, 'connect', {
    ...Object.getOwnPropertyDescriptor(prototype, 'connect'),
    value: guardedConnect,
  });
  Object.defineProperty(prototype, GUARD, { value: guard });
}

/**
 * Tells whether the sockets of this worker have the guard.
 */
export function isNetworkGuarded(): boolean {
  return installedGuard() !== undefined;
}

/**
 * Fails when the guard refused connections since the last call, naming them, and forgets them.
 *
 * @throws An error that lists the refused connections.
 */
export function assertNoRefusedConnections(): void {
  const refused = installedGuard()?.refused.splice(0) ?? [];
  if (refused.length > 0) throw new Error(`The test tried to connect outside the machine, to ${refused.join(', ')}.`);
}
