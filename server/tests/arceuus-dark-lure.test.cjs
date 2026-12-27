// Run after `yarn build`: node --test tests/arceuus-dark-lure.test.cjs
// Dark Lure's refusals: a second cast within its cooldown, with the line live sends (rsprox 227/00137, 227/00519, 227/01791),
// and one on a monster it is still active on (Wiki, Dark Lure), after whatever the combat check itself refuses, such as a
// monster someone else is fighting (227/00137 tick 46). Every plugin loaded, a real Player, real spell packets.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const COOLDOWN = 17;
const LURED_UNTIL = "arceuus:dark-lure-until";
const TOO_SOON = "You can only cast Dark Lure every 10 seconds.";
const STILL_ACTIVE = "Dark Lure is already active on this target.";
const FOUGHT = "Someone else is fighting that.";
const SLAYER_LEVEL = "You need a higher Slayer level to know how to wound this monster.";
const UNDER_ATTACK = "I'm already under attack.";
const AT = [3222, 3218, 0];

before(async () => {
  h.key = "a_kingdom_divided";
  await h.setup([[3222, 3218], [4059, 4410]], { definitions: true });
  // The spell needs A Kingdom Divided.
  h.PM.createApi("DarkLureTest").onCustomEvent("quest:is-complete", (request) => { request.complete = true; });
});
after(h.teardown);

function caster(t, at = AT) {
  const f = h.actor(t, { stage: 0, at, done: [], attributes: { "account:onboarded": true } });
  const { core } = h, { Skill, ItemIdentifiers: I } = core;
  f.player.setSpellbook(core.MagicSpellbook.ARCEUUS);
  f.player.getSkillManager().setMaxLevels(Skill.MAGIC, 99, false).setCurrentLevels(Skill.MAGIC, 99, false);
  f.player.getSkillManager().setMaxLevels(Skill.HITPOINTS, 99, false).setCurrentLevels(Skill.HITPOINTS, 99, false); // a lured goblin fights back
  f.player.setAutoRetaliate(false);
  f.player.getInventory().adds(I.DEATH_RUNE, 9).adds(I.NATURE_RUNE, 9);
  h.ticks(f, 3);
  f.player.setNeedsPlacement(false);
  return f;
}
const ticks = (count) => { for (let i = 0; i < count; i++) h.core.World.process(); };
const runes = (f) => f.player.getInventory().getAmount(h.core.ItemIdentifiers.DEATH_RUNE);
const refusals = (f) => f.messages.map(({ text }) => text).filter((text) => [TOO_SOON, STILL_ACTIVE, FOUGHT, SLAYER_LEVEL, UNDER_ATTACK].includes(text));

/** A goblin, or another monster, that does not die. */
function target(f, x, id = h.core.NpcIdentifiers.GOBLIN_2, y = AT[1] + 3) {
  const npc = h.spawn(f, id, [x, y, 0]);
  npc.setMaxHitpoints(500);
  npc.setHitpoints(500);
  return npc;
}
/** Casts by packet and runs on until its runes are gone or it was refused; whether it was cast. */
async function cast(f, npc) {
  const had = runes(f), refused = refusals(f).length;
  const { widgetId, itemId } = h.core.CacheDefinitions.getSpellByName("Dark Lure");
  await f.connection.dispatch([{ type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: widgetId, spellChild: -1, spellItemId: itemId }]);
  f.connection.processTurnPackets();
  for (let i = 0; i < 8 && runes(f) === had && refusals(f).length === refused; i++) ticks(1);
  return runes(f) < had;
}

test("a second cast within the cooldown is refused with live's line, on any monster, and costs nothing", async (t) => {
  const f = caster(t), first = target(f, AT[0] - 1), other = target(f, AT[0] + 1);
  assert.equal(await cast(f, first), true);
  const left = runes(f);
  for (const npc of [first, other]) assert.equal(await cast(f, npc), false);
  assert.deepEqual(refusals(f), [TOO_SOON, TOO_SOON]);
  assert.equal(runes(f), left);
  h.core.World.getNpcs().remove(first); // single-way combat: only one of them may fight the player
  ticks(COOLDOWN);
  assert.equal(await cast(f, other), true, "a monster it isn't active on, once the cooldown is over");
});

