// Run after `yarn build`: node --test tests/chambers-of-xeric.test.cjs
const assert = require('node:assert/strict');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { Location } = require('../dist/game/model/Location');
const Shared = require('../plugins/minigames/cox/Shared.ChambersOfXeric');
const Layout = require('../plugins/minigames/cox/Layout.ChambersOfXeric');
const CoxMap = require('../plugins/minigames/cox/Map.ChambersOfXeric');
const Parties = require('../plugins/minigames/cox/Parties.ChambersOfXeric');
const RaidModule = require('../plugins/minigames/cox/RaidState.ChambersOfXeric');
const Lobby = require('../plugins/minigames/cox/Lobby.ChambersOfXeric');
const RaidUnit = require('../plugins/minigames/cox/Raid.ChambersOfXeric');
const Storage = require('../plugins/minigames/cox/Storage.ChambersOfXeric');
const Herblore = require('../plugins/minigames/cox/Herblore.ChambersOfXeric');
const Supplies = require('../plugins/minigames/cox/Supplies.ChambersOfXeric');
const Monsters = require('../plugins/minigames/cox/Monsters.ChambersOfXeric');
const IceDemon = require('../plugins/minigames/cox/IceDemon.ChambersOfXeric');
const Thieving = require('../plugins/minigames/cox/Thieving.ChambersOfXeric');
const Tightrope = require('../plugins/minigames/cox/Tightrope.ChambersOfXeric');
const Crabs = require('../plugins/minigames/cox/Crabs.ChambersOfXeric');
const { withRolls } = require('./helpers/roll-hit.cjs');
for (const unit of ['Resources', 'Tekton', 'Muttadiles', 'Vanguards', 'Vasa', 'Scavengers', 'Mystics', 'Shamans', 'Guardians', 'Vespula', 'Olm']) require(`../plugins/minigames/cox/${unit}.ChambersOfXeric`);

/** NPCs the raid spawned. */
const spawned = [];

/** Chat-channels: key -> { members, ranks by username }. */
const channels = new Map();
/** Ironman modes by player: what the Ironman plugin's `ironman:mode` answers. */
const modes = new Map();
const RANKS = { Unranked: -1, Friend: 0, Recruit: 1, Corporal: 2, Sergeant: 3, Lieutenant: 4, Captain: 5, General: 6, Owner: 7 };

function channelView(key) {
  const channel = channels.get(key);
  if (!channel) return null;
  return {
    key, ownerName: key, name: key, members: [...channel.members], kickRank: RANKS.Corporal,
    rankOf: (member) => channel.ranks.get(member.getUsername()) ?? RANKS.Unranked,
  };
}

/** A test's answer to "group-pvm:can-start" (Group Ironman's rules), or null for none. */
let groupPvm = null;
/** A test's answer to "league:boss-locked", or null for none. */
let lockBoss = null;

function fakeApi() {
  return {
    core: PluginManager.getCoreApi(),
    emitCustomEvent(name, payload) {
      if (name === 'side-channels:replace-chat-channel') {
        payload.player.sideChannelGroup = payload.group;
        payload.onMount?.();
      } else if (name === 'friends-chat:channel') {
        const key = payload.key ?? [...channels].find(([, channel]) => channel.members.has(payload.player))?.[0];
        payload.channel = key ? channelView(key) : null;
        payload.ranks = RANKS;
      } else if (name === 'friends-chat:join') {
        channels.get(payload.owner)?.members.add(payload.player);
        payload.joined = true;
      } else if (name === 'friends-chat:leave') {
        for (const channel of channels.values()) channel.members.delete(payload.player);
      } else if (name === 'ironman:mode') {
        payload.mode = modes.get(payload.player) ?? 'none';
      } else if (name === 'group-pvm:can-start') {
        groupPvm?.(payload);
      } else if (name === 'league:boss-locked') {
        lockBoss?.(payload);
      }
    },
    sendMultiChatboxPrompt(player, title, ...args) { player.prompts.push({ title, args }); },
    spawnNpc({ id, x, y, z }) {
      const { NPC } = require('../dist/game/entity/impl/npc/NPC');
      const npc = new NPC(id, new Location(x, y, z));
      spawned.push(npc);
      return npc;
    },
    removeNpc: () => {},
  };
}

function fakePlayer(name, location = new Location(1234, 3566, 0)) {
  const varbits = new Map();
  const attributes = new Map();
  const p = {
    name, location, messages: [], scripts: [], interfaces: [], prompts: [], subs: [], statements: [],
    inventory: [],
    getUsername: () => name, getDisplayName: () => name,
    getHitpoints: () => 99,
    getIndex: () => name.length,
    isPlayer: () => true,
    isNpc: () => false,
    getAsPlayer: () => p,
    isRegistered: () => true,
    getLocation: () => p.location,
    moveTo(location) { p.location = location; },
    setArea() {},
    getArea: () => null,
    getPrivateArea: () => null,
    setPrivateArea() {},
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (text) => p.messages.push(text),
    performAnimation() {},
    getDialogueManager: () => ({ startDialogues: (chain) => p.statements.push(chain) }),
    level: 90,
    getSkillManager: () => ({
      getCombatLevel: () => 100, getTotalLevel: () => 1500, getMaxLevel: () => p.level, getCurrentLevel: () => p.level,
      addExperiences() {},
    }),
    getInventory: () => fakeInventory(p.inventory),
    getEquipment: () => ({ getAmount: () => 0 }),
    getBanks: () => [],
    interfaceId: -1,
    getInterfaceId: () => p.interfaceId,
    getPacketSender() {
      const sender = {
        sendVarbit: (id, value) => { varbits.set(id, value); return sender; },
        getVarbit: (id) => varbits.get(id) ?? 0,
        sendConfig: (id, value) => { varbits.set(`varp${id}`, value); return sender; },
        sendTypedMessage: (type, text) => { p.messages.push(text); (p.typed ??= []).push([type, text]); return sender; },
        sendSong: (id) => { (p.songs ??= []).push(id); return sender; },
        sendJingle: (id) => { (p.jingles ??= []).push(id); return sender; },
        sendInterface: (id) => { p.interfaces.push(id); p.interfaceId = id; return sender; },
        sendInterfaceSet: (id) => { p.interfaces.push(id); p.interfaceId = id; return sender; },
        sendInterfaceDisplayState: () => sender,
        sendString: () => sender,
        sendInterfaceRemoval: () => sender,
        sendSubInterface: (uid, id) => { p.subs.push([uid, id]); return sender; },
        closeSubInterface: (uid) => { p.subs.push([uid, -1]); return sender; },
        sendClientScript: (id, ...args) => { p.scripts.push([id, ...args]); return sender; },
        sendInterfaceFlagsRange: () => sender,
        sendTab: (tab) => sender.sendClientScript(915, tab),
        sendSound: () => sender,
        sendInventory: () => sender,
        sendAreaSound: () => sender,
        sendEnterAmountPrompt: () => sender,
        sendObjectAnimation: () => sender,
        sendGlobalGraphic: () => sender,
        sendCameraShake: (...shake) => { (p.camera ??= []).push(shake); return sender; },
        sendCameraReset: () => { (p.camera ??= []).push('reset'); return sender; },
      };
      return sender;
    },
    varbits,
  };
  return p;
}

/** A 28-slot inventory over a plain array of core Items. */
function fakeInventory(slots) {
  const { Item, ItemDefinition } = PluginManager.getCoreApi();
  const stackable = (id) => ItemDefinition.forId(id)?.isStackable?.() === true;
  const inventory = {
    getItems: () => Array.from({ length: 28 }, (_, slot) => slots[slot] ?? null),
    setItem(slot, item) { slots[slot] = item; return inventory; },
    refreshItems() {},
    getAmount: (id) => slots.reduce((sum, item) => sum + (item?.getId() === id ? item.getAmount() : 0), 0),
    contains: (id) => slots.some((item) => item?.getId() === id),
    getFreeSlots: () => 28 - slots.filter(Boolean).length,
    getAddableAmount: (item) => (stackable(item.getId())
      ? (slots.some((entry) => entry?.getId() === item.getId()) || slots.filter(Boolean).length < 28 ? item.getAmount() : 0)
      : Math.min(item.getAmount(), 28 - slots.filter(Boolean).length)),
    add(item) {
      if (stackable(item.getId())) {
        const slot = slots.findIndex((entry) => entry?.getId() === item.getId());
        if (slot >= 0) { slots[slot] = new Item(item.getId(), slots[slot].getAmount() + item.getAmount()); return inventory; }
      }
      const count = stackable(item.getId()) ? 1 : item.getAmount();
      for (let i = 0; i < count; i++) {
        let slot = 0;
        while (slots[slot]) slot++;
        slots[slot] = new Item(item.getId(), stackable(item.getId()) ? item.getAmount() : 1);
      }
      return inventory;
    },
    delete(id, amount) {
      let left = amount;
      for (let slot = 0; slot < 28 && left > 0; slot++) {
        const item = slots[slot];
        if (item?.getId() !== id) continue;
        const take = Math.min(left, item.getAmount());
        left -= take;
        slots[slot] = item.getAmount() > take ? new Item(id, item.getAmount() - take) : null;
      }
      return inventory;
    },
    deleteAtSlot(slot) { slots[slot] = null; return inventory; },
  };
  return inventory;
}

function give(player, ...ids) {
  const { Item } = PluginManager.getCoreApi();
  for (const id of ids) player.getInventory().add(new Item(id, 1), true);
}

function ticks(count) {
  for (let i = 0; i < count; i++) TaskManager.process();
}

before(() => {
  CachePipeline.initialize();
  RegionManager.init();
  Shared.bind(fakeApi());
});

