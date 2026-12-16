// Run after `yarn build`: node --test tests/ancient-magicks-status-death.test.cjs
//
// Ancient Magicks, "status and death edge cases".
//
// Blood heal. The Wiki (Blood spells; Blood Barrage) bases the heal on the "damage the spell would have done":
// a target with little health left, or immune to the spell's damage, still heals the caster for the whole
// roll. PendingHit caps a roll to the health its target has left when it is rolled, so the heal reads the
// roll from before that cap (CombatSpell.wouldHaveDealt), once for each target a burst or barrage hits, each
// rounded down. The bloodbark top-up and the blood ancient sceptre's overheal scale the same roll. The damage
// dealt, and the XP paid for it, stay capped.
//
// Death and immunity. An Ancient spell's freeze, poison and Attack drain go on at the cast, on a target alive
// to be attacked, and none outlives it: a player's respawn clears them (Player.resetAttributes) and a monster
// comes back as a new NPC (NPCRespawnTask, NPC.clone). A burst or barrage never reaches a victim with no
// hitpoints left. Smoke spells never poison a target immune to poison (Wiki, Smoke spells: changed 12 September
// 2013), and an antipoison cures their poison. The freeze timer overlay goes back to 0 with the freeze.
// The caster leaving the 10-tile range, or logging out, is in tests/freezes.test.cjs.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { NPCRespawnTask } = require("../dist/game/task/impl/NPCRespawnTask");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { CombatPoisonEffect } = require("../dist/game/task/impl/CombatPoisonEffect");
const { GameConstants } = require("../dist/game/GameConstants");
const { Misc } = require("../dist/util/Misc");

/** Set on a caster whose every roll hits for the spell's max hit. */
const MAX_HIT = "ancient-status-death:max-hit";
let core, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  I = core.ItemIdentifiers;
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  PluginManager.createApi("AncientStatusDeathRolls").onCombatHitRoll((event) => {
    if (event.attacker.getAttribute?.(MAX_HIT)) { event.forceAccurate = true; event.forceMaxHit = true; }
  });
});

const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
let nextIndex = 4700;

/**
 * A registered 99 Magic caster whose rolls all hit for the max, wielding an Ancient staff (no magic damage bonus)
 * unless told otherwise, and wearing the first `bloodbark` pieces of the set.
 */
function caster(t, hitpoints = 40, { weapon = I.ANCIENT_STAFF, bloodbark = 0 } = {}) {
  const p = new Player(new PlayerSession(channel()));
  p.setIndex(nextIndex++); p.setUsername("ancient" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3279, 3156, 0)); p.needsPlacement = false;
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, hitpoints, false);
  p.setSpellbook(core.MagicSpellbook.ANCIENT);
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
  const set = [[core.Equipment.HEAD_SLOT, I.BLOODBARK_HELM], [core.Equipment.BODY_SLOT, I.BLOODBARK_BODY],
    [core.Equipment.LEG_SLOT, I.BLOODBARK_LEGS], [core.Equipment.HANDS_SLOT, I.BLOODBARK_GAUNTLETS], [core.Equipment.FEET_SLOT, I.BLOODBARK_BOOTS]];
  for (const [slot, id] of set.slice(0, bloodbark)) p.getEquipment().setItem(slot, new core.Item(id, 1));
  WeaponInterfaceManager.assign(p);
  p.setAttribute(MAX_HIT, true);
  t.after(() => { TaskManager.cancelTasks(p.getIndex()); p.setRegistered(false); });
  return p;
}

/** A multicombat area where every target may be attacked. */
function multicombat(t) {
  t.mock.method(AreaManager, "inMulti", () => true);
  t.mock.method(CombatFactory, "canAttackByPolicy", () => CanAttackResponse.CAN_ATTACK);
}

/** `count` giant bats on one tile beside the caster, in the caster's local list; the first is the target. */
function bats(t, p, count) {
  const npcs = [];
  for (let i = 0; i < count; i++) {
    const npc = NPC.create(core.NpcIdentifiers.GIANT_BAT, new core.Location(3280, 3156, 0));
    World.getNpcs().add(npc, true);
    t.after(() => { CombatPoisonEffect.suspend(npc); TaskManager.cancelTasks(npc); World.getNpcs().remove(npc); });
    npcs.push(npc);
  }
  const local = new Map(npcs.map((npc, i) => [1 + i, npc]));
  t.mock.method(p, "getLocalNpcs", () => local);
  return npcs;
}

