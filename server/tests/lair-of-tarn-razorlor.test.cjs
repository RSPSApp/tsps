// Run after `yarn build`: node --test tests/lair-of-tarn-razorlor.test.cjs
//
// Lair of Tarn Razorlor (miniquest, quest-table row 125, varbit lotr_instance_entered 3290, complete at 3): the
// Passageway's Slayer gate and instance, the fight's stages, the diary, Odovacar's fee, the ruins' passages, pillars
// and traps. The whole plugin set is loaded and the clicks go through the real dispatchers.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { PluginManager } = require('../dist/plugins/PluginManager');
const runtime = require('../plugins/quests/QuestRuntime');
const { questRowById } = require('../plugins/quests/QuestList.QuestRuntime');
const Odovacar = require('../plugins/npcs/Odovacar.plugin');

const QUEST_VARBIT = 3290;
const DIARY = 10587;
const SALVE = 4081;
const SALVE_E = 10588;
const COINS = 995;
const ENTRANCE = 20539;

let api;
let quest;
let next = 9700;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  api = { core: PluginManager.getCoreApi() };
  api.core.RegionManager.init();
  quest = runtime.getRegisteredQuests().find((entry) => entry.name === 'Lair of Tarn Razorlor');
  assert.ok(quest, 'Lair of Tarn Razorlor registers');
});

function makePlayer(t, { stage = 0, slayer = 99, at = [3185, 4601, 0] } = {}) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const player = new Player(null, new api.core.Location(...at));
  t.mock.method(player, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  player.setIndex(next);
  player.setUsername?.(`tarn-test-${next++}`);
  player.setRegistered?.(true);
  const skills = player.getSkillManager();
  skills.setMaxLevels(api.core.Skill.SLAYER, slayer, false);
  skills.setCurrentLevels(api.core.Skill.SLAYER, slayer);
  quest.setStage(player, stage);
  const messages = [];
  t.mock.method(player, 'sendMessage', (text) => { messages.push(String(text)); });
  return { player, messages };
}

/** Tasks the plugins queue (timers); the test runs them by hand. */
function captureTasks(t) {
  const queued = [];
  t.mock.method(api.core.TaskManager, 'submit', (task) => { queued.push(task); });
  return queued;
}
const runAll = (queued) => { for (const task of queued.splice(0)) task.execute(); };

function click(player, id, [x, y, z], clickType = 1) {
  const object = new api.core.GameObject(id, new api.core.Location(x, y, z), 10, 0, null);
  const event = { player, object, objectId: id, clickType, location: { x, y, z }, handled: false };
  PluginManager.emitObjectInteraction(event);
  return event.handled;
}

const at = (player) => {
  const location = player.getLocation();
  return [location.getX(), location.getY(), location.getZ()];
};

test('keyed on the cache: row 125, varbit 3290, complete at 3, no quest points', () => {
  const row = questRowById(125, CacheDefinitions);
  assert.equal(row.displayname[0], 'Lair of Tarn Razorlor');
  assert.equal(CacheDefinitions.getVarbitId('lotr_instance_entered'), QUEST_VARBIT);
  assert.equal(quest.varbitId, QUEST_VARBIT);
  assert.equal(quest.startedValue, 1);
  assert.equal(quest.completionValue, 3);
  assert.equal(quest.questPoints, 0);
});

test('the journal: the captured completed lines, struck lines before it', (t) => {
  const { player } = makePlayer(t, { stage: 3 });
  const done = quest.buildJournal(player, quest);
  assert.deepEqual(done, [
    '<str>I found the entrance to Tarn\'s Lair in a vast dungeon filled',
    '<str>with undead creatures in the Haunted Mine. When I entered his',
    '<str>lair, Tarn attacked me.',
    '<str>I defeated Tarn Razorlor, and gained 5,000 Slayer XP from',
    '<str>the fight.',
    '<str>In Tarn\'s bedroom I found his diary. It described how he\'d',
    '<str>developed a spell to enhance the powers of Salve crystals,',
    '<str>and how he\'d enchanted his diary with the required spell.',
    '<str>Tarn\'s Lair now appears to be filled with terror dogs.',
    '',
    '@qj_done@MINIQUEST COMPLETE!',
  ]);
  quest.setStage(player, 0);
  assert.match(quest.buildJournal(player, quest)[0], /^I can start this miniquest by entering/);
  quest.setStage(player, 1);
  assert.equal(quest.buildJournal(player, quest)[0], '<str>I found the entrance to Tarn\'s Lair in a vast dungeon filled');
  assert.equal(String(varbitOf(player)), '1');
});

/** The diary's Read, by its place among the cache's inventory ops. */
const readClick = () => CacheDefinitions.getItem(DIARY).inventoryActions.indexOf('Read') + 1;

const varbitOf = (player) => player.getPacketSender().getVarbit(QUEST_VARBIT);

test('the Passageway turns away a Slayer level under 40 with the Wiki\'s message', (t) => {
  const { player, messages } = makePlayer(t, { slayer: 39 });
  assert.equal(click(player, ENTRANCE, [3185, 4602, 0]), true);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /^An overwhelming aura of evil emantes from this doorway/);
  assert.deepEqual(at(player), [3185, 4601, 0]);
});

test('after the miniquest the Passageway leads to the terror dogs\' cave on the real map', (t) => {
  const { player } = makePlayer(t, { stage: 3 });
  assert.equal(click(player, ENTRANCE, [3185, 4602, 0]), true);
  assert.deepEqual(at(player), [3149, 4644, 0]);
});

