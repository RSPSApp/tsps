const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
const {
  startServer, stopServer, fixture, choose, request, hansOp, nextLine, registeredQuest, completePrerequisites, startSkillLevels,
} = require('./helpers/npc-dialogue-event-entrypoints.cjs');
const { MODES, ownSong } = require('./helpers/own-song.cjs');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
let core, cookId;
before(async () => { ({ core, cookId } = await startServer()); });
after(stopServer);

// The banquet uses real Player/NPC/PrivateArea/TaskManager and native object,
// Talk-to and Continue producers. No gameplay server or fabricated dialogue runner.
const RFD_FEAST_PENDING = 'recipe-for-disaster:feast-pending';
const RFD_FEAST_SEEN = 'recipe-for-disaster:feast-seen';
function rfdOldSave() {
  const { JsonPlayerPersistence } = require('../plugins/persistence/JsonPlayerPersistence.plugin');
  const codec = new JsonPlayerPersistence();
  // Produced by the pre-feast quest through a native ingredient handover and PlayerSave.
  const json = require('node:fs').readFileSync(path.join(__dirname, 'fixtures/rfd-opening-pre-feast-save.json'), 'utf8');
  const save = codec.hydratePlayerSave(JSON.parse(json, codec.reviver.bind(codec)));
  assert.equal(Object.hasOwn(save.attributes, RFD_FEAST_PENDING), false);
  assert.equal(Object.hasOwn(save.attributes, RFD_FEAST_SEEN), false);
  return { save, codec };
}
function rfdSavedProgress(player) {
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const save = PlayerSave.fromPlayer(player);
  return JSON.stringify({
    attributes: Object.fromEntries(Object.entries(save.attributes).filter(([key]) =>
      (key.startsWith('recipe-for-disaster:') || key === 'quest.recipe_for_disaster.stage' || key === 'quest.points')
      && key !== RFD_FEAST_PENDING && key !== RFD_FEAST_SEEN)),
    inventory: save.inventory,
  });
}
async function rfdCookTalk(f) {
  f.player.closeInterruptibleInterfaces();
  f.player.setLocation(new core.Location(3209,3215));
  f.player.setNeedsPlacement(false);
  await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType: 1 }]);
  f.connection.processTurnPackets(); f.tick(3);
  return f.player.getDialogueManager().getCurrent()?.getText();
}
function rfdFeastFixture(t, { historical = false, selim = false } = {}) {
  const f = fixture(t), { player } = f;
  core.RegionManager.init();
  player.setIndex(player.getIndex() % 2000); // Native player sync has an eleven-bit local index.
  player.getSession().setPlayer(player);
  f.nativeFrames = [];
  const send = player.getSession().sendClientPacket;
  t.mock.method(player.getSession(), 'sendClientPacket', function(packet) {
    f.nativeFrames.push(packet);
    return send.call(this, packet);
  });
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  f.quest = quests.find(q => q.key === 'recipe_for_disaster');
  const cooks = quests.find(q => q.key === 'cooks_assistant');
  cooks.setStage(player, cooks.completionValue);
  if (selim) {
    const bcs = quests.find(q => q.key === 'beneath_cursed_sands');
    bcs.setStage(player, bcs.completionValue);
  }
  f.quest.setStage(player, historical ? 4 : 1);
  player.setLocation(new core.Location(3209, 3215));
  f.npc = core.NPC.create(core.CacheDefinitions.getNpcId('cook'), new core.Location(3208, 3215));
  core.World.getNpcs().add(f.npc);
  f.effects = [];
  const spawn = PM.spawnNpc;
  t.mock.method(PM, 'spawnNpc', function(definition, ...args) {
    const npc = spawn.call(this, definition, ...args);
    if (npc && definition.owner === player) {
      for (const method of ['performAnimation', 'performGraphic', 'setBaseAnimations', 'exactMove', 'forceChat']) {
        const original = npc[method];
        t.mock.method(npc, method, function(...values) {
          f.effects.push({ id: npc.getId(), method, values, tick: core.World.processCycle });
          return original.apply(this, values);
        });
      }
    }
    return npc;
  });
  const cycle = core.World.processCycle;
  f.owned = () => {
    const result = [];
    core.World.getNpcs().forEach(npc => { if (npc.getOwner?.() === player) result.push(npc); });
    return result;
  };
  f.tick = (count = 1) => {
    for (let n = 0; n < count; n++) {
      ++core.World.processCycle;
      player.getArea()?.process(player);
      core.TaskManager.processWalkTo(player.getIndex());
      for (const npc of f.owned()) npc.getMovementQueue().process();
      player.getMovementQueue().process();
      core.TaskManager.process();
      const npcs = f.owned();
      core.World.updateLocalNpcs(player, npcs);
      player.getSession().flush(core.World.getProcessCycle());
      for (const npc of npcs) { npc.resetUpdating(); npc.setNeedsPlacement(false); }
      player.setNeedsPlacement(false);
    }
  };
  f.click = async (id, x, y, clickType = 1) => {
    await f.connection.dispatch([{ type: 'object_option', id, x, y, clickType }]);
    f.connection.processTurnPackets();
    f.tick(5);
  };
  f.enter = async () => {
    player.closeInterruptibleInterfaces();
    player.setLocation(new core.Location(3214, 3221));
    await f.click(12349, 3213, 3221);
    f.tick(2);
  };
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    for (const npc of f.owned()) PM.removeNpc(npc);
    core.World.getNpcs().remove(f.npc);
    core.World.processCycle = cycle;
  });
  return f;
}
async function rfdHandover(f, { closeScroll = true } = {}) {
  for (const id of [core.ItemIdentifiers.EYE_OF_NEWT, core.ItemIdentifiers.GREENMANS_ALE,
    core.ItemIdentifiers.ROTTEN_TOMATO, core.ItemIdentifiers.DIRTY_BLAST]) f.player.getInventory().add(new core.Item(id));
  await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType: 1 }]);
  f.connection.processTurnPackets();
  for (let n = 0; n < 5; n++) {
    core.TaskManager.processWalkTo(f.player.getIndex()); f.player.getMovementQueue().process();
  }
  for (let n = 0; n < 12 && f.quest.getStage(f.player) < 4; n++) await nextLine(f);
  assert.equal(f.quest.getStage(f.player), 4, `the native Cook conversation accepts the ingredients: ${JSON.stringify({current:f.player.getDialogueManager().getCurrent()?.getText?.(),prompt:MultiChatboxPrompt.getPending(f.player),location:f.player.getLocation()})}`);
  // The scroll is up (RFD-Start tick 354); closing it brings the Cook's next line (tick 364).
  if (closeScroll) f.player.closeInterruptibleInterfaces();
}
async function finishRfdFeast(f) {
  const lines = [];
  for (let n = 0; n < 400 && f.player.getAttribute(RFD_FEAST_PENDING); n++) {
    const text = f.player.getDialogueManager().getCurrent()?.getText?.()?.replace(/\s+/g, ' ');
    if (text && text !== lines.at(-1)) {
      lines.push(text);
      // Live holds the Continue back: clicking it neither skips nor stops the scene.
      if (lines.length === 2) await nextLine(f);
    }
    f.tick();
  }
  assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), false, `the timed feast completes: ${JSON.stringify({last:lines.slice(-4),current:f.player.getDialogueManager().getCurrent()?.constructor.name, area:!!f.player.getPrivateArea()})}`);
  f.tick(5); // The fade back in and the cutscene's release (capture ticks 745 and 748).
  return lines;
}

test("RFD hand-in opens Another Cook's Quest's scroll before the feast, and the Cook goes on once it closes", async t => {
  const f = rfdFeastFixture(t), { player } = f, sender = player.getPacketSender();
  const sent = [];
  for (const method of ['sendString', 'sendItemOnInterfaces', 'sendInterfacePosition', 'sendInterface', 'sendJingle', 'sendMessage']) {
    const target = method === 'sendMessage' ? player : sender, original = target[method];
    t.mock.method(target, method, function(...values) { sent.push([method, ...values]); return original.apply(this, values); });
  }
  await rfdHandover(f, { closeScroll: false });
  // RFD-Start tick 354, all on the hand-in's tick.
  const uid = (child) => (153 << 16) | child;
  assert.equal(player.getInterfaceId(), 153, 'the completion scroll is up');
  assert.equal(sender.getChatboxGroupId(), -1, 'the chat closed for it');
  assert.ok(sent.some(([m, id]) => m === 'sendJingle' && id === 152));
  assert.ok(sent.some(([m, text, id]) => m === 'sendString' && id === uid(4) && text === 'You have assisted the Lumbridge Cook... again!'));
  assert.ok(sent.some(([m, id, item, zoom]) => m === 'sendItemOnInterfaces' && id === uid(5) && item === core.ItemIdentifiers.CHEFS_HAT && zoom === 400));
  assert.ok(sent.some(([m, id, x, y]) => m === 'sendInterfacePosition' && id === uid(5) && x === 78 && y === 128));
  assert.deepEqual(sent.filter(([m, , id]) => m === 'sendString' && id >= uid(9) && id <= uid(15)).map(([, text]) => text),
    ['1 Quest Point', 'An invitation to the most', 'amazing feast you will ever', 'see!', '', '', '']);
  const prompt = "Honestly, you must go and look at the amazing feast that's been prepared!";
  assert.equal(sent.some(([m, text]) => m === 'sendMessage' && text === prompt), false, 'the Cook waits for the scroll');
  // Tick 363: its close button; tick 364: the Cook's line and the game message.
  await f.connection.dispatch([{ type: 'widget_action', widgetId: uid(16), groupId: 153, childId: 16, slot: -1, buttonNum: 1 }]);
  f.connection.processTurnPackets(); f.tick();
  assert.notEqual(player.getInterfaceId(), 153);
  assert.match(player.getDialogueManager().getCurrent()?.getText?.() ?? '', /^You absolutely MUST go through into the dining room/);
  assert.equal(sent.filter(([m, text]) => m === 'sendMessage' && text === prompt).length, 1);
  assert.equal(player.getAttribute(RFD_FEAST_PENDING), true);
});

test("RFD council portraits over real packets: only an open one answers, and every way out ends busy", async t => {
  const f = rfdFeastFixture(t), { player } = f, sender = player.getPacketSender();
  f.quest.setStage(player, 4);
  player.setAttribute(RFD_FEAST_PENDING, false);
  player.setAttribute(RFD_FEAST_SEEN, true);
  const BUSY = 12393, TITLE = (119 << 16) | 5, FLOATER = (161 << 16) | 18;
  let busy = 0, title = null;
  const sendVarbit = sender.sendVarbit, sendString = sender.sendString;
  t.mock.method(sender, 'sendVarbit', function(id, value) { if (id === BUSY) busy = value; return sendVarbit.apply(this, arguments); });
  t.mock.method(sender, 'sendString', function(text, id) { if (id === TITLE) title = text; return sendString.apply(this, arguments); });
  const button = async (widgetId, slot = -1, buttonNum = 1) => {
    await f.connection.dispatch([{ type: 'widget_action', widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot, buttonNum }]);
    f.connection.processTurnPackets(); f.tick();
  };
  const pick = async (slot) => {
    await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (119 << 16) | 6, childIndex: slot }]);
    f.connection.processTurnPackets(); f.tick();
  };
  const PARENT = '<col=7f0000>Recipe for Disaster</col>';
  const openPortraits = async () => {
    await button((399 << 16) | 7, 106, 2);
    assert.equal(title, PARENT);
    assert.equal(busy, 1, 'busy while the player chooses');
  };
  await openPortraits();
  for (const slot of [-1, 8, 65535]) await pick(slot);
  assert.equal(title, PARENT, 'no such portrait');
  assert.equal(busy, 1);
  await pick(4);
  assert.equal(title, '<col=7f0000>Recipe for Disaster - Evil Dave</col>');
  assert.equal(busy, 0, 'the choice');
  for (const [child, name] of [[8, 'close button'], [9, 'switch button']]) {
    await openPortraits();
    await button((119 << 16) | child);
    assert.equal(busy, 0, name);
    assert.equal(sender.isSubInterfaceOpen(119), false, name);
    await pick(0);
    assert.equal(title, PARENT, `a click after the ${name} opens nothing`);
  }
  // An overlay, as live mounts it: a walk, an interface close and a click on an NPC leave it open and answering.
  const spot = player.getLocation().clone();
  for (const [name, packet] of [
    ['a walk', { type: 'move', worldX: spot.getX(), worldY: spot.getY() + 1, modifierFlags: 0 }],
    ['interface_close', { type: 'interface_close' }],
    ['an NPC click', { type: 'npc_option', index: f.npc.getIndex(), clickType: 1 }],
  ]) {
    await openPortraits();
    await f.connection.dispatch([packet]);
    f.connection.processTurnPackets(); f.tick();
    assert.equal(sender.isSubInterfaceOpen(119), true, name);
    assert.equal(busy, 1, name);
    await pick(4);
    assert.equal(title, '<col=7f0000>Recipe for Disaster - Evil Dave</col>', name);
    assert.equal(busy, 0, name);
    player.closeInterruptibleInterfaces();
  }
  await openPortraits();
  await button(core.CacheDefinitions.getComponentId('orbs:worldmap'), -1, 2);
  assert.equal(sender.getSubInterfaceAt(FLOATER)?.groupId, 595, 'the world map takes the floater');
  assert.equal(busy, 0, 'the world map replaces it');
  sender.closeWorldMap();
  await openPortraits();
  await button((399 << 16) | 7, 106, 1);
  assert.equal(busy, 0, 'the overview replaces it');
  await openPortraits();
  PM.emitCommand({ player, base: 'staff', raw: 'staff', parts: ['staff'], handled: false });
  assert.match(title, /Online staff/);
  assert.equal(busy, 0, "::staff's journal replaces it");
  await pick(0);
  assert.match(title, /Online staff/, 'and its lines answer no portrait click');
});

test("RFD quest list row: the journal replaces an open chat or scroll, and waits for a held box", async t => {
  const f = rfdFeastFixture(t), { player } = f, sender = player.getPacketSender();
  const row = async (slot = 106, buttonNum = 2) => {
    await f.connection.dispatch([{ type: 'widget_action', widgetId: (399 << 16) | 7, groupId: 399, childId: 7, slot, buttonNum }]);
    f.connection.processTurnPackets(); f.tick();
  };
  // A talk with the Cook (rsprox 243/930086 ticks 115 and 738).
  await rfdCookTalk(f);
  assert.ok(sender.getChatboxGroupId() >= 0, 'the talk is open');
  await row();
  assert.equal(sender.getChatboxGroupId(), -1, 'the talk closes');
  assert.equal(sender.isSubInterfaceOpen(119), true);
  assert.equal(player.getDialogueManager().getCurrent(), undefined);
  // View info does the same.
  await rfdCookTalk(f);
  await row(106, 1);
  assert.equal(sender.getChatboxGroupId(), -1);
  assert.equal(sender.isSubInterfaceOpen(782), true);
  // A held scene box keeps the click out (rsprox 241/1001440 ticks 879-882).
  player.closeInterruptibleInterfaces();
  sender.sendChatboxInterface(193);
  sender.sendInterfaceFlagsRange(193 << 16, -1, -1, 0);
  await row();
  assert.equal(sender.getChatboxGroupId(), 193, 'the box stays');
  assert.equal(sender.isSubInterfaceOpen(119), false, 'and no journal opens');
  player.closeInterruptibleInterfaces();
  // The hand-in scroll: it closes, and the Cook's line plays beside the journal (241/911429 tick 249).
  await rfdHandover(f, { closeScroll: false });
  assert.equal(player.getInterfaceId(), 153);
  await row();
  assert.notEqual(player.getInterfaceId(), 153, 'the scroll closes');
  assert.equal(sender.isSubInterfaceOpen(119), true);
  assert.match(player.getDialogueManager().getCurrent()?.getText?.() ?? '', /^You absolutely MUST go through into the dining room/);
});

