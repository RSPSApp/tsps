// Run after `yarn build`: node --test tests/blue-moon-spear-yama.test.cjs
// Break Shackles on Yama (Wiki, Blue Moon spear): he counts as bound for good in his final phase, "guaranteeing a hit and
// granting the maximum damage increase"; before it he is not bound. Without the armour set the special says so and switches
// off. Every plugin loaded, a real Player and Yama NPC, the registered special's own method and its real hit. The special also
// frees him from the centre (Wiki, Yama/Strategies): in a real fight, with real attacks, he then chases the player.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const Common = require("../plugins/bosses/yama/Common.Yama");
const Domain = require("../plugins/bosses/yama/Domain.Yama");
const Fight = require("../plugins/bosses/yama/Fight.Yama");
const Attacks = require("../plugins/bosses/yama/Attacks.Yama");
const Flares = require("../plugins/bosses/yama/Flares.Yama");

let core, I;
before(async () => {
  core = await boot();
  new NpcDefinitionLoader().load();
  I = core.ItemIdentifiers;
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
  let released = 0;
  yama.__yamaFight = { phase, release: () => { released++; } };
  t.after(() => { core.World.unregisterNpcPosition(yama); core.World.unregisterPlayerPosition(player); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  CombatSpecial.assign(player);
  const special = player.getCombatSpecial();
  assert.equal(special?.getCombatMethod()?.constructor.name, "BlueMoonSpearCombatMethod");
  player.setSpecialPercentage(100);
  player.setSpecialActivated(true);
  return { player, yama, messages, special, method: special.getCombatMethod(), released: () => released };
}

test("in his final phase Yama is hit for certain, with the whole 112.5% damage bonus", (t) => {
  const { player, yama, special, method, released } = scene(t, 3);
  assert.equal(method.canAttack(player, yama), true);
  method.start(player, yama);
  assert.equal(released(), 1, "freed by the swing itself, whatever the hit then does");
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
    const { player, yama, special, method, released } = scene(t, phase);
    method.start(player, yama);
    assert.equal(released(), 0);
    const traits = special.getTraitsFor(player);
    assert.deepEqual([Boolean(traits.guaranteedHit), traits.damageMultiplier, traits.accuracyMultiplier], [false, 1, 1], `phase ${phase}`);
  }
});

test("without the armour set the special says why and switches off, at no cost", (t) => {
  const { player, yama, method, messages, released } = scene(t, 3, { armour: false });
  assert.equal(method.canAttack(player, yama), false);
  assert.equal(released(), 0);
  assert.deepEqual(messages, ["You need to wear the full Blue Moon armour set to use this special attack."]);
  assert.equal(player.isSpecialActivated(), false);
  assert.equal(player.getSpecialPercentage(), 100);
});

const SET = ["Blue Moon spear", "Blue Moon helm", "Blue Moon chestplate", "Blue Moon tassets"];
/** On the arena's floor, out of his melee reach in the centre: north of him, and in its corners. */
const NORTH = [1503, 10088], CORNER = [1490, 10070], EAST = [1514, 10072];

/** A real challenge brought to phase 3 with him in the centre, as the Judge's death leaves him. */
async function finalPhase(t, equipment = SET) {
  const v = await bossVisit(t, { at: [3222, 3218], equipment, quests: { all: "complete", "A Kingdom Divided": "complete" } });
  // More than any tick here can take.
  const keep = v.tick;
  v.tick = (action) => { v.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 1500, false); keep(action); };
  v.survives = false;
  v.ticks = (count) => { for (let i = 0; i < count; i++) v.tick(); };
  Domain.enter(v.player);
  v.ticks(8);
  v.session = Domain.sessionOf(v.player);
  v.challenge = () => {
    Fight.challenge(v.session);
    v.fight = v.session.fight;
    for (let i = 0; i < 40 && v.fight.state !== "fighting"; i++) v.tick();
    v.yama = v.fight.yama;
    v.yama.setLocation(v.session.tile(Common.data.fight.yamaTile));
    v.fight.startPhase(3);
    v.stand(v.session.tile([...NORTH, 0]));
    v.tick();
  };
  v.at = () => v.session.worldTile(v.yama.getLocation()).slice(0, 2);
  v.blocked = () => v.yama.getMovementQueue().isMovementBlocked();
  /** The special bar on and a click on Attack, from beside him; true once its energy went. */
  v.special = () => {
    const [x, y] = v.at();
    v.stand(v.session.tile([x + 2, y + v.yama.getSize(), 0]));
    v.player.setSpecialPercentage(100);
    v.tick(() => {
      if (!v.player.isSpecialActivated()) CombatSpecial.activate(v.player);
      v.clickNpc(v.yama, "Attack");
    });
    for (let i = 0; i < 10 && v.player.isSpecialActivated(); i++) v.tick();
    v.player.getCombat().reset();
    return v.player.getSpecialPercentage() < 100;
  };
  /** Ticks until he stands beside a player at `tile`, or null. Without void flares, which can stand in his way. */
  v.reaches = (tile, limit = 30) => {
    v.stand(v.session.tile([...tile, 0]));
    for (let i = 1; i <= limit; i++) {
      Flares.clear(v.fight);
      v.tick();
      if (Attacks.adjacent(v.fight)) return i;
    }
    return null;
  };
  v.challenge();
  return v;
}

test("in a real fight the special frees him from the centre, and he chases the player for the rest of the phase", async (t) => {
  const v = await finalPhase(t);
  const centre = v.at();
  assert.equal(v.blocked(), true);
  assert.equal(v.reaches(CORNER), null, "before the special he stays");
  assert.deepEqual(v.at(), centre);
  assert.equal(v.special(), true);
  assert.equal(v.blocked(), false);
  for (const tile of [CORNER, NORTH, EAST]) {
    assert.notEqual(v.reaches(tile), null, `he reaches ${tile}`);
    const turn = v.fight.phaseThree.beat;
    v.ticks(8);
    assert.ok(v.fight.phaseThree.beat > turn, "his turns go on");
  }
  // A second special still counts him as bound, and leaves him free.
  const asked = { target: v.yama, bound: false };
  PM.emitCustomEvent("combat:bound-for-good", asked);
  assert.equal(asked.bound, true);
  assert.equal(v.special(), true);
  assert.notEqual(v.reaches(CORNER), null);
});

test("a refused special frees nobody, and a new fight has him in the centre again", async (t) => {
  const bare = await finalPhase(t, ["Blue Moon spear"]);
  assert.equal(bare.special(), false);
  assert.equal(bare.blocked(), true);

  const v = await finalPhase(t);
  assert.equal(v.special(), true);
  const freed = v.yama;
  v.fight.flee();
  v.challenge();
  assert.ok(v.yama !== freed);
  assert.equal(v.blocked(), true);
  const centre = v.at();
  assert.equal(v.reaches(CORNER), null);
  assert.deepEqual(v.at(), centre);
});
