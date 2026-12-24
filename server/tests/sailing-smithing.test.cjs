// Run after `yarn build`: node --test tests/sailing-smithing.test.cjs
// What Sailing needs from an anvil (Sailing.Smithing.js, Granite.Smithing.js): chainshot and incendiary cannonballs,
// large keel parts, the dragon forge's nails and keel parts, and granite cannonballs. Wiki pages, read 24 December 2026.
// Real clicks in a headless world: Smith on the anvil, the make-X menu, items used on the anvil and on each other.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");

const VARROCK = { at: [3187, 3424, 0], anvil: "anvil" };
const FORGE = { at: [1752, 5287, 1], anvil: "ds2_ac_forge_anvil" };
const CHASM = { at: [1473, 10093], anvil: "chasm_anvil" };
const PANDEMONIUM = { pandemonium: "complete" };
const BOTH = { pandemonium: "complete", dragon_slayer_ii: "complete" };

const METALS = ["Bronze", "Iron", "Steel", "Mithril", "Adamant", "Rune"];
// [level, chainshot xp, incendiary xp, large keel parts' level]
const WIKI = { Bronze: [5, 10, 5, 10], Iron: [20, 16, 10, 22], Steel: [35, 24, 15, 38], Mithril: [55, 30, 20, 56], Adamant: [75, 40, 25, 74], Rune: [90, 48, 30, 86] };
const UNIFORM = ["SMITHS_TUNIC", "SMITHS_TROUSERS", "SMITHS_BOOTS", "SMITHS_GLOVES"];
const idOf = {
  "Rubium splinters": "RUBIUM_SPLINTERS", Chain: "CHAIN_2", "Dragon metal sheet": "DRAGON_METAL_SHEET", "Dragon keel parts": "DRAGON_KEEL_PARTS",
  "Large dragon keel parts": "LARGE_DRAGON_KEEL_PARTS", "Dragon nails": "DRAGON_NAILS", "Granite dust": "GRANITE_DUST", "Granite cannonball": "GRANITE_CANNONBALL",
  Hammer: "HAMMER", "Bronze bar": "BRONZE_BAR",
};
const constant = (name) => idOf[name] ?? name.toUpperCase().replaceAll(" ", "_");

/** A player beside an anvil with `items` ({ name: amount }), and what a test does and reads there. */
async function smith(t, place, items, { level = 99, quests = PANDEMONIUM, hammer = true, equipment = [] } = {}) {
  const core = await boot();
  const id = (name) => core.ItemIdentifiers[constant(name)];
  const s = await scenario(t, {
    at: place.at, skills: { smithing: level }, quests, equipment: equipment.map((name) => core.ItemIdentifiers[name]),
    inventory: [...(hammer ? [["Hammer", 1]] : []), ...Object.entries(items).map(([name, amount]) => [id(name), amount])],
  });
  const { read, write } = s.sdk.client;
  const anvil = core.MapObjects && read.getNearbyLocs().filter((loc) => loc.id === core.CacheDefinitions.getLocId(place.anvil))
    .sort((a, b) => Math.hypot(a.x - place.at[0], a.y - place.at[1]) - Math.hypot(b.x - place.at[0], b.y - place.at[1]))[0];
  const inventory = s.player.getInventory();
  const slot = (name) => inventory.getItems().findIndex((item) => item?.getId() === id(name));
  const world = {
    ...s, id, anvil, inventory, slot,
    count: (name) => inventory.getAmount(id(name)),
    xp: () => s.player.getSkillManager().getExperience(core.Skill.SMITHING),
    menu: () => read.getCreationMenu()?.items.map((item) => item.id) ?? null,
    chat: () => read.getChat({ limit: 20 }).map((line) => line.text),
    box: () => read.getDialog()?.text ?? null,
    grid: () => read.isInterfaceOpen(312),
    /** Clicks and waits until something answers (the walk to the anvil included). */
    async until(done, limit = 15) {
      for (let tick = 0; tick < limit; tick++) {
        await s.ticks(1);
        if (done()) return true;
      }
      return false;
    },
    async smithClick() {
      write.interactLoc(anvil.x, anvil.y, anvil.id, "Smith");
      await world.until(() => world.menu() || world.grid() || world.box(), 12);
    },
    async use(name) {
      write.useItemOnLoc(slot(name), anvil.x, anvil.y, anvil.id);
      await world.until(() => world.menu() || world.grid() || world.box(), 12);
    },
    make: (name, amount = 28) => write.makeItem(read.getCreationMenu().items.findIndex((item) => item.id === id(name)), amount),
  };
  return world;
}

