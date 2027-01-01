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
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { setSeatedPose } = require("../dist/game/model/SeatedPose");
const { characterListFor } = require("../plugins/accounts/characters/Picker.Characters");
const { listQuest, listedQuests, metadata, questMetadata } = require("../plugins/quests/QuestList.QuestRuntime");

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
  assert.throws(() => Skill.register({ key: "TESTING", name: "Again", clientId: 60 }), /taken/);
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
  RemoteView.refresh([at]);
  assert.deepEqual(RemoteView.active(), [at]);
  RemoteView.refresh([]);
  assert.deepEqual(RemoteView.active(), []);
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
  answering(t, "skills:roll-boost", (event) => { event.boost += 3; }, () => assert.equal(rollBoost(PluginManager, {}, Skill.MINING), 3));
  answering(t, "skills:roll-boost", (event) => { event.boost -= 3; }, () => assert.equal(rollBoost(PluginManager, {}, Skill.MINING), 0));
});

test("the client gets the rows that are complete, after a reset", (t) => {
  const errors = t.mock.method(console, "error", () => {}), sent = [];
  let start, login;
  ClientContent.register({
    core: { Skill: { registered: () => new Map() }, CacheDefinitions, encodeContentData },
    onServerStartup: (run) => { start = run; }, onPlayerLogin: (run) => { login = run; }, onCustomEvent() {},
    emitCustomEvent: (name, { rows }) => { assert.equal(name, "client-content:collect"); rows.push({ kind: "sideTab", slot: 8, groups: [31000], icon: 1 }, { kind: "orb", options: null }, { kind: "nothing" }); },
  });
  start();
  assert.equal(errors.mock.callCount(), 2);
  login({ player: { getPacketSender: () => ({ sendContentData: (source, [{ key, rows }]) => sent.push([source, key, ...rows]) }) } });
  assert.deepEqual(sent, [["server", "pluginContent", { kind: "reset" }], ["server", "pluginContent", { kind: "sideTab", slot: 8, groups: [31000], icon: 1 }]]);
});

test("the services that plugins ask for are there", () => {
  let answer;
  ContentServices.register({ emitCustomEvent() {}, onCustomEvent: (name, run) => { assert.equal(name, "content:services"); answer = run; } });
  const request = { services: null };
  answer(request);
  const { services } = request;
  for (const work of [services.tree, services.rock, services.quests.registerQuest, services.rollBoost]) assert.equal(typeof work, "function");
  for (const name of ["pets", "mining", "woodcutting", "DialogueExpression"]) assert.equal(services[name], undefined);
  assert.equal(services.tree(1276, "Tree"), undefined);
  assert.equal(services.rock("Copper rocks"), undefined);
  assert.equal(services.patches, undefined);
  assert.deepEqual(services.pickables(), []);
  assert.equal(services.food.register, undefined);
  assert.ok(Object.isFrozen(services.food));
});

test("a listed quest has one number for server and client, and one that can't be shown takes none", (t) => {
  const quest = (key, rowId, more) => ({ key, name: `Testing ${key}`, varpId: rowId, list: { rowId }, ...more });
  const last = Math.max(...[...metadata(CacheDefinitions).values()].map((row) => row.id[0]));
  assert.throws(() => listQuest(quest("varbit", 70901, { varpId: undefined, varbitId: 5 })), /varp of its own/);
  assert.throws(() => listQuest(quest("low", 12)), /free number/);
  listQuest(quest("first", 70902));
  assert.throws(() => listQuest(quest("again", 70902)), /free number/);
  assert.throws(() => listQuest(quest("other", 70903, { name: "testing FIRST" })), /already/);
  const errors = t.mock.method(console, "error", () => {});
  listQuest(quest("cook", 70904, { name: "Cook's Assistant" }));
  assert.equal(errors.mock.callCount(), 1);
  assert.throws(() => listQuest(quest("second", 70905, { varpId: 70902 })), /progress varp 70902 belongs to first/);
  listQuest(quest("second", 70905));
  assert.deepEqual(listedQuests(CacheDefinitions).map(({ rowId, id }) => [rowId, id]), [[70902, last + 1], [70905, last + 2]]);
  for (const { rowId, id } of listedQuests(CacheDefinitions)) assert.equal([...metadata(CacheDefinitions).values()].find((row) => row.id[0] === id).rowId, rowId);
});

