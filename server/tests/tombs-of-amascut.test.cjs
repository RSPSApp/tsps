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
  const events = [];
  Shared.bind({
    core: { ...core, ItemOnGroundManager: { registerLocation: (player, item) => dropped.push([player.name, item.getId()]) } },
    emitCustomEvent: (name, event) => events.push({ name, ...event }),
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
  // Each drop is announced like live's: the untradeable line and the loot tracker's NPC entry.
  const lines = events.filter((event) => event.name === 'drops:received').map((event) => event.drops.map((drop) => drop.itemId));
  assert.deepEqual(lines, [[27308], [27219]]);
  assert.deepEqual(events.filter((event) => event.name === 'loot-tracker:add-npc')
    .map((event) => [event.npcId, ...event.items[0]]), [[11733, 27308, 1], [11733, 27219, 1]]);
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
  Shared.bind({ core: { ...api.core, World: { getProcessCycle: () => tick } }, emitCustomEvent: () => {} });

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

// ---------------------------------------------------------------------------------------------
// The raid's shared layer: what every room sends through it, and the party and chest boundaries.

const P6_VIEW_DISTANCE = 64;

/** A board player that can stand in a raid: hitpoints, a ghost's transformation, a view distance. */
function raidPlayer(name, { roomKey = 'SCABARAS_PUZZLE', hitpoints = 99 } = {}) {
  const player = boardPlayer(name);
  const distances = [];
  Object.assign(player, {
    roomKey,
    distances,
    getHitpoints: () => hitpoints,
    getInventory: () => ({ contains: () => false, getValidItems: () => [], getFreeSlots: () => 0, adds() {}, delete() {} }),
    getNpcTransformationId: () => -1,
    setNpcTransformationId() {},
    setUntargetable() {},
    setNpcViewDistance(distance) { distances.push(distance); },
    moveTo() {},
    resetAttributes() {},
    getAsPlayer() { return player; },
    isPlayer() { return true; },
    getArea: () => null,
    setArea() {},
    performGraphic() {},
    getCombat: () => ({ reset() {}, getHitQueue: () => ({ addPendingDamage() {} }) }),
    getSkillManager: () => ({ getMaxLevel: () => 99, getCombatLevel: () => 126 }),
  });
  return player;
}

/** A Raid with its members and rooms, off the real prototype and nothing else. */
function raidFixture(t, players, { def = { key: 'SCABARAS_PUZZLE', spawn: { x: 3575, y: 5280, z: 0 } } } = {}) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  CachePipeline.initialize();
  const events = [];
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => events.push({ name, ...event }) });
  const party = Parties.createParty(players[0]);
  for (const player of players.slice(1)) party.addPlayer(player);
  const raid = new State.Raid(party, players[0]);
  for (const player of players) raid.add(player);
  t.after(() => {
    // Every member's pending tasks go with the raid: a wipe's fade outlives the test that started it
    // otherwise, and runs its revival inside whatever test is on the queue five ticks later.
    for (const each of players) PluginManager.getCoreApi().TaskManager.cancelTasks(each);
    raid.dispose();
    party.disband();
  });
  const room = new State.Room(raid, def);
  raid.rooms.set(room.key, room);
  raid.roomKey = room.key;
  for (const player of players) raid.member(player).roomKey = room.key;
  return { raid, room, party, events, State, Shared };
}

test('a raid widens how far its NPCs are sent, and puts the distance back on leaving', (t) => {
  const player = raidPlayer('raider');
  const { raid } = raidFixture(t, [player]);
  raid.area.postEnter(player);
  assert.deepEqual(player.distances, [P6_VIEW_DISTANCE], 'Zebak is added at 41 tiles and its tail at 50: not the world 15');
  raid.area.postLeave(player, false);
  assert.deepEqual(player.distances, [P6_VIEW_DISTANCE, null], 'the world distance comes back');
});

test('a challenge start zeroes the room counters, marks the client busy and empties the boss bar', (t) => {
  const player = raidPlayer('starter');
  const { room, events, Shared, State } = raidFixture(t, [player]);
  const { TaskManager } = require('../dist/plugins/PluginManager').PluginManager.getCoreApi();
  player.sent.length = 0;
  room.start();
  const varbits = player.sent.filter(([key]) => key === 'sendVarbit').map(([, id, value]) => [id, value]);
  assert.deepEqual(varbits, [
    [Shared.VARBIT.DAMAGE_DONE_CURRENT, 0], [Shared.VARBIT.DAMAGE_TAKEN_CURRENT, 0], [Shared.VARBIT.BUSY, 1],
  ], 'both room counters and the busy flag, in live’s order');
  assert.ok(events.some((event) => event.name === 'boss-hud:reset' && event.player === player), 'hpbar_hud is emptied');
  TaskManager.process();
  TaskManager.process();
  assert.deepEqual(player.sent.filter(([key]) => key === 'sendVarbit').map(([, id, value]) => [id, value]).at(-1),
    [Shared.VARBIT.BUSY, 0], 'and busy clears a tick later');
  assert.equal(State.STAGE.STARTED, room.stage);
});

test('the challenge’s damage counters count from its own start, beside the raid’s totals', (t) => {
  const { raid, room, npc, player, sent, hooks, attack, land, Shared } = creditFixture(t, { hitpoints: 500 });
  const member = raid.member(player);
  // Live, Ba-Ba at 314: the room counter 0 -> 56 -> 58 while the total goes 815 -> 871 -> 873.
  member.damageDone = 815;
  member.damageTaken = 40;
  room.start();
  sent.length = 0;
  land(attack(56));
  land(attack(2));
  hooks.hit({ target: player, attacker: npc, hit: { getTotalDamage: () => 7 } });
  const values = (id) => sent.filter(([key, varbit]) => key === 'sendVarbit' && varbit === id).map(([, , value]) => value);
  assert.deepEqual(values(Shared.VARBIT.DAMAGE_DONE), [871, 873], 'the raid’s total keeps counting');
  assert.deepEqual(values(Shared.VARBIT.DAMAGE_DONE_CURRENT), [56, 58], 'the challenge’s counter starts from 0, not from the total');
  assert.deepEqual(values(Shared.VARBIT.DAMAGE_TAKEN), [47]);
  assert.deepEqual(values(Shared.VARBIT.DAMAGE_TAKEN_CURRENT), [7]);
});

test('the client’s raid clock (6580) holds at 0 until the first path, counts from it and keeps sending the frozen total', (t) => {
  const player = raidPlayer('clocker');
  const { raid, Shared } = raidFixture(t, [player]);
  const { PluginManager: PM } = require('../dist/plugins/PluginManager');
  let cycle = 70;
  Shared.bind({ core: { ...PM.getCoreApi(), World: { getProcessCycle: () => cycle } }, emitCustomEvent: () => {} });
  player.sent.length = 0;
  const clock = () => player.sent.filter(([key]) => key === 'sendClientScript').map(([, id, ...args]) => [id, ...args]);
  const kicked = () => player.sent.filter(([key, id]) => key === 'sendVarbit' && id === Shared.VARBIT.KICKED_FROM_RAID).map(([, , value]) => value);
  // Live: entered at 64, [0, true] from 70 to 80, the timer and 3211 at 84, the clock 4 at 88.
  raid.tickClock();
  assert.deepEqual(clock(), [[Shared.SCRIPT.HUD_TIMER, 0, 1]], 'held at 0, flag set, before the first path');
  assert.deepEqual(kicked(), [], 'TOA_KICKED_FROM_RAID waits for the timer, not the entry');
  cycle = 84;
  raid.startTimer();
  assert.deepEqual(kicked(), [1], '3211 goes to 1 as the timer starts');
  raid.startTimer();
  assert.equal(raid.startCycle, 84, 'and only the first path starts it');
  assert.deepEqual(kicked(), [1], 'once');
  cycle = 88;
  raid.tickClock();
  assert.deepEqual(clock().at(-1), [Shared.SCRIPT.HUD_TIMER, 4, 0], 'counting from the timer’s start, as live’s 4 at 88');
  // The completion freezes the clock on the same base: 3214 = 3298 - 84 in the capture.
  cycle = 129;
  raid.setCompletion();
  assert.equal(raid.totalTicks, 45, 'the total counts from the first path, not from the entry');
  raid.tickClock();
  assert.deepEqual(clock().at(-1), [Shared.SCRIPT.HUD_TIMER, 45, 1], 'the finished run’s total, frozen');
  // Live sends [3214, true] on every tick from 3298 to 3357: 55 sends, not one.
  cycle = 200;
  for (let i = 0; i < 3; i++) raid.tickClock();
  assert.deepEqual(clock().slice(-3), Array(3).fill([Shared.SCRIPT.HUD_TIMER, 45, 1]),
    'and it keeps sending on every tick until the party leaves, as live’s 55 sends do');
});

test('room and completion durations print whole seconds, as rev 243 does', (t) => {
  const player = raidPlayer('timer');
  const { room, Shared } = raidFixture(t, [player], { def: { key: 'SCABARAS_PUZZLE', puzzle: true, path: 'SCABARAS', spawn: { x: 3575, y: 5280, z: 0 } } });
  const hundredths = t.mock.method(Shared, 'formatTicksHundredths', () => {
    throw new Error('hundredths');
  });
  room.startCycle = 0;
  const { PluginManager: PM2 } = require('../dist/plugins/PluginManager');
  Shared.bind({ core: { ...PM2.getCoreApi(), World: { getProcessCycle: () => 120 } }, emitCustomEvent: () => {} });
  room.complete();
  assert.equal(hundredths.mock.callCount(), 0, 'no hundredths formatter is reached');
  assert.ok(player.messages.some((message) => message === 'Challenge complete: Path of Scabaras. Duration: <col=ef1020>1:12</col>. Total: <col=ef1020>1:12</col>'),
    'm:ss');
});

test('a coloured line is a client highlight tag, not a hard-coded colour id', () => {
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  assert.equal(Shared.highlight('gre', 'Your party beat it!'), '@mes_hl_gre@Your party beat it!');
  assert.equal(Shared.highlight('red'), '@mes_hl_red@');
});

test('each raid NPC gets live’s health bar, at the width its cache definition gives it', () => {
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const bars = new Map([
    ['HET_SEAL', { id: 10, width: 100 }], ['CRONDIS_PALM', { id: 11, width: 120 }],
    ['AKKHA_SHADOW', { id: 12, width: 70 }], ['KEPHRI_SHIELDED', { id: 13, width: 140 }],
    ['KEPHRI_OVERLORD', { id: 17, width: 60 }], ['AKKHA', { id: 19, width: 100 }],
    ['ZEBAK', { id: 20, width: 120 }], ['KEPHRI_ENRAGED', { id: 21, width: 140 }],
    ['WARDENS', { id: 36, width: 100 }], ['WARDENS_OBELISK', { id: 20, width: 120 }],
    ['WARDENS_ELIDINIS', { id: 38, width: 140 }], ['WARDENS_EXPOSED', { id: 21, width: 140 }],
  ]);
  for (const [key, bar] of bars) {
    assert.deepEqual(Shared.HEALTH_BAR[key], bar, key);
    let applied = null;
    Shared.setHealthBar({ setHealthBar: (value) => { applied = value; } }, Shared.HEALTH_BAR[key]);
    assert.deepEqual(applied, bar, `${key} is sent with its definition's width`);
  }
});

test("a clicked object's player turns to it, so the click is not left facing the walk", () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  Shared.bind({ core });
  const handlers = [];
  Shared.onObject({ onObjectInteraction: (handler) => handlers.push(handler) }, 'Continue', () => true);
  const faced = [];
  const player = {
    location: new core.Location(3582, 5278, 0),
    getLocation() { return this.location; },
    forcePositionToFace: (tile) => { faced.push([tile.getX(), tile.getY()]); return player; },
  };
  const tile = new core.Location(3582, 5279, 0);
  const object = { getLocation: () => tile };
  const event = { player, object, clickType: 2, definition: { getName: () => 'Continue', getInteractions: () => ['Continue'] } };
  handlers[0](event);
  assert.deepEqual(faced, [[3582, 5279]], 'the click turns the player to the object, not to its last walk step');
  assert.equal(event.handled, true);
  core.TaskManager.process();
  assert.deepEqual(faced, [[3582, 5279], [3582, 5279]], 'and once more on the next tick, the player still standing on the click’s tile');
  core.TaskManager.process();
  core.TaskManager.process();
  assert.equal(faced.length, 2, 'the turn is the click and the tick after it, and nothing more');
});

test("the funnel's turn is ToA's alone: no angle for a click it does not answer, nor for one that places the player", () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  Shared.bind({ core });
  const turned = [];
  const makePlayer = (x, y, z) => ({
    location: new core.Location(x, y, z),
    getLocation() { return this.location; },
    forcePositionToFace: (tile) => { turned.push([tile.getX(), tile.getY()]); return this; },
  });
  const barrier = { getLocation: () => new core.Location(3796, 5281, 0) };
  const click = (player, name = 'Exit') => ({
    player, object: barrier, clickType: 2,
    definition: { getName: () => name, getInteractions: () => [name] },
  });

  // The names are generic: another plugin's "Exit", outside the tombs, keeps its own visit.
  const decliners = [];
  Shared.onObject({ onObjectInteraction: (handler) => decliners.push(handler) }, 'Exit', () => false);
  const elsewhere = makePlayer(2827, 10064, 2);
  const theirs = click(elsewhere);
  decliners[0](theirs);
  assert.equal(turned.length, 0, 'no turn towards an object ToA does not own');
  assert.notEqual(theirs.handled, true, 'and the click is still the other handler’s');
  core.TaskManager.process();
  assert.equal(turned.length, 0, 'nor one a tick later');

  // A handler that places the player by hand - the barrier's own walk - keeps the facing it cleared.
  const crossers = [];
  Shared.onObject({ onObjectInteraction: (handler) => crossers.push(handler) }, 'Barrier', (event) => {
    event.player.location = new core.Location(3797, 5281, 0);
    event.player.setPositionToFace?.(null);
    return true;
  });
  const raider = makePlayer(3795, 5281, 0);
  crossers[0](click(raider, 'Barrier'));
  assert.equal(turned.length, 1, 'the click itself faces the barrier');
  core.TaskManager.process();
  assert.equal(turned.length, 1, 'a turn from the far tile would point back the way they crossed');
});

