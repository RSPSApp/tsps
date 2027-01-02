// Run after `yarn build`: node --test tests/cox-immune-phases.test.cjs
// A real solo raid and a real player: what is rolled at a boss of the Chambers that can't be hurt is a 0 that pays no
// damage XP and no points, and what was rolled before still lands in full and pays (rsprox 234/00820, 234/03285,
// 239/930011 and 239/930012: Vasa Nistirio at a crystal, the vanguards' shells and the Great Olm's left claw).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { realAttack, rewrittenAttacks } = require("./real-attack-harness.cjs");

const COMBAT_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "HITPOINTS"];
let core;
let Raid;
let Parties;
let Shared;

before(async () => {
  await h.setup([[1234, 3566]]);
  core = h.core;
  Raid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  Parties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  Shared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
});
after(() => h.teardown());

/** A raider in a started Challenge Mode raid, whose layout has every room. */
function startRaid(t) {
  const { player } = h.actor(t, { at: [1234, 3566, 0], done: [] });
  for (const name of COMBAT_SKILLS) player.getSkillManager().setMaxLevels(core.Skill[name], 90, false).setCurrentLevel(core.Skill[name], 90, false);
  const party = new Parties.Party(player, { key: player.getUsername() });
  party.challenge = true;
  const raid = new Raid.Raid(party);
  party.raid = raid;
  raid.build();
  raid.players.add(player);
  player.setAttribute(Raid.ATTR_RAID, raid);
  raid.map.enter(player);
  raid.start();
  t.after(() => raid.destroy());
  return { player, raid, room: (key) => raid.rooms.find((each) => each.key === key) };
}

function beside(player, npc) {
  const at = npc.getLocation();
  player.moveTo(new core.Location(at.getX() - 1, at.getY(), at.getZ()));
  player.needsPlacement = false;
  npc.setNeedsPlacement(false);
}

const experience = (player) => COMBAT_SKILLS.reduce((sum, name) => sum + player.getSkillManager().getExperience(core.Skill[name]), 0);