test('before it, the Passageway opens Tarn\'s room in a copy, with the statues and Tarn', (t) => {
  captureTasks(t);
  const spawned = [];
  const realSpawn = PluginManager.spawnNpc.bind(PluginManager);
  t.mock.method(PluginManager, 'spawnNpc', (definition) => { spawned.push(definition.id); return realSpawn(definition); });
  const { player } = makePlayer(t, { stage: 0 });
  assert.equal(click(player, ENTRANCE, [3185, 4602, 0]), true);
  const location = player.getLocation();
  assert.ok(location.getX() !== 3186 || location.getY() !== 4613, 'the player is in a copy, not on the real tile');
  const area = player.getArea?.() ?? player.getPrivateArea?.();
  assert.ok(area, 'the player is in the scene area');
  assert.deepEqual(spawned.slice().sort(), [6471, 6471, 6475]);
  assert.equal(quest.getStage(player), 0, 'the stage waits for the fight');
});

test('Tarn\'s diary reads as the captured book, all 18 pages', (t) => {
  const diary = require('../plugins/quests/lairoftarnrazorlor/data/diary.json');
  assert.equal(diary.title, 'The Diary of Tarn Razorlor');
  assert.equal(diary.spreads.length, 9);
  assert.equal(diary.spreads[0][0][0], '4th of Bennath');
  assert.equal(diary.spreads[8][1].at(-1), 'return.');
  const { player } = makePlayer(t);
  player.getInventory().add(new api.core.Item(DIARY, 1));
  const event = { player, interfaceId: 3214, item: new api.core.Item(DIARY, 1), itemId: DIARY, slot: 0, clickType: readClick(), handled: false };
  PluginManager.emitItemAction(event);
  assert.equal(event.handled, true);
});

test('the diary on one Salve amulet enchants it at once: "You enchant the Salve amulet."', (t) => {
  const { player, messages } = makePlayer(t);
  const inventory = player.getInventory();
  inventory.add(new api.core.Item(DIARY, 1));
  inventory.add(new api.core.Item(SALVE, 1));
  const handled = PluginManager.emitItemOnItem({ player, usedItem: new api.core.Item(DIARY, 1), usedItemId: DIARY, usedItemSlot: 0, usedWithItem: new api.core.Item(SALVE, 1), usedWithItemId: SALVE, usedWithItemSlot: 1, handled: false });
  assert.equal(handled, true);
  assert.equal(inventory.getAmount(SALVE), 0);
  assert.equal(inventory.getAmount(SALVE_E), 1);
  assert.equal(inventory.getAmount(DIARY), 1, 'the diary is kept');
  assert.deepEqual(messages, ['You enchant the Salve amulet.']);
});

test('several amulets ask how many, then all turn the next tick with the plural message', (t) => {
  const queued = captureTasks(t);
  const { player, messages } = makePlayer(t);
  const inventory = player.getInventory();
  inventory.add(new api.core.Item(DIARY, 1));
  for (let i = 0; i < 3; i++) inventory.add(new api.core.Item(SALVE, 1));
  let menu = null;
  t.mock.method(player.getPacketSender(), 'sendCreationMenu', (created) => { menu = created; return player.getPacketSender(); });
  PluginManager.emitItemOnItem({ player, usedItem: new api.core.Item(SALVE, 1), usedItemId: SALVE, usedItemSlot: 1, usedWithItem: new api.core.Item(DIARY, 1), usedWithItemId: DIARY, usedWithItemSlot: 0, handled: false });
  assert.ok(menu, 'the make-X opens');
  const action = menu.getAction?.() ?? menu.action;
  action.execute(SALVE, 3);
  assert.equal(inventory.getAmount(SALVE_E), 0, 'nothing turns on the choice\'s tick');
  runAll(queued);
  assert.equal(inventory.getAmount(SALVE_E), 3);
  assert.deepEqual(messages, ['You enchant the Salve amulets.']);
});

test('Odovacar: the coinless variant without 100 coins, a 100-coin charge as his bank opens', (t) => {
  const { player, messages } = makePlayer(t);
  const definition = api.core.NpcDefinition.forId(8133);
  const { variant, condition, bankAction } = Odovacar._test;
  assert.equal(variant({ player, definition }), 'standard-dialogue-without-at-least-100-coins-in-your-inventory');
  player.getInventory().add(new api.core.Item(COINS, 150));
  assert.equal(variant({ player, definition }), 'standard-dialogue-with-at-least-100-coins-in-your-inventory');
  assert.equal(condition({ player, definition, text: 'If the player has never paid Odovacar 100 coins:' }), true);
  const event = { player, definition, action: 'open_interface', target: 'Bank', handled: false };
  bankAction(event);
  assert.equal(event.handled, false, 'BankBooths opens the bank');
  assert.equal(player.getInventory().getAmount(COINS), 150, 'nothing yet');
  player.getBank(0).open();
  assert.equal(player.getInventory().getAmount(COINS), 50);
  assert.deepEqual(messages, ['You pay 100 coins to use the travelling bank.']);
  assert.equal(condition({ player, definition, text: 'If the player has never paid Odovacar 100 coins:' }), false);
  const broke = { player, definition, action: 'open_interface', target: 'Bank', handled: false };
  bankAction(broke);
  assert.equal(broke.handled, true, 'no bank without the fee');
  assert.equal(player.getInventory().getAmount(COINS), 50);
});

