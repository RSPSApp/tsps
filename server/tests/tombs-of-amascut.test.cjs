// Run after `yarn build`: node --test tests/tombs-of-amascut.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
const { NpcIdentifiers: Npcs } = require('../dist/util/NpcIdentifiers');

const NOTED_DUNG = () => {
  const { ItemDefinition } = require('../dist/game/definition/ItemDefinition');
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const noted = ItemDefinition.forId(I.FOSSILISED_DUNG)?.getNoteId?.() ?? -1;
  return noted > 0 ? noted : I.FOSSILISED_DUNG;
};

test("Tombs of Amascut NPCs don't block or die with the player's animations", () => {
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  const anims = (id) => [NpcDefinition.forId(id).getDefenceAnim(), NpcDefinition.forId(id).getDeathAnim()];
  // Without their own, they fell back to the player's block (424) and death (836).
  assert.deepEqual(anims(Npcs.ZEBAK_2), [-1, 9634], 'NPC_ZEBAK01_DEATH; Zebak has no block animation');
  assert.deepEqual(anims(Npcs.KEPHRI), [-1, 9582], 'NPC_KEPHRI_DEATH');
  assert.deepEqual(anims(Npcs.BABOON_BRAWLER), [-1, 9755], 'NPC_MANDRILL_DESPAWN02');
  assert.deepEqual(anims(Npcs.SOLDIER_SCARAB), [-1, 9590], 'NPC_SCARAB_DEATH');
  for (let id = 11689; id <= 11804; id++) {
    const definition = NpcDefinition.forId(id);
    if (!definition?.getName?.() || definition.getName() === 'null') continue;
    assert.notEqual(definition.getDefenceAnim(), 424, `${id} ${definition.getName()} blocks like a player`);
    assert.notEqual(definition.getDeathAnim(), 836, `${id} ${definition.getName()} dies like a player`);
  }
});

test('the chest follows the Wiki: unique and pet chances, and the unique weights by raid level', () => {
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  // 1% per 10,500 - 20 x RL points, RL scaled at 310 (a third) and 430 (a sixth).
  assert.equal(Rewards.uniqueChancePercent(20000, 300).toFixed(2), (20000 / 4500).toFixed(2));
  assert.equal(Rewards.uniqueChancePercent(20000, 430).toFixed(4), (20000 / (10500 - 20 * 350)).toFixed(4));
  assert.equal(Rewards.uniqueChancePercent(90000, 600), Rewards.uniqueChancePercent(64000, 600), 'points capped at 64,000');
  // 1% per 350,000 - 700 x RL points, RL scaled at 400 and 550.
  assert.equal(Rewards.petChancePercent(35000, 0).toFixed(2), '0.10', '35,000 points at raid level 0');
});

test('reward points: a 5,000 start, room points capped and added on completion, and the MVP bonus (Wiki)', () => {
  const { Raid } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const a = { name: 'a' };
  const b = { name: 'b' };
  const room = { def: { key: 'CRONDIS_PUZZLE', puzzle: true, path: 'CRONDIS' } };
  const members = new Map([[a, { points: 5000, roomPoints: 0, roomScores: [], tallies: {} }], [b, { points: 5000, roomPoints: 0, roomScores: [], tallies: {} }]]);
  const raid = Object.assign(Object.create(Raid.prototype), {
    players: [a, b], members, member: (player) => members.get(player), roomFor: () => room,
  });
  raid.addPoints(a, 25000);
  raid.addPoints(b, 1000);
  assert.equal(members.get(a).roomPoints, 20000, 'a room caps at 20,000');
  assert.equal(members.get(a).points, 5000, 'nothing counts until the room is completed');
  raid.completeRoomPoints(room);
  assert.equal(members.get(a).points, 5000 + 20000 + 400 + 300 * 2, 'room points, Crondis completion and the MVP bonus');
  assert.equal(members.get(b).points, 5000 + 1000 + 400);
  assert.equal(raid.lootPoints(a), 20000 + 400 + 600, 'the 5,000 start is taken off for the loot');
});

test('returning from a path lands on free Nexus floor, never inside its doorway', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { Location } = require('../dist/game/model/Location');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  RegionManager.init();
  Shared.bind({ core: PluginManager.getCoreApi() });
  for (const path of Shared.PATHS) {
    for (let dx = 0; dx <= path.spread; dx++) {
      const tile = new Location(path.back.x + dx, path.back.y, 0);
      assert.ok(Shared.floorFree(null, tile), `${path.name}: (${tile.getX()}, ${tile.getY()}) is blocked`);
    }
  }
});

test('::toaskiptoreward can force a unique and the pet to one player', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const playerStub = () => {
    const attributes = new Map();
    const empty = { contains: () => false };
    return {
      getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
      getInventory: () => empty, getEquipment: () => empty, getBank: () => empty,
    };
  };
  const a = playerStub();
  const b = playerStub();
  // No points at all: without forcing, there would be no purple and no pet.
  const raid = {
    players: [a, b], raidLevel: 0, totalDeaths: 1, lootPoints: () => 0,
    settings: { isActive: () => false },
    forcedLoot: { player: b, unique: I.TUMEKENS_SHADOW_UNCHARGED_, pet: true },
  };
  const { uniqueWinner, uniqueId, petWinner } = Rewards.rollRaidLoot(raid);
  assert.equal(uniqueWinner, b);
  assert.equal(uniqueId, I.TUMEKENS_SHADOW_UNCHARGED_);
  assert.equal(petWinner, b);
  // Wiki: the unique waits in the sarcophagus; the finder's chest has no common rolls.
  const ids = Rewards.lootOf(b).map((entry) => entry.id);
  assert.equal(Rewards.sealedUnique(b), I.TUMEKENS_SHADOW_UNCHARGED_, 'the unique is sealed in the sarcophagus');
  assert.ok(!ids.includes(I.TUMEKENS_SHADOW_UNCHARGED_), 'not in the chest');
  assert.ok(!ids.includes(NOTED_DUNG()), 'and no fossilised dung in its place');
  assert.ok(ids.includes(I.TUMEKENS_GUARDIAN), 'the pet is in the chest');
  assert.ok(Rewards.hasRewards(b));
  // Tertiaries (the thread, a jewel) may come too: they're rolled whatever the points.
  assert.equal(Rewards.lootOf(a)[0].id, NOTED_DUNG(), 'noted (Wiki)');
  // Opening it (or the lobby chest) moves the unique to the front of the loot.
  assert.equal(Rewards.unsealUnique(b), I.TUMEKENS_SHADOW_UNCHARGED_);
  assert.equal(Rewards.lootOf(b)[0].id, I.TUMEKENS_SHADOW_UNCHARGED_);
  assert.equal(Rewards.sealedUnique(b), -1);
});

test('the collection log keeps the player\'s completions separate by mode', () => {
  const { collectionLogCount } = require('../plugins/minigames/toa/Raid.TombsOfAmascut');
  const attributes = new Map([['toa:completions', { entry: 2, normal: 3, expert: 4 }]]);
  const player = { getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value) };
  const request = { player, category: 'Tombs of Amascut' };
  collectionLogCount(request);
  assert.equal(request.count, 3, 'the primary label is Normal Mode');
  assert.deepEqual(request.extraCounts, [2, 4], 'Entry and Expert have their own labels');
  const other = { player, category: 'Chambers of Xeric' };
  collectionLogCount(other);
  assert.equal(other.count, undefined, 'only its own category');
});

test('the collection log gets the loot when it is claimed (as in OSRS), once; the pet winner rolls only the pet', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  const events = [];
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => events.push({ name, ...event, drops: event.drops && [...event.drops] }) });
  const playerStub = () => {
    const attributes = new Map();
    const empty = { contains: () => false };
    return {
      getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
      getInventory: () => empty, getEquipment: () => empty, getBank: () => empty,
    };
  };
  const a = playerStub();
  const b = playerStub();
  Rewards.rollRaidLoot({
    players: [a, b], raidLevel: 0, totalDeaths: 1, lootPoints: () => 0,
    settings: { isActive: () => false },
    forcedLoot: { player: b, unique: I.TUMEKENS_SHADOW_UNCHARGED_, pet: true },
  });
  const logged = (player) => events.filter((e) => e.name === 'collection-log:obtain' && e.player === player).map((e) => e.itemId);
  assert.deepEqual(logged(a), [], 'nothing as the loot is rolled');
  assert.deepEqual(logged(b), []);
  const rolls = events.filter((e) => e.name === 'npc-drops:roll');
  assert.deepEqual(rolls.map((e) => [e.player, e.drops.map((d) => d.id)]), [[b, [I.TUMEKENS_GUARDIAN]]], 'only the pet is rolled');
  // Searching the sarcophagus (or opening a chest) opens the loot.
  // Also verifies opening loot before unsealing the unique still tracks the unique once unsealed.
  Rewards.logClaimed(b);
  Rewards.unsealUnique(b);
  Rewards.logClaimed(b);
  Rewards.logClaimed(a);
  assert.equal(logged(a)[0], NOTED_DUNG());
  assert.ok(logged(b).includes(I.TUMEKENS_SHADOW_UNCHARGED_), 'the shadow, once the sarcophagus is searched');
  const trackedB = events.filter((e) => e.name === 'loot-tracker:add-loc' && e.player === b);
  assert.ok(trackedB.every((e) => e.locId === 44825 && e.category === 3));
  assert.ok(trackedB.flatMap((e) => e.items.map(([id]) => id)).includes(I.TUMEKENS_SHADOW_UNCHARGED_), 'unique reaches Loot Tracker even when unsealed after initial open');
  const before = events.length;
  Rewards.logClaimed(b);
  assert.equal(events.length, before, 'reopening logs nothing again');
});

test('floor decorations block only with blockWalk 1, so the Scabaras pressure plates are walkable', () => {
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
  const { ObjectManager } = require('../dist/game/entity/impl/object/ObjectManager');
  const { PrivateArea } = require('../dist/game/model/areas/impl/PrivateArea');
  const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
  const { Location } = require('../dist/game/model/Location');
  CachePipeline.initialize();
  RegionManager.init();
  const FLOOR_DECORATION = 0x40000;
  const area = new PrivateArea([]);
  // 45351 (a sum puzzle pressure plate) is interactive, but its blockWalk is 0.
  ObjectManager.register(new GameObject(45351, new Location(3541, 5285, 0), 22, 1, area), true);
  assert.equal(RegionManager.getClipping(3541, 5285, 0, area) & FLOOR_DECORATION, 0, 'a plate is walked on');
  // One with blockWalk 1 still blocks (154, Rocks).
  assert.equal(ObjectDefinition.forId(154).clipType, 1);
  ObjectManager.register(new GameObject(154, new Location(3542, 5285, 0), 22, 0, area), true);
  assert.equal(RegionManager.getClipping(3542, 5285, 0, area) & FLOOR_DECORATION, FLOOR_DECORATION);
});