test("RFD start: the Cook goes on after \"Angry! It makes me angry!\" and still asks for help", async t => {
  const f = rfdFeastFixture(t), { player } = f;
  f.quest.setStage(player, 0);
  player.getSkillManager().setCurrentLevel(core.Skill.COOKING, 99);
  await rfdCookTalk(f);
  const said = [];
  for (let n = 0; n < 90 && f.quest.getStage(player) === 0; n++) {
    const menu = MultiChatboxPrompt.getPending(player);
    if (menu) {
      const slot = ['Do you have any other quests for me?', 'Angry! It makes me angry!', 'What seems to be the problem?', 'Yes.']
        .map((option) => menu.options.indexOf(option) + 1).find((index) => index > 0);
      assert.ok(slot, `an expected menu: ${menu.options}`);
      await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: slot }]);
      f.connection.processTurnPackets();
    } else {
      const text = player.getDialogueManager().getCurrent()?.getText?.();
      assert.ok(text, `the conversation is still going after: ${said.slice(-2)}`);
      said.push(text);
      await nextLine(f);
    }
    f.tick();
  }
  // RFD-Start: "GRRRR! ..." then "I needed to test you ...".
  const angry = said.findIndex((text) => text.startsWith('GRRRR!'));
  assert.ok(angry >= 0);
  assert.equal(said[angry + 1], 'I needed to test you and see if I could trust you...');
  assert.equal(f.quest.getStage(player), 1, 'the quest starts from this branch too');
});

for (const mode of MODES) {
  test(`RFD feast leaves the player's own song on in ${mode} mode`, async t => {
    const f = rfdFeastFixture(t);
    await rfdHandover(f);
    f.player.closeInterruptibleInterfaces();
    f.player.setLocation(new core.Location(3214, 3221));
    const check = ownSong(f.player, mode);
    await f.click(12349, 3213, 3221);
    f.tick(10);
    check(4);
  });
}

test('RFD first dining entry plays the feast on the capture\'s ticks and freezes the owned council', async t => {
  const capture = require('./fixtures/rfd-feast-capture.json');
  const f = rfdFeastFixture(t, { selim: true }), { player } = f;
  const points = Number(player.getAttribute('quest.points')) || 0;
  await rfdHandover(f);
  assert.equal(player.getAttribute(RFD_FEAST_PENDING), true);
  assert.equal(player.getAttribute('quest.points'), points + 1);
  assert.equal(player.getPacketSender().getVarbit(1850), 2, 'the pre-feast chest and finale portal stay hidden');
  const sender = player.getPacketSender();
  const seen = { camera: [], chat: [], history: [], overhead: [], resets: 0 };
  for (const [method, kind] of [['sendCameraMoveTo', 'moveto'], ['sendCameraLookAt', 'lookat']]) {
    const original = sender[method];
    t.mock.method(sender, method, function(x, y, height, motion) {
      seen.camera.push([core.World.processCycle, kind, x, y, height, motion.rate, motion.rate2]);
      return original.apply(this, arguments);
    });
  }
  const reset = sender.sendCameraReset;
  t.mock.method(sender, 'sendCameraReset', function() { seen.resets++; return reset.apply(this, arguments); });
  const sendString = sender.sendString;
  t.mock.method(sender, 'sendString', function(text, uid) {
    if (uid === ((231 << 16) | 6) || uid === ((217 << 16) | 6)) seen.chat.push([core.World.processCycle, text]);
    return sendString.apply(this, arguments);
  });
  const typed = sender.sendTypedMessage;
  t.mock.method(sender, 'sendTypedMessage', function(type, text) {
    if (String(text).includes('|')) seen.history.push([core.World.processCycle, text]);
    return typed.apply(this, arguments);
  });
  const forceChat = player.forceChat;
  t.mock.method(player, 'forceChat', function(text) { seen.overhead.push([core.World.processCycle, text]); return forceChat.apply(this, arguments); });
  // World.process order: tasks first, then NPCs and players move, so a scripted walk steps that tick.
  const tiles = new Map();
  f.tick = (count = 1) => {
    for (let n = 0; n < count; n++) {
      ++core.World.processCycle;
      core.TaskManager.process();
      player.getArea()?.process(player);
      core.TaskManager.processWalkTo(player.getIndex());
      for (const npc of f.owned()) npc.getMovementQueue().process();
      player.getMovementQueue().process();
      const npcs = f.owned();
      core.World.updateLocalNpcs(player, npcs);
      player.getSession().flush(core.World.getProcessCycle());
      for (const npc of npcs) { npc.resetUpdating(); npc.setNeedsPlacement(false); }
      player.setNeedsPlacement(false);
      tiles.set(core.World.processCycle, [player.getLocation().getX(), player.getLocation().getY()]);
    }
  };
  await f.enter();
  const scene = player.getPrivateArea();
  assert.ok(scene, 'real dining-door dispatch creates a private feast');
  assert.equal(player.getNpcTransformationId(), 5264, 'the player plays the late Awowogei');
  const actors = f.owned();
  core.World.updateLocalNpcs(player, actors);
  assert.ok(player.getLocalNpcs().some(npc => npc.getId() === core.NpcIdentifiers.DUKE_HORACIO));
  const stranger = fixture(t).player;
  stranger.setLocation(player.getLocation().clone());
  core.World.updateLocalNpcs(stranger, actors);
  assert.equal(stranger.getLocalNpcs().length, 0, 'the feast cast is private to its owner');
  const lines = await finishRfdFeast(f);

  // Every camera move, chat box, history line and overhead lands on the capture's tick (its first
  // camera move, capture tick 407, anchors the clock).
  const start = seen.camera[0][0] - 407;
  const ticked = rows => rows.map(([tick, ...rest]) => [tick - start, ...rest]);
  assert.deepEqual(ticked(seen.camera), capture.camera, 'the captured camera, move for move');
  const name = player.getDisplayName();
  const live = text => text.replace('<player>', name);
  assert.deepEqual(ticked(seen.chat), capture.chat.map(([tick, text]) => [tick, live(text)]), 'the captured chat boxes');
  assert.deepEqual(ticked(seen.history), capture.history.map(([tick, text]) => [tick, live(text)]),
    'only the lines live logs reach the chat history');
  const overheads = [...seen.overhead, ...f.effects.filter(e => e.method === 'forceChat').map(e => [e.tick, e.values[0]])]
    .sort((a, b) => a[0] - b[0] || capture.overhead.findIndex(([, text]) => text === a[1]) - capture.overhead.findIndex(([, text]) => text === b[1]));
  assert.deepEqual(ticked(overheads), capture.overhead, 'the captured overheads');
  assert.equal(lines.length, capture.chat.length);
  // Where the capture has the player: in the doorway as the monkey, run in and kicked back to his
  // seat, then walked in as themselves and pushed aside for the Culinaromancer.
  for (const [at, x, y] of [[406, 1869, 5348], [543, 1865, 5352], [555, 1866, 5350], [557, 1866, 5349],
    [564, 1866, 5351], [570, 1866, 5345], [573, 1861, 5339], [640, 1861, 5342], [652, 1861, 5351],
    [656, 1862, 5352], [661, 1864, 5354]]) {
    assert.deepEqual(tiles.get(at + start), [x, y], `the player's tile at capture tick ${at}`);
  }

  assert.ok(seen.resets > 0, 'the camera comes back to the player when the feast ends');
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [1866, 5348],
    'the feast leaves the player on live\'s 1866,5324, in this room 24 tiles north');
  assert.equal(player.getNpcTransformationId(), -1);
  assert.ok(rfdFrozenRoomLocs(player).some(([gameval]) => gameval === '100_rings_froze'),
    'the Culinaromancer is ringed once time is frozen');
  assert.equal(!!player.getPrivateArea(), false);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(player.isUntargetable(), false);
  assert.equal(player.getPacketSender().getVarbit(1850), 3);
  for (const varbit of [1858, 1859, 1860, 1861, 1862, 1863, 1864, 1865, 1866]) {
    assert.equal(player.getPacketSender().getVarbit(varbit), 1, `guest visibility varbit ${varbit}`);
  }
  assert.equal(player.getAttribute('quest.points'), points + 1, 'the feast does not award another opening point');
  for (const [id, freeze] of [[3390,3376],[3389,3373],[3391,3388],[3392,3384],[3393,3361],
    [3394,3367],[3395,3370],[3396,3392],[3398,3380],[3400,3364]]) {
    assert.ok(f.effects.some(e => e.id === id && e.method === 'performAnimation' && e.values[0].getId() === freeze), `model-specific freeze ${id}`);
  }
  for (const seq of [2105, 710]) assert.ok(f.effects.some(e => e.id === 11891 && e.method === 'performAnimation' && e.values[0].getId() === seq), `Aris ${seq}`);
  assert.ok(f.effects.some(e => e.id === 11561 && e.method === 'performGraphic' && e.values[0].getId() === 111), 'Selim is teleported away');
  assert.ok(f.nativeFrames.some(packet => packet[0] === 21 && packet.length > 12), 'actual PlayerSession emits the visible cast in native NPC_INFO');
  assert.ok(f.owned().some(npc => npc.getId() === 4849), 'the Culinaromancer remains visibly frozen');
  const frozenAris = f.owned().find(npc => npc.getId() === 4847);
  assert.ok(frozenAris, 'the frozen room has live\'s multinpc Aris 4847');
  assert.equal(frozenAris.getContentId(player), 11890, 'shown as Aris 11890 while varbit 1850 = 3');
  assert.ok(f.owned().filter(npc => npc.getId() !== 4847 && npc.getId() !== 4849).every(npc => npc.getBaseAnimationsForUpdate()?.length), 'the ordinary rescue IDs retain frozen poses');
  await f.enter();
  assert.equal(player.getPrivateArea(), null, 'repeat entry goes to the dormant room without replay');
  assert.equal(player.getAttribute('quest.points'), points + 1);
  assert.equal(player.getAttribute(RFD_FEAST_SEEN), true);
});

test('RFD feast without Beneath Cursed Sands welcomes Osman', async t => {
  const f = rfdFeastFixture(t);
  await rfdHandover(f);
  await f.enter();
  const lines = await finishRfdFeast(f);
  assert.ok(lines.includes('I welcome Osman, Spymaster for the Emir of Al Kharid.'), JSON.stringify(lines.slice(0, 3)));
  assert.ok(!lines.some(line => line.includes('Selim')));
  assert.ok(f.effects.some(e => e.id === core.NpcIdentifiers.OSMAN_4 && e.method === 'performAnimation' && e.values[0].getId() === 714));
});

test('RFD native feast selects Selim, cancels safely and resumes without repeating ingredients or rewards', async t => {
  const f = rfdFeastFixture(t, { selim: true }), { player } = f;
  await rfdHandover(f);
  const points = player.getAttribute('quest.points');
  await f.enter();
  const first = player.getPrivateArea();
  for (let n = 0; n < 30 && !/I welcome Selim/.test(player.getDialogueManager().getCurrent()?.getText?.() ?? ''); n++) f.tick();
  assert.match(player.getDialogueManager().getCurrent()?.getText(), /I welcome Selim/);
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets(); f.tick();
  assert.equal(!!player.getPrivateArea(), false);
  assert.equal(first.isDestroyed(), true);
  assert.equal(player.getAttribute(RFD_FEAST_PENDING), true);
  assert.equal(player.getAttribute(RFD_FEAST_SEEN), false);
  assert.equal(f.owned().length, 0);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3214,3221]);
  await nextLine(f); f.tick(5);
  assert.equal(player.getAttribute(RFD_FEAST_PENDING), true, 'stale native Continue cannot complete an abandoned feast');
  await f.enter();
  const lines = await finishRfdFeast(f);
  assert.ok(lines.some(line => line.includes('I welcome Selim')));
  assert.ok(!lines.some(line => line.includes('I welcome Osman')));
  assert.equal(player.getAttribute('quest.points'), points);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.DIRTY_BLAST), 0);
});

test('RFD pending-feast Cook retalk invites entry across cancel and relog, then restores the later conversation', async t => {
  const f = rfdFeastFixture(t);
  await rfdHandover(f);
  const points = f.player.getAttribute('quest.points');
  assert.equal(await rfdCookTalk(f), "How's that banquet going?");
  const widgetId = (f.player.getPacketSender().getChatboxGroupId() << 16) | 5;
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId, childIndex: -1 }]);
  f.connection.processTurnPackets(); f.tick(2);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
  assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true, 'closing the reminder does not consume the feast');
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const save = require('../dist/game/entity/impl/player/persistence/PlayerSave').PlayerSave.fromPlayer(f.player);
  const restored = rfdFeastFixture(t, { historical: true });
  save.applyToPlayer(restored.player);
  PM.emitCustomEvent('player:bootstrap-complete', { player: restored.player });
  assert.equal(await rfdCookTalk(restored), "How's that banquet going?", 'the saved pending handoff keeps the invitation');
  await nextLine(restored);
  assert.match(restored.player.getDialogueManager().getCurrent()?.getText(), /gone and looked at the feast/);
  await restored.enter(); await finishRfdFeast(restored);
  assert.equal(await rfdCookTalk(restored), 'Can we talk about what happened in the dining room?');
  assert.equal(restored.player.getAttribute('quest.points'), points);
  assert.equal(restored.player.getInventory().getAmount(core.ItemIdentifiers.DIRTY_BLAST), 0);
  const historical = rfdFeastFixture(t, { historical: true });
  historical.player.setAttribute('recipe-for-disaster:rescues', 17);
  assert.equal(await rfdCookTalk(historical), 'Can we talk about what happened in the dining room?',
    'opening-complete legacy saves retain their existing time-bubble conversation');
});

test('RFD historical stage4 saves retain their rescue progress and native Collect uses actual op3', async t => {
  const f = rfdFeastFixture(t, { historical: true }), { player } = f;
  player.setAttribute('recipe-for-disaster:rescues', 17);
  await f.enter();
  assert.equal(player.getPrivateArea(), null);
  assert.equal(player.getAttribute('recipe-for-disaster:rescues'), 17);
  assert.ok(!f.owned().some(npc => [3390,3394].includes(npc.getId())), 'rescued historical guests stay removed');
  player.setLocation(new core.Location(3218,9623));
  const parent = core.MapObjects.get(12308, new core.Location(3219,9623), null);
  assert.ok(parent, 'the cache provides the transformed chest parent');
  const definition = core.ObjectDefinition.forPlayer(parent.getId(), player);
  assert.equal(definition.getName(), 'Chest');
  assert.equal(definition.getActions()[2], 'Collect');
  await f.click(12309,3219,9623,3);
  assert.equal(player.getInterfaceId(),402,'native op3 reaches the existing GE collection box');
  player.closeInterruptibleInterfaces();
  await f.click(12309,3219,9623,2);
  assert.notEqual(player.getInterfaceId(),402,'blank op2 does not collect');
  await f.click(12309,3219,9623,1);
  assert.notEqual(player.getInterfaceId(),402,'Bank stays with the bank handler');
});

// The cache's frozen copy of the dining room (y 5314-5334) is the room after the feast: its white
// time-bubble walls, doorway barriers and the rings at the Culinaromancer's seat (issue 3839).
function rfdFrozenRoomLocs(player) {
  const name = id => core.CacheDefinitions.getObject(id)?.name;
  const ids = new Map(['hundred_portal_door1', 'hundred_portal_door2', 'hundred_portal_door3', '100_bubble3',
    '100_bubbleb3', '100_rings_froze'].map(gameval => [core.CacheDefinitions.getLocId(gameval), gameval]));
  return core.MapObjects.ownerObjectsInScene(player, 1852, 5334, 24)
    .filter(object => ids.has(object.getId()))
    .map(object => [ids.get(object.getId()), object.getLocation().getX(), object.getLocation().getY(), name(object.getId())]);
}

test('RFD kitchen door enters and leaves the same dining dimension as the large doors', async t => {
  const f = rfdFeastFixture(t, { historical: true }), { player } = f;
  player.setAttribute('recipe-for-disaster:rescues', 17);
  player.setLocation(new core.Location(3207, 3216));
  await f.click(core.CacheDefinitions.getLocId('hundred_lumbridge_door'), 3207, 3217);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [1861, 5341],
    'the kitchen door lands inside the dimension kitchen doorway');
  assert.equal(player.getPrivateArea(), null);
  assert.ok(f.owned().some(npc => npc.getId() === core.NpcIdentifiers.CULINAROMANCER_2), 'the frozen council is there');
  // The barrier drawn for this player stands in that doorway and blocks them, so it is what they click.
  await f.click(core.CacheDefinitions.getLocId('hundred_portal_door1'), 1861, 5340);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3207, 3217],
    'the dimension kitchen door leads back into the Lumbridge kitchen');
  player.setLocation(new core.Location(3207, 3218));
  await f.click(core.CacheDefinitions.getLocId('hundred_lumbridge_door'), 3207, 3217);
  assert.ok(player.getLocation().getX() > 3000, 'from the real dining room the kitchen door still leads to the kitchen');
  // From that side it is an ordinary door, so it swung open (its open leaf is 1544): shut it again so
  // the next test finds the closed door.
  const open = [[3207, 3218], [3206, 3217], [3208, 3217], [3207, 3216]]
    .map(([x, y]) => core.MapObjects.get(core.ObjectIdentifiers.DOOR_31, new core.Location(x, y), null)).find(Boolean);
  assert.ok(open, 'the kitchen door opened');
  await f.click(open.getId(), open.getLocation().getX(), open.getLocation().getY());
  assert.ok(core.MapObjects.get(core.ObjectIdentifiers.DOOR_302, new core.Location(3207, 3217), null), 'and shut again');
});