// ------------------------------------------------------------------ layouts

test('every layout pattern reads as two floors of rooms entered from a direction', () => {
  assert.equal(Layout.PATTERNS.length, 27);
  assert.equal(Layout.LARGE_PATTERNS.length, 3);
  for (const { code, rooms } of Layout.PATTERNS) {
    assert.equal(rooms.length % 2, 0, code);
    const half = rooms.length / 2;
    for (const floor of [rooms.slice(0, half), rooms.slice(half)]) {
      assert.equal(floor[0].kind, 'start', code);
      assert.equal(floor.at(-1).kind, 'end', code);
    }
  }
});

test('a normal raid: two floors, two puzzles, combat rooms from one rotation, always 16x8 chunks', () => {
  for (let i = 0; i < 500; i++) {
    const layout = Layout.normalLayout();
    assert.deepEqual(Layout.sizeOf(layout), { width: 16, height: 8 });
    const rooms = layout.floors.flat().map((chunk) => chunk.room);
    assert.equal(rooms[0], 'RAID_START');
    const puzzles = new Set(rooms.filter((room) => Layout.PUZZLE_ROOMS.includes(room)));
    const slots = layout.floors.flat().filter((chunk) => Layout.PUZZLE_ROOMS.includes(chunk.room)).length;
    // Two puzzles are drawn; a layout with a third puzzle slot repeats any of the four there.
    assert.ok(puzzles.size <= (slots > 2 ? 3 : 2), 'two of the four puzzles');
    const combat = rooms.filter((room) => Layout.ROOMS[room].kind === 'combat');
    // Captures run through a rotation either way round.
    assert.ok(Layout.BOSS_ROTATIONS.flatMap((rotation) => [rotation, [...rotation].reverse()]).some((rotation) => {
      const start = rotation.indexOf(combat[0]);
      return combat.every((room, k) => rotation[(start + k) % rotation.length] === room);
    }), `combat rooms follow a rotation: ${combat}`);
    for (const floor of layout.floors) {
      const tiles = new Set(floor.map((chunk) => `${chunk.x},${chunk.y}`));
      assert.equal(tiles.size, floor.length, 'no two rooms on one spot');
    }
  }
});

test('Challenge Mode is always the same three floors, every combat and puzzle room in it', () => {
  const first = Layout.challengeLayout();
  const second = Layout.challengeLayout();
  assert.equal(first.floors.length, 3);
  assert.deepEqual(first, second);
  const rooms = new Set(first.floors.flat().map((chunk) => chunk.room));
  for (const room of [...Layout.BOSS_ROTATIONS[0], ...Layout.PUZZLE_ROOMS]) assert.ok(rooms.has(room), room);
  // Each floor's end sits right above the next floor's start.
  for (let floor = 0; floor < 2; floor++) {
    const end = first.floors[floor].at(-1);
    const start = first.floors[floor + 1][0];
    assert.deepEqual([end.x, end.y], [start.x, start.y]);
  }
});

// ------------------------------------------------------------------ the map

test('the map: floors on planes 3, 2 (and 1), the Olm beside them, every landing open', () => {
  const free = (map, tile) => (RegionManager.getClipping(tile.getX(), tile.getY(), tile.getZ(), map) & RegionManager.BLOCKED_MASK) === 0;
  for (let i = 0; i < 8; i++) {
    const layout = i === 0 ? Layout.challengeLayout() : Layout.normalLayout();
    const map = CoxMap.createMap(layout);
    assert.deepEqual([...new Set(map.rooms.map((room) => room.plane))], layout.challenge ? [3, 2, 1] : [3, 2]);
    assert.ok(free(map, map.startTile()), 'the first room spawn');
    for (const room of map.rooms) if (room.bound) assert.ok(free(map, map.landing(room.bound)), `${room.key} landing`);
    assert.ok(free(map, map.landing(map.olmEntrance)), 'the Olm chamber entrance');
    assert.ok(map.inOlmChamber(map.olmEntrance));
    assert.equal(map.roomAt(map.startTile())?.key, 'RAID_START');
    map.destroy();
  }
});

test('a room tile turns with its room, an NPC by its south-west corner', () => {
  assert.deepEqual(CoxMap.rotateRoomTile(3, 5, 0), [3, 5]);
  assert.deepEqual(CoxMap.rotateRoomTile(3, 5, 1), [5, 28]);
  assert.deepEqual(CoxMap.rotateRoomTile(3, 5, 2), [28, 26]);
  assert.deepEqual(CoxMap.rotateRoomTile(3, 5, 3), [26, 3]);
  assert.deepEqual(CoxMap.rotateRoomTile(0, 0, 2, 3), [29, 29], 'a 3x3 NPC keeps its footprint in the room');
});

// ------------------------------------------------------------------ parties and the raid

function channelWith(key, ...players) {
  channels.set(key, { members: new Set(players), ranks: new Map(players.map((player, index) => [player.getUsername(), index === 0 ? RANKS.Owner : RANKS.Friend])) });
}

test('parties: a chat-channel is needed, a Recruit makes it, Challenge Mode is the leader\'s toggle', () => {
  Parties.clear();
  const loner = fakePlayer('Loner');
  Lobby.makeParty(loner);
  assert.equal(Parties.all().length, 0);
  const leader = fakePlayer('Leader');
  const friend = fakePlayer('Friend');
  channelWith('Leader', leader, friend);
  Lobby.makeParty(friend);
  assert.equal(Parties.all().length, 0, 'a Friend is below Recruit');
  Lobby.makeParty(leader);
  const party = Parties.partyOf(leader);
  assert.ok(party);
  assert.ok(leader.interfaces.includes(Shared.INTERFACE.PARTY));
  const header = leader.scripts.find(([id]) => id === Shared.SCRIPT.PARTY_HEADER);
  assert.deepEqual(header.slice(1), ['Raiding Party of Leader (2)', 2, 0, 15]);
  const member = leader.scripts.find(([id]) => id === Shared.SCRIPT.PARTY_MEMBER);
  assert.equal(member[2].split('|').length, 4 + Shared.PARTY_SKILLS.length + 1);
  Lobby.clickPartyButton({ player: leader, slot: 9 });
  assert.equal(party.challenge, true);
  assert.equal(leader.varbits.get(Shared.VARBIT.CHALLENGE_MODE), 1);
  assert.equal(leader.varbits.get(Shared.VARBIT.LAYOUT_POOL), Shared.LAYOUT_POOL.FULL, 'Challenge Mode is always the full layout');
  Lobby.clickPartyButton({ player: leader, slot: 1 });
  assert.ok(party.isAdvertised());
  Parties.clear();
});

test('map layouts: Small, Large and Full, with the hole each floor has on live', () => {
  const large = Layout.forPool(Shared.LAYOUT_POOL.LARGE, false);
  assert.ok(large.floors.every((floor) => floor.length === 8), 'eight rooms a floor');
  const combat = large.floors.flat().filter((chunk) => Layout.ROOMS[chunk.room].kind === 'combat').length;
  const puzzles = large.floors.flat().filter((chunk) => Layout.ROOMS[chunk.room].kind === 'puzzle').length;
  assert.deepEqual([combat, puzzles], [5, 3], 'Wiki: five combat rooms and three puzzles');
  const full = Layout.forPool(Shared.LAYOUT_POOL.FULL, false);
  assert.equal(full.challenge, false);
  assert.equal(full.floors.length, 3);
  assert.equal(Layout.forPool(Shared.LAYOUT_POOL.SMALL, true).challenge, true, 'Challenge Mode is always the full layout');
  const ends = (layout) => layout.floors.map((floor) => floor.find((chunk) => chunk.room === 'FLOOR_END_DOWNSTAIRS'));
  assert.deepEqual(ends(large).map((chunk) => chunk.variant), [0, 1], 'hole 29734, then 29735 on the last floor');
  assert.deepEqual(ends(full).map((chunk) => chunk.variant), [0, 0, 1]);
  assert.equal(Layout.sourceOf(ends(full)[1]).chunkY, 640, 'the middle floor has hole 32542');
  assert.equal(Layout.sourceOf(ends(full)[0]).chunkY, 644);
});

test('the party page: scaling, Challenge Mode and the map layout are slots 8, 9 and 10', () => {
  Parties.clear();
  const leader = fakePlayer('Scaler');
  channelWith('Scaler', leader);
  Lobby.makeParty(leader);
  const party = Parties.partyOf(leader);
  Lobby.clickPartyButton({ player: leader, slot: 10 });
  assert.equal(leader.prompts.at(-1).title, 'How large of a layout to generate?');
  leader.prompts.at(-1).args[3]();
  assert.equal(party.layoutPool, Shared.LAYOUT_POOL.LARGE);
  assert.equal(leader.varbits.get(Shared.VARBIT.LAYOUT_POOL), Shared.LAYOUT_POOL.LARGE);
  assert.equal(leader.getAttribute(Shared.ATTR.LAST_LAYOUT), Shared.LAYOUT_POOL.LARGE, 'kept for the next party');
  party.scaling = 50;
  const raid = new RaidModule.Raid(party);
  raid.players.add(leader);
  assert.equal(raid.scale, 50, 'a raid scales to the party\'s scale');
  party.scaling = 0;
  assert.equal(raid.scale, 1);
  raid.destroy();
  Parties.clear();
});

test('team sizes and the completion message are as live has them', () => {
  const Rewards = require('../plugins/minigames/cox/Rewards.ChambersOfXeric');
  assert.equal(Rewards.teamSize(1), 'Solo');
  assert.equal(Rewards.teamSize(3), '3 players');
  assert.equal(Rewards.teamSize(50), '24+ players');
  assert.equal(Shared.formatTicks(905), '9:03');
});

