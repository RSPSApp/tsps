"use strict";

// The design principle, enforced: `sdk` is exactly what a client could see and do; bot scripts use
// only `sdk`, never `sdk.plan`, `sdk.admin` or the old `sdk.server`. See AGENTS.md.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();

const SERVER = path.join(__dirname, "..");
const SCRIPTS = path.join(SERVER, "plugins", "bots", "bot-scripts");
const { CLIENT_READS, PLAN_READS } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");
const { ClientQueries, PLAYER_ACTIONS } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name);
  return e.isDirectory() ? walk(full) : e.name.endsWith(".js") ? [full] : [];
});
const code = (file) => fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

test("every ClientQueries method is classified: client read, plan read (the briefing's) or admin", () => {
  const methods = Object.getOwnPropertyNames(ClientQueries.prototype).filter((n) => n !== "constructor" && !n.startsWith("_"));
  const { DATA_NAMES, MOVED_TO_QUERIES } = require("../plugins/player-sdk/runtime/Reads.PlayerSdk");
  const known = new Set([...CLIENT_READS, ...PLAN_READS, ...DATA_NAMES]);
  // The admin surface (the agent MCP's): everything else. A name in both lists is a mistake.
  assert.deepEqual(CLIENT_READS.filter((n) => PLAN_READS.includes(n)), []);
  for (const name of known) assert.ok(methods.includes(name), `${name} is listed as a read but ClientQueries has no such method`);
  const ADMIN = methods.filter((n) => !known.has(n));
  // A hack must never be a read: every own-player hack is admin.
  for (const hack of ["resetCombat", "setFollowing", "queueRoute", "holdMovement", "setup"]) assert.ok(ADMIN.includes(hack), `${hack} must stay admin`);
  const fixture = path.join(__dirname, "fixtures", "player-sdk-admin.json");
  if (process.env.SURFACE_RECORD) fs.writeFileSync(fixture, JSON.stringify(ADMIN.sort(), null, 2) + "\n");
  assert.deepEqual(ADMIN.sort(), JSON.parse(fs.readFileSync(fixture, "utf8")), "a new ClientQueries method must be listed as a client read in Reads.PlayerSdk, or it is admin (then record with SURFACE_RECORD=1 and justify it)");
});

test("sdk itself carries each client read and no hidden read, no admin, no server", () => {
  const sdk = new PlayerSDK({ core: {}, username: "Bot" });
  for (const name of CLIENT_READS) assert.equal(typeof sdk[name], "function", name);
  assert.equal(sdk.client.read.client, undefined, "read.client(handle) is gone");
  assert.equal(sdk.client.read.forceChat, undefined, "forceChat is sdk.admin's; a script speaks with client.write.say");
  for (const name of PLAN_READS) assert.ok(!(name in sdk) || !["isBot", "instance"].includes(name), `sdk.${name} would be a hidden fact`);
  assert.equal(sdk.server, undefined);
  assert.throws(() => sdk.admin, /sdk\.admin is for the agent MCP/);
  assert.throws(() => sdk.plan, /sdk\.plan is for the agent MCP/);
});

test("no script names sdk.plan, sdk.admin or sdk.server, or an own-player hack", () => {
  const offenders = [];
  for (const file of walk(SCRIPTS)) {
    const src = code(file);
    for (const pattern of [/\bsdk\.(plan|admin|server)\b/, /\bsdk\??\.(plan|admin|server)\b/, new RegExp(`\\.(${PLAYER_ACTIONS.filter((n) => !["setAttribute"].includes(n)).join("|")})\\(`)]) {
      if (pattern.test(src)) offenders.push(`${path.relative(SCRIPTS, file)}: ${pattern}`);
    }
  }
  assert.deepEqual(offenders, []);
});

// No debt left: a script reads nothing a client could not know. What the plan knows reaches it as its `briefing`
// parameter (written by plugins/bots/Briefing.Bots.js), never as a read.
test("no script reads a plan fact, imports the reads module or touches the server's event bus", () => {
  const re = new RegExp(`(?<!Briefing)\\.(${PLAN_READS.filter((n) => !["on", "every"].includes(n)).join("|")})\\??\\.?\\(|\\b(?:S|server\\(\\)|sdk)\\.(on|every)\\(`, "g");
  const found = {};
  for (const file of walk(SCRIPTS)) {
    const src = code(file);
    const names = [...new Set([...src.matchAll(re)].map((m) => m[1] ?? m[2]))].sort();
    if (/withHidden|Reads\.PlayerSdk|planView/.test(src)) names.push("(imports the reads module)");
    if (names.length) found[path.relative(SCRIPTS, file)] = names;
  }
  assert.deepEqual(found, {}, "a script reads a fact no client could know: have the plan put it in the briefing (plugins/bots/Briefing.Bots.js) and read it from ctx.params.briefing");
});