test("boss drops (Wiki): the capture book for those without it, the trophy for the top damager", () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { Room } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  const dropped = [];
  Shared.bind({
    core: { ...core, ItemOnGroundManager: { registerLocation: (player, item) => dropped.push([player.name, item.getId()]) } },
  });
  const player = (name, { varbit = 0, banked = false } = {}) => {
    const none = { contains: () => false };
    return {
      name,
      getPacketSender: () => ({ getVarbit: () => varbit }),
      getInventory: () => none,
      getBank: () => ({ contains: () => banked }),
    };
  };
  const a = player('a');
  const b = player('b', { banked: true });
  const c = player('c', { varbit: 1 });
  const zebak = { __toaDamageBy: new Map([[a, 120], [b, 300], [c, 50]]) };
  const room = Object.assign(Object.create(Room.prototype), {
    def: { key: 'CRONDIS_BOSS', osmumten: { x: 3928, y: 5408, z: 0 } },
    roomPlayers: () => [a, b, c],
    lootSource: () => zebak,
    raid: { area: null },
  });
  Object.defineProperty(room, 'key', { value: 'CRONDIS_BOSS' });
  room.dropBossLoot();
  // Crondis' capture (27308) to a only (b banked it, c read it); the Fang (27219) to b, the top damager.
  assert.deepEqual(dropped, [['a', 27308], ['b', 27219]]);
  Shared.bind({ core });
});

test("the party panel's buttons follow the cache: Accept 36-43, Decline 44-51, invocations from 52", () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Lobby = require('../plugins/minigames/toa/Lobby.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  CachePipeline.initialize();
  const buttons = new Map();
  const noop = () => {};
  const api = new Proxy({ core: PluginManager.getCoreApi() }, {
    get: (target, key) => key in target ? target[key]
      : key === 'onInterfaceActionButton' ? (uid, handler) => buttons.set(uid, handler) : noop,
  });
  Lobby(api);
  const fakePlayer = (name) => {
    const attributes = new Map();
    const sender = new Proxy({}, { get: (_, key) => key === 'getVarbit' ? () => 0 : () => sender });
    return {
      name, messages: [],
      getUsername: () => name, getDisplayName: () => name,
      getAttribute: (key) => attributes.get(key),
      setAttribute: (key, value) => attributes.set(key, value),
      sendMessage(message) { this.messages.push(message); },
      getPacketSender: () => sender,
      getSkillManager: () => ({ getMaxLevel: () => 99, getCombatLevel: () => 126 }),
      getInterfaceId: () => -1,
    };
  };
  const click = buttons.get((774 << 16) | 1);
  const leader = fakePlayer('Leader');
  const party = Parties.createParty(leader);
  Parties.stateOf(leader).viewing = party;
  const first = fakePlayer('First');
  const second = fakePlayer('Second');
  party.apply(first);
  party.apply(second);

  click({ player: leader, slot: 36 });
  assert.deepEqual(party.players, [leader, first], 'Accept on the first applicant');
  click({ player: leader, slot: 44 });
  assert.deepEqual(party.applicants, [], 'Decline on the (new) first applicant');
  assert.ok(party.blocked.includes(second));

  click({ player: leader, slot: 52 });
  assert.equal(party.settings.isActive('TRY_AGAIN'), true, "the first invocation (enum 4664's first)");
  party.disband();
});

const IN_LOBBY = { x: 3358, y: 9117 };
const IN_NECROPOLIS = { x: 3357, y: 2713 };
const GROUP_TOLD = (leader) => `${leader} has made a Tombs of Amascut party for your group. Apply at the Grouping Obelisk and you'll be let straight in.`;

/**
 * The lobby's party board through its buttons, with Grouping's "grouping:" replies mocked from
 * `groups` (each a list of players, leader first; `online: false` members count but aren't sent).
 * `grouping` false leaves emitCustomEvent answering nothing, as without the Grouping plugin.
 */
