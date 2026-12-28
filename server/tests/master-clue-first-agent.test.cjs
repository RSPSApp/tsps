// Run after `yarn build`: node --test tests/master-clue-first-agent.test.cjs
// A master trail's first step sends its double agent (rsprox 1034 ticks 188-193: "0 steps", then the TzHaar cry;
// 3929 ticks 261-456: a clue just out of its box, then the Barrows jig). Real packets, every plugin loaded.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const EMOTES = (216 << 16) | 2;
let core, I, C, Runtime, Tiers, cry;

before(async () => {
  await h.setup([[2463, 5149]]);
  core = h.core;
  I = core.ItemIdentifiers;
  C = core.CacheDefinitions;
  Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  Tiers = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");
  cry = Runtime.data(Tiers.byName.get("master")).steps.find((step) => step.family === "emote" && step.text.startsWith("Cry in the TzHaar gem store."));
});
after(() => h.teardown());

const groupItem = (group) => {
  const { TRAIL_ITEM_GROUP_PARAM } = require("../plugins/treasuretrails/trails/Catalogue.TreasureTrails");
  return [...C.getObjNames().keys()].find((id) => C.getItem(id)?.params?.get?.(TRAIL_ITEM_GROUP_PARAM) === group);
};
/** A player on `step`, dressed for it, its trail just started. */
function actor(t, tierName, step) {
  const tier = Tiers.byName.get(tierName);
  core.RegionManager.loadMapFiles(step.location.x, step.location.y);
  const f = h.actor(t, { at: [step.location.x, step.location.y, step.location.z] });
  f.key = Runtime.metaKey(tier);
  f.player.getInventory().setItem(0, new core.Item(step.itemId, 1).setMetaValue(f.key, { version: 1, token: "first", revision: 0, completed: 0, length: 6, row: step.row }));
  for (const requirement of step.equipment) {
    if (requirement.emptySlot != null) continue;
    const id = requirement.anyOf?.[0] ?? groupItem(requirement.group);
    f.player.getEquipment().setItem(core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new core.Item(id, 1));
  }
  h.ticks(f, 5);
  t.after(() => { for (const npc of own(f)) core.World.getNpcs().remove(npc); });
  return f;
}
const own = (f) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player);
const emote = (f, slot) => h.dispatch(f, { type: "widget_action", widgetId: EMOTES, groupId: 216, childId: 2, slot, itemId: -1, buttonNum: 1 });
const state = (f) => f.player.getInventory().getItems()[0].getMetaValue(f.key);

test("a master trail's first emote sends the double agent, whose death brings Uri", async (t) => {
  const f = actor(t, "master", cry);
  await h.dispatch(f, { type: "inventory_action", slot: 0, itemId: I.CLUE_SCROLL_MASTER_, widgetId: 3214, option: "Check steps" });
  assert.equal(f.messages.at(-1).text, "You have completed 0 steps on this master clue scroll.");
  await emote(f, cry.emotes[0]);
  assert.deepEqual(own(f).map((npc) => npc.getId()), [C.getNpcId("double_agent_master")]);
  await emote(f, cry.emotes[0]);
  assert.equal(own(f).length, 1, "a second emote brings no second agent");
  const [agent] = own(f);
  agent.setHitpoints(0);
  h.PM.emitNpcDeath({ npc: agent, killer: f.player });
  assert.equal(state(f).defeated, true);
  assert.ok(own(f).some((npc) => npc.getId() === C.getNpcId("trail_master_uri")), "Uri comes on the death");
});

test("a hard trail's first emote still brings Uri with no agent (Wiki Double agent)", async (t) => {
  const hard = Tiers.byName.get("hard");
  const step = Runtime.data(hard).steps.find((entry) => entry.family === "emote" && entry.encounter && entry.equipment.every((requirement) => requirement.emptySlot == null));
  const f = actor(t, "hard", step);
  await emote(f, step.emotes[0]);
  assert.deepEqual(own(f).map((npc) => npc.getId()), [Runtime.data(hard).uri]);
});
