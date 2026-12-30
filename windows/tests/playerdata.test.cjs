const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { tempDir, git, put, commit, read, readJson } = require("./helpers.cjs");
const { gitIn } = require("../scripts/lib/git.cjs");
const { takeOut, putBack } = require("../scripts/lib/playerdata.cjs");

const SAVES = "server/data/saves";
const NPCS = "server/data/definitions/npc-spawns.json";
const CUSTOM = "server/data/definitions/custom-definitions.json";
const goblin = { id: 1, name: "Goblin", x: 3200, y: 3200 };
const cow = { id: 2, name: "Cow", x: 3250, y: 3250 };
const mine = { id: 3, name: "My banker", x: 3222, y: 3218 };
const theirs = { id: 4, name: "Duck", x: 3230, y: 3230 };

/** A repo at an old commit whose `next` commit is the update; `change` is what the player did in between. */
function world(t, newFiles, change) {
  const root = tempDir(t);
  git(root, "init", "-q", "-b", "main");
  const old = commit(root, { [`${SAVES}/Bans.txt`]: "", [`${SAVES}/plans.json`]: "old plans", [NPCS]: [goblin, cow], [CUSTOM]: { version: 1, rows: [] }, ".gitignore": "/.windows/\n*.sqlite*\n" });
  const next = commit(root, newFiles);
  git(root, "reset", "-q", "--hard", old);
  change(root);
  return { root, old, next, repo: gitIn(root) };
}
function update({ root, next, repo }) {
  const carried = takeOut(root, { git: repo, target: next });
  git(root, "reset", "-q", "--hard", next);
  return putBack(root, carried, { git: repo });
}
// How the game itself writes the file (AdminCommands.plugin.js, Document.CacheEditor.cjs).
const asTheGameWrites = value => `${JSON.stringify(value, null, 2)}\n`;

test("a ban list the player changed is kept, and a shipped file they didn't change is updated", t => {
  const w = world(t, { [`${SAVES}/plans.json`]: "new plans", [`${SAVES}/Bans.txt`]: "shipped" }, root => put(root, { [`${SAVES}/Bans.txt`]: "badguy\n" }));
  update(w);
  assert.equal(read(w.root, `${SAVES}/Bans.txt`), "badguy\n");
  assert.equal(read(w.root, `${SAVES}/plans.json`), "new plans");
});

test("saves git ignores and saves git doesn't know both survive", t => {
  const w = world(t, { [`${SAVES}/party-room.json`]: "shipped by the update" }, root => put(root, { [`${SAVES}/party-room.json`]: "my party hats", [`${SAVES}/players.sqlite`]: "characters" }));
  update(w);
  assert.equal(read(w.root, `${SAVES}/party-room.json`), "my party hats");
  assert.equal(read(w.root, `${SAVES}/players.sqlite`), "characters");
});

test("an NPC the player placed and one the update adds are both there", t => {
  const w = world(t, { [NPCS]: [goblin, theirs, cow] }, root => put(root, { [NPCS]: asTheGameWrites([goblin, cow, mine]) }));
  const result = update(w);
  assert.deepEqual(readJson(w.root, NPCS), [goblin, theirs, cow, mine]);
  assert.deepEqual(result, { merged: [NPCS], replaced: [] });
});

test("an NPC the player removed stays removed", t => {
  const w = world(t, { [NPCS]: [goblin, theirs, cow] }, root => put(root, { [NPCS]: asTheGameWrites([goblin]) }));
  update(w);
  assert.deepEqual(readJson(w.root, NPCS), [goblin, theirs]);
});

test("the same NPC changed by both: the update's is used and the player's file is saved", t => {
  const w = world(t, { [NPCS]: [goblin, { ...cow, x: 1 }] }, root => put(root, { [NPCS]: asTheGameWrites([goblin, { ...cow, x: 2 }]) }));
  const { replaced } = update(w);
  assert.deepEqual(readJson(w.root, NPCS), [goblin, { ...cow, x: 1 }]);
  assert.equal(replaced[0].file, NPCS);
  assert.deepEqual(JSON.parse(fs.readFileSync(replaced[0].savedAs, "utf8")), [goblin, { ...cow, x: 2 }]);
});

test("custom definitions made in the editor are kept, with the list the editor adds", t => {
  const row = { kind: "item", id: 50000 };
  const w = world(t, { [CUSTOM]: { version: 1, rows: [{ kind: "npc", id: 50000 }] } }, root => put(root, { [CUSTOM]: asTheGameWrites({ version: 1, rows: [row], assets: [{ id: 9 }] }) }));
  update(w);
  assert.deepEqual(readJson(w.root, CUSTOM), { version: 1, rows: [{ kind: "npc", id: 50000 }, row], assets: [{ id: 9 }] });
});

test("a file the player broke by hand doesn't stop the update", t => {
  const w = world(t, { [NPCS]: [goblin] }, root => put(root, { [NPCS]: "[ not json" }));
  const { replaced } = update(w);
  assert.deepEqual(readJson(w.root, NPCS), [goblin]);
  assert.equal(fs.readFileSync(replaced[0].savedAs, "utf8"), "[ not json");
});

test("going back to the old version gives back exactly what the player had", t => {
  const text = asTheGameWrites([goblin, cow, mine]);
  const w = world(t, { [NPCS]: [theirs] }, root => put(root, { [NPCS]: text, [`${SAVES}/Bans.txt`]: "badguy\n" }));
  const carried = takeOut(w.root, { git: w.repo, target: w.next });
  git(w.root, "reset", "-q", "--hard", w.next);
  putBack(w.root, carried, { git: w.repo });
  git(w.root, "reset", "-q", "--hard", w.old);
  putBack(w.root, carried, { git: w.repo });
  assert.equal(read(w.root, NPCS), text);
  assert.equal(read(w.root, `${SAVES}/Bans.txt`), "badguy\n");
});