function partyBoard(groups = [], { grouping = true, viewers } = {}) {
  const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Lobby = require('../plugins/minigames/toa/Lobby.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  CachePipeline.initialize();
  const buttons = new Map();
  const objects = [];
  let cycle = 0;
  const startup = [];
  const closed = [];
  const prompts = new WeakMap();
  const emitted = [];
  const groupOf = (player) => groups.find((group) => group.includes(player));
  const emitCustomEvent = (name, request) => {
    emitted.push([name, { ...request }]);
    if (!grouping) return;
    const group = groupOf(request.player);
    if (name === 'grouping:same-group') {
      request.same = !!group && group.includes(request.other);
    } else if (name === 'grouping:members' && !group) {
      Object.assign(request, { groupId: 0, leader: null, isLeader: false, members: [request.player], size: 1, max: request.maxSize, fits: true });
    } else if (name === 'grouping:members') {
      const fits = group.length <= request.maxSize;
      Object.assign(request, {
        groupId: 1, leader: group[0], isLeader: group[0] === request.player,
        members: group.filter((member) => member.online !== false), size: group.length, max: request.maxSize, fits,
      });
      if (!fits) request.message = `Your group has ${group.length} players; ${request.activity} takes at most ${request.maxSize}.`;
    }
  };
  const noop = () => {};
  const core = { ...PluginManager.getCoreApi() };
  if (viewers) {
    core.World = { getPlayers: () => viewers, getProcessCycle: () => cycle };
    for (const player of viewers) {
      player.closeBoardInterface = (interfaceId) => closed.forEach((handler) => handler({ player, interfaceId }));
    }
  }
  const api = new Proxy({
    core,
    emitCustomEvent,
    onObjectInteraction: (handler) => objects.push(handler),
    onInterfaceActionButton: (uid, handler) => buttons.set(uid, handler),
    onServerStartup: (handler) => startup.push(handler),
    onCustomEvent: (name, handler) => {
      if (name === 'interface:closed') closed.push(handler);
    },
    sendMultiChatboxPrompt: (player, title, ...pairs) => {
      prompts.set(player, {
        texts: pairs.filter((_, i) => i % 2 === 0),
        callbacks: pairs.filter((_, i) => i % 2 === 1),
      });
      return MultiChatboxPrompt.showPrompt('TombsOfAmascut', player, title, pairs);
    },
  }, { get: (target, key) => target[key] ?? noop });
  Lobby(api);
  const overview = buttons.get((772 << 16) | 1);
  const list = buttons.get((772 << 16) | 16);
  const management = buttons.get((774 << 16) | 1);
  const openList = (player) => overview({ player, action: 0 });
  const viewParty = (player, party) => {
    openList(player);
    list({ player, action: Parties.stateOf(player).listed.indexOf(party) });
  };
  return {
    Parties, startup, emitted, prompts, openList, viewParty,
    inspectObelisk(player) {
      const definition = { getName: () => 'Grouping Obelisk', getInteractions: () => ['Inspect'] };
      const event = { player, definition, clickType: 1 };
      for (const handler of objects) handler(event);
      assert.equal(event.handled, true);
    },
    clickListRow(player, row) {
      list({ player, action: row });
    },
    advanceCycle(ticks) {
      cycle += ticks;
    },
    makeParty(player) {
      overview({ player, action: 1 });
      return Parties.currentParty(player);
    },
    /** Opens the party from the list and presses the panel's context button (Apply for a non-member). */
    applyTo(player, party) {
      viewParty(player, party);
      management({ player, action: 4 });
    },
    pressMemberOption(player) {
      management({ player, action: 4 });
    },
    pressManagement(player, action) {
      management({ player, action });
    },
    pressPreset(player, slot) {
      buttons.get((774 << 16) | 98)({ player, slot, opId: 1 });
    },
    choose(player, action) {
      return MultiChatboxPrompt.handleInterfaceActionClick({
        player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, action,
      });
    },
    tick() {
      core.TaskManager.process();
    },
  };
}

function boardPlayer(name, where = IN_LOBBY) {
  const attributes = new Map();
  const sent = [];
  let main = -1;
  let chatbox = -1;
  const sender = new Proxy({
    getVarbit: () => 0,
    getChatboxGroupId: () => chatbox,
    isChatboxInterface: (id) => chatbox === id,
  }, {
    get: (target, key) => target[key] ?? ((...args) => {
      sent.push([key, ...args]);
      if (player.closeBoardInterface) {
        if (key === 'sendInterface') main = args[0];
        if (key === 'sendChatboxInterface') chatbox = args[0];
        if (key === 'sendInterfaceRemoval') {
          const closed = [chatbox, main];
          main = chatbox = -1;
          for (const interfaceId of closed) if (interfaceId >= 0) player.closeBoardInterface(interfaceId);
        }
      }
      return sender;
    }),
  });
  const player = {
    name, messages: [], statements: 0, sent, where,
    getUsername: () => name, getDisplayName: () => name,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage(message) { this.messages.push(message); },
    getPacketSender: () => sender,
    getDialogueManager: () => ({ startDialogues: () => { player.statements++; } }),
    getSkillManager: () => ({ getMaxLevel: () => 99, getCombatLevel: () => 126 }),
    getInterfaceId: () => main,
    getLocation: () => ({ getX: () => player.where.x, getY: () => player.where.y, getZ: () => 0 }),
  };
  return player;
}

function disbandAll(Parties) {
  for (const party of [...Parties.lobbyParties]) party.disband();
}

function partyOrderFixture(t) {
  const [lead, ann, bo, cy, applicant, blocked, observer] =
    ['Lead', 'Ann', 'Bo', 'Cy', 'Applicant', 'Blocked', 'Observer'].map((name) => boardPlayer(name));
  const viewers = [lead, ann, bo, cy, applicant, blocked, observer];
  const board = partyBoard([], { viewers });
  const { Parties } = board;
  t.after(() => disbandAll(Parties));

  const party = board.makeParty(lead);
  for (const member of [ann, bo, cy]) {
    board.applyTo(member, party);
    board.pressManagement(lead, 36);
    board.makeParty(member);
  }
  board.applyTo(blocked, party);
  board.pressManagement(lead, 44);
  board.applyTo(applicant, party);
  board.viewParty(observer, party);
  board.pressManagement(lead, 52);
  const incomingSettings = Parties.settingsOf(ann);
  assert.equal(incomingSettings.toggle('WALK_THE_PATH'), null);
  assert.equal(incomingSettings.toggle('ON_A_DIET'), null);
  incomingSettings.kcRequirement = 7;

  assert.deepEqual(party.players, [lead, ann, bo, cy]);
  assert.deepEqual(party.applicants, [applicant]);
  assert.deepEqual(party.blocked, [blocked]);
  assert.notEqual(party.settings.raidLevel, incomingSettings.raidLevel);
  assert.notEqual(party.settings.activeCount, incomingSettings.activeCount);
  for (const player of viewers) {
    player.sent.length = 0;
    player.messages.length = 0;
  }
  return { board, party, lead, ann, bo, cy, applicant, blocked, observer, viewers, incomingSettings };
}

function partyScript(player, id) {
  return player.sent.filter(([key, script]) => key === 'sendClientScript' && script === id)
    .map(([, , ...args]) => args);
}

function partyHud(player) {
  return player.sent.filter(([key, , widget]) => key === 'sendString' && widget === ((773 << 16) | 5))
    .map(([, text]) => text);
}

function openHandover(board, lead, slot = 21) {
  board.pressManagement(lead, slot);
  const prompt = board.prompts.get(lead);
  assert.ok(prompt, 'arrow opens the leadership confirmation');
  return prompt;
}

test.skip('retail leadership message box (mechanics-only handover goes directly to the menu)');
test.skip('retail leadership menu option text (mechanics-only handover uses original wording)');

for (const slot of [21, 28]) {
  test(`party panel arrow ${slot} confirms the handover, redraws views, then updates every member HUD`, (t) => {
    const { board, party, lead, ann, bo, cy, applicant, blocked, observer, viewers, incomingSettings } =
      partyOrderFixture(t);
    const oldSettings = party.settings;
    const oldBitmaps = [...oldSettings.bitmaps];
    const prompt = openHandover(board, lead, slot);

    assert.deepEqual(party.players, [lead, ann, bo, cy], 'waiting for confirmation preserves the order');
    assert.equal(party.settings, oldSettings);
    assert.deepEqual(prompt.texts, ['Make Ann the party leader', 'Keep the current leader']);
    assert.deepEqual(partyScript(lead, 58), [['Are you sure?', prompt.texts.join('|')]]);
    assert.equal(lead.getInterfaceId(), -1, 'the menu replaces the panel');
    assert.equal(board.choose(lead, 1), true);

    assert.deepEqual(party.players, [ann, lead, bo, cy]);
    assert.deepEqual(party.applicants, [applicant]);
    assert.deepEqual(party.blocked, [blocked]);
    assert.equal(party.settings, incomingSettings);
    assert.deepEqual(oldSettings.bitmaps, oldBitmaps);
    for (const [player, rights] of [[lead, 1], [ann, 2], [bo, 1], [cy, 1], [applicant, 3], [blocked, 4], [observer, 0]]) {
      const rows = partyScript(player, 6722);
      assert.equal(rows.length, 8);
      assert.ok(rows.every(([view]) => view === rights));
      assert.deepEqual(rows.map(([, row]) => row.split('|')[0]), ['Ann', 'Lead', 'Bo', 'Cy', '', '', '', '']);
      const [view, kc, count, level, , ...bitmaps] = partyScript(player, 6729).at(-1);
      assert.deepEqual([view, kc, count, level, bitmaps],
        [rights, 7, incomingSettings.activeCount, incomingSettings.raidLevel, incomingSettings.bitmaps]);
    }
    assert.equal(lead.getInterfaceId(), 774, 'the former leader sees the member panel immediately');
    for (const member of party.players) assert.deepEqual(partyHud(member), [], 'HUD waits until the next tick');

    board.tick();
    for (const member of party.players) {
      assert.deepEqual(partyHud(member), ['Ann<br>Lead<br>Bo<br>Cy<br>-<br>-<br>-<br>-']);
    }
    assert.ok(viewers.every((player) => player.messages.length === 0), 'the swap is silent');
  });
}

test('party panel applies two deeper arrows once each in the order received in one tick', (t) => {
  const { board, party, lead, ann, bo, cy, viewers } = partyOrderFixture(t);
  const settings = party.settings;
  bo.getPacketSender().sendInterfaceRemoval();

  board.pressManagement(lead, 23);
  assert.deepEqual(party.players, [lead, ann, cy, bo], 'Move up on row 3 swaps with row 2');
  board.pressManagement(lead, 29);
  assert.deepEqual(party.players, [lead, cy, ann, bo], 'Move down on row 1 uses the new order');

  assert.equal(party.settings, settings);
  assert.equal(lead.statements, 0);
  for (const player of viewers) {
    assert.equal(board.prompts.has(player), false);
    assert.equal(player.messages.length, 0);
    const secondRows = partyScript(player, 6722).filter((_, i) => i % 8 === 1);
    assert.deepEqual(secondRows.map(([, row]) => row.split('|')[0]), player === bo ? [] : ['Ann', 'Cy']);
  }
  for (const member of party.players) {
    assert.deepEqual(partyHud(member), ['Lead<br>Ann<br>Cy<br>Bo<br>-<br>-<br>-<br>-',
      'Lead<br>Cy<br>Ann<br>Bo<br>-<br>-<br>-<br>-']);
  }
});

test('party panel ignores boundary, empty, member and in-raid arrow presses', (t) => {
  const { board, party, lead, ann, viewers } = partyOrderFixture(t);
  const order = [...party.players];
  const settings = party.settings;
  for (const slot of [20, 31, 26, 34]) board.pressManagement(lead, slot);
  board.pressManagement(ann, 21);
  lead.where = IN_NECROPOLIS;
  board.pressManagement(lead, 21);
  lead.where = IN_LOBBY;
  party.raid = {};
  board.pressManagement(lead, 21);
  board.pressManagement(lead, 23);
  assert.deepEqual(party.players, order);
  assert.equal(party.settings, settings);
  assert.ok(viewers.every((player) => !board.prompts.has(player) && !player.statements && !partyHud(player).length));
});

for (const dismiss of ['Cancel', 'close']) {
  test(`party panel ${dismiss} returns to the leadership panel without changing the party`, (t) => {
    const { board, party, lead, viewers } = partyOrderFixture(t);
    const order = [...party.players];
    const settings = party.settings;
    openHandover(board, lead);

    if (dismiss === 'Cancel') assert.equal(board.choose(lead, 2), true);
    else lead.getPacketSender().sendInterfaceRemoval();
    board.tick();

    assert.deepEqual(party.players, order);
    assert.equal(party.settings, settings);
    assert.equal(lead.getInterfaceId(), 774);
    assert.equal(partyScript(lead, 6729).at(-1)[0], 2);
    assert.ok(viewers.every((player) => !player.messages.length && !partyHud(player).length));
  });
}

for (const change of ['leaves', 'is kicked', 'disbands', 'starts the raid']) {
  test(`party panel confirmation cannot swap after the chosen member or party ${change}`, (t) => {
    const { board, party, lead, ann, viewers } = partyOrderFixture(t);
    const prompt = openHandover(board, lead);
    if (change === 'leaves') board.pressMemberOption(ann);
    if (change === 'is kicked') board.pressManagement(lead, 13);
    if (change === 'disbands') party.disband();
    if (change === 'starts the raid') party.raid = {};

    const order = [...party.players];
    const settings = party.settings;
    const messages = viewers.map((player) => player.messages.length);
    const huds = viewers.map((player) => partyHud(player).length);
    // Exercise the completion guard even when the intervening action also closed the prompt.
    if (!board.choose(lead, 1)) prompt.callbacks[0]();
    board.tick();

    assert.deepEqual(party.players, order);
    assert.equal(party.settings, settings);
    assert.deepEqual(viewers.map((player) => player.messages.length), messages);
    assert.deepEqual(viewers.map((player) => partyHud(player).length), huds);
  });
}

test('party member and applicant rows use uncoloured names and no trailing separator', (t) => {
  const { board, party, lead, applicant } = partyOrderFixture(t);
  board.makeParty(lead);
  board.viewParty(applicant, party);
  assert.deepEqual(partyScript(lead, 6722)[0], [2, 'Lead|126|99|99|99|99|99|99|99|0 / 0 / 0']);
  const row = ['Applicant|126|99|99|99|99|99|99|99|0 / 0 / 0'];
  assert.deepEqual(partyScript(lead, 6727), [row]);
  assert.deepEqual(partyScript(applicant, 6727), [row]);
});

test('party list closes the highlight around the viewer’s party leader and omits the final separator', (t) => {
  const { board, lead, ann, observer } = partyOrderFixture(t);
  board.makeParty(observer);
  for (const player of [lead, ann]) {
    board.openList(player);
    const rows = partyScript(player, 6601).map(([, row]) => row).filter(Boolean);
    assert.equal(rows.length, 2);
    const leaders = rows.map((row) => row.split('|')[0]);
    const byName = (name) => leaders.find((leader) => leader.replace(/<[^>]*>/g, '') === name);
    assert.equal(byName('Lead'), '<col=ffffff>Lead</col>');
    assert.equal(byName('Observer'), 'Observer');
    assert.ok(rows.every((row) => row.split('|').length === 14 && !row.endsWith('|')));
  }
});

function partyListFixture(t) {
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const viewer = boardPlayer('Viewer');
  const board = partyBoard([], { viewers: [viewer] });
  const { Parties } = board;
  const raids = [];
  t.after(() => {
    for (const raid of raids) {
      raid.dispose();
      raid.lobby.disband();
    }
    disbandAll(Parties);
  });

  return {
    ...board, viewer,
    open() {
      if (viewer.getInterfaceId() >= 0) viewer.getPacketSender().sendInterfaceRemoval();
      viewer.sent.length = 0;
      board.inspectObelisk(viewer);
      return partyScript(viewer, 6601);
    },
    start(leader) {
      const raid = Raid.begin(leader);
      assert.ok(raid, 'the party leader starts a raid');
      raids.push(raid);
      return raid;
    },
    click(row) {
      board.clickListRow(viewer, row);
    },
  };
}

function listLeaders(rows) {
  return rows.map(([, row]) => row.split('|')[0]);
}

function partyListRaider(name) {
  const inventory = { contains: () => false, getValidItems: () => [] };
  return Object.assign(boardPlayer(name), {
    getInventory: () => inventory,
    getHitpoints: () => 99,
    getNpcTransformationId: () => -1,
    setUntargetable() {},
    setLocation() {},
    resetAttributes() {},
  });
}

test('party list opens before sending all 45 rows, then enables the pause buttons', (t) => {
  const board = partyListFixture(t);
  const rows = board.open();
  assert.equal(board.viewer.getInterfaceId(), 772);
  assert.deepEqual(rows, Array.from({ length: 45 }, (_, i) => [i, '']));
  const packets = board.viewer.sent.filter(([packet, id]) =>
    (packet === 'sendInterface' && id === 772) || (packet === 'sendClientScript' && id === 6601)
      || (packet === 'sendInterfaceFlagsRange' && (id >>> 16) === 772));
  assert.deepEqual(packets[0], ['sendInterface', 772]);
  assert.deepEqual(packets.slice(-2), [
    ['sendInterfaceFlagsRange', (772 << 16) | 1, 0, 2, 1],
    ['sendInterfaceFlagsRange', (772 << 16) | 16, 0, 44, 1],
  ]);
  assert.deepEqual(packets.slice(1, -2), rows.map((row) => ['sendClientScript', 6601, ...row]));
});

test('party list is newest first, with ages in ticks since creation', (t) => {
  const board = partyListFixture(t);
  const [oldest, second, newest] = ['Oldest', 'Second', 'Newest'].map((name) => boardPlayer(name));
  board.makeParty(oldest);
  board.advanceCycle(7);
  board.makeParty(second);
  board.advanceCycle(4);
  board.makeParty(newest);

  const rows = board.open();
  assert.equal(board.viewer.getInterfaceId(), 772);
  assert.deepEqual(rows.map(([index]) => index), Array.from({ length: 45 }, (_, i) => i));
  assert.deepEqual(rows.slice(3).map(([, row]) => row), Array(42).fill(''));
  assert.deepEqual(listLeaders(rows.slice(0, 3)), ['Newest', 'Second', 'Oldest']);
  const ages = (rows) => rows.slice(0, 3).map(([, row]) => Number(row.split('|').at(-1)));
  assert.deepEqual(ages(rows), [0, 4, 11]);
  board.advanceCycle(11);
  assert.deepEqual(ages(board.open()), [11, 15, 22]);
});

test('party list keeps the raid row blank and clicks resolve the displayed row index', (t) => {
  const board = partyListFixture(t);
  const [oldest, raider, newest] = ['Oldest', 'Raider', 'Newest'].map((name) => boardPlayer(name));
  board.makeParty(oldest);
  board.advanceCycle(1);
  board.makeParty(raider);
  board.advanceCycle(1);
  board.makeParty(newest);
  const before = board.open();
  assert.equal(listLeaders([before[1]])[0], 'Raider');
  board.viewer.sent.length = 0;

  board.start(raider);
  assert.deepEqual(partyScript(board.viewer, 6601), [], 'the open list is not resent');
  board.click(1);
  assert.equal(board.viewer.getInterfaceId(), 772, 'the old row does not open a panel');
  assert.deepEqual(board.viewer.sent, []);
  assert.equal(board.viewer.statements, 0);
  assert.deepEqual(board.viewer.messages, []);

  board.advanceCycle(11);
  const after = board.open();
  assert.deepEqual(after[1], [1, '']);
  assert.deepEqual(listLeaders(after), ['Newest', '', 'Oldest', ...Array(42).fill('')]);
  assert.equal(Number(after[2][1].split('|').at(-1)), 13);

  board.viewer.sent.length = 0;
  board.click(1);
  assert.equal(board.viewer.getInterfaceId(), 772);
  assert.deepEqual(board.viewer.sent, []);
  assert.equal(board.viewer.statements, 0);
  assert.deepEqual(board.viewer.messages, []);
  board.click(2);
  assert.equal(board.viewer.getInterfaceId(), 774);
  assert.equal(partyScript(board.viewer, 6722)[0][1].split('|')[0], 'Oldest');
});

test('party list puts a new party ahead of a raid blank without filling it', (t) => {
  const board = partyListFixture(t);
  const [oldest, raider, newcomer] = ['Oldest', 'Raider', 'Newcomer'].map((name) => boardPlayer(name));
  const oldParty = board.makeParty(oldest);
  board.makeParty(raider);
  board.start(raider);
  const before = board.open();
  board.makeParty(newcomer);

  const after = board.open();
  assert.deepEqual(listLeaders(after.slice(0, 4)), ['Newcomer', '', 'Oldest', '']);
  assert.deepEqual(listLeaders(before.slice(0, 3)), ['', 'Oldest', '']);
  board.pressManagement(newcomer, 4);
  assert.equal(board.Parties.currentParty(newcomer), null, "the new party disbands in the lobby");
  assert.deepEqual(listLeaders(board.open().slice(0, 3)), ['', 'Oldest', '']);
  assert.equal(board.Parties.currentParty(oldest), oldParty);
});

for (const ending of ['last player leaves', 'last player logs out', 'raid fails']) {
  test(`party list frees the raid row when the ${ending}`, (t) => {
    const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
    const Retrieval = require('../plugins/minigames/toa/Retrieval.TombsOfAmascut');
    const board = partyListFixture(t);
    const older = boardPlayer('Older');
    const raider = partyListRaider('Raider');
    const teammate = partyListRaider('Teammate');
    board.makeParty(older);
    const party = board.makeParty(raider);
    party.addPlayer(teammate);
    const raid = board.start(raider);

    // With a logged-out teammate still in the lobby party, the final departure cannot free
    // the slot through LobbyParty.leave's empty-party path.
    raid.onAreaLeave(teammate, true);
    assert.deepEqual(raid.players, [raider]);
    assert.equal(raid.over, false);
    const during = board.open();
    if (ending === 'last player leaves') {
      raid.onAreaLeave(raider, false);
    } else if (ending === 'last player logs out') {
      raid.onAreaLeave(raider, true);
    } else {
      // Item retrieval and the delayed movement after defeat are outside the list fixture.
      t.mock.method(Retrieval, 'storeLost', () => 0);
      t.mock.method(Shared, 'fadeMove', () => {});
      raid.fail();
    }
    assert.equal(raid.over, true);
    assert.equal(party.raid, null);
    assert.ok(party.players.includes(teammate), 'the lobby party did not empty');
    assert.deepEqual(listLeaders(board.open().slice(0, 3)), ['Older', '', '']);
    assert.deepEqual(listLeaders(during.slice(0, 3)), ['', 'Older', '']);
  });
}

test('party list capacity counts a party in its raid', (t) => {
  const board = partyListFixture(t);
  const raider = boardPlayer('Raider');
  board.makeParty(raider);
  const raid = board.start(raider);
  for (let i = 0; i < 44; i++) assert.ok(board.makeParty(boardPlayer(`Leader${i}`)));
  const newcomer = boardPlayer('Newcomer');
  assert.equal(board.makeParty(newcomer) === null, true, '45 occupied slots refuse a new party');
  assert.match(newcomer.messages[0], /^The list of lobby parties is currently full\./);
  raid.dispose();
  assert.ok(board.makeParty(newcomer), 'disposing a raid frees room to recruit');
});

test('party panel sends preset flags to each viewer and refuses a member’s preset click', (t) => {
  const { board, party, lead, ann, applicant, blocked, observer } = partyOrderFixture(t);
  for (const viewer of [lead, ann, applicant, blocked, observer]) {
    board.viewParty(viewer, party);
    assert.ok(viewer.sent.some(([name, widget, first, last, flags]) =>
      name === 'sendInterfaceFlagsRange' && widget === ((774 << 16) | 98) && first === 0 && last === 5 && flags === 6),
      `${viewer.name} receives the preset events`);
  }
  ann.sent.length = 0;
  board.pressPreset(ann, 0);
  assert.deepEqual(ann.sent, []);
  assert.equal(board.prompts.has(ann), false);
});

test('the Tombs of Amascut tell Grouping at startup that a raid takes 8', () => {
  const board = partyBoard();
  assert.equal(board.startup.length, 1, 'one startup hook');
  board.startup[0]({});
  assert.deepEqual(board.emitted, [['grouping:activity', { name: 'Tombs of Amascut', maxSize: 8 }]]);
});

test("a group leader's new party takes in the group members in the lobby; the others are told how to follow", () => {
  const leader = boardPlayer('Leader');
  const near = boardPlayer('Near');
  const applying = boardPlayer('Applying');
  const away = boardPlayer('Away', IN_NECROPOLIS);
  const busy = boardPlayer('Busy');
  const offline = Object.assign(boardPlayer('Offline'), { online: false });
  const stranger = boardPlayer('Stranger');
  const board = partyBoard([[leader, near, applying, away, busy, offline]]);
  const { Parties } = board;
  const other = Parties.createParty(stranger);
  other.addPlayer(busy);
  other.apply(applying);
  try {
    const party = board.makeParty(leader);
    assert.deepEqual(party.players, [leader, near, applying], 'in the lobby, in no party, in the group order');
    assert.deepEqual(party.applicants, []);
    for (const member of [near, applying]) {
      assert.equal(Parties.currentParty(member), party);
      assert.ok(member.sent.some(([key, id, value]) => key === 'sendVarbit' && id === 14345 && value === 1), `${member.name}: PARTY_STATUS`);
      assert.ok(member.sent.some(([key, text]) => key === 'sendString' && text.startsWith('Leader<br>Near<br>Applying<br>-')), `${member.name}: overlay 773's names`);
      assert.deepEqual(member.messages, ['You have joined the party of Leader.']);
    }
    assert.equal(other.applicants.includes(applying), false, 'an application elsewhere is withdrawn, as on joining any party');
    assert.equal(Parties.stateOf(applying).applied, null);
    assert.deepEqual(away.messages, [GROUP_TOLD('Leader')], 'outside the lobby: told');
    assert.deepEqual(busy.messages, [GROUP_TOLD('Leader')], 'in another party: told');
    assert.deepEqual(other.players, [stranger, busy], 'and left in it');
    assert.equal(Parties.currentParty(busy), other);
    assert.deepEqual(leader.messages, [], 'the group fits');
    assert.deepEqual(stranger.messages, []);
  } finally {
    disbandAll(Parties);
  }
});

test("a group leader's party takes in at most 8; the leader hears the group is too big, the rest are told", () => {
  const group = Array.from({ length: 10 }, (_, i) => boardPlayer(i === 0 ? 'Leader' : `Member${i}`));
  const board = partyBoard([group]);
  try {
    const party = board.makeParty(group[0]);
    assert.deepEqual(party.players, group.slice(0, 8));
    assert.deepEqual(group[0].messages, ['Your group has 10 players; Tombs of Amascut takes at most 8.']);
    for (const member of group.slice(1, 8)) assert.deepEqual(member.messages, ['You have joined the party of Leader.']);
    for (const member of group.slice(8)) {
      assert.deepEqual(member.messages, [GROUP_TOLD('Leader')]);
      assert.equal(board.Parties.currentParty(member), null);
    }
  } finally {
    disbandAll(board.Parties);
  }
});

test("a group member applying to their group's party is accepted at once; declined or to a full party, they wait as before", () => {
  const leader = boardPlayer('Leader');
  const mate = boardPlayer('Mate', IN_NECROPOLIS);
  const declined = boardPlayer('Declined');
  const late = boardPlayer('Late');
  const board = partyBoard([[leader, mate, declined, late]]);
  const { Parties } = board;
  try {
    // Everyone but the leader is away when the party is made; Declined is then declined (blocked).
    declined.where = IN_NECROPOLIS;
    late.where = IN_NECROPOLIS;
    const party = board.makeParty(leader);
    assert.deepEqual(party.players, [leader]);
    party.blocked.push(declined);

    mate.where = IN_LOBBY;
    board.applyTo(mate, party);
    assert.deepEqual(party.players, [leader, mate], 'let straight in');
    assert.deepEqual(party.applicants, []);
    assert.equal(Parties.currentParty(mate), party);
    assert.deepEqual(mate.messages, [GROUP_TOLD('Leader'), 'You have applied to join the party of Leader.',
      'Your application to the party of Leader has been accepted.']);
    assert.deepEqual(leader.messages, ['You have accepted Mate into your party.'], "as the leader's Accept");

    declined.where = IN_LOBBY;
    board.applyTo(declined, party);
    assert.equal(declined.statements, 1, '"You have been declined by this party."');
    assert.deepEqual(party.players, [leader, mate]);
    // Even from a panel drawn before the decline, a declined member only applies.
    Parties.stateOf(declined).viewingValue = 0;
    board.pressMemberOption(declined);
    assert.deepEqual(party.players, [leader, mate], 'still declined');
    assert.deepEqual(party.applicants, [declined]);

    for (let i = 0; i < 6; i++) party.addPlayer(boardPlayer(`Filler${i}`));
    leader.messages.length = 0;
    late.where = IN_LOBBY;
    board.applyTo(late, party);
    assert.equal(party.players.length, 8);
    assert.equal(party.players.includes(late), false, 'a full party: waits in the applicants');
    assert.deepEqual(party.applicants, [declined, late]);
    assert.deepEqual(leader.messages, [], 'no "Your party is full."');
  } finally {
    disbandAll(Parties);
  }
});

test('without a group, or a group of which they are not the leader, the board is as before', () => {
  for (const grouping of [true, false]) {
    const solo = boardPlayer('Solo');
    const stranger = boardPlayer('Stranger');
    const groupLeader = boardPlayer('GroupLeader');
    const member = boardPlayer('Member');
    const other = boardPlayer('Other');
    const board = partyBoard([[groupLeader, member, other]], { grouping });
    const { Parties } = board;
    try {
      const party = board.makeParty(solo);
      assert.deepEqual(party.players, [solo]);
      board.applyTo(stranger, party);
      assert.deepEqual(party.players, [solo], 'applying waits for the leader');
      assert.deepEqual(party.applicants, [stranger]);
      assert.deepEqual(stranger.messages, ['You have applied to join the party of Solo.']);
      assert.deepEqual(solo.messages, []);

      const memberParty = board.makeParty(member);
      assert.deepEqual(memberParty.players, [member], "a member's party doesn't take the group in");
      board.applyTo(stranger, memberParty);
      assert.deepEqual(memberParty.applicants, [stranger], 'nor lets a stranger in');
      for (const player of [groupLeader, member, other]) assert.deepEqual(player.messages, []);
    } finally {
      disbandAll(Parties);
    }
  }
});

test('struct reads decode the struct archive once, so the first party (44 invocation structs) does not stall', () => {
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const { CacheIndexDat2 } = require('../dist/game/cache/codec/rs/cache/CacheIndex');
  CachePipeline.initialize();
  CacheDefinitions.structArchive = undefined;
  CacheDefinitions.structParams.clear();
  const fromStore = CacheIndexDat2.fromStore;
  let reads = 0;
  CacheIndexDat2.fromStore = (...args) => { reads++; return fromStore.apply(CacheIndexDat2, args); };
  try {
    for (const id of [417, 418, 419, 420, 2971]) CacheDefinitions.getStructParams(id);
  } finally {
    CacheIndexDat2.fromStore = fromStore;
  }
  assert.equal(reads, 1, 'one decode for every struct');
  assert.equal(CacheDefinitions.getStructParams(2971).get(1160), 'Insanity');
});

test('raid scaling rounds hitpoints as the Wiki DPS calculator does; Zebak matches the checkpoints', () => {
  const { Raid } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const scaled = (base, raidLevel, size) => {
    const raid = Object.assign(Object.create(Raid.prototype), { settings: { raidLevel }, original: { size } });
    let hp = 0;
    raid.scale({ getDefinition: () => ({ getHitpoints: () => base }), setMaxHitpoints: (v) => { hp = v; }, setHitpoints() {}, setRollFactor() {} }, 0);
    return hp;
  };
  assert.deepEqual([scaled(580, 0, 1), scaled(580, 150, 1), scaled(580, 300, 1), scaled(580, 150, 2)], [580, 930, 1280, 1760]);
  assert.equal(scaled(150, 100, 1), 210, 'to 5 between 100 and 300');
  assert.equal(scaled(48, 100, 1), 67, 'not rounded below 100');
});

test("Zebak (Wiki, captures): rocks wear down, the first roar breaks the jugs, clouds pay for moving, the barrage, enrage and his Defence floor", () => {
  CachePipeline.initialize();
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  let ZebakRoom = null;
  const register = Raid.registerRoom;
  Raid.registerRoom = (key, Room) => { if (key === 'CRONDIS_BOSS') ZebakRoom = Room; };
  const noop = () => {};
  require('../plugins/minigames/toa/Zebak.TombsOfAmascut')(new Proxy({ core: PluginManager.getCoreApi() }, { get: (t, k) => k in t ? t[k] : noop }));
  Raid.registerRoom = register;
  const { Location } = require('../dist/game/model/Location');
  const hits = new Map();
  const mob = (name, x, y, hp = 100) => ({
    name, hp, max: hp, loc: new Location(x, y, 0), transform: -1,
    getHitpoints() { return this.hp; }, setHitpoints(v) { this.hp = v; },
    getMaxHitpoints() { return this.max; }, getLocation() { return this.loc; },
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (list) => hits.set(name, (hits.get(name) ?? 0) + list.reduce((s, h) => s + h.getDamage(), 0)) }) }),
    setNpcTransformationId(id) { this.transform = id; },
    getPrayerActive: () => [],
    performGraphic: noop,
    getPacketSender() { const sender = new Proxy({}, { get: () => () => sender }); return sender; },
  });
  const room = Object.assign(Object.create(ZebakRoom.prototype), {
    boulders: [], jugs: new Set(), clouds: new Set(), queued: ['waves'], specialsDone: 2, lastPhase: false, attackSpeed: 7,
    raid: { damageFactor: () => 1 }, graphic: noop, push: noop, isSwimming: () => false, objectAt: () => null,
    later: (ticks, action) => action(), breakJug: (jug) => { jug.broken = true; },
  });
  room.challengePlayers = () => [player];
  const player = mob('player', 3930, 5408, 99);

  // Each roar wave takes 50 off every rock (Wiki); the first breaks every jug a tick later (223/00014 T+38).
  const rock = mob('rock', 3927, 5410, 150);
  const jug = mob('jug', 3935, 5410, 20);
  room.boulders = [rock];
  room.jugs = new Set([jug]);
  room.scream(true);
  room.scream(false);
  assert.equal(hits.get('rock'), 100);
  assert.equal(jug.broken, true);

  // A cloud loses 2 for each tile it moves.
  const cloud = mob('cloud', 3930, 5400, 30);
  cloud.getMovementQueue = () => ({ size: () => 1 });
  cloud.__toaCloud = { delay: 4, target: player, switchTicks: 5, last: new Location(3927, 5400, 0) };
  room.clouds = new Set([cloud]);
  room.tickClouds([player]);
  assert.equal(hits.get('cloud'), 6, 'three tiles moved');

  // The barrage (Wiki): 8-11 to those not praying Magic, healing him about two thirds of it.
  const zebak = mob('zebak', 3918, 5404, 1000);
  zebak.hp = 500;
  zebak.getCurrentDefinition = () => ({ getStats: () => [0, 0, 70] });
  let defence = 70;
  zebak.getDefenceLevel = () => defence;
  zebak.setDefenceLevel = (v) => { defence = v; };
  room.zebak = zebak;
  hits.delete('player');
  room.bloodBarrage([player]);
  assert.ok(hits.get('player') >= 8 && hits.get('player') <= 11, 'an 8-11 barrage');
  assert.ok(zebak.hp > 500 && zebak.hp < 500 + hits.get('player'), 'healed by less than it dealt');

  // His Defence drains to 50 at most; at 25% he enrages and a queued special is dropped.
  defence = 40;
  zebak.hp = 240;
  room.checkPhases();
  assert.equal(defence, 50);
  assert.equal(room.lastPhase, true);
  assert.deepEqual(room.queued, []);
  assert.equal(zebak.transform, 11732, 'TOA_ZEBAK_ENRAGED');
  assert.equal(room.attackSpeed, 4);
});

