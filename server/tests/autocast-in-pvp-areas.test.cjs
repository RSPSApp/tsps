// Run after `yarn build`: node --test tests/autocast-in-pvp-areas.test.cjs
//
// An autocast through a weapon switch in the Wilderness, with every plugin loaded, real attacks and real Wield clicks.
// Update of 25 March 2026 (docs/attack-options.md): it stays, unless the player attacked another player in the last 20 ticks.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const World = require("./helpers/boss-world.cjs");

/** Level 4 Wilderness, north of Edgeville, and the Lumbridge cow field. */
const WILDERNESS = [3100, 3546];
const FIELD = [3256, 3270];
/** Callisto's Den and the Mage Arena, both in the Wilderness. */
const DEN = [3358, 10335];
const ARENA = [3103, 3934];
const AUTOCAST_SET_VARBIT = 275;
const ARTIO = 11992;
const BATTLE_MAGE = 1610;
let core, I;
const resolved = [];
const rolls = [];

before(async () => {
  let api;
  ({ core, api } = await World.start([WILDERNESS, FIELD, DEN, ARENA]));
  I = core.ItemIdentifiers;
  api.onCombatHitResolved((event) => resolved.push(event));
  api.onCombatHitRoll((event) => rolls.push(event)); // after every plugin's
});
after(() => World.stop());

/** A player with a staff of fire that autocasts Fire Wave defensively, and a shortbow in the pack. */
function caster(t, at) {
  const it = World.player(t, at);
  World.wear(it, "STAFF_OF_FIRE");
  it.getInventory().adds(I.SHORTBOW, 1);
  for (const rune of ["AIR_RUNE", "BLOOD_RUNE"]) it.getInventory().adds(I[rune], 1000);
  it.getCombat().setAutocastDefensive(true);
  core.Autocasting.setAutocast(it, core.CombatSpells.FIRE_WAVE);
  assert.equal(core.Autocasting.isActive(it), true);
  return it;
}

const sinceSwing = (it) => it.getCombat().ticksSinceSwingAtPlayer();

/** Has `it` attack `target` once, and waits until `ticks` ticks after that attack. */
function attackThenWait(it, target, ticks) {
  World.tick(); // both are in the Wilderness from their first turn
  it.getCombat().attack(target);
  assert.ok(World.until(() => sinceSwing(it) === 0, 12), `it attacks: ${it.messages}`);
  it.getCombat().reset();
  assert.ok(World.until(() => sinceSwing(it) === ticks, ticks + 1), `${ticks} ticks later`);
}

/** Wields the bow and then the staff again, by clicks, on one tick. Whether the staff still autocasts Fire Wave. */
async function throughBow(it) {
  for (const id of [I.SHORTBOW, I.STAFF_OF_FIRE]) {
    await World.clickItem(it, id, "Wield");
    it.client.processTurnPackets();
    assert.equal(it.getEquipment().getWeapon().getId(), id);
  }
  const kept = core.Autocasting.isActive(it);
  assert.equal(it.getPacketSender().getVarbit(AUTOCAST_SET_VARBIT), kept ? 1 : 0, "what the client shows");
  assert.equal(it.getCombat().getAutocastSpell(), kept ? core.CombatSpells.FIRE_WAVE : null);
  assert.equal(it.getCombat().isAutocastDefensive(), kept, "the variant goes with the spell");
  return kept;
}

test("in the Wilderness a weapon switch keeps the autocast of a player who has attacked nobody", async (t) => {
  assert.equal(await throughBow(caster(t, WILDERNESS)), true);
});

test("it is forgotten up to 19 ticks after attacking a player there, and kept from the 20th", async (t) => {
  for (const [ticks, kept] of [[0, false], [19, false], [20, true]]) {
    const it = caster(t, WILDERNESS);
    attackThenWait(it, World.player(t, [WILDERNESS[0] + 3, WILDERNESS[1]]), ticks);
    assert.equal(await throughBow(it), kept, `${ticks} ticks after`);
  }
});

test("attacking a monster there, or being attacked by a player, doesn't count", async (t) => {
  const it = caster(t, WILDERNESS);
  const monster = core.NPC.create(core.NpcIdentifiers.GREEN_DRAGON, new core.Location(WILDERNESS[0] + 3, WILDERNESS[1], 0));
  core.World.getNpcs().add(monster);
  t.after(() => core.World.getNpcs().remove(monster));
  it.getCombat().attack(monster);
  assert.ok(World.until(() => it.getCombat().ticksSinceSwing() === 0, 12), "it attacks the monster");
  assert.equal(await throughBow(it), true);
  it.getCombat().reset();

  const other = caster(t, [WILDERNESS[0], WILDERNESS[1] + 3]);
  const attacker = World.player(t, [WILDERNESS[0] - 3, WILDERNESS[1] + 3]);
  World.wear(attacker, "MAGIC_SHORTBOW", "RUNE_ARROW");
  attackThenWait(attacker, other, 1);
  assert.equal(await throughBow(other), true);
});

