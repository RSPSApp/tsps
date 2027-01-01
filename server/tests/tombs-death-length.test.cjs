// Run after `yarn build`: node --test tests/tombs-death-length.test.cjs
// Tombs of Amascut: a death in the raid takes eight ticks, one more than elsewhere (rsprox.net 3431 ticks 1299, 1302 and 1307).
const h = require("./helpers/tombs-raid.cjs")("tombs-death-length");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const DEATH_ANIMATION = 836;
/** Ticks from no hitpoints left to the animation, to `player:death-announce` (Last Stand's line: 3431 tick 1306), and to the death's line. */
const IN_THE_RAID = { falls: 3, announced: 7, dies: 8, lines: ["You have died."] };
const ELSEWHERE = { falls: 3, announced: 7, dies: 7, lines: ["Oh dear, you are dead!"] };
const LINES = ["You have died.", "Oh dear, you are dead!"];

/** Kills the player and gives those ticks, and the lines of LINES they read until three ticks after the respawn. `during` runs on the fourth tick. */
function kill({ player }, during = () => {}) {
  const seen = { lines: [] };
  let tick = 0;
  const { performAnimation, sendMessage } = player;
  const { emitCustomEvent } = PM;
  PM.emitCustomEvent = function (name, event, ...rest) {
    if (name === "player:death-announce" && event.player === player) seen.announced ??= tick;
    return emitCustomEvent.call(this, name, event, ...rest);
  };
  player.performAnimation = function (animation, ...rest) {
    if (animation?.getId?.() === DEATH_ANIMATION) seen.falls ??= tick;
    return performAnimation.call(this, animation, ...rest);
  };
  player.sendMessage = function (text, ...rest) {
    const line = LINES.find((start) => String(text).startsWith(start));
    if (line) {
      seen.dies ??= tick;
      seen.lines.push(line);
    }
    return sendMessage.call(this, text, ...rest);
  };
  player.setHitpoints(0);
  while (tick < 20 && seen.dies === undefined) {
    tick++;
    if (tick === 4) during();
    h.ticks(1);
  }
  h.ticks(3);
  PM.emitCustomEvent = emitCustomEvent;
  delete player.performAnimation;
  delete player.sendMessage;
  return seen;
}

test("a raider down in a challenge gets up as a ghost after eight ticks, while the party fights on", async (t) => {
  const { raid, room, party: [fallen, other] } = await h.fight(t, 2, "APMEKEN_BOSS");
  assert.deepEqual(kill(fallen), IN_THE_RAID);
  h.heal([other]);
  assert.deepEqual([raid.over, room.isStarted(), raid.totalDeaths, fallen.player.getHitpoints() > 0], [false, true, 1, true]);
});

test("the last raider standing takes as long, and the challenge is failed after that", async (t) => {
  const { raid, room, party: [alone] } = await h.fight(t, 1, "APMEKEN_BOSS");
  assert.deepEqual(kill(alone), IN_THE_RAID);
  assert.deepEqual([raid.totalDeaths, room.isStarted()], [1, false]);
});

test("in the Nexus as well", async (t) => {
  const { raid, party } = await h.fight(t, 2, "APMEKEN_BOSS");
  raid.returnToNexus(party[0].player);
  h.ticks(8);
  assert.equal(raid.roomFor(party[0].player).key, "MAIN_HALL");
  assert.deepEqual(kill(party[0]), IN_THE_RAID);
});

test("who is no member any more falls as anywhere else", async (t) => {
  const { raid, party } = await h.fight(t, 2, "APMEKEN_BOSS");
  raid.leave(party[0].player, { teleport: true });
  h.ticks(12);
  const { player } = party[0];
  assert.deepEqual([h.Raid.raidOf(player) ?? null, h.Shared.inTombs(player.getLocation())], [null, false]);
  assert.deepEqual(kill(party[0]), ELSEWHERE);
});

test("who is let go from the raid during the fall is up as late, and still told", async (t) => {
  const { raid, party: [fallen] } = await h.fight(t, 2, "APMEKEN_BOSS");
  assert.deepEqual(kill(fallen, () => raid.leave(fallen.player, { teleport: false })), { ...IN_THE_RAID, lines: ["Oh dear, you are dead!"] });
  assert.equal(h.Raid.raidOf(fallen.player) ?? null, null);
});

test("saved by a relic in the raid, then killed on the way out: told once", async (t) => {
  const { raid, party: [saved] } = await h.fight(t, 2, "APMEKEN_BOSS");
  const { player } = saved;
  const beforeDeath = PM.emitPlayerBeforeDeath;
  let deaths = 0;
  t.mock.method(PM, "emitPlayerBeforeDeath", function (death, ...rest) {
    const result = beforeDeath.call(this, death, ...rest);
    if (death.player !== player || deaths++ > 0) return result;
    player.setHitpoints(1); // as Last Stand does
    return true;
  });
  player.setHitpoints(0);
  h.ticks(2);
  assert.deepEqual([deaths, player.getHitpoints() > 0], [1, true], "called off");
  raid.leave(player, { teleport: true });
  assert.ok(h.Shared.inTombs(player.getLocation()), "the screen is still fading");
  assert.deepEqual(kill(saved), ELSEWHERE);
});