test("chainshot and incendiary cannonballs of every metal, at the Wiki's level and experience", async (t) => {
  for (const metal of METALS) {
    const [level, chainshotXp, incendiaryXp] = WIKI[metal];
    const w = await smith(t, VARROCK, { [`${metal} cannonball`]: 4, Chain: 1, "Rubium splinters": 10 }, { level });
    await w.smithClick();
    assert.deepEqual(w.menu(), [w.id(`${metal} chainshot cannonball`), w.id(`${metal} incendiary cannonball`)], `${metal}: both offered at ${level}`);
    const start = w.xp();
    w.make(`${metal} chainshot cannonball`);
    assert.ok(await w.until(() => w.count(`${metal} chainshot cannonball`) === 2), `${metal} chainshot`);
    assert.deepEqual([w.count(`${metal} cannonball`), w.count("Chain"), w.xp() - start], [2, 0, chainshotXp], `${metal} chainshot: 2 balls and a chain`);
    await w.smithClick();
    w.make(`${metal} incendiary cannonball`);
    assert.ok(await w.until(() => w.count(`${metal} incendiary cannonball`) === 2), `${metal} incendiary`);
    assert.deepEqual([w.count(`${metal} cannonball`), w.count("Rubium splinters"), w.xp() - start], [0, 0, chainshotXp + incendiaryXp], `${metal} incendiary: 2 balls and 10 splinters`);

    const low = await smith(t, VARROCK, { [`${metal} cannonball`]: 2, Chain: 1 }, { level: level - 1 });
    await low.smithClick();
    assert.equal(low.menu(), null, `${metal}: nothing to make at ${level - 1}`);
    assert.match(low.box() ?? "", new RegExp(`Smithing level of ${level} `), `${metal}: says which level`);
    assert.equal(low.count("Chain"), 1);
  }
});

/** The ticks at which the count of `name` rises over `ticks` ticks, and the gaps between them. */
async function pace(w, name, ticks) {
  const at = [];
  let have = w.count(name);
  for (let tick = 1; tick <= ticks; tick++) {
    await w.ticks(1);
    if (w.count(name) > have) at.push(tick);
    have = w.count(name);
  }
  return { at, gaps: [...new Set(at.slice(1).map((tick, i) => tick - at[i]))] };
}

test("a set of cannonballs takes 3 ticks, 28 sets at most, and the uniform doesn't change it", async (t) => {
  for (const equipment of [[], UNIFORM]) {
    const w = await smith(t, VARROCK, { "Iron cannonball": 100, "Rubium splinters": 1000 }, { equipment });
    await w.smithClick();
    w.make("Iron incendiary cannonball", 28);
    const { at, gaps } = await pace(w, "Iron incendiary cannonball", 100);
    assert.equal(w.count("Iron incendiary cannonball"), 56, "Wiki, Rubium splinters: batches of 56 (up to 28 actions)");
    assert.deepEqual(gaps, [3], `every 3 ticks: ${at}`);
    assert.deepEqual([w.count("Iron cannonball"), w.count("Rubium splinters")], [44, 720]);
  }
});

