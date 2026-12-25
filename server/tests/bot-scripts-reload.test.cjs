"use strict";
// Run: node --test tests/bot-scripts-reload.test.cjs
// The bot script files loaded again without a server restart (plugins/bots/ScriptFiles.Bots.js, Script.PlayerSdk replaceScripts).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, afterEach } = require("node:test");
const { createScriptFiles } = require("../plugins/bots/ScriptFiles.Bots");
const Scripts = require("../plugins/player-sdk/runtime/Script.PlayerSdk");

afterEach(() => Scripts.resetScripts());

const script = (id, name) => `module.exports = { script: { id: "${id}", name: ${name}, description: "d", run() {} } };`;

/** A folder with script `a`, and `b`, which takes its name from a helper file; both collected into the SDK's registry. */
function setup(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "bot-scripts-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const write = (file, text) => fs.writeFileSync(path.join(folder, file), text);
  write("A.script.js", script("a", '"one"'));
  write("Name.Helper.js", 'module.exports = "one";');
  write("B.script.js", script("b", 'require("./Name.Helper")'));
  const files = createScriptFiles(folder);
  Scripts.collectScripts((_name, event) => files.register(event), (line) => assert.fail(line));
  const reload = () => files.reload((next) => {
    Scripts.replaceScripts([...next.changed, ...next.removed], next.scripts);
    return { changed: next.changed, added: next.added, removed: next.removed };
  });
  return { folder, write, reload, nameOf: (id) => Scripts.getScript(id)?.name };
}

test("a reload takes the changed script only, and leaves the others the very same object", (t) => {
  const { write, reload, nameOf } = setup(t);
  const b = Scripts.getScript("b");
  write("A.script.js", script("a", '"two"'));
  assert.deepEqual(reload(), { changed: ["a"], added: [], removed: [] });
  assert.equal(nameOf("a"), "two");
  assert.equal(Scripts.getScript("b"), b);
  assert.deepEqual(reload(), { changed: [], added: [], removed: [] }, "nothing changed since");
});

test("a changed helper file changes the scripts that require it", (t) => {
  const { write, reload, nameOf } = setup(t);
  write("Name.Helper.js", 'module.exports = "two";');
  assert.deepEqual(reload().changed, ["b"]);
  assert.equal(nameOf("b"), "two");
});

test("new and deleted files come and go, and a file takes the place of a draft of its id", (t) => {
  const { folder, write, reload, nameOf } = setup(t);
  Scripts.defineDraft({ id: "c", name: "draft", description: "d", params: {}, run() {} });
  write("C.script.js", script("c", '"file"'));
  fs.rmSync(path.join(folder, "A.script.js"));
  assert.deepEqual(reload(), { changed: [], added: ["c"], removed: ["a"] });
  assert.equal(nameOf("c"), "file");
  assert.equal(Scripts.getScript("c").draft, undefined);
  assert.equal(nameOf("a"), undefined);
});

test("all or nothing: a file that does not load, a bad script or a doubled id leaves every script as it was, and a fix then loads", (t) => {
  const { write, reload, nameOf } = setup(t);
  write("A.script.js", script("a", '"two"'));
  for (const [bad, message] of [["const = 1;", /B\.script\.js/], ['module.exports = {};', /export \{ script \}/], [script("a", '"x"'), /used twice/],
    ['module.exports = { script: { id: "b", name: "no style" } };', /./]]) {
    write("B.script.js", bad);
    assert.throws(reload, message);
    assert.equal(nameOf("a"), "one");
    assert.equal(nameOf("b"), "one");
  }
  write("B.script.js", script("b", '"three"'));
  assert.deepEqual(reload().changed, ["a", "b"]);
  assert.equal(nameOf("b"), "three");
});
