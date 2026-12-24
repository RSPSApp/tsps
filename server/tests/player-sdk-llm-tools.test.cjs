"use strict";
// The tools boundary (LlmTools.PlayerSdk.js): a model that sdk.llm runs reaches its own bot's four client groups and nothing
// else. Run: node --test tests/player-sdk-llm-tools.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { core } = require("./helpers/sdk-core.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const Tools = require("../plugins/player-sdk/llm/LlmTools.PlayerSdk");
const { typesCommand } = require("../plugins/player-sdk/client/write/Messages.PlayerSdk");
const DESCRIBED = require("../plugins/player-sdk/llm-tools.json");

const GROUPS = ["read", "queries", "write", "actions"];
const CLIENT_GROUPS = Object.fromEntries(GROUPS.map((group) => [group, {}]));
for (const name of Object.keys(DESCRIBED)) {
  const [group, method] = [name.slice(0, name.indexOf("_")), name.slice(name.indexOf("_") + 1)];
  CLIENT_GROUPS[group][method] = true;
}

/** A stand-in sdk with every described method as a spy, plus the things a model must never reach. */
function fakeSdk() {
  const ran = [];
  const sdk = { ran };
  for (const group of GROUPS) {
    const object = {};
    for (const method of Object.keys(CLIENT_GROUPS[group])) object[method] = (...args) => { ran.push(`${group}_${method}`); return { ok: true, args }; };
    sdk[group] = Object.freeze(object);
  }
  sdk.client = Object.freeze(Object.fromEntries(GROUPS.map((group) => [group, sdk[group]])));
  for (const group of GROUPS) delete sdk[group];
  sdk.client = Object.freeze({ ...sdk.client, read: Object.freeze({ ...sdk.client.read, getPlayer: () => { ran.push("read_getPlayer"); return { name: "Bot" }; }, walkIntoWall: () => { throw new Error("I can't reach that!".padEnd(400, "!")); } }) });
  sdk.admin = { setup: () => ran.push("admin_setup") };
  sdk.plan = { brain: () => ran.push("plan_brain") };
  sdk.llm = { run: () => ran.push("llm_run") };
  sdk.server = { x: () => ran.push("server_x") };
  return sdk;
}

test("the view is the four client groups exactly", () => {
  const view = Tools.toolView(fakeSdk());
  assert.deepEqual(Object.keys(view), GROUPS);
  assert.ok(Object.isFrozen(view));
});