function toaApi(events = []) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => events.push({ name, ...event }) });
  return Shared;
}

function playerStub(name = 'a') {
  const attributes = new Map();
  const empty = { contains: () => false, getValidItems: () => [] };
  const messages = [];
  const varbits = new Map();
  return {
    name, messages, varbits,
    getUsername: () => name,
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => empty, getEquipment: () => empty, getBank: () => empty,
    sendMessage: (message) => messages.push(message),
    getPacketSender: () => ({ sendVarbit: (id, value) => varbits.set(id, value) }),
  };
}

test('the common table follows the Wiki: 27 entries, its divisors, the cache of runes always one', () => {
  toaApi();
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const { commonTable, uniqueTable } = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  const table = commonTable(I);
  assert.equal(table.length, 27);
  const divisor = (id) => table.find(([entry]) => entry === id)[1];
  assert.equal(divisor(I.MAHOGANY_LOGS), 180);
  assert.equal(divisor(I.TOADFLAX_SEED), 2000);
  assert.equal(divisor(I.RANARR_SEED), 2500);
  assert.equal(divisor(I.TORSTOL_SEED), 3200);
  assert.equal(divisor(I.SNAPDRAGON_SEED), 3200);
  assert.equal(divisor(I.CACHE_OF_RUNES), 0);
  // The Wiki's table of chances, as weights: 24 up to 300, 22 at 350, 19 at 400, 18 at 450, 16.5 at 500.
  const weights = (level) => {
    const rows = uniqueTable(I, level);
    return { total: rows.reduce((sum, row) => sum + row.weight, 0), fang: rows.find((row) => row.id === I.OSMUMTENS_FANG).weight, light: rows.find((row) => row.id === I.LIGHTBEARER).weight };
  };
  assert.deepEqual(weights(150), { total: 24, fang: 7, light: 7 });
  assert.deepEqual(weights(350), { total: 22, fang: 6, light: 6 });
  assert.deepEqual(weights(400), { total: 19, fang: 4, light: 5 });
  assert.deepEqual(weights(450), { total: 18, fang: 4, light: 4 });
  assert.deepEqual(weights(500), { total: 16.5, fang: 3, light: 3.5 });
  assert.deepEqual(weights(600), weights(500), 'held past 500');
  assert.equal(weights(325).fang, 6.5, 'between the Wiki checkpoints');
});

