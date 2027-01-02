// Run after `yarn build`: node --test tests/loc-teleports.test.cjs
// Captured loc teleports (docs/loc-teleports.md): which captured locs become entries
// (scripts/loc-teleport-matching.cjs), the data against the cache, and the plugin playing an
// entry as live OSRS does.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { RsmodRouteFinding } = require("../dist/game/model/movement/path/RsmodRouteFinding");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { encodeSound } = require("../dist/net/protocol/ClientProtocol");
const npcSpawns = require("../data/definitions/npc-spawns.json");

const { choose, isNetwork, refusals, toEntry, requirementFor, linesForExisting, skipDecision } = require("../scripts/loc-teleport-matching.cjs");
const LocTeleports = require("../plugins/world/LocTeleports.plugin");
const data = require("../plugins/world/data/loc-teleports.json");
const decisions = require("../plugins/world/data/loc-teleport-sync.json");
const Diaries = require("../plugins/achievements/AchievementDiaries.plugin");
const DiaryData = require("../plugins/achievements/diaries/Data.AchievementDiaries");
const DiaryProgress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
const Thieving = require("../plugins/skills/Thieving.plugin");

let core;
const hooks = {};
/** Quests the loc gates read as done (`quest:is-complete`). */
const questsDone = new Set();
PluginManager.createApi("LocQuestState").onCustomEvent("quest:is-complete", (query) => { if (questsDone.has(query.key)) query.complete = true; });
/** Quests the loc gates read as started (`quest:is-started`). */
const questsStarted = new Set();
PluginManager.createApi("LocQuestStarted").onCustomEvent("quest:is-started", (query) => { if (questsStarted.has(query.key)) query.started = true; });

/** A registered actor using the real object packet and World tick order. */
function elevatorActor(t, from = [1311, 3806, 0]) {
  const channel = { kind: "test", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...from));
  const name = `elevator${Math.floor(Math.random() * 1000000)}`;
  player.setUsername(name).setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  session.setPlayer(player);
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let i = 0; i < 3; i++) core.World.process();
  const events = [];
  const record = (kind, value) => events.push({ tick: core.World.getProcessCycle(), kind, value });
  const animate = player.performAnimation.bind(player);
  t.mock.method(player, "performAnimation", (animation) => {
    record("animation", animation.getId()); return animate(animation);
  });
  const sender = player.getPacketSender();
  const sound = sender.sendSound.bind(sender);
  t.mock.method(sender, "sendSound", (id, loops, delay) => {
    record("sound", [id, loops, delay]); return sound(id, loops, delay);
  });
  const face = player.setPositionToFace.bind(player);
  t.mock.method(player, "setPositionToFace", (where) => {
    if (where) record("face", [where.getX(), where.getY(), where.getZ()]);
    return face(where);
  });
  t.after(() => {
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().remove(player);
  });
  return { player, connection, events };
}

async function activateElevator(actor) {
  return actor.connection.dispatch([{ type: "object_option", id: 34359, x: 1311, y: 3807, clickType: 1 }]);
}

function elevatorTurns(actor, count) {
  const positions = [];
  for (let i = 0; i < count; i++) {
    core.World.process();
    const at = actor.player.getLocation();
    positions.push({ tick: core.World.getProcessCycle(), at: [at.getX(), at.getY(), at.getZ()] });
  }
  return positions;
}

function reachLever(actor) {
  for (let i = 0; i < 20 && !actor.events.some((event) => event.kind === "animation" && event.value === 798); i++) {
    elevatorTurns(actor, 1);
  }
  assert.ok(actor.events.some((event) => event.kind === "animation" && event.value === 798));
}

test("Karuulm elevator routes a distant click and does not duplicate a running crossing", async (t) => {
  locAt(34359, 1311, 3807, 0);
  const actor = elevatorActor(t, [1311, 3802, 0]);
  await activateElevator(actor);
  reachLever(actor);
  await activateElevator(actor);
  const positions = elevatorTurns(actor, 8);
  assert.equal(actor.events.filter((event) => event.kind === "animation" && event.value === 798).length, 1);
  assert.equal(actor.events.filter((event) => event.kind === "sound" && event.value[0] === 2400).length, 1);
  assert.deepEqual(positions.at(-1).at, [1311, 10188, 0]);
  assert.equal(actor.player.getMovementQueue().isMovementBlocked(), false);
});

for (const change of ["death", "logout", "displacement", "replacement hold"]) {
  test(`Karuulm elevator cancels after the lever on ${change} without a delayed landing`, async (t) => {
    locAt(34359, 1311, 3807, 0);
    const actor = elevatorActor(t);
    await activateElevator(actor);
    reachLever(actor);
    const movement = actor.player.getMovementQueue();
    assert.equal(movement.isMovementBlocked(), true);
    if (change === "death") actor.player.setHitpoints(0);
    if (change === "logout") core.World.queueLogoutRequest(actor.player);
    if (change === "displacement") actor.player.moveTo(new core.Location(1312, 3806, 0));
    if (change === "replacement hold") movement.setBlockMovement(true);
    const positions = elevatorTurns(actor, 8);
    assert.ok(positions.every((entry) => entry.at[1] !== 10188), "cancelled crossing never lands below");
    assert.equal(movement.isMovementBlocked(), change === "replacement hold",
      "releases only its own hold, preserving another owner's replacement");
    if (change === "logout") assert.equal(actor.player.isRegistered(), false);
    if (change === "replacement hold") movement.setBlockMovement(false);
  });
}

test("Karuulm elevator refuses an existing movement hold and cancels a replacement walk before stepping", async (t) => {
  locAt(34359, 1311, 3807, 0);
  const held = elevatorActor(t);
  held.player.getMovementQueue().setBlockMovement(true);
  await activateElevator(held);
  elevatorTurns(held, 10);
  assert.equal(held.events.some((event) => event.kind === "animation" && event.value === 798), false);
  assert.equal(held.player.getMovementQueue().isMovementBlocked(), true);
  held.player.getMovementQueue().setBlockMovement(false);

  const actor = elevatorActor(t);
  await activateElevator(actor);
  // Run the ordinary click's arrival callback, but replace its queued northward step
  // with the player's real walk packet before the following movement pass.
  for (let i = 0; i < 4 && actor.player.getMovementQueue().isAtDestination(); i++) elevatorTurns(actor, 1);
  await actor.connection.dispatch([{ type: "move", worldX: 1312, worldY: 3806, modifierFlags: 0, run: false }]);
  const positions = elevatorTurns(actor, 10);
  assert.equal(actor.events.some((event) => event.kind === "animation" && event.value === 798), false);
  assert.ok(positions.every((entry) => entry.at[1] !== 10188));
  assert.equal(actor.player.getMovementQueue().isMovementBlocked(), false);
});

test("Karuulm elevator follows the two captured lever sequences through the real object click and World", async (t) => {
  // Public RSProx3014 ticks164–171 and3013 ticks648–655, both revision231.1.
  locAt(34359, 1311, 3807, 0);
  const actor = elevatorActor(t);
  await activateElevator(actor);
  const positions = elevatorTurns(actor, 10);
  t.diagnostic(JSON.stringify({ positions, events: actor.events }));
  const lever = actor.events.find((event) => event.kind === "animation" && event.value === 798);
  assert.ok(lever, "Activate plays captured human_boxlever798, not a bare teleport");
  const onto = positions.find((entry) => entry.at.join() === "1311,3807,0");
  const landing = positions.find((entry) => entry.at.join() === "1311,10188,0");
  assert.ok(onto, "the player walks onto the actual elevator tile");
  assert.equal(lever.tick, onto.tick + 3);
  assert.equal(landing.tick, onto.tick + 5);
  assert.deepEqual(actor.events.filter((event) => event.kind === "sound").map((event) =>
    [event.tick - onto.tick, ...event.value]), [[3, 2400, 1, 0], [4, 1541, 1, 20]]);
  assert.ok(actor.events.some((event) => event.kind === "face" && event.tick === onto.tick + 2
    && event.value.join() === "1310,3807,0"), "faces west toward the lever before pulling");
  assert.ok(actor.events.some((event) => event.kind === "face" && event.tick === landing.tick
    && event.value.join() === "1311,10189,0"), "faces north after landing");
  assert.ok(actor.player.getForceMovement() == null, "the captured step is ordinary walking");
  assert.equal(actor.player.getMovementQueue().isMovementBlocked(), false);
});
const prompts = [];
const emitted = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  Diaries.register(PluginManager.createApi("LocArrivalDiaries"));
  Thieving.register(PluginManager.createApi("HamEntranceThieving"));
  const native = PluginManager.createApi("LocArrivalTeleports");
  LocTeleports.register({
    core,
    persistAttribute() {},
    onPlayerLogin: (handler) => (hooks.login = handler),
    onPlayerLogout: (handler) => (hooks.logout = handler),
    onObjectInteraction: (handler) => { hooks.object = handler; native.onObjectInteraction(handler); },
    onBeforeObjectInteraction: (handler) => { hooks.before = handler; native.onBeforeObjectInteraction(handler); },
    onObjectRoute: (handler) => (hooks.route = handler),
    onItemOnObject: (handler) => (hooks.itemOnObject = handler),
    onCustomEvent: (name, handler) => {
      hooks[name] = handler;
      if (name === "object:menu-options") native.onCustomEvent(name, handler);
    },
    sendMultiChatboxPrompt: (player, title, ...pairs) => prompts.push({ title, options: pairs.filter((_, i) => i % 2 === 0), pick: (text) => pairs[pairs.indexOf(text) + 1]() }),
    emitCustomEvent: (name, payload) => { emitted.push([name, payload]); PluginManager.emitCustomEvent(name, payload); },
  });
});

const captured = (fields) => ({
  name: "cave_entry", id: 1, op: 1, x: 10, y: 10, z: 0, labels: [], teleports: 3, failures: [], dialogue: null,
  destinations: [{ x: 50, y: 9000, z: 0, from: [[10, 11, 0]] }], recordings: 3, ...fields,
});
const nothing = [{ status: "nothing", handledBy: null }];

test("a captured cave tsps does nothing with becomes an entry; one tsps already does doesn't", () => {
  assert.deepEqual(choose(captured({}), nothing, "Cave", decisions), { take: true });
  assert.equal(choose(captured({}), [{ status: "same" }], "Cave", decisions).reason, "tsps already does this");
  // Ladders asks other content first, so a ladder it takes and gets wrong is fixed here too.
  assert.deepEqual(choose(captured({}), [{ status: "handled-no-move", handledBy: "Ladders" }], "Ladder", decisions), { take: true });
  assert.equal(choose(captured({}), [{ status: "different", handledBy: "Agility" }], "Cave", decisions).reason, "handled by Agility");
});

test("left out: instances, networks, requirements, dialogue choices, other kinds and decisions", () => {
  const reason = (fields, display = "Cave") => choose(captured(fields), nothing, display, decisions).reason;
  assert.equal(reason({ labels: ["instance"] }), "labelled instance");
  assert.equal(reason({ labels: ["special-world"] }), undefined, "Leagues worlds move players the same way");
  assert.equal(reason({ name: "league_6_cave", labels: ["special-world"] }), "Leagues content");
  // Spirit trees and the magic mushtree: an interface picks among far-apart destinations.
  const network = { destinations: [{ x: 3676, y: 3871, z: 0 }, { x: 3760, y: 3758, z: 0 }] };
  assert.equal(isNetwork(network), true);
  assert.match(reason(network), /travel network/);
  assert.match(reason({ failures: [["That looks too steep to safely climb down with just your bare hands.", 1]] }), /refused/);
  assert.deepEqual(refusals(captured({ failures: [["You drink some of your stamina potion.", 1]] })), [], "a potion isn't a requirement");
  assert.equal(reason({ dialogue: { prompt: "Climb up or down the ladder?" } }), "dialogue choice");
  assert.equal(reason({}, "Rowboat"), "not a ladder, stair, cave or hole");
  assert.equal(reason({}, "Passageway"), undefined, "doors, gates and passageways that move the player are taken");
  assert.equal(reason({ name: "lift_back" }, "Lift"), undefined, "an included loc of another kind (a Haunted Mine lift)");
  assert.match(reason({ name: "freedomfighterentrancel" }, "Wooden doors"), /In Search of the Myreque/);
  assert.equal(reason({ name: "sailing_gangplank_shipyard" }), "In the shipyard; Sailing handles it.");
  assert.match(reason({ name: "ladder", x: 3284, y: 3165 }), /Leagues/, "one placement of a shared name");
  assert.equal(reason({ name: "ladder" }), undefined, "the other ladders of that name");
});

test("an entry keeps the captured move, with whole ticks and a destination per side", () => {
  const entry = toEntry(captured({ sequence_tick: 1.5, teleport_tick: 2.5, sounds: [[2454, 1]], fade: true }), { display: "Cave", option: "Enter", sequenceId: 11580 });
  assert.deepEqual([entry.to, entry.anim, entry.animTick, entry.tick, entry.sound, entry.fade], [[50, 9000, 0], 11580, 2, 3, 2454, true]);
  const stairs = toEntry(captured({ destinations: [{ x: 1, y: 2, z: 1, from: [[3, 3, 0]] }, { x: 5, y: 6, z: 1, from: [[9, 9, 0]] }] }), { display: "Stairs", option: "Climb" });
  assert.deepEqual(stairs.sides, [{ from: [3, 3, 0], to: [1, 2, 1] }, { from: [9, 9, 0], to: [5, 6, 1] }]);
});

test("an entry takes the crossing's captured lines, each on its tick from the move, but no notifications", () => {
  const lines = [
    ["You climb down through the trapdoor...", "spam", 0, 4],
    ["... and enter a dimly lit cavern area.", "spam", 1, 3],
    ["<col=dc#c>Well done! You have completed an easy task in the Lumbridge & Draynor area.</col>", "gamemessage", 1, 3],
    ["You have unlocked a new music track: <col=ff#>Monster Melee", "gamemessage", 1, 3],
    ["You board the boat and wave to Mac.", "gamemessage", -2, 3],
    ["You have # doses of potion left.", "gamemessage", 0, 3],
  ];
  const entry = toEntry(captured({ teleport_tick: 0, lines }), { display: "Trapdoor", option: "Climb-down" });
  assert.deepEqual(entry.messages, [
    { text: "You climb down through the trapdoor...", type: "spam" },
    { text: "... and enter a dimly lit cavern area.", type: "spam", afterMove: 1 },
    { text: "You board the boat and wave to Mac.", afterMove: -2 },
  ]);
  // A staircase's two sides may say different things: no lines.
  const stairs = toEntry(captured({ lines, destinations: [{ x: 1, y: 2, z: 1, from: [[3, 3, 0]] }, { x: 5, y: 6, z: 1, from: [[9, 9, 0]] }] }), { display: "Stairs", option: "Climb" });
  assert.equal(stairs.messages, undefined);
  assert.equal(toEntry(captured({}), { display: "Cave", option: "Enter" }).messages, undefined);
});

test("the sync keeps an entry's lines when the export has none to give, and never over a hand-set message", () => {
  const kept = [{ text: "You climb up the ladder.", type: "spam" }];
  const entry = { name: "osf_ham_ladder", messages: kept };
  // An export from before the `lines` field: nothing to say either way, so the lines stay.
  assert.deepEqual(linesForExisting(entry, captured({})), kept);
  assert.deepEqual(linesForExisting(entry, undefined), kept);
  // A current export rewrites them, to none if none qualify.
  assert.deepEqual(linesForExisting(entry, captured({ lines: [["You climb up the ladder.", "spam", 0, 2], ["You leave the HAM Fanatics' Camp.", "spam", 1, 2]] })),
    [...kept, { text: "You leave the HAM Fanatics' Camp.", type: "spam", afterMove: 1 }]);
  assert.deepEqual(linesForExisting(entry, captured({ lines: [] })), []);
  // A hand-set `message` or a staircase's sides: untouched.
  assert.deepEqual(linesForExisting({ message: "x" }, captured({ lines: [["y", "spam", 0, 2]] })), []);
  assert.deepEqual(linesForExisting({ sides: [], messages: kept }, captured({ lines: [["y", "spam", 0, 2]] })), kept);
});

test("a crossing's line captured before the move is sent that many ticks before it, as early as the click's tick", () => {
  // lost_tribe_cellar_wall: the squeeze animation two ticks after arriving, the move on tick 3, and "You squeeze
  // through the hole." two ticks before the move (the click's own tick).
  const entry = data.locs.find((loc) => loc.name === "lost_tribe_cellar_wall");
  assert.deepEqual(entry.messages, [{ text: "You squeeze through the hole.", afterMove: -2 }]);
  const ticks = climbWithMessages(locAt(entry.id, entry.x, entry.y, entry.z), [entry.x - 1, entry.y, entry.z], 3);
  const moved = ticks.findIndex((tick) => tick.some((line) => line.startsWith("move ")));
  const said = ticks.findIndex((tick) => tick.includes("message game You squeeze through the hole."));
  assert.equal(moved - said, 2);
});

// The sync records the first sound a capture heard around the climb, and with a fight nearby that is the fight's
// (#2595: a hurt sound on stairs). loc-teleport-sync.json's ignoreSounds lists the Wiki-named attack, hit, block and
// weapon sounds; toEntry skips them and takes the first sound that is not one, or none.
test("an entry skips a fight's sound and takes the first one that is not (loc-teleport-sync.json ignoreSounds)", () => {
  const entry = (sounds) => toEntry(captured({ sounds }), { display: "Ladder", option: "Climb" });
  assert.equal(entry([[1615, 2], [2454, 3]]).sound, 2454, "dagannoth_attack, then the climbing loop");
  assert.equal(entry([[519, 1], [2454, 3]]).sound, 2454, "human_hit_2, then the climbing loop");
  assert.equal(entry([[2454, 1], [1615, 2]]).sound, 2454, "the first non-fight sound still wins");
  assert.equal("sound" in entry([[1615, 2]]), false, "only a fight's sound: silent");
  assert.equal("sound" in entry([[400, 0], [2958, 1], [2811, 1]]), false, "demon_attack and the hits around it: silent");
});

test("no entry carries a sound the sync ignores, and every ignored sound says what it is", () => {
  const ignored = decisions.ignoreSounds ?? {};
  assert.ok(Object.keys(ignored).length >= 30, "the ignore list exists");
  for (const [id, name] of Object.entries(ignored)) assert.match(String(name), /\w/, `sound ${id} has its Wiki name`);
  const carrying = data.locs.filter((entry) => entry.sound !== undefined && Object.hasOwn(ignored, String(entry.sound)))
    .map((entry) => `${entry.name} ${entry.x},${entry.y} ${entry.sound} ${ignored[entry.sound]}`);
  assert.deepEqual(carrying, [], "these entries play a fight's sound");
});

test("every entry is a placed loc with that option in the rev 241 cache, once per tile and option", () => {
  const keys = new Set();
  for (const entry of data.locs) {
    const key = `${entry.x},${entry.y},${entry.z}:${entry.op}`;
    assert.ok(!keys.has(key), `${entry.name} ${key} twice`);
    keys.add(key);
    const cached = CacheDefinitions.getObject(entry.id);
    const variants = cached.transforms ? cached.transforms.filter((id) => id !== -1).map((id) => CacheDefinitions.getObject(id)) : [cached];
    assert.ok(variants.some((variant) => variant?.actions?.[entry.op - 1]), `${entry.name} (${entry.id}) has no option ${entry.op}`);
    // A Toggle-warning option only flips its warning.
    assert.ok(entry.to || entry.sides?.length || entry.toggle, `${entry.name} goes nowhere`);
  }
  // Left to their own work: the shipyard, spirit trees, the magic mushtree.
  assert.ok(!data.locs.some((entry) => /^(sailing_|spirittree|fossil_magic_mushtree)/.test(entry.name)));
});