test("large keel parts keep the anvil's pace: 5 ticks, 4 in the full uniform", async (t) => {
  for (const [equipment, ticks] of [[[], 5], [UNIFORM, 4]]) {
    const w = await smith(t, VARROCK, { "Bronze keel parts": 20 }, { equipment });
    await w.smithClick();
    w.make("Large bronze keel parts");
    const { at, gaps } = await pace(w, "Large bronze keel parts", 30);
    assert.deepEqual([at.length, gaps], [4, [ticks]], `${at}`);
  }
});

test("large keel parts of every metal: Smith, or the parts used on the anvil", async (t) => {
  for (const metal of METALS) {
    const level = WIKI[metal][3];
    const w = await smith(t, VARROCK, { [`${metal} keel parts`]: 10 }, { level });
    const start = w.xp();
    await w.smithClick();
    assert.deepEqual(w.menu(), [w.id(`Large ${metal.toLowerCase()} keel parts`)], metal);
    w.make(`Large ${metal.toLowerCase()} keel parts`, 1);
    assert.ok(await w.until(() => w.count(`Large ${metal.toLowerCase()} keel parts`) === 1), metal);
    assert.deepEqual([w.count(`${metal} keel parts`), w.xp() - start], [5, 5]);
    await w.use(`${metal} keel parts`);
    w.make(`Large ${metal.toLowerCase()} keel parts`);
    assert.ok(await w.until(() => w.count(`Large ${metal.toLowerCase()} keel parts`) === 2), `${metal}, used on the anvil`);
    assert.equal(w.count(`${metal} keel parts`), 0);

    const low = await smith(t, VARROCK, { [`${metal} keel parts`]: 5 }, { level: level - 1 });
    await low.use(`${metal} keel parts`);
    assert.equal(low.menu(), null);
    assert.match(low.box() ?? "", new RegExp(`Smithing level of ${level} `));
    assert.equal(low.count(`${metal} keel parts`), 5);
  }
});

test("too few keel parts say so and stay", async (t) => {
  const w = await smith(t, VARROCK, { "Iron keel parts": 4 });
  await w.use("Iron keel parts");
  assert.equal(w.menu(), null);
  assert.ok(w.chat().includes("You need 5 iron keel parts to make that."), w.chat().join(" | "));
  assert.equal(w.count("Iron keel parts"), 4);
});

test("the dragon forge: nails, keel parts and large keel parts, 4 ticks each", async (t) => {
  const w = await smith(t, FORGE, { "Dragon metal sheet": 5 }, { level: 94, quests: BOTH });
  const start = w.xp();
  await w.smithClick();
  assert.deepEqual(w.menu(), [w.id("Dragon nails"), w.id("Dragon keel parts")]);
  w.make("Dragon nails", 1);
  assert.ok(await w.until(() => w.count("Dragon nails") === 15));
  assert.deepEqual([w.count("Dragon metal sheet"), w.xp() - start], [4, 350]);
  await w.use("Dragon metal sheet");
  w.make("Dragon keel parts", 28);
  assert.ok(await w.until(() => w.count("Dragon keel parts") === 1));
  let ticks = 0;
  assert.ok(await w.until(() => (ticks++, w.count("Dragon keel parts") === 2)));
  assert.equal(ticks, 4);
  assert.deepEqual([w.count("Dragon metal sheet"), w.xp() - start], [0, 350 + 1400]);
  await w.smithClick();
  assert.deepEqual(w.menu(), [w.id("Large dragon keel parts")]);
  w.make("Large dragon keel parts");
  assert.ok(await w.until(() => w.count("Large dragon keel parts") === 1));
  assert.deepEqual([w.count("Dragon keel parts"), w.xp() - start], [0, 350 + 1400 + 500]);
});

test("nails need 92 and keel parts 94", async (t) => {
  const w = await smith(t, FORGE, { "Dragon metal sheet": 2 }, { level: 93, quests: BOTH });
  await w.smithClick();
  w.make("Dragon keel parts", 1);
  await w.until(() => w.box());
  assert.match(w.box() ?? "", /Smithing level of 94 /);
  assert.equal(w.count("Dragon metal sheet"), 2);
  const low = await smith(t, FORGE, { "Dragon metal sheet": 2 }, { level: 91, quests: BOTH });
  await low.smithClick();
  assert.equal(low.menu(), null);
  assert.match(low.box() ?? "", /Smithing level of 92 /);
});