test("the Akkha arena's entry lands on the one tile live uses", () => {
  const { ROOMS } = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  assert.deepEqual({ ...ROOMS.HET_BOSS.spawn, spread: ROOMS.HET_BOSS.spread },
    { x: 3696, y: 5407, z: 1, spread: { x: 0, y: 0 } },
    'live teleports the party to (3696,5407) and nowhere else, so no spread moves them off it');
});

test('a positioned sound goes out at its tile, with the capture’s range and delay', () => {
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { PluginManager: PM3 } = require('../dist/plugins/PluginManager');
  Shared.bind({ core: PM3.getCoreApi() });
  const player = boardPlayer('listener');
  Shared.soundAt(player, 6561, { x: 3541, y: 5285, z: 0 }, { range: 5 });
  Shared.soundAt(player, 4459, { x: 3541, y: 5285, z: 0 }, { range: 3, delay: 155 });
  const sent = player.sent.filter(([key]) => key === 'sendAreaSound');
  assert.deepEqual(sent, [
    ['sendAreaSound', 6561, 3541, 5285, 0, 1, 0, 5],
    ['sendAreaSound', 4459, 3541, 5285, 0, 1, 155, 3],
  ]);
  const other = boardPlayer('other');
  Shared.areaSound({ players: [player, other] }, 6561, { x: 3541, y: 5285, z: 0 }, { range: 5 });
  assert.equal(other.sent.filter(([key]) => key === 'sendAreaSound').length, 1, 'the whole party hears it');
});

test('a projectile can start part-way along its tile, as live’s progress field does', () => {
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const sent = [];
  class FakeProjectile {
    constructor(...args) { this.args = args; }
    withAngle(angle) { this.angle = angle; return this; }
    withProgress(progress) { this.progress = progress; return this; }
    sendProjectile() { sent.push(this); }
  }
  FakeProjectile.centreOf = (entity) => entity.getLocation();
  const { PluginManager: PM4 } = require('../dist/plugins/PluginManager');
  Shared.bind({ core: { ...PM4.getCoreApi(), Projectile: FakeProjectile } });
  const from = { getLocation: () => ({ getX: () => 3544, getY: () => 5408, getZ: () => 0, getDistance: () => 0 }) };
  const tile = { x: 3550, y: 5408, z: 0 };
  Shared.tileProjectile(null, from, tile, 1481, { progress: 0 });
  Shared.tileProjectile(null, from, tile, 2165, { progress: 96 });
  Shared.tileProjectile(null, from, tile, 2152);
  assert.deepEqual(sent.map((projectile) => projectile.progress), [0, 96, 64], 'a fireball’s rise at 0, an egg at 96, a straight shot at the engine’s 64');
});

test('entering the tombs closes the party overlay; only the way back reopens it', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Lobby = require('../plugins/minigames/toa/Lobby.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = toaApi();
  CachePipeline.initialize();
  const objects = [];
  const noop = () => {};
  const api = new Proxy({ core: PluginManager.getCoreApi(), emitCustomEvent: noop }, {
    get: (target, key) => key in target ? target[key]
      : key === 'onObjectInteraction' ? (handler) => objects.push(handler) : noop,
  });
  let started = null;
  const begin = t.mock.method(State, 'begin', () => started);
  t.after(() => toaApi());
  Lobby(api);
  const player = Object.assign(raidPlayer('entrant'), { where: IN_LOBBY });
  player.getAttribute = ((original) => (key) => (key === 'toa:entry-warned' ? 1 : original(key)))(player.getAttribute);
  const party = Parties.createParty(player);
  t.after(() => party.disband());
  t.mock.method(Shared, 'inLobby', () => true);
  const entry = {
    player, location: { getX: () => IN_LOBBY.x, getY: () => IN_LOBBY.y, getZ: () => 0 },
    definition: { getName: () => 'Entry', getInteractions: () => ['Enter'] }, clickType: 1,
  };
  const closed = () => player.sent.some(([key, uid]) => key === 'closeSubInterface' && uid === Shared.OVERLAY_HUD_UID);
  for (const handler of objects) handler(entry);
  assert.equal(begin.mock.callCount(), 1, 'the entry ran');
  assert.ok(!closed(), 'a start the raid refused leaves the player in the lobby, overlay and all');
  started = { add() {}, enterRoom() {}, room: null };
  for (const handler of objects) handler({ ...entry, handled: false });
  assert.equal(begin.mock.callCount(), 2);
  assert.ok(closed(), 'the party overlay (773) is the lobby’s and closes on the way in');
});

test('after a completion the party stays listed, and nobody walks back into the finished raid', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Lobby = require('../plugins/minigames/toa/Lobby.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = toaApi();
  CachePipeline.initialize();
  const objects = [];
  const noop = () => {};
  const api = new Proxy({ core: PluginManager.getCoreApi(), emitCustomEvent: noop }, {
    get: (target, key) => key in target ? target[key]
      : key === 'onObjectInteraction' ? (handler) => objects.push(handler) : noop,
  });
  const begin = t.mock.method(State, 'begin', () => null);
  t.after(() => toaApi());
  Lobby(api);
  t.mock.method(Shared, 'inLobby', () => true);
  const warned = (player) => {
    player.getAttribute = ((original) => (key) => (key === 'toa:entry-warned' ? 1 : original(key)))(player.getAttribute);
    return player;
  };
  const leaver = warned(Object.assign(raidPlayer('leaver'), { where: IN_LOBBY }));
  const looter = warned(raidPlayer('looter'));
  const party = Parties.createParty(leaver);
  party.addPlayer(looter);
  t.after(() => party.disband());
  const raid = new State.Raid(party, leaver);
  raid.totalTicks = 1000;
  raid.leave(leaver, { teleport: false, completed: true });
  assert.equal(party.raid, raid, 'the raid stays the party’s while somebody is still in the vault');
  const statements = t.mock.method(Shared, 'statement', noop);
  const add = t.mock.method(raid, 'add');
  const entry = {
    player: leaver, location: { getX: () => IN_LOBBY.x, getY: () => IN_LOBBY.y, getZ: () => 0 },
    definition: { getName: () => 'Entry', getInteractions: () => ['Enter'] }, clickType: 1,
  };
  for (const handler of objects) handler(entry);
  assert.equal(add.mock.callCount(), 0, 'the entrance does not put a departed raider back in the finished raid');
  assert.equal(begin.mock.callCount(), 0, 'nor start another run while a teammate is still inside');
  assert.equal(statements.mock.callCount(), 1, 'it says why instead');
  raid.leave(looter, { teleport: false, completed: true });
  assert.equal(party.raid, null, 'the last one out ends the raid');
  assert.ok(Parties.listed(party), 'and the party is still on the board, as live’s row at 3374');
  assert.deepEqual(party.players, [leaver, looter]);
});

test('a completed run keeps the party; an abandon clears it', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  for (const completed of [true, false]) {
    const player = raidPlayer(completed ? 'finished' : 'abandoning');
    const party = Parties.createParty(player);
    const raid = new State.Raid(party, player);
    assert.equal(PartyStatus(player), 1, 'in a party');
    if (completed) raid.totalTicks = 500;
    player.sent.length = 0;
    raid.leave(player, { teleport: false, completed });
    assert.equal(Parties.listed(party), completed, completed ? 'still on the board' : 'off the board');
    if (completed) {
      assert.deepEqual(party.players, [player], 'the party outlives a completed run');
      assert.ok(!player.sent.some(([key, id, value]) => key === 'sendVarbit' && id === Shared.VARBIT.PARTY_STATUS && value === 0),
        'and its status never goes back to 0');
      assert.equal(raid.lobby.raid, null, 'the raid itself is over');
    } else {
      assert.deepEqual(party.players, [], 'an abandoned run clears the party');
      assert.ok(player.sent.some(([key, id, value]) => key === 'sendVarbit' && id === Shared.VARBIT.PARTY_STATUS && value === 0));
    }
    // Both exits write live's four: 3211, the two totals and the controller. The room counters
    // (14374/14375) are left for the next challenge start, as live leaves them.
    for (const [id, value] of [[Shared.VARBIT.KICKED_FROM_RAID, 0], [Shared.VARBIT.DAMAGE_DONE, 0],
      [Shared.VARBIT.DAMAGE_TAKEN, 0]]) {
      assert.ok(player.sent.some(([key, sent, sentValue]) => key === 'sendVarbit' && sent === id && sentValue === value), `${id} -> ${value}`);
    }
    for (const id of [Shared.VARBIT.DAMAGE_DONE_CURRENT, Shared.VARBIT.DAMAGE_TAKEN_CURRENT]) {
      assert.ok(!player.sent.some(([key, sent]) => key === 'sendVarbit' && sent === id),
        `${id} is not written on the way out`);
    }
    assert.ok(player.sent.some(([key, id, value]) => key === 'sendConfig' && id === Shared.VARP.MYCONTROLLER && value === -1),
      'the raid controller varp goes to -1');
    raid.dispose();
    party.disband();
  }
});

function PartyStatus(player) {
  const { VARBIT } = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const sent = player.sent.filter(([key, id]) => key === 'sendVarbit' && id === VARBIT.PARTY_STATUS);
  return sent.length === 0 ? 1 : sent.at(-1)[2];
}

test('abandoning a raid shows the warning box, waits for its continue, and only then asks', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
  const Raid = require('../plugins/minigames/toa/Raid.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  const core = PluginManager.getCoreApi();
  const objects = [];
  Shared.bind({ core, emitCustomEvent: () => {} });
  const prompts = [];
  const customs = new Map();
  const api = new Proxy({
    core,
    onObjectInteraction: (handler) => objects.push(handler),
    onCustomEvent: (name, handler) => customs.set(name, handler),
    sendMultiChatboxPrompt: (player, title, ...pairs) => {
      prompts.push({ player, title, pairs });
      return MultiChatboxPrompt.showPrompt('TombsOfAmascut', player, title, pairs);
    },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Raid(api);
  const player = raidPlayer('leaver');
  // As the real DialogueManager: opening a chain sends its first entry.
  let chain = null;
  player.getDialogueManager = () => ({
    startDialogues: (builder) => {
      chain = builder;
      [...builder.getDialogues().values()][0].send(player);
    },
  });
  const left = [];
  t.mock.method(State, 'raidOf', () => ({
    players: [player], member: () => ({ ghost: false }), roomFor: () => null,
    leave: (who, options) => left.push(options),
  }));
  t.mock.method(Shared, 'inTombs', () => true);
  const event = { player, objectId: 45844, definition: { getName: () => 'Exit', getInteractions: () => ['Exit'] }, clickType: 1 };
  for (const handler of objects) handler(event);
  assert.equal(event.handled, true, 'the exit handler took the click');

  // What the player sees first: held, then the warning in messagebox 229 with its continue.
  assert.deepEqual(player.sent[0], ['sendVarbit', Shared.VARBIT.BUSY, 1], 'busy 1 with the box, as live at 562');
  const warning = player.sent.find(([key, text, uid]) => key === 'sendString' && uid === ((229 << 16) | 3));
  assert.ok(warning && warning[1].includes('<col=ad2800>abandon the raid</col>')
    && warning[1].includes('<col=ad2800>will not</col>'), 'the box carries live’s warning with its emphasis');
  assert.ok(player.sent.some(([key, text, uid]) => key === 'sendString' && text === 'Click here to continue' && uid === ((229 << 16) | 4)),
    'and its "Click here to continue"');
  assert.ok(!player.sent.some(([key, id]) => key === 'sendChatboxInterface' && id === 219),
    'the menu is not opened over the box: a multi prompt resets the chain and the warning would never show');
  assert.deepEqual(player.messages, [], 'and it is no longer a chat line');

  // The continue click, as the manager's next step: the two-option menu opens - after the box,
  // never over it - and the box closing (the core's interface:closed for 229) releases the player.
  const released = () => player.sent.some(([key, id, value]) => key === 'sendVarbit' && id === Shared.VARBIT.BUSY && value === 0);
  [...chain.getDialogues().values()][1].send(player);
  assert.ok(player.sent.some(([key, id]) => key === 'sendChatboxInterface' && id === 219), 'chatmenu 219 opens on the continue');
  assert.ok(!released(), 'busy holds until the box has actually closed');
  customs.get('interface:closed')({ player, interfaceId: 229 });
  assert.ok(released(), 'the player is released as the box goes');
  assert.deepEqual(player.sent.find(([key, id]) => key === 'sendClientScript' && id === 58).slice(2),
    ['Abandon the raid?', 'Yes, abandon the raid.|No, I want to stay.'], 'with live’s title and both options');

  // Choosing to abandon: live’s line, and the way out.
  const [abandon] = prompts;
  assert.equal(abandon.title, 'Abandon the raid?');
  abandon.pairs[1]();
  assert.deepEqual(player.messages, ['You abandon the raid and leave the Tombs of Amascut.']);
  assert.equal(left.length, 1, 'and the raid is left');

  // Walking away from the box instead of continuing: the chain never reaches its action, and the
  // close alone must bring busy down, once.
  player.sent.length = 0;
  for (const handler of objects) handler({ ...event, handled: false });
  assert.deepEqual(player.sent[0], ['sendVarbit', Shared.VARBIT.BUSY, 1]);
  customs.get('interface:closed')({ player, interfaceId: 229 });
  customs.get('interface:closed')({ player, interfaceId: 229 });
  assert.equal(player.sent.filter(([key, id, value]) => key === 'sendVarbit' && id === Shared.VARBIT.BUSY && value === 0).length, 1,
    'a box walked away from still releases the player');
});

/** The proxy api these unit files register through, with every handler kept by name. */
function handlerApi(extra = {}) {
  const handlers = { custom: new Map(), objects: [], npcs: [], buttons: new Map() };
  const noop = () => {};
  const api = new Proxy({ ...extra }, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (key === 'onCustomEvent') return (name, handler) => handlers.custom.set(name, handler);
      if (key === 'onObjectInteraction') return (...args) => handlers.objects.push(args.length === 1 ? args[0] : args);
      if (key === 'onNpcInteraction') return (name, options) => handlers.npcs.push([name, options]);
      if (key === 'onInterfaceActionButton') return (uid, handler) => handlers.buttons.set(uid, handler);
      return noop;
    },
  });
  return { api, handlers };
}

