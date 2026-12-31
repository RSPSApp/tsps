// The Chambers of Xeric as the boss fighter plays them: turned rooms, the crabs' orb, latecomers and the way to the chest.
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { bossScenario } = require("./helpers/seeded-fights.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const Crabs = require("../plugins/bots/bot-scripts/boss-fighter/chambers/Crabs.BotScripts");
const Errand = require("../plugins/bots/bot-scripts/boss-fighter/chambers/Errand.BotScripts");
const Frame = require("../plugins/bots/bot-scripts/boss-fighter/raid/Frame.BotScripts");
const Olm = require("../plugins/bots/bot-scripts/boss-fighter/chambers/Olm.BotScripts");
const PartyOf = require("../plugins/bots/bot-scripts/boss-fighter/chambers/Party.BotScripts");
const Prayers = require("../plugins/bots/bot-scripts/pvp-fighter/Prayers.BotScripts");

let facts;
let Thieving;
let templateTile;

let core;
test.before(async () => {
  core = await boot();
  facts = require("../plugins/minigames/cox/Facts.ChambersOfXeric").bossFight(core).chambers;
  Thieving = require("../plugins/minigames/cox/Thieving.ChambersOfXeric");
  ({ templateTile } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk").shared);
});

const key = ({ x, y }) => `${x},${y}`;

test("a turned room is seen as it lies on the map, and what is clicked in it is turned back", () => {
  for (let rotation = 0; rotation < 4; rotation++) {
    const here = { x: 9003, y: 1702, z: 0 };
    const on = { x: 3281, y: 5250, z: 1, rotation };
    const clicks = [];
    const read = { getTemplateTile: () => on, getPlayer: () => ({ ...here }), getNearbyNpcs: () => [{ id: 7, size: 3, x: here.x + 4, y: here.y + 2 }] };
    const sdk = { client: Object.freeze({ read, queries: {}, write: { walk: (x, y) => clicks.push({ x, y }) } }) };
    const frame = Frame.frameOf(sdk.client);
    assert.equal(frame.z, 1);
    for (const at of [{ x: 9003, y: 1702 }, { x: 9010, y: 1699 }, { x: 8990, y: 1720 }]) assert.deepEqual(frame.toHere(frame.toMap(at)), at, `quarter turns: ${rotation}`);
    // Turned clockwise, what lies north on the map lies east, south and west here.
    const north = frame.toHere({ x: on.x, y: on.y + 1 });
    assert.deepEqual([north.x - here.x, north.y - here.y], [[0, 1], [1, 0], [0, -1], [-1, 0]][rotation]);
    const { client } = Frame.turned({ sdk }, frame).sdk;
    const [npc] = client.read.getNearbyNpcs();
    // Its south-west tile on the map is the lowest of all the tiles it stands on.
    const tiles = [0, 1, 2].flatMap((dx) => [0, 1, 2].map((dy) => frame.toMap({ x: here.x + 4 + dx, y: here.y + 2 + dy })));
    assert.deepEqual([npc.x, npc.y], [Math.min(...tiles.map(({ x }) => x)), Math.min(...tiles.map(({ y }) => y))]);
    client.write.walk(on.x, on.y + 5);
    assert.deepEqual(clicks, [{ x: here.x + 5 * (north.x - here.x), y: here.y + 5 * (north.y - here.y) }]);
  }
});

test("the client's read of a turned room's tile is the one the raid turned there", () => {
  const { rotateRoomTile } = require("../plugins/minigames/cox/Map.ChambersOfXeric");
  const [chunkX, chunkY, plane] = [410, 656, 1];
  for (let rotation = 0; rotation < 4; rotation++) {
    const instance = [Array.from({ length: 13 }, () => Array(13).fill(-1))];
    const region = { instance, regionX: 6, regionY: 6 };
    const spots = [];
    for (let x = 0; x < 32; x++) for (let y = 0; y < 32; y++) {
      const [toX, toY] = rotateRoomTile(x, y, rotation);
      instance[0][toX >> 3][toY >> 3] = (plane << 24) | ((chunkX + (x >> 3)) << 14) | ((chunkY + (y >> 3)) << 3) | (rotation << 1);
      spots.push({ x, y, toX, toY });
    }
    for (const { x, y, toX, toY } of spots) {
      const tile = { x: chunkX * 8 + x, y: chunkY * 8 + y, z: plane };
      assert.deepEqual(templateTile({ region }, toX, toY, 0, true), { ...tile, rotation });
      assert.deepEqual(templateTile({ region }, toX, toY, 0), rotation ? null : tile, "without asking for it a turned one is none");
    }
  }
});

/** The orb by itself: straight on, clockwise at each crab, until it reaches the crystal, a wall or nothing. */
function orbReaches({ start, way, goal, crabs, open }) {
  const ways = [[1, 0], [0, -1], [-1, 0], [0, 1]];
  let [at, dir] = [start, way];
  for (let steps = 0; steps < 200; steps++) {
    const next = { x: at.x + ways[dir][0], y: at.y + ways[dir][1] };
    if (key(next) === key(goal)) return true;
    if (crabs.has(key(next))) dir = (dir + 1) % 4;
    else if (open(next)) at = next;
    else return false;
  }
  return false;
}

test("the turns worked out for the orb bring it to the crystal", () => {
  let found = 0;
  let seed = 11;
  const random = (below) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * below); };
  for (let round = 0; round < 80; round++) {
    const walls = new Set(Array.from({ length: 30 }, () => `${random(20)},${random(20)}`));
    const [start, goal, way] = [{ x: random(20), y: random(20) }, { x: random(20), y: random(20) }, random(4)];
    walls.delete(key(start));
    const open = (at) => at.x >= 0 && at.y >= 0 && at.x < 20 && at.y < 20 && !walls.has(key(at)) && key(at) !== key(goal);
    if (key(start) === key(goal)) continue;
    for (const { turns } of Crabs.orbWays({ start, way, goal, others: new Set(), open }).slice(0, 5)) {
      found += 1;
      assert.ok(turns.length <= 3);
      assert.ok(orbReaches({ start, way, goal, crabs: new Set(turns.map(key)), open }), `round ${round}: ${JSON.stringify(turns)}`);
    }
  }
  assert.ok(found > 40, `only ${found} ways to check`);
});

