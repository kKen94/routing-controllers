import { installNetworkGuard } from './network-guard';

// The first setup file of jest.config.js: from here on, the sockets of the tests connect only within the machine
// (network-guard.ts).
installNetworkGuard();