test('a league with the Chambers locked (Shattered Relics) refuses the entrance, before the warning', (t) => {
  Parties.clear();
  const leader = fakePlayer('Locked');
  channelWith('Locked', leader);
  Lobby.makeParty(leader);
  const asked = [];
  lockBoss = (query) => { asked.push(query.name); query.locked = true; };
  t.after(() => { lockBoss = null; });
  Lobby.enterChambers({ player: leader });
  assert.deepEqual(asked, ['Great Olm']);
  assert.equal(leader.statements.length, 0);
  assert.ok(!Parties.partyOf(leader).raid);
});

test('a raid: in, started by the leader, points, a safe death, and out', () => {
  Parties.clear();
  const leader = fakePlayer('Raider');
  channelWith('Raider', leader);
  Lobby.makeParty(leader);
  leader.setAttribute(Shared.ATTR.WARNED, true);
  Lobby.enterChambers({ player: leader });
  const raid = Parties.partyOf(leader).raid;
  assert.ok(raid?.map, 'built on first entry');
  ticks(3 + 2);
  assert.ok(raid.players.has(leader));
  assert.equal(raid.roomAt(leader.location)?.key, 'RAID_START');
  assert.equal(leader.sideChannelGroup, Shared.INTERFACE.PARTY_TAB);

  const passage = { getLocation: () => leader.location, getFace: () => 0 };
  assert.equal(raid.rooms[0].canPass(leader, passage), false, 'not past the first room before the start');
  RaidUnit.startRaid({ player: leader });
  leader.prompts.at(-1).args[1]();
  assert.equal(raid.stage, RaidModule.STAGE.STARTED);
  assert.equal(raid.rooms[0].canPass(leader, passage), true);

  raid.addPoints(leader, 1000);
  assert.equal(leader.varbits.get(`varp${Shared.VARP.PERSONAL_POINTS}`), 1000);
  raid.onDeath(leader);
  assert.equal(raid.pointsOf(leader), 600, 'a death costs 40%');
  assert.equal(raid.totalPoints, 600);

  raid.leave(leader);
  ticks(2);
  assert.deepEqual([leader.location.getX(), leader.location.getY()], [Shared.OUTSIDE.x, Shared.OUTSIDE.y]);
  assert.equal(raid.destroyed, true, 'no one left to lead it');
  ticks(4);
  Parties.clear();
});

test('"Begin the raid." asks again whether the raid may start: someone who entered while it was up counts', () => {
  Parties.clear();
  const leader = fakePlayer('Raider');
  channelWith('Raider', leader);
  Lobby.makeParty(leader);
  leader.setAttribute(Shared.ATTR.WARNED, true);
  Lobby.enterChambers({ player: leader });
  const raid = Parties.partyOf(leader).raid;
  ticks(3 + 2);
  const checks = [];
  // As a Hardcore group would: no one from outside the group.
  groupPvm = (check) => {
    checks.push(check);
    if (check.players.length > 1) { check.allowed = false; check.reason = 'No outsiders.'; }
  };
  try {
    RaidUnit.startRaid({ player: leader });
    assert.equal(checks.at(-1).confirms, true, "the question that follows confirms, so a warning doesn't refuse");
    const outsider = fakePlayer('Outsider');
    outsider.moveTo(leader.getLocation());
    raid.players.add(outsider);
    leader.prompts.at(-1).args[1]();
    assert.equal(raid.stage, RaidModule.STAGE.WAITING, 'not begun');
    assert.equal(checks.length, 2, 'asked again at Begin');
    assert.equal(checks.at(-1).confirms, false, 'Begin is the start itself: a group not yet warned is refused');
    assert.ok(leader.messages.includes('No outsiders.'));
  } finally {
    groupPvm = null;
    Parties.clear();
  }
});

test('a death with few points costs the team 5% instead', () => {
  const party = new Parties.Party(fakePlayer('Lead'), { key: 'Lead' });
  const raid = new RaidModule.Raid(party);
  raid.map = { inOlmChamber: () => false, roomAt: () => null };
  raid.respawn = new Location(1, 1, 0);
  const rich = fakePlayer('Rich');
  const poor = fakePlayer('Poor');
  raid.original.add('Rich').add('Poor');
  raid.addPoints(rich, 10000);
  raid.addPoints(poor, 100);
  raid.onDeath(poor);
  assert.equal(raid.pointsOf(poor), 100, 'kept: under 5% of the total');
  assert.equal(raid.totalPoints, 10100 - Math.floor(10100 * 0.05));
  raid.destroyed = true;
});

test('a destroyed raid keeps no rejoin entries for raiders who never came back', () => {
  const party = new Parties.Party(fakePlayer('Gone'), { key: 'Gone' });
  const raid = new RaidModule.Raid(party);
  const { rejoining } = RaidModule._test;
  rejoining.set('Gone', raid);
  rejoining.set('Elsewhere', { destroyed: false });
  raid.destroy('empty');
  assert.equal(rejoining.has('Gone'), false, 'this raid is no longer held');
  assert.equal(rejoining.has('Elsewhere'), true, 'another raid entry stays');
  rejoining.delete('Elsewhere');
  Parties.clear();
});

// ------------------------------------------------------------------ phase 2: supplies

test('storage: stackables share a slot, others take one each, within the size', () => {
  const list = [];
  assert.equal(Storage.addTo(list, 3, 20799, 20), 20, 'kindling stacks');
  assert.equal(Storage.addTo(list, 3, 20799, 5), 5);
  assert.equal(Storage.addTo(list, 3, 20802, 5), 2, 'two slots left for gourds');
  assert.equal(list.length, 3);
  assert.equal(Storage.takeFrom(list, 20799, 30), 25);
  assert.equal(list.length, 2);
  assert.deepEqual(Storage.TIERS.map((tier) => [tier.personal, tier.shared]), [[25, 0], [30, 250], [60, 500], [90, 1000], [120, 1500]]);
  assert.ok(Storage.sharedItem(20801) && Storage.sharedItem(10010) && Storage.sharedItem(25765));
  assert.ok(!Storage.sharedItem(4151), 'a whip is not a raid item');
});

test('herblore: the strength made follows the level, overloads come out no stronger', () => {
  const herbalist = fakePlayer('Herbalist');
  herbalist.level = 80;
  give(herbalist, 20905, 20910, 20801);
  const [elder] = Herblore.mixable(herbalist);
  assert.equal(elder.outcome, 20924, 'elder (+) at 80');
  herbalist.level = 50;
  assert.equal(Herblore.mixable(herbalist)[0].outcome, 20916, 'elder (-) at 50');

  herbalist.inventory.length = 0;
  herbalist.level = 80;
  give(herbalist, 20902, 20924, 20936, 20948);
  const overload = Herblore.mixable(herbalist).find((recipe) => recipe.potion === Herblore.OVERLOAD);
  assert.equal(overload.outcome, 20992, 'strong potions make a normal overload at 80');
  assert.ok(Herblore.mixOne(herbalist, 20992));
  assert.equal(herbalist.getInventory().getAmount(20992), 1);
  assert.equal(herbalist.getInventory().getAmount(20924), 0, 'the potions are used');
});

test('supplies: potion and food points go to their maker, more when someone else uses them', () => {
  const party = new Parties.Party(fakePlayer('Brewer'), { key: 'Brewer' });
  const raid = new RaidModule.Raid(party);
  raid.stage = RaidModule.STAGE.STARTED;
  const brewer = fakePlayer('Brewer');
  const drinker = fakePlayer('Drinker');
  for (const player of [brewer, drinker]) {
    raid.players.add(player);
    raid.original.add(player.getUsername());
    player.setAttribute(RaidModule.ATTR_RAID, raid);
  }
  const made = { [Supplies.META_MAKER]: 'Brewer' };
  Supplies.drank({ player: drinker, itemId: 20995, meta: made });
  assert.equal(raid.pointsOf(brewer), 600, 'an overload (+) sip by someone else: 400 x 1.5');
  Supplies.drank({ player: drinker, itemId: 20993, meta: made });
  assert.equal(raid.pointsOf(brewer), 600, 'a re-sip while the last is working gives nothing');
  Supplies.drank({ player: drinker, itemId: 20921 });
  assert.equal(raid.pointsOf(brewer), 600, 'nobody made a potion with no maker');

  Supplies.ate({ player: brewer, itemId: 20868, heal: 20, meta: made });
  assert.equal(raid.pointsOf(brewer), 600 + 4 + 8 * 6, 'a kyren fish eaten by its cook');

  const request = { player: drinker, area: 'chambers-of-xeric', inside: false };
  Supplies.potionArea(request);
  assert.equal(request.inside, true);
  raid.destroy();
});

// ------------------------------------------------------------------ phase 3: scaling and puzzles

test('scaling follows the Wiki DPS calculator (CM Tekton at 126 combat, 99 Hitpoints)', () => {
  const expected = { 1: [450, 585, 246], 2: [900, 631, 248], 3: [900, 637, 250], 4: [1350, 643, 284] };
  for (const [size, [hp, attack, defence]] of Object.entries(expected)) {
    const scaled = Monsters.scale(7540, { size: Number(size), maxCombat: 126, maxHitpoints: 99, challenge: true });
    assert.deepEqual([scaled.hitpoints, scaled.stats[0], scaled.stats[2], scaled.stats[4]], [hp, attack, defence, defence], `size ${size}`);
  }
  for (const monster of Monsters.MONSTERS) {
    const solo = Monsters.scale(monster.ids[0], { size: 1, maxCombat: 126, maxHitpoints: 99 });
    if (!Monsters.ID.OLM_HEAD.has(monster.ids[0]) && !Monsters.ID.OLM_CLAWS.has(monster.ids[0]) && !Monsters.ID.GUARDIAN.has(monster.ids[0])) {
      assert.equal(solo.hitpoints, monster.hp, `${monster.name} solo keeps its base hitpoints`);
    }
  }
  assert.equal(Monsters.scale(7551, { size: 1, maxCombat: 126, maxHitpoints: 99 }).hitpoints, 800, 'the Olm head solo');
});