/** Lands everything on its way to the NPC. */
function land(npc) {
  for (let i = 0; i < 4; i++) {
    core.World.processCycle++;
    npc.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
}

/** Swings for `damage`; what was rolled, the XP it paid and the raid's points for it. */
function swing({ player, raid }, npc, style, damage = 10) {
  const before = experience(player);
  const points = raid.pointsOf(player);
  const hit = new core.PendingHit(player, npc, Shared.styleMethod(style), { damage, delay: 0, rollAccuracy: false });
  core.CombatFactory.addPendingHit(hit);
  return { rolled: hit.getTotalDamage(), xp: experience(player) - before, points: raid.pointsOf(player) - points };
}

/** A swing that does nothing: a 0, no XP, no points, no hitpoints lost. */
function nothing(f, npc, style, what) {
  const hitpoints = npc.getHitpoints();
  assert.deepEqual(swing(f, npc, style), { rolled: 0, xp: 0, points: 0 }, `${what}: ${style}`);
  land(npc);
  assert.equal(npc.getHitpoints(), hitpoints, `${what}: ${style}, no hitpoints lost`);
}

/** A swing that hurts and pays. */
function hurts(f, npc, style, what) {
  const hitpoints = npc.getHitpoints();
  const { rolled, xp } = swing(f, npc, style);
  assert.ok(rolled > 0 && xp > 0, `${what}: ${style} pays`);
  land(npc);
  assert.equal(npc.getHitpoints(), hitpoints - rolled, `${what}: ${style} lands in full`);
}

/** A hit rolled now lands in full after `change`. */
function countsThrough(f, npc, style, change, what) {
  const hitpoints = npc.getHitpoints();
  const { rolled } = swing(f, npc, style);
  assert.ok(rolled > 0);
  change();
  land(npc);
  assert.equal(npc.getHitpoints(), hitpoints - rolled, what);
}

/** Status damage, which no attack rolls: a burn is Ranged (Wiki), the Lithic sceptre's second hit magic. A 0, no points. */
function statusNothing(f, npc, what, styles = ["ranged", "magic"]) {
  const hitpoints = npc.getHitpoints();
  for (const style of styles) {
    const points = f.raid.pointsOf(f.player);
    const hit = new core.PendingHit(f.player, npc, Shared.styleMethod(style), { damage: 15, delay: 0, statusDamage: true, handleAfterHitEffects: false });
    core.CombatFactory.addPendingHit(hit);
    assert.equal(hit.getTotalDamage(), 0, `${what}: a status hit (${style})`);
    assert.equal(f.raid.pointsOf(f.player), points, `${what}: no points for it`);
    land(npc);
  }
  assert.equal(npc.getHitpoints(), hitpoints, `${what}: status hits, no hitpoints lost`);
}

/** The hitpoints a real five-stack burn takes in two pulses. */
function burned(t, f, npc) {
  let task;
  const submit = t.mock.method(core.TaskManager, "submit", (each) => { each.setRunning(true); task = each; });
  for (let i = 0; i < 5; i++) h.PM.emitCustomEvent("combat:burn", { target: npc, attacker: f.player });
  submit.mock.restore();
  assert.ok(task, "burning");
  const hitpoints = npc.getHitpoints();
  for (let i = 0; i < 2; i++) { task.execute(); land(npc); }
  h.PM.emitCustomEvent("combat:clear-burn", { target: npc });
  return hitpoints - npc.getHitpoints();
}

/** A ghostly, the three skeletal (Ranged) and a zombified thrall. */
const THRALLS = [10880, 10881, 10882, 10883, 10886];

/** Whether that thrall's attack on the NPC does damage. */
function thralled(f, npc, id) {
  const event = { player: f.player, thrall: { getId: () => id }, target: npc, cancelled: false };
  h.PM.emitCustomEvent("magic:thrall-attack", event);
  return !event.cancelled;
}

/** The NPC's own hit of 20 on a raider with Vengeance and a ring of recoil: what the rebounds took off it. */
function rebounded(f, npc) {
  const { player } = f;
  const { Item, ItemIdentifiers, Equipment, CombatFactory, World } = core;
  player.setHitpoints(90);
  player.setHasVengeance(true);
  player.setAttribute(CombatFactory.RECOIL_DAMAGE_ATTRIBUTE, 0);
  player.getEquipment().setItem(Equipment.RING_SLOT, new Item(ItemIdentifiers.RING_OF_RECOIL));
  const before = npc.getHitpoints();
  const hit = new core.PendingHit(npc, player, Shared.styleMethod("melee"), { damage: 20, delay: 0, rollAccuracy: false });
  CombatFactory.addPendingHit(hit);
  for (let i = 0; i < 2; i++) {
    World.processCycle++;
    player.getCombat().getHitQueue().process(World.getProcessCycle());
  }
  assert.equal(player.getHitpoints(), 70, "the hit itself");
  land(npc);
  assert.equal(player.hasVengeanceReturn(), false, "Vengeance is spent either way");
  assert.equal(player.getAttribute(CombatFactory.RECOIL_DAMAGE_ATTRIBUTE), 3, "and so are the ring's charges");
  return before - npc.getHitpoints();
}
/** 15 from Vengeance and 3 from the ring. */
const REBOUND = 18;

const direct = (player, npc, damage) => npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED).setSource(player)]);

test("a vanguard in its shell can't be attacked, and what was on its way still lands", (t) => {
  const f = startRaid(t);
  const room = f.room("VANGUARD");
  const [vanguard] = room.vanguards;
  beside(f.player, vanguard);
  const method = Shared.styleMethod("melee");
  const permitted = () => core.CombatFactory.canAttackPermission(f.player, vanguard, true, method) === core.CanAttackResponse.CAN_ATTACK;
  for (const npc of room.vanguards) npc.__coxForm = 7527;
  room.standUp();
  assert.equal(permitted(), true, "out of its shell");
  hurts(f, vanguard, "melee", "out of its shell");
  countsThrough(f, vanguard, "ranged", () => room.shuffle(), "in its shell");
  assert.equal(permitted(), false, "in its shell");
  nothing(f, vanguard, "melee", "in its shell");
  statusNothing(f, vanguard, "in its shell");
  room.standUp();
  assert.equal(permitted(), true, "out again");
  hurts(f, vanguard, "melee", "out again");
});