test("every Prifddinas gate leaf can be clicked from its walkable side and crosses the city boundary", (t) => {
  // Entering needs Song of the Elves (Wiki, Prifddinas).
  questsDone.add("song_of_the_elves");
  t.after(() => questsDone.delete("song_of_the_elves"));
  const gates = data.locs.filter((entry) => /^prif_wall_gate_(left|right)(_exit)?$/.test(entry.name));
  assert.equal(gates.length, 16, "both leaves, inside and outside, at all four gates");
  const emitRoute = PluginManager.emitObjectRoute;
  const emitInteraction = PluginManager.emitObjectInteraction;
  PluginManager.emitObjectRoute = (event) => hooks.route(event);
  PluginManager.emitObjectInteraction = (event) => { hooks.object(event); return event.handled; };
  try {
    for (const entry of gates) {
      const object = locAt(entry.id, entry.x, entry.y, entry.z);
      const [x, y, z] = entry.approach;
      assert.equal(core.RegionManager.getClipping(x, y, z, null) & 0x200100, 0, "approach is outside the gate's collision");
      const dx = x < entry.x ? -1 : x >= entry.x + 2 ? 1 : 0;
      const dy = y < entry.y ? -1 : y >= entry.y + 2 ? 1 : 0;
      const visit = explorer([x + dx * 3, y + dy * 3, z]);
      new ObjectActionPacketListener().executeAction(visit.player, object.getId(), entry.x, entry.y, 1);
      for (let tick = 0; tick < 20; tick++) {
        core.World.processCycle++;
        visit.player.getMovementQueue().process();
        runTicks(visit, 1);
        core.TaskManager.processRemainingWalkTo();
      }
      const at = visit.player.getLocation();
      assert.deepEqual([at.getX(), at.getY(), at.getZ()], entry.to, `${entry.id} at ${entry.x},${entry.y}`);
      assert.equal(at.getX() > 3000, entry.option === "Enter", "Enter reaches the city, Exit reaches the overworld");
      core.RegionManager.loadMapFiles(at.getX(), at.getY());
      assert.equal(core.RegionManager.getClipping(at.getX(), at.getY(), at.getZ(), null) & 0x200100, 0, "arrival is clear");
      assert.equal(visit.player.getMovementQueue().isMovementBlocked(), false);
    }
  } finally {
    PluginManager.emitObjectRoute = emitRoute;
    PluginManager.emitObjectInteraction = emitInteraction;
  }
});

test("all eight Prifddinas clan-tower platforms Channel up and down and allow walking off", () => {
  const positions = [[3280,6125], [3306,6099], [3306,6065], [3280,6039], [3246,6039], [3220,6065], [3220,6099], [3246,6125]];
  const platforms = data.locs.filter((entry) => entry.name === "prif_clan_tower_teleporter");
  assert.equal(platforms.length, 16);
  for (const [x, y] of positions) for (const z of [0, 2]) {
    const object = locAt(36490, x, y, z);
    const entry = LocTeleports._test.entryFor(object, 1);
    assert.equal(CacheDefinitions.getObject(object.getId()).actions[0], "Channel");
    assert.equal(entry.option, "Channel");
    const visit = explorer([x - 1, y, z]);
    const event = { player: visit.player, object, clickType: 1, handled: false };
    hooks.object(event);
    assert.equal(event.handled, true);
    runTicks(visit, 2);
    const at = visit.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], [x, y, 2 - z]);
    assert.equal(visit.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(core.RegionManager.canMove(x, y, x - 1, y, 2 - z, 1, 1, null), true, "the landing can walk off the platform");
  }
  const other = { object: locAt(36490, 3280, 6125, 0), clickType: 2, destination: null };
  hooks.route(other);
  assert.equal(other.destination, null, "uncatalogued options keep ordinary routing");
});

test("the SOTE supply cave Exit returns to a walkable tile beside its surface entrance", () => {
  const entry = data.locs.find(loc => loc.name === 'sote_supply_cave_exit');
  const object = locAt(35845, 2200, 9671, 0);
  const visit = explorer([2201, 9673, 0]);
  const request = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(request);
  assert.equal(request.handled, true);
  runTicks(visit, 1);
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], entry.to);
  assert.ok(locAt(35846, 2200, 3262, 0), 'the cache surface entrance is paired with the exit');
  const route = new RsmodRouteFinding((x, y, z, area) => core.RegionManager.getClipping(x, y, z, area));
  const path = route.findRoute({ level: 0, srcX: 2200, srcY: 3261, srcSize: 1,
    destX: 2194, destY: 3258, privateArea: null, moveNear: true });
  assert.equal(path.success, true, 'the landing connects to the camp by ordinary walking');
});

test("Ynysdail's cave entrance and the cavern's exit lead to each other, onto walkable tiles beside them", () => {
  const enter = data.locs.find((loc) => loc.name === "ynysdail_cave_entrance");
  const exit = data.locs.find((loc) => loc.name === "ynysdail_cave_exit");
  assert.deepEqual([enter.id, enter.x, enter.y, enter.z, enter.op], [CacheDefinitions.getLocId("ynysdail_cave_entrance"), 2218, 3478, 0, 1]);
  assert.deepEqual([exit.id, exit.x, exit.y, exit.z, exit.op], [CacheDefinitions.getLocId("ynysdail_cave_exit"), 2293, 9913, 0, 1]);
  assert.equal(CacheDefinitions.getObject(enter.id).actions[0], "Enter");
  assert.equal(CacheDefinitions.getObject(exit.id).actions[0], "Exit");
  assert.ok(locAt(enter.id, 2218, 3478, 0) && locAt(exit.id, 2293, 9913, 0), "both locs are placed where the entries say");
  assert.deepEqual(enter.to, [2292, 9914, 0], "west of the 1x3 exit");
  assert.deepEqual(exit.to, [2219, 3477, 0], "south of the 2x2 entrance");
  for (const [x, y, z] of [enter.to, exit.to]) assert.equal(core.RegionManager.getClipping(x, y, z, null) & 0x1200100, 0, `${x},${y} is walkable`);
});

test("both Gryphon Caves are entered and left by their own entrance and exit", () => {
  const ways = [
    { name: "conch_gryphon_lair_entrance", at: [3120, 2489, 0], from: [3122, 2490, 0], to: [3125, 8880, 0] },
    { name: "conch_gryphon_lair_exit", at: [3126, 8879, 0], from: [3125, 8880, 0], to: [3122, 2490, 0] },
    { name: "conch_gryphon_task_lair_entrance", at: [3235, 2417, 0], from: [3234, 2418, 0], to: [3237, 8882, 0] },
    { name: "conch_gryphon_task_lair_exit", at: [3236, 8881, 0], from: [3237, 8882, 0], to: [3234, 2418, 0] },
  ];
  for (const way of ways) {
    const id = CacheDefinitions.getLocId(way.name);
    const object = locAt(id, ...way.at);
    assert.ok(object, `${way.name} is placed at ${way.at}`);
    assert.equal(core.RegionManager.getClipping(...way.to, null) & 0x1200100, 0, `${way.to} is walkable`);
    const visit = explorer(way.from);
    const request = { player: visit.player, object, objectId: id, clickType: 1, handled: false };
    hooks.object(request);
    assert.equal(request.handled, true, `${way.name} is handled`);
    runTicks(visit, 6);
    const at = visit.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], way.to, way.name);
  }
});

test("the Fremennik Slayer Dungeon's Tunnel leads back out to its Cave Entrance, and the entrance back in", () => {
  const ways = [
    { name: "slayer_dungeon_entrance", at: [2797, 3614, 0], from: [2796, 3615, 0], to: [2808, 10002, 0] },
    { name: "slayer_dungeon_exit", at: [2809, 10001, 0], from: [2808, 10002, 0], to: [2796, 3615, 0] },
  ];
  for (const way of ways) {
    const id = CacheDefinitions.getLocId(way.name);
    assert.equal(CacheDefinitions.getObject(id).actions[0], "Enter");
    const object = locAt(id, ...way.at);
    assert.ok(object, `${way.name} is placed at ${way.at}`);
    const visit = explorer(way.from);
    const request = { player: visit.player, object, objectId: id, clickType: 1, handled: false };
    hooks.object(request);
    assert.equal(request.handled, true, `${way.name} is handled`);
    runTicks(visit, 1);
    const at = visit.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], way.to, `${way.name} lands on ${way.to}`);
    assert.equal(core.RegionManager.getClipping(...way.to, null) & 0x1200100, 0, `${way.to} is walkable`);
  }
});

test("Scrubfoot's cave (Goblin Village) is entered and left as captured, though it came with the 2020 Christmas event", () => {
  const reason = (name) => choose(captured({ name }), nothing, "Cave entrance", decisions).reason;
  assert.equal(reason("xmas20_goblin_cave_entrance"), undefined, "the cave stayed for Sled Racing (Wiki)");
  assert.equal(reason("xmas20_goblin_cave_exit"), undefined);
  assert.match(reason("xmas20_other_cave"), /holiday event/, "other event locs are still left out");
  assert.match(reason("easter25_cave"), /holiday event/);

  const walk = (id, [x, y, z], from, ticks) => {
    const object = locAt(id, x, y, z);
    const visit = explorer(from);
    const request = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
    hooks.object(request);
    assert.equal(request.handled, true);
    runTicks(visit, ticks);
    const at = visit.player.getLocation();
    return { at: [at.getX(), at.getY(), at.getZ()], ticks: visit.ticks };
  };
  // Recordings 3243 and local 1001339: crawl 2796, sound 2454 and the fade two ticks after arriving,
  // the move on tick 4 to (1975, 6220, 3); Exit crawls at once and lands at (2949, 3508, 0) on tick 3.
  // The click is handled the tick after arriving, so each comes one tick earlier from the click.
  const enter = walk(CacheDefinitions.getLocId("xmas20_goblin_cave_entrance"), [2947, 3506, 0], [2949, 3508, 0], 4);
  assert.deepEqual(enter.at, [1975, 6220, 3]);
  assert.deepEqual(enter.ticks, [
    [],
    ["anim 2796", "sound 2454", "open 174"],
    ["varbit 6719=2"],
    ["move 1975,6220,3"],
    ["varbit 6719=0", "open 174"],
  ]);
  const exit = walk(CacheDefinitions.getLocId("xmas20_goblin_cave_exit"), [1976, 6218, 3], [1975, 6220, 3], 3);
  assert.deepEqual(exit.at, [2949, 3508, 0]);
  assert.deepEqual(exit.ticks.slice(0, 3), [["anim 2796", "sound 2454", "open 174"], ["varbit 6719=2"], ["move 2949,3508,0"]]);
  for (const [x, y, z] of [[1975, 6220, 3], [2949, 3508, 0]]) assert.equal(core.RegionManager.getClipping(x, y, z, null) & 0x1200100, 0, `${x},${y},${z} is walkable`);
});

test("the Well of Voyage enters Iban's temple beside its real well and door", () => {
  const entry = data.locs.find((loc) => loc.id === 4005);
  assert.deepEqual([entry.x, entry.y, entry.z, entry.op, entry.to], [2341, 9622, 0, 1, [2138, 4647, 1]]);
  const source = CacheDefinitions.getObject(entry.id);
  assert.equal(source.actions[entry.op - 1], "Climb-down");

  // QH puts the temple well at 2136,4647. Its 2x2 cache footprint is not a valid landing tile,
  // and its only action is Search. The inferred landing is the first clear tile east of it.
  const well = CacheDefinitions.getObject(3359);
  assert.deepEqual([well.sizeX, well.sizeY, well.actions[0]], [2, 2, "Search"]);
  const [x, y, z] = entry.to;
  assert.ok(x >= 2138 && y >= 4647 && x <= 2139 && y <= 4648, "landing is beside the temple well footprint");

  core.RegionManager.loadMapFiles(x, y);
  const doorApproach = [[2138, 4647], [2139, 4647], [2140, 4647], [2141, 4647], [2142, 4647]];
  for (let i = 1; i < doorApproach.length; i++) {
    const [fromX, fromY] = doorApproach[i - 1];
    const [toX, toY] = doorApproach[i];
    assert.equal(core.RegionManager.canMove(fromX, fromY, toX, toY, z, 1, 1, null), true,
      `clear path from the landing to the temple door at ${toX},${toY}`);
  }
  const doorIds = new Set([3333, 3334]);
  const doors = [];
  for (let dx = 2138; dx <= 2145; dx++) for (let dy = 4645; dy <= 4650; dy++) {
    for (const id of doorIds) {
      const object = MapObjects.get(id, new core.Location(dx, dy, z), null);
      if (object) doors.push(object);
    }
  }
  assert.ok(doors.some((door) => door.getLocation().getX() === 2143 && door.getLocation().getY() >= 4647 && door.getLocation().getY() <= 4648),
    "the reachable route ends at the cache-placed Iban temple doors");
});

test("Blood Hunt's keyed bank trapdoor enters the recorded altar room", () => {
  const entry = data.locs.find((loc) => loc.name === "bmr_bank_trapdoor");
  assert.deepEqual([entry.id, entry.x, entry.y, entry.z, entry.option, entry.to],
    [61848, 2579, 7830, 0, "Climb-through", [2581, 7844, 0]]);
  const parent = CacheDefinitions.getObject(entry.id);
  assert.equal(parent.transformVarbit, 15585);
  assert.deepEqual(parent.transforms.slice(0, 2).map((id) => CacheDefinitions.getObject(id).actions[0]), ["Open", "Climb-through"]);
});

test("the Underground Pass south-wall cave links to the dwarf camp and back", () => {
  const down = data.locs.find((loc) => loc.name === "underground_pass_dwarf_camp_down");
  const up = data.locs.find((loc) => loc.name === "underground_pass_dwarf_camp_up");
  assert.deepEqual([down.id, down.x, down.y, down.z, down.option, down.to], [3222, 2150, 4545, 1, "Descend", [2336, 9795, 0]]);
  assert.deepEqual([up.id, up.x, up.y, up.z, up.option, up.to], [3223, 2336, 9793, 0, "Ascend", [2150, 4546, 1]]);
  assert.equal(CacheDefinitions.getObject(down.id).actions[down.op - 1], down.option);
  assert.equal(CacheDefinitions.getObject(up.id).actions[up.op - 1], up.option);

  core.RegionManager.loadMapFiles(2150, 4545);
  core.RegionManager.loadMapFiles(2336, 9795);
  assert.equal(core.RegionManager.getClipping(2150, 4546, 1, null), 0, "upper arrival is a clear tile beside Cave3222");
  assert.equal(core.RegionManager.getClipping(2336, 9795, 0, null), 0, "lower arrival is an open floor tile");
  const queue = [[2336, 9795]];
  const seen = new Set(["2336,9795"]);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  let reachesNiloof = false;
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    if (Math.max(Math.abs(x - 2315), Math.abs(y - 9806)) <= 1) { reachesNiloof = true; break; }
    for (const [dx, dy] of dirs) {
      const nx = x + dx, ny = y + dy, key = `${nx},${ny}`;
      if (nx < 2304 || nx > 2352 || ny < 9760 || ny > 9840) continue;
      if (!seen.has(key) && core.RegionManager.canMove(x, y, nx, ny, 0, 1, 1, null)) {
        seen.add(key);
        queue.push([nx, ny]);
      }
    }
  }
  assert.equal(reachesNiloof, true, "the lower arrival can reach Niloof's cache spawn");

  const upper = explorer([2150, 4546, 1]);
  const downObject = locAt(down.id, down.x, down.y, down.z);
  hooks.object({ player: upper.player, object: downObject, objectId: down.id, clickType: 1, handled: false });
  runTicks(upper, 2);
  assert.deepEqual([upper.player.getLocation().getX(), upper.player.getLocation().getY(), upper.player.getLocation().getZ()], down.to);

  const lower = explorer(up.to);
  const upObject = locAt(up.id, up.x, up.y, up.z);
  hooks.object({ player: lower.player, object: upObject, objectId: up.id, clickType: 1, handled: false });
  runTicks(lower, 2);
  assert.deepEqual([lower.player.getLocation().getX(), lower.player.getLocation().getY(), lower.player.getLocation().getZ()], up.to);
});

test("the Old Nite's cave stairs and the Ferox Enclave dungeon's opening link both ways (#2834)", () => {
  const down = data.locs.find((loc) => loc.name === "wildy_hub_stairs_cave");
  const up = data.locs.find((loc) => loc.name === "wildy_hub_grotto_exit");
  for (const [entry, from] of [[down, [3152, 3644, 0]], [up, [3158, 10027, 0]]]) {
    const visit = explorer(from);
    const object = locAt(entry.id, entry.x, entry.y, entry.z);
    const request = { player: visit.player, object, objectId: entry.id, clickType: entry.op, handled: false };
    hooks.object(request);
    assert.equal(request.handled, true, `${entry.name} is handled`);
    runTicks(visit, 2);
    const at = visit.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], entry.to);
    assert.equal(core.RegionManager.blocked(at, null), false, `${entry.name} lands on a walkable tile`);
  }
  const route = new RsmodRouteFinding((x, y, z, area) => core.RegionManager.getClipping(x, y, z, area));
  const path = route.findRoute({ level: 0, srcX: 3158, srcY: 10027, srcSize: 1, destX: down.to[0], destY: down.to[1], privateArea: null, moveNear: false });
  assert.equal(path.success && !path.alternative, true, "the Soul Wars portal's landing walks to the opening");
});

test("the Kalphite Lair tunnel needs Death to the Dorgeshuun, then links both ways with the South Dungeon's blocked tunnel", () => {
  const where = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
  const tunnel = data.locs.find((loc) => loc.name === "kalphite_hive_wall_update_entrance");
  const blocked = ["dorgesh_caves_kalphite_l", "dorgesh_caves_kalphite_r"].map((name) => data.locs.find((loc) => loc.name === name));
  assert.deepEqual([tunnel.id, tunnel.x, tunnel.y, tunnel.z], [CacheDefinitions.getLocId("kalphite_hive_wall_update_entrance"), 3515, 9520, 2]);
  assert.deepEqual(blocked.map((loc) => [loc.id, loc.x, loc.y, loc.z]), [[22656, 2710, 5206, 0], [22657, 2710, 5207, 0]]);
  for (const loc of [tunnel, ...blocked]) assert.equal(CacheDefinitions.getObject(loc.id).actions[0], "Enter");
  const lands = [...tunnel.sides.map((side) => side.to), ...blocked.map((loc) => loc.to)];
  for (const [x, y, z] of lands) assert.equal(core.RegionManager.getClipping(x, y, z, null) & 0x1200100, 0, `${x},${y},${z} is walkable`);
  const gate = decisions.requirements.find((decision) => decision.name === tunnel.name);
  assert.deepEqual(tunnel.requires, gate.requires, "the sync keeps the gate");

  const object = locAt(tunnel.id, tunnel.x, tunnel.y, tunnel.z);
  const click = (visit, loc) => {
    const event = { player: visit.player, object: loc, objectId: loc.getId(), clickType: 1, handled: false };
    hooks.object(event);
    assert.equal(event.handled, true);
  };
  const visit = explorer([3514, 9521, 2]);
  const messages = [];
  visit.player.sendMessage = (message) => messages.push(message);
  questsDone.delete("death_to_the_dorgeshuun");
  click(visit, object);
  runTicks(visit, 3);
  assert.deepEqual(messages, ["It looks like the tunnel is blocked at the other end."], "captured refusal (rsprox local 1001685)");
  assert.deepEqual(where(visit.player), [3514, 9521, 2]);

  questsDone.add("death_to_the_dorgeshuun");
  try {
    click(visit, object);
    runTicks(visit, 3);
    assert.deepEqual(where(visit.player), [2711, 5206, 0]);
    const south = explorer([3514, 9520, 2]);
    click(south, object);
    runTicks(south, 3);
    assert.deepEqual(where(south.player), [2711, 5207, 0], "each tile of the 2-wide tunnel leads to the blocked tunnel tile opposite");
    for (const [loc, to] of [[blocked[0], [3514, 9521, 2]], [blocked[1], [3514, 9520, 2]]]) {
      const back = explorer([2711, loc.y, 0]);
      click(back, locAt(loc.id, loc.x, loc.y, loc.z));
      runTicks(back, 3);
      assert.deepEqual(where(back.player), to);
    }
  } finally {
    questsDone.delete("death_to_the_dorgeshuun");
  }
});

