// Run after `yarn build`: node --test tests/magic-small-gaps.test.cjs
// Death Charge's and the Blood spells' exempt monsters, the white Magic Dart, and the Broodoo shields' passive. Every
// plugin loaded, real players, casts, hits and deaths, ticked by World.process().
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const { Projectile } = require("../dist/game/model/Projectile");
const { ArceuusSpells } = require("../dist/game/content/combat/magic/ArceuusSpells");
const Exempt = require("../plugins/combat/SpellExemptNpcs.plugin")._test;
const Fights = require("../plugins/achievements/combatachievements/Fights.CombatAchievements");
const EXEMPT = require("../plugins/combat/data/spell-exempt-npcs.json");

const ROOM = [3440, 3562, 2];
let core, api, I, S;
before(async () => {
  ({ core, api } = await world.start([ROOM]));
  I = core.ItemIdentifiers;
  S = core.Skill;
  api.onCombatHitRoll(rolled);
});
after(() => world.stop());

/** From now on every attack on these rolls its maximum. */
const soft = new WeakSet();
function rolled(event) {
  if (event.target && soft.has(event.target)) event.forceAccurate = event.forceMaxHit = true;
}

const npcId = (name) => (Number.isInteger(name) ? name : core.CacheDefinitions.getNpcId(name));
/** `name` standing `dx` east of the player, with plenty of health, not fighting. */
function foe(t, player, name, { dx = 2, hitpoints = 500 } = {}) {
  const at = player.getLocation();
  const npc = api.spawnNpc({ id: npcId(name), x: at.getX() + dx, y: at.getY(), z: at.getZ(), wanderRadius: 0 });
  t.after(() => api.removeNpc(npc));
  npc.setHitpoints(hitpoints);
  return npc;
}
const mage = (t) => { const player = world.player(t, [...ROOM]); player.setCurrentInteractingMobile?.(null); return player; };

// ------------------------------------------------------------------ Death Charge
/** The player kills `npc` with a Fire Blast under a fresh Death Charge; how much energy came back. */
function chargedKill(t, player, npc) {
  player.setSpecialPercentage(50);
  player.setAttribute(ArceuusSpells.DEATH_CHARGE_UNTIL, core.World.getProcessCycle() + 100);
  npc.setHitpoints(5);
  world.castNext(player, "FIRE_BLAST");
  world.fixDice(player, npc, [5]);
  player.getCombat().attack(npc);
  assert.ok(world.until(() => npc.getHitpoints() <= 0, 12), "it died");
  world.tick(4);
  return player.getSpecialPercentage() - 50;
}

for (const name of ["toa_baba_boulder", "raids_vasanistirio_crystal", "olm_hand_left", "sailing_bull_shark"]) {
  test(`killing ${name} leaves a Death Charge for the next kill`, (t) => {
    const player = mage(t);
    assert.equal(chargedKill(t, player, foe(t, player, name)), 0);
    assert.equal(ArceuusSpells.hasDeathCharge(player), true);
    assert.equal(chargedKill(t, player, foe(t, player, core.NpcIdentifiers.GIANT_RAT, { dx: 1 })), 15);
    assert.equal(ArceuusSpells.hasDeathCharge(player), false);
  });
}

test("every monster on the lists is in the cache under the name the Wiki gives it", () => {
  const nameOf = (id) => String(core.NpcDefinition.forId(id)?.getName?.() ?? "").replace(/<[^>]*>/g, "");
  const seen = { deathCharge: new Set(), lifeLeech: new Set(), bloodSpells: new Set() };
  for (const list of Object.keys(seen)) for (const id of Exempt.ids[list]) seen[list].add(nameOf(id));
  assert.equal(Object.keys(EXEMPT.deathCharge).length, 4);
  for (const name of ["Unstable ice", "Boulder", "Glowing crystal", "Great Olm (Left claw)", "Great Olm (Right claw)"]) assert.ok(seen.deathCharge.has(name), `${name} in ${[...seen.deathCharge]}`);
  for (const name of ["Lowerniel Drakan", "Zebak", "The Forsaken Assassin", "Ketla the Unworthy", "Kasonde the Craven", "Persten the Deceitful"]) assert.ok(seen.lifeLeech.has(name), `${name} in ${[...seen.lifeLeech]}`);
  for (const name of ["Totem", "Sotetseg", "Elidinis' Warden", "Tumeken's Warden"]) assert.ok(seen.bloodSpells.has(name), `${name} in ${[...seen.bloodSpells]}`);
  assert.ok(![...seen.lifeLeech, ...seen.bloodSpells].some((name) => /Core|Lil/.test(name)));
});

