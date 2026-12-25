// Run after `yarn build`: node --test tests/temple-of-ikov-hand-outs.test.cjs
//
// The two pendants of Temple of Ikov: given again only to a player who has none anywhere, and never lost to a full pack.
// Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const SIDE = "quest.temple_of_ikov.side", AT_THE_INN = [2574, 3322, 0], AT_THE_HOUSE = [3122, 3484, 0], BY_THE_STAFF = [2638, 9899, 0];
const [INN_LUCIEN, HOUSE_LUCIEN, GUARDIAN] = [13645, 13644, 3446];
let core, I;
const graves = new WeakMap();

before(async () => {
  h.key = "temple_of_ikov";
  await h.setup([AT_THE_INN, AT_THE_HOUSE, BY_THE_STAFF], { definitions: true });
  ({ core } = h);
  I = core.ItemIdentifiers;
  h.PM.createApi("TempleOfIkovHandOutsTest").onCustomEvent("gravestones:state", (event) => { event.grave = graves.get(event.player) ?? event.grave; });
});
after(h.teardown);

/** Hand-out -> [item, whom, where, how the player comes, the picks, the stage it ends on]. */
const HAND_OUTS = {
  "Lucien at the inn": ["PENDANT_OF_LUCIEN", INN_LUCIEN, AT_THE_INN, { stage: 10 }, [], 10],
  "Lucien at his house": ["PENDANT_OF_LUCIEN", HOUSE_LUCIEN, AT_THE_HOUSE, { stage: 20 }, [], 20],
  "Lucien after the quest": ["PENDANT_OF_LUCIEN", HOUSE_LUCIEN, AT_THE_HOUSE, { stage: 80, attributes: { [SIDE]: 2 } }, [], 80],
  "a Guardian, helped": ["ARMADYL_PENDANT", GUARDIAN, BY_THE_STAFF, { stage: 60 },
    ["I seek the Staff of Armadyl.", "Lucien will give me a grand reward for it!", "You're right, it's time for my yearly bath.", "Ok! I'll help!"], 70],
  "a Guardian, still helped": ["ARMADYL_PENDANT", GUARDIAN, BY_THE_STAFF, { stage: 70, attributes: { [SIDE]: 1 } }, [], 70],
  "a Guardian after the quest": ["ARMADYL_PENDANT", GUARDIAN, BY_THE_STAFF, { stage: 80, attributes: { [SIDE]: 1 } }, ["Can I have another pendant?"], 80],
};
const PLACES = {
  "in the bank": (f, item) => f.player.getBank(0).add(item, false),
  "on the ground": (f, item) => core.ItemOnGroundManager.registerLocation(f.player, item, f.player.getLocation().clone()),
  "in their grave": (f, item) => graves.set(f.player, { items: [{ id: item.getId(), amount: 1 }] }),
  worn: (f, item) => f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, item),
};

function actor(t, at, setup) {
  const f = h.actor(t, { at: [at[0], at[1] + 1, 0], done: [], ...setup });
  t.after(() => { for (const item of onGround(f)) core.ItemOnGroundManager.deregister(item); });
  return f;
}
const onGround = (f) => core.ItemOnGroundManager.ownedBy(f.player.getUsername());
const carried = (f, id) => f.player.getInventory().getAmount(id);

for (const [name, [item, whom, at, setup, picks, ends]] of Object.entries(HAND_OUTS)) {
  test(`${name}: the pendant into the pack, or on the floor when it is full`, async (t) => {
    for (const full of [false, true]) {
      const f = actor(t, at, setup);
      if (full) for (let i = 0; i < 28; i++) f.player.getInventory().add(new core.Item(I.BUCKET, 1), false);
      await h.converse(f, () => h.talk(f, h.spawn(f, whom, at)), [...picks]);
      assert.deepEqual([carried(f, I[item]), onGround(f).map((ground) => ground.getItem().getId()), h.stage(f)], full ? [0, [I[item]], ends] : [1, [], ends]);
    }
  });

  test(`${name}: no second pendant for one that is banked, dropped, in a grave or worn`, async (t) => {
    for (const [where, put] of Object.entries(PLACES)) {
      if (where === "worn" && whom === GUARDIAN && ends === 60) continue;
      const f = actor(t, at, setup);
      put(f, new core.Item(I[item], 1));
      const ground = onGround(f).length;
      await h.converse(f, () => h.talk(f, h.spawn(f, whom, at)), [...picks]);
      assert.deepEqual([carried(f, I[item]), onGround(f).length], [0, ground], where);
    }
  });
}

test("the start: a pack that fills while Lucien talks still leaves them the pendant", async (t) => {
  const f = actor(t, AT_THE_INN, { stage: 0 });
  await h.converse(f, () => h.talk(f, h.spawn(f, INN_LUCIEN, AT_THE_INN)), ["What's the reward?!"]);
  for (let i = 0; i < 28; i++) f.player.getInventory().add(new core.Item(I.BUCKET, 1), false);
  await h.choose(f, "Yes.");
  await h.converse(f, async () => {});
  assert.deepEqual([h.stage(f), onGround(f).map((ground) => ground.getItem().getId())], [10, [I.PENDANT_OF_LUCIEN]]);
});

test("the staff: one of their own on the floor can be picked up again, and keeps them from the one on the table", async (t) => {
  const f = actor(t, [2638, 9906, 0], { stage: 60, attributes: { [SIDE]: 2 } }), staff = () => new core.Item(I.STAFF_OF_ARMADYL, 1);
  PLACES["on the ground"](f, staff());
  const { ItemOnGround, State } = require("../dist/game/entity/impl/grounditem/ItemOnGround");
  const world = new ItemOnGround(State.SEEN_BY_EVERYONE, null, new core.Location(2638, 9906, 0), staff(), false, 100, null, true);
  const take = (groundItem) => {
    const event = { player: f.player, groundItem, itemId: I.STAFF_OF_ARMADYL, source: "pickup", allow: true };
    h.PM.emitCustomEvent("ground-items:take", event);
    return event.allow;
  };
  assert.deepEqual([take(onGround(f)[0]), take(world)], [true, false]);
  assert.equal(f.messages.at(-1).text, "I already have the staff.");
});
