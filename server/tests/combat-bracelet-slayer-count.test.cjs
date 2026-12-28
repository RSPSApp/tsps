// Run after `yarn build`: node --test tests/combat-bracelet-slayer-count.test.cjs
// Wiki (Combat bracelet): a charged one tells its wearer the Slayer task count every 10 kills. Recorded on rsprox.com:
// 9fea59ec00954c7b9f854a9521545510 t2877 (80 left, a combat bracelet(4) worn), then 70 to 10.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AT = [1779, 5344, 1];
const MITHRIL_DRAGON = 2919;
let core, Data, Tasks;

before(async () => {
  await h.setup([AT]);
  core = h.core;
  Data = require("../plugins/skills/slayer/Data.Slayer");
  Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
});
after(() => h.teardown());

/** The reminder lines (at once, and after another tick) of one kill with `count` left and `bracelet` worn. */
function kill(t, count, bracelet) {
  const f = h.actor(t, { at: AT, done: [] });
  const { player } = f;
  const { CacheDefinitions, Equipment, Item } = core;
  const sender = player.getPacketSender();
  const { id } = [...Data.get().taskById.values()].find(({ displayName }) => displayName === "Mithril Dragons");
  sender.sendVarbit(CacheDefinitions.getVarbitId("slayer_master"), Data.masterForNpcName("Duradel").id);
  sender.sendConfig(CacheDefinitions.getVarpId("slayer_target"), id);
  sender.sendConfig(CacheDefinitions.getVarpId("slayer_count"), count);
  sender.sendConfig(CacheDefinitions.getVarpId("slayer_count_original"), 82);
  if (bracelet) player.getEquipment().setItem(Equipment.HANDS_SLOT, new Item(bracelet, 1));
  const said = [];
  t.mock.method(player, "sendMessage", (text) => { if (text.startsWith("You still need")) said.push(text); return player; });
  const npc = h.spawn(f, MITHRIL_DRAGON, [AT[0] + 2, AT[1], AT[2]]);
  Tasks.npcKilled({ killer: player, npc, npcId: MITHRIL_DRAGON });
  assert.equal(sender.getVarp(CacheDefinitions.getVarpId("slayer_count")), count - 1);
  const atOnce = [...said];
  h.ticks(f, 1);
  return { atOnce, said };
}

const reminder = (left) => [`You still need to kill ${left} monsters to complete your current Slayer assignment.`];

test("a charged combat bracelet tells the count at every ten, as the count changes", (t) => {
  const { COMBAT_BRACELET_4_, COMBAT_BRACELET_1_ } = core.ItemIdentifiers;
  assert.deepEqual(kill(t, 81, COMBAT_BRACELET_4_), { atOnce: reminder(80), said: reminder(80) });
  assert.deepEqual(kill(t, 11, COMBAT_BRACELET_1_).said, reminder(10));
  assert.deepEqual(kill(t, 80, COMBAT_BRACELET_4_).said, [], "79 left");
  assert.deepEqual(kill(t, 1, COMBAT_BRACELET_4_).said, [], "the last kill only completes the task");
});

test("an uncharged bracelet or bare hands say nothing", (t) => {
  assert.deepEqual(kill(t, 81, core.ItemIdentifiers.COMBAT_BRACELET).said, []);
  assert.deepEqual(kill(t, 81).said, []);
});
