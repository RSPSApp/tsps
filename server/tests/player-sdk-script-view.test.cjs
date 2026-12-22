"use strict";

// A script is handed a view of the sdk without the server's own objects: no player(), core, owner or rules.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scriptView } = require("../plugins/player-sdk/runtime/Script.PlayerSdk");

test("a script's sdk view hides the server's player, core, owner and rules", () => {
  const sdk = { allowAnyPlayer: true, core: {}, owner: {}, queryEngine: {}, player() { return {}; }, client: { read: { tick: () => 7 }, write: {}, queries: {}, actions: {} } };
  const view = scriptView(sdk);
  for (const name of ["player", "core", "owner", "queryEngine"]) assert.throws(() => view[name], /not part of what a client sees/);
  assert.equal(view.client.read.tick(), 7, "the group's own methods still run");
  assert.deepEqual(Object.keys(view.client.write), []);
});

// A script reaches the rules object through shared modules (`server()`), so the admin names must not appear in script code:
// who is a bot, the damage map, every player in the world and the plugin config are the plan's (briefing) or the admin's.
test("no script calls an admin rule by name", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const admin = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "player-sdk-admin.json"), "utf8"))
    .filter((name) => !["every", "on", "resolve", "mayAct", "ask", "config"].includes(name));
  const root = path.join(__dirname, "../plugins/bots/bot-scripts");
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []);
  const found = [];
  for (const file of walk(root)) {
    const text = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const name of admin) if (new RegExp(`(?<!Briefing)\\.${name}\\(`).test(text)) found.push(`${path.relative(root, file)}: ${name}`);
  }
  assert.deepEqual(found, []);
});