test("the forge needs Dragon Slayer II, a sheet Pandemonium, and neither works at an ordinary anvil", async (t) => {
  const cold = await smith(t, FORGE, { "Dragon metal sheet": 2 }, { quests: PANDEMONIUM });
  await cold.smithClick();
  assert.equal(cold.menu(), null);
  assert.equal(cold.chat().filter((line) => line === "You need to complete Dragon Slayer II to use the dragon forge.").length, 1);
  const landlubber = await smith(t, FORGE, { "Dragon metal sheet": 2 }, { quests: { dragon_slayer_ii: "complete" } });
  await landlubber.use("Dragon metal sheet");
  assert.equal(landlubber.menu(), null);
  assert.ok(landlubber.chat().includes("You probably shouldn't just go messing around with the dragon sheets without knowing what you're doing."), landlubber.chat().join(" | "));
  const varrock = await smith(t, VARROCK, { "Dragon metal sheet": 2 }, { quests: BOTH });
  await varrock.use("Dragon metal sheet");
  assert.equal(varrock.menu(), null);
  assert.deepEqual([cold, landlubber, varrock].map((w) => w.count("Dragon metal sheet")), [2, 2, 2]);
});

test("the dragon forge takes no bars", async (t) => {
  const w = await smith(t, FORGE, { "Bronze bar": 5 }, { quests: BOTH });
  await w.smithClick();
  assert.equal(w.grid(), false, "Wiki, Anvil: only dragon equipment");
  assert.equal(w.box(), "You should select an item from your inventory and use it on the anvil.");
  const used = await smith(t, FORGE, { "Bronze bar": 5 }, { quests: BOTH });
  await used.use("Bronze bar");
  assert.equal(used.grid(), false);
});

test("the Chasm of Fire's anvil makes none of it", async (t) => {
  const w = await smith(t, CHASM, { "Bronze cannonball": 4, Chain: 2, "Bronze keel parts": 5 }, { quests: BOTH });
  await w.smithClick();
  assert.equal(w.menu(), null);
  assert.equal(w.box(), "You should select an item from your inventory and use it on the anvil.");
  await w.use("Bronze keel parts");
  assert.equal(w.menu(), null);
  assert.deepEqual([w.count("Bronze cannonball"), w.count("Chain"), w.count("Bronze keel parts")], [4, 2, 5]);
});

test("the balls and the splinters used on an anvil make nothing", async (t) => {
  const w = await smith(t, VARROCK, { "Iron cannonball": 2, "Rubium splinters": 10, Chain: 1 });
  for (const name of ["Iron cannonball", "Rubium splinters", "Chain"]) {
    await w.use(name);
    assert.equal(w.menu(), null, name);
  }
  assert.ok(w.chat().includes("You need to purify the ore first, by smelting it in a furnace"), w.chat().join(" | "));
});

test("bars: Smith opens the grid until something of Sailing's can be made, and a bar used on the anvil always does", async (t) => {
  const early = await smith(t, VARROCK, { "Bronze bar": 5, "Rune cannonball": 2, Chain: 1 }, { level: 50 });
  await early.smithClick();
  assert.deepEqual([early.grid(), early.menu()], [true, null], "rune chainshot is 40 levels away");
  const without = await smith(t, VARROCK, { "Bronze bar": 5, "Bronze cannonball": 2, Chain: 1 }, { quests: {} });
  await without.smithClick();
  assert.deepEqual([without.grid(), without.menu()], [true, null], "no Pandemonium");
  const w = await smith(t, VARROCK, { "Bronze bar": 5, "Bronze cannonball": 2, Chain: 1 });
  await w.smithClick();
  assert.deepEqual([w.grid(), w.menu()], [false, [w.id("Bronze chainshot cannonball")]]);
  await w.use("Bronze bar");
  assert.equal(w.grid(), true);
});

