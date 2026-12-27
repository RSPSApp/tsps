// Run after `yarn build`: node --test tests/arceuus-dark-lure.test.cjs
// Dark Lure's refusals: a second cast within its cooldown, with the line live sends (rsprox 227/00137, 227/00519, 227/01791),
// and one on a monster it is still active on (Wiki, Dark Lure), with live's line while someone else is fighting it (227/00137
// tick 46). Every plugin loaded, a real Player, real spell packets.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const COOLDOWN = 17;
const LURED_UNTIL = "arceuus:dark-lure-until";
const TOO_SOON = "You can only cast Dark Lure every 10 seconds.";
const STILL_ACTIVE = "Dark Lure is already active on this target.";
const FOUGHT = "Someone else is fighting that.";
const AT = [3222, 3218, 0];

before(async () => {
  h.key = "a_kingdom_divided";
  await h.setup([[3222, 3218]], { definitions: true });
  // The spell needs A Kingdom Divided.
  h.PM.createApi("DarkLureTest").onCustomEvent("quest:is-complete", (request) => { request.complete = true; });
});
after(h.teardown);

function caster(t) {
  const f = h.actor(t, { stage: 0, at: AT, done: [], attributes: { "account:onboarded": true } });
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
const refusals = (f) => f.messages.map(({ text }) => text).filter((text) => [TOO_SOON, STILL_ACTIVE, FOUGHT].includes(text));

/** A goblin that stands still and does not die. */
function target(f, x) {
  const npc = h.spawn(f, h.core.NpcIdentifiers.GOBLIN_2, [x, AT[1] + 3, 0]);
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
