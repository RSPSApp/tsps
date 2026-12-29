const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const runtime = require('../plugins/quests/QuestRuntime');
const actualCore = PluginManager.getCoreApi();
const { ItemIdentifiers: I, NpcIdentifiers: N, ObjectIdentifiers: O } = actualCore;
before(async () => require('../dist/game/cache/CachePipeline').CachePipeline.initialize(require('node:path').resolve(__dirname, '..')));
let index = 300;

function setup(module) {
  const custom = new Map(), named = new Map(), objects = [], items = [], itemActions = [], logout = [], routes = [], variants = [], conditions = [], tasks = [], spawned = [], removed = [], worldNpcs = [], grounds = [];
  const core = { ...actualCore,
    CountdownTask: class { constructor(key, ticks, run) { Object.assign(this, { key, ticks, run }); } },
    TaskManager: { submit(task) { tasks.push(task); } }, World: { getNpcs: () => worldNpcs },
    ObjectManager: { deregister() {}, register() {} },
    ItemOnGroundManager: { registerLocation(owner, item, at, area, options) { grounds.push({ id: item.getId(), x: at.getX(), y: at.getY(), z: at.getZ(), ...options }); } },
  };
  const api = new Proxy({ core, persistAttribute() {},
    onCustomEvent(name, fn) { const handlers = custom.get(name) ?? []; handlers.push(fn); custom.set(name, handlers); },
    emitCustomEvent(name, event) { for (const fn of custom.get(name) ?? []) fn(event); },
    onNpcDialogueVariant(fn) { variants.push(fn); }, onNpcDialogueCondition(fn) { conditions.push(fn); },
    onNpcInteraction(name, actions) { if (typeof name === 'string') named.set(name, actions); },
    onObjectInteraction(name, actions) { objects.push(typeof name === 'function' ? { fn: name } : { name, actions }); },
    onItemOnNpc(fn) { items.push(fn); }, onItemAction(fn) { itemActions.push(fn); }, onPlayerLogout(fn) { logout.push(fn); }, onObjectRoute(fn) { routes.push(fn); },
    spawnNpc(def) {
      let area, location = new core.Location(def.x, def.y, def.z), npcIndex = index++;
      const npc = { def, getId: () => def.id, getIndex: () => npcIndex, getLocation: () => location, moveTo(value) { location = value; },
        getArea: () => area, setArea(value) { area = value; }, getAsNpc() { return npc; }, isPlayer: () => false, isNpc: () => true, isRegistered: () => true,
        getMovementQueue: () => ({ addFirstStep(value) { location = value; } }), performAnimation(value) { npc.animation = value.id; } };
      spawned.push(npc); return npc;
    }, removeNpc(npc) { removed.push(npc); npc.getArea()?.detach(npc); },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  require('../plugins/quests/quests/' + module + '.Quest')(api);
  const quest = runtime.getRegisteredQuests().at(-1), attrs = new Map(), inventory = new Map(), equipment = new Map(), varbits = new Map(), configs = new Map(), xp = [], messages = [], animations = [], graphics = [], packets = [];
  let location = new core.Location(2957, 3510, 0), area = null, current = null, mining = 11, combat = 3, full = false;
  const movement = { reset() { return this; }, setBlockMovement(value) { this.blocked = value; return this; } };
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; }, sendConfig(id, value) { configs.set(id, value); return sender; },
    sendInterfaceRemoval() { current = null; return sender; },
  }, { get: (target, key) => target[key] ?? ((...args) => { packets.push({ key, args }); return sender; }) });
  const player = {
    getAttribute: key => attrs.get(key), setAttribute(key, value) { attrs.set(key, value); }, getPacketSender: () => sender, getFrameUpdater: () => null,
    getInventory: () => ({ getAmount: id => inventory.get(id) ?? 0, isFull: () => full, full() { messages.push('Inventory full'); },
      adds(id, amount) { inventory.set(id, (inventory.get(id) ?? 0) + amount); },
      forceAdd(_player, item) { inventory.set(item.getId(), (inventory.get(item.getId()) ?? 0) + item.getAmount()); },
      deleteNumber(id, amount) { assert.ok((inventory.get(id) ?? 0) >= amount, 'cannot consume missing item ' + id); inventory.set(id, inventory.get(id) - amount); } }),
    getEquipment: () => ({ get: slot => equipment.has(slot) ? { getId: () => equipment.get(slot) } : null }),
    getSkillManager: () => ({ getCurrentLevel: () => mining, getCombatLevel: () => combat, addExperiences(...args) { xp.push(args); } }),
    getLocation: () => location, moveTo(value) { location = value; }, getArea: () => area, getPrivateArea: () => area, setArea(value) { area = value; },
    getIndex: () => index++, isPlayer: () => true, isNpc: () => false, getAsPlayer() { return player; }, isRegistered: () => true,
    getMovementQueue: () => movement, setUntargetable(value) { player.untargetable = value; }, getUsername: () => 'Quest tester', getDisplayName: () => 'Quest tester',
    getAppearance: () => ({ isMale: () => true }), sendMessage(text) { messages.push(text); }, performAnimation(value) { animations.push(value.id); }, performGraphic(value) { graphics.push(value.id); },
    getDialogueManager: () => ({ startDialogues(chain) { current = chain; }, getCurrent: () => current, reset() { current = null; }, isActive: () => Boolean(current) }),
  };
  require("./side-tabs-stand-in.cjs")(player);
  const emit = (name, event) => { api.emitCustomEvent(name, { player, ...event }); };
  const action = (npcId, stepId) => { const e = { player, npcId, stepId }; api.emitCustomEvent('npc-dialogue:action', e); return e; };
  const line = (npcId, text, speaker) => { const e = { player, npcId, text, step: { speaker } }; api.emitCustomEvent('npc-dialogue:line', e); return e; };
  function runAt(ticks) { const matched = tasks.filter(task => task.ticks === ticks); for (const task of matched) tasks.splice(tasks.indexOf(task), 1); for (const task of matched) task.run(); }
  return { api, core, quest, player, attrs, inventory, equipment, varbits, configs, xp, messages, animations, graphics, packets, grounds, spawned, removed, tasks, named, objects, items, itemActions, worldNpcs, routes,
    emit, action, line, runAt, current: () => current, variant: npcId => variants[0]({ player, npcId }),
    condition: (npcId, text) => conditions[0]({ player, npcId, text }), setMining(value) { mining = value; }, setCombat(value) { combat = value; }, setFull(value) { full = value; },
    logout() { for (const fn of logout) fn({ player }); },
  };
}

