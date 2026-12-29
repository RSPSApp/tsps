"use strict";

// The ways in for installed plugins (docs/custom-content.md, "Skills, quests and other content").

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
require("../dist/game/cache/CachePipeline").CachePipeline.initialize();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Skill } = require("../dist/game/model/Skill");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const { RemoteView } = require("../dist/game/RemoteView");
const { groundLocation } = require("../dist/game/GroundLocation");
const { attackOwned } = require("../dist/game/content/combat/OwnedNpc");
const { encodeContentData } = require("../dist/net/protocol/ClientProtocol");
const ClientContent = require("../plugins/world/ClientContent.plugin");
const ContentServices = require("../plugins/world/ContentServices.plugin");
const { rollBoost } = require("../plugins/skills/RollBoost");

/** Answers an event for as long as `during` runs. */
function answering(t, name, answer, during) {
  const has = PluginManager.hasCustomEventListeners, emit = PluginManager.emitCustomEvent;
  PluginManager.hasCustomEventListeners = (asked) => asked === name;
  PluginManager.emitCustomEvent = (asked, event) => { if (asked === name) answer(event); };
  try { return during(); } finally { Object.assign(PluginManager, { hasCustomEventListeners: has, emitCustomEvent: emit }); }
}

test("a plugin's skill has a place of its own and raises the combat level by its share", () => {
  const before = SkillManager.highestCombatLevel(), own = Skill.values().length;
  assert.throws(() => Skill.register({ key: "TESTING", name: "Testing", clientId: 3 }), /24 to 63/);
  const skill = Skill.register({ key: "TESTING", name: "Testing", clientId: 60, combat: { share: 0.5 } });
  assert.equal(Skill.TESTING, skill);
  assert.equal(skill.getClientId(), 60);
  assert.equal(Skill.values().length, own + 1);
  assert.equal(Skill.registered().get(skill).name, "Testing");
  assert.throws(() => Skill.register({ key: "TESTING", name: "Again", clientId: 61 }), /taken/);
  assert.throws(() => Skill.register({ key: "OTHER", name: "Other", clientId: 60 }), /taken/);
  assert.equal(SkillManager.highestCombatLevel(), before + 12);
  const levels = Skill.values().map(() => 1), low = SkillManager.calculateCombatLevel(levels);
  levels[skill.getIndex()] = 99;
  assert.ok(SkillManager.calculateCombatLevel(levels) > low);
});

test("somebody can look from afar, and stops", () => {
  const player = {}, at = { x: 3200, y: 3200, z: 0 };
  assert.equal(RemoteView.of(player), undefined);
  RemoteView.look(player, at, [at]);
  assert.deepEqual(RemoteView.of(player), at);
  assert.equal(RemoteView.stopLooking(player), true);
  assert.equal(RemoteView.of(player), undefined);
});

test("without an answer the rules are the game's own", (t) => {
  const mobile = {}, npc = { getOwner: () => ({}) }, tile = { x: 1 };
  assert.equal(groundLocation(mobile), undefined);
  assert.equal(attackOwned({}, npc), undefined);
  answering(t, "world:ground-location", (event) => { event.location = tile; }, () => assert.equal(groundLocation(mobile), tile));
  answering(t, "combat:attack-owned", () => {}, () => assert.equal(attackOwned({}, npc), undefined));
  answering(t, "combat:attack-owned", (event) => { event.message = "No."; }, () => assert.equal(attackOwned({}, npc).message, "No."));
});

test("hidden levels add up and never go below zero", (t) => {
  answering(t, "skills:roll-boost", (event) => { event.boost += 3; }, () => assert.equal(rollBoost({}, Skill.MINING), 3));
  answering(t, "skills:roll-boost", (event) => { event.boost -= 3; }, () => assert.equal(rollBoost({}, Skill.MINING), 0));
});

test("the client gets the rows that are complete, after a reset", (t) => {
  const errors = t.mock.method(console, "error", () => {}), sent = [];
  let start, login;
  ClientContent.register({
    core: { Skill: { registered: () => new Map() }, encodeContentData },
    onServerStartup: (run) => { start = run; }, onPlayerLogin: (run) => { login = run; },
    emitCustomEvent: (name, { rows }) => { assert.equal(name, "client-content:collect"); rows.push({ kind: "itemMark", pattern: "x" }, { kind: "itemMark" }, { kind: "nothing" }); },
  });
  start();
  assert.equal(errors.mock.callCount(), 2);
  login({ player: { getPacketSender: () => ({ sendContentData: (source, [{ key, rows }]) => sent.push([source, key, ...rows]) }) } });
  assert.deepEqual(sent, [["server", "pluginContent", { kind: "reset" }], ["server", "pluginContent", { kind: "itemMark", pattern: "x" }]]);
});

test("the services that plugins ask for are there", () => {
  let answer;
  ContentServices.register({ onCustomEvent: (name, run) => { assert.equal(name, "content:services"); answer = run; } });
  const request = { services: null };
  answer(request);
  const { services } = request;
  for (const work of [services.herblore.register, services.crops.registerCrop, services.hunter.registerCreature, services.pets.addLatePets,
    services.pets.replaceFollowerNpc, services.quests.registerQuest, services.rollBoost]) assert.equal(typeof work, "function");
});
