// Run after `yarn build`: node --test tests/instance-death-outside.test.cjs
// A death in an instance leaves its items in the open world just outside it, for everyone: a grave for a normal
// player, a pile on the grave's tile for an Ultimate Ironman and for any player with graves off (docs/gravestones.md).
// Wiki, Ultimate Ironman Mode: "Inside instances and the God Wars Dungeon items will still be put outside."
// Real engine: every plugin loaded, each place entered by its own code, the real death task.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const Runtime = require("../plugins/quests/QuestRuntime");
const GodWars = require("../plugins/bosses/godwars/Common.GodWars");
const Gravestones = require("../plugins/world/gravestones/Common.Gravestones");

const WHIP = 4151, SHARK = 385, SHIELD = 1187, COINS = 995;
const BONES = 526;
/** What every death here loses. */
const LOST = { [WHIP]: 1, [SHIELD]: 1, [SHARK]: 5, [COINS]: 5000 };

let core;
let nextIndex = 1700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const [queue, add] of [[core.World.getAddNPCQueue(), true], [core.World.getRemoveNPCQueue(), false]]) {
      while (queue.length > 0) {
        const npc = queue.shift();
        if (!npc || npc.isRegistered() === add) continue;
        core.World.getNpcs()[add ? "add" : "remove"](npc);
        npc.setRegistered(add);
      }
    }
  }
}

function makePlayer(t, mode, [x, y, z = 0]) {
  const player = new Player(null);
  const vars = new Map();
  const sender = new Proxy({}, { get: (_target, key) => (...args) => {
    if (key === "getVarbit" || key === "getVarp") return vars.get(args[0]) ?? 0;
    if (key === "sendVarbit") vars.set(args[0], args[1]);
    return key === "isSubInterfaceOpen" ? false : key === "getChatboxGroupId" ? -1 : sender;
  } });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, write: () => true, getChannel: () => null });
  player.setIndex(nextIndex++);
  player.setUsername(`outside${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  player.needsPlacement = false;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.SLAYER, core.Skill.HUNTER, core.Skill.FISHING, core.Skill.FARMING]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  player.resetAttributes();
  player.setHitpoints(99);
  player.setAttribute("ironman:mode", mode === "ultimate" ? "ultimate" : "none");
  core.RegionManager.loadMapFiles(x, y, true);
  player.setLocation(new core.Location(x, y, z));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    player.setRegistered(false);
  });
  return player;
}

/** Goes in, dies of a monster, and leaves: the items it left on the floor, and its grave. */
function dieInside(player, enter, { instanced = true } = {}) {
  enter(player);
  for (let i = 0; i < 40 && instanced && !player.getPrivateArea(); i++) tick();
  const area = player.getPrivateArea();
  assert.equal(Boolean(area), instanced, "in the instance");
  const inventory = player.getInventory();
  inventory.resetItems();
  for (const [id, amount] of Object.entries(LOST)) inventory.adds(Number(id), amount);
  player.setSkullTimer(100); // nothing kept
  player.setHitpoints(99);
  const floor = new Set(core.World.getItems());
  const died = player.getLocation().clone();
  player.appendDeath();
  tick(9);
  AreaManager.process(player);
  tick(3);
  if (instanced) assert.notEqual(player.getPrivateArea(), area, "out of the instance");
  const items = [...core.World.getItems()].filter((item) => !floor.has(item) && !item.isPendingRemoval()
    && item.getItem().getId() !== BONES && item.getOwner() === player.getUsername());
  return { items, died, area, grave: player.getAttribute("gravestones:grave") };
}

const tileOf = (location) => [location.getX(), location.getY(), location.getZ()];

function count(entries) {
  const total = {};
  for (const [id, amount] of entries) total[id] = (total[id] ?? 0) + amount;
  return total;
}
const pile = (items) => count(items.map((item) => [item.getItem().getId(), item.getItem().getAmount()]));

/** Tiles a walk from `tile` reaches in the open world, up to `limit`. */
function reach([x, y, z], limit) {
  core.RegionManager.loadMapFiles(x, y, true);
  const seen = new Set([`${x},${y}`]);
  const open = [[x, y]];
  while (open.length > 0 && seen.size < limit) {
    const [cx, cy] = open.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${cx + dx},${cy + dy}`;
      if (seen.has(key) || !core.RegionManager.canMove(cx, cy, cx + dx, cy + dy, z, 1, 1, null)) continue;
      seen.add(key);
      open.push([cx + dx, cy + dy]);
    }
  }
  return seen.size;
}

function assertOutside(items, tile, lost = LOST) {
  assert.deepEqual(pile(items), lost, "every item once");
  for (const item of items) {
    assert.deepEqual(tileOf(item.getPosition()), tile);
    assert.equal(item.getPrivateArea() ?? null, null, "in the open world");
  }
  assert.equal(core.RegionManager.blocked(new core.Location(...tile), null), false, "a walkable tile");
  const steps = reach(tile, 12);
  assert.ok(steps >= 6, `with room to walk to it (${steps})`);
}

