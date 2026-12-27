// After yarn build: node --test tests/canoes.test.cjs
const assert = require("node:assert/strict");
const { test, before, beforeEach } = require("node:test");
const freeToAct = require("./free-to-act.cjs");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Skill } = require("../dist/game/model/Skill");
const { Animation } = require("../dist/game/model/Animation");
const { Location } = require("../dist/game/model/Location");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
const { Item } = require("../dist/game/model/Item");
const { ChatType } = require("../dist/net/protocol/ClientProtocol");
const plugin = require("../plugins/world/Canoes.plugin");
const { stations, TYPES, CHOP_DELAY_TICKS } = plugin._test;
const spawned = [];
const walkers = new Set();
const axe = { id: 1359, requiredLevel: 41, tier: 6, animationId: 867 };
const tasks = [];
const events = [];
const prompts = [];
const worldPlayers = new Set();
const worldObjects = new Set();
let members = true;
let tick = 0;
class CountdownTask {
  constructor(key, ticks, run) { Object.assign(this, { key, due: tick + ticks, run }); }
}
class PrivateArea {
  enter(player) { player.area = this; }
  add() {}
  leave(player) { player.area = null; }
  postLeave() {}
}
function advance(ticks) {
  for (let n = 0; n < ticks; n++) {
    tick++;
    for (const task of [...tasks]) if (task.due <= tick && tasks.includes(task)) {
      tasks.splice(tasks.indexOf(task), 1);
      task.run();
    }
    // The movement pass comes after the tick's tasks.
    for (const p of walkers) p.step();
  }
}
/** Runs ticks until `done`, and returns how many it took. */
function until(done, max = 20) {
  for (let n = 0; n <= max; n++) { if (done()) return n; advance(1); }
  assert.fail(`not done after ${max} ticks`);
}
beforeEach(() => { worldPlayers.clear(); worldObjects.clear(); });
before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  const core = {
    CacheDefinitions, Skill, Animation, Location, GameObject, CountdownTask, PrivateArea, Item, ChatType,
    DialogueChainBuilder: class { add() { return this; } }, NpcDialogue: class {},
    Boundary: class {},
    TaskManager: { submit: (task) => tasks.push(task), cancelTasks: (key) => { for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].key === key) tasks.splice(i, 1); } },
    WorldDefinition: { isMembersWorld: () => members },
    World: {
      forEachNetworkPlayer: (visit) => { for (const other of worldPlayers) if (other.isRegistered()) visit(other); },
      getObjects: () => [...worldObjects],
    },
    ObjectManager: {
      objectsAt: (location) => [...worldObjects].filter((object) => object.getLocation().equals(location)),
      replaceInPlace: (outgoing, incoming) => {
        worldObjects.delete(outgoing);
        core.ObjectManager.register(incoming, true);
      },
      register: (object, update) => {
        for (const other of [...worldObjects]) {
          if (other.getType() === object.getType() && other.getLocation().equals(object.getLocation()) && other.getOwner() === object.getOwner()) worldObjects.delete(other);
        }
        worldObjects.add(object);
        if (update) core.World.forEachNetworkPlayer((viewer) => viewer.getPacketSender().sendObject(object));
      },
      deregister: (object, update) => {
        worldObjects.delete(object);
        if (update) core.World.forEachNetworkPlayer((viewer) => viewer.getPacketSender().sendObjectRemoval(object));
      },
    },
  };
  plugin.register({
    core,
    persistAttribute() {}, onObjectInteraction() {}, onNpcsInteraction() {}, onNpcDialogueCondition() {}, onInterfaceActionClick() {}, onCustomEvent() {}, onPlayerLogin() {}, onPlayerLogout() {}, onPlayerBeforeDeath() {},
    spawnNpc: (spawn) => {
      const npc = { spawn, flags: new Set(), steps: [], getMovementQueue: () => ({ addSteps: (at) => npc.steps.push(at) }), setFlag: (flag) => npc.flags.add(flag), isRegistered: () => false };
      spawned.push(npc);
      return npc;
    },
    removeNpc() {},
    sendMultiChatboxPrompt: (p, title, ...pairs) => {
      if (pairs.length < 2 || pairs.length % 2 !== 0 || !pairs.every((pair, i) => i % 2 ? typeof pair === "function" : typeof pair === "string")) return false;
      prompts.push({ player: p, title, pairs });
      return true;
    },
    emitCustomEvent: (name, event) => {
      if (name === "woodcutting:axe") event.axe = (event.itemId ? event.itemId === axe.id : event.player.hasAxe) ? axe : null;
      else events.push({ name, ...event });
    },
  });
});
function player(station = stations[0], woodcutting = 99) {
  const attrs = new Map();
  const vars = new Map();
  const varps = new Map();
  const p = {
    hasAxe: true, location: new Location(...(station.shape ?? station.tree), 0), messages: [], packets: [], xp: 0, interfaceId: -1, blocked: false, animation: -1,
    getAttribute: (key, fallback) => attrs.has(key) ? attrs.get(key) : fallback,
    setAttribute: (key, value) => attrs.set(key, value),
    getLocation: () => p.location, moveTo: (at) => { p.location = at; },
    getArea: () => p.area,
    setUntargetable() {}, setPositionToFace() {},
    setInterfaceId: (id) => { p.interfaceId = id; }, getInterfaceId: () => p.interfaceId,
    sendMessage: (text) => p.messages.push(text), isRegistered: () => true, getHitpoints: () => 99, isTeleportingReturn: () => false,
    performAnimation: (animation) => { p.animation = animation.getId(); p.animations.push([tick, animation.getId()]); },
    animations: [], varbits: [], held: null,
    step: () => { if (p.held) p.location = new Location(p.location.getX() + p.held[0], p.location.getY() + p.held[1], 0); p.held = null; },
    getSpellbook: () => ({ getInterfaceId: () => 218 }), getInventory: () => ({ refreshItems() {} }), getEquipment: () => ({ refreshItems() {} }),
    getMovementQueue: () => movement,
    getSkillManager: () => ({ getCurrentLevel: () => woodcutting, addExperience: (skill, xp) => { p.xp += xp; } }),
    getPacketSender: () => sender,
  };
  const movement = { reset: () => movement, setBlockMovement: (value) => { p.blocked = value; return movement; },
    canWalkTo: () => true, stepWhileHeld: (dx, dy) => { p.held = [dx, dy]; return true; } };
  walkers.add(p);
  worldPlayers.add(p);
  const sender = new Proxy({ sendVarbit: (id, value) => { vars.set(id, value); p.varbits.push([tick, id, value]); }, sendConfig: (id, value) => varps.set(id, value), getVarbit: (id) => vars.get(id) ?? 0, getVarp: (id) => varps.get(id) ?? 0 }, { get: (o, key) => o[key] ?? ((...args) => { p.packets.push([key, ...args]); return sender; }) });
  return freeToAct(p);
}
function object(station) {
  return new GameObject(CacheDefinitions.getLocId(station.loc), new Location(...station.tree, 0), 10, 3);
}
function sent(p, name) { return p.packets.filter(([key]) => key === name).map(([, ...args]) => args); }
function sounds(p) { return sent(p, "sendSound").map(([id]) => id); }
function spam(p) { return sent(p, "sendTypedMessage").filter(([type]) => type === ChatType.SPAM).map(([, text]) => text); }
function choose(p, group, child) { plugin._test.select({ player: p, buttonId: (group << 16) | child, opId: 1 }); }
function make(p, station, type) {
  const oldRandom = Math.random;
  Math.random = () => 0;
  try {
    plugin._test.chop({ player: p, object: object(station) }); until(() => plugin._test.state(p, station) === 10);
    plugin._test.shape({ player: p, object: object(station) }); until(() => p.interfaceId === 416);
    choose(p, 416, type.button); until(() => plugin._test.state(p, station) === type.id);
    plugin._test.float({ player: p, object: object(station) }); advance(2);
  } finally { Math.random = oldRandom; }
}