/** Reuse the registered quest/player but drive the real NpcDialogues transcript runner. */
function playGeneralTranscript(h, npcId) {
  const manager = new DialogueManager(h.player);
  h.player.getDialogueManager = () => manager;
  const choice = h.variant(npcId);
  assert.ok(choice);
  runtime.startTranscript(h.api, h.player, npcId, choice.page, choice.variant);
  const lines = [];
  for (let step = 0; step < 80; step++) {
    const current = manager.getCurrent();
    if (!current) break;
    if (current instanceof h.core.NpcDialogue) {
      lines.push({ speaker: h.core.NpcDefinition.forId(current.getNpcId())?.getName?.(), text: current.getText() });
    }
    manager.advance();
  }
  return { choice, lines };
}

function goblinState(h) {
  return {
    stage: h.quest.getStage(h.player), qp: h.attrs.get('quest.points'),
    gold: h.inventory.get(I.GOLD_BAR) ?? 0, xp: JSON.stringify(h.xp),
    messages: JSON.stringify(h.messages), items: JSON.stringify([...h.inventory]),
  };
}

test('post-quest generals 669/670 play the real again/start conversation without rewards', () => {
  for (const npcId of [N.GENERAL_BENTNOZE, N.GENERAL_WARTFACE]) {
    const h = setup('GoblinDiplomacy');
    h.quest.setStage(h.player, 6);
    h.attrs.set('quest.points', 5);
    h.inventory.set(I.GOLD_BAR, 1);
    const before = goblinState(h);
    const { choice, lines } = playGeneralTranscript(h, npcId);
    assert.equal(choice.variant, 'starting-off-talking-to-general-wartface-or-general-bentnoze');
    assert.ok(lines.length > 0, 'dialogue must not be silent for ' + npcId);
    assert.ok(lines.some(line => /^General (Bentnoze|Wartface)$/.test(line.speaker ?? '') && line.text.length > 0),
      'canonical general speaker/text for ' + npcId + ': ' + JSON.stringify(lines));
    assert.deepEqual(goblinState(h), before, 'post-quest talk changes no stage/reward ' + npcId);
  }
});

test('Goblin general variants before completion are unchanged', () => {
  const h = setup('GoblinDiplomacy');
  for (const [stage, expected] of [
    [0, 'starting-off-talking-to-general-wartface-or-general-bentnoze'],
    [1, 'showing-the-generals-different-goblin-armours-orange-painted-goblin-armour'],
    [3, 'showing-the-generals-different-goblin-armours-blue-painted-goblin-armour'],
    [4, 'showing-the-generals-different-goblin-armours-brown-painted-goblin-armour'],
  ]) {
    h.quest.setStage(h.player, stage);
    assert.equal(h.variant(N.GENERAL_BENTNOZE).variant, expected, 'Bentnoze stage ' + stage);
    assert.equal(h.variant(N.GENERAL_WARTFACE).variant, expected, 'Wartface stage ' + stage);
  }
});

test('Doric starts with the request line and completes only after the native copper box', () => {
  const h = setup('DoricsQuest');
  h.emit('npc-dialogue:hook', { npcId: N.DORIC, hook: 'quest:doric-s-quest:start' }); assert.equal(h.quest.getStage(h.player), 0);
  h.line(N.DORIC, 'Clay is what I use more than anything, to make casts.').before();
  assert.equal(h.quest.getStage(h.player), 10); assert.equal(h.inventory.get(I.BRONZE_PICKAXE), 1);
  for (const [id, amount] of [[I.CLAY, 7], [I.COPPER_ORE, 5], [I.IRON_ORE, 3]]) h.inventory.set(id, amount);
  const box = h.action(N.DORIC, 'n6fQmN'); assert.deepEqual(box.box, { items: [I.COPPER_ORE] }); assert.equal(h.animations.at(-1), 3071);
  assert.equal(h.inventory.get(I.CLAY), 7); assert.equal(h.quest.getStage(h.player), 10);
  h.action(N.DORIC, 'M4gVPX'); assert.equal(h.quest.getStage(h.player), 100); assert.equal(h.inventory.get(I.CLAY), 1);
  assert.equal(h.inventory.get(I.COINS), 400); assert.deepEqual(h.xp, [[h.core.Skill.MINING, 1300]]); assert.equal(h.quest.completionJingleId, 154);
  h.action(N.DORIC, 'M4gVPX'); assert.equal(h.inventory.get(I.CLAY), 1); assert.equal(h.inventory.get(I.COINS), 400);
});