test("a landed Vespula takes nothing from ranged or magic, and melee hurts her", (t) => {
  const f = startRaid(t);
  const room = f.room("VESPULA");
  room.enter(f.player);
  const { vespula } = room;
  beside(f.player, vespula);
  hurts(f, vespula, "ranged", "flying");
  countsThrough(f, vespula, "magic", () => room.land(), "landed under it");
  nothing(f, vespula, "ranged", "landed");
  nothing(f, vespula, "magic", "landed");
  statusNothing(f, vespula, "landed");
  assert.equal(burned(t, f, vespula), 0, "a burn, landed");
  hurts(f, vespula, "melee", "landed");
  vespula.setNpcTransformationId(7530);
  hurts(f, vespula, "ranged", "flying again");
  assert.equal(burned(t, f, vespula), 10, "a burn, flying");
});

test("Vasa Nistirio takes nothing at a crystal, rebounds included, and nothing while he prepares his spell", (t) => {
  const f = startRaid(t);
  const room = f.room("VASA_NISTIRIO");
  const { vasa } = room;
  vasa.setNpcTransformationId(7566);
  beside(f.player, vasa);
  room.lightCrystal(0);
  room.current = 0;
  const crystal = room.crystals[0];
  crystal.setNeedsPlacement(false);
  const reach = () => {
    vasa.moveTo(room.standAt(0));
    vasa.setNeedsPlacement(false);
    room.state = "walking";
    room.arrived = false;
    room.walking(); // there: he siphons from the tick after
    room.walking();
  };
  room.state = "returning";
  hurts(f, vasa, "ranged", "in his combat form");
  nothing(f, crystal, "melee", "a crystal he isn't at");
  statusNothing(f, crystal, "a crystal he isn't at");
  assert.equal(THRALLS.some((id) => thralled(f, crystal, id)), false, "no thrall hurts a crystal he isn't at");
  countsThrough(f, vasa, "ranged", reach, "loosed as he reached the crystal");
  assert.equal(room.state, "siphoning");
  nothing(f, vasa, "ranged", "at a crystal");
  const hitpoints = vasa.getHitpoints();
  direct(f.player, vasa, 20);
  land(vasa);
  assert.equal(vasa.getHitpoints(), hitpoints, "direct damage at a crystal");
  nothing(f, crystal, "ranged", "the crystal he is at");
  statusNothing(f, crystal, "the crystal he is at", ["ranged"]);
  assert.deepEqual(THRALLS.map((id) => thralled(f, crystal, id)), [true, false, false, false, true], "only ranged thralls do nothing to it");
  hurts(f, crystal, "melee", "the crystal he is at");
  room.goHome();
  vasa.setNpcTransformationId(7566);
  direct(f.player, vasa, 20);
  land(vasa);
  assert.equal(vasa.getHitpoints(), hitpoints - 20, "direct damage in his combat form");
  room.state = "special";
  nothing(f, vasa, "melee", "preparing his spell");
  statusNothing(f, vasa, "preparing his spell");
  room.state = "aiming";
  hurts(f, vasa, "melee", "after it");
});

/** The Olm risen with both claws, on the given claw phase. */
function olm(t, last = false) {
  const f = startRaid(t);
  const room = f.raid.olmRoom;
  if (last) room.phase = room.totalPhases;
  room.rise();
  const { leftClaw: left, rightClaw: right } = room;
  left.setHitpoints(left.getMaxHitpoints());
  beside(f.player, left);
  return { f, room, left, right };
}

