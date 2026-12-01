// Run after `yarn build`: node --test tests/movario-darve.test.cjs
// Movario and Darve in Dorgesh-Kaan: the cache shows them through wgs_movario_vis (varbit 10809), which
// WhileGuthixSleeps.Quest.js sends from Temple of Ikov and While Guthix Sleeps progress. Real engine: every plugin
// loaded, a real Player, the NPCs' cache multinpcs resolved per player, Talk-to through PluginManager's dispatch.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
const QuestRuntime = require('../plugins/quests/QuestRuntime');

const VISIBLE = 10809;
const THAERISK = 13511;
let core;
let next = 2700;
let ikov;
let wgs;
let id;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  const quest = (key) => QuestRuntime.getRegisteredQuests().find((q) => q.key === key);
  ikov = quest('temple_of_ikov');
  wgs = quest('while_guthix_sleeps');
  id = (gameval) => core.CacheDefinitions.getNpcId(gameval);
});
after(() => PM.emitServerShutdown({}));

/** A player in Dorgesh-Kaan with Temple of Ikov at `ikovStage` and While Guthix Sleeps at `wgsStage`, logged in. */
function actor(t, ikovStage, wgsStage) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername('movarioqa' + p.getIndex());
  p.setRegistered(true);
  p.setAttribute('bot-skip-persistence', true);
  p.setAttribute('quest.temple_of_ikov.stage', ikovStage);
  p.setAttribute('quest.while_guthix_sleeps.stage', wgsStage);
  p.setLocation(new core.Location(2707, 5241, 3));
  p.needsPlacement = false;
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
  t.after(() => {
    p.closeInterruptibleInterfaces();
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return p;
}
const visible = (p) => p.getPacketSender().getVarbit(VISIBLE);

// rsprox: 1 at login once Temple of Ikov is complete (1441, 1694, 1698, 1843); 0 from Thaerisk's Fight Arena line
// (1698 tick 998, TSPS 40), 2 from "I can work with that. I'll head over there right away." (1698 tick 6602, TSPS 700),
// 0 after "Is the Stone." (1696: the line at tick 1801, the varbit at 1804; TSPS 850).
test('at login the varbit follows Temple of Ikov and While Guthix Sleeps', (t) => {
  const cases = [[0, 0, 0], [70, 0, 0], [80, 0, 1], [80, 30, 1], [80, 40, 0], [80, 699, 0], [80, 700, 2], [80, 849, 2], [80, 850, 0], [80, 900, 0]];
  for (const [ikovStage, wgsStage, value] of cases) assert.equal(visible(actor(t, ikovStage, wgsStage)), value, `Ikov ${ikovStage}, WGS ${wgsStage}`);
});

test('completing Temple of Ikov shows them; While Guthix Sleeps stages 40, 700 and 850 change it', (t) => {
  const p = actor(t, 70, 0);
  assert.equal(visible(p), 0);
  ikov.setStage(p, 80);
  assert.equal(visible(p), 1, 'Temple of Ikov complete');
  for (const [stage, value] of [[10, 1], [40, 0], [700, 2], [850, 0], [900, 0]]) {
    wgs.setStage(p, stage);
    assert.equal(visible(p), value, `WGS ${stage}`);
  }
});

test('the live lines change it: the first two as they show, "Is the Stone." once the player continues', (t) => {
  const p = actor(t, 80, 30);
  const say = (npcId, text) => {
    const request = { player: p, npcId, text, step: {}, skip: false };
    PM.emitCustomEvent('npc-dialogue:line', request);
    return request;
  };
  say(THAERISK, 'According to our spies, Movario has hired a member of the Khazard Army called Darve to act as his bodyguard. As such, I\'d recommend you begin at the Fight Arena.');
  assert.equal(visible(p), 0, "Thaerisk's Fight Arena line");
  wgs.setStage(p, 650);
  say(-1, "I can work with that. I'll head over there right away.");
  assert.equal(visible(p), 2, 'the player heads for the chasm');
  wgs.setStage(p, 820);
  const stone = say(-1, 'Is the Stone.');
  assert.equal(visible(p), 2, 'not yet as the line shows');
  stone.after();
  assert.equal(visible(p), 0, 'once the player continues');
});

test('Movario and Darve resolve in Dorgesh-Kaan only while the varbit is 1, and Darve talks', (t) => {
  const movario = core.NPC.create(id('dorgesh_dark_wizard'), new core.Location(2706, 5240, 3));
  const darve = core.NPC.create(id('dorgesh_khazard_bodyguard'), new core.Location(2707, 5239, 3));
  const before = actor(t, 70, 0);
  assert.notEqual(movario.getContentId(before), id('dorgesh_dark_wizard_there'));
  assert.notEqual(darve.getContentId(before), id('dorgesh_khazard_bodyguard_there'));
  const p = actor(t, 80, 0);
  assert.equal(movario.getContentId(p), id('dorgesh_dark_wizard_there'));
  assert.equal(darve.getContentId(p), id('dorgesh_khazard_bodyguard_there'));
  PM.emitNpcInteraction({ player: p, npc: darve, npcId: darve.getContentId(p), action: 'Talk-to', clickType: 1, handled: false });
  assert.equal(p.getDialogueManager().getCurrent()?.getText().replace(/\s+/g, ' '), "What's the device saying now?");
});

/** Talk-to `npc`, continuing its lines up to the first menu; returns that menu's options. */
function talk(p, npc) {
  PM.emitNpcInteraction({ player: p, npc, npcId: npc.getContentId(p), action: 'Talk-to', clickType: 1, handled: false });
  for (let i = 0; i < 20 && !MultiChatboxPrompt.getPending(p); i++) p.getDialogueManager().advance();
  return MultiChatboxPrompt.getPending(p)?.options ?? null;
}
/** Continues past `option`'s lines to the next menu; returns its options. */
function nextMenu(p, option) {
  const shown = () => MultiChatboxPrompt.getPending(p);
  for (let i = 0; i < 10 && !(shown() && !shown().options.includes(option)); i++) p.getDialogueManager().advance();
  return shown()?.options ?? null;
}
async function choose(p, option) {
  const connection = new ClientConnection({ kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  connection.player = p;
  const index = MultiChatboxPrompt.getPending(p).options.indexOf(option);
  assert.notEqual(index, -1, option);
  await connection.dispatch([{ type: 'dialogue_continue', widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }]);
  connection.processTurnPackets();
}

// Transcript:Movario and Transcript:Darve: "If the player is wearing the pendant of Lucien:" guards "Hey, I'm one of you
// guys! See this pendant?", and "If the player is wearing the Ring of Charos(a):" the (Charm) option under it.
test("their pendant and Ring of Charos(a) options show only while those are worn", async (t) => {
  const PENDANT = 86;
  const CHAROS = 6465;
  const PENDANT_OPTION = "Hey, I'm one of you guys! See this pendant?";
  const CHARM_OPTION = "(Charm) I'm sure you're a much better bodyguard than me...";
  for (const gameval of ['dorgesh_dark_wizard', 'dorgesh_khazard_bodyguard']) {
    const npc = core.NPC.create(id(gameval), new core.Location(2706, 5240, 3));
    const plain = actor(t, 80, 0);
    plain.getInventory().adds(PENDANT, 1);
    assert.deepEqual(talk(plain, npc), ['Okay, I won\'t bother you.', 'What are you looking for?'], `${gameval}: carried, not worn`);
    const worn = actor(t, 80, 0);
    worn.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(PENDANT, 1));
    assert.ok(talk(worn, npc).includes(PENDANT_OPTION), `${gameval}: pendant worn`);
    await choose(worn, PENDANT_OPTION);
    assert.deepEqual(nextMenu(worn, PENDANT_OPTION), ["No one sent me, I'm just nosy.", 'Lucien sent me.'], `${gameval}: no ring`);
    const charmed = actor(t, 80, 0);
    charmed.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(PENDANT, 1));
    charmed.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(CHAROS, 1));
    talk(charmed, npc);
    await choose(charmed, PENDANT_OPTION);
    assert.ok(nextMenu(charmed, PENDANT_OPTION).includes(CHARM_OPTION), `${gameval}: ring worn`);
  }
});
