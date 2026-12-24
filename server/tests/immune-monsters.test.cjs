// Run after `yarn build`: node --test tests/immune-monsters.test.cjs
// Real players, NPCs and hits, every plugin loaded: what is rolled at a monster that can't be hurt (onNpcImmune) is a 0
// that pays no damage XP, and what was rolled before still lands in full (rsprox 235/03340 the Doom's shield, 227/00100
// Vorkath, 228/02202 and 228/02217 the Grotesque Guardians, 234/03284 Nex; the Wiki for the Slug Prince, the Elid
// golems and Zalcano). The Chambers of Xeric are in cox-immune-phases.test.cjs.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { realAttack, rewrittenAttacks } = require("./real-attack-harness.cjs");

const COMBAT_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "HITPOINTS"];
let core;

before(async () => {
  await h.setup([[3200, 3200]]);
  core = h.core;
});
after(() => h.teardown());

function fighter(t) {
  const { player } = h.actor(t, { at: [3205, 3205, 0], done: [] });
  for (const name of COMBAT_SKILLS) player.getSkillManager().setMaxLevels(core.Skill[name], 90, false).setCurrentLevel(core.Skill[name], 90, false);
  player.messages = [];
  t.mock.method(player, "sendMessage", (text) => { player.messages.push(text); });
  return player;
}