test("cache station transforms, native interfaces and every axe carving animation exist", () => {
  for (const s of stations.filter((s) => s.tree)) {
    const definition = CacheDefinitions.getObject(CacheDefinitions.getLocId(s.loc));
    assert.equal(definition.transformVarbit, CacheDefinitions.getVarbitId(s.state));
    assert.equal(CacheDefinitions.getObject(definition.transforms[10]).actions[0], "Shape-Canoe");
    assert.equal(CacheDefinitions.getObject(definition.transforms[14]).actions[0], "Paddle Canoe");
  }
  assert.equal(CacheDefinitions.getInterfaceId("canoe_map_lum"), 953);
  assert.equal(CacheDefinitions.getInterfaceId("canoe_map_dougne"), 952);
  for (const a of require("../plugins/skills/Woodcutting.plugin").AXES) {
    assert.ok(Number.isInteger(plugin._test.carvingSequence(a)), `${a.id}: ${CacheDefinitions.getSeqName(a.animationId)}`);
  }
});

for (const [name, id] of [["Trailblazer Reloaded Dragon axe (or)", 30352], ["Infernal axe (or)", 25066], ["uncharged Infernal axe (or)", 25371],
  ["Trailblazer Reloaded Infernal axe (or)", 30347], ["uncharged Trailblazer Reloaded Infernal axe (or)", 30348]])
test(`the ${name} carves with the first Trailblazer Dragon axe (or)'s animation, for the cache has no ordinary carving of its own`, () => {
  const usual = { ...axe };
  Object.assign(axe, require("../plugins/skills/Woodcutting.plugin").AXES.find((a) => a.id === id));
  const oldRandom = Math.random;
  Math.random = () => 0;
  try {
    const station = stations[0];
    const p = player(station);
    p.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(station.state), 10);
    plugin._test.shape({ player: p, object: object(station) }); until(() => p.interfaceId === 416);
    choose(p, 416, 12); until(() => plugin._test.state(p, station) === 3);
    const carving = CacheDefinitions.getSeqId("human_canoeing_carve_trailblazer_axe_no_infernal");
    assert.ok(Number.isInteger(carving));
    assert.deepEqual([...new Set(p.animations.map(([, id]) => id).filter((id) => id !== -1))], [carving]);
  } finally { Math.random = oldRandom; Object.assign(axe, usual); }
});

test("all route pairs enforce distance, separate rivers and Waka-only Wilderness destinations", () => {
  for (const from of stations.filter((s) => s.tree)) for (const to of stations) for (const type of TYPES) {
    const expected = from.id !== to.id && from.river === to.river && (type.id === 4 || (to.id !== 0 && to.id !== 5 && Math.abs(from.id - to.id) <= type.id));
    assert.equal(plugin._test.canTravel(from, to, type), expected, `${from.id}>${to.id}, ${type.id}`);
  }
  assert.equal(plugin._test.canTravel(stations[4], stations[3], TYPES[0]), true, "a log can leave Ferox for Edgeville");
});