test('a Guardian hits 33 in Challenge Mode and 20 in Normal, Tekton 78 and 52 (Wiki)', () => {
  const solo = { size: 1, maxCombat: 126, maxHitpoints: 99 };
  assert.equal(Monsters.scale(7569, solo).maxHit, 20, 'Wiki: 20 Normal');
  assert.equal(Monsters.scale(7569, { ...solo, challenge: true }).maxHit, 33, 'Wiki: 33 Challenge Mode');
  // A guardian scaled by a party grows from 33, not from the 29 its Normal max hit would give.
  assert.equal(Monsters.scale(7569, { ...solo, size: 3, challenge: true }).maxHit, 35);
  assert.equal(Monsters.scale(7540, solo).maxHit, 52);
  assert.equal(Monsters.scale(7540, { ...solo, challenge: true }).maxHit, 78, 'Wiki, Tekton: 78 Challenge Mode');
});

test('the ice demon follows rsprox captures: the storm bar, the boulder flight, the burst pattern', () => {
  // One 28-kindling brazier thaws 0.71% of the storm a tick (captured: about 0.75%).
  assert.equal(IceDemon.thawRate(28), 71);
  assert.equal(IceDemon.stormFill(10000), 100);
  assert.equal(IceDemon.stormFill(9929), 99);
  assert.equal(IceDemon.stormFill(99), 0);
  // The boulder lands 2 ticks after it is thrown within 3 tiles, 3 ticks at 4-5.
  assert.deepEqual([1, 3, 4, 5].map(IceDemon.boulderCycles), [60, 60, 90, 90]);
  // Ice Burst: nine tiles, the centre first and each side 3 client cycles after the last.
  assert.equal(IceDemon.BURST_TILES.length, 9);
  assert.deepEqual(IceDemon.BURST_TILES[0], [0, 0, 0]);
  assert.equal(new Set(IceDemon.BURST_TILES.map(([dx, dy]) => `${dx},${dy}`)).size, 9);
  assert.deepEqual([...new Set(IceDemon.BURST_TILES.map(([, , delay]) => delay))], [0, 3, 6, 9, 12]);
});

test('Tekton follows rsprox captures: swings before the anvil, anvil heals', () => {
  const Tekton = require('../plugins/minigames/cox/Tekton.ChambersOfXeric');
  assert.deepEqual(Tekton.SWINGS, { FIRST: 9, AFTER_REPAIR: 16, ENRAGED: 6 });
  assert.equal(Tekton.anvilHeal(8400), 85);
});

test('Tekton and defence specials (Wiki): the first DWH or elder maul special lands, failed ones still drain', () => {
  const Tekton = require('../plugins/minigames/cox/Tekton.ChambersOfXeric');
  const { HitDamage } = require('../dist/game/content/combat/hit/HitDamage');
  const { HitMask } = require('../dist/game/content/combat/hit/HitMask');
  const methods = {};
  for (const file of ['DragonWarhammer', 'ElderMaul', 'BandosGodsword']) {
    require(`../plugins/combat/specials/${file}.SpecialAttack`)({
      core: PluginManager.getCoreApi(),
      registerCombatSpecial: (entry) => { methods[entry.id] = entry.combatMethod; },
      emitCustomEvent: (name, event) => { if (name === 'combat-special:missed-drain') Tekton.missedDrain(event); },
    });
  }
  const npc = (id, defence) => ({
    defence,
    getId: () => id,
    isPlayer: () => false,
    isNpc: () => true,
    getAsNpc() { return this; },
    performGraphic() {},
    getCurrentLevel() { return this.defence; },
    setCurrentLevels(skill, level) { this.defence = Math.max(0, level); },
    getDefenceLevel() { return this.defence; },
    setDefenceLevel(level) { this.defence = Math.max(0, level); },
  });
  const raider = (specialId, activated = true) => ({
    isPlayer: () => true,
    getAsPlayer() { return this; },
    isSpecialActivated: () => activated,
    getCombatSpecial: () => ({ getId: () => specialId }),
    sendMessage() {},
  });
  const impact = (attacker, target, damage, accurate) => ({
    getAttacker: () => attacker, getTarget: () => target, getTotalDamage: () => damage, isAccurate: () => accurate,
  });
  const swing = (attacker, target, rolled = 0) => {
    const roll = { attacker, target, forceAccurate: false };
    Tekton.guaranteeFirstSpecial(roll);
    const event = { attacker, target, damage: new HitDamage(rolled, rolled > 0 ? HitMask.RED : HitMask.BLUE), accurate: roll.forceAccurate };
    Tekton.landGuaranteedSpecial(event);
    return { forced: roll.forceAccurate, accurate: event.accurate, damage: event.damage.getDamage() };
  };

  // The first DWH / elder maul special on a Tekton is accurate and deals damage; only one.
  const tekton = npc(7540, 205);
  const dwh = raider('dragon_warhammer');
  assert.deepEqual(swing(raider('dragon_warhammer', false), tekton), { forced: false, accurate: false, damage: 0 }, 'a normal swing');
  assert.deepEqual(swing(raider('bandos_godsword'), tekton), { forced: false, accurate: false, damage: 0 }, 'not a BGS');
  assert.deepEqual(swing(dwh, tekton, 0), { forced: true, accurate: true, damage: 1 }, 'a rolled 0 still damages');
  assert.deepEqual(swing(raider('elder_maul'), tekton), { forced: false, accurate: false, damage: 0 }, 'only the first');
  const enraged = npc(7544, 205);
  assert.deepEqual(swing(raider('elder_maul'), enraged, 40), { forced: true, accurate: true, damage: 40 }, 'every Tekton form, its own first');
  assert.deepEqual(swing(dwh, npc(7413, 100)), { forced: false, accurate: false, damage: 0 }, 'not Tekton');

  // A failed DWH or elder maul special drains 5% of his Defence; a failed BGS 10 levels.
  methods.dragon_warhammer.handleAfterHitEffects(impact(dwh, tekton, 0, true));
  assert.equal(tekton.defence, 195, 'DWH dealing no damage: 205 - floor(10.25)');
  methods.elder_maul.handleAfterHitEffects(impact(dwh, tekton, 0, false));
  assert.equal(tekton.defence, 186, 'elder maul miss: 195 - floor(9.75)');
  methods.bandos_godsword.handleAfterHitEffects(impact(dwh, tekton, 0, false));
  assert.equal(tekton.defence, 176, 'BGS miss: 10 levels');
  methods.dragon_warhammer.handleAfterHitEffects(impact(dwh, tekton, 30, true));
  assert.equal(tekton.defence, 124, 'a damaging Smash is the usual 30%');

  const other = npc(7413, 100);
  methods.dragon_warhammer.handleAfterHitEffects(impact(dwh, other, 0, true));
  methods.elder_maul.handleAfterHitEffects(impact(dwh, other, 0, false));
  methods.bandos_godsword.handleAfterHitEffects(impact(dwh, other, 0, false));
  assert.equal(other.defence, 100, 'other monsters lose nothing to a failed special');
});

test('puzzle rules from the Wiki: brazier, chest and grub rolls, stuns, tightrope guards', () => {
  assert.equal(IceDemon.lightChance(1), 0.08);
  assert.ok(Math.abs(IceDemon.lightChance(99) - 0.78) < 1e-9);
  assert.equal(Thieving.openChance(1, false), 0.39);
  assert.ok(Math.abs(Thieving.openChance(99, true) - 0.82) < 1e-9);
  for (let i = 0; i < 200; i++) {
    const grubs = Thieving.grubsFound(99);
    assert.ok(grubs >= 2 && grubs <= 3);
    assert.equal(Thieving.grubsFound(20), 1);
    const stun = Crabs.stunTicks(1);
    assert.ok(stun >= 50 && stun <= 60);
  }
  assert.deepEqual(Tightrope.counts(1), { rangers: 2, mages: 2 });
  assert.deepEqual(Tightrope.counts(10), { rangers: 4, mages: 4 });
});