test('the reward chest sends only its filled slots, opens its lid, and announces what it held', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Rewards = require('../plugins/minigames/toa/Rewards.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  const events = [];
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => events.push({ name, ...event }) });
  const { api, handlers } = handlerApi({ core: PluginManager.getCoreApi(), emitCustomEvent: (name, event) => events.push({ name, ...event }) });
  Rewards(api);
  const player = raidPlayer('looter');
  player.setAttribute('toa:loot', [{ id: 1615, amount: 46 }, { id: 1603, amount: 188 }]);
  const set = [];
  const room = {
    key: 'REWARD', destroyed: false,
    setObject: (...args) => set.push(args),
    objectAt: () => ({ getId: () => 29994 }),
    lootTaken() {},
    roomPlayers: () => [player],
  };
  t.mock.method(State, 'raidOf', () => ({ players: [player], roomFor: () => room, area: null, chestSlots: new Map([[player, 0]]) }));
  const object = { getId: () => 29994, getLocation: () => ({ getX: () => 3686, getY: () => 5145, getZ: () => 0 }), getType: () => 10, getFace: () => 1 };
  player.sent.length = 0;
  for (const handler of handlers.objects) handler({ player, objectId: 29994, object, clickTarget: 'object' });
  const inventory = player.sent.find(([key, id]) => key === 'sendInventory' && id === 811);
  assert.deepEqual(inventory, ['sendInventory', 811, 2, [{ id: 1615, amount: 46 }, { id: 1603, amount: 188 }]],
    'the two filled slots, as live’s update_inv_full carries them');
  assert.ok(player.sent.some(([key, script, ...args]) => key === 'sendClientScript' && script === 2524 && args[0] === -1),
    'toplevel_mainmodal_open before the interface');
  assert.ok(player.sent.some(([key, sound, volume, delay]) => key === 'sendSound' && sound === 52 && volume === 1 && delay === 20),
    'chest_open, 20 cycles late');
  assert.deepEqual(set[0], [44788, { x: 3686, y: 5145, z: 0 }, 10, 1], 'the open chest loc');
  assert.ok(player.sent.some(([key, id, value]) => key === 'sendConfig' && id === 3606 && value === 0),
    'TOA_PERSONAL_CONTRIBUTION back to 0');
  const announced = events.filter((event) => event.name === 'drops:received');
  assert.deepEqual(announced.map((event) => event.drops), [[{ itemId: 1615, amount: 46 }, { itemId: 1603, amount: 188 }]],
    'the Valuable drop lines are the generic notification plugin’s, handed the stacks');

  // Closed and opened again (a partial take, or the lobby's niche later): the lines went out once.
  handlers.custom.get('interface:closed')({ player, interfaceId: Shared.INTERFACE.LOOT });
  assert.deepEqual(set.at(-1), [29994, { x: 3686, y: 5145, z: 0 }, 10, 1], 'the lid goes back as the loot closes');
  for (const handler of handlers.objects) handler({ player, objectId: 29994, object, clickTarget: 'object' });
  assert.equal(events.filter((event) => event.name === 'drops:received').length, 1, 'a reopened chest announces nothing again');
  handlers.custom.get('interface:closed')({ player, interfaceId: Shared.INTERFACE.LOOT });

  // An emptied chest says so and keeps its lid shut: no loot interface would ever close it.
  player.setAttribute('toa:loot', []);
  set.length = 0;
  player.sent.length = 0;
  for (const handler of handlers.objects) handler({ player, objectId: 29994, object, clickTarget: 'object' });
  assert.deepEqual(set, [], 'no open chest loc on an empty chest');
  assert.ok(!player.sent.some(([key, sound]) => key === 'sendSound' && sound === 52), 'and no lid sound');
  assert.ok(!player.sent.some(([key, id]) => key === 'sendConfig' && id === 3606), 'nor a contribution reset');
});

test('a boss’s book and trophy are dropped by the room alone, not by the NPC table as well', () => {
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  Shared.bind({ core: require('../dist/plugins/PluginManager').PluginManager.getCoreApi() });
  const room = { key: 'APMEKEN_BOSS' };
  const event = {
    npc: { __toaRoom: room },
    drops: [{ itemId: 27304, amount: 1 }, { itemId: 27221, amount: 1 }, { itemId: 526, amount: 1 }],
  };
  State.suppressBossTableDrops(event);
  assert.deepEqual(event.drops, [{ itemId: 526, amount: 1 }], 'Apmeken’s capture and the Big banana are the room’s');
  const notRaid = { npc: {}, drops: [{ itemId: 27304, amount: 1 }] };
  State.suppressBossTableDrops(notRaid);
  assert.equal(notRaid.drops.length, 1, 'an NPC outside a raid keeps its table');
});

test('the helpful spirit offers its packs on one click: the first meeting’s box, then the packs on its continue', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Nexus = require('../plugins/minigames/toa/Nexus.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const rooms = new Map();
  t.mock.method(State, 'registerRoom', (key, Room) => rooms.set(key, Room));
  const { api, handlers } = handlerApi({ core: PluginManager.getCoreApi() });
  Nexus(api);
  const room = new (rooms.get('MAIN_HALL'))({ area: null, original: new Set(['claimant']) }, { key: 'MAIN_HALL', spawn: { x: 3550, y: 5161, z: 0 } });
  room.packs = [[[1, 1]], [[2, 1]], [[3, 1]]];
  const player = raidPlayer('claimant');
  const raid = { players: [player], member: (who) => { const member = { canClaimSupplies: true }; raid.members.set(who, member); return member; }, members: new Map(), area: null };
  t.mock.method(State, 'roomOf', () => room);
  t.mock.method(State, 'raidOf', () => raid);
  const claim = handlers.npcs.find(([name]) => name === 'Helpful Spirit')[1].Claim;
  // As the real DialogueManager: opening a chain sends its first entry.
  let chain = null;
  player.getDialogueManager = () => ({
    startDialogues: (builder) => {
      chain = builder;
      [...builder.getDialogues().values()][0].send(player);
    },
  });
  const packs = () => player.sent.filter(([key, id]) => key === 'sendInterface' && id === 777).length;
  // The first meeting (public captures: the click, ITT_MET_TRADER and the box, the packs on its continue).
  player.sent.length = 0;
  claim({ player });
  assert.ok(player.sent.some(([key, id, value]) => key === 'sendVarbit' && id === Shared.VARBIT.MET_TRADER && value === 1),
    'ITT_MET_TRADER goes to 1 with the box');
  assert.ok(player.sent.some(([key, text]) => key === 'sendString' && /looks at you without saying a word/.test(text)), 'the spirit’s line');
  assert.equal(packs(), 0, 'not over the box');
  [...chain.getDialogues().values()][1].send(player);
  assert.equal(packs(), 1, 'the packs open on the box’s continue - no second click on the spirit');
  // Met already (rev 243, ticks 1179-1180): the click opens them, with no box.
  chain = null;
  player.sent.length = 0;
  claim({ player });
  assert.equal(chain, null, 'no box once met');
  assert.equal(packs(), 1, 'the packs open at once');
});

test('the nexus deposit pot stands where live puts it', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Nexus = require('../plugins/minigames/toa/Nexus.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const rooms = new Map();
  t.mock.method(State, 'registerRoom', (key, Room) => rooms.set(key, Room));
  const { api } = handlerApi({ core: PluginManager.getCoreApi() });
  Nexus(api);
  const set = [];
  const room = new (rooms.get('MAIN_HALL'))({ area: null, original: new Set(['claimant']) }, { key: 'MAIN_HALL', spawn: { x: 3550, y: 5161, z: 0 } });
  Object.assign(room, {
    eligibleForSupplies: new Set(),
    raid: { original: new Set(['claimant']), settings: { supplyFactor: () => 1, raidLevel: 355, isActive: () => false } },
    setObject: (...args) => set.push(args),
    spawn: () => ({ getMovementQueue: () => ({ setBlockMovement() {} }) }),
  });
  room.offerSupplies();
  assert.deepEqual(set[0].slice(1), [{ x: 3547, y: 5154, z: 0 }, 10, 2], 'toa_pottery_bankdeposit, shape 10 turned twice');
  assert.equal(set[0][0], Shared.core().ObjectIdentifiers.DEPOSIT_POT);
});

test('a solo death says nothing about respawning; a wipe’s attempts line is ef1020', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  const solo = raidPlayer('lonely');
  const { raid, room } = raidFixture(t, [solo]);
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  room.stage = 'started';
  room.challengePlayers = () => [solo];
  solo.sent.length = 0;
  raid.onPlayerDied(solo);
  assert.deepEqual(solo.messages, ['You have died. Total deaths: <col=ff0000>1</col>.'],
    'no "You will respawn" line in solo (live sends it only when a teammate stands)');

  const first = raidPlayer('first');
  const second = raidPlayer('second');
  const pair = raidFixture(t, [first, second]);
  pair.room.stage = 'started';
  // The line is about the room's fight: a teammate still standing in it keeps it.
  pair.room.challengePlayers = () => [first, second];
  first.sent.length = 0;
  pair.raid.onPlayerDied(first);
  assert.ok(first.messages.some((message) => message.includes('You will respawn when your party')), 'the party line when someone else stands');

  // A wipe: nobody in the room is left standing, so an attempt is spent.
  const fallen = [raidPlayer('fallen1', { hitpoints: 0 }), raidPlayer('fallen2', { hitpoints: 0 })];
  const wipe = raidFixture(t, fallen);
  wipe.room.stage = 'started';
  wipe.raid.teamDeaths = 0;
  wipe.raid.permittedTeamDeaths = 3;
  for (const player of fallen) player.messages.length = 0;
  wipe.raid.checkTeamWipe(wipe.room);
  assert.ok(fallen[0].messages.some((message) => message === 'Your party failed to complete the challenge. You have <col=ef1020>2</col> attempts remaining...'),
    'ef1020, not red (live’s first wipe says 2 of 3 left)');
});

test('crossing a barrier is a walk with the face reset, not a run facing back at it', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  Shared.bind({ core });
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(3795, 5281, 0));
  player.setIndex(1301);
  player.setUsername('crossing');
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  // The click faces the barrier's tile, and live carries that as `facing type=reset`, not an angle.
  player.setPositionToFace(new core.Location(3796, 5281, 0));
  t.after(() => player.setRegistered(false));
  State.walkThrough(player, { getLocation: () => new core.Location(3796, 5281, 0) });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3797, 5281], 'the far tile, both steps taken at once');
  assert.equal(player.isNeedsPlacement(), false, 'no placement: that is what the encoder sends as a teleport');
  assert.equal(player.getTemporaryMovementType(), 1, 'live reads the two-tile move as a walk');
  assert.equal(player.getWalkingDirection(), core.Direction.fromDeltas(1, 0), 'a walk step, which is the movement type the update block carries');
  assert.equal(player.getRunningDirection().getId(), -1, 'and no run step beside it');
  assert.equal(player.getPositionToFace(), null, 'the click’s face is cleared, so the block carries no backwards angle');
});

test('crossing through the funnel keeps that cleared face, on the crossing tick and the one after', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  Shared.bind({ core });
  // The real funnel, as the click arrives: it faces the object, then the barrier's own walk runs.
  const handlers = [];
  Shared.onObject({ onObjectInteraction: (handler) => handlers.push(handler) }, 'Barrier', (event) => {
    State.walkThrough(event.player, event.object);
    return true;
  });
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(3795, 5281, 0));
  player.setIndex(1302);
  player.setUsername('crosser');
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  t.after(() => player.setRegistered(false));
  handlers[0]({
    player, object: { getLocation: () => new core.Location(3796, 5281, 0) }, clickType: 2,
    definition: { getName: () => 'Barrier', getInteractions: () => ['Pass'] },
  });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [3797, 5281]);
  assert.equal(player.getPositionToFace(), null, 'the crossing tick carries no angle');
  core.TaskManager.process();
  assert.equal(player.getPositionToFace(), null, 'and the funnel does not put one back on the tick after it');
});

// ---------------------------------------------------------------------------------------------
// Round 2: points credited where they land, the completion's order, and the core seams ToA needs.

/**
 * A raid's damage as the client sees it: a real player, a real NPC and the raid's own hook. `attack`
 * is what core fires when the attack is queued (`onPlayerDealtDamage`, with the PendingHit), `land`
 * is the impact: the PendingHit's own parts through the target's hit queue, so HitQueue ->
 * decrementHealth -> onApplied is the path the credit takes.
 */
