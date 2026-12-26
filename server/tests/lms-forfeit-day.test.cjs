// Run after `yarn build`: node --test tests/lms-forfeit-day.test.cjs
// Three forfeits in a day bar Competitive and High Stakes "for the rest of the day" (Wiki, Last Man Standing), so the bar
// ends at 00:00 UTC, not 24 hours after the first. Played through the Competitive barrier and Desert Island's rowboats with
// the clicks a client sends, every plugin loaded and only the clock moved.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { dispatchClientMessages } = require("../dist/net/NetworkBuilder");
const lms = (unit) => require(`../plugins/minigames/lms/${unit}.LastManStanding`);

const FORFEITS = "last-man-standing:forfeits";
const BARRED = "You have forfeited too many games today to play Competitive games.";
const OUTSIDE = [3142, 3638, 0];
/** More than the total level of 1,500 that is enough by itself. */
const SKILLS = Object.fromEntries(["attack", "strength", "defence", "hitpoints", "prayer", "magic", "ranged", "fishing", "construction", "woodcutting",
  "mining", "thieving", "agility", "crafting", "slayer", "cooking", "smithing"].map((name) => [name, 99]));
const click = (player, packet) => assert.equal(dispatchClientMessages(player, [packet]), true);
const waiting = (player) => lms("Lobby").waitingMode(player)?.key === "competitive";

/** Two players at the Competitive barrier, on a server whose clock reads `at` and where two are enough for a game. */
async function atTheBarrier(t, at) {
  let now = Date.parse(at);
  t.mock.method(Date, "now", () => now);
  // From elsewhere: the lobby sees who arrives on its map squares.
  const setup = { at: [3222, 3218, 0], skills: SKILLS };
  const s = await scenario(t, setup);
  const { player: other } = await scenario(t, setup);
  const { data } = lms("Common");
  const competitive = data.modes.find((mode) => mode.key === "competitive");
  const { minPlayers } = competitive, { maps } = data;
  competitive.minPlayers = 2;
  data.maps = maps.filter((map) => map.name === "Desert Island");
  t.after(() => { competitive.minPlayers = minPlayers; data.maps = maps; });
  const said = [];
  const real = s.player.sendMessage;
  t.mock.method(s.player, "sendMessage", function (line) { said.push(line); return real.apply(this, arguments); });
  for (const player of [s.player, other]) lms("Profile").finishTutorial(player);
  return { ...s, other, said, clock: (time) => { now = Date.parse(time); } };
}

/** The Competitive barrier's one option. */
async function barrier(s, player = s.player) {
  if (player.getLocation().getY() !== OUTSIDE[1]) { player.moveTo(new s.core.Location(...OUTSIDE)); await s.ticks(1); }
  click(player, { type: "object_option", id: lms("Common").locId("br_competitive_entrance"), x: 3142, y: 3639, clickType: 1 });
  await s.ticks(2);
}

/** A game against the other player, given up in a rowboat once it has begun. */
async function forfeit(s) {
  await barrier(s);
  assert.ok(waiting(s.player), "let in");
  await barrier(s, s.other);
  assert.ok(waiting(s.other) || lms("Match").gameOf(s.other), "the other one too");
  for (let i = 0; i < 10 && !lms("Match").gameOf(s.player); i++) await s.ticks(1);
  const game = lms("Match").gameOf(s.player);
  assert.ok(game, "two are enough for a game");
  for (let i = 0; i < 40 && !game.begun; i++) await s.ticks(1);
  assert.ok(game.begun, "the fight for survival has begun");
  const id = lms("Common").locId("br_boat_forfeit");
  const [w, h] = game.map.size;
  const boats = [];
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) boats.push(...game.area.getChunkObjects(0, x, y).filter((object) => object.getId() === id));
  assert.ok(boats.length > 0, "the island's rowboats");
  const beside = boats.map((boat) => [boat, game.openTileNear(boat.getLocation(), 3)]).find(([, tile]) => tile);
  s.player.moveTo(beside[1]);
  await s.ticks(1);
  const boat = beside[0].getLocation();
  click(s.player, { type: "object_option", id, x: boat.getX(), y: boat.getY(), clickType: 1 });
  for (let i = 0; i < 10 && !s.core.MultiChatboxPrompt.getPending?.(s.player); i++) await s.ticks(1);
  click(s.player, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });
  for (let i = 0; i < 10 && lms("Match").gameOf(s.player); i++) await s.ticks(1);
  assert.equal(lms("Match").gameOf(s.player), null, "rowed away");
  await s.ticks(4);
}

