// Run after `yarn build`: node --test tests/clockwork-toy-put-aside.test.cjs
// A clockwork toy still walking as its owner's things are put aside (the Gauntlet, Last Man Standing, the PvP Arena, Pete
// Kayer's Challenges) comes back with them, once, and so does a pet rock on a pressure pad. Every plugin, real clicks for
// the toy, the rock, the Gauntlet's entrance and the barrier, and real saves.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LOBSTER = 379;
const SWORD = 1319;
const PET_ROCK = 3695;
const FULL = 28;
const AT = { gauntlet: [3032, 6127, 1], lms: [3141, 3637, 1], arena: [3366, 3270, 0], pete: [3139, 3631, 0], pad: [2490, 10162, 0] };
let Toys, toy;

before(async () => {
  await h.setup(Object.values(AT));
  Toys = require("../plugins/skills/construction/ClockworkToys.Construction");
  toy = Object.fromEntries(["soldier", "doll", "mouse"].map((kind) => [kind, Toys.TOYS.find((each) => each.kind === kind)]));
});
after(() => h.teardown());

const lms = (unit) => require(`../plugins/minigames/lms/${unit}.LastManStanding`);
const gauntlet = (unit) => require(`../plugins/minigames/gauntlet/${unit}.Gauntlet`);
const duel = (unit) => require(`../plugins/minigames/duelarena/${unit}.DuelArena`);
const pete = () => require("../plugins/minigames/petekayer/Session.PeteKayer");

const listed = (container) => container.getValidItems().map((item) => `${item.getId()}x${item.getAmount()}`).sort();
const carried = (f) => listed(f.player.getInventory());
const walking = (f) => [...Toys.released.values()].filter((entry) => entry.owner === f.player);
const onFloor = (f) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername()).map((item) => item.getItem().getId());
const banked = (f, id) => Array.from({ length: h.core.Bank.TOTAL_BANK_TABS }, (_, tab) => f.player.getBank(tab)?.getAmount(id) ?? 0).reduce((a, b) => a + b);
const own = (...kinds) => [`${LOBSTER}x1`, `${SWORD}x1`, ...kinds.map((kind) => `${toy[kind].unwoundId}x1`)].sort();
const saved = (f) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  return PlayerSave.fromPlayer(f.player).getInventory().filter((item) => item.getId() > 0).map((item) => `${item.getId()}x${item.getAmount()}`).sort();
};

function actor(t, at, kinds = ["soldier"]) {
  const f = h.actor(t, { at, done: ["song_of_the_elves"], items: [LOBSTER, SWORD, ...kinds.map((kind) => toy[kind].woundId)] });
  f.player.setAttribute(lms("Common").ATTRIBUTES.tutorial, true);
  f.player.setAttribute(gauntlet("Lobby").ATTR_SPOKEN_TO_BRYN, true);
  h.tick(f);
  f.player.needsPlacement = false;
  return f;
}

async function clickItem(f, itemId, option) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot, itemId, option }]);
  f.connection.processTurnPackets();
}

/** Releases each wound toy by a click; it then walks for as long as the test does. */
async function release(f, kinds = ["soldier"]) {
  for (const kind of kinds) await clickItem(f, toy[kind].woundId, "Release");
  assert.equal(walking(f).length, kinds.length, "released");
  for (const { task } of walking(f)) task.lasts = Infinity;
  h.tick(f);
  assert.deepEqual(carried(f), own());
}

