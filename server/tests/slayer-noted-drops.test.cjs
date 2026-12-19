// Run after `yarn build`: node --test tests/slayer-noted-drops.test.cjs
// Duly Noted (Wiki, Slayer Rewards 15419203, Mithril dragon 15351490): mithril dragons killed on assignment drop their
// bars noted. Real plugins, the real death task and the real drop tables.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");

const AT = [1779, 5344, 1];
const MITHRIL_DRAGONS = [2919, 8089], STEEL_DRAGON = 274;
const MITHRIL_BAR = 2359, NOTED_MITHRIL_BAR = 2360, STEEL_BAR = 2353, DRAGON_BONES = 536;
const DURADEL = "Duradel";
let core, Data;

before(async () => {
  await h.setup([AT]);
  core = h.core;
  Data = require("../plugins/skills/slayer/Data.Slayer");
});
after(() => h.teardown());

/** A player with this task, or none, and the Duly Noted unlock unless `unlock` is false. */
function slayer(t, task, { unlock = true, count = 10 } = {}) {
  const f = h.actor(t, { at: AT, done: [] });
  const sender = f.player.getPacketSender();
  const { CacheDefinitions } = core;
  const bit = [...Data.get().unlocks.values()].find(({ name }) => name === "Duly Noted").bit;
  if (unlock) sender.sendConfig(CacheDefinitions.getVarpId(`slayer_rewards_unlocks${bit >> 5 || ""}`), 1 << (bit & 31));
  if (task) {
    const { id } = [...Data.get().taskById.values()].find(({ displayName }) => displayName === task);
    sender.sendVarbit(CacheDefinitions.getVarbitId("slayer_master"), Data.masterForNpcName(DURADEL).id);
    sender.sendConfig(CacheDefinitions.getVarpId("slayer_target"), id);
    sender.sendConfig(CacheDefinitions.getVarpId("slayer_count"), count);
    sender.sendConfig(CacheDefinitions.getVarpId("slayer_count_original"), 10);
  }
  f.left = () => sender.getVarp(CacheDefinitions.getVarpId("slayer_count"));
  return f;
}

/** Kills the NPC and returns its drops as item ids to amounts. */
function kill(t, f, id) {
  const drops = {};
  const place = t.mock.method(core.ItemOnGroundManager, "registerLocation", (player, item) => {
    drops[item.getId()] = (drops[item.getId()] ?? 0) + item.getAmount();
  });
  const npc = h.spawn(f, id, [AT[0] + 2, AT[1], AT[2]]);
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  core.TaskManager.submit(new NPCDeathTask(npc));
  h.ticks(f, 10);
  place.mock.restore();
  return drops;
}
const NOTED = [undefined, 3], UNNOTED = [3, undefined];
const bars = (drops) => [drops[MITHRIL_BAR], drops[NOTED_MITHRIL_BAR]];

test("a mithril dragon on a mithril or metal dragon assignment drops noted bars", (t) => {
  for (const task of ["Mithril Dragons", "Metal Dragons"]) {
    for (const id of MITHRIL_DRAGONS) {
      const drops = kill(t, slayer(t, task), id);
      assert.deepEqual(bars(drops), NOTED, `${task}, ${id}`);
      assert.equal(drops[DRAGON_BONES], 1, "the bones stay as they are");
    }
  }
});

test("the kill that ends the task is still on assignment", (t) => {
  const f = slayer(t, "Mithril Dragons", { count: 1 });
  assert.deepEqual(bars(kill(t, f, MITHRIL_DRAGONS[0])), NOTED);
  assert.equal(f.left(), 0);
});

test("the bars stay unnoted without the unlock or the assignment", (t) => {
  const cases = {
    "no unlock": slayer(t, "Mithril Dragons", { unlock: false }),
    "no task": slayer(t, null),
    "another task": slayer(t, "Abyssal Demons"),
  };
  for (const [label, f] of Object.entries(cases)) {
    assert.deepEqual(bars(kill(t, f, MITHRIL_DRAGONS[0])), UNNOTED, label);
  }
  const relic = slayer(t, null);
  h.PM.createApi("DulyNotedTest").onCustomEvent("slayer:always-on-task", (request) => { if (request.player === relic.player) request.onTask = true; });
  assert.deepEqual(bars(kill(t, relic, MITHRIL_DRAGONS[0])), UNNOTED, "counted as on task without an assignment");
});

test("other metal dragons keep their own bars", (t) => {
  const drops = kill(t, slayer(t, "Metal Dragons"), STEEL_DRAGON);
  assert.ok(drops[STEEL_BAR] > 0);
  assert.equal(drops[STEEL_BAR + 1], undefined);
});
