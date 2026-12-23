// Run after yarn build: node --test tests/bert-daily-sand-login.test.cjs
// Bert's sand at login and his message options through every loaded plugin: the real diary, a real bank and conversation. The parts are
// covered in ardougne-bert-sand-diary.test.cjs.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

const OFF = "Please don't notify me when you deliver sand";
const ON = 'Can you notify me when you deliver sand?';
const DELIVERED = '<col=dc143c>Bert has delivered 84 buckets of sand to your bank.</col>';
const TEARS = /You are eligible to drink from the Tears of Guthix\./;
let core, next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`bertlogin${next++}`);
  p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  p.setAttribute('bot-skip-persistence', true);
  assert.equal(core.World.getPlayers().add(p), true);
  p.moveTo(new core.Location(3222, 3218, 0));
  p.setNeedsPlacement(false);
  t.after(() => {
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    if (p.isRegistered()) core.World.getPlayers().remove(p);
  });
  p.setAttribute('quest.hand_in_the_sand.stage', 160);
  p.setAttribute('quest.tears_of_guthix.stage', 2);
  const messages = [];
  const real = p.sendMessage;
  p.sendMessage = function (text) { messages.push(text); return real.apply(this, arguments); };
  return {
    p, messages,
    login: () => PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false }),
    sand: () => p.getBanks().reduce((sum, bank) => sum + (bank?.getAmount(core.ItemIdentifiers.BUCKET_OF_SAND) ?? 0), 0),
  };
}

test('without the elite Ardougne Diary a login brings no sand', (t) => {
  const a = actor(t);
  a.login();
  assert.equal(a.sand(), 0);
  assert.ok(!a.messages.includes(DELIVERED));
});

test("with it, the day's first login brings 84 buckets, its line after Juna's as recorded (227/242 t6)", (t) => {
  const a = actor(t);
  PM.emitCustomEvent('diary:complete-all', { player: a.p });
  a.messages.length = 0;
  assert.ok(a.p.getBanks().every((bank) => bank === null), "a bank never opened has no tabs yet");
  a.login();
  assert.equal(a.sand(), 84);
  const delivered = a.messages.indexOf(DELIVERED);
  const tears = a.messages.findIndex((text) => TEARS.test(text));
  assert.ok(tears >= 0 && tears < delivered, `Juna's line first: ${tears}, ${delivered}`);
  a.login();
  assert.equal(a.sand(), 84);
});

test("the sand joins the player's own, or fills its placeholder, in whichever tab that is", (t) => {
  const SAND = core.ItemIdentifiers.BUCKET_OF_SAND;
  for (const kept of [500, 0]) {
    const a = actor(t);
    PM.emitCustomEvent('diary:complete-all', { player: a.p });
    a.p.getBank(0).add(new core.Item(core.ItemIdentifiers.COINS, 1), false);
    const own = a.p.getBank(3);
    own.add(new core.Item(SAND, 500), false);
    const slot = own.getItems().findIndex((item) => item?.getId() === SAND);
    own.getItems()[slot].setAmount(kept); // 0: a placeholder
    a.login();
    assert.equal(own.getItems()[slot].getId(), SAND);
    assert.equal(own.getItems()[slot].getAmount(), kept + 84, `with ${kept} kept`);
    assert.equal(a.p.getBank(0).getAmount(SAND), 0);
    assert.equal(a.sand(), kept + 84, 'one stack');
  }
});

/** Talks to Bert until his menu; the options it offers. */
function askBert(a, bert) {
  assert.equal(PM.emitNpcInteraction({ player: a.p, npc: bert, npcId: bert.getId(), option: 'Talk-to', clickType: 1 }), true);
  return untilMenu(a);
}
function untilMenu({ p }) {
  for (let i = 0; i < 50; i++) {
    const menu = core.MultiChatboxPrompt.getPending(p);
    if (menu) return menu.options;
    if (!p.getDialogueManager().getCurrent()) return [];
    p.getDialogueManager().advance();
  }
  assert.fail('no menu and no end');
}
function choose(a, options, text) {
  const slot = options.indexOf(text) + 1;
  assert.ok(slot > 0, `${text} in ${options}`);
  assert.equal(core.MultiChatboxPrompt.handleInterfaceActionClick({
    player: a.p, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot, action: slot,
  }), true);
  return untilMenu(a);
}

test('Bert offers one message option at a time, the one that changes something, and only with the elite diary', (t) => {
  const a = actor(t);
  a.p.moveTo(new core.Location(2551, 3099, 0));
  a.p.setAttribute('ardougne-bert-sand:intro-seen', true);
  const bert = core.NPC.create(core.NpcIdentifiers.BERT_2, new core.Location(2551, 3100, 0));
  core.World.getNpcs().add(bert);
  t.after(() => core.World.getNpcs().remove(bert));
  const shown = (options) => options.filter((text) => text === OFF || text === ON);
  assert.deepEqual(shown(askBert(a, bert)), []);
  a.p.getPacketSender().sendInterfaceRemoval();
  PM.emitCustomEvent('diary:complete-all', { player: a.p });
  let options = askBert(a, bert);
  assert.deepEqual(shown(options), [OFF]);
  choose(a, options, OFF);
  a.p.getPacketSender().sendInterfaceRemoval();
  options = askBert(a, bert);
  assert.deepEqual(shown(options), [ON]);
  choose(a, options, ON);
  a.p.getPacketSender().sendInterfaceRemoval();
  assert.deepEqual(shown(askBert(a, bert)), [OFF]);
});