function creditFixture(t, { hitpoints = 500, points = 1 } = {}) {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Parties = require('../plugins/minigames/toa/Parties.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  Shared.bind({ core, emitCustomEvent: () => {} });
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(3544, 5408, 0));
  player.setIndex(9001);
  player.setUsername('toahitter');
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.setHitpoints(99);
  const sent = [];
  const sender = new Proxy({}, {
    get: (target, key) => target[key] ?? ((...args) => { sent.push([key, ...args]); return sender; }),
  });
  player.getPacketSender = () => sender;
  const party = Parties.createParty(player);
  const raid = new State.Raid(party, player);
  raid.add(player);
  const room = new State.Room(raid, {
    key: 'SCABARAS_BOSS', spawn: { x: 3535, y: 5408, z: 0 },
    bounds: { minX: 3543, minY: 5400, maxX: 3559, maxY: 5416, z: 0 },
  });
  raid.rooms.set(room.key, room);
  raid.roomKey = room.key;
  raid.member(player).roomKey = room.key;
  room.stage = State.STAGE.STARTED;
  const npc = NPC.create(Npcs.SOLDIER_SCARAB, new core.Location(3545, 5408, 0));
  npc.setIndex(9002);
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  npc.setMaxHitpoints(hitpoints);
  npc.setHitpoints(hitpoints);
  npc.__toaRoom = room;
  npc.__toaPoints = points;
  const hooks = {};
  const { api } = handlerApi({
    core,
    onPlayerDealtDamage: (handler) => { hooks.dealt = handler; },
    onCombatHitResolved: (handler) => { hooks.hit = handler; },
  });
  require('../plugins/minigames/toa/Raid.TombsOfAmascut')(api);
  const method = new (class extends core.CombatMethod { type() { return core.CombatType.MELEE; } })();
  let cycle = 500;
  const attack = (damage) => {
    const pending = new core.PendingHit(player, npc, method,
      { delay: 0, damage, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
    hooks.dealt({ player, target: npc, hit: pending });
    return pending;
  };
  const land = (pending) => {
    const queue = npc.getCombat().getHitQueue();
    queue.addPendingDamage(pending.getHits());
    queue.process(cycle++);
  };
  t.after(() => {
    npc.setRegistered(false);
    player.setRegistered(false);
    raid.dispose();
    party.disband();
  });
  return { player, sent, raid, room, npc, hooks, attack, land, Shared, State, core };
}

test('room points are credited for the health a hit lands for, not for the roll it was queued with', (t) => {
  const { raid, npc, player, attack, land } = creditFixture(t, { hitpoints: 40 });
  const member = raid.member(player);
  // Two hits in flight on a 40-hitpoint boulder: each one was capped at the 40 hitpoints standing
  // when it was queued, so crediting at the attack paid 80 for 40 damage.
  const first = attack(100);
  const second = attack(100);
  assert.equal(member.roomPoints, 0, 'nothing is credited at the attack');
  land(first);
  land(second);
  assert.equal(npc.getHitpoints(), 0);
  assert.equal(member.roomPoints, 40, 'the health both hits took, once');
  assert.equal(member.damageDone, 40, 'and the counter live shows says 40 too');
});

test('a hit the room cuts credits only what it takes, and an immune one credits nothing', (t) => {
  const { raid, room, npc, player, attack, land, State } = creditFixture(t, { hitpoints: 500 });
  const member = raid.member(player);
  // The room cuts the part in place at the impact, as Akkha's floor does (`clampToFloor`) and the
  // Wardens' filter does (`zeroHit`); the PendingHit is never replaced.
  const floored = attack(100);
  for (const part of floored.getHits()) part.setDamage(20);
  floored.updateTotalDamage();
  land(floored);
  assert.equal(member.roomPoints, 20, 'the 20 the floor left, not the 100 that was rolled');
  const immune = attack(80);
  for (const part of immune.getHits()) part.setDamage(0);
  immune.updateTotalDamage();
  land(immune);
  assert.equal(member.roomPoints, 20, 'an immune hit pays nothing');
  assert.equal(npc.getHitpoints(), 480);
  // A hit still in flight when the room completes: its points were settled with the room.
  const late = attack(30);
  room.stage = State.STAGE.COMPLETED;
  land(late);
  assert.equal(member.roomPoints, 20, 'and a hit landing after the room completed pays nothing either');
});

test('the damage counters leave out an NPC worth no points, as live’s do', (t) => {
  const { raid, npc, player, sent, attack, land, Shared } = creditFixture(t, { points: 0 });
  const member = raid.member(player);
  land(attack(30));
  const counters = sent.filter(([key, id]) => key === 'sendVarbit'
    && (id === Shared.VARBIT.DAMAGE_DONE || id === Shared.VARBIT.DAMAGE_DONE_CURRENT));
  assert.deepEqual(counters, [], 'the Wardens’ core takes splats with no counter');
  assert.equal(member.damageDone, 0, 'nor does it count towards the raid’s total');
  assert.equal(member.roomPoints, 0, 'and it is worth nothing');
  assert.equal(npc.__toaDamageBy.get(player), 30, 'but the NPC still remembers who hit it');
});

test('a completion sends the path’s rumbling before the drop, which stays on the boss and lasts', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const State = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  const order = [];
  Shared.bind({
    core: {
      ...core,
      World: { getProcessCycle: () => 100 },
      ItemOnGroundManager: {
        registerLocation: (player, item, tile, area, options) => order.push(['drop', item.getId(), tile, options]),
      },
    },
    emitCustomEvent: (name) => order.push([name]),
  });
  const player = raidPlayer('dropper');
  // The book is already read, as live's account had it: only the trophy drops, as at tick 573.
  player.getPacketSender = () => ({ getVarbit: () => 1 });
  player.sendMessage = (message) => order.push(['say', message]);
  const raid = Object.assign(Object.create(State.Raid.prototype), {
    settings: { isActive: (key) => key === 'WALK_THE_PATH' },
    pathsCompleted: [], pathLevels: [0, 0, 0, 0], pathKey: null, results: [],
    players: [player], original: new Set(['dropper']), area: null,
    sendPathLevels: () => {},
    completeRoomPoints: () => {}, revive: () => {}, sendCompletionMessages: () => {},
    member: () => ({ points: 5000, roomPoints: 0, roomScores: [], tallies: {} }),
  });
  const room = Object.assign(Object.create(State.Room.prototype), {
    raid, def: { key: 'APMEKEN_BOSS', boss: 'Ba-Ba', path: 'APMEKEN', spawn: { x: 3792, y: 5408, z: 0 } },
    stage: State.STAGE.STARTED, startCycle: 100, teamSize: 1, diedHere: new Set(), npcs: new Set(), objects: new Map(),
    taskKey: {}, failed: false, destroyed: false,
    roomPlayers: () => [player],
    inChallenge: () => true,
    cancelTasks: () => {}, closeBossHud: () => {}, onComplete: () => {},
    lootSource: () => ({ __toaDamageBy: new Map([[player, 300]]) }),
  });
  t.after(() => Shared.bind({ core }));
  room.complete();
  // Live, tick 573: the completion, the two rumblings, then the banana and its line.
  assert.equal(order[0][0], 'say');
  assert.ok(order[0][1].startsWith('Challenge complete: Ba-Ba.'), order[0][1]);
  for (const index of [1, 2]) {
    assert.equal(order[index][0], 'say');
    assert.match(order[index][1], /^You hear a mysterious rumbling coming from the Path of \w+\.<\/col>$/,
      'live’s rumbling line closes a colour: it ends in </col>');
  }
  assert.equal(order[3][0], 'drop');
  assert.equal(order[3][1], 27221, 'the trophy');
  assert.deepEqual({ x: order[3][2].getX(), y: order[3][2].getY(), z: order[3][2].getZ() },
    { x: 3812, y: 5407, z: 0 }, 'on the boss’s body');
  assert.deepEqual({ ...order[3][3] }, { goesGlobal: false, despawnDelay: 18000 },
    'with live’s long despawn');
  assert.deepEqual(order.slice(4).map(([name]) => name), ['drops:received', 'loot-tracker:add-npc'],
    'and its two lines after the object, as live sends them');
});

test('replacing a map object with a non-blocking one frees its tiles to walk', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { Location } = require('../dist/game/model/Location');
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  RegionManager.init();
  const player = raidPlayer('walker');
  const { raid, room, Shared } = raidFixture(t, [player]);
  const tiles = [5279, 5280, 5281].map((y) => new Location(3820, y, 0));
  const blocked = () => tiles.map((tile) => RegionManager.blocked(tile, raid.area));
  // The map store fills as regions load, and a test process need not have this one's: put the map's
  // own copy of the exit barrier (id, shape, face and its clipping) where the cache would have it.
  for (const tile of tiles) {
    if (MapObjects.getType(tile, 10, null)) continue;
    MapObjects.add(new GameObject(45135, tile, 10, 1, null).markMapOriginal());
  }
  assert.deepEqual(blocked(), [true, true, true]);
  // As Apmeken's completion replaces each tile with live's invisible non-blocking form (29733).
  for (const tile of tiles) room.setObject(29733, { x: tile.getX(), y: tile.getY(), z: 0 }, 10, 1);
  assert.deepEqual(blocked(), [false, false, false], 'the map’s copy stopped clipping with the replacement');
  assert.deepEqual(tiles.map((tile) => room.objectAt({ x: tile.getX(), y: tile.getY(), z: 0 }, 10).getId()),
    [29733, 29733, 29733], 'and the client is shown the open form');
  assert.ok(Shared.floorFree(raid.area, tiles[1]), 'so the player can step from (3819,5280) to (3821,5280)');
  room.resetObjects();
  assert.deepEqual(blocked(), [true, true, true], 'the closed barrier comes back with its clipping');
});

test('the raid’s music is the room’s, and a room without one keeps the area’s ambience', (t) => {
  const { raid, room, State } = raidFixture(t, [raidPlayer('listener')]);
  assert.equal(State.Room.prototype.getMusicTrack(), null, 'a room with no track of its own says nothing');
  assert.equal(raid.area.getMusicTrack(raid.players[0]), null, 'so the area leaves the ambience playing');
  room.getMusicTrack = (player) => (room.isStarted() ? 741 : null);
  assert.equal(raid.area.getMusicTrack(raid.players[0]), null, 'a boss’s track waits for its challenge');
  room.start();
  assert.equal(raid.area.getMusicTrack(raid.players[0]), 741, 'and the area asks the player’s room for it');
});

test('the Apmeken arena’s entry lands on the one tile live uses', () => {
  const { ROOMS } = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  assert.deepEqual({ ...ROOMS.APMEKEN_BOSS.spawn, spread: ROOMS.APMEKEN_BOSS.spread },
    { x: 3792, y: 5408, z: 0, spread: { x: 0, y: 0 } },
    'live teleports the party to (3792,5408) and nowhere else (rev 243 capture, tick 309)');
});

// ---------------------------------------------------------------------------------------------
// The five core seams this patch adds for the room patches: each plugin-facing name, driven.

test('an NPC route can reach a diagonal tile, and a wall on the way still refuses it', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { PathFinder } = require('../dist/game/model/movement/path/PathFinder');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  RegionManager.init();
  new NpcDefinitionLoader().load();
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new core.Location(3544, 5408, 0));
  player.setIndex(1310);
  player.setUsername('diagonal');
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  const npc = NPC.create(Npcs.SOLDIER_SCARAB, new core.Location(3545, 5409, 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  t.after(() => { npc.setRegistered(false); player.setRegistered(false); });
  assert.equal(PathFinder.reachedEntity(player, npc), false, 'the route finder’s own one-tile reach has no corners');
  assert.equal(PathFinder.reachedEntityWithinTile(player, npc), true, 'the corner beside it counts');
  // Zebak's jug push sets `reachDiagonal` on the NPC route event; the route itself is untouched.
  const fired = [];
  player.getMovementQueue().walkToEntity(npc, () => fired.push('pushed'), 1, false, false, 1, true);
  assert.deepEqual(fired, ['pushed'], 'the push fires from the corner, with no step first');
  // A corner the map does not let them step through does not count: (3691,5280) is a wall, so the
  // diagonal from (3690,5280) to (3691,5281) is refused.
  player.setLocation(new core.Location(3690, 5280, 0));
  npc.setLocation(new core.Location(3691, 5281, 0));
  assert.equal(PathFinder.reachedEntityWithinTile(player, npc), false, 'no wall between them, either');
});

test('an exact move can end past the tile the NPC stands on, as a spawn that glides out does', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  const spawn = new core.Location(3808, 5166, 1);
  const npc = NPC.create(Npcs.ZEBAK, spawn);
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  t.after(() => npc.setRegistered(false));
  npc.exactMove(spawn, { endOffsetX: 1, endOffsetY: 0, angle: 512 });
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [3808, 5166], 'its own tile stays where it is');
  const move = npc.getExactMove();
  assert.deepEqual([move.endOffsetX, move.endOffsetY, move.angle], [1, 0, 512]);
  const view = PlayerSession.prototype.exactMoveView.call({}, move, npc.getLocation());
  assert.equal(view.startDeltaX, 0, 'the glide starts on its own tile');
  assert.deepEqual([view.endDeltaX, view.endDeltaY], [1, 0], 'and ends one tile out on the client');
  // Without an offset nothing changes for the ordinary glide.
  npc.exactMove(new core.Location(3810, 5166, 1));
  const plain = PlayerSession.prototype.exactMoveView.call({}, npc.getExactMove(), npc.getLocation());
  assert.deepEqual([plain.startDeltaX, plain.endDeltaX], [-2, 0], 'the old two-tile glide, as before');
});