test("the journal button opens the quest of its own row, also when a plugin's quest has the same name", (t) => {
  t.mock.method(console, "error", () => {});
  const { registerQuest, openQuestJournal, getRegisteredQuests } = require("../plugins/quests/QuestRuntime"), opened = [], login = [];
  const nothing = new Proxy({}, { get: () => () => nothing }), api = new Proxy({ core: { CacheDefinitions }, onPlayerLogin: (run) => login.push(run) }, { get: (own, name) => own[name] ?? (() => {}) });
  const quest = (key, name, rowId, more) => registerQuest(api, { key, name, varpId: ({ real: 4010, refused: 4011, unlisted: 4012, thief: 4013 })[key] ?? 4001, readStage: () => 1, writeStage() {}, buildJournal: () => { opened.push(key); return ["A line."]; }, ...(rowId && { list: { rowId } }), ...more });
  const idOf = (name) => [...metadata(CacheDefinitions).values()].find((row) => row.displayname[0] === name).id[0];
  quest("real", "Sheep Shearer");
  const refused = quest("refused", "Sheep Shearer", 70910);
  const own = quest("own", "Testing buttons", 70911);
  assert.throws(() => quest("collision", "Conflict", 70919), /progress varp 4001 belongs to own/);
  assert.ok(!getRegisteredQuests().some(row => row.key === "collision"));
  // Another quest with that row and name is refused before it is registered, and so is the same one with its progress elsewhere.
  assert.throws(() => quest("thief", "Testing buttons", 70911, { varpId: 4002 }), /free number/);
  assert.throws(() => quest("thief", "testing BUTTONS", 70911), /free number/);
  assert.throws(() => quest("own", "Testing buttons", 70911, { varpId: 4002 }), /this key already/);
  assert.throws(() => quest("own", "Testing buttons", 70911, { completionValue: 9 }), /this key already/);
  assert.throws(() => quest("real", "Testing keys", 70912), /this key already/);
  // One that doesn't ask for a place in the list has no part in it.
  const unlisted = quest("unlisted", "Testing buttons");
  // The same quest once more is the one that is there: one quest, one completion, one row. So is one whose row was left out.
  assert.equal(quest("own", "Testing buttons", 70911), own);
  assert.equal(quest("refused", "Sheep Shearer", 70910), refused);
  for (const key of ["own", "refused"]) assert.equal(getRegisteredQuests().filter((registered) => registered.key === key).length, 1);
  assert.deepEqual(listedQuests(CacheDefinitions).filter(({ rowId }) => rowId === 70911).map(({ key, varp }) => [key, varp]), [["own", 4001]]);
  const player = { getPacketSender: () => new Proxy({}, { get: (_own, name) => (name === "isChatboxHeld" ? () => false : () => nothing) }), getAttribute: () => 0 };
  openQuestJournal(player, idOf("Sheep Shearer"));
  openQuestJournal(player, idOf("Testing buttons"));
  assert.deepEqual(opened, ["real", "own"]);
  assert.equal(questMetadata(refused, CacheDefinitions), undefined);
  assert.equal(questMetadata(unlisted, CacheDefinitions), undefined);
  // On this varp only "own" is at its end: Sheep Shearer goes on longer, "refused" and "unlisted" have no part in the list.
  const sent = new Map(), packet = { getVarp: (id) => (id === 4001 ? 2 : 0), getVarbit: () => 0, sendConfig() {}, sendVarbit: (id, value) => sent.set(id, value) };
  for (const run of login) run({ player: { getPacketSender: () => packet, getAttribute: () => 0 } });
  assert.equal(sent.get(6347), 1, "Completed: 1/...");
});