const quest = (key) => Runtime.getRegisteredQuests().find((entry) => entry.key === key);

/** Answers these custom events here, in place of the plugins that would. */
function answer(t, answers) {
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => (answers[name] ? void Object.assign(event, answers[name]) : emit(name, event)));
}

/** An echo boss's start, its world mode's checks passed. */
function startEcho(t, player, boss) {
  answer(t, { "echo-boss:claim": { token: {} }, "echo-boss:validate": { valid: true }, "echo-boss:configure": { configured: true } });
  PM.emitCustomEvent("echo-boss:start", { player, boss, handled: false });
}

/** Clicks the first object `id` near the player. */
function clickLoc(player, id, option = 1) {
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  const [px, py, z] = tileOf(player.getLocation());
  for (let x = px - 4; x <= px + 4; x++) for (let y = py - 4; y <= py + 4; y++) {
    if (!core.MapObjects.get(id, new core.Location(x, y, z), null)) continue;
    new ObjectActionPacketListener().executeAction(player, id, x, y, option);
    core.TaskManager.processWalkTo(player.getIndex());
    return;
  }
  assert.fail(`no object ${id} by ${px}, ${py}`);
}

const chamber = (key) => (player) => {
  const faction = GodWars.factionByKey(key);
  player.getInventory().adds(COINS, 1_000_000);
  player.getInventory().adds(core.ItemIdentifiers.ECUMENICAL_KEY, 1);
  const [x, y, z] = faction.door.outside;
  player.setLocation(new core.Location(x, y, z));
  clickLoc(player, faction.door.id, 2);
};
const giant = (key) => (player) => {
  const { data } = require("../plugins/bosses/giantlairs/Common.GiantLairs");
  require("../plugins/bosses/giantlairs/Lair.GiantLairs").enter(player, data.lairs[key], true);
};