/** A registered player on 99 in every skill, with a fake session and a message log. */
function victim(t, name) {
  const p = new Player(null);
  p.setUsername(name);
  p.setLocation(new core.Location(3280, 3157, 0));
  t.mock.method(p, "getSession", () => ({ sendClientPacket: () => true, write() {} }));
  t.mock.method(p, "isRegistered", () => true);
  p.messages = [];
  t.mock.method(p, "sendMessage", (text) => p.messages.push(text));
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  t.after(() => { CombatPoisonEffect.suspend(p); TaskManager.cancelTasks(p); });
  return p;
}

/** Casts `spell` at `target` through the magic combat method, as an attack does: every effect goes on at the cast. */
function cast(p, spell, target) {
  p.getCombat().setCastSpell(spell);
  return CombatFactory.MAGIC_COMBAT.hits(p, target);
}

const attack = (mob) => mob.isPlayer() ? mob.getSkillManager().getCurrentLevel(core.Skill.ATTACK) : mob.getCurrentLevel(core.Skill.ATTACK);

/** Each Ancient family's barrage effect, as the cast puts it on its target, with the Smoke spell's 1-in-8 poison coming up. */
function ancientEffects(t, cast, target) {
  const random = t.mock.method(Misc, "getRandom", () => 0);
  core.CombatSpells.ICE_BARRAGE.spellEffectOnHitCalc(cast, target, 0, 1);
  core.CombatSpells.SMOKE_BARRAGE.spellEffectOnHitCalc(cast, target, 0, 1);
  core.CombatSpells.SHADOW_BARRAGE.spellEffectOnHitCalc(cast, target, 0, 1);
  random.mock.restore();
}

function quietDeaths(t) {
  t.mock.method(core.Sounds, "sendSound", () => {});
  t.mock.method(PluginManager, "emitShouldDropItemsOnDeath", () => false);
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, "requestSave", () => {});
}

/** The death animation, then the respawn four ticks on (PlayerDeath.ts). */
function dieAndRespawn(p) {
  const task = new PlayerDeathTask(p);
  for (let tick = 0; tick < 5; tick++) task.execute();
}

/** Drinks one dose's effect, as the potion plugin applies it. */
function drink(p, itemId) {
  require("../plugins/items/Potions.plugin")._test.findPotionEntry(itemId).potion.effect(p);
}

test("a Blood spell heals a quarter of its roll, though the target had less health left than it rolled", (t) => {
  multicombat(t);
  const p = caster(t, 40);
  const [target] = bats(t, p, 1);
  const spell = core.CombatSpells.BLOOD_BLITZ;
  const roll = spell.maximumHit();
  target.setHitpoints(5);
  p.getCombat().setCastSpell(spell);
  const hits = CombatFactory.MAGIC_COMBAT.hits(p, target);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].getHits()[0].getUncappedDamage(), roll, "the roll, forced to the spell's max hit");
  assert.equal(hits[0].getTotalDamage(), 5, "the damage dealt (and the XP for it) is capped to the 5 left");
  assert.equal(p.getHitpoints(), 40 + Math.floor(roll / 4), `a quarter of the ${roll} rolled, not of the 5 dealt`);
});

test("a Blood Barrage heals from each victim's own roll, each rounded down", (t) => {
  multicombat(t);
  const p = caster(t, 30);
  const [target, ...bystanders] = bats(t, p, 4);
  const spell = core.CombatSpells.BLOOD_BARRAGE;
  const roll = spell.maximumHit();
  // Four quarters of a roll that 4 doesn't divide fall short of a quarter of the four rolls together.
  assert.notEqual(roll % 4, 0, "a roll whose quarter rounds down");
  target.setHitpoints(3);
  for (const bystander of bystanders) assert.ok(bystander.getHitpoints() >= roll, "a bystander takes the whole roll");
  p.getCombat().setCastSpell(spell);
  const hits = CombatFactory.MAGIC_COMBAT.hits(p, target);
  assert.deepEqual(hits.map((hit) => hit.getTarget()), [target, ...bystanders]);
  assert.deepEqual(hits.map((hit) => hit.getTotalDamage()), [3, roll, roll, roll], "3 dealt to the target, the whole roll to each bystander");
  assert.equal(p.getHitpoints(), 30 + 4 * Math.floor(roll / 4),
    `floor(${roll} / 4) for each of the four victims, the nearly dead one too, not floor(${4 * roll} / 4) for all four`);
});