test('a Challenge Mode raid loads every room without errors', () => {
  Parties.clear();
  spawned.length = 0;
  const leader = fakePlayer('Challenger');
  channelWith('Challenger', leader);
  Lobby.makeParty(leader);
  Lobby.clickPartyButton({ player: leader, slot: 9 });
  leader.setAttribute(Shared.ATTR.WARNED, true);
  Lobby.enterChambers({ player: leader });
  const raid = Parties.partyOf(leader).raid;
  ticks(5);
  assert.equal(raid.challenge, true);
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args.map(String).join(' '));
  try {
    RaidUnit.startRaid({ player: leader });
    leader.prompts.at(-1).args[1]();
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(warnings, []);
  const keys = raid.rooms.map((room) => room.key);
  for (const key of ['ICE_DEMON', 'CREATURE_KEEPER', 'DEATHLY_ROOM', 'CRAB_PUZZLE']) assert.ok(keys.includes(key), key);
  const demon = spawned.find((npc) => npc.getId() === 7584);
  assert.ok(demon, 'the frozen ice demon');
  assert.equal(demon.getMaxHitpoints(), Monsters.scale(7584, raid.scaling).hitpoints, 'scaled at spawn');
  assert.ok(spawned.some((npc) => npc.getId() === 7586), 'an icefiend');
  // rsprox captures: the bar reaching 0 thaws the storm; the demon turns hostile 8 ticks later.
  const ice = raid.rooms.find((room) => room.key === 'ICE_DEMON');
  demon.isRegistered = () => true;
  ice.stormLeft = 50;
  ice.tick();
  assert.equal(ice.stage, 'thawing');
  assert.equal(ice.icefiends.size, 0);
  ticks(8);
  assert.equal(ice.stage, 'fighting');
  assert.equal(demon.getNpcTransformationId(), 7585);
  assert.equal(demon.getCombatXpMultiplier(), 1.075, 'Wiki, Ice demon: +7.5% in Challenge Mode');
  // Its third comes off the rolled hitsplat, before the hitpoints cap: at 2 hitpoints a ranged hit of
  // 30 still kills (taken off after the cap, 2 / 3 was 0 and the demon couldn't die).
  const { CombatType } = PluginManager.getCoreApi();
  leader.getCombat = () => ({ getPreviousCast: () => null, getSelectedSpell: () => null });
  leader.getEquipment = () => ({ getItems: () => [] });
  const rolledHit = (value) => {
    const damage = { value, getDamage() { return this.value; }, setDamage(v) { this.value = v; } };
    const hit = withRolls({
      getAttacker: () => leader, getCombatType: () => CombatType.RANGED, getSpell: () => null,
      getHits: () => [damage], updateTotalDamage() {}, getTotalDamage: () => damage.value,
    });
    return { damage, hit };
  };
  const rolled = rolledHit(30);
  RaidUnit.roomNpcRolledHit({ target: demon, hit: rolled.hit, damage: rolled.damage });
  assert.equal(rolled.damage.value, 10, 'a third of the roll');
  assert.equal(rolled.hit.rolledResistance, true);
  ice.modifyHit(demon, rolled.hit);
  assert.equal(rolled.damage.value, 10, 'not taken off again as it lands');
  const unrolled = rolledHit(30);
  ice.modifyHit(demon, unrolled.hit);
  assert.equal(unrolled.damage.value, 10, 'a hitsplat nothing rolled still lands as a third');
  const burn = rolledHit(3);
  burn.hit.isStatusDamage = () => true;
  burn.hit.getAttackWeapon = () => null;
  ice.modifyHit(demon, burn.hit);
  assert.equal(burn.damage.value, 3, 'a burn is no attack: it lands whole');
  // rsprox captures: Vasa's special runs 13 ticks from 7409 to lighting his next crystal.
  const vasa = raid.rooms.find((room) => room.key === 'VASA_NISTIRIO');
  vasa.vasa.isRegistered = () => true;
  vasa.special();
  assert.equal(vasa.state, 'special');
  ticks(12);
  assert.equal(vasa.state, 'special');
  ticks(1);
  assert.equal(vasa.state, 'aiming');
  for (let i = 0; i < 4 && vasa.state === 'aiming'; i++) ticks(1);
  assert.equal(vasa.state, 'walking');
  assert.ok(vasa.crystals.some(Boolean), 'a crystal is lit');
  assert.ok(spawned.some((npc) => npc.getId() === 7602), 'the corrupted scavenger');
  assert.ok(spawned.filter((npc) => npc.getId() === 7576).length === 4, 'four crabs');
  assert.ok(spawned.some((npc) => npc.getId() === 7540), 'Tekton at his anvil');
  assert.equal(spawned.filter((npc) => npc.getId() === 7525).length, 3, 'three buried vanguards');
  assert.ok(spawned.some((npc) => npc.getId() === 7565), 'Vasa asleep');
  assert.ok(spawned.some((npc) => npc.getId() === 7564), 'the meat tree');
  assert.equal(spawned.find((npc) => npc.getId() === 7540).getMaxHitpoints(), Monsters.scale(7540, raid.scaling).hitpoints);
  assert.equal(spawned.filter((npc) => [7604, 7605, 7606].includes(npc.getId())).length, 3, 'three mystics solo');
  assert.equal(spawned.filter((npc) => [7573, 7574].includes(npc.getId())).length, 2, 'two shamans solo');
  const guardian = spawned.find((npc) => npc.getId() === 7569);
  const Guardians = require('../plugins/minigames/cox/Guardians.ChambersOfXeric');
  assert.equal(guardian.getMaxHitpoints(), Guardians.guardianHitpoints(1, 90, true), 'Wiki: 151 x (1 + team/2) + mining x team, +50% CM');
  assert.equal(Guardians.maxHitOf(guardian), Monsters.scale(7569, raid.scaling).maxHit, 'the shared scaling\'s max hit');
  assert.equal(Monsters.scale(7569, raid.scaling).maxHit, 31, 'this raid\'s raider has 90 Hitpoints; maxed, 33');
  assert.ok(raid.olmRoom, 'the Olm\'s chamber has its room');
  assert.equal(raid.olmRoom.totalPhases, 3, 'solo: three claw phases, then the final stand');
  assert.equal(raid.roomAt(raid.map.olmTile(3232, 5734)), raid.olmRoom);
  for (let i = 0; i < 20; i++) raid.tick();
  raid.destroy();
  Parties.clear();
});

/** A solo raid begun by a raider on 126 combat and 99 Hitpoints, who scales the monsters to their Wiki stats. */
function maxedRaid(name, challenge) {
  Parties.clear();
  spawned.length = 0;
  const leader = fakePlayer(name);
  leader.level = 99;
  const skills = leader.getSkillManager;
  leader.getSkillManager = () => ({ ...skills(), getCombatLevel: () => 126 });
  channelWith(name, leader);
  Lobby.makeParty(leader);
  if (challenge) {
    Lobby.clickPartyButton({ player: leader, slot: 9 });
  } else {
    Lobby.clickPartyButton({ player: leader, slot: 10 });
    leader.prompts.at(-1).args[5]();
  }
  leader.setAttribute(Shared.ATTR.WARNED, true);
  Lobby.enterChambers({ player: leader });
  const raid = Parties.partyOf(leader).raid;
  ticks(5);
  RaidUnit.startRaid({ player: leader });
  leader.prompts.at(-1).args[1]();
  assert.equal(raid.challenge, challenge);
  assert.deepEqual([raid.scaling.maxCombat, raid.scaling.maxHitpoints], [126, 99]);
  return { leader, raid };
}

test('the Vanguards give the Wiki\'s combat XP bonus for each form in both modes, through their shuffles', () => {
  // Wiki (Vanguard, revision 15402259), at the stats a maxed raider scales them to: melee 7.5% and
  // 12.5% in Challenge Mode, ranged 5% and 7.5%, magic 27.5% and 40%.
  const WIKI = { false: { 7527: 1.075, 7528: 1.05, 7529: 1.275 }, true: { 7527: 1.125, 7528: 1.075, 7529: 1.4 } };
  for (const challenge of [false, true]) {
    const { leader, raid } = maxedRaid(challenge ? 'VanguardsCm' : 'Vanguards', challenge);
    const room = raid.rooms.find((candidate) => candidate.key === 'VANGUARD');
    assert.equal(room.vanguards.length, 3);
    for (const npc of room.vanguards) npc.isRegistered = () => true;
    leader.moveTo(room.vanguards[0].getLocation().clone());
    ticks(1);
    assert.equal(room.stage, 'rising', 'a raider beside them wakes them');
    // rsprox captures: they take their roles 5 ticks after stirring.
    ticks(5);
    assert.equal(room.stage, 'fighting');
    const check = (when) => {
      for (const npc of room.vanguards) {
        assert.equal(npc.getCombatXpMultiplier(), WIKI[challenge][npc.__coxForm], `${npc.__coxForm}, ${challenge ? 'Challenge Mode' : 'Normal'}, ${when}`);
      }
    };
    assert.deepEqual(room.vanguards.map((npc) => npc.getNpcTransformationId()).sort(), [7527, 7528, 7529]);
    check('risen');
    room.shuffle();
    assert.ok(room.vanguards.every((npc) => npc.getNpcTransformationId() === 7526), 'in their shells');
    // They stand up 9-13 ticks later, once all are on their spots. Nothing walks in this test.
    for (const npc of room.vanguards) npc.setLocation(room.spots[npc.__coxSpot].clone());
    ticks(13);
    assert.equal(room.stage, 'fighting');
    assert.deepEqual(room.vanguards.map((npc) => npc.getNpcTransformationId()).sort(), [7527, 7528, 7529]);
    check('after a shuffle');
    raid.destroy();
    Parties.clear();
  }
});

test('the Ice demon of a Normal raid gives the formula\'s 2.5% (Wiki, Ice demon: Normal mode)', () => {
  const { raid } = maxedRaid('IceNormal', false);
  const ice = raid.rooms.find((room) => room.key === 'ICE_DEMON');
  const demon = spawned.find((npc) => npc.getId() === 7584);
  demon.isRegistered = () => true;
  ice.stormLeft = 50;
  ice.tick();
  ticks(8);
  assert.equal(ice.stage, 'fighting');
  assert.equal(demon.getNpcTransformationId(), 7585);
  assert.equal(demon.getCombatXpMultiplier(), 1.025);
  raid.destroy();
  Parties.clear();
});

// ------------------------------------------------------------------ phase 6: the Great Olm