test("a crab is lured from where it follows the player onto the tile", () => {
  const open = ({ x, y }) => x >= 0 && y >= 0 && x < 20 && y < 20;
  const free = () => true;
  for (const [crab, spot] of [[{ x: 3, y: 3 }, { x: 9, y: 3 }], [{ x: 15, y: 12 }, { x: 10, y: 5 }], [{ x: 2, y: 17 }, { x: 2, y: 9 }]]) {
    const to = Crabs.lureTo(crab, spot, { x: 10, y: 10 }, { open, free });
    assert.ok(to, "there is a tile to lure it from");
    const end = Crabs.followed(crab, to, open);
    const again = Crabs.lureTo(end, spot, to, { open, free });
    assert.ok(key(end) === key(spot) || key(Crabs.followed(end, again, open)) === key(spot), `${key(crab)} to ${key(spot)} by ${key(to)}`);
  }
});

test("a crab that steps to and fro where it should not be is led away as well as one that stands still", () => {
  const led = (tiles, ticks) => {
    const known = {};
    let first = Infinity;
    for (let tick = 0; tick < ticks; tick++) if (Crabs.stuck(known, tiles[tick % tiles.length], true, tick)) first = Math.min(first, tick);
    return first;
  };
  assert.ok(led([{ x: 5, y: 5 }], 30) <= 15, "still");
  assert.ok(led([{ x: 5, y: 5 }, { x: 5, y: 6 }], 60) <= 45, "to and fro");
  const known = {};
  for (let tick = 0; tick < 200; tick++) assert.equal(Crabs.stuck(known, { x: 5, y: 5 }, false, tick), false, "one that is where it should be is left there");
});

test("no more grubs are waited for than the chests give", () => {
  const { grubs } = facts.rooms.thieving;
  assert.equal(grubs.alone, Thieving.GRUB_CAP);
  assert.ok(grubs.each <= Thieving.GRUB_CAP);
});

