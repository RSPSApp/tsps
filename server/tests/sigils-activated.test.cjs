// Run after `yarn build`: node --test tests/sigils-activated.test.cjs
//
// The activated sigils (docs/deadman-sigils.md): Specialised Strikes, Porcupine and Finality through the real item action,
// the special cost event and the combat hooks. Time is faked through the game tick (World.getProcessCycle).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const DATA = require("../plugins/items/sigils/data/sigils.json");

let core;
let next = 9100;
before(async () => {
  PluginManager.pluginConfigCache = { "DeadmanMode:enabled": true };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

function actor(t, sigil) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setIndex(next++);
  player.setUsername("sigact" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), send(text, ...rest));
  t.after(() => player.setRegistered(false));
  const entry = DATA.sigils.find((x) => x.name === `Sigil of ${sigil}`);
  player.getInventory().add(new core.Item(entry.attuned, 1), false);
  const slot = player.getInventory().getSlotForItemId(entry.attuned);
  const use = (option) => PluginManager.emitItemAction({ player, interfaceId: core.Inventory.INTERFACE_ID, item: player.getInventory().getItems()[slot], itemId: entry.attuned, slot,
    clickType: core.CacheDefinitions.getItem(entry.attuned).inventoryActions.indexOf(option) + 1, option, handled: false });
  return { player, messages, use };
}
let tick = 0;
const at = (t, ticks) => { tick = ticks; if (!core.World.getProcessCycle.mock) t.mock.method(core.World, "getProcessCycle", () => tick); };
const special = (player, cost) => { const q = { player, specialId: 1, cost, available: 100, allow: false, phase: "check" }; PluginManager.emitCustomEvent("combat-special:cost", q); return q; };

test("Specialised Strikes: next special costs 10 less for 12 seconds, once, then a 10 second cooldown", (t) => {
  at(t, 100);
  const { player, messages, use } = actor(t, "Specialised Strikes");
  assert.equal(special(player, 50).cost, 50, "not activated yet");
  assert.ok(use("Activate"));
  assert.match(messages.at(-1), /12 seconds/);
  assert.equal(special(player, 50).cost, 40);
  assert.equal(special(player, 10).cost, 10, "a special costing 10 or less is not cheaper");
  const drain = { player, specialId: 1, cost: 50, available: 100, allow: false, phase: "drain" };
  PluginManager.emitCustomEvent("combat-special:cost", drain);
  assert.equal(drain.cost, 40);
  assert.equal(special(player, 50).cost, 50, "used up");
  use("Activate");
  assert.match(messages.at(-1), /cooldown/);
  at(t, 100 + 19);
  use("Activate");
  assert.match(messages.at(-1), /You activate/);
  at(t, 100 + 19 + 22);
  assert.equal(special(player, 50).cost, 50, "ran out unused");
});

test("Finality: the next special rolls accurate within 12 seconds, an ordinary attack does not use it", (t) => {
  at(t, 100);
  const { player, use } = actor(t, "Finality");
  const roll = () => { const r = { attacker: player, target: {}, combatType: 0, forceAccurate: false, bypassProtectionPrayer: false }; PluginManager.emitCombatHitRoll(r); return r.forceAccurate; };
  player.isSpecialActivated = () => true;
  assert.equal(roll(), false, "not activated");
  use("Activate");
  player.isSpecialActivated = () => false;
  assert.equal(roll(), false, "an ordinary attack");
  player.isSpecialActivated = () => true;
  assert.equal(roll(), true);
  assert.equal(roll(), true, "the special's second hit");
  PluginManager.emitCustomEvent("combat:attack-finished", { attacker: player, target: {}, method: null });
  assert.equal(roll(), false, "used up");
});

/** Trains Attack, Strength, Defence and Hitpoints to `level` (combat level 80 at 70, 81 at 71). */
function train(player, level) {
  const { Skill } = require("../dist/game/model/Skill");
  const { SkillManager } = require("../dist/game/content/skill/SkillManager");
  const skills = player.getSkillManager();
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.HITPOINTS]) {
    skills.setExperience(skill, SkillManager.getExperienceForLevel(level));
    skills.setMaxLevel(skill, level).setCurrentLevel(skill, level, false);
  }
}

test("Porcupine reflects to the attacker of a hit taken for 25 seconds: 2 up to combat level 80, 4 from 81", (t) => {
  at(t, 100);
  const { player, use } = actor(t, "the Porcupine");
  train(player, 71);
  const queued = [];
  const attacker = { isPlayer: () => false, isNpc: () => true, getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => queued.push(...hits.map((h) => (assert.equal(h.getSource(), player), h.getDamage()))) }) }) };
  t.mock.method(core.CombatFactory, "canReceiveRecoil", () => true);
  const hitMe = (...n) => PluginManager.emitCombatHitResolved({ attacker, target: player, hit: { getHits: () => n.map((d) => new HitDamage(d, core.HitMask.RED)) } });
  hitMe(7);
  assert.deepEqual(queued, [], "not activated");
  use("Activate");
  hitMe(7);
  hitMe(0);
  assert.deepEqual(queued, [4], "a landed hit only, nothing for a blocked one");
  hitMe(3, 2);
  assert.deepEqual(queued.splice(1), [4, 4], "each hitsplat of a special");
  train(player, 70);
  assert.equal(player.getSkillManager().getCombatLevel(), 80);
  hitMe(7);
  assert.deepEqual(queued.splice(1), [2], "combat level 80");
  train(player, 71);
  assert.equal(player.getSkillManager().getCombatLevel(), 81);
  hitMe(7);
  assert.deepEqual(queued.splice(1), [4], "combat level 81");
  at(t, 100 + 44);
  hitMe(7);
  assert.deepEqual(queued, [4], "ended");
});

test("Check says active, cooldown or ready", (t) => {
  at(t, 100);
  const { messages, use } = actor(t, "Finality");
  use("Check");
  assert.match(messages.at(-1), /ready/);
  use("Activate");
  use("Check");
  assert.match(messages.at(-1), /active for 12 more seconds/);
});

test("a banked sigil does nothing, and a relog keeps the cooldown", (t) => {
  at(t, 100);
  const first = actor(t, "Specialised Strikes");
  first.use("Activate");
  const entry = DATA.sigils.find((x) => x.name === "Sigil of Specialised Strikes");
  first.player.getInventory().resetItems();
  first.player.getBank(0).add(new core.Item(entry.attuned, 1), false);
  assert.equal(special(first.player, 50).cost, 50);
  const again = actor(t, "Specialised Strikes");
  again.player.setUsername(first.player.getUsername());
  again.use("Activate");
  assert.match(again.messages.at(-1), /already active|cooldown/);
});

test("Finality forces the claws' first roll and is spent with the swing", (t) => {
  at(t, 100);
  const { player, use } = actor(t, "Finality");
  use("Activate");
  const claws = () => { const r = { attacker: player, target: {}, accuracyRolls: [{ forceAccurate: false }, { forceAccurate: false }] }; PluginManager.emitCustomEvent("combat:first-successful-accuracy", r); return r.accuracyRolls[0].forceAccurate; };
  assert.equal(claws(), true);
  PluginManager.emitCustomEvent("combat:attack-finished", { attacker: player, target: {}, method: null });
  assert.equal(claws(), false);
});