test("the DS2 fleet rope ladder reaches the cache-backed upper wreckage route", () => {
  const entry = data.locs.find((loc) => loc.name === "ds2_fleet_rope_ladder_upper");
  assert.deepEqual([entry.id, entry.x, entry.y, entry.z, entry.option, entry.to],
    [32322, 1673, 5710, 0, "Climb-up", [1673, 5710, 2]]);
  assert.equal(CacheDefinitions.getObject(entry.id).actions[entry.op - 1], entry.option);
  core.RegionManager.loadMapFiles(entry.x, entry.y);
  assert.equal(core.RegionManager.getClipping(...entry.to, null) & 0x200000, 0,
    "the QH landing is a clear tile on the upper deck");

  const visit = explorer([1672, 5710, 0]);
  const object = locAt(entry.id, entry.x, entry.y, entry.z);
  const event = { player: visit.player, object, objectId: entry.id, clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, 2);
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], entry.to);
});

test("the DS2 cache lift boards the upper deck beside Galvek", () => {
  const entry = data.locs.find((loc) => loc.name === "ds2_fleet_lift_to_galvek");
  assert.deepEqual([entry.id, entry.x, entry.y, entry.z, entry.option, entry.to],
    [4942, 1631, 5735, 0, "Go-up", [1631, 5730, 2]]);
  assert.equal(CacheDefinitions.getObject(entry.id).actions[entry.op - 1], entry.option);
  const galvek = CacheDefinitions.getNpc(8095);
  assert.equal(galvek.size, 7, "the arrival must sit outside Galvek's 7x7 footprint");
  core.RegionManager.loadMapFiles(entry.x, entry.y);
  assert.equal(core.RegionManager.canMove(entry.to[0], entry.to[1], entry.to[0], entry.to[1], entry.to[2], 1, 1, null), true,
    "the inferred upper landing is a clear cache tile");
  assert.equal(core.RegionManager.canProjectileAttackBounds(new core.Location(...entry.to),
    new core.Location(1628, 5733, 2), 1, 1, galvek.size, galvek.size, null), true,
  "the landing can reach Galvek's real cache footprint");

  const visit = explorer([1631, 5735, 0]);
  const object = locAt(entry.id, entry.x, entry.y, entry.z);
  const event = { player: visit.player, object, objectId: entry.id, clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, entry.tick);
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], entry.to);
});

test("the Keep Le Faye jail ladder climbs to the keep's ground floor", () => {
  // The jail's ladder is also placed on plane 1 over the same tile, where there is no floor to leave
  // by: Ladders took that for the other end and stranded the player there.
  assert.ok(locAt(25663, 1887, 4269, 1), "the plane 1 copy that misled Ladders");
  const KEEP_LADDER = [1696, 4262], landing = [1695, 4262, 0];
  const object = locAt(25663, 1887, 4269, 0);
  const visit = explorer([1887, 4268, 0]);
  const request = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks["ladders:climb"](request);
  assert.equal(request.handled, true, "claimed before Ladders guesses");
  runTicks(visit, 3);
  const at = visit.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], landing);
  core.RegionManager.loadMapFiles(landing[0], landing[1]);
  assert.equal(core.RegionManager.getClipping(...landing, null), 0, "a clear tile");
  assert.equal(Math.abs(landing[0] - KEEP_LADDER[0]) + Math.abs(landing[1] - KEEP_LADDER[1]), 1, "beside the keep's ladder");
});

test("the DS2 main-ship ladder reaches the cache-backed upper deck", () => {
  const entry = data.locs.find((loc) => loc.name === "ds2_fleet_main_ship_ladder");
  assert.deepEqual([entry.id, entry.x, entry.y, entry.z, entry.option, entry.to],
    [32325, 1655, 5688, 0, "Climb-up", [1655, 5688, 2]]);
  assert.equal(CacheDefinitions.getObject(entry.id).actions[entry.op - 1], entry.option);
  core.RegionManager.loadMapFiles(entry.x, entry.y);
  assert.equal(core.RegionManager.canMove(entry.to[0], entry.to[1], entry.to[0], entry.to[1], entry.to[2], 1, 1, null), true,
    "the QH upper-deck landing is clear in cache collision");
  const visit = explorer([1655, 5688, 0]);
  const object = locAt(entry.id, entry.x, entry.y, entry.z);
  const event = { player: visit.player, object, objectId: entry.id, clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, entry.tick);
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], entry.to);
});

test("the west-return cache rope climbs onto Galvek's main deck", () => {
  const entry = data.locs.find((loc) => loc.name === "ds2_fleet_main_deck_rope");
  assert.deepEqual([entry.id, entry.x, entry.y, entry.z, entry.option, entry.to],
    [32324, 1637, 5706, 0, "Climb-up", [1631, 5730, 2]]);
  assert.equal(CacheDefinitions.getObject(entry.id).actions[entry.op - 1], entry.option);
  core.RegionManager.loadMapFiles(entry.x, entry.y);
  assert.equal(core.RegionManager.canMove(entry.to[0], entry.to[1], entry.to[0], entry.to[1], entry.to[2], 1, 1, null), true,
    "the rope landing is a walkable main-deck tile");
  const galvek = CacheDefinitions.getNpc(8095);
  const approach = new core.Location(...entry.to);
  assert.equal(core.RegionManager.canProjectileAttackBounds(approach,
    new core.Location(1628, 5733, 2), 1, 1, galvek.size, galvek.size, null), true,
  "the main-deck route reaches Galvek's real footprint");

  const visit = explorer([entry.x, entry.y, entry.z]);
  const object = locAt(entry.id, entry.x, entry.y, entry.z);
  const event = { player: visit.player, object, objectId: entry.id, clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, entry.tick);
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], entry.to);
});

test("an agent object action without a numeric clickType resolves its cached option", () => {
  const entry = data.locs.find((loc) => loc.name === "ds2_fleet_main_ship_ladder");
  core.RegionManager.loadMapFiles(entry.x, entry.y);
  const visit = explorer([entry.x, entry.y, entry.z]);
  visit.player.getMovementQueue = () => ({ reset() {}, walkToReset() {}, walkToObject(_object, { execute }) { execute(); } });
  visit.player.setPositionToFace = () => {};
  const original = PluginManager.emitObjectInteraction;
  let observed;
  PluginManager.emitObjectInteraction = (event) => { observed = event; return true; };
  try {
    new ObjectActionPacketListener().executeAction(visit.player, entry.id, entry.x, entry.y, undefined, entry.option);
  } finally {
    PluginManager.emitObjectInteraction = original;
  }
  assert.equal(observed?.clickType, entry.op, "the option string resolves against cached action order");
  assert.equal(observed?.option, entry.option.toLowerCase(), "the plugin event carries its cache-derived option");
});

test("the Ancient Cavern's cache stairs link the arrival room, mithril floor and forge", () => {
  const expected = [
    [25338, 1769, 5365, 1, "Climb-down", [1772, 5366, 0]],
    [25339, 1778, 5344, 0, "Climb-up", [1779, 5345, 1]],
    [25340, 1778, 5344, 1, "Climb-down", [1778, 5346, 0]],
    [32212, 1744, 5323, 0, "Climb-up", [1744, 5321, 1]],
    [32211, 1744, 5322, 1, "Climb-down", [1746, 5324, 0]],
  ];
  for (const [id, x, y, z, option, to] of expected) {
    const entry = data.locs.find((loc) => loc.id === id && loc.x === x && loc.y === y && loc.z === z);
    assert.ok(entry, `cache loc ${id} at ${x},${y},${z} has a captured stair route`);
    assert.deepEqual([entry.option, entry.to], [option, to]);
    assert.ok(locAt(id, x, y, z), `cache loc ${id} has the matching ${option} option`);
  }

  const route = new RsmodRouteFinding((x, y, z, area) => core.RegionManager.getClipping(x, y, z, area));
  const lowerLanding = [1772, 5366];
  assert.equal(core.RegionManager.getClipping(...lowerLanding, 0, null) & 0x200000, 0,
    "the landing sits beside, not inside, the blocked stair footprint");
  const toMithrilStairs = route.findRoute({
    level: 0, srcX: lowerLanding[0], srcY: lowerLanding[1], srcSize: 1,
    destX: 1778, destY: 5344, privateArea: null, moveNear: true,
  });
  assert.equal(toMithrilStairs.success, true,
    "the live landing has a collision-valid route to the cache Mithril stairs");

  const forgeUpLanding = [1744, 5321];
  assert.equal(core.RegionManager.getClipping(...forgeUpLanding, 1, null) & 0x200000, 0,
    "the forge upstairs arrival is outside the blocked 2x2 stair footprint");
  const toCachedAnvil = route.findRoute({
    level: 1, srcX: forgeUpLanding[0], srcY: forgeUpLanding[1], srcSize: 1,
    destX: 1748, destY: 5288, privateArea: null, moveNear: true,
  });
  assert.equal(toCachedAnvil.success, true,
    "the forge upstairs arrival has a collision-valid route to a cache anvil");

  const forgeDownLanding = [1746, 5324];
  assert.equal(core.RegionManager.getClipping(...forgeDownLanding, 0, null) & 0x200000, 0,
    "the forge downstairs arrival is outside the blocked 2x2 stair footprint");
  const backToMithrilFloor = route.findRoute({
    level: 0, srcX: forgeDownLanding[0], srcY: forgeDownLanding[1], srcSize: 1,
    destX: 1778, destY: 5344, privateArea: null, moveNear: true,
  });
  assert.equal(backToMithrilFloor.success, true,
    "the forge downstairs arrival connects back to the upper cavern's cache stairs");
});

test("the DS2 Mithril door enters the orb room and its return door reaches the upper cavern", () => {
  const enter = data.locs.find((loc) => loc.name === "ds2_mithril_door_enter_orb_room");
  const leave = data.locs.find((loc) => loc.name === "ds2_mithril_door_leave_orb_room");
  assert.deepEqual([enter.id, enter.x, enter.y, enter.z, enter.to], [25341, 1759, 5343, 1, [1555, 4876, 0]]);
  assert.deepEqual([leave.id, leave.x, leave.y, leave.z, leave.to], [32208, 1555, 4875, 0, [1759, 5341, 1]]);
  assert.deepEqual(enter.requires, [{ item: 22093, refuse: { message: "You need the ancient key to open the Mithril door." } }]);
  assert.ok(locAt(enter.id, enter.x, enter.y, enter.z));
  assert.ok(locAt(leave.id, leave.x, leave.y, leave.z));

  const roomRoute = new RsmodRouteFinding((x, y, z, area) => core.RegionManager.getClipping(x, y, z, area));
  assert.equal(core.RegionManager.getClipping(...enter.to, null) & 0x200000, 0,
    "the arrival is a collision-valid tile inside the RuneLite orb-room zone");
  for (const id of [7506, 7507, 7508]) {
    const npc = npcSpawns.find((spawn) => spawn.id === id);
    assert.ok(npc, `the cache NPC spawn for dragon head ${id} exists`);
    assert.equal(roomRoute.findRoute({
      level: 0, srcX: enter.to[0], srcY: enter.to[1], srcSize: 1,
      destX: npc.x, destY: npc.y, privateArea: null, moveNear: true,
    }).success, true, `the arrival has a natural route to dragon head ${id}`);
  }
  assert.equal(roomRoute.findRoute({
    level: 1, srcX: leave.to[0], srcY: leave.to[1], srcSize: 1,
    destX: 1779, destY: 5345, privateArea: null, moveNear: false,
  }).success, true, "the return landing connects to the mithril dragon area");

  const portal = locAt(enter.id, enter.x, enter.y, enter.z);
  const visit = explorer([1759, 5341, 1]);
  const messages = [];
  visit.player.sendMessage = (message) => messages.push(message);
  const click = (object) => {
    const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
    hooks['door:toggle'](event);
    assert.equal(event.handled, true);
  };
  click(portal);
  assert.deepEqual(messages, [enter.requires[0].refuse.message], "the room requires the ancient key");
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], [1759, 5341, 1]);

  visit.player.getInventory().add(new core.Item(22093, 1), false);
  click(portal);
  runTicks(visit, 6);
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], enter.to);

  click(locAt(leave.id, leave.x, leave.y, leave.z));
  runTicks(visit, 6);
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], leave.to);
});

/** A real player whose packets are recorded per tick. */
function explorer(at) {
  const player = new Player(null);
  player.setUsername(`explorer${Math.random()}`);
  player.setLocation(new core.Location(...at));
  const ticks = [[]];
  const log = (entry) => ticks[ticks.length - 1].push(entry);
  const sender = new Proxy({}, {
    get: (target, key) => {
      if (key === "sendVarbit") return (id, value) => (log(`varbit ${id}=${value}`), sender);
      if (key === "sendSound") return (id, _volume, delay) => (log(delay ? `sound ${id} delay ${delay}` : `sound ${id}`), sender);
      if (key === "sendSubInterface") return (uid, id) => (log(`open ${id}`), sender);
      if (key === "closeSubInterface") return () => (log("close overlay"), sender);
      if (key === "getVarbit" || key === "getVarp") return () => 0;
      return () => sender;
    },
  });
  player.getPacketSender = () => sender;
  player.performAnimation = (animation) => log(`anim ${animation.getId()}`);
  player.isRegistered = () => true;
  const moveTo = player.moveTo.bind(player);
  player.moveTo = (location) => (log(`move ${location.getX()},${location.getY()},${location.getZ()}`), moveTo(location));
  return { player, ticks, nextTick: () => ticks.push([]) };
}

function runTicks(explorer, count) {
  for (let i = 0; i < count; i++) {
    explorer.nextTick();
    core.TaskManager.process();
  }
}

function locAt(id, x, y, z) {
  core.RegionManager.loadMapFiles(x, y);
  const object = MapObjects.get(id, new core.Location(x, y, z), null);
  assert.ok(object, `loc ${id} at ${x},${y},${z}`);
  return object;
}

function nativeHamPlayer() {
  const player = new Player(new PlayerSession({
    kind: "test", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  }));
  player.setUsername("ham-arrival").setIndex(1500);
  player.setRegistered(true);
  player.setLocation(new core.Location(3163, 3252, 0));
  return player;
}

function nativeTicks(player, count) {
  for (let tick = 0; tick < count; tick++) {
    core.World.processCycle++;
    core.TaskManager.process();
    player.getMovementQueue().process();
    core.TaskManager.processRemainingWalkTo();
    player.resetUpdating();
  }
}

const thievingXp = (player) => player.getSkillManager().getSkills().experience[core.Skill.THIEVING.getIndex()];

test("the native H.A.M. route requires unlocking, then credits actual entry once and relocks", (t) => {
  const random = Math.random;
  Math.random = () => 0;
  t.after(() => { Math.random = random; });
  const diary = DiaryData.BY_KEY.get("lumbridge");
  const task = "enter-the-h-a-m-hideout";
  const player = nativeHamPlayer();
  const messages = [];
  player.sendMessage = (text) => messages.push(text);
  const typed = [];
  const sender = player.getPacketSender();
  const sendTyped = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, text) => { typed.push([type, text]); return sendTyped(type, text); };
  locAt(5492, 3166, 3252, 0);
  const closed = core.ObjectDefinition.forPlayer(5492, player);
  assert.equal(closed.id, 5490);
  assert.equal(closed.getInteractions()[0], "Open");
  assert.equal(closed.getInteractions()[4], "Pick-Lock");
  const start = player.getLocation().clone();
  new ObjectActionPacketListener().executeAction(player, 5492, 3166, 3252, 1);
  nativeTicks(player, 15);
  assert.ok(player.getLocation().getY() < 9000, "closed Open cannot bypass the lock");
  assert.equal(DiaryProgress.doneTasks(player, diary).has(task), false);
  // YouTube, 2021, 5:18 (https://www.youtube.com/watch?v=HTsAXRUkAhU): both lines, in this order, as spam
  // (Bandit-HaxUnit's local rsprox recordings 1000108, 1000150, 1000363, 1002377 and 1002284).
  assert.deepEqual(messages, [], "no game message");
  assert.deepEqual(typed, [
    [core.ChatType.SPAM, "You try to open the trap door."],
    [core.ChatType.SPAM, "This trapdoor seems totally locked."],
  ]);

  player.setLocation(start);
  new ObjectActionPacketListener().executeAction(player, 5492, 3166, 3252, 5);
  let walked = false;
  for (let tick = 0; tick < 30; tick++) {
    nativeTicks(player, 1);
    if (player.getLocation().getY() < 9000 && !player.getLocation().equals(start)) walked = true;
    assert.equal(DiaryProgress.doneTasks(player, diary).has(task), false, "unlocking is not entering");
  }
  assert.equal(walked, true, "walks through the real cache collision before operating the trapdoor");
  assert.equal(player.getPacketSender().getVarbit(235), 1);
  assert.equal(core.ObjectDefinition.forPlayer(5492, player).getInteractions()[0], "Climb-down");
  assert.equal(thievingXp(player), 3.8);
  new ObjectActionPacketListener().executeAction(player, 5492, 3166, 3252, 1);
  nativeTicks(player, 5);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [3149, 9652, 0]);
  assert.equal(player.getPacketSender().getVarbit(235), 0, "entry relocks the per-player trapdoor");
  assert.equal(DiaryProgress.doneTasks(player, diary).has(task), true);
  assert.equal(player.getPacketSender().getVarbit(6311), 1, "the native diary tab count updates");
  assert.equal(messages.filter((line) => line.includes("Achievement Diary")).length, 1);

  player.setLocation(start);
  new ObjectActionPacketListener().executeAction(player, 5492, 3166, 3252, 5);
  nativeTicks(player, 30);
  new ObjectActionPacketListener().executeAction(player, 5492, 3166, 3252, 1);
  nativeTicks(player, 15);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [3149, 9652, 0], "actually enters a second time");
  assert.equal(thievingXp(player), 7.6, "both unlocks completed");
  assert.equal(player.getPacketSender().getVarbit(6311), 1);
  assert.equal(messages.filter((line) => line.includes("Achievement Diary")).length, 1, "re-entry does not duplicate credit");
});

test("a failed native H.A.M. attempt retries; an optional lockpick improves the level-one roll", (t) => {
  const random = Math.random;
  Math.random = () => 0.2; // Fails 11/256 bare-handed, succeeds 61/256 with a lockpick.
  t.after(() => { Math.random = random; });
  const player = nativeHamPlayer();
  player.setLocation(new core.Location(3166, 3251, 0));
  const animations = [];
  const sounds = [];
  const sound = (id) => encodeSound(id, { loops: 1, delay: 0 });
  const send = player.getSession().sendClientPacket.bind(player.getSession());
  player.getSession().sendClientPacket = (frame) => {
    if (frame[0] === sound(0)[0]) sounds.push(Buffer.from(frame));
    return send(frame);
  };
  player.performAnimation = (animation) => animations.push(animation.getId());
  new ObjectActionPacketListener().executeAction(player, 5492, 3166, 3252, 5);
  for (let tick = 0; tick < 5 && !animations.length; tick++) nativeTicks(player, 1);
  assert.deepEqual(animations, [537]);
  // Normal capture 3199: 2402 on click T13124, again with 537 at T13125.
  assert.deepEqual(sounds, [sound(2402), sound(2402)]);
  nativeTicks(player, 5);
  assert.equal(thievingXp(player), 0, "no outcome before the seven-tick attempt ends");
  nativeTicks(player, 1);
  assert.equal(thievingXp(player), 0.5);
  assert.equal(player.getPacketSender().getVarbit(235), 0);
  // #4523: each failure numbs the fingers (Wiki), but not below 1, so the attempt retries.
  assert.equal(player.getSkillManager().getCurrentLevel(core.Skill.THIEVING), 1, "a level-one picker stays at 1");
  assert.deepEqual(sounds, [sound(2402), sound(2402), sound(2581)], "failure does not duplicate the next retry sound");
  player.getInventory().add(new core.Item(core.ItemIdentifiers.LOCKPICK, 1), false);
  nativeTicks(player, 1);
  assert.deepEqual(sounds, [sound(2402), sound(2402), sound(2581), sound(2402)], "one sound with the automatic retry animation");
  nativeTicks(player, 5);
  assert.deepEqual(animations, [537, 536, 537], "the second attempt takes seven ticks too");
  nativeTicks(player, 1);
  assert.deepEqual(animations, [537, 536, 537, 536]);
  assert.equal(player.getPacketSender().getVarbit(235), 1);
  assert.equal(thievingXp(player), 0.5, "the 3.8 XP waits a tick after the pick");
  nativeTicks(player, 1);
  assert.equal(thievingXp(player), 4.3);
  assert.deepEqual(sounds, [sound(2402), sound(2402), sound(2581), sound(2402), sound(2402), sound(52)]);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.LOCKPICK), 1, "the tool is not consumed");
  assert.equal(DiaryProgress.doneTasks(player, DiaryData.BY_KEY.get("lumbridge")).size, 0);
  new ObjectActionPacketListener().executeAction(player, 5492, 3166, 3252, 2);
  nativeTicks(player, 3);
  assert.equal(player.getPacketSender().getVarbit(235), 0, "the real open variant's Close relocks it");
  assert.equal(core.ObjectDefinition.forPlayer(5492, player).getInteractions()[4], "Pick-Lock");
});

