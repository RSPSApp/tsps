// Run after `yarn build`: node --test tests/ornament-kit-items.test.cjs
// Every row of plugins/items/data/ornament-kits.json joins an item and its own cosmetic form, by the cache's names and
// worn slots; and the Bounty hunter ornament kit on Dragon boots, by real clicks (Wiki: Dragon boots (cr); Bounty hunter
// ornament kit: it "can be removed and reattached to relevant items without penalty").
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { kits } = require("../plugins/items/data/ornament-kits.json");

const TILE = [3222, 3230];
let core, I;
before(async () => { ({ core } = await World.start([TILE])); I = core.ItemIdentifiers; });
after(() => World.stop());

/** Cosmetic forms whose name leaves out a word of the plain item's: result name -> plain names. */
const RENAMED = {
  "Elidinis' ward (or)": ["Elidinis' ward (f)"],
  "Masori assembler": ["Ava's assembler"],
  "Blazing blowpipe": ["Toxic blowpipe"],
  "Blazing blowpipe (empty)": ["Toxic blowpipe (empty)"],
  "Imbued ancient cape": ["Imbued Saradomin cape", "Imbued Guthix cape", "Imbued Zamorak cape"],
  "Imbued ancient cape (Deadman)": ["Imbued Saradomin cape (Deadman)", "Imbued Guthix cape (Deadman)", "Imbued Zamorak cape (Deadman)"],
  "Radiant slayer helmet": ["Oathplate slayer helmet"],
  "Radiant slayer helmet (i)": ["Oathplate slayer helmet (i)"],
};
const words = (name) => name.toLowerCase().split(/[\s()]+/).filter(Boolean);
/** The cosmetic form's name has every word of the plain item's, in brackets or not. */
const sameItem = (base, result) => RENAMED[result]?.includes(base) || words(base).every((word) => words(result).includes(word));

test("every row joins an item and its own cosmetic form", () => {
  const cache = (id) => core.CacheDefinitions.getItem(id);
  const label = (id) => `${id} ${cache(id)?.name}`;
  const wrong = [];
  for (const { kit, base, result, worn } of kits) {
    const plain = cache(base);
    for (const id of [kit, base, result, worn]) {
      if (id > 0 && !(cache(id)?.noteTemplate < 0 && cache(id).placeholderTemplate < 0)) wrong.push(`${label(id)} is not an item of its own`);
    }
    for (const id of [result, worn].filter((id) => id > 0)) {
      if (!sameItem(plain.name, cache(id).name)) wrong.push(`${label(base)} -> ${label(id)}: another item's name`);
      if (plain.wearPos !== cache(id).wearPos) wrong.push(`${label(base)} -> ${label(id)}: another slot`);
    }
  }
  assert.deepEqual(wrong, []);
});

// item-alch.json has an entry for every item with a page on the Wiki. The cache also has test copies of the same name
// without one: 25484 "Soulreaper axe" (cache name beta_item_1), where a player's axe is 28338 (soulreaper).
test("every row starts from an item a player can have", () => {
  const known = require("../data/definitions/item-alch.json");
  const wrong = kits.filter(({ base }) => !(base in known)).map(({ base, name }) => `${name}: ${base} ${core.CacheDefinitions.getItem(base)?.name}`);
  assert.deepEqual(wrong, []);
});

const held = (it) => it.getInventory().getValidItems().map((item) => item.getId()).sort((a, b) => a - b);
/** Uses the item in slot 0 on the one in slot 1, or the other way round, as the client does. */
async function use(it, from = 0, to = 1) {
  const items = it.getInventory().getItems();
  await World.send(it, { type: "inventory_use_on", slot: from, itemId: items[from].getId(), target: { kind: "inventory", slot: to, itemId: items[to].getId() } });
  World.tick(2);
}

test("the Bounty hunter ornament kit goes on Dragon boots and comes off again", async (t) => {
  for (const [from, to] of [[0, 1], [1, 0]]) {
    const it = World.player(t, TILE);
    it.getInventory().adds(I.BOUNTY_HUNTER_ORNAMENT_KIT, 1);
    it.getInventory().adds(I.DRAGON_BOOTS, 1);
    await use(it, from, to);
    assert.deepEqual(held(it), [I.DRAGON_BOOTS_CR_]);
    await World.clickItem(it, I.DRAGON_BOOTS_CR_, "Dismantle");
    World.tick(2);
    assert.deepEqual(held(it), [I.DRAGON_BOOTS, I.BOUNTY_HUNTER_ORNAMENT_KIT]);
  }
});

test("the Demonic axe ornament kit goes on the assembled Soulreaper axe and Dismantle gives that axe back", async (t) => {
  const axe = core.CacheDefinitions.getObjId("soulreaper"); // what SoulreaperAxe.plugin.js makes of the four components
  const it = World.player(t, TILE);
  it.getInventory().adds(I.DEMONIC_AXE_ORNAMENT_KIT, 1);
  it.getInventory().adds(axe, 1);
  await use(it);
  assert.deepEqual(held(it), [I.SOULREAPER_AXE_O_]);
  await World.clickItem(it, I.SOULREAPER_AXE_O_, "Dismantle");
  World.tick(2);
  assert.deepEqual(held(it), [axe, I.DEMONIC_AXE_ORNAMENT_KIT]);
});

test("the purifying sigil makes every Oathplate slayer helmet Radiant for 2,500 aether runes, and Revert takes it back", async (t) => {
  for (const form of ["", "_i", "sw", "pvpa"]) {
    const of = (n) => core.CacheDefinitions.getObjId(form.length > 2 || form === "sw" ? `${form}_league_6_slayer_helm${n}_i` : `league_6_slayer_helm${n}${form}`);
    const it = World.player(t, TILE);
    it.getInventory().adds(I.PURIFYING_SIGIL, 1);
    it.getInventory().adds(of(1), 1);
    it.getInventory().adds(I.AETHER_RUNE, 2499);
    await use(it);
    assert.deepEqual(held(it), [I.PURIFYING_SIGIL, I.AETHER_RUNE, of(1)], "one rune short");
    it.getInventory().adds(I.AETHER_RUNE, 2);
    await use(it);
    assert.deepEqual(held(it), [I.PURIFYING_SIGIL, I.AETHER_RUNE, of(2)]);
    assert.equal(it.getInventory().getAmount(I.AETHER_RUNE), 1);
    await World.clickItem(it, of(2), "Revert");
    World.tick(2);
    assert.deepEqual(held(it), [I.PURIFYING_SIGIL, I.AETHER_RUNE, of(1)], "the runes are gone");
  }
});

test("the kit does nothing on an item it has no form for", async (t) => {
  for (const other of [I.OVERLOAD_2_, I.RUNE_BOOTS]) {
    const it = World.player(t, TILE);
    it.getInventory().adds(I.BOUNTY_HUNTER_ORNAMENT_KIT, 1);
    it.getInventory().adds(other, 1);
    const before = held(it);
    await use(it);
    assert.deepEqual(held(it), before);
    assert.equal(it.messages.at(-1), "Nothing interesting happens.");
  }
});