test('the Great Olm rises when the barrier is passed: head, claws and a power', () => {
  Parties.clear();
  spawned.length = 0;
  const leader = fakePlayer('Olmer');
  channelWith('Olmer', leader);
  Lobby.makeParty(leader);
  leader.setAttribute(Shared.ATTR.WARNED, true);
  Lobby.enterChambers({ player: leader });
  const raid = Parties.partyOf(leader).raid;
  ticks(5);
  RaidUnit.startRaid({ player: leader });
  leader.prompts.at(-1).args[1]();
  const olm = raid.olmRoom;
  leader.location = raid.map.olmTile(3232, 5740);
  olm.rise();
  // rsprox 3389: the parts come with the rising locs in their dormant forms (7551/7552/7550)
  // and are transformed into the risen ones (7554/7555/7553) when the locs turn, 6 ticks in.
  const head = olm.head;
  assert.equal(head.getRealId(), 7551, 'the head spawns dormant');
  assert.equal(head.getId(), 7551, 'with no Attack option to click');
  // The test's bare NPC is not in a world's registry; the room transforms a registered one.
  head.isRegistered = () => true;
  ticks(1);
  assert.equal(head.getNpcTransformationId(), -1, 'still dormant a tick in');
  ticks(5);
  assert.equal(head.getNpcTransformationId(), 7554, 'risen 6 ticks in');
  ticks(9);
  assert.ok(spawned.some((npc) => npc.getId() === 7554), 'the head');
  assert.ok(spawned.some((npc) => npc.getId() === 7555) && spawned.some((npc) => npc.getId() === 7553), 'both claws');
  assert.ok([0, 1, 2].includes(olm.power), 'a power');
  assert.equal(olm.head.getMaxHitpoints(), Monsters.scale(7554, raid.scaling).hitpoints);
  assert.ok(olm.inChamber(leader.location));
  assert.equal(olm.zoneWithMostPlayers(), 1, 'the middle');
  raid.destroy();
  Parties.clear();
});

// rsprox 234/00820 and 234/03282: every volley of falling crystals, between sides and in the final
// stand, sends cam_shake on slots 0-2 with random 2-5 each; the camera resets as the Olm rises.
test('the falling crystals shake the Olm chamber every volley, and the rise stills it', () => {
  Parties.clear();
  spawned.length = 0;
  const leader = fakePlayer('Shaken');
  channelWith('Shaken', leader);
  Lobby.makeParty(leader);
  leader.setAttribute(Shared.ATTR.WARNED, true);
  Lobby.enterChambers({ player: leader });
  const raid = Parties.partyOf(leader).raid;
  ticks(5);
  RaidUnit.startRaid({ player: leader });
  leader.prompts.at(-1).args[1]();
  const olm = raid.olmRoom;
  leader.location = raid.map.olmTile(3232, 5740);
  leader.getCombat = () => ({ getHitQueue: () => ({ addPendingDamage() {} }) });
  olm.transitionCrystals(28, false);
  ticks(32);
  const camera = leader.camera ?? [];
  const shakes = camera.filter((entry) => entry !== 'reset');
  assert.equal(shakes.length, 15 * 3, '15 volleys, three slots each');
  for (const [i, [slot, random, sine, frequency]] of shakes.entries()) {
    assert.equal(slot, i % 3);
    assert.ok(random >= 2 && random <= 5, `random ${random}`);
    assert.deepEqual([sine, frequency], [0, 0]);
  }
  assert.equal(camera.at(-1), 'reset', 'stilled after the last volley');
  assert.equal(camera.indexOf('reset'), camera.length - 1);

  leader.camera = [];
  leader.varbits.set(16108, 1); // option_camera_effect_olm_disabled
  olm.transitionCrystals(4, false);
  ticks(6);
  assert.deepEqual(leader.camera, ['reset'], 'no shake with the row off');

  leader.varbits.set(16108, 0);
  const inside = leader.location;
  leader.camera = [];
  olm.transitionCrystals(28, false);
  ticks(1);
  leader.location = new Location(1234, 3566, 0);
  ticks(2);
  assert.equal(leader.camera.at(-1), 'reset', 'a raider who leaves the chamber mid-volley is stilled');
  leader.location = inside;
  leader.camera = [];
  olm.transitionCrystals(28, false);
  ticks(1);
  raid.destroy();
  ticks(2);
  assert.equal(leader.camera.at(-1), 'reset', 'a raid ended mid-volley stills its raiders');
  Parties.clear();
});

// rsprox 234/03276 (the Molch shamans): a jump landing on the player shakes their camera the tick
// after (cam_shake slot 0, random 10, sine 5); one landing beside them does not. It ends 2 ticks later
// (227/910535 t1239-1241, 227/910565 t925-927, 227/910613 t891-893, 231/911269 t14944-14946).
test('a shaman jump shakes the camera of the raiders it lands on, a tick later', () => {
  const { ShamansRoom } = require('../plugins/minigames/cox/Shamans.ChambersOfXeric');
  const blocked = RegionManager.blocked;
  RegionManager.blocked = () => false;
  try {
    const target = fakePlayer('Crushed', new Location(3300, 5260, 0));
    const beside = fakePlayer('Beside', new Location(3302, 5260, 0));
    const off = fakePlayer('Off', new Location(3301, 5261, 0));
    off.varbits.set(16107, 1); // option_camera_effect_shamans_disabled
    const room = Object.create(ShamansRoom.prototype);
    Object.assign(room, { raid: { map: {} }, hurt: new Set() });
    room.raiders = () => [target, beside, off];
    room.hurtBy = () => {};
    room.engage = () => {};
    const npc = {
      location: new Location(3295, 5265, 0),
      getLocation() { return this.location; },
      moveTo(location) { this.location = location; },
      isRegistered: () => true,
      performAnimation() {},
      getCombat: () => ({ reset() {}, attack() {} }),
    };
    assert.equal(room.jump(npc, target), true);
    ticks(6);
    assert.equal(target.camera, undefined, 'nothing on the landing tick');
    ticks(1);
    assert.deepEqual(target.camera, [[0, 10, 5, 0]]);
    assert.equal(beside.camera, undefined, 'two tiles off the landing');
    ticks(1);
    assert.deepEqual(target.camera, [[0, 10, 5, 0]], 'still shaking a tick later');
    ticks(1);
    assert.deepEqual(target.camera, [[0, 10, 5, 0], 'reset']);
    ticks(5);
    assert.equal(target.camera.length, 2, 'one reset');
    assert.equal(beside.camera, undefined);
    assert.equal(off.camera, undefined, 'the row off: no shake, so no reset');
  } finally {
    RegionManager.blocked = blocked;
  }
});

// ------------------------------------------------------------------ phase 7: rewards

test('rewards follow the Wiki: unique odds, common amounts, target times', () => {
  const Rewards = require('../plugins/minigames/cox/Rewards.ChambersOfXeric');
  // 8,676 points per 1%; 570,000 points per roll at most.
  let hits = 0;
  for (let i = 0; i < 20000; i++) hits += Rewards.uniqueRolls(86760);
  assert.ok(hits > 1800 && hits < 2200, `~10% at 86,760 points (${hits / 200}%)`);
  assert.equal(Rewards.uniqueRolls(570000, () => 0.6), 1, '65.7% at the cap');
  assert.equal(Rewards.uniqueRolls(855000, () => 0.3), 2, 'the rest rolls a second time');
  const drops = Rewards.commonLoot(131071, () => 0);
  assert.equal(drops.length, 2);
  assert.deepEqual(drops[0], { id: 560, amount: 3640, noted: false }, 'death runes at their maximum');
  assert.notEqual(drops[0].id, drops[1].id, 'two different drops');
  assert.equal(Rewards.commonLoot(0, () => 0)[0].amount, 1, 'at least one');
  assert.equal(Rewards.targetTicks(1), 7000, 'solo: 70 minutes');
  assert.equal(Rewards.targetTicks(5), 4200, '5-10: 42 minutes');
  assert.equal(Rewards.UNIQUES.reduce((sum, item) => sum + item.weight[0], 0), 60);
  assert.equal(Rewards.UNIQUES.reduce((sum, item) => sum + item.weight[1], 0), 56);
});

test('a completed raid: counts, the chest\'s loot for each raider', () => {
  const Rewards = require('../plugins/minigames/cox/Rewards.ChambersOfXeric');
  const party = new Parties.Party(fakePlayer('Winner'), { key: 'Winner' });
  const raid = new RaidModule.Raid(party);
  raid.stage = RaidModule.STAGE.STARTED;
  raid.startCycle = 0;
  const winner = fakePlayer('Winner');
  winner.getBank = () => ({ contains: () => false });
  raid.players.add(winner);
  raid.original.add('Winner');
  winner.setAttribute(RaidModule.ATTR_RAID, raid);
  raid.addPoints(winner, 20000);
  raid.complete();
  Rewards.completed(raid);
  assert.equal(raid.completed, true);
  assert.equal(winner.getAttribute(Shared.ATTR.KILLS), 1);
  const loot = raid.rewards.get('Winner');
  assert.ok(loot.length >= 2, 'commons (or a unique) and the dark journal');
  assert.ok(loot.some((entry) => entry.id === 20899), 'the dark journal');
  assert.ok(winner.messages.some((text) => text.includes('count is')));
  raid.destroy();
});

test('the ancient chest reports its loot once, leaving the pet to the pet path', () => {
  const Rewards = require('../plugins/minigames/cox/Rewards.ChambersOfXeric');
  const events = [];
  Shared.bind({
    ...fakeApi(),
    emitCustomEvent(name, payload) {
      events.push({ name, ...payload });
    },
  });
  try {
    const party = new Parties.Party(fakePlayer('Logger'), { key: 'Logger' });
    const raid = new RaidModule.Raid(party);
    const logger = fakePlayer('Logger');
    raid.players.add(logger);
    raid.original.add('Logger');
    logger.setAttribute(RaidModule.ATTR_RAID, raid);
    raid.rewards = new Map([['Logger', [
      { id: 21034, amount: 1 },
      { id: 22386, amount: 1 },
      { id: 20851, amount: 1 },
      { id: 560, amount: 100 },
    ]]]);
    Rewards.openChest({ player: logger });
    const obtained = events.filter((event) => event.name === 'collection-log:obtain').map((event) => [event.itemId, event.amount]);
    assert.deepEqual(obtained, [[21034, 1], [22386, 1], [560, 100]], 'the chest\'s items, not the pet');
    const tracked = events.filter((event) => event.name === 'loot-tracker:add');
    assert.equal(tracked.length, 1);
    assert.equal(tracked[0].source, 70);
    assert.equal(tracked[0].category, 3);
    assert.deepEqual(tracked[0].items, [[21034, 1], [22386, 1], [560, 100]]);
    Rewards.openChest({ player: logger });
    assert.equal(events.filter((event) => event.name === 'collection-log:obtain').length, 3, 'reopening adds nothing');
    assert.equal(events.filter((event) => event.name === 'loot-tracker:add').length, 1, 'reopening tracks nothing');
    raid.destroy();
  } finally {
    Shared.bind(fakeApi());
  }
});

