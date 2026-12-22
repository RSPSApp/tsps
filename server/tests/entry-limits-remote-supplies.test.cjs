// Run after `npx tsc --build`: node --test tests/entry-limits-remote-supplies.test.cjs
//
// Places that limit what a player brings in keep that limit inside: the Grand Exchange, its
// Collection Box, ::shops and presets stay shut there and open again outside. Real plugins, cache,
// Player and commands.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GE = 465;
const GE_COLLECT = 402;
const OUTSIDE = [3165, 3487, 0];
const MOS = [3811, 3021, 0];

before(() => h.setup([
  [3165, 3487], [2834, 3335], [2822, 9774], [3050, 4976], [3811, 3021], [3800, 2970], [2400, 9520], [2425, 9520],
  [2400, 3100], [2442, 3090], [2671, 10098], [2634, 3662], [2555, 9844], [3191, 9758], [2526, 9809],
]));
after(() => h.teardown());

const command = (f, name) => h.PM.emitCommand({ player: f.player, command: name, raw: name, base: name, parts: [name], handled: false });

/** Which of the four open where the player stands. */
function opens(f) {
  const { player } = f;
  const open = [];
  const clear = () => {
    player.getPacketSender().sendInterfaceRemoval();
    player.needsPlacement = false;
  };
  clear();
  command(f, "ge");
  if (player.getInterfaceId() === GE) open.push("exchange");
  clear();
  command(f, "gecollect");
  if (player.getInterfaceId() === GE_COLLECT) open.push("collection box");
  clear();
  // This world's shops all belong to PvP mode, so past the refusal there are none to list.
  f.messages.length = 0;
  command(f, "shops");
  if (f.messages.some(({ text }) => text === "No custom shops are available.")) open.push("shops");
  clear();
  const presets = { player, allow: true, message: null };
  h.PM.emitCustomEvent("presets:can-use", presets);
  if (presets.allow) open.push("presets");
  return open;
}

const ALL = ["exchange", "collection box", "shops", "presets"];

function visitor(t, at) {
  const f = h.actor(t, { at: OUTSIDE, done: [], items: [] });
  h.tick(f);
  assert.deepEqual(opens(f), ALL, "outside");
  if (at) place(f, at);
  return f;
}

function place(f, at) {
  f.player.moveTo(new h.core.Location(...at));
  h.tick(f);
  f.player.needsPlacement = false;
}

for (const [where, at] of [
  ["Entrana", [2834, 3335, 0]],
  ["the ship at Entrana's dock", [2834, 3331, 1]],
  ["Entrana's dungeon", [2822, 9774, 0]],
  ["Glarial's tomb", [2555, 9844, 0]],
  ["Koschei's arena", [2671, 10098, 2]],
  ["the Seer's house", [2634, 3662, 0]],
]) {
  test(`${where}: all four stay shut inside and open outside`, (t) => {
    const f = visitor(t, at);
    assert.deepEqual(opens(f), []);
    place(f, OUTSIDE);
    assert.deepEqual(opens(f), ALL);
  });
}

test("the Rogues' Den maze: shut during a run, open in the lobby", (t) => {
  const Run = require("../plugins/minigames/roguesden/Run.RoguesDen");
  const f = visitor(t, [3050, 4976, 1]);
  assert.deepEqual(opens(f), ALL, "the lobby");
  Run.start(f.player);
  assert.equal(Run.runOf(f.player) !== null, true);
  assert.deepEqual(opens(f), []);
});

test("Trouble Brewing: shut in the waiting room and the round, open in the lobby", (t) => {
  const Lobby = require("../plugins/minigames/troublebrewing/Lobby.TroubleBrewing");
  const Game = require("../plugins/minigames/troublebrewing/Game.TroubleBrewing");
  const players = ["red", "blue"].map((team) => [team, visitor(t, MOS)]);
  for (const [team, f] of players) {
    assert.deepEqual(opens(f), ALL, "the lobby");
    Lobby.queues[team].add(f.player);
    assert.deepEqual(opens(f), [], "waiting");
  }
  Lobby.start();
  for (const [, f] of players) {
    f.player.needsPlacement = false;
    assert.equal(Boolean(Game.gameOf(f.player)) && !Lobby.inQueue(f.player), true);
    assert.deepEqual(opens(f), [], "the round");
  }
  const [, left] = players[0];
  Game.gameOf(left.player).left(left.player);
  place(left, OUTSIDE);
  assert.deepEqual(opens(left), ALL);
});

test("Castle Wars: shut from the waiting room on, open in the lobby", (t) => {
  const f = visitor(t, [2442, 3090, 0]);
  assert.deepEqual(opens(f), ALL, "the lobby");
  place(f, [2380, 9488, 0]);
  assert.deepEqual(opens(f), [], "the waiting room");
  place(f, OUTSIDE);
  assert.deepEqual(opens(f), ALL);
});

test("the Champions' Challenge: shut in a champion's arena, open in the Guild basement", (t) => {
  const Gallery = require("../plugins/minigames/championschallenge/Gallery.ChampionsChallenge");
  const { DATA } = require("../plugins/minigames/championschallenge/Common.ChampionsChallenge");
  const f = visitor(t, [3191, 3362, 0]);
  Gallery.climbDownTrapdoor({ player: f.player, objectId: DATA.locs.trapdoorOpen });
  h.ticks(f, 3);
  f.player.needsPlacement = false;
  const session = Gallery.sessionOf(f.player);
  assert.equal(session !== null, true, "the basement");
  assert.deepEqual(opens(f), ALL, "the basement");
  session.challenge = DATA.champions[0];
  f.player.moveTo(session.tile(DATA.tiles.arenaSide));
  f.player.needsPlacement = false;
  assert.equal(session.inArena(f.player.getLocation()), true);
  assert.deepEqual(opens(f), []);
  session.challenge = null;
  assert.deepEqual(opens(f), ALL, "the fight is over");
});

test("spectating the Theatre of Blood or the Fractured Archive: shut while watching", (t) => {
  const Theatre = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
  const Archive = require("../plugins/minigames/tfa/RaidState.FracturedArchive");
  const f = visitor(t);
  const key = {};
  Theatre.raids.set(key, { spectators: new Set([f.player]) });
  try {
    assert.deepEqual(opens(f), []);
  } finally {
    Theatre.raids.delete(key);
  }
  assert.deepEqual(opens(f), ALL);
  const watching = t.mock.method(Archive, "watchedBy", () => ({}));
  assert.deepEqual(opens(f), []);
  watching.mock.restore();
  assert.deepEqual(opens(f), ALL);
});
