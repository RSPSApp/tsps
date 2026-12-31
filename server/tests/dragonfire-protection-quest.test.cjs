// Run after `yarn build`: node --test tests/dragonfire-protection-quest.test.cjs
// Protection from dragonfire waits for Dragon Slayer I to be started, with every plugin loaded and the client's own clicks.
// Wiki (Antifire potion): "Trying to drink the potion before starting Dragon Slayer I gives the message You must have started
// the Dragon Slayer I quest to drink this potion."; every other antifire's and mix's page: "it may only be used after starting
// Dragon Slayer I"; Anti-dragon shield: "can only be equipped if the player has started Dragon Slayer I".
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
require("./helpers/quest-requirements-on.cjs");
const W = require("./helpers/boss-world.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Runtime = require("../plugins/quests/QuestRuntime");
const { DragonfireProtectionTier: Tier, getDragonfirePotionTier } = require("../plugins/combat/DragonfireProtection");

const TILE = [3222, 3218, 0];
const REFUSED = "You must have started the Dragon Slayer I quest to drink this potion.";
const REQUIREMENTS = "quests:equipment-requirements";
/** Each antifire by its fullest dose and the next, with what it protects as. */
const POTIONS = [
  ["ANTIFIRE_POTION_4_", "ANTIFIRE_POTION_3_", "ANTIFIRE"], ["EXTENDED_ANTIFIRE_4_", "EXTENDED_ANTIFIRE_3_", "ANTIFIRE"],
  ["SUPER_ANTIFIRE_POTION_4_", "SUPER_ANTIFIRE_POTION_3_", "SUPER_ANTIFIRE"],
  ["EXTENDED_SUPER_ANTIFIRE_4_", "EXTENDED_SUPER_ANTIFIRE_3_", "SUPER_ANTIFIRE"],
  ["ANTIFIRE_MIX_2_", "ANTIFIRE_MIX_1_", "ANTIFIRE"], ["EXTENDED_ANTIFIRE_MIX_2_", "EXTENDED_ANTIFIRE_MIX_1_", "ANTIFIRE"],
  ["SUPER_ANTIFIRE_MIX_2_", "SUPER_ANTIFIRE_MIX_1_", "SUPER_ANTIFIRE"],
  ["EXTENDED_SUPER_ANTIFIRE_MIX_2_", "EXTENDED_SUPER_ANTIFIRE_MIX_1_", "SUPER_ANTIFIRE"],
];
let core, I;

before(async () => {
  ({ core } = await W.start([TILE], { questsDone: false }));
  I = core.ItemIdentifiers;
});
after(() => W.stop());

const dragonSlayer = () => Runtime.getRegisteredQuests().find((quest) => quest.name === "Dragon Slayer I");
const start = (it) => dragonSlayer().setStage(it, 1);
const has = (it, name) => it.getInventory().getAmount(I[name]);

/** The client's Drink on a full `name`, the player's last one long behind them. */
async function drink(it, name) {
  it.getInventory().resetItems();
  it.getInventory().adds(I[name], 1);
  it.messages.length = 0;
  await W.clickItem(it, I[name], "Drink");
  W.tick(5);
}

for (const [full, less, tier] of POTIONS) {
  test(`${full} is refused until Dragon Slayer I is started`, async (t) => {
    const it = W.player(t, TILE);
    assert.ok(!dragonSlayer().isStarted(it));
    await drink(it, full);
    assert.deepEqual(it.messages, [REFUSED]);
    assert.deepEqual([has(it, full), has(it, less)], [1, 0], "no dose is drunk");
    assert.ok(getDragonfirePotionTier(it) < Tier.ANTIFIRE, "and nothing protects them");

    start(it);
    await drink(it, full);
    assert.ok(!it.messages.includes(REFUSED));
    assert.deepEqual([has(it, full), has(it, less)], [0, 1]);
    assert.equal(getDragonfirePotionTier(it), Tier[tier]);
  });
}

test("another potion is drunk without the quest", async (t) => {
  const it = W.player(t, TILE);
  await drink(it, "SUPERANTIPOISON_4_");
  assert.deepEqual([has(it, "SUPERANTIPOISON_4_"), has(it, "SUPERANTIPOISON_3_")], [0, 1]);
});

test("an anti-dragon shield is worn once the quest is started, as the shields made from it", async (t) => {
  const it = W.player(t, TILE);
  const worn = () => it.getEquipment().get(core.Equipment.SHIELD_SLOT)?.getId();
  for (const [name, option] of [["ANTI_DRAGON_SHIELD", "Wear"], ["DRAGONFIRE_SHIELD_2", "Wield"], ["DRAGONFIRE_WARD_2", "Wield"]]) {
    it.getInventory().adds(I[name], 1);
    it.messages.length = 0;
    await W.clickItem(it, I[name], option);
    W.tick(2);
    assert.notEqual(worn(), I[name], name);
    assert.deepEqual(it.messages, [`You have not earned the right to ${option.toLowerCase()} this yet.`], name);
  }
  start(it);
  await W.clickItem(it, I.ANTI_DRAGON_SHIELD, "Wear");
  W.tick(2);
  assert.equal(worn(), I.ANTI_DRAGON_SHIELD);
});

test("a world that lifts the quests' requirements lifts these too", async (t) => {
  const config = PluginManager.getPluginConfig;
  t.mock.method(PluginManager, "getPluginConfig", (key, ...rest) => key === REQUIREMENTS ? false : config.call(PluginManager, key, ...rest));
  const it = W.player(t, TILE);
  await drink(it, "ANTIFIRE_POTION_4_");
  assert.equal(getDragonfirePotionTier(it), Tier.ANTIFIRE);
  it.getInventory().adds(I.ANTI_DRAGON_SHIELD, 1);
  await W.clickItem(it, I.ANTI_DRAGON_SHIELD, "Wear");
  W.tick(2);
  assert.equal(it.getEquipment().get(core.Equipment.SHIELD_SLOT)?.getId(), I.ANTI_DRAGON_SHIELD);
});
