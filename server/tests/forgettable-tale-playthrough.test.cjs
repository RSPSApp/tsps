// Run after `yarn build`: node --test tests/forgettable-tale-playthrough.test.cjs
//
// Forgettable Tale... from Commander Veldaban's first word to the reward, by the client's own packets: every talk, pick, item and
// loc is clicked once. A step that needs a second click fails here. Items the player would fetch are put in the pack, the way from
// place to place is a move, and the hops' and the stout's time is let pass at once.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const PATCH = 8877, PATCH_AT = [2853, 10203], FARMING = 823;
const VAT = [11670, 2917, 10194], VALVE = [23936, 2918, 10193], BARREL = [24957, 2917, 10193], BREWERY = [2916, 10193, 1];
const GREEN = 6120, YELLOW = 6119;
const START = [1863, 4956, 1];
/** The recorded and the Wiki's junctions: [the settings, the platform's box] for each platform, and the way out. */
const CHASMS = [
  { group: "forget_puzzle1", rides: [[{ a: 2, c: 1 }, [1898, 4985]], [{ a: 1, b: 2, e: 1 }, [1897, 4986]]], out: { a: 2, c: 2, f: 1, g: 1 } },
  { group: "forget_puzzle2", rides: [[{ a: 1, b: 2, e: 2 }, [1898, 4985]], [{ a: 2, c: 2, f: 1, k: 1 }, [1906, 4985]]], out: { a: 1, b: 1, d: 2, j: 1, l: 2 } },
  { group: "forget_puzzle3", rides: [[{ a: 1, b: 1, d: 2, f: 2 }, [1906, 4987]], [{ a: 2, c: 2, e: 2, g: 1, i: 1, l: 1 }, [1898, 4986]]], out: { a: 1, b: 1, d: 2, f: 1, h: 2, k: 1, n: 2, q: 2 } },
];
let I, N;
before(async () => {
  h.key = "forgettable_tale";
  await h.setup([[2826, 10214], [2913, 10221], [2853, 10203], [2919, 10165], [2917, 10194], [1861, 4955], [1888, 4982], [1913, 4965]]);
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
});
after(() => h.teardown());

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id) ?? 0;
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const amount = (f, id) => f.player.getInventory().getAmount(id);
const give = (f, ...ids) => { for (const id of ids) f.player.getInventory().add(new h.core.Item(id, 1), false); };
const goTo = (f, tile) => { f.player.moveTo(new h.core.Location(...tile)); h.ticks(f, 2); };

/** What comes over a line, or over the fade after it, just as the quest has moved on. */
const BREAKS = {
  Escape: (f) => f.connection.dispatch([{ type: "interface_close" }]),
  "another box": async (f) => { h.core.StatementDialogue.send(f.player, "Something else."); h.ticks(f, 2); await h.continueLine(f); },
  "a bank": async (f) => { f.player.getBank(0).open(); h.ticks(f, 2); await f.connection.dispatch([{ type: "interface_close" }]); },
};
/** Reads on, with `picks` for the menus, until nothing has been up for a while and the player is free. */
async function settle(f, picks = []) {
  const left = [...picks];
  f.was ??= h.stage(f);
  for (let i = 0, idle = 0; i < 900 && idle < 12; i++) {
    if (h.stage(f) !== f.was) {
      f.was = h.stage(f);
      if (f.breaks && f.was < 18) {
        await f.breaks(f);
        h.ticks(f, 2);
      }
    }
    const line = h.shown(f);
    if (line?.who === "menu") {
      const pick = left.findIndex((option) => line.text.split("|").includes(option));
      if (pick < 0) break;
      await h.choose(f, left.splice(pick, 1)[0]);
    } else if (f.player.getPacketSender().getChatboxGroupId() >= 0) await h.continueLine(f);
    else h.tick(f);
    idle = h.shown(f) || f.player.busy() || f.player.getMovementQueue().isMovementBlocked() ? 0 : idle + 1;
  }
  assert.deepEqual(left, [], `picks not asked for, at stage ${h.stage(f)}: ${JSON.stringify(f.said.slice(-4))}`);
}
async function talk(f, npc, picks) {
  await h.talk(f, npc);
  assert.ok(h.shown(f), "one click opens the talk");
  await settle(f, picks);
}
async function use(f, item, [loc, x, y]) {
  const slot = f.player.getInventory().getItems().findIndex((entry) => entry?.getId() === item);
  assert.ok(slot >= 0, `item ${item} in the pack`);
  await h.dispatch(f, { type: "item_on_object", itemId: item, slot, widgetId: 149 << 16, objectId: loc, x, y });
  h.ticks(f, 8);
  await settle(f);
}
async function click(f, id, tile, picks = []) {
  await h.clickObject(f, id, tile);
  await settle(f, picks);
}
const later = (f, ms) => { h.PM.emitCustomEvent("agent:advance-time", { player: f.player, ms, handledBy: [] }); h.ticks(f, 2); };