test("a walk on the native H.A.M. pick's success tick keeps the delayed reward; a logout before it loses it", (t) => {
  const random = Math.random;
  Math.random = () => 0;
  t.after(() => { Math.random = random; });
  locAt(5492, 3166, 3252, 0);
  for (const walk of [true, false]) {
    const player = nativeHamPlayer();
    player.setLocation(new core.Location(3166, 3251, 0));
    const sounds = [];
    const sendSound = player.getPacketSender().sendSound.bind(player.getPacketSender());
    player.getPacketSender().sendSound = (id, loops, delay) => (sounds.push(id), sendSound(id, loops, delay));
    new ObjectActionPacketListener().executeAction(player, 5492, 3166, 3252, 5);
    for (let tick = 0; tick < 15 && player.getPacketSender().getVarbit(235) !== 1; tick++) nativeTicks(player, 1);
    assert.equal(player.getPacketSender().getVarbit(235), 1, "picked");
    assert.equal(thievingXp(player), 0);
    // The player's input on the success tick, after the pick: a walk click, or a logout.
    if (walk) player.getMovementQueue().requestWalk(new core.Location(3166, 3249, 0), false);
    else player.setRegistered(false);
    nativeTicks(player, 1);
    if (walk) {
      assert.notDeepEqual([player.getLocation().getX(), player.getLocation().getY()], [3166, 3251], "the walk went ahead");
      assert.equal(thievingXp(player), 3.8);
      assert.equal(sounds.at(-1), 52);
    } else {
      assert.equal(thievingXp(player), 0, "no XP after the logout");
      assert.equal(sounds.includes(52), false, "no sound 52 after the logout");
    }
  }
});

test("native H.A.M. picking cancels on movement, another action, logout, death or a movement hold", (t) => {
  const random = Math.random;
  Math.random = () => 0;
  t.after(() => { Math.random = random; });
  for (const cancel of [
    (player) => { player.getMovementQueue().walkToReset(); player.setLocation(new core.Location(3165, 3251, 0)); },
    (player) => new ObjectActionPacketListener().executeAction(player, 5492, 3166, 3252, 1),
    (player) => PluginManager.emitCustomEvent("player:world-input", { player, kind: "item_option" }),
    (player) => player.setRegistered(false),
    (player) => player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0, false),
    (player) => player.getSkillManager().setCurrentLevels(core.Skill.THIEVING, 0, false),
    (player) => player.getMovementQueue().setBlockMovement(true),
  ]) {
    const player = nativeHamPlayer();
    player.setLocation(new core.Location(3166, 3251, 0));
    new ObjectActionPacketListener().executeAction(player, 5492, 3166, 3252, 5);
    nativeTicks(player, 3);
    cancel(player);
    nativeTicks(player, 20);
    assert.equal(player.getPacketSender().getVarbit(235), 0);
    assert.equal(player.getSkillManager().getExperience(core.Skill.THIEVING), 0);
    assert.equal(DiaryProgress.doneTasks(player, DiaryData.BY_KEY.get("lumbridge")).size, 0);
  }
});

test("H.A.M. diary credit requires the exact entrance and landing, and a completed move", () => {
  const diary = DiaryData.BY_KEY.get("lumbridge");
  const entrance = locAt(5492, 3166, 3252, 0);
  const done = (visit) => DiaryProgress.doneTasks(visit.player, diary).size;
  for (const { before, after } of [
    { before: (visit) => visit.player.getMovementQueue().setBlockMovement(true) },
    { after: (visit) => { visit.player.isRegistered = () => false; } },
    { after: (visit) => visit.player.setLocation(new core.Location(3163, 3252, 0)) },
  ]) {
    const visit = explorer([3166, 3251, 0]);
    before?.(visit);
    hooks.object({ player: visit.player, object: entrance, clickType: 1, handled: false });
    after?.(visit);
    runTicks(visit, 3);
    assert.equal(done(visit), 0, "blocked, logged-out or interrupted travel gives no diary credit");
  }
  // Evil Dave's trapdoor, already open (varbit 1888), so option 1 is its Go-down.
  const other = varbitExplorer([3077, 3492, 0]);
  other.player.getPacketSender().sendVarbit(1888, 1);
  hooks.object({ player: other.player, object: locAt(12266, 3077, 3493, 0), clickType: 1, handled: false });
  runTicks(other, 6);
  assert.equal(other.player.getLocation().getY(), 9893, "another real trapdoor route still works");
  assert.equal(done(other), 0, "entering another trapdoor does not count");

  const failedMove = explorer([3166, 3251, 0]);
  failedMove.player.moveTo = () => {};
  hooks.object({ player: failedMove.player, object: entrance, clickType: 1, handled: false });
  runTicks(failedMove, 3);
  assert.equal(done(failedMove), 0, "an unsuccessful move does not emit an arrival");

  const lock = explorer([3166, 3251, 0]);
  hooks.object({ player: lock.player, object: entrance, clickType: 5, handled: false });
  runTicks(lock, 3);
  assert.equal(done(lock), 0, "a lock-picking click without entry is not the diary task");

  for (const change of [
    { objectId: 6434 },
    { location: { x: 3165, y: 3252, z: 0 } },
    { at: [3149, 9652, 1] },
    { at: [3166, 3251, 0] },
    { privateArea: {} },
  ]) {
    const visit = explorer(change.at ?? [3149, 9652, 0]);
    if (change.privateArea) visit.player.getPrivateArea = () => change.privateArea;
    PluginManager.emitCustomEvent("loc-teleports:arrived", {
      player: visit.player, objectId: change.objectId ?? 5492,
      location: change.location ?? { x: 3166, y: 3252, z: 0 },
    });
    assert.equal(done(visit), 0, "other objects, placements, planes, destinations and private copies do not count");
  }
});

test("the Tlati dragon nest cave plays as captured: crawl, sound and fade, then in on tick 4", () => {
  // Captured: crawl animation and sound 2454 two ticks after arriving, the fade out with them,
  // the minimap off a tick later, the move on tick 4, the fade back in a tick after it. The
  // click is handled the tick after arriving, so each comes one tick earlier from the click.
  const object = locAt(57591, 1288, 3133, 0);
  const visit = explorer([1289, 3136, 0]);
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, 6);
  assert.deepEqual(visit.ticks, [
    [],
    ["anim 11580", "sound 2454", "open 174"],
    ["varbit 6719=2"],
    ["move 1245,9527,0"],
    ["varbit 6719=0", "open 174"],
    [],
    ["close overlay"],
  ]);
});

for (const [stop, end] of [
  ["walks off after the fade out", (player) => player.setLocation(new core.Location(1290, 3136, 0))],
  ["dies after the fade out", (player) => { player.getHitpoints = () => 0; }],
]) {
  test(`a loc teleport stopped when the player ${stop} closes its fade overlay and gives the minimap back`, () => {
    // The overlay (174) and the minimap otherwise come back only on the scheduled ticks after the move,
    // which a stopped crossing never reaches.
    const object = locAt(57591, 1288, 3133, 0);
    const visit = explorer([1289, 3136, 0]);
    const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
    hooks.object(event);
    assert.equal(event.handled, true);
    runTicks(visit, 2);
    end(visit.player);
    runTicks(visit, 5);
    assert.deepEqual(visit.ticks, [
      [],
      ["anim 11580", "sound 2454", "open 174"],
      ["varbit 6719=2"],
      ["varbit 6719=0", "close overlay"],
      [], [], [], [],
    ]);
    assert.equal(visit.player.getMovementQueue().isMovementBlocked(), false);
  });
}

/** The ladder from the Waterbirth dungeon's fifth sublevel, climbed, with movement processed: the player's tile per tick. */
function climbToLighthouse(ticks, onTick = () => {}) {
  core.RegionManager.loadMapFiles(2506, 10018);
  const object = locAt(10194, 1975, 4408, 3);
  const visit = explorer([1975, 4407, 3]);
  const tiles = [], messages = []; // a message with the tick it came on
  visit.player.sendMessage = (text) => messages.push([text, tiles.length]);
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  for (let tick = 0; tick < ticks; tick++) {
    core.World.processCycle++;
    runTicks(visit, 1);
    visit.player.getMovementQueue().process();
    const at = visit.player.getLocation();
    tiles.push([at.getX(), at.getY(), at.getZ()].join());
    onTick(tick, visit.player);
  }
  return { visit, tiles, messages };
}

test("the Waterbirth dungeon's ladder to the Lighthouse walks the player out of the rock it lands in", () => {
  const { visit, tiles, messages } = climbToLighthouse(9);
  const landed = tiles.indexOf("2506,10018,0");
  assert.deepEqual(tiles.slice(landed, landed + 6), ["2506,10018,0", "2506,10018,0", "2507,10018,0", "2508,10018,0", "2509,10018,0", "2510,10018,0"]);
  assert.equal(tiles.at(-1), "2510,10018,0", "as captured: two ticks after the landing, a tile a tick (227/01851.txt)");
  assert.deepEqual(messages, [["A strong tide sweeps you ashore.", landed + 6]], "the tick after the last step (tick 20151)");
  const queue = visit.player.getMovementQueue();
  assert.equal(queue.isMovementBlocked(), false);
  assert.equal(queue.canWalkTo(new core.Location(2509, 10018, 0)), false, "and not back into the rock");
});

test("logging out on the way out of the rock ends the walk, and dying there stops it", () => {
  const left = climbToLighthouse(4, (tick, player) => { if (tick === 3) hooks.logout({ player }); });
  assert.deepEqual(left.visit.player.getLocation(), new core.Location(2510, 10018, 0));
  const died = climbToLighthouse(8, (tick, player) => { if (tick === 3) player.getHitpoints = () => 0; });
  assert.equal(died.tiles.at(-1), died.tiles[3]);
  assert.deepEqual([left.messages, died.messages], [[], []]);
  assert.equal(died.visit.player.hasFlag("movement:ignore-clipping"), false);
  assert.equal(died.visit.player.getMovementQueue().isMovementBlocked(), false);
});

test("a loc teleport whose player dies on its final tick still closes the fade overlay", () => {
  // tick++ runs before the death check, so the stop on the last tick comes before that tick's own close step.
  const object = locAt(57591, 1288, 3133, 0);
  const visit = explorer([1289, 3136, 0]);
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(event);
  runTicks(visit, 5);
  visit.player.getHitpoints = () => 0;
  runTicks(visit, 3);
  assert.deepEqual(visit.ticks, [
    [],
    ["anim 11580", "sound 2454", "open 174"],
    ["varbit 6719=2"],
    ["move 1245,9527,0"],
    ["varbit 6719=0", "open 174"],
    [],
    ["close overlay"],
    [], [],
  ]);
  assert.equal(visit.player.getMovementQueue().isMovementBlocked(), false);
});

test("Araxxor's lair web tunnel out crawls, fades and teleports out of the instance, then fades back in", () => {
  // Captured: crawl (844), sound 2454 and the fade out a tick after arriving, the minimap off a tick
  // later, the teleport to (3658, 9815) on tick 3, the fade back in a tick after it.
  const object = locAt(54274, 3648, 9814, 0);
  const visit = explorer([3649, 9815, 0]);
  // The lair is the player's own instance, which the move takes them out of.
  let area = {};
  visit.player.getPrivateArea = () => area;
  const moveTo = visit.player.moveTo;
  visit.player.moveTo = (location) => { area = null; return moveTo(location); };
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, 6);
  assert.deepEqual(visit.ticks, [
    ["anim 844", "sound 2454", "open 174"],
    ["varbit 6719=2"],
    ["move 3658,9815,0"],
    ["varbit 6719=0", "open 174"],
    [],
    ["close overlay"],
    [],
  ]);
  assert.equal(visit.player.getMovementQueue().isMovementBlocked(), false);
});

test("Araxxor's lair web tunnel in needs 92 Slayer, Priest in Peril and a spider or Araxxor boss task, then crawls in with its box", (t) => {
  const object = locAt(54161, 3655, 9814, 0);
  const entry = data.locs.find((loc) => loc.id === 54161);
  const visit = explorer([3658, 9814, 0]);
  const messages = [];
  const boxes = [];
  visit.player.sendMessage = (message) => messages.push(message);
  visit.player.getDialogueManager().startDialogues = (chain) => boxes.push([...chain.getDialogues().values()].map((line) => line.text).join(" / "));
  let task = null;
  let answering = true;
  const slayer = PluginManager.createApi("AraxxorTunnelSlayer");
  slayer.onCustomEvent("slayer:current-task", (query) => { if (answering) query.task = task; });
  t.after(() => { questsDone.delete("priest_in_peril"); answering = false; });
  const click = () => {
    const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
    hooks.object(event);
    assert.equal(event.handled, true);
  };
  visit.player.getSkillManager().setCurrentLevel(core.Skill.SLAYER, 91, false);
  click();
  visit.player.getSkillManager().setCurrentLevel(core.Skill.SLAYER, 92, false);
  click();
  questsDone.add("priest_in_peril");
  task = { name: "Kalphite" };
  click();
  assert.deepEqual(messages, entry.requires.map((gate) => gate.refuse.message));
  assert.deepEqual(visit.ticks.flat(), [], "a refusal plays nothing");
  // Wiki (Araxxor): Konar's boss task can be specifically Araxxor, named "araxxor".
  task = { name: "Araxxor" };
  click();
  runTicks(visit, 6);
  assert.deepEqual(boxes, ["You crawl through the webbed tunnel."]);
  assert.deepEqual(messages, entry.requires.map((gate) => gate.refuse.message), "no new refusal on the boss task");
  const ride = [
    ["anim 844", "sound 2454", "open 174"],
    ["varbit 6719=2"],
    ["move 3647,9815,0"],
    ["varbit 6719=0", "open 174"],
    [],
    ["close overlay"],
    [],
  ];
  assert.deepEqual(visit.ticks, ride, "the boss task rides in exactly as a spider task does");
  boxes.length = 0;
  task = { name: "Spiders" };
  click();
  runTicks(visit, 6);
  assert.deepEqual(boxes, ["You crawl through the webbed tunnel."]);
  assert.deepEqual(visit.ticks.slice(6), ride);
});

test("Araxxor's lair web tunnel in: the Slayer Master relic waives the task requirement", (t) => {
  const object = locAt(54161, 3655, 9814, 0);
  const visit = explorer([3658, 9814, 0]);
  const boxes = [];
  visit.player.sendMessage = () => {};
  visit.player.getDialogueManager().startDialogues = (chain) => boxes.push([...chain.getDialogues().values()].map((line) => line.text).join(" / "));
  questsDone.add("priest_in_peril");
  visit.player.getSkillManager().setCurrentLevel(core.Skill.SLAYER, 92, false);
  let active = true;
  const slayer = PluginManager.createApi("AraxxorTunnelRelic");
  slayer.onCustomEvent("slayer:current-task", (query) => { query.task = null; });
  slayer.onCustomEvent("slayer:task-waived", (query) => { if (active) query.waived = true; });
  t.after(() => { questsDone.delete("priest_in_peril"); active = false; });
  const click = () => {
    const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
    hooks.object(event);
    assert.equal(event.handled, true);
  };
  click();
  runTicks(visit, 6);
  assert.deepEqual(boxes, ["You crawl through the webbed tunnel."]);
  assert.equal(visit.player.getLocation().getX(), 3647, "through to the lair");
});

// The gibbet's ride, both ways (rsprox 3285, rev 234, world 679, a Grid Master world: down at 1437,10094 ticks
// 3879-3881, up at 1452,10068 ticks 3913-3915; 773, rev 233, world 312, up at 1458,10075 ticks 77-79). On the fade-out
// tick: the box's line in the chat, the box with no Continue and synth 1541 with delay 11. The move a tick later. With
// the fade back in, the line again and the box again, now with "Click here to continue".
const MESSAGEBOX = 229;
const MESSAGEBOX_CONTINUE = (MESSAGEBOX << 16) | 4;
for (const [way, id, at, from, plane, box] of [
  ["down", 30258, [1437, 10094, 2], [1438, 10093, 2], 1, "You step inside the gibbet.<br>The chain creaks as you descend further into the Chasm."],
  ["up", 30259, [1452, 10068, 1], [1451, 10068, 1], 2, "You step inside the gibbet.<br>The chain creaks as you ascend towards the surface."],
]) {
  test(`the Chasm of Fire's gibbet lift holds its box through the ride ${way}, then opens it again with Continue`, async (t) => {
    locAt(id, ...at);
    const actor = elevatorActor(t, from);
    const sender = actor.player.getPacketSender();
    const record = (kind, value) => actor.events.push({ tick: core.World.getProcessCycle(), kind, value });
    const typed = sender.sendTypedMessage.bind(sender);
    t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => {
      if (type === core.ChatType.MESBOX) record("line", text);
      return typed(type, text, ...rest);
    });
    const string = sender.sendString.bind(sender);
    t.mock.method(sender, "sendString", (text, uid, ...rest) => {
      if (uid === MESSAGEBOX_CONTINUE) record("continue", text);
      return string(text, uid, ...rest);
    });
    const sub = sender.sendSubInterface.bind(sender);
    t.mock.method(sender, "sendSubInterface", (uid, group, type, options = {}) => {
      if (group === 174) record("fade", options.postScripts?.[0]?.args?.[1] === 255 ? "out" : "in");
      return sub(uid, group, type, options);
    });
    const pressContinue = async () => {
      await actor.connection.dispatch([{ type: "dialogue_continue", widgetId: MESSAGEBOX_CONTINUE, childIndex: -1 }]);
      actor.connection.processTurnPackets();
    };

    await actor.connection.dispatch([{ type: "object_option", id, x: at[0], y: at[1], clickType: 1 }]);
    let fadeOut = null;
    for (let i = 0; i < 12 && !fadeOut; i++) {
      core.World.process();
      fadeOut = actor.events.find((event) => event.kind === "fade" && event.value === "out");
    }
    assert.ok(fadeOut, "the ride starts");
    assert.equal(sender.getChatboxGroupId(), MESSAGEBOX, "the box opens with the fade out");
    await pressContinue();
    assert.equal(sender.getChatboxGroupId(), MESSAGEBOX, "a Continue during the ride leaves the box open");
    assert.equal(actor.player.getLocation().getZ(), from[2], "not moved yet");
    core.World.process();
    assert.equal(actor.player.getLocation().getZ(), plane, "the move a tick after the box");
    core.World.process();
    const line = box.replace("<br>", " ");
    assert.deepEqual(actor.events.filter((event) => event.tick >= fadeOut.tick && ["sound", "line", "continue"].includes(event.kind))
      .map((event) => [event.tick - fadeOut.tick, event.kind, ...[].concat(event.value)]), [
      [0, "sound", 1541, 1, 11],
      [0, "line", line],
      [0, "continue", ""],
      [2, "line", line],
      [2, "continue", "Click here to continue"],
    ]);
    assert.ok(actor.events.some((event) => event.tick === fadeOut.tick + 2 && event.kind === "fade" && event.value === "in"), "the second box with the fade back in");
    await pressContinue();
    assert.equal(sender.getChatboxGroupId(), -1, "its Continue closes it");
    for (const entry of data.locs.filter((loc) => loc.id === id)) {
      assert.ok(entry.mesbox === box && entry.mesboxAgain === true && entry.sound === 1541 && entry.soundDelay === 11,
        `${entry.x},${entry.y},${entry.z}: the box held and opened again, synth 1541 with delay 11`);
    }
  });
}

