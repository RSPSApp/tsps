// Run after `yarn build`: node --test tests/minigame-full-pack.test.cjs
//
// What four minigames hand over to a player with no room for it: the Volcanic Mine's vessel, the Hallowed Sepulchre's
// first shards, Pest Control's coins and the Fight Pits' Tokkul. Real plugins, cache, Player, clicks and zones.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SHARK = 385;
const FULL = Array(28).fill(SHARK);
const NO_ROOM = "You don't have enough inventory space.";

before(() => h.setup([[3816, 3808], [2400, 5982], [2656, 2592], [2657, 2639], [2399, 5167]]));
after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const heard = (f, text) => f.messages.filter((m) => m.text === text).length;
const said = (f, text) => f.said.filter((s) => s.text === text);
/** The player's own stacks of an item on the ground, as [amount, x, y, can they pick it up]. */
const ground = (f, id) => h.core.ItemOnGroundManager.ownedBy(f.player.getUsername())
  .filter((g) => g.getItem().getId() === id)
  .map((g) => [g.getItem().getAmount(), g.getPosition().getX(), g.getPosition().getY(), h.core.ItemOnGroundManager.canInteract(f.player, g)]);

const ENTRANCE = 31031;
const ENTRANCE_TILE = [3813, 3807];
const VESSEL = 21539;
const { attributes: MINE } = require("../plugins/minigames/data/volcanic-mine.json");
const Mine = require("../plugins/minigames/volcanicmine/Game.VolcanicMine");

for (const [name, paid] of [["one visit", MINE.paid], ["permanent access", MINE.permanent]]) {
  test(`Volcanic Mine, ${name} paid: a full pack is refused at the entrance, and the visit is not spent`, async (t) => {
    const f = h.actor(t, { at: [3816, 3808, 0], items: FULL, done: [], attributes: { [paid]: true } });
    f.player.getSkillManager().setMaxLevels(h.core.Skill.MINING, 50);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.MINING, 50, false);
    await h.clickObject(f, ENTRANCE, ENTRANCE_TILE);
    assert.equal(heard(f, NO_ROOM), 1);
    assert.equal(Mine.gameOf(f.player), null);
    assert.equal(Mine.current, null, "no lobby was opened for them");
    assert.equal(f.player.getAttribute(paid), true);

    f.player.getInventory().delete(SHARK, 1);
    await h.clickObject(f, ENTRANCE, ENTRANCE_TILE);
    assert.ok(Mine.gameOf(f.player), "one free slot is enough");
    assert.equal(amount(f, VESSEL), 1);
    assert.equal(f.player.getAttribute(MINE.paid) === true, false, "a single visit is spent now");
    Mine.current.end();
  });
}

const STRANGER = 9639;
const SHARD = 24709;
const SHARD_LINE = "The Mysterious Stranger hands you some strange crystal shards.";

test("Hallowed Sepulchre: with a full pack the first shards wait for the next talk, and come once", async (t) => {
  const f = h.actor(t, { at: [2400, 5982, 0], items: FULL, done: [] });
  const stranger = h.spawn(f, STRANGER, [2401, 5982, 0]);
  await h.converse(f, () => h.talk(f, stranger));
  assert.equal(heard(f, NO_ROOM), 1);
  assert.equal(said(f, SHARD_LINE).length, 0, "nothing was handed over, so he doesn't say so");
  assert.equal(f.player.getAttribute("hallowed:tutorial"), true, "the tutorial itself is done");
  assert.deepEqual(ground(f, SHARD), []);

  f.player.getInventory().delete(SHARK, 1);
  await h.converse(f, () => h.talk(f, stranger));
  assert.equal(amount(f, SHARD), 5);
  assert.equal(said(f, SHARD_LINE).length, 1);
  await h.converse(f, () => h.talk(f, stranger));
  assert.equal(amount(f, SHARD), 5, "only the first time");
});

const PestControl = require("../plugins/minigames/PestControl.plugin");

function winPestControl(f) {
  const boat = PestControl._test.BOATS[0];
  const match = new PestControl._test.PestControlMatch(boat, [f.player], () => {});
  match.players.get(f.player).activity = 50;
  h.tick(f);
  match.finish(true, "All four portals have been destroyed!");
  h.tick(f);
  return boat.returnLocation;
}

test("Pest Control: a winner with a full pack finds the coins under them on the jetty", (t) => {
  const COINS = h.core.ItemIdentifiers.COINS;
  const f = h.actor(t, { at: [2657, 2639, 0], items: FULL, done: [] });
  const jetty = winPestControl(f);
  const coins = f.player.getSkillManager().getCombatLevel() * 10;
  assert.deepEqual(at(f), [jetty.getX(), jetty.getY(), jetty.getZ()]);
  assert.deepEqual(ground(f, COINS), [[coins, jetty.getX(), jetty.getY(), true]]);
});

