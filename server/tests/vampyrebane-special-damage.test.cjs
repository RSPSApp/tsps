// Run after `yarn build`: node --test tests/vampyrebane-special-damage.test.cjs
// Weapons a vampyre's tier shuts out deal 0 with their special attack and bolt effects too (docs/vampyre-tiers.md).
// Every plugin loaded, a player who logged in, a wielded weapon, the special attack orb, Attack clicks and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("vampyrebane-special-damage");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");

const VYREWATCH = 3717, DAMIEN = 9564, JUVINATE = 3694, GREATER_DEMON = 2025;
let core, I, specialOrb;
let next = 0;
const queued = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.CombatPoisonData.init(); // GameBuilder does this at startup
  PM.emitServerStartup({});
  specialOrb = CacheDefinitions.getComponentId("orbs:specbutton");
  PM.createApi("VampyrebaneSpecialDamageObserver").onCustomEvent("combat:hit-queued", ({ hit }) => queued.push(hit));
});

function channel() {
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true, isOpen: () => true, send: () => true,
    onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {},
  };
}

function enter(x, y) {
  const name = `tierspec${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS", "RANGED", "MAGIC"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  }
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
  player.setAutoRetaliate(false);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  return { connection, player };
}

/** One attack that passes its accuracy roll on a fresh `npcId`: its hits, and what they paid once the last had landed. */
function attack(t, npcId, { weapon, ammo, gear = {}, special = true, bolt = false, spell = null }) {
  const x = 3100, y = 3580;
  const { connection, player } = enter(x, y);
  const npc = new NPC(npcId, new core.Location(x + (ammo ? 3 : 1), y, 0));
  World.getAddNPCQueue().push(npc);
  for (const [slot, id] of Object.entries({ ...gear, ...(ammo ? { AMMUNITION_SLOT: ammo } : {}) })) {
    player.getEquipment().setItem(core.Equipment[slot], new core.Item(I[id], slot === "AMMUNITION_SLOT" ? 100 : 1));
  }
  player.getInventory().adds(I[weapon], 1);
  if (spell) for (const rune of ["AIR_RUNE", "MIND_RUNE"]) player.getInventory().adds(I[rune], 10);
  World.process();
  connection.dispatch([{ type: "inventory_action", slot: 0, itemId: I[weapon], widgetId: core.Inventory.INTERFACE_ID, option: "Wield" }]);
  World.process();
  assert.equal(player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), I[weapon], "wielded");
  player.setSpecialPercentage(100);
  if (bolt) player.setAttribute("enchanted-bolts:force-proc", true);
  npc.setMovementLocked?.(true);

  queued.length = 0;
  const mocks = [t.mock.method(Math, "random", () => 0.5), t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => true)];
  if (special) connection.dispatch([{ type: "widget_action", widgetId: specialOrb, groupId: specialOrb >>> 16, childId: specialOrb & 0xffff, buttonNum: 1 }]);
  if (spell) player.getCombat().setCastSpell(core.CombatSpells[spell]);
  const skills = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "HITPOINTS"];
  const experience = () => skills.reduce((sum, skill) => sum + player.getSkillManager().getExperience(core.Skill[skill]), 0);
  const before = experience();
  player.getCombat().attack(npc);
  for (let tick = 0; tick < 6 && queued.length === 0; tick++) World.process();
  const health = player.getHitpoints(); // what the attack cost, before the monster hits back
  player.getCombat().setTarget(null);
  for (let tick = 0; tick < 5; tick++) World.process();
  for (const mocked of mocks) mocked.mock.restore();
  World.getPlayers().remove(player);
  core.TaskManager.cancelTasks(player);
  World.getRemoveNPCQueue().push(npc);
  World.process();
  const hits = queued.filter((hit) => hit.getAttacker() === player);
  assert.ok(hits.length > 0, `${weapon} attacked ${npcId}`);
  return { damage: hits.map((hit) => hit.getTotalDamage()), energy: player.getSpecialPercentage(), experience: experience() - before, health };
}

const total = (result) => result.damage.reduce((sum, damage) => sum + damage, 0);

/** Attacks that set or add damage after the max hit. */
const CASES = {
  "Descent of Dragons": { weapon: "DARK_BOW", ammo: "DRAGON_ARROW" },
  "Descent of Darkness": { weapon: "DARK_BOW", ammo: "RUNE_ARROW" },
  "a Zaryte crossbow special with opal dragon bolts (e)": { weapon: "ZARYTE_CROSSBOW", ammo: "OPAL_DRAGON_BOLTS_E_", bolt: true },
  "an Armadyl crossbow special with ruby bolts (e)": { weapon: "ARMADYL_CROSSBOW", ammo: "RUBY_BOLTS_E_", bolt: true },
  "pearl bolts (e)": { weapon: "RUNE_CROSSBOW", ammo: "PEARL_BOLTS_E_", bolt: true, special: false },
  "dragonstone bolts (e)": { weapon: "RUNE_CROSSBOW", ammo: "DRAGONSTONE_BOLTS_E_", bolt: true, special: false },
  "seeking arrows": { weapon: "MAGIC_SHORTBOW", ammo: "SEEKING_RUNE_ARROW", special: false },
  "Hammer Blow": { weapon: "GRANITE_HAMMER" },
  "Saradomin's Lightning": { weapon: "SARADOMIN_SWORD" },
  "dragon claws": { weapon: "DRAGON_CLAWS" },
};


for (const [label, options] of Object.entries(CASES)) {
  test(`a vampyre of tier 2 or 3 takes 0 from ${label}, which spends what it always does`, (t) => {
    const demon = attack(t, GREATER_DEMON, options);
    assert.ok(total(demon) > 0 && demon.experience > 0, "another monster is hurt");
    for (const id of [VYREWATCH, DAMIEN, JUVINATE]) {
      const vampyre = attack(t, id, options);
      assert.deepEqual(vampyre.damage, demon.damage.map(() => 0), `${id}`);
      assert.equal(vampyre.experience, 0, `${id} pays no experience`);
      assert.equal(vampyre.energy, demon.energy, `${id} special attack energy`);
      if (options.ammo) assert.equal(vampyre.health, demon.health, `${id} the ruby bolts' price`);
    }
  });
}