test("level, axe and membership requirements stop construction without state changes", () => {
  // Barbarian Village: no walk is recorded there, so the missing axe is refused at once too.
  for (const [station, woodcutting, hasAxe] of [[stations[0], 11, true], [stations[2], 99, false]]) {
    const p = player(station, woodcutting); p.hasAxe = hasAxe;
    plugin._test.chop({ player: p, object: object(station) });
    assert.equal(plugin._test.state(p, station), 0); assert.equal(p.blocked, false);
    assert.equal(p.messages.length, 1);
  }
  members = false;
  const p = player(stations[6]); plugin._test.chop({ player: p, object: object(stations[6]) });
  assert.match(p.messages[0], /members world/); assert.equal(p.blocked, false);
  members = true;
});

test("chop, shape, float and paddle follow native state, award XP once and reject repeated choices", () => {
  const s = stations[3]; const p = player(s);
  make(p, s, TYPES[3]);
  assert.equal(plugin._test.state(p, s), 14); assert.equal(p.xp, 150); assert.equal(p.blocked, false);
  choose(p, 416, 11); assert.equal(p.xp, 150);
  plugin._test.paddle({ player: p, object: object(s) }); assert.equal(p.interfaceId, 953);
  assert.ok(events.some((e) => e.name === "diary:task" && e.task === "make-a-waka-canoe-near-edgeville"));
  plugin._test.logout({ player: p }); assert.equal(plugin._test.state(p, s), 0);
});

test("a real map choice rows privately, lands, consumes the canoe and releases controls", () => {
  const from = stations[6]; const to = stations[7]; const p = player(from);
  make(p, from, TYPES[3]);
  plugin._test.paddle({ player: p, object: object(from) }); choose(p, 952, 12);
  spawned.length = 0;
  let faced = null;
  p.setPositionToFace = (at) => { faced = at; };
  const varbit = (name) => p.getPacketSender().getVarbit(CacheDefinitions.getVarbitId(name));
  advance(2); assert.equal(p.location.getX(), 1817); assert.equal(p.blocked, true);
  assert.equal(spawned.length, 0, "the rowing starts a tick after the player is moved");
  const closed = () => sent(p, "closeSubInterface").map(([uid]) => uid);
  const inventoryTab = (161 << 16) | 79;
  assert.ok(closed().includes(inventoryTab), "the side tabs close for the ride");
  advance(1);
  assert.deepEqual([faced.getX(), faced.getY()], [1816, 4515], "rowing faces west");
  assert.equal(varbit("fov_clamp"), 1); assert.equal(varbit("draw_distance_max_override"), 1);
  assert.equal(spawned.length, 4);
  assert.ok(spawned.every((npc) => npc.flags.has("movement:ignore-clipping")));
  advance(7);
  assert.deepEqual(spawned.slice(4).map((npc) => [npc.spawn.x, npc.spawn.y]), [[1821, 4500]], "scenery_1 returns south on +7");
  advance(3);
  assert.deepEqual(spawned.slice(5).map((npc) => [npc.spawn.x, npc.spawn.y]).sort(), [[1819, 4505], [1820, 4501]]);
  advance(16);
  assert.equal(varbit("fov_clamp"), 0); assert.equal(varbit("draw_distance_max_override"), 0);
  assert.deepEqual([p.location.getX(), p.location.getY()], to.landing);
  assert.equal(p.area, null); assert.equal(p.blocked, false); assert.equal(plugin._test.state(p, from), 0);
  assert.match(spam(p).at(-1), /Your canoe sinks/);
  assert.ok(sent(p, "sendTabInterface").some(([, group]) => group === 149), "the side tabs come back");
  const [, , , { postScripts: [fade] }] = sent(p, "mountSubInterface").filter(([, group]) => group === 174).at(-1);
  assert.deepEqual(fade, { scriptId: 948, args: [0, 0, 0, 255, 50] }, "the landing fades in from black");
});

test("floating and arriving play their sounds; arrival is a spam line with the sinking canoe at the station's tile", () => {
  const from = stations.find((station) => station.id === 4); const to = stations.find((station) => station.id === 3);
  const p = player(from);
  make(p, from, TYPES[3]);
  assert.ok(sounds(p).includes(2731), "pushing the canoe in plays 2731");
  assert.deepEqual(sent(p, "sendInterfaceScript").find(([id]) => id === 2524), [2524, [3612928, 0]], "the shaping menu's modal arguments");
  p.packets.length = 0;
  plugin._test.paddle({ player: p, object: object(from) });
  assert.deepEqual(sent(p, "sendInterfaceScript").find(([id]) => id === 2524), [2524, [-1, -1]], "the map's modal arguments");
  choose(p, 953, 17);
  advance(28);
  assert.deepEqual(spam(p), [], "28 ticks after the choice the ride is still on");
  advance(1);
  assert.deepEqual(spam(p), ["You arrive at the Barbarian Village.<br>Your canoe sinks into the water after the hard journey."]);
  assert.ok(!p.messages.some((text) => /You arrive/.test(text)), "not a plain game message");
  assert.ok(sounds(p).includes(2732), "arrival plays 2732");
  const [sinking] = sent(p, "sendObject").map(([o]) => o);
  assert.equal(sinking.getId(), CacheDefinitions.getLocId("canoeing_waka_sinking"));
  assert.deepEqual([sinking.getLocation().getX(), sinking.getLocation().getY(), sinking.getType(), sinking.getFace()], [3109, 3411, 10, 1]);
});

