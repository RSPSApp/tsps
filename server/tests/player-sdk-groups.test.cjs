// Run: node --test tests/player-sdk-groups.test.cjs
//
// The four groups on sdk (read, write, queries, actions) and what each may call. Dependencies point one way:
// actions use queries, reads and writes; queries use only reads (and other queries); a read calls no write;
// a write sends exactly one client message.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const Groups = require("../plugins/player-sdk/Groups.PlayerSdk");
const { PlayerSDK } = require("../plugins/player-sdk/Sdk.PlayerSdk");
const { PlayerActions } = require("../plugins/player-sdk/PlayerActions.PlayerSdk");
const { CLIENT_READS } = require("../plugins/player-sdk/Reads.PlayerSdk");

const DIR = path.join(__dirname, "../plugins/player-sdk");

/** Method name -> body text of a class in a source file (brace matching, strings and comments are not special-cased). */
function bodies(file, className) {
  const text = fs.readFileSync(path.join(DIR, file), "utf8");
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`class ${className}`));
  const end = lines.findIndex((line, i) => i > start && line === "}");
  const out = new Map();
  for (let i = start + 1; i < end; i++) {
    const match = /^ {2}(?:static )?(?:async )?(?:get )?([a-zA-Z_#]\w*)\(.*\) \{$/.exec(lines[i]);
    if (!match || ["if", "for", "while", "switch", "catch"].includes(match[1])) continue;
    let j = i + 1;
    while (j < end && lines[j] !== "  }") j++;
    out.set(match[1], lines.slice(i + 1, j).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""));
    i = j;
  }
  return out;
}

const sdkBodies = bodies("Sdk.PlayerSdk.js", "PlayerSDK");
const queryBodies = bodies("Queries.PlayerSdk.js", "ClientQueries");
const actionBodies = bodies("PlayerActions.PlayerSdk.js", "PlayerActions");
const layout = Groups.layout(PlayerSDK, PlayerActions);
const namesIn = (group) => [...layout[group].values()].filter((entry) => entry.owner === "sdk").map((entry) => entry.name);

// A call that sends a client message or waits: what a read or a query must never do.
const SENDS = /\bthis\.(?:#?send\w*|#?queue\w*|say|dm|logout|clickInterfaceOption|clickDialogByText)\(|\bthis\.sdk\.(?:write|actions)\./;
const WAITS = /\bthis\.(?:wait\w*|checkpoint|clickTransport)\(|\bawait\b/;

test("the four groups exist, hold no method twice and cover every client read", () => {
  assert.deepEqual(Groups.GROUP_NAMES, ["read", "write", "queries", "actions"]);
  for (const name of CLIENT_READS) {
    const where = Groups.classify(name);
    assert.ok(where && ["read", "queries"].includes(where.group), `${name} is a client read, so a read or a query (was ${where?.group})`);
  }
  assert.ok(layout.read.size > 0 && layout.write.size > 0 && layout.queries.size > 0 && layout.actions.size > 0);
});

test("a read sends no message and waits for nothing", () => {
  const bad = [];
  for (const name of namesIn("read")) {
    const body = sdkBodies.get(name) ?? queryBodies.get(name);
    if (body && (SENDS.test(body) || /\bthis\.wait\w*\(/.test(body))) bad.push(name);
  }
  assert.deepEqual(bad, []);
});

test("a query calls only reads and other queries: no message, no wait", () => {
  const bad = [];
  for (const name of namesIn("queries")) {
    const body = sdkBodies.get(name) ?? queryBodies.get(name);
    if (body && (SENDS.test(body) || WAITS.test(body.replace(/await this\.\w*[Pp]ath\w*\(/g, "")))) bad.push(name);
  }
  assert.deepEqual(bad, []);
});

// Writes that are one gesture but more than one message, each with its reason; this list only shrinks.
const MULTI_MESSAGE = {
  sendBankWithdraw: "Withdraw-X: the click, then the typed amount the client sends next",
  sendBankDeposit: "Deposit-X: the click, then the typed amount the client sends next",
  sendSetAutocast: "the autocast selector is a short run of widget clicks a client makes in a row",
};

test("a write sends one client message at most, but for the named multi-message gestures", () => {
  const bad = [];
  for (const name of namesIn("write")) {
    if (MULTI_MESSAGE[name]) continue;
    const body = sdkBodies.get(name);
    if (!body) continue;
    // `return this.send(...)` branches exclude each other (one per call); any other send adds one.
    const count = (re) => (body.match(re) ?? []).length;
    const returned = count(/\breturn this\.(?:#?send\w*|#?queue\w*)\(/g);
    const sends = count(/\bthis\.(?:#?send\w*|#?queue\w*)\(/g) - returned + (returned ? 1 : 0);
    if (sends > 1) bad.push(`${name}: ${sends}`);
  }
  assert.deepEqual(bad, [], "a write that sends several messages is an action");
});

test("every excused multi-message write still exists (the list only shrinks)", () => {
  assert.deepEqual(Object.keys(MULTI_MESSAGE).filter((name) => !namesIn("write").includes(name)), []);
});

test("an action reaches the SDK only through the groups, never a flat method", () => {
  const flat = [...Groups.flatNames(PlayerSDK, PlayerActions).keys()].filter((name) => !["send", "sendNow"].includes(name));
  const bad = [];
  for (const [name, body] of actionBodies) {
    for (const match of body.matchAll(/\bthis\.sdk\.(\w+)/g)) {
      const member = match[1];
      if (Groups.GROUP_NAMES.includes(member)) continue;
      if (["username", "core", "data", "allowAnyPlayer", "attribute", "setAttribute", "log", "state", "params", "execution"].includes(member)) continue;
      if (flat.includes(member)) bad.push(`${name}: this.sdk.${member}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("an action does not reach into another group's implementation: reads and queries never call actions", () => {
  const bad = [];
  for (const group of ["read", "queries"]) {
    for (const name of namesIn(group)) {
      const body = sdkBodies.get(name) ?? queryBodies.get(name) ?? "";
      if (/\bthis\.sdk\.actions\.|new PlayerActions/.test(body)) bad.push(`${group}.${name}`);
    }
  }
  assert.deepEqual(bad, []);
});

test("the grouped sdk answers with the same functions as the flat class", () => {
  const sdk = Object.create(PlayerSDK.prototype);
  for (const group of Groups.GROUP_NAMES) assert.equal(Object.isFrozen(sdk[group]), true, `${group} is frozen`);
  assert.equal(typeof sdk.read.getInventory, "function");
  assert.equal(typeof sdk.write.useItem, "function");
  assert.equal(typeof sdk.queries.findPath, "function");
  assert.equal(typeof sdk.actions.waitForTicks, "function");
});