test("Pest Control: with room, or coins already carried, they go in the pack", (t) => {
  const COINS = h.core.ItemIdentifiers.COINS;
  for (const items of [FULL.slice(1), [...FULL.slice(1), COINS]]) {
    const f = h.actor(t, { at: [2657, 2639, 0], items, done: [] });
    const before = amount(f, COINS);
    winPestControl(f);
    assert.equal(amount(f, COINS), before + f.player.getSkillManager().getCombatLevel() * 10);
    assert.deepEqual(ground(f, COINS), []);
  }
});

const FightPits = require("../plugins/minigames/TzhaarFightPits.plugin");
const ARENA_DOOR = 11845;
const ARENA_DOOR_TILE = [2399, 5168];
const WIN_LINE = "Well done you were the last person in the pit and won that fight! The next round will start soon, wait for my signal before fighting.";
const TOKKUL_LINE = "Well done in the pit, here take TokKul as reward.";
const LOSER_COMBAT = 3;

/** One round between two players who wait for it; the first wins as the second falls to 0 hitpoints. */
function winFightPits(t, items) {
  const f = h.actor(t, { at: [2399, 5170, 0], items, done: [] });
  const loser = h.actor(t, { at: [2400, 5170, 0], done: [] });
  const pass = () => {
    for (const actor of [f, loser]) {
      h.tick(actor);
      h.PM.emitPlayerProcess({ player: actor.player });
    }
  };
  const { state } = FightPits._test;
  for (let i = 0; i < 60 && state.phase !== "active"; i++) pass();
  assert.equal(state.phase, "active");
  pass();
  assert.equal(loser.player.getSkillManager().getCombatLevel(), LOSER_COMBAT);
  loser.player.getSkillManager().setCurrentLevel(h.core.Skill.HITPOINTS, 0, false);
  for (let i = 0; i < 3 && state.phase === "active"; i++) pass();
  assert.notEqual(state.phase, "active");
  assert.equal(state.champion, f.player.getDisplayName());
  h.tick(f);
  return f;
}

/** Through the arena's door, from wherever the round left them. */
async function walkOut(f) {
  await h.dispatch(f, { type: "object_option", id: ARENA_DOOR, x: ARENA_DOOR_TILE[0], y: ARENA_DOOR_TILE[1], clickType: 1 });
  for (let i = 0; i < 100 && at(f)[1] < ARENA_DOOR_TILE[1]; i++) h.tick(f);
  h.ticks(f, 2);
}

test("Fight Pits: the Tokkul comes at the waiting room, as recorded, and once", async (t) => {
  const { TOKKUL } = h.core.ItemIdentifiers;
  const f = winFightPits(t, []);
  assert.equal(said(f, WIN_LINE).length, 1);
  assert.equal(amount(f, TOKKUL), 0, "not while the champion is still in the arena");
  await walkOut(f);
  assert.equal(amount(f, TOKKUL), LOSER_COMBAT);
  assert.equal(said(f, TOKKUL_LINE).length, 1);
  f.player.moveTo(new h.core.Location(2399, 5177, 0));
  h.tick(f);
  f.player.moveTo(new h.core.Location(2399, 5170, 0));
  h.tick(f);
  assert.equal(amount(f, TOKKUL), LOSER_COMBAT, "walking in again pays nothing");
});

test("Fight Pits: a champion with a full pack finds the Tokkul under them in the waiting room", async (t) => {
  const { TOKKUL } = h.core.ItemIdentifiers;
  const f = winFightPits(t, FULL);
  await walkOut(f);
  const [x, y] = at(f);
  assert.deepEqual(ground(f, TOKKUL), [[LOSER_COMBAT, x, y, true]]);
  assert.equal(said(f, TOKKUL_LINE).length, 1);
});

test("Fight Pits: Tokkul not collected yet is saved, and is there after a logout or a restart in the arena", (t) => {
  const { TOKKUL } = h.core.ItemIdentifiers;
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const f = winFightPits(t, []);
  assert.equal(amount(f, TOKKUL), 0);
  const save = PlayerSave.fromPlayer(f.player);
  const back = h.actor(t, { at: [2399, 5170, 0], done: [] });
  save.applyToPlayer(back.player);
  back.player.setLocation(new h.core.Location(2399, 5170, 0)); // Where a logout in the arena leaves them.
  h.tick(back);
  assert.equal(amount(back, TOKKUL), LOSER_COMBAT);
});