test("Waka travel from Lumbridge to Edgeville emits the Lumbridge diary task", () => {
  const from = stations.find((station) => station.id === 1);
  const p = player(from);
  make(p, from, TYPES[3]);
  plugin._test.paddle({ player: p, object: object(from) });
  choose(p, 953, 22);
  const credits = () => events.filter((event) => event.name === "diary:task"
    && event.diary === "lumbridge"
    && event.task === "travel-from-lumbridge-to-edgeville-on-a-waka-can").length;
  const before = credits();
  advance(1);
  assert.equal(credits() - before, 0, "not before the move to the river");
  advance(1);
  assert.deepEqual(tile(p), [1817, 4515]);
  assert.equal(credits() - before, 1, "with the move to the river, a tick before the rowing (RSProx 227/1723 ticks 9331 and 9332)");
  advance(26);
  assert.deepEqual(spam(p), []);
  advance(1);
  assert.equal(spam(p).length, 1, "the arrival, 27 ticks after the credit (RSProx 227/1723 tick 9358)");
  assert.equal(credits() - before, 1, "once");
});

test("paddling from Lumbridge to the Champions' Guild emits canoe:departed for the Leagues V deed with the move to the river (RSProx 227/1710 tick 6860)", () => {
  const from = stations.find((station) => station.id === 1);
  const p = player(from);
  make(p, from, TYPES[0]);
  plugin._test.paddle({ player: p, object: object(from) });
  events.length = 0;
  choose(p, 953, 12);
  const departed = () => events.filter((event) => event.name === "canoe:departed").map(({ from: a, to: b }) => [a, b]);
  advance(1);
  assert.deepEqual(departed(), [], "not before the move to the river");
  advance(1);
  assert.deepEqual(tile(p), [1817, 4515]);
  assert.deepEqual(departed(), [[1, 2]], "2 ticks after the choice, a tick before the rowing");
  advance(27);
  assert.equal(spam(p).length, 1, "the arrival (RSProx 227/1710 tick 6887)");
  assert.deepEqual(departed(), [[1, 2]], "once");
});

test("only trips from or to Ferox Enclave or the Wilderness pond row through the cave (#7630)", () => {
  const { RIDES, rideFor } = plugin._test;
  for (const from of stations.filter((s) => s.tree)) for (const to of stations) {
    if (from.river !== to.river || from.id === to.id) continue;
    const wilderness = [5, 0].includes(from.id) || [5, 0].includes(to.id);
    assert.equal(rideFor(from, to), wilderness ? RIDES.cave : RIDES.river, `${from.id}>${to.id}`);
  }
});

test("the cave ride plays the captured scene: tile, camera, short paddle loop, cave scenery and timing (local 1002252)", () => {
  const from = stations.find((station) => station.id === 5); const to = stations.find((station) => station.id === 4);
  const p = player(from);
  make(p, from, TYPES[0]);
  plugin._test.paddle({ player: p, object: object(from) });
  choose(p, 953, 22);
  spawned.length = 0; p.packets.length = 0;
  let faced = null;
  p.setPositionToFace = (at) => { faced = at; };
  advance(2);
  assert.deepEqual([p.location.getX(), p.location.getY()], [1845, 4492]);
  assert.equal(spawned.length, 0, "moved a tick before the rowing starts");
  advance(1);
  assert.deepEqual([faced.getX(), faced.getY()], [1844, 4492]);
  assert.equal(p.animation, CacheDefinitions.getSeqId("canoeing_rowing"));
  assert.deepEqual(sent(p, "sendCameraMoveTo").map(([x, y, h]) => [x, y, h]), [[1838, 4492, 275]]);
  assert.deepEqual(sent(p, "sendCameraLookAt").map(([x, y, h]) => [x, y, h]), [[1845, 4492, 100]]);
  assert.deepEqual(sent(p, "sendSoundEffect").map(([id, loops]) => [id, loops]), [[2728, 10]]);
  const npc = (name) => CacheDefinitions.getNpcId(name);
  const at = () => spawned.map((n) => [n.spawn.id, n.spawn.x, n.spawn.y]);
  assert.deepEqual(at(), [[npc("canoeing_cave_scenery_1"), 1842, 4489]]);
  advance(5);
  assert.deepEqual(at(), [
    [npc("canoeing_cave_scenery_1"), 1842, 4489], [npc("canoeing_cave_scenery_2"), 1846, 4489],
    [npc("canoeing_cave_scenery_1"), 1842, 4483], [npc("canoeing_cave_scenery_2"), 1846, 4485],
    [npc("canoeing_cave_scenery_3"), 1846, 4481],
  ]);
  assert.ok(spawned.every((n) => n.flags.has("movement:ignore-clipping") && n.steps.length === 1 && n.steps[0].getY() === 4511), "each walks north until the ride ends");
  const fades = () => sent(p, "mountSubInterface").filter(([, group]) => group === 174).length;
  assert.equal(fades(), 1, "the fade clears on +1");
  advance(6);
  assert.equal(fades(), 1, "no fade to black yet on +11");
  advance(1);
  assert.equal(fades(), 2, "the fade to black on +12");
  assert.equal(spawned.length, 5, "the cave scenery never respawns");
  advance(2);
  assert.deepEqual([p.location.getX(), p.location.getY()], [1845, 4492], "still in the cave on +14");
  advance(6);
  assert.deepEqual([p.location.getX(), p.location.getY()], to.landing, "moved under the black screen on +15");
  assert.equal(p.blocked, true); assert.deepEqual(spam(p), [], "still held on +20");
  advance(1);
  assert.match(spam(p).at(-1), /You arrive at Edgeville/);
  assert.equal(p.blocked, false); assert.equal(p.area, null);
});