test('Doric starts on a full pack and drops the pickaxe owner-only for 200 ticks (rsprox 105413 tick 631)', () => {
  const h = setup('DoricsQuest'); h.setFull(true); h.player.moveTo(new h.core.Location(2950, 3450, 0));
  h.line(N.DORIC, 'Clay is what I use more than anything, to make casts.').before();
  assert.equal(h.quest.getStage(h.player), 10);
  assert.equal(h.inventory.get(I.BRONZE_PICKAXE), undefined);
  assert.deepEqual(h.grounds, [{ id: I.BRONZE_PICKAXE, x: 2950, y: 3450, z: 0, goesGlobal: false, despawnDelay: 200 }]);
});

test('Doric journal: missing items say how many are needed, carried ones are struck, completion is live text', () => {
  const h = setup('DoricsQuest'); h.quest.setStage(h.player, 10);
  const journal = () => h.quest.buildJournal(h.player, h.quest, {});
  // Local 1001441 tick 669: nothing carried.
  assert.deepEqual(journal().slice(3), [
    '<col=800000>6 Clay<col=000080> - I need 6 more.',
    '<col=800000>4 Copper Ore<col=000080> - I need 4 more.',
    '<col=800000>2 Iron Ore<col=000080> - I need 2 more.',
  ]);
  // Local 1001441 tick 817: clay and copper carried, no iron.
  h.inventory.set(I.CLAY, 6); h.inventory.set(I.COPPER_ORE, 4);
  assert.deepEqual(journal(), [
    '<str>I have spoken to <col=800000>Doric.', '',
    '<col=000080>I need to collect some items and bring them to <col=800000>Doric.',
    '<str>6 Clay.', '<str>4 Copper Ore.', '<col=800000>2 Iron Ore<col=000080> - I need 2 more.',
  ]);
  h.quest.setStage(h.player, 100);
  // rsprox 105413 tick 969.
  assert.deepEqual(journal(), [
    '<str>I have spoken to <col=800000>Doric.', '', '<str>I have collected some Clay, Copper Ore, and Iron Ore.', '',
    '<str>Doric rewarded me for all my hard work.', "<str>I can now use Doric's Anvils whenever I want.", '<col=ff0000>QUEST COMPLETE!',
  ]);
});

test('Doric scroll is the live one (rsprox 105413 tick 959)', () => {
  const h = setup('DoricsQuest');
  assert.equal(h.quest.scrollItemId, I.STEEL_PICKAXE);
  assert.deepEqual(h.quest.scrollItemPosition, [78, 128]);
  assert.deepEqual(runtime.rewardLines(h.quest), ['You are awarded:', '1 Quest Point', '1,300 Mining XP', '400 Coins', "Use of Doric's Anvils"]);
});

test("Smith on Doric's anvil opens the refusal before the quest and his in-progress chat after the start", () => {
  const h = setup('DoricsQuest');
  const manager = new DialogueManager(h.player);
  h.player.getDialogueManager = () => manager;
  const smith = () => {
    manager.reset?.();
    const event = { player: h.player, object: { getId: () => 2031 }, denied: false };
    h.api.emitCustomEvent('smithing:anvil-access', event);
    assert.equal(event.denied, true);
    return manager.getCurrent().getText();
  };
  assert.match(smith(), /^Hey, who said you could use that\?/);
  h.quest.setStage(h.player, 10);
  assert.equal(smith(), 'Have you got my materials yet, traveller?');
  for (const [id, amount] of [[I.CLAY, 6], [I.COPPER_ORE, 4], [I.IRON_ORE, 2]]) h.inventory.set(id, amount);
  assert.equal(smith(), 'Have you got my materials yet, traveller?');
  assert.equal(h.variant(N.DORIC).variant, 'starting-off-returning-with-all-the-materials');
});

test('Doric protects his anvils and whetstone before completion without blocking other anvils', () => {
  const h = setup('DoricsQuest');
  const denied = { player: h.player, object: { getId: () => 2031 }, denied: false };
  h.api.emitCustomEvent('smithing:anvil-access', denied); assert.equal(denied.denied, true); assert.ok(h.current());
  const ordinary = { player: h.player, object: { getId: () => 2783 }, denied: false };
  h.api.emitCustomEvent('smithing:anvil-access', ordinary); assert.equal(ordinary.denied, false);
  assert.equal(h.objects.find(o => o.name === "Doric's Whetstone").actions.Use({ player: h.player, objectId: 10641 }), true);
  assert.deepEqual(h.action(N.DORIC, 'UgCEfK').box, { statement: true });
  const warning = { player: h.player, npcId: N.DORIC, prompt: "Start Doric's Quest?" }; h.api.emitCustomEvent('npc-dialogue:menu', warning); assert.match(warning.warning, /lower than recommended/);
  h.quest.setStage(h.player, 100); denied.denied = false; h.api.emitCustomEvent('smithing:anvil-access', denied); assert.equal(denied.denied, false);
});