let immunityHook = false;
test("a target immune to the spell's damage still heals the caster for the roll", (t) => {
  // Wiki (Blood Barrage): a target "immune to damage from the spell ... will still heal for the amount of damage it
  // would have done". Content zeroes such a hit when it lands (onNpcHitModify: the Desert Treasure II totems,
  // Surok's warriors), after the cast has taken the heal from the roll.
  if (!immunityHook) {
    PluginManager.createApi("AncientStatusDeathImmunity").onNpcHitModify(({ npc, hit }) => {
      if (!npc?.__ancientStatusDeathImmune) return;
      for (const damage of hit.getHits()) damage.setDamage(0);
      hit.updateTotalDamage?.();
    });
    immunityHook = true;
  }
  multicombat(t);
  const spell = core.CombatSpells.BLOOD_BLITZ;
  const roll = spell.maximumHit();
  for (const immune of [false, true]) {
    const p = caster(t, 40);
    const [target] = bats(t, p, 1);
    target.__ancientStatusDeathImmune = immune;
    const health = target.getHitpoints();
    const [hit] = cast(p, spell, target);
    assert.equal(p.getHitpoints(), 40 + Math.floor(roll / 4), `healed at the cast, from the ${roll} rolled`);
    CombatFactory.executeHit(hit);
    target.getCombat().getHitQueue().process(1);
    assert.equal(target.getHitpoints(), immune ? health : health - roll, immune ? "the hit lands for 0" : "an ordinary target takes the roll");
    assert.equal(p.getHitpoints(), 40 + Math.floor(roll / 4), "the heal stands");
  }
});

let healPlugins = false;
test("the blood ancient sceptre's overheal and the bloodbark top-up scale the same roll, not the capped damage", (t) => {
  // Both plugins on the real event bus, as EquipmentEffects and the item plugins register them.
  if (!healPlugins) {
    const api = PluginManager.createApi("AncientStatusDeathHeals");
    require("../plugins/combat/effects/BloodbarkArmour.EquipmentEffects")(api);
    require("../plugins/items/AncientSceptre.plugin").register(api);
    healPlugins = true;
  }
  multicombat(t);
  const spell = core.CombatSpells.BLOOD_BARRAGE;
  const overhealCap = Math.floor(99 * 1.1);
  // The quarter with the sceptre's 10% rounds down first; the bloodbark scale (25 + 2 per piece) / 25 follows (Mod Ash).
  const heal = (roll, pieces) => Math.floor(Math.floor(roll * (0.25 * 1.1)) * (25 + 2 * pieces) / 25);
  for (const [pieces, start] of [[0, 99], [5, 95]]) {
    const p = caster(t, start, { weapon: I.BLOOD_ANCIENT_SCEPTRE_2, bloodbark: pieces });
    const [target] = bats(t, p, 1);
    target.setHitpoints(2);
    p.getCombat().setCastSpell(spell);
    const [hit] = CombatFactory.MAGIC_COMBAT.hits(p, target);
    const roll = hit.getHits()[0].getUncappedDamage();
    assert.equal(hit.getTotalDamage(), 2, `${pieces} pieces: 2 dealt, to the 2 the target had left`);
    assert.equal(heal(2, pieces), 0, "the capped damage would heal nothing");
    assert.ok(heal(roll, pieces) > 0 && start + heal(roll, pieces) > 99, "the roll heals past the Hitpoints level");
    assert.equal(p.getHitpoints(), Math.min(start + heal(roll, pieces), overhealCap),
      `${pieces} pieces from ${start}: the overheal of ${heal(roll, pieces)} from the ${roll} rolled`);
  }
});

test("a Smoke or Shadow Barrage never reaches a victim with no hitpoints left", (t) => {
  multicombat(t);
  t.mock.method(Misc, "getRandom", () => 0);
  for (const spell of [core.CombatSpells.SMOKE_BARRAGE, core.CombatSpells.SHADOW_BARRAGE]) {
    const p = caster(t);
    const [target, dead] = bats(t, p, 2);
    const fullAttack = attack(dead);
    dead.setHitpoints(0);
    p.getCombat().setCastSpell(spell);
    const hits = CombatFactory.MAGIC_COMBAT.hits(p, target);
    assert.deepEqual(hits.map((hit) => hit.getTarget()), [target], "only the living target is hit");
    if (spell === core.CombatSpells.SMOKE_BARRAGE) {
      assert.equal(target.isPoisoned(), true, "the living target is poisoned");
      assert.equal(dead.isPoisoned(), false, "the dead one is not");
    } else {
      assert.ok(attack(target) < fullAttack, "the living target's Attack is drained");
      assert.equal(attack(dead), fullAttack, "the dead one's is not");
    }
  }
});

test("a Smoke spell never poisons a monster immune to poison, or a player under an antipoison", (t) => {
  multicombat(t);
  t.mock.method(Misc, "getRandom", () => 0);
  const p = caster(t);
  const [immune] = bats(t, p, 1);
  t.mock.method(immune.getCurrentDefinition(), "isPoisonImmune", () => true);
  assert.equal(cast(p, core.CombatSpells.SMOKE_BARRAGE, immune)[0].isAccurate(), true, "the cast lands");
  assert.equal(immune.isPoisoned(), false, "the immune monster");

  const protectedPlayer = victim(t, "protected");
  drink(protectedPlayer, I.ANTIPOISON_4_);
  cast(p, core.CombatSpells.SMOKE_BARRAGE, protectedPlayer);
  assert.equal(protectedPlayer.isPoisoned(), false, "the player under an antipoison");

  const plain = victim(t, "plain");
  cast(p, core.CombatSpells.SMOKE_BARRAGE, plain);
  assert.equal(plain.isPoisoned(), true, "without either, the same cast poisons");
  assert.equal(CombatPoisonEffect.damageFromSeverity(plain.getPoisonDamage()), 4, "severity 20: a first hit of 4");
});