test("the Wilderness pond choice offers paired confirmation options and rows there", () => {
  const from = stations[4]; const to = stations[5]; const p = player(from);
  make(p, from, TYPES[3]);
  plugin._test.paddle({ player: p, object: object(from) });
  prompts.length = 0;
  choose(p, 953, 28);
  assert.equal(prompts.length, 1, "the map choice must register one confirmation prompt");
  const yes = prompts[0].pairs[1];
  assert.equal(typeof yes, "function");
  yes(p, 0, prompts[0].pairs[0]);
  advance(2);
  assert.equal(p.blocked, true);
  assert.deepEqual([p.location.getX(), p.location.getY()], [1845, 4492], "the pond is rowed to through the cave");
  advance(21);
  assert.equal(p.blocked, true, "still held 23 ticks after the choice");
  assert.deepEqual(spam(p), []);
  advance(1);
  assert.deepEqual([p.location.getX(), p.location.getY()], to.landing);
  assert.equal(p.blocked, false); assert.equal(plugin._test.state(p, from), 0);
  assert.match(spam(p).at(-1), /Your canoe sinks/);
});

test("a second station clears the previous canoe; logout cancels work and an interrupted ride returns safely", () => {
  const p = player(stations[0]); make(p, stations[0], TYPES[0]);
  p.location = new Location(...stations[1].tree, 0);
  plugin._test.chop({ player: p, object: object(stations[1]) });
  assert.equal(plugin._test.state(p, stations[0]), 0);
  plugin._test.logout({ player: p }); advance(8); assert.equal(p.blocked, false); assert.equal(p.xp, 30);
  p.location = new Location(...stations[6].tree, 0); make(p, stations[6], TYPES[3]);
  plugin._test.paddle({ player: p, object: object(stations[6]) }); choose(p, 952, 12); advance(2);
  plugin._test.logout({ player: p }); advance(30);
  assert.deepEqual([p.location.getX(), p.location.getY()], stations[6].shape, "back where the canoe was launched");
  assert.equal(p.blocked, false); assert.equal(p.area, null);
});

test("shaping success uses Wiki interpolation and caps above 100 percent", () => {
  assert.equal(plugin._test.chance(1, [32, 100]), 33 / 256);
  assert.equal(plugin._test.chance(99, [32, 100]), 101 / 256);
  assert.equal(plugin._test.chance(99, [112, 350]), 1);
});

test("death or logout before the rowing scene clears recovery instead of teleporting on relog", () => {
  const from = stations[3];
  for (const interruption of ["death", "logout"]) {
    const p = player(from);
    make(p, from, TYPES[3]);
    plugin._test.paddle({ player: p, object: object(from) }); choose(p, 953, 17);
    assert.ok(p.getAttribute("canoes:return"));
    let closedFade = false;
    const sender = p.getPacketSender();
    sender.closeSubInterface = () => { closedFade = true; return sender; };
    if (interruption === "death") p.getHitpoints = () => 0;
    else plugin._test.logout({ player: p });
    advance(2);
    assert.equal(p.getAttribute("canoes:return"), null, interruption);
    assert.equal(p.blocked, false);
    assert.equal(closedFade, true);
    p.location = new Location(3222, 3218, 0);
    p.getHitpoints = () => 99;
    plugin._test.restore({ player: p });
    assert.deepEqual([p.location.getX(), p.location.getY()], [3222, 3218], interruption);
  }
});

test("carving rechecks its axe and location at the award tick", () => {
  const s = stations[0];
  for (const interrupt of [(p) => { p.hasAxe = false; }, (p) => { p.location = new Location(3000, 3000, 0); }]) {
    const p = player(s);
    const random = Math.random; Math.random = () => 0;
    try {
      plugin._test.chop({ player: p, object: object(s) }); until(() => plugin._test.state(p, s) === 10);
      plugin._test.shape({ player: p, object: object(s) }); until(() => p.interfaceId === 416);
      choose(p, 416, 11);
      interrupt(p); advance(5);
      assert.equal(p.xp, 0); assert.equal(plugin._test.state(p, s), 10); assert.equal(p.blocked, false);
      assert.equal(p.getPacketSender().getVarbit(CacheDefinitions.getVarbitId("canoe_avoid_if")), 0);
    } finally { Math.random = random; }
  }
});

test("assistant storage preserves exact item metadata and refuses withdrawal into a full inventory", () => {
  const p = player();
  const original = new Item(axe.id, 1, { charges: { left: 25 } });
  const items = [original];
  let full = false;
  p.getDialogueManager = () => ({ startDialogues() {} });
  p.getInventory = () => ({
    getItems: () => items, contains: (id) => items.some((item) => item.getId() === id),
    deleteAtSlot: (slot) => { items.splice(slot, 1); p.hasAxe = false; },
    isFull: () => full,
    add: (item) => { items.push(item); p.hasAxe = true; },
  });
  const npc = { getId: () => 1325 };
  plugin._test.storeAxe({ player: p, npc });
  assert.equal(items.length, 0); assert.equal(plugin._test.axeFor(p), axe, "stored axe works without being carried");
  original.getMeta().charges.left = 99;
  full = true; plugin._test.storeAxe({ player: p, npc });
  assert.equal(items.length, 0); assert.ok(p.getAttribute("canoes:stored-axe"));
  full = false; plugin._test.storeAxe({ player: p, npc });
  assert.equal(items.length, 1); assert.deepEqual(items[0].getMeta(), { charges: { left: 25 } });
  assert.equal(p.getAttribute("canoes:stored-axe"), null);
});