test('RFD kitchen door is an ordinary door again once the quest is complete', async t => {
  const f = rfdFeastFixture(t, { historical: true }), { player } = f;
  f.quest.setStage(player, 5);
  player.setLocation(new core.Location(3207, 3216));
  await f.click(core.CacheDefinitions.getLocId('hundred_lumbridge_door'), 3207, 3217);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3207, 3217],
    'the kitchen door is walked through like any door, not a portal into the dimension');
  assert.equal(player.getPrivateArea(), null);
});

test('RFD dining dimension shows the cache frozen-room barrier and the Culinaromancer rings', async t => {
  const f = rfdFeastFixture(t, { historical: true }), { player } = f;
  player.setAttribute('recipe-for-disaster:rescues', 17);
  await f.enter();
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [1866, 5347],
    'the large doors land inside the barrier, as the live transport does');
  const locs = rfdFrozenRoomLocs(player);
  assert.deepEqual(locs.filter(([gameval]) => gameval === '100_rings_froze').map(([, x, y]) => [x, y]), [[1863, 5341]],
    'the rings sit on the Culinaromancer at the head of the table');
  assert.deepEqual(locs.filter(([gameval]) => gameval.startsWith('hundred_portal_door')).map(([, x, y, name]) => [x, y, name]).sort(),
    [[1861, 5340, 'Barrier'], [1867, 5347, 'Barrier'], [1867, 5348, 'Barrier']], 'a barrier stands in each doorway');
  assert.equal(locs.filter(([gameval]) => gameval.startsWith('100_bubble')).length, 41, 'the time bubble walls the whole room');
  const stranger = fixture(t).player;
  assert.equal(rfdFrozenRoomLocs(stranger).length, 0, 'the frozen room is drawn for its owner only');
  await f.click(core.CacheDefinitions.getLocId('hundred_portal_door3'), 1867, 5347);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3214, 3221], 'the barrier leads out');
  assert.equal(rfdFrozenRoomLocs(player).length, 0, 'leaving the room takes the barrier away');
  await f.enter();
  assert.ok(rfdFrozenRoomLocs(player).length > 0);
  PM.emitPlayerLogout({ player, username: player.getUsername() });
  assert.equal(rfdFrozenRoomLocs(player).length, 0, 'logging out takes the frozen room with it');
});

test('RFD feast logout persists the pending handoff and replays after real PlayerSave recovery', async t => {
  const f = rfdFeastFixture(t);
  await rfdHandover(f); await f.enter();
  const points = f.player.getAttribute('quest.points');
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(!!f.player.getPrivateArea(), false);
  assert.equal(f.owned().length, 0);
  assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true);
  const save = require('../dist/game/entity/impl/player/persistence/PlayerSave').PlayerSave.fromPlayer(f.player);
  const restored = rfdFeastFixture(t, { historical: true });
  save.applyToPlayer(restored.player);
  PM.emitCustomEvent('player:bootstrap-complete', { player: restored.player });
  assert.equal(restored.player.getAttribute(RFD_FEAST_PENDING), true);
  assert.equal(restored.player.getPacketSender().getVarbit(1850), 2);
  await restored.enter(); await finishRfdFeast(restored);
  assert.equal(restored.player.getAttribute('quest.points'), points);
  assert.equal(restored.player.getInventory().getAmount(core.ItemIdentifiers.DIRTY_BLAST), 0);
});

test('RFD feast ignores a walk click during its scripted walks, as live does', async t => {
  const f = rfdFeastFixture(t, { selim: true }), { player } = f;
  await rfdHandover(f); await f.enter();
  let walking = false;
  for (let n = 0; n < 200 && !walking; n++) {
    f.tick();
    walking = !!player.getPrivateArea() && !player.getMovementQueue().isMovementBlocked();
  }
  assert.equal(walking, true, 'the feast reaches a scripted walk');
  const held = player.getDialogueManager().getCurrent();
  assert.ok(held, 'a chat box is held during the walk');
  const at = player.getLocation();
  await f.connection.dispatch([{ type: 'move', worldX: at.getX() - 3, worldY: at.getY(), modifierFlags: 0, run: false }]);
  f.connection.processTurnPackets();
  assert.equal(player.getDialogueManager().getCurrent(), held, 'the click leaves the chat box up');
  f.tick(3);
  assert.equal(!!player.getPrivateArea(), true, 'the feast goes on');
  assert.equal(player.getAttribute(RFD_FEAST_PENDING), true);
  await finishRfdFeast(f);
});

test('RFD feast cancels on real death without consuming its pending retry', async t => {
  const f = rfdFeastFixture(t);
  await rfdHandover(f); await f.enter();
  f.player.appendDeath(); f.tick();
  assert.equal(!!f.player.getPrivateArea(), false);
  assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true);
  assert.equal(f.owned().length, 0);
  assert.equal(f.player.isUntargetable(), true, 'the real death task retains its own protection after scene cleanup');
});

test('RFD stale final-fade callback preserves a replacement talk and pending retry', async t => {
  const f = rfdFeastFixture(t), { player } = f;
  await rfdHandover(f); await f.enter();
  let finalLine = false;
  for (let n = 0; n < 400; n++) {
    const text = player.getDialogueManager().getCurrent()?.getText?.();
    if (text?.includes('you must help me defeat this evil!')) { finalLine = true; break; }
    f.tick();
  }
  assert.equal(finalLine,true);
  f.tick(8); // The final fade-out (capture tick 741) is now on screen.
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0,'Keep this line')));
  const replacement = player.getDialogueManager().getCurrent();
  f.tick(4);
  assert.equal(!!player.getPrivateArea(),false);
  assert.equal(player.getAttribute(RFD_FEAST_PENDING),true,'an abandoned final fade must not commit');
  assert.equal(player.getAttribute(RFD_FEAST_SEEN),false,'a replaced final fade cannot mark the feast seen');
  assert.equal(player.getDialogueManager().getCurrent(),replacement);
  assert.equal(player.getDialogueManager().getCurrent().getText(),'Keep this line');
  assert.equal(f.owned().length,0);
});

test('RFD actual pre-feast saves recover on login before frozen-room routing and complete only once', async t => {
  for (const insideRoom of [false, true]) await t.test(insideRoom ? 'saved in the frozen room' : 'saved in the kitchen', async t => {
    const f = rfdFeastFixture(t), { save, codec } = rfdOldSave();
    if (insideRoom) save.position = new core.Location(1867,5348);
    save.applyToPlayer(f.player);
    const progress = rfdSavedProgress(f.player);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    assert.equal(f.quest.getStage(f.player), 4);
    assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true, 'recover the actual unmarked opening-only save');
    assert.equal(f.player.getAttribute(RFD_FEAST_SEEN), false);
    assert.equal(f.player.getPacketSender().getVarbit(1850), 2);
    if (insideRoom) assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3214,3221]);
    assert.equal(f.owned().filter(npc => npc.getLocation().getX() >= 1855 && npc.getLocation().getX() <= 1870
      && npc.getLocation().getY() >= 5338 && npc.getLocation().getY() <= 5358).length, 0,
    'recovery precedes frozen-council spawning');
    assert.equal(rfdSavedProgress(f.player), progress, 'migration does not rewrite quest progress, points or items');
    assert.equal(await rfdCookTalk(f), "How's that banquet going?");
    await f.enter();
    await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets(); f.tick();
    assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true);
    assert.equal(f.player.getAttribute(RFD_FEAST_SEEN), false);
    await f.enter(); await finishRfdFeast(f);
    assert.equal(f.player.getAttribute(RFD_FEAST_SEEN), true);
    assert.equal(rfdSavedProgress(f.player), progress, 'replaying the missing scene cannot consume ingredients or award another point');
    PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
    const serialized = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
    const restoredSave = codec.hydratePlayerSave(JSON.parse(serialized, codec.reviver.bind(codec)));
    const restored = rfdFeastFixture(t);
    restoredSave.applyToPlayer(restored.player);
    PM.emitPlayerLogin({ player: restored.player, username: restored.player.getUsername(), isNewAccount: false });
    PM.emitCustomEvent('player:bootstrap-complete', { player: restored.player });
    assert.equal(restored.player.getAttribute(RFD_FEAST_SEEN), true);
    assert.equal(restored.player.getAttribute(RFD_FEAST_PENDING), false);
    assert.equal(restored.player.getPacketSender().getVarbit(1850), 3);
    assert.equal(await rfdCookTalk(restored), 'Can we talk about what happened in the dining room?');
    await restored.enter();
    assert.equal(restored.player.getPrivateArea(), null, 'a completed zero-rescue save does not replay the feast');
    assert.equal(rfdSavedProgress(restored.player), progress);
  });
});

test('RFD unmarked saves with any recorded rescue or finale progress retain every progression byte', async t => {
  const cases = [
    ['rescues', 17],
    ...['pirate', 'goblin', 'dwarf', 'guide', 'evil-dave', 'skrach', 'amik', 'awowogei'].map(name => [`${name}-stage`, 1]),
    ['pirate-state', 16], ['goblin-state', 1], ['dwarf-state', 8], ['guide-state', 1],
    ['evil-dave-state', 1], ['skrach-state', 256], ['amik-state', 1], ['awowogei-state', 256],
    ['pirate-hides-given', 1], ['pirate-first-dive', true],
    ['evil-dave-recipe', { red: 1, yellow: 2, brown: 3, orange: 0 }],
    ['evil-dave-stew', { doses: { red: 1 } }],
    ['amik-dragon-drop', true], ['amik-chicken-dead', true], ['amik-wom-briefed', 1],
    ['culinaromancer-wave', 1], ['culinaromancer-defeated', true],
  ];
  for (const [key, value] of cases) await t.test(key, t => {
    const f = rfdFeastFixture(t), { save } = rfdOldSave();
    save.attributes[`recipe-for-disaster:${key}`] = value;
    save.applyToPlayer(f.player);
    const progress = rfdSavedProgress(f.player);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    PM.emitCustomEvent('player:bootstrap-complete', { player: f.player });
    assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), false, 'recorded partial progress is never treated as an unseen opening');
    assert.equal(!!f.player.getAttribute(RFD_FEAST_SEEN), false, 'recovery does not invent a completed feast');
    assert.equal(rfdSavedProgress(f.player), progress, 'classification and synchronization are pure reads of existing progression');
    assert.equal(f.player.getPrivateArea(), null);
  });
  for (const stage of [0, 1, 3, 5, 10]) await t.test(`other main stage ${stage}`, t => {
    const f = rfdFeastFixture(t), { save } = rfdOldSave();
    save.attributes['quest.recipe_for_disaster.stage'] = stage;
    save.applyToPlayer(f.player);
    const progress = rfdSavedProgress(f.player);
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), false);
    assert.equal(rfdSavedProgress(f.player), progress);
  });
});

test('RFD already-loaded unmarked saves recover through native Cook and dining-door inputs', async t => {
  for (const input of ['cook', 'door']) await t.test(input, async t => {
    const f = rfdFeastFixture(t), { save } = rfdOldSave();
    save.applyToPlayer(f.player);
    const progress = rfdSavedProgress(f.player);
    if (input === 'cook') assert.equal(await rfdCookTalk(f), "How's that banquet going?");
    else { await f.enter(); assert.ok(f.player.getPrivateArea()); }
    assert.equal(f.player.getAttribute(RFD_FEAST_PENDING), true);
    // The feast itself shows state 3 as the room is entered (RFD-Start capture tick 405).
    assert.equal(f.player.getPacketSender().getVarbit(1850), input === 'door' ? 3 : 2);
    assert.equal(rfdSavedProgress(f.player), progress);
  });
});

function pandemoniumJimFixture(t) {
  const f = fixture(t);
  core.RegionManager.init();
  f.player.setAttribute('pandemonium:stage-version', 3);
  f.quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'pandemonium');
  f.quest.setStage(f.player, 30); // The cargo hold was built; Jim is ready to issue the log.
  f.npc = core.NPC.create(core.NpcIdentifiers.JUNIOR_JIM, new core.Location(2083,2730));
  core.World.getNpcs().add(f.npc);
  t.after(() => core.World.getNpcs().remove(f.npc));
  f.talk = async () => {
    f.player.closeInterruptibleInterfaces();
    // The canonical shipyard return waits for the conversation to close, then lands normally.
    for (let n = 0; n < 16; n++) core.TaskManager.process();
    f.player.setLocation(new core.Location(2084,2730));
    f.player.setNeedsPlacement(false);
    await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType: 1 }]);
    f.connection.processTurnPackets();
    for (let n = 0; n < 5; n++) {
      core.TaskManager.processWalkTo(f.player.getIndex()); f.player.getMovementQueue().process(); core.TaskManager.process();
    }
    assert.ok(f.player.getDialogueManager().getCurrent(), 'the real named Jim interaction starts its canonical source');
  };
  f.finish = async (stop = () => false) => {
    for (let n = 0; n < 80 && !stop(); n++) {
      if (MultiChatboxPrompt.getPending(f.player)) await choose(f, 1);
      else if (f.player.getDialogueManager().getCurrent()) await nextLine(f);
      else break;
      core.TaskManager.process();
    }
  };
  f.tasks = require('../plugins/skills/sailing/porttasks/Common.PortTasks');
  return f;
}

test('Pandemonium native initial Jim request assigns cargo before the first Sarim table visit', async t => {
  const f = pandemoniumJimFixture(t);
  await f.talk(); await f.finish();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CAPTAINS_LOG), 1);
  assert.equal(f.quest.getStage(f.player), 34);
  assert.deepEqual(f.tasks.slots(f.player)[0], { id: 599, taken: 0, delivered: 0 });
  for (let n = 0; n < 12; n++) core.TaskManager.process(); // Finish the owned shipyard return first.
  f.player.closeInterruptibleInterfaces();
  core.RegionManager.loadMapFiles(3028,3194);
  f.player.setLocation(new core.Location(3028,3193));
  f.player.setNeedsPlacement(false);
  const id = core.CacheDefinitions.getLocId('dock_loading_bay_ledger_table_port_sarim');
  await f.connection.dispatch([{ type: 'object_option', id, x: 3028, y: 3194, clickType: 1 }]);
  f.connection.processTurnPackets();
  for (let n = 0; n < 12; n++) {
    core.TaskManager.processWalkTo(f.player.getIndex()); f.player.getMovementQueue().process(); core.TaskManager.process();
  }
  assert.equal(f.tasks.heldCrate(f.player), core.ItemIdentifiers.CRATE_OF_SHIP_PARTS_7);
  assert.equal(f.tasks.slots(f.player)[0].taken, 1);
});

test('Pandemonium native cancelled log handover recovers once on Jim retalk', async t => {
  const f = pandemoniumJimFixture(t);
  await f.talk(); await f.finish(() => f.quest.getStage(f.player) === 32);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CAPTAINS_LOG), 1);
  assert.ok(!f.tasks.slots(f.player).some(slot => slot?.id === 599));
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets();
  await nextLine(f); core.TaskManager.process();
  assert.ok(!f.tasks.slots(f.player).some(slot => slot?.id === 599), 'stale Continue cannot finish the abandoned request');
  await f.talk(); await f.finish();
  assert.equal(f.quest.getStage(f.player), 34);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CAPTAINS_LOG), 1);
  assert.equal(f.tasks.slots(f.player).filter(slot => slot?.id === 599).length, 1);
});