test("the weapons that work on a tier still hurt it", (t) => {
  for (const weapon of ["IVANDIS_FLAIL", "BLISTERWOOD_SICKLE", "BLISTERWOOD_FLAIL", "HALLOWED_FLAIL", "SUNSPEAR"]) {
    for (const id of [VYREWATCH, DAMIEN, JUVINATE]) assert.ok(total(attack(t, id, { weapon, special: false })) > 0, `${weapon} on ${id}`);
  }
  for (const id of [VYREWATCH, DAMIEN, JUVINATE]) assert.ok(total(attack(t, id, { weapon: "SUNSPEAR" })) > 0, `the Sunspear's special on ${id}`);
  const silver = { weapon: "RUNE_CROSSBOW", ammo: "SILVER_BOLTS", special: false };
  assert.ok(total(attack(t, JUVINATE, silver)) > 0, "silver bolts on tier 2");
  assert.equal(total(attack(t, VYREWATCH, silver)), 0, "silver bolts on tier 3");
});

test("Efaritay's aid lets other weapons hurt tier 2, not tier 3", (t) => {
  for (const options of [CASES["Descent of Dragons"], CASES["Hammer Blow"], { weapon: "ABYSSAL_WHIP", special: false }]) {
    const gear = { RING_SLOT: "EFARITAYS_AID" };
    assert.ok(total(attack(t, JUVINATE, { ...options, gear })) > 0, `${options.weapon} on tier 2`);
    assert.equal(total(attack(t, VYREWATCH, { ...options, gear })), 0, `${options.weapon} on tier 3`);
  }
});

test("a spell still hurts a tier 3 vampyre, whatever weapon is wielded", (t) => {
  assert.ok(total(attack(t, VYREWATCH, { weapon: "SARADOMIN_SWORD", special: false, spell: "WIND_STRIKE" })) > 0);
});