/** [ticks after `start`, value] of every change sent for the varbit. */
const changes = (p, name, start) => p.varbits.filter(([, id]) => id === CacheDefinitions.getVarbitId(name)).map(([when, , value]) => [when - start, value]);

test("the player is on the landing under the black screen a tick before the arrival frees them (rsprox.com 9bb0c6e2 ticks 1188-1189)", () => {
  const from = stations.find((station) => station.id === 2); const to = stations.find((station) => station.id === 3);
  const p = player(from);
  make(p, from, TYPES[2]);
  plugin._test.paddle({ player: p, object: object(from) }); choose(p, 953, 17);
  advance(27);
  assert.deepEqual([p.location.getX(), p.location.getY()], [1817, 4515]);
  const resets = sent(p, "sendCameraReset").length;
  advance(1);
  assert.deepEqual([p.location.getX(), p.location.getY()], to.landing);
  assert.equal(p.animation, -1); assert.equal(sent(p, "sendCameraReset").length, resets + 1);
  assert.equal(p.blocked, true); assert.deepEqual(spam(p), []);
  assert.equal(plugin._test.state(p, from), 13, "the canoe is still the player's");
  assert.equal(p.getPacketSender().getVarbit(CacheDefinitions.getVarbitId("fov_clamp")), 1);
  advance(1);
  assert.equal(p.blocked, false); assert.equal(spam(p).length, 1); assert.equal(plugin._test.state(p, from), 0);
  assert.equal(p.getPacketSender().getVarbit(CacheDefinitions.getVarbitId("fov_clamp")), 0);
});

test("the ride holds the area sounds at the player's own volume (rsprox.com 9bb0c6e2 ticks 1162 and 1189)", () => {
  const from = stations.find((station) => station.id === 2);
  const p = player(from);
  const varp = (name) => p.getPacketSender().getVarp(CacheDefinitions.getVarpId(name));
  p.getPacketSender().sendConfig(CacheDefinitions.getVarpId("option_areasounds"), 25);
  make(p, from, TYPES[2]);
  plugin._test.paddle({ player: p, object: object(from) }); choose(p, 953, 17);
  const override = () => [varp("option_areasounds_override"), varp("areasounds_override")];
  advance(1); assert.deepEqual(override(), [0, 0]);
  advance(1); assert.deepEqual(override(), [25, 1]);
  advance(26); assert.deepEqual(override(), [25, 1]);
  advance(1); assert.deepEqual(override(), [0, 0]);
});

/** A station player on the tile the recording's click came from. */
function at(station, x, y) {
  const p = player(station);
  p.location = new Location(x, y, 0);
  p.faced = null;
  p.setPositionToFace = (to) => { p.faced = [to.getX(), to.getY()]; };
  return p;
}
const [lumbridge, champions, , edgeville, ferox, , castleWars, gnomeVillage, zoo, druidTower, stronghold] = stations;
const treeBeside = (station, spot) => [station[spot][0] + station.facing[0], station[spot][1] + station.facing[1]];
const tile = (p) => [p.location.getX(), p.location.getY()];

test("Chop-down walks to the chop tile and swings 3 ticks after reaching it", () => {
  for (const [station, from, chopTile, swingAt] of [
    [champions, [3201, 3343], [3204, 3343], 6], // rsprox.com 9bb0c6e2 ticks 1113-1119, 08ff605c ticks 2771-2777
    [champions, [3202, 3343], [3204, 3343], 5], // df89a2d4 ticks 492-497
    [lumbridge, [3243, 3236], [3243, 3235], 4], // 08ff605c ticks 2056-2060
    [edgeville, [3132, 3509], [3132, 3508], 4], // rsprox.net 3996 ticks 2893-2897
    [ferox, [3154, 3630], [3154, 3632], 5], // from recordings the reviewer of #9426 read; not public
    [castleWars, [2437, 3135], [2441, 3135], 7], // 4005 ticks 2151-2158
    [gnomeVillage, [2485, 3190], [2485, 3190], 3], // 4005 ticks 2739-2742
    [zoo, [2577, 3260], [2579, 3260], 5], // 4005 ticks 6874-6879
    [druidTower, [2575, 3358], [2573, 3358], 5], // 4005 ticks 6506-6511
    [stronghold, [2527, 3408], [2525, 3408], 5], // 4005 ticks 5191-5196
  ]) {
    const p = at(station, ...from);
    const start = tick;
    plugin._test.chop({ player: p, object: object(station) });
    advance(1);
    assert.equal(Math.abs(tile(p)[0] - from[0]) + Math.abs(tile(p)[1] - from[1]), swingAt === CHOP_DELAY_TICKS ? 0 : 1, "one tile, on the tick after the click");
    advance(swingAt - 1);
    assert.deepEqual(tile(p), chopTile);
    assert.deepEqual(p.faced, treeBeside(station, "chop"));
    assert.deepEqual(p.animations, [[start + swingAt, axe.animationId]]);
    plugin._test.logout({ player: p });
  }
});