test('Pandemonium native full bag preserves the log handover until space is made', async t => {
  const f = pandemoniumJimFixture(t);
  for (let n = 0; n < 28; n++) f.player.getInventory().addItem(new core.Item(core.ItemIdentifiers.BONES, 1));
  assert.equal(f.player.getInventory().getFreeSlots(), 0);
  await f.talk(); await f.finish();
  assert.equal(f.quest.getStage(f.player), 30);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CAPTAINS_LOG), 0);
  assert.ok(!f.tasks.slots(f.player).some(slot => slot?.id === 599));
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BONES, 1);
  await f.talk(); await f.finish();
  assert.equal(f.quest.getStage(f.player), 34);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.CAPTAINS_LOG), 1);
  assert.equal(f.tasks.slots(f.player).filter(slot => slot?.id === 599).length, 1);
});

test('Pandemonium native cargo assignment preserves a full task list and recovers after a slot is freed', async t => {
  const f = pandemoniumJimFixture(t);
  f.player.getSkillManager().setMaxLevel(core.Skill.SAILING, 99);
  const tasks = f.tasks.DATA.tasks.filter(task => task.cancellable !== false).slice(0, 5)
    .map(task => ({ id: task.id, taken: 0, delivered: 0 }));
  f.tasks.setSlots(f.player, tasks);
  const before = JSON.stringify(f.tasks.slots(f.player));
  await f.talk(); await f.finish();
  assert.equal(f.quest.getStage(f.player), 32, 'the request cannot advance without an actual task slot');
  assert.equal(JSON.stringify(f.tasks.slots(f.player)), before);
  require('../plugins/skills/sailing/porttasks/PortMaster.PortTasks').cancel(f.player, 4);
  await f.talk(); await f.finish();
  assert.equal(f.quest.getStage(f.player), 34);
  assert.deepEqual(f.tasks.slots(f.player).slice(0, 4), tasks.slice(0, 4));
  assert.deepEqual(f.tasks.slots(f.player)[4], { id: 599, taken: 0, delivered: 0 });
});

function pandemoniumShipFixture(t, stage = 14, save) {
  const f = fixture(t);
  core.RegionManager.init();
  f.player.setIndex(f.player.getIndex() % 2000);
  f.player.getSession().setPlayer(f.player);
  f.player.setUsername(`pandemonium${f.player.getIndex()}`);
  f.quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(entry => entry.key === 'pandemonium');
  if (save) {
    save.applyToPlayer(f.player);
    core.Sailing.onLogin(f.player);
  } else {
    f.player.setAttribute('pandemonium:stage-version', 3);
    f.quest.setStage(f.player, stage);
  }
  const lifecycle = () => ({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  f.login = () => PM.emitPlayerLogin(lifecycle());
  t.after(() => PM.emitPlayerLogout(lifecycle()));
  f.login();
  const ships = require('../plugins/skills/sailing/StaticShips.Sailing');
  f.ship = () => ships.all().find(ship => ship.boat.ownerPlayerId === f.player.getIndex());
  return f;
}

test('Pandemonium native: the tutorial uses its two-column cache hull and keeps both crew on deck', t => {
  const f = pandemoniumShipFixture(t), ship = f.ship();
  assert.ok(ship, 'the real login handler restores the owner-only tutorial ship');
  assert.deepEqual([ship.boat.configId, ship.spec.templateChunkX, ship.spec.templateChunkY], [2, 480, 800],
    'the captured tutorial template uses the active-cache 2x5 world-entity type');
  assert.deepEqual([ship.spec.hull.width, ship.spec.hull.length], [256, 640]);
  assert.deepEqual(ship.spec.boardingTile, { x: 4, y: 4 });
  const crew = [...core.World.getNpcs()].filter(npc => npc.getOwner() === f.player && [14958, 14963].includes(npc.getId()));
  assert.equal(crew.length, 2);
  assert.deepEqual(crew.map(npc => [npc.getId(), npc.getLocation().getX() - ship.boat.deckBaseX,
    npc.getLocation().getY() - ship.boat.deckBaseY]).sort((a, b) => a[0] - b[0]), [[14958, 4, 3], [14963, 3, 2]]);
  for (const npc of crew) {
    const x = npc.getLocation().getX() - ship.boat.deckBaseX, y = npc.getLocation().getY() - ship.boat.deckBaseY;
    assert.ok(ship.spec.walkableDeck.some(tile => tile.x === x && tile.y === y), `${npc.getId()} stands on its actual hull`);
  }
});

test('Pandemonium native: first visibility and relog send the interactive hook on the drawn deck plane', t => {
  const f = pandemoniumShipFixture(t);
  const sync = require('../dist/game/content/sailing/WorldEntitySync').WorldEntitySync;
  const hookId = core.CacheDefinitions.getLocId('sailing_intro_salvaging_hook');
  const hookPackets = () => sync.flush(f.player).filter(packet => packet[0] === 134 && packet.readUInt16BE(2) === hookId);
  const verify = () => {
    const ship = f.ship(), packets = hookPackets();
    assert.equal(packets.length, 1, 'one initial hook update reaches the native client');
    assert.deepEqual([packets[0].readUInt16BE(4) - ship.boat.deckBaseX,
      packets[0].readUInt16BE(6) - ship.boat.deckBaseY, packets[0][8], packets[0][9] & 3], [3, 2, 1, 1]);
    assert.equal(packets[0][10] & 1, 1, 'Deploy is enabled');
    assert.ok(core.MapObjects.getPrivateArea(f.player, hookId,
      new core.Location(ship.boat.deckBaseX + 3, ship.boat.deckBaseY + 2, 0)), 'server lookup keeps deck clicks at z=0');
  };
  verify();
  const old = f.ship();
  f.login();
  assert.notEqual(f.ship().boat.entityIndex, old.boat.entityIndex, 'relog recreates the private ship');
  verify();
});

// The rev 235/242 tutorial deck puts the hook at (3,2) (c447b95b6; rsprox_transcripts/235/00859.txt).
async function pandemoniumDeploy(f, id = core.CacheDefinitions.getLocId('sailing_intro_salvaging_hook'), ship = f.ship()) {
  const x = ship.boat.deckBaseX + 3, y = ship.boat.deckBaseY + 2;
  const { ClientPacketId } = require('../dist/net/protocol/NativeClientPackets');
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  const frame = Buffer.alloc(8);
  frame[0] = ClientPacketId.OPLOC1;
  frame[1] = (x + 128) & 255;
  frame[2] = x >>> 8;
  frame.writeUInt16LE(y, 3);
  frame[6] = id >>> 8;
  frame[7] = (id + 128) & 255;
  const decoded = decodeClientPackets(frame);
  assert.deepEqual(decoded, [{ type: 'object_option', id, x, y, clickType: 1 }]);
  await f.connection.dispatch(decoded);
  f.connection.processTurnPackets();
  core.TaskManager.processWalkTo(f.player.getIndex());
  core.TaskManager.process();
}

test('Pandemonium native: parent Deploy reaches the canonical salvage handover exactly once', async t => {
  const f = pandemoniumShipFixture(t);
  f.player.closeInterruptibleInterfaces();
  f.player.setNeedsPlacement(false);
  await pandemoniumDeploy(f);
  assert.ok(f.player.getDialogueManager().getCurrent(), 'the real OPLOC1 producer reaches the quest transcript');
  for (let lines = 0; lines < 120 && f.quest.getStage(f.player) < 16; lines++) {
    if (MultiChatboxPrompt.getPending(f.player)) await choose(f, 1);
    else if (f.player.getDialogueManager().getCurrent()) await nextLine(f);
    core.TaskManager.process();
  }
  assert.equal(f.quest.getStage(f.player), 16, 'native Continue reaches the existing cup/overboard handover');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1);
  PM.emitCustomEvent('npc-dialogue:action', { player: f.player, npcId: core.NpcIdentifiers.WILL,
    page: 'Pandemonium', stepId: 'p40qKY', handled: false, end: false });
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1, 'stale handover cannot duplicate the cup');
});

test('Pandemonium native: foreign and Modify clicks cannot salvage, and cancelling allows an owned retry', async t => {
  const f = pandemoniumShipFixture(t), stranger = pandemoniumShipFixture(t);
  for (const context of [f, stranger]) {
    context.player.closeInterruptibleInterfaces();
    context.player.setNeedsPlacement(false);
  }
  await pandemoniumDeploy(stranger, undefined, f.ship());
  assert.equal(stranger.player.getDialogueManager().getCurrent(), undefined, 'a foreign owner cannot operate this ship');
  const ship = f.ship();
  await f.connection.dispatch([{ type: 'object_option', id: core.CacheDefinitions.getLocId('sailing_intro_salvaging_hook'),
    x: ship.boat.deckBaseX + 3, y: ship.boat.deckBaseY + 2, clickType: 5 }]);
  f.connection.processTurnPackets();
  core.TaskManager.processWalkTo(f.player.getIndex());
  core.TaskManager.process();
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, 'Modify cannot become Deploy');
  assert.equal(f.quest.getStage(f.player), 14);
  await pandemoniumDeploy(f);
  const widgetId = (f.player.getPacketSender().getChatboxGroupId() << 16) | 5;
  assert.ok(f.player.getDialogueManager().getCurrent());
  f.player.closeInterruptibleInterfaces();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId, childIndex: -1 }]);
  f.connection.processTurnPackets();
  assert.equal(f.quest.getStage(f.player), 14, 'a closed source cannot advance through a stale Continue');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 0);
  for (let n = 0; n < 2; n++) core.TaskManager.process();
  f.login();
  f.player.closeInterruptibleInterfaces();
  f.player.setNeedsPlacement(false);
  await pandemoniumDeploy(f, core.ObjectIdentifiers.SALVAGING_HOOK_2);
  assert.ok(f.player.getDialogueManager().getCurrent(), 'a visible-child click retries the same owned parent after relog');
});

test('Pandemonium native: the captured helm and sails still sail to the wreck with Deploy available', async t => {
  const f = pandemoniumShipFixture(t, 10), ship = f.ship();
  for (const [x, y] of [[3054, 3193], [3054, 3120], [3051, 3110], [3048, 3070], [3032, 3050]]) {
    core.RegionManager.loadMapFiles(x, y, true);
  }
  f.player.closeInterruptibleInterfaces();
  f.player.setNeedsPlacement(false);
  const operate = async (part, clickType) => {
    const loc = ship.spec.locs.find(loc => loc.part === part);
    await f.connection.dispatch([{ type: 'object_option', id: loc.id,
      x: ship.boat.deckBaseX + loc.x, y: ship.boat.deckBaseY + loc.y, clickType }]);
    f.connection.processTurnPackets();
    for (let tick = 0; tick < 6; tick++) {
      core.TaskManager.processWalkTo(f.player.getIndex());
      f.player.getMovementQueue().beginCycle();
      f.player.getMovementQueue().process();
      core.TaskManager.process();
    }
  };
  await operate('helm', 1);
  assert.equal(ship.boat.helmPlayerId, f.player.getIndex(), 'Navigate uses the actual parent and reachable deck');
  await operate('sails', 2);
  assert.equal(ship.boat.moveMode, 2, 'Set starts the observed full-sail voyage');
  // The player, not a timed quest replay, steers along the recorded route.
  const headings = new Map([[0, 0], [25, 2], [31, 1], [61, 0]]);
  const { ClientPacketId } = require('../dist/net/protocol/NativeClientPackets');
  const { decodeClientPackets } = require('../dist/net/protocol/ClientProtocol');
  for (let tick = 0; tick < 350 && f.quest.getStage(f.player) < 12; tick++) {
    if (headings.has(tick)) {
      const heading = headings.get(tick);
      const decoded = decodeClientPackets(Buffer.from([ClientPacketId.SET_HEADING, heading]));
      assert.deepEqual(decoded, [{ type: 'set_heading', heading }]);
      await f.connection.dispatch(decoded);
      f.connection.processTurnPackets();
      assert.equal(ship.boat.heading, heading * 128, 'the helmsman\'s native input steers the supplied boat');
    }
    core.BoatManager.tick();
    // Live arrives when the player un-sets the sails at the wreck (rsprox 242, tick 3300).
    const { tileX, tileY } = ship.boat;
    if (ship.boat.moveMode !== 0 && tileX >= 3018 && tileX <= 3040 && tileY >= 3030 && tileY <= 3049) {
      await operate('sails', 5);
      assert.equal(ship.boat.moveMode, 0, 'native Un-set stops the boat at the wreck');
    }
  }
  assert.equal(f.quest.getStage(f.player), 12,
    `the existing route arrives with the wider hull (boat ${ship.boat.tileX},${ship.boat.tileY}, ${JSON.stringify(ship.boat.lastStep)})`);
  f.player.closeInterruptibleInterfaces();
  const will = [...core.World.getNpcs()].find(npc => npc.getOwner() === f.player && npc.getId() === 14958);
  assert.ok(will);
  await f.connection.dispatch([{ type: 'npc_option', index: will.getIndex(), clickType: 1 }]);
  f.connection.processTurnPackets();
  for (let tick = 0; tick < 6; tick++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().beginCycle();
    f.player.getMovementQueue().process();
    core.TaskManager.process();
  }
  // Will's arrival talk sets 14 on its "*sigh*" line (c447b95b6, rsprox 242).
  assert.ok(f.player.getDialogueManager().getCurrent(), 'native Talk-to starts Will\'s arrival talk');
  for (let lines = 0; lines < 40 && f.quest.getStage(f.player) < 14; lines++) {
    if (MultiChatboxPrompt.getPending(f.player)) await choose(f, 1);
    else if (f.player.getDialogueManager().getCurrent()) await nextLine(f);
    core.TaskManager.process();
  }
  assert.equal(f.quest.getStage(f.player), 14);
  assert.equal(ship.spec.locs.some(loc => loc.id === core.ObjectIdentifiers.SMALL_SHIPWRECK), false,
    'arrival does not place an unrelated wreck model on the deck');
  f.player.closeInterruptibleInterfaces();
  await pandemoniumDeploy(f);
  assert.ok(f.player.getDialogueManager().getCurrent(), 'Deploy remains usable after the ordinary voyage');
});



function sourceStartChoice(page, hook) {
  const record = require('../data/definitions/npc-dialogues.json')[page];
  function find(steps) {
    for (const step of steps) {
      if (step.options?.some(option => option.hook === hook)) return step;
      for (const nested of [step.steps ?? [], ...(step.options ?? []).map(option => option.steps ?? [])]) {
        const result = find(nested);
        if (result) return result;
      }
    }
  }
  for (const [variant, steps] of Object.entries(record.variants)) {
    const choice = find(steps);
    if (choice) return { variant, choice };
  }
  throw Error(`Missing canonical start choice ${hook}`);
}

for (const [page, key, npcKey, hook, reasons] of [
  ['In Search of the Myreque', 'in_search_of_the_myreque', 'VANSTROM_KLAUSE_8', 'quest:in-search-of-the-myreque:start', ['Agility level of at least 25']],
]) test(`${page} native start refusal exposes existing reasons without playing accepted dialogue`, async t => {
  const f = fixture(t), quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === key);
  const { variant, choice } = sourceStartChoice(page, hook);
  const show = () => {
    const request = { player: f.player, npcId: core.NpcIdentifiers[npcKey], variant: { page, variant }, exact: true, select: () => [choice] };
    PM.emitCustomEvent('npc-dialogue:start', request);
    assert.equal(request.handled, true);
    return request;
  };
  const refuse = async expected => {
    show(); await choose(f, choice.options.findIndex(option => option.hook === hook) + 1);
    assert.equal(quest.getStage(f.player), 0);
    assert.equal(Number(f.player.getAttribute('quest.points')) || 0, 0);
    assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
    f.player.getSession().flushPackets();
    const packets = Buffer.concat(f.packets).toString('utf8');
    for (const reason of expected) assert.ok(packets.includes(reason), reason);
  };
  await refuse(reasons);
  f.player.getSkillManager().setMaxLevels(core.Skill.AGILITY, 25, false);
  f.player.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 25, false);
  await refuse(['You must complete Nature Spirit to start this quest.']);
  const prerequisite = require('../plugins/quests/QuestRuntime').getRegisteredQuests().find(q => q.key === 'nature_spirit');
  prerequisite.setStage(f.player, prerequisite.completionValue);
  show(); await choose(f, choice.options.findIndex(option => option.hook === hook) + 1);
  assert.ok(quest.getStage(f.player) > 0, 'meeting the existing requirements starts normally');
  assert.ok(f.player.getDialogueManager().getCurrent(), 'the canonical accepted branch is still played');
});