test("Araxxor's outer web tunnels crawl with sound 2454 both ways; only 54271 long-crawls", () => {
  const tunnels = data.locs.filter((loc) => loc.name.startsWith("araxxor_cave_outer_tunnel_multi") && loc.id !== 54274);
  assert.equal(tunnels.length, 6);
  for (const tunnel of tunnels) {
    assert.equal(tunnel.sound, 2454, `${tunnel.name} at ${tunnel.x},${tunnel.y}`);
    assert.equal(tunnel.anim, tunnel.id === 54271 ? 2796 : 844, `${tunnel.name} at ${tunnel.x},${tunnel.y}`);
  }
  // The east link's reverse: crawl and sound two ticks after arriving, the move a tick later.
  const eastBack = tunnels.find((tunnel) => tunnel.id === 54272 && tunnel.x === 3693);
  assert.deepEqual([eastBack.animTick, eastBack.tick, eastBack.recordings], [2, 3, 1]);
});

test("a Climb that Ladders would ask about goes the captured way: the Arceuus library stairs go up", () => {
  const object = locAt(27851, 1612, 3818, 1);
  const visit = explorer([1615, 3819, 1]);
  const request = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks["ladders:climb"](request);
  assert.equal(request.handled, true);
  runTicks(visit, 3);
  assert.deepEqual(visit.player.getLocation().getZ(), 2);
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY()], [1608, 3819]);
});

// rsprox 231/3063 t4197 and 231/3062 t1148 (20 cycles); the crystal shortcut's five in 13 crawls.
test("the Haunted Mine's cart tunnels hold the crawl as long as live does", () => {
  const delays = { 4913: 20, 4914: 20, 4915: 20, 4920: 20, 4921: 20, 15830: 20, 29332: 5, 29333: 5 };
  for (const [id, delay] of Object.entries(delays)) {
    const entry = data.locs.find((loc) => loc.id === Number(id));
    const visit = explorer([...entry.to]);
    const played = [];
    visit.player.performAnimation = (animation) => played.push([animation.getId(), animation.getDelay()]);
    const event = { player: visit.player, object: locAt(entry.id, entry.x, entry.y, entry.z), objectId: entry.id, clickType: 1, handled: false };
    hooks.object(event);
    assert.equal(event.handled, true);
    runTicks(visit, 6);
    assert.deepEqual(played, [[844, delay]], entry.name);
  }
});

test("the Hunter Guild stairs fade as captured and land where live OSRS does, both ways", () => {
  // Captured (226/1695, 237/4002): the fade out two ticks after arriving, the minimap off a tick
  // later, the move on tick 4, the fade back in a tick after it, the overlay closed two ticks on.
  const down = locAt(51641, 1556, 3048, 0);
  const visit = explorer([1557, 3047, 0]);
  const request = { player: visit.player, object: down, objectId: down.getId(), clickType: 1, handled: false };
  hooks["ladders:climb"](request);
  assert.equal(request.handled, true);
  // A second click while on the way changes nothing: the stairs are already being taken.
  const again = { player: visit.player, object: down, objectId: down.getId(), clickType: 1, handled: false };
  hooks["ladders:climb"](again);
  runTicks(visit, 6);
  assert.deepEqual(visit.ticks, [
    [],
    ["open 174"],
    ["varbit 6719=2"],
    ["move 1558,9451,0"],
    ["varbit 6719=0", "open 174"],
    [],
    ["close overlay"],
  ]);
  assert.equal(visit.player.getMovementQueue().isMovementBlocked(), false);

  const up = locAt(51642, 1557, 9448, 0);
  const back = explorer([1557, 9451, 0]);
  const climb = { player: back.player, object: up, objectId: up.getId(), clickType: 1, handled: false };
  hooks["ladders:climb"](climb);
  assert.equal(climb.handled, true);
  runTicks(back, 6);
  const at = back.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [1558, 3047, 0]);
});

test("the Wilderness Slayer Cave's exits lead out beside their surface stairs, and the north stairs lead in (#1350)", () => {
  const walk = (id, x, y, from, hook) => {
    const object = locAt(id, x, y, 0);
    const visit = explorer(from);
    const request = { player: visit.player, object, objectId: id, clickType: 1, handled: false };
    hooks[hook](request);
    assert.equal(request.handled, true, `loc ${id} is taken`);
    runTicks(visit, 3);
    const at = visit.player.getLocation();
    return [at.getX(), at.getY(), at.getZ()];
  };
  assert.deepEqual(walk(40389, 3384, 10050, [3385, 10052, 0], "object"), [3259, 3663, 0], "south exit");
  assert.deepEqual(walk(40391, 3405, 10146, [3406, 10145, 0], "object"), [3293, 3749, 0], "north exit");
  assert.deepEqual(walk(40390, 3293, 3746, [3293, 3749, 0], "ladders:climb"), [3406, 10145, 0], "north entrance");
});

test("the Isle of Souls tower basement ladders go down as captured and back up beside the trapdoor (#5838)", () => {
  const climb = (id, x, y, from) => {
    const object = locAt(id, x, y, 0);
    const visit = explorer(from);
    const request = { player: visit.player, object, objectId: id, clickType: 1, handled: false };
    hooks["ladders:climb"](request);
    assert.equal(request.handled, true, `loc ${id} is taken`);
    runTicks(visit, 4);
    const at = visit.player.getLocation();
    return { at: [at.getX(), at.getY(), at.getZ()], log: visit.ticks };
  };
  const down = climb(40745, 2131, 2994, [2132, 2994, 0]);
  assert.deepEqual(down.at, [1940, 9451, 0], "the captured landing beside the exit ladder");
  // Captured (local 1000195): the climb two ticks after arriving, the move on tick 3. The click
  // is handled the tick after arriving, so each comes one tick earlier from the click.
  assert.deepEqual(down.log.slice(0, 3), [[], ["anim 827"], ["move 1940,9451,0"]]);
  const up = climb(40746, 1941, 9451, [1940, 9451, 0]);
  assert.deepEqual(up.at, [2132, 2994, 0], "back where the climb down was clicked from");
  for (const [x, y, z] of [down.at, up.at]) assert.equal(core.RegionManager.getClipping(x, y, z, null) & 0x1200100, 0, `${x},${y} is walkable`);
});

test("Jatizso's wall tower ladders skip the middle floor both ways, as the captured tower does", () => {
  // The captured tower at 2373,3800 goes from plane 0 to plane 2 and back. The other four use the same
  // locs; their middle floor's ladder only climbs up, so landing there left no way down but a teleport.
  const climb = (id, x, y, z, from) => {
    const object = locAt(id, x, y, z);
    const visit = explorer(from);
    const request = { player: visit.player, object, objectId: id, clickType: 1, handled: false };
    hooks["ladders:climb"](request);
    assert.equal(request.handled, true, `loc ${id} at ${x},${y},${z} is taken`);
    runTicks(visit, 4);
    const at = visit.player.getLocation();
    const log = visit.ticks.map((tick) => tick.map((entry) => (entry.startsWith("move ") ? "move" : entry)));
    return { at: [at.getX(), at.getY(), at.getZ()], log };
  };
  const captured = { up: climb(21395, 2373, 3800, 0, [2372, 3800, 0]), down: climb(21396, 2373, 3800, 2, [2372, 3800, 2]) };
  assert.deepEqual([captured.up.at, captured.down.at], [[2372, 3800, 2], [2372, 3800, 0]]);
  for (const [x, y, landX, landY] of [[2388, 3793, 2387, 3793], [2388, 3804, 2387, 3804], [2410, 3823, 2410, 3824], [2421, 3823, 2421, 3824]]) {
    const up = climb(21395, x, y, 0, [landX, landY, 0]);
    assert.deepEqual(up.at, [landX, landY, 2], `up the tower at ${x},${y}`);
    assert.deepEqual(up.log, captured.up.log, `up the tower at ${x},${y} plays as the captured one`);
    const down = climb(21396, x, y, 2, [landX, landY, 2]);
    assert.deepEqual(down.at, [landX, landY, 0], `down the tower at ${x},${y}`);
    assert.deepEqual(down.log, captured.down.log, `down the tower at ${x},${y} plays as the captured one`);
    for (const [tx, ty, tz] of [up.at, down.at]) assert.equal(core.RegionManager.getClipping(tx, ty, tz, null) & 0x1200100, 0, `${tx},${ty},${tz} is walkable`);
  }
  assert.ok(captured.up.log.flat().includes("anim 828") && captured.down.log.flat().includes("anim 828"));
});

test("another tile or option isn't claimed: the click falls through to whoever handles it", () => {
  const object = locAt(57591, 1288, 3133, 0);
  const visit = explorer([1289, 3136, 0]);
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 2, handled: false };
  hooks.object(event);
  assert.equal(event.handled, false);
});

test("a staircase used from either end takes the side the player stands on", () => {
  const entry = data.locs.find((loc) => loc.name === "ds2_lithkren_dungeon_stairs_lower");
  const { destinationFor } = LocTeleports._test;
  assert.deepEqual(destinationFor(entry, new core.Location(3549, 10468, 0)), [3549, 10473, 0]);
  assert.deepEqual(destinationFor(entry, new core.Location(3549, 10473, 0)), [3549, 10468, 0]);
});

test("the hole at the end of Castle Drakan's mines comes out in Ivandis' tomb", () => {
  // Captured (4273): the player crawls in from 3093,7453 to 3093,7456, inside the rock, and two ticks
  // later stands at 3505,9858,0. The crawl is no landing: nothing leads on from there.
  const object = locAt(61196, 3093, 7454, 2);
  const visit = explorer([3093, 7453, 2]);
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, 6);
  const at = visit.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [3505, 9858, 0]);
});

test("the cave between Ivandis' tomb and the Meiyerditch laboratories is passed both ways", () => {
  for (const [id, x, y, start, landing] of [[12771, 3492, 9861, [3492, 9862, 0], [3513, 9811, 0]], [38016, 3512, 9811, [3513, 9811, 0], [3492, 9862, 0]]]) {
    const object = locAt(id, x, y, 0);
    const visit = explorer(start);
    const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
    hooks.object(event);
    assert.equal(event.handled, true, `Enter on ${id}`);
    runTicks(visit, 6);
    const at = visit.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], landing, `from ${start}`);
  }
});

test("Lletya's treegate is not a loc teleport: Doors plays its animated Pass itself", () => {
  // The treegate (8742) animates both leaves, glides the player across on the stand row for the
  // clicked leaf (3194 south, 3195 north) and closes four ticks later (rsprox 2968/2972/1103);
  // a straight transport crossing on the clicked row would skip all of that, so no 8742 entry
  // stays here and the sync decisions skip both placements. Covered end to end by
  // elf-treegate.test.cjs.
  assert.deepEqual(data.locs.filter((entry) => entry.id === 8742), [], "no treegate transport entries");
  for (const y of [3191, 3195]) {
    const decision = skipDecision({ name: "elf_village_treegate", x: 2305, y, z: 0 }, decisions);
    assert.ok(decision?.why, `the treegate placement at y=${y} is skipped by the real matcher`);
  }
});

test("every Cam Torum squeeze door crosses straight to the opposite tile, from either side (#2449)", () => {
  // Captured (237/1098, 1102, 1105, 1135; 226/1693): the player keeps the row or column they
  // clicked from. Doors without a capture take the same rule from their cache rotation.
  const doors = data.locs.filter((entry) => entry.id === 51005);
  // The cache places the door at ten tiles; the one at 1465,9582 opens onto solid map and is left out.
  assert.equal(doors.length, 9, "every placement of the door with a walkable far side");
  assert.ok(!doors.some((door) => door.x === 1465 && door.y === 9582));
  // The 2x1 door turned a quarter (rotation 1 or 3) is one tile wide and crossed east-west.
  const mirror = (from, door, face) => {
    const [x, y, z] = from;
    return face % 2 === 1 ? [2 * door.x - x, y, z] : [x, 2 * door.y - y, z];
  };
  for (const door of doors) {
    const object = locAt(door.id, door.x, door.y, door.z);
    assert.equal(door.sides.length, 4, `${door.x},${door.y} has a side for each of its two tiles, both ways`);
    for (const side of door.sides) {
      assert.deepEqual(side.to, mirror(side.from, door, object.getFace()), `${door.x},${door.y}: ${side.from} crosses straight over`);
      for (const [x, y, z] of [side.from, side.to]) {
        assert.equal(core.RegionManager.getClipping(x, y, z, null) & 0x200100, 0, `${x},${y} beside ${door.x},${door.y} is walkable`);
      }
      assert.ok(object.isWithinInteractionDistance(new core.Location(...side.from)), `${side.from} reaches the door at ${door.x},${door.y}`);
      const visit = explorer(side.from);
      const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
      hooks.object(event);
      assert.equal(event.handled, true);
      runTicks(visit, 4);
      const at = visit.player.getLocation();
      assert.deepEqual([at.getX(), at.getY(), at.getZ()], side.to, `${door.x},${door.y} from ${side.from}`);
    }
  }
});

test("a Cam Torum squeeze door says you squeeze through, as spam on the move's tick (#2449)", () => {
  // Captured (226/1693 tick 1706; 237/1098, 1102, 1105, 1135): every crossing gets the spam
  // "You manage to squeeze through the tiny door." on the teleport's tick, before the move.
  for (const door of data.locs.filter((entry) => entry.id === 51005)) {
    assert.equal(door.message, "You manage to squeeze through the tiny door.", `${door.x},${door.y}`);
    assert.equal(door.messageType, "spam", `${door.x},${door.y}`);
    assert.equal(requirementFor(door, decisions), null, "no gate decision, so a sync keeps the entry as it is");
  }
  const object = locAt(51005, 1431, 9567, 1);
  const visit = explorer([1432, 9568, 1]);
  const sender = visit.player.getPacketSender();
  const said = new Proxy({}, {
    get: (target, key) => key === "sendTypedMessage"
      ? (type, text) => (visit.ticks[visit.ticks.length - 1].push(`message ${type} ${text}`), said)
      : (...args) => (sender[key](...args), said),
  });
  visit.player.getPacketSender = () => said;
  visit.player.sendMessage = (text) => visit.ticks[visit.ticks.length - 1].push(`message game ${text}`);
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, 4);
  assert.deepEqual(visit.ticks, [
    [],
    [],
    ["anim 6103", "sound 2452"],
    [`message ${core.ChatType.SPAM} You manage to squeeze through the tiny door.`, "move 1430,9568,1"],
    [],
  ]);
});

/** Plays a loc's option from `from` for `ticks` ticks, recording game and spam messages too. */
function climbWithMessages(object, from, ticks) {
  const visit = explorer(from);
  const sender = visit.player.getPacketSender();
  const said = new Proxy({}, {
    get: (target, key) => key === "sendTypedMessage"
      ? (type, text) => (visit.ticks[visit.ticks.length - 1].push(`message ${type} ${text}`), said)
      : (...args) => (sender[key](...args), said),
  });
  visit.player.getPacketSender = () => said;
  visit.player.sendMessage = (text) => visit.ticks[visit.ticks.length - 1].push(`message game ${text}`);
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, ticks);
  return visit.ticks;
}

test("the Troll Stronghold's roof ladder says where you clamber, both ways, as captured", (t) => {
  // Ticks here count from the click, a tick after arriving (as Ladders' climbs).
  // RSProx 233/739: Climb-up (tick 2381) plays human_reachforladder two ticks after arriving and
  // moves to the roof on tick 3 with the spam line; Climb-down (tick 2397) plays
  // human_pickupfloor on arriving and moves back inside a tick later with a game message.
  questsStarted.add("my_arms_big_adventure");
  t.after(() => questsStarted.delete("my_arms_big_adventure"));
  assert.equal(requirementFor(data.locs.find((entry) => entry.name === "myarm_exit"), decisions), null);
  assert.deepEqual(climbWithMessages(locAt(18834, 2831, 10077, 2), [2831, 10076, 2], 4).slice(0, 4), [
    [],
    ["anim 828"],
    [`message ${core.ChatType.SPAM} You clamber onto the windswept roof of the Troll Stronghold.`, "move 2831,3676,0"],
    [],
  ]);
  assert.deepEqual(climbWithMessages(locAt(18833, 2831, 3677, 0), [2831, 3676, 0], 2), [
    ["anim 827"],
    ["message game You clamber back inside the Troll Stronghold.", "move 2831,10076,2"],
    [],
  ]);
});

test("the H.A.M. Hideout's trapdoor and ladder say their captured lines, the second a tick after the move", () => {
  // Captured (227/1723 ticks 8630-8631, 232/3199): "You climb down through the trapdoor..." with the move,
  // "... and enter a dimly lit cavern area." a tick later; the ladder's "You climb up the ladder." with the
  // move and "You leave the HAM Fanatics' Camp." a tick later, all spam.
  const down = data.locs.find((entry) => entry.name === "ham_multi_trapdoor");
  const up = data.locs.find((entry) => entry.name === "osf_ham_ladder");
  assert.deepEqual(down.messages, [
    { text: "You climb down through the trapdoor...", type: "spam" },
    { text: "... and enter a dimly lit cavern area.", type: "spam", afterMove: 1 },
  ]);
  assert.deepEqual(up.messages, [
    { text: "You climb up the ladder.", type: "spam" },
    { text: "You leave the HAM Fanatics' Camp.", type: "spam", afterMove: 1 },
  ]);
  const spam = (text) => `message ${core.ChatType.SPAM} ${text}`;
  const climbed = climbWithMessages(locAt(5493, 3149, 9653, 0), [3149, 9652, 0], 3);
  const moved = climbed.findIndex((tick) => tick.includes("move 3165,3251,0"));
  assert.ok(moved >= 0, "climbs up");
  const linesAndMoves = (tick) => tick.filter((line) => line.startsWith("message") || line.startsWith("move"));
  assert.deepEqual(linesAndMoves(climbed[moved]), [spam("You climb up the ladder."), "move 3165,3251,0"]);
  assert.deepEqual(linesAndMoves(climbed[moved + 1]), [spam("You leave the HAM Fanatics' Camp.")]);
  const descended = climbWithMessages(locAt(5492, 3166, 3252, 0), [3166, 3251, 0], 4);
  const landed = descended.findIndex((tick) => tick.includes("move 3149,9652,0"));
  assert.ok(landed >= 0, "climbs down");
  const spamOn = (tick) => descended[tick].filter((line) => line.startsWith(`message ${core.ChatType.SPAM}`));
  assert.deepEqual(spamOn(landed), [spam("You climb down through the trapdoor...")]);
  assert.deepEqual(spamOn(landed + 1), [spam("... and enter a dimly lit cavern area.")]);
});

test("a crossing's lines after the move are not sent when the move didn't land", () => {
  const visit = explorer([3149, 9652, 0]);
  const said = [];
  visit.player.getPacketSender().sendTypedMessage = () => {};
  const sender = visit.player.getPacketSender();
  visit.player.getPacketSender = () => new Proxy(sender, { get: (target, key) => (key === "sendTypedMessage" ? (type, text) => (said.push(text), target) : target[key]) });
  visit.player.moveTo = () => visit.player; // something keeps the player where they are
  const event = { player: visit.player, object: locAt(5493, 3149, 9653, 0), objectId: 5493, clickType: 1, handled: false };
  hooks.object(event);
  runTicks(visit, 3);
  assert.deepEqual(said, ["You climb up the ladder."]);
});

test("the Troll Stronghold's roof ladder can't be climbed before My Arm's Big Adventure is started (Wiki)", () => {
  const refused = climbWithMessages(locAt(18834, 2831, 10077, 2), [2831, 10076, 2], 4);
  assert.deepEqual(refused.flat(), ["message game You need to have started My Arm's Big Adventure to climb onto the roof."]);
});

