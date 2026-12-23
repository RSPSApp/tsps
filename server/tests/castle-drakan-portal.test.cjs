// Run after `yarn build`: node --test tests/castle-drakan-portal.test.cjs
//
// Castle Drakan's portal to Vampyrium during The Blood Moon Rises' Blood Hunt and siege, and after the quest
// (rsprox 239/4269, ticks 120-127). Real quest plugin, player, cache and map; clicks are packets. No client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PORTAL = 61214, LOBBY = [3162, 7711, 0], LANDING = "2527,7838,0", GROUP = "2633,7827,0";
const SWIRL = 634, MINIMAP = 6719;
const Q = "quest.the_blood_moon_rises.";
const seen = { [`${Q}castle-shrine-prayed`]: true, [`${Q}slepe-story`]: { refineryComplete: true } };
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3161, 7710], [2633, 7827], [2527, 7838], [2559, 7820], [3168, 7857]], { definitions: true });
});
after(() => h.teardown());

async function enter(f) {
  h.ticks(f, 3);
  await h.dispatch(f, { type: "object_option", id: PORTAL, x: 3161, y: 7710, clickType: 1 });
}
const actor = (t, stage, extra = {}) => h.actor(t, { at: LOBBY, stage, attributes: { ...seen, ...extra } });

test("after the quest the portal leads to Vampyrium, tick for tick as recorded", async (t) => {
  const f = h.actor(t, { at: LOBBY, stage: 110 });
  assert.ok(h.quest().isComplete(f.player));
  await enter(f);
  const start = f.calls.find((c) => c.name === "sendSubInterface" && c.args[1] === SWIRL)?.tick;
  assert.ok(start, "the swirl opens");
  assert.equal(at(f), LOBBY.join());
  await h.dispatch(f, { type: "object_option", id: PORTAL, x: 3161, y: 7710, clickType: 1 }); // a second click changes nothing
  assert.equal(at(f), "2559,7820,0");
  h.tick(f);
  assert.equal(at(f), LANDING);
  h.ticks(f, 3);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === MINIMAP).map((c) => [c.tick - start, c.args[1]]), [[0, 2], [3, 0]]);
  assert.equal(f.calls.filter((c) => c.name === "sendSubInterface" && c.args[1] === SWIRL).length, 1);
  await f.connection.dispatch([{ type: "move", worldX: 2527, worldY: 7835, modifierFlags: 0, run: false }]);
  h.ticks(f, 4);
  assert.notEqual(at(f), LANDING, "they can walk");
});

test("a player who left the Blood Hunt comes back to the group", async (t) => {
  for (const [stage, hunt] of [[45, { nativeStage: 86 }], [50, { nativeStage: 88, drawbridgeRepaired: true }]]) {
    const f = actor(t, stage, { [`${Q}blood-hunt`]: hunt });
    await enter(f);
    h.ticks(f, 5);
    assert.equal(at(f), GROUP, `stage ${stage}`);
    assert.equal(h.stage(f), stage);
    assert.deepEqual(f.player.getAttribute(`${Q}blood-hunt`), hunt, "the hunt's progress is kept");
  }
});

test("a player who left the first fight is back with the group, and one who left after it goes on with the story", async (t) => {
  const fight = actor(t, 50, { [`${Q}blood-hunt`]: { nativeStage: 90, drawbridgeRepaired: true } });
  await enter(fight);
  h.ticks(fight, 5);
  assert.equal(at(fight), GROUP);
  assert.equal(fight.player.getAttribute(`${Q}blood-hunt`).nativeStage, 86);

  const won = actor(t, 50, { [`${Q}blood-hunt`]: { nativeStage: 92, drawbridgeRepaired: true, firstBloodThresholdReached: true } });
  await enter(won);
  h.ticks(won, 5);
  assert.equal(h.shown(won)?.text, "Now's our chance! Let's get out of here!");
});

test("a player who left the bridge comes back inside its doors", async (t) => {
  const bridge = actor(t, 70, { [`${Q}siege-defence`]: { phase: "bridge", integrity: 80, shots: 2 } });
  await enter(bridge);
  h.ticks(bridge, 2);
  assert.equal(at(bridge), "3168,7859,1");
});

test("before the refinery the portal does nothing", async (t) => {
  const f = h.actor(t, { at: LOBBY, stage: 30 });
  await enter(f);
  h.ticks(f, 5);
  assert.equal(at(f), LOBBY.join());
});
