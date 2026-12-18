import { assertNoRefusedConnections } from './network-guard';

// Fails a test that tried to connect outside the machine, even when the code under test swallowed the refusal
// (network-guard.ts). The check after all the tests of a file catches the connections of its last hooks.
afterEach(assertNoRefusedConnections);
afterAll(assertNoRefusedConnections);
