// Run after `yarn build`: node --test tests/in-aid-of-the-myreque-edges.test.cjs
//
// Work of In Aid of the Myreque that something cuts short without taking the player away: the route map closed on the way, a
// boost that runs out under the pickaxe or the spell, a walk away from the completion scroll. Real packets, every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, actor, at, tileOf, varbit, held, send, widget, spellWidget, answer, logout, each, STAGE, VARBIT } = require("./helpers/in-aid-of-the-myreque-interrupts.cjs");
const { TALKS, open, goOn } = require("./helpers/in-aid-of-the-myreque-talks.cjs");

let I;
before(async () => {
  await setup();
  I = h.core.ItemIdentifiers;
});
after(h.teardown);

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const said = (f) => f.messages.map((message) => message.text ?? message);
const level = (f, skill, base, current) => f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], base, false).setCurrentLevel(h.core.Skill[skill], current, false);
const xp = (f, skill) => f.player.getSkillManager().getExperience(h.core.Skill[skill]);
/** The Potions plugin's own decay, a minute after the last, on this tick. */
function boostEnds(f, skill, left) {
  f.player.setAttribute("potions:boost-cycle", 1);
  h.PM.emitPlayerProcess({ player: f.player });
  assert.equal(f.player.getSkillManager().getCurrentLevel(h.core.Skill[skill]), left);
}

test("Lvl-1 Enchant: a Magic boost that runs out before the ninth tick leaves the rod, the runes and the stage as they were", async () => {
  const cast = (f) => send(f, { type: "widget_target", sourceWidgetId: spellWidget("lvl-1 enchant"), sourceSlot: -1, sourceItemId: -1,
    targetWidgetId: 149 << 16, targetSlot: slotOf(f, I.SILVTHRILL_ROD_2), targetItemId: I.SILVTHRILL_ROD_2 });
  const state = (f) => [h.stage(f), held(f, I.SILVTHRILL_ROD_2), held(f, I.SILVTHRILL_ROD_3), held(f, I.COSMIC_RUNE), xp(f, "MAGIC")];
  for (let wait = 0; wait < 9; wait++) await each(async (t) => {
    const f = actor(t, { stage: STAGE.ROD_MADE, at: [3493, 9630, 0], items: [I.SILVTHRILL_ROD_2, I.WATER_RUNE, I.COSMIC_RUNE] });
    level(f, "MAGIC", 6, 7);
    const before = state(f);
    await cast(f);
    assert.equal(h.stage(f), STAGE.ROD_ENCHANTED, "with the cast (t4563)");
    h.ticks(f, wait);
    boostEnds(f, "MAGIC", 6);
    h.ticks(f, 12);
    assert.deepEqual(state(f), before, `after ${wait}`);
    assert.equal(varbit(f, 12393), 0);
    level(f, "MAGIC", 6, 7);
    await cast(f);
    h.ticks(f, 12);
    assert.deepEqual(state(f).slice(0, 4), [STAGE.ROD_ENCHANTED, 0, 1, 0], "boosted again");
  });
});

/** The completion scroll on screen, Veliaf beside the player. */
async function scroll(t) {
  const f = await open(t, TALKS["the Rod of Ivandis"]);
  while (await goOn(f, []));
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), f.player.getInterfaceId()], [STAGE.COMPLETE, 153]);
  return f;
}
const DARKNESS = "So what now?";
test("the completion scroll: closed, Veliaf goes on; walked away from, he does not (docs/quest-completion.md)", async () => {
  const closes = { button: (f) => send(f, widget(153, 16)), Escape: (f) => send(f, { type: "interface_close" }) };
  for (const [name, close] of Object.entries(closes)) await each(async (t) => {
    const f = await scroll(t);
    await close(f);
    h.ticks(f, 2);
    assert.equal(h.shown(f)?.text, DARKNESS, name);
  });
  const leaves = {
    "a walk": (f) => send(f, { type: "move", worldX: at(f)[0] - 3, worldY: at(f)[1], modifierFlags: 0 }),
    "a move": (f) => { f.player.moveTo(new h.core.Location(3222, 3218, 0)); },
    "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  };
  for (const [name, leave] of Object.entries(leaves)) await each(async (t) => {
    const f = await scroll(t), before = f.said.length;
    await leave(f);
    h.ticks(f, 14);
    if (name === "a walk") assert.equal(f.player.getInterfaceId(), -1, "the walk closed it");
    assert.deepEqual(f.said.slice(before).map(({ text }) => text), [], name);
    await send(f, { type: "interface_close" });
    h.ticks(f, 2);
    assert.equal(h.shown(f), null, name);
  });
});
