// Where the API listens (decisions.md D32): loopback by default; any other host needs DEMO_TOKEN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listenConfig } from '../src/listen.js';

test('binds to 127.0.0.1 by default, on PORT or 4000', () => {
  assert.deepEqual(listenConfig({}), { host: '127.0.0.1', port: 4000 });
  assert.deepEqual(listenConfig({ PORT: '4100' }), { host: '127.0.0.1', port: 4100 });
});

test('other loopback hosts are allowed without a token', () => {
  assert.equal(listenConfig({ HOST: '::1' }).host, '::1');
  assert.equal(listenConfig({ HOST: 'localhost' }).host, 'localhost');
});

test('a non-loopback HOST is refused unless DEMO_TOKEN is set', () => {
  assert.throws(() => listenConfig({ HOST: '0.0.0.0' }), /DEMO_TOKEN/);
  assert.throws(() => listenConfig({ HOST: '192.168.1.20' }), /DEMO_TOKEN/);
  assert.deepEqual(listenConfig({ HOST: '0.0.0.0', DEMO_TOKEN: 'x'.repeat(16) }), { host: '0.0.0.0', port: 4000 });
});

test('a bad PORT is an error, not a silent default', () => {
  assert.throws(() => listenConfig({ PORT: 'abc' }), /PORT/);
  assert.throws(() => listenConfig({ PORT: '70000' }), /PORT/);
});