test('Knight sword progress waits for Reldo, pie and picture lines, with the captured timed pie box', () => {
  const h = setup('KnightsSword'); h.quest.setStage(h.player, 1);
  h.emit('npc-dialogue:choice', { npcId: N.RELDO, option: 'What do you know about the Imcando dwarves?' }); assert.equal(h.quest.getStage(h.player), 1);
  h.line(N.RELDO, 'Well, not totally random. Apparently some of the surviving Imcando made a home for themselves near the cliffs on the Asgarnian southern peninsula. That would be a good place to start.').before();
  h.inventory.set(I.REDBERRY_PIE, 1); h.action(N.THURGO, '1U_fgy'); assert.equal(h.quest.getStage(h.player), 3); assert.equal(h.inventory.get(I.REDBERRY_PIE), 0);
  assert.deepEqual(h.tasks.map(t => t.ticks), [3, 9]); h.runAt(3); h.runAt(9);
  assert.match(h.current().getDialogues().get(0).getText(), /Thurgo pats his stomach/);
  h.line(N.THURGO, 'All the Faladian knights used to have swords with unique designs according to their position. Could you bring me a picture or something?').before(); assert.equal(h.quest.getStage(h.player), 4);
  h.variant(N.SQUIRE_14); assert.equal(h.quest.getStage(h.player), 4);
  h.line(N.SQUIRE_14, "Ok, I'll try and get that then.").before(); assert.equal(h.quest.getStage(h.player), 5);
  const warning = { player: h.player, npcId: N.SQUIRE_14, prompt: "Start The Knight's Sword quest?" }; h.api.emitCustomEvent('npc-dialogue:menu', warning); assert.match(warning.warning, /combat level.*20/); assert.ok(!warning.warning.includes('skill levels'));
});

test('Knight portrait is collected on Continue; smithing and hand-in revalidate all actual items', () => {
  const h = setup('KnightsSword'); h.quest.setStage(h.player, 5); h.player.moveTo(new h.core.Location(2985, 3336, 2));
  const cupboard = h.objects.find(o => o.name === 'Cupboard');
  cupboard.actions.Search({ player: h.player, objectId: O.CUPBOARD_9 }); assert.equal(h.inventory.get(I.PORTRAIT), undefined);
  h.current().getDialogues().get(1).send(h.player); assert.equal(h.inventory.get(I.PORTRAIT), 1);
  assert.deepEqual(h.action(N.THURGO, 'KYiD0w').box, { items: [I.PORTRAIT] }); h.action(N.THURGO, '3_D_pF'); assert.equal(h.quest.getStage(h.player), 6);
  assert.equal(h.action(N.THURGO, '7zBX9C').end, true); assert.equal(h.inventory.get(I.BLURITE_SWORD), undefined);
  h.inventory.set(I.BLURITE_ORE, 1); h.inventory.set(I.IRON_BAR, 2); assert.deepEqual(h.action(N.THURGO, '7zBX9C').box, { items: [I.BLURITE_SWORD] });
  assert.equal(h.inventory.get(I.BLURITE_SWORD), 1); assert.equal(h.inventory.get(I.IRON_BAR), 0);
  assert.deepEqual(h.action(N.SQUIRE_14, '40MG6g').box, { statement: true }); h.action(N.SQUIRE_14, '7-huYO');
  assert.equal(h.quest.getStage(h.player), 7); assert.equal(h.inventory.get(I.BLURITE_SWORD), 0); assert.deepEqual(h.xp, [[h.core.Skill.SMITHING, 12725]]);
  h.action(N.SQUIRE_14, '7-huYO'); assert.equal(h.xp.length, 1); assert.equal(h.quest.completionJingleId, 153);
  assert.equal(h.objects.some(o => o.name === 'Blurite rocks'), false, 'canonical Mining owns blurite depletion and rolls');
});

test('Sir Vyvin stops a watched cupboard search; prior Giant Dwarf contact skips Reldo', () => {
  const h = setup('KnightsSword'); h.attrs.set('quest.giant_dwarf.pie', 1);
  h.emit('npc-dialogue:hook', { npcId: N.SQUIRE_14, hook: 'quest:the-knight-s-sword:start' }); assert.equal(h.quest.getStage(h.player), 2);
  h.quest.setStage(h.player, 5); h.player.moveTo(new h.core.Location(2985, 3336, 2));
  const faced = [];
  h.player.setPositionToFace = (at) => faced.push(['player', at.getX(), at.getY()]);
  let vyvinAt = new h.core.Location(2984, 3336, 2), vyvinFace = h.player.getLocation(), vyvinDir = null;
  const vyvin = { getId: () => N.SIR_VYVIN, getLocation: () => vyvinAt, getPositionToFace: () => vyvinFace, getFace: () => ({ getDirection: () => vyvinDir }),
    setPositionToFace: (at) => { vyvinFace = at; if (at) faced.push(['vyvin', at.getX(), at.getY()]); } };
  h.worldNpcs.push(vyvin);
  h.objects.find(o => o.name === 'Cupboard').actions.Search({ player: h.player, objectId: O.CUPBOARD_9 });
  assert.equal(h.inventory.get(I.PORTRAIT), undefined);
  const caught = h.current().getDialogues();
  assert.equal(caught.get(0).getNpcId(), N.SIR_VYVIN); assert.match(caught.get(0).getText(), /STAY OUT of MY cupboard!/);
  assert.match(caught.get(1).text ?? caught.get(1).getText?.() ?? '', /further away from his cupboard/);
  assert.deepEqual(h.packets.filter(row => row.key === 'sendSound'), [], 'the catch has no sound (2739 in the capture was a drop)');
  assert.deepEqual(faced, [['player', 2984, 3336], ['vyvin', 2985, 3336]]);
  h.tasks.at(-1).run(); assert.equal(vyvinFace, null, 'the catch face clears next tick');
  h.player.getDialogueManager().reset();
  vyvinAt = new h.core.Location(2988, 3333, 2); vyvinDir = { getX: () => 1, getY: () => 0 };
  h.objects.find(o => o.name === 'Cupboard').actions.Search({ player: h.player, objectId: O.CUPBOARD_9 });
  assert.match(h.current().getDialogues().get(0).text ?? h.current().getDialogues().get(0).getText?.() ?? '', /small portrait/, 'facing away elsewhere in the room no longer catches');
});

