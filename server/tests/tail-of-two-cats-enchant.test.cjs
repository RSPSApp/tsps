// Run after `yarn build`: node --test tests/tail-of-two-cats-enchant.test.cjs
// Hild's enchantment in A Tail of Two Cats: rsprox.com dee90af81a064f0c9aef3eb9bf6127e5 t16767-16793, revision 243.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, ITEM, NPC, HOUSE, REGIONS, actor, talkTo, count, varbit, group, FAR } = require("./tail-of-two-cats-harness.cjs");
before(() => h.setup(REGIONS));
after(() => h.teardown());

const ASKS = "I see you have an Amulet of Catspeak.", ITEM_BOX = 193, PASS = "You pass Hild the amulet.", GIVES = "Hild gives you the enchanted amulet.";
const worn = (f) => f.player.getEquipment().get(h.core.Equipment.AMULET_SLOT)?.getId() ?? -1;
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
/** At Hild's at stage 1, with the amulet worn or in the pack. */
function student(t, { runes = 5, amulet = ITEM.AMULET, items = [], attributes } = {}) {
  return actor(t, 1, { amulet, items: [...(runes ? [[ITEM.DEATH_RUNE, runes]] : []), ...items], attributes });
}
function show(f, npc) {
  const shown = [];
  for (const [name, key] of [["performAnimation", "seq"], ["performGraphic", "spotanim"]]) {
    const original = npc[name].bind(npc);
    npc[name] = (value) => { shown.push([key, value.getId(), ...(key === "spotanim" ? [value.getHeight?.()] : [])]); return original(value); };
  }
  return shown;
}

test("with the runes in the pack Hild's first talk goes on to the enchantment, in the amulet's own slot", async (t) => {
  const f = student(t, { runes: 7 });
  await talkTo(f, NPC.HILD, "Ah... good! He could be anywhere though!");
  assert.equal(varbit(f, 1028), 5);
  await h.continueLine(f);
  assert.ok(h.shown(f).text.startsWith(ASKS));
  assert.equal(varbit(f, 1028), 10, "t16767");
  for (const line of ["then I will be able", "I have the death runes with me now.", "Good. Give me the amulet"]) {
    await h.continueLine(f);
    assert.ok(h.shown(f).text.startsWith(line), line);
  }
  await h.continueLine(f);
  assert.deepEqual([h.shown(f).text, group(f), h.stage(f)], [PASS, ITEM_BOX, 1]);
  const spell = show(f, f.npc);
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), varbit(f, 1028), varbit(f, 1032), group(f), h.shown(f)], [1, 15, 2, -1, null], "t16788");
  assert.deepEqual(spell.map(([key, id]) => [key, id]), [["seq", 720], ["spotanim", 154]]);
  h.tick(f);
  assert.deepEqual([worn(f), count(f, ITEM.DEATH_RUNE)], [ITEM.AMULET, 7], "not yet");
  h.tick(f);
  assert.deepEqual([h.stage(f), varbit(f, 1028), varbit(f, 1032)], [2, 15, 2]);
  assert.deepEqual([h.shown(f)?.text, group(f), worn(f), count(f, ITEM.DEATH_RUNE)], [GIVES, ITEM_BOX, ITEM.AMULET_E, 2], "t16790");
  await h.continueLine(f);
  assert.ok(h.shown(f).text.startsWith("Using the enchanted amulet is easy"));
});

test("a carried amulet is exchanged in its slot, with the pack full", async (t) => {
  const f = student(t, { amulet: null, items: [[ITEM.AMULET], [590, 26]] });
  const slot = slotOf(f, ITEM.AMULET);
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  await talkTo(f, NPC.HILD, PASS);
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.deepEqual([h.shown(f)?.text, slotOf(f, ITEM.AMULET_E), count(f, ITEM.AMULET), count(f, ITEM.DEATH_RUNE)], [GIVES, slot, 0, 0]);
});

test("without the runes she asks for them, and the next talk hands them over", async (t) => {
  const f = student(t, { runes: 4 });
  await talkTo(f, NPC.HILD, "Come back to me when you have them.");
  await h.continueLine(f);
  assert.deepEqual([h.shown(f), h.stage(f), varbit(f, 1028)], [null, 1, 10]);
  f.player.getInventory().adds(ITEM.DEATH_RUNE, 1);
  await talkTo(f, NPC.HILD, "Greetings Adventurer, do you have the death runes");
  await talkTo(f, NPC.HILD, PASS);
  assert.equal(h.stage(f), 1);
});

test("the runes gone at the box: no spell, no stage and no amulet", async (t) => {
  const f = student(t);
  await talkTo(f, NPC.HILD, PASS);
  f.player.getInventory().deleteNumber(ITEM.DEATH_RUNE, 1);
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), worn(f), count(f, ITEM.DEATH_RUNE), h.shown(f)], [1, ITEM.AMULET, 4, null]);
});

for (const [name, out] of Object.entries({
  "moved away": (f) => f.player.moveTo(new h.core.Location(...FAR)),
  "logged out": (f) => f.player.setRegistered(false),
  "the runes dropped": (f) => f.player.getInventory().deleteNumber(ITEM.DEATH_RUNE, 5),
})) {
  test(`${name} during the spell: never the runes without the amulet, and Hild does it when asked again`, async (t) => {
    const f = student(t);
    await talkTo(f, NPC.HILD, PASS);
    await h.continueLine(f);
    out(f);
    h.ticks(f, 4);
    if (name === "moved away") assert.deepEqual([group(f), h.shown(f)], [-1, null]);
    const enchanted = worn(f) === ITEM.AMULET_E;
    assert.equal(enchanted, name === "moved away", "the spell can finish after moving");
    assert.equal(count(f, ITEM.DEATH_RUNE), name === "logged out" ? 5 : 0);
    assert.equal(h.stage(f), enchanted ? 2 : 1);
    if (name !== "the runes dropped") return;
    assert.deepEqual([varbit(f, 1028), varbit(f, 1032)], [10, 1]);
    f.player.getInventory().adds(ITEM.DEATH_RUNE, 5);
    f.player.moveTo(new h.core.Location(...HOUSE));
    const hild = h.spawn(f, NPC.HILD, [2920, 3557, 0]);
    await h.converse(f, () => h.talk(f, hild));
    assert.deepEqual([h.stage(f), count(f, ITEM.DEATH_RUNE)], [2, 0]);
    assert.ok([worn(f), ...f.player.getInventory().getItems().map((item) => item?.getId())].includes(ITEM.AMULET_E), JSON.stringify(f.said.slice(-6)));
  });
}

test("an enchanted amulet acquired during the cast prevents a second exchange", async (t) => {
  const f = student(t);
  await talkTo(f, NPC.HILD, PASS);
  await h.continueLine(f);
  h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(ITEM.AMULET_E, 1), f.player.getLocation().clone());
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), worn(f), count(f, ITEM.DEATH_RUNE), h.shown(f)], [1, ITEM.AMULET, 5, null]);
});