test("without Pandemonium, a hammer or room nothing is taken", async (t) => {
  const quest = await smith(t, VARROCK, { "Iron cannonball": 2, Chain: 1 }, { quests: {} });
  await quest.smithClick();
  assert.ok(quest.chat().includes("You need to complete Pandemonium to make that."), quest.chat().join(" | "));
  const hammerless = await smith(t, VARROCK, { "Iron cannonball": 2, Chain: 1 }, { hammer: false });
  await hammerless.smithClick();
  hammerless.make("Iron chainshot cannonball");
  await hammerless.ticks(6);
  assert.ok(hammerless.chat().includes("You need a hammer to make that."), hammerless.chat().join(" | "));
  const full = await smith(t, VARROCK, { "Iron cannonball": 10, "Rubium splinters": 50, "Bronze keel parts": 25 });
  assert.equal(full.inventory.isFull(), true);
  await full.smithClick();
  full.make("Iron incendiary cannonball");
  await full.ticks(6);
  assert.ok(full.chat().includes("You don't have enough inventory space."), full.chat().join(" | "));
  assert.deepEqual([quest.count("Iron cannonball"), hammerless.count("Chain"), full.count("Iron cannonball"), full.count("Rubium splinters")], [2, 1, 10, 50]);
});

test("walking off stops the work, and a menu answered from elsewhere starts none", async (t) => {
  const w = await smith(t, VARROCK, { "Iron cannonball": 40, "Rubium splinters": 200 });
  await w.smithClick();
  w.make("Iron incendiary cannonball");
  assert.ok(await w.until(() => w.count("Iron incendiary cannonball") >= 4));
  w.player.moveTo(new w.core.Location(3189, 3420, 0));
  await w.ticks(2);
  const made = w.count("Iron incendiary cannonball");
  await w.ticks(10);
  assert.equal(w.count("Iron incendiary cannonball"), made);
  assert.equal(w.count("Iron cannonball") + made, 40);

  const away = await smith(t, VARROCK, { "Iron cannonball": 2, Chain: 1 });
  await away.smithClick();
  const pick = away.sdk.client.read.getCreationMenu().items[0];
  away.player.moveTo(new away.core.Location(3189, 3420, 0));
  away.player.getCreationMenu?.()?.execute(pick.id, 1);
  await away.ticks(8);
  assert.equal(away.count("Iron chainshot cannonball"), 0);

  // The materials put down while the menu is open.
  const gone = await smith(t, VARROCK, { "Iron cannonball": 2, Chain: 1 });
  await gone.smithClick();
  gone.inventory.delete(gone.id("Chain"), 1);
  gone.make("Iron chainshot cannonball");
  await gone.ticks(8);
  assert.deepEqual([gone.count("Iron chainshot cannonball"), gone.count("Iron cannonball")], [0, 2]);
});

test("a free world makes none of it", async (t) => {
  const w = await smith(t, VARROCK, { "Iron cannonball": 2, Chain: 1, "Granite dust": 1, "Steel cannonball": 1 });
  t.mock.method(w.core.WorldDefinition, "isMembersWorld", () => false);
  await w.smithClick();
  assert.equal(w.menu(), null);
  assert.ok(w.chat().includes("You need to be on a members' world to make that."), w.chat().join(" | "));
  w.sdk.client.write.useItemOnItem(w.slot("Granite dust"), w.slot("Steel cannonball"));
  await w.ticks(2);
  assert.deepEqual([w.count("Granite dust"), w.count("Granite cannonball")], [1, 0]);
  assert.equal(w.chat().at(-1), "Nothing interesting happens.");
});