test("every manifest name is <group>_<method> of the four groups, with an args array as input", () => {
  const view = Tools.toolView(fakeSdk());
  const { names } = Tools.effectiveTools(view);
  const manifest = Tools.manifest(view, names);
  assert.ok(manifest.length > 50);
  for (const tool of manifest) {
    assert.match(tool.name, /^(read|queries|write|actions)_[A-Za-z][A-Za-z0-9]*$/);
    assert.equal(tool.input_schema.type, "object");
    assert.equal(tool.input_schema.properties.args.type, "array");
    assert.ok(tool.description.length > 0 && tool.description.length <= 600);
  }
  assert.match(manifest.find((tool) => tool.name === "actions_walkTo").description, /walkTo\(x, y/);
});

test("the default set: reads, queries, say, getting about, combat, skilling and waits; never trading, banks, drops or the Grand Exchange", () => {
  const { names } = Tools.effectiveTools(Tools.toolView(fakeSdk()));
  for (const name of ["read_getChat", "read_getInventory", "write_say", "actions_walkTo", "actions_attack"]) assert.ok(names.has(name), name);
  for (const [name, { section }] of Object.entries(DESCRIBED)) {
    if (["Trading with players", "Banks and shops", "The Grand Exchange", "Items", "Clicking things"].includes(section)) assert.equal(names.has(name), false, `${name} (${section}) is on by default`);
  }
  for (const name of names) if (name.startsWith("write_")) assert.equal(name, "write_say");
  assert.equal(names.has("actions_dropItem"), false);
});

test("dispatch reaches only the granted names of the four groups; nothing else runs", async () => {
  const sdk = fakeSdk();
  const view = Tools.toolView(sdk);
  const { names } = Tools.effectiveTools(view);
  for (const name of ["admin_setup", "plan_brain", "llm_run", "server_x", "read___proto__", "read_constructor", "read_toString", "read_nope", "actions_dropItem", "actions_offerTrade", "", "read", "_getPlayer", "read_getPlayer.call"]) {
    const result = await Tools.dispatch(view, names, name, { args: [] });
    assert.equal(result.status, "rejected", name);
  }
  assert.deepEqual(sdk.ran, []);
  const ok = await Tools.dispatch(view, names, "read_getPlayer", { args: [] });
  assert.equal(ok.status, "ok");
  assert.deepEqual(ok.result, { name: "Bot" });
  assert.deepEqual(sdk.ran, ["read_getPlayer"]);
});

test("narrowing: a policy or script naming a tool outside the four groups is ignored and reported; the script narrows the policy", () => {
  const view = Tools.toolView(fakeSdk());
  const wide = Tools.effectiveTools(view, ["read_getPlayer", "actions_dropItem", "admin_setup", "plan_brain"]);
  assert.deepEqual([...wide.names].sort(), ["actions_dropItem", "read_getPlayer"]);
  assert.deepEqual(wide.ignored.sort(), ["admin_setup", "plan_brain"]);
  const narrow = Tools.effectiveTools(view, ["read_getPlayer", "actions_dropItem"], ["read_getPlayer", "actions_attack", "server_x"]);
  assert.deepEqual([...narrow.names], ["read_getPlayer"]); // actions_attack is not in the policy: the script cannot widen it
  assert.deepEqual(narrow.ignored, ["server_x"]);
  const byDefault = Tools.effectiveTools(view, undefined, ["read_getChat", "actions_offerTrade"]);
  assert.deepEqual([...byDefault.names], ["read_getChat"]);
});

test("arguments: more than maxArgs or an oversized one is rejected; a long string is cut to maxArgChars", async () => {
  const sdk = fakeSdk();
  const view = Tools.toolView(sdk);
  const names = new Set(["write_say", "actions_walkTo"]);
  assert.equal((await Tools.dispatch(view, names, "actions_walkTo", { args: Array(9).fill(1) })).status, "rejected");
  let deep = 1;
  for (let i = 0; i < 400; i++) deep = [deep];
  assert.equal((await Tools.dispatch(view, names, "actions_walkTo", { args: [deep] })).status, "rejected");
  assert.equal((await Tools.dispatch(view, names, "actions_walkTo", { args: [{ big: "x".repeat(2000) }] })).status, "rejected");
  const said = await Tools.dispatch(view, names, "write_say", { args: ["y".repeat(5000)] });
  assert.equal(said.status, "ok");
  assert.equal(said.result.args[0].length, 500);
  assert.equal((await Tools.dispatch(view, names, "write_say", "not an object")).status, "ok"); // no args: called with none
  assert.equal(sdk.ran.length, 2);
});

test("a tool that throws comes back as an error result, cut to 200 characters", async () => {
  const sdk = fakeSdk();
  const view = Tools.toolView(sdk);
  const out = await Tools.dispatch(view, new Set(["read_walkIntoWall"]), "read_walkIntoWall", { args: [] });
  assert.equal(out.status, "error");
  assert.ok(out.error.length <= 200);
  assert.match(out.error, /can't reach/);
});

test("drill: a view with a fifth group fails the boundary", () => {
  const view = Tools.toolView(fakeSdk());
  const tampered = { ...view, admin: { setup() {} } };
  assert.notDeepEqual(Object.keys(tampered), GROUPS);
  assert.equal(Tools.effectiveTools(tampered, ["admin_setup"]).names.has("admin_setup"), false);
});

// ---- Hard limits no plan policy can lift (a model must not be able to jailbreak the script it serves) ----

const { READ_SOURCES } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");

test("no policy gives a model the script's own reads, a raw message, logout or abuse reports", async () => {
  const sdk = fakeSdk();
  const view = Tools.toolView(sdk);
  const never = [...READ_SOURCES.own.filter((name) => name !== "self").map((name) => `read_${name}`), "write_send", "write_logout", "write_reportAbuse"];
  for (const name of never) assert.ok(Tools.NEVER.has(name), `${name} is not on the never list`);
  const defaults = Tools.effectiveTools(view).names;
  const listed = Tools.effectiveTools(view, never);
  for (const name of never) {
    assert.equal(defaults.has(name), false, `${name} is on by default`);
    assert.equal(listed.names.has(name), false, `a policy turned ${name} on`);
    assert.ok(listed.ignored.includes(name), `${name} not reported as ignored`);
    assert.equal(Tools.manifest(view, new Set([name])).length, 0, `${name} reached the manifest`);
    const out = await Tools.dispatch(view, new Set([name]), name, { args: [null, "script:x", 1] });
    assert.equal(out.status, "rejected", name);
  }
  assert.deepEqual(sdk.ran, []);
  assert.ok(defaults.has("read_self"), "the bot's own handle stays a read");
});

test("every line the server runs as a command is one commandLike refuses, whatever character it starts with", (t) => {
  // What the server does with the line (ChatPacketListener.handleText), not a copy of its rule.
  const ran = [];
  t.mock.method(PluginManager, "emitCommand", (event) => { ran.push(event.base); return true; });
  t.mock.method(PluginManager, "emitSocialPacket", () => true);
  const player = { getHitpoints: () => 10, getUsername: () => "Bot One", getHostAddress: () => "", sendMessage() {} };
  let commands = 0;
  for (let code = 0; code < 0x10000; code++) {
    const line = `${String.fromCharCode(code)}::item 995 1`;
    ran.length = 0;
    core.ChatPacketListener.handleText(player, line);
    if (!ran.length) continue;
    commands += 1;
    assert.ok(Tools.commandLike(line), `a line starting with character ${code} runs as a command`);
    assert.ok(typesCommand(line), `say counts a line starting with character ${code} as a command`);
  }
  assert.ok(commands > 30, `${commands} leading characters run a command`);
});

test("text a model sends can never become a '::' command, however it is wrapped", async () => {
  const sdk = fakeSdk();
  const view = Tools.toolView(sdk);
  const tools = new Set(["write_say", "write_privateMessage", "write_clanChat", "write_textDialog", "actions_clickDialogByText"]);
  const attempts = [
    ["write_say", ["::item 995 1000"]], ["write_say", [":item"]], ["write_say", ["<::item 995 1000"]], ["write_say", [" <>::item"]],
    ["write_say", ["<<>>::master"]], ["write_say", ["\u0001::item"]], ["write_privateMessage", ["Mallory", "<\u007f>::item"]], ["write_say", [">\t::tele 3093 3493"]], ["write_privateMessage", ["Mallory", "<::item 995 1"]],
    ["write_clanChat", [{ text: "<::item 995 1" }]], ["write_textDialog", [["ok", { deep: ["<::item"] }]]], ["actions_clickDialogByText", ["<::bank"]],
  ];
  for (const [name, args] of attempts) {
    const out = await Tools.dispatch(view, tools, name, { args });
    assert.equal(out.status, "rejected", `${name} ${JSON.stringify(args)}`);
  }
  assert.deepEqual(sdk.ran, []);
  for (const text of ["hello :)", "a<::b", "lol ::", "<3", "<b>::master (the tag leaves b::master, not a command)"]) assert.equal((await Tools.dispatch(view, tools, "write_say", { args: [text] })).status, "ok", text);
});
