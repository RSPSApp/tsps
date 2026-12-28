// From server/: node --test tests/prifddinas-bells.test.cjs (after yarn build).
// The bells' sounds as recorded in rsprox_transcripts/237/01105.txt, ticks 1262-1540.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const core = PluginManager.getCoreApi();
const plugin = require('../plugins/world/PrifddinasBells.plugin.js');

function playerAt(x, y, z = 2) {
  const attributes = new Map(), sounds = [], locs = [];
  return {
    sounds, locs,
    getLocation: () => new core.Location(x, y, z),
    getPrivateArea: () => null,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => ({
      sendAreaSound: (id, sx, sy, level, loops, delay, radius) => sounds.push([id, sx, sy, level, radius]),
      sendObject: (object) => locs.push([object.getId(), object.getType(), object.getFace()]),
    }),
  };
}

function ring(t, x, y, players) {
  const events = [];
  let handler;
  t.mock.method(core.World, 'getPlayers', () => players);
  plugin.register({
    core,
    persistAttribute() {},
    onObjectInteraction: (name, options) => { handler = options.Ring; },
    emitCustomEvent: (key, event) => events.push([key, event.total]),
  });
  const object = new core.GameObject(36553, new core.Location(x, y, 2), 10, 2, null);
  assert.equal(handler({ player: players[0], objectId: 36553, object }), true);
  return events;
}

test('each bell plays its recorded note to the ringer, with the loc swapped and put back', (t) => {
  for (const [x, y, sound] of [[3280, 6128, 4176], [3309, 6099, 4143], [3309, 6065, 4192], [3280, 6037, 4189],
    [3246, 6037, 4191], [3218, 6065, 4164], [3218, 6099, 4151], [3246, 6128, 4152]]) {
    const ringer = playerAt(x + 1, y - 1);
    assert.deepEqual(ring(t, x, y, [ringer]), [['prifddinas-bell:rung', 1]]);
    assert.deepEqual(ringer.sounds, [[sound, x, y, 2, 10]]);
    assert.deepEqual(ringer.locs, [[36554, 10, 2], [36553, 10, 2]]);
  }
});

test('a player beside another bell hears the note there; one on another floor does not', (t) => {
  const ringer = playerAt(3247, 6127), across = playerAt(3280, 6038), below = playerAt(3247, 6127, 0);
  ring(t, 3246, 6128, [ringer, across, below]);
  assert.deepEqual(across.sounds, [[4152, 3280, 6037, 2, 10]]);
  assert.deepEqual(across.locs, [], 'the bell itself is out of view');
  assert.deepEqual([below.sounds, below.locs], [[], []]);
});
