// Run after `yarn build`: node --test tests/myths-guild-barrier-walk.test.cjs
// How the Magical Barrier and Lithkren Vault Barrier crossings reach the client: a two-tile step at walking speed, never
// a teleport (rsprox 224/01437, 230/00350, 233/00778, 231/00722). A real player, real clicks and every plugin loaded.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./shilo-village-harness.cjs");

const BARRIERS = [
  ["the guild bridge", "ds2_guild_bridge_entrance", [2458, 2861, 0], [[2458, 2860], [2458, 2862]]],
  ["the guild basement", "ds2_guild_dungeon_entrance", [1968, 8987, 1], [[1969, 8987], [1967, 8987]]],
  ["the Lithkren Vault", "ds2_lithkren_vault_barrier", [1561, 5074, 0], [[1562, 5074], [1560, 5074]]],
];
const SHARK = 385, EATING = 829;

before(() => h.setup(BARRIERS.map(([, , [x, y]]) => [x, y])));
after(() => h.teardown());

function stand(t, at) {
  const key = h.QuestRuntime.questNamed("Dragon Slayer II").key;
  const f = h.actor(t, { at, done: [key] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f); // the login's own hold drops clicks
  h.tick(f);
  return f;
}

/** Each change of tile as the client is sent it, read before the tick's flags are cleared. */
function moves(t, f) {
  const sent = [], reset = f.player.resetUpdating.bind(f.player);
  let last = h.at(f).join();
  t.mock.method(f.player, "resetUpdating", () => {
    if (h.at(f).join() !== last) {
      last = h.at(f).join();
      sent.push({ to: h.at(f), twoTiles: !!f.player.getRunningDirection(), movementType: f.player.getTemporaryMovementType(), teleport: f.player.isNeedsPlacement() });
    }
    return reset();
  });
  return sent;
}

for (const [what, loc, at, sides] of BARRIERS) {
  for (const [way, from, to] of [["one way", sides[0], sides[1]], ["and back", sides[1], sides[0]]]) {
    for (const run of [false, true]) {
      test(`${what}, ${way}${run ? " with run on" : ""}: a two-tile walk, and a second click a tick later does not return`, async (t) => {
        const f = stand(t, [...from, at[2]]), sent = moves(t, f);
        f.player.setRunning(run);
        const click = () => f.connection.dispatch([{ type: "object_option", id: h.core.CacheDefinitions.getLocId(loc), x: at[0], y: at[1], clickType: 1 }]);
        await click();
        h.turn(f);
        await click();
        for (let i = 0; i < 6; i++) h.turn(f);
        assert.deepEqual(sent, [{ to, twoTiles: true, movementType: 1, teleport: false }]); // 1 is a walk
      });
    }
  }
}

// Made while the player faces the barrier, so read on the tick they cross.
for (const [what, loc, at, sides, neighbour] of [
  [...BARRIERS[0], [2457, 2861]],
  [...BARRIERS[1], [1968, 8986]],
  [...BARRIERS[2], [1561, 5075]],
]) {
  for (const [way, from, to] of [["one way", sides[0], sides[1]], ["and back", sides[1], sides[0]]]) {
    const pass = (f, [x, y]) => f.connection.dispatch([{ type: "object_option", id: h.core.CacheDefinitions.getLocId(loc), x, y, clickType: 1 }]);
    const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
    test(`${what}, ${way}: eating while facing is not cut off by the crossing's end`, async (t) => {
      const f = stand(t, [...from, at[2]]);
      f.player.getInventory().add(new h.core.Item(SHARK, 1), false);
      const sent = h.animationsSent(t, f, [...to, at[2]]);
      await pass(f, at);
      h.turn(f);
      await h.eat(f, SHARK);
      for (let i = 0; i < 6; i++) h.turn(f);
      assert.deepEqual(h.at(f), to);
      assert.equal(f.player.getInventory().getAmount(SHARK), 0);
      const eaten = [[f.tick - 5, EATING]];
      assert.deepEqual(sent, { player: eaten, onlooker: eaten });
    });

    const beyond = [to[0] + Math.sign(to[0] - from[0]), to[1] + Math.sign(to[1] - from[1])];
    for (const run of [false, true]) {
      test(`${what}, ${way}${run ? " with run on" : ""}: a Pass on the next barrier tile while facing is dropped`, async (t) => {
        const f = stand(t, [...from, at[2]]), sent = moves(t, f);
        f.player.setRunning(run);
        await pass(f, at);
        h.turn(f);
        await pass(f, neighbour);
        for (let i = 0; i < 8; i++) h.turn(f);
        assert.deepEqual(sent, [{ to, twoTiles: true, movementType: 1, teleport: false }]);
      });

      test(`${what}, ${way}${run ? " with run on" : ""}: a walk click while facing adds no steps, and one a tick later counts`, async (t) => {
        const f = stand(t, [...from, at[2]]), sent = moves(t, f);
        f.player.setRunning(run);
        await pass(f, at);
        h.turn(f);
        await walk(f, beyond);
        h.turn(f);
        assert.deepEqual(sent, [{ to, twoTiles: true, movementType: 1, teleport: false }]);
        await walk(f, beyond);
        h.turn(f);
        assert.deepEqual(h.at(f), beyond);
      });
    }
  }
}
