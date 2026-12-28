// Fallen From Grace's items on the ground (Keenan's hat, the journal, the warning note): each player on the quest has their own,
// also after others have been there; and the notebook the rocks give back. Real players, packets, plugins, cache and map.
// From server/: node --test tests/fallen-from-grace-floor-items.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const HAT = [2556, 2198, 0], BESIDE_HAT = [2556, 2197, 0], NOTEBOOK = 5, HAT_FOUND = 6;
const JOURNAL = [2569, 8660, 0], NOTE = [2575, 8657, 0], CAVERN = [2573, 8640, 0], BASEMENT = [2574, 8657, 0], GOLEM_POWERED = 15;
let core, I;
before(async () => {
  h.key = "fallen_from_grace";
  await h.setup([[2556, 2198], [2572, 8658], [2601, 2249]], { definitions: true });
  core = h.core; I = core.ItemIdentifiers;
});
after(() => h.teardown());

const lying = (id, at) => core.World.getItems().filter((stack) => stack.getItem().getId() === id && !stack.isPendingRemoval()
  && stack.getPosition().equals(new core.Location(...at)));
const seen = (f, id, at) => lying(id, at).filter((stack) => core.ItemOnGroundManager.canSee(f.player, stack));
const names = (stacks) => stacks.map((stack) => stack.getOwner());
/** A player at the stage who logs in there. */
function visitor(t, stage, at, mode) {
  const f = h.actor(t, { stage, at });
  if (mode) h.PM.emitCustomEvent("ironman:set-mode", { player: f.player, mode });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.PM.updatePlayerZones(f.player);
  t.after(() => { for (const stack of core.ItemOnGroundManager.ownedBy(f.player.getUsername())) core.ItemOnGroundManager.deregister(stack); });
  return f;
}
function move(f, at) {
  f.player.setLocation(new core.Location(...at));
  h.PM.updatePlayerZones(f.player);
}
/** Through the cavern, which lays out the basement's items, and on into the basement. */
function descend(t, mode) {
  const f = visitor(t, GOLEM_POWERED, CAVERN, mode);
  move(f, BASEMENT);
  return f;
}
function pass(ticks) {
  for (let i = 0; i < ticks; i++) {
    core.World.processCycle++;
    core.ItemOnGroundManager.process();
  }
}

test("everybody on the trail finds the hat, also where another player's has lain for a while", async (t) => {
  const first = visitor(t, NOTEBOOK, BESIDE_HAT);
  assert.deepEqual(names(seen(first, I.LARGE_HAT, HAT)), [first.player.getUsername()]);
  pass(101);
  for (const mode of [null, "ironman"]) {
    const f = visitor(t, NOTEBOOK, BESIDE_HAT, mode);
    assert.deepEqual(names(seen(f, I.LARGE_HAT, HAT)), [f.player.getUsername()], mode ?? "ordinary");
    await h.dispatch(f, { type: "ground_item_action", itemId: I.LARGE_HAT, x: HAT[0], y: HAT[1], optionIndex: 3 });
    h.ticks(f, 4);
    assert.equal(h.stage(f), HAT_FOUND);
    for (const at of [[2650, 2199, 0], BESIDE_HAT]) move(f, at);
    assert.equal(seen(f, I.LARGE_HAT, HAT).length, 1, "one hat, however often they come back");
  }
  assert.deepEqual(names(seen(first, I.LARGE_HAT, HAT)), [first.player.getUsername()], "the first player still sees theirs");
});

test("the journal and the warning note in the basement likewise", async (t) => {
  const first = descend(t);
  assert.deepEqual([seen(first, I.WORN_JOURNAL, JOURNAL).length, seen(first, I.WARNING_NOTE_2, NOTE).length], [1, 1]);
  pass(101);
  for (const mode of [null, "ironman"]) {
    const f = descend(t, mode);
    assert.deepEqual([names(seen(f, I.WORN_JOURNAL, JOURNAL)), names(seen(f, I.WARNING_NOTE_2, NOTE))],
      [[f.player.getUsername()], [f.player.getUsername()]], mode ?? "ordinary");
    await h.dispatch(f, { type: "ground_item_action", itemId: I.WARNING_NOTE_2, x: NOTE[0], y: NOTE[1], option: "Take" });
    h.ticks(f, 4);
    assert.equal(f.player.getInventory().getAmount(I.WARNING_NOTE_2), 1);
  }
});

test("the journal can be read, and both lie there for a player who logs in there or comes down the cathedral's stairs", async (t) => {
  const both = (f) => [seen(f, I.WORN_JOURNAL, JOURNAL).length, seen(f, I.WARNING_NOTE_2, NOTE).length];
  const f = visitor(t, GOLEM_POWERED, BASEMENT);
  assert.deepEqual(both(f), [1, 1], "logged in there");
  await h.dispatch(f, { type: "ground_item_action", itemId: I.WORN_JOURNAL, x: JOURNAL[0], y: JOURNAL[1], optionIndex: 3 });
  h.ticks(f, 15);
  assert.match(f.messages.at(-1).text, /^Elessia's worn journal/);
  assert.deepEqual([both(f), f.player.getInventory().getAmount(I.WORN_JOURNAL)], [[1, 1], 0]);

  const down = h.actor(t, { stage: 16, at: [2540, 2214, 0] });
  t.after(() => { for (const stack of core.ItemOnGroundManager.ownedBy(down.player.getUsername())) core.ItemOnGroundManager.deregister(stack); });
  const stairs = [...core.MapObjects.mapObjects.values()].flat().find((object) => object.getId() === core.ObjectIdentifiers.STAIRCASE_272).getLocation();
  await h.clickObject(down, core.ObjectIdentifiers.STAIRCASE_272, [stairs.getX(), stairs.getY()]);
  assert.deepEqual([both(down), down.player.getLocation().getY()], [[1, 1], BASEMENT[1]], "came down the stairs");
});

test("the rocks by the monolith give a lost notebook back, during the quest and after it", async (t) => {
  const ROCKS = { id: 62371, x: 2601, y: 2249 };
  const amount = (f) => f.player.getInventory().getAmount(I.SCRAWLED_NOTEBOOK);
  const search = async (f) => {
    await h.dispatch(f, { type: "object_option", ...ROCKS, clickType: 1 });
    h.ticks(f, 4);
  };
  for (const done of [false, true]) {
    const f = h.actor(t, { stage: done ? h.quest().completionValue : NOTEBOOK, at: [2601, 2248, 0] });
    await search(f);
    assert.equal(amount(f), 1, done ? "after the quest" : "during it");
    await search(f);
    assert.equal(amount(f), 1, "one is enough");
  }
  const full = h.actor(t, { stage: NOTEBOOK, at: [2601, 2248, 0] });
  full.player.getInventory().add(new core.Item(I.BUCKET, 28), false);
  await search(full);
  assert.equal(amount(full), 0, "no room, no notebook");
  full.player.getInventory().deleteNumber(I.BUCKET, 1);
  await search(full);
  assert.equal(amount(full), 1, "and it is still there once there is room");
});