/** A stand-in for the bottom of the chambers with the raid done, the player on one side of the barrier. */
function below(y, { chest = true, leads = false, others = 0, seen = others, emptied = true, dialog = null } = {}) {
  const { olm } = facts;
  const did = [];
  const x = olm.rewards.landing.x;
  const me = { x, y, z: 0, index: 1, hitpoints: 99, maxHitpoints: 99 };
  const locs = [{ id: olm.gate.loc, x, y: olm.gate.y, options: ["Pass", "Quick-pass"] }, ...(chest ? [{ id: olm.rewards.chest, x, y: olm.floor.maxY + 2, options: ["Search"] }] : [])];
  const write = { walk: (...at) => did.push(["walk", ...at]), interactLoc: (atX, atY, id, option) => did.push([option, id]), continueDialog: () => { dialog = null; } };
  const client = { read: { getPlayer: () => me, isInterfaceOpen: () => false, getNearbyLocs: () => locs, getDialog: () => dialog, getChat: () => [], getInventory: () => [], getVarbit: (id) => ({ [facts.begin.leads]: leads ? 1 : 0, [facts.begin.players]: others + 1 }[id] ?? 0) }, write, queries: {}, actions: {} };
  locs.push({ id: olm.rewards.on.locs[0], x, y: olm.floor.maxY + 4, options: ["Climb"] });
  const visit = { killedAt: -Infinity, emptied };
  const fight = { pray() {}, clickDue: () => true, DONE: "done", KILLED: "killed" };
  const stage = { sdk: { client }, state: { visit, kills: 0 }, skill: {}, room: olm, known: {}, me, locs, npcs: [], players: Array.from({ length: seen }, (_, n) => ({ index: n + 2, x, y })), visit, tick: 100, write, read: client.read };

  return { did, visit, stage, run: () => Olm.turn({ sdk: { client }, state: { visit, kills: 0 }, params: { kills: 1 }, log() {} }, { name: "Great Olm", chambers: facts }, stage, { rested: () => false, fight }) };
}

test("whoever fell as the Olm did passes the barrier first, though the chest already shows", () => {
  const late = below(facts.olm.gate.y - 4);
  late.run();
  assert.deepEqual(late.did, [[facts.olm.gate.option, facts.olm.gate.loc]]);
  assert.equal(late.visit.killedAt, -Infinity, "and the raid is not over for them yet");
  const inside = below(facts.olm.floor.maxY);
  inside.run();
  assert.equal(inside.visit.killedAt, 100, "past the barrier it is");
  assert.ok(!inside.did.some(([, id]) => id === facts.olm.gate.loc));
});

test("a full pack makes room by the emptiest potion once there is no vial and no food", () => {
  const did = [];
  const pack = Array.from({ length: 28 }, (_, slot) => ({ slot, id: 5000 + slot, name: slot === 9 ? "Bastion potion(1)" : slot % 2 ? "Super restore(4)" : "Elder maul", amount: 1 }));
  const read = { getInventory: () => pack, inventory: () => pack, self: () => "me", tick: () => 1 };
  const sdk = { client: { read, write: { useItem: (slot, option) => did.push([slot, option]) }, queries: {}, actions: {} }, data: { db: { item: () => null }, server: { isFood: () => false }, cache: {} } };
  const stage = { sdk, read, fight: { clickDue: () => true }, visit: {}, tick: 1, write: sdk.client.write };
  assert.equal(Errand.room(stage), false);
  assert.deepEqual(did, [[9, "Drop"]]);
  pack.pop();
  assert.equal(Errand.room(stage), true, "a free slot is room");
});