test('the collection log keeps the player\'s completions separate by mode', () => {
  const Rewards = require('../plugins/minigames/cox/Rewards.ChambersOfXeric');
  const player = fakePlayer('Counted');
  player.setAttribute(Shared.ATTR.KILLS, 3);
  player.setAttribute(Shared.ATTR.CHALLENGE_KILLS, 2);
  const request = { player, category: 'Chambers of Xeric' };
  Rewards.collectionLogCount(request);
  assert.equal(request.count, 2, 'the primary label is Challenge Mode');
  assert.deepEqual(request.extraCounts, [3], 'Normal has its own label');
  const other = { player, category: 'Tombs of Amascut' };
  Rewards.collectionLogCount(other);
  assert.equal(other.count, undefined, 'only its own category');
});

test('the two CM runs: precise timing, a best that stands, the common chest light, raid notices', (t) => {
  const Rewards = require('../plugins/minigames/cox/Rewards.ChambersOfXeric');
  const precise = fakePlayer('Precise');
  precise.getPacketSender().sendVarbit(Shared.VARBIT.PRECISE_TIMING, 1);
  assert.equal(Shared.formatTicks(788, precise), '7:52.80');
  assert.equal(Shared.formatTicks(3111, precise), '31:06.60');
  assert.equal(Shared.formatTicks(788), '7:52');

  const party = new Parties.Party(fakePlayer('Steady'), { key: 'Steady' });
  const raid = new RaidModule.Raid(party);
  raid.stage = RaidModule.STAGE.STARTED;
  raid.startCycle = 0;
  const steady = fakePlayer('Steady');
  steady.getBank = () => ({ contains: () => false });
  // Saved before team sizes had names: "normal:1" is the Solo best.
  steady.setAttribute('cox:best-times', { 'normal:1': 10 });
  raid.players.add(steady);
  raid.original.add('Steady');
  steady.setAttribute(RaidModule.ATTR_RAID, raid);
  raid.addPoints(steady, 20000);
  t.mock.method(Math, 'random', () => 0.99);
  t.mock.method(PluginManager.getCoreApi().World, 'getProcessCycle', () => 100);
  raid.complete();
  Rewards.completed(raid);
  assert.deepEqual(steady.getAttribute('cox:best-times'), { 'normal:Solo': 10 }, 'the old key moves to its team size');
  const done = steady.typed.find(([, text]) => text.includes('Congratulations'));
  assert.equal(done[0], PluginManager.getCoreApi().ChatType.FRIENDS_CHAT_NOTIFICATION);
  assert.ok(done[1].endsWith(' Personal best: </col><col=ff0000>0:06</col>'), done[1]);
  assert.equal(steady.getPacketSender().getVarbit(Shared.VARBIT.REWARD_LIGHT), 1, 'common loot lights white (1)');
  raid.destroy();
});

// ------------------------------------------------------------------ the remaining differences

test("the chest's reward book varbit clears as the rewards close, not when loot is claimed", () => {
  const Rewards = require('../plugins/minigames/cox/Rewards.ChambersOfXeric');
  const party = new Parties.Party(fakePlayer('Looter'), { key: 'Looter' });
  const raid = new RaidModule.Raid(party);
  const looter = fakePlayer('Looter');
  raid.players.add(looter);
  raid.original.add('Looter');
  looter.setAttribute(RaidModule.ATTR_RAID, raid);
  raid.rewards = new Map([['Looter', [{ id: 560, amount: 10 }, { id: 565, amount: 10 }]]]);
  Rewards.openChest({ player: looter });
  assert.equal(looter.getPacketSender().getVarbit(5457), 1, 'raids_client_needsrewardbook as the chest opens');
  // rsprox 3389: claiming leaves it set (5083), closing clears it (5109).
  Rewards.clickReward({ player: looter, slot: 0, opId: 1 });
  assert.equal(looter.getPacketSender().getVarbit(5457), 1, 'a claim leaves the book set');
  Rewards.chestClosed({ player: looter, interfaceId: 507 });
  assert.equal(looter.getPacketSender().getVarbit(5457), 1, 'another interface closing leaves it');
  Rewards.chestClosed({ player: looter, interfaceId: Shared.INTERFACE.REWARDS });
  assert.equal(looter.getPacketSender().getVarbit(5457), 0, 'the chest closing clears it');
  raid.destroy();
});

test('loot left in the chest goes to the private storage when its raider logs out, and the closed raid keeps it', () => {
  // Wiki (Chambers of Xeric, 26 January 2017): leaving before collecting sends the rewards to the private storage.
  const Rewards = require('../plugins/minigames/cox/Rewards.ChambersOfXeric');
  const party = new Parties.Party(fakePlayer('Soloer'), { key: 'Soloer' });
  const raid = new RaidModule.Raid(party);
  const soloer = fakePlayer('Soloer');
  raid.players.add(soloer);
  raid.original.add('Soloer');
  soloer.setAttribute(RaidModule.ATTR_RAID, raid);
  raid.rewards = new Map([['Soloer', [{ id: 20997, amount: 1 }, { id: 560, amount: 500 }]]]); // a twisted bow, death runes
  // A logout at the chest: the leave hook (Rewards registers it on the raid) runs, then the solo raid closes.
  Rewards.unclaimedLoot(raid, soloer, true);
  raid.playerLeftArea(soloer, true);
  assert.equal(raid.destroyed, true);
  const stored = soloer.getAttribute('cox:private-storage') ?? [];
  assert.deepEqual(stored.map((entry) => [entry.id, entry.amount]), [[20997, 1], [560, 500]], 'both in the private storage');
});

test('a logout at the chest drops what the private storage cannot take outside the raid, as for an Ultimate Ironman', (t) => {
  const Rewards = require('../plugins/minigames/cox/Rewards.ChambersOfXeric');
  const Storage = require('../plugins/minigames/cox/Storage.ChambersOfXeric');
  const { ItemOnGroundManager } = PluginManager.getCoreApi();
  const drops = [];
  t.mock.method(ItemOnGroundManager, 'registerLocation', (_p, item, at) => { drops.push([item.getId(), item.getAmount(), at.getX(), at.getY(), at.getZ()]); });
  const outside = [Shared.OUTSIDE.x, Shared.OUTSIDE.y, Shared.OUTSIDE.z ?? 0];
  const raider = (name) => {
    const party = new Parties.Party(fakePlayer(name), { key: name });
    const raid = new RaidModule.Raid(party);
    const p = fakePlayer(name);
    p.location = new Location(3300, 5200, 1); // inside the raid
    raid.players.add(p);
    raid.original.add(name);
    p.setAttribute(RaidModule.ATTR_RAID, raid);
    raid.rewards = new Map([[name, [{ id: 20997, amount: 1 }, { id: 21003, amount: 1 }, { id: 560, amount: 500 }]]]);
    return { raid, p };
  };

  // 119 of the 120 slots taken: the bow goes in, the other two drop.
  const full = raider('Hoarder');
  full.p.setAttribute('cox:private-storage', Array.from({ length: 119 }, () => ({ id: 1511, amount: 1 })));
  Rewards.unclaimedLoot(full.raid, full.p, true);
  full.raid.playerLeftArea(full.p, true);
  assert.equal(full.p.getAttribute('cox:private-storage').filter((entry) => entry.id === 20997).length, 1, 'the bow is stored');
  assert.deepEqual(drops, [[21003, 1, ...outside], [560, 500, ...outside]], 'the rest drops outside, not in the closing raid');

  // An Ultimate Ironman can't use the storage: all of it drops outside.
  drops.length = 0;
  t.mock.method(Storage, 'isUltimateIronman', () => true);
  const uim = raider('Uimer');
  Rewards.unclaimedLoot(uim.raid, uim.p, true);
  uim.raid.playerLeftArea(uim.p, true);
  assert.deepEqual(drops.map(([id, , ...at]) => [id, ...at]), [[20997, ...outside], [21003, ...outside], [560, ...outside]]);
});

