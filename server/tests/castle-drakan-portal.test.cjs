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
  await h.setup([[3161, 7710], [2633, 7827], [2527, 7838], [2559, 7820], [3168, 7857], [3169, 7711], [3591, 3358]], { definitions: true });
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

const click = (f, id, x, y) => h.dispatch(f, { type: "object_option", id, x, y, clickType: 1 });
const minimap = (f, start) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === MINIMAP).map((c) => [c.tick - start, c.args[1]]);

test("after the quest the portal in the courtyard leads back to the castle's lobby", async (t) => {
  const f = h.actor(t, { at: [2527, 7838, 0], stage: 110 });
  h.ticks(f, 3);
  await click(f, 61223, 2526, 7837);
  h.ticks(f, 5);
  assert.equal(at(f), LOBBY.join());
  assert.equal(f.calls.filter((c) => c.name === "sendSubInterface" && c.args[1] === SWIRL).length, 1);
  await f.connection.dispatch([{ type: "move", worldX: 3165, worldY: 7711, modifierFlags: 0, run: false }]);
  h.ticks(f, 4);
  assert.notEqual(at(f), LOBBY.join(), "they can walk");
});

// rsprox 4269: the front door at tick 60 and the gates at tick 91, by a player who had finished the quest.
test("after the quest the castle's gates in Darkmeyer and its front door lead to each other, as recorded", async (t) => {
  const FADE = 174;
  for (const [from, id, x, y, to, back] of [
    [[3591, 3358, 0], 39312, 3590, 3356, "3169,7711,0", 1],
    [[3169, 7711, 0], 61211, 3170, 7710, "3591,3358,0", 2],
  ]) {
    const f = h.actor(t, { at: from, stage: 110 });
    h.ticks(f, 3);
    await click(f, id, x, y);
    for (let tick = 0; tick < 12 && at(f) !== to; tick++) h.tick(f);
    assert.equal(at(f), to, String(id));
    h.ticks(f, 6);
    const start = f.calls.find((c) => c.name === "sendSubInterface" && c.args[1] === FADE)?.tick;
    assert.deepEqual(minimap(f, start), [[1, 2], [2 + back, 0]], `${id}: the minimap goes a tick after the fade starts`);

    const during = h.actor(t, { at: from, stage: 50 });
    h.ticks(during, 3);
    await click(during, id, x, y);
    h.ticks(during, 8);
    assert.equal(at(during), from.join(), `${id}: until the quest is done the way is the quest's`);
  }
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

// The Wiki: "If you didn't already unlock the Castle Drakan teleport, you must return the same way you originally entered ...
// Follow this path all the way to the red portal; then, pray to the shrine to unlock the Castle Drakan teleport."
test("a player who never prayed at the shrine gets back through the portal on foot, and can still pray", async (t) => {
  const unprayed = { [`${Q}castle-shrine-prayed`]: undefined };
  // As the stairs from the refinery leave them (handleCastleLobbyStairs): the portal is there from native step 66.
  const first = actor(t, 30, { ...unprayed, [`${Q}castle-native-stage`]: 66, "the-blood-moon-rises:refinery-progress": { started: true, phase: "escaped", killed: [] } });
  h.PM.emitPlayerLogin({ player: first.player, username: first.player.getUsername() });
  await enter(first);
  assert.equal(h.stage(first), 40, "the castle's chapter starts");

  const hunt = { nativeStage: 88, drawbridgeRepaired: true };
  const back = actor(t, 50, { ...unprayed, [`${Q}blood-hunt`]: hunt });
  await enter(back);
  h.ticks(back, 5);
  assert.equal(at(back), GROUP);

  for (const stage of [30, 50, 60, 110]) {
    const f = actor(t, stage, unprayed);
    h.ticks(f, 3);
    const object = h.core.MapObjects.getObjectsAt(new h.core.Location(3168, 7707, 0), null).find((o) => o.getId() === 61225);
    const event = { player: f.player, object, objectId: 61225, definition: h.core.ObjectDefinition.forPlayer(61225, f.player),
      location: { x: 3168, y: 7707, z: 0 }, option: "pray-to", clickType: 1, handled: false };
    h.PM.emitObjectInteraction(event);
    assert.equal(event.handled, true, `stage ${stage}`);
    assert.equal(f.player.getAttribute(`${Q}castle-shrine-prayed`), true, `stage ${stage}`);
    assert.equal(h.shown(f)?.text,
      "You pray to the odd shrine, and a strange sensation washes over you. You feel that your Drakan's Medallion can now bring you back here.",
      `stage ${stage}: the recorded mesbox, not a plain message`);
    assert.equal(f.player.getPacketSender().getVarbit(15470), 1, `stage ${stage}`);
    assert.ok(f.calls.some((c) => c.name === "sendSoundEffect" && c.args[0] === 2655), `stage ${stage}: synth 2655 with the box`);
  }
});

test("before the refinery the portal does nothing", async (t) => {
  const f = h.actor(t, { at: LOBBY, stage: 30 });
  await enter(f);
  h.ticks(f, 5);
  assert.equal(at(f), LOBBY.join());
});