test("loc swaps: each loc has its option, and becomes the other state or only answers", () => {
  const swaps = require("../plugins/world/data/loc-swaps.json").swaps;
  for (const swap of swaps) {
    assert.equal(CacheDefinitions.getObject(swap.id)?.actions?.[swap.op - 1], swap.option, swap.name);
    if (swap.becomes == null) assert.ok(swap.message, `${swap.name} ${swap.option} answers with a message`);
    else assert.ok(CacheDefinitions.getObject(swap.becomes)?.name, `${swap.name} becomes ${swap.becomes}`);
  }
});

/** Clicks `object`'s option `clickType` as LocTeleports' generic hook; the ticks it logs, `count` ticks on. */
function clickSwap(visit, object, clickType, count) {
  const event = { player: visit.player, object, objectId: object.getId(), clickType, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true, `${object.getId()} option ${clickType} is handled`);
  runTicks(visit, count);
  return visit.ticks.splice(0);
}

test("Varrock's house drawers open, are empty and close as captured", () => {
  // Captured (rec 3219, rev 232, (3206, 3419, 1)): Open plays human_openchest (536) and synth
  // sound 62 two ticks after arriving and the open drawers a tick later; Search answers "The
  // drawers are empty." at once; Close plays human_closechest (535) and sound 60 at once and
  // the closed drawers a tick later (ticks 9575, 9576). Recs 3213 and 3237 show the same for the posh Varrock and
  // the Falador house drawers.
  const at = new core.Location(3206, 3419, 1);
  const closed = locAt(7194, 3206, 3419, 1);
  const visit = explorer([3206, 3420, 1]);
  visit.player.sendMessage = (text) => visit.ticks[visit.ticks.length - 1].push(`message ${text}`);
  assert.deepEqual(clickSwap(visit, closed, 1, 2), [[], ["anim 536", "sound 62"], []]);
  const open = MapObjects.get(7195, at, null);
  assert.ok(open, "the open drawers are in place");
  assert.equal(MapObjects.get(7194, at, null), null, "the closed ones are gone");
  visit.ticks.push([]);
  assert.deepEqual(clickSwap(visit, open, 1, 0), [["message The drawers are empty."]]);
  assert.ok(MapObjects.get(7195, at, null), "searching leaves them open");
  visit.ticks.push([]);
  assert.deepEqual(clickSwap(visit, open, 2, 0), [["anim 535", "sound 60"]]);
  assert.equal(MapObjects.get(7195, at, null), open, "still open on the click tick");
  assert.equal(MapObjects.get(7194, at, null), null, "not closed yet on the click tick");
  runTicks(visit, 1);
  assert.ok(MapObjects.get(7194, at, null), "the closed drawers are back a tick later");
  assert.equal(MapObjects.get(7195, at, null), null, "the open ones are gone");
});

test("the older drawers open with sound 64 and shut with 63, as captured", () => {
  // Captured (rec 3170 at Al Kharid (3282, 3173, 0); rec 4283 at (2818, 3351, 0) and
  // (2822, 3355, 0)): drawers2 Open plays 536 and sound 64, then drawers2open; its Search is
  // "The drawers are empty."; Shut plays 535 and sound 63 at once, then drawers2 a tick later
  // (rec 3170 ticks 5648, 5649). Rec 3178 shows the same for drawers4 at (3213, 3216, 1).
  const at = new core.Location(3282, 3173, 0);
  const closed = locAt(350, 3282, 3173, 0);
  const visit = explorer([3281, 3173, 0]);
  visit.player.sendMessage = (text) => visit.ticks[visit.ticks.length - 1].push(`message ${text}`);
  assert.deepEqual(clickSwap(visit, closed, 1, 2), [[], ["anim 536", "sound 64"], []]);
  const open = MapObjects.get(351, at, null);
  assert.ok(open, "drawers2open is in place");
  visit.ticks.push([]);
  assert.deepEqual(clickSwap(visit, open, 2, 0), [["message The drawers are empty."]]);
  visit.ticks.push([]);
  assert.deepEqual(clickSwap(visit, open, 3, 0), [["anim 535", "sound 63"]]);
  assert.equal(MapObjects.get(351, at, null), open, "still open on the click tick");
  runTicks(visit, 1);
  assert.ok(MapObjects.get(350, at, null), "drawers2 is back a tick later");
});

test("opened drawers close by themselves 299 ticks after they opened (#8071)", () => {
  // rsprox 3202 (rev 232): drawers 350/351 at 3097,3277,0 open at t12049 and t13831, closed again
  // at t12348 and t14130, with nobody clicking them.
  const at = new core.Location(3097, 3277, 0);
  const closed = locAt(350, 3097, 3277, 0);
  const visit = explorer([3097, 3276, 0]);
  clickSwap(visit, closed, 1, 0);
  for (let i = 0; i < 5 && !MapObjects.get(351, at, null); i++) runTicks(visit, 1);
  assert.ok(MapObjects.get(351, at, null), "open");
  runTicks(visit, 298);
  assert.ok(MapObjects.get(351, at, null), "still open 298 ticks after");
  runTicks(visit, 1);
  assert.ok(MapObjects.get(350, at, null), "the map's drawers 299 ticks after");
  assert.equal(MapObjects.get(351, at, null), null);
});

test("a loc-swaps row's revertTicks: the mausoleum trapdoor stays open 499 ticks (#8071)", () => {
  // rsprox 365 (rev 231): trapdoor 3432/3433 open at t7515, closed at t8014.
  const swap = require("../plugins/world/data/loc-swaps.json").swaps.find((row) => row.id === 3432);
  assert.equal(swap.revertTicks, 499);
  const at = new core.Location(3422, 3485, 0);
  const closed = locAt(3432, 3422, 3485, 0);
  const visit = explorer([3422, 3484, 0]);
  clickSwap(visit, closed, 1, 0);
  for (let i = 0; i < 5 && !MapObjects.get(3433, at, null); i++) runTicks(visit, 1);
  assert.ok(MapObjects.get(3433, at, null), "open");
  runTicks(visit, 498);
  assert.ok(MapObjects.get(3433, at, null), "still open 498 ticks after");
  runTicks(visit, 1);
  assert.ok(MapObjects.get(3432, at, null), "shut 499 ticks after");
});

/** Opens `closedId` at `at`, searches and shuts the open `openId`; the ticks each click logs. */
function openSearchShut({ closedId, openId, at, from, searchOp, shutOp }) {
  const tile = new core.Location(...at);
  const closed = locAt(closedId, ...at);
  const visit = explorer(from);
  visit.player.sendMessage = (text) => visit.ticks[visit.ticks.length - 1].push(`message ${text}`);
  const opened = clickSwap(visit, closed, 1, 2);
  const open = MapObjects.get(openId, tile, null);
  assert.ok(open, `${openId} is in place`);
  assert.equal(MapObjects.get(closedId, tile, null), null, `${closedId} is gone`);
  visit.ticks.push([]);
  const searched = clickSwap(visit, open, searchOp, 0);
  visit.ticks.push([]);
  const shut = clickSwap(visit, open, shutOp, 0);
  assert.equal(MapObjects.get(openId, tile, null), open, "still open on the click tick");
  runTicks(visit, 1);
  assert.ok(MapObjects.get(closedId, tile, null), `${closedId} is back a tick later`);
  return { opened, searched, shut };
}

test("drawers1, drawers3, the Emir's Arena hospital and Seers' drawers open, are empty and shut (#8022)", () => {
  for (const [closedId, openId, at, from, searchOp, shutOp] of [
    [348, 349, [3010, 3237, 0], [3011, 3237, 0], 2, 3], // Port Sarim
    [352, 353, [2970, 3214, 1], [2970, 3213, 1], 2, 3],
    [3190, 3191, [3360, 3279, 0], [3361, 3279, 0], 2, 3],
    [25766, 25767, [2709, 3478, 0], [2710, 3478, 0], 1, 2], // the open Seers' drawers: Search op1, Shut op2
  ]) {
    const { opened, searched, shut } = openSearchShut({ closedId, openId, at, from, searchOp, shutOp });
    assert.deepEqual(opened, [[], ["anim 536", "sound 64"], []], `${closedId} Open`);
    assert.deepEqual(searched, [["message The drawers are empty."]], `${openId} Search`);
    assert.deepEqual(shut, [["anim 535", "sound 63"]], `${openId} Shut`);
  }
});

test("the drawers rec 1048 found locked stay shut (#8022)", () => {
  const locked = locAt(348, 2611, 3324, 1);
  const visit = explorer([2611, 3323, 1]);
  visit.player.sendMessage = (text) => visit.ticks[visit.ticks.length - 1].push(`message ${text}`);
  // Rec 1048: the line a tick after arriving at 2611,3323,1, which is the handler's tick.
  assert.deepEqual(clickSwap(visit, locked, 1, 3), [["message The drawers are locked."], [], [], []]);
  assert.equal(MapObjects.get(locked.getId(), locked.getLocation(), null), locked, "still closed");
  assert.equal(MapObjects.get(349, locked.getLocation(), null), null);
});

test("household cupboards open, are empty and shut, the high one with the high-cupboard animations (#8022)", () => {
  for (const [closedId, openId, at, from, openAnim, shutAnim, shutOp] of [
    [367, 370, [2766, 3196, 0], [2767, 3196, 0], 536, 535, 3], // Brimhaven
    [368, 371, [2770, 3190, 0], [2771, 3190, 0], 542, 541, 3], // Brimhaven
    [369, 372, [2698, 3404, 0], [2700, 3404, 0], 536, 535, 3], // Sorcerer's Tower: its open one has Close
  ]) {
    const { opened, searched, shut } = openSearchShut({ closedId, openId, at, from, searchOp: 2, shutOp });
    assert.deepEqual(opened, [[], [`anim ${openAnim}`, "sound 58"], []], `${closedId} Open`);
    assert.deepEqual(searched, [["message You search the cupboard but find nothing."]], `${openId} Search`);
    assert.deepEqual(shut, [[`anim ${shutAnim}`, "sound 57"]], `${openId} Shut`);
  }
});

test("Draynor's trapdoor opens as captured, into the open trapdoor Ladders climbs down", () => {
  // Captured: "You open the trapdoor." a tick after arriving, the open-chest animation and
  // sound 91 a tick later, the open trapdoor on tick 3. Its Climb-down already led to the
  // cellar (3084, 9671) through Ladders; only Open did nothing.
  const closed = locAt(6434, 3084, 3272, 0);
  const visit = explorer([3084, 3273, 0]);
  visit.player.sendMessage = (text) => visit.ticks[visit.ticks.length - 1].push(`message ${text}`);
  const event = { player: visit.player, object: closed, objectId: closed.getId(), clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, 2);
  assert.deepEqual(visit.ticks, [["message You open the trapdoor."], ["anim 536", "sound 91"], []]);
  assert.ok(MapObjects.get(6435, new core.Location(3084, 3272, 0), null), "the open trapdoor is in place");
  assert.equal(MapObjects.get(6434, new core.Location(3084, 3272, 0), null), null, "the closed one is gone");
});

test("Melzar's Maze's trapdoor answers that it only opens from below, and stays shut", () => {
  // Captured (rec 468, rev 233, ticks 6467-6468): the message a tick after arriving, nothing else.
  const trapdoor = locAt(25214, 2928, 3258, 0);
  const visit = explorer([2929, 3258, 0]);
  visit.player.sendMessage = (text) => visit.ticks[visit.ticks.length - 1].push(`message ${text}`);
  assert.deepEqual(clickSwap(visit, trapdoor, 1, 2), [["message That trapdoor can only be opened from below."], [], []]);
  assert.equal(MapObjects.get(25214, new core.Location(2928, 3258, 0), null), trapdoor, "still the closed trapdoor");
});

/** An explorer whose client varbits are kept, as a real PacketSender keeps them. */
function varbitExplorer(at) {
  const visit = explorer(at);
  const varbits = new Map();
  const sender = visit.player.getPacketSender();
  visit.player.getPacketSender = () => new Proxy(sender, {
    get: (target, key) => {
      if (key === "sendVarbit") return (id, value) => (varbits.set(id, value), target.sendVarbit(id, value));
      if (key === "getVarbit") return (id) => varbits.get(id) ?? 0;
      return target[key];
    },
  });
  return { ...visit, varbits };
}

test("Evil Dave's trapdoor opens and closes per player by its varbit, and only the open one goes down", () => {
  // Captured (rec 3212, rev 232; the user's Edgeville capture): Open sets varbit 1888
  // hundred_dave_trapdoor 0 -> 1 with synth sound 89, Close sets it back with 88, on the tick
  // the open trapdoor's Go-down plays its animation. Going down leaves it open.
  const varbit = CacheDefinitions.getVarbitId("hundred_dave_trapdoor");
  assert.equal(varbit, 1888);
  const trapdoor = locAt(12266, 3077, 3493, 0);
  const click = (visit, clickType) => {
    const event = { player: visit.player, object: trapdoor, objectId: trapdoor.getId(), clickType, handled: false };
    hooks.object(event);
    return event.handled;
  };

  const visit = varbitExplorer([3078, 3493, 0]);
  assert.equal(click(visit, 2), false, "the closed trapdoor has no Close");
  assert.equal(click(visit, 1), true);
  runTicks(visit, 2);
  assert.deepEqual(visit.ticks, [[], ["sound 89", "varbit 1888=1"], []], "Open opens it in place");
  assert.equal(visit.varbits.get(varbit), 1);
  assert.deepEqual(visit.player.getAttribute(LocTeleports._test.TOGGLED_ATTRIBUTE), { hundred_dave_trapdoor: 1 });
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY()], [3078, 3493], "Open doesn't go down");

  const closing = visit.ticks.length - 1;
  assert.equal(click(visit, 2), true);
  runTicks(visit, 2);
  assert.deepEqual(visit.ticks.slice(closing), [[], ["sound 88", "varbit 1888=0"], []], "Close closes it");
  assert.deepEqual(visit.player.getAttribute(LocTeleports._test.TOGGLED_ATTRIBUTE), { hundred_dave_trapdoor: 0 });

  click(visit, 1);
  runTicks(visit, 2);
  const down = visit.ticks.length - 1;
  assert.equal(click(visit, 1), true, "the open trapdoor's option 1 is Go-down");
  runTicks(visit, 4);
  assert.deepEqual(visit.ticks.slice(down), [[], ["anim 827"], [], ["move 3077,9893,0"], []]);
  assert.equal(visit.varbits.get(varbit), 1, "it stays open");
});

test("a toggled trapdoor is sent again at login, as live sends varbit 1888 on login", () => {
  const visit = varbitExplorer([3078, 3493, 0]);
  visit.player.setAttribute(LocTeleports._test.TOGGLED_ATTRIBUTE, { hundred_dave_trapdoor: 1 });
  hooks.login({ player: visit.player });
  assert.deepEqual(visit.ticks[0], ["varbit 1888=1"]);
});

test("a custom warp publishes a new option and takes a normal click on unnamed ground scenery", (t) => {
  const { normalizeWarp, updateWarps } = require("../plugins/world/MapWarps");
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "warp-click-"));
  const previous = process.env.AGENT_MCP_MAP_WARPS_FILE;
  process.env.AGENT_MCP_MAP_WARPS_FILE = path.join(directory, "map-warps.json");
  const player = nativeHamPlayer();
  const from = [3163, 3252, 0];
  const to = [3167, 3252, 0];
  const grass = 4735;
  const scenery = new core.GameObject(grass, new core.Location(...from), 22, 0, null);
  core.RegionManager.loadMapFiles(from[0], from[1]);
  MapObjects.add(scenery);
  const warp = normalizeWarp({ id: grass, op: 4, from, actionLabel: "Go through", destinations: [{ label: "Clearing", to }] });
  t.after(() => {
    MapObjects.remove(scenery);
    updateWarps([warp], true);
    if (previous === undefined) delete process.env.AGENT_MCP_MAP_WARPS_FILE;
    else process.env.AGENT_MCP_MAP_WARPS_FILE = previous;
    fs.rmSync(directory, { recursive: true, force: true });
  });
  assert.ok(!core.ObjectDefinition.forId(grass).getInteractions()?.some(Boolean));
  updateWarps([warp]);
  const content = [];
  player.getPacketSender().sendContentData = (_id, datasets) => content.push(...datasets);
  hooks.login({ player });
  assert.deepEqual(content, [{ key: "mapWarpActions", rows: [{ id: grass, op: 4, from, actionLabel: "Go through" }] }]);
  const execute = new ObjectActionPacketListener();
  execute.executeAction(player, grass, from[0], from[1], 0, "Go through");
  nativeTicks(player, 6);
  assert.ok(player.getLocation().equals(new core.Location(...to)));
  player.setLocation(new core.Location(...from));
  execute.executeAction(player, grass, from[0], from[1], 4);
  nativeTicks(player, 6);
  assert.ok(player.getLocation().equals(new core.Location(...to)), "numbered client packets take the same link");
});

test("Monk's Friend keeps its cave ladder; other cellar ladders of that id go where the captures show", () => {
  // The ordinary cellar ladder (17385) is placed in many cellars; Monk's Friend sent every one of
  // them to its cave exit in Ardougne.
  const entry = data.locs.find((loc) => loc.id === 17385 && loc.x === 3405 && loc.y === 9907);
  assert.deepEqual(entry?.to, [3405, 3506, 0], "the cellar under the trapdoor north of Paterdomus");
  assert.ok(!data.locs.some((loc) => loc.x === 2561 && loc.y === 9622), "the cave's own ladder stays with the quest");
});

test("status lines, level-ups, food and unreachable clicks aren't refusals; a character turning the player away is", () => {
  const noise = ["<col=ff#>Your prayers have been drained!</col>", "Congratulations, you've just advanced your Agility level. You are now level #.",
    "You eat the shark.", "It heals some health.", "I can't reach that!", "<col=ef#>You have completed your task! You killed</col> # Bloodveld"];
  assert.deepEqual(refusals(captured({ failures: noise.map((message) => [message, 1]) })), []);
  assert.deepEqual(refusals(captured({ failures: [["Goblin guard|Go away, human! We already tell you not to come in!", 1]] })), ["Goblin guard|Go away, human! We already tell you not to come in!"]);
});

test("a gate decided in loc-teleport-sync.json lets a refused loc in, for one tile or every placement of a name", () => {
  const refused = { failures: [["Monk of Zamorak|You better dress appropriately, if you want to go up there!", 4]] };
  assert.match(choose(captured({ name: "chaos_temple_ladder", x: 2939, y: 3518, ...refused }), nothing, "Ladder", { ...decisions, requirements: [] }).reason, /refused/);
  assert.deepEqual(choose(captured({ name: "chaos_temple_ladder", x: 2939, y: 3518, ...refused }), nothing, "Ladder", decisions), { take: true });
  assert.ok(requirementFor({ name: "elid_crevice_clickzone", x: 3373, y: 2906, z: 0 }, decisions), "no tile: every placement");
  for (const entry of data.locs.filter((loc) => loc.name === "elid_crevice_clickzone")) assert.equal(entry.requires?.[0]?.tied, 954, `${entry.x},${entry.y}`);
});

/** Sets every skill's level, for a total. */
function withLevels(player, level) {
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevel(skill, level, false).setCurrentLevels(skill, level, false);
}

test("the Chaos Temple ladder needs a total level of 500 and Zamorak robes worn, refusing as captured", () => {
  const object = locAt(31580, 2939, 3518, 0);
  const climb = (setup) => {
    const visit = explorer([2939, 3517, 0]);
    const said = [];
    visit.player.sendMessage = (text) => said.push(text);
    visit.player.getDialogueManager().startDialogues = (chain) => said.push([...chain.getDialogues().values()].map((line) => line.text).join(" / "));
    setup(visit.player);
    const request = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
    hooks["ladders:climb"](request);
    runTicks(visit, 2);
    return { said, at: visit.player.getLocation().getZ() };
  };
  assert.deepEqual(climb((player) => withLevels(player, 1)), { said: ["You need a skill total of 500 and a set of Zamorak robes equipped to go upstairs."], at: 0 });
  assert.deepEqual(climb((player) => withLevels(player, 30)), { said: ["You better dress appropriately, if you want to go up there!"], at: 0 });
  const robed = climb((player) => {
    withLevels(player, 30);
    player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(1035, 1)).setItem(core.Equipment.LEG_SLOT, new core.Item(1033, 1));
  });
  assert.deepEqual(robed, { said: [], at: 1 });
});