test('Knight portrait drops on the player tile with a full inventory; Thurgo takes every copy', () => {
  const h = setup('KnightsSword'); h.quest.setStage(h.player, 5); h.player.moveTo(new h.core.Location(2984, 3335, 2)); h.setFull(true);
  h.objects.find(o => o.name === 'Cupboard').actions.Search({ player: h.player, objectId: O.CUPBOARD_9 });
  assert.equal(h.messages.length, 0); h.current().getDialogues().get(1).send(h.player);
  assert.deepEqual(h.grounds, [{ id: I.PORTRAIT, x: 2984, y: 3335, z: 2, goesGlobal: false, despawnDelay: 200 }]); assert.equal(h.inventory.get(I.PORTRAIT), undefined);
  h.setFull(false); h.inventory.set(I.PORTRAIT, 2); h.action(N.THURGO, '3_D_pF');
  assert.equal(h.inventory.get(I.PORTRAIT), 0); assert.equal(h.quest.getStage(h.player), 6);
});

test('Knight cupboard junk is a statement box; open and shut play the captured anims and sounds', () => {
  const h = setup('KnightsSword'); h.player.moveTo(new h.core.Location(2985, 3336, 2));
  const cupboard = h.objects.find(o => o.name === 'Cupboard');
  for (const stage of [1, 6, 7]) {
    h.quest.setStage(h.player, stage); cupboard.actions.Search({ player: h.player, objectId: O.CUPBOARD_9 });
    assert.ok(h.current(), `stage ${stage} opens a statement`); assert.equal(h.messages.some(m => /junk/.test(m)), false);
  }
  h.quest.setStage(h.player, 5); h.inventory.set(I.PORTRAIT, 1); cupboard.actions.Search({ player: h.player, objectId: O.CUPBOARD_9 });
  assert.equal(h.inventory.get(I.PORTRAIT), 1, 'holding the portrait gives junk, not a second one');
  const fake = { getLocation: () => new h.core.Location(2984, 3336, 2), getType: () => 10, getFace: () => 1, getPrivateArea: () => null };
  cupboard.actions.Open({ player: h.player, objectId: O.CUPBOARD_8, object: fake });
  cupboard.actions.Shut({ player: h.player, objectId: O.CUPBOARD_9, object: fake });
  assert.deepEqual(h.packets.filter(row => row.key === 'sendSound').map(row => row.args), [[58, 1, 0], [57, 1, 0]]);
});

test('Knight journal uses the captured stage text', () => {
  const h = setup('KnightsSword');
  const journal = () => h.quest.buildJournal ? h.quest.buildJournal(h.player, h.quest) : h.quest.getJournal(h.player);
  h.quest.setStage(h.player, 1); assert.match(journal().join(' '), /suggests I speak to <col=800000>Reldo/);
  h.quest.setStage(h.player, 4); assert.match(journal().join(' '), /needs a <col=800000>picture of the sword/);
  h.quest.setStage(h.player, 6); h.inventory.set(I.BLURITE_SWORD, 1); assert.match(journal().join(' '), /smithed me a replica/);
  h.quest.setStage(h.player, 7); assert.deepEqual(journal().slice(-1), ['<col=ff0000>QUEST COMPLETE!']);
});

test('Black Knights dossier runs its eight-cycle native countdown without starting or advancing early', () => {
  const h = setup('BlackKnightsFortress'); h.attrs.set('quest.points', 11);
  assert.equal(h.named.get('Sir Amik Varze')['Talk-to']({ player: h.player }), true); assert.equal(h.quest.getStage(h.player), 0);
  h.attrs.set('quest.points', 12); h.line(N.SIR_AMIK_VARZE_4, "Good luck! Let me know how you get on. Here's the dossier for the case, I've already given you the details.").before();
  assert.equal(h.quest.getStage(h.player), 1); assert.equal(h.inventory.get(I.DOSSIER), 1);
  h.itemActions[0]({ player: h.player, itemId: I.DOSSIER, option: 'Read' });
  assert.equal(h.inventory.get(I.DOSSIER), 1); h.runAt(2); h.runAt(4); h.runAt(6); assert.equal(h.inventory.get(I.DOSSIER), 1);
  h.runAt(8); assert.equal(h.inventory.get(I.DOSSIER), 0); assert.equal(h.graphics.at(-1), 770); assert.equal(h.quest.getStage(h.player), 1);
  // Rev 242 tick 203: the box closes and the bang plays with the explosion; busy clears a tick later.
  assert.deepEqual(h.packets.filter(row => row.key === 'sendSound').map(row => row.args), [[1418, 1, 22]]);
  assert.equal(h.current(), null); assert.equal(h.varbits.get(12393), 1);
  h.runAt(9); assert.equal(h.varbits.get(12393), 0);
});

