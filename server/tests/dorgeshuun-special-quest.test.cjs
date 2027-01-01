// Run after `yarn build`: node --test tests/dorgeshuun-special-quest.test.cjs
// Backstab and Snipe wait for Death to the Dorgeshuun, with every plugin loaded and the client's own clicks on the special
// attack orb. Wiki (Bone dagger): "While the weapon can be used prior to the Death to the Dorgeshuun quest, the special
// attack can only be used after completion"; (Dorgeshuun crossbow): "The special attack requires completion of the quest".
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
require("./helpers/quest-requirements-on.cjs");
const W = require("./helpers/boss-world.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Runtime = require("../plugins/quests/QuestRuntime");

const TILE = [3222, 3218, 0];
const REFUSED = "You need to complete Death to the Dorgeshuun to use this special attack.";
const REQUIREMENTS = "quests:equipment-requirements";
const WEAPONS = ["BONE_DAGGER", "BONE_DAGGER_P_", "BONE_DAGGER_P_PLUS_", "BONE_DAGGER_P_PLUS_PLUS_", "DORGESHUUN_CROSSBOW"];
let core;

before(async () => { ({ core } = await W.start([TILE], { questsDone: false })); });
after(() => W.stop());

const quest = () => Runtime.getRegisteredQuests().find((each) => each.key === "death_to_the_dorgeshuun");
const finish = (it) => quest().setStage(it, quest().completionValue);

/** Clicks the special attack orb by the minimap. */
async function clickOrb(it) {
  it.messages.length = 0;
  const orb = core.CacheDefinitions.getComponentId("orbs:specbutton");
  await W.click(it, orb >>> 16, orb & 0xffff, -1);
  W.tick();
}

for (const name of WEAPONS) {
  test(`${name}: its special is refused until Death to the Dorgeshuun is done`, async (t) => {
    const it = W.player(t, TILE);
    W.wear(it, name);
    it.setSpecialPercentage(100);
    assert.ok(!quest().isComplete(it));
    await clickOrb(it);
    assert.equal(it.isSpecialActivated(), false);
    assert.deepEqual(it.messages, [REFUSED]);
    assert.equal(it.getSpecialPercentage(), 100);

    finish(it);
    await clickOrb(it);
    assert.equal(it.isSpecialActivated(), true);
    assert.deepEqual(it.messages, []);
  });
}

test("another weapon's special needs no such quest", async (t) => {
  const it = W.player(t, TILE);
  W.wear(it, "ABYSSAL_WHIP");
  it.setSpecialPercentage(100);
  await clickOrb(it);
  assert.equal(it.isSpecialActivated(), true);
});

test("a world that lifts the quests' requirements, and content that hands the weapon out, lift this one", async (t) => {
  const it = W.player(t, TILE);
  W.wear(it, "BONE_DAGGER");
  it.setSpecialPercentage(100);
  const waive = (request) => { if (request.player === it && request.itemId === core.ItemIdentifiers.BONE_DAGGER) request.waived = true; };
  const emit = PluginManager.emitCustomEvent;
  const waiver = t.mock.method(PluginManager, "emitCustomEvent", (event, payload, ...rest) => {
    if (event === "quest:equipment-waived") waive(payload);
    return emit.call(PluginManager, event, payload, ...rest);
  });
  await clickOrb(it);
  assert.equal(it.isSpecialActivated(), true, "waived");
  waiver.mock.restore();
  it.setSpecialActivated(false);
  await clickOrb(it);
  assert.equal(it.isSpecialActivated(), false);

  const config = PluginManager.getPluginConfig;
  t.mock.method(PluginManager, "getPluginConfig", (key, ...rest) => key === REQUIREMENTS ? false : config.call(PluginManager, key, ...rest));
  await clickOrb(it);
  assert.equal(it.isSpecialActivated(), true, "a world without them");
});
