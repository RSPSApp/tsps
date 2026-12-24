// Run after `yarn build`: node --test tests/quest-equipment-partial.test.cjs
// Gear that needs part of a quest, a miniquest section or a diary tier, with every plugin loaded: the client's Wield click
// is refused until the plugin that keeps the progress says it is done. Sources: each item's OSRS Wiki page.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/quest-requirements-on.cjs");
const W = require("./helpers/boss-world.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Runtime = require("../plugins/quests/QuestRuntime");

const TILE = [3222, 3218, 0];
const RESCUES = "recipe-for-disaster:rescues";
const REFUSED = "You have not earned the right to wield this yet.";
const NO_HASTA = ["You need to know barbarian hasta skills to equip this weapon."];
const FURTHER_ALONG = ["You need to be further along in the Recipe for Disaster Quest to use this equipment."];
const EQUIPMENT_GROUP = 387;
const WORN_WEAPON_CHILD = 18;
let core, I;

before(async () => {
  ({ core } = await W.start([TILE], { questsDone: false }));
  I = core.ItemIdentifiers;
});
after(() => W.stop());

const quest = (key) => Runtime.getRegisteredQuests().find((entry) => entry.key === key);
const training = (it, stages) => it.setAttribute("barbarian-training", { ...it.getAttribute("barbarian-training"), ...stages });
const FISHED = { fishingRod: 3, harpoon: 3 };

/** The client's Wield click on `id`, in an otherwise empty pack: whether it went on, and what the player was told. */
async function wield(it, id) {
  it.getInventory().resetItems();
  it.getEquipment().resetItems();
  it.getInventory().adds(id, 1);
  it.messages.length = 0;
  await W.clickItem(it, id, "Wield");
  W.tick(2);
  const worn = it.getEquipment().getItems().some((item) => item?.getId() === id);
  assert.equal(it.getInventory().getAmount(id), worn ? 0 : 1, "the item is in one place");
  return { worn, messages: [...it.messages] };
}

function fighter(t) {
  const it = W.player(t, TILE);
  const skills = it.getSkillManager();
  for (const skill of ["AGILITY", "FLETCHING"]) skills.setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  return it;
}

async function refused(it, id, messages = [REFUSED]) {
  assert.deepEqual(await wield(it, id), { worn: false, messages }, `item ${id}`);
}
async function goesOn(it, id) {
  assert.deepEqual(await wield(it, id), { worn: true, messages: [] }, `item ${id}`);
}

test("every hasta, poisoned or not, waits for Otto to hear of the first one made", async (t) => {
  const it = fighter(t);
  const hastae = Object.entries(I).filter(([name, id]) => /^(BRONZE|IRON|STEEL|MITHRIL|ADAMANT|RUNE|DRAGON|GILDED|ZAMORAKIAN)_HASTA/.test(name)
    && id < 23000 && !(id >= 14000 && id < 20000)
    && core.CacheDefinitions.getItem(id)?.inventoryActions?.includes("Wield")).map(([, id]) => id);
  assert.equal(hastae.length, 37);
  training(it, { ...FISHED, spear: 3, hasta: 2 });
  for (const id of hastae) await refused(it, id, NO_HASTA);
  training(it, { hasta: 3 });
  for (const id of hastae) await goesOn(it, id);
});

test("the dragon hunter lance also needs the Fishing and bow Firemaking parts, not the pyre ship", async (t) => {
  const it = fighter(t);
  training(it, { ...FISHED, spear: 3, hasta: 3, firemaking: 2 });
  await refused(it, I.DRAGON_HUNTER_LANCE);
  training(it, { harpoon: 2, firemaking: 3 });
  await refused(it, I.DRAGON_HUNTER_LANCE);
  training(it, { harpoon: 3, pyreShips: 0 });
  await goesOn(it, I.DRAGON_HUNTER_LANCE);
});

test("the leagues that drop a finished lance let it be wielded without the training; a hasta still needs it", async (t) => {
  const league = require("../plugins/modes/league/Common.LeagueMode");
  const it = fighter(t);
  t.mock.method(it, "getProfile", () => league.LEAGUE_PROFILE);
  for (const [type, free] of [[4, false], [5, true], [6, true]]) {
    it.setAttribute(league.LEAGUE_TYPE_ATTRIBUTE, type);
    assert.equal(league.leagueOf(it), type);
    if (free) await goesOn(it, I.DRAGON_HUNTER_LANCE);
    else await refused(it, I.DRAGON_HUNTER_LANCE);
    await refused(it, I.RUNE_HASTA, NO_HASTA);
  }
});

test("kitchen weapons need their number of rescues, and the last two the whole quest", async (t) => {
  const it = fighter(t);
  const needs = [[I.WOODEN_SPOON, 1], [I.EGG_WHISK, 2], [I.SPORK, 3], [I.SPATULA, 3], [I.FRYING_PAN, 4], [I.SKEWER, 5],
    [I.ROLLING_PIN, 7], [I.KITCHEN_KNIFE, 8]];
  for (const [id, count] of needs) {
    it.setAttribute(RESCUES, (1 << (count - 1)) - 1);
    await refused(it, id, FURTHER_ALONG);
    it.setAttribute(RESCUES, (1 << count) - 1);
    await goesOn(it, id);
  }
  for (const id of [I.MEAT_TENDERISER, I.CLEAVER]) {
    await refused(it, id, [REFUSED, "You need to complete the Recipe for Disaster quest first."]);
  }
  it.setAttribute(RESCUES, 0);
  const rfd = quest("recipe_for_disaster");
  rfd.setStage(it, rfd.completionValue);
  for (const id of [I.MEAT_TENDERISER, I.CLEAVER, ...needs.map(([each]) => each)]) await goesOn(it, id);
});

test("the crystal halberd needs the Hard Western Provinces Diary", async (t) => {
  const it = fighter(t);
  const halberds = [I.CRYSTAL_HALBERD, I.CRYSTAL_HALBERD_3, I.CRYSTAL_HALBERD_INACTIVE_];
  for (const id of halberds) await refused(it, id);
  PluginManager.emitCustomEvent("diary:complete-all", { player: it });
  for (const id of halberds) await goesOn(it, id);
});

test("the comp ogre bow waits for Grish's lesson", async (t) => {
  const it = fighter(t);
  await refused(it, I.COMP_OGRE_BOW);
  it.setAttribute("zogre-flesh-eaters:make-composite-bow", true);
  await goesOn(it, I.COMP_OGRE_BOW);
});

test("the visage shields need Dragon Slayer I started, not finished", async (t) => {
  const it = fighter(t);
  const shields = [I.DRAGONFIRE_SHIELD, I.DRAGONFIRE_SHIELD_2, I.DRAGONFIRE_WARD, I.DRAGONFIRE_WARD_2,
    I.ANCIENT_WYVERN_SHIELD, I.ANCIENT_WYVERN_SHIELD_2];
  for (const id of shields) await refused(it, id);
  quest("dragon_slayer_i").setStage(it, 1);
  for (const id of shields) await goesOn(it, id);
});

test("the gadderhammer needs Gadderanks dead", async (t) => {
  const it = fighter(t);
  quest("in_aid_of_the_myreque").setStage(it, 260);
  await refused(it, I.GADDERHAMMER);
  quest("in_aid_of_the_myreque").setStage(it, 280);
  await goesOn(it, I.GADDERHAMMER);
});

test("one already worn stays on through a save, comes off, and is refused after that", async (t) => {
  const it = fighter(t);
  it.getInventory().resetItems();
  it.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(I.RUNE_HASTA, 1));
  const codec = new JsonPlayerPersistence();
  const back = fighter(t);
  const saved = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(it), codec.replacer.bind(codec)), codec.reviver.bind(codec));
  codec.hydratePlayerSave(saved).applyToPlayer(back);
  W.tick(3);
  assert.equal(back.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), I.RUNE_HASTA);
  back.messages.length = 0;
  await W.click(back, EQUIPMENT_GROUP, WORN_WEAPON_CHILD, -1);
  W.tick(2);
  assert.equal(back.getInventory().getAmount(I.RUNE_HASTA), 1, "Remove puts it in the pack");
  assert.deepEqual(back.messages, []);
  await refused(back, I.RUNE_HASTA, NO_HASTA);
});
