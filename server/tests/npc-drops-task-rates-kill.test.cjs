// Run after `yarn build`: node --test tests/npc-drops-task-rates-kill.test.cjs
// The on-task drop rates (npc-drops-task-rates.test.cjs has every row) through whole kills: real plugins, the real Slayer
// task, the real death task and the real drop tables.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");

const AT = [1779, 5344, 1];
const BASILISK_KNIGHT = 9293, BASILISK_JAW = 24268;
const LAVA_STRYKEWYRM = 15500, DRAGON_METAL_SHEET = 31996;
const ARAXYTE = 11176, ARANEA_BOOTS = 29806;
let core, Data;

before(async () => {
  await h.setup([AT]);
  core = h.core;
  Data = require("../plugins/skills/slayer/Data.Slayer");
});
after(() => h.teardown());

function slayer(t, task, count = 10) {
  const f = h.actor(t, { at: AT, done: [] });
  const sender = f.player.getPacketSender();
  const { CacheDefinitions } = core;
  if (task) {
    const { id } = [...Data.get().taskById.values()].find(({ displayName }) => displayName === task);
    sender.sendVarbit(CacheDefinitions.getVarbitId("slayer_master"), Data.masterForNpcName("Duradel").id);
    sender.sendConfig(CacheDefinitions.getVarpId("slayer_target"), id);
    sender.sendConfig(CacheDefinitions.getVarpId("slayer_count"), count);
    sender.sendConfig(CacheDefinitions.getVarpId("slayer_count_original"), 10);
  }
  f.left = () => sender.getVarp(CacheDefinitions.getVarpId("slayer_count"));
  return f;
}

/** Whether the NPC's kill drops the item when every roll comes out at `value`. */
function drops(t, f, id, item, value) {
  const dropped = new Set();
  const place = t.mock.method(core.ItemOnGroundManager, "registerLocation", (_player, drop) => dropped.add(drop.getId()));
  const npc = h.spawn(f, id, [AT[0] + 2, AT[1], AT[2]]);
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  const random = t.mock.method(Math, "random", () => value);
  try {
    core.TaskManager.submit(new NPCDeathTask(npc));
    h.ticks(f, 10);
  } finally {
    random.mock.restore();
    place.mock.restore();
  }
  assert.ok(dropped.size > 0, "the kill dropped its loot");
  return dropped.has(item);
}

// Each roll lies between the two rates: 1/1,000 and 1/5,000, 1/45 and 1/115, 1/800 and 1/2,000.
for (const [label, task, id, item, value] of [
  ["a basilisk knight's jaw on a basilisk task", "Basilisks", BASILISK_KNIGHT, BASILISK_JAW, 1 / 2500],
  ["a lava strykewyrm's metal sheet on a wyrm task", "Wyrms", LAVA_STRYKEWYRM, DRAGON_METAL_SHEET, 1 / 80],
  ["an araxyte's aranea boots on a spider task", "Spiders", ARAXYTE, ARANEA_BOOTS, 1 / 1400],
]) {
  test(`${label} has the on-task rate, and not without the task`, (t) => {
    assert.equal(drops(t, slayer(t, task), id, item, value), true, task);
    assert.equal(drops(t, slayer(t, null), id, item, value), false, "no task");
    assert.equal(drops(t, slayer(t, "Abyssal Demons"), id, item, value), false, "another task");
  });
}

test("the kill that ends the task still has the on-task rate", (t) => {
  const f = slayer(t, "Basilisks", 1);
  assert.equal(drops(t, f, BASILISK_KNIGHT, BASILISK_JAW, 1 / 2500), true);
  assert.equal(f.left(), 0);
});
