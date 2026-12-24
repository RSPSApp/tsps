// Run after `yarn build`: node --test tests/league-closures.test.cjs
// What the leagues keep shut, for real characters with every plugin loaded: Bounty Hunter in Leagues II, IV, V and VI
// (Wiki), and in every league the quests that need Sailing, which no league had.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameConstants } = require("../dist/game/GameConstants");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const FEROX = [3140, 3626, 0], LOBBY = [3423, 4061, 0], ARENA = [3423, 4120, 0], PORT_SARIM = [3027, 3208, 0];
const SHUT = "Bounty Hunter is disabled on this world.";
const NO_SAILING = "Sailing is disabled in this League.";
const LEAGUES = [1, 2, 3, 4, 5, 6];
/** Every area of every league: a league character is sent home from one it has not unlocked. */
const AREAS = [1, 2, 3, 4, 5, 6, 7, 8, 11, 20, 21];
let core;
let next = 1500;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A character of league `type`, or a main one for null, standing at `at` with every level at 99. */
function character(t, type, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const profile = type === null ? "main" : "league";
  player.setIndex(next++);
  player.setUsername(`closed${next}`);
  player.setProfile(profile);
  player.setRegistered(true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  if (type !== null) player.setAttribute("league:type", type);
  player.setAttribute("league:areas", AREAS);
  player.setAttribute("league:area-content", [...AREAS]);
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.setAttribute("league:tutorial-stage", 14);
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false, profile });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setMaxLevel(skill, 99);
    player.getSkillManager().setCurrentLevel(skill, 99);
  }
  player.getPacketSender().sendInterfaceRemoval();
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), send(text, ...rest));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection, messages, where: () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()] };
}

function click(player, objectId, option, [x, y]) {
  const object = new core.GameObject(objectId, new core.Location(x, y, 0), 10, 0, null);
  return PM.emitObjectInteraction({ player, object, objectId, option, clickType: 1, location: { x, y, z: 0 }, handled: false });
}

const quest = (key) => QuestRuntime.getRegisteredQuests().find((entry) => entry.key === key);

/** Talks to an NPC and clicks through `count` boxes; every line shown. */
async function talk({ player, connection }, npcId, count) {
  const npc = core.NPC.create(npcId, player.getLocation());
  PM.emitNpcInteraction({ player, npc, npcId, clickType: 1, handled: false });
  const shown = [];
  for (let i = 0; i < count; i++) {
    const text = player.getDialogueManager().getCurrent()?.getText?.();
    if (text) shown.push(String(text));
    const group = player.getPacketSender().getChatboxGroupId();
    await connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }]);
    connection.processTurnPackets();
    core.TaskManager.process();
  }
  return shown;
}

test("Bounty Hunter's portal and arena are shut in Leagues II, IV, V and VI only, and the crater can still be left", (t) => {
  const { BOUNTY_HUNTER_PORTAL } = core.ObjectIdentifiers;
  const Entry = require("../plugins/minigames/bountyhunter/Entry.BountyHunter");
  for (const type of [...LEAGUES, null]) {
    const shut = [2, 4, 5, 6].includes(type);
    const outside = character(t, type, FEROX);
    click(outside.player, BOUNTY_HUNTER_PORTAL, "Enter", FEROX);
    assert.equal(outside.messages.includes(SHUT), shut, `league ${type}: the portal`);
    assert.deepEqual(outside.where(), FEROX);

    const inside = character(t, type, LOBBY);
    assert.equal(Entry._test.arenaRefusal(inside.player) === SHUT, shut, `league ${type}: the arena gate and Teleport to Target`);
  }
  const caught = character(t, 5, ARENA);
  Entry.exitArena({ player: caught.player, location: { x: 3423, y: 4074 } });
  assert.deepEqual(caught.where(), [3423, 4070, 0], "whoever was in the arena still gets out");
});

