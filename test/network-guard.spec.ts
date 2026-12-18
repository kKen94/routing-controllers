import dns from 'node:dns';
import { once } from 'node:events';
import net, { type AddressInfo } from 'node:net';
import {
  assertNoRefusedConnections,
  installNetworkGuard,
  isLocal,
  isNetworkGuarded,
  targetOf,
} from './setup/network-guard';

// jest.config.js installs the guard of test/setup/network-guard.ts before every test file: the tests connect only
// within the machine, so that none of them depends on a service outside it, or calls one by mistake.
// Read as the file loads, before any test of the file runs and whatever their order.
const guardedBeforeTheTests = isNetworkGuarded();

describe('network guard of the tests', () => {
  it('is on the sockets before the tests run', () => {
    expect(guardedBeforeTheTests).toBe(true);
  });

  it('refuses a connection outside the machine, before any DNS lookup, and fails the test that made it', async () => {
    // Without the guard, the connection below would leave the machine.
    expect(isNetworkGuarded()).toBe(true);
    const lookup = jest.spyOn(dns, 'lookup');
    try {
      const socket = net.connect(443, 'api.github.com');
      const [error] = (await once(socket, 'error')) as [Error];

      expect(error.message).toBe(
        'The tests do not reach the network: the connection to api.github.com:443 was refused.',
      );
      expect(lookup).not.toHaveBeenCalled();
      expect(() => assertNoRefusedConnections()).toThrow(
        new Error('The test tried to connect outside the machine, to api.github.com:443.'),
      );
      // The check forgets the connections it reported.
      expect(() => assertNoRefusedConnections()).not.toThrow();
    } finally {
      lookup.mockRestore();
    }
  });

  it('fails a request outside the machine as a refused connection', async () => {
    expect(isNetworkGuarded()).toBe(true);
    const failure = await fetch('https://api.github.com/').catch((error: unknown) => error);

    // fetch() fails with a TypeError of Node.js, which is not the TypeError of the context of the tests.
    expect(failure).toMatchObject({ name: 'TypeError', message: 'fetch failed' });
    expect(((failure as Error).cause as Error).message).toBe(
      'The tests do not reach the network: the connection to api.github.com:443 was refused.',
    );
    expect(() => assertNoRefusedConnections()).toThrow(
      new Error('The test tried to connect outside the machine, to api.github.com:443.'),
    );
  });

  it('lets a connection to the loopback address through', async () => {
    const server = net.createServer(socket => socket.end());
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const { port } = server.address() as AddressInfo;
      const socket = net.connect(port, '127.0.0.1');
      await once(socket, 'connect');
      const remotePort = socket.remotePort;
      socket.destroy();

      expect(remotePort).toBe(port);
    } finally {
      server.close();
    }
  });

  it('reads the target of each form of the arguments of connect()', () => {
    const listener = (): void => undefined;

    expect(
      [
        [{ host: '127.0.0.1', port: 80 }, listener],
        ['/tmp/app.sock', listener],
        [80, 'example.com', listener],
        ['8080', 'example.com'],
        [80],
        [[{ host: 'example.com', port: 443 }, null]],
      ].map(args => targetOf(args)),
    ).toEqual([
      { host: '127.0.0.1', port: 80 },
      { path: '/tmp/app.sock' },
      { host: 'example.com', port: 80 },
      { host: 'example.com', port: '8080' },
      { port: 80 },
      { host: 'example.com', port: 443 },
    ]);
  });

  it('keeps the connections within the machine, and only them', () => {
    const local = [
      { port: 80 },
      { host: 'localhost', port: 80 },
      { host: '127.0.0.1', port: 80 },
      { host: '127.12.0.1', port: 80 },
      { host: '::1', port: 80 },
      { host: '0:0:0:0:0:0:0:1', port: 80 },
      { path: '/tmp/app.sock' },
    ];
    const outside = [
      { host: 'example.com', port: 80 },
      { host: 'localhost.example.com', port: 80 },
      { host: '10.0.0.1', port: 80 },
      { host: '192.0.2.1', port: 80 },
      { host: '::2', port: 80 },
    ];

    expect(local.filter(target => !isLocal(target))).toEqual([]);
    expect(outside.filter(target => isLocal(target))).toEqual([]);
  });

  it('is put on the sockets once, whichever test file installs it', () => {
    const connect = Reflect.get(net.Socket.prototype, 'connect') as unknown;

    installNetworkGuard();

    expect(Reflect.get(net.Socket.prototype, 'connect')).toBe(connect);
  });
});