test('challenge rewards (Wiki): the kit at 350, the ornament kit at 425, remnants need the path at 4, one per raid, phalanx at 500', () => {
  toaApi();
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const Rewards = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  const roll = (raidLevel, invocations, pathLevels = [0, 0, 0, 0], totalDeaths = 0) => {
    const player = playerStub();
    Rewards.rollRaidLoot({ players: [player], raidLevel, totalDeaths, lootPoints: () => 0, pathLevels, settings: { isActive: (key) => invocations.includes(key) } });
    return Rewards.lootOf(player).map((entry) => entry.id);
  };
  assert.ok(!roll(349, []).includes(I.MASORI_CRAFTING_KIT));
  assert.ok(roll(350, []).includes(I.MASORI_CRAFTING_KIT));
  assert.ok(!roll(424, []).includes(I.MENAPHITE_ORNAMENT_KIT));
  assert.ok(roll(425, []).includes(I.MENAPHITE_ORNAMENT_KIT));
  assert.ok(roll(500, []).includes(I.CURSED_PHALANX));
  assert.ok(!roll(500, [], [0, 0, 0, 0], 1).includes(I.CURSED_PHALANX), 'any death in the party loses them');
  const akkha = ['DOUBLE_TROUBLE', 'KEEP_BACK', 'STAY_VIGILANT', 'FEELING_SPECIAL'];
  const zebak = ['NOT_JUST_A_HEAD', 'ARTERIAL_SPRAY', 'BLOOD_THINNERS', 'UPSET_STOMACH'];
  const wardens = ['ANCIENT_HASTE', 'ACCELERATION', 'PENETRATION', 'OVERCLOCKED', 'OVERCLOCKED_2', 'INSANITY'];
  const het = [0, 0, 4, 0]; // Shared.PATHS' order: Apmeken, Scabaras, Het, Crondis
  assert.ok(!roll(450, akkha).includes(I.REMNANT_OF_AKKHA), 'the path must be at level 4');
  assert.ok(roll(450, akkha, het).includes(I.REMNANT_OF_AKKHA));
  assert.ok(roll(450, wardens).includes(I.ANCIENT_REMNANT), 'the Wardens need only their invocations');
  const both = roll(450, [...akkha, ...zebak], [0, 0, 4, 4]);
  assert.ok(both.includes(I.REMNANT_OF_AKKHA) && !both.includes(I.REMNANT_OF_ZEBAK), 'one a raid, Akkha first (Mod Ash)');
});

