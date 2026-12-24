// Run after `yarn build`: node --test tests/quest-lamp-replacements.test.cjs
//
// Romeo, Veronica and Sir Amik Varze give their quests' antique lamps again when one was destroyed before it was used,
// and the lamps can't be banked (Wiki: Antique lamp (Romeo & Juliet), (Ernest the Chicken), (Black Knights' Fortress);
// issue #5610). Every plugin loaded, a real Player, the quest's real completion, and native packets for Talk-to,
// Destroy, Rub and the skill choice; a reload is the real PlayerSave and JSON codec round trip.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test, before, after } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
const JsonPersistence = require('../plugins/persistence/JsonPlayerPersistence.plugin');
const QuestRuntime = require('../plugins/quests/QuestRuntime');
const XpReward = require('../plugins/interface/XpReward.plugin');

const HOME = [3222, 3218];
const DEPOSIT_1 = 2;
const CASES = [
  { quest: 'romeo_and_juliet', npc: 5037, lamp: 34754, count: 1, xp: 500, saved: 'romeo-and-juliet:unused-lamps',
    claim: ['I heard Juliet had died. Terrible business. Her cousin and I are getting on well though. Here, take this as thanks for your help.'],
    ordinary: 'I heard Juliet had died. Terrible business.' },
  { quest: 'ernest_the_chicken', npc: 3561, lamp: 34750, count: 1, xp: 500, saved: 'ernest-the-chicken:unused-lamps',
    claim: ['Thank you for rescuing Ernest. He left this lamp for you.', 'Thanks!'],
    ordinary: 'Thank you for rescuing Ernest.' },
  { quest: 'black_knights_fortress', npc: 4771, lamp: 34748, count: 2, xp: 1000, saved: 'black-knights-fortress:unused-lamps',
    claim: ['I have a reward here for you, friend.', 'Thanks!'],
    done: ['recruitment_drive'], ordinary: 'Hello Sir Amik.' },
];
let core, codec, next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
  JsonPersistence.register({
    getSkillManager: () => require('../dist/game/content/skill/SkillManager').SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
});
after(() => PM.emitServerShutdown({}));

const questOf = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

function actor(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername('qlamp' + next); p.setRegistered(true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0)); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); p.setRegistered(false); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); });
  const inv = p.getInventory();
  const f = { p, c, inv, messages: [], said: [] };
  const message = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { f.messages.push(text); return message(text, ...rest); };
  return f;
}

function tick(f) {
  core.TaskManager.processWalkTo(f.p.getIndex());
  f.p.getMovementQueue().process();
  core.TaskManager.process();
  f.c.processTurnPackets();
}
async function send(f, packet) {
  await f.c.dispatch([packet]);
  for (let i = 0; i < 3; i++) tick(f);
}
function closeUi(f) {
  f.p.getDialogueManager().reset();
  f.p.getPacketSender().sendInterfaceRemoval();
}

/** Completes the quest as playing it does (its onReward runs) and closes the scroll. */
function complete(t, kase, options) {
  const f = actor(t);
  for (const key of kase.done ?? []) questOf(key).setStage(f.p, questOf(key).completionValue ?? 2);
  assert.equal(questOf(kase.quest).complete(f.p, options), true);
  closeUi(f);
  return f;
}

/** Talks to the quest's NPC to the end of the chat (or a menu) and returns the lines, the player's own included. */
async function talk(f, kase) {
  const npc = core.NPC.create(kase.npc, new core.Location(HOME[0] + 1, HOME[1], 0));
  core.World.getNpcs().add(npc);
  const said = [];
  try {
    const clickType = npc.getCurrentDefinition(f.p).getActions().indexOf('Talk-to') + 1;
    assert.ok(clickType > 0);
    await send(f, { type: 'npc_option', index: npc.getIndex(), clickType });
    for (let i = 0; i < 20 && f.p.getDialogueManager().isActive() && !MultiChatboxPrompt.getPending(f.p); i++) {
      const text = f.p.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
      if (text) said.push(text);
      const group = f.p.getPacketSender().getChatboxGroupId();
      await send(f, { type: 'dialogue_continue', widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
    }
  } finally {
    closeUi(f);
    core.World.getNpcs().remove(npc);
  }
  return said;
}

const slotOf = (f, id) => f.inv.getItems().findIndex((item) => item?.getId() === id);
const held = (f, kase) => f.inv.getAmount(kase.lamp);
const attack = (f) => f.p.getSkillManager().getExperience(core.Skill.ATTACK);

async function destroy(f, kase) {
  const before = held(f, kase);
  await send(f, { type: 'inventory_action', slot: slotOf(f, kase.lamp), itemId: kase.lamp, widgetId: 3214, option: 'Destroy' });
  await send(f, { type: 'dialogue_continue', widgetId: 584 << 16, childIndex: 1 });
  closeUi(f);
  assert.equal(held(f, kase), before - 1, 'the lamp was destroyed');
}

/** Rubs a lamp and takes the experience in Attack; returns what it paid. */
async function rub(f, kase) {
  const before = attack(f);
  await send(f, { type: 'inventory_action', slot: slotOf(f, kase.lamp), itemId: kase.lamp, widgetId: 3214, option: 'Rub' });
  let slot = 0;
  while (XpReward._test.skillForSlot(slot) !== core.Skill.ATTACK) slot++;
  await send(f, { type: 'dialogue_continue', widgetId: 240 << 16, childIndex: slot });
  closeUi(f);
  return attack(f) - before;
}

function reload(t, f) {
  const raw = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.p), codec.replacer.bind(codec)), codec.reviver.bind(codec));
  const g = actor(t);
  codec.hydratePlayerSave(raw).applyToPlayer(g.p);
  g.p.setRegistered(true); g.p.needsPlacement = false;
  g.p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  PM.emitPlayerLogin({ player: g.p, username: g.p.getUsername(), isNewAccount: false });
  return g;
}