test('an NPC can be sent with no overhead hitpoints bar, and a head bar can be taken away', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setIndex(1320);
  player.setUsername('bars');
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  const npc = NPC.create(Npcs.SOLDIER_SCARAB, new core.Location(3545, 5408, 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  npc.setMaxHitpoints(100);
  npc.setHitpoints(100);
  t.after(() => { npc.setRegistered(false); player.setRegistered(false); });
  const view = () => PlayerSession.prototype.createActorUpdates.call(session, npc, npc.getMaxHitpoints(), false);
  npc.showHitsplat(10, null, undefined, player);
  assert.deepEqual(view().health, { current: 100, max: 100, bar: undefined }, 'a hit sends the hitpoints bar as usual');
  // The Wardens’ core: every splat, no bar over its head.
  npc.setHealthBarVisible(false);
  npc.showHitsplat(10, null, undefined, player);
  const bare = view();
  assert.ok(bare.hits?.length, 'the splat still goes out');
  assert.equal(bare.health, undefined, 'with no hitpoints bar');
  npc.setHealthBarVisible(true);
  // Kephri’s phase three takes her bar away: `removeHeadbar` marks it removed, which `npcViews`
  // passes on and the encoder writes as the client's own removed form (duration 32767).
  npc.removeHeadbar(13);
  assert.deepEqual(npc.getHeadbars(), [{ id: 13, remove: true }]);
});

test('a splat the room sets keeps its type, and a max hit takes its max-hit form', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setIndex(1330);
  player.setUsername('splats');
  player.setNeedsPlacement(false);
  player.setRegistered(true);
  const npc = NPC.create(Npcs.KEPHRI, new core.Location(3555, 5408, 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  npc.setMaxHitpoints(220);
  npc.setHitpoints(220);
  t.after(() => { npc.setRegistered(false); player.setRegistered(false); });
  const type = () => PlayerSession.prototype.createActorUpdates.call(session, npc, npc.getMaxHitpoints(), false).hits[0].type;
  // Kephri’s shield, splat 18 (19 for everyone else), and 44 on a max hit, as 16 is 43.
  npc.showHitsplat(30, { mine: 18, others: 19 }, undefined, player);
  assert.equal(type(), 18, 'a room’s own splat is left alone');
  npc.resetUpdating();
  npc.showHitsplat(48, { mine: 18, others: 19 }, undefined, player, 48);
  assert.equal(type(), 44, 'the max-hit form of 18 is 44');
});

/** Attributes the two hands of the seam test: the one whose click asks to resolve on arrival. */
const ARRIVAL_TAG = 'toa:operate-on-arrival';

test('an object operation that opts in is answered on the tick the player arrives, not the next', (t) => {
  // The Scabaras matching plate: on live a click made from a distance turns the tile on the tick
  // the player steps beside it, and here a tick later. Real cache locs on the room's own floor, the
  // real click entry, the real pursuit/step/walk-to order, and the loc the client is sent.
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { ObjectManager } = require('../dist/game/entity/impl/object/ObjectManager');
  const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
  const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
  const { Location } = require('../dist/game/model/Location');
  const { ObjectActionPacketListener } = require('../dist/net/packet/impl/ObjectActionPacketListener');
  const core = PluginManager.getCoreApi();
  const { TaskManager, World } = core;
  CachePipeline.initialize();
  RegionManager.init();
  RegionManager.loadMapFiles(3569, 5286);
  // The board's own locs: 45380 is the floor tile under one, 45356-45364 the down faces and
  // 45365-45373 the up face each shows when turned.
  const BACKDROP = 45380;
  const spots = [{ down: 45356, up: 45365, x: 3569, y: 5286 }, { down: 45357, up: 45366, x: 3569, y: 5274 }];
  const placed = [];
  const place = (id, x, y) => {
    const object = new GameObject(id, new Location(x, y, 0), 22, 1, null);
    ObjectManager.register(object, true);
    placed.push(object);
  };
  for (const { down, x, y } of spots) place(down, x, y);
  t.after(() => {
    for (const object of placed) ObjectManager.deregister(object, true);
    for (const { x, y } of spots) MapObjects.add(new GameObject(BACKDROP, new Location(x, y, 0), 22, 1, null).markMapOriginal());
  });
  // The room's own handler, plus the one line this seam adds at the route.
  const turned = [];
  const api = PluginManager.createApi('ArrivalContractTest');
  api.onObjectRoute((event) => {
    if (event.player.getAttribute(ARRIVAL_TAG) === true) event.operateOnArrival = true;
  });
  api.onObjectInteraction((event) => {
    if (event.handled) return;
    const spot = spots.find(({ down }) => down === event.objectId);
    if (!spot) return;
    place(spot.up, spot.x, spot.y);
    turned.push(event.player.getUsername());
    event.handled = true;
  });

  let now = 0;
  const seen = new Map();
  const make = (name, x, y, optsIn) => {
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const session = new PlayerSession(channel);
    const player = new Player(session, new Location(x, y, 0));
    session.setPlayer(player);
    player.setIndex(1350 + seen.size);
    player.setUsername(name);
    player.setAttribute('bot-skip-persistence', true);
    player.setAttribute(ARRIVAL_TAG, optsIn);
    player.setNeedsPlacement(false);
    player.setRegistered(true);
    // A test session has replayed no scene; the loc changes go out as a logged-in player's would.
    t.mock.method(session, 'isTileInScene', () => true);
    const record = { sent: [], tiles: [] };
    seen.set(name, record);
    t.mock.method(player.getPacketSender(), 'sendObject', (object) => {
      record.sent.push({ tick: now, id: object.getId(), at: [object.getLocation().getX(), object.getLocation().getY()] });
      return player.getPacketSender();
    });
    t.after(() => {
      TaskManager.cancelTasks(player.getIndex());
      player.setRegistered(false);
    });
    return player;
  };
  const asked = make('arrivalAsked', 3563, 5286, true);
  const plain = make('arrivalPlain', 3563, 5274, false);
  const raiders = [[asked, spots[0]], [plain, spots[1]]];
  // The loc changes go to the players whose scene holds the tile: their own senders record them.
  t.mock.method(World, 'forEachNetworkPlayer', (send) => { send(asked); send(plain); });
  // One owner turn, in Player.process order: the pre-step pursuit, the step, then the walk-to pass.
  const tickOnce = () => {
    now++;
    for (const [player] of raiders) {
      const queue = player.getMovementQueue();
      queue.beginCycle();
      queue.processEntityPursuit();
      if (queue.hasPendingWork()) queue.process();
      TaskManager.processWalkTo(player.getIndex());
    }
    TaskManager.process();
    for (const [player, spot] of raiders) {
      const where = player.getLocation();
      seen.get(player.getUsername()).tiles.push(Math.max(Math.abs(where.getX() - spot.x), Math.abs(where.getY() - spot.y)));
      player.resetUpdating();
    }
  };
  for (const [player, spot] of raiders) new ObjectActionPacketListener().executeAction(player, spot.down, spot.x, spot.y, 1);
  assert.equal(asked.getMovementQueue().hasRoute(), true, 'the click walks the player to the board');
  for (let i = 0; i < 8; i++) tickOnce();
  const face = (player, id) => seen.get(player.getUsername()).sent.find((entry) => entry.id === id);
  const arrival = (player) => seen.get(player.getUsername()).tiles.findIndex((distance) => distance <= 1) + 1;
  const askedFace = face(asked, spots[0].up);
  assert.deepEqual(askedFace.at, [3569, 5286], 'the up face goes into the tile that was clicked');
  assert.equal(askedFace.tick, arrival(asked), 'an operation that opts in is answered on the arrival tick');
  assert.equal(face(plain, spots[1].up).tick, arrival(plain) + 1, 'an ordinary one still waits for the following tick');
  assert.deepEqual(turned, ['arrivalAsked', 'arrivalPlain'], 'both hands ran, each on its own tick');
});

test('the raid pins the Scabaras room’s scene and leaves every other room player-centred', (t) => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { World } = require('../dist/game/World');
  const { RegionManager } = require('../dist/game/collision/RegionManager');
  const { Location } = require('../dist/game/model/Location');
  const core = PluginManager.getCoreApi();
  CachePipeline.initialize();
  RegionManager.init();
  const { raid } = raidFixture(t, [raidPlayer('scenepin')]);
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setIndex(1340);
  player.setUsername('scenepin');
  player.setNeedsPlacement(false);
  player.setAttribute('bot-skip-persistence', true);
  World.getPlayers().add(player);
  const frames = [];
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (frame) => { frames.push(frame); return send(frame); };
  let tick = 0;
  // ServerPacketId.REBUILD_NORMAL is a const enum, erased at runtime (ServerPackets.ts: 141).
  const zonesSeen = () => frames.filter((frame) => frame[0] === 141)
    .map((frame) => [frame.readUInt16BE(3), frame.readUInt16BE(5)]);
  const flushAt = (x, y) => {
    player.setLocation(new Location(x, y, 0));
    player.setArea(raid.area);
    frames.length = 0;
    session.flushClient(++tick);
    return zonesSeen();
  };
  t.after(() => { player.setRegistered(false); World.getPlayers().remove(player); });
  // Region 14162 is the Scabaras room: live's instance puts the scene at its region base - 16 tiles.
  assert.deepEqual(flushAt(3522, 5279), [[444, 660]], 'entering the room rebuilds to live’s scene');
  assert.deepEqual(flushAt(3540, 5290), [], 'and walking across it keeps that scene');
  // Past this tile a player-centred base would move again: x 3540 -> 3580.
  assert.deepEqual(flushAt(3580, 5300), [], 'including past the tile that used to move the base');
  // The next region along is the Scabaras arena, which live does not pin.
  // (3535,5408) centred on the player: ((3535-48)&~7, (5408-48)&~7) = (3480,5360) -> zone (441,676).
  assert.deepEqual(flushAt(3535, 5408), [[441, 676]], 'the arena goes back to the player-centred base');
  assert.deepEqual(flushAt(3540, 5408), [], 'which then behaves as it always did');
});
(() => {

// ---------------------------------------------------------------- Path of Apmeken and Ba-Ba

/** One of the two rooms' classes, from the plugin's own registration. */
function toaRoomClass(modulePath, key) {
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const register = Raid.registerRoom;
  let Room = null;
  Raid.registerRoom = (name, room) => { if (name === key) Room = room; };
  const noop = () => {};
  try {
    require(modulePath)(new Proxy({ core: PluginManager.getCoreApi() }, { get: (target, name) => (name in target ? target[name] : noop) }));
  } finally {
    Raid.registerRoom = register;
  }
  assert.ok(Room, `${key} is registered`);
  return Room;
}

/** A player with a tile, hitpoints and a packet sender that records what a room sends it. */
function roomPlayer(name, x, y, { hitpoints = 99, registered = true } = {}) {
  const sent = { sounds: [], messages: [], graphics: [] };
  const player = {
    name, hitpoints, registered,
    getLocation: () => new (require('../dist/game/model/Location').Location)(x, y, 0),
    getX: () => x, getY: () => y,
    getHitpoints() { return this.hitpoints; },
    setHitpoints(value) { this.hitpoints = value; },
    isRegistered: () => player.registered,
    isPlayer: () => true,
    isVenomed: () => player.venomed === true,
    setVenomed(value) { player.venomed = value; },
    setPoisonDamage() {},
    getPoisonDamage: () => 0,
    isPoisoned: () => false,
    getDisplayName: () => name,
    sendMessage: (message) => sent.messages.push(message),
    performAnimation() {},
    performGraphic() {},
    getPacketSender: () => ({
      sendSound: (id, loops, delay) => sent.sounds.push([id, delay]),
      sendAreaSound: (id, sx, sy, z, loops, delay, range) => sent.sounds.push([id, delay, range, sx, sy]),
      sendGlobalGraphic: (graphic, location) => sent.graphics.push([graphic.id, graphic.height, location.getX(), location.getY()]),
    }),
    getMovementQueue: () => ({ reset() {}, setBlockMovement() {}, size: () => 0 }),
    getSkillManager: () => ({ decreaseCurrentLevel() {}, getMaxLevel: () => 99, getCurrentLevel: () => 99 }),
    getCombat: () => ({ reset() {}, getHitQueue: () => ({ addPendingDamage() {} }), getTarget: () => null, attack() {} }),
  };
  player.sent = sent;
  return player;
}

/**
 * The hits a venom affliction deals, through the core's own effect rather than a rule of this test's: venom
 * deals its stored damage and climbs two a hit to a cap of 20 (`CombatPoisonEffect.execute`). A non-player
 * entity needs no poison clock, so the effect is stepped 30 ticks between hits by hand.
 */
function venomHits(stored, hits = 8) {
  const { CombatPoisonEffect } = require('../dist/game/task/impl/CombatPoisonEffect');
  const damage = [];
  const entity = {
    poisonDamage: stored,
    isRegistered: () => true,
    getHitpoints: () => 99,
    isPlayer: () => false,
    isVenomed: () => true,
    isPoisoned: () => true,
    getPoisonDamage() { return this.poisonDamage; },
    setPoisonDamage(value) { this.poisonDamage = value; },
    setVenomed() {},
    getVenomGeneration: () => 0,
    setLastVenomDamage() {},
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (list) => damage.push(...list.map((hit) => hit.getDamage())) }) }),
  };
  const effect = new CombatPoisonEffect(entity);
  for (let hit = 0; hit < hits; hit++) for (let tick = 0; tick < 30; tick++) effect.execute();
  return damage;
}

test('a venom pool leaves venom that ramps as the core’s does, and is gone 30 ticks after it was laid', () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const poisonEntity = PluginManager.getCoreApi().CombatFactory.poisonEntity;
  const applied = [];
  PluginManager.getCoreApi().CombatFactory.poisonEntity = (entity, severity, kind) => { applied.push([severity, kind]); return true; };
  try {
    const player = roomPlayer('venomed', 3806, 5278);
    const timers = [];
    const objects = [];
    const room = Object.assign(Object.create(Apmeken.prototype), {
      raid: { players: [], settings: { raidLevel: 300, isActive: () => false }, completeTask() {}, failTask() {}, refreshHudStates() {}, damageFactor: () => 1.5 },
      pools: new Map([['3806,5278', { x: 3806, y: 5278, z: 0 }]]),
      corrupted: new Set(), roofTicks: 0, nextCorruptedGlow: 0, ending: false,
      isStarted: () => true,
      challengePlayers: () => [player],
      later: (ticks, action) => { timers.push([ticks, action]); },
      complete: () => {},
      setObject: (...args) => objects.push(args),
      failPerfect() {},
      hurt: (target, amount) => Shared.damage(target, room.maxHit ? amount : amount),
      maxHit: (base) => Math.floor(base * 1.5),
      graphic() {},
      tickBaboons() {},
      tickEnding() {},
    });
    room.tick();
    assert.equal(applied.length, 1, 'the pool venoms through the core path rather than setting the bare flag');
    const [severity, kind] = applied[0];
    assert.equal(kind, 2, 'the venom form of the call, which is the one the core makes for a venomous monster');
    assert.equal(player.venomed, undefined, 'the flag is left to the core: `isVenomed` is the flag AND a stored damage');
    // What the player then takes, through the core's own effect. Live's venom hitsplat on a pool reads 6-8, so
    // the stored value is the bottom of that window: the top of the pool's own per-tick range would be a
    // shorter ramp with two hits clamped at the cap, which is a venom live never shows.
    assert.deepEqual(venomHits(severity), [6, 8, 10, 12, 14, 16, 18, 20], 'venom deals its stored damage and climbs two a hit to 20');
    assert.deepEqual(venomHits(8), [8, 10, 12, 14, 16, 18, 20, 20], 'where the top of the pool’s own range is not the start');
    room.placePool(new (require('../dist/game/model/Location').Location)(3804, 5280, 0));
    assert.equal(timers[timers.length - 1][0], 30, '514 of 514 live pools go 30 ticks after they are laid');
  } finally {
    PluginManager.getCoreApi().CombatFactory.poisonEntity = poisonEntity;
  }
});