// ------------------------------------------------------------------ Blood spells
const DRAINED = /^You drain some of your opponents?/;
function bloodCast(t, name, spell, gear = []) {
  const player = mage(t);
  world.wear(player, ...gear);
  player.setHitpoints(40);
  const npc = foe(t, player, name, { dx: 3 });
  player.setSpellbook(core.MagicSpellbook.ANCIENT);
  world.castNext(player, spell);
  soft.add(npc);
  player.getCombat().attack(npc);
  assert.ok(world.until(() => npc.getHitpoints() < 500, 12), "it was hit");
  return { healed: player.getHitpoints() - 40, lines: player.messages.filter((line) => DRAINED.test(line)).length };
}

for (const name of ["toa_zebak", "tob_sotetseg_combat", "toa_warden_tumeken_phase3", "toa_warden_elidinis_phase3", "dt2_ketla_wight_combat", "nightmare_totem_1_ready", "myq6_lowerniel_combat_2", "myq6_lowerniel_combat_3", "myq6_lowerniel_final_combat"]) {
  test(`a Blood spell hurts ${name} but heals nothing and gives no line`, (t) => {
    assert.deepEqual(bloodCast(t, name, "BLOOD_BLITZ"), { healed: 0, lines: 0 });
    assert.deepEqual(bloodCast(t, name, "BLOOD_BARRAGE", ["BLOODBARK_BODY", "BLOOD_ANCIENT_SCEPTRE"]), { healed: 0, lines: 0 });
  });
}
test("on any other monster it still heals a quarter", (t) => {
  assert.deepEqual(bloodCast(t, core.NpcIdentifiers.GIANT_RAT, "BLOOD_BLITZ"), { healed: 6, lines: 1 }); // 25 damage
});
test("only Blood spells are answered: an Ice spell's effect on the same monster is left alone", (t) => {
  const allowed = [];
  api.onCustomEvent("magic:hit-effects", (event) => { if (event.spell === core.CombatSpells.ICE_BLITZ) allowed.push(event.allowed); });
  bloodCast(t, "dt2_ketla_wight_combat", "ICE_BLITZ");
  assert.deepEqual(allowed, [true]);
});

// ------------------------------------------------------------------ bursts on large monsters
test("a burst on a 2x2 monster is timed to its south-west tile, as a barrage and unlike a rush", (t) => {
  // The recorded Nechryarch: 2 tiles from the caster to the south-west tile, 1 to the nearest: 66 cycles, not 56.
  for (const [spell, delay, ticks] of [["ICE_BURST", 66, 3], ["BLOOD_BURST", 66, 3], ["ICE_BARRAGE", 66, 3], ["ICE_RUSH", 56, 2]]) {
    const player = mage(t);
    player.setSpellbook(core.MagicSpellbook.ANCIENT);
    const npc = foe(t, player, core.NpcIdentifiers.HELLHOUND, { dx: -2 });
    assert.equal(npc.getSize(), 2);
    const impacts = [];
    const graphic = npc.performGraphic.bind(npc);
    t.mock.method(npc, "performGraphic", (it) => { impacts.push([it.getDelay(), core.World.getProcessCycle()]); return graphic(it); });
    world.castNext(player, spell);
    soft.add(npc);
    player.getCombat().attack(npc);
    assert.ok(world.until(() => npc.getHitpoints() < 500, 12), "it was hit");
    assert.equal(impacts[0][0], delay, spell);
    assert.equal(core.World.getProcessCycle() - impacts[0][1], ticks, `${spell} lands`);
    api.removeNpc(npc);
    world.tick(1);
  }
});

// ------------------------------------------------------------------ Magic Dart
const GREEN = [328, 329];
const WHITE = [1373, 1374];
const SPLASH = 85;
function dart(t, staff, accurate) {
  const player = mage(t);
  world.wear(player, staff);
  const npc = foe(t, player, core.NpcIdentifiers.GIANT_RAT, { dx: 4 });
  const flown = [];
  const landed = [];
  const send = Projectile.prototype.sendProjectile;
  t.mock.method(Projectile.prototype, "sendProjectile", function () { flown.push(this.projectileId); return send.call(this); });
  const graphic = npc.performGraphic.bind(npc);
  t.mock.method(npc, "performGraphic", (it) => { landed.push([it.getId(), it.getHeight()]); return graphic(it); });
  if (!accurate) t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
  world.castNext(player, "MAGIC_DART");
  if (accurate) world.fixDice(player, npc, [7]);
  player.getCombat().attack(npc);
  world.tick(8);
  t.mock.restoreAll();
  return { flown, landed: landed.map(([id]) => id), height: landed[0]?.[1], player };
}
test("a Magic Dart from the enchanted staff is white, on and off a Slayer task", (t) => {
  const { flown, landed, height } = dart(t, "SLAYERS_STAFF_E_", true);
  assert.deepEqual([flown, landed], [[WHITE[0]], [WHITE[1]]]);
  assert.equal(height, 124);
});
test("a splash from it stays green, and so does every other staff's dart", (t) => {
  const splash = dart(t, "SLAYERS_STAFF_E_", false);
  assert.deepEqual([splash.flown, splash.landed], [[GREEN[0]], [SPLASH]]);
  const plain = dart(t, "SLAYERS_STAFF", true);
  assert.deepEqual([plain.flown, plain.landed], [[GREEN[0]], [GREEN[1]]]);
});