test('Black Knights listening and private sabotage commit only when the captured scene finishes', () => {
  const h = setup('BlackKnightsFortress'); h.quest.setStage(h.player, 1);
  h.objects.find(o => o.fn).fn({ player: h.player, objectId: O.GRILL, location: { x: 3026, y: 3507, z: 0 }, clickType: 1, definition: { getInteractions: () => ['Listen-at'] } });
  assert.equal(h.quest.getStage(h.player), 1); h.runAt(2); assert.equal(h.quest.getStage(h.player), 1);
  h.line(N.WITCH_5, 'Yeth, Mithtreth.').after(); assert.equal(h.quest.getStage(h.player), 2);
  h.player.moveTo(new h.core.Location(3031, 3506, 1)); h.inventory.set(I.CABBAGE, 1); h.action(N.WITCH_5, 'lUsX9u');
  assert.equal(h.inventory.get(I.CABBAGE), 0); assert.equal(h.quest.getStage(h.player), 2); h.runAt(7); assert.equal(h.spawned.length, 0); h.runAt(9); assert.equal(h.spawned.length, 3);
  assert.equal(h.player.getPrivateArea().getName(), "Black Knights' secret weapon");
  h.action(N.WITCH_5, 'Ug7RZ1'); h.runAt(7); assert.equal(h.varbits.get(2494), 1); assert.equal(h.quest.getStage(h.player), 2);
  h.line(N.WITCH_5, 'Meow!').after(); h.runAt(5); assert.equal(h.quest.getStage(h.player), 2); h.runAt(8);
  assert.equal(h.quest.getStage(h.player), 3); assert.equal(h.player.getPrivateArea(), null); assert.equal(h.player.untargetable, false);
  const jinglesBefore = h.packets.filter(p => p.key === 'sendJingle').length;
  const jingles152Before = h.packets.filter(p => p.key === 'sendJingle' && p.args[0] === 152).length;
  h.action(N.SIR_AMIK_VARZE_4, 'uMmzNj');
  assert.equal(h.inventory.get(I.COINS), 2500); assert.equal(h.quest.getStage(h.player), 4); assert.equal(h.quest.completionJingleId, 152);
  // The reward mesbox (local capture 20261029T203602): the coins are paid at once, the box opens
  // a tick after the last line (10233) as the current dialogue, and the jingle/scroll wait behind it.
  assert.equal(h.packets.filter(p => p.key === 'sendJingle').length, jinglesBefore, 'no new completion jingle before the mesbox');
  h.runAt(1);
  assert.ok(h.current(), 'the reward mesbox is the current dialogue a tick after the last line');
  assert.match(h.current().getDialogues().get(0).getText(), /Sir Amik hands you 2500 coins\./);
  h.current().getDialogues().get(1).send(h.player); // the one Continue on the mesbox
  assert.ok(h.packets.filter(p => p.key === 'sendJingle' && p.args[0] === 152).length > jingles152Before, 'the completion jingle follows the mesbox Continue');
  assert.equal(h.current(), null, 'the reward dialogue has ended, so no second Continue is needed');
  assert.ok(h.packets.some(p => p.key === 'sendInterface' && p.args[0] === 153), 'scroll 153 opens on that same Continue');
  h.action(N.SIR_AMIK_VARZE_4, 'uMmzNj'); assert.equal(h.inventory.get(I.COINS), 2500);
});

test('Black Knights reward mesbox closed without Continue keeps the coins and still announces', () => {
  const h = setup('BlackKnightsFortress'); h.quest.setStage(h.player, 3);
  h.action(N.SIR_AMIK_VARZE_4, 'uMmzNj');
  assert.equal(h.inventory.get(I.COINS), 2500, 'the award lands with the completion, before the box');
  h.runAt(1);
  assert.ok(h.current()); assert.match(h.current().getDialogues().get(0).getText(), /Sir Amik hands you 2500 coins\./);
  h.player.getDialogueManager().reset(); // Escape closes the box without Continue
  h.emit('interface:closed', {});
  h.runAt(1);
  assert.equal(h.inventory.get(I.COINS), 2500);
  assert.ok(h.packets.some(p => p.key === 'sendJingle' && p.args[0] === 152), 'the announcement still follows a close without Continue');
});