/** Ticks until `done`, with the time a real save takes. */
async function until(f, done, what) {
  for (let i = 0; i < 100 && !done(); i++) {
    h.tick(f);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.ok(done(), what);
}

const clickObject = (f, id, x, y) => {
  f.player.needsPlacement = false;
  return f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
};
const barrier = (f) => clickObject(f, lms("Common").locId("br_casual_entrance"), 3141, 3638);

function game(...fs) {
  const { Game } = lms("Match");
  const match = new Game(fs.map((f) => f.player), lms("Common").data.modes.find((mode) => mode.key === "casual"));
  match.start();
  return match;
}

/** Each place: in with the toy walking, and the way out again. */
const PLACES = {
  "the Gauntlet": { at: AT.gauntlet, async enter(f) {
    await clickObject(f, h.core.ObjectDefinition.forPlayer(37340, f.player).id, 3032, 6128);
    await until(f, () => gauntlet("RunState").runInside(f.player), "in the maze");
    return async () => {
      gauntlet("RunState").runOf(f.player).end("exit", { fade: false });
      await until(f, () => !gauntlet("Equipment").has(f.player), "stored items back");
    };
  } },
  "Last Man Standing's waiting area": { at: AT.lms, async enter(f) {
    await barrier(f);
    await until(f, () => lms("Stash").stashed(f.player), "waiting");
    return async () => {
      await barrier(f);
      h.ticks(f, 3);
      await h.choose(f, "Yes.");
      h.ticks(f, 2);
    };
  } },
  "a game of Last Man Standing": { at: AT.lms, async enter(f, t) {
    const match = game(f, actor(t, AT.lms, []));
    return () => match.forfeit(f.player);
  } },
  "a PvP Arena duel": { at: AT.arena, async enter(f, t) {
    const fight = duel("Battle").start([f.player, actor(t, AT.arena, []).player], 1);
    return () => fight.forfeit(f.player);
  } },
  "Pete Kayer's Challenges": { at: AT.pete, async enter(f) {
    const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
    assert.ok(pete().start(f.player, Common.row(Common.menuRows()[0]), () => {}));
    return () => pete().end(f.player);
  } },
};

for (const [name, { at, enter }] of Object.entries(PLACES)) {
  test(`${name}: the toy comes back with its owner's things`, async (t) => {
    const f = actor(t, at);
    await release(f);
    const leave = await enter(f, t);
    h.ticks(f, 3);
    assert.equal(walking(f).length, 0);
    assert.ok(!carried(f).includes(`${toy.soldier.unwoundId}x1`), "not among what they play with");
    await leave();
    h.ticks(f, 3);
    assert.deepEqual(carried(f), own("soldier"));
    assert.deepEqual(onFloor(f), []);
  });
}

test("Last Man Standing: a toy released while waiting is kept through the game", async (t) => {
  const fs = [actor(t, AT.lms, []), actor(t, AT.lms, [])];
  for (const f of fs) await PLACES["Last Man Standing's waiting area"].enter(f);
  const [f] = fs;
  f.player.getInventory().adds(toy.soldier.woundId, 1);
  f.player.getInventory().adds(LOBSTER, 1);
  f.player.getInventory().adds(SWORD, 1);
  await release(f);
  const match = game(...fs);
  h.ticks(f, 3);
  match.forfeit(f.player);
  h.ticks(f, 3);
  assert.deepEqual(carried(f), [...own(), ...own("soldier")].sort());
});

const IN = PLACES["the Gauntlet"].enter;

test("three toys at once all come back", async (t) => {
  const kinds = ["soldier", "doll", "mouse"];
  const f = actor(t, AT.gauntlet, kinds);
  await release(f, kinds);
  const leave = await IN(f);
  await leave();
  assert.deepEqual(carried(f), own(...kinds));
});

for (const [name, { at, enter }] of Object.entries(PLACES)) {
  for (const [mode, where] of [["none", "goes to the bank"], ["ultimate", "lies outside for an Ultimate Ironman"]]) {
    test(`${name}, with a full inventory: the toy ${where}`, async (t) => {
      const f = actor(t, at);
      if (mode !== "none") require("../plugins/modes/ironman/Common.Ironman").setMode(f.player, mode);
      await release(f);
      while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().adds(LOBSTER, 1);
      const leave = await enter(f, t);
      const id = toy.soldier.unwoundId;
      assert.deepEqual([banked(f, id), onFloor(f)], mode === "none" ? [1, []] : [0, [id]]);
      await leave();
      h.ticks(f, 3);
      assert.deepEqual([f.player.getInventory().getAmount(LOBSTER), f.player.getInventory().getAmount(SWORD)], [FULL - 1, 1]);
    });
  }
}

for (const [name, { at, enter }] of Object.entries(PLACES)) {
  test(`${name}: a pet rock on a pressure pad is in a save made there, and comes back`, async (t) => {
    const { rocks } = require("../plugins/areas/WaterbirthPressureDoors.plugin")._test;
    const mine = [...own(), `${PET_ROCK}x1`].sort();
    const f = actor(t, AT.pad, []);
    f.player.getInventory().adds(PET_ROCK, 1);
    await clickItem(f, PET_ROCK, "Drop");
    assert.deepEqual([rocks.size, carried(f)], [1, own()], "on the pad");
    f.player.setLocation(new h.core.Location(...at));
    h.tick(f);
    const leave = await enter(f, t);
    assert.deepEqual([rocks.size, saved(f)], [0, mine]);
    await leave();
    h.ticks(f, 3);
    assert.deepEqual(carried(f), mine);
  });
}

test("a save made in the Gauntlet, and a logout there, hold the toy once", async (t) => {
  const f = actor(t, AT.gauntlet);
  await release(f);
  assert.deepEqual(saved(f), own("soldier"), "as it walks");
  await IN(f);
  assert.deepEqual(saved(f), own("soldier"));
  f.player.onLogout();
  assert.deepEqual(saved(f), own("soldier"));
  assert.deepEqual([walking(f).length, onFloor(f)], [0, []]);
});

test("a toy that has stopped stays where it lies, and one whose owner dies walks on and stops for them", async (t) => {
  const id = toy.soldier.unwoundId;
  const f = actor(t, AT.gauntlet);
  await release(f);
  walking(f)[0].task.lasts = 0;
  h.ticks(f, 3);
  assert.deepEqual(onFloor(f), [id]);
  const leave = await IN(f);
  assert.deepEqual(onFloor(f), [id]);
  await leave();
  assert.deepEqual(carried(f), own());

  const dying = actor(t, [3222, 3218, 0]);
  await release(dying);
  dying.player.setHitpoints(0);
  dying.player.appendDeath();
  h.ticks(dying, 10);
  assert.ok(dying.player.getHitpoints() > 0, "respawned");
  const [entry] = walking(dying);
  const all = () => [walking(dying).length, onFloor(dying).filter((each) => each === id).length, dying.player.getInventory().getAmount(id)];
  if (entry) {
    entry.task.lasts = 0;
    h.ticks(dying, 3);
  }
  assert.equal(all().reduce((a, b) => a + b), 1, "once");
});