/** [place, where the player starts, how they get in, where the items lie] */
const PLACES = [
  ["Obor", [3095, 9833], giant("obor"), [3095, 9833, 0]],
  ["Bryophyta", [3174, 9900], giant("bryophyta"), [3174, 9900, 0]],
  ["Alchemical Hydra", [1354, 10259], (p) => require("../plugins/bosses/alchemicalhydra/Lair.AlchemicalHydra").enterLair(p), [1354, 10259, 0]],
  ["Grotesque Guardians", [3426, 3541, 2], (p) => require("../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians").goUp(p), [3426, 3541, 2]],
  ["Araxxor", [3658, 9815], (p, t) => {
    answer(t, { "slayer:current-task": { task: { name: "Araxytes" } } });
    p.setLocation(new core.Location(3630, 9815, 0));
    require("../plugins/bosses/araxxor/Area.Araxxor").enterInstance(p);
  }, [3658, 9815, 0]],
  ["General Graardor (private)", [2862, 5354, 2], chamber("bandos"), [2862, 5354, 2]],
  ["Kree'arra (private)", [2839, 5294, 2], chamber("armadyl"), [2839, 5294, 2]],
  ["Commander Zilyana (private)", [2909, 5265], chamber("saradomin"), [2909, 5265, 0]],
  ["K'ril Tsutsaroth (private)", [2925, 5333, 2], chamber("zamorak"), [2925, 5333, 2]],
  ["Mad Angel", [2539, 2216], (p) => {
    const Cathedral = require("../plugins/bosses/madangel/Instance.MadAngel");
    Cathedral.enter(Cathedral.open(p));
  }, [2539, 2216, 0]],
  ["Shellbane gryphon", [3176, 2476], (p) => require("../plugins/bosses/shellbane/Cave.ShellbaneGryphon").goIn(p), [3176, 2476, 0]],
  ["Skotizo", [1662, 10049], (p) => require("../plugins/bosses/skotizo/Lair.Skotizo").arrive(p), [1662, 10049, 0]],
  ["Echo King Black Dragon", [3067, 10254], (p, t) => startEcho(t, p, "king-black-dragon"), [3067, 10254, 0]],
  ["Echo Thermonuclear smoke devil", [2379, 9452], (p, t) => startEcho(t, p, "thermonuclear-smoke-devil"), [2379, 9452, 0]],
  ["Drift net fishing", [3729, 10294, 1], (p) => {
    const DriftNets = require("../plugins/skills/hunter/DriftNets.Hunter");
    DriftNets.state(p).until = -1;
    DriftNets.enter(p);
  }, [3729, 10294, 1]],
  ["Tithe Farm", [1806, 3501], (p) => require("../plugins/skills/farming/Tithe.Farming").titheLogin({ player: p }), [1804, 3501, 0]],
  ["Camdozaal Vault", [2970, 5823], (p) => {
    p.setAttribute("quest.below_ice_mountain.met-ramarno", 2);
    const Camdozaal = require("../plugins/minigames/camdozaal/Shared.Camdozaal");
    Camdozaal.setStored(p, 750);
    clickLoc(p, core.CacheDefinitions.getLocId("camdozaal_vault_door"));
  }, [2970, 5823, 0]],
  ["Temple Trekking", [3436, 3485], (p) => trek(p, "ramble"), [3436, 3485, 0]],
  ["Temple Trekking, from Burgh de Rott", [3477, 3235], (p) => trek(p, "temple"), [3477, 3235, 0]],
  ["Tempoross", [3137, 2840], (p) => {
    const { Cove } = require("../plugins/minigames/tempoross/Cove.Tempoross");
    new Cove().arrive(p, 0);
  }, [3137, 2840, 0]],
  ["Elvarg", [2845, 9636], (p) => {
    p.setLocation(new core.Location(2848, 9636, 0));
    PM.emitCustomEvent("elvarg:enter", { player: p, handled: false });
  }, [2845, 9636, 0]],
  ["Count Draynor", [3077, 9774], (p) => {
    quest("vampyre_slayer").setStage(p, 1);
    clickLoc(p, core.ObjectIdentifiers.COFFIN_46);
  }, [3115, 3356, 0]],
  ["Brutus", [3263, 3294], (p) => {
    p.setAttribute("ides-of-milk:dont-ask-again", 1);
    clickLoc(p, core.ObjectIdentifiers.GATE_319);
  }, [3264, 3291, 0]],
  ["Getting Ahead's beast", [1189, 10028], (p) => {
    quest("getting_ahead").setStage(p, 12);
    PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  }, [1212, 3648, 0]],
  ["The Porcine of Interest's sourhog", [3156, 9700], (p) => {
    quest("a_porcine_of_interest").setStage(p, 5);
    PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  }, [3149, 3347, 0]],
  ["a quest scene's copy of the map", [3222, 3218], (p) => {
    const Scenes = require("../plugins/quests/QuestScenes").createQuestScenes(PM.createApi("InstanceDeathTest"));
    Scenes.open(p, "test", [[3200, 3263, 3200, 3263, 0]],
      {}, { instance: { sourceChunk: [396, 396] }, at: [3222, 3218, 0], exit: [3235, 3218, 0] });
  }, [3235, 3218, 0]],
  // These already said where their graves go; the pile now follows.
  ["Kraken (private)", [2280, 10022], (p) => {
    const Room = require("../plugins/bosses/kraken/Instance.Kraken");
    Room.enter(Room.create(p), p);
  }, null],
  ["Phantom Muspah", [2909, 10319], (p) => require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah").enter(p), null],
  ["Doom of Mokhaiotl", [1313, 9555], (p) => require("../plugins/bosses/doom/Run.DoomOfMokhaiotl").start(p), [1313, 9555, 0]],
  ["Fortis Colosseum", [1804, 9508], (p) => require("../plugins/minigames/colosseum/Run.Colosseum").start(p), [1804, 9508, 0]],
];

function trek(player, direction) {
  const Trekking = require("../plugins/minigames/templetrekking/Trek.TempleTrekking");
  const { data } = require("../plugins/minigames/templetrekking/Common.TempleTrekking");
  Trekking.start(player, data.followers.find((follower) => follower.direction === direction));
}

/** Quests the places need done; their own checks are not what is tested here. */
function questsDone(t) {
  for (const entry of Runtime.getRegisteredQuests()) {
    if (["getting_ahead", "a_porcine_of_interest", "vampyre_slayer"].includes(entry.key)) continue;
    t.mock.method(entry, "isComplete", () => true);
  }
}

for (const [name, start, enter, outside] of PLACES) {
  test(`${name}: a death's items lie just outside, whoever died`, (t) => {
    questsDone(t);
    const go = (player) => enter(player, t);
    const normal = dieInside(makePlayer(t, "normal", start), go);
    assert.deepEqual(normal.items, [], "a normal player's are all in the grave, food too");
    const grave = [normal.grave.x, normal.grave.y, normal.grave.z];
    if (outside) assert.deepEqual(grave, outside, "the grave");
    assert.deepEqual(count(normal.grave.items.map(({ id, amount }) => [id, amount])), LOST);
    assertOutside(dieInside(makePlayer(t, "ultimate", start), go).items, outside ?? grave);

    const config = Gravestones.api().getPluginConfig;
    t.mock.method(Gravestones.api(), "getPluginConfig", (key, fallback) => (key === "Gravestones:enabled" ? false : config(key, fallback)));
    const without = dieInside(makePlayer(t, "normal", start), go);
    assert.equal(without.grave ?? null, null);
    assertOutside(without.items, outside ?? grave);
  });
}

const kraken = (player) => PLACES.find(([name]) => name === "Kraken (private)")[2](player);

for (const key of ["bandos", "armadyl", "saradomin", "zamorak"]) {
  test(`${key}'s shared God Wars room: the grave and the pile are outside its door, a normal player's food stays inside`, (t) => {
    const { inside, outside } = GodWars.factionByKey(key).door;
    const [x, y, z = 0] = outside;
    const go = () => {};
    const { [SHARK]: food, ...rest } = LOST;

    const normal = dieInside(makePlayer(t, "normal", inside), go, { instanced: false });
    assert.deepEqual([normal.grave.x, normal.grave.y, normal.grave.z], [x, y, z]);
    assert.deepEqual(count(normal.grave.items.map(({ id, amount }) => [id, amount])), rest);
    assert.deepEqual(pile(normal.items), { [SHARK]: food });
    for (const item of normal.items) assert.deepEqual(tileOf(item.getPosition()), tileOf(normal.died));

    assertOutside(dieInside(makePlayer(t, "ultimate", inside), go, { instanced: false }).items, [x, y, z]);
  });
}

test("the God Wars Dungeon outside its boss rooms, and the open world, are as they were: the pile lies where they died", (t) => {
  for (const tile of [[2880, 5310, 2], [3222, 3218, 0]]) {
    const { items, died } = dieInside(makePlayer(t, "ultimate", tile), () => {}, { instanced: false });
    assert.deepEqual(pile(items), LOST);
    for (const item of items) assert.deepEqual(tileOf(item.getPosition()), tileOf(died));
  }
});

test("an Ultimate Ironman's pile outside keeps its hour and its owner; the bones stay where they died", (t) => {
  const player = makePlayer(t, "ultimate", [2280, 10022]);
  const register = t.mock.method(core.ItemOnGroundManager, "registerLocation");
  const { items, died } = dieInside(player, kraken);
  for (const item of items) {
    assert.equal(item.getDespawnDelay(), 6000);
    assert.equal(item.getOwner(), player.getUsername());
  }
  const [, , at] = register.mock.calls.map((call) => call.arguments).find(([, item]) => item.getId() === BONES);
  assert.ok(at.equals(died), "the bones in the instance");
});

test("a PvP death in an instance drops where the player died, as before", (t) => {
  const player = makePlayer(t, "ultimate", [2280, 10022]);
  const killer = makePlayer(t, "normal", [2280, 10022]);
  kraken(player);
  for (let i = 0; i < 40 && !player.getPrivateArea(); i++) tick();
  const area = player.getPrivateArea();
  area.enter(killer);
  player.getInventory().resetItems().adds(WHIP, 1);
  const died = player.getLocation().clone();
  const asked = t.mock.fn();
  PM.createApi("InstanceDeathTest").onCustomEvent("player-death:floor-location", ({ player: who }) => { if (who === player) asked(); });
  const register = t.mock.method(core.ItemOnGroundManager, "registerLocation");
  PlayerDeathTask.dropItems(player, killer, died);
  const [, , at, where] = register.mock.calls.map((call) => call.arguments).find(([, item]) => item.getId() === WHIP);
  assert.ok(at.equals(died));
  assert.equal(where, undefined, "in the area they fought in");
  assert.equal(asked.mock.callCount(), 0);
});

/** A retrieval service takes the items first: nothing on the floor inside or out. */
const RETRIEVALS = [
  ["Vorkath", [2272, 4065], (p) => {
    const Vorkath = require("../plugins/bosses/vorkath/Area.Vorkath");
    const area = new (Vorkath._test.getAreaClass())(p.getUsername());
    p.setAttribute("vorkath:instance-area", area);
    area.enter(p);
  }, (p) => require("../plugins/bosses/vorkath/Retrieval.Vorkath").held(p)],
  ["Nex", [2905, 5203], (p) => {
    const Nex = require("../plugins/bosses/nex/Instance.Nex");
    const instance = new Nex.Instance(p);
    Nex.instances.set(p, instance);
    instance.addPlayer(p);
    instance.area.enter(p);
    p.moveTo(instance.tile(require("../plugins/bosses/nex/Common.Nex").data.chamber.entry));
  }, (p) => require("../plugins/bosses/nex/Reclaim.Nex").hasItems(p)],
];

for (const [name, start, enter, holds] of RETRIEVALS) {
  test(`${name}: an Ultimate Ironman's items still go to its retrieval service`, (t) => {
    questsDone(t);
    const player = makePlayer(t, "ultimate", start);
    const { items, grave } = dieInside(player, enter);
    assert.deepEqual(pile(items), {});
    assert.equal(grave ?? null, null);
    assert.ok(holds(player), "the service holds them");
  });
}