test('Goblin crates are individually exhausted even before the quest, and legacy stages map to OSRS varbits', () => {
  const h = setup('GoblinDiplomacy'), search = h.objects.find(o => o.fn).fn;
  const click = id => search({ player: h.player, objectId: id, clickType: 1, definition: { getInteractions: () => ['Search'] } });
  click(O.CRATE_140); click(O.CRATE_140); assert.equal(h.inventory.get(I.GOBLIN_MAIL), 1); assert.equal(h.varbits.get(2380), 1);
  click(O.CRATE_139); click(O.CRATE_141); assert.equal(h.inventory.get(I.GOBLIN_MAIL), 3);
  for (const [stage, wire] of [[0, 0], [1, 3], [3, 4], [4, 5], [6, 6]]) assert.equal(h.quest.varbitValue(stage, h.player), wire);
  assert.equal(h.quest.varbitId, 2378); assert.equal(h.quest.varpId, undefined);
});

test('Black Knights sabotage sends the recorded tick-nine camera and restores it at the two captured return boundaries', () => {
  const h = setup('BlackKnightsFortress'); h.quest.setStage(h.player, 2); h.inventory.set(I.CABBAGE, 1);
  h.action(N.WITCH_5, 'lUsX9u');
  assert.deepEqual(h.packets.filter(row => row.key === 'sendCameraShake').map(row => row.args), [0, 1, 2, 3, 4].map(axis => [axis, 0]));
  h.runAt(7); assert.equal(h.packets.filter(row => /sendCamera(MoveTo|LookAt)/.test(row.key)).length, 0);
  h.runAt(9);
  const area = h.player.getPrivateArea(), camera = area.sourceTile(3035, 3499), target = area.sourceTile(3032, 3505);
  assert.deepEqual(h.packets.filter(row => /sendCamera(MoveTo|LookAt)/.test(row.key)), [
    { key: 'sendCameraMoveTo', args: [camera.getX(), camera.getY(), 1500, { rate: 100, rate2: 100, heightRelative: false }] },
    { key: 'sendCameraLookAt', args: [target.getX(), target.getY(), 300, { rate: 100, rate2: 100, heightRelative: false }] },
  ]);
  // Rev 242: fade out 3 ticks after continuing past "Meow!", back at the hole at 5, the closing line at 8.
  h.line(N.WITCH_5, 'Meow!').after(); h.runAt(3);
  assert.equal(h.packets.filter(row => row.key === 'sendCameraReset').length, 0);
  assert.equal(h.varbits.get(6719), 2);
  h.runAt(5); assert.equal(h.packets.filter(row => row.key === 'sendCameraReset').length, 1); assert.equal(h.varbits.get(6719), 0);
  h.runAt(8); assert.deepEqual(h.packets.filter(row => /sendCamera(Unlock|Reset)/.test(row.key)), [
    { key: 'sendCameraReset', args: [] }, { key: 'sendCameraUnlock', args: [false] }, { key: 'sendCameraReset', args: [] },
  ]);
});

test('Black Knights journal at stages 2 and 3 is the captured rev 240 text', () => {
  const h = setup('BlackKnightsFortress');
  const journal = stage => { h.quest.setStage(h.player, stage); return h.quest.buildJournal(h.player, h.quest); };
  const struck = [
    "<str>Sir Amik Varze asked me to investigate the Black Knights'",
    "<str>Fortress. I sneaked inside disguised as a Guard.",
  ];
  assert.deepEqual(journal(2), [...struck,
    "I eavesdropped on a Witch and the Black Knight Captain and",
    "discovered that their <col=800000>invincibility potion</col> can be destroyed",
    "with a normal <col=800000>cabbage</col>.",
  ]);
  assert.deepEqual(journal(3), [...struck,
    "<str>I eavesdropped on a Witch and the Black Knight Captain and",
    "<str>discovered that their invincibility potion could be destroyed",
    "<str>with a normal cabbage.",
    "Now that I have sabotaged the witch's potion, I can claim my",
    "<col=800000>reward</col> from <col=800000>Sir Amik Varze</col> in <col=800000>Falador Castle</col>.",
  ]);
});

test('Black Knights sabotage plays the captured throw, noise, splash and meow sounds', () => {
  const h = setup('BlackKnightsFortress'); h.quest.setStage(h.player, 2); h.inventory.set(I.CABBAGE, 1);
  const sounds = () => h.packets.filter(row => row.key === 'sendSound').map(row => row.args[0]);
  // Rev 242 tick 887: the camera shakes and the cabbage is thrown on the scene's first tick; busy follows a tick later.
  h.player.moveTo(new h.core.Location(3030, 3507, 1));
  h.action(N.WITCH_5, 'lUsX9u'); assert.equal(h.packets.filter(row => row.key === 'sendCameraShake').length, 5);
  assert.deepEqual(sounds(), [1420]); assert.deepEqual(h.animations, [4553]); assert.deepEqual(h.graphics, [771]);
  const [from, to] = h.packets.find(row => row.key === 'sendProjectile').args;
  assert.deepEqual([from.getX(), from.getY(), from.getZ(), to.getX(), to.getY(), to.getZ()], [3030, 3507, 1, 3031, 3507, 1]);
  assert.equal(h.varbits.get(542), 1); assert.equal(h.varbits.get(12393), undefined);
  h.runAt(1); assert.equal(h.varbits.get(12393), 1);
  h.runAt(7); h.runAt(40); assert.deepEqual(sounds(), [1420], 'the noise is not on a fixed scene tick');
  h.line(N.WITCH_5, 'Where has Greldo got to with that magic cabbage!').after();
  assert.deepEqual(sounds(), [1420]); h.runAt(3); assert.deepEqual(sounds(), [1420, 1414]);
  h.action(N.WITCH_5, 'Ug7RZ1'); h.runAt(2); assert.deepEqual(sounds(), [1420, 1414, 1416]);
  // No scripted track: rev 241 plays none at "My potion!", and rev 240's 374 is the area track after jingle 5 ends.
  assert.equal(h.line(N.WITCH_5, 'My potion!').before, undefined);
  h.line(N.WITCH_5, 'Meow!').after();
  const area = h.player.getPrivateArea(), cat = area.sourceTile(3027, 3507);
  assert.deepEqual(h.packets.filter(row => row.key === 'sendAreaSound').map(row => row.args), [[333, cat.getX(), cat.getY(), 0, 1, 0, 5]]);
  assert.deepEqual(h.packets.filter(row => row.key === 'sendSong'), []);
});

