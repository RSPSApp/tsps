// Run after `yarn build`: node --test tests/disembark-lowers-sails.test.cjs
//
// Disembark clicked under way lowers the sails at once, whether the player goes ashore or is refused for
// their level (rsprox 235/3837 t8996 and t9435: the box, move mode 2 to 0, the sail button off, sound
// 10833, the helm kept). A boat too far off sails on (936 t17375, 989 t293). A real player in a headless
// world (helpers/scenario.cjs) clicks as the client does.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const { BoatMoveMode } = require("../dist/game/content/sailing/Boat");
const { setSailMode } = require("../plugins/skills/sailing/Helm.Sailing");
const { content } = require("../plugins/skills/sailing/SailingContent.Sailing");

const MOORING_LOC = 59880; // sailing_mooring_tear_of_the_soul
const MOVE_MODE = 19175;
const SAIL_BUTTON = 19174;
const SAILS_UNSET_FULL = 10833;
const REFUSED = "You need a Sailing level of 61 to disembark here.";
const tear = () => content().docks.find((dock) => dock.id === "tear_of_the_soul");

/** A player at the helm of their raft beside the Tear of the Soul, under full sail; `log` is what the client is sent. */
async function underSail(t, sailing, mode = "full") {
  const s = await scenario(t, { at: [2757, 3973], skills: { sailing } });
  const { player } = s, log = [];
  Sailing.giveBoat(player, "raft", "the_graveyard");
  Sailing.board(player, "the_graveyard");
  const boat = Sailing.instanceAboard(player);
  t.after(() => { if (Sailing.instanceAboard(player)) Sailing.disembark(player, "the_graveyard"); });
  const place = (tiles = 0) => Object.assign(boat, { fineX: tear().mooring.fineX - tiles * 128, fineY: tear().mooring.fineY });
  const click = async (x, y, id, option) => {
    const run = await s.run(async (sdk) => {
      sdk.client.write.interactLoc(x, y, id, option);
      await sdk.client.actions.waitForTicks(4);
    });
    assert.equal(run.reached, true, run.why);
  };
  place();
  await s.run((sdk) => sdk.client.actions.waitForTicks(2));
  const helm = BoatManager.getSpec(boat).locs.find((loc) => loc.helm);
  await click(boat.deckBaseX + helm.x, boat.deckBaseY + helm.y, helm.id, "Navigate");
  assert.equal(boat.helmPlayerId, player.getIndex(), "at the helm");
  setSailMode(player, boat, mode);
  place();
  const sender = player.getPacketSender();
  for (const name of ["sendVarbit", "sendSoundEffect", "sendTypedMessage"]) {
    const send = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { log.push([name, args[0], args[1]]); return send(...args); });
  }
  const { gangplank } = tear();
  return {
    player, boat, place,
    disembark: () => click(gangplank.x, gangplank.y, MOORING_LOC, "Disembark"),
    varbits: (id) => log.filter(([name, varbit]) => name === "sendVarbit" && varbit === id).map(([, , value]) => value),
    sounds: () => log.filter(([name]) => name === "sendSoundEffect").map(([, id]) => id),
    lines: () => log.filter(([name]) => name === "sendTypedMessage").map(([, , text]) => text),
  };
}

test("refused for the level, the sails come down with their sound and the helm is kept", async (t) => {
  const f = await underSail(t, 60);
  await f.disembark();
  assert.deepEqual(f.lines(), [REFUSED]);
  assert.deepEqual(f.varbits(MOVE_MODE), [0]);
  assert.deepEqual(f.varbits(SAIL_BUTTON), [0]);
  assert.deepEqual(f.sounds(), [SAILS_UNSET_FULL]);
  assert.equal(f.boat.moveMode, BoatMoveMode.Stopped);
  assert.ok(Sailing.instanceAboard(f.player) === f.boat, "still aboard");
  assert.equal(f.boat.helmPlayerId, f.player.getIndex(), "still at the helm");
  await f.disembark();
  assert.deepEqual(f.lines(), [REFUSED, REFUSED]);
  assert.deepEqual(f.sounds(), [SAILS_UNSET_FULL], "a boat at rest is refused in silence");
});

test("allowed ashore, the sails come down on the click too", async (t) => {
  const f = await underSail(t, 61);
  await f.disembark();
  assert.deepEqual(f.lines(), ["You dock the boat at the Tear of the Soul and disembark."]);
  assert.equal(f.varbits(MOVE_MODE)[0], 0);
  assert.equal(f.sounds()[0], SAILS_UNSET_FULL);
  assert.equal(Sailing.instanceAboard(f.player), undefined);
});

test("too far off, the boat sails on", async (t) => {
  const f = await underSail(t, 60);
  f.place(40);
  await f.disembark();
  assert.deepEqual(f.lines(), ["The boat isn't close enough for you to be able to disembark here."]);
  assert.deepEqual(f.sounds(), []);
  assert.equal(f.boat.moveMode, BoatMoveMode.Full);
});
