// Fallen From Grace: the basement chest hands out its book and core again whatever the bag holds,
// and the crevice leads somewhere with a way on. Real player, packets, plugins, cache and map.
// From server/: node --test tests/fallen-from-grace-dead-ends.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const GOLEM_POWERED = 15, CHEST = [2567, 8660], CREVICE = [2573, 8654];
const UNLOCKED = { "quest.fallen_from_grace.flags": 1 << 5 };
let core, I, O;
before(async () => {
  h.key = "fallen_from_grace";
  await h.setup([[2572, 8658], [2573, 8640]], { definitions: true });
  core = h.core; I = core.ItemIdentifiers; O = core.ObjectIdentifiers;
});
after(() => h.teardown());

/** Searches the already unlocked chest with `free` slots left and `have` in the bag. */
async function search(t, free, have = []) {
  const f = h.actor(t, { stage: GOLEM_POWERED, at: [2567, 8659, 0], attributes: UNLOCKED, items: have });
  const fill = 28 - have.length - free;
  if (fill > 0) f.player.getInventory().add(new core.Item(I.BUCKET, fill), false);
  const said = await h.converse(f, () => h.clickObject(f, O.CHEST_317, CHEST));
  const amount = (id) => f.player.getInventory().getAmount(id);
  return { f, said: said.join("\n"), got: [amount(I.ANCIENT_SUNSTONE_CORE), amount(I.GOLEM_PRIMER)] };
}

test("with room and neither item, searching again gives both", async (t) => {
  for (const free of [2, 28]) {
    const { said, got } = await search(t, free);
    assert.match(said, /You find a book and an old sunstone core/, `${free} free`);
    assert.deepEqual(got, [1, 1], `${free} free`);
  }
});

test("a full bag with something left to take is told so, and nothing is given", async (t) => {
  for (const have of [[], [I.GOLEM_PRIMER], [I.ANCIENT_SUNSTONE_CORE]]) {
    const { said, got } = await search(t, 0, have);
    assert.match(said, /you have no space to take them/, `holding ${have}`);
    assert.doesNotMatch(said, /note/, `holding ${have}`);
    assert.deepEqual(got, [have.includes(I.ANCIENT_SUNSTONE_CORE) ? 1 : 0, have.includes(I.GOLEM_PRIMER) ? 1 : 0]);
  }
});

test("the other searches keep their own lines", async (t) => {
  assert.match((await search(t, 1)).said, /something else in it as well/);
  assert.match((await search(t, 2, [I.ANCIENT_SUNSTONE_CORE])).said, /You find a book about golems/);
  assert.match((await search(t, 2, [I.GOLEM_PRIMER])).said, /You find an old sunstone core/);
  for (const free of [0, 2]) {
    assert.match((await search(t, free, [I.ANCIENT_SUNSTONE_CORE, I.GOLEM_PRIMER])).said, /nothing in the chest for you to take/, `${free} free`);
  }
});

test("the crevice takes the player past the golem, not into the rock, and back again", async (t) => {
  const f = h.actor(t, { stage: GOLEM_POWERED, at: [2573, 8656, 0] });
  t.after(() => { for (const stack of core.ItemOnGroundManager.ownedBy(f.player.getUsername())) core.ItemOnGroundManager.deregister(stack); });
  await h.clickObject(f, O.CREVICE_57, CREVICE);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [2573, 8649], "the golem's cavern side");
  const north = new core.Location(2573, 8648, 0);
  assert.equal(core.RegionManager.canMovestart(at, north, 1, 1, null), true, "and can walk on from there");

  await h.clickObject(f, O.CREVICE_57, CREVICE);
  const back = f.player.getLocation();
  assert.deepEqual([back.getX(), back.getY()], [2573, 8655], "back on the basement side");
  assert.doesNotMatch(f.messages.map((m) => m.text).join("\n"), /can't reach/);
});