test("restricted copies are never used up", async (t) => {
  const w = await smith(t, VARROCK, { "Iron cannonball": 2, Chain: 1 });
  const tagged = new w.core.Item(w.id("Iron cannonball"), 4).setMetaValue(w.core.Item.UNTRADEABLE_META, true).setMetaValue(w.core.Item.PRESET_META, true);
  w.inventory.addItem(tagged);
  w.inventory.addItem(new w.core.Item(w.id("Chain"), 1));
  await w.smithClick();
  w.make("Iron chainshot cannonball");
  await w.ticks(15);
  assert.equal(w.count("Iron chainshot cannonball"), 2, "one set of plain balls");
  assert.deepEqual([w.count("Iron cannonball"), w.count("Chain")], [4, 1], "the tagged balls stay");
  w.inventory.addItem(new w.core.Item(w.id("Steel cannonball"), 5).setMetaValue(w.core.Item.UNTRADEABLE_META, true).setMetaValue(w.core.Item.PRESET_META, true));
  w.inventory.addItem(new w.core.Item(w.id("Granite dust"), 5));
  w.sdk.client.write.useItemOnItem(w.slot("Granite dust"), w.slot("Steel cannonball"));
  await w.ticks(2);
  assert.equal(w.count("Granite cannonball"), 0);
  assert.equal(w.chat().at(-1), "Nothing interesting happens.");
});

test("granite dust on steel cannonballs asks how many and makes them at once", async (t) => {
  const w = await smith(t, VARROCK, { "Granite dust": 500, "Steel cannonball": 300 }, { level: 50, quests: {}, hammer: false });
  const start = w.xp();
  const { read, write } = w.sdk.client;
  write.useItemOnItem(w.slot("Granite dust"), w.slot("Steel cannonball"));
  assert.ok(await w.until(() => read.getPrompt(), 3), "asks");
  write.countDialog(200);
  await w.ticks(1);
  assert.deepEqual([w.count("Granite cannonball"), w.count("Granite dust"), w.count("Steel cannonball"), w.xp()], [200, 300, 100, start]);
  assert.ok(w.chat().includes("You apply a thick coating of granite dust to your steel cannonballs."));
  // More than there are makes what there are.
  write.useItemOnItem(w.slot("Steel cannonball"), w.slot("Granite dust"));
  await w.until(() => read.getPrompt(), 3);
  write.countDialog(2_000_000_000);
  await w.ticks(1);
  assert.deepEqual([w.count("Granite cannonball"), w.count("Granite dust"), w.count("Steel cannonball")], [300, 200, 0]);
});

test("granite dust needs 50 Smithing and sticks to steel only", async (t) => {
  const low = await smith(t, VARROCK, { "Granite dust": 5, "Steel cannonball": 5 }, { level: 49 });
  low.sdk.client.write.useItemOnItem(low.slot("Granite dust"), low.slot("Steel cannonball"));
  await low.ticks(2);
  assert.match(low.box() ?? "", /Smithing level of 50 /);
  assert.equal(low.sdk.client.read.getPrompt(), null);
  const rune = await smith(t, VARROCK, { "Granite dust": 5, "Rune cannonball": 5 });
  rune.sdk.client.write.useItemOnItem(rune.slot("Granite dust"), rune.slot("Rune cannonball"));
  await rune.ticks(2);
  assert.ok(rune.chat().includes("Granite dust can will only stick to steel cannonballs!"), rune.chat().join(" | "));
  assert.deepEqual([low.count("Granite dust"), rune.count("Granite dust")], [5, 5]);
});

test("a player's killer gets steel cannonballs for granite ones", async (t) => {
  const w = await smith(t, VARROCK, { "Granite cannonball": 30 });
  const item = w.inventory.getItems()[w.slot("Granite cannonball")];
  const parts = PlayerDeathTask.deathComponents(w.player, null, item);
  assert.deepEqual(parts.map((part) => [part.getId(), part.getAmount()]), [[w.id("Steel cannonball"), 30]]);
});