/** Whether the barrier lets the player wait for a game; out again if so. */
async function letIn(s) {
  s.said.length = 0;
  await barrier(s);
  const inside = waiting(s.player);
  assert.equal(s.said.includes(BARRED), !inside, s.said.join(" | "));
  if (inside) { s.player.moveTo(new s.core.Location(...OUTSIDE)); await s.ticks(1); }
  return inside;
}

test("three forfeits bar a player until midnight UTC, not for 24 hours", async (t) => {
  const s = await atTheBarrier(t, "2027-01-05T20:00:00Z");
  await forfeit(s);
  await forfeit(s);
  assert.equal(await letIn(s), true, "after two");
  await forfeit(s);
  assert.equal(await letIn(s), false, "after three");
  s.clock("2027-01-05T23:59:59Z");
  assert.equal(await letIn(s), false, "the same evening");
  s.clock("2027-01-06T00:00:00Z");
  assert.equal(await letIn(s), true, "the next day");
});

test("a forfeit before midnight and two after it are not three on one day", async (t) => {
  const s = await atTheBarrier(t, "2027-01-05T23:59:00Z");
  await forfeit(s);
  s.clock("2027-01-06T00:01:00Z");
  await forfeit(s);
  await forfeit(s);
  assert.equal(await letIn(s), true, "two today");
  await forfeit(s);
  assert.equal(await letIn(s), false, "three today");
  s.clock("2027-01-06T23:59:00Z");
  assert.equal(await letIn(s), false, "to the end of the day");
  s.clock("2027-01-07T00:00:00Z");
  assert.equal(await letIn(s), true);
});

test("a player barred under the 24 hour rule comes out right, across a save", async (t) => {
  const s = await atTheBarrier(t, "2027-01-06T08:00:00Z");
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  for (const [since, inside, why] of [
    ["2027-01-05T20:00:00Z", true, "yesterday's are over"],
    ["2027-01-06T00:00:00Z", false, "today's are not"],
    ["2026-12-01T12:00:00Z", true, "long ago"],
  ]) {
    s.player.setAttribute(FORFEITS, { since: Date.parse(since), count: 3 });
    const saved = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(s.player)));
    s.player.setAttribute(FORFEITS, null);
    s.player.setAttribute(FORFEITS, saved.attributes[FORFEITS]);
    assert.equal(await letIn(s), inside, why);
  }
});

test("a damaged saved count starts from nothing", async (t) => {
  const s = await atTheBarrier(t, "2027-01-06T08:00:00Z");
  const since = Date.now();
  const wrong = ["3", "x", null, true, [], {}, { toString: 1 }, 3.5];
  for (const saved of [{ since }, { count: 3 }, { since, count: -5 }, {}, [], "x", 3, true,
    ...wrong.map((count) => ({ since, count })), ...wrong.map((value) => ({ since: value, count: 3 }))]) {
    s.player.setAttribute(FORFEITS, saved);
    assert.equal(await letIn(s), true, JSON.stringify(saved));
  }
  s.player.setAttribute(FORFEITS, { since, count: -5 });
  for (let i = 0; i < 3; i++) await forfeit(s);
  assert.equal(await letIn(s), false, "three from there");
});