/** One chasm: its boxes, its two platforms and its way out. */
async function cross(f, { group, rides, out }, picks = []) {
  const uid = (name) => h.core.CacheDefinitions.getComponentId(`${group}:${name}`);
  const press = async (name) => {
    const id = uid(name);
    await f.connection.dispatch([{ type: "widget_action", widgetId: id, groupId: id >>> 16, childId: id & 0xffff, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
    h.tick(f);
  };
  const set = async (junctions) => {
    await h.clickObject(f, 8878, [1860, 4955]);
    assert.equal(f.player.getInterfaceId(), uid("ok_button") >>> 16, "the machinery opens");
    for (const [letter, value] of Object.entries(junctions)) {
      const bit = 842 + letter.charCodeAt(0) - 97;
      for (let i = 0; i < 3 && varbit(f, bit) !== value; i++) await press(`switch_${letter}`);
      assert.equal(varbit(f, bit), value, `junction ${letter}`);
    }
    await press("ok_button");
  };
  await click(f, 8879, [1862, 4954]);
  for (const [junctions, box] of rides) {
    const stones = amount(f, GREEN) + amount(f, YELLOW);
    await set(junctions);
    await click(f, 8924, [1864, 4957]);
    await click(f, 8879, box);
    assert.ok(amount(f, GREEN) + amount(f, YELLOW) > stones, `${group}: the box at ${box}`);
    const back = h.core.MapObjects.ownerObjectsOf(f.player).find((object) => object.getId() === 8925).getLocation();
    await click(f, 8925, [back.getX(), back.getY()]);
    assert.deepEqual(at(f), START);
  }
  await set(out);
  await click(f, 8924, [1864, 4957], picks);
}

/** The hooks of a server stop, and the world going on: a stop whose saves fail is called off. */
const stopCalledOff = () => h.PM.emitServerShutdown({ timestamp: Date.now() });
const EVERY_TICK = "a server stop called off on every tick of the quest: it goes on to its end";
for (const [name, breaks] of [["the quest from start to end, each click once", null], [EVERY_TICK, null], ...Object.entries(BREAKS).map(([kind, open]) => [`${kind} just as each step is taken: the quest goes on without a second click or a login`, open])]) test(name, async (t) => {
  // The harness skips World.process's end-of-cycle release. Across these long runs the fifth Veldaban otherwise has no slot.
  h.core.World.getNpcs().releaseHeldSlots();
  const f = h.actor(t, { at: [2826, 10214, 0], stage: 0, done: ["giant_dwarf", "fishing_contest"], attributes: { "quest.giant_dwarf.company": 3 } });
  f.breaks = breaks;
  if (name === EVERY_TICK) {
    const { tick } = h;
    h.tick = (actor) => { stopCalledOff(); tick(actor); };
    t.after(() => { h.tick = tick; });
  }
  for (const skill of ["COOKING", "FARMING"]) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 30).setCurrentLevel(h.core.Skill[skill], 30, false);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  const stage = (value) => assert.equal(h.stage(f), value, JSON.stringify(f.said.slice(-3)));
  const veldaban = h.spawn(f, N.COMMANDER_VELDABAN_2, [2826, 10215, 0]);
  assert.ok(veldaban.isRegistered(), "Veldaban has a world slot");
  await talk(f, veldaban, ["Very interested!", "No.", "Yes."]);
  stage(1);
  assert.ok(Math.abs(at(f)[0] - 2913) <= 1 && at(f)[1] > 10215, `at the drunken dwarf's door: ${at(f)}`);

  const RED_AXE = "I need to know about the Red Axe...";
  goTo(f, [2913, 10221, 0]);
  const dwarf = h.spawn(f, N.DRUNKEN_DWARF_2, [2914, 10221, 0]);
  await talk(f, dwarf, [RED_AXE]);
  stage(2);
  give(f, I.BEER);
  await talk(f, dwarf, [RED_AXE]);
  stage(3);
  const rowdy = h.spawn(f, N.ROWDY_DWARF, [2912, 10221, 0]);
  await talk(f, rowdy);
  give(f, f.player.getAttribute("quest.forgettable_tale.item-request"));
  await talk(f, rowdy);
  give(f, I.DWARVEN_STOUT, I.BEER_GLASS);
  await talk(f, h.spawn(f, N.KHORVAK_A_DWARVEN_ENGINEER, [2913, 10222, 0]), ["What if I offer you a drink?"]);
  await talk(f, h.spawn(f, N.GAUSS, [2913, 10220, 0]));
  assert.equal(amount(f, I.KELDA_SEED), 4);
  stage(4);
  goTo(f, [2852, 10203, 0]);
  await talk(f, h.spawn(f, N.RIND_THE_GARDENER, [2851, 10203, 0]));
  stage(5);

  give(f, I.RAKE, I.SEED_DIBBER);
  for (let i = 0; i < 3 && varbit(f, FARMING) < 3; i++) { // a weed a click, or all three with one
    await h.dispatch(f, { type: "object_option", id: PATCH, x: PATCH_AT[0], y: PATCH_AT[1], clickType: 1 });
    h.ticks(f, 16);
  }
  await use(f, I.KELDA_SEED, [PATCH, ...PATCH_AT]);
  stage(6);
  later(f, 25 * 60_000);
  assert.equal(varbit(f, FARMING), 8, "grown");
  await h.dispatch(f, { type: "object_option", id: PATCH, x: PATCH_AT[0], y: PATCH_AT[1], clickType: 1 });
  h.ticks(f, 6);
  stage(7);

  goTo(f, BREWERY);
  give(f, I.BUCKET_OF_WATER, I.BUCKET_OF_WATER, I.BARLEY_MALT, I.BARLEY_MALT, I.ALE_YEAST, I.BEER_GLASS);
  for (const item of [I.BUCKET_OF_WATER, I.BARLEY_MALT, I.KELDA_HOPS, I.ALE_YEAST]) await use(f, item, VAT);
  later(f, 25 * 60_000);
  await click(f, VALVE[0], VALVE.slice(1));
  stage(8);
  await use(f, I.BEER_GLASS, BARREL);
  stage(9);

  goTo(f, [2913, 10221, 0]);
  await talk(f, dwarf, [RED_AXE]);
  stage(10);
  goTo(f, [2920, 10166, 0]);
  await talk(f, h.spawn(f, N.CART_CONDUCTOR_8, [2921, 10166, 0]), ["Ask about closed off tunnel."]);
  await talk(f, h.spawn(f, N.BLUE_OPAL_DIRECTOR_2, [2920, 10167, 0]), ["Can you help me with a boarded up tunnel?"]);
  stage(12);

  goTo(f, [2919, 10165, 0]);
  await h.dispatch(f, { type: "object_option", id: 7028, x: 2919, y: 10164, clickType: 1 });
  h.ticks(f, 34);
  await settle(f);
  stage(13);
  await cross(f, CHASMS[0]);
  stage(14);
  if (!breaks) assert.equal(varbit(f, 822), 110);
  await click(f, 8884, [1889, 4982]);
  await cross(f, CHASMS[1]);
  assert.deepEqual(at(f), [1899, 4965, 2], "the archive");
  for (const [id, tile] of [[8910, [1904, 4967]], [8914, [1906, 4965]], [8915, [1910, 4966]], [8916, [1903, 4970]]]) {
    await click(f, id, tile);
    f.player.getPacketSender().sendInterfaceRemoval(); // the paper, where there is one to read
    h.tick(f);
  }
  stage(15);
  await click(f, 8884, [1914, 4965], ["Yes."]);
  await cross(f, CHASMS[2]);
  stage(16);

  goTo(f, [2826, 10214, 0]);
  await talk(f, veldaban);
  stage(17);
  goTo(f, [2914, 10193, 0]);
  give(f, I.BEER);
  const slot = f.player.getInventory().getItems().findIndex((entry) => entry?.getId() === I.BEER);
  await h.dispatch(f, { type: "inventory_action", slot, itemId: I.BEER, widgetId: 149 << 16, option: "Drink" });
  await settle(f);
  stage(18);
  assert.equal(amount(f, I.DWARVEN_STOUT_M_), 2);
});

test("a server stop called off at each tick of the ride into the tunnel: the player is in it, free, and plays on", async (t) => {
  for (let when = 0; when <= 34; when++) {
    const f = h.actor(t, { at: [2919, 10165, 0], stage: 12, done: ["giant_dwarf"], attributes: { "quest.forgettable_tale.boarding": true } });
    h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
    h.ticks(f, 3);
    await h.dispatch(f, { type: "object_option", id: 7028, x: 2919, y: 10164, clickType: 1 });
    h.ticks(f, when);
    const riding = f.player.getMovementQueue().isMovementBlocked() || h.stage(f) === 13;
    stopCalledOff();
    h.ticks(f, 36);
    assert.deepEqual([h.stage(f), at(f), f.player.getMovementQueue().isMovementBlocked()], [13, START, false], `stopped at ${when}, ${riding ? "riding" : "not yet riding"}: ${JSON.stringify(f.messages.slice(-2))}`);
    await settle(f);
    await click(f, 8879, [1862, 4954]);
    assert.deepEqual([amount(f, GREEN), amount(f, YELLOW)], [1, 1], `the box, after a stop at ${when}`);
  }
});