test('a rejected owned quest-start hook preserves a replacement conversation and its next native choice', async t => {
  const f = fixture(t), page = 'Fairytale I - Growing Pains', hook = 'quest:fairytale-i-growing-pains:start';
  const { variant, choice } = sourceStartChoice(page, hook);
  const hooks = PM.customEventHooks.get('npc-dialogue:hook'), start = hooks.length;
  t.after(() => hooks.splice(start));
  let replacement, refused;
  PM.createApi('RefusalReplacementTest').onCustomEvent('npc-dialogue:hook', event => {
    if (event.player !== f.player || event.hook !== hook) return;
    refused = event.end === true;
    replacement = request(f.player, f.npc);
  });
  const old = { player: f.player, npcId: core.NpcIdentifiers.MARTIN_THE_MASTER_GARDENER, variant: { page, variant }, exact: true, select: () => [choice] };
  PM.emitCustomEvent('npc-dialogue:start', old);
  await nextLine(f); // the box about this player's low levels
  await choose(f, choice.options.findIndex(option => option.hook === hook) + 1);
  assert.equal(refused, true, 'the real prerequisite handler rejected this start');
  assert.equal(replacement.handled, true);
  assert.equal(MultiChatboxPrompt.getPending(f.player).title, 'Ask about the Christmas Event?');
  assert.equal(old.cancel(), false, 'the ended playback no longer owns the replacement');
  await choose(f, 1);
  assert.match(f.player.getDialogueManager().getCurrent().getText(), /Can't you see the huge queue/);
  assert.equal(Number(f.player.getAttribute('quest.points')) || 0, 0);
});

test('action hook end stops its tail and preserves a replacement native dialogue', t => {
  for (const replace of [false, true]) {
    const f = fixture(t), hooks = PM.customEventHooks.get('npc-dialogue:hook'), start = hooks.length;
    t.after(() => hooks.splice(start));
    PM.createApi('ActionEndTest').onCustomEvent('npc-dialogue:hook', event => {
      if (event.player !== f.player || event.hook !== 'test:refusal') return;
      event.end = true;
      if (replace) {
        const builder = new core.DialogueChainBuilder(); builder.add(new core.NpcDialogue(0, cookId, 'Replacement dialogue.'));
        f.player.getDialogueManager().startDialogues(builder);
      }
    });
    const playback = { player: f.player, npcId: cookId, variant: { page: '2025 Christmas event', variant: 'starting-the-event-talking-to-the-cook' }, exact: true,
      select: () => [{ type: 'action', hook: 'test:refusal' }, { npc: 'The refused tail must not play.' }] };
    PM.emitCustomEvent('npc-dialogue:start', playback);
    assert.equal(playback.handled, true);
    assert.equal(f.player.getDialogueManager().getCurrent()?.getText(), replace ? 'Replacement dialogue.' : undefined);
    playback.cancel();
    assert.equal(f.player.getDialogueManager().getCurrent()?.getText(), replace ? 'Replacement dialogue.' : undefined);
  }
});


test('Nature Spirit retains its canonical Drezel prerequisite refusal', async t => {
  const f = fixture(t), quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  const priest = quests.find(q => q.key === 'priest_in_peril'), nature = quests.find(q => q.key === 'nature_spirit');
  priest.setStage(f.player, priest.completionValue);
  // Kept: without it Drezel answers the lost-dagger branch of his post-quest page first.
  f.player.getInventory().adds(core.ItemIdentifiers.WOLFBANE, 1);
  const npcId = core.NpcIdentifiers.DREZEL, npc = core.NPC.create(npcId, new core.Location(3440, 9897));
  assert.equal(PM.emitNpcInteraction({ player: f.player, npc, npcId, action: 'Talk-to', clickType: 1, handled: false }), true);
  const lines = [];
  for (let n = 0; n < 10 && f.player.getDialogueManager().getCurrent(); n++) {
    const current = f.player.getDialogueManager().getCurrent(); if (current.getText) lines.push(current.getText());
    await nextLine(f);
  }
  assert.ok(lines.some(line => line.startsWith("Well... I don't think so.")), 'Drezel speaks the existing canonical refusal');
  f.player.getSession().flushPackets();
  assert.ok(Buffer.concat(f.packets).includes(Buffer.from('You do not meet all of the requirements to start the Nature Spirit quest.')));
  assert.equal(nature.getStage(f.player), 0);
  assert.equal(Number(f.player.getAttribute('quest.points')) || 0, 0);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
});

const REJECTED_START_ROUTES = [
  // Live starts Jungle Potion as the player continues past their acceptance line, not on "Yes."
  // (rsprox captures, the user's JunglePotion run ticks 158-160; docs/quests/jungle-potion/README.md).
  { page: 'Jungle Potion', key: 'jungle_potion', npc: 'TRUFITUS', quests: ['druidic_ritual'], startsAfterLines: 1,
    route: ['What does Bwana mean?', 'Yes, of course I do.', 'A proposition eh? Sounds interesting!', 'Me? How can I help?', 'Yes.'] },
  // Live starts Haunted Mine as the Zealot's history ends (rsprox.com 73c0ea1a t711); its Crafting level is not asked for there.
  { page: 'Haunted Mine', key: 'haunted_mine', npc: 'ZEALOT', quests: ['priest_in_peril'], startsAfterLines: 12,
    route: ['I follow the path of Saradomin.', 'I come seeking challenges and quests.', 'Yes.'] },
  // "Yes." only opens "Sure, sounds interesting!"; its continue starts it (rsprox.com 0aa6caa3 ticks 849-854, 899ba6a3 ticks 1790-1793).
  { page: 'Between a Rock...', key: 'between_a_rock', npc: 'DONDAKAN_THE_DWARF', skills: true, quests: ['dwarf_cannon', 'fishing_contest'], startsAfterLines: 1,
    route: ['Why are you firing a cannon at a wall?', 'Yes.'] },
  // Sigmund's reply starts it, once the player's own line is continued (rsprox.com 30e858e7 ticks 2642-2645).
  { page: 'The Lost Tribe', key: 'the_lost_tribe', npc: 'SIGMUND_13', skills: true, quests: ['goblin_diplomacy', 'rune_mysteries'], startsAfterLines: 1,
    route: ['Do you have any quests for me?', 'Yes.'] },
  { page: 'Meat and Greet', key: 'meat_and_greet', npc: 'EMELIO', quests: ['children_of_the_sun'], route: ['Yes.'] },
  { page: 'The Curse of Arrav', key: 'curse_of_arrav', npc: 'ELIAS_WHITE', skills: true, quests: ['defender_of_varrock', 'troll_romance'], route: ['Yes.'] },
];
// Rum Deal's start prompt is "Start the Rum Deal quest?" with "Yes." (the Pirate Pete page and the rev 242 capture).
const RUM_START_ROUTE = { npc: 'PIRATE_PETE', route: ['Yes.'] };
const carriedItems = player => player.getInventory().getItems().filter(item => item.getId() >= 0).map(item => [item.getId(), item.getAmount(), item.getMeta()]);
async function followNativeStartRoute(f, definition) {
  const npcId = core.NpcIdentifiers[definition.npc], npc = core.NPC.create(npcId, new core.Location(3222, 3218));
  assert.equal(PM.emitNpcInteraction({ player: f.player, npc, npcId, action: 'Talk-to', clickType: 1, handled: false }), true);
  for (const option of definition.route) {
    for (let n = 0; n < 80 && !MultiChatboxPrompt.getPending(f.player); n++) {
      assert.ok(f.player.getDialogueManager().getCurrent(), `source dialogue reaches ${option}`);
      await nextLine(f);
    }
    const menu = MultiChatboxPrompt.getPending(f.player), index = menu?.options.indexOf(option) ?? -1;
    assert.ok(index >= 0, `${option} in ${JSON.stringify(menu)}`);
    await choose(f, index + 1);
  }
}
async function assertRejectedStart(f, key, items) {
  const player = f.player;
  assert.equal(registeredQuest(key).getStage(player), 0);
  assert.equal(Number(player.getAttribute('quest.points')) || 0, 0);
  assert.deepEqual(carriedItems(player), items);
  assert.equal(player.getDialogueManager().getCurrent(), undefined, 'the accepted source tail is not played');
  assert.equal(player.getPacketSender().getChatboxGroupId(), -1, 'the existing refusal messages are uncovered');
  assert.equal(MultiChatboxPrompt.getPending(player), null);
  for (let n = 0; n < 3; n++) { await choose(f, 1); await nextLine(f); }
  assert.equal(registeredQuest(key).getStage(player), 0, 'stale native replies cannot reach later quest actions');
  assert.deepEqual(carriedItems(player), items);
}
for (const definition of REJECTED_START_ROUTES) test(`${definition.page} normal rejected-start routes stop before accepted actions and retry successfully`, async t => {
  const f = fixture(t), items = carriedItems(f.player);
  const refuse = async () => {
    const first = f.packets.length;
    await followNativeStartRoute(f, definition);
    await assertRejectedStart(f, definition.key, items);
    f.player.getSession().flushPackets();
    assert.match(Buffer.concat(f.packets.slice(first)).toString('utf8'), /You (?:must complete|need)/, 'real packets contain the existing requirement reason');
  };
  await refuse();
  startSkillLevels(f.player, 99);
  if (definition.skills) await refuse();
  completePrerequisites(f.player, definition.quests);
  const quest = registeredQuest(definition.key), stages = [];
  const setStage = quest.setStage;
  t.mock.method(quest, 'setStage', function (player, value) {
    if (player === f.player) stages.push([this.getStage(player), value]);
    return setStage.call(this, player, value);
  });
  await followNativeStartRoute(f, definition);
  for (let n = 0; n < (definition.startsAfterLines ?? 0); n++) {
    assert.deepEqual(stages, [], `not started with ${n} of the lines after the last answer continued`);
    await nextLine(f);
  }
  assert.ok(quest.getStage(f.player) > 0);
  assert.ok(f.player.getDialogueManager().getCurrent() ?? MultiChatboxPrompt.getPending(f.player), 'eligible acceptance still plays its source branch');
  for (let n = 0; n < 40 && f.player.getDialogueManager().getCurrent() && !MultiChatboxPrompt.getPending(f.player); n++) await nextLine(f);
  assert.equal(stages.filter(([, to]) => to === stages[0][1]).length, 1, 'started once');
});

for (const mode of ['missing quests', 'skills only', 'drained skills']) test(`Rum Deal normal choice rejects ${mode} without knockout, items or quest points`, async t => {
  const f = fixture(t), items = carriedItems(f.player), location = f.player.getLocation().clone();
  if (mode === 'missing quests') startSkillLevels(f.player, 99);
  else { completePrerequisites(f.player, ['zogre_flesh_eaters', 'priest_in_peril']); if (mode === 'drained skills') startSkillLevels(f.player, 99, 1); }
  await followNativeStartRoute(f, RUM_START_ROUTE);
  await assertRejectedStart(f, 'rum_deal', items);
  assert.ok(f.player.getLocation().equals(location), 'a rejected choice cannot enter the knockout sequence');
  f.player.getSession().flushPackets();
  const packets = Buffer.concat(f.packets).toString('utf8');
  if (mode === 'missing quests') assert.ok(packets.includes('You must complete Zogre Flesh Eaters to start this quest.'));
  else for (const [required, skill] of [[40, 'Farming'], [50, 'Fishing'], [47, 'Prayer'], [42, 'Crafting'], [42, 'Slayer']]) {
    assert.ok(packets.includes(`You need ${required} ${skill} to start this quest.`), `${skill} refusal is explicit`);
  }
  // Rum's existing predicate reads current levels: boosting passes, draining fails.
  startSkillLevels(f.player, mode === 'drained skills' ? 1 : 99, 99);
  completePrerequisites(f.player, ['zogre_flesh_eaters', 'priest_in_peril']);
  await followNativeStartRoute(f, { ...RUM_START_ROUTE, route: [...RUM_START_ROUTE.route, 'Of course, I fear no demon!'] });
  assert.equal(registeredQuest('rum_deal').getStage(f.player), 2, 'an eligible acceptance starts it and agreeing to the fight is stage 2');
});

test('Rum Deal alternate source hook refuses without playing its accepted tail', async t => {
  const f = fixture(t), items = carriedItems(f.player), hook = 'quest:rum-deal:start';
  const { variant, choice } = sourceStartChoice('Pirate Pete', hook);
  const event = { player: f.player, npcId: core.NpcIdentifiers.PIRATE_PETE, variant: { page: 'Pirate Pete', variant }, exact: true, select: () => [choice] };
  PM.emitCustomEvent('npc-dialogue:start', event); assert.equal(event.handled, true);
  await choose(f, choice.options.findIndex(option => option.hook === hook) + 1);
  await assertRejectedStart(f, 'rum_deal', items);
});

// Rum Deal's "Yes." carries the dump's start hook (quest:rum-deal:start), so the refusal is on the hook.
test('a refused choice preserves replacement UI opened by its owning handler', async t => {
  const f = fixture(t), hooks = PM.customEventHooks.get('npc-dialogue:hook'), start = hooks.length;
  t.after(() => hooks.splice(start));
  let replacement, refused;
  PM.createApi('RefusedChoiceReplacement').onCustomEvent('npc-dialogue:hook', event => {
    if (event.player !== f.player || event.hook !== 'quest:rum-deal:start') return;
    refused = event.end === true;
    replacement = request(f.player, f.npc);
  });
  await followNativeStartRoute(f, RUM_START_ROUTE);
  assert.equal(refused, true, 'Rum has already rejected this choice');
  assert.equal(replacement.handled, true);
  assert.equal(registeredQuest('rum_deal').getStage(f.player), 0);
  assert.equal(MultiChatboxPrompt.getPending(f.player).title, 'Ask about the Christmas Event?');
  await choose(f, 1);
  assert.match(f.player.getDialogueManager().getCurrent().getText(), /Can't you see the huge queue/);
});

for (const withSigil of [false, true]) {
  test(`Shadow Golem reprogram dialogue speaks once through native Continue (sigil=${withSigil})`, async t => {
    const f = fixture(t), { player } = f;
    t.after(() => {
      for (const npc of [...core.World.getNpcs()]) {
        if (npc.getOwner?.() === player) PM.removeNpc(npc);
      }
    });
    const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
    const quest = quests.find(entry => entry.key === 'shadow_of_the_storm');
    const golem = quests.find(entry => entry.key === 'the_golem');
    golem.setStage(player, golem.completionValue);
    quest.setStage(player, 90);
    player.setAttribute('quest.shadow_of_the_storm.helpers', 1 << 4);
    const sigil = core.ItemIdentifiers.DEMONIC_SIGIL;
    if (withSigil) player.getInventory().add(new core.Item(sigil));
    const npcId = core.NpcIdentifiers.CLAY_GOLEM_3;
    const npc = core.NPC.create(npcId, new core.Location(3478, 3089));
    const talk = () => PM.emitNpcInteraction({ player, npc, npcId, action: 'Talk-to', clickType: 1, handled: false });
    assert.equal(talk(), true);
    const lines = [];
    for (let guard = 0; guard < 30 && player.getDialogueManager().getCurrent(); guard++) {
      lines.push(player.getDialogueManager().getCurrent().getText().replace(/\s+/g, ' ').trim());
      await nextLine(f);
    }
    assert.equal(player.getDialogueManager().getCurrent(), undefined, 'the canonical exchange ends');
    assert.equal(lines.length, withSigil ? 7 : 8, 'one exchange and only the matching sigil branch');
    assert.equal(new Set(lines).size, lines.length, 'no spoken line repeats');
    assert.match(lines[0], /^I sensed a great darkness/);
    assert.match(lines.at(-1), withSigil ? /Take this demonic sigil/ : /I will wait/);
    // The capture's recruiting moves the golem's own varbit (1379 to 3, ours t2021), not the stage.
    assert.equal(quest.getStage(player), 90);
    if (withSigil) assert.equal(player.getPacketSender().getVarbit(1379), 3, 'the existing sigil handoff recruits once');
    assert.equal(player.getInventory().getAmount(sigil), 0, 'only the existing sigil handoff consumes the offered item');
    assert.equal(talk(), true, 'the next canonical conversation remains reachable after closing');
    player.closeInterruptibleInterfaces();
    await nextLine(f);
    assert.equal(player.getDialogueManager().getCurrent(), undefined, 'stale Continue cannot resume a cancelled exchange');
  });
}

// #2289: exercise the registered NPC route and native continuation packets; no
// synthetic transcript or direct condition/variant hooks stand in for playback.
function jorralFixture(t, eligible = true) {
  const f = fixture(t);
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  const quest = key => {
    const entry = quests.find(entry => entry.key === key);
    assert.ok(entry, `registered quest ${key}`);
    return entry;
  };
  f.quest = quest('making_history');
  if (eligible) {
    quest('the_restless_ghost').setStage(f.player, quest('the_restless_ghost').startedValue);
    quest('priest_in_peril').setStage(f.player, quest('priest_in_peril').completionValue);
  }
  f.player.setLocation(new core.Location(2437, 3346));
  core.RegionManager.loadMapFiles(2437, 3347);
  f.npc = core.NPC.create(core.NpcIdentifiers.JORRAL, new core.Location(2437, 3347));
  core.World.getNpcs().add(f.npc);
  f.npc.setRegistered(true);
  t.after(() => { f.npc.setRegistered(false); core.World.getNpcs().remove(f.npc); });
  f.trace = [];
  f.talk = () => hansOp(f, 'Talk-to');
  f.menu = () => MultiChatboxPrompt.getPending(f.player);
  f.select = async text => {
    const menu = f.menu();
    assert.ok(menu?.options.includes(text), `expected ${text}: ${JSON.stringify(menu)}; trace=${JSON.stringify(f.trace)}`);
    await choose(f, menu.options.indexOf(text) + 1);
  };
  f.advance = async () => {
    const current = f.player.getDialogueManager().getCurrent();
    const text = current?.getText?.();
    if (text) f.trace.push(text.replace(/\s+/g, ' '));
    await nextLine(f);
  };
  // "Tell me more." plays the outpost cutscene: an empty held box while its ticks run.
  f.untilMenu = async () => {
    for (let n = 0, ticks = 0; n < 60 && ticks < 80 && !f.menu();) {
      assert.ok(f.player.getDialogueManager().getCurrent(), `conversation closed before menu: ${JSON.stringify(f.trace)}`);
      if (f.player.getDialogueManager().getCurrent()?.getText?.()) {
        await f.advance();
        n++;
      } else {
        core.TaskManager.process();
        ticks++;
      }
    }
    assert.ok(f.menu(), `no menu within 60 continuations: ${JSON.stringify(f.trace)}`);
  };
  return f;
}

for (const contact of ['A trader in Ardougne', 'A ghost in Port Phasmatys', 'A warrior in Rellekka']) {
  test(`Jorral task explanation reaches its follow-up menu and ends after ${contact}`, async t => {
    const f = jorralFixture(t);
    await f.talk();
    await f.untilMenu();
    assert.equal(f.quest.getStage(f.player), 0, 'hearing the introduction does not start the quest');
    await f.select('Tell me more.');
    await f.untilMenu();
    assert.equal(f.menu().title, 'Start the Making History quest?');
    await f.select('Yes.');
    assert.equal(f.quest.getStage(f.player), f.quest.startedValue, 'the actual acceptance hook starts the quest');
    await f.untilMenu();
    await f.select(contact);
    await f.untilMenu();
    assert.deepEqual(f.menu().options, ["What's the story so far?", 'What do I need to do now?', 'Got to go, bye!'],
      `contact explanation must reach its continuation: ${JSON.stringify(f.trace)}`);
    await f.select('Got to go, bye!');
    for (let n = 0; n < 5 && f.player.getDialogueManager().getCurrent(); n++) await f.advance();
    assert.equal(f.menu(), null, 'goodbye leaves no pending menu');
    assert.equal(f.player.getDialogueManager().isActive(), false, 'goodbye ends playback');
    assert.equal(f.quest.getStage(f.player), f.quest.startedValue, 'ending the conversation preserves progress');
  });
}

test('Jorral missing prerequisites refuses once and native close leaves a fresh start available', async t => {
  const f = jorralFixture(t, false);
  await f.talk();
  for (let n = 0; n < 10 && f.player.getDialogueManager().getCurrent(); n++) await f.advance();
  assert.equal(f.menu(), null);
  assert.equal(f.player.getDialogueManager().isActive(), false, `refusal must end: ${JSON.stringify(f.trace)}`);
  assert.equal(f.trace.filter(text => text === "Don't bother, you're not experienced enough to help me!").length, 1);
  assert.equal(f.quest.getStage(f.player), 0);
  await f.talk();
  await f.connection.dispatch([{ type: 'interface_close' }]);
  f.connection.processTurnPackets();
  assert.equal(f.menu(), null);
  assert.equal(f.quest.getStage(f.player), 0, 'closing cannot start the quest');
  await f.talk();
  assert.ok(f.player.getDialogueManager().getCurrent(), 'normal talk can restart after closing');
});

test('Jorral native close and declining the start offer preserve the normal introduction', async t => {
  const f = jorralFixture(t);
  await f.talk();
  await f.untilMenu();
  await f.connection.dispatch([{ type: 'interface_close' }]);
  f.connection.processTurnPackets();
  assert.equal(f.menu(), null);
  assert.equal(f.quest.getStage(f.player), 0);
  await f.talk();
  await f.untilMenu();
  await f.select('Tell me more.');
  await f.untilMenu();
  await f.select('No.');
  for (let n = 0; n < 10 && f.player.getDialogueManager().isActive(); n++) await f.advance();
  assert.equal(f.menu(), null);
  assert.equal(f.player.getDialogueManager().isActive(), false, `declining must end: ${JSON.stringify(f.trace)}`);
  assert.equal(f.quest.getStage(f.player), 0);
  await f.talk();
  await f.untilMenu();
  assert.ok(f.menu().options.includes('Tell me more.'), 'declining retains the normal quest introduction');
});

/** Ticks from the hook to "Right then, let's give this a go." (rsprox 242, 1002482 ticks 3320-3326). */
const SCENE_OPENING = 6;

function pandemoniumCinematicFixture(t, save, stage = 14) {
  const f = pandemoniumShipFixture(t, stage, save);
  f.frames = []; f.poses = [];
  const send = f.player.getSession().sendClientPacket;
  t.mock.method(f.player.getSession(), 'sendClientPacket', function(packet) {
    f.frames.push(packet); return send.call(this, packet);
  });
  const playerAnimation = f.player.performAnimation;
  t.mock.method(f.player, 'performAnimation', function(animation) {
    const result = playerAnimation.call(this, animation);
    if (this.getAnimation() === animation) f.poses.push({ id: animation.getId(), tick: core.World.processCycle,
      actor: 'player', x: this.getLocation().getX(), y: this.getLocation().getY(), z: this.getLocation().getZ() });
    return result;
  });
  const spawn = PM.spawnNpc;
  t.mock.method(PM, 'spawnNpc', function(definition, ...args) {
    const npc = spawn.call(this, definition, ...args);
    if (npc && definition.owner === f.player && [14961,14966].includes(npc.getId())) {
      const animate = npc.performAnimation;
      t.mock.method(npc, 'performAnimation', function(animation) {
        const result = animate.call(this, animation);
        if (this.getAnimation() === animation) f.poses.push({ id: animation.getId(), tick: core.World.processCycle, actor: npc.getId() });
        return result;
      });
    }
    return npc;
  });
  const cycle = core.World.processCycle;
  f.owned = () => [...core.World.getNpcs()].filter(npc => npc.getOwner?.() === f.player);
  f.tick = (count = 1) => {
    for (let n = 0; n < count; n++) {
      ++core.World.processCycle;
      f.player.getArea()?.process(f.player);
      core.TaskManager.processWalkTo(f.player.getIndex());
      for (const npc of f.owned()) npc.getMovementQueue().process();
      f.player.getMovementQueue().process(); core.TaskManager.process();
      core.World.updateLocalPlayers(f.player);
      core.World.updateLocalNpcs(f.player, f.owned());
      f.player.getSession().flush(core.World.getProcessCycle());
      for (const npc of f.owned()) npc.resetUpdating();
      f.player.resetUpdating();
    }
  };
  f.advance = async () => {
    const current = f.player.getDialogueManager().getCurrent();
    if (MultiChatboxPrompt.getPending(f.player)) await choose(f, 1);
    else if (current?.getText?.()) {
      const group = f.player.getPacketSender().getChatboxGroupId();
      await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (group << 16) | (group === 11 ? 4 : 5), childIndex: -1 }]);
      f.connection.processTurnPackets();
    }
    f.tick();
  };
  f.finish = async () => {
    for (let n = 0; n < 180 && f.quest.getStage(f.player) === 14; n++) await f.advance();
    assert.equal(f.quest.getStage(f.player), 16, 'only the owned shore finish commits sixteen');
  };
  t.after(() => { core.World.processCycle = cycle; });
  f.tick(3); // The native voyage map/placement reaches the client before its first object input.
  return f;
}

