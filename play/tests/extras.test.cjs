const assert = require("node:assert/strict");
const { test } = require("node:test");
const { tempDir, git, commit } = require("./helpers.cjs");
const { refreshExtras } = require("../scripts/lib/extras.cjs");
const { readInstall, writeInstall } = require("../scripts/lib/layout.cjs");

/** A clone with the gateway added at its first commit. */
function world(t, fail) {
  const root = tempDir(t);
  git(root, "init", "-q", "-b", "main");
  commit(root, { ".gitignore": "/.tsps/\n", "runelite-gateway/a": "1", "server/a": "1" });
  writeInstall(root, { questHelper: true, runelite: true, gatewayTree: git(root, "rev-parse", "HEAD:runelite-gateway") });
  const built = [];
  const builder = name => async () => { built.push(name); if (name === fail) throw new Error("broke"); };
  return { root, built, refresh: again => refreshExtras(root, { again, build: { runelite: builder("runelite") } }) };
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
  writeInstall(w.root, { runelite: false });
  commit(w.root, { "runelite-gateway/a": "2" });
  await w.refresh();
  assert.deepEqual(w.built, []);
});

test("an extra that fails is reported, and tried again next time", async t => {
  const w = world(t, "runelite");
  commit(w.root, { "runelite-gateway/a": "2" });
  const before = readInstall(w.root).gatewayTree;
  assert.match((await w.refresh()).join(), /RuneLite/);
  assert.equal(readInstall(w.root).gatewayTree, before);
});
