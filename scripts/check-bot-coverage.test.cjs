// Run: node --test scripts/check-bot-coverage.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const load = () => import("./check-bot-coverage.mjs");

const INVENTORY = ["Bosses/A", "Minigames/B"];
const done = { id: "a", covers: ["Bosses/A"], status: "done", plans: ["p"], tests: ["t"], live: { date: "2026-12-24", result: "killed it" } };
const todo = { id: "b", covers: ["Minigames/B"], status: "todo" };

test("a full ledger passes; a missing item, plan, test or live run fails", async () => {
  const { problemsOf } = await load();
  const check = (...items) => problemsOf({ items }, INVENTORY, (path) => path !== "gone");
  assert.deepEqual(check(done, todo), []);
  assert.match(check(done).join(), /Minigames\/B: no row/);
  assert.match(check({ ...done, plans: [] }, todo).join(), /without plans/);
  assert.match(check({ ...done, tests: ["gone"] }, todo).join(), /gone does not exist/);
  assert.match(check({ ...done, live: undefined }, todo).join(), /live run/);
  assert.match(check(done, todo, { ...todo, id: "c" }).join(), /already covered/);
});

test("blocked needs evidence, a way out, and three approaches unless the content is missing", async () => {
  const { problemsOf } = await load();
  const check = (blocked) => problemsOf({ items: [done, { ...todo, status: "blocked", blocked }] }, INVENTORY, () => true);
  assert.equal(check(undefined).length, 3);
  assert.equal(check({ evidence: "e", unblock: "u", tried: ["1", "2"] }).length, 1);
  assert.deepEqual(check({ evidence: "e", unblock: "u", tried: ["1", "2", "3"] }), []);
  assert.deepEqual(check({ evidence: "e", unblock: "u", contentMissing: true }), []);
});
