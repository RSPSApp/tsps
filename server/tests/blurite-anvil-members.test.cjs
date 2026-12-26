// Run after `yarn build`: node --test tests/blurite-anvil-members.test.cjs
// Wiki: Blurite bolts (unf) and Blurite limbs are members' items, and of the ore "only members can smith it". An anvil's
// Smith made both on a free world, though a furnace and Superheat Item refuse the bar there. Real packets and plugins:
// Smith on Varrock's west anvil with only blurite in the pack, then the menu's own choice.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ANVIL = { id: 2097, tile: [3188, 3424], beside: [3187, 3425, 0] };
const REFUSED = "You need to be on a members' world to make that.";
let core, I;

before(async () => {
  await h.setup([ANVIL.tile]);
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const xp = (f) => f.player.getSkillManager().getExperience(core.Skill.SMITHING);

/** Clicks Smith and picks choice `at` of the menu, one of it; returns what the menu offered. */
async function smith(t, at, { members, done = ["the_knights_sword"] }) {
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => members);
  const f = h.actor(t, { at: ANVIL.beside, done });
  f.player.getSkillManager().setMaxLevels(core.Skill.SMITHING, 60);
  f.player.getSkillManager().setCurrentLevel(core.Skill.SMITHING, 60, false);
  f.player.getInventory().adds(I.HAMMER, 1);
  f.player.getInventory().adds(I.BLURITE_BAR, 2);
  h.ticks(f, 2);
  f.messages.length = 0;
  f.before = xp(f);
  await f.connection.dispatch([{ type: "object_option", id: ANVIL.id, x: ANVIL.tile[0], y: ANVIL.tile[1], clickType: 1 }]);
  h.ticks(f, 3);
  f.offered = f.player.getCreationMenu()?.getItems();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | (15 + at), childIndex: 1 }]);
  h.ticks(f, 12);
  return f;
}

for (const [at, name, item, amount] of [[0, "bolts", "BLURITE_BOLTS_UNF_", 10], [1, "limbs", "BLURITE_LIMBS", 1]]) {
  test(`a free world refuses blurite ${name}, with nothing used`, async (t) => {
    const f = await smith(t, at, { members: false });
    assert.deepEqual(f.offered, [I.BLURITE_BOLTS_UNF_, I.BLURITE_LIMBS]);
    assert.deepEqual([count(f, I[item]), count(f, I.BLURITE_BAR), xp(f) - f.before], [0, 2, 0]);
    assert.deepEqual(f.messages.map((m) => m.text), [REFUSED]);
  });

  test(`a members world makes blurite ${name}`, async (t) => {
    const f = await smith(t, at, { members: true });
    assert.deepEqual([count(f, I[item]), count(f, I.BLURITE_BAR), xp(f) - f.before], [amount, 1, 17], "17.5, read as a whole number");
    assert.ok(!f.messages.some((m) => m.text === REFUSED));
  });
}

test("a members world still asks for The Knight's Sword", async (t) => {
  const f = await smith(t, 0, { members: true, done: [] });
  assert.deepEqual([count(f, I.BLURITE_BOLTS_UNF_), count(f, I.BLURITE_BAR)], [0, 2]);
  assert.deepEqual(f.messages.map((m) => m.text), ["You need to complete The Knight's Sword to make that."]);
});