test("the Olm's left claw takes nothing while clenched; the hit under way as it clenched counts", (t) => {
  const { f, room, left } = olm(t);
  hurts(f, left, "melee", "open");
  const big = Math.ceil(left.getMaxHitpoints() / 20);
  countsThrough(f, left, "melee", () => room.checkClench(left, big), "landing on the clenched claw");
  assert.equal(left.__coxClenched, true);
  nothing(f, left, "melee", "clenched");
  const hitpoints = left.getHitpoints();
  direct(f.player, left, 20);
  land(left);
  assert.equal(left.getHitpoints(), hitpoints, "direct damage on the clenched claw");
  while (left.__coxClenched) room.tickClaws();
  hurts(f, left, "melee", "open again");
});

test("under the infinity sign a hit heals the left claw and pays nothing", (t) => {
  const { f, room, left } = olm(t, true);
  left.setHitpoints(left.getMaxHitpoints() - 100);
  const hitpoints = left.getHitpoints();
  room.protectLeftClaw();
  assert.deepEqual(swing(f, left, "melee", 10), { rolled: 0, xp: 0, points: 0 });
  land(left);
  assert.equal(left.getHitpoints(), hitpoints + 10);
  assert.equal(burned(t, f, left), -10, "a burn heals it too");
  while (left.__coxClenched) room.tickClaws();
  hurts(f, left, "melee", "after it");
});

test("a claw that has fallen in the last phase takes nothing", (t) => {
  const { f, room, right } = olm(t, true);
  hurts(f, right, "melee", "standing");
  room.fallClaw(right);
  nothing(f, right, "melee", "fallen");
  statusNothing(f, right, "fallen");
});

test("the large Muttadile takes nothing in the water, and can be fought as it comes out", (t) => {
  const f = startRaid(t);
  const { large } = f.room("MUTTADILES");
  beside(f.player, large);
  nothing(f, large, "ranged", "in the water");
  statusNothing(f, large, "in the water");
  large.setNpcTransformationId(7563);
  hurts(f, large, "ranged", "out of it");
});

test("Tekton takes nothing from ranged, nor from anything at his anvil", (t) => {
  const f = startRaid(t);
  const { tekton } = f.room("TEKTON");
  tekton.setNpcTransformationId(7542);
  beside(f.player, tekton);
  nothing(f, tekton, "ranged", "fighting");
  assert.equal(burned(t, f, tekton), 0, "a burn is Ranged damage (Wiki)");
  countsThrough(f, tekton, "melee", () => tekton.setNpcTransformationId(7545), "landing at the anvil");
  nothing(f, tekton, "melee", "at the anvil");
  statusNothing(f, tekton, "at the anvil");
  tekton.setNpcTransformationId(7543);
  hurts(f, tekton, "melee", "back from it");
});

test("a Guardian takes nothing without a pickaxe", (t) => {
  const f = startRaid(t);
  const [guardian] = f.room("GUARDIANS").guardians;
  beside(f.player, guardian);
  nothing(f, guardian, "melee", "bare hands");
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.RUNE_PICKAXE));
  const hitpoints = guardian.getHitpoints();
  const { rolled, xp } = swing(f, guardian, "melee", 30);
  assert.ok(rolled > 0 && xp > 0, "a pickaxe pays");
  land(guardian);
  assert.ok(guardian.getHitpoints() < hitpoints, "a pickaxe hurts it");
  statusNothing(f, guardian, "a burn from a pickaxe's owner");
  assert.equal(THRALLS.some((id) => thralled(f, guardian, id)), false, "no thrall hurts it");
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  // Wiki, Blood Barrage: a target immune to its damage still gives the full heal.
  f.player.setHitpoints(50);
  const blood = new core.PendingHit(f.player, guardian, Shared.styleMethod("magic"), { damage: 20, delay: 0, rollAccuracy: false });
  assert.equal(blood.getTotalDamage(), 0);
  core.CombatSpells.BLOOD_BARRAGE.getSpell().onHitCalc(blood);
  assert.equal(f.player.getHitpoints(), 55, "a quarter of the 20 rolled");
});