test("the Elid crevice needs a rope tied first: too steep without, and the rope stays tied", () => {
  const object = locAt(10416, 3374, 2905, 0);
  const visit = explorer([3375, 2905, 0]);
  const said = [];
  visit.player.getDialogueManager().startDialogues = (chain) => said.push([...chain.getDialogues().values()].map((line) => line.text).join(" / "));
  const climb = () => hooks.object({ player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false });
  climb();
  runTicks(visit, 5);
  assert.deepEqual([said, visit.player.getLocation().getY()], [["That looks too steep to safely climb down with just your bare hands."], 2905]);
  const rope = { player: visit.player, object, objectId: object.getId(), itemId: 954, handled: false };
  hooks.itemOnObject(rope);
  assert.equal(rope.handled, true);
  runTicks(visit, 5);
  assert.deepEqual([said.at(-1), visit.player.getLocation().getY()], ["You climb down the rope.", 9305]);
  assert.deepEqual(visit.player.getAttribute("loc-teleports:tied"), ["elid_crevice_clickzone"], "tied for every later climb");
});

test("the Lumbridge Swamp Caves dark hole needs a rope tied once, as the game's entrance", () => {
  const interactions = new Map();
  const itemOnObject = new Map();
  const listeners = new Map();
  const logins = [];
  const api = {
    core,
    persistAttribute() {},
    onObjectInteraction: (name, actions) => interactions.set(name, { ...(interactions.get(name) ?? {}), ...actions }),
    onItemOnObject: (item, object, handler) => itemOnObject.set(`${item}:${object}`, handler),
    onCustomEvent: (name, handler) => listeners.set(name, [...(listeners.get(name) ?? []), handler]),
    emitCustomEvent: (name, payload) => (listeners.get(name) ?? []).forEach((handler) => handler(payload)),
    onPlayerLogin: (handler) => logins.push(handler),
    getTaskManager: () => core.TaskManager,
    sendMultiChatboxPrompt: (player, title, ...pairs) => { ropePrompts.push({ title, pairs }); return true; },
    onObjectRoute() {},
  };
  const ropePrompts = [];
  require("../plugins/objects/Ladders.plugin").register(api);
  const Misthalin = require("../plugins/areas/Misthalin.plugin");
  Misthalin.register(api);

  const object = locAt(5947, 3169, 3172, 0);
  assert.equal(CacheDefinitions.getObject(5947).actions[0], "Climb-down");
  const landing = (x, y) => Misthalin._test.swampCavesLanding({ x, y, z: 0 });
  assert.deepEqual([landing(3169, 3171), landing(3168, 3172), landing(3170, 3172), landing(3169, 3173)], [
    { x: 3169, y: 9571, z: 0 }, { x: 3168, y: 9572, z: 0 }, { x: 3170, y: 9572, z: 0 }, { x: 3167, y: 9573, z: 0 },
  ], "the tile below the side the player used (shortest-path transports)");
  core.RegionManager.loadMapFiles(3168, 9572);
  assert.equal(core.RegionManager.blocked(new core.Location(3168, 9572, 0), null), false, "the landing is walkable");

  const visit = explorer([3168, 3172, 0]);
  const click = () => {
    const event = { player: visit.player, object, objectId: 5947, clickType: 1, location: { x: 3169, y: 3172, z: 0 }, handled: false };
    interactions.get("Dark hole")["Climb-down"](event);
    return event;
  };
  assert.equal(click().handled, true);
  runTicks(visit, 2);
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY()], [3168, 3172], "no rope: stays on the surface");
  assert.ok(visit.player.getAttribute(Misthalin._test.SWAMP_CAVE_ROPED_ATTRIBUTE) !== true);

  visit.player.getInventory().add(new core.Item(954, 1), false);
  const rope = { player: visit.player, object, objectId: 5947, itemId: 954, location: { x: 3169, y: 3172, z: 0 }, handled: false };
  assert.equal(itemOnObject.get("Rope:Dark hole")(rope), true);
  assert.equal(rope.handled, true);
  // rsprox 227/00075.txt:174556: the game asks first; No leaves the rope.
  const [asked] = ropePrompts.splice(0);
  assert.deepEqual([asked.title, asked.pairs[0], asked.pairs[2]], ["Attach a rope to the top of the hole?", "Yes.", "No."]);
  asked.pairs[3]();
  assert.ok(visit.player.getAttribute(Misthalin._test.SWAMP_CAVE_ROPED_ATTRIBUTE) !== true, "No: not tied");
  assert.equal(visit.player.getInventory().getAmount(954), 1);
  itemOnObject.get("Rope:Dark hole")(rope);
  let box = null;
  visit.player.getDialogueManager().startDialogues = (chain) => { box = [...chain.getDialogues().values()][0]; };
  ropePrompts.splice(0)[0].pairs[1]();
  assert.ok(box instanceof core.ItemStatementDialogue, "Yes: the line in an item box");
  assert.ok(JSON.stringify(box).includes("You tie the rope to the top of the hole and throw it down."));
  assert.ok(visit.ticks.flat().includes("anim 827") && visit.ticks.flat().includes("sound 1774"), JSON.stringify(visit.ticks.flat()));
  assert.equal(visit.player.getAttribute(Misthalin._test.SWAMP_CAVE_ROPED_ATTRIBUTE), true, "the rope stays tied");
  assert.equal(visit.player.getInventory().getAmount(954), 0, "the rope is used up");
  assert.ok(visit.ticks.flat().includes(`varbit ${Misthalin._test.SWAMP_CAVE_ROPED_VARBIT}=1`));

  click();
  runTicks(visit, 2);
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], [3168, 9572, 0]);
  visit.nextTick();
  logins[0]({ player: visit.player });
  assert.deepEqual(visit.ticks.at(-1), [`varbit ${Misthalin._test.SWAMP_CAVE_ROPED_VARBIT}=1`], "the varbit is restored on login");
});

test("a window that asks first: the game's question, then out on Yes, a tick after the climb", () => {
  // Captured: "Climb out of the window?" Yes./No.; the climb and sound a tick after the answer, out a tick later.
  const object = locAt(52998, 1670, 3088, 0);
  const visit = explorer([1670, 3088, 0]);
  hooks.object({ player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false });
  const prompt = prompts.pop();
  assert.deepEqual([prompt.title, prompt.options], ["Climb out of the window?", ["Yes.", "No."]]);
  prompt.pick("Yes.");
  runTicks(visit, 2);
  assert.deepEqual(visit.ticks, [[], ["anim 828", "sound 2452"], ["move 1670,3087,0"]]);
  const stay = explorer([1670, 3088, 0]);
  hooks.object({ player: stay.player, object, objectId: object.getId(), clickType: 1, handled: false });
  prompts.pop().pick("No.");
  runTicks(stay, 3);
  assert.deepEqual([stay.player.getLocation().getX(), stay.player.getLocation().getY()], [1670, 3088], "No. stays");
});

test("a ladder that asks up or down: the captured way goes there, the other is Ladders' to find", () => {
  const object = locAt(12965, 3164, 3307, 1);
  const visit = explorer([3164, 3306, 1]);
  hooks["ladders:climb"]({ player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false });
  const prompt = prompts.pop();
  assert.deepEqual([prompt.title, prompt.options], ["Climb up or down the ladder?", ["Climb Up.", "Climb Down."]]);
  prompt.pick("Climb Down.");
  assert.equal(emitted.at(-1)[0], "ladders:climbDown");
  hooks["ladders:climb"]({ player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false });
  prompts.pop().pick("Climb Up.");
  runTicks(visit, 1);
  assert.equal(visit.player.getLocation().getZ(), 2);
});


test('The White Knights Castle west stairs connect every floor to the WGS herb patch', () => {
 const stairs=data.locs.filter(e=>e.name.startsWith('fai_falador_castle_spiralstairs'));
 assert.equal(stairs.length,6);
 for(const [z,up] of [[0,true],[1,true],[2,true],[1,false],[2,false],[3,false]]){
  const e=stairs.find(e=>e.z===z&&e.option===(up?'Climb-up':'Climb-down'));assert.ok(e);
  assert.equal(e.to[2],z+(up?1:-1));
 }
});


test("Tears of Guthix northern rocks let both cave shelves cross in either direction", () => {
  const { RegionManager } = core;
  RegionManager.loadMapFiles(3240, 9524);
  for (const y of [9524, 9525]) {
    const object = locAt(6673, 3240, y, 2);
    for (const [from, to] of [[[3241, y, 2], [3239, y, 2]], [[3239, y, 2], [3241, y, 2]]]) {
      const visit = explorer(from);
      const event = { player: visit.player, object, objectId: 6673, clickType: 1, handled: false };
      hooks.object(event); assert.equal(event.handled, true); runTicks(visit, 3);
      assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], to);
      const outward = to[0] < 3240 ? -1 : 1;
      assert.equal(RegionManager.canMove(to[0], to[1], to[0] + outward, to[1], 2, 1, 1), true, 'landing is on a walkable shelf');
    }
  }
});


test("Araxyte cave reverse tunnels return to the quest nest", () => {
  const { destinationFor } = LocTeleports._test;
  const east = data.locs.find(loc => loc.id === 54272 && loc.x === 3693);
  const south = data.locs.find(loc => loc.id === 54272 && loc.x === 3681);
  const north = data.locs.find(loc => loc.id === 54273);
  assert.deepEqual(destinationFor(east, new core.Location(3696, 9839, 0)), [3689, 9837, 0]);
  assert.deepEqual(destinationFor(south, new core.Location(3684, 9822, 0)), [3677, 9822, 0]);
  assert.deepEqual(destinationFor(north, new core.Location(3680, 9849, 0)), [3680, 9842, 0]);
});

test("the Pandemonium cave's Opening exits as captured: crawl, sound and fade, then out on tick 5", () => {
  // Captured (235, 237): the same crawl and sound as the way in, the move back beside the entrance.
  const object = locAt(58093, 3041, 9397, 0);
  const visit = explorer([3042, 9399, 0]);
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, 7);
  const flat = visit.ticks.flat();
  assert.ok(flat.includes("anim 11580") && flat.includes("sound 2454") && flat.includes("open 174"));
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], [3046, 2996, 0]);
});

test("the Isle of Souls Dungeon's Opening exits as captured: crawl, sound and fade, then out on tick 4", () => {
  // Captured (local 1000195, rev 227): clicked from 2167,9308, the crawl (2796) and sound 2454 two
  // ticks after arriving with the fade, the move to 2310,2919 on tick 4: the way in's timing, back
  // onto the tile its cave is used from. The click is handled the tick after arriving, so each
  // comes one tick earlier from the click.
  assert.ok(decisions.include.sw_dungeon_exit, "taken by name");
  const object = locAt(40737, 2168, 9307, 0);
  const visit = explorer([2167, 9308, 0]);
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, 6);
  assert.deepEqual(visit.ticks.slice(0, 5), [
    [],
    ["anim 2796", "sound 2454", "open 174"],
    ["varbit 6719=2"],
    ["move 2310,2919,0"],
    ["varbit 6719=0", "open 174"],
  ]);
  const entrance = data.locs.find((loc) => loc.name === "sw_dungeon_entrance");
  assert.deepEqual(entrance.to, [2167, 9308, 0], "the exit is clicked from where the way in lands");
  assert.equal(core.RegionManager.getClipping(2310, 2919, 0, null) & 0x1200100, 0, "the landing is walkable");
});

test("the plain exits and entrances taken by name land where live OSRS does", () => {
  const cases = [
    ["wyvern_snow_cave_entrance", 10596, [3055, 9561, 0], [3056, 9562, 0]],
    ["wyvern_snow_cave_exit", 10595, [3055, 9556, 0], [3057, 9555, 0]],
    ["molch_temple_lizard_dwelling", 34402, [1292, 3657, 0], [1292, 3659, 0]],
    ["zeah_cata_exit_giants_den", 42350, [1639, 10047, 0], [1640, 10047, 0]],
    ["fossil_flora_swamp_bellshroom_return", 30671, [3655, 3751, 0], [3656, 3751, 0]],
    ["rc_zmi_dungeon_wall_crack_entrance", 29626, [3053, 5587, 0], [3052, 5587, 0]],
  ];
  for (const [name, id, at, from] of cases) {
    assert.ok(decisions.include[name], `${name} is taken by name`);
    const entry = data.locs.find((loc) => loc.name === name);
    const visit = explorer(from);
    const object = locAt(id, ...at);
    const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
    hooks.object(event);
    assert.equal(event.handled, true, name);
    runTicks(visit, entry.tick + 3);
    assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], entry.to, name);
  }
});

test("hand-added gates are decisions, so a sync keeps them", () => {
  for (const entry of data.locs.filter((loc) => loc.requires || loc.mesbox)) {
    const gate = requirementFor(entry, decisions);
    assert.deepEqual(entry.requires, gate?.requires, `${entry.name} ${entry.x},${entry.y}`);
  }
});

// Wiki (Prifddinas): "All methods of entering the city require completion of Song of the Elves"; (Dorgesh-Kaan): "It
// can only be accessed after completion of the Death to the Dorgeshuun quest". The gates moved anyone in.
test("the Prifddinas gates and Dorgesh-Kaan's doors need their quests done", () => {
  for (const [name, key, from] of [
    ["prif_wall_gate_left", "song_of_the_elves", [2181, 3329, 0]],
    ["dorgesh_city_entrance_left", "death_to_the_dorgeshuun", [3317, 9600, 0]],
  ]) {
    const entry = data.locs.find((loc) => loc.name === name);
    assert.deepEqual(entry.requires?.map((r) => r.quest), [key], `${name} asks for ${key}`);
    const object = locAt(entry.id, entry.x, entry.y, entry.z);
    const visit = explorer(from);
    const messages = [];
    visit.player.sendMessage = (message) => messages.push(message);
    const click = () => {
      const event = { player: visit.player, object, objectId: object.getId(), clickType: entry.op, handled: false };
      hooks.object(event);
      assert.equal(event.handled, true);
    };
    click();
    runTicks(visit, 4);
    assert.deepEqual(messages, [entry.requires[0].refuse.message], `${name}: refused without ${key}`);
    assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY()], from.slice(0, 2), `${name}: not moved`);
    questsDone.add(key);
    click();
    runTicks(visit, 4);
    const at = visit.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], entry.to, `${name}: in after ${key}`);
    questsDone.delete(key);
  }
});

test("the Ancient Pyramid's southern tunnel needs Desert Treasure I completed", () => {
  const entry = data.locs.find((loc) => loc.name === "desert_trasure_back_door_skew");
  assert.deepEqual([entry.id, entry.x, entry.y, entry.z, entry.to], [6481, 3233, 2888, 0, [3233, 9312, 0]]);
  assert.deepEqual(entry.requires?.map((r) => r.quest), ["desert_treasure_i"]);
  const object = locAt(entry.id, entry.x, entry.y, entry.z);
  const visit = explorer([3233, 2889, 0]);
  const messages = [];
  visit.player.sendMessage = (message) => messages.push(message);
  const click = () => {
    const event = { player: visit.player, object, objectId: object.getId(), clickType: entry.op, handled: false };
    hooks.object(event);
    assert.equal(event.handled, true);
  };
  click();
  runTicks(visit, 3);
  assert.deepEqual(messages, ["This passage doesn't seem to lead anywhere..."]);
  assert.deepEqual(visit.ticks.flat(), [], "a refusal plays nothing");
  assert.deepEqual([visit.player.getLocation().getX(), visit.player.getLocation().getY(), visit.player.getLocation().getZ()], [3233, 2889, 0]);
  questsDone.add("desert_treasure_i");
  try {
    click();
    runTicks(visit, 3);
    const at = visit.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], entry.to);
  } finally {
    questsDone.delete("desert_treasure_i");
  }
});

