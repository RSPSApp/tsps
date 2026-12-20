"use strict";
// Every method of every namespace has a recorded reason for being allowed there (Reasons.PlayerSdk.js, the "Why here" column of
// API.md): a method without one fails the build, so a namespace cannot be extended without saying why. Stale reasons fail too.
// Run: node --test tests/player-sdk-reasons.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const { REASONS, classified, planMethods, llmMethods } = require("../scripts/player-sdk-api.cjs");
const { READ_SOURCES } = require("../plugins/player-sdk/Reads.PlayerSdk");

const SDK = path.join(__dirname, "..", "plugins", "player-sdk");
const flatOf = (item) => item.signature.replace(/\(.*/, "").replace(/^(static |async )+/, "");
const { items, admin, data } = classified();
const keys = [
  ...items.map((item) => `${item.group}.${item.as}`),
  ...admin.map((item) => `admin.${flatOf(item)}`),
  ...planMethods().map((item) => `plan.${item.signature.replace(/\(.*/, "").replace(/^async /, "")}`),
  ...llmMethods().map((item) => `llm.${item.name}`),
  ...data.map((item) => `data.${item.bucket}.${item.name}`),
];
const PLACEHOLDER = /^(todo|tbd|fixme|n\/a|none|-|\.\.\.|reason|why|needed|because|xxx)\b/i;

test("every method of all eight namespaces has a recorded reason", () => {
  const missing = keys.filter((key) => !REASONS[key]);
  assert.deepEqual(missing, [], "add each to plugins/player-sdk/Reasons.PlayerSdk.js (docs/player-sdk.md: How to extend each namespace)");
  for (const namespace of ["read", "queries", "write", "actions", "admin", "plan", "llm", "data"]) assert.ok(keys.some((key) => key.startsWith(`${namespace}.`)), namespace);
});

test("a reason is a real sentence: not empty, not a placeholder, one line, long enough to say something", () => {
  for (const key of keys) {
    const reason = REASONS[key];
    assert.equal(typeof reason, "string", key);
    assert.ok(reason.trim().length >= 12, `${key}: too short`);
    assert.ok(!PLACEHOLDER.test(reason.trim()), `${key}: placeholder`);
    assert.ok(!/\n/.test(reason), `${key}: one line`);
  }
});

test("no reason is stale: every entry names a method that exists", () => {
  const known = new Set(keys);
  const stale = Object.keys(REASONS).filter((key) => !known.has(key));
  assert.deepEqual(stale, [], "a reason for a method that is gone: delete it");
});

test("each kind of reason says what its namespace requires, and it is true", () => {
  const sourceOf = (name) => Object.entries(READ_SOURCES).find(([, names]) => names.includes(name))?.[0] ?? null;
  const itemsByKey = new Map(items.map((item) => [`${item.group}.${item.as}`, item]));
  const Files = require("./helpers/sdk-files.cjs");
  const bodies = ["Sdk.PlayerSdk.js", "Queries.PlayerSdk.js", "PlayerActions.PlayerSdk.js"].map((file) => Files.textOf(file)).join("\n");
  const messages = fs.readFileSync(path.join(SDK, "Messages.PlayerSdk.js"), "utf8") + bodies;
  for (const [key, reason] of Object.entries(REASONS)) {
    const [namespace, name] = [key.slice(0, key.indexOf(".")), key.slice(key.indexOf(".") + 1)];
    const item = itemsByKey.get(key);
    if (namespace === "read") {
      // Names its source, and the source is the one READ_SOURCES records for it (packets, static, rule or own).
      const named = reason.split(":")[0];
      assert.ok(["packets", "static", "own"].includes(named), `${key}: a read's reason starts with its source`);
      assert.equal(named, item.source, `${key}: the reason says ${named}, the classification says ${item.source}`);
      assert.notEqual(named, "server", key);
    } else if (namespace === "queries") {
      assert.match(reason, /^(derived from |a rule over )/, key);
      for (const dep of reason.replace(/^derived from /, "").replace(/, \.\.\.$/, "").split(", ")) {
        if (!/^(read|queries)\./.test(dep)) continue;
        assert.ok(itemsByKey.has(dep), `${key}: derived from ${dep}, which no longer exists`);
      }
    } else if (namespace === "write") {
      const type = /`([a-z_0-9]+)` client message/.exec(reason)?.[1];
      if (type) assert.ok(messages.includes(`"${type}"`), `${key}: the message type ${type} is not in the SDK any more`);
      else assert.match(reason, /sends (the one client message|nothing)/, key);
    } else if (namespace === "actions") {
      assert.match(reason, /^(composes |queries )/, key);
      for (const [, group, list] of reason.matchAll(/(writes|queries|reads|actions): ([^;]+)/g)) {
        for (const dep of list.replace(/, \.\.\.$/, "").split(", ")) {
          const prefix = { writes: "write", queries: "queries", reads: "read", actions: "actions" }[group];
          assert.ok([...itemsByKey.keys()].some((each) => each.startsWith(`${prefix}.`) && (each === `${prefix}.${dep}` || itemsByKey.get(each).signature.startsWith(dep) || itemsByKey.get(each).signature.replace(/^(async |static )+/, "").startsWith(dep))), `${key}: composes ${dep} (${group}), which no longer exists`);
        }
      }
    } else if (namespace === "admin") {
      assert.match(reason, /^server-only: /, `${key}: an admin reason says why only the server can do it`);
    } else if (namespace === "plan") {
      assert.ok(/plan|orchestrat|run|trigger|setup|parameter|who plays/i.test(reason), `${key}: a plan reason says why it is orchestration`);
    } else if (namespace === "llm") {
      assert.match(reason, /^the one non-client group: /, `${key}: an sdk.llm reason says it is the one group that is not a client's`);
    } else if (namespace === "data") {
      // sdk.data.<bucket>.<name>: the reason starts with the bucket, which is where the entry comes from; a server entry says why
      // neither the cache nor the db has it (the bucket's ceiling is in tests/player-sdk-data.test.cjs).
      const bucket = name.split(".")[0];
      assert.ok(["cache", "db", "server"].includes(bucket), `${key}: a data bucket is cache, db or server`);
      assert.ok(reason.startsWith(`${bucket}: `), `${key}: the reason starts with its bucket (${bucket}: ...)`);
      if (bucket === "server") assert.ok(reason.includes("; "), `${key}: a server entry says why neither the cache nor the db has it`);
    } else {
      assert.fail(`${key}: unknown namespace`);
    }
  }
});

test("API.md shows the Why here column for every method", () => {
  const text = fs.readFileSync(path.join(SDK, "API.md"), "utf8");
  assert.ok(!text.includes("MISSING REASON"));
  for (const header of text.split("\n").filter((line) => /^\| (Signature|Function) \|/.test(line))) assert.ok(/\| Who \| Why here \|/.test(header), header);
  for (const key of keys) assert.ok(text.includes(REASONS[key].replace(/\|/g, "\\|")), `${key}: its reason is not in API.md`);
});
