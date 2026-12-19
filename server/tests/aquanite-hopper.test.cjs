// Run after `yarn build`: node --test tests/aquanite-hopper.test.cjs
// The Aquanite hopper's second crossbow shot (Wiki: Aquanite hopper): 11% chance, 33.3% reduced
// accuracy, 66.7% reduced damage, 66.7% reduced bolt effect chance and none after the first shot's.
// Real engine: every plugin loaded, a real Player and NPC, real PendingHits.
process.env.DISABLE_PLAYER_BOTS = "1";
require("./helpers/isolated-plugin-runtime.cjs")("aquanite-hopper");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Hopper = require("../plugins/combat/effects/AquaniteHopper.EquipmentEffects");

const HILL_GIANT = 2098;
let core;
let I;
let next = 9870;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  await new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function archer(t, { hopper = true, bolts = 100, boltId = I.RUNITE_BOLTS } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("hopper" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3200, 3200, 0));
  p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  const skills = p.getSkillManager();
  skills.setMaxLevel(core.Skill.RANGED, 99);
  skills.setCurrentLevels(core.Skill.RANGED, 99);
  const equipment = p.getEquipment();
  equipment.setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.RUNE_CROSSBOW));
  equipment.setItem(core.Equipment.AMMUNITION_SLOT, bolts > 0 ? new core.Item(boltId, bolts) : new core.Item(-1));
  equipment.setItem(core.Equipment.SHIELD_SLOT, hopper ? new core.Item(I.AQUANITE_HOPPER) : new core.Item(-1));
  p.setWeapon(core.WeaponInterfaces.CROSSBOW);
  p.setFightType(core.FightType.CROSSBOW_RAPID);
  core.BonusManager.update(p);
  p.getCombat().setRangedWeapon(core.RangedWeapon.getFor(p));
  p.getCombat().setAmmunition(core.Ammunition.getFor(p));
  return p;
}

function giant() {
  const npc = new core.NPC(HILL_GIANT, new core.Location(3203, 3200, 0));
  npc.setHitpoints(1000);
  const queued = [];
  npc.getCombat().getHitQueue().addPendingHit = (hit) => queued.push(hit);
  return Object.assign(npc, { queued });
}

/**
 * Fires one crossbow shot at `npc` as Combat does (the hit built and queued, then the swing finished)
 * with Math.random fixed at `random`; returns the first shot and the extra hits queued after it.
 */
function shoot(t, p, npc, random) {
  t.mock.method(Math, "random", () => random);
  const first = new core.PendingHit(p, npc, core.CombatFactory.RANGED_COMBAT, 2);
  core.CombatFactory.addPendingHit(first);
  PM.emitCustomEvent("combat:attack-finished", { attacker: p, target: npc, method: core.CombatFactory.RANGED_COMBAT });
  t.mock.restoreAll();
  // The first shot is queued first; the second follows it when the swing finishes.
  assert.equal(npc.queued[0], first);
  return { first, queued: npc.queued.slice(1) };
}

const bolts = (p) => p.getEquipment().get(core.Equipment.AMMUNITION_SLOT).getAmount();

test("a roll under 11% fires a second shot that lands with the first and fires a bolt", (t) => {
  const p = archer(t);
  const { first, queued } = shoot(t, p, giant(), 0.1);
  assert.equal(queued.length, 1);
  const [second] = queued;
  assert.equal(second.getDelay(), first.getDelay());
  assert.equal(second.getCombatType(), core.CombatType.RANGED);
  assert.ok(Hopper._test.secondShots.get(second) === first);
  assert.equal(bolts(p), 99, "the second shot fires a bolt; the first is paid by the swing");
});

test("the second shot deals a third of the same roll", (t) => {
  const p = archer(t);
  const { first, queued } = shoot(t, p, giant(), 0.1);
  assert.ok(first.isAccurate() && first.getTotalDamage() >= 3, `first shot ${first.getTotalDamage()}`);
  assert.equal(queued[0].getTotalDamage(), Math.floor(first.getTotalDamage() / 3));
});

test("the second shot's attack roll is two thirds of the first's", (t) => {
  const p = archer(t);
  const scales = [];
  const real = core.AccuracyFormulasDpsCalc.withAccuracyScale;
  t.mock.method(core.AccuracyFormulasDpsCalc, "withAccuracyScale", (scale, build) => { scales.push(scale); return real.call(core.AccuracyFormulasDpsCalc, scale, build); });
  const { queued } = shoot(t, p, giant(), 0.1);
  assert.equal(queued.length, 1);
  assert.deepEqual(scales, [2 / 3]);
});

test("a roll of 11% or more fires no second shot", (t) => {
  const p = archer(t);
  const { queued } = shoot(t, p, giant(), 0.11);
  assert.equal(queued.length, 0);
  assert.equal(bolts(p), 100);
});

test("no hopper, a special attack, or no spare bolt: no second shot", (t) => {
  assert.equal(shoot(t, archer(t, { hopper: false }), giant(), 0.1).queued.length, 0);
  const lastBolt = archer(t, { bolts: 1 });
  assert.equal(shoot(t, lastBolt, giant(), 0.1).queued.length, 0);
  assert.equal(bolts(lastBolt), 1);
  const special = archer(t);
  special.setSpecialActivated(true);
  assert.equal(shoot(t, special, giant(), 0.1).queued.length, 0);
});