/** `invisible_type8` of the map's own end barrier at (3820,5279-5281), which blocks until the room opens it. */
const BARRIER_ID = 45135;

test('the Path of Apmeken end barrier leaves its three tiles walkable, not merely relabelled', () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const core = PluginManager.getCoreApi();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  CachePipeline.initialize();
  // The cache's map files are read once per process (a second initialize leaves the map index on a closed store),
  // so the barrier the map has at these three tiles is registered here instead: id 45135, shape 10, rotation 1,
  // which is what the cache's own map gives at (3820,5279-5281).
  core.RegionManager.init();
  // The raid's own area clips the map's objects per party; this one records the clipping a party sees.
  const clips = new Map();
  const area = {
    entities: [],
    getObjects: () => [],
    add(entity) { entity.setArea(area); this.entities.push(entity); },
    detach(entity) { this.entities = this.entities.filter((entry) => entry !== entity); },
    removeTemplateObject() {}, restoreTemplateObject() {},
    hasClip: (location) => clips.has(`${location.getX()},${location.getY()},${location.getZ()}`),
    getClip: (location) => clips.get(`${location.getX()},${location.getY()},${location.getZ()}`) ?? 0,
    setClip: (location, mask) => clips.set(`${location.getX()},${location.getY()},${location.getZ()}`, mask | 0),
  };
  const room = Object.assign(Object.create(Apmeken.prototype), {
    teamSize: 1, startCycle: 0,
    def: Shared.ROOMS.APMEKEN_PUZZLE,
    objects: new Map(),
    raid: { area, completeTask() {}, failTask() {}, refreshHudStates() {} },
    challengePlayers: () => [], roomPlayers: () => [],
    later: () => {}, complete: () => {},
    pools: new Map(),
    setSight() {},
  });
  // The map's own barrier blocks: that is what the player could not pass.
  const barrierTiles = [5279, 5280, 5281].map((y) => new core.Location(3820, y, 0));
  for (const tile of barrierTiles) core.ObjectManager.register(new core.GameObject(BARRIER_ID, tile, 10, 1, null).markBaseMap(), true);
  for (const tile of barrierTiles) {
    assert.equal(Shared.floorFree(area, tile), false, `(${tile.getX()}, ${tile.getY()}) starts blocked`);
  }
  room.onComplete();
  // What the client sees, tile by tile: the map's barrier gone and the invisible non-blocking form in its
  // place, at the rotation live sends. One instance of each, in that order.
  const barrier = [...room.objects.entries()].filter(([key]) => key.startsWith('3820,'));
  assert.deepEqual(barrier.map(([, entry]) => [entry.current?.getId() ?? null, entry.base?.id]),
    [[29733, BARRIER_ID], [29733, BARRIER_ID], [29733, BARRIER_ID]], 'the open form over each base tile');
  assert.deepEqual(barrier.map(([, entry]) => entry.current.getFace()), [1, 1, 1], 'live’s rotation 1');
  // And the tiles themselves: a player standing west of them may step east into each, which is the walk live's
  // player makes from (3818,5281) to (3822,5281) without clicking the barrier.
  for (const y of [5279, 5280, 5281]) {
    assert.equal(Shared.floorFree(area, new core.Location(3820, y, 0)), true, `(${3820}, ${y}) is walkable`);
    assert.equal(core.RegionManager.blockedEast(new core.Location(3819, y, 0), area), false, `a step east from 3819 crosses it at ${y}`);
    assert.equal(Shared.floorFree(area, new core.Location(3822, y, 0)), true, `and the far side at ${y}`);
  }
});

test('a dead baboon’s body waits three ticks, and Ba-Ba’s four, as live’s does', () => {
  CachePipeline.initialize();
  new NpcDefinitionLoader().load();
  // `npc-combat-defs.json` had no row, so the engine's default of 2 applied and every corpse - and the room's
  // completion, which waits on the last one's removal - left a tick early.
  for (const id of [11709, 11710, 11711, 11712, 11713, 11714, 11715, 11716, 11717, 11718]) {
    assert.equal(NpcDefinition.forId(id).getDeathTicks(), 3, `${id}: 9755 to the \`del\` is +3 in 37 of 37 live baboon deaths`);
  }
  // n is per NPC, not per animation: the Ba-Ba room's own baboons wait one longer on the same 9755, and Ba-Ba
  // one longer again on 9754.
  assert.equal(NpcDefinition.forId(11781).getDeathTicks(), 4, 'the Ba-Ba room’s baboon: +4 on the same 9755');
  for (const id of [11778, 11779, 11780]) {
    assert.equal(NpcDefinition.forId(id).getDeathTicks(), 4, `${id}: 9754 to the \`del\` is +4 in about 20 live kills`);
  }
});

test('a volatile explodes one tile from a player, on the 3x3 NPC live draws its blast on', () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { Location } = require('../dist/game/model/Location');
  const core = PluginManager.getCoreApi();
  Shared.bind({ core, emitCustomEvent: () => {} });
  const player = roomPlayer('near', 3808, 5282);
  const animations = [];
  const spawns = [];
  const graphics = [];
  const baboon = {
    __toaBaboon: { kind: 'volatile', blastTicks: 0 },
    getLocation: () => new Location(3805, 5282, 0),
    getHitpoints: () => 8,
    isRegistered: () => true,
    performAnimation(animation) { animations.push(animation.getId?.() ?? animation.id); },
    setUntargetable() {},
    getCombat: () => ({ reset() {}, attack() {}, getTarget: () => null }),
    getMovementQueue: () => ({ setBlockMovement() {} }),
  };
  const room = Object.assign(Object.create(Apmeken.prototype), {
    raid: { players: [player], settings: { raidLevel: 300, isActive: () => false }, failTask() {}, completeTask() {}, damageFactor: () => 1 },
    baboons: new Set([baboon]),
    challengePlayers: () => [player],
    roomPlayers: () => [player],
    pools: new Map(),
    later: (ticks, action) => { timers.push([ticks, action]); },
    setObject() {},
    spawn: (id, tile) => { spawns.push([id, tile.x, tile.y]); return { performGraphic: (graphic) => graphics.push(graphic.id), __toaScripted: false }; },
    despawn() {},
    graphic: (...args) => graphics.push(args[0]),
    hurt() {},
    failPerfect() {},
  });
  const timers = [];
  room.tickBaboons([player]);
  assert.deepEqual(animations, [], 'three tiles away is not close enough to arm it');
  player.getLocation = () => new Location(3806, 5282, 0);
  room.tickBaboons([player]);
  assert.deepEqual(animations, [9756], 'one tile away starts the explode animation');
  assert.equal(baboon.__toaBaboon.blastTicks, 2, 'the blast lands two ticks later');
  room.tickBaboons([player]);
  room.tickBaboons([player]);
  assert.deepEqual(spawns, [[11745, 3804, 5281]], 'the 3x3 NPC, one tile south-west of the volatile');
  assert.ok(graphics.includes(2249), 'the body graphic goes on the NPC');
  assert.ok(graphics.includes(131), 'and the fire on the volatile’s own tile');
  assert.deepEqual(player.sent.sounds.filter(([id]) => id === 156), [[156, 5, 6, 3805, 5282]], 'an area sound, range 6, five cycles late');
});

test("a baboon's shot flies at the tile, with live's arc, and its magic hit sounds at the victim", () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const { Location } = require('../dist/game/model/Location');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const player = roomPlayer('target', 3804, 5282);
  const shots = [];
  const tileProjectile = Shared.tileProjectile;
  Shared.tileProjectile = (area, from, to, id, options) => { shots.push({ to, id, options }); return 3; };
  try {
    const npc = (id, x = 3800) => ({
      __toaBaboon: { kind: 'ranged' },
      getId: () => id,
      getLocation: () => new Location(x, 5282, 0),
      getDefinition: () => ({ getMaxHit: () => 4 }),
      performAnimation() {},
    });
    const room = Object.assign(Object.create(Apmeken.prototype), {
      raid: { players: [player] }, roomPlayers: () => [player], challengePlayers: () => [player],
      baboons: new Set(),
      styledHit: () => ({ isAccurate: () => true, getTotalDamage: () => 0 }),
      later: () => {},
    });
    room.baboonAttack(npc(11710), player, {});
    assert.ok(shots[0].to instanceof Location, 'the tile, not the entity: live’s shot does not follow the player');
    assert.equal(shots[0].id, 2242, 'the first thrower');
    assert.equal(shots[0].options.progress, 32, 'live’s arc for a thrown baboon shot');
    room.baboonAttack(npc(11713), player, {});
    assert.equal(shots[1].id, 2243, 'and the second thrower’s own');
    // The mage three tiles off the target: live's landings in 234/03280 are 62 cycles after the send, which is
    // 30 cycles out, 20 of flight and 4 a tile over three tiles.
    const magic = { ...npc(11711, 3801), __toaBaboon: { kind: 'magic' } };
    room.baboonAttack(magic, player, {});
    assert.equal(shots[2].options.progress, 50, 'live’s arc for a baboon’s magic');
    assert.equal(shots[2].options.angle, 15, 'angle 15, not the engine’s 16');
    const impact = player.sent.sounds.filter(([id]) => id === 158);
    assert.deepEqual(impact, [[158, 62, 4, 3804, 5282]], 'the hit sounds at the victim’s tile, live’s 62 cycles after the send');
    // And it is the flight, not a constant: a tile further out is four cycles later.
    room.baboonAttack({ ...npc(11711), __toaBaboon: { kind: 'magic' } }, player, {});
    assert.deepEqual(player.sent.sounds.filter(([id]) => id === 158)[1], [158, 66, 4, 3804, 5282], 'a four-tile flight is four cycles longer');
  } finally {
    Shared.tileProjectile = tileProjectile;
  }
});

test('every wave faces its baboons one of eight ways, not two by row', () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const faces = [];
  let draws = 0;
  const room = Object.assign(Object.create(Apmeken.prototype), {
    teamSize: 1, wave: 0, baboons: new Set(), raid: { settings: { raidLevel: 0, isActive: () => false } },
    challengePlayers: () => [],
    later: () => {},
    // The draw itself, one per spawn: live's 34 adds show all eight directions and vary the same tile between
    // waves, which a per-wave or per-row pick cannot do.
    spawnFace: () => (draws++ % 8),
    spawn: (id, tile, options) => { faces.push(options.face); return { setRollFactor() {}, setFlag() {} }; },
    engage() {},
  });
  const table = { waves: [[1, 1, 1], [-1, -1, -1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]], special: [1], extra: [1] };
  for (let wave = 0; wave < 8; wave++) {
    room.wave = wave;
    room.spawnWave(table);
  }
  assert.equal(faces.length, 24);
  assert.equal(draws, 24, 'a direction is drawn for every baboon, not once a wave');
  assert.deepEqual(faces, Array.from({ length: 24 }, (_, index) => index % 8),
    'each spawn keeps its own draw - eight directions, varying on the same tile between waves');
});

test("the Path of Apmeken ends on the last baboon's removal tick, not at its last hitpoint", () => {
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  let completed = 0;
  const corpse = { isRegistered: () => true };
  const room = Object.assign(Object.create(Apmeken.prototype), {
    ending: true, endingAt: 100, lastDown: corpse, complete: () => { completed += 1; },
  });
  // A shaman's thrall is hooked on the same death event, and it dying after the last baboon must not become
  // the corpse the room watches - that is the two-ticks-early completion over again.
  const thrall = { __toaBaboon: { kind: 'thrall' }, isRegistered: () => false };
  room.baboons = new Set([corpse, thrall]);
  room.baboonDied(thrall);
  assert.equal(room.lastDown, corpse, 'a thrall is never the corpse the room ends on');
  room.tickEnding(102);
  assert.equal(completed, 0, 'the death animation is still running');
  corpse.isRegistered = () => false;
  room.tickEnding(103);
  assert.equal(completed, 1, 'the `del` tick is live’s completion tick');
});

/** A Ba-Ba room instance, off its own prototype, with the timers under the test's control. */
function babaFixture(overrides = {}) {
  const BaBa = toaRoomClass('../plugins/minigames/toa/BaBa.TombsOfAmascut', 'APMEKEN_BOSS');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  Shared.bind({ core: PluginManager.getCoreApi(), emitCustomEvent: () => {} });
  const timers = [];
  const objects = [];
  const graphics = [];
  const sounds = [];
  // `Room.settings` and `.area` are getters off the raid, so the raid carries them.
  const room = Object.assign(Object.create(BaBa.prototype), {
    settingsCache: { gap: true, shaking: false, dash: false, japes: false, faith: false },
    raid: { players: [], settings: { raidLevel: 300, isActive: () => false }, completeTask() {}, failTask() {}, damageFactor: () => 1 },
    state: { boulders: false, script: [], scriptDelay: 0, slam: null, rockDue: 0, rockImpactAt: 0, fallAt: 0, baboonAt: 0, target: null, underneath: 2, shadowCycle: 3, lastHp: 99, phasesWaiting: 0 },
    baboons: [null, null],
    sarcophagi: [],
    boulders: new Set(),
    contacts: new Map(),
    rockTiles: [],
    rubbleAt: 0,
    rubble: [null, null],
    nextRubble: [null, null],
    peels: new Map(),
    dying: false,
    later: (ticks, action) => { timers.push([ticks, action]); },
    setObject: (...args) => objects.push(args),
    graphic: (...args) => graphics.push(args),
    despawn: () => { room.despawned += 1; },
    despawned: 0,
    failPerfect() {},
    maxHit: (base) => base,
    damageFactor: () => 1,
    isStarted: () => true,
    challengePlayers: () => room.players ?? [],
    roomPlayers: () => room.players ?? [],
    ...overrides,
  });
  room.timers = timers;
  room.objects = objects;
  room.graphics = graphics;
  room.sounds = sounds;
  return room;
}