for (const kase of CASES) {
  const { quest, count, xp } = kase;

  test(`${quest}: destroyed lamps come back, each pays once, and then the ordinary talk is back`, async (t) => {
    const f = complete(t, kase);
    assert.equal(held(f, kase), count, 'paid on completion');
    assert.equal((await talk(f, kase))[0], kase.ordinary, 'nothing to replace');
    assert.equal(held(f, kase), count);

    for (let i = 0; i < count; i++) await destroy(f, kase);
    assert.deepEqual(await talk(f, kase), kase.claim);
    assert.equal(held(f, kase), count, 'all of them again');
    assert.equal((await talk(f, kase))[0], kase.ordinary);
    assert.equal(held(f, kase), count, 'and no more');

    for (let i = 0; i < count; i++) assert.equal(await rub(f, kase), xp * core.GameConstants.EXPERIENCE_MULTIPLIER);
    assert.equal(held(f, kase), 0);
    assert.equal((await talk(f, kase))[0], kase.ordinary, 'used lamps are not replaced');
    assert.equal(held(f, kase), 0);
  });

  test(`${quest}: a lamp found again after its replacement was used pays nothing`, async (t) => {
    const f = complete(t, kase);
    for (let i = 0; i < count; i++) await rub(f, kase);
    f.inv.add(new core.Item(kase.lamp, 1), false);
    assert.equal(await rub(f, kase), 0);
    assert.equal(held(f, kase), 1);
    assert.equal(f.messages.at(-1), 'Nothing interesting happens.');
  });

  test(`${quest}: with no room the ordinary talk plays, and the lamp waits`, async (t) => {
    const f = complete(t, kase);
    for (let i = 0; i < count; i++) await destroy(f, kase);
    while (f.inv.getFreeSlots() > 0) f.inv.add(new core.Item(core.ItemIdentifiers.LOGS, 1), false);
    assert.equal((await talk(f, kase))[0], kase.ordinary);
    assert.equal(held(f, kase), 0);
    f.inv.deleteNumber(core.ItemIdentifiers.LOGS, 1);
    assert.deepEqual(await talk(f, kase), kase.claim);
    assert.equal(held(f, kase), 1, 'as many as fit');
  });

  test(`${quest}: the lamps can't be banked`, (t) => {
    const f = complete(t, kase);
    f.p.getBank(0).open();
    assert.equal(core.Bank.isOpen(f.p), true);
    core.Bank.handleWidgetAction(f.p, { groupId: core.Bank.SIDE_INTERFACE_ID, childId: core.Bank.SIDE_ITEMS_CHILD,
      buttonNum: DEPOSIT_1, slot: slotOf(f, kase.lamp), itemId: kase.lamp });
    assert.equal(held(f, kase), count);
    assert.equal(f.messages.at(-1), 'A magical force prevents you from banking this item!');
  });

  test(`${quest}: a destroyed lamp is still owed after a save and reload, a used one is not`, async (t) => {
    const f = complete(t, kase);
    await destroy(f, kase);
    const g = reload(t, f);
    assert.deepEqual(await talk(g, kase), kase.claim);
    assert.equal(held(g, kase), count);
    await rub(g, kase);
    const again = reload(t, g);
    assert.equal((await talk(again, kase))[0], kase.ordinary);
    assert.equal(held(again, kase), count - 1);
  });

  test(`${quest}: a completion from before the count owes only the lamps still held`, async (t) => {
    const without = actor(t);
    for (const key of [...kase.done ?? [], quest]) questOf(key).setStage(without.p, questOf(key).completionValue ?? 2);
    const gone = reload(t, without);
    assert.equal((await talk(gone, kase))[0], kase.ordinary, 'nothing shows what became of the lamp');
    assert.equal(held(gone, kase), 0);

    without.inv.add(new core.Item(kase.lamp, 1), false);
    const kept = reload(t, without);
    await destroy(kept, kase);
    assert.deepEqual(await talk(kept, kase), kase.claim);
    assert.equal(held(kept, kase), 1);

    without.inv.deleteNumber(kase.lamp, 1);
    without.p.getBank(1).add(new core.Item(kase.lamp, 1), false);
    const banked = reload(t, without);
    assert.equal((await talk(banked, kase))[0], kase.ordinary, 'the banked one is still theirs');
    assert.equal(held(banked, kase), 0);
  });

  test(`${quest}: a completion that pays no experience owes no lamp`, async (t) => {
    const f = complete(t, kase, { experience: false, scroll: false, announce: false });
    assert.equal(held(f, kase), 0);
    assert.equal((await talk(f, kase))[0], kase.ordinary);
    assert.equal((await talk(reload(t, f), kase))[0], kase.ordinary);
  });
}

test('Sir Amik gives the lamps before another quest\'s talk, which is back on the next visit', async (t) => {
  const kase = { ...CASES[2], done: ['druidic_ritual'] };
  const f = complete(t, kase);
  const recruitment = await talk(f, kase);
  assert.ok(recruitment.some((line) => line.startsWith('Quests, eh?')), `Recruitment Drive's talk: ${JSON.stringify(recruitment)}`);
  await destroy(f, kase);
  assert.deepEqual(await talk(f, kase), kase.claim);
  assert.equal(held(f, kase), 2);
  assert.deepEqual(await talk(f, kase), recruitment);
});