test("a second shot never fires another", (t) => {
  const p = archer(t);
  const { queued } = shoot(t, p, giant(), 0.01);
  assert.equal(queued.length, 1);
  assert.equal(bolts(p), 99);
});

test("the second shot's bolt effect chance is a third, and nothing after the first shot's effect", (t) => {
  const p = archer(t, { boltId: I.RUBY_BOLTS_E_ });
  const npc = giant();
  const { first, queued } = shoot(t, p, npc, 0.1);
  const [second] = queued;
  const ask = (hit) => {
    const request = { player: p, target: npc, hit, itemId: I.RUBY_BOLTS_E_, chance: 0.06 };
    PM.emitCustomEvent("combat:bolt-proc-chance", request);
    return request.chance;
  };
  assert.equal(ask(first), 0.06, "the first shot keeps its chance");
  assert.ok(Math.abs(ask(second) - 0.02) < 1e-12, `second ${ask(second)}`);
  PM.emitCustomEvent("combat:bolt-effect-procced", { player: p, target: npc, hit: first, effect: "blood-forfeit" });
  assert.equal(ask(second), 0);
});

test("an enchanted bolt effect on the first shot is reported, and the second shot's then can't go off", (t) => {
  const p = archer(t, { boltId: I.DIAMOND_BOLTS_E_ });
  const npc = giant();
  // Diamond bolts (e) proc at 10% against NPCs (11% with the Kandarin hard diary): 0.01 procs the first
  // shot, and the second shot's chance is then 0.
  const graphics = [];
  const perform = npc.performGraphic.bind(npc);
  npc.performGraphic = (graphic) => { graphics.push(graphic.getId?.() ?? graphic.id); return perform(graphic); };
  const { first, queued } = shoot(t, p, npc, 0.01);
  assert.equal(queued.length, 1);
  assert.ok(Hopper._test.procced.has(first), "the first shot's bolt went off");
  // Diamond bolts (e)' graphic is 758 (data/enchanted-bolts.json): once, for the first shot only.
  assert.equal(graphics.filter((id) => id === 758).length, 1, `graphics ${graphics}`);
  assert.ok(!Hopper._test.procced.has(queued[0]), "the second shot's bolt did not");
});

test("bolts in Dizana's quiver count, and arrows in the ammo slot don't", (t) => {
  const quivered = archer(t, { bolts: 0 });
  quivered.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(I.BLESSED_DIZANAS_QUIVER));
  quivered.setAttribute("dizanas-quiver", { id: I.RUNITE_BOLTS, amount: 100 });
  quivered.getCombat().setAmmunition(core.Ammunition.getFor(quivered));
  assert.equal(shoot(t, quivered, giant(), 0.1).queued.length, 1, "the quiver's bolts fire the second shot");

  const arrows = archer(t, { boltId: I.RUNE_ARROW, bolts: 50 });
  arrows.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(I.BLESSED_DIZANAS_QUIVER));
  arrows.setAttribute("dizanas-quiver", { id: I.RUNITE_BOLTS, amount: 1 });
  arrows.getCombat().setAmmunition(core.Ammunition.getFor(arrows));
  assert.equal(shoot(t, arrows, giant(), 0.1).queued.length, 0, "one bolt in the quiver is only the first shot's");
});

test("the second shot only deals what the first leaves of the target's hitpoints", (t) => {
  const p = archer(t);
  const npc = giant();
  npc.setHitpoints(3);
  const { first, queued } = shoot(t, p, npc, 0.1);
  assert.equal(queued.length, 1);
  assert.ok(first.getTotalDamage() + queued[0].getTotalDamage() <= 3,
    `first ${first.getTotalDamage()} + second ${queued[0].getTotalDamage()}`);
});

test("the second shot's bolt drops where ranged:ammo-drop-location says", (t) => {
  const p = archer(t);
  const npc = giant();
  const floor = new core.Location(3201, 3200, 0);
  const drops = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, payload) => {
    if (name === "ranged:ammo-drop-location" && payload.attacker === p) payload.location = floor;
    return emit(name, payload);
  });
  t.mock.method(core.CombatFactory, "decrementAmmo", (player, pos) => drops.push(pos));
  const { queued } = shoot(t, p, npc, 0.1);
  assert.equal(queued.length, 1);
  assert.equal(drops.length, 1);
  assert.ok(drops[0].getX() === 3201 && drops[0].getY() === 3200, `dropped at ${drops[0]}`);
});

test("poisoned bolts fire the second shot too (they resolve to their base ammunition)", (t) => {
  for (const boltId of [I.RUNITE_BOLTS_P_, I.RUNITE_BOLTS_P_PLUS_, I.RUNITE_BOLTS_P_PLUS_PLUS_]) {
    const p = archer(t, { boltId });
    assert.equal(shoot(t, p, giant(), 0.1).queued.length, 1, `bolt ${boltId}`);
    assert.equal(bolts(p), 99);
  }
});