test("the Trahaearn mine cave entrance in Prifddinas leads in and its steps lead back out (#3823)", () => {
  const where = (visit) => { const at = visit.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
  const enter = data.locs.find((loc) => loc.name === "prif_mine_entrance");
  const exit = data.locs.find((loc) => loc.name === "prif_mine_exit");
  const cave = locAt(36556, 3269, 6047, 0);
  assert.equal(CacheDefinitions.getObject(36556).actions[0], "Enter");
  const inside = explorer([3271, 6051, 0]);
  const request = { player: inside.player, object: cave, objectId: 36556, clickType: 1, handled: false };
  hooks.object(request);
  assert.equal(request.handled, true, "the cave entrance takes the click");
  runTicks(inside, enter.tick + 3);
  assert.deepEqual(where(inside), enter.to);

  const steps = locAt(36215, 3301, 12455, 0);
  assert.equal(CacheDefinitions.getObject(36215).actions[0], "Exit");
  const out = explorer([3302, 12454, 0]);
  const leave = { player: out.player, object: steps, objectId: 36215, clickType: 1, handled: false };
  hooks.object(leave);
  assert.equal(leave.handled, true, "the steps take the click");
  runTicks(out, exit.tick + 3);
  assert.deepEqual(where(out), exit.to);
});

test("the Mos Le'Harmless cave: Cavey Davey's warning, its toggle, and the way in and out (#4091)", () => {
  const where = (visit) => { const at = visit.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
  const cave = locAt(3650, 3748, 2973, 0);
  assert.deepEqual(CacheDefinitions.getObject(3650).actions.slice(0, 2), ["Enter", "Toggle-warning"]);
  const warningVarbit = CacheDefinitions.getVarbitId("cave_horror_warning");
  assert.equal(warningVarbit, 4331);
  /** An explorer whose warning varbit is kept, and whose conversations are collected. */
  const visitor = (at) => {
    const visit = explorer(at);
    const sender = visit.player.getPacketSender();
    const varbits = new Map();
    const kept = new Proxy(sender, {
      get: (target, key) => {
        if (key === "getVarbit") return (id) => varbits.get(id) ?? 0;
        if (key === "sendVarbit") return (id, value) => (varbits.set(id, value), target.sendVarbit(id, value), kept);
        return target[key];
      },
    });
    visit.player.getPacketSender = () => kept;
    visit.said = [];
    visit.player.getDialogueManager().startDialogues = (chain) => visit.said.push([...chain.getDialogues().values()]);
    return visit;
  };
  const click = (visit, object, clickType) => {
    const request = { player: visit.player, object, objectId: object.getId(), clickType, handled: false };
    hooks.object(request);
    return request.handled;
  };

  // Captured (4066): the warning plays before anything moves, and ends on the question.
  const wary = visitor([3749, 2973, 0]);
  assert.equal(click(wary, cave, 1), true, "the cave entrance takes the click");
  const lines = wary.said.pop();
  assert.equal(lines[0].text, "Be ye mad? There be Horrors in this cave!");
  assert.equal(lines[0].getNpcId(), 1052);
  assert.equal(lines.length, 16, "fifteen captured lines, then the question");
  runTicks(wary, 3);
  assert.deepEqual(where(wary), [3749, 2973, 0], "nobody goes in while Davey talks");
  lines.at(-1).action.execute();
  const proceed = prompts.pop();
  assert.deepEqual([proceed.title, proceed.options], ["Do you still want to proceed?",
    ["Yes, I am not afraid to be killed in nasty ways.", "No, I think I need to go get one of these Icon things."]]);
  proceed.pick("No, I think I need to go get one of these Icon things.");
  runTicks(wary, 3);
  assert.deepEqual(where(wary), [3749, 2973, 0], "No stays outside");
  click(wary, cave, 1);
  wary.said.pop().at(-1).action.execute();
  prompts.pop().pick("Yes, I am not afraid to be killed in nasty ways.");
  runTicks(wary, 2);
  assert.deepEqual(where(wary), [3748, 9373, 0], "Yes goes in");

  // Captured (1846, 4066): Toggle-warning asks "Disable warnings?", and after Yes. Enter goes straight in.
  const bold = visitor([3749, 2973, 0]);
  assert.equal(click(bold, cave, 2), true, "Toggle-warning takes the click");
  const disable = prompts.pop();
  assert.deepEqual([disable.title, disable.options], ["Disable warnings?", ["Yes.", "No."]]);
  disable.pick("No.");
  assert.equal(bold.player.getPacketSender().getVarbit(warningVarbit), 0, "No. leaves the warning on");
  click(bold, cave, 2);
  prompts.pop().pick("Yes.");
  assert.equal(bold.player.getPacketSender().getVarbit(warningVarbit), 1);
  // A login starts with every varbit clear; the saved choice sends it again.
  bold.player.getPacketSender().sendVarbit(warningVarbit, 0);
  hooks.login({ player: bold.player });
  assert.equal(bold.player.getPacketSender().getVarbit(warningVarbit), 1, "the choice outlasts a login");
  click(bold, cave, 1);
  assert.equal(bold.said.length, 0, "no warning once it is off");
  runTicks(bold, 2);
  assert.deepEqual(where(bold), [3748, 9373, 0], "in on the captured tick (1638)");
  click(bold, cave, 2);
  const enable = prompts.pop();
  assert.equal(enable.title, "Enable warnings?");
  enable.pick("Yes.");
  assert.equal(bold.player.getPacketSender().getVarbit(warningVarbit), 0);

  // Both halves of the way out lead to the tile beside the entrance (1638 for the north half).
  for (const [id, y, from] of [[6702, 9374, [3748, 9374, 0]], [5553, 9373, [3748, 9373, 0]]]) {
    const exit = locAt(id, 3749, y, 0);
    assert.equal(CacheDefinitions.getObject(id).actions[0], "Exit");
    const leaving = visitor(from);
    assert.equal(click(leaving, exit, 1), true, `exit ${id} takes the click`);
    runTicks(leaving, 2);
    assert.deepEqual(where(leaving), [3749, 2973, 0]);
  }
});

test("loc-swaps:states names an open drawer's closed state for its Search only", () => {
  // Opening drawers swaps the loc for everyone; the clue rows list only the closed id.
  for (const [open, closed, searchOp, closeOp] of [[7195, 7194, 1, 2], [351, 350, 2, 3], [5619, 5618, 2, 3], [7443, 7442, 1, 2], [23967, 23966, 1, 2]]) {
    const search = { objectId: open, clickType: searchOp, states: [open] };
    hooks["loc-swaps:states"](search);
    assert.deepEqual(search.states, [open, closed], `${open} Search`);
    const close = { objectId: open, clickType: closeOp, states: [open] };
    hooks["loc-swaps:states"](close);
    assert.deepEqual(close.states, [open], `${open} Close still closes the drawers`);
  }
  const closed = { objectId: 7194, clickType: 1, states: [7194] };
  hooks["loc-swaps:states"](closed);
  assert.deepEqual(closed.states, [7194]);
  const other = { objectId: 1, clickType: 1, states: [1] };
  hooks["loc-swaps:states"](other);
  assert.deepEqual(other.states, [1]);
});

test("the Crypt of Tonali lifts play their sound with delay 48 and fade back in two ticks after the move", () => {
  // Captured (233/03234.txt ticks 248-254 and 299-305, 232/03128.txt 4024-4028): synth_sound 9766 / 9764 delay=48 and
  // the fade out, the minimap off a tick later, the move a tick after that, the fade back in two ticks after the move
  // and the overlay closed two ticks on.
  for (const [id, x, y, z, from, sound, to] of [
    [CacheDefinitions.getLocId("vmq4_crypt_lift_surface"), 1310, 3103, 0, [1310, 3104, 0], 9766, "move 1311,9430,2"],
    [CacheDefinitions.getLocId("vmq4_crypt_lift"), 1311, 9428, 2, [1311, 9429, 2], 9764, "move 1311,3102,0"],
  ]) {
    const object = locAt(id, x, y, z);
    const visit = varbitExplorer(from);
    visit.player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId("vmq4_lift_activated"), 1);
    visit.ticks.length = 0;
    visit.nextTick();
    const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
    hooks.object(event);
    assert.equal(event.handled, true);
    const blocked = [visit.player.getMovementQueue().isMovementBlocked()];
    for (let i = 0; i < 8; i++) {
      runTicks(visit, 1);
      blocked.push(visit.player.getMovementQueue().isMovementBlocked());
    }
    // Free to walk a tick after the fade back in (233/03234.txt: fade in 303, the first run step 304), before the
    // overlay closes.
    const at0 = (entry) => visit.ticks.findIndex((tick) => tick.includes(entry));
    const fadeIn = at0("varbit 6719=0");
    // blocked[n]: after tick n's tasks.
    assert.ok(blocked.slice(0, fadeIn + 1).every(Boolean), "held from the click through the fade back in");
    assert.equal(blocked[fadeIn + 1], false, "free on the tick after it, while the overlay is still open");
    assert.equal(at0("close overlay"), fadeIn + 2);
    assert.deepEqual(visit.ticks.filter((tick) => tick.length), [
      [`sound ${sound} delay 48`, "open 174"],
      ["varbit 6719=2"],
      [to],
      ["varbit 6719=0", "open 174"],
      ["close overlay"],
    ]);
    const at = (entry) => visit.ticks.findIndex((tick) => tick.includes(entry));
    assert.equal(at(to) - at("varbit 6719=2"), 1, "the move a tick after the minimap goes off");
    assert.equal(at("varbit 6719=0") - at(to), 2, "the fade back in two ticks after the move");
    assert.equal(at("close overlay") - at("varbit 6719=0"), 2);
  }
});

test("a house robbery's window asks before the warning whistle and goes straight out after it (rsprox 1102, 1104, 1105)", () => {
  const HouseRobbery = require("../plugins/skills/thieving/HouseRobbery.Thieving");
  const object = locAt(52998, 1670, 3088, 0);
  const visit = explorer([1670, 3088, 0]);
  prompts.length = 0;
  const event = { player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  assert.deepEqual(prompts.map((prompt) => prompt.title), ["Climb out of the window?"]);
  // Warned: the content's "loc-teleports:ask" answer skips the question.
  HouseRobbery._test.visits.set(visit.player, { house: { key: "lavinia" }, warned: true, stolen: 0 });
  prompts.length = 0;
  hooks.object({ player: visit.player, object, objectId: object.getId(), clickType: 1, handled: false });
  runTicks(visit, 6);
  assert.deepEqual(prompts, []);
  assert.ok(visit.ticks.flat().includes("move 1670,3087,0"), JSON.stringify(visit.ticks));
  assert.equal(HouseRobbery._test.visits.has(visit.player), false, "out of the window: the visit is over");
});

// The 2026-11-15 run (docs/loc-teleports.md): locs that did nothing in tsps, or that Ladders sent
// to the wrong tile, from the tile each capture clicked from to where live OSRS put the player.
const NOVEMBER_RUN = [
  ["burgh_ivandis_tomb_exit", [3492, 9862, 0], [3513, 9811, 0]],
  ["dagannoth_ladder_base_ext2", [2545, 10143, 0], [2544, 3741, 0], 2],
  ["dagexp_entrance_ladder", [1799, 4406, 3], [2545, 10143, 0]],
  ["enakh_temple_ladderup", [3079, 9305, 0], [3079, 9307, 1]],
  ["ikov_darkstairs", [2640, 9765, 0], [2649, 9805, 0]],
  ["ikov_darkstairsdown", [2649, 9805, 0], [2641, 9764, 0]],
  ["ladder_from_cellar", [2572, 9632, 0], [2572, 3232, 0]],
  ["last_light_spiralstairs_base", [2863, 2324, 0], [2863, 2327, 1]],
  ["lovaquest_spiral_stairs", [1385, 3824, 0], [1387, 3826, 1]],
  ["lovaquest_spiral_stairs_top", [1386, 3826, 1], [1386, 3823, 0]],
  ["mcannonladder", [2571, 3443, 1], [2569, 3443, 2]],
  ["mm2_maze_exit_hole", [2508, 9159, 1], [2316, 9159, 1]],
  ["mm2_maze_exit_rope", [2316, 9160, 1], [2508, 9160, 1]],
  ["rantzogrecaveentrance", [2629, 2997, 0], [2647, 9378, 0]],
  ["rantzogrecaveexitl", [2647, 9378, 0], [2629, 2997, 0]],
  ["slayer_cave_exit_left", [2429, 9825, 0], [2430, 3424, 0]],
  ["sos_fam_rope_up", [2041, 5208, 0], [2042, 5245, 0]],
  ["trollromance_piste_exit_tunnel_exit", [2795, 3719, 0], [2799, 10134, 0]],
];

test("the 2026-11-15 run's locs land where the captures show, from the tile each was clicked from", () => {
  for (const [name, from, to, op = null] of NOVEMBER_RUN) {
    const entries = data.locs.filter((loc) => loc.name === name && (op === null || loc.op === op) && Math.abs(loc.x - from[0]) <= 3 && Math.abs(loc.y - from[1]) <= 3 && loc.z === from[2]);
    assert.equal(entries.length, 1, `${name}: one entry by the click tile`);
    const [entry] = entries;
    const object = locAt(entry.id, entry.x, entry.y, entry.z);
    const visit = explorer(from);
    const request = { player: visit.player, object, objectId: entry.id, clickType: entry.op, handled: false };
    hooks.object(request);
    if (!request.handled) hooks["ladders:climb"](request);
    assert.equal(request.handled, true, `${name} is taken`);
    runTicks(visit, entry.tick + 2);
    const at = visit.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], to, name);
  }
  // Both Slayer cave tunnels crawl to tightrope 2495 (rev 242 captures name the sound:
  // "id=tightrope (2495)"; local 1002067 tick 34936).
  for (const name of ["slayer_cave_exit_left", "slayer_cave_exit_right"]) {
    assert.equal(data.locs.find((loc) => loc.name === name).sound, 2495, name);
  }
});

test("all three Taverley Dungeon caves crawl into the Key Master's hall with the squeeze message (#7463)", () => {
  for (const [id, y] of [[26567, 9846], [26569, 9847], [26568, 9848]]) {
    const entry = data.locs.find((loc) => loc.id === id);
    assert.ok(entry, `cave ${id} has an entry`);
    assert.deepEqual([entry.x, entry.y, entry.z], [2874, y, 0], `cave ${id}`);
    const visit = explorer([2873, y, 0]);
    const said = [];
    const sender = visit.player.getPacketSender();
    visit.player.getPacketSender = () => new Proxy(sender, {
      get: (target, key) => key === "sendTypedMessage" ? (_type, text) => (said.push([visit.ticks.length - 1, String(text)]), target) : target[key],
    });
    const request = { player: visit.player, object: locAt(id, 2874, y, 0), objectId: id, clickType: 1, handled: false };
    hooks.object(request);
    assert.equal(request.handled, true, `cave ${id} is taken`);
    runTicks(visit, entry.tick + 2);
    const at = visit.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], [1310, 1237, 0], `cave ${id}`);
    // Recorded (rsprox 1702, 3250, local 1000286): crawl, squeeze line and fade on one tick, the move two ticks later.
    const tickOf = (line) => visit.ticks.findIndex((entries) => entries.includes(line));
    const crawl = tickOf("anim 2796");
    assert.ok(crawl >= 0, `cave ${id} plays the crawl`);
    assert.equal(tickOf("move 1310,1237,0") - crawl, 2, `cave ${id}: move two ticks after the crawl`);
    assert.deepEqual(said, [[crawl, "You squeeze carefully through the narrow passage."]], `cave ${id}: the line with the crawl`);
  }
});

test("one-way captures and a quest's own staircase are skipped, so no entry strands a player", () => {
  const skipped = [
    ["viking_warrior_ladder", "Ladder", /strand/],
    ["ardougne_prison_entry", "Staircase", /Song of the Elves/],
  ];
  for (const [name, display, why] of skipped) {
    assert.match(choose(captured({ name }), nothing, display, decisions).reason, why, name);
    assert.equal(data.locs.some((loc) => loc.name === name), false, `${name} has no entry`);
  }
  // The metal dragons' crevice is captured one way too; its entries were added by hand, both ways, with its guard.
  const crevice = "brimhaven_slayer_dragon_tunnel";
  assert.match(choose(captured({ name: crevice }), nothing, "Crevice", decisions).reason, /by hand both ways/);
  assert.deepEqual(data.locs.filter((loc) => loc.name === crevice).map((loc) => [loc.x, loc.to]),
    [[2685, [2697, 9436, 0]], [2696, [2684, 9436, 0]]]);
});

test("a dialogue decided for one option doesn't ask on the loc's other options", () => {
  const { dialogueFor } = require("../scripts/loc-teleport-matching.cjs");
  const ladder = { name: "dagannoth_ladder_base_ext2", x: 2546, y: 10143, z: 0 };
  assert.ok(dialogueFor({ ...ladder, op: 1 }, decisions), "Climb asks up or down");
  assert.equal(dialogueFor({ ...ladder, op: 2 }, decisions), null, "Climb-up goes up without asking");
  const climbUp = data.locs.find((loc) => loc.name === ladder.name && loc.op === 2);
  assert.equal(climbUp.ask, undefined);
  assert.deepEqual(climbUp.to, [2544, 3741, 0]);
});

test("the Waterbirth cave entrance shows warning screen 1 first, and Yes goes in on its click (rsprox 86, 91, 1768, local 1000243)", () => {
  const attachScreens = require("../plugins/world/warningscreens/Screens.WarningScreens");
  const screenClicks = [];
  const screensApi = PluginManager.createApi("WaterbirthWarningScreens");
  attachScreens({
    persistAttribute() {},
    onCustomEvent: (name, handler) => screensApi.onCustomEvent(name, handler),
    onInterfaceActionClick: (handler) => screenClicks.push(handler),
    onPlayerLogin() {},
  });
  const where = (visit) => { const at = visit.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
  const cave = locAt(8929, 2519, 3738, 0);
  assert.equal(CacheDefinitions.getObject(8929).actions[0], "Enter");
  assert.equal(CacheDefinitions.getVarbitId("cws_warning_1"), 3851);
  const entrant = () => {
    const visit = explorer([2523, 3739, 0]);
    visit.opened = [];
    const sender = visit.player.getPacketSender();
    const watched = new Proxy(sender, {
      get: (target, key) => (key === "sendInterface" ? (id) => (visit.opened.push(id), watched) : target[key]),
    });
    visit.player.getPacketSender = () => watched;
    return visit;
  };
  const enter = (visit) => {
    const request = { player: visit.player, object: cave, objectId: 8929, clickType: 1, handled: false };
    hooks.object(request);
    return request.handled;
  };
  const answer = (visit, childId) => screenClicks.forEach((handler) => handler({ player: visit.player, groupId: 574, childId }));

  // Captured: the screen (574) opens on the arrival's handler tick and nothing moves until Yes.
  const wary = entrant();
  assert.equal(enter(wary), true, "the cave entrance takes the click");
  assert.deepEqual(wary.opened, [574], "cws_warning_1 opens");
  assert.equal(wary.player.getAttribute("warning-screens:warning-1"), 1, "the showing is counted (0->1)");
  runTicks(wary, 4);
  assert.deepEqual(where(wary), [2523, 3739, 0], "nobody goes in while the warning is open");
  answer(wary, 18);
  runTicks(wary, 4);
  assert.deepEqual(where(wary), [2523, 3739, 0], "No stays outside");
  enter(wary);
  assert.equal(wary.player.getAttribute("warning-screens:warning-1"), 2, "1->2, as captured");
  answer(wary, 17);
  assert.deepEqual(where(wary), [2442, 10146, 0], "Yes goes in on its own tick (91, 1000243)");

  // Turned off (7, from the screen's checkbox or the Doomsayer): Enter goes straight in on the entry's tick.
  const bold = entrant();
  bold.player.setAttribute("warning-screens:warning-1", 7);
  enter(bold);
  assert.deepEqual(bold.opened, [], "no screen once it is off");
  assert.deepEqual(where(bold), [2523, 3739, 0]);
  // Tick 2 from arriving is a tick after the click, which is handled the tick after arriving.
  runTicks(bold, 1);
  assert.deepEqual(where(bold), [2442, 10146, 0], "in on the captured tick");
  assert.equal(data.locs.filter((loc) => loc.warningScreen !== undefined).every((loc) => Number.isInteger(loc.warningScreen)), true);
});

test("the Wizards' Guild Sorcerer's Tower Portal says both spam lines and teleports on the tick after arriving (local 1001616)", () => {
  // Captured (rev 241, ticks 362-364): the player arrives beside the west portal on the top floor, and on
  // the next tick gets "You enter the magic portal..." and "You teleport to the Sorcerer's Tower." (spam)
  // and lands at (2703, 3406, 0), with no animation, sound or fade. The click is handled on that tick.
  assert.equal(CacheDefinitions.getObject(2158).actions[0], "Enter");
  const portal = locAt(2158, 2585, 3087, 2);
  const visit = explorer([2586, 3087, 2]);
  const lines = [];
  const sender = visit.player.getPacketSender();
  const watched = new Proxy(sender, {
    get: (target, key) => (key === "sendTypedMessage" ? (type, text) => (lines.push([type, text, visit.ticks.length - 1]), watched) : target[key]),
  });
  visit.player.getPacketSender = () => watched;
  const event = { player: visit.player, object: portal, objectId: 2158, clickType: 1, handled: false };
  hooks.object(event);
  assert.equal(event.handled, true);
  runTicks(visit, 2);
  assert.deepEqual(visit.ticks, [["move 2703,3406,0"], [], []], "on the click's own tick, nothing played first");
  assert.deepEqual(lines, [
    [core.ChatType.SPAM, "You enter the magic portal...", 0],
    [core.ChatType.SPAM, "You teleport to the Sorcerer's Tower.", 0],
  ]);
  const at = visit.player.getLocation();
  assert.equal(core.RegionManager.getClipping(at.getX(), at.getY(), at.getZ(), null) & 0x1200100, 0, "the landing is walkable");
});

test("The Burrow's Exit Cave leads back out beside its entrance (#7785)", () => {
  const enter = data.locs.find((loc) => loc.name === "hg_cave_entrance");
  const exit = data.locs.find((loc) => loc.name === "hg_cave_exit");
  assert.ok(locAt(enter.id, 1534, 3049, 0) && locAt(51760, 1536, 9445, 0), "both locs are placed where the entries say");
  const visit = explorer([1538, 9446, 0]);
  const cave = locAt(exit.id, exit.x, exit.y, exit.z);
  const request = { player: visit.player, object: cave, objectId: cave.getId(), clickType: 1, handled: false };
  hooks["ladders:climb"](request);
  assert.equal(request.handled, true);
  runTicks(visit, 8);
  const at = visit.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [1533, 3051, 0]);
  assert.equal(core.RegionManager.getClipping(1533, 3051, 0, null) & 0x1200100, 0, "walkable");
});

test("the stairs of the Shayzien Prison lead down to its cells and back up (rsprox.com 9405d683, ticks 12561-12565 and 12727-12730)", () => {
  const ways = [
    { name: "akd_prison_entry", option: "Climb-down", at: [1464, 3568, 0], from: [1466, 3569, 0], to: [1444, 9960, 0] },
    { name: "akd_prison_exit", option: "Climb-up", at: [1445, 9960, 0], from: [1444, 9960, 0], to: [1466, 3568, 0] },
  ];
  for (const way of ways) {
    const id = CacheDefinitions.getLocId(way.name);
    const object = locAt(id, ...way.at);
    assert.ok(object, `${way.name} is placed at ${way.at}`);
    assert.equal(CacheDefinitions.getObject(id).actions[0], way.option);
    assert.equal(core.RegionManager.getClipping(...way.to, null) & 0x1200100, 0, `${way.to} is walkable`);
    const visit = explorer(way.from);
    const request = { player: visit.player, object, objectId: id, clickType: 1, handled: false };
    hooks.object(request);
    if (!request.handled) hooks["ladders:climb"](request);
    assert.equal(request.handled, true, `${way.name} is handled`);
    runTicks(visit, 6);
    const at = visit.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], way.to, way.name);
  }
});
