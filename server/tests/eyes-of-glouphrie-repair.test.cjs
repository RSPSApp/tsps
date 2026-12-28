// Run after `yarn build`: node --test tests/eyes-of-glouphrie-repair.test.cjs
//
// The damage to Oaknock's machine, the magic glue and the repair, as four public rsprox.com recordings on normal
// worlds show them (docs/quests/eyes-of-glouphrie-repair.md). Real packets, every plugin, the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const MACHINE = [17282, [2390, 9826]], LEVER = [17280, [2389, 9825]], EXCHANGER = [17283, [2391, 9826]];
const BEFORE_IT = [2390, 9825, 0];
const DAMAGE = [
  "You look at the damage done. There are two main wooden parts that need to be repaired. It looks as if you'll need two types of wood; maple and oak, to complete the repairs. It also looks as if everything was stuck together by some sort of resin based glue that smells of pine, and contains flecks of grey powder that glint and sparkle in a",
  "magical way.",
  "You think that you'll need some skill in construction (level 5) and the standard construction tools to repair the machine.",
];
const BEGINS = "You start repairing the machine.", FIXED = "You've fixed it! It seems to be working now, though it does appear to be locked.";
const INSPECTED = 6, REPAIRED = 7;

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2390, 9825]], { definitions: true });
});
after(h.teardown);

const PARTS = ["OAK_LOGS", "MAPLE_LOGS", "MAGIC_GLUE"], TOOLS = ["SAW", "HAMMER"];
function actor(t, stage, { items = [...PARTS, ...TOOLS], at = BEFORE_IT, construction = 5 } = {}) {
  const f = h.actor(t, { stage, at, done: ["grand_tree"], items: items.map((name) => h.core.ItemIdentifiers[name]) });
  const { CONSTRUCTION } = h.core.Skill;
  f.player.getSkillManager().setMaxLevels(CONSTRUCTION, construction);
  f.player.getSkillManager().setCurrentLevel(CONSTRUCTION, construction, false);
  f.sounds = [];
  const sender = f.player.getPacketSender(), sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { f.sounds.push({ tick: f.tick, id }); return sound(id, ...rest); };
  h.ticks(f, 2); // placed, and past the cave's music unlock
  for (const log of [f.messages, f.animations, f.sounds]) log.length = 0;
  return f;
}
const amounts = (f, names = PARTS) => names.map((name) => f.player.getInventory().getAmount(h.core.ItemIdentifiers[name]));
const xy = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const click = (f, [id, [x, y]]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const said = (f) => f.messages.filter((m) => m.type === undefined).map((m) => m.text);

/** Clicks the machine and ticks until the repair starts; its first tick is the message's. */
async function startRepair(f) {
  await click(f, MACHINE);
  for (let i = 0; i < 10 && !said(f).includes(BEGINS); i++) h.tick(f);
  assert.ok(said(f).includes(BEGINS));
  return f.messages.find((m) => m.text === BEGINS).tick;
}

for (const [name, loc] of [["machine", MACHINE], ["lever beside it", LEVER], ["exchanger", EXCHANGER]]) {
  test(`the first click on the broken ${name} tells the damage in three boxes, whatever is carried`, async (t) => {
    const f = actor(t, 4);
    await h.clickObject(f, ...loc);
    for (const text of DAMAGE) {
      assert.deepEqual([h.shown(f).who, h.shown(f).text], ["StatementDialogue", text]);
      await h.continueLine(f);
    }
    assert.equal(h.shown(f), null);
    assert.equal(h.stage(f), INSPECTED);
    assert.deepEqual(amounts(f), [1, 1, 1]);
  });
}

test("the repair: three swings on a walk east and back, the parts and the stage on the twelfth tick", async (t) => {
  const f = actor(t, INSPECTED);
  const start = await startRepair(f);
  const trail = [];
  for (let tick = 1; tick <= 12; tick++) {
    assert.deepEqual([h.stage(f), ...amounts(f)], [INSPECTED, 1, 1, 1], `tick ${tick - 1}`);
    h.tick(f);
    trail.push(xy(f)[0]);
  }
  assert.deepEqual(trail, [2391, 2391, 2391, 2390, 2390, 2390, 2390, 2390, 2390, 2390, 2390, 2390]);
  assert.deepEqual(f.animations.map((a) => [a.tick - start, a.id]), [[1, 3676], [5, 3676], [9, 3676]]);
  assert.deepEqual(f.sounds.map((s) => [s.tick - start, s.id]), [[1, 938], [5, 938], [9, 938]]);
  assert.equal(f.messages.find((m) => m.text === FIXED).tick - start, 9);
  assert.deepEqual([h.stage(f), ...amounts(f)], [REPAIRED, 0, 0, 0]);
  assert.deepEqual(amounts(f, TOOLS), [1, 1]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  // Mended, it no longer offers Repair, and a second set of parts stays where it is.
  assert.ok(!h.core.ObjectDefinition.forPlayer(MACHINE[0], f.player).getInteractions().includes("Repair"));
  for (const name of PARTS) f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers[name], 1), false);
  await click(f, MACHINE);
  h.ticks(f, 16);
  assert.deepEqual([h.stage(f), ...amounts(f)], [REPAIRED, 1, 1, 1]);
});

