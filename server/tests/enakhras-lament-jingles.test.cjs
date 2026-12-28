require('./helpers/clean-hook-log.cjs');
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { h } = require('./helpers/enakhras-lament-exits.cjs');
const { SCENES, setup } = require('./helpers/enakhras-lament-scenes.cjs');
const { MODES, ownSong } = require('./helpers/own-song.cjs');
const { encodePlayJingle } = require('../dist/net/protocol/ClientProtocol');

before(setup);
after(() => h.teardown());

// Normal world 545344dee44043a1aa9cb3153306871d, ticks 3607, 3663, 3745, 3819, 3920 and 4304.
for (const [name, id, lengthMs] of [
  ['the north door', 125, 17100],
  ['the north-west door', 127, 25100],
  ['the south-west door', 128, 23100],
  ['the south-east door', 126, 18200],
  ['the pedestal', 129, 21100],
  ['the last scene', 130, 42150],
]) {
  test(name + ' starts with the recorded jingle and duration', async (t) => {
    const scene = SCENES[name];
    const f = h.actor(t, { stage: scene.stage, at: scene.at, items: scene.items?.() ?? [], attributes: scene.attributes ?? {} });
    const expected = encodePlayJingle(id, lengthMs);
    const packets = [];
    const session = f.player.getSession();
    const send = session.sendClientPacket.bind(session);
    session.sendClientPacket = (packet, ...args) => {
      if (packet[0] === expected[0]) packets.push(Buffer.from(packet));
      return send(packet, ...args);
    };
    await scene.start(f);
    assert.deepEqual(packets, [expected]);
  });
}

for (const mode of MODES) {
  test(`a door's scene leaves the player's own song on in ${mode} mode`, async (t) => {
    const scene = SCENES['the north door'];
    const f = h.actor(t, { stage: scene.stage, at: scene.at, items: scene.items?.() ?? [], attributes: scene.attributes ?? {} });
    const check = ownSong(f.player, mode);
    await scene.start(f);
    h.ticks(f, 5);
    check(125);
  });
}
