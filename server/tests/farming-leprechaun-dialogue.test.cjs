// From server/: node --test tests/farming-leprechaun-dialogue.test.cjs (after yarn build).
//
// The Tool Leprechaun's Talk-to plays the generated transcript (npc-dialogues.json) and its
// "Yes please." opens the native storage on the next tick. Exchange/Deposit-all still act
// directly, and the Bank PIN's guard stays in front of the dialogue route too.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

let core, Common, Data, secretDir, next = 1;
const toolsGroup = () => core.CacheDefinitions.getInterfaceId('farming_tools');
const toolsSideGroup = () => core.CacheDefinitions.getInterfaceId('farming_tools_side');

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  require('../plugins/npcs/NpcDialogues.plugin').register(PM.createApi('ToolLeprechaunDialogues'));
  require('../plugins/skills/Farming.plugin').register(PM.createApi('ToolLeprechaunFarming'));
  require('../plugins/interface/BankPin.plugin').register(PM.createApi('ToolLeprechaunBankPin'));
  // The Lost City plugin selects the transcript's tool-leprechaun variant while its quest runs.
  require('../plugins/quests/quests/LostCity.Quest')(PM.createApi('ToolLeprechaunLostCity'));
  Common = require('../plugins/interface/bankpin/Common.BankPin');
  secretDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tool-leprechaun-pin-'));
  Common.setHostSecretFile(path.join(secretDir, 'bank-pin-host.key'));
  Data = require('../plugins/skills/farming/Data.Farming');
  Data.initializeFarmingData();
});

after(() => fs.rmSync(secretDir, { recursive: true, force: true }));

function fixture(t, npcId = 0, inventory = [], location = new core.Location(3054, 3306, 0)) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setIndex(9700 + next++);
  player.setUsername(`leprechaun${next}`);
  player.setRegistered(true);
  player.needsPlacement = false;
  const npc = core.NPC.create(npcId, location);
  player.setLocation(npc.getLocation().clone());
  for (const [id, amount] of inventory) player.getInventory().add(new core.Item(id, amount), false);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  const definition = () => npc.getCurrentDefinition(player);
  const talk = () => PM.emitNpcInteraction({ player, npc, npcId, action: 'Talk-to', clickType: 1,
    definition: definition(), handled: false });
  const act = action => PM.emitNpcInteraction({ player, npc, npcId, action,
    clickType: definition().getActions().indexOf(action) + 1, definition: definition(), handled: false });
  const choose = text => {
    const pending = core.MultiChatboxPrompt.getPending(player);
    assert.ok(pending, 'a choice is open');
    const index = pending.options.indexOf(text);
    assert.ok(index >= 0, `offers "${text}": ${pending.options.join(' | ')}`);
    // The real widget-action path: PM routes the native option prompt before plugin clicks.
    assert.equal(PM.emitInterfaceActionClick({ player,
      buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, action: index + 1, slot: index + 1,
      groupId: core.MultiChatboxPrompt.INTERFACE_ID, handled: false }), true);
  };
  const open = () => player.getInterfaceId() === toolsGroup()
    && player.getPacketSender().isSubInterfaceOpen(toolsGroup())
    && player.getPacketSender().isSubInterfaceOpen(toolsSideGroup());
  const currentText = () => player.getDialogueManager().getCurrent()?.getText?.();
  const options = () => core.MultiChatboxPrompt.getPending(player)?.options ?? [];
  return { player, npc, npcId, talk, act, choose, open, currentText, options,
    tick: () => core.TaskManager.process() };
}

function buyStorage(f) {
  f.talk();
  f.player.getDialogueManager().advance();
  f.choose('Yes please.');
  f.tick();
}