test("a walk click and a second click on the machine do nothing during the repair", async (t) => {
  const f = actor(t, INSPECTED);
  await startRepair(f);
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "move", worldX: 2388, worldY: 9820, modifierFlags: 0 }]);
  h.tick(f);
  await click(f, MACHINE);
  h.ticks(f, 9);
  assert.deepEqual([h.stage(f), ...xy(f)], [REPAIRED, 2390, 9825]);
  assert.equal(said(f).filter((text) => text === BEGINS).length, 1);
  assert.equal(f.animations.length, 3);
});

test("a teleport is refused during the repair", async (t) => {
  const f = actor(t, INSPECTED);
  await startRepair(f);
  h.tick(f);
  const { TeleportHandler, TeleportType } = h.core;
  assert.equal(TeleportHandler.checkReqs(f.player, new h.core.Location(3222, 3218, 0), TeleportType?.NORMAL), false);
});

for (const [name, cut] of [
  ["being moved", (f) => f.player.moveTo(new h.core.Location(2400, 9820, 0))],
  ["death", (f) => f.player.setHitpoints(0)],
  ["dropping a part", (f) => f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.MAPLE_LOGS, 1)],
  ["losing the hammer", (f) => f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.HAMMER, 1)],
]) {
  test(`${name} mid-repair leaves the machine broken and the player free`, async (t) => {
    const f = actor(t, INSPECTED);
    await startRepair(f);
    h.ticks(f, 5);
    cut(f);
    const kept = amounts(f);
    h.ticks(f, 10);
    assert.equal(h.stage(f), INSPECTED);
    if (name !== "death") assert.deepEqual(amounts(f), kept); // a death drops them by its own rules
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    f.player.setHitpoints(10);
  });
}

test("a logout mid-repair costs nothing", async (t) => {
  const f = actor(t, INSPECTED);
  await startRepair(f);
  h.ticks(f, 5);
  h.core.World.getPlayers().remove(f.player);
  f.player.setRegistered(false);
  h.ticks(f, 10);
  assert.deepEqual([h.stage(f), ...amounts(f)], [INSPECTED, 1, 1, 1]);
});

test("without a part, a tool or the level nothing starts", async (t) => {
  for (const missing of [...PARTS, ...TOOLS]) {
    const f = actor(t, INSPECTED, { items: [...PARTS, ...TOOLS].filter((name) => name !== missing) });
    await click(f, MACHINE);
    h.ticks(f, 16);
    assert.equal(h.stage(f), INSPECTED, missing);
    assert.equal(f.animations.length, 0, missing);
    assert.equal(said(f).length, 1, missing);
  }
  const f = actor(t, INSPECTED, { construction: 4 });
  await click(f, MACHINE);
  h.ticks(f, 16);
  assert.equal(h.stage(f), INSPECTED);
  assert.deepEqual(said(f), ["You need a Construction level of 5 to repair this machine."]);
});