test('Odovacar: his ultimate iron man condition is answered, so a paying player reaches the bank step', (t) => {
  const { player, messages } = makePlayer(t);
  const definition = api.core.NpcDefinition.forId(8133);
  const { condition, bankOp } = Odovacar._test;
  const ultimate = 'If the player is an ultimate iron man/iron woman:';
  // Unanswered, the dialogue runner took it as the fallback and ended the chat with its message.
  assert.equal(condition({ player, definition, text: ultimate }), false);
  player.setAttribute('ironman:mode', 'ultimate');
  assert.equal(condition({ player, definition, text: ultimate }), true);
  player.getInventory().add(new api.core.Item(COINS, 250));
  // Wiki (Odovacar, Bug): neither service, but the 100 coins are taken for either.
  assert.equal(bankOp({ player, npc: null }), true);
  assert.equal(player.getInventory().getAmount(COINS), 150, 'the fee is taken all the same');
  assert.match(messages.at(-1), /^As an Ultimate Iron (Man|Woman) you cannot use the bank\.$/);
  const { collectOp, ultimateMessage } = Odovacar._test;
  const opened = [];
  t.mock.method(PluginManager, 'emitCustomEvent', (name, payload) => { opened.push(name); });
  assert.equal(collectOp({ player, npc: null }), true);
  assert.deepEqual(opened.filter((name) => name === 'npc-dialogue:action'), [], 'his collection box stays shut');
  assert.equal(player.getInventory().getAmount(COINS), 50);
  assert.match(messages.at(-1), /^As an Ultimate Iron (Man|Woman) you cannot use the bank\.$/, "the transcript's own line, on Collect too");
  // His transcript's refusal line, reached by talk, takes the fee too.
  player.getInventory().add(new api.core.Item(COINS, 100));
  ultimateMessage({ player, definition, kind: 'message', text: 'As an Ultimate Iron [Man/Woman] you cannot use the bank.' });
  assert.equal(player.getInventory().getAmount(COINS), 50);
});

test('an uncaptured Passageway leads one tile past its partner; captured ones stay LocTeleports\'', (t) => {
  const passages = require('../plugins/quests/lairoftarnrazorlor/data/passages.json').passages;
  const open = passages.find((entry) => entry.name === 'lotr_ruins_door_5a');
  const { player } = makePlayer(t, { at: [open.at[0], open.at[1] + 1, open.at[2]] });
  assert.equal(click(player, open.id, open.at), true);
  assert.deepEqual(at(player), open.to);
  for (const entry of passages.filter((row) => row.captured)) assert.deepEqual(entry.to, entry.captured, entry.name);
});

test('pillars: a jump from 2 tiles in line lands on the pillar; any other tile is refused', (t) => {
  captureTasks(t);
  const { player, messages } = makePlayer(t, { at: [3140, 4594, 1] });
  assert.equal(click(player, 20546, [3142, 4595, 1], 5), true);
  assert.deepEqual(messages, ['You can\'t jump from where you are; you need to get closer to jump here.']);
  assert.deepEqual(at(player), [3140, 4594, 1]);
  player.moveTo(new api.core.Location(3140, 4595, 1));
  assert.equal(click(player, 20546, [3142, 4595, 1], 5), true);
  assert.deepEqual(at(player), [3142, 4595, 1]);
});

test('a floor spike: the message and stop at once, 7 or 8 damage two ticks later', (t) => {
  const queued = captureTasks(t);
  const { player, messages } = makePlayer(t, { at: [3166, 4549, 0] });
  const hits = [];
  t.mock.method(player.getCombat().getHitQueue(), 'addPendingDamage', (list) => { for (const hit of list) hits.push(hit.getDamage()); });
  const previous = player.getLocation().clone();
  const spike = new api.core.Location(3167, 4549, 0);
  player.setLocation(spike);
  PluginManager.emitPlayerLocationChange({ player, previous, location: spike });
  assert.ok(messages.includes('You triggered a floor trap!'));
  assert.deepEqual(hits, []);
  runAll(queued);
  assert.equal(hits.length, 1);
  assert.ok(hits[0] === 7 || hits[0] === 8, `the Wiki's 7-8, not ${hits[0]}`);
});

test('a spear wall: stepping in sends the player back and takes a tenth of their Hitpoints', (t) => {
  const queued = captureTasks(t);
  const { player, messages } = makePlayer(t, { at: [3156, 4604, 1] });
  const hits = [];
  t.mock.method(player.getCombat().getHitQueue(), 'addPendingDamage', (list) => { for (const hit of list) hits.push(hit.getDamage()); });
  player.getSkillManager().setCurrentLevels(api.core.Skill.HITPOINTS, 75);
  const previous = player.getLocation().clone();
  const wall = new api.core.Location(3155, 4604, 1);
  PluginManager.emitPlayerLocationChange({ player, previous, location: wall });
  assert.deepEqual(messages, ['You activate a spear trap, but quickly escape.']);
  assert.deepEqual(at(player), [3156, 4604, 1]);
  runAll(queued);
  assert.deepEqual(hits, [7]);
});

// ------------------------------------------------------------------------------------------------ review fixes

/** Into the copy at `stage`; returns the offset from the real lair to the copy. */
function enterCopy(t, stage, options = {}) {
  const queued = captureTasks(t);
  const made = makePlayer(t, { stage, ...options });
  assert.equal(click(made.player, ENTRANCE, [3185, 4602, 0]), true);
  const [x, y] = at(made.player);
  return { ...made, queued, dx: x - 3186, dy: y - 4613 };
}