test("a monster it is active on is refused to every caster until the 102 ticks are over", async (t) => {
  const f = caster(t), second = caster(t), npc = target(f, AT[0] - 1);
  assert.equal(await cast(f, npc), true);
  for (let i = 0; i < 10 && !npc.getAttribute(LURED_UNTIL); i++) ticks(1);
  const ends = npc.getAttribute(LURED_UNTIL);
  assert.ok(ends > 0, "the lure landed");
  ticks(COOLDOWN);
  for (const who of [f, second]) {
    const left = runes(who);
    assert.equal(await cast(who, npc), false);
    assert.deepEqual(refusals(who), [STILL_ACTIVE]);
    assert.equal(runes(who), left);
  }
  ticks(ends - h.core.World.getProcessCycle());
  assert.equal(await cast(f, npc), true, "over: it can be lured again");
});

test("while another player is fighting the lured monster, live's line for that comes first", async (t) => {
  const f = caster(t), second = caster(t), npc = target(f, AT[0] - 1);
  assert.equal(await cast(f, npc), true);
  for (let i = 0; i < 10 && !npc.getAttribute(LURED_UNTIL); i++) ticks(1);
  assert.ok(npc.getAttribute(LURED_UNTIL) > 0, "the lure landed");
  const left = runes(second);
  const refusedOnce = async (lines) => {
    assert.equal(await cast(second, npc), false);
    const combat = second.player.getCombat();
    assert.equal(combat.getCastSpell() === null && combat.getTarget() === null, true, "the spell doesn't wait");
    ticks(3);
    assert.deepEqual(refusals(second), lines);
    assert.equal(runes(second), left);
  };
  await refusedOnce([FOUGHT]);
  ticks(COOLDOWN); // the first player does nothing more, so the monster is free again
  await refusedOnce([FOUGHT, STILL_ACTIVE]);
});

/** Casts until the lure lands: it can splash. */
async function lure(f, npc) {
  for (let i = 0; i < 30 && !npc.getAttribute(LURED_UNTIL); i++) {
    if (i > 0) ticks(COOLDOWN);
    f.player.setHitpoints(99);
    f.player.getInventory().adds(h.core.ItemIdentifiers.DEATH_RUNE, 1).adds(h.core.ItemIdentifiers.NATURE_RUNE, 1);
    assert.equal(await cast(f, npc), true);
    ticks(5);
  }
  assert.ok(npc.getAttribute(LURED_UNTIL) > 0, "the lure landed");
}

test("whatever else stops the attack is said instead, once: another player's tormented demon, a Slayer level, an attacker", async (t) => {
  const refused = async (who, npc, line) => {
    const left = runes(who), ends = npc.getAttribute(LURED_UNTIL);
    assert.equal(await cast(who, npc), false);
    ticks(3);
    assert.deepEqual(refusals(who), [line]);
    assert.deepEqual([runes(who), npc.getAttribute(LURED_UNTIL)], [left, ends], "no runes, and the lure isn't started over");
  };
  const { NpcIdentifiers: N } = h.core;
  // The temple's own rule holds the demon for the first player and says so itself.
  const holder = caster(t, [4059, 4408, 0]), other = caster(t, [4061, 4408, 0]), demon = target(holder, 4059, N.TORMENTED_DEMON, 4411);
  ticks(2);
  await lure(holder, demon);
  await refused(other, demon, FOUGHT);

  const slayer = caster(t), novice = caster(t), banshee = target(slayer, AT[0], N.BANSHEE);
  slayer.player.getSkillManager().setMaxLevels(h.core.Skill.SLAYER, 99, false).setCurrentLevels(h.core.Skill.SLAYER, 99, false);
  await lure(slayer, banshee);
  ticks(COOLDOWN);
  await refused(novice, banshee, SLAYER_LEVEL);
  h.core.World.getNpcs().remove(banshee);

  const first = caster(t), second = caster(t, [AT[0] + 2, AT[1], 0]), lured = target(first, AT[0]), attacker = target(second, AT[0] + 3, N.GOBLIN_2, AT[1] + 1);
  attacker.getCombat().attack(second.player);
  ticks(4);
  await lure(first, lured);
  await refused(second, lured, UNDER_ATTACK);
});

test("a caster too far away walks up first, and is refused when the cast is due", async (t) => {
  const f = caster(t), far = caster(t, [AT[0], AT[1] + 16, 0]), npc = target(f, AT[0]);
  await lure(f, npc);
  ticks(COOLDOWN);
  const left = runes(far), near = () => far.player.getLocation().isWithinDistance(npc.getLocation(), 10);
  assert.equal(near(), false);
  assert.equal(await cast(far, npc), false);
  assert.equal(near(), true, "walked up");
  ticks(3);
  assert.deepEqual(refusals(far), [STILL_ACTIVE]);
  assert.equal(runes(far), left);
});