test('a destroyed boulder rolls its last tile and is gone on the next tick', () => {
  const { Location } = require('../dist/game/model/Location');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const walked = [];
  const walkStraight = Shared.walkStraight;
  Shared.walkStraight = (npc, tile) => walked.push([tile.getX(), tile.getY()]);
  try {
    const boulder = {
      __toaBoulder: { cracked: true, life: 9 },
      getHitpoints: () => 0,
      isRegistered: () => true,
      setFlag() {},
      getLocation: () => new Location(3807, 5407, 0),
    };
    const room = babaFixture();
    room.boulders.add(boulder);
    room.tickBoulders([]);
    assert.deepEqual(walked, [[3806, 5407]], 'it takes the step live’s boulder takes after the killing hit');
    assert.equal(room.boulders.size, 0, 'and it is off the field the tick after the hit, not five');
    assert.equal(room.despawned, 1);
  } finally {
    Shared.walkStraight = walkStraight;
  }
});

test('one boulder contact is one hit, and its box is the three tiles its model covers', () => {
  const { Location } = require('../dist/game/model/Location');
  const knockbacks = [];
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const knockback = Shared.knockback;
  Shared.knockback = (player, dx, dy) => knockbacks.push([player.name, dx, dy]);
  const damage = Shared.damage;
  const hurt = [];
  Shared.damage = (target, amount) => hurt.push([target.name, amount]);
  try {
    // Live's hit: a size-3 boulder anchored at 3809 covering x 3809-3811 and a player on its own column.
    const boulder = {
      __toaBoulder: { cracked: false, life: 9 },
      getHitpoints: () => 25,
      isRegistered: () => true,
      setFlag() {},
      getMovementQueue: () => ({ setBlockMovement() {}, reset() {}, addSteps() {}, size: () => 0 }),
      getLocation: () => new Location(3809, 5407, 0),
    };
    const room = babaFixture();
    room.boulders.add(boulder);
    const player = roomPlayer('pushed', 3809, 5409);
    room.players = [player];
    room.tickBoulders([player]);
    const after = knockbacks.length;
    assert.equal(after, 1, 'the knockback');
    assert.deepEqual(knockbacks[0], ['pushed', -5, 0], 'live pushes five tiles');
    room.players = [roomPlayer('east', 3811, 5409)];
    room.tickBoulders(room.players);
    assert.equal(knockbacks.length, after + 1, 'the east column of its three is inside the box');
    // The same contact on the next tick is not a second hit, even if the player is still inside the box.
    room.tickBoulders(room.players);
    assert.equal(knockbacks.length, after + 1, 'a contact is tested once, so a boulder does not chain');
    // And neither is the boulder one wave behind, which is the chain live does not have: the player it threw
    // stays where he is thrown, so a second boulder inside the grace is not a second hit either.
    const behind = { ...boulder, getLocation: () => new Location(3811, 5407, 0) };
    room.boulders.clear();
    room.boulders.add(behind);
    room.tickBoulders(room.players);
    assert.equal(knockbacks.length, after + 1, 'the wave behind does not hit him on the next tick');
    room.forgetContacts(1e9);
    room.tickBoulders(room.players);
    assert.equal(knockbacks.length, after + 2, 'once the grace is up a later wave hits him again');
  } finally {
    Shared.knockback = knockback;
    Shared.damage = damage;
  }
});

test('the pit needs the wall column: one tile past it, the line and the hit three ticks later', () => {
  const { Location } = require('../dist/game/model/Location');
  const knocked = [];
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const knockback = Shared.knockback;
  Shared.knockback = (player, dx) => knocked.push([player.name, dx]);
  try {
    const boulder = {
      __toaBoulder: { cracked: false, life: 9 },
      getHitpoints: () => 25,
      isRegistered: () => true,
      setFlag() {},
      getMovementQueue: () => ({ setBlockMovement() {}, reset() {}, addSteps() {}, size: () => 0 }),
      getLocation: () => new Location(3797, 5407, 0),
    };
    // Standing on the wall column: live pushes him one tile past it (3798 -> 3797).
    const room = babaFixture();
    room.boulders.add(boulder);
    const onWall = roomPlayer('onwall', 3798, 5408);
    room.tickBoulders([onWall]);
    assert.deepEqual(knocked, [['onwall', -1]], 'one tile west, onto 3797');
    assert.deepEqual(room.timers.map(([ticks]) => ticks), [3], 'and the fall resolves three ticks later');
    // Six tiles out, the same capture's surviving case: the push is clamped to the wall and nothing falls.
    const second = babaFixture();
    second.boulders.add({ ...boulder, getLocation: () => new Location(3802, 5407, 0) });
    const far = roomPlayer('far', 3803, 5408);
    second.tickBoulders([far]);
    assert.deepEqual(knocked[1], ['far', -5], 'clamped at the wall, as live’s 39-damage knockback was');
    assert.deepEqual(second.timers.map(([ticks]) => ticks), [1], 'an ordinary boulder hit, no pit');
    // The fall itself: the line, its sound and a hit for what is left, with no animation.
    const pit = babaFixture();
    const victim = roomPlayer('falling', 3797, 5408, { hitpoints: 6 });
    const animations = [];
    victim.performAnimation = (animation) => animations.push(animation);
    const SharedDamage = Shared.damage;
    const hitFor = [];
    Shared.damage = (target, amount) => { hitFor.push([target.name, amount]); target.hitpoints -= amount; };
    try {
      pit.fallIntoPit(victim);
    } finally {
      Shared.damage = SharedDamage;
    }
    assert.deepEqual(hitFor, [['falling', 6]], 'the hit is for what the player has left, not a fixed number');
    assert.deepEqual(victim.sent.messages, ['@mes_hl_red@You\'re pushed straight into a deep pit! Ouch!</col>']);
    assert.deepEqual(victim.sent.sounds, [[519, 0]], 'the hit’s own sound, which live plays');
    assert.deepEqual(animations, [], 'live plays no fall animation at all');
    assert.equal(victim.hitpoints, 0, 'the hit takes the player’s remaining hitpoints');
  } finally {
    Shared.knockback = knockback;
  }
});

test('Ba-Ba is targetable in her digging body from the first throw, and only melee ends the block', () => {
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const BaBa = toaRoomClass('../plugins/minigames/toa/BaBa.TombsOfAmascut', 'APMEKEN_BOSS');
  // The plugin's own combat method and its hit hook, from a second registration under a recording proxy.
  const noop = () => {};
  const registered = [];
  const hooks = {};
  require('../plugins/minigames/toa/BaBa.TombsOfAmascut')(new Proxy({
    core: PluginManager.getCoreApi(),
    onNpcHitModify: (handler) => { hooks.hit = handler; },
    registerNpcCombatMethodProvider: (ids, method) => registered.push(method),
  }, { get: (target, name) => (name in target ? target[name] : noop) }));
  // The room registers hers and then her baboons' method: hers is the one on the six-tick cycle.
  const methods = registered.find((method) => new method().attackSpeed() === 6);
  assert.ok(methods && hooks.hit, 'the combat method and the hit hook are registered');
  let ended = 0;
  const room = Object.assign(Object.create(BaBa.prototype), {
    state: { boulders: true, script: [[1, () => {}]], slam: null },
    isStarted: () => true,
    endBoulders: () => { ended += 1; },
  });
  const baba = { __toaRoom: room, __toaBaba: true, getLocation: () => ({ getX: () => 3810, getY: () => 5406, getZ: () => 0 }) };
  assert.equal(new methods().canAttack(baba), true, "live's digging form carries the Attack option");
  const { CombatType } = PluginManager.getCoreApi();
  const hit = (type) => ({ getAttacker: () => ({ isPlayer: () => true }), getCombatType: () => type });
  hooks.hit({ npc: baba, hit: hit(CombatType.MAGIC) });
  hooks.hit({ npc: baba, hit: hit(CombatType.RANGED) });
  assert.equal(ended, 0, 'magic and ranged fire leaves the boulders rolling and her in the digging body');
  hooks.hit({ npc: baba, hit: hit(CombatType.MELEE) });
  assert.equal(ended, 1, 'melee is what interrupts them');
  // And she does not swing out of a block either: the block's own script owns her. The target here is a real
  // player in the arena, so this is the block's own refusal and not the challenge-area one.
  const inArena = roomPlayer('down', 3800, 5408);
  room.challengePlayers = () => [inArena];
  assert.deepEqual(room.attack(inArena, Raid.styleMethod('melee')), [], 'no swing while a boulder phase runs');
});

test("Ba-Ba's aggro is the descent: the arena's own bounds decide who she takes", () => {
  const { Location } = require('../dist/game/model/Location');
  const { Room } = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Raid = require('../plugins/minigames/toa/RaidState.TombsOfAmascut');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  // The rule is the room's own challenge area, so run `challengePlayers` for real: APMEKEN_BOSS's bounds start
  // at x=3796, the descent lands a player at 3800 and the upper platform is 3790.
  const arenaOf = (players) => {
    const holder = Object.create(Room.prototype);
    holder.def = Shared.ROOMS.APMEKEN_BOSS;
    holder.raid = { players, member: () => ({ ghost: false }), roomFor: () => holder };
    return holder.challengePlayers();
  };
  const upTop = roomPlayer('uptop', 3790, 5407);
  const down = Object.assign(roomPlayer('down', 3800, 5408), { isPlayer: () => false });
  assert.deepEqual(arenaOf([upTop, down]).map((player) => player.name), ['down'],
    'a player still on the upper platform is outside the challenge area');
  const targeted = [];
  const resets = [];
  const baba = {
    getLocation: () => new Location(3815, 5406, 0),
    performAnimation() {},
    getCombat: () => ({
      getTarget: () => room.currentTarget ?? null,
      attack: (player) => { targeted.push(player.name); room.currentTarget = player; },
      reset: () => { resets.push(1); room.currentTarget = null; },
    }),
  };
  const room = babaFixture();
  room.baba = baba;
  room.styledHit = () => 'a swing';
  room.challengePlayers = () => arenaOf([upTop, down]);
  room.takeTarget(room.challengePlayers());
  assert.deepEqual(targeted, ['down'], 'the descent is what arms her, and an attacker up top cannot pull her');
  room.takeTarget(room.challengePlayers());
  assert.deepEqual(targeted, ['down'], 'and she keeps the target she has');
  assert.deepEqual(room.attack(upTop, Raid.styleMethod('melee')), [], 'no swing at a player who has not descended');
  assert.deepEqual(room.attack(down, Raid.styleMethod('melee')), ['a swing'], 'and a swing at one who has');
  // A target who leaves the arena is dropped rather than kept.
  baba.getCombat = () => ({
    getTarget: () => room.currentTarget ?? null,
    attack: (player) => { targeted.push(player.name); room.currentTarget = player; },
    reset: () => { resets.push(1); room.currentTarget = null; },
  });
  room.challengePlayers = () => arenaOf([upTop]);
  room.takeTarget(room.challengePlayers());
  assert.equal(resets.length >= 1, true, 'she lets go of a player who is no longer down there');
});

test('a solo raid gets two baboons, and a party of eight the six live sends', () => {
  const room = babaFixture({ resetSarcophagi() {}, teamSize: 1 });
  room.build();
  assert.equal(room.baboons.length, 2, 'live sends two in a solo raid (352 and 564); ours sent one');
  assert.deepEqual([3, 6, 8].map((size) => {
    const other = babaFixture({ resetSarcophagi() {}, teamSize: size });
    other.build();
    return other.baboons.length;
  }), [3, 4, 6], 'and 3, 4 and 6 at party sizes 3, 6 and 8');
});

test('the slam landing covers its inner rings’ corners and only the tips of its last', () => {
  const { Location } = require('../dist/game/model/Location');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const floorFree = Shared.floorFree;
  Shared.floorFree = () => true;
  const landing = (overrides = {}) => {
    const room = babaFixture(overrides);
    room.baba = { performAnimation() {}, getCombat: () => ({ reset() {}, attack() {} }) };
    room.state.slam = { centre: new Location(3806, 5408, 0), fast: false, target: null, at: 0 };
    const tiles = [];
    room.graphic = (id, tile, options) => tiles.push([tile.getX(), tile.getY(), options?.delay]);
    room.slam([]);
    return tiles;
  };
  try {
    // The five-by-five slam: a solid block, corners included.
    const small = landing();
    assert.equal(small.length, 25, 'the whole five-by-five square: live covers a solid block');
    assert.ok(small.some(([x, y]) => x === 3804 && y === 5406), 'its far corner included');
    // Shaking Things Up's seven-by-seven: rings 1 and 2 solid, ring 3 only the four cardinal tips, which is how
    // live draws it (delay 18 is 2 to 4 tiles over 23 public slams and never a corner).
    const large = landing({ settingsCache: { gap: true, shaking: true, dash: false, japes: false, faith: false } });
    assert.equal(large.length, 29, 'the seven-by-seven square less the twenty non-cardinal tiles of its border');
    const tips = large.filter(([, , delay]) => delay === 18).map(([x, y]) => [x - 3806, y - 5408]);
    assert.deepEqual(tips, [[-3, 0], [0, -3], [0, 3], [3, 0]], 'only the four cardinal tips at delay 18');
    assert.ok(!large.some(([x, y, delay]) => delay === 18 && x !== 3806 && y !== 5408), 'and never a corner of it');
    assert.equal(large.filter(([, , delay]) => delay === 12).length, 16, 'ring 2 stays a solid square with its corners');
  } finally {
    Shared.floorFree = floorFree;
  }
});

