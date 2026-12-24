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
const AUTOCAST_SET_VARBIT = 275;
let core, I;

before(async () => {
  ({ core } = await World.start([WILDERNESS, FIELD]));
  I = core.ItemIdentifiers;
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
