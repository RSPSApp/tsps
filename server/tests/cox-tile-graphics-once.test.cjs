// Run after `yarn build`: node --test tests/cox-tile-graphics-once.test.cjs
// A graphic on a tile reaches each raider once, however many they are: in the public rsprox recording 234/00820
// of the Chambers 13 of 14,671 tile graphics come twice on one tick; each used to come once for every raider.
const cox = require("./helpers/cox-party.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const GFX = 1447;

before(() => cox.start());

test("three raiders each see a tile's graphic once, and one too far away not at all", async (t) => {
  const { clients } = await cox.party(t, 3);
  const players = clients.map(({ player }) => player);
  const { Location } = cox.core;
  const at = players[0].getLocation();
  const seen = players.map((player) => {
    const calls = [];
    const sender = player.getPacketSender();
    t.mock.method(sender, "sendGraphic", (graphic, location) => { calls.push([graphic.getId?.() ?? graphic.id, location.getX(), location.getY()]); return sender; });
    return calls;
  });
  for (const player of players) player.setLocation(at.clone());
  cox.Shared.graphicAt(players, GFX, at);
  for (const calls of seen) assert.deepEqual(calls, [[GFX, at.getX(), at.getY()]]);
  const far = new Location(at.getX() + 60, at.getY(), at.getZ());
  cox.Shared.graphicAt(players, GFX, far);
  for (const calls of seen) assert.equal(calls.length, 1, "out of view");
  // The callers name who is in the room: a raider a few tiles off in the next one sees it too.
  players[2].setLocation(new Location(at.getX() + 3, at.getY(), at.getZ()));
  cox.Shared.graphicAt(players.slice(0, 2), GFX, at);
  for (const calls of seen) assert.equal(calls.length, 2, "once more for each of the three");
  cox.Shared.graphicAt([], GFX, at);
});