test("a spell or a missile does nothing to a Guardian while a pickaxe is worn, and its own swing does", (t) => {
  const f = startRaid(t);
  const [guardian] = f.room("GUARDIANS").guardians;
  beside(f.player, guardian);
  const weapon = core.ItemIdentifiers.DRAGON_PICKAXE;
  const cast = realAttack(t, core, f.player, guardian, { weapon, spell: core.CombatSpells.FIRE_SURGE.getSpell() });
  assert.deepEqual({ final: cast.final, xp: cast.xp, lost: cast.lost }, { final: [0], xp: 0, lost: 0 }, "Fire Surge");
  for (const style of ["ranged", "magic"]) nothing(f, guardian, style, "in the air as the pickaxe is worn");
  const swung = realAttack(t, core, f.player, guardian, { weapon, roll: 0.9 });
  assert.ok(swung.lost > 0 && swung.xp > 0, "the pickaxe's own attack");
});

test("weapons that write their damage after the roll do nothing to the submerged Muttadile or a crab", (t) => {
  const f = startRaid(t);
  const { large } = f.room("MUTTADILES");
  const [crab] = f.room("CRAB_PUZZLE").crabs;
  const hurt = [];
  for (const [what, attack] of Object.entries(rewrittenAttacks(core))) {
    for (const npc of [large, crab]) {
      beside(f.player, npc);
      npc.setNpcTransformationId(-1);
      const points = f.raid.pointsOf(f.player);
      const { rolled, xp, lost } = realAttack(t, core, f.player, npc, attack);
      if (rolled.some(Boolean) || xp || lost || f.raid.pointsOf(f.player) !== points) hurt.push(`${what}: ${npc === crab ? "crab" : "Muttadile"}`);
    }
    beside(f.player, large);
    large.setNpcTransformationId(7563);
    const { rolled, xp, lost } = realAttack(t, core, f.player, large, attack);
    assert.ok(rolled.every((damage) => damage > 0) && xp > 0 && lost > 0, `${what} hurts it out of the water`);
  }
  assert.deepEqual(hurt, []);
});

test("bounces from one Guardian to the other do nothing to either", (t) => {
  const f = startRaid(t);
  const { guardians } = f.room("GUARDIANS");
  f.player.getLocalNpcs().push(...guardians);
  beside(f.player, guardians[0]);
  const at = guardians[0].getLocation();
  guardians[1].moveTo(new core.Location(at.getX(), at.getY() - 2, at.getZ())); // Within the bow's bounce.
  guardians[1].setNeedsPlacement(false);
  const attacks = rewrittenAttacks(core);
  for (const what of ["rune thrownaxe special", "venator bow"]) {
    const before = guardians.map((guardian) => guardian.getHitpoints());
    const { rolled, xp } = realAttack(t, core, f.player, guardians[0], attacks[what]);
    assert.ok(rolled.length > 1, `${what} bounces`);
    assert.deepEqual({ rolled: rolled.filter(Boolean), xp }, { rolled: [], xp: 0 }, what);
    land(guardians[1]);
    assert.deepEqual(guardians.map((guardian) => guardian.getHitpoints()), before, what);
  }
});

test("the dragon warhammer's special lowers a Guardian's Defence with a 0", (t) => {
  const f = startRaid(t);
  const [guardian] = f.room("GUARDIANS").guardians;
  beside(f.player, guardian);
  const defence = guardian.getDefenceLevel();
  const smash = { weapon: core.ItemIdentifiers.DRAGON_WARHAMMER, special: true };
  assert.equal(realAttack(t, core, f.player, guardian, smash).lost, 0);
  assert.equal(guardian.getDefenceLevel(), defence - Math.floor(defence * 0.3));
  const { large } = f.room("MUTTADILES");
  beside(f.player, large);
  const kept = large.getDefenceLevel();
  realAttack(t, core, f.player, large, smash);
  assert.equal(large.getDefenceLevel(), kept, "only a Guardian's");
});

