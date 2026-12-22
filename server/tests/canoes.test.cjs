// After yarn build: node --test tests/canoes.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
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
const axe = { id: 1359, requiredLevel: 41, tier: 6, animationId: 867 };
const tasks = [];
const events = [];
const prompts = [];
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
  }
}
before(async () => {
  await CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  plugin.register({
    core: {
      CacheDefinitions, Skill, Animation, Location, GameObject, CountdownTask, PrivateArea, Item, ChatType,
      DialogueChainBuilder: class { add() { return this; } }, NpcDialogue: class {},
      Boundary: class {},
      TaskManager: { submit: (task) => tasks.push(task), cancelTasks: (key) => { for (let i = tasks.length - 1; i >= 0; i--) if (tasks[i].key === key) tasks.splice(i, 1); } },
      WorldDefinition: { isMembersWorld: () => members },
    },
    persistAttribute() {}, onObjectInteraction() {}, onNpcsInteraction() {}, onNpcDialogueCondition() {}, onInterfaceActionClick() {}, onCustomEvent() {}, onPlayerLogin() {}, onPlayerLogout() {},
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
  const p = {
    hasAxe: true, location: new Location(...station.tree, 0), messages: [], packets: [], xp: 0, interfaceId: -1, blocked: false, animation: -1,
    getAttribute: (key, fallback) => attrs.has(key) ? attrs.get(key) : fallback,
    setAttribute: (key, value) => attrs.set(key, value),
    getLocation: () => p.location, moveTo: (at) => { p.location = at; },
    getArea: () => p.area,
    setUntargetable() {}, setPositionToFace() {},
    setInterfaceId: (id) => { p.interfaceId = id; }, getInterfaceId: () => p.interfaceId,
    sendMessage: (text) => p.messages.push(text), isRegistered: () => true, getHitpoints: () => 99,
    performAnimation: (animation) => { p.animation = animation.getId(); },
    getMovementQueue: () => movement,
    getSkillManager: () => ({ getCurrentLevel: () => woodcutting, addExperience: (skill, xp) => { p.xp += xp; } }),
    getPacketSender: () => sender,
  };
  const movement = { reset: () => movement, setBlockMovement: (value) => { p.blocked = value; return movement; } };
  const sender = new Proxy({ sendVarbit: (id, value) => vars.set(id, value), getVarbit: (id) => vars.get(id) ?? 0 }, { get: (o, key) => o[key] ?? ((...args) => { p.packets.push([key, ...args]); return sender; }) });
  return p;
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
    plugin._test.chop({ player: p, object: object(station) }); advance(CHOP_DELAY_TICKS + 2);
    plugin._test.shape({ player: p, object: object(station) }); choose(p, 416, type.button); advance(4);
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
    const name = CacheDefinitions.getSeqName(a.animationId)?.replace("woodcutting", "canoeing_carve");
    assert.ok(CacheDefinitions.getSeqId(name) != null, `${a.id}: ${name}`);
  }
});

test("all route pairs enforce distance, separate rivers and Waka-only Wilderness destinations", () => {
  for (const from of stations.filter((s) => s.tree)) for (const to of stations) for (const type of TYPES) {
    const expected = from.id !== to.id && from.river === to.river && (type.id === 4 || (to.id !== 0 && to.id !== 5 && Math.abs(from.id - to.id) <= type.id));
    assert.equal(plugin._test.canTravel(from, to, type), expected, `${from.id}>${to.id}, ${type.id}`);
  }
  assert.equal(plugin._test.canTravel(stations[4], stations[3], TYPES[0]), true, "a log can leave Ferox for Edgeville");
});

test("level, axe and membership requirements stop construction without state changes", () => {
  for (const [woodcutting, hasAxe] of [[11, true], [99, false]]) {
    const p = player(stations[0], woodcutting); p.hasAxe = hasAxe;
    plugin._test.chop({ player: p, object: object(stations[0]) });
    assert.equal(plugin._test.state(p, stations[0]), 0); assert.equal(p.blocked, false);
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
  advance(2);
  assert.equal(credits() - before, 1, "as the ride opens, not on arrival (RSProx 227/1723 tick 9331)");
  advance(26);
  assert.equal(credits() - before, 1);
});

test("paddling from Lumbridge to the Champions' Guild emits canoe:departed for the Leagues V deed as the ride opens (RSProx 227/1710 tick 6860)", () => {
  const from = stations.find((station) => station.id === 1);
  const p = player(from);
  make(p, from, TYPES[0]);
  plugin._test.paddle({ player: p, object: object(from) });
  events.length = 0;
  choose(p, 953, 12);
  advance(1);
  assert.deepEqual(events.filter((event) => event.name === "canoe:departed"), [], "not before the ride opens");
  advance(1);
  assert.deepEqual(events.filter((event) => event.name === "canoe:departed").map(({ from: a, to: b }) => [a, b]), [[1, 2]], "2 ticks after the choice, not at the arrival");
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
  advance(8);
  assert.deepEqual([p.location.getX(), p.location.getY()], [1845, 4492], "still rowing on +20");
  advance(1);
  assert.deepEqual([p.location.getX(), p.location.getY()], to.landing, "lands on +21");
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
  assert.deepEqual([p.location.getX(), p.location.getY()], stations[6].tree);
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
      plugin._test.chop({ player: p, object: object(s) }); advance(CHOP_DELAY_TICKS + 2);
      plugin._test.shape({ player: p, object: object(s) }); choose(p, 416, 11);
      interrupt(p); advance(4);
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
