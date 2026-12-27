// Run after `yarn build`: node --test tests/blue-moon-spear-yama.test.cjs
// Break Shackles on Yama (Wiki, Blue Moon spear): he counts as bound for good in his final phase, "guaranteeing a hit and
// granting the maximum damage increase"; before it he is not bound. Without the armour set the special says so and switches
// off. Every plugin loaded, a real Player and Yama NPC, the registered special's own method and its real hit.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const Common = require("../plugins/bosses/yama/Common.Yama");

let core, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 7300;
function scene(t, phase, { armour = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("spear" + player.getIndex());
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3222, 3218, 0));
  const messages = [];
  t.mock.method(player.getPacketSender(), "sendMessage", (text) => { messages.push(text); return player.getPacketSender(); });
  const { WEAPON_SLOT, HEAD_SLOT, BODY_SLOT, LEG_SLOT } = core.Equipment;
  player.getEquipment().set(WEAPON_SLOT, new core.Item(I.BLUE_MOON_SPEAR, 1));
  if (armour) {
    player.getEquipment().set(HEAD_SLOT, new core.Item(I.BLUE_MOON_HELM, 1));
    player.getEquipment().set(BODY_SLOT, new core.Item(I.BLUE_MOON_CHESTPLATE, 1));
    player.getEquipment().set(LEG_SLOT, new core.Item(I.BLUE_MOON_TASSETS, 1));
  }
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.MAGIC]) {
    player.getSkillManager().setMaxLevel(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  const yama = core.NPC.create(Common.data.npcs.yama, new core.Location(3223, 3218, 0));
  yama.__yamaFight = { phase };
  t.after(() => { core.World.unregisterNpcPosition(yama); core.World.unregisterPlayerPosition(player); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  CombatSpecial.assign(player);
  const special = player.getCombatSpecial();
  assert.equal(special?.getCombatMethod()?.constructor.name, "BlueMoonSpearCombatMethod");
  player.setSpecialPercentage(100);
  player.setSpecialActivated(true);
  return { player, yama, messages, special, method: special.getCombatMethod() };
}

test("in his final phase Yama is hit for certain, with the whole 112.5% damage bonus", (t) => {
  const { player, yama, special, method } = scene(t, 3);
  assert.equal(method.canAttack(player, yama), true);
  method.start(player, yama);
  const traits = special.getTraitsFor(player);
  assert.equal(traits.guaranteedHit, true);
  assert.equal(traits.damageMultiplier, 2.125);
  assert.equal(traits.accuracyMultiplier, 1, "a finite number for the roll the certain hit skips");
  // The worst roll there is: a certain hit lands all the same.
  t.mock.method(Math, "random", () => 0.999999);
  for (const hit of method.hits(player, yama)) assert.equal(hit.isAccurate(), true);
  assert.equal(player.getSpecialPercentage(), 50);
});

test("before his final phase he is not bound: no bonus and no certain hit", (t) => {
  for (const phase of [1, 2]) {
    const { player, yama, special, method } = scene(t, phase);
    method.start(player, yama);
    const traits = special.getTraitsFor(player);
    assert.deepEqual([Boolean(traits.guaranteedHit), traits.damageMultiplier, traits.accuracyMultiplier], [false, 1, 1], `phase ${phase}`);
  }
});

test("without the armour set the special says why and switches off, at no cost", (t) => {
  const { player, yama, method, messages } = scene(t, 3, { armour: false });
  assert.equal(method.canAttack(player, yama), false);
  assert.deepEqual(messages, ["You need to wear the full Blue Moon armour set to use this special attack."]);
  assert.equal(player.isSpecialActivated(), false);
  assert.equal(player.getSpecialPercentage(), 100);
});
