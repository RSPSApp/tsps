// From server/: node --test tests/molanisks.test.cjs (after yarn build).
//
// Molanisks and the Slayer bell (docs/slayer.md, Molanisks) in a whole world: every plugin loaded, real players and
// packets, World.process ticks, hits through the engine's own queue. No recording shows one: the ids are the cache's.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Tasks = require("../plugins/skills/slayer/Data.Slayer");
const Molanisk = require("../plugins/skills/slayer/Molanisk.Slayer");
const DATA = require("../plugins/skills/data/molanisks.json");

const MOLANISK = 1, CAVE_BUG = 481, CAVE_CRAWLER = 406, BELL = 10952;
/** The dungeon is dark: without a light nobody can see to attack (Darkness.plugin.js). */
const LIT_LANTERN = 4550;
const { onWall: ON_WALL, empty: EMPTY } = DATA.locs;

let core, api, count = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  api = PM.createApi("MolaniskTest");
  for (const y of [5194, 5220, 5250]) for (const x of [2706, 2730, 2748]) core.RegionManager.loadMapFiles(x, y);
  core.RegionManager.loadMapFiles(3514, 9520);
});
after(() => PM.emitServerShutdown({}));

const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];
const slayerXp = (player) => player.getSkillManager().getExperience(core.Skill.SLAYER);