test("invocations: the Wiki's levels from the cache structs, its time penalties, its modes", () => {
  const { CachePipeline } = require('../dist/game/cache/CachePipeline');
  CachePipeline.initialize();
  const Shared = toaApi();
  const { definitions, byKey, InvocationSettings } = require('../plugins/minigames/toa/Invocations.TombsOfAmascut');
  assert.equal(definitions().length, 44);
  const wiki = {
    TRY_AGAIN: 5, PERSISTENCE: 10, SOFTCORE_RUN: 15, HARDCORE_RUN: 25, WALK_FOR_IT: 10, JOG_FOR_IT: 15, RUN_FOR_IT: 20, SPRINT_FOR_IT: 25,
    NEED_SOME_HELP: 15, NEED_LESS_HELP: 25, NO_HELP_NEEDED: 40, WALK_THE_PATH: 50, PATHSEEKER: 15, PATHFINDER: 40, PATHMASTER: 50,
    QUIET_PRAYERS: 20, DEADLY_PRAYERS: 20, ON_A_DIET: 15, DEHYDRATION: 30, OVERLY_DRAINING: 15, LIVELY_LARVAE: 5, MORE_OVERLORDS: 15,
    BLOWING_MUD: 10, MEDIC: 15, AERIAL_ASSAULT: 10, NOT_JUST_A_HEAD: 15, ARTERIAL_SPRAY: 10, BLOOD_THINNERS: 5, UPSET_STOMACH: 15,
    DOUBLE_TROUBLE: 20, KEEP_BACK: 10, STAY_VIGILANT: 15, FEELING_SPECIAL: 20, MIND_THE_GAP: 10, GOTTA_HAVE_FAITH: 10, JUNGLE_JAPES: 5,
    SHAKING_THINGS_UP: 10, BOULDERDASH: 10, ANCIENT_HASTE: 10, ACCELERATION: 10, PENETRATION: 10, OVERCLOCKED: 10, OVERCLOCKED_2: 10, INSANITY: 50,
  };
  for (const [key, level] of Object.entries(wiki)) assert.equal(byKey(key).level, level, key);
  const penalty = (key) => {
    const settings = new InvocationSettings();
    settings.set(key, true);
    return settings.timePenalty();
  };
  assert.deepEqual(['WALK_FOR_IT', 'JOG_FOR_IT', 'RUN_FOR_IT', 'SPRINT_FOR_IT'].map(penalty), [20, 30, 40, 50]);
  assert.deepEqual([149, 150, 299, 300].map(Shared.modeName), ['Entry', 'Normal', 'Normal', 'Expert']);
});

test('combat achievements: a party failure names who, a personal one says You, each once, and tasks finish only in their mode', () => {
  const events = [];
  const Shared = toaApi(events);
  // Combat Achievements sends the failure line ("combat-achievements:failed"), as with its settings on.
  Shared.bind({ core: Shared.api().core, emitCustomEvent: (name, event) => {
    events.push({ name, ...event });
    if (name === 'combat-achievements:failed') event.player.sendMessage(`You have failed <col=0cc919>${event.task}</col>: ${event.reason}`);
  } });
  const CA = require('../plugins/minigames/toa/CombatAchievements.TombsOfAmascut');
  const a = playerStub('a');
  const b = playerStub('b');
  const members = new Map([[a, { failedTasks: new Set(), earnedTasks: new Set() }], [b, { failedTasks: new Set(), earnedTasks: new Set() }]]);
  const raid = { players: [a, b], failedTasks: new Set(), raidLevel: 150, member: (player) => members.get(player) };
  CA.failed(raid, 'Perfect Crondis', 'a lost water from their container.');
  CA.failed(raid, 'Perfect Crondis', 'a lost water again.');
  assert.deepEqual(a.messages, ['You have failed <col=0cc919>Perfect Crondis</col>: a lost water from their container.']);
  assert.equal(b.messages.length, 1);
  CA.failed(raid, 'Dropped the ball', 'You dropped an orb.', a);
  assert.equal(a.messages.length, 2);
  assert.equal(b.messages.length, 1);
  assert.equal(CA.live(raid, 'Dropped the ball', a), false);
  assert.equal(CA.live(raid, 'Dropped the ball', b), true);
  const finished = () => events.filter((e) => e.name === 'combat-achievements:complete').map((e) => [e.player, e.task]);
  CA.completed(raid, 'Dropped the ball');
  assert.deepEqual(finished(), [[b, 'Dropped the ball']]);
  CA.completed(raid, 'Perfect Crondis');
  assert.equal(finished().length, 1, 'failed for the party');
  CA.completed(raid, "Rockin' around the croc", [a]);
  assert.equal(finished().length, 1, 'an Expert task at raid level 150');
});

test('the composites need both tasks in one run, Insanity at Expert', () => {
  const events = [];
  toaApi(events);
  const CA = require('../plugins/minigames/toa/CombatAchievements.TombsOfAmascut');
  const a = playerStub('a');
  const members = new Map([[a, { failedTasks: new Set(), earnedTasks: new Set() }]]);
  const raid = { players: [a], failedTasks: new Set(), raidLevel: 300, member: (player) => members.get(player) };
  const tasks = () => events.filter((e) => e.name === 'combat-achievements:complete').map((e) => e.task);
  CA.completed(raid, 'Perfect Scabaras');
  assert.ok(!tasks().includes('Perfection of Scabaras'));
  CA.completed(raid, 'Perfect Kephri');
  assert.ok(tasks().includes('Perfection of Scabaras'));
  CA.completed(raid, 'Perfect Wardens');
  assert.ok(tasks().includes('Insanity'));
});

test("path levels go to each path's own varbit, and the HUD names its current path as the capture does", () => {
  const Shared = toaApi();
  const byKey = (key) => Shared.PATHS.find((path) => path.key === key);
  assert.deepEqual(['SCABARAS', 'HET', 'APMEKEN', 'CRONDIS'].map((key) => byKey(key).hud), [1, 2, 3, 4]);
  assert.deepEqual(['CRONDIS', 'SCABARAS', 'HET', 'APMEKEN'].map((key) => byKey(key).levelVarbit), [14376, 14377, 14378, 14379]);
});

test('Walk the Path raises two paths, then one and one, and says so as the boss dies', () => {
  toaApi();
  const { Raid } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const lines = [];
  const raid = Object.assign(Object.create(Raid.prototype), {
    settings: { isActive: (key) => key === 'WALK_THE_PATH' }, pathsCompleted: [], pathLevels: [0, 0, 0, 0],
    broadcast: (line) => lines.push(line), sendPathLevels: () => {},
  });
  raid.completePath('CRONDIS');
  assert.equal(lines.length, 2);
  assert.equal(raid.pathLevels.reduce((sum, level) => sum + level, 0), 2);
  assert.equal(raid.pathLevels[3], 0, 'never the finished path');
  raid.completePath('CRONDIS');
  assert.equal(lines.length, 2, 'once a path');
  raid.completePath('HET');
  raid.completePath('APMEKEN');
  raid.completePath('SCABARAS');
  assert.equal(raid.pathLevels.reduce((sum, level) => sum + level, 0), 4);
});

test('the unique chance follows the Wiki worked example', () => {
  toaApi();
  const { uniqueChancePercent } = require('../plugins/minigames/toa/Loot.TombsOfAmascut');
  assert.equal(uniqueChancePercent(37000, 400).toFixed(2), '10.00', 'the Wiki: 1% per 3,700 points at raid level 400');
  assert.equal(uniqueChancePercent(64000, 150), 64000 / (10500 - 3000), 'capped by points');
});

test("titles: the Wiki's conditions in the varbits' order, The Leech never for the top damager", () => {
  toaApi();
  const { TITLES } = require('../plugins/minigames/toa/Summary.TombsOfAmascut');
  assert.equal(TITLES.length, 18);
  const member = (over) => ({ damageDone: 0, damageTaken: 0, deaths: 0, tallies: {}, roomScores: [], loadoutValue: 0, ...over });
  const leech = TITLES[2];
  const low = member({ damageDone: 10, roomScores: [1, 1, 1, 1, 1] });
  const high = member({ damageDone: 99, roomScores: [9, 9, 9, 9, 9] });
  assert.equal(leech.earned(low, [low, high]), true);
  assert.equal(leech.earned(high, [low, high]), false);
  const swimmer = TITLES[0];
  assert.equal(swimmer.earned(member({ tallies: { swimTicks: 50 } }), []), true);
  assert.equal(swimmer.earned(member({ tallies: { swimTicks: 49 } }), []), false);
  assert.equal(TITLES[8].earned(member({ tallies: { orbsDropped: 21 } }), []), true, 'The Baller: more than 20');
  assert.equal(TITLES[8].earned(member({ tallies: { orbsDropped: 20 } }), []), false);
});

test("the escape crystal is the raids' one (tob_teleport), not the Gauntlet's", () => {
  CachePipeline.initialize();
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const Shared = toaApi();
  const crystal = CacheDefinitions.getItem(Shared.escapeCrystalId());
  assert.equal(crystal.name, 'Escape crystal');
  // Played over the MCP: with 25961 (gauntlet_escape_crystal, only "Activate") none of these fired.
  assert.deepEqual(crystal.inventoryActions.slice(0, 4), ['Teleport', 'Wear', 'Auto-afk', 'Configure']);
});

