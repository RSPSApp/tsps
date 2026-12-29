// One save, real packet dispatch. Travel between distant locations and lethal damage are fixtures.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { setup, AT, NPC, ITEM, sender, slot, count, bits, move, mine, login, until, press, click, useOnLoc } = require("./helpers/regicide-exits.cjs");
const stops = {
  ...AT, well: [2009, 4713, 1], caveExit: [2313, 9623, 0], lord: [2206, 3252, 0],
  tracker: [2243, 3150, 0], camp: [2188, 3165, 0], chemist: [2935, 3207, 0],
};
before(async () => {
  await setup();
  for (const [x, y] of Object.values(stops)) h.core.RegionManager.loadMapFiles(x, y);
});
after(() => h.teardown());

test("one player completes Regicide with no repeated guard or dialogue clicks", async (t) => {
  const f = h.actor(t, { stage: 0, at: stops.road, done: ["underground_pass"],
    items: [3216, 3211, 1931, 233, 3224, 3228, 590, ...Array(13).fill(453)] });
  for (const skill of ["AGILITY", "CRAFTING", "HITPOINTS", "ATTACK", "STRENGTH"]) {
    f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 85);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill[skill], 85, false);
  }
  const arrive = (where) => { move(f, stops[where]); h.ticks(f, 2); };
  const next = (stage) => assert.equal(h.stage(f), stage, `expected stage ${stage}, last line ${f.said.at(-1)?.text}`);
  const close = async () => { await f.connection.dispatch([{ type: "interface_close" }]); h.ticks(f, 3); };
  const finish = async (...choices) => {
    for (let i = 0, idle = 0; i < 200 && idle < 8; ++i) {
      const line = h.shown(f);
      if (f.player.getInterfaceId() === 463) { await close(); continue; }
      if (!line) { idle++; h.tick(f); continue; }
      idle = 0;
      if (line.who === "menu") await h.choose(f, choices.shift());
      else await h.continueLine(f);
    }
    assert.equal(choices.length, 0);
  };
  const actors = new Map();
  const talk = async (where, id, ...choices) => {
    arrive(where);
    const [x, y, z] = stops[where];
    if (!actors.has(id)) actors.set(id, h.spawn(f, id, [x - 1, y, z]));
    await h.talk(f, actors.get(id));
    assert.ok(h.shown(f), `NPC ${id} at stage ${h.stage(f)}`);
    await finish(...choices);
  };
  login(f);
  until(f, () => h.shown(f), 1250);
  await finish();
  next(1);
  await talk("lathas", NPC.LATHAS, "I assume you have a plan?", "Yes.");
  next(2);
  arrive("well");
  await click(f, [4004, 2008, 4711]);
  h.ticks(f, 8);
  await finish();
  assert.ok(bits(f) & 2);
  arrive("caveExit");
  await click(f, [4007, 2312, 9623]);
  until(f, () => h.shown(f));
  await h.continueLine(f);
  until(f, () => h.shown(f)?.npcId === NPC.IDRIS, 50);
  await finish();
  next(3);
  await talk("lord", 638);
  next(4);
  await talk("tracker", 889);
  next(5);
  await talk("lord", 638);
  assert.equal(count(f, 3208), 1);
  await talk("tracker", 889);
  next(6);
  arrive("footprints");
  await click(f, [2004, 2241, 3150]);
  await finish();
  next(7);
  await talk("tracker", 889);
  next(8);
  arrive("forest");
  await click(f, [3937, 2232, 3148]);
  until(f, () => mine(f, NPC.FOREST_GUARD).length);
  const [guard] = mine(f, NPC.FOREST_GUARD);
  await h.dispatch(f, { type: "npc_option", index: guard.getIndex(), clickType: 2 });
  guard.getCombat().addDamage(f.player, guard.getHitpoints());
  guard.setHitpoints(0);
  h.ticks(f, 12);
  next(9);
  arrive("camp");
  await click(f, [3999, 2187, 3163]);
  h.ticks(f, 10);
  next(10);
  await talk("lord", 638);
  next(11);
  assert.equal(count(f, ITEM.BOOK), 1);
  arrive("swamp");
  await useOnLoc(f, ITEM.BARREL, [3975, 2263, 3127]);
  await finish();
  await click(f, [3963, 2261, 3130]);
  await finish();
  arrive("furnace");
  await useOnLoc(f, ITEM.LIMESTONE, [24009, 2976, 3368]);
  h.ticks(f, 8);
  const mix = async (a, b) => {
    assert.ok(slot(f, a) >= 0 && slot(f, b) >= 0, `${a} with ${b}`);
    await h.dispatch(f, { type: "inventory_use_on", itemId: a, slot: slot(f, a), target: { kind: "inventory", slot: slot(f, b) } });
    h.ticks(f, 3);
  };
  await mix(233, 3213);
  await mix(233, 3209);
  arrive("still");
  await useOnLoc(f, ITEM.TAR, [4026, 2927, 3212]);
  until(f, () => f.player.getInterfaceId() === 286);
  const button = (child) => press(f, (286 << 16) | child);
  const dial = (id) => sender(f).varps.get(id);
  await button(131);
  await button(131);
  until(f, () => (dial(331) & 0x1fff) >= 256);
  await button(129);
  for (let i = 0; i < 400 && dial(330) !== 26; i++) {
    if (Math.log2((dial(331) >>> 13) & 0x1fff) <= 5 && i % 8 === 0) await button(119);
    h.tick(f);
  }
  assert.equal(dial(330), 26);
  await button(167);
  await finish();
  await mix(3214, 3221);
  await mix(3215, 3223);
  await mix(3224, 3218);
  arrive("catapult");
  const lazy = h.spawn(f, NPC.LAZY_GUARD, [2182, 3188, 0]);
  await h.dispatch(f, { type: "inventory_use_on", slot: slot(f, ITEM.RABBIT), itemId: ITEM.RABBIT, target: { kind: "npc", id: lazy.getIndex() } });
  await finish();
  assert.ok(bits(f) & 8);
  await useOnLoc(f, ITEM.FUSED, [3978, 2184, 3183]);
  h.ticks(f, 65);
  next(12);
  await talk("lord", 638);
  next(13);
  arrive("road");
  await h.dispatch(f, { type: "move", worldX: 2599, worldY: 3297, modifierFlags: 0, run: false });
  until(f, () => h.shown(f)?.npcId === NPC.ARIANWYN);
  await finish();
  next(14);
  await talk("lathas", NPC.LATHAS);
  next(15);
  assert.equal(count(f, ITEM.COINS), 15000);
  assert.equal(f.player.getInterfaceId(), 153);
});