test('the Slayer gate reads the base level: a boost to 40 is turned away, a drain under 40 is let in', (t) => {
  const boosted = makePlayer(t, { slayer: 35 });
  boosted.player.getSkillManager().setCurrentLevels(api.core.Skill.SLAYER, 40);
  assert.equal(click(boosted.player, ENTRANCE, [3185, 4602, 0]), true);
  assert.match(boosted.messages[0] ?? '', /^An overwhelming aura of evil/);
  captureTasks(t);
  const drained = makePlayer(t, { slayer: 99, stage: 3 });
  drained.player.getSkillManager().setCurrentLevels(api.core.Skill.SLAYER, 39);
  assert.equal(click(drained.player, ENTRANCE, [3185, 4602, 0]), true);
  assert.deepEqual(at(drained.player), [3149, 4644, 0]);
});

test('the diary is refused to a full pack before anything changes, and the bookcase has it from completion', (t) => {
  const { player, messages, queued, dx, dy } = enterCopy(t, 2);
  assert.equal(click(player, 15774, [3186 + dx, 4627 + dy, 0]), true);
  runAll(queued);
  const diary = api.core.World.getItems().find((item) => item.getItem().getId() === DIARY
    && item.getPrivateArea() === player.getPrivateArea());
  assert.ok(diary, 'the diary is on the bedroom floor');
  const inventory = player.getInventory();
  for (let slot = 0; slot < 28; slot++) inventory.setItem(slot, new api.core.Item(385, 1));
  const tile = diary.getPosition();
  const where = { x: tile.getX(), y: tile.getY(), z: tile.getZ(), location: { x: tile.getX(), y: tile.getY(), z: tile.getZ() } };
  const full = { player, groundItem: diary, groundItemId: DIARY, clickType: 1, ...where, handled: false };
  PluginManager.emitGroundItemPickup(full);
  assert.equal(full.handled, true);
  assert.equal(messages.at(-1), "You don't have enough inventory space to hold that item.");
  assert.equal(quest.getStage(player), 2, 'not completed');
  assert.ok(api.core.World.getItems().includes(diary), 'still on the floor');
  inventory.setItem(0, new api.core.Item(-1, 0));
  PluginManager.emitGroundItemPickup({ player, groundItem: diary, groundItemId: DIARY, clickType: 1, ...where, handled: false });
  assert.equal(quest.getStage(player), 3);
  assert.ok((player.getAttribute('construction:books-found') ?? []).includes(52), 'the bookcase lists the diary at once');
  for (let i = 0; i < 20 && inventory.getAmount(DIARY) === 0; i++) runAll(queued);
  assert.equal(inventory.getAmount(DIARY), 1, 'handed over after the bars');
});

test('Telekinetic Grab brings the diary after the same scene, without the reach for it', (t) => {
  const { player, queued, dx, dy } = enterCopy(t, 2);
  assert.equal(click(player, 15774, [3186 + dx, 4627 + dy, 0]), true);
  runAll(queued);
  const diary = api.core.World.getItems().find((item) => item.getItem().getId() === DIARY
    && item.getPrivateArea() === player.getPrivateArea());
  const tile = diary.getPosition();
  const played = [];
  t.mock.method(player, 'performAnimation', (animation) => { played.push(animation.getId()); });
  PluginManager.emitGroundItemPickup({ player, groundItem: diary, groundItemId: DIARY, location: { x: tile.getX(), y: tile.getY(), z: tile.getZ() }, source: 'telegrab', handled: false });
  for (let i = 0; i < 20 && player.getInventory().getAmount(DIARY) === 0; i++) runAll(queued);
  assert.deepEqual([quest.getStage(player), player.getInventory().getAmount(DIARY), played], [3, 1, []]);
});

test('Mutant Tarn changes once: a second hit while he changes keeps him at 1 and says nothing', (t) => {
  const { player, queued } = enterCopy(t, 1);
  const mutant = api.core.World.getNpcsNear(player.getLocation(), 20, player.getPrivateArea()).find((npc) => npc.getId() === 6477);
  assert.ok(mutant, 'the re-fight spawns Tarn already mutated');
  const lines = [];
  t.mock.method(mutant, 'forceChat', (line) => { lines.push(line); });
  queued.splice(0);
  for (let i = 0; i < 2; i++) assert.equal(PluginManager.emitNpcBeforeDeath({ npc: mutant, preventDeath: false }), true);
  assert.equal(lines.length, 1, 'his line once');
  assert.equal(queued.length, 1, 'one change to the ghost');
  assert.equal(mutant.getHitpoints(), 1);
});

test('the diary enchants every Salve amulet (i): Nightmare Zone, Soul Wars and the scroll of imbuing', (t) => {
  for (const [from, to] of [[12017, 12018], [25250, 25278], [26763, 26782]]) {
    const { player } = makePlayer(t);
    const inventory = player.getInventory();
    inventory.add(new api.core.Item(DIARY, 1));
    inventory.add(new api.core.Item(from, 1));
    PluginManager.emitItemOnItem({ player, usedItem: new api.core.Item(DIARY, 1), usedItemId: DIARY, usedItemSlot: 0, usedWithItem: new api.core.Item(from, 1), usedWithItemId: from, usedWithItemSlot: 1, handled: false });
    assert.equal(inventory.getAmount(to), 1, `${from} becomes ${to}`);
  }
});