/** Registers a unit against a recording api: every hook call is kept by name. */
function recordingApi() {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const calls = [];
  const core = PluginManager.getCoreApi();
  const api = new Proxy({}, {
    get: (_, name) => (name === 'core' ? core : (...args) => { calls.push({ name, args }); }),
  });
  return { api, calls };
}

test("the escape crystal fires on every damage, direct hits included, and its Auto-afk check doesn't throw", () => {
  const Shared = toaApi();
  const Crystal = require('../plugins/minigames/toa/EscapeCrystal.TombsOfAmascut');
  const { api, calls } = recordingApi();
  Crystal(api);
  // Shared.damage queues raw HitDamage and never reaches the hit-modify hook (Zebak's blood barrage).
  assert.ok(calls.some((call) => call.name === 'onCustomEvent' && call.args[0] === 'combat:damage-apply'));
  assert.ok(!calls.some((call) => call.name === 'onPlayerHitModify'));
  assert.ok(!calls.some((call) => call.name === 'onItemAction' && call.args[1]?.Configure), "Configure is the crystal's own (the Theatre's unit)");
  toaApi();
  const player = playerStub('afk');
  const armed = { afk: true, delay: 30, ring: false, teammates: false };
  player.getInventory = () => ({ contains: (id) => id === Shared.escapeCrystalId() });
  // MovementQueue's isMoving is a boolean; isMovings() is the method.
  player.getMovementQueue = () => ({ isMoving: false, isMovings: () => false });
  player.__toaLoginCycle = Shared.cycle();
  assert.equal(Crystal.afkFires(player, armed), true, 'just logged in: fires at once');
  assert.equal(Crystal.afkFires(player, { ...armed, afk: false }), false, 'not armed');
  player.getMovementQueue = () => ({ isMoving: true, isMovings: () => true });
  assert.equal(Crystal.afkFires(player, armed), false, 'never while moving');
});

test("one crystal configuration serves both raids, and the Theatre's unit leaves the tombs' uses alone", () => {
  const TobCrystal = require('../plugins/minigames/tob/EscapeCrystal.TheatreOfBlood');
  const player = playerStub('both');
  player.getLocation = () => ({ getX: () => 3550, getY: () => 5161, getZ: () => 0 });
  player.setAttribute(TobCrystal.ATTR.AFK, true);
  player.setAttribute(TobCrystal.ATTR.DELAY, 2);
  player.setAttribute(TobCrystal.ATTR.TEAMMATES, true);
  const request = { player, afk: false, delay: 30, ring: false, teammates: false };
  TobCrystal.settingsOf(request);
  assert.deepEqual([request.afk, request.delay, request.ring, request.teammates], [true, 2, false, true]);
  // Played over the MCP after main's Theatre crystal arrived: Auto-afk armed at 2 seconds there was
  // invisible here, and its crystal-on-player claimed every use with "...in the Theatre of Blood".
  const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');
  const event = { player, target: playerStub('mate'), itemId: ItemIdentifiers.ESCAPE_CRYSTAL_2 };
  TobCrystal.useOnPlayer(event);
  assert.notEqual(event.handled, true);
  assert.deepEqual(player.messages, []);
});

test('leaving the raid mid-entomb lets the player walk again', () => {
  toaApi();
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const rooms = new Map();
  const register = Raid.registerRoom;
  Raid.registerRoom = (key, RoomClass) => rooms.set(key, RoomClass);
  try {
    require('../plugins/minigames/toa/Wardens.TombsOfAmascut')(recordingApi().api);
  } finally {
    Raid.registerRoom = register;
  }
  toaApi();
  let blocked = true;
  const player = { getMovementQueue: () => ({ setBlockMovement: (value) => { blocked = value; } }), performAnimation: () => {} };
  const room = { stoned: new Map([[player, 999999]]) };
  rooms.get('WARDENS_P1').prototype.onPlayerLeave.call(room, player);
  assert.equal(blocked, false);
  assert.equal(room.stoned.size, 0);
  assert.equal(typeof Raid.Room.prototype.onPlayerLeave, 'function', 'every room has the hook Raid.leave calls');
});

test("the raid's supplies can't be banked, through the deposit pot or anywhere", () => {
  toaApi();
  const Nexus = require('../plugins/minigames/toa/Nexus.TombsOfAmascut');
  const { api, calls } = recordingApi();
  Nexus(api);
  toaApi();
  const refuse = calls.find((call) => call.name === 'onCanBankItem').args[0];
  const { ItemIdentifiers: I } = require('../dist/util/ItemIdentifiers');
  const ask = (id) => {
    const event = { player: playerStub('bank'), item: { getId: () => id }, allow: null };
    refuse(event);
    return event;
  };
  const nectar = ask(I.NECTAR_4_);
  assert.equal(nectar.allow, false);
  assert.deepEqual(nectar.player.messages, ['A magical force prevents you from banking this item!']);
  assert.equal(ask(I.COINS).allow, null, 'everything else banks as normal');
});

test('the escape crystal never fires on a killing hit, and nothing lands between firing and the move out', () => {
  const Shared = toaApi();
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Crystal = require('../plugins/minigames/toa/EscapeCrystal.TombsOfAmascut');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { Mobile } = require('../dist/game/entity/impl/Mobile');
  const { HitDamage } = require('../dist/game/content/combat/hit/HitDamage');
  const { HitMask } = require('../dist/game/content/combat/hit/HitMask');
  const { Location } = require('../dist/game/model/Location');
  const { Item } = PluginManager.getCoreApi();
  // The settings request goes through the real dispatcher here, as on the server.
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => PluginManager.emitCustomEvent(name, event) });
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new Location(3550, 5161, 0)); // the Nexus, in the tombs
  player.setUsername('toacrystal');
  player.getInventory().setItem(0, new Item(Shared.escapeCrystalId(), 1));
  player.lastInputCycle = Shared.cycle() - 100; // idle a minute, past the 2 seconds
  const left = [];
  const raid = { member: () => ({ ghost: false }), players: [player], leave: (who, options) => left.push(options) };
  const raidOf = Raid.raidOf;
  Raid.raidOf = (who) => (who === player && left.length === 0 ? raid : null);
  PluginManager.customEventHooks.delete('combat:damage-apply');
  PluginManager.customEventHooks.delete('escape-crystal:settings');
  const api = PluginManager.createApi('ToaCrystalTest');
  api.onCustomEvent('combat:damage-apply', Crystal.damageApplied);
  api.onCustomEvent('escape-crystal:settings', (request) => Object.assign(request, { afk: true, delay: 2 }));
  try {
    // 5 HP and a 10: the hit kills in the raid, safely; the crystal stays and the player stays a member.
    player.setHitpoints(5);
    const lethal = new HitDamage(10, HitMask.RED);
    Mobile.prototype.decrementHealth.call(player, lethal);
    assert.equal(left.length, 0, 'no escape on the killing hit');
    assert.equal(player.getInventory().contains(Shared.escapeCrystalId()), true, 'the crystal kept');
    assert.equal(player.getHitpoints(), 0, 'the raid death goes ahead (overkill clamped to 5)');
    // A survivable hit fires it; a hit queued behind it, before the move out, lands as nothing.
    player.isDying = false;
    player.setHitpoints(50);
    Mobile.prototype.decrementHealth.call(player, new HitDamage(3, HitMask.RED));
    assert.equal(left.length, 1, 'escaped');
    assert.equal(player.getInventory().contains(Shared.escapeCrystalId()), false, 'crystal used');
    player.__toaEscapedCycle = -1; // as on a later tick: the same-tick guard isn't what stops it
    const queued = new HitDamage(60, HitMask.RED);
    Mobile.prototype.decrementHealth.call(player, queued);
    assert.equal(queued.getDamage(), 0, 'nothing lands during the teleport');
    assert.equal(player.getHitpoints(), 47);
    left[0].arrived();
    const outside = new HitDamage(4, HitMask.RED);
    Mobile.prototype.decrementHealth.call(player, outside);
    assert.equal(outside.getDamage(), 4, 'out of the tombs, hits land again');
  } finally {
    Raid.raidOf = raidOf;
    PluginManager.customEventHooks.delete('combat:damage-apply');
    PluginManager.customEventHooks.delete('escape-crystal:settings');
  }
});

test('logging out in the Nexus with an inventory escape crystal ejects instead of rejoining the party', () => {
  CachePipeline.initialize();
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Location } = require('../dist/game/model/Location');
  const { Item, ItemIdentifiers: I } = PluginManager.getCoreApi();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const { api, calls } = recordingApi();
  require('../plugins/minigames/toa/Raid.TombsOfAmascut')(api);
  const login = calls.find((call) => call.name === 'onPlayerLogin').args[0];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = (name, index) => {
    const p = new Player(new PlayerSession(channel), new Location(3550, 5161, 0));
    p.setUsername(name);
    p.setIndex(index);
    p.setHitpoints(10);
    return p;
  };
  const leader = player('toaleader', 101);
  const member = player('toamember', 102);
  const party = Parties.createParty(leader);
  party.addPlayer(member);
  const raid = new State.Raid(party, leader);
  const room = new State.Room(raid, { key: 'MAIN_HALL', spawn: { x: 3550, y: 5161, z: 0 }, spread: 0 });
  raid.rooms.set(room.key, room);
  raid.roomKey = room.key;
  for (const p of [leader, member]) {
    raid.member(p).roomKey = room.key;
    raid.area.enter(p);
  }
  leader.getInventory().setItem(0, new Item(Shared.escapeCrystalId(), 1));
  leader.getInventory().setItem(1, new Item(I.COINS, 100));
  State.registerRaidItems(I.NECTAR_4_);
  leader.getInventory().setItem(2, new Item(I.NECTAR_4_, 1));
  let nextParty;
  try {
    // Without a crystal, the member can rejoin the surviving leader.
    raid.area.leave(member, true);
    login({ player: member });
    assert.equal(State.raidOf(member), raid);
    assert.equal(Parties.currentParty(member), party);
    // Area.leave is the logout dispatch used by Player.onLogout; the member stays in the raid.
    raid.area.leave(leader, true);
    assert.equal(leader.getInventory().contains(Shared.escapeCrystalId()), false);
    assert.equal(leader.getInventory().getAmount(I.COINS), 100);
    assert.equal(party.players.includes(leader), false);
    assert.equal(State.absentees.has(leader.getUsername()), false);
    assert.equal(party.leader, member);
    assert.equal(raid.leader, member);
    login({ player: leader });
    assert.equal(State.raidOf(leader), null);
    assert.equal(Parties.currentParty(leader), null);
    assert.equal(leader.getLocation().getX(), Shared.LOBBY_RETURN.x);
    assert.equal(leader.getLocation().getY(), Shared.LOBBY_RETURN.y);
    assert.equal(leader.getInventory().getAmount(I.COINS), 100);
    assert.equal(raid.players.includes(member), true);
    assert.equal(leader.getInventory().contains(I.NECTAR_4_), false);
    nextParty = Parties.createParty(leader);
    assert.equal(Parties.currentParty(leader), nextParty);
  } finally {
    nextParty?.disband();
    raid.dispose();
    party.disband();
  }
});