function join(t, tile, { items = [], worn = {}, slayer = 99, level = 99 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`molanisk${++count}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...tile));
  assert.ok(core.World.getPlayers().add(player));
  player.needsPlacement = false;
  player.setRegistered(true);
  player.setArea(AreaManager.get(player.getLocation()));
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  for (const skill of ["HITPOINTS", "SLAYER", "ATTACK", "STRENGTH", "DEFENCE", "PRAYER"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], level, false).setCurrentLevel(core.Skill[skill], level, false);
  }
  player.getSkillManager().setMaxLevels(core.Skill.SLAYER, slayer, false).setCurrentLevel(core.Skill.SLAYER, slayer, false);
  items.forEach((id, slot) => player.getInventory().setItem(slot, new core.Item(id, 1)));
  for (const [slot, id] of Object.entries(worn)) player.getEquipment().setItem(Number(slot), new core.Item(id, 1));
  player.setAutoRetaliate(false);
  // As a login does: the NPCs around the player take their turns and see them.
  World.wakeRegions();
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getPlayers().remove(player);
    player.setRegistered(false);
  });
  return { player, send: async (packet) => { await connection.dispatch([packet]); connection.processTurnPackets(); } };
}

function spawn(t, id, x, y, z = 0, more = {}) {
  const npc = api.spawnNpc({ id, x, y, z, wanderRadius: 0, ...more });
  npc.__skipDefaultRespawn = true;
  t.after(() => { if (npc.isRegistered()) api.removeNpc(npc); });
  return npc;
}

function ticks(n, each = () => {}) {
  for (let i = 0; i < n; i++) { core.World.process(); if (each(i) === false) return; }
}

/** Kills `npc` in one real hit of the player's, and lets it die. */
function kill(player, npc) {
  const hit = new core.PendingHit(player, npc, core.CombatFactory.MELEE_COMBAT, { delay: 0, rollAccuracy: false });
  hit.setTotalDamage(npc.getHitpoints());
  core.CombatFactory.addPendingHit(hit);
  ticks(16, () => npc.isRegistered());
}


const ring = (send) => send({ type: "inventory_action", itemId: BELL, slot: 0, widgetId: 149 << 16, option: "Ring", optionIndex: 1 });
const locAt = ([x, y, z], id) => MapObjects.get(id, new core.Location(x, y, z), null) != null;
const molanisks = () => [...core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getId() === MOLANISK);
/** The wall at 2730, 5205 and the open floor in front of it. */
const WALL = DATA.walls.find(([x, y]) => x === 2730 && y === 5205);

/** Open floor exactly `distance` tiles from the wall, further from every other one. */
function floorNear([x, y, z], distance) {
  const far = (tx, ty, [wx, wy]) => Math.max(Math.abs(tx - wx), Math.abs(ty - wy));
  for (let dy = -distance; dy <= distance; dy++) for (let dx = -distance; dx <= distance; dx++) {
    const tile = [x + dx, y + dy, z];
    if (far(tile[0], tile[1], [x, y]) !== distance || core.RegionManager.blocked(new core.Location(...tile), null)) continue;
    if (DATA.walls.every((wall) => (wall[0] === x && wall[1] === y) || far(tile[0], tile[1], wall) > distance)) return tile;
  }
  throw new Error(`no floor ${distance} from ${x},${y}`);
}

/** Rings until the molanisk of `wall` is down and returns it. */
async function lure(send, wall) {
  await ring(send);
  ticks(8, () => molanisks().length === 0);
  const [npc] = molanisks();
  assert.ok(npc, "it came off the wall");
  assert.deepEqual(at(npc), wall.slice(0, 3));
  return npc;
}

/** Everything back on its wall, whatever a test left behind. */
function settle(t) {
  t.after(() => {
    for (const npc of molanisks()) api.removeNpc(npc);
    ticks(DATA.returnTicks + 8);
  });
}

test("the map has a molanisk on each of the ten walls, all within reach of the bell", () => {
  assert.equal(DATA.walls.length, 10);
  for (const wall of DATA.walls) {
    const [x, y, z, face] = wall;
    core.RegionManager.loadMapFiles(x, y);
    const loc = MapObjects.get(ON_WALL, new core.Location(x, y, z), null);
    assert.ok(loc, `${x},${y}`);
    assert.deepEqual([loc.getType(), loc.getFace()], [DATA.locType, face]);
  }
  assert.equal(molanisks().length, 0, "none walk about");
});

test("a Slayer bell brings it down on its ringer; killed on task it counts, and it goes back on its wall", async (t) => {
  settle(t);
  const [x, y] = WALL;
  const { player, send } = join(t, floorNear(WALL, 2), { items: [BELL, LIT_LANTERN], worn: { [core.Equipment.WEAPON_SLOT]: core.ItemIdentifiers.ABYSSAL_WHIP } });
  const played = [];
  const real = player.performAnimation.bind(player);
  t.mock.method(player, "performAnimation", (animation) => { played.push(animation.getId()); return real(animation); });
  const task = [...Tasks.get().taskById.values()].find((entry) => entry.displayName === "Molanisks");
  for (const [name, value] of [["slayer_target", task.id], ["slayer_count", 50], ["slayer_count_original", 50]]) {
    player.getPacketSender().sendConfig(core.CacheDefinitions.getVarpId(name), value);
  }
  const before = slayerXp(player);
  const npc = await lure(send, WALL);
  assert.equal(played[0], 6083);
  assert.ok(!locAt(WALL, ON_WALL) && locAt(WALL, EMPTY), "the wall is empty while it is down");
  ticks(3);
  assert.equal(npc.getCombat().getTarget(), player);
  await ring(send);
  ticks(6);
  assert.equal(molanisks().length, 1, "one at a time");
  player.setHitpoints(99);
  const hits = [];
  ticks(1000, () => {
    if (player.getHitpoints() < 99) hits.push(99 - player.getHitpoints());
    player.setHitpoints(99);
    return hits.length < 30;
  });
  assert.equal(hits.length, 30, "it hits");
  assert.ok(Math.max(...hits) <= 5, `for 5 at most: ${hits}`);
  await send({ type: "npc_option", index: npc.getIndex(), clickType: 2 });
  ticks(600, () => { player.setHitpoints(99); return npc.isRegistered(); });
  assert.equal(npc.isRegistered(), false, "it dies");
  assert.equal(slayerXp(player) - before, 52);
  assert.equal(player.getPacketSender().getVarp(core.CacheDefinitions.getVarpId("slayer_count")), 49);
  assert.equal(locAt([x, y, 0], ON_WALL), false);
  ticks(DATA.returnTicks + 3);
  assert.ok(locAt(WALL, ON_WALL) && !locAt(WALL, EMPTY), "back on the wall");
  assert.equal(molanisks().length, 0, "nothing respawned on the floor");
});

test("somebody who comes later sees the wall as it is: empty, or with its molanisk again", async (t) => {
  settle(t);
  const { player, send } = join(t, floorNear(WALL, 2), { items: [BELL] });
  const [x, y] = WALL;
  /** The loc on the wall once a scene that starts from the map has had everything a newcomer is sent. */
  const seen = () => {
    const { player: other } = join(t, floorNear(WALL, 3));
    let shown = ON_WALL;
    const here = (object) => object.getLocation().getX() === x && object.getLocation().getY() === y && object.getType() === DATA.locType;
    t.mock.method(other.getPacketSender(), "sendObjectRemoval", (object) => { if (here(object)) shown = null; return other.getPacketSender(); });
    t.mock.method(other.getPacketSender(), "sendObject", (object) => { if (here(object)) shown = object.getId(); return other.getPacketSender(); });
    core.ObjectManager.onRegionChange(other, x - 52, y - 52);
    return shown;
  };
  const pending = () => World.getRemovedObjects().filter((object) => object.getLocation().getX() === x && object.getLocation().getY() === y).length;
  for (let round = 0; round < 3; round++) {
    kill(player, await lure(send, WALL));
    assert.equal(seen(), EMPTY);
    ticks(DATA.returnTicks + 3);
    assert.equal(seen(), ON_WALL);
    assert.equal(pending(), 0, "nothing piles up");
  }
});

test("rung three times at once, by two players, and on every tick after: one molanisk, for the first", async (t) => {
  settle(t);
  const first = join(t, floorNear(WALL, 2), { items: [BELL] });
  const second = join(t, floorNear(WALL, 2), { items: [BELL] });
  for (const { send } of [first, first, first, second]) await ring(send);
  for (let tick = 0; tick < 30; tick++) {
    ticks(1);
    first.player.setHitpoints(99);
    await ring(first.send);
    await ring(second.send);
    assert.ok(molanisks().length <= 1, `tick ${tick}`);
  }
  assert.equal(molanisks()[0]?.getCombat().getTarget(), first.player);
});

test("the bell does nothing from 4 tiles away, or below 39 Slayer", async (t) => {
  settle(t);
  for (const [distance, slayer] of [[4, 99], [2, 38]]) {
    const { send } = join(t, floorNear(WALL, distance), { items: [BELL], slayer });
    await ring(send);
    ticks(8);
    assert.equal(molanisks().length, 0, `${distance} tiles, ${slayer} Slayer`);
    assert.ok(locAt(WALL, ON_WALL));
  }
});

test("a monster already fighting the ringer stops, and the molanisk takes over", async (t) => {
  settle(t);
  const { player, send } = join(t, floorNear(WALL, 2), { items: [BELL] });
  const [x, y] = at(player);
  const bug = spawn(t, CAVE_BUG, x + 1, y);
  ticks(1);
  bug.getCombat().attack(player);
  ticks(3);
  assert.equal(bug.getCombat().getTarget(), player);
  const npc = await lure(send, WALL);
  ticks(6);
  assert.equal(npc.getCombat().getTarget(), player);
  assert.notEqual(bug.getCombat().getTarget(), player);
});

test("a cave crawler that keeps coming back does not get the ringer from the molanisk", async (t) => {
  settle(t);
  const wall = DATA.walls.find(([x, y]) => x === 2713 && y === 5213);
  // Which of the two bites first is a matter of ticks, so the ring comes at a different one each round.
  for (let round = 0; round < 32; round++) {
    const { player, send } = join(t, floorNear(wall, 2), { items: [BELL], level: 35 });
    player.setAutoRetaliate(round % 8 < 4);
    const [x, y] = at(player);
    const crawler = spawn(t, CAVE_CRAWLER, x + 1, y);
    const healed = () => player.setHitpoints(35);
    ticks(30, () => { healed(); return player.getCombat().getAttacker() !== crawler; });
    assert.equal(player.getCombat().getAttacker(), crawler, "it attacks by itself");
    ticks(round % 4, healed);
    const npc = await lure(send, wall);
    ticks(12, healed);
    assert.equal(player.getCombat().getAttacker(), npc, `round ${round}: the molanisk has the player`);
    assert.equal(npc.getCombat().getTarget(), player);
    api.removeNpc(crawler);
    kill(player, npc);
    World.getPlayers().remove(player);
    ticks(DATA.returnTicks + 3);
  }
});

test("the cave's ways in and out work by clicks: the ladder from the city and the tunnel to the Kalphite Lair", async (t) => {
  const { player, send } = join(t, [2742, 5236, 3], { items: [LIT_LANTERN] });
  const dorgeshuun = QuestRuntime.getRegisteredQuests().find((quest) => quest.key === "death_to_the_dorgeshuun");
  dorgeshuun.setStage(player, 100);
  const click = async (id, x, y, action) => {
    const [, , z] = at(player);
    await send({ type: "object_option", id, x, y, clickType: 1, action });
    ticks(60, () => { player.setHitpoints(99); return at(player)[2] === z; });
    ticks(2);
    return at(player);
  };
  assert.deepEqual(await click(22666, 2719, 5241, "Climb-down"), [2715, 5241, 0], "down from the city");
  assert.deepEqual(await click(22600, 2716, 5241, "Climb-up"), [2719, 5241, 3], "and straight back up");
  player.moveTo(new core.Location(2712, 5207, 0));
  ticks(1);
  assert.deepEqual(await click(22656, 2710, 5206, "Enter"), [3514, 9521, 2], "to the Kalphite Lair");
  assert.deepEqual(await click(23596, 3515, 9520, "Enter"), [2711, 5206, 0], "and back");
});

test("it is after its ringer only: somebody else beside it is left alone, and it climbs back", async (t) => {
  settle(t);
  const { player, send } = join(t, floorNear(WALL, 2), { items: [BELL] });
  // In plain sight, of a level it would hunt, and with too little Slayer to hit it.
  const { player: bystander } = join(t, [WALL[0] + 1, WALL[1] + 1, WALL[2]], { slayer: 1, level: 40 });
  const npc = await lure(send, WALL);
  const targets = new Set();
  const watch = (n) => ticks(n, () => { targets.add(npc.getCombat().getTarget()); });
  watch(5);
  assert.ok(targets.has(player), "after the one who rang");
  player.moveTo(new core.Location(3222, 3218, 0));
  watch(DATA.idleTicks + DATA.returnTicks + 23);
  assert.equal(targets.has(bystander), false, "never after the other");
  assert.equal(npc.isRegistered(), false);
  assert.ok(locAt(WALL, ON_WALL), "and its wall can be rung again");
});

test("a ringer who leaves or logs out: it climbs back, and the wall can be rung again", async (t) => {
  settle(t);
  const { player, send } = join(t, floorNear(WALL, 2), { items: [BELL] });
  const npc = await lure(send, WALL);
  player.moveTo(new core.Location(3222, 3218, 0));
  ticks(DATA.idleTicks + 20, () => npc.isRegistered());
  assert.equal(npc.isRegistered(), false);
  ticks(DATA.returnTicks + 3);
  assert.ok(locAt(WALL, ON_WALL));
  player.moveTo(new core.Location(...floorNear(WALL, 2)));
  ticks(2);
  await lure(send, WALL);
});