test("Shape-Canoe walks to the shape tile and opens the menu on the last step, or at once from the tile", () => {
  for (const [station, from, shapeTile, opensAt] of [
    [champions, [3204, 3343], [3202, 3343], 2], // rsprox.com 9bb0c6e2 ticks 1126-1129
    [lumbridge, [3243, 3235], [3243, 3237], 2], // 08ff605c ticks 2067-2070
    [champions, [3202, 3343], [3202, 3343], 0], // 2548e99e tick 8731
    [edgeville, [3132, 3508], [3132, 3510], 2], // rsprox.net 3996 ticks 2901-2904
    [ferox, [3154, 3632], [3154, 3630], 2], // from recordings the reviewer of #9426 read; not public
    [castleWars, [2441, 3135], [2439, 3135], 2], // 4005 ticks 2171-2174
    [gnomeVillage, [2485, 3190], [2485, 3192], 2], // 4005 ticks 2745-2748
    [zoo, [2579, 3260], [2577, 3260], 2], // 4005 ticks 3007-3010
    [druidTower, [2573, 3358], [2575, 3358], 2], // 4005 ticks 1587-1590
    [stronghold, [2527, 3408], [2527, 3408], 0], // 4005 tick 6138
  ]) {
    const p = at(station, ...from);
    p.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(station.state), 10);
    plugin._test.shape({ player: p, object: object(station) });
    assert.equal(until(() => p.interfaceId === 416), opensAt);
    assert.deepEqual(tile(p), shapeTile);
    assert.equal(p.blocked, false, "the menu holds nobody");
    if (opensAt > 0) advance(1);
    assert.deepEqual(p.faced, treeBeside(station, "shape"));
  }
});

test("busy goes on and off on the recorded ticks, from the chop to the arrival", () => {
  const random = Math.random; Math.random = () => 0;
  try {
    for (const [station, from, expected] of [
      [champions, [3201, 3343], [[1, 1], [5, 0], [6, 1], [7, 0]]], // rsprox.com 9bb0c6e2 ticks 1113-1120
      [champions, [3202, 3343], [[1, 1], [4, 0], [5, 1], [6, 0]]], // df89a2d4 ticks 492-498
      [lumbridge, [3243, 3236], [[1, 1], [2, 0], [3, 1], [6, 0]]], // 08ff605c ticks 2056-2062
      [edgeville, [3132, 3509], [[1, 1], [2, 0], [3, 1], [6, 0]]], // rsprox.net 3996 ticks 2893-2899
      [castleWars, [2437, 3135], [[1, 1], [6, 0], [7, 1], [8, 0]]], // 4005 ticks 2151-2159
      [gnomeVillage, [2485, 3190], [[1, 1], [2, 0], [3, 1], [4, 0]]], // 4005 ticks 2739-2743
    ]) {
      const p = at(station, ...from); const start = tick;
      plugin._test.chop({ player: p, object: object(station) });
      advance(10);
      assert.deepEqual(changes(p, "busy", start), expected, `${station.name} from ${from}`);
    }
    // 9bb0c6e2 ticks 1126-1130, then 1146-1148, then 1156-1189.
    const p = at(champions, ...champions.chop);
    p.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(champions.state), 10);
    let start = tick;
    const step = (expected, what) => { assert.deepEqual(changes(p, "busy", start), expected, what); p.varbits.length = 0; start = tick; };
    plugin._test.shape({ player: p, object: object(champions) }); advance(4); choose(p, 416, 12); advance(8);
    step([[1, 1], [4, 0]], "Shape-Canoe until the choice, not while carving");
    plugin._test.float({ player: p, object: object(champions) }); advance(4);
    step([[1, 1], [2, 0]], "Float Canoe");
    plugin._test.paddle({ player: p, object: object(champions) }); advance(4); choose(p, 953, 17); advance(32);
    step([[1, 1], [33, 0]], "Paddle Canoe to the arrival");
    // On the shape tile the menu is up at once (2548e99e ticks 8731-8732), and closing it ends busy.
    const q = at(champions, ...champions.shape);
    q.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(champions.state), 10);
    start = tick;
    plugin._test.shape({ player: q, object: object(champions) }); advance(3); choose(q, 416, 9); advance(3);
    assert.deepEqual(changes(q, "busy", start), [[1, 1], [3, 0]]);
  } finally { Math.random = random; }
});

test("Chop-down without an axe walks to the chop tile and refuses 2 ticks after reaching it (rsprox.net 4045 ticks 50-54)", () => {
  const p = at(edgeville, 3132, 3510);
  p.hasAxe = false;
  plugin._test.chop({ player: p, object: object(edgeville) });
  advance(3);
  assert.deepEqual(tile(p), [3132, 3508]);
  assert.deepEqual(p.messages, []);
  assert.equal(p.blocked, true);
  advance(1);
  assert.match(p.messages[0], /^You need an axe/);
  assert.equal(p.blocked, false);
  assert.deepEqual(changes(p, "busy", tick - 4), [[1, 1], [4, 0]], "busy on tick 51, off on 54");
  advance(4);
  assert.equal(p.messages.length, 1);
  assert.deepEqual(p.animations.filter(([, id]) => id !== -1), []);
});

test("carving starts a tick after the choice, finishes on the 5th, and each failed attempt adds 6 (rsprox.com 9bb0c6e2 ticks 1130-1141, 08ff605c ticks 2787-2828)", () => {
  const oldRandom = Math.random;
  try {
    for (const [fails, ticks] of [[0, 5], [1, 11], [3, 23], [6, 41]]) {
      const p = at(champions, ...champions.shape);
      p.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(champions.state), 10);
      plugin._test.shape({ player: p, object: object(champions) });
      let rolls = 0;
      Math.random = () => rolls++ < fails ? 0.999999 : 0;
      p.getSkillManager = () => ({ getCurrentLevel: () => 42, addExperience: (skill, xp) => { p.xp += xp; } });
      const start = tick;
      choose(p, 416, 12);
      assert.deepEqual(p.animations.filter(([, id]) => id !== -1), [], "not on the choice's tick");
      assert.equal(until(() => plugin._test.state(p, champions) === 3, 50), ticks);
      assert.equal(p.xp, 90);
      assert.deepEqual(p.animations.filter(([, id]) => id !== -1).map(([when]) => when - start),
        Array.from({ length: fails + 1 }, (_, n) => [1, 2, 3, 4, 5].slice(0, n < fails ? 5 : 4).map((on) => on + 6 * n)).flat(), "on every tick of an attempt, and none between two");
    }
  } finally { Math.random = oldRandom; }
});