test('active encounter logout distinguishes a crystal eject from a death and rejoin', () => {
  CachePipeline.initialize();
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { Location } = require('../dist/game/model/Location');
  const { Item } = PluginManager.getCoreApi();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const { api, calls } = recordingApi();
  require('../plugins/minigames/toa/Raid.TombsOfAmascut')(api);
  const login = calls.find((call) => call.name === 'onPlayerLogin').args[0];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const makePlayer = (name, index) => {
    const p = new Player(new PlayerSession(channel), new Location(3550, 5161, 0));
    p.setUsername(name);
    p.setIndex(index);
    p.setHitpoints(10);
    return p;
  };
  for (const crystal of [false, true]) {
    const leader = makePlayer(`toaactiveleader${crystal}`, crystal ? 111 : 113);
    const member = makePlayer(`toaactivemember${crystal}`, crystal ? 112 : 114);
    const party = Parties.createParty(leader);
    party.addPlayer(member);
    const raid = new State.Raid(party, leader);
    const room = new State.Room(raid, { key: 'TEST', spawn: { x: 3550, y: 5161, z: 0 }, bounds: { minX: 3549, maxX: 3551, minY: 5160, maxY: 5162, z: 0 } });
    room.stage = State.STAGE.STARTED;
    let leaves = 0;
    room.onPlayerLeave = (p) => { if (p === member) leaves++; };
    raid.rooms.set(room.key, room);
    raid.roomKey = room.key;
    for (const p of [leader, member]) {
      raid.member(p).roomKey = room.key;
      raid.area.enter(p);
    }
    if (crystal) member.getInventory().setItem(0, new Item(Shared.escapeCrystalId(), 1));
    const memberState = raid.member(member);
    try {
      raid.area.leave(member, true);
      assert.equal(memberState.deaths, crystal ? 0 : 1);
      assert.equal(memberState.points, crystal ? 5000 : 4000);
      assert.equal(leaves, crystal ? 1 : 0);
      assert.equal(raid.players.includes(leader), true);
      if (crystal) {
        assert.equal(member.getInventory().contains(Shared.escapeCrystalId()), false);
        assert.equal(party.players.includes(member), false);
      }
      login({ player: member });
      assert.equal(State.raidOf(member), crystal ? null : raid);
      if (!crystal) assert.equal(raid.member(member).ghost, true);
      assert.equal(leaves, crystal ? 1 : 0);
    } finally {
      raid.dispose();
      party.disband();
    }
  }
  const solo = makePlayer('toasolocrystal', 115);
  const party = Parties.createParty(solo);
  const raid = new State.Raid(party, solo);
  const room = new State.Room(raid, { key: 'MAIN_HALL', spawn: { x: 3550, y: 5161, z: 0 } });
  raid.rooms.set(room.key, room);
  raid.roomKey = room.key;
  raid.member(solo).roomKey = room.key;
  raid.area.enter(solo);
  solo.getInventory().setItem(0, new Item(Shared.escapeCrystalId(), 1));
  try {
    raid.area.leave(solo, true);
    assert.equal(raid.over, true);
    assert.equal(party.raid, null);
    login({ player: solo });
    assert.equal(State.raidOf(solo), null);
    assert.equal(solo.getInventory().contains(Shared.escapeCrystalId()), false);
    assert.equal(solo.getLocation().getX(), Shared.LOBBY_RETURN.x);
    assert.equal(solo.getLocation().getY(), Shared.LOBBY_RETURN.y);
  } finally {
    raid.dispose();
    party.disband();
  }
});

function recordStatement(player) {
  player.getDialogueManager = () => ({
    startDialogues: (chain) => chain.getDialogues().get(0).send(player),
  });
}

function wardensReadyUp(t, size) {
  CachePipeline.initialize();
  const Shared = toaApi();
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const rooms = new Map();
  t.mock.method(Raid, 'registerRoom', (key, RoomClass) => rooms.set(key, RoomClass));
  t.mock.method(Raid, 'onRaidArea', () => {});
  const { api, calls } = recordingApi();
  require('../plugins/minigames/toa/Wardens.TombsOfAmascut')(api);
  const begin = calls.find(({ name, args }) => name === 'onNpcInteraction' && args[0] === 'Osmumten').args[1].Begin;
  let tick = 100;
  Shared.bind({ core: { ...api.core, World: { getProcessCycle: () => tick } } });

  const players = Array.from({ length: size }, (_, i) => boardPlayer(`Member${i + 1}`));
  for (const player of players) {
    player.sendMessage = (text) => player.sent.push(['game', text]);
    recordStatement(player);
  }
  const party = Parties.createParty(players[0]);
  for (const player of players.slice(1)) party.addPlayer(player);
  const raid = new Raid.Raid(party, players[0]);
  const room = new (rooms.get('WARDENS_P1'))(raid, Shared.ROOMS.WARDENS_P1);
  // The preceding paths and combat scenery are outside this fixture. Begin still runs the
  // registered interaction, real room start and timer, and statement packet calls.
  Object.assign(room, { ready: new Set(), readyDeadline: -1, wardens: { elidinis: {}, tumeken: {} } });
  raid.rooms.set(room.key, room);
  raid.roomKey = room.key;
  for (const player of players) raid.member(player).roomKey = room.key;
  t.after(() => {
    raid.dispose();
    party.disband();
    toaApi();
  });

  return {
    room, raid, players,
    click(player) { assert.equal(begin({ player }), true); },
    at(cycle) { tick = cycle; room.tick(); },
    results() {
      return players.map((player) => player.sent.splice(0).filter(([kind, , uid]) =>
        kind === 'game' || kind === 'sendTypedMessage' || (kind === 'sendString' && uid === (229 << 16 | 3))));
    },
  };
}

const WARDENS_START = ['game', 'Challenge started: The Wardens.'];
const WARDENS_BOX = 'The challenge will either begin once everyone else in your party is<br>ready or after 2 minutes have passed from the first ready up.';
const WARDENS_WAIT = 'The challenge will begin once everyone else in your party is ready.';
const readyCount = (count, total) => ['game', `${count}/${total} party members are now ready.`];
const readyStatement = (text) => [
  ['sendTypedMessage', 115, text.replaceAll('<br>', ' ')], // mesbox
  ['sendString', text, 229 << 16 | 3],
];

test('Osmumten Begin immediately starts a solo Wardens fight with only the start line', (t) => {
  const wardens = wardensReadyUp(t, 1);
  wardens.click(wardens.players[0]);
  assert.equal(wardens.room.isStarted(), true);
  assert.deepEqual(wardens.results(), [[WARDENS_START]]);
});

test('Wardens party ready-ups announce the count before the new member’s message box', (t) => {
  const wardens = wardensReadyUp(t, 3);
  const [first, second, last] = wardens.players;
  const expected = (i) => wardens.players.map((_, member) =>
    [readyCount(i + 1, 3), ...(member === i ? readyStatement(WARDENS_BOX) : [])]);
  wardens.click(first);
  assert.equal(wardens.room.isStarted(), false);
  const firstResult = wardens.results();

  wardens.click(second);
  assert.equal(wardens.room.isStarted(), false);
  const secondResult = wardens.results();

  wardens.click(first);
  assert.deepEqual([...wardens.room.ready], [first, second], 'Begin again preserves the ready set');
  assert.deepEqual(wardens.results(), [readyStatement(WARDENS_WAIT), [], []]);

  wardens.click(last);
  assert.equal(wardens.room.isStarted(), true);
  assert.deepEqual(wardens.results(), [[WARDENS_START], [WARDENS_START], [WARDENS_START]]);
  assert.deepEqual({ firstResult, secondResult }, { firstResult: expected(0), secondResult: expected(1) });
});

test('Wardens count uses current raid membership and only reaches the Wardens room', (t) => {
  const wardens = wardensReadyUp(t, 4);
  const [left, first, unready, elsewhere] = wardens.players;
  wardens.click(left);
  wardens.results();
  // The earlier readier has since left and the fourth member is still in the Nexus.
  wardens.raid.players = [first, unready, elsewhere];
  wardens.raid.member(elsewhere).roomKey = 'MAIN_HALL';
  wardens.click(first);
  assert.equal(wardens.room.isStarted(), false);
  assert.deepEqual(wardens.results(), [
    [], [readyCount(1, 3), ...readyStatement(WARDENS_BOX)], [readyCount(1, 3)], [],
  ]);
});

test('repeating Osmumten Begin starts the Wardens when the unready member has left', (t) => {
  const wardens = wardensReadyUp(t, 2);
  const [ready, unready] = wardens.players;
  wardens.click(ready);
  assert.equal(wardens.room.isStarted(), false);
  assert.deepEqual(wardens.results(), [[readyCount(1, 2), ...readyStatement(WARDENS_BOX)], [readyCount(1, 2)]]);

  // The raid's leave handler has removed the unready member from the roster.
  wardens.raid.players = wardens.raid.players.filter((player) => player !== unready);
  wardens.click(ready);
  assert.equal(wardens.room.isStarted(), true);
  assert.deepEqual(wardens.results(), [[WARDENS_START], []]);
});

test('the Wardens ready-up timer starts the fight 200 ticks after the first Begin', (t) => {
  const wardens = wardensReadyUp(t, 3);
  const [first, second] = wardens.players;
  wardens.click(first);
  wardens.at(150);
  wardens.click(second);
  wardens.click(first);
  wardens.results();
  wardens.at(299);
  assert.equal(wardens.room.isStarted(), false);
  assert.deepEqual(wardens.results(), [[], [], []]);
  wardens.at(300);
  assert.equal(wardens.room.isStarted(), true);
  assert.deepEqual(wardens.results(), [[WARDENS_START], [WARDENS_START], [WARDENS_START]]);
});

test('On a Diet refuses food, all but the corrupted shark (Wiki)', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const { onADiet } = require('../plugins/minigames/toa/Raid.TombsOfAmascut');
  const player = { getLocation: () => null, getAttribute: () => null, sendMessage() {} };
  const raid = { settings: { isActive: (key) => key === 'ON_A_DIET' }, tally() {}, member: () => ({ failedTasks: new Set() }), failedTasks: new Set(), players: [] };
  t.mock.method(Raid, 'raidOf', () => raid);
  t.mock.method(Shared, 'inTombs', () => true);
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const eats = (itemId) => { const event = { player, itemId, allow: true }; onADiet(event); return event.allow; };
  assert.equal(eats(CacheDefinitions.getObjId('shark')), false);
  assert.equal(eats(CacheDefinitions.getObjId('event_corrupted_shark')), true);
});