test("a prayer that was shut out is tried again after a while, not on every tick and not never", () => {
  const P = { PROTECT_FROM_MELEE: 2, PROTECT_FROM_MISSILES: 3, PROTECT_FROM_MAGIC: 4, SMITE: 5 };
  const world = { tick: 0, shut: true, on: new Set(), clicks: [], state: { prayerRetryTicks: 5 } };
  const read = {
    self: () => "me", tick: () => world.tick, equipment: () => [], inventory: () => [], prayerActive: (_, id) => world.on.has(id), target: () => null, attacker: () => null,
    casting: () => false, autocastSpell: () => null, overheadPrayers: () => [],
  };
  const write = { togglePrayer: (id) => { world.clicks.push([world.tick, id]); if (!world.shut && !world.on.delete(id)) world.on.add(id); } };
  const sdk = {
    client: { read, write, queries: { canPray: () => true } },
    data: { server: { prayers: P, overheadPrayers: Object.values(P), protectionPrayers: [2, 3, 4], protectingPrayer: () => 2 }, db: { itemValue: () => null } },
  };
  const pray = () => { world.tick += 1; Prayers.set(sdk, world.state, P.PROTECT_FROM_MELEE, true); };
  for (let n = 0; n < 20; n++) pray();
  assert.ok(world.clicks.length > 2 && world.clicks.length <= 8, `${world.clicks.length} clicks in 20 ticks`);
  world.shut = false;
  for (let n = 0; n < 6; n++) pray();
  assert.ok(world.on.has(P.PROTECT_FROM_MELEE), "on again soon after what shut it is over");
});

test("started again inside the raid with little food, it plays on; outside it restocks first", () => {
  const script = require("../plugins/bots/bot-scripts/BossFighter.script").script;
  const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");
  const start = (at) => {
    const me = { ...at, z: 0, hitpoints: 99, maxHitpoints: 99 };
    const read = { getPlayer: () => me, getTemplateTile: () => me, getInventory: () => [], inventory: () => [], getEquipment: () => [], equipment: () => [], self: () => "me", tick: () => 1, getVarbit: () => 0, getChat: () => [] };
    const sdk = { client: { read, queries: {}, write: {}, actions: {} }, data: { server: { bossFight: (name) => DataServer.bossFight(name), isFood: () => false }, db: { item: () => null, monsters: () => [{ size: 5, attackTypes: [] }] }, cache: {} } };
    // What it packed is what it set out with, before it was started again.
    const state = { packed: new Map(), packedFood: 3, partUsed: true, worn: [], lastDeath: null };
    script.onStart({ sdk, state, params: { boss: "chambers-of-xeric", minFood: 4, skill: "expert", party: 5 }, log() {} });
    return state;
  };
  const inside = start({ x: facts.olm.floor.minX + 3, y: facts.olm.floor.minY + 3 });
  assert.ok(inside.visit);
  assert.equal(inside.needsRestock, false);
  const outside = start({ x: 1246, y: 3560 });
  assert.equal(outside.visit, null);
  assert.equal(outside.needsRestock, true);
});

test("whoever leads the raid leaves it last, but not never", () => {
  const climbs = (raider) => raider.did.some(([option]) => option === "Climb");
  const at = facts.olm.floor.maxY;
  const other = below(at, { others: 2 });
  other.run();
  assert.ok(climbs(other), "the others go");
  const leader = below(at, { leads: true, others: 2 });
  leader.run();
  assert.ok(!climbs(leader), "the leader waits for them");
  const afar = below(at, { leads: true, others: 1, seen: 0 });
  afar.run();
  assert.ok(!climbs(afar), "and for one who is out of sight");
  leader.stage.tick += 300;
  leader.run();
  assert.ok(climbs(leader), "though not for one who stays");
  const alone = below(at, { leads: true });
  alone.run();
  assert.ok(climbs(alone));
});

/** A raider at the board, second by name to nobody it waits for: what is said there (`lines` by tick) and whose channels have a party behind them. */
async function atTheBoard(lines, { parties }) {
  const { party } = facts;
  const said = [];
  const state = { diedAt: null };
  const joined = [];
  let tick = 100;
  let channel = null;
  let inside = false;
  const near = ["Aaron", "Bea", "Stranger"].map((name) => ({ name, x: 1, y: 1 }));
  const game = (text, from = "", type = "game") => said.push({ tick, text, from, type });
  const read = {
    tick: () => tick, getPlayer: () => ({ name: "Zoe", x: 1, y: 1 }), getNearbyPlayers: () => near, getVarbit: () => 0, getDialog: () => null, getPrompt: () => null, isInterfaceOpen: () => false,
    getChat: ({ types }) => said.filter(({ type }) => types.includes(type)), getChatChannel: () => channel, getNearbyLocs: () => [{ id: party.door.id, x: 2, y: 2 }],
  };
  const write = {
    friendsChatAction: ({ action, name }) => { channel = action === "join" ? { owner: name, members: [{ name }] } : null; if (channel) joined.push(name); },
    interactLoc: () => { if (parties.includes(channel?.owner)) inside = true; else game(party.none); },
  };
  const actions = { closeInterface: async () => {}, waitForTicks: async () => { tick += 1; for (const { at, from, text = party.says, type = "public" } of lines) if (at === tick) game(text, from, type); } };
  const fight = { inLair: () => inside, newVisit: () => ({}) };
  const until = () => { if (tick > 180) state.diedAt = tick; };
  await PartyOf.goIn({ sdk: { client: { read, write, actions }, data: { cache: { component: () => 0 } } }, state, params: { party: 3 }, log() {} }, { name: "Great Olm", chambers: facts }, fight, until);
  return { inside, joined };
}

