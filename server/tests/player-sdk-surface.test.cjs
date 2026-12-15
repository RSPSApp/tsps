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
const { CLIENT_READS, HIDDEN_READS } = require("../plugins/player-sdk/Reads.PlayerSdk");
const { BotServer, PLAYER_ACTIONS } = require("../plugins/player-sdk/Server.PlayerSdk");
const { PlayerSDK } = require("../plugins/player-sdk/Sdk.PlayerSdk");

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const full = path.join(dir, e.name);
  return e.isDirectory() ? walk(full) : e.name.endsWith(".js") ? [full] : [];
});
const code = (file) => fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

test("every BotServer method is classified: client read, hidden read (ratcheted) or admin", () => {
  const methods = Object.getOwnPropertyNames(BotServer.prototype).filter((n) => n !== "constructor");
  const known = new Set([...CLIENT_READS, ...HIDDEN_READS]);
  // The admin surface (the agent MCP's): everything else. A name in both lists is a mistake.
  assert.deepEqual(CLIENT_READS.filter((n) => HIDDEN_READS.includes(n)), []);
  for (const name of known) assert.ok(methods.includes(name), `${name} is listed as a read but BotServer has no such method`);
  const ADMIN = methods.filter((n) => !known.has(n));
  // A hack must never be a read: every own-player hack is admin.
  for (const hack of ["resetCombat", "setFollowing", "queueRoute", "holdMovement", "setup"]) assert.ok(ADMIN.includes(hack), `${hack} must stay admin`);
  const fixture = path.join(__dirname, "fixtures", "player-sdk-admin.json");
  if (process.env.SURFACE_RECORD) fs.writeFileSync(fixture, JSON.stringify(ADMIN.sort(), null, 2) + "\n");
  assert.deepEqual(ADMIN.sort(), JSON.parse(fs.readFileSync(fixture, "utf8")), "a new BotServer method must be listed as a client read in Reads.PlayerSdk, or it is admin (then record with SURFACE_RECORD=1 and justify it)");
});

test("sdk itself carries each client read and no hidden read, no admin, no server", () => {
  const sdk = new PlayerSDK({ core: {}, username: "Bot" });
  for (const name of CLIENT_READS) assert.equal(typeof sdk[name], "function", name);
  for (const name of HIDDEN_READS) assert.ok(!(name in sdk) || !["isBot", "instance", "npcClusters", "recentDamagers", "damagedBy", "timerActive"].includes(name), `sdk.${name} would be a hidden fact`);
  assert.equal(sdk.server, undefined);
  assert.throws(() => sdk.admin, /sdk\.admin is for the agent MCP/);
  assert.throws(() => sdk.plan, /not for scripts/);
});

test("no script names sdk.plan, sdk.admin or sdk.server, or an own-player hack", () => {
  const offenders = [];
  for (const file of walk(SCRIPTS)) {
    const src = code(file);
    for (const pattern of [/\bsdk\.(plan|admin|server)\b/, /\bsdk\??\.(plan|admin|server)\b/, new RegExp(`\\.(${PLAYER_ACTIONS.filter((n) => !["client", "forceChat", "setAttribute"].includes(n)).join("|")})\\(`)]) {
      if (pattern.test(src)) offenders.push(`${path.relative(SCRIPTS, file)}: ${pattern}`);
    }
  }
  assert.deepEqual(offenders, []);
});

// The ratchet: scripts that still read a fact no client could know. It only shrinks; the way out is
// a plan parameter, a message through a game channel, or a client-visible equivalent.
test("hidden reads in scripts only shrink (script-hidden-reads.json)", () => {
  const re = new RegExp(`\\.(${HIDDEN_READS.filter((n) => !["on", "every"].includes(n)).join("|")})\\??\\.?\\(|\\b(?:S|server\\(\\))\\.(on|every)\\(`, "g");
  const found = {};
  for (const file of walk(SCRIPTS)) {
    const names = [...new Set([...code(file).matchAll(re)].map((m) => m[1] ?? m[2]))].sort();
    if (names.length) found[path.relative(SCRIPTS, file)] = names;
  }
  const fixture = path.join(__dirname, "fixtures", "script-hidden-reads.json");
  if (process.env.SURFACE_RECORD) fs.writeFileSync(fixture, JSON.stringify(found, null, 2) + "\n");
  const allowed = JSON.parse(fs.readFileSync(fixture, "utf8"));
  const added = [];
  for (const [file, names] of Object.entries(found)) for (const n of names) if (!(allowed[file] ?? []).includes(n)) added.push(`${file}: ${n}`);
  assert.deepEqual(added, [], "a script reads a fact no client could know: use plan data or a client-visible read (run with SURFACE_RECORD=1 only after REMOVING reads)");
});
