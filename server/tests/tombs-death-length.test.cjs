// Run after `yarn build`: node --test tests/tombs-death-length.test.cjs
// Tombs of Amascut: a death in the raid takes eight ticks, one more than elsewhere (rsprox.net 3431 ticks 1299, 1302 and 1307).
const h = require("./helpers/tombs-raid.cjs")("tombs-death-length");
const assert = require("node:assert/strict");
const { test } = require("node:test");

const DEATH_ANIMATION = 836;
/** Ticks from no hitpoints left to the animation, and to the death's line. */
const IN_THE_RAID = { falls: 3, dies: 8, lines: ["You have died."] };
const ELSEWHERE = { falls: 3, dies: 7, lines: ["Oh dear, you are dead!"] };
const LINES = ["You have died.", "Oh dear, you are dead!"];

/** Kills the player and gives the ticks from then to the animation and to the respawn, and the lines of LINES they read. `during` runs on the fourth tick. */
function kill({ player }, during = () => {}) {
  const seen = { lines: [] };
  let tick = 0;
  const { performAnimation, sendMessage } = player;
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
  delete player.performAnimation;
  delete player.sendMessage;
  return seen;
}

test("a raider down in a challenge gets up as a ghost after eight ticks, while the party fights on", async (t) => {
  const { raid, room, party: [fallen, other] } = await h.fight(t, 2, "APMEKEN_BOSS");
  assert.deepEqual(kill(fallen), IN_THE_RAID);
  h.ticks(1);
  h.heal([other]);
  assert.deepEqual([raid.over, room.isStarted(), raid.totalDeaths, fallen.player.getHitpoints() > 0], [false, true, 1, true]);
});

test("the last raider standing takes as long, and the challenge is failed after that", async (t) => {
  const { raid, room, party: [alone] } = await h.fight(t, 1, "APMEKEN_BOSS");
  assert.deepEqual(kill(alone), IN_THE_RAID);
  assert.equal(room.isStarted(), true);
  h.ticks(3);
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