test('Pandemonium native Deploy uses the actual copied salvage and shore scenes before committing sixteen', async t => {
  const f = pandemoniumCinematicFixture(t), { player } = f;
  const points = player.getAttribute('quest.points');
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING);
  const area = player.getPrivateArea();
  assert.ok(area instanceof core.TemplatedInstanceArea, 'Deploy uses its copied cinematic map, not the voyage entity');
  // rsprox 242, 1002482 tick 3322: 13x13 chunks from 2984,2984 with the 8x8 ship map from 1472,4480 over the middle.
  assert.deepEqual([area.widthChunks, area.heightChunks], [13, 13]);
  assert.deepEqual(area.getChunk(0,0,0), { sourceChunkX: 373, sourceChunkY: 373, sourcePlane: 0, rotation: 0 }, 'real sea round the ship');
  assert.deepEqual(area.getChunk(0,12,12), { sourceChunkX: 385, sourceChunkY: 385, sourcePlane: 0, rotation: 0 });
  assert.deepEqual(area.getChunk(1,3,3), { sourceChunkX: 184, sourceChunkY: 560, sourcePlane: 1, rotation: 0 });
  assert.deepEqual(area.getChunk(1,10,10), { sourceChunkX: 191, sourceChunkY: 567, sourcePlane: 1, rotation: 0 });
  assert.deepEqual([player.getLocation().getX()-area.getBaseX(), player.getLocation().getY()-area.getBaseY(), player.getLocation().getZ()], [50,54,1]);
  const protocol = require('../dist/net/protocol/ClientProtocol');
  const rates = { rate:232, rate2:100, heightRelative:false };
  const has = packet => f.frames.some(frame => frame.equals(packet));
  assert.ok(has(protocol.encodeCameraMoveTo(area.getBaseX()+42,area.getBaseY()+57,550,rates)));
  assert.ok(has(protocol.encodeCameraLookAt(area.getBaseX()+62,area.getBaseY()+52,350,rates)));
  assert.ok(has(area.encodeScene((player.getLocation().getX()>>3),(player.getLocation().getY()>>3))), 'real PlayerSession sends its native instance palette');
  const actors = f.owned().filter(npc => [14961,14966].includes(npc.getId()));
  assert.deepEqual(actors.map(npc=>[npc.getId(),npc.getLocation().getX()-area.getBaseX(),npc.getLocation().getY()-area.getBaseY()]).sort((a,b)=>a[0]-b[0]),
    [[14961,50,56],[14966,51,55]], 'Will and Anne stand where live puts them');
  assert.ok(f.frames.some(frame=>frame[0]===21 && frame.length>12), 'native NPC_INFO includes the cinematic cast');
  const outsider = fixture(t).player; outsider.setLocation(player.getLocation().clone());
  core.World.updateLocalNpcs(outsider, actors);
  assert.equal(outsider.getLocalNpcs().length,0,'other players cannot see the private cast');
  await f.advance(); f.tick(5);
  assert.equal(player.getPacketSender().getChatboxGroupId(),11);
  assert.deepEqual(player.getDialogueManager().getCurrent().getItemIds(), [31337,31338]);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),0,'the box only shows the cup');
  assert.equal(f.quest.getStage(player),14,'the item popup cannot commit the unfinished shore sequence');
  assert.equal(f.poses.at(-1).id,core.Animation.DEFAULT_RESET_ANIMATION.getId(),'the captured hook-reset loop stops at the item popup');
  for(let n=0;n<100&&!f.poses.some(pose=>pose.id===10044);n++)await f.advance();
  assert.ok(f.poses.some(pose=>pose.id===10044));
  assert.deepEqual(area.getChunk(0,6,6),{sourceChunkX:379,sourceChunkY:374,sourcePlane:0,rotation:0});
  assert.ok(has(area.encodeScene(player.getLocation().getX()>>3,player.getLocation().getY()>>3)),'the shore camera has its actual rebuilt native source context');
  await f.finish();
  for (const id of [13576,13578,13083,13084,10044,8328]) assert.ok(f.poses.some(pose=>pose.id===id),`captured active sequence ${id}`);
  const pushed = f.poses.find(pose=>pose.id===13083), anne = f.poses.find(pose=>pose.id===13084);
  assert.equal(pushed.tick,anne.tick);
  assert.deepEqual([pushed.x-area.getBaseX(),pushed.y-area.getBaseY(),pushed.z],[50,55,1]);
  assert.ok(has(protocol.encodeCameraMoveTo(area.getBaseX()+42,area.getBaseY()+56,550,rates)));
  assert.ok(has(protocol.encodeCameraLookAt(area.getBaseX()+52,area.getBaseY()+49,350,rates)));
  assert.equal(area.isDestroyed(),true);
  assert.equal(player.getPrivateArea(),null);
  assert.deepEqual([player.getLocation().getX(),player.getLocation().getY(),player.getLocation().getZ()],[3049,2970,0]);
  f.tick(4);
  assert.deepEqual([player.getLocation().getX(),player.getLocation().getY()],[3050,2968],'two steps into the pub, up to Steve');
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
  assert.equal(player.getAttribute('quest.points'),points);
  assert.equal(player.getMovementQueue().isMovementBlocked(),false);
  assert.equal(player.isUntargetable(),false);
  assert.ok(!f.owned().some(npc=>[14961,14966].includes(npc.getId())));
});

/** Logs what the scene does on each tick from now: fades, camera, poses, moves and the line showing. */
function recordScene(t, f) {
  const { player } = f, sender = player.getPacketSender(), log = [];
  const start = core.World.processCycle;
  const add = entry => log.push([core.World.processCycle - start, entry]);
  const spy = (name, entry) => {
    const real = sender[name];
    t.mock.method(sender, name, function(...args) { const note = entry(...args); if (note) add(note); return real.apply(this, args); });
  };
  spy('mountSubInterface', (uid, id, type, options) => {
    const args = options?.postScripts?.[0]?.args;
    return id === 174 && `${args[1] === 255 ? 'out' : 'in'} ${args[4]}`;
  });
  spy('closeSubInterface', uid => uid === ((161 << 16) | 1) && 'fade closed');
  spy('sendCameraMoveTo', () => 'camera');
  spy('sendCameraReset', () => 'camera reset');
  let at = null, line = null;
  f.record = (ticks = 1) => {
    for (let n = 0; n < ticks; n++) {
      const poses = f.poses.length;
      f.tick();
      for (const pose of f.poses.slice(poses)) add(`${pose.actor} ${pose.id}`);
      const here = player.getLocation(), area = player.getPrivateArea();
      const set = area instanceof core.TemplatedInstanceArea ? `set ${here.getX() - area.getBaseX()},${here.getY() - area.getBaseY()}`
        : area ? 'aboard' : `${here.getX()},${here.getY()}`;
      if (set !== at) add(at = set);
      const text = player.getDialogueManager().getCurrent()?.getText?.() ?? null;
      if (text !== line && (line = text)) add(text.replace(/<br>/g, ' ').slice(0, 14));
    }
  };
  f.sceneLog = () => {
    const ticks = {};
    for (const [tick, entry] of log.splice(0)) (ticks[tick] ??= []).push(entry);
    return ticks;
  };
  return f;
}

