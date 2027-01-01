const assert = require('node:assert/strict');
const { test } = require('node:test');
const { encodePluginMessage, decodeClientPackets, decodePluginMessagePayload } = require('../dist/net/protocol/ClientProtocol');

test('plugin messages enforce the wire limit and envelope', () => {
  const packet = encodePluginMessage('voice', { text: 'héllo 🎤' });
  assert.equal(packet[0], 6);
  assert.deepEqual(decodePluginMessagePayload(packet.subarray(3)), { channel: 'voice', data: { text: 'héllo 🎤' } });
  const clientPacket = Buffer.from(packet);
  clientPacket[0] = 205;
  assert.deepEqual(decodeClientPackets(clientPacket), [{ type: 'plugin_message', channel: 'voice', data: { text: 'héllo 🎤' } }]);
  for (const value of [null, [], { channel: '../voice', data: {} }, { channel: 'voice', data: [] }, { channel: 'voice', data: null }]) {
    assert.throws(() => decodePluginMessagePayload(Buffer.from(JSON.stringify(value))));
  }
  assert.throws(() => encodePluginMessage('voice', { text: 'a'.repeat(16384) }));
  assert.throws(() => decodePluginMessagePayload(Buffer.from([0xff])));
});