test('closing the how-many menu without a choice clears the busy varbit', (t) => {
  const queued = captureTasks(t);
  const { player } = makePlayer(t);
  const inventory = player.getInventory();
  inventory.add(new api.core.Item(DIARY, 1));
  for (let i = 0; i < 2; i++) inventory.add(new api.core.Item(SALVE, 1));
  PluginManager.emitItemOnItem({ player, usedItem: new api.core.Item(DIARY, 1), usedItemId: DIARY, usedItemSlot: 0, usedWithItem: new api.core.Item(SALVE, 1), usedWithItemId: SALVE, usedWithItemSlot: 1, handled: false });
  assert.equal(player.getPacketSender().getVarbit(12393), 1);
  player.setCreationMenu(null);
  runAll(queued);
  assert.equal(player.getPacketSender().getVarbit(12393), 0);
  assert.equal(inventory.getAmount(SALVE_E), 0);
});

/** A player in the ruins on a mocked clock: `step(x, tick)` puts them on (x, 4600, 1) and runs the area's tick. */
function onLedge(t, x, { y = 4600, wakeRoll = 0 } = {}) {
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  let tick = 0;
  t.mock.method(api.core.World, 'getProcessCycle', () => tick);
  // The pairs' wake delay is rolled from 2 to 4 ticks: 0 gives 2, 0.99 gives 4.
  t.mock.method(Math, 'random', () => wakeRoll);
  captureTasks(t);
  const made = makePlayer(t, { at: [x, y, 1] });
  const shown = [];
  const anims = [];
  const sender = made.player.getPacketSender();
  t.mock.method(sender, 'sendObject', (object) => { shown.push(object.getId()); return sender; });
  t.mock.method(sender, 'sendObjectAnimation', (object, animation) => {
    anims.push([object.getId(), animation.getId?.() ?? animation.id]);
    return sender;
  });
  const ruins = AreaManager.get(made.player.getLocation());
  assert.equal(ruins?.getName(), "Tarn's Lair ruins");
  const step = (tileX, at, tileY = 4600, z = 1) => {
    tick = at;
    made.player.setLocation(new api.core.Location(tileX, tileY, z));
    ruins.process(made.player);
  };
  const crushed = () => made.messages.includes('You run into a wall crusher.');
  return { ...made, shown, anims, step, crushed, ruins };
}

test('the wall crushers rest while nobody is within 2 tiles', (t) => {
  const { shown, step, crushed } = onLedge(t, 3167);
  // 3167 is 3 tiles from the west pair's 3164 (3081: about 2,200 ticks there and two cycles).
  for (let tick = 100; tick < 160; tick++) step(3167, tick);
  assert.deepEqual(shown.filter((id) => id === 20615), [], 'no wall goes out');
  assert.equal(crushed(), false);
});

test('a pair wakes 2 ticks after a player comes near, and going out crushes a player on its tile', (t) => {
  const { anims, step, crushed } = onLedge(t, 3162);
  step(3162, 100);
  step(3162, 101);
  assert.equal(crushed(), false, 'at rest until the pair wakes');
  step(3162, 102);
  assert.equal(crushed(), true, '3081 tick 1759: crushed as the wall goes out');
  assert.deepEqual(anims, [[20615, 5631]], 'the push plays on that one wall');
});

test("going back crushes a player who stepped onto the wall's tile during its spell", (t) => {
  const { anims, step, crushed } = onLedge(t, 3163);
  step(3163, 100);
  step(3163, 102);
  assert.equal(crushed(), false, '3163, between the walls, is safe as they go out');
  for (const tick of [103, 104, 105]) step(3164, tick);
  assert.equal(crushed(), false);
  step(3164, 106);
  assert.equal(crushed(), true, '3081 ticks 6863 and 7625: crushed as the wall goes back');
  assert.deepEqual(anims, [[20613, 5631]]);
});

test('the ledge can be walked by timing the walls: past each one while it rests', (t) => {
  const { anims, step, crushed } = onLedge(t, 3166);
  // Wake at 100 (out at 102, back at 106, out at 108, back at 112, out at 114).
  const route = { 100: 3166, 101: 3166, 102: 3166, 103: 3166, 104: 3166, 105: 3165, 106: 3165, 107: 3164, 108: 3163,
    109: 3163, 110: 3163, 111: 3163, 112: 3163, 113: 3162, 114: 3161, 115: 3160 };
  for (const [tick, x] of Object.entries(route)) step(x, Number(tick));
  assert.equal(crushed(), false);
  assert.deepEqual(anims, []);
});

test('the wake delay is rolled from 2 to 4 ticks (3081: 4, 3, 2, 4, 4, 2 and 3)', (t) => {
  const { step, crushed } = onLedge(t, 3162, { wakeRoll: 0.99 });
  for (const tick of [100, 101, 102, 103]) step(3162, tick);
  assert.equal(crushed(), false, 'still at rest 3 ticks after coming near');
  step(3162, 104);
  assert.equal(crushed(), true, 'out 4 ticks after');
});

test('3175,4598, where the east passage lands, leaves the east pair at rest', (t) => {
  const { shown, step } = onLedge(t, 3175, { y: 4598 });
  // 3081 ticks 1744-1751: nothing moves until the player steps onto 3174,4600.
  for (let tick = 100; tick < 120; tick++) step(3175, tick, 4598);
  assert.deepEqual(shown.filter((id) => id === 20615), []);
  step(3174, 120);
  step(3174, 122);
  assert.ok(shown.includes(20615), 'the east pair goes out 2 ticks after the player is on the ledge by it');
});

