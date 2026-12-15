"use strict";

// The plan's briefing and the client-only view: what reaches a script as an argument, and what a script's own
// client does not show. See docs/agents/bot-scripts.md ("Insider knowledge").

const assert = require("node:assert/strict");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const Scripts = require("../plugins/player-sdk/Script.PlayerSdk");
const Briefing = require("../plugins/bots/bot-scripts/Briefing.BotScripts");
const DamageMemory = require("../plugins/bots/bot-scripts/pvp/DamageMemory.BotScripts");
const { viewOfServer, planViewOf } = require("../plugins/player-sdk/Reads.PlayerSdk");

test("the briefing is a hidden json parameter the plan can change while the script runs", () => {
  const script = Scripts.defineBotScript({ id: "briefed", name: "Briefed", params: { briefing: Briefing.PARAM }, liveParams: true, tick() {} });
  assert.deepEqual(Scripts.resolveParams(script, {}).briefing, {});
  assert.deepEqual(Scripts.resolveParams(script, { briefing: { bots: ["a"] } }).briefing, { bots: ["a"] });
  assert.throws(() => Scripts.resolveParams(script, { briefing: [1] }), /must be an object/);
  assert.equal(Scripts.describeParams(script, { briefing: { bots: ["a"] } }), "Default", "a hidden parameter is not listed");
  const ctx = { params: Scripts.resolveParams(script, {}) };
  const sdk = { name: () => "Bot", self: () => "me" };
  Briefing.keep({ sdk, params: ctx.params });
  assert.equal(Briefing.isBot(sdk, "x"), false);
  const execution = { status: "running", live: { script, ctx } };
  assert.equal(Scripts.applyLiveParams(execution, { briefing: { bots: ["x"], instance: 7 } }), true);
  assert.equal(Briefing.isBot({ ...sdk, name: (h) => (h === "x" ? "X" : "Bot") }, "x"), true);
  assert.equal(Briefing.of(sdk).instance, 7);
});

test("what a script saw of the fights is its own memory, not the server's damage map", () => {
  DamageMemory.reset();
  const names = { me: "Me", a: "Alice", b: "Bob" };
  const S = {
    self: () => "me", name: (h) => names[h], isPlayer: () => true, nearbyPlayers: () => ["a", "b"],
    target: (h) => (h === "a" ? "b" : null), attacker: (h) => (h === "b" ? "a" : null),
  };
  DamageMemory.observe(S, 1000);
  assert.deepEqual(DamageMemory.damagersOf(S, "b", 2000).map((e) => e.name), ["alice"]);
  assert.deepEqual(DamageMemory.damagersOf(S, "b", 1000 + 91_000), [], "forgotten after a while");
});

test("a script's client shows another player only on screen, and none of their private state", () => {
  const where = { me: { x: 100, y: 100, z: 0 }, near: { x: 105, y: 100, z: 0 }, far: { x: 900, y: 900, z: 0 } };
  const server = {
    actor: "self", self: () => "me", name: (h) => h, isPlayer: () => true, location: (h) => where[h],
    playerNamed: (name) => name, online: () => true, connected: () => true,
    specialActive: () => true, clanChannel: () => "clan", inventory: () => [1], isBot: () => true,
  };
  const view = viewOfServer(server);
  assert.equal(view.playerNamed("near"), "near");
  assert.equal(view.playerNamed("far"), null, "a client does not look a stranger up across the world");
  assert.equal(view.online("far"), false);
  assert.equal(view.online("near"), true);
  assert.equal(view.specialActive("near"), false, "another player's special bar is not shown");
  assert.equal(view.specialActive("me"), true);
  assert.equal(view.clanChannel("near"), null);
  assert.throws(() => view.inventory("near"), /only its own/);
  assert.equal(view.isBot, undefined, "no plan fact on a script's view");
  assert.equal(planViewOf(server).isBot("x"), true, "the plan side reads it, to write the briefing");
});