test('Talk-to opens the transcript and never the storage interface', t => {
  const f = fixture(t);
  f.talk();
  assert.match(String(f.currentText()), /^Ah, 'tis a foine day to be sure!/);
  assert.equal(f.player.getInterfaceId(), -1, 'the talk click opens no main modal');
  assert.equal(f.open(), false);
});

test('the transcript\'s "Yes please." opens the tool store on the next tick', t => {
  const f = fixture(t);
  f.talk();
  f.player.getDialogueManager().advance();
  f.choose('Yes please.');
  assert.equal(f.open(), false, 'the chatbox closes before the store mounts');
  f.player.getDialogueManager().advance();
  assert.equal(f.open(), false);
  f.tick();
  assert.equal(f.open(), true);
});

test('declining the conversation leaves storage closed', t => {
  const f = fixture(t);
  f.talk();
  f.player.getDialogueManager().advance();
  f.choose("No thanks, I'll keep hold of my stuff.");
  for (let i = 0; i < 3 && f.player.getDialogueManager().isActive(); i++)
    f.player.getDialogueManager().advance();
  f.tick();
  assert.equal(f.open(), false);
});

for (const npcId of [0, 757, 7757, 12109, 12765]) {
  test(`Tool Leprechaun ${npcId}: every cache variant plays the transcript, then "Yes please." opens storage`, t => {
    const f = fixture(t, npcId);
    f.talk();
    assert.ok(f.currentText(), 'a spoken transcript line');
    assert.equal(f.open(), false);
    f.player.getDialogueManager().advance();
    f.choose('Yes please.');
    f.tick();
    assert.equal(f.open(), true);
  });
}

test('only the Weiss Tool Leprechaun offers the Weiss question', t => {
  const ordinary = fixture(t);
  ordinary.talk();
  ordinary.player.getDialogueManager().advance();
  assert.equal(ordinary.options().includes('Why are you here in Weiss?'), false,
    'the ordinary transcript must hide the Wiki\'s Weiss-only option');

  // npc-spawns 8406 is the Weiss patch's leprechaun; varbit 6528 >= 205 transforms it to id 0.
  const weiss = fixture(t, 8406, [], new core.Location(2848, 3930, 0));
  weiss.player.getPacketSender().sendVarbit(6528, 205);
  weiss.talk();
  weiss.player.getDialogueManager().advance();
  assert.equal(weiss.options().includes('Why are you here in Weiss?'), true);
});

test('the Lost City question appears on a Tool Leprechaun only while the quest is running', t => {
  const beforeQuest = fixture(t, 7757);
  beforeQuest.talk();
  beforeQuest.player.getDialogueManager().advance();
  assert.equal(beforeQuest.options().includes('Can you tell me about the Lost City?'), false);

  const during = fixture(t, 7757);
  during.player.setAttribute('quest.lost_city.stage', 1);
  during.talk();
  during.player.getDialogueManager().advance();
  assert.equal(during.options().includes('Can you tell me about the Lost City?'), true);
  during.choose('Yes please.');
  during.tick();
  assert.equal(during.open(), true, 'the variant keeps the store route');

  const duringOrdinary = fixture(t, 0);
  duringOrdinary.player.setAttribute('quest.lost_city.stage', 1);
  duringOrdinary.talk();
  duringOrdinary.player.getDialogueManager().advance();
  assert.equal(duringOrdinary.options().includes('Can you tell me about the Lost City?'), true,
    'any Tool Leprechaun can be asked during the quest');

  const afterQuest = fixture(t, 7757);
  afterQuest.player.setAttribute('quest.lost_city.stage', 6);
  afterQuest.talk();
  afterQuest.player.getDialogueManager().advance();
  assert.equal(afterQuest.options().includes('Can you tell me about the Lost City?'), false);
});

test('Deposit-all still stores tools directly, without the transcript', t => {
  const f = fixture(t, 0, [[core.ItemIdentifiers.RAKE, 2]]);
  f.act('Deposit-all');
  assert.equal(f.player.getDialogueManager().isActive(), false);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.RAKE), 0);
});

test('Exchange still opens the store directly, without the transcript', t => {
  const f = fixture(t);
  f.act('Exchange');
  assert.equal(f.player.getDialogueManager().isActive(), false);
  assert.equal(f.open(), true);
});

test('walking away before the deferred store opens leaves it closed', t => {
  const f = fixture(t);
  f.talk();
  f.player.getDialogueManager().advance();
  f.choose('Yes please.');
  f.player.setLocation(new core.Location(3300, 3300, 0));
  f.tick();
  assert.equal(f.open(), false);
});

test('logging out or dying before the deferred store opens leaves it closed', t => {
  const loggedOut = fixture(t);
  loggedOut.talk();
  loggedOut.player.getDialogueManager().advance();
  loggedOut.choose('Yes please.');
  loggedOut.player.setRegistered(false);
  loggedOut.tick();
  assert.equal(loggedOut.open(), false);

  const dead = fixture(t);
  dead.talk();
  dead.player.getDialogueManager().advance();
  dead.choose('Yes please.');
  dead.player.setHitpoints(0);
  dead.tick();
  assert.equal(dead.open(), false);
});

test('storage opens from the transcript with a full inventory', t => {
  const f = fixture(t, 0, Array.from({ length: 28 }, () => [core.ItemIdentifiers.BRONZE_AXE, 1]));
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  buyStorage(f);
  assert.equal(f.open(), true);
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
});

test('the Woodcutting Leprechaun\'s Talk-to does not open the tool store', t => {
  const f = fixture(t, 12163);
  f.talk();
  f.tick();
  assert.equal(f.open(), false);
});

test('a locked Bank PIN guards the dialogue route and its keypad survives the transcript close', t => {
  const f = fixture(t);
  Common.set(f.player, 'hash', Common.hash(f.player, '2468'));
  f.talk();
  f.player.getDialogueManager().advance();
  f.choose('Yes please.');
  f.tick();
  assert.equal(f.player.getInterfaceId(), Common.ids.groups.keypad, 'the keypad opens after the chatbox closes');
  assert.equal(f.open(), false);
  const answer = f.player.getEnteredAmountAction();
  assert.ok(answer, 'the keypad is waiting');
  answer.execute(2468);
  f.tick(); // the guard resumes one tick after the correct PIN, as Exchange does
  assert.equal(f.open(), true);
});

test('Farming is members-only, so the store route cannot exist on a free-to-play world', () => {
  assert.equal(require('../plugins/skills/Farming.plugin').members, true);
});