test('walls a player falls away from go back to rest for them', (t) => {
  const { shown, step, ruins, player } = onLedge(t, 3163);
  step(3163, 100);
  step(3163, 102);
  assert.ok(shown.includes(20615), 'out');
  shown.length = 0;
  // Off the plane (crushed off the ledge), then out of the ruins' upper planes.
  step(3163, 103, 4599, 2);
  assert.deepEqual(shown.filter((id) => id === 20613).length, 2, 'both walls of the west pair shown static');
  shown.length = 0;
  step(3163, 104);
  step(3163, 105);
  assert.deepEqual(shown, [], 'its clock is gone: back near, it waits for a new wake');
  // Woken again, then out of the ruins while out: leaving shows the static walls.
  step(3163, 106);
  step(3163, 108);
  assert.ok(shown.includes(20615), 'out again after a new wake');
  shown.length = 0;
  ruins.postLeave(player, false);
  assert.equal(shown.filter((id) => id === 20613).length, 2, 'leaving the ruins rests both walls');
});

test('the busy varbit clears after a spike disarm and after a death in a trap', (t) => {
  const queued = captureTasks(t);
  const disarmer = makePlayer(t, { at: [3141, 4554, 0] }).player;
  assert.equal(click(disarmer, 20583, [3141, 4555, 0], 5), true, 'Search the spike');
  assert.equal(disarmer.getPacketSender().getVarbit(12393), 1);
  for (let i = 0; i < 10; i++) runAll(queued);
  assert.equal(disarmer.getPacketSender().getVarbit(12393), 0);
  assert.equal(disarmer.getMovementQueue().isMovementBlocked(), false);
  const dying = makePlayer(t, { at: [3144, 4595, 1] }).player;
  assert.equal(click(dying, 20547, [3144, 4597, 1], 5), true);
  dying.moveTo(new api.core.Location(3222, 3218, 0));
  dying.getMovementQueue().setBlockMovement(true);
  for (let i = 0; i < 10; i++) runAll(queued);
  assert.equal(dying.getPacketSender().getVarbit(12393), 0, 'not left marked busy after the respawn');
  assert.equal(dying.getMovementQueue().isMovementBlocked(), true, 'the death keeps its own hold');
});

test('the hanging log stops when the player dies before it swings, and leaves the death its hold', (t) => {
  const queued = captureTasks(t);
  const { player, messages } = makePlayer(t, { at: [3144, 4595, 1] });
  const hits = [];
  t.mock.method(player.getCombat().getHitQueue(), 'addPendingDamage', (list) => { for (const hit of list) hits.push(hit.getDamage()); });
  assert.equal(click(player, 20547, [3144, 4597, 1], 5), true);
  assert.deepEqual(at(player), [3144, 4597, 1]);
  // Killed on the pillar: the respawn takes the player to Lumbridge and holds them.
  player.moveTo(new api.core.Location(3222, 3218, 0));
  player.getMovementQueue().setBlockMovement(true);
  for (let i = 0; i < 12; i++) runAll(queued);
  assert.ok(!messages.includes('The huge log knocks you off!'));
  assert.deepEqual(hits, []);
  assert.deepEqual(at(player), [3222, 3218, 0]);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true, 'the jump\'s release left the death\'s hold');
});

test('the lair\'s Entrance asks for Haunted Mine', () => {
  const data = require('../plugins/world/data/loc-teleports.json');
  const entrance = data.locs.find((entry) => entry.name === 'lotr_entrance_door');
  assert.deepEqual(entrance.requires.map((row) => row.quest), ['haunted_mine']);
  const decisions = require('../plugins/world/data/loc-teleport-sync.json');
  const decision = JSON.stringify(decisions).includes('"lotr_entrance_door"');
  assert.ok(decision, 'kept by the sync script\'s decisions');
});

// #7611: actual cache placements, live task countdowns and combat-method dispatch.
function tickClock(t) {
  let cycle = 0;
  const tasks = [];
  t.mock.method(api.core.World, 'getProcessCycle', () => cycle);
  t.mock.method(api.core.TaskManager, 'submit', (task) => { task.setRunning(true); tasks.push(task); });
  return (count = 1) => {
    for (let i = 0; i < count; i++) {
      cycle++;
      for (const task of [...tasks]) if (task.isRunning()) task.tick();
    }
  };
}

function spearPairs() {
  const rows = require('../plugins/quests/lairoftarnrazorlor/data/traps.json').spears;
  const used = new Set(), pairs = [];
  for (const row of rows) {
    if (used.has(row)) continue;
    const partner = rows.find((other) => other !== row && !used.has(other) && other[0] === row[0]
      && other[3] === row[3] && Math.abs(other[1] - row[1]) + Math.abs(other[2] - row[2]) === 1);
    const pair = partner ? [row, partner] : [row];
    pair.forEach((part) => used.add(part)); pairs.push(pair);
  }
  return pairs;
}