test("a dart a script answers itself, which rolls no hit, still flies", async (t) => {
  const player = mage(t);
  world.wear(player, "SLAYERS_STAFF_E_");
  const npc = foe(t, player, core.NpcIdentifiers.GIANT_RAT, { dx: 4 });
  const spell = core.CombatSpells.MAGIC_DART;
  for (const item of spell.itemsRequired(player) ?? []) player.getInventory().adds(item.getId(), item.getAmount() * 10);
  api.onCustomEvent("magic:npc-spell-route", (route) => { if (route.npc === npc) route.scripted = true; });
  api.onSpellOnNpc((event) => { if (event.npc === npc) event.handled = event.consumeRunes(); });
  const flown = [];
  const send = Projectile.prototype.sendProjectile;
  t.mock.method(Projectile.prototype, "sendProjectile", function () { flown.push(this.projectileId); return send.call(this); });
  const widget = core.CacheDefinitions.getSpellByName("Magic Dart");
  await world.send(player, { type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: widget.widgetId, spellChild: -1, spellItemId: widget.itemId });
  world.tick(3);
  assert.deepEqual(flown, [GREEN[0]]);
});

// ------------------------------------------------------------------ Broodoo shields
const SHIELDS = [["BROODOO_SHIELD_10_", "BROODOO_SHIELD", "DEFENCE", 429], ["BROODOO_SHIELD_10__3", "BROODOO_SHIELD_3", "STRENGTH", 430], ["BROODOO_SHIELD_10__5", "BROODOO_SHIELD_5", "ATTACK", 431]];
const worn = (player) => player.getEquipment().getItems()[core.Equipment.SHIELD_SLOT].getId();
/** A hellhound (as recorded) hits the player once for `damage`. */
function bite(npc, player, damage = 8) {
  if (player.isPlayer()) player.setHitpoints(99);
  const hit = new core.PendingHit(npc, player, core.CombatFactory.getMethod(npc), 0);
  hit.setTotalDamage(damage);
  core.CombatFactory.executeHit(hit);
}
const lucky = (t) => t.mock.method(Math, "random", () => 0.05);
function hellhound(t, player) {
  const npc = foe(t, player, core.NpcIdentifiers.HELLHOUND, { dx: 1 });
  npc.setHitpoints(npc.getMaxHitpoints());
  return npc;
}

for (const [full, empty, skill, impact] of SHIELDS) {
  test(`${full} drains ${skill} by 1 + 5%, spends one charge and shows the recorded graphics`, (t) => {
    const player = mage(t);
    world.wear(player, full);
    const npc = hellhound(t, player);
    const shown = [];
    t.mock.method(player, "performGraphic", (it) => shown.push(["player", it.getId(), it.getHeight()]));
    t.mock.method(npc, "performGraphic", (it) => shown.push(["npc", it.getId(), it.getHeight()]));
    const moves = [];
    t.mock.method(player, "performAnimation", (it) => moves.push(it.getId()));
    const level = npc.getMaxLevel(S[skill]);
    lucky(t);
    bite(npc, player);
    assert.equal(npc.getCurrentLevel(S[skill]), level - 1 - Math.floor(level * 0.05));
    assert.equal(worn(player), I[full] + 2);
    assert.deepEqual(shown, [["player", 428, 92], ["npc", impact, 200]]);
    assert.equal(moves.at(-1), 2403);
    bite(npc, player);
    assert.equal(worn(player), I[full] + 2, "already drained: no second charge");
    for (let charge = 9; charge > 0; charge--) { npc.setCurrentLevels(S[skill], level); bite(npc, player); }
    assert.equal(worn(player), I[empty]);
    npc.setCurrentLevels(S[skill], level);
    bite(npc, player);
    assert.equal(worn(player), I[empty], "an empty shield stays as it is");
    assert.equal(npc.getCurrentLevel(S[skill]), level);
  });
}

