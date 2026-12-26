// Run after `yarn build`: node --test tests/tourist-trap-mine.test.cjs
//
// The Tourist Trap: the big doors of the mine (rsprox.com c4d5249a, rev 243, ticks 15322-15329, 15504-15506 and
// 16431-16433) and the pineapple for the guard by the cave (ticks 16492-16515), over real packets with every plugin.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter, where, has, writtenAt, saidAt, until, play, LEAVING, letGo, useOnNpc, clickLoc } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const AT_DOOR = [3302, 3035, 0], IN_DOORWAY = [3278, 9426, 0], BEHIND_DOORS = [3278, 9427, 0], IN_CAMP = [3301, 3036, 0], BY_CAVE = [3279, 9415, 0];
const DOOR_IN = [2676, [3302, 3036]], DOOR_OUT = [2690, [3278, 9426]];
const CELL = [3285, 3034, 0], CAVE_GUARD = 4667, DOOR_SOUND = 46, SOME_TICKS = 14;
const TUNNEL = "The huge doors open into a dark, dank and smelly tunnel. The associated smells of a hundred sweaty miners greets your nostrils. And your ears ring with the 'CLANG CLANG CLANG' as metal hits rock.";
const HANDS_OVER = "You show the Tenti pineapple to the guard.";
const open = (f, [id, at]) => clickLoc(f, id, at);
const inMine = (f) => where(f)[1] > 9000;
const sounded = (f, id) => f.calls.filter(({ name, args }) => /Sound/.test(name) && args[0] === id).map(({ tick }) => tick);

test("the first time in: the lines, six ticks behind the doors, the tunnel's box and stage 9", async (t) => {
  const f = enter(t, { stage: 8, at: AT_DOOR, robes: true });
  await open(f, DOOR_IN);
  until(f, () => inMine(f), SOME_TICKS);
  const inside = f.tick;
  assert.ok(saidAt(f, "The doors open with some effort!") > 0);
  assert.ok(saidAt(f, "The guards search you thoroughly as you go through the gates.") > 0);
  assert.ok(sounded(f, DOOR_SOUND).length > 0);
  until(f, () => writtenAt(f, TUNNEL) > 0, SOME_TICKS);
  assert.deepEqual([writtenAt(f, TUNNEL) - inside, h.stage(f)], [6, 9]);
  h.ticks(f, SOME_TICKS);
  assert.deepEqual(where(f), BEHIND_DOORS);
  letGo(f, "inside");
});

test("every later time in: no box, and a tick sooner", async (t) => {
  const f = enter(t, { stage: 9, at: AT_DOOR, robes: true });
  await open(f, DOOR_IN);
  until(f, () => inMine(f), SOME_TICKS);
  const inside = f.tick, behind = where(f);
  until(f, () => where(f)[1] === BEHIND_DOORS[1], SOME_TICKS);
  assert.deepEqual([behind, f.tick - inside], [IN_DOORWAY, 5]);
  h.ticks(f, SOME_TICKS);
  assert.equal(writtenAt(f, TUNNEL), -1);
  assert.equal(h.stage(f), 9);
  letGo(f, "inside");
});

test("out: onto the inner doors, and in the camp", async (t) => {
  const f = enter(t, { stage: 12, at: BEHIND_DOORS, robes: true });
  await open(f, DOOR_OUT);
  until(f, () => where(f)[1] === IN_DOORWAY[1], SOME_TICKS);
  const onDoors = f.tick;
  assert.ok(sounded(f, DOOR_SOUND).length > 0);
  until(f, () => !inMine(f), SOME_TICKS);
  assert.equal(f.tick - onDoors, 1);
  h.ticks(f, 3);
  assert.deepEqual([where(f), h.stage(f)], [IN_CAMP, 12]);
  letGo(f, "outside");
});

test("without the slave clothes the doors get the player caught", async (t) => {
  const f = enter(t, { stage: 8, at: AT_DOOR });
  h.spawn(f, CAVE_GUARD, [3303, 3034, 0]);
  await open(f, DOOR_IN);
  until(f, () => String(where(f)) === String(CELL), 40);
  assert.equal(h.stage(f), 8);
  h.ticks(f, 2);
  letGo(f, "in the cell");
});

test("two players at the doors at once each go in, and only the first-timer is told of the tunnel", async (t) => {
  const first = enter(t, { stage: 8, at: AT_DOOR, robes: true });
  const again = enter(t, { stage: 9, at: AT_DOOR, robes: true });
  await open(first, DOOR_IN);
  await open(again, DOOR_IN);
  for (let i = 0; i < SOME_TICKS * 2; i++) { h.tick(first); h.tick(again); }
  assert.deepEqual([where(first), where(again)], [BEHIND_DOORS, BEHIND_DOORS]);
  assert.deepEqual([h.stage(first), h.stage(again)], [9, 9]);
  assert.ok(writtenAt(first, TUNNEL) > 0);
  assert.equal(writtenAt(again, TUNNEL), -1);
  letGo(first, "first");
  letGo(again, "again");
});

for (const [name, stage, at, door] of [["in", 8, AT_DOOR, DOOR_IN], ["out", 12, BEHIND_DOORS, DOOR_OUT]]) {
  for (const [how, leave] of Object.entries(LEAVING)) {
    test(`the way ${name}: a player who ${how} on any of its ticks is let go`, async (t) => {
      for (let ticks = 1; ticks <= SOME_TICKS; ticks++) {
        const f = enter(t, { stage, at, robes: true, login: true });
        await open(f, door);
        h.ticks(f, ticks);
        leave(f);
        h.ticks(f, SOME_TICKS);
        letGo(f, `tick ${ticks}`);
        // Logging out finishes the walk in, so it counts as having been in.
        if (name === "in" && how === "logs out") assert.deepEqual([where(f), h.stage(f)], inMine(f) ? [BEHIND_DOORS, 9] : [where(f), 8], `tick ${ticks}`);
      }
    });
  }
}

async function offer(t) {
  const f = enter(t, { stage: 16, at: BY_CAVE, robes: true, items: ["TENTI_PINEAPPLE"] });
  await useOnNpc(f, "TENTI_PINEAPPLE", h.spawn(f, CAVE_GUARD, [3279, 9416, 0]));
  return f;
}

test("the pineapple: shown in an item box, and taken with stage 17 as that is continued", async (t) => {
  const f = await offer(t);
  const lines = await play(f, [], ({ text }) => text === HANDS_OVER);
  assert.equal(lines.at(-1).item, h.core.ItemIdentifiers.TENTI_PINEAPPLE);
  assert.deepEqual([has(f, "TENTI_PINEAPPLE"), h.stage(f)], [1, 16]);
  const thanks = await play(f);
  assert.ok(thanks.length > 1);
  assert.deepEqual([has(f, "TENTI_PINEAPPLE"), h.stage(f)], [0, 17]);
});

test("the pineapple dropped with its box open: no stage and no thanks", async (t) => {
  const f = await offer(t);
  await play(f, [], ({ text }) => text === HANDS_OVER);
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.TENTI_PINEAPPLE, 1);
  const rest = await play(f);
  assert.equal(h.stage(f), 16);
  assert.deepEqual(rest.filter(({ text }) => text !== HANDS_OVER).map(({ text }) => text), []);
});