test("Toxic Siphon heals from its roll and starts no venom on a 0", (t) => {
  const f = startRaid(t);
  const { large } = f.room("MUTTADILES");
  beside(f.player, large);
  const siphon = { weapon: core.ItemIdentifiers.TOXIC_BLOWPIPE, special: true };
  f.player.setHitpoints(50);
  assert.equal(realAttack(t, core, f.player, large, siphon).lost, 0);
  assert.equal(large.isPoisoned(), false);
  assert.ok(f.player.getHitpoints() > 50);
  large.setNpcTransformationId(7563);
  assert.ok(realAttack(t, core, f.player, large, siphon).lost > 0);
  assert.equal(large.isPoisoned(), true, "out of the water");
});

test("a crystal takes nothing once Vasa has left it, until it is gone", (t) => {
  const f = startRaid(t);
  const room = f.room("VASA_NISTIRIO");
  room.vasa.setNpcTransformationId(7567);
  room.lightCrystal(0);
  const crystal = room.crystals[0];
  Object.assign(room, { current: 0, state: "siphoning", siphonTicks: 0, siphoned: 0, timer: 1, pulse: 1 });
  beside(f.player, crystal);
  hurts(f, crystal, "melee", "while he is at it");
  room.siphon();
  assert.equal(crystal.isRegistered(), true);
  nothing(f, crystal, "melee", "his time at it is up");
  assert.equal(THRALLS.some((id) => thralled(f, crystal, id)), false);
});

test("rebounds and thralls do nothing to a vanguard in its shell and hurt it out of it", (t) => {
  const f = startRaid(t);
  const room = f.room("VANGUARD");
  const [vanguard] = room.vanguards;
  beside(f.player, vanguard);
  for (const npc of room.vanguards) npc.__coxForm = 7527;
  room.standUp();
  assert.equal(rebounded(f, vanguard), REBOUND);
  assert.equal(THRALLS.every((id) => thralled(f, vanguard, id)), true);
  room.shuffle();
  assert.equal(rebounded(f, vanguard), 0);
  assert.equal(THRALLS.some((id) => thralled(f, vanguard, id)), false);
});

test("rebounds and thralls do nothing to the large Muttadile in the water and hurt it out of it", (t) => {
  const f = startRaid(t);
  const { large } = f.room("MUTTADILES");
  beside(f.player, large);
  assert.equal(rebounded(f, large), 0);
  assert.equal(THRALLS.some((id) => thralled(f, large, id)), false);
  large.setNpcTransformationId(7563);
  assert.equal(rebounded(f, large), REBOUND);
  assert.equal(THRALLS.every((id) => thralled(f, large, id)), true);
});

test("rebounds and thralls do nothing to Tekton at his anvil; fighting, only the ranged thralls don't hurt him", (t) => {
  const f = startRaid(t);
  const { tekton } = f.room("TEKTON");
  tekton.setNpcTransformationId(7542);
  beside(f.player, tekton);
  assert.equal(rebounded(f, tekton), REBOUND);
  assert.deepEqual(THRALLS.map((id) => thralled(f, tekton, id)), [true, false, false, false, true]);
  tekton.setNpcTransformationId(7545);
  assert.equal(rebounded(f, tekton), 0);
  assert.equal(THRALLS.some((id) => thralled(f, tekton, id)), false);
});

test("a rebound does nothing to a Guardian, whatever is worn", (t) => {
  const f = startRaid(t);
  const [guardian] = f.room("GUARDIANS").guardians;
  beside(f.player, guardian);
  assert.equal(rebounded(f, guardian), 0, "bare hands");
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.DRAGON_PICKAXE));
  assert.equal(rebounded(f, guardian), 0, "a pickaxe");
});