test('Pandemonium Deploy, the push, the shore and the pub play on the ticks live does (rsprox 242)', async t => {
  const f = recordScene(t, pandemoniumCinematicFixture(t)), { player } = f;
  const varbit = id => player.getPacketSender().getVarbit(id);
  const reading = line => player.getDialogueManager().getCurrent()?.getText?.()?.replace(/<br>/g, ' ').startsWith(line);
  await pandemoniumDeploy(f);
  f.record(5);
  // 1002482 ticks 3320-3326: fade out, the set two ticks on, the camera, the fade in, two ticks to the first line.
  // pandemoniumDeploy already ran the next cycle's tasks, so the first recorded tick is the second after the click.
  const opening = f.sceneLog();
  assert.deepEqual([opening[0], opening[1].filter(entry => !entry.startsWith('player')), opening[2], opening[3], opening[4], opening[5]],
    [['out 50'], ['camera reset', 'set 50,54'], ['camera'], ['in 50'], undefined, ['Right then, le']], 'the move is made in the dark');
  assert.deepEqual([varbit(542), varbit(6719), varbit(4606), varbit(18141), varbit(17775)], [1, 2, 3, 1, 1], 'the captured view');

  for (let n = 0; n < 40 && !reading('Well?'); n++) await f.advance();
  await f.advance();
  assert.ok(reading('What do you make of these?'));
  f.tick();
  assert.equal(player.getLocation().getY() - player.getPrivateArea().getBaseY(), 55, 'the step towards Will comes with the question');
  assert.equal(player.getMovementQueue().isMovementBlocked(), true, 'no click can walk the player off in between');

  for (let n = 0; n < 60 && !reading('Sorry, '); n++) await f.advance();
  f.record(); f.sceneLog();
  const pushed = core.World.processCycle;
  const widgetId = (player.getPacketSender().getChatboxGroupId() << 16) | 5;
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId, childIndex: -1 }]); f.connection.processTurnPackets();
  const poses = f.poses.slice(-2).map(pose => [pose.id, pose.tick - pushed]);
  assert.deepEqual(poses, [[13083, 0], [13084, 0]], 'the push starts at once');
  f.record(14);
  const shore = f.sceneLog(), first = Math.min(...Object.keys(shore).map(Number));
  for (const tick of Object.keys(shore)) {
    shore[tick] = shore[tick].filter(entry => entry !== 'fade closed' && entry !== 'player 65535');
    if (!shore[tick].length) delete shore[tick];
  }
  // 3401-3415: the push plays in full view, then out, the shore, the camera and pose, in over 80 cycles, up, "Eugh...".
  assert.deepEqual(Object.fromEntries(Object.entries(shore).map(([tick, entries]) => [tick - first + 1, entries])),
    { 1: ['out 50'], 7: ['set 50,51'], 8: ['camera', 'player 10044'], 11: ['in 80'], 12: ['player 8328'], 14: ['Eugh...'] });

  for (let n = 0; n < 10 && !reading('Where am I?'); n++) await f.advance();
  f.record(); f.sceneLog();
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 }]); f.connection.processTurnPackets();
  f.record(8);
  const finish = f.sceneLog(), out = Number(Object.keys(finish).find(tick => finish[tick].includes('out 50')));
  const at = Object.fromEntries(Object.entries(finish).map(([tick, entries]) => [tick - out + 2, entries]));
  assert.deepEqual(Object.values(finish).flat().filter(entry => /^(out|in) /.test(entry)), ['out 50', 'in 50'],
    'one fade out and one in, with the screen dark through the move');
  assert.deepEqual(at[4].filter(entry => !entry.startsWith('player')), ['camera reset', '3049,2970']);
  assert.ok(at[6].includes('in 50'));
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3050, 2968]);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual([varbit(542), varbit(6719), varbit(4606), varbit(18141), varbit(17775)], [0, 0, 0, 0, 0], 'the view is given back');
});

test('Pandemonium closing the chat as Deploy goes dark leaves the player on the ship, ready to try again', async t => {
  const f = pandemoniumCinematicFixture(t), ship = f.ship();
  await pandemoniumDeploy(f);
  f.player.closeInterruptibleInterfaces();
  f.tick(3);
  assert.equal(f.ship(), ship, 'the same ship, not a new one');
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.quest.getStage(f.player), 14);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING); await f.finish();
});

test('Pandemonium native scene cancellation preserves a replacement talk and permits an item-safe retry', async t => {
  const f = pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING);
  const old = f.player.getPrivateArea();
  await f.advance(); f.tick(5);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),0);
  f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0,'Keep this line')));
  const replacement = f.player.getDialogueManager().getCurrent();
  f.tick(3);
  assert.equal(old.isDestroyed(),true);
  assert.equal(f.quest.getStage(f.player),14);
  assert.equal(f.player.getDialogueManager().getCurrent(),replacement);
  assert.equal(f.player.getDialogueManager().getCurrent().getText(),'Keep this line');
  assert.ok(f.ship(),'the owner can retry from their actual tutorial ship');
  f.player.closeInterruptibleInterfaces();
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING); await f.finish();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
});

test('Pandemonium native full bag refuses new salvage but permits a carried-cup retry and saved fourteen', async t => {
  const f = pandemoniumCinematicFixture(t);
  for(let n=0;n<28;n++)f.player.getInventory().addItem(new core.Item(core.ItemIdentifiers.BONES,1));
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING + 1);
  assert.equal(f.quest.getStage(f.player),14);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),0);
  assert.ok(f.ship());
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BONES,1);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING); await f.finish();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
  assert.equal(f.player.getInventory().getFreeSlots(),0);
  f.quest.setStage(f.player,14); // A save from when the cup came with the box that shows it.
  const { PlayerSave }=require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const save=PlayerSave.fromPlayer(f.player);
  PM.emitPlayerLogout({player:f.player,username:f.player.getUsername()});
  const restored=pandemoniumCinematicFixture(t,save);
  assert.equal(restored.quest.getStage(restored.player),14);
  assert.equal(restored.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
  await pandemoniumDeploy(restored); restored.tick(SCENE_OPENING); await restored.finish();
  assert.equal(restored.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP),1);
});

test('Pandemonium a chat closed by other content clears the flushed looping shore pose', async t => {
  const f=pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f);f.tick(SCENE_OPENING);
  for(let n=0;n<100&&!f.poses.some(pose=>pose.id===10044);n++)await f.advance();
  assert.ok(f.poses.some(pose=>pose.id===10044));
  assert.equal(f.player.getAnimation(),null,'the real update flush has consumed its animation mask');
  const start=f.poses.length;
  f.player.closeInterruptibleInterfaces();f.tick();
  assert.equal(f.quest.getStage(f.player),14);
  assert.ok(f.poses.slice(start).some(pose=>pose.id===core.Animation.DEFAULT_RESET_ANIMATION.getId()),'leaving cannot retain the captured looping floor pose');
});

test('Pandemonium cancellation preserves a later pose that was already sent with replacement UI', async t => {
  const f=pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f);f.tick(SCENE_OPENING);
  for(let n=0;n<100&&!f.poses.some(pose=>pose.id===10044);n++)await f.advance();
  assert.ok(f.poses.some(pose=>pose.id===10044));
  f.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0,'Later pose')));
  f.player.performAnimation(new core.Animation(829)); // The existing food animation, from a later feature callback.
  f.player.getSession().flush(core.World.getProcessCycle());f.player.resetUpdating();
  const start=f.poses.length;f.tick();
  assert.equal(f.quest.getStage(f.player),14);
  assert.equal(f.player.getDialogueManager().getCurrent().getText(),'Later pose');
  assert.ok(!f.poses.slice(start).some(pose=>pose.id===core.Animation.DEFAULT_RESET_ANIMATION.getId()),'the earlier scene cannot reset a later flushed pose');
});

test('Pandemonium closing the final shore fade cancels its saved stage commit and stale Continue', async t => {
  const f = pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING);
  for (let n = 0; n < 150 && !f.player.getDialogueManager().getCurrent()?.getText?.().includes('Where am I'); n++) await f.advance();
  assert.match(f.player.getDialogueManager().getCurrent()?.getText?.(), /Where am I/);
  await f.advance();
  const area = f.player.getPrivateArea();
  assert.ok(area instanceof core.TemplatedInstanceArea);
  assert.equal(f.quest.getStage(f.player), 14);
  f.player.closeInterruptibleInterfaces(); // As other content's interface does; the client's own close is held here.
  await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: (217 << 16) | 5, childIndex: -1 }]);
  f.connection.processTurnPackets(); f.tick(15);
  assert.equal(area.isDestroyed(), true);
  assert.equal(f.quest.getStage(f.player), 14, 'the cancelled finish cannot commit after its timer expires');
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 0);
  assert.ok(f.ship());
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING); await f.finish();
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1);
});

test('Pandemonium scene death cleanup preserves the death pose and movement protection', async t => {
  const f = pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING);
  const area = f.player.getPrivateArea();
  f.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 0, false);
  f.player.isDying = true;
  f.player.performAnimation(new core.Animation(836)); // The existing PlayerDeathTask pose.
  const generation = f.player.getAnimationGeneration();
  f.tick(20); // The real area process observes a dying owner before the later respawn hooks.
  assert.equal(area.isDestroyed(), true);
  assert.equal(f.quest.getStage(f.player), 14);
  assert.equal(f.player.getAnimationGeneration(), generation, 'cleanup cannot reset the death task animation');
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  assert.equal(f.player.isUntargetable(), true);
  assert.equal(f.ship(), undefined, 'a dying player is not placed on a replacement tutorial ship');
});

test('Pandemonium saved shore completion and older later progress never restart the salvage scene', async t => {
  const f = pandemoniumCinematicFixture(t);
  await pandemoniumDeploy(f); f.tick(SCENE_OPENING); await f.finish();
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const { JsonPlayerPersistence } = require('../plugins/persistence/JsonPlayerPersistence.plugin');
  const codec = new JsonPlayerPersistence();
  const roundTrip = player => codec.hydratePlayerSave(JSON.parse(
    JSON.stringify(PlayerSave.fromPlayer(player), codec.replacer.bind(codec)), codec.reviver.bind(codec)));
  const finished = pandemoniumShipFixture(t, 16, roundTrip(f.player));
  assert.equal(finished.quest.getStage(finished.player), 16);
  assert.equal(finished.ship(), undefined);
  assert.equal(finished.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1);
  assert.deepEqual([finished.player.getLocation().getX(), finished.player.getLocation().getY()], [3049,2970]);
  for (const stage of [16,18,20,28,34,46,50]) {
    const original = pandemoniumShipFixture(t, stage);
    original.player.getInventory().addItem(new core.Item(core.ItemIdentifiers.OLD_CUP, 1));
    const saved = roundTrip(original.player), restored = pandemoniumShipFixture(t, stage, saved);
    assert.equal(restored.quest.getStage(restored.player), stage, `existing current-version ${stage} progress is retained`);
    assert.equal(restored.ship(), undefined);
    assert.equal(restored.player.getInventory().getAmount(core.ItemIdentifiers.OLD_CUP), 1);
  }
  // c447b95b6: version two set 18-22 a line late; a version-two 18 save is at live's 20.
  const v2 = pandemoniumShipFixture(t, 18);
  v2.player.setAttribute('pandemonium:stage-version', 2);
  const moved = pandemoniumShipFixture(t, 18, roundTrip(v2.player));
  assert.equal(moved.quest.getStage(moved.player), 20, 'a version-two 18 save moves to live\'s 20');
  assert.equal(moved.ship(), undefined);
  const old = pandemoniumShipFixture(t, 16);
  old.player.setAttribute('pandemonium:stage-version', 0);
  const legacy = pandemoniumShipFixture(t, 16, roundTrip(old.player));
  assert.equal(legacy.quest.getStage(legacy.player), 46, 'the pre-existing invented-ladder migration remains intact');
  assert.equal(legacy.ship(), undefined);
});

test('Pandemonium native Will conversation returns to Port Sarim and permits boarding again', async t => {
  const f = pandemoniumShipFixture(t, 10);
  f.player.closeInterruptibleInterfaces(); f.player.setNeedsPlacement(false);
  const talk = async npc => {
    await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 1 }]);
    f.connection.processTurnPackets();
    for (let n = 0; n < 6; n++) {
      core.TaskManager.processWalkTo(f.player.getIndex());
      f.player.getMovementQueue().beginCycle(); f.player.getMovementQueue().process(); core.TaskManager.process();
    }
  };
  const will = [...core.World.getNpcs()].find(npc => npc.getOwner() === f.player && npc.getId() === 14958);
  assert.ok(will); await talk(will);
  for (let n = 0; n < 30 && !MultiChatboxPrompt.getPending(f.player); n++) await nextLine(f);
  const option = MultiChatboxPrompt.getPending(f.player)?.options.indexOf('Actually, I want to go back to Port Sarim.') ?? -1;
  assert.ok(option >= 0); await choose(f, option + 1);
  for (let n = 0; n < 15 && f.player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  for (let n = 0; n < 16; n++) core.TaskManager.process();
  assert.equal(f.ship(), undefined);
  assert.equal(f.quest.getStage(f.player), 10);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3025,3208]);
  const dockWill = PM.spawnNpc({ id: core.NpcIdentifiers.WILL, x: 3025, y: 3209, wanderRadius: 0 });
  t.after(() => PM.removeNpc(dockWill));
  f.player.setNeedsPlacement(false);
  await talk(dockWill);
  for (let n = 0; n < 15 && !MultiChatboxPrompt.getPending(f.player); n++) await nextLine(f);
  const okay = MultiChatboxPrompt.getPending(f.player)?.options.indexOf('Okay.') ?? -1;
  assert.ok(okay >= 0); await choose(f, okay + 1);
  for (let n = 0; n < 15 && !f.ship(); n++) { await nextLine(f); core.TaskManager.process(); }
  assert.ok(f.ship(), 'the canonical return choice permits reboarding the owner-only tutorial');
  assert.equal(f.quest.getStage(f.player), 10);
});

function pandemoniumBoardingFixture(t, stage = 0, save) {
  const f = pandemoniumCinematicFixture(t, save, stage);
  f.npcClicks = 0;
  f.talk = async npc => {
    ++f.npcClicks;
    await f.connection.dispatch([{ type: 'npc_option', index: npc.getIndex(), clickType: 1 }]);
    f.connection.processTurnPackets(); f.tick(6);
  };
  if (!save && stage === 0) {
    f.player.moveTo(new core.Location(3025, 3209));
    f.dockWill = PM.spawnNpc({ id: core.NpcIdentifiers.WILL, x: 3025, y: 3208, wanderRadius: 0 });
    t.after(() => PM.removeNpc(f.dockWill));
    f.tick(3);
  }
  f.board = async (settle = 4) => {
    assert.equal(f.quest.getStage(f.player), 0, 'the interview starts from an actual fresh quest');
    await f.talk(f.dockWill);
    for (let n = 0; n < 100 && !f.ship(); n++) {
      const menu = MultiChatboxPrompt.getPending(f.player);
      if (menu) {
        const index = menu.options.findIndex(option => option === 'Yes.' || option === "I guess I'm ready...");
        assert.ok(index >= 0, JSON.stringify(menu)); await choose(f, index + 1); f.tick();
      } else await f.advance();
    }
    assert.ok(f.ship(), 'the actual interview action boards the owned tutorial ship');
    f.tick(settle);
  };
  f.operate = async part => {
    const ship = f.ship(), loc = ship.spec.locs.find(entry => entry.part === part);
    const actions = core.ObjectDefinition.forPlayer(loc.id, f.player).getActions();
    const clickType = actions.indexOf(part === 'helm' ? 'Navigate' : 'Set') + 1;
    assert.ok(clickType > 0);
    await f.connection.dispatch([{ type: 'object_option', id: loc.id,
      x: ship.boat.deckBaseX + loc.x, y: ship.boat.deckBaseY + loc.y, clickType }]);
    f.connection.processTurnPackets(); f.tick(8);
    return ship;
  };
  f.assertFreeShipCamera = () => {
    const protocol = require('../dist/net/protocol/ClientProtocol'), boat = f.ship().boat;
    const opcode = protocol.encodeCameraReset()[0];
    assert.equal(require('../dist/net/protocol/ServerPackets').SERVER_PACKET_LENGTHS[opcode], -1);
    const cameras = f.frames.filter(frame => frame[0] === opcode);
    assert.ok(cameras.every(frame => frame[1] === frame.length - 2));
    // All legacy, captured-rate and timed move/look variants in the actual client decoder.
    assert.ok(!cameras.some(frame => [1,2,4,5,8,9].includes(frame[2])), 'boarding sends no fixed camera position or look command');
    // Live moves the camera to the ship only once the helm is taken (rsprox 242).
    const target = protocol.encodeCameraTarget({ worldEntity: boat.entityIndex });
    assert.equal(f.frames.some(frame => frame.equals(target)), boat.helmPlayerId === f.player.getIndex(),
      'the camera follows the ship from the helm, and the player before that');
  };
  return f;
}