test("an antipoison cures a Smoke spell's poison, and its protection keeps the next one off", (t) => {
  multicombat(t);
  t.mock.method(Misc, "getRandom", () => 0);
  const p = caster(t);
  const target = victim(t, "target");
  cast(p, core.CombatSpells.SMOKE_BURST, target);
  assert.equal(target.isPoisoned(), true, "poisoned");
  drink(target, I.ANTIPOISON_4_);
  assert.equal(target.isPoisoned(), false, "cured");
  cast(p, core.CombatSpells.SMOKE_BARRAGE, target);
  assert.equal(target.isPoisoned(), false, "kept off while the antipoison lasts");
});

test("a player killed under an Ancient freeze, poison and Attack drain respawns with none of them", (t) => {
  quietDeaths(t);
  const cast = caster(t);
  const target = victim(t, "target");
  ancientEffects(t, cast, target);
  assert.equal(target.getTimers().has(core.TimerKey.FREEZE), true, "frozen");
  assert.equal(target.isPoisoned(), true, "poisoned");
  assert.equal(attack(target), 99 - Math.floor(99 * 0.15), "Attack drained by 15%");

  dieAndRespawn(target);

  assert.equal(target.getTimers().has(core.TimerKey.FREEZE), false, "no freeze");
  assert.equal(target.getTimers().has(core.TimerKey.FREEZE_IMMUNITY), false, "no freeze immunity either");
  assert.equal(target.isPoisoned(), false, "no poison");
  assert.equal(attack(target), 99, "Attack restored");
});

test("the freeze timer overlay counts an Ice Barrage's freeze, and goes back to 0 when the frozen player dies", (t) => {
  quietDeaths(t);
  multicombat(t);
  // On the real event bus; World's player tick emits player_process (World.ts) as this does.
  require("../plugins/interface/FreezeTimer.plugin").register(PluginManager.createApi("AncientStatusDeathFreezeTimer"));
  const caster99 = caster(t);
  const target = victim(t, "target");
  const varps = [];
  t.mock.method(target.getPacketSender(), "sendConfig", (id, value) => { varps.push([id, value]); return target.getPacketSender(); });

  cast(caster99, core.CombatSpells.ICE_BARRAGE, target);
  const ticks = target.getTimers().getTicks(core.TimerKey.FREEZE);
  assert.ok(ticks > 0, "frozen");
  PluginManager.emitPlayerProcess({ player: target });
  assert.deepEqual(varps.find(([id]) => id === 7998), [7998, Math.ceil(ticks * 0.6)], "the seconds left");

  varps.length = 0;
  dieAndRespawn(target);
  PluginManager.emitPlayerProcess({ player: target });
  assert.deepEqual(varps.filter(([id]) => id === 7998 || id === 7999), [[7998, 0], [7999, 0]], "no time left, and no spell");
});

test("a monster killed under an Ancient freeze, poison and Attack drain comes back from its respawn without them", (t) => {
  const cast = caster(t);
  const npc = NPC.create(core.NpcIdentifiers.GIANT_BAT, new core.Location(3280, 3156, 0));
  t.after(() => { CombatPoisonEffect.suspend(npc); TaskManager.cancelTasks(npc); });
  const fullAttack = attack(npc);
  ancientEffects(t, cast, npc);
  assert.equal(npc.getTimers().has(core.TimerKey.FREEZE), true, "frozen");
  assert.equal(npc.isPoisoned(), true, "poisoned");
  assert.ok(attack(npc) < fullAttack, "Attack drained");

  const queue = World.getAddNPCQueue();
  const queued = queue.length;
  new NPCRespawnTask(npc, 1).execute();
  assert.equal(queue.length, queued + 1, "the respawn is queued");
  const respawned = queue.pop();
  assert.notEqual(respawned, npc, "a new NPC, not the one that died");
  assert.equal(respawned.getTimers().has(core.TimerKey.FREEZE), false, "no freeze");
  assert.equal(respawned.getTimers().has(core.TimerKey.FREEZE_IMMUNITY), false, "no freeze immunity");
  assert.equal(respawned.isPoisoned(), false, "no poison");
  assert.equal(attack(respawned), fullAttack, "full Attack");
});
