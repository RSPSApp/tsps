// Run after `yarn build`: node --test tests/monkey-madness-ii-objects-without-options.test.cjs
//
// The dungeon's hooks see every object that a player clicks once the quest lets them in. An object can show
// this player a form without options; such a click passes the hooks without an error.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

before(() => h.setup([[2334, 3805], [2444, 3417]], { definitions: true }));
after(() => h.teardown());

for (const [id, x, y, z] of [[27289, 2334, 3805, 0], [27278, 2444, 3417, 1]]) {
  test(`a click on object ${id} while it shows no options fails in no hook`, async (t) => {
    h.key = "lost_city";
    const f = h.actor(t, { at: [x + 1, y, z], done: ["monkey_madness_ii"] });
    const { player, connection } = f;
    const shown = h.core.ObjectDefinition.forPlayer(id, player);
    assert.equal(shown !== null && shown.getInteractions() === null, true, "this player sees a form without options");
    const failures = [], original = console.error;
    console.error = (label, error) => failures.push(`${label}: ${error?.message}`);
    try {
      for (const clickType of [1, 2]) {
        await connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
        h.tick(f);
      }
    } finally {
      console.error = original;
    }
    assert.deepEqual(failures, []);
  });
}
