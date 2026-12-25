// Run after `yarn build`: node --test tests/fairytale-ii-progress.test.cjs
//
// Fairytale II's varbits against the public recordings named in fairytale-ii-harness.cjs: their values, their order in a tick and their ticks.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, ATTR, CERTIFICATE, setup, watchHooks, enter, npc, talkTo, bringUp, until, ticksUntil, id, varbit, of, at } = require("./fairytale-ii-harness.cjs");

let core;
before(async () => { await setup(); core = h.core; });
watchHooks(before, after);

const LEAVE = { place: "godfather", stage: 30, attributes: CERTIFICATE, open: talkTo("FAIRY_GODFATHER_2", "godfather"),
  picks: ["Where is the Fairy Queen?", "Where could she have been taken to?", "Yes, okay."], shows: "Yes, okay." };
const QUEEN = { place: "queen", stage: 80, attributes: { [ATTR.woke]: 1 }, open: talkTo("FAIRY_QUEEN_2", "queen"), shows: "The Fairy Queen gives you an XP lamp." };

test("the Godfather's \"Yes, okay.\": 2328, 2329 and 40 as his answer shows (31ae t10025-10099)", async (t) => {
  const f = await bringUp(t, LEAVE);
  assert.equal(h.stage(f), 30);
  f.varbits.length = 0;
  await h.continueLine(f);
  assert.ok(h.shown(f).text.startsWith("Good. Now-a yous talk-a to da co-ordinator."));
  assert.deepEqual(f.varbits.map(([, key, value]) => [key, value]).filter(([key]) => [2326, 2328, 2329].includes(key)), [[2328, 1], [2329, 2], [2326, 40]]);
});

test("the Fairy chef's answer sets 2337 to 2, not the box before it (31ae t9792-9800)", async (t) => {
  const f = enter(t, { place: "chef", stage: 30, attributes: CERTIFICATE, items: ["NUFFS_CERTIFICATE"] });
  const chef = npc(f, "FAIRY_CHEF", "chef");
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: chef.getIndex(), itemId: id("NUFFS_CERTIFICATE"), slot: 0, widgetId: core.Inventory.INTERFACE_ID << 16 }]);
  await until(f, "Do you know what these strange marks mean?");
  assert.equal(varbit(f, 2337), 0);
  await h.continueLine(f);
  assert.ok(h.shown(f).text.startsWith("Sorry dearie, no, but I have seen a sign"));
  assert.equal(varbit(f, 2337), 2);
});

test("the reward: 90, then 2335 (babf t28212)", async (t) => {
  const f = await bringUp(t, QUEEN);
  assert.deepEqual(f.varbits.map(([, key, value]) => [key, value]).filter(([key]) => [2326, 2335].includes(key)), [[2326, 90], [2335, 1]]);
});

test("the end of Martin's first talk: 2333, then 5 (31ae t8823)", async (t) => {
  const f = await bringUp(t, { place: "martin", open: talkTo("MARTIN_THE_MASTER_GARDENER", "martin"), picks: ["Ask about the quest."], shows: "Great! I'll see you soon then." });
  await h.continueLine(f);
  assert.deepEqual(f.varbits.map(([, key, value]) => [key, value]).filter(([key]) => [2326, 2333].includes(key)), [[2333, 1], [2326, 5]]);
});

test("the start: 1807, 2332, 20 and then 2327 (31ae t9543)", async (t) => {
  const f = await bringUp(t, { place: "martin", stage: 10, open: talkTo("MARTIN_THE_MASTER_GARDENER", "martin"), picks: ["Ask about the quest."], shows: "Yes.|No." });
  f.varbits.length = 0;
  await h.choose(f, "Yes.");
  assert.deepEqual(f.varbits.map(([, key, value]) => [key, value]).filter(([key]) => [1807, 2332, 2326, 2327].includes(key)),
    [[1807, 2], [2332, 1], [2326, 20], [2327, 1]]);
});