test('the Challenge Timeboard keeps the five fastest Challenge Mode times and says so', (t) => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const Rewards = require('../plugins/minigames/cox/Rewards.ChambersOfXeric');
  const Timeboard = require('../plugins/minigames/cox/Timeboard.ChambersOfXeric');
  const file = path.join(os.tmpdir(), `cox-timeboard-${process.pid}.json`);
  fs.rmSync(file, { force: true });
  Timeboard.setFile(file);

  // rsprox 3389: "Your team has made it onto this world's Challenge Timeboard!".
  assert.equal(Timeboard.MADE_IT, "<col=ef20ff>Your team has made it onto this world's Challenge Timeboard!</col>");
  const record = (ticks, leader, size = 1) => {
    const player = fakePlayer(leader);
    const made = Timeboard.record({ challenge: true, duration: ticks, scale: size, party: { leader }, players: new Set([player]) });
    return { made, player };
  };
  for (const [ticks, leader] of [[100, 'First'], [200, 'Second'], [300, 'Third'], [400, 'Fourth'], [500, 'Fifth']]) {
    assert.equal(record(ticks, leader).made, true, `${leader} made the board`);
  }
  const sixth = record(600, 'Sixth');
  assert.equal(sixth.made, false, 'a sixth slower time misses it');
  assert.ok(!sixth.player.messages.some((text) => text === Timeboard.MADE_IT), 'and is told nothing');
  const faster = record(50, 'Faster', 2);
  assert.equal(faster.made, true, 'a faster time takes the fifth place');
  assert.ok(faster.player.messages.includes(Timeboard.MADE_IT), 'and says so');
  record(80, 'Two', 2);
  const board = Timeboard.text();
  assert.ok(board.includes('Faster') && board.includes('First') && !board.includes('Fifth'), board);
  assert.ok(board.includes('1:00.00'), 'm:ss.cc as the Wiki prints it');
  // The global bests are by team size; Solo keeps 100 ticks and team 2 its faster 50.
  assert.ok(board.includes('Solo: 1:00.00'), board);
  assert.ok(board.includes('2: 0:30.00'), board);
  // Cache 229 clips its 80px text widget: every page keeps to four lines, and Read pages through them.
  const pages = Timeboard.pages();
  assert.ok(pages.length > 1, 'the board spans several pages');
  for (const page of pages) assert.ok(page.split('<br>').length <= Timeboard.PAGE_LINES, page);
  const reader = fakePlayer('Reader');
  assert.equal(Timeboard.readBoard({ player: reader, objectId: Timeboard.LOC, option: 'Read' }), true);
  const shown = [...reader.statements[0].getDialogues().values()].map((dialogue) => dialogue.getText?.()).filter(Boolean);
  assert.deepEqual(shown, pages, 'one message box per page, in order');

  // rsprox 3389: in the completion messages the notice comes after the target-time line and
  // before "Congratulations".
  const party = new Parties.Party(fakePlayer('Order'), { key: 'Order' });
  party.challenge = true;
  const raid = new RaidModule.Raid(party);
  raid.stage = RaidModule.STAGE.STARTED;
  raid.startCycle = 0;
  const order = fakePlayer('Order');
  order.getBank = () => ({ contains: () => false });
  raid.players.add(order);
  raid.original.add('Order');
  order.setAttribute(RaidModule.ATTR_RAID, raid);
  t.mock.method(PluginManager.getCoreApi().World, 'getProcessCycle', () => 100);
  raid.complete();
  Rewards.completed(raid);
  const target = order.messages.findIndex((text) => text.includes('target time'));
  const notice = order.messages.indexOf(Timeboard.MADE_IT);
  const done = order.messages.findIndex((text) => text.includes('Congratulations'));
  assert.ok(target >= 0 && notice > target && done > notice, `target ${target}, board ${notice}, done ${done}: ${order.messages.join(' | ')}`);
  raid.destroy();

  Timeboard.reset();
  fs.rmSync(file, { force: true });
});

test("the Olm's lightning tells a blocked raider its own line, and only in its chamber", () => {
  const Olm = require('../plugins/minigames/cox/Olm.ChambersOfXeric');
  const { PrayerData } = PluginManager.getCoreApi();
  const party = new Parties.Party(fakePlayer('Zapped'), { key: 'Zapped' });
  const raid = new RaidModule.Raid(party);
  raid.olmRoom = { inChamber: () => true };
  const zapped = fakePlayer('Zapped');
  zapped.setAttribute(RaidModule.ATTR_RAID, raid);
  zapped.getCombat = () => ({ getPrayerBlockTimer: () => ({ finished: () => false }) });
  // rsprox/live: not the engine's "You have been disabled..."
  const event = { player: zapped, prayer: PrayerData.PROTECT_FROM_MAGIC, disabled: null };
  Olm.prayerDisabled(event);
  assert.equal(event.disabled, true);
  assert.equal(event.message, "You've been injured and can't use that prayer!");
  const notProtection = { player: zapped, prayer: PrayerData.PIETY, disabled: null };
  Olm.prayerDisabled(notProtection);
  assert.equal(notProtection.disabled, null, 'only the three protection prayers');
  raid.olmRoom = { inChamber: () => false };
  const outside = { player: zapped, prayer: PrayerData.PROTECT_FROM_MELEE, disabled: null };
  Olm.prayerDisabled(outside);
  assert.equal(outside.disabled, null, 'outside the chamber the engine keeps its line');
  raid.olmRoom = { inChamber: () => true };
  zapped.getCombat = () => ({ getPrayerBlockTimer: () => ({ finished: () => true }) });
  const expired = { player: zapped, prayer: PrayerData.PROTECT_FROM_MELEE, disabled: null };
  Olm.prayerDisabled(expired);
  assert.equal(expired.disabled, null, 'an expired block does not refuse');
  raid.destroy();
});

test('private storage drag-reorders, and an Ultimate Ironman cannot store in a unit', (t) => {
  // At a unit inside the raid: the storage works only there, with its interface open.
  t.mock.method(RaidModule, 'raidOf', () => ({}));
  const player = fakePlayer('Dragger');
  Storage.openPrivate(player, 30);
  const items = Storage.privateItems(player);
  for (const id of [560, 565, 566]) items.push({ id, amount: 1 });
  const grid = (Shared.INTERFACE.PRIVATE_STORAGE << 16) | 6;
  const drag = { player, packet: { sourceWidgetId: grid, targetWidgetId: grid, sourceSlot: 0, targetSlot: 2 }, handled: false };
  Storage.dragPrivate(drag);
  assert.equal(drag.handled, true);
  assert.deepEqual(items.map((entry) => entry.id), [566, 565, 560], 'slots 0 and 2 swapped');
  const empty = { player, packet: { sourceWidgetId: grid, targetWidgetId: grid, sourceSlot: 0, targetSlot: 5 }, handled: false };
  Storage.dragPrivate(empty);
  assert.deepEqual(items.map((entry) => entry.id), [565, 560, 566], 'a drop on an empty slot goes to the end');

  // Wiki (Ultimate Ironman Mode, Storage restrictions): they can use the unit's menu but not store.
  const ultimate = fakePlayer('Ultimate');
  Storage.openPrivate(ultimate, 30);
  give(ultimate, 560);
  modes.set(ultimate, 'ultimate');
  Storage.deposit(ultimate, 0, 1);
  assert.equal(Storage.privateItems(ultimate).length, 0, 'nothing is stored');
  assert.ok(ultimate.messages.some((text) => text.includes("can't store items")), 'and they are told');
  modes.delete(ultimate);
  Storage.deposit(ultimate, 0, 1);
  assert.equal(Storage.privateItems(ultimate).length, 1, 'a normal account stores as before');
  modes.clear();
});

test('Tekton is never frozen or bound (Wiki: "immune to binding effects, should the spell somehow land on him")', () => {
  const Tekton = require('../plugins/minigames/cox/Tekton.ChambersOfXeric');
  const core = PluginManager.getCoreApi();
  const room = Object.create(Tekton.TektonRoom.prototype);
  room.record = { variant: 0 };
  let spawned = null;
  room.spawnNpc = (id, location) => (spawned = new core.NPC(id, location));
  room.tile = (x, y) => new Location(3200 + (x | 0), 3200 + (y | 0), 0);
  room.blockExit = () => {};
  room.load();
  assert.ok(spawned, 'Tekton spawned');
  assert.equal(spawned.hasFlag('combat:unfreezable'), true);
  core.CombatFactory.freezeTicks(spawned, 20, null, null, 'bind');
  assert.equal(spawned.getTimers().has(core.TimerKey.FREEZE), false);
});

test('a Demonic Pacts Challenge Mode monster has +50% hitpoints and +25% Defence', () => {
  const inputs = { size: 1, maxCombat: 126, maxHitpoints: 99, challenge: true };
  const plain = Monsters.scale(7540, inputs);
  const tough = Monsters.scale(7540, { ...inputs, buffs: { hitpoints: 1.5, defence: 1.25, damage: 1.25 } });
  assert.equal(tough.hitpoints, Math.floor(plain.hitpoints * 1.5));
  assert.equal(tough.stats[Monsters.LEVELS.DEFENCE], Math.floor(plain.stats[Monsters.LEVELS.DEFENCE] * 1.25));
});

test("the Guardians' knock-back faces the way the raider is thrown (rsprox 3282 t6457, 820 t1690/t4235)", () => {
  const { GuardiansRoom } = require('../plugins/minigames/cox/Guardians.ChambersOfXeric');
  const { submit } = TaskManager;
  const { animate, areaSound, bossHit } = Shared;
  try {
    TaskManager.submit = () => {};
    Object.assign(Shared, { animate() {}, areaSound() {}, bossHit() {} });
    for (const [dx, dy, direction] of [[0, 1, 0], [1, 0, 1], [0, -1, 2], [-1, 0, 3]]) {
      let movement;
      const player = { getLocation: () => new Location(3000 + dx, 5000 + dy), getMovementQueue: () => ({ reset() {} }), getCombat: () => ({ reset() {} }), setForceMovement: (value) => { movement = value; } };
      const room = { living: () => [{ setPositionToFace() {} }], farTileBy() {}, raid: { stateOf: () => ({}), addPoints() {}, ticks: 1 }, blocked: [new Location(3000, 5000)], raiders: () => [] };
      GuardiansRoom.prototype.knockBack.call(room, player, 0);
      assert.equal(movement.getDirection(), direction, `thrown ${dx},${dy}`);
    }
  } finally {
    TaskManager.submit = submit;
    Object.assign(Shared, { animate, areaSound, bossHit });
  }
});