for (const rows of spearPairs()) for (const side of [0, 1]) {
  const [id, x, y, z, type, face] = rows[0];
  const lane = rows.map(([, x, y, z]) => [x + (face === 2 ? 1 : 0), y + (face === 1 ? 1 : 0), z])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const axis = face % 2 ? [1, 0] : [0, 1];
  const ends = [[lane[0][0] - axis[0], lane[0][1] - axis[1], z],
    [lane.at(-1)[0] + axis[0], lane.at(-1)[1] + axis[1], z]];
  test(`#7611 spear ${id} ${x},${y},${z}, side ${side}: route and crossing stay on cache floor`, (t) => {
    const tick = tickClock(t);
    const { player } = makePlayer(t, { at: ends[side] });
    const object = new api.core.GameObject(id, new api.core.Location(x, y, z), type, face, null);
    const route = { player, object, objectId: id, clickType: 5, destination: null,
      sourceLocation: { x: ends[side][0], y: ends[side][1], z } };
    PluginManager.emitObjectRoute(route);
    assert.deepEqual(route.destination, { x: ends[side][0], y: ends[side][1], z });
    const crossed = [];
    const original = player.moveTo.bind(player);
    t.mock.method(player, 'moveTo', (tile) => {
      crossed.push([tile.getX(), tile.getY(), tile.getZ()]);
      assert.equal(api.core.RegionManager.blocked(tile, null), false, 'never land in solid terrain');
      return original(tile);
    });
    player.getMovementQueue().walkToObject(object, { execute: () => click(player, id, [x, y, z], 5) }, 5);
    tick(7);
    assert.deepEqual(at(player), ends[1 - side]);
    assert.equal(crossed.length, lane.length + 1);
    assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  });
}

test('#7611 side-on spear search does not teleport into terrain', (t) => {
  const tick = tickClock(t);
  const { player } = makePlayer(t, { at: [3183, 4559, 0] });
  click(player, 20594, [3183, 4558, 0], 5);
  tick(7);
  assert.deepEqual(at(player), [3183, 4559, 0], 'direct operations require a corridor endpoint');
});

test('#7623 a Search from the west corridor walks round to the reachable end, not into the lane', (t) => {
  // 20588 (3195,4557) rot 2: lane (3196,4557-4558), ends (3196,4556) and (3196,4559). From (3191,4558) the north end
  // is closer as the crow flies but lies past the lane. The route choice is inferred from the map; 930044:4222-4517
  // only shows a player from the south walking along y 4555 and searching from the south end.
  const tick = tickClock(t);
  t.mock.method(Math, 'random', () => 0.99); // no near-miss from the corridor's floor spikes
  const { player, messages } = makePlayer(t, { at: [3191, 4558, 0] });
  const object = new api.core.GameObject(20588, new api.core.Location(3195, 4557, 0), 10, 2, null);
  const route = { player, object, objectId: 20588, clickType: 5, destination: null,
    sourceLocation: { x: 3191, y: 4558, z: 0 } };
  PluginManager.emitObjectRoute(route);
  assert.deepEqual(route.destination, { x: 3196, y: 4556, z: 0 });
  const visited = [];
  player.getMovementQueue().walkToObject(object, { execute: () => click(player, 20588, [3195, 4557, 0], 5) }, 5);
  for (let i = 0; i < 30 && !messages.includes('You try to disarm the trap...'); i++) {
    tick();
    player.getMovementQueue().process();
    visited.push(at(player));
  }
  assert.ok(messages.includes('You try to disarm the trap...'), 'the Search runs');
  assert.ok(!messages.includes('You activate a spear trap, but quickly escape.'));
  assert.ok(!visited.some(([x, y]) => x === 3196 && (y === 4557 || y === 4558)), 'never stepped into the lane before the Search');
  assert.deepEqual(at(player), [3196, 4556, 0]);
});