const DIALS = { A: 0, D: 1, C: 2, B: 3 };
/** Sets the dials and confirms, as the ring's own window does. */
async function dial(f, code, [x, y] = PLACES_RING) {
  const { player } = f, sender = player.getPacketSender();
  const id = x === 2412 ? 29560 : 29495;
  await h.dispatch(f, { type: "object_option", id, x, y, clickType: core.CacheDefinitions.getObject(id).actions.indexOf("Configure") + 1 });
  ticksUntil(f, () => player.getInterfaceId() === 398, "the dials", 12);
  [[3985, DIALS[code[0]]], [3986, { I: 0, L: 1, K: 2, J: 3 }[code[1]]], [3987, { P: 0, S: 1, R: 2, Q: 3 }[code[2]]]].forEach(([key, value]) => sender.sendVarbit(key, value));
  f.varbits.length = 0;
  await f.connection.dispatch([{ type: "widget_action", groupId: 398, childId: 26, widgetId: (398 << 16) | 26, buttonNum: 1 }]);
  f.start = f.tick;
}
const PLACES_RING = [2412, 4434];

test("a ring trip: 2331 as the way to the Goraks sets off, and 100 with the first trip after the quest (e409 t5661-5665, df2b t1283-1287)", async (t) => {
  const go = async (stage, code) => {
    const f = enter(t, { place: "ring", stage, at: [2412, 4434, 0], attributes: { [ATTR.woke]: 1 } });
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id("DRAMEN_STAFF"), 1));
    await dial(f, code);
    ticksUntil(f, () => f.varbits.some(([, key]) => [2326, 2331].includes(key)) || at(f)[1] !== 4434, "something", 10);
    const seen = f.varbits.filter(([, key]) => [2326, 2331].includes(key)).map(([, key, value]) => [key, value]);
    assert.deepEqual(at(f), [2412, 4434, 0], "before the landing");
    ticksUntil(f, () => at(f)[1] !== 4434, "the landing", 10);
    return [f, seen];
  };
  const [goraks, seen] = await go(70, "DIR");
  assert.deepEqual([seen, varbit(goraks, 2331)], [[[2331, 1]], 1]);
  const [done, after] = await go(90, "AIR".replace("AIR", "BKP"));
  assert.deepEqual([after, h.stage(done), h.quest().isComplete(done.player)], [[[2326, 100]], 100, true]);
});

test("after the quest: 2332 stays 1, 2327 2, 2329 2, 1807 2 and 1808 1, as every finished account's login has them", (t) => {
  for (const stage of [90, 100]) {
    const f = enter(t, { stage, attributes: { ...CERTIFICATE, [ATTR.sign]: 1, [ATTR.gorak]: 1, [ATTR.planes]: 2, [ATTR.chef]: 1 } });
    assert.deepEqual([2326, 2327, 2328, 2329, 2331, 2332, 2333, 2335, 2336, 2337, 2338, 2339, 2382, 1807, 1808].map((key) => varbit(f, key)),
      [stage, 2, 1, 2, 1, 1, 1, 1, 1, 2, 4, 1, 1, 2, 1]);
  }
});

test("only a departure counts, never DJQ, the current ring or an invalid combination", async (t) => {
  const departures = [], emit = h.PM.emitCustomEvent;
  t.mock.method(h.PM, "emitCustomEvent", function (name, payload) {
    if (name === "fairy-rings:departing") departures.push(payload.code);
    return emit.call(this, name, payload);
  });
  for (const code of ["DJQ", "AIR", "AIP", "BKP"]) {
    const tile = [2700, 3247, 0];
    const f = enter(t, { stage: 90, at: tile, attributes: { [ATTR.woke]: 1 } });
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id("DRAMEN_STAFF"), 1));
    await dial(f, code, tile);
    h.ticks(f, 9);
    if (code === "BKP") {
      assert.notDeepEqual(at(f), tile);
      assert.deepEqual([departures, h.stage(f)], [["BKP"], 100]);
    } else {
      assert.match(h.shown(f)?.text, /hardly moved at all/);
      assert.deepEqual([departures, at(f), h.stage(f)], [[], tile, 90], code);
    }
  }
});