test("no charge goes on a miss, a foe under half health, or an unlucky roll", (t) => {
  const player = mage(t);
  world.wear(player, "BROODOO_SHIELD_10_");
  const npc = hellhound(t, player);
  const dice = lucky(t);
  bite(npc, player, 0);
  npc.setHitpoints(Math.ceil(npc.getMaxHitpoints() / 2) - 1);
  bite(npc, player);
  npc.setHitpoints(npc.getMaxHitpoints());
  dice.mock.mockImplementation(() => 0.1);
  bite(npc, player);
  assert.equal(worn(player), I.BROODOO_SHIELD_10_);
  dice.mock.mockImplementation(() => 0.0999);
  npc.setHitpoints(Math.ceil(npc.getMaxHitpoints() / 2));
  bite(npc, player);
  assert.equal(worn(player), I.BROODOO_SHIELD_10_ + 2, "exactly half is enough");
});

test("a raised stat costs no charge: the skill must be at its base level", (t) => {
  const player = mage(t);
  const rival = world.player(t, [ROOM[0] + 1, ROOM[1], ROOM[2]]);
  world.wear(player, "BROODOO_SHIELD_10__5");
  rival.getSkillManager().setCurrentLevelCombat(S.ATTACK, 118);
  lucky(t);
  bite(rival, player);
  assert.equal(rival.getSkillManager().getCurrentLevel(S.ATTACK), 118);
  assert.equal(worn(player), I.BROODOO_SHIELD_10__5);
});

test("the Kalphite Queen's Defence counts as lowered by the shield's wearer, not by whoever hits her next", (t) => {
  const wearer = mage(t);
  const friend = world.player(t, [ROOM[0] + 1, ROOM[1] + 1, ROOM[2]]);
  world.wear(wearer, "BROODOO_SHIELD_10_");
  const queen = foe(t, wearer, core.NpcIdentifiers.KALPHITE_QUEEN, { dx: 2 });
  queen.setHitpoints(queen.getMaxHitpoints());
  const loweredBy = () => Fights._test.defence.get(queen)?.by ?? null;
  lucky(t);
  bite(friend, queen);
  assert.equal(loweredBy(), null);
  bite(queen, wearer);
  assert.equal(worn(wearer), I.BROODOO_SHIELD_10_ + 2);
  bite(friend, queen);
  assert.equal(loweredBy(), wearer);
});

test("about one damaging hit in ten sets it off", (t) => {
  const player = mage(t);
  const npc = hellhound(t, player);
  const level = npc.getMaxLevel(S.DEFENCE);
  world.wear(player, "BROODOO_SHIELD_10_");
  const shield = player.getEquipment().getItems()[core.Equipment.SHIELD_SLOT];
  let fired = 0;
  const HITS = 6000;
  for (let i = 0; i < HITS; i++) {
    shield.setId(I.BROODOO_SHIELD_10_);
    npc.setCurrentLevels(S.DEFENCE, level);
    bite(npc, player);
    if (shield.getId() !== I.BROODOO_SHIELD_10_) fired++;
  }
  assert.ok(Math.abs(fired / HITS - 0.1) < 0.02, `${fired} of ${HITS}`);
});

test("a hellhound's own attacks set it off without the player fighting back", (t) => {
  const player = mage(t);
  world.wear(player, "BROODOO_SHIELD_10__5");
  const npc = hellhound(t, player);
  world.tick(1);
  npc.getCombat().attack(player);
  const moves = [];
  const perform = player.performAnimation.bind(player);
  t.mock.method(player, "performAnimation", (it) => { moves.push(it.getId()); return perform(it); });
  assert.ok(world.until(() => { player.setHitpoints(99); return worn(player) !== I.BROODOO_SHIELD_10__5; }, 4000), "within 4,000 ticks");
  assert.equal(player.getCombat().getTarget() ?? null, null);
  assert.equal(moves.at(-1), 2403, "the shield's block is the last animation of that tick");
  assert.equal(player.getAnimation?.()?.getId?.() ?? 2403, 2403);
});

test("a player's hit is answered the same way", (t) => {
  const player = mage(t);
  const rival = world.player(t, [ROOM[0] + 1, ROOM[1], ROOM[2]]);
  world.wear(player, "BROODOO_SHIELD_10__5");
  lucky(t);
  bite(rival, player);
  assert.equal(rival.getSkillManager().getCurrentLevel(S.ATTACK), 99 - 1 - 4);
  assert.equal(worn(player), I.BROODOO_SHIELD_10__5 + 2);
});
