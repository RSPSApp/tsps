// Run after `yarn build`: node --test tests/blood-moon-theatre-waves.test.cjs
//
// The Blood Moon Rises' return to the Theatre of Blood: its two nylocas rooms send the quest's own nylocas a few at a
// time by three lanes (rsprox 4288, ticks 26654-26687 and 27007-27128). They used to come all at once, some on the
// player's own tile. The real world loop, plugins, cache and map.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");

const NYLOCAS = new Set([15976, 15977, 15978, 15979, 15980, 15981]);
const LARGE = new Set([15979, 15980, 15981]);

/** Opens the quest's nylocas room `index` and kills each nylo `lifetime` ticks after it comes in. */
async function playWave(t, index, lifetime) {
  await boot();
  const s = await scenario(t, { at: [3676, 3217], seed: 7, skills: { hitpoints: 99, defence: 99, prayer: 99 } });
  const { player, core } = s;
  player.setBotRules({ fullSpeed: true }); // a turn every tick, as a real player gets
  const { startBmr, startRoom, RAIDS, NPC_RAIDS } = require("../plugins/minigames/tob/Entry.TheatreOfBlood")._test;
  startBmr({ player });
  const raid = RAIDS.get(player);
  t.after(() => RAIDS.delete(player));
  raid.bmrIndex = index;
  startRoom(raid);
  const seen = new Map(), arrivals = [];
  let most = 0, lost = 0, emptyWhileComing = 0, ticks = 0;
  for (; ticks < 260 && !raid.complete; ticks++) {
    const waiting = raid.arrivals?.length;
    core.World.process();
    const alive = [...raid.npcs].filter((npc) => NPC_RAIDS.get(npc)?.nylo && npc.getHitpoints() > 0);
    most = Math.max(most, alive.length);
    if (waiting && raid.complete) emptyWhileComing++;
    for (const npc of alive) {
      if (!seen.has(npc)) {
        seen.set(npc, ticks);
        arrivals.push({ tick: raid.tick, id: npc.getId(), spawn: npc.getSpawnPosition(), at: player.getLocation().clone() });
      } else if (ticks - seen.get(npc) >= lifetime) {
        npc.getCombat().addDamage(player, npc.getHitpoints());
        npc.setHitpoints(0).appendDeath();
      }
    }
    lost += Math.max(0, 99 - player.getHitpoints());
    player.setHitpoints(99);
  }
  return { raid, arrivals, most, lost, emptyWhileComing, ticks };
}

test("the first wave comes in by three lanes over 33 ticks, never on the player", async (t) => {
  const { raid, arrivals, most, emptyWhileComing } = await playWave(t, 0, 9);
  assert.ok(raid.complete, "the room ends once the last one is dead");
  assert.equal(emptyWhileComing, 0, "and not before the last one came in");
  assert.deepEqual([...new Set(arrivals.map(({ id }) => id))].filter((id) => !NYLOCAS.has(id)), [], "only the quest's own nylocas");
  assert.equal(arrivals.filter(({ id }) => LARGE.has(id)).length, 4);
  assert.equal(arrivals.length, 13 + 2 * 4, "each large one splits into two");
  assert.ok(most <= 9, `never more than nine at once, as recorded (${most})`);
  const lanes = arrivals.filter(({ spawn }) => spawn.getX() === 3285 || spawn.getX() >= 3304 || spawn.getY() === 4234);
  assert.equal(lanes.length, 13, "all thirteen come in by a lane");
  assert.deepEqual(lanes.map(({ tick }) => tick - lanes[0].tick), [0, 0, 0, 4, 4, 9, 13, 17, 21, 25, 29, 29, 33]);
  for (const { spawn, at } of lanes) assert.ok(spawn.getDistance(at) >= 5, `not beside the player: ${spawn}`);
});

test("the second wave sends the twenty-four recorded ones, and the room waits for them", async (t) => {
  const { raid, arrivals, most, emptyWhileComing } = await playWave(t, 2, 9);
  assert.ok(raid.complete);
  assert.equal(emptyWhileComing, 0, "quiet spells between the groups don't end the room");
  assert.equal(arrivals.length, 24 + 2 * 9, "nine of them large");
  assert.ok(most <= 9, `never more than nine at once (${most})`);
});