test("whoever leads begins the raid once the guests are in as well", () => {
  const begins = (players, params, waited = 0) => {
    let clicked = false;
    const read = { getVarbit: (id) => ({ [facts.begin.leads]: 1, [facts.begin.players]: players }[id] ?? 0), getDialog: () => null };
    PartyOf.begun({ sdk: { client: { read, write: { clickComponent: () => { clicked = true; } } } }, params }, facts, { waits: 100 - waited }, 100);
    return clicked;
  };
  assert.deepEqual([4, 5].map((players) => begins(players, { party: 4, guests: 1 })), [false, true]);
  assert.equal(begins(4, { party: 4, guests: 0 }), true);
  assert.equal(begins(4, { party: 4, guests: 1 }, 3000), true, "a guest who never comes in is not waited for forever");
  assert.equal(begins(3, { party: 4, guests: 0 }, 3000), false);
});

test("a raider follows a call said aloud by somebody there, and not for good one with no party behind it", async () => {
  assert.deepEqual(await atTheBoard([{ at: 104, from: "Bea" }], { parties: ["Bea"] }), { inside: true, joined: ["Bea"] });
  const others = [{ at: 102, from: "Aaron", type: "private" }, { at: 102, from: "Aaron", type: "clan" }, { at: 103, from: "Far away" }, { at: 103, from: "Aaron", text: "Chambers anyone?" }];
  assert.deepEqual(await atTheBoard([...others, { at: 108, from: "Bea" }], { parties: ["Bea"] }), { inside: true, joined: ["Bea"] });
  assert.deepEqual(await atTheBoard([{ at: 104, from: "Stranger" }, { at: 112, from: "Bea" }], { parties: ["Bea"] }), { inside: true, joined: ["Stranger", "Bea"] });
});

test("the raid counts once the chest is empty, also for one who emptied it before the script was started again", () => {
  const { chest, loot } = facts.olm.rewards;
  const full = below(facts.olm.floor.maxY, { emptied: false });
  full.run();
  assert.deepEqual(full.did, [["Search", chest]]);
  assert.equal(full.visit.won, undefined);
  const before = below(facts.olm.floor.maxY, { emptied: false, dialog: { text: loot.empty } });
  before.run();
  before.run();
  assert.equal(before.visit.won, "done");
  assert.ok(before.did.some(([option]) => option === "Climb"));
});

test("put out of a raid with another weapon in hand, its gear is not taken for lost", async () => {
  const { script } = require("../plugins/bots/bot-scripts/BossFighter.script");
  const task = script.tasks.find(({ name }) => name === "after a death");
  const after = async (bag) => {
    const read = { getPlayer: () => ({ hitpoints: 99 }), getChat: () => [], getEquipment: () => [{ name: "Twisted bow" }, { name: "Torva full helm" }], getInventory: () => bag, inventory: () => [], self: () => "me", tick: () => 500 };
    const sdk = { client: { read, actions: { waitForTicks: async () => {} } }, data: { server: { isFood: () => false } } };
    const { bossTable } = require("../plugins/bots/bot-scripts/BossFighter.script");
    const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");
    const boss = bossTable({ server: DataServer, db: { monsters: () => [{ size: 5, attackTypes: [] }] } }, "chambers-of-xeric");
    const state = { boss, room: 0, worn: ["Scythe of vitur", "Torva full helm"], packedFood: 3, diedAt: 100, belongings: null };
    return { said: await task.run({ sdk, state, params: {}, log() {} }), state };
  };
  const swapped = await after([{ name: "Scythe of vitur" }]);
  assert.equal(swapped.said, undefined);
  assert.equal(swapped.state.diedAt, null);
  assert.equal(swapped.state.needsRestock, true);
  assert.equal((await after([])).said, "stop", "one that is nowhere is gone");
});