test("a logout, death or teleport on the way to the chop or shape tile stops the walk", () => {
  for (const [use, spot, from] of [["chop", 0, [3201, 3343]], ["shape", 10, [3204, 3343]]]) for (const interruption of ["death", "logout", "teleport"]) {
    const p = at(champions, ...from);
    p.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId(champions.state), spot);
    plugin._test[use]({ player: p, object: object(champions) });
    advance(1);
    if (interruption === "death") p.getHitpoints = () => 0;
    else if (interruption === "logout") plugin._test.logout({ player: p });
    else p.location = new Location(3222, 3218, 0);
    const stopped = tile(p);
    advance(8);
    assert.deepEqual(tile(p), stopped, `${use}, ${interruption}`);
    assert.equal(p.interfaceId, -1);
    assert.equal(p.blocked, false);
    assert.deepEqual(p.animations.filter(([, id]) => id !== -1), []);
  }
});

/** A real player whose packets go nowhere, on `[x, y]`. */
function realPlayer(x, y) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)).setUsername("canoeist").setIndex(1900);
  p.setRegistered(true);
  p.setLocation(new Location(x, y, 0));
  p.setNeedsPlacement(false);
  return p;
}
/** One world tick as World.process runs it: the tasks, then the player's movement. */
function worldTick(p) {
  require("../dist/game/task/TaskManager").TaskManager.process();
  p.getMovementQueue().process();
}

test("on the real map every tile beside the nine recorded stations leads to their chop and shape tiles", () => {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  RegionManager.init();
  let walks = 0;
  const cutOff = [];
  const recorded = stations.filter((station) => station.chop);
  assert.deepEqual(recorded.map((station) => station.id), [1, 2, 4, 5, 6, 7, 8, 9, 10]);
  for (const station of recorded) {
    const [sizeX, sizeY] = station.facing[0] ? [2, 5] : [5, 2]; // the tree is 5 by 2, turned per station
    const [treeX, treeY] = station.tree;
    RegionManager.loadMapFiles(treeX, treeY);
    for (let x = treeX - 1; x <= treeX + sizeX; x++) for (let y = treeY - 1; y <= treeY + sizeY; y++) {
      const beside = (x < treeX || x >= treeX + sizeX) !== (y < treeY || y >= treeY + sizeY);
      if (!beside || RegionManager.blocked(new Location(x, y, 0), null)) continue;
      for (const spot of ["chop", "shape"]) {
        const p = realPlayer(x, y);
        p.getMovementQueue().setBlockMovement(true);
        const steps = [[x, y]];
        for (let step; steps.length < 22 && tile(p).join() !== station[spot].join() && (step = plugin._test.stepTowards(p, station, spot));) {
          p.getMovementQueue().stepWhileHeld(...step);
          worldTick(p);
          steps.push(tile(p));
        }
        if (steps.length === 1 && steps[0].join() !== station[spot].join()) { cutOff.push(`${station.name} ${x},${y}`); continue; }
        assert.deepEqual(steps.at(-1), station[spot], `${station.name} ${spot} from ${steps.join(" ")}`);
        walks++;
      }
    }
  }
  assert.ok(walks >= 80, `${walks} walks`);
  // A walled-in tile at the zoo: no way out, so the player acts from there.
  assert.deepEqual([...new Set(cutOff)], ["Ardougne Zoo 2574,3259"]);
});

// Last in the file: it attaches the plugin to the real core.
test("with the real player, tasks and movement: the walk, the swing and the shaping menu keep the recorded ticks (9bb0c6e2 ticks 1113-1128)", () => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const api = PluginManager.createApi("CanoesTickTest");
  require("../plugins/world/canoes/Network.Canoes")(api);
  api.onCustomEvent("woodcutting:axe", (request) => { request.axe = axe; });
  const p = realPlayer(3201, 3343);
  p.getSkillManager().setCurrentLevel(Skill.WOODCUTTING, 99, false);
  p.getSkillManager().setMaxLevel(Skill.WOODCUTTING, 99);
  const seen = [];
  p.performAnimation = (animation) => seen.push(animation.getId());
  const oldRandom = Math.random;
  Math.random = () => 0;
  try {
    plugin._test.chop({ player: p, object: object(champions) });
    const path = [];
    for (let n = 1; n <= 6; n++) { worldTick(p); path.push(tile(p)[0]); assert.equal(seen.includes(axe.animationId), n === 6, `tick ${n}`); }
    assert.deepEqual(path, [3202, 3203, 3204, 3204, 3204, 3204]);
    worldTick(p); assert.equal(plugin._test.state(p, champions), 9);
    worldTick(p); assert.equal(plugin._test.state(p, champions), 10);
    plugin._test.shape({ player: p, object: object(champions) });
    worldTick(p); assert.deepEqual([tile(p)[0], p.getInterfaceId()], [3203, -1]);
    worldTick(p); assert.deepEqual([tile(p)[0], p.getInterfaceId()], [3202, 416]);
    worldTick(p); assert.deepEqual([p.getPositionToFace()?.getX(), p.getPositionToFace()?.getY()], [3202, 3342]);
  } finally { Math.random = oldRandom; }
});