test("Ba-Ba's lines are client colour tags, and her Perfect line names the player as every raid room's does", () => {
  const room = babaFixture();
  const player = roomPlayer('unprayed', 3800, 5408);
  player.isPlayer = () => true;
  player.getPrayerActive = () => [];
  let failed = [];
  room.failPerfect = (reason) => failed.push(reason);
  room.baba = { performAnimation() {}, getCombat: () => ({ reset() {}, attack() {} }) };
  room.styledHit = () => ({ getTotalDamage: () => 0 });
  room.challengePlayers = () => [player];
  room.throwRock([player]);
  assert.deepEqual(player.sent.messages, ['@mes_hl_mag@Ba-Ba throws a large boulder at you.</col>'],
    'the client resolves the colour, as live’s `@mes_hl_mag@` does');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const knockback = Shared.knockback;
  Shared.knockback = () => {};
  try {
    room.knockToWall();
  } finally {
    Shared.knockback = knockback;
  }
  assert.equal(player.sent.messages[1], '@mes_hl_mag@Ba-Ba screams and knocks you back!</col>');
  room.attack(player, {});
  const { displayName } = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  assert.ok(displayName(player), 'the fixture player has a name to print');
  assert.deepEqual(failed, [`${displayName(player)} didn't pray against a melee attack.`],
    'the named form the raid rooms print ("<name> lost water from their container", "<name> was hit by an orb")');
});

test('the first block ends in her own body and the second in the coffin form, where she stays', () => {
  const transforms = [];
  const room = babaFixture({
    baba: {
      getCombat: () => ({ reset() {} }),
      getMovementQueue: () => ({ setBlockMovement() {} }),
      performAnimation() {},
      setUntargetable() {},
      setNpcTransformationId: (id) => transforms.push(id),
    },
  });
  room.state.phasesDone = 0; // the room's own start state
  for (let block = 0; block < 2; block++) {
    room.state.boulders = true;
    room.endBoulders();
    assert.equal(room.state.boulders, false, 'the block is over');
  }
  // Live's block-end transformations in one fight are `toa_baba` (11778) at the first and `toa_baba_coffin`
  // (11779) at the second, and she is 11779 from there to her death: 409 then 514 in a rev 243 Expert raid,
  // the same order in 234/03280, 234/00844, 235/03429 and 227/00553.
  assert.deepEqual(transforms, [Npcs.BA_BA, Npcs.BA_BA_2], 'her own body after the first block, the coffin after the second');
});

test('her death is the coffin form, and the room is over on the removal tick', () => {
  const transforms = [];
  let registered = true;
  let started = true;
  let completed = 0;
  const room = babaFixture({
    baba: { getHitpoints: () => 0, setNpcTransformationId: (id) => transforms.push(id), isRegistered: () => registered },
    isStarted: () => started,
    complete: () => { completed += 1; started = false; },
  });
  room.died();
  assert.deepEqual(transforms, [11779], 'live’s `toa_baba_coffin`');
  assert.deepEqual(room.timers, [], 'no timer of ours: the room ends on her body’s removal');
  room.tick();
  assert.equal(completed, 0, 'still on the field with her death animation to run');
  registered = false;
  room.tick();
  assert.equal(completed, 1, 'live’s `del` and “Challenge complete” share a tick');
  room.tick();
  assert.equal(completed, 1, 'and the room completes once');
});

test('a boulder a player’s shot will destroy stops colliding, as the player’s rule from live has it', () => {
  const { Location } = require('../dist/game/model/Location');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const knockbacks = [];
  const knockback = Shared.knockback;
  Shared.knockback = (player, dx) => knockbacks.push([player.name, dx]);
  try {
    // The shot is rolled when it is cast: 25 is what a weak boulder dies to on live (25 of 25), and it is still
    // in the air when the player is inside the boulder's box.
    const boulderWith = (pending) => ({
      __toaBoulder: { cracked: false, life: 9 },
      getHitpoints: () => 25,
      isRegistered: () => true,
      setFlag() {},
      getMovementQueue: () => ({ setBlockMovement() {}, reset() {}, addSteps() {}, size: () => 0 }),
      getLocation: () => new Location(3809, 5407, 0),
      getCombat: () => ({
        getHitQueue: () => ({
          getPendingHitsFrom: (player) => (player.name === 'shooter' ? pending.map((damage) => ({ getTotalDamage: () => damage })) : []),
        }),
      }),
    });
    const player = roomPlayer('shooter', 3810, 5407);
    const room = babaFixture();
    room.players = [player];
    room.boulders.add(boulderWith([25]));
    room.tickBoulders([player]);
    assert.deepEqual(knockbacks, [], 'the boulder is already dead: no knockback and no splat, as on live');
    // One point short of it and the boulder is still alive, so the contact happens as before.
    const short = babaFixture();
    short.players = [player];
    short.boulders.add(boulderWith([24]));
    short.tickBoulders([player]);
    assert.deepEqual(knockbacks, [['shooter', -5]], 'a shot that does not kill it leaves it colliding');
  } finally {
    Shared.knockback = knockback;
  }
});

test('the rock throw, the slam and the rockfall land on live’s tick, not a tick early', (t) => {
  const { Location } = require('../dist/game/model/Location');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const core = PluginManager.getCoreApi();
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  // The clock is the room's own: a countdown armed in the attack phase used to be decremented by the same
  // cycle's room phase and lose its first tick, which put every one of these a tick early.
  let cycle = 1000;
  t.mock.method(core.World, 'getProcessCycle', () => cycle);
  const damage = Shared.damage;
  const floorFree = Shared.floorFree;
  const landed = [];
  Shared.damage = (player, amount) => landed.push([cycle, player.name, amount]);
  Shared.floorFree = () => true;
  const ticking = (overrides = {}) => {
    const room = babaFixture(overrides);
    // The room's real challenge area, so the slam's own return to a target in the arena is the real one.
    room.def = Shared.ROOMS.APMEKEN_BOSS;
    room.baba = {
      getHitpoints: () => 500, getMaxHitpoints: () => 500,
      getLocation: () => new Location(3815, 5406, 0),
      getSize: () => 4,
      getCombat: () => ({ getTarget: () => null, reset() {}, attack() {} }),
      getMovementQueue: () => ({ reset() {}, setBlockMovement() {}, size: () => 0 }),
      getAnimation: () => null,
      performAnimation() {}, setUntargetable() {}, setNpcTransformationId() {}, isRegistered: () => true,
    };
    return room;
  };
  const run = (room, from, to) => { for (cycle = from; cycle <= to; cycle++) room.tick(); };
  try {
    // The rock throw: live's message and its impact are 7 ticks apart (3 of 3 main game, 25 of 31 public).
    const rock = ticking();
    const target = roomPlayer('rocked', 3800, 5408);
    rock.players = [target];
    cycle = 1000;
    rock.throwRock([target]);
    run(rock, 1000, 1010);
    assert.deepEqual(landed.filter(([tick]) => tick >= 1000), [[1007, 'rocked', 39]], 'message + 7');
    // The slam: its shadows go out on the swing and the landing follows them 5 ticks on with Shaking Things Up.
    const slam = ticking({ settingsCache: { gap: true, shaking: true, dash: false, japes: false, faith: false } });
    const slammed = roomPlayer('slammed', 3800, 5408);
    slam.players = [slammed];
    slam.state.shadowCycle = 1;
    cycle = 2000;
    slam.attack(slammed, {});
    run(slam, 2000, 2010);
    assert.deepEqual(landed.filter(([tick]) => tick >= 2000), [[2005, 'slammed', 24]], 'its shadows + 5');
    // The rockfall: the mark is followed by the fall 6 ticks on in the path-0 room.
    const fall = ticking({ pathLevel: () => 0 });
    const under = roomPlayer('under-rock', 3800, 5408);
    fall.players = [under];
    // Two piles already down, so the fall marks the player's tile alone and nothing new is spawned.
    fall.rubble = [{ __toaCover: { pending: 0 } }, { __toaCover: { pending: 0 } }];
    fall.state.fallAt = 3000;
    run(fall, 3000, 3010);
    assert.deepEqual(landed.filter(([tick]) => tick >= 3000).map(([tick, name]) => [tick, name]), [[3006, 'under-rock']],
      'the mark + 6');
  } finally {
    Shared.damage = damage;
    Shared.floorFree = floorFree;
  }
});

test('a rock that lands behind cover draws the cover’s impact, not the rock’s, on the player', () => {
  const { Location } = require('../dist/game/model/Location');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const damage = Shared.damage;
  const hits = [];
  Shared.damage = (player, amount) => hits.push([player.name, amount]);
  try {
    const room = babaFixture();
    const player = roomPlayer('sheltered', 3800, 5408);
    const graphics = [];
    player.performGraphic = (graphic) => graphics.push([graphic.id, graphic.height]);
    const rubble = {
      __toaCover: { kind: 'rubble', pending: 0 },
      getLocation: () => new Location(3800, 5409, 0),
      getSize: () => 1,
      getHitpoints: () => 10,
      setHitpoints() {},
    };
    room.rubble[0] = rubble;
    room.graphic = (id, tile) => graphics.push([id, tile.getX(), tile.getY()]);
    room.landRock([player]);
    assert.deepEqual(graphics, [[1605, 50], [1463, 3800, 5409]],
      'the shared attack’s impact on the player, the rock’s own on the rubble');
    assert.deepEqual(hits, [], 'the cover takes it, so the player takes nothing');
  } finally {
    Shared.damage = damage;
  }
});

test('the boulder knockback is live’s delayed knockdown, and a boulder spawns facing west', () => {
  const { Location } = require('../dist/game/model/Location');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const knockback = Shared.knockback;
  Shared.knockback = () => {};
  try {
    const animations = [];
    const player = roomPlayer('knocked', 3807, 5407);
    player.performAnimation = (animation) => animations.push([animation.getId(), animation.getDelay()]);
    const boulder = {
      __toaBoulder: { cracked: false, life: 9 },
      getHitpoints: () => 25,
      isRegistered: () => true,
      getLocation: () => new Location(3805, 5407, 0),
    };
    const room = babaFixture();
    room.players = [player];
    room.collide(boulder, [player], boulder.getLocation(), 100);
    assert.deepEqual(animations, [[7210, 20]], '`human_knockdown` (7210) with live’s delay of 20');
  } finally {
    Shared.knockback = knockback;
  }
  // The spawn angle: every live boulder add carries `spawnangle=west` before it rolls.
  const spawned = [];
  const room = babaFixture({ spawn: (id, _tile, options) => { spawned.push([id, options?.face]); return null; } });
  room.rollBoulder({ x: 3813, y: 5407 }, false);
  assert.deepEqual(spawned.map(([, face]) => face), [PluginManager.getCoreApi().Direction.WEST.getId()],
    'west, as every live boulder add is');
});

test('her track plays from the challenge start over the raid’s ambience, and the path has its own', (t) => {
  const BaBa = toaRoomClass('../plugins/minigames/toa/BaBa.TombsOfAmascut', 'APMEKEN_BOSS');
  const Apmeken = toaRoomClass('../plugins/minigames/toa/Apmeken.TombsOfAmascut', 'APMEKEN_PUZZLE');
  const Shared = require('../plugins/minigames/toa/Shared.TombsOfAmascut');
  const player = raidPlayer('listener');
  const { raid, room } = raidFixture(t, [player], { def: Shared.ROOMS.APMEKEN_BOSS });
  // The area asks the player's room once a tick, so that is the path driven here: each room off the plugin's own
  // class, in place of the fixture's generic one. Live's ambience (730) plays from the walk in, so a boss room that
  // answered null would leave the arena's own map area - her track - running before her challenge.
  const baba = Object.create(BaBa.prototype);
  baba.stage = 'idle';
  raid.rooms.set(room.key, baba);
  assert.equal(raid.area.getMusicTrack(player), 730, 'the raid’s ambience until her challenge starts');
  baba.stage = 'started';
  assert.equal(raid.area.getMusicTrack(player), 740, 'Ape-ex Predator, the arena’s own track, from the start');
  baba.stage = 'completed';
  assert.equal(raid.area.getMusicTrack(player), 730, 'and the ambience again once the room is over');
  // The path is one of the rooms with a track of its own (741, Test of Companionship); the ambience is the other half.
  const puzzle = Object.create(Apmeken.prototype);
  puzzle.stage = 'idle';
  raid.rooms.set(room.key, puzzle);
  assert.equal(raid.area.getMusicTrack(player), 730, 'the Path of Apmeken opens on the ambience');
  puzzle.stage = 'started';
  assert.equal(raid.area.getMusicTrack(player), 741, 'and plays Test of Companionship while its challenge runs');
  puzzle.stage = 'completed';
  assert.equal(raid.area.getMusicTrack(player), 730, 'the ambience once the path is over');
  raid.rooms.set(room.key, room); // the fixture's own room back, for its teardown
});

test('Ba-Ba routefinds: the body her room creates carries the smart-pathing flag', () => {
  // The engine's own name for it, so the test does not restate the string a plugin might mistype.
  const { Combat } = require('../dist/game/content/combat/Combat');
  const { Location } = require('../dist/game/model/Location');
  const spawned = [];
  const room = babaFixture({
    openBossHud() {},
    spawnSounds() {},
    spawn: (id, tile, options) => {
      const flags = new Set();
      const npc = {
        id, options,
        getLocation: () => new Location(tile.x, tile.y, tile.z ?? 0),
        getHitpoints: () => 100,
        getCombat: () => ({ getTarget: () => null }),
        getMovementQueue: () => ({ reset() {}, setBlockMovement() {} }),
        performAnimation() {},
        setFlag: (key, value = true) => flags.add(`${key}=${value}`),
        hasFlag: (key) => flags.has(`${key}=true`),
      };
      spawned.push(npc);
      return npc;
    },
  });
  room.onStart();
  assert.equal(spawned.length, 1, 'her room creates one body, and it is the one flagged');
  assert.equal(spawned[0].options?.points, 2, 'the body under test is hers');
  assert.equal(spawned[0].hasFlag(Combat.SMART_PATHING_FLAG), true,
    'which chases through the route finder, rebuilt every tick, so what stands in her lane is walked round '
    + 'instead of stopping the engine’s one-checkpoint chase against it');
});
})();
