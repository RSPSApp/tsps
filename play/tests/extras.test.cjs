const assert = require("node:assert/strict");
const { test } = require("node:test");
const { tempDir, git, commit } = require("./helpers.cjs");
const { refreshExtras } = require("../scripts/lib/extras.cjs");
const { readInstall, writeInstall } = require("../scripts/lib/layout.cjs");

/** A clone with both extras added at its first commit. */
function world(t, fail) {
  const root = tempDir(t);
  git(root, "init", "-q", "-b", "main");
  commit(root, { ".gitignore": "/.tsps/\n", "tools/quest-helper-bridge/a": "1", "runelite-gateway/a": "1", "server/a": "1" });
  writeInstall(root, { questHelper: true, runelite: true, bridgeTree: git(root, "rev-parse", "HEAD:tools/quest-helper-bridge"), gatewayTree: git(root, "rev-parse", "HEAD:runelite-gateway") });
  const built = [];
  const builder = name => async () => { built.push(name); if (name === fail) throw new Error("broke"); };
  return { root, built, refresh: again => refreshExtras(root, { again, build: { questHelper: builder("questHelper"), runelite: builder("runelite") } }) };
}

test("an update that doesn't touch the extras doesn't rebuild them", async t => {
  const w = world(t);
  commit(w.root, { "server/a": "2" });
  assert.deepEqual([await w.refresh(), w.built], [[], []]);
});

test("only the extra that changed is rebuilt, once", async t => {
  const w = world(t);
  commit(w.root, { "runelite-gateway/a": "2" });
  await w.refresh();
  await w.refresh();
  assert.deepEqual(w.built, ["runelite"]);
});

test("a repair builds the extras it is asked to, changed or not", async t => {
  const w = world(t);
  await w.refresh(["runelite"]);
  assert.deepEqual(w.built, ["runelite"]);
});

test("an extra nobody added is not built", async t => {
  const w = world(t);
  writeInstall(w.root, { questHelper: false });
  commit(w.root, { "tools/quest-helper-bridge/a": "2" });
  await w.refresh();
  assert.deepEqual(w.built, []);
});

test("an extra that fails is reported, and tried again next time", async t => {
  const w = world(t, "questHelper");
  commit(w.root, { "tools/quest-helper-bridge/a": "2" });
  const before = readInstall(w.root).bridgeTree;
  assert.match((await w.refresh()).join(), /Quest Helper/);
  assert.equal(readInstall(w.root).bridgeTree, before);
});
