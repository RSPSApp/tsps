// Run after `yarn build`: node --test tests/player-sdk-audit.test.cjs
//
// The final audit of every SDK method (scripts/player-sdk-audit.cjs): the method is in the namespace its body says (a read sends
// nothing and is not derived from a query or an action, a query does not click or wait, a write calls no query or action, only
// admin and plan reach the orchestrator), its reason is recorded and TRUE (a read's reason names the source READ_SOURCES records,
// an admin reason says server-only), and the methods that still touch a server object are exactly the named open debts.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { audit, table } = require("../scripts/player-sdk-audit.cjs");
const { REASONS } = require("../scripts/player-sdk-api.cjs");
const { READ_SOURCES } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");

// Open: methods whose body still reads a server object for the script's own player, each with the blocker. There are none: every
// remaining server read is a handle or an admin/plan branch (tests/player-sdk-debt.test.cjs). A new one fails until it is built from packets.
const OPEN = [];

const rows = audit();

test("every method has a verdict and none is a misfit", () => {
  assert.ok(rows.length >= 400, "the audit covers all seven namespaces");
  assert.deepEqual(new Set(rows.map((row) => row.namespace)), new Set(["read", "queries", "write", "actions", "admin", "plan", "llm"]));
  assert.deepEqual(rows.filter((row) => row.problems.length).map((row) => `${row.key}: ${row.problems.join("; ")}`), []);
});

test("the open methods are exactly the named ones, each with its blocker", () => {
  const open = rows.filter((row) => row.verdict === "open");
  assert.deepEqual(open.map((row) => row.key).sort(), [...OPEN].sort());
  for (const row of open) assert.match(row.blocker, /^(entities|instance|boats|ownTile): .{20,}/, row.key);
});

test("the table lists every method", () => {
  const text = table(rows);
  for (const row of rows) assert.ok(text.includes(`| ${row.key} |`), row.key);
});

test("drill: a reason whose source no longer matches the code is caught", () => {
  const key = "read.getSkills";
  assert.ok(REASONS[key]?.startsWith("packets:"), "the drill needs a packets read");
  const wrong = { ...REASONS, [key]: REASONS[key].replace(/^packets:/, "static:") };
  const caught = audit({ reasons: wrong }).filter((row) => row.problems.length).map((row) => row.key);
  assert.deepEqual(caught, [key]);
});

test("drill: a method with its reason deleted is caught", () => {
  const key = "write.dropItem";
  const { [key]: _gone, ...rest } = REASONS;
  assert.deepEqual(audit({ reasons: rest }).filter((row) => row.problems.length).map((row) => row.key), [key]);
});

test("drill: a read moved to the wrong source category is caught", () => {
  const moved = Object.fromEntries(Object.entries(READ_SOURCES).map(([source, names]) => [source, source === "packets" ? names.filter((name) => name !== "getSkills") : source === "rule" ? [...names, "getSkills"] : names]));
  assert.deepEqual(audit({ sources: moved }).filter((row) => row.problems.length).map((row) => row.key), ["read.getSkills"]);
});

test("drill: an sdk.llm method with its reason deleted is caught", () => {
  const { "llm.run": _gone, ...rest } = REASONS;
  assert.deepEqual(audit({ reasons: rest }).filter((row) => row.problems.length).map((row) => row.key), ["llm.run"]);
});