test('#7611 jump spam is ignored through the full animation; no deferred jump after teleport', (t) => {
  const tick = tickClock(t);
  const { player } = makePlayer(t, { at: [3153, 4597, 1] });
  click(player, 20547, [3155, 4597, 1], 5);
  const animation = player.getAnimationGeneration();
  click(player, 20547, [3153, 4597, 1], 5);
  tick(5);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true, 'delayed 172-cycle sequence is still playing');
  assert.equal(player.getAnimationGeneration(), animation);
  player.moveTo(new api.core.Location(3222, 3218, 0));
  tick(12);
  assert.deepEqual(at(player), [3222, 3218, 0]);
  assert.equal(player.getForceMovement(), null);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test('#7611 crusher fall resets its long death pose and releases movement without a relog or damage reset', (t) => {
  const tick = tickClock(t);
  t.mock.method(Math, 'random', () => 0);
  const { player } = makePlayer(t, { at: [3162, 4600, 1] });
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const area = AreaManager.get(player.getLocation());
  area.process(player); tick(2);
  area.process(player); // first outward crush
  tick(3);
  assert.equal(at(player)[2], 0);
  assert.equal(player.getAnimation().getId(), 836);
  tick(2);
  assert.equal(player.getAnimation().getId(), 65535);
  assert.equal(player.getForceMovement(), null);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test('#7623 mutant casts on every touching edge and at range, never melee (930044 ticks 666-698)', (t) => {
  // The recording's edge casts had the player at (3191,4621) east, (3189,4623) and (3188,4623) north of a mutant at
  // (3188,4620); the west and south edges and a distant tile are checked too.
  const CombatFactory = require('../dist/game/content/combat/CombatFactory').CombatFactory;
  let projectiles = 0;
  t.mock.method(api.core.Projectile, 'createProjectile', () => { projectiles++; return { sendProjectile() {} }; });
  const places = [[3, 1], [1, 3], [0, 3], [-1, 1], [1, -1], [5, 0]];
  for (const [dx, dy] of places) {
    const { player } = enterCopy(t, 1);
    const npc = api.core.World.getNpcsNear(player.getLocation(), 20, player.getPrivateArea()).find((npc) => npc.getId() === 6477);
    const position = npc.getLocation();
    player.moveTo(new api.core.Location(position.getX() + dx, position.getY() + dy, position.getZ()));
    npc.resetUpdating();
    const method = CombatFactory.getMethod(npc);
    method.start(npc, player);
    assert.equal(method.type(), api.core.CombatType.MAGIC, `${dx},${dy}`);
    assert.equal(npc.getAnimation().getId(), 5613, `${dx},${dy}: the cast, never 5617`);
    assert.equal(method.hits(npc, player)[0].getDelay() > 0, true, `${dx},${dy}: the bolt's travel delays the hit`);
  }
  assert.equal(projectiles, places.length, 'every attack sends the bolt');
});

test('#7623 mutant to ghost keeps his tile, clears the death sequence, then steps east beside the player (930044:11295)', (t) => {
  const { player, queued } = enterCopy(t, 1);
  const npc = api.core.World.getNpcsNear(player.getLocation(), 20, player.getPrivateArea()).find((npc) => npc.getId() === 6477);
  const [x, y, z] = at(npc);
  // As recorded: mutant south-west (3188,4620), player on (3189,4621), the middle of his footprint.
  player.moveTo(new api.core.Location(x + 1, y + 1, z));
  player.setUntargetable(false); // the fight has started (startFight); its other queued steps are not run here
  queued.splice(0);
  PluginManager.emitNpcBeforeDeath({ npc, preventDeath: false });
  assert.equal(npc.getAnimation().getId(), 5619);
  runAll(queued);
  assert.equal(npc.getId(), 6476);
  assert.deepEqual(at(npc), [x, y, z], 'no teleport on the change');
  assert.equal(npc.getAnimation().getId(), 65535, 'sequence -1');
  // The same world tick's NPC pass: the ghost pursues and steps beside the player.
  const cycle = api.core.World.getProcessCycle() + 1;
  t.mock.method(api.core.World, 'getProcessCycle', () => cycle);
  player.setNeedsPlacement(false); // the update after the move above has gone out
  npc.process();
  assert.deepEqual(at(npc), [x + 1, y, z], 'one step east, beside the player');
});

test('#7611 a fall cleanup preserves a newer animation and movement owner', (t) => {
  const tick = tickClock(t);
  t.mock.method(Math, 'random', () => 0);
  const { player } = makePlayer(t, { at: [3162, 4600, 1] });
  const { AreaManager } = require('../dist/game/model/areas/AreaManager');
  const area = AreaManager.get(player.getLocation());
  area.process(player); tick(2); area.process(player); tick(3);
  player.performAnimation(api.core.Animation.DEFAULT_RESET_ANIMATION);
  player.performAnimation(new api.core.Animation(836)); // another system's death pose, same ID, new generation
  const generation = player.getAnimationGeneration();
  player.getMovementQueue().setBlockMovement(true);
  tick(3);
  assert.equal(player.getAnimationGeneration(), generation, 'same-ID death animation was not reset by the trap');
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
});

test('#7623 diary camera: the one recorded move and look, height 400, rate 4/4 (930044:12662)', (t) => {
  const { player, queued, dx, dy } = enterCopy(t, 2);
  click(player, 15774, [3186 + dx, 4627 + dy, 0]); runAll(queued);
  const diary = api.core.World.getItems().find((item) => item.getItem().getId() === DIARY
    && item.getPrivateArea() === player.getPrivateArea());
  const moves = [], looks = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, 'sendCameraMoveTo', (...args) => { moves.push(args); return sender; });
  t.mock.method(sender, 'sendCameraLookAt', (...args) => { looks.push(args); return sender; });
  const tile = diary.getPosition();
  PluginManager.emitGroundItemPickup({ player, groundItem: diary, groundItemId: DIARY, clickType: 1,
    x: tile.getX(), y: tile.getY(), z: tile.getZ(), location: { x: tile.getX(), y: tile.getY(), z: tile.getZ() }, handled: false });
  runAll(queued);
  assert.equal(moves.length, 1, 'a single cam_moveto');
  assert.deepEqual([moves[0][0] - dx, moves[0][1] - dy, moves[0][2]], [3187, 4621, 400]);
  assert.equal(moves[0][3].rate, 4);
  assert.equal(moves[0][3].rate2, 4);
  assert.equal(looks.length, 1);
  assert.deepEqual([looks[0][0] - dx, looks[0][1] - dy, looks[0][2]], [3179, 4621, 275]);
});

test('#7623 first-entry transformation keeps Tarn on his tile with no sequence reset (930044:10034)', (t) => {
  const tick = tickClock(t);
  const { player } = makePlayer(t, { stage: 0 });
  click(player, ENTRANCE, [3185, 4602, 0]);
  const npc = api.core.World.getNpcsNear(player.getLocation(), 20, player.getPrivateArea()).find((npc) => npc.getId() === 6475);
  const resets = [];
  const perform = npc.performAnimation.bind(npc);
  t.mock.method(npc, 'performAnimation', (animation) => { resets.push([npc.getId(), animation.getId()]); return perform(animation); });
  let before = null;
  const transform = npc.setNpcTransformationId.bind(npc);
  t.mock.method(npc, 'setNpcTransformationId', (id) => { if (id === 6477) before = at(npc); return transform(id); });
  tick(16);
  const group = player.getPacketSender().getChatboxGroupId();
  assert.equal(player.getDialogueManager().handleResume((group << 16) | 5, -1), true);
  tick(17);
  assert.equal(npc.getId(), 6477);
  assert.ok(before, 'the scene changed him');
  assert.deepEqual(at(npc), before, 'no move on the change');
  assert.ok(!resets.some(([, seq]) => seq === 65535 || seq === -1), 'no sequence reset');
});