test("Will and Anne turn a league character away; a main character gets the interview", async (t) => {
  const { WILL } = core.NpcIdentifiers;
  for (const type of [...LEAGUES, null]) {
    const who = character(t, type, PORT_SARIM);
    const refused = PM.emitNpcDialogueCondition({ player: who.player, npcId: WILL, stepId: "W3C3C9", text: "If the quest cannot be started:" });
    assert.equal(refused === true, type !== null, `league ${type}: "the quest cannot be started"`);
    PM.emitCustomEvent("npc-dialogue:hook", { player: who.player, npcId: WILL, hook: "quest:pandemonium:start" });
    assert.equal(quest("pandemonium").isStarted(who.player), type === null, `league ${type}: the start`);
  }
  const pacts = character(t, 6, PORT_SARIM);
  const shown = await talk(pacts, WILL, 14);
  assert.ok(shown.some((text) => text.startsWith("Alas! We are sadly not currently in a place")), `Anne's own refusal: ${JSON.stringify(shown)}`);
  const main = await talk(character(t, null, PORT_SARIM), WILL, 14);
  assert.ok(main.length > 0 && !main.some((text) => text.startsWith("Alas!")), JSON.stringify(main));
});

test("a league character part way through Pandemonium can't board the ship, but gets off it", (t) => {
  const { WILL } = core.NpcIdentifiers;
  const step = (player, stepId) => {
    PM.emitCustomEvent("npc-dialogue:action", { player, npcId: WILL, stepId, handled: false });
    for (let i = 0; i < 8; i++) core.TaskManager.process();
  };
  for (const [stage, stepId] of [[4, "BDfVg8"], [8, "Nm7LVw"]]) {
    const ashore = character(t, 6, PORT_SARIM);
    quest("pandemonium").setStage(ashore.player, stage);
    step(ashore.player, stepId);
    assert.ok(ashore.messages.includes(NO_SAILING), `stage ${stage}`);
    assert.deepEqual(ashore.where(), PORT_SARIM);
    assert.equal(quest("pandemonium").getStage(ashore.player), stage);
  }
  // Aboard from before: a login finds them on the ship, and Will takes them back.
  const aboard = character(t, 6, PORT_SARIM);
  quest("pandemonium").setStage(aboard.player, 8);
  aboard.player.setAttribute("pandemonium:stage-version", 3);
  PM.emitPlayerLogin({ player: aboard.player, username: aboard.player.getUsername(), isNewAccount: false, profile: "league" });
  assert.notDeepEqual(aboard.where(), PORT_SARIM, "aboard");
  step(aboard.player, "VuZpfc");
  assert.ok(aboard.player.getLocation().getX() < 3200 && aboard.player.getLocation().getY() > 3100 && !aboard.player.getPrivateArea?.(), "back at Port Sarim");
});

test("the other quests that need Sailing can't be started either, with every requirement met", (t) => {
  const keys = ["prying_times", "current_affairs", "troubled_tortugans", "the_red_reef", "crab_quest", "fallen_from_grace"];
  const { ARHEIN } = core.NpcIdentifiers;
  for (const type of [...LEAGUES, null]) {
    const { player } = character(t, type, [2803, 3432, 0]);
    for (const key of ["pandemonium", ...keys]) {
      assert.ok(quest(key), `${key} is a quest's own key`);
      assert.equal(QuestRuntime.questClosed({ emitCustomEvent: (name, event) => PM.emitCustomEvent(name, event) }, player, key), type !== null, `league ${type}: ${key}`);
    }
    quest("pandemonium").setStage(player, 50);
    const lacking = PM.emitNpcDialogueCondition({ player, npcId: ARHEIN, stepId: "mNhEI-", text: "If the player does not meet the requirements:" });
    assert.equal(lacking === true, type !== null, `league ${type}: Arhein`);
  }
  assert.equal(QuestRuntime.questClosed({ emitCustomEvent: (name, event) => PM.emitCustomEvent(name, event) }, character(t, 6, PORT_SARIM).player, "cooks_assistant"), false);
});

test("the quest list's overview says so for a quest the league keeps shut", (t) => {
  for (const [type, closed] of [[6, true], [null, false]]) {
    const { player } = character(t, type, PORT_SARIM);
    const sent = [];
    const sender = player.getPacketSender();
    const script = sender.sendInterfaceScript.bind(sender);
    sender.sendInterfaceScript = (id, args) => (id === 6821 && sent.push(args[1]), script(id, args));
    QuestRuntime.openJournal(player, quest("pandemonium"));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].endsWith(" It can't be started on this world."), closed, `league ${type}`);
  }
});
