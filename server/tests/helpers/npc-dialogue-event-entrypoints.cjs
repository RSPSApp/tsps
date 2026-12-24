/** The loaded server and the fixtures shared by the npc-dialogue-event-entrypoints*.test.cjs files. */
const assert = require('node:assert/strict');
const path = require('node:path');
if (!process.env.PLAYER_SAVE_DATABASE_PATH) require('./isolated-plugin-runtime.cjs')('npc-dialogue-event');
process.env.DISABLE_PLAYER_BOTS = '1';
const { Server } = require('../../dist/Server');
Server.installProductionPathResolver();
const { CachePipeline } = require('../../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../../dist/plugins/PluginManager');
const { Player } = require('../../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../../dist/net/PlayerSession');
const { ClientConnection } = require('../../dist/net/NetworkBuilder');
const { MultiChatboxPrompt } = require('../../dist/game/model/menu/MultiChatboxPrompt');
const { PendingHit } = require('../../dist/game/content/combat/hit/PendingHit');
let core, cookId, nextIndex = 2500;
/** Loads the cache and every plugin; the caller's own before() hook takes what it needs from the result. */
async function startServer() {
  await CachePipeline.initialize(path.resolve(__dirname, '../..'));
  core = PM.getCoreApi();
  cookId = core.CacheDefinitions.getNpcId('fai_varrock_bluemoon_chef');
  PM.loadFromDirectory(path.resolve(__dirname, '../../plugins'));
  PM.emitServerStartup({});
  return { core, cookId };
}
const stopServer = () => PM.emitServerShutdown({});
function fixture(t) {
  const packets = [];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: packet => { packets.push(packet); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername('holidaydialogueqa');
  player.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const npc = core.NPC.create(cookId, new core.Location(3227, 3396));
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, npc, packets, connection };
}
async function choose(f, childIndex) {
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex }]);
  f.connection.processTurnPackets();
}
function request(player, npc, variant = 'starting-the-event-talking-to-the-cook', page = '2025 Christmas event') {
  const event = { player, npc, npcId: cookId, variant: { page, variant }, exact: true };
  PM.emitCustomEvent('npc-dialogue:start', event);
  return event;
}
async function hansOp(f, action) {
  const actions = f.npc.getCurrentDefinition(f.player).getActions();
  const clickType = actions.indexOf(action) + 1;
  assert.ok(clickType > 0, `cache Hans action ${action}`);
  await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType }]);
  f.connection.processTurnPackets();
}
async function nextLine(f) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets();
}
let nextFighter = 0;
/** A player in the world, in What Lies Below's King Roald fight, ticked by the real World.process(). */
function kingFight(t, { prepare } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const username = `wlbfight${++nextFighter}`;
  player.setUsername(username);
  player.setLongUsername(core.Misc.stringToLongBigInt(username));
  player.setAttribute("bot-skip-persistence", true);
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3210, 3495);
  player.setLocation(new core.Location(3210, 3495));
  t.mock.method(player, 'onAdd', () => {});
  core.World.getPlayers().add(player);
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setAutoRetaliate(false);
  player.setHitpoints(99);
  const messages = [];
  const sendMessage = player.sendMessage.bind(player);
  t.mock.method(player, 'sendMessage', message => { messages.push(message); return sendMessage(message); });
  const tick = (count = 1) => { for (let i = 0; i < count; i++) core.World.process(); };
  const logout = () => {
    player.requestLogout();
    // A player just hit stays in the world until the combat hold runs out.
    for (let i = 0; i <= Player.LOGOUT_HOLD_TICKS && player.isRegistered(); i++) {
      player.setHitpoints(99);
      tick();
    }
    assert.equal(player.isRegistered(), false, 'the logout completed');
  };
  t.after(() => { if (player.isRegistered()) logout(); core.TaskManager.cancelTasks(player); });

  const quest = require('../../plugins/quests/QuestRuntime').getRegisteredQuests().find(entry => entry.key === 'what_lies_below');
  prepare?.(player);
  quest.setStage(player, 110);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.BEACON_RING));
  // Surok's last line before the fight starts it.
  const text = "I am a Dagon'hai! I run from nothing.";
  const line = { player, npcId: core.NpcIdentifiers.SUROK_MAGIS_2, text, step: { speaker: 'Surok Magis', text } };
  PM.emitCustomEvent('npc-dialogue:line', line);
  line.before();
  line.after();
  tick(5);
  const start = player.getLocation().clone(); // inside the copied library, at (3210,3495)
  tick(20);
  player.getDialogueManager().advance(); // "Uh oh! King Roald looks evil!": he waits for it to be continued
  tick(5);
  const king = [...core.World.getNpcs()].find(npc => npc?.__questSceneOwner === player
    && npc.getId() === core.NpcIdentifiers.KING_ROALD_2);
  assert.ok(king, 'the King is in the fight');
  assert.equal(quest.getStage(player), 120);

  const f = { player, connection, quest, king, start, messages, tick, logout };
  f.hit = damage => {
    core.CombatFactory.addPendingHit(new PendingHit(player, king, core.CombatFactory.MELEE_COMBAT,
      { delay: 1, damage, rollAccuracy: false }));
    tick(3);
  };
  f.operateRing = async () => {
    await connection.dispatch([{ type: 'inventory_action', widgetId: 149 << 16, option: 'Operate',
      itemId: core.ItemIdentifiers.BEACON_RING,
      slot: player.getInventory().getSlotForItemId(core.ItemIdentifiers.BEACON_RING) }]);
    connection.processTurnPackets();
  };
  /** Continues each chatbox line as it shows until `done`, one world tick at a time. */
  f.playUntil = async (done, ticks = 150) => {
    for (let i = 0; i < ticks && !done(); i++) {
      if (player.getDialogueManager().getCurrent()?.getText?.()) await nextLine(f);
      if (!done()) tick();
    }
    assert.ok(done(), 'the scene got there');
  };
  f.summonHints = () => messages.filter(message => message === 'Now would be a good time to summon Zaff!').length;
  f.at = () => [player.getLocation().getX(), player.getLocation().getY()];
  return f;
}
const registeredQuest = key => require('../../plugins/quests/QuestRuntime').getRegisteredQuests().find(quest => quest.key === key);
function completePrerequisites(player, keys) {
  for (const key of keys) { const quest = registeredQuest(key); assert.ok(quest, key); quest.setStage(player, quest.completionValue); }
}
function startSkillLevels(player, maximum, current = maximum) {
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, maximum, false).setCurrentLevel(skill, current, false);
}

module.exports = {
  startServer, stopServer, fixture, choose, request, hansOp, nextLine, kingFight, registeredQuest, completePrerequisites, startSkillLevels,
};