/** Uses the item in one slot on the one in another. */
async function useOn(f, slot, targetSlot) {
  const item = (at) => f.player.getInventory().getItems()[at].getId();
  await f.connection.dispatch([{ type: "inventory_use_on", slot, itemId: item(slot), widgetId: 149 << 16,
    target: { kind: "inventory", slot: targetSlot, itemId: item(targetSlot) } }]);
  h.tick(f);
}
const slots = (f, count) => f.player.getInventory().getItems().slice(0, count).map((item) => item.getId());

for (const reversed of [false, true]) {
  test(`the glue: powder replaces the rune and glue takes the earlier sap slot${reversed ? ", used the other way round" : ""}`, async (t) => {
    const I = h.core.ItemIdentifiers;
    const f = actor(t, INSPECTED, { items: ["BUCKET_OF_SAP", "PESTLE_AND_MORTAR", "MUD_RUNE"] });
    await useOn(f, ...(reversed ? [2, 1] : [1, 2]));
    assert.deepEqual(slots(f, 3), [I.BUCKET_OF_SAP, I.PESTLE_AND_MORTAR, I.GROUND_MUD_RUNES]);
    assert.deepEqual(f.messages.map((m) => [m.type, m.text]), [[h.core.ChatType.SPAM, "You grind the mud runes into a powder."]]);
    assert.deepEqual(f.animations.map((a) => a.id), [364]);
    assert.deepEqual(f.sounds.map((s) => s.id), [2608]);
    await useOn(f, ...(reversed ? [0, 2] : [2, 0]));
    assert.deepEqual(slots(f, 3), [I.MAGIC_GLUE, I.PESTLE_AND_MORTAR, -1]);
    assert.deepEqual(said(f), ["You mix the mud rune powder into the tree sap. It looks sticky."]);
    assert.deepEqual(f.sounds.map((s) => s.id), [2608, 2611]);
  });
}

test("one rune of a stack is ground into the next free slot", async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = actor(t, INSPECTED, { items: ["PESTLE_AND_MORTAR", "MUD_RUNE", "MUD_RUNE", "MUD_RUNE"] });
  await useOn(f, 0, 1);
  assert.deepEqual(slots(f, 3), [I.PESTLE_AND_MORTAR, I.MUD_RUNE, I.GROUND_MUD_RUNES]);
  assert.deepEqual(amounts(f, ["MUD_RUNE", "GROUND_MUD_RUNES"]), [2, 1]);
});

test("magic glue takes slot 0 when powder precedes sap in slot 9 (0854cee5 tick 2031)", async (t) => {
  const I = h.core.ItemIdentifiers;
  const f = actor(t, INSPECTED, { items: ["GROUND_MUD_RUNES", ...Array(8).fill("OAK_LOGS"), "BUCKET_OF_SAP"] });
  await useOn(f, 0, 9);
  assert.deepEqual(slots(f, 10), [I.MAGIC_GLUE, ...Array(8).fill(I.OAK_LOGS), -1]);
});

for (const reversed of [false, true]) {
  test(`magic glue consumes only the selected powder and sap (reversed=${reversed})`, async (t) => {
    const I = h.core.ItemIdentifiers;
    const f = actor(t, INSPECTED, { items: ["GROUND_MUD_RUNES", "BUCKET_OF_SAP", "BUCKET_OF_SAP", "GROUND_MUD_RUNES"] });
    await useOn(f, ...(reversed ? [2, 3] : [3, 2]));
    assert.deepEqual(slots(f, 4), [I.GROUND_MUD_RUNES, I.BUCKET_OF_SAP, I.MAGIC_GLUE, -1]);
  });
}