test("the raid does not begin with somebody else in the place of one of its team", () => {
  const begins = (names) => {
    let clicked = false;
    const read = { getVarbit: (id) => ({ [facts.begin.leads]: 1, [facts.begin.players]: 3 }[id] ?? 0), getDialog: () => null, getPlayer: () => ({ name: "Bot 1" }), getNearbyPlayers: () => names.map((name) => ({ name })) };
    PartyOf.begun({ sdk: { client: { read, write: { clickComponent: () => { clicked = true; } } } }, params: { party: 2, guests: 1, briefing: { team: ["bot 2"], bots: ["bot 1", "bot 2"] } } }, facts, {}, 100);
    return clicked;
  };
  assert.deepEqual([["Ann", "Ben"], ["Ann", "Bot 2"], ["Bot 2"]].map(begins), [false, true, true], "a guest may be out of sight in there");
});

test("a guest who joins once the others wait at the way in is still the last it takes", async (t) => {
  const BOARD = [1246, 3560];
  const params = { boss: "chambers-of-xeric", skill: "expert", kills: 1, party: 2, guests: 1 };
  const [one, two] = [await bossScenario(t, { at: BOARD, params }), await bossScenario(t, { at: BOARD, params })];
  const guest = await scenario(t, { at: BOARD });
  const team = [one, two];
  const names = team.map(({ player }) => player.getUsername().toLowerCase());
  const briefed = (n) => ({ ...params, briefing: { team: [names[1 - n]], bots: names } });
  const channelOf = ({ sdk }) => sdk.client.read.getChatChannel();
  const inside = ({ player }) => player.getLocation().getX() > 6400; // instances lie past the map
  const mate = two.startScript("boss_fighter", briefed(1));
  let since = null;
  let out = null;
  await one.runScript("boss_fighter", briefed(0), { maxTicks: 400, team: [mate], until: () => {
    const tick = core.World.getProcessCycle();
    if (channelOf(one)?.members.length > 1) since ??= tick;
    if (since !== null && tick === since + 30) {
      out = team.map(inside);
      PM.emitCustomEvent("friends-chat:join", { player: guest.player, owner: channelOf(one).owner });
    }
    return team.every(inside);
  } });
  assert.deepEqual(out, [false, false], "not without the guest");
  assert.ok(team.every(inside), "and in once they have joined");
});

test("between two rooms a missing guest is given three minutes, a missing bot less", () => {
  const { rested } = require("../plugins/bots/bot-scripts/boss-fighter/Chambers.BotScripts");
  const goesOn = (guests, waited) => {
    const read = { getNearbyPlayers: () => [], getVarbit: () => 5, getInventory: () => [], getPlayer: () => ({ prayerPoints: 99, maxPrayerPoints: 99, runEnergy: 100, running: true }), tick: () => 1000, self: () => 1, runEnergy: () => 100, runToggled: () => true, getVarp: () => 0, getActivePrayers: () => [], getSkill: () => ({ level: 99, current: 99 }), getSkills: () => ({}) };
    const sdk = { client: { read, write: {}, queries: {}, actions: {} }, data: {} };
    return rested({ sdk, params: { party: 4, guests } }, { chambers: facts }, { fought: true, done: 1000 - waited }, { eatAtRatio: 0.5 }, { hitpoints: 99, maxHitpoints: 99, prayerPoints: 99, maxPrayerPoints: 99, runEnergy: 100, running: true }, 1000);
  };
  assert.deepEqual([[0, 59], [0, 60], [1, 60], [1, 299], [1, 300]].map(([guests, waited]) => goesOn(guests, waited)), [false, true, false, false, true]);
});