test("the character picker counts plugins' skills, without a change to the save", () => {
  const { pluginAliases } = require("../dist/game/cache/PluginAliases");
  pluginAliases.install(new Map([["skill:original:craft", 59]]));
  const skill = Skill.register({ key: "PICKED", name: "Picked", clientId: 59, combat: { share: 0.5 } });
  const { Skills } = require("../dist/game/content/skill/SkillManager");
  const list = (attributes) => {
    const save = Object.assign(new PlayerSave(), { skills: new Skills(), attributes });
    const before = JSON.stringify(save.skills), GameConstants = { PLAYER_PERSISTENCE: { load: () => save } };
    const api = { core: { GameConstants, Skill, SkillManager, Skills, Misc: { formatNameForProtocol: String } } };
    const [row] = characterListFor(api, [{ name: "Tester" }], "main");
    assert.equal(JSON.stringify(save.skills), before);
    return row;
  };
  pluginAliases.install(new Map());
  const row = { level: 0, max: 99, xp: 1 };
  const old = { PICKED: row, "other:craft": row };
  const low = list({}), high = list({ "skills:plugin-skills": { "original:craft": row } });
  assert.equal(list({ "skills:plugin-skills": old }).totalLevel, low.totalLevel);
  const player = {};
  PlayerSave.unusedAttributes.set(player, { "skills:plugin-skills": old });
  const save = Object.assign(new PlayerSave(), { skills: new Skills(), attributes: { "skills:plugin-skills": { ...old, "original:craft": row } } });
  assert.deepEqual(PlayerSave.takePluginSkills(player, save.withPluginSkills()), { ...old, "original:craft": row });
  assert.equal(high.totalLevel - low.totalLevel, 98);
  assert.ok(high.combatLevel > low.combatLevel);
  assert.ok(skill.getIndex() >= SkillManager.AMOUNT_OF_SKILLS);
});

test("a combat skill without an icon still has the client take its level from the server", () => {
  Skill.register({ key: "ICONLESS", name: "Iconless", clientId: 58, combat: { share: 0.5 } });
  let start, login; const sent = [];
  ClientContent.register({ core: { Skill, CacheDefinitions, encodeContentData }, emitCustomEvent() {}, onServerStartup: (run) => { start = run; }, onPlayerLogin: (run) => { login = run; }, onCustomEvent() {} });
  start();
  login({ player: { getPacketSender: () => ({ sendContentData: (_, [{ rows }]) => sent.push(...rows) }) } });
  assert.ok(sent.some((row) => row.kind === "combatSkill" && row.clientId === 58));
  assert.ok(!sent.some((row) => row.kind === "skill" && row.clientId === 58));
});

test("getting off a seat gives back the pose from before, and leaves a newer one alone", () => {
  let pose = [1, 2, 3, 4, 5, 6, 7], weapon = -1; const prior = pose;
  const player = { getRenderAnimations: () => pose, setRenderAnimations: (next) => { pose = next; }, getUpdateFlag: () => ({ flag() {} }),
    getEquipment: () => ({ getItems: () => ({ 3: { getId: () => weapon, getDefinition: () => ({ getStandAnim: () => 809 }) } }) }) };
  setSeatedPose(player, 900);
  assert.deepEqual(pose, Array(7).fill(900));
  weapon = 4151;
  setSeatedPose(player, 900);
  assert.equal(pose[4], 809);
  setSeatedPose(player, null);
  assert.equal(pose, prior);
  setSeatedPose(player, 900);
  const newer = pose = [9];
  setSeatedPose(player, null);
  assert.equal(pose, newer);
});

test("a shot of a player names them only while they sit in a seat", () => {
  const { Projectile } = require("../dist/game/model/Projectile"), { Location } = require("../dist/game/model/Location");
  let pose = Array(7).fill(1);
  const player = { isPlayer: () => true, isNpc: () => false, getIndex: () => 4, getRenderAnimations: () => pose, setRenderAnimations: (next) => { pose = next; }, getUpdateFlag: () => ({ flag() {} }), getEquipment: () => ({ getItems: () => ({}) }) };
  const named = () => Boolean(new Projectile(new Location(1, 1), new Location(2, 2), null, 1, 0, 1, 0, 0, null).withSource(player).sourceIndex);
  assert.equal(named(), false);
  setSeatedPose(player, 900);
  assert.equal(named(), true);
  setSeatedPose(player, null);
  assert.equal(named(), false);
});

test("a plugin cannot replace another plugin's interface", () => {
  const { PluginContext } = require("../dist/plugins/PluginContext");
  const { CustomInterfaceRegistry } = require("../dist/game/interfaces/CustomInterfaceRegistry");
  const first = { groupId: 31998, widgets: [] };
  const previous = PluginContext.enter("Alpha");
  try {
    CustomInterfaceRegistry.register(first);
    PluginContext.enter("Beta");
    assert.throws(() => CustomInterfaceRegistry.register({ ...first }), /31998.*Alpha.*Beta/);
    assert.equal(CustomInterfaceRegistry.get(first.groupId), first);
  } finally { PluginContext.exit(previous); }
});