test('Pandemonium fresh native interview keeps the initial ship camera free', async t => {
  const f = pandemoniumBoardingFixture(t);
  await f.board(); f.assertFreeShipCamera();
});

test('Pandemonium fresh native boarding automatically plays both crew and the helm advances eight to ten', async t => {
  const f = pandemoniumBoardingFixture(t);
  await f.board();
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), 'Lovely! The open sea!', 'boarding starts the canonical dialogue without another NPC click');
  assert.equal(f.quest.getStage(f.player), 6);
  const lines = [];
  for (let n = 0; n < 40 && f.player.getDialogueManager().isActive(); n++) {
    const current = f.player.getDialogueManager().getCurrent();
    if (current?.getText) lines.push({ text: current.getText().replace(/<br>/g, ' ').replace(/\s+/g, ' '), stage: f.quest.getStage(f.player) });
    await f.advance();
  }
  assert.ok(lines.some(line => line.text.includes("You're our new helm!")));
  assert.ok(lines.some(line => line.text.includes('Take the helm when ready.') && line.stage === 8), JSON.stringify(lines));
  assert.equal(f.npcClicks, 1, 'only the original dock interaction is needed');
  assert.equal(f.quest.getStage(f.player), 8);
  const will = f.owned().find(npc => npc.getId() === 14958);
  assert.equal(will.getInteractingMobile(), f.player, 'automatic Will uses the captured initial facing target');
  const ship = await f.operate('helm');
  assert.equal(f.quest.getStage(f.player), 10, 'the actual first helm interaction earns ten');
  assert.equal(ship.boat.helmPlayerId, f.player.getIndex());
  assert.equal(will.getInteractingMobile() === null, true, 'taking the helm releases the captured initial Will target');
  await f.operate('sails'); assert.equal(ship.boat.moveMode, 2);
});

test('Pandemonium native stage-eight checkpoint can take the helm without another acceptance menu', async t => {
  const f = pandemoniumBoardingFixture(t, 8);
  const will = f.owned().find(npc => npc.getId() === 14958), newerTarget = fixture(t).player;
  will.setMobileInteraction(newerTarget);
  const ship = await f.operate('helm');
  assert.equal(f.quest.getStage(f.player), 10);
  assert.equal(ship.boat.helmPlayerId, f.player.getIndex());
  assert.equal(will.getInteractingMobile() === newerTarget, true, 'taking the helm cannot clear a different newer NPC target');
});

test('Pandemonium native saved-ten helm and sails remain usable with a free ship camera', async t => {
  const f = pandemoniumBoardingFixture(t, 10);
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const saved = PlayerSave.fromPlayer(f.player);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const resumed = pandemoniumBoardingFixture(t, 10, saved);
  const ship = await resumed.operate('helm');
  assert.equal(resumed.quest.getStage(resumed.player), 10);
  assert.equal(ship.boat.helmPlayerId, resumed.player.getIndex(), 'the screenshot stage-ten resume path can take its actual helm');
  await resumed.operate('sails'); assert.equal(ship.boat.moveMode, 2);
  resumed.assertFreeShipCamera();
});

test('Pandemonium pending automatic boarding preserves replacement UI and recovers through native Talk-to', async t => {
  const f = pandemoniumBoardingFixture(t);
  await f.board(0);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, 'replacement arrives before the deferred automatic source');
  PM.createApi('BoardingReplacement').sendMultiChatboxPrompt(f.player, 'Keep this new choice', 'Yes', () => {}, 'No', () => {});
  const replacement = f.player.getDialogueManager().getCurrent();
  f.tick(4);
  assert.equal(f.player.getDialogueManager().getCurrent(), replacement);
  assert.equal(MultiChatboxPrompt.getPending(f.player).title, 'Keep this new choice');
  assert.equal(f.quest.getStage(f.player), 6);
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets();
  const will = f.owned().find(npc => npc.getId() === 14958);
  await f.talk(will);
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), 'Lovely! The open sea!');
  assert.equal(f.quest.getStage(f.player), 6, 'retalk does not skip the unspoken instructions');
  for (let n = 0; n < 40 && f.player.getDialogueManager().isActive(); n++) await f.advance();
  assert.equal(f.quest.getStage(f.player), 8);
  const ship = await f.operate('helm'); assert.equal(ship.boat.helmPlayerId, f.player.getIndex());
});

test('Pandemonium pending boarding is retired on logout and a saved-six retry retains its own instructions', async t => {
  const f = pandemoniumBoardingFixture(t);
  await f.board(0);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, 'logout retires the pending automatic source');
  const old = f.ship().boat;
  const { PlayerSave } = require('../dist/game/entity/impl/player/persistence/PlayerSave');
  const save = PlayerSave.fromPlayer(f.player);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.tick(5);
  assert.equal(core.BoatManager.getBoat(old.entityIndex), undefined);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined, 'retired callbacks cannot start the old ship dialogue');
  const restored = pandemoniumBoardingFixture(t, 6, save);
  assert.equal(restored.quest.getStage(restored.player), 6);
  const will = restored.owned().find(npc => npc.getId() === 14958);
  await restored.talk(will);
  assert.equal(restored.quest.getStage(restored.player), 6);
  for (let n = 0; n < 40 && restored.player.getDialogueManager().isActive(); n++) await restored.advance();
  assert.equal(restored.quest.getStage(restored.player), 8);
  restored.assertFreeShipCamera();
});

test('Pandemonium stage-eight acknowledgement and stale menu cannot replace the actual helm checkpoint', async t => {
  const f = pandemoniumBoardingFixture(t, 8), will = f.owned().find(npc => npc.getId() === 14958);
  await f.talk(will);
  for (let n = 0; n < 12 && !MultiChatboxPrompt.getPending(f.player); n++) await f.advance();
  const index = MultiChatboxPrompt.getPending(f.player)?.options.indexOf("Okay, I'll get to it.") ?? -1;
  assert.ok(index >= 0); await choose(f, index + 1);
  assert.equal(f.quest.getStage(f.player), 8, 'acknowledging the route is not taking the helm');
  await f.connection.dispatch([{ type: 'interface_close' }]); f.connection.processTurnPackets();
  await choose(f, index + 1); f.tick();
  assert.equal(f.quest.getStage(f.player), 8);
  const ship = await f.operate('helm');
  assert.equal(f.quest.getStage(f.player), 10);
  assert.equal(ship.boat.helmPlayerId, f.player.getIndex());
});


function amikRoutingFixture(t) {
  const f = fixture(t), { player } = f;
  core.RegionManager.init();
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  f.quest = key => { const quest = quests.find(q => q.key === key); assert.ok(quest, key); return quest; };
  for (const key of ['black_knights_fortress', 'druidic_ritual']) {
    const quest = f.quest(key); quest.setStage(player, quest.completionValue);
  }
  f.quest('recipe_for_disaster').setStage(player, 4);
  player.setAttribute(RFD_FEAST_SEEN, true);
  player.setAttribute(RFD_FEAST_PENDING, false);
  player.setAttribute('quest.points', 5);
  // Castle coordinates are Sir Amik's canonical npc-spawns.json entry.
  const tile = new core.Location(2960, 3336, 2);
  player.setLocation(new core.Location(tile.getX() + 1, tile.getY(), tile.getZ()));
  player.setNeedsPlacement(false);
  const id = core.NpcIdentifiers.SIR_AMIK_VARZE_4;
  f.npc = core.NPC.create(id, tile);
  const spawnedAmik = f.npc;
  t.after(() => {
    const index = spawnedAmik.getIndex();
    core.World.getNpcs().remove(spawnedAmik);
    assert.notEqual(core.World.getNpcs().get(index), spawnedAmik);
    assert.equal(spawnedAmik.isRegistered(), false);
  });
  assert.equal(core.World.getNpcs().add(spawnedAmik), true);
  assert.equal(core.World.getNpcs().get(spawnedAmik.getIndex()), spawnedAmik);
  f.operated = [];
  const operatedHooks = PM.customEventHooks.get('npc:operated') ?? [];
  const operatedStart = operatedHooks.length;
  t.after(() => PM.customEventHooks.get('npc:operated')?.splice(operatedStart));
  PM.createApi('AmikRoutingTest').onCustomEvent('npc:operated', event => {
    if (event.player === player) f.operated.push({ npcId: event.npcId, option: event.option });
  });
  f.messages = [];
  const send = player.sendMessage;
  t.mock.method(player, 'sendMessage', function(message) { f.messages.push(message); return send.call(this, message); });
  f.talk = async () => {
    player.closeInterruptibleInterfaces();
    const operatedBefore = f.operated.length;
    const actions = f.npc.getCurrentDefinition(player).getActions();
    const clickType = actions.indexOf('Talk-to') + 1;
    assert.ok(clickType > 0, 'canonical actor has Talk-to');
    await f.connection.dispatch([{ type: 'npc_option', index: f.npc.getIndex(), clickType }]);
    f.connection.processTurnPackets();
    for (let n = 0; n < 4; n++) {
      core.TaskManager.processWalkTo(player.getIndex());
      player.getMovementQueue().beginCycle(); player.getMovementQueue().process(); core.TaskManager.process();
    }
    assert.equal(f.operated.length, operatedBefore + 1, JSON.stringify({
      checkpoint: 'native NPC operation reached', player: player.getLocation(), npc: f.npc.getLocation(),
      contentId: f.npc.getContentId(player), messages: f.messages,
      current: player.getDialogueManager().getCurrent()?.getText(), pending: MultiChatboxPrompt.getPending(player),
    }));
  };
  return f;
}

test('castle Sir Amik starts Recruitment Drive after the RFD opening without Legends requirements', async t => {
  const f = amikRoutingFixture(t), { player } = f;
  const before = rfdSavedProgress(player);
  await f.talk();
  for (let n = 0; n < 16 && !MultiChatboxPrompt.getPending(player) && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  assert.equal(MultiChatboxPrompt.getPending(player)?.title, 'Start the Recruitment Drive quest?', JSON.stringify({ messages: f.messages, current: player.getDialogueManager().getCurrent()?.getText(), operated: f.operated }));
  assert.ok(!f.messages.some(text => text.includes("Legends' Quest")), 'no unrelated rescue refusal');
  await choose(f, 1);
  for (let n = 0; n < 12 && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  assert.equal(f.quest('recruitment_drive').getStage(player), 1);
  assert.equal(f.quest('legends_quest').getStage(player), 0);
  assert.equal(rfdSavedProgress(player), before, 'the rescue, points and inventory are unchanged');
  await f.talk();
  const lines = [];
  for (let n = 0; n < 10 && player.getDialogueManager().getCurrent(); n++) {
    lines.push(player.getDialogueManager().getCurrent().getText()); await nextLine(f);
  }
  // wrapText retains trailing spaces and the runner joins lines with another space.
  const expected = 'No, I am afraid not. I suggest you go meet Sir Tiffy in Falador Park, he will be expecting you.';
  assert.ok(lines.some(text => text.replace(/\s+/g, ' ').trim() === expected), JSON.stringify({
    checkpoint: 'started Recruitment route remains available', lines,
    pending: MultiChatboxPrompt.getPending(player), operated: f.operated, messages: f.messages,
  }));
});

test('castle Sir Amik transcript selector defers RFD to Recruitment Drive after the opening', t => {
  const f = amikRoutingFixture(t), { player, npc } = f;
  const index = require('../data/definitions/npc-dialogue-index.json');
  const pages = index[npc.getId()].map(entry => ({ ...entry, page: entry.page.replace(/^Transcript:/, '') }));
  const choice = PM.emitNpcDialogueVariant({ player, npc, npcId: npc.getId(), definition: npc.getCurrentDefinition(player), pages });
  assert.deepEqual(choice, { page: 'Recruitment Drive', variant: 'starting-out-talking-to-sir-amik-varze' });
});

test('castle Sir Amik still offers Black Knights Fortress after the RFD opening', async t => {
  const f = amikRoutingFixture(t), { player } = f;
  f.quest('black_knights_fortress').setStage(player, 0);
  player.setAttribute('quest.points', 12);
  await f.talk();
  for (let n = 0; n < 24 && !MultiChatboxPrompt.getPending(player) && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  for (const option of ['I seek a quest!', 'I laugh in the face of danger!']) {
    const selected = MultiChatboxPrompt.getPending(player)?.options.indexOf(option) ?? -1;
    assert.ok(selected >= 0, JSON.stringify({ option, pending: MultiChatboxPrompt.getPending(player), messages: f.messages, operated: f.operated }));
    await choose(f, selected + 1);
    for (let n = 0; n < 24 && !MultiChatboxPrompt.getPending(player) && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  }
  assert.equal(MultiChatboxPrompt.getPending(player)?.title, "Start the Black Knights' Fortress quest?", JSON.stringify({ messages: f.messages, current: player.getDialogueManager().getCurrent()?.getText(), operated: f.operated }));
  assert.equal(f.quest('recruitment_drive').getStage(player), 0);
  assert.ok(!f.messages.some(text => text.includes("Legends' Quest")));
});

test('Legends guard still refuses an ineligible player after the RFD opening', async t => {
  const f = amikRoutingFixture(t), { player } = f;
  const amik = f.npc;
  const guard = core.NPC.create(core.NpcIdentifiers.LEGENDS_GUARD, new core.Location(2728, 3348));
  t.after(() => {
    const index = guard.getIndex();
    core.World.getNpcs().remove(guard);
    assert.notEqual(core.World.getNpcs().get(index), guard);
    assert.equal(guard.isRegistered(), false);
    f.npc = amik;
  });
  assert.equal(core.World.getNpcs().add(guard), true);
  assert.equal(core.World.getNpcs().get(guard.getIndex()), guard);
  f.npc = guard;
  player.setLocation(new core.Location(2729, 3348)); player.setNeedsPlacement(false);
  const before = rfdSavedProgress(player);
  await f.talk();
  for (const option of ['How do I get in here?', 'Can I speak to someone in charge?', 'Can I go on the quest?']) {
    for (let n = 0; n < 20 && !MultiChatboxPrompt.getPending(player) && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
    const selected = MultiChatboxPrompt.getPending(player)?.options.indexOf(option) ?? -1;
    assert.ok(selected >= 0, option); await choose(f, selected + 1);
  }
  const lines = [];
  for (let n = 0; n < 20 && !MultiChatboxPrompt.getPending(player) && player.getDialogueManager().getCurrent(); n++) {
    lines.push(player.getDialogueManager().getCurrent().getText()); await nextLine(f);
  }
  assert.ok(lines.some(text => text.startsWith("I'm very sorry but you need to complete more quests")), 'actual Legends requirements refusal remains');
  assert.equal(f.quest('legends_quest').getStage(player), 0);
  assert.equal(rfdSavedProgress(player), before);
});

test('Lost Tribe Mistag dialogue returns through the tunnel after the captured fade', async t => {
  const f = fixture(t), { player } = f;
  registeredQuest('the_lost_tribe').setStage(player, 9);
  player.setLocation(new core.Location(3318, 9616, 0));
  f.npc = core.NPC.create(core.NpcIdentifiers.MISTAG_3, new core.Location(3319, 9616, 0));
  PM.emitNpcInteraction({ player, npc: f.npc, npcId: f.npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
  for (let n = 0; n < 10 && !MultiChatboxPrompt.getPending(player); n++) await nextLine(f);
  const options = MultiChatboxPrompt.getPending(player)?.options ?? [];
  const option = options.indexOf('Can you show me the way out of the mines?');
  assert.ok(option >= 0, 'the real quest dialogue offers the return route');
  await choose(f, option + 1);
  for (let n = 0; n < 8 && player.getDialogueManager().getCurrent(); n++) await nextLine(f);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3318, 9616], 'the crossing does not move on the message tick');
  for (let n = 0; n < 3; n++) core.TaskManager.process();
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3235, 9610]);
  for (let n = 0; n < 3; n++) core.TaskManager.process();
});