test("Vasa Nistirio takes rebounds while he casts, but not at a crystal; no thrall hurts him as he casts", (t) => {
  const f = startRaid(t);
  const room = f.room("VASA_NISTIRIO");
  const { vasa } = room;
  vasa.setNpcTransformationId(7566);
  beside(f.player, vasa);
  room.state = "special";
  assert.equal(rebounded(f, vasa), REBOUND, "his spell's blast (236/911325 t8576-8577)");
  assert.equal(THRALLS.some((id) => thralled(f, vasa, id)), false);
  room.state = "aiming";
  assert.equal(THRALLS.every((id) => thralled(f, vasa, id)), true);
  vasa.setTakesNoDamage(true);
  assert.equal(rebounded(f, vasa), 0, "at a crystal");
});

test("a landed Vespula takes nothing from ranged and magic thralls", (t) => {
  const f = startRaid(t);
  const room = f.room("VESPULA");
  room.enter(f.player);
  assert.equal(THRALLS.every((id) => thralled(f, room.vespula, id)), true, "flying");
  room.land();
  assert.deepEqual(THRALLS.map((id) => thralled(f, room.vespula, id)), [false, false, false, false, true], "landed");
});

test("rebounds do nothing to the Olm's head until the final stand, though attacks hurt it", (t) => {
  const { f, room, left } = olm(t, true);
  const { head } = room;
  head.setHitpoints(head.getMaxHitpoints());
  beside(f.player, head);
  assert.equal(rebounded(f, head), 0, "with a claw left");
  const request = { npc: head, takesNothing: false };
  h.PM.emitCustomEvent("combat:takes-nothing", request);
  assert.equal(request.takesNothing, true, "nor does Thorns pay for it");
  assert.equal(THRALLS.every((id) => thralled(f, head, id)), true);
  hurts(f, head, "ranged", "with a claw left");
  room.protectLeftClaw();
  assert.equal(THRALLS.some((id) => thralled(f, left, id)), false, "the protected claw");
  room.leftClaw = null;
  room.rightClaw = null;
  assert.equal(rebounded(f, head), REBOUND, "the final stand");
});

test("a landed vespine soldier and a lux grub never restore drained stats, a flying soldier does", (t) => {
  const f = startRaid(t);
  const room = f.room("VESPULA");
  room.enter(f.player);
  const defence = core.Skill.DEFENCE;

  const grub = room.grubs[1];
  const grubBase = grub.getMaxLevel(defence);
  assert.ok(grubBase > 0, "the grub has a Defence level to drain");
  grub.setCurrentLevels(defence, grubBase - 1);
  core.World.processCycle += 500;
  assert.equal(grub.getCurrentLevel(defence), grubBase - 1, "a grub's stats never come back (Wiki: Lux grub, 1 per 10,000 ticks)");

  room.sting(room.grubs[0]);
  room.grubs[0].setHitpoints(1);
  // Alone, a stung grub loses 1 every 5 ticks.
  for (let i = 0; i < 20 && !room.grubs[0].__coxSoldier; i++) {
    room.raid.ticks++;
    room.tickGrubs();
  }
  const soldier = room.grubs[0].__coxSoldier;
  assert.ok(soldier?.isRegistered(), "the burst grub hatched a soldier");
  const base = soldier.getMaxLevel(defence);
  soldier.setCurrentLevels(defence, base - 10);
  core.World.processCycle += 16;
  assert.equal(soldier.getCurrentLevel(defence), base - 9, "flying, a soldier restores 1 per 16 ticks");

  soldier.setCurrentLevels(defence, base - 10);
  room.modifyHit(soldier, {
    getTotalDamage: () => soldier.getMaxHitpoints(),
    getAttacker: () => null,
    getCombatType: () => core.CombatType.MELEE,
    getHits: () => [],
  });
  assert.equal(soldier.getNpcTransformationId(), 7539, "the soldier lands");
  soldier.setCurrentLevels(defence, soldier.getMaxLevel(defence) - 10);
  const landedBase = soldier.getMaxLevel(defence);
  core.World.processCycle += 500;
  assert.equal(soldier.getCurrentLevel(defence), landedBase - 10, "walking, a soldier's stats never come back (Wiki: Vespine soldier, 1 per 10,000 ticks)");
});