test('Black Knights grill Listen-at routes onto the grill tile, as both recordings stand', () => {
  const h = setup('BlackKnightsFortress'), route = h.routes[0];
  const grill = { objectId: O.GRILL, object: { getLocation: () => new h.core.Location(3026, 3507, 0) }, sourceLocation: { x: 3022, y: 3510, z: 0 } };
  route(grill); assert.deepEqual(grill.destination, { x: 3026, y: 3507, z: 0 });
  const other = { objectId: O.CRATE_140, object: { getLocation: () => new h.core.Location(3026, 3507, 0) }, sourceLocation: { x: 3022, y: 3510, z: 0 } };
  route(other); assert.equal(other.destination, undefined);
});

/** Every line the real transcript runner shows for a variant, NPC and player, continuing through each. */
function transcriptLines(h, npcId, variant) {
  const manager = new DialogueManager(h.player);
  h.player.getDialogueManager = () => manager;
  // The runner asks PluginManager; answer with the plugin's own condition handler.
  const emit = PluginManager.emitNpcDialogueCondition;
  PluginManager.emitNpcDialogueCondition = event => h.condition(event.npcId, event.text);
  try {
    runtime.startTranscript(h.api, h.player, npcId, "Black Knights' Fortress", variant);
    const lines = [];
    for (let step = 0; step < 80; step++) {
      const current = manager.getCurrent();
      if (!current) break;
      if (typeof current.getText === 'function') lines.push(current.getText());
      manager.advance();
    }
    return lines;
  } finally {
    PluginManager.emitNpcDialogueCondition = emit;
  }
}

test('Black Knights: Sir Amik reminds a player still holding the dossier to read it (rev 242 tick 186)', () => {
  const h = setup('BlackKnightsFortress'); h.quest.setStage(h.player, 1);
  h.inventory.set(I.DOSSIER, 1);
  const held = transcriptLines(h, N.SIR_AMIK_VARZE_4, h.variant(N.SIR_AMIK_VARZE_4).variant);
  assert.equal(held.at(-1), "Don't forget to read that dossier of information I gave you.");
  assert.ok(!held.includes("Here's the dossier on the case."));
  h.inventory.set(I.DOSSIER, 0);
  const lost = transcriptLines(h, N.SIR_AMIK_VARZE_4, h.variant(N.SIR_AMIK_VARZE_4).variant);
  assert.ok(lost.includes("Here's the dossier on the case."));
  assert.ok(!lost.includes("Don't forget to read that dossier of information I gave you."));
});

test('Black Knights: the reward has no coins box, and the scroll is the rev 242 one', () => {
  const h = setup('BlackKnightsFortress'); h.quest.setStage(h.player, 3);
  const lines = transcriptLines(h, N.SIR_AMIK_VARZE_4, h.variant(N.SIR_AMIK_VARZE_4).variant);
  assert.equal(lines.at(-1), 'Absolutely right. Please accept this reward.');
  assert.ok(!lines.some(text => /hands you/.test(text)));
  // Rev 242 tick 1113: the broken cauldron, "3 Quest Points", "2 Antique Lamps", "2,500 Coins".
  assert.equal(h.quest.scrollItemId, I.BROKEN_CAULDRON);
  assert.deepEqual(runtime.rewardLines(h.quest), ['You are awarded:', '3 Quest Points', '2 Antique Lamps', '2,500 Coins']);
});

test('Black Knights: captured chat-head animations, with the cat on the data rather than a forced head', () => {
  const ANIMATIONS = require('../plugins/quests/data/chathead-animations.json');
  assert.equal(ANIMATIONS['Sir Amik Varze']['I am the leader of the White Knights of Falador. Why do you seek my audience?'], 555);
  assert.equal(ANIMATIONS.Witch['...not to mention the trees!'], 571);
  assert.equal(ANIMATIONS.Greldo['Yeth, Mithtreth.'], 588);
  assert.equal(ANIMATIONS['Black Cat']['Meow!'], 588);
  assert.equal(ANIMATIONS.player['Looks like my work here is done. Seems like that\'s successfully sabotaged their little secret weapon plan.'], 568);
  const h = setup('BlackKnightsFortress'); h.quest.setStage(h.player, 2); h.inventory.set(I.CABBAGE, 1); h.action(N.WITCH_5, 'lUsX9u');
  const meow = h.line(N.WITCH_5, 'Meow!');
  assert.equal(meow.speakerId, N.BLACK_CAT); assert.equal(meow.expression, undefined);
});