function monster(t, id, hitpoints = 500) {
  const npc = core.NPC.create(id, new core.Location(3206, 3205, 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  npc.setMaxHitpoints?.(hitpoints);
  npc.setHitpoints(hitpoints);
  t.after(() => { npc.getCombat().getHitQueue().clear(); npc.setRegistered(false); core.TaskManager.cancelTasks(npc); });
  return npc;
}

const method = (style) => new (class extends core.CombatMethod { type() { return core.CombatType[style]; } })();
const experience = (player) => COMBAT_SKILLS.reduce((sum, name) => sum + player.getSkillManager().getExperience(core.Skill[name]), 0);

function land(npc) {
  for (let i = 0; i < 4; i++) {
    core.World.processCycle++;
    npc.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
}

function swing(player, npc, style, by = method(style), damage = 10) {
  const xp = experience(player);
  const hit = new core.PendingHit(player, npc, by, { damage, delay: 0, rollAccuracy: false });
  core.CombatFactory.addPendingHit(hit);
  return { rolled: hit.getTotalDamage(), xp: experience(player) - xp };
}

function nothing(player, npc, style, by) {
  const hitpoints = npc.getHitpoints();
  assert.deepEqual(swing(player, npc, style, by), { rolled: 0, xp: 0 }, `${style} is a 0 that pays nothing`);
  land(npc);
  assert.equal(npc.getHitpoints(), hitpoints, `${style} takes no hitpoints`);
}

function hurts(player, npc, style, by) {
  const hitpoints = npc.getHitpoints();
  const { rolled, xp } = swing(player, npc, style, by);
  assert.ok(rolled > 0 && xp > 0, `${style} pays`);
  land(npc);
  assert.equal(npc.getHitpoints(), hitpoints - rolled, `${style} lands in full`);
}

/** A burn or another status hit: a 0, and no message for it. */
function statusNothing(player, npc, style = "RANGED") {
  const hitpoints = npc.getHitpoints();
  player.messages.length = 0;
  const hit = new core.PendingHit(player, npc, method(style), { damage: 5, delay: 0, statusDamage: true, handleAfterHitEffects: false });
  core.CombatFactory.addPendingHit(hit);
  assert.equal(hit.getTotalDamage(), 0, "status damage does nothing");
  land(npc);
  assert.equal(npc.getHitpoints(), hitpoints);
  assert.deepEqual(player.messages, []);
}

/** A weapon's own attack, whose damage is written again after the roll: 0s, no XP and no venom. */
function attackDoesNothing(t, player, npc, attack) {
  const { rolled, xp, lost } = realAttack(t, core, player, npc, attack);
  assert.ok(rolled.length > 0);
  assert.deepEqual({ rolled: rolled.filter(Boolean), xp, lost, poisoned: npc.isPoisoned() }, { rolled: [], xp: 0, lost: 0, poisoned: false });
}

const weapon = (name) => rewrittenAttacks(core)[name];
const siphon = () => ({ weapon: core.ItemIdentifiers.TOXIC_BLOWPIPE, special: true });

function thralled(player, npc) {
  const event = { player, thrall: { getId: () => 10880 }, target: npc, cancelled: false };
  h.PM.emitCustomEvent("magic:thrall-attack", event);
  return !event.cancelled;
}

/** Rolled now, landing after `change`. */
function countsThrough(player, npc, style, change) {
  const hitpoints = npc.getHitpoints();
  const { rolled, xp } = swing(player, npc, style);
  assert.ok(rolled === 10 && xp > 0);
  change();
  land(npc);
  assert.equal(npc.getHitpoints(), hitpoints - 10, `${style} already on its way lands in full`);
}

test("Vorkath takes nothing while the spawn is out and says so each time; a shot in flight still lands", (t) => {
  const player = fighter(t);
  const Specials = require("../plugins/bosses/vorkath/Specials.Vorkath");
  const vorkath = monster(t, 8061);
  t.after(() => Specials.endFight(vorkath));
  hurts(player, vorkath, "RANGED");
  countsThrough(player, vorkath, "RANGED", () => Specials.startSpawn(vorkath, player));
  player.messages.length = 0;
  nothing(player, vorkath, "RANGED");
  nothing(player, vorkath, "MELEE");
  const told = "The dragon is currently immune to your attacks.";
  assert.deepEqual(player.messages.filter((text) => text === told), [told, told]);
  statusNothing(player, vorkath);
  Specials.endSpawn(vorkath, Specials.fights.get(vorkath));
  hurts(player, vorkath, "RANGED");
  assert.equal(thralled(player, vorkath), false, "thralls never hurt Vorkath");
});

test("the shielded Doom of Mokhaiotl takes only demonbane; a shot in flight as the shield rises takes its points", (t) => {
  const player = fighter(t);
  const { ShieldPhase } = require("../plugins/bosses/doom/Shield.DoomOfMokhaiotl");
  const boss = monster(t, 14707, 400);
  const run = {
    boss, player, ticks: 0, level: 3, delve: { burrow: false }, updateHud() {}, hudColours() {},
    attacks: { phase: "attacks", endCharge() {}, resume() { this.phase = "attacks"; } }, burrow: {}, acid: { spray() {} },
  };
  run.shield = new ShieldPhase(run);
  boss.__doomRun = run;
  hurts(player, boss, "RANGED");
  run.attacks.phase = "shield";
  hurts(player, boss, "RANGED"); // Drawing back for it, not up yet.
  assert.equal(thralled(player, boss), true);
  swing(player, boss, "RANGED");
  run.shield.start();
  const hitpoints = boss.getHitpoints();
  land(boss);
  assert.equal(run.shield.points, 490, "in flight, it takes the shield's points");
  assert.equal(boss.getHitpoints(), hitpoints);
  nothing(player, boss, "RANGED");
  nothing(player, boss, "MELEE");
  assert.equal(run.shield.points, 490);
  assert.ok(player.messages.at(-1).includes("The demonic shield resists your attack!"));
  statusNothing(player, boss);
  assert.equal(thralled(player, boss), false);
  const { Equipment } = core;
  player.getEquipment().setItem(Equipment.WEAPON_SLOT, new core.Item(29591, 1));
  assert.ok(swing(player, boss, "RANGED").xp > 0, "demonbane pays");
  land(boss);
  assert.equal(run.shield.points, 480);
  run.shield.end();
  player.getEquipment().setItem(Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  hurts(player, boss, "RANGED");
});

test("the Grotesque Guardians: Dusk takes melee alone and nothing behind his wing; Dawn is hit as she flies up", (t) => {
  const player = fighter(t);
  const { Fight } = require("../plugins/bosses/grotesqueguardians/Fight.GrotesqueGuardians");
  const dusk = monster(t, 7851);
  const dawn = monster(t, 7852);
  const fight = new Fight({ players: () => [player], contains: () => true }, dusk, dawn);
  t.after(() => fight.stop());
  nothing(player, dusk, "MELEE");
  nothing(player, dusk, "RANGED");
  assert.equal(player.messages.at(-1), "Dusk is defending himself with his wing! He absorbs the attack.");
  nothing(player, dawn, "MELEE");
  hurts(player, dawn, "RANGED");
  dawn.setHitpoints(225);
  countsThrough(player, dawn, "RANGED", () => { fight.checkPhase(); fight.shelter(); });
  assert.equal(fight.phase, 2);
  nothing(player, dawn, "RANGED");
  hurts(player, dusk, "MELEE");
  nothing(player, dusk, "RANGED");
  assert.equal(player.messages.at(-1), "Dusk's stone armour absorbs all magic and ranged based attacks.");
  statusNothing(player, dusk);
});

test("the Echo Guardians take every style, Dawn only out of plain melee's reach", (t) => {
  const player = fighter(t);
  const Common = require("../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians");
  const { EchoFight } = require("../plugins/bosses/grotesqueguardians/EchoFight.GrotesqueGuardians");
  const dusk = monster(t, Common.echoIds.npcs.dusk);
  const dawn = monster(t, Common.echoIds.npcs.dawn);
  const fight = Object.assign(Object.create(EchoFight.prototype), { dusk, dawn, dnd: null, stopped: false, over: false });
  for (const npc of [dusk, dawn]) Object.assign(npc, { __ggFight: fight, __ggActive: true });
  t.after(() => { for (const npc of [dusk, dawn]) npc.__ggFight = null; });
  hurts(player, dusk, "RANGED");
  hurts(player, dusk, "MELEE");
  hurts(player, dawn, "RANGED");
  nothing(player, dawn, "MELEE");
  dusk.__ggActive = false;
  nothing(player, dusk, "MELEE");
});

test("Nex can't be attacked before her first attack or at a phase's floor, and a hit reaching her there does nothing", (t) => {
  const player = fighter(t);
  const Common = require("../plugins/bosses/nex/Common.Nex");
  const { Fight } = require("../plugins/bosses/nex/Fight.Nex");
  const { canAttackIn } = require("../plugins/bosses/nex/Chamber.Nex");
  const nex = monster(t, 11278, 3400);
  const fight = Object.assign(Object.create(Fight.prototype), {
    boss: nex, stage: "fighting", tick: 10, immuneUntil: 14, siphonUntil: 0, phaseIndex: 0, contribution: new Map(), reavers: [],
    vulnerable: new Set(), mages: new Map(), record: {}, hudShown: new Set(), areaSound() {},
  });
  nex.__nexFight = fight;
  const refused = () => { player.messages.length = 0; return canAttackIn(player, nex) === false && player.messages.join() === "Nex is immune to your attacks!"; };
  assert.equal(refused(), true, "before her first attack");
  nothing(player, nex, "MAGIC");
  fight.tick = 14;
  assert.equal(refused(), false);
  hurts(player, nex, "RANGED");
  nex.setHitpoints(2550);
  assert.equal(refused(), true, "at the smoke phase's floor");
  nothing(player, nex, "MAGIC");
  attackDoesNothing(t, player, nex, weapon("volatile nightmare staff special"));
  attackDoesNothing(t, player, nex, siphon());
  fight.phaseIndex = 1;
  assert.equal(refused(), false, "in the next phase");
  hurts(player, nex, "RANGED");
  assert.equal(Common.data.fight.immune, "Nex is immune to your attacks!");
});

test("a Warden's shield takes only its own style, and nothing once down", (t) => {
  const player = fighter(t);
  const { WardensRoom } = require("../plugins/minigames/toa/Wardens.TombsOfAmascut")._test;
  const { NpcIdentifiers: N } = core;
  const warden = monster(t, N.ELIDINIS_WARDEN_3);
  const room = Object.assign(Object.create(WardensRoom.prototype), {
    moving: warden, down: false, destroyed: false, forms: { magic: N.ELIDINIS_WARDEN_3, ranged: N.ELIDINIS_WARDEN_4 },
  });
  warden.__toaRoom = room;
  hurts(player, warden, "MAGIC");
  nothing(player, warden, "RANGED");
  nothing(player, warden, "MELEE");
  warden.setNpcTransformationId(N.ELIDINIS_WARDEN_4);
  hurts(player, warden, "RANGED");
  nothing(player, warden, "MAGIC");
  room.down = true;
  nothing(player, warden, "RANGED");
  attackDoesNothing(t, player, warden, siphon());
});

test("the Kraken takes nothing from melee, told so each time; magic hurts it", (t) => {
  const player = fighter(t);
  const kraken = monster(t, 494);
  hurts(player, kraken, "MAGIC");
  player.messages.length = 0;
  nothing(player, kraken, "MELEE");
  assert.deepEqual(player.messages, ["You can't attack it properly like that."]);
  attackDoesNothing(t, player, kraken, weapon("scythe of vitur"));
});

test("the Slug Prince takes only melee", (t) => {
  const player = fighter(t);
  const prince = monster(t, 4797);
  nothing(player, prince, "RANGED");
  nothing(player, prince, "MAGIC");
  statusNothing(player, prince);
  attackDoesNothing(t, player, prince, weapon("volatile nightmare staff special"));
  attackDoesNothing(t, player, prince, siphon());
  hurts(player, prince, "MELEE");
});

test("a Spirits of the Elid golem takes only its own melee style", (t) => {
  const player = fighter(t);
  for (const [id, style] of [[4743, 0], [4744, 1], [4742, 2]]) {
    const golem = monster(t, id);
    nothing(player, golem, "RANGED");
    nothing(player, golem, "MAGIC");
    attackDoesNothing(t, player, golem, siphon());
    const fightType = { ...player.getFightType() };
    t.mock.method(player, "getFightType", () => ({ getBonusType: () => (style + 1) % 3, getAttackType: () => fightType.attackType, getStyle: () => core.FightStyle?.ACCURATE }));
    nothing(player, golem, "MELEE");
    assert.match(player.messages.at(-1), /^You can only damage this golem with the (stab|slash|crush) attack style\.$/);
    t.mock.method(player, "getFightType", () => ({ getBonusType: () => style, getAttackType: () => fightType.attackType, getStyle: () => core.FightStyle?.ACCURATE }));
    assert.equal(swing(player, golem, "MELEE").rolled, 10);
    land(golem);
    assert.equal(golem.getHitpoints(), 490);
  }
});

test("Zalcano takes tephra on her armour and mining once down, never an ordinary attack", (t) => {
  const player = fighter(t);
  const zalcano = monster(t, 9049);
  const fight = { npc: zalcano, phase: "up", hp: 1000, land: (_player, total) => total };
  zalcano.__zalFight = fight;
  nothing(player, zalcano, "MELEE");
  nothing(player, zalcano, "RANGED");
  nothing(player, zalcano, "MAGIC");
  statusNothing(player, zalcano);
  attackDoesNothing(t, player, zalcano, siphon());
  fight.phase = "down";
  nothing(player, zalcano, "MELEE");
  assert.equal(swing(player, zalcano, "MELEE", require("../plugins/bosses/zalcano/Tephra.Zalcano").miningMethod()).rolled, 10);
});
