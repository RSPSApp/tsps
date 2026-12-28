// Run after `yarn build`: node --test tests/quest-item-teleports.test.cjs
// Quest items that teleport (Song of the Elves' enchanted crystal seed, While Guthix Sleeps' strange teleorb) are
// teleports like any other: the same cast, landing and rules. Real Player, plugins and map; the option is a packet.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SEED = 23810, ORB = 29535, LAW = 563, DEATH = 560, ROBES = [29566, 29568, 29570];
const FIGURE = 8897, VALLEY = "quest.song_of_the_elves.valley-figure";

const ITEMS = {
  "the crystal seed": {
    key: "song_of_the_elves", stage: 120, id: SEED, option: "Rub", at: [2349, 3170, 0], to: [3050, 4484, 0],
  },
  "the strange teleorb": {
    key: "while_guthix_sleeps", stage: 630, id: ORB, option: "Activate", at: [4137, 4849, 2], to: [2927, 3803, 0],
    items: [LAW, DEATH],
    with: (f) => ROBES.forEach((id) => f.player.getEquipment().setItem(h.core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new h.core.Item(id, 1))),
  },
};

before(async () => { await h.setup([[2349, 3170], [3050, 4484], [4137, 4849], [2927, 3803], [3100, 3750]], { definitions: true }); });
after(() => h.teardown());

function holder(t, name, at) {
  const item = ITEMS[name];
  h.key = item.key;
  const f = h.actor(t, { stage: item.stage, items: [item.id, ...(item.items ?? [])], at: at ?? item.at, done: [] });
  item.with?.(f);
  h.ticks(f, 2);
  return f;
}
/** The option as the client sends it, and the tick that answers it. */
async function use(f, name) {
  const { id, option } = ITEMS[name];
  const slot = f.player.getInventory().getSlotForItemId(id);
  f.messages.length = f.animations.length = 0;
  await f.connection.dispatch([{ type: "inventory_action", itemId: id, slot, widgetId: 149 << 16, option, optionIndex: 1 }]);
  h.tick(f);
}
const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const amounts = (f, name) => [ITEMS[name].id, ...(ITEMS[name].items ?? [])].map((id) => f.player.getInventory().getAmount(id));

for (const [name, item] of Object.entries(ITEMS)) {
  test(`${name}: the cast, then the landing three ticks on`, async (t) => {
    const f = holder(t, name);
    await use(f, name);
    assert.deepEqual(f.animations.map((a) => a.id), [714]);
    h.ticks(f, 2);
    assert.deepEqual(where(f), item.at);
    h.ticks(f, 1);
    assert.deepEqual(where(f), item.to);
    assert.deepEqual(amounts(f, name), [1, ...(item.items ?? []).map(() => 0)], "the item stays, its runes are used");
    assert.deepEqual(f.messages.filter((m) => !/music track/.test(m.text)), []);
    assert.equal(h.shown(f), null);
  });

  test(`${name} goes by the standard teleport's rules`, async (t) => {
    const rules = {
      place: (f) => { keeps = f.player; },
      held: (f) => f.player.getMovementQueue().setBlockMovement(true),
      fallen: (f) => f.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 0, true),
      teleporting: (f) => f.player.setTeleporting(true),
    };
    t.after(() => { keeps = null; });
    for (const [rule, given] of Object.entries(rules)) {
      const f = holder(t, name);
      const held = amounts(f, name);
      given(f);
      await use(f, name);
      h.ticks(f, 3);
      assert.deepEqual(where(f), item.at, rule);
      assert.deepEqual(amounts(f, name), held, rule);
    }
  });
}
/** The player whom some content's own rule keeps where they are. */
let keeps = null;
before(() => h.PM.createApi("QuestItemTeleportsKeep").onCustomEvent("teleport:can-start", (r) => { if (r.player === keeps) r.allow = false; }));

test("the crystal seed goes by the standard teleport's Wilderness rules", async (t) => {
  for (const [at, given, line] of [
    [[3100, 3750, 0], () => {}, /You must be below level 20 of Wilderness/],
    [[3100, 3560, 0], (f) => f.player.getCombat().getTeleblockTimer().start(100), /[Tt]eleport ?[Bb]lock|[Tt]eleblock/],
  ]) {
    const f = holder(t, "the crystal seed", at);
    given(f);
    await use(f, "the crystal seed");
    h.ticks(f, 3);
    assert.deepEqual(where(f), at);
    assert.match(f.messages.map((m) => m.text).join("|"), line);
  }
});

test("the Mysterious Figure waits to be talked to, also after a relog, and his talk ends in Lletya", async (t) => {
  const figure = () => [...h.core.World.getNpcs()].filter((n) => n?.getId?.() === FIGURE && n.isRegistered?.());
  const first = holder(t, "the crystal seed");
  await use(first, "the crystal seed");
  h.ticks(first, 3);
  assert.deepEqual(figure().map((n) => [n.getLocation().getX(), n.getLocation().getY()]), [[3051, 4486]]);
  h.PM.emitPlayerLogout({ player: first.player, username: first.player.getUsername() });
  assert.deepEqual(figure(), [], "he goes with the player");

  const f = holder(t, "the crystal seed", [3050, 4484, 0]);
  f.player.setAttribute(VALLEY, first.player.getAttribute(VALLEY));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.tick(f);
  const [again] = figure();
  assert.ok(again, "he is there again");
  await h.talk(f, again);
  assert.equal(h.shown(f)?.text, "Look at this place... It's beautiful, is it not?");
  for (let i = 0; i < 40 && where(f)[1] > 4000; i++) {
    if (h.shown(f)?.who === "menu") await h.choose(f, "Beautiful.");
    else await h.continueLine(f);
  }
  assert.deepEqual(where(f), [2333, 3172, 0], "where Lord Amlodd's teleport lands (rsprox 236/911323 tick 4544)");
  await h.continueLine(f);

  // Found already: the seed still lands in the valley, with nobody there.
  await use(f, "the crystal seed");
  h.ticks(f, 3);
  assert.deepEqual(where(f), [3050, 4484, 0]);
  assert.deepEqual(figure(), []);
});