test("outside the Wilderness the last attack on a player doesn't matter", async (t) => {
  const it = caster(t, WILDERNESS);
  attackThenWait(it, World.player(t, [WILDERNESS[0] + 3, WILDERNESS[1]]), 1);
  it.setLocation(new core.Location(...FIELD, 0));
  assert.equal(await throughBow(it), true);
});

// The remembered spell is only a setting: nothing may take a bolt or a sword's blow for a cast of it.

/** `it` remembers `spell` from `staff` and wields `weapon` by a click, standing `away` tiles south of `at`. */
async function remembering(t, at, away, staff, spell, weapon, ...worn) {
  const it = World.player(t, [at[0], at[1] - away]);
  World.wear(it, staff, ...worn);
  core.Autocasting.setAutocast(it, core.CombatSpells[spell]);
  it.getInventory().adds(I[weapon], 1);
  await World.clickItem(it, I[weapon], "Wield");
  it.client.processTurnPackets();
  assert.equal(it.getCombat().getAutocastSpell(), core.CombatSpells[spell], "still remembered");
  return it;
}

/** The first `count` hits `it` rolls on a fresh `npcId` at `at`. */
function hitsOn(t, it, npcId, at, count) {
  const npc = core.NPC.create(npcId, new core.Location(...at, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  const mine = () => resolved.filter((event) => event.attacker === it && event.target === npc);
  assert.ok(World.until(() => {
    it.setHitpoints(99);
    npc.setHitpoints(npc.getCurrentDefinition().getHitpoints());
    if (it.getCombat().getTarget() !== npc) it.getCombat().attack(npc);
    return mine().length >= count;
  }, count * 12), `${count} hits: ${mine().length}, ${it.messages}`);
  it.getCombat().reset();
  return mine().map((event) => event.hit);
}

test("a bolt doesn't land on Artio for the Ice Barrage its archer remembers", async (t) => {
  const it = await remembering(t, DEN, 8, "ANCIENT_STAFF", "ICE_BARRAGE", "RUNE_CROSSBOW",
    "AHRIMS_HOOD", "AHRIMS_ROBETOP", "AHRIMS_ROBESKIRT", "BROAD_BOLTS");
  it.getSkillManager().setCurrentLevel(core.Skill.RANGED, 1, false);
  assert.ok(it.getBonusManager().getAttackBonus()[3] > 0, "a freeze spell would always land");
  const hits = hitsOn(t, it, ARTIO, DEN, 12);
  assert.ok(hits.some((hit) => !hit.isAccurate()), "level 1 Ranged misses her (12 of 12 hit)");
});

test("a staff's special attack on Artio is no cast of the freeze spell it autocasts, which itself always lands", (t) => {
  for (const [spell, special, lands] of [["ICE_BARRAGE", true, false], [null, true, false], ["ICE_BARRAGE", false, true], ["BLOOD_BARRAGE", false, false]]) {
    const it = World.player(t, [DEN[0], DEN[1] - 8]);
    it.setSpellbook(core.MagicSpellbook.ANCIENT);
    World.wear(it, "ELDRITCH_NIGHTMARE_STAFF", "AHRIMS_HOOD", "AHRIMS_ROBETOP", "AHRIMS_ROBESKIRT");
    for (const rune of ["WATER_RUNE", "BLOOD_RUNE", "DEATH_RUNE", "SOUL_RUNE"]) it.getInventory().adds(I[rune], 1000);
    if (spell) core.Autocasting.setAutocast(it, core.CombatSpells[spell]);
    if (special) World.armSpecial(it);
    const [hit] = hitsOn(t, it, ARTIO, DEN, 1);
    const roll = rolls.find((event) => event.attacker === it);
    const what = `${special ? "Invocate" : "autocast"} with ${spell}`;
    assert.equal(hit.getSpell() === null, special, what);
    assert.equal(roll.combatType, core.CombatType.MAGIC, what);
    assert.equal(roll.forceAccurate, lands, what);
  }
});

test("a sword's blow on a battle mage is no cast of the god spell its owner remembers", async (t) => {
  const it = await remembering(t, ARENA, 1, "STAFF_OF_LIGHT", "SARADOMIN_STRIKE", "DRAGON_SCIMITAR", "SARADOMIN_CAPE");
  hitsOn(t, it, BATTLE_MAGE, ARENA, 3);
  assert.equal(it.getAttribute("mage-arena:charge:saradomin") ?? 0, 0);
});

test("a defensive style keeps its 3 Defence levels while a spell is remembered", async (t) => {
  const Accuracy = core.AccuracyFormulasDpsCalc;
  const it = await remembering(t, WILDERNESS, 0, "STAFF_OF_FIRE", "FIRE_WAVE", "ABYSSAL_WHIP");
  core.WeaponInterfaceManager.changeCombatStyle(it, 3); // Deflect
  Accuracy.clearRollCache(it);
  const remembered = Accuracy.effectiveDefenseLevel(it);
  core.Autocasting.setAutocast(it, null);
  Accuracy.clearRollCache(it);
  assert.equal(remembered, Accuracy.effectiveDefenseLevel(it));
});
