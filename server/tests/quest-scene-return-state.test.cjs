// Run after `yarn build`: node --test tests/quest-scene-return-state.test.cjs
//
// What a quest scene leaves behind (#2640). Real Player, PlayerSession and ClientConnection, the real plugins, the real map and real
// packets: the scene is started with inventory_use_on (a talk click if that starts nothing) and played with dialogue_continue
// packets, the tablet is broken with inventory_action and the door opened with object_option. Each tick runs in the order of
// World.process: tasks, the player's packets, area, movement, the session's flush. No client ran.
//
// Two scenes of the same area class, Romeo and Juliet's potion scene (a copied map of Juliet's house) and Goblin Diplomacy's
// dressing room, and for each:
// - every varp, varbit, client script, interface mount, camera, hidden/display-state, player-option, mode and minimap packet the
//   scene sent has an undo (the quest's own stage and journal varbits, sent in bulk, are progress and not counted);
// - no sub-interface the player did not have before the scene is still mounted (the fade overlay, interface 174 on 161:1);
// - the map is rebuilt for the way out, a Varrock teleport tablet works and a door click sends what it sent before the scene.
// Daddy’s Home additionally checks its recorded rooms (three copies), bystander map and exit/recovery paths.
// A fade in that closes its overlay must not close something else mounted on 161:1 in the meantime (LocTeleports, ferries,
// minecarts and many more share it): the last test mounts another interface there right after the scene's fade in.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { before, after, mock, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const OP = { LOC_ADD_CHANGE: 134, LOC_DEL: 135, REBUILD_NORMAL: 141, REBUILD_REGION: 140 };
const OVERLAY_UID = (161 << 16) | 1;
const FADE_GROUP = 174;
const OTHER_GROUP = 9999; // nothing opens this group, so no plugin reacts to its mount
const VARROCK_SQUARE = [3213, 3424];
const SCENES = {
  juliet: { start: [3158, 3426, 1], key: "romeo_and_juliet", stage: 50, npc: "JULIET", item: "CADAVA_POTION", at: [3157, 3426, 1] },
  goblin: { start: [2957, 3512, 0], key: "goblin_diplomacy", stage: 1, npc: "GENERAL_BENTNOZE", item: "ORANGE_GOBLIN_MAIL", at: [2958, 3512, 0] },
};

const noticeboardSave = path.resolve(__dirname, "../data/saves/shooting-stars.json");
const noticeboardWrites = []; // this process's own: another test file may write the save meanwhile
let core;
let I;
let next = 1700; // the player list gives each test player its index; this only seeds the name

before(async () => {
  const writeFileSync = fs.writeFileSync;
  mock.method(fs, "writeFileSync", (file, ...rest) => {
    if (path.resolve(String(file)) === noticeboardSave) noticeboardWrites.push(String(rest[0]));
    return writeFileSync(file, ...rest);
  });
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  // This suite advances global tasks far enough for the star scheduler to land.
  // Reuse the noticeboard's existing in-memory test lifecycle before scheduling;
  // fixture ticks must not create a world save inside the sealed source tree.
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  assert.equal(core.WorldDefinition.isMembersWorld(), true, "native Watchtower fixture uses an actual members world");
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const scene of Object.values(SCENES)) core.RegionManager.loadMapFiles(scene.start[0], scene.start[1]);
  core.RegionManager.loadMapFiles(3240, 3395);
  core.RegionManager.loadMapFiles(...VARROCK_SQUARE);
  for (const at of [[2500, 3020], [2540, 3060], [2520, 9435], [2580, 9437], [2549, 3116], [2585, 3108]]) {
    core.RegionManager.loadMapFiles(...at);
  }
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  assert.deepEqual(noticeboardWrites, [], "native scene ticks never create or change the world noticeboard save");
});

function actor(t, scene) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player); // without it flushClient returns at once and no map or loc packet is ever sent
  player.setUsername("scene" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  assert.notEqual(player.getLongUsername(), 0n, "native fixture has a real login identity");
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...scene.start));
  player.needsPlacement = false;
  // Object spawns and removals are sent through World.forEachNetworkPlayer; the list registers the player and gives it its index.
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const connection = new ClientConnection(channel);
  connection.player = player;
  // The side tabs a logged-in player has up. The login gameframe mounts them as raw packets the sender does not track, so
  // they are mounted here, before any baseline: a scene that closes and reopens them leaves them as they were.
  player.getPacketSender().sendTabInterface(0, 593).sendTabInterface(6, player.getSpellbook().getInterfaceId());
  for (const [slot, group] of [[77, 320], [78, 629], [79, 149], [80, 387], [81, 541], [87, 116], [88, 216]]) player.getPacketSender().sendTabInterface(slot, group);
  const f = { t, player, connection, scene, packets: [], tick: 0 };
  const send = session.sendClientPacket.bind(session);
  t.mock.method(session, "sendClientPacket", (frame) => {
    f.packets.push({ tick: f.tick, op: frame[0], frame });
    return send(frame);
  });
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return f;
}

function tick(f) {
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  // World updates visibility after tasks/movement and before the session flush.
  // Explicit quest overhead actors use this real list, not mere registration.
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const quest = (key) => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === key);

// #4412: real cache objects and ordinary packets; quest/inventory/NPC positions are
// seeded checkpoints. These tests do not run a client or a natural full quest.
const WATCHTOWER_WIZARD = { start: [2548, 3116, 2] };
const WATCHTOWER_GUARD = { start: [2506, 3035, 0] };
const xyz = player => { const p = player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
const items = player => player.getInventory().getItems().map(i => [i.getId(), i.getAmount()]);
function watchtowerLocs(id) {
  const out = [];
  for (const objects of core.MapObjects.mapObjects.values()) for (const object of objects) {
    const p = object.getLocation();
    if (object.getId() === id && p.getX() >= 2450 && p.getX() <= 2650 &&
      ((p.getY() >= 2950 && p.getY() <= 3150) || (p.getY() >= 9380 && p.getY() <= 9480))) out.push(object);
  }
  return out;
}
async function operateWatchtowerLoc(f, object, expected) {
  const p = object.getLocation();
  const definition = core.ObjectDefinition.forId(object.getId());
  const actions = definition.getInteractions?.() ?? definition.getActions();
  assert.ok(actions[0], `cache object ${object.getId()} has its first operation`);
  observeWatchtowerInputs(f);
  let width = definition.getSizeX(), height = definition.getSizeY();
  if (object.getFace() & 1) [width, height] = [height, width];
  // Use the actual rotated footprint: +/-1 can be inside a 4x2 cave. Try only
  // outside perimeter tiles, stopping at the FIRST delivered ordinary operation.
  // An observed wrong result fails immediately, never retries until green.
  const perimeter = [];
  for (let x = 0; x < width; x++) perimeter.push([x, -1], [x, height]);
  for (let y = 0; y < height; y++) perimeter.push([-1, y], [width, y]);
  for (const [dx, dy] of perimeter) {
    f.player.moveTo(new core.Location(p.getX() + dx, p.getY() + dy, p.getZ()));
    ticks(f, 2);
    const before = f.watchtowerObjectOps.length;
    await f.connection.dispatch([{ type: "object_option", id: object.getId(), x: p.getX(), y: p.getY(), clickType: 1 }]);
    ticks(f, 12);
    if (f.watchtowerObjectOps.length > before) {
      assert.equal(f.watchtowerObjectOps.at(-1).id, object.getId(), "ordinary packet resolves the actual cache target");
      if (expected) assert.deepEqual(xyz(f.player), expected, `ordinary object ${object.getId()} reaches its supported destination`);
      return;
    }
  }
  assert.fail(`ordinary object was not operated: ${JSON.stringify({ id: object.getId(), at: [p.getX(), p.getY(), p.getZ()], width, height, actor: xyz(f.player), messages: f.watchtowerMessages.slice(-6) })}`);
}
function observeWatchtowerInputs(f) {
  if (f.watchtowerObjectOps) return;
  f.watchtowerObjectOps = [];
  f.watchtowerItemOps = [];
  f.watchtowerMessages = [];
  const send = f.player.sendMessage;
  f.t.mock.method(f.player, "sendMessage", function (message) {
    f.watchtowerMessages.push(String(message));
    return send.call(this, message);
  });
  const objectOp = PM.emitObjectInteraction;
  f.t.mock.method(PM, "emitObjectInteraction", function (event) {
    const result = objectOp.call(this, event);
    if (event.player === f.player) f.watchtowerObjectOps.push({ id: event.objectId, option: event.option, handled: event.handled });
    return result;
  });
  const itemOp = PM.emitItemOnNpc;
  f.t.mock.method(PM, "emitItemOnNpc", function (event) {
    const result = itemOp.call(this, event);
    if (event.player === f.player) f.watchtowerItemOps.push({ item: event.itemId, npc: event.npcId, handled: event.handled });
    return result;
  });
}

test("Watchtower: four mapless entries follow different surface caves without light, conserving items, XP and quest state", async t => {
  const f = actor(t, { start: [2524, 3070, 0] });
  quest("watchtower").setStage(f.player, 2);
  const inventory = items(f.player), xp = f.player.getSkillManager().getExperience(core.Skill.AGILITY);
  const messages = [], send = f.player.sendMessage.bind(f.player);
  t.mock.method(f.player, "sendMessage", message => { messages.push(message); return send(message); });
  for (const [id, destination] of [[2806, [2540, 3055, 0]], [2807, [2553, 3055, 0]], [2808, [2552, 3034, 0]], [2809, [2563, 3024, 0]]]) {
    const [object] = watchtowerLocs(id);
    assert.ok(object, `current map places fixed-route cave ${id}`);
    await operateWatchtowerLoc(f, object, null);
    // The Wiki's "Without the skavid map": its message, then another cave (the capture's cave6 fade, t2255-2260).
    assert.ok(messages.some(m => m.includes("without a map")), "the Wiki's message");
    assert.deepEqual(xyz(f.player), destination, "the delivered mapless operation follows the fixed circuit");
  }
  assert.deepEqual(items(f.player), inventory);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.AGILITY), xp);
  assert.equal(quest("watchtower").getStage(f.player), 2);
});

test("Watchtower: a mapped cave still requires light and then reaches its skavid interior", async t => {
  const f = actor(t, { start: [2524, 3070, 0] });
  const [object] = watchtowerLocs(2806);
  assert.ok(object, "mapped cave exists in the active cache");
  f.player.getInventory().add(new core.Item(I.SKAVID_MAP, 1), false);
  // With a tinderbox: without one the Wiki's "Are you sure you want to go in without a tinderbox?" asks first.
  f.player.getInventory().add(new core.Item(I.TINDERBOX, 1), false);
  f.player.getInventory().add(new core.Item(I.LIT_CANDLE, 1), false);
  await operateWatchtowerLoc(f, object, [2530, 9467, 0]); // skavid_cave2's inside (Watchtower capture t3114)
  f.player.getInventory().deleteNumber(I.LIT_CANDLE, 1);
  const messages = [];
  const send = f.player.sendMessage.bind(f.player);
  t.mock.method(f.player, "sendMessage", message => { messages.push(message); return send(message); });
  await operateWatchtowerLoc(f, object, null);
  assert.ok(messages.some(m => m.includes("light source")), "mapped cave refuses with actionable light feedback");
  assert.ok(f.player.getLocation().getY() < 4000, "refusal cannot enter the interior");
  f.player.getInventory().add(new core.Item(I.LIT_CANDLE, 1), false);
  await operateWatchtowerLoc(f, object, [2530, 9467, 0]);
  assert.equal(f.player.getInventory().getAmount(I.SKAVID_MAP), 1);
  assert.equal(f.player.getInventory().getAmount(I.LIT_CANDLE), 1);
});

test("Watchtower: Toban's own ladder returns to the tunnel's outer entrance", async t => {
  const f = actor(t, { start: [2576, 3029, 0] });
  const [ladder] = watchtowerLocs(2812), [entrance] = watchtowerLocs(2811);
  assert.ok(ladder && entrance, "both distinct Toban tunnel ends exist in the current map");
  await operateWatchtowerLoc(f, ladder, [2500, 2988, 0]);
  await operateWatchtowerLoc(f, entrance, [2576, 3029, 0]);
});

test("Watchtower: every actionable Yanille hole and the enclave opening have working returns", async t => {
  const f = actor(t, { start: [2522, 9411, 0] });
  const holes = watchtowerLocs(2823), [opening] = watchtowerLocs(2813);
  assert.ok(holes.length > 0 && opening, "current map has the reported return objects");
  for (const hole of holes) await operateWatchtowerLoc(f, hole, [2585, 3108, 0]);
  await operateWatchtowerLoc(f, opening, [2540, 3054, 0]);
  const decorative = core.ObjectDefinition.forId(2824);
  assert.ok(!(decorative.getInteractions?.() ?? decorative.getActions() ?? []).some(Boolean), "surface hole is decorative, not an invented reverse operation");
});


// ---- tablet and door ------------------------------------------------------------------------------------------------

/** The Varrock teleport tablet, broken with a real inventory_action: whether the player left. */
async function breakTablet(f) {
  f.player.getInventory().add(new core.Item(I.VARROCK_TELEPORT, 1), false);
  const slot = f.player.getInventory().getSlotForItemId(I.VARROCK_TELEPORT);
  const start = f.player.getLocation().clone();
  await f.connection.dispatch([{ type: "inventory_action", slot, itemId: I.VARROCK_TELEPORT, widgetId: 3214, option: "Break" }]);
  ticks(f, 12);
  const end = f.player.getLocation();
  return Math.abs(end.getX() - start.getX()) + Math.abs(end.getY() - start.getY()) > 20;
}

/**
 * The ordinary doors (a wall loc with an Open option) of one kind, nearest first. A door stays open once clicked, so each use
 * needs its own, and a double door sends more packets than a single one, so only doors of the same id are compared.
 */
function doorsOfOneKind(around, level, radius = 20) {
  const byId = new Map();
  for (let x = around[0] - radius; x <= around[0] + radius; x++) {
    for (let y = around[1] - radius; y <= around[1] + radius; y++) {
      for (const object of core.MapObjects.getObjectsAt(new core.Location(x, y, level), null) ?? []) {
        const definition = core.ObjectDefinition.forId(object.getId());
        if (!/door|gate/i.test(definition?.getName?.() ?? "") || !(definition?.getActions?.() ?? []).includes("Open")) continue;
        const list = byId.get(object.getId()) ?? [];
        list.push({ object, x, y, level, distance: Math.abs(x - around[0]) + Math.abs(y - around[1]) });
        byId.set(object.getId(), list);
      }
    }
  }
  const kinds = [...byId.values()].filter((list) => list.length >= 2).sort((a, b) => Math.min(...a.map((d) => d.distance)) - Math.min(...b.map((d) => d.distance)));
  assert.ok(kinds.length, "two doors of one kind near " + around);
  return kinds[0].sort((a, b) => a.distance - b.distance);
}

/**
 * One door click as a real object_option, from the door's own tile and then its neighbours until one of them changes the door
 * (a wall door is used from either side; which side can reach it is not known here). What it sent: loc removals and additions.
 */
async function useDoor(f, door) {
  for (const [dx, dy] of [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
    f.player.moveTo(new core.Location(door.x + dx, door.y + dy, door.level));
    ticks(f, 3);
    const from = f.packets.length;
    await f.connection.dispatch([{ type: "object_option", id: door.object.getId(), x: door.x, y: door.y, clickType: 1 }]);
    ticks(f, 8);
    const sent = f.packets.slice(from);
    const removals = sent.filter((entry) => entry.op === OP.LOC_DEL).length;
    const additions = sent.filter((entry) => entry.op === OP.LOC_ADD_CHANGE).length;
    if (removals + additions > 0) return { removals, additions };
  }
  return { removals: 0, additions: 0 };
}

// ---- the undo ledger -------------------------------------------------------------------------------------------------
const LEDGER_METHODS = /^(sendVarbit|sendConfig|sendVarp|sendVarc|sendClientScript|sendInterfaceScript|sendSubInterface|mountSubInterface|closeSubInterface|closeInterface|closeCurrentChatbox|sendInterfaceRemoval|sendInterface|sendChatboxInterface|sendInterfaceDisplayState|sendInterfaceHidden|sendInterfacePosition|sendInterfaceAnimation|sendCamera\w*|sendPlayerOption|sendInteractionMode|sendResetInteractionMode|sendMinimap\w*|sendTab\w*|sendWalkable\w*|sendFlashingTab|sendWidgetHidden|\w*Hidden|\w*Lock\w*|\w*Mode\w*)$/;

/** Wraps the packet sender so every outer call of a state-changing method is written down with its arguments. */
function recordSender(f) {
  const sender = f.player.getPacketSender();
  f.ledger = { calls: [], before: null };
  let depth = 0;
  const proto = Object.getPrototypeOf(sender);
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (name === "constructor" || typeof proto[name] !== "function" || !LEDGER_METHODS.test(name)) continue;
    const original = proto[name];
    sender[name] = function (...args) {
      if (depth === 0) {
        const entry = { tick: f.tick, name, args: args.map((arg) => (typeof arg === "object" && arg !== null ? "{" + Object.keys(arg).join(",") + "}" : arg)) };
        if (name === "sendVarbit") entry.was = sender.getVarbit(args[0]);
        if (name === "sendConfig" || name === "sendVarp") entry.was = sender.getVarp(args[0]);
        f.ledger.calls.push(entry);
      }
      depth++;
      try { return original.apply(this, args); } finally { depth--; }
    };
  }
  f.ledger.before = ledgerState(f);
}

function ledgerState(f) {
  const sender = f.player.getPacketSender();
  const state = { mounts: {}, chatbox: sender.getChatboxGroupId(), varbits: {}, varps: {} };
  for (const [group, mount] of sender.subInterfaceTargets) state.mounts[mount.targetUid] = group;
  for (const call of f.ledger?.calls ?? []) {
    if (call.name === "sendVarbit") state.varbits[call.args[0]] = sender.getVarbit(call.args[0]);
    if (call.name === "sendConfig" || call.name === "sendVarp") state.varps[call.args[0]] = sender.getVarp(call.args[0]);
  }
  return state;
}

/** Pairs what the scene sent with what undid it; what is left over. */
function unpaired(f) {
  const now = ledgerState(f);
  const before = f.ledger.before;
  const left = [];
  // A quest stage change re-sends a hundred varbits in one tick; they carry progress, not scene state.
  const perTick = {};
  for (const c of f.ledger.calls) if (c.was !== undefined) perTick[c.tick] = (perTick[c.tick] ?? 0) + 1;
  const bulk = new Set(Object.keys(perTick).filter((tickNumber) => perTick[tickNumber] >= 10).map(Number));
  const firstWas = {};
  for (const call of f.ledger.calls) {
    if (call.was === undefined || bulk.has(call.tick) || `${call.name}:${call.args[0]}` in firstWas) continue;
    firstWas[`${call.name}:${call.args[0]}`] = call.was;
  }
  for (const key of Object.keys(firstWas)) {
    const [name, id] = key.split(":");
    const kind = name === "sendVarbit" ? "varbits" : "varps";
    if (now[kind][id] !== firstWas[key]) left.push(`${kind.slice(0, -1)} ${id}: was ${firstWas[key]}, now ${now[kind][id]}`);
  }
  for (const uid of new Set([...Object.keys(before.mounts), ...Object.keys(now.mounts)])) {
    if (before.mounts[uid] !== now.mounts[uid]) left.push(`mount ${uid >>> 16}:${uid & 0xffff}: was group ${before.mounts[uid] ?? "none"}, now ${now.mounts[uid] ?? "none"}`);
  }
  if (before.chatbox !== now.chatbox) left.push(`chatbox group: was ${before.chatbox}, now ${now.chatbox}`);
  const camera = f.ledger.calls.filter((c) => /^sendCamera/.test(c.name));
  if (camera.length && !["sendCameraReset", "sendCameraUnlock"].includes(camera.at(-1).name)) left.push(`camera: last call is ${camera.at(-1).name}`);
  const toggles = {};
  for (const c of f.ledger.calls.filter((c) => /Hidden|DisplayState/.test(c.name))) (toggles[`${c.name}:${c.args[0]}`] ??= []).push(c.args.slice(1).join("/"));
  for (const [key, values] of Object.entries(toggles)) if (new Set(values).size === 1) left.push(`${key} only ever set to ${values[0]} (${values.length}x)`);
  return left;
}

// ---- playing a scene ---------------------------------------------------------------------------------------------------

/**
 * What a client does to keep a dialogue going: a Continue on the open chatbox, or the first option of a menu, as real
 * dialogue_continue packets; one world tick between clicks, until `done()`.
 */
async function clickThrough(f, done, limit = 600) {
  for (let i = 0; i < limit && !done(); i++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    if (MultiChatboxPrompt.getPending(f.player)) {
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 }]);
    } else if (f.player.getDialogueManager().isActive() && group >= 0) {
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }]);
    }
    tick(f);
  }
}

/** Runs a scene as a player does, from the item used on the NPC to the player being out again; the area it was in. */
async function playScene(f) {
  const scene = f.scene;
  quest(scene.key).setStage(f.player, scene.stage);
  f.player.getInventory().add(new core.Item(I[scene.item], 1), false);
  const npc = core.NPC.create(core.NpcIdentifiers[scene.npc], new core.Location(...scene.at));
  core.World.getNpcs().add(npc);
  f.t.after(() => core.World.getNpcs().remove(npc));
  const slot = f.player.getInventory().getSlotForItemId(I[scene.item]);
  await f.connection.dispatch([{ type: "inventory_use_on", itemId: I[scene.item], slot, target: { kind: "npc", id: npc.getIndex() } }]);
  ticks(f, 6);
  if (!f.player.getDialogueManager().isActive() && !f.player.getArea()) {
    await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
    ticks(f, 6);
  }
  let inside = null;
  await clickThrough(f, () => {
    inside ??= f.player.getArea();
    return inside !== null && f.player.getArea() === null;
  });
  ticks(f, 8);
  return inside;
}

for (const which of Object.keys(SCENES)) {
  test(`${which}: after the scene every packet it sent is undone, nothing stays mounted, and the map, tablet and door are as before`, async (t) => {
    const scene = SCENES[which];
    const f = actor(t, scene);
    ticks(f, 3);
    const [controlDoor, door] = doorsOfOneKind(scene.start, scene.start[2]);
    const failures = [];

    // The control: the same checks on the same player before any scene.
    assert.equal(await breakTablet(f), true, "control: the tablet works before the scene");
    const baseline = await useDoor(f, controlDoor);
    assert.ok(baseline.removals >= 1 && baseline.additions >= 1, "control: a door click removes the closed door and adds the open one: " + JSON.stringify(baseline));
    f.player.moveTo(new core.Location(...scene.start));
    ticks(f, 4);
    f.packets.length = 0;
    // A logged-in player has the journal's page up (Character Summary); restoring the side tabs mounts it again.
    PM.emitCustomEvent("gameframe:tab-mounted", { player: f.player, group: 629 });
    const mountedBefore = [...f.player.getPacketSender().subInterfaceTargets.keys()];

    recordSender(f);
    const inside = await playScene(f);
    assert.ok(inside, "the player was inside the scene's area at some point");
    for (const entry of unpaired(f)) failures.push("unpaired: " + entry);
    const extra = [...f.player.getPacketSender().subInterfaceTargets.keys()].filter((group) => !mountedBefore.includes(group));
    if (extra.length) failures.push(`the scene left sub-interfaces mounted: ${JSON.stringify(extra)} (a fade overlay stays on 161:1)`);
    const now = {
      area: f.player.getArea(), privateArea: f.player.getPrivateArea(), busy: f.player.busy(), movementBlocked: f.player.getMovementQueue().isMovementBlocked(),
      teleporting: f.player.isTeleportingReturn(), untargetable: f.player.isUntargetable(), dialogueActive: f.player.getDialogueManager().isActive(),
    };
    for (const [name, value] of Object.entries({ area: null, privateArea: null, busy: false, movementBlocked: false, teleporting: false, untargetable: false, dialogueActive: false })) {
      if (now[name] !== value) failures.push(`after the scene ${name} is ${now[name]}, expected ${value}`);
    }
    if (!f.packets.some((entry) => entry.op === OP.REBUILD_NORMAL)) failures.push("no normal map rebuild reached the session when the scene ended");

    if (!(await breakTablet(f))) failures.push("the teleport tablet did not work after the scene");
    f.player.moveTo(new core.Location(...scene.start));
    ticks(f, 4);
    const opened = await useDoor(f, door);
    if (opened.removals !== baseline.removals || opened.additions !== baseline.additions) {
      failures.push(`a door click sent ${JSON.stringify(opened)} after the scene, ${JSON.stringify(baseline)} before`);
    }
    assert.deepEqual(failures, [], `${which}: ${failures.join("; ")}`);
  });
}

test("goblin: a fade in that closes its own overlay leaves another interface mounted on 161:1 inside that window alone", async (t) => {
  const f = actor(t, SCENES.goblin);
  ticks(f, 3);
  const sender = f.player.getPacketSender();
  // Right after each fade in of the scene, another plugin mounts its own interface on the same slot (a ladder or transport
  // clicked the moment controls came back). The fade's own close must not take it down.
  const mount = sender.mountSubInterface;
  let others = 0;
  sender.mountSubInterface = function (uid, group, type, options) {
    const mounted = mount.call(this, uid, group, type, options);
    const args = options?.postScripts?.[0]?.args;
    if (group === FADE_GROUP && args && args[1] === 0 && args[3] === 255) {
      core.TaskManager.submit(new core.CountdownTask(f.player, 1, () => { others++; sender.sendSubInterface(uid, OTHER_GROUP, 1); }));
    }
    return mounted;
  };
  await playScene(f);
  assert.ok(others > 0, "the scene faded in at least once");
  assert.equal(sender.subInterfaceTargets.get(OTHER_GROUP)?.targetUid, OVERLAY_UID, "the other interface is still mounted on 161:1");
  assert.equal(sender.subInterfaceTargets.has(FADE_GROUP), false, "and the fade overlay is not");
});

test("shared quest fade-in closes only its own mount after the animation", (t) => {
  const f = actor(t, SCENES.juliet);
  const sender = f.player.getPacketSender();
  const scenes = require("../plugins/quests/QuestScenes").createQuestScenes({ core });
  const mounted = () => sender.getSubInterfaceAt(OVERLAY_UID);

  scenes.fade(f.player, false);
  assert.equal(mounted()?.groupId, FADE_GROUP, "fade-in is initially mounted");
  ticks(f, 2);
  assert.equal(mounted()?.groupId, FADE_GROUP, "fade remains during the animation");
  ticks(f, 1);
  assert.equal(mounted(), undefined, "completed fade-in closes");

  scenes.fade(f.player, false);
  sender.sendSubInterface(OVERLAY_UID, OTHER_GROUP, 1);
  ticks(f, 3);
  assert.equal(mounted()?.groupId, OTHER_GROUP, "replacement interface survives");

  scenes.fade(f.player, false);
  scenes.fade(f.player, true);
  const laterFade = mounted();
  ticks(f, 3);
  assert.equal(mounted(), laterFade, "later fade-out survives the old fade-in close");

  scenes.fade(f.player, false);
  scenes.closeFade(f.player);
  sender.sendSubInterface(OVERLAY_UID, OTHER_GROUP, 1);
  ticks(f, 3);
  assert.equal(mounted()?.groupId, OTHER_GROUP, "an explicit close makes the delayed token stale");
});


// #4491: Yarlo's lecture in the rooms the rsprox capture DaddysHome (rev 242.1, ticks 1583-1766) records. Checkpoint seed after
// the removal; Talk-to, Listen and every continue are real packets, with real tasks, map and session.
const YARLO_SCENE = { start: [3240, 3395, 0] };
const LECTURE = require("../plugins/quests/data/daddys-home-lecture.json");
const LECTURE_LINES = LECTURE.steps.filter(step => step.text !== null).map(step => step.text);
const DADDY_FURNITURE = [10563, 10564, 10565, 10566, 10567, 10568, 10569];
async function listenToYarlo(f) {
  const q = quest("daddys_home");
  assert.ok(q, "Daddy's Home is registered");
  q.setStage(f.player, 3);
  f.player.setAttribute("daddys-home:furniture", Array(7).fill(2));
  for (const varbit of DADDY_FURNITURE) f.player.getPacketSender().sendVarbit(varbit, 2);
  const npc = core.NPC.create(core.NpcIdentifiers.OLD_MAN_YARLO, new core.Location(3240, 3396, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  f.t.after(() => core.World.getNpcs().remove(npc));
  ticks(f, 2);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  ticks(f, 4);
  await clickThrough(f, () => f.player.getDialogueManager().getCurrent() instanceof core.OptionDialogue, 40);
  const menu = f.player.getDialogueManager().getCurrent();
  assert.ok(menu instanceof core.OptionDialogue, "ordinary Yarlo dialogue reaches the choice");
  assert.equal(menu.getOptions()[0], "Listen to Yarlo.");
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 1 }]);
  f.listenTick = f.tick;
  ticks(f, 4);
  return f.player.getArea();
}

/** Continues each lecture line as it gains its continue, until the player has the controls back. */
async function watchLecture(f, limit = 900) {
  const seen = [];
  const areas = new Set();
  for (let i = 0; i < limit && (seen.length < LECTURE_LINES.length || f.player.getMovementQueue().isMovementBlocked()); i++) {
    const area = f.player.getArea();
    if (area) areas.add(area);
    const current = f.player.getDialogueManager().getCurrent();
    if (current instanceof core.StatementDialogue && current.getText() === LECTURE_LINES[seen.length]) {
      seen.push(current.getText());
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
    }
    tick(f);
  }
  return { seen, areas };
}

test("Yarlo: the recorded rooms' source chunks are in the current cache", () => {
  const { getTemplateRegion, templateChunkKey } = require("../dist/game/collision/TemplateRegionData");
  for (const instance of LECTURE.instances) {
    for (const [, , , chunkX, chunkY, plane] of [[0, 0, 0, ...instance.filler], ...instance.chunks]) {
      const region = getTemplateRegion(((chunkX >> 3) << 8) | (chunkY >> 3));
      assert.ok(region, `the cache has the region of chunk ${chunkX},${chunkY}`);
      assert.ok((region.chunks[templateChunkKey(plane, chunkX, chunkY)] ?? []).length > 0, `chunk ${chunkX},${chunkY},${plane} has locs`);
    }
  }
});

test("Yarlo: Listen plays the recorded rooms in private copies and returns to the tile the player stood on", async (t) => {
  const f = actor(t, YARLO_SCENE);
  ticks(f, 3);
  const bystander = actor(t, YARLO_SCENE);
  ticks(bystander, 3);
  const realObjects = () => {
    const locs = [];
    for (let x = 3235; x <= 3247; x++) for (let y = 3390; y <= 3400; y++) {
      for (const o of core.MapObjects.getObjectsAt(new core.Location(x, y, 0), null) ?? []) locs.push(`${x},${y}:${o.getId()}:${o.getType()}:${o.getFace()}`);
    }
    return locs.sort();
  };
  const houseBefore = realObjects();
  assert.ok(houseBefore.length > 0, "bystander starts in the real house map");
  f.player.getInventory().add(new core.Item(I.PLANK, 2), false);
  const inventoryBefore = f.player.getInventory().getItems().map(i => [i.getId(), i.getAmount()]);
  const xpBefore = f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
  const start = [...YARLO_SCENE.start];
  recordSender(f);
  const area = await listenToYarlo(f);
  assert.ok(area instanceof core.TemplatedInstanceArea, "the first rebuild (two ticks after Listen) is a copy");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "cinematic blocks movement");
  assert.equal(f.player.isUntargetable(), true, "cinematic protects its owner");
  assert.deepEqual([f.player.getLocation().getX() - area.getBaseX(), f.player.getLocation().getY() - area.getBaseY()], [30, 32],
    "the player stands where the capture puts them (instance tile 13406,2976 of 13376,2944)");
  const room = LECTURE.instances[0];
  for (let x = 0; x < room.size[0]; x++) for (let y = 0; y < room.size[1]; y++) {
    const placed = room.chunks.find(([cx, cy, plane]) => cx === x && cy === y && plane === 0);
    const expected = placed ? placed.slice(3) : room.filler;
    assert.deepEqual(area.getChunk(0, x, y), { sourceChunkX: expected[0], sourceChunkY: expected[1], sourcePlane: expected[2], rotation: 0 });
  }
  assert.deepEqual(area.getChunk(1, 5, 5), { sourceChunkX: 225, sourceChunkY: 713, sourcePlane: 1, rotation: 0 }, "the room's upper floor");
  const palette = area.buildScenePalette(f.player.getLocation().getX() >> 3, f.player.getLocation().getY() >> 3).palette.flat(2).filter(n => n !== -1);
  const rebuild = f.packets.find(p => p.op === OP.REBUILD_REGION)?.frame;
  assert.ok(rebuild, "session sends an actual encoded instance rebuild");
  assert.deepEqual(decodeTemplateChunks(rebuild).sort((a, b) => a - b), palette.slice().sort((a, b) => a - b));
  for (const packed of palette) {
    const x = (packed >>> 14) & 1023, y = (packed >>> 3) & 2047;
    assert.ok(!(x >= 398 && x <= 410 && y >= 418 && y <= 430), "palette excludes the Varrock house and surrounding chunks");
  }
  tick(f); // the builder and the camera come four ticks into the first step (capture tick 1587)
  const builder = area.entities.find(n => n.isNpc?.() && n.getId() === core.NpcIdentifiers.OLD_MAN_YARLO_2);
  assert.ok(builder, "the plain builder belongs to the copy (capture tick 1587)");
  assert.deepEqual([builder.getLocation().getX() - area.getBaseX(), builder.getLocation().getY() - area.getBaseY()], [45, 37]);
  const camera = f.ledger.calls.find(c => c.name === "sendCameraMoveTo");
  assert.deepEqual(camera?.args.slice(0, 3), [area.getBaseX() + 36, area.getBaseY() + 32, 1000], "the capture's first camera, in the copy");
  tick(bystander);
  assert.deepEqual(realObjects(), houseBefore, "owner's demonstration leaves the real house unchanged");
  assert.equal(bystander.player.getPrivateArea(), null);
  assert.ok(!bystander.packets.some(p => p.op === OP.REBUILD_REGION), "bystander stays on normal map");
  // A chatbox something else closes comes back with its line, so the player can always carry on.
  ticks(f, 12);
  f.player.getPacketSender().sendInterfaceRemoval();
  ticks(f, 2);
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), LECTURE_LINES[0], "the line is back");
  const { seen, areas } = await watchLecture(f);
  assert.deepEqual(seen, LECTURE_LINES);
  assert.equal(areas.size, 3, "three rebuilds, three copies");
  for (const copy of areas) assert.equal(copy.isDestroyed(), true);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], start);
  assert.equal(f.player.getArea(), null);
  assert.equal(f.player.isUntargetable(), false);
  assert.equal(quest("daddys_home").getStage(f.player), 3, "the lecture itself leaves status 3");
  ticks(f, 2);
  assert.equal(quest("daddys_home").getStage(f.player), 4, "the briefing's first line follows it");
  assert.deepEqual(f.player.getAttribute("daddys-home:furniture"), Array(7).fill(2));
  for (const varbit of [542, 6719, 4606, 18141, 17775]) assert.equal(f.player.getPacketSender().getVarbit(varbit), 0, `varbit ${varbit} undone`);
  assert.ok(f.packets.some(p => p.op === OP.REBUILD_NORMAL), "normal map is rebuilt on return");
  assert.equal(f.player.getAttribute("daddys-home:lecture-exit"), null);
  assert.deepEqual(f.player.getInventory().getItems().map(i => [i.getId(), i.getAmount()]), inventoryBefore, "lecture consumes no building supplies");
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION), xpBefore, "lecture awards no building XP");
});


/** Decode the client-bound REBUILD_REGION palette, independent of the area's internal chunk getters. */
function decodeTemplateChunks(frame) {
  assert.equal(frame.readUInt16BE(1), frame.length - 3);
  let bit = 80; // opcode/length + seven-byte rebuild header
  const read = count => {
    let n = 0;
    for (let i = 0; i < count; i++, bit++) { assert.ok(bit < frame.length * 8); n = n * 2 + ((frame[bit >> 3] >> (7 - (bit & 7))) & 1); }
    return n;
  };
  const chunks = [];
  for (let i = 0; i < 4 * 13 * 13; i++) if (read(1)) chunks.push(read(26));
  return chunks;
}

for (const how of ["walkout", "logout"]) {
  test(`Yarlo: ${how} destroys the copy, cancels the lecture and leaves status 3 to watch again`, async (t) => {
    const f = actor(t, YARLO_SCENE);
    ticks(f, 3);
    const area = await listenToYarlo(f);
    t.after(() => { if (!area.isDestroyed()) area.leave(f.player, true); });
    assert.ok(area instanceof core.TemplatedInstanceArea);
    assert.deepEqual(f.player.getAttribute("daddys-home:lecture-exit"), [3240, 3395, 0]);
    if (how === "logout") f.player.onLogout(); // actual production logout callback, with persistence disabled for fixture
    else {
      // Movement is normally blocked: a forced move out of the copy exercises the area's ordinary leave caller.
      f.player.moveTo(new core.Location(3222, 3218, 0));
      ticks(f, 2);
    }
    ticks(f, 200);
    assert.equal(area.isDestroyed(), true);
    assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [3240, 3395, 0]);
    assert.equal(f.player.getAttribute("daddys-home:lecture-exit"), null);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.player.isUntargetable(), false);
    assert.equal(f.player.getPacketSender().getVarbit(542), 0);
    assert.equal(f.player.getPacketSender().getVarbit(6719), 0);
    assert.equal(f.player.getPacketSender().getSubInterfaceAt(OVERLAY_UID), undefined);
    assert.equal(quest("daddys_home").getStage(f.player), 3, "Wiki: an interrupted cutscene has to be watched again");
    assert.deepEqual(f.player.getAttribute("daddys-home:furniture"), Array(7).fill(2));
  });
}

test("Yarlo: a saved in-copy checkpoint recovers on login after the old scene is gone", async (t) => {
  const f = actor(t, YARLO_SCENE);
  ticks(f, 3);
  const area = await listenToYarlo(f);
  assert.ok(area instanceof core.TemplatedInstanceArea);
  const savedExit = [...f.player.getAttribute("daddys-home:lecture-exit")];
  const savedPosition = f.player.getLocation().clone();
  // Model the saved state at an abrupt stop. This is not a disk reload or a running-server restart.
  area.leave(f.player, true);
  const restored = actor(t, YARLO_SCENE);
  restored.player.setLocation(savedPosition);
  restored.player.setAttribute("daddys-home:lecture-exit", savedExit);
  restored.player.setAttribute("daddys-home:furniture", Array(7).fill(2));
  quest("daddys_home").setStage(restored.player, 3);
  PM.emitPlayerLogin({ player: restored.player, username: restored.player.getUsername() });
  ticks(restored, 4);
  assert.deepEqual([restored.player.getLocation().getX(), restored.player.getLocation().getY(), restored.player.getLocation().getZ()], [3240, 3395, 0]);
  assert.equal(restored.player.getAttribute("daddys-home:lecture-exit"), null);
  assert.deepEqual(restored.player.getAttribute("daddys-home:furniture"), Array(7).fill(2));
  assert.equal(restored.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(quest("daddys_home").getStage(restored.player), 3);
});


test("Yarlo: a forced death uses the real grave exit and cannot leave lecture tasks or an off-map player", async (t) => {
  const f = actor(t, YARLO_SCENE);
  ticks(f, 3);
  const area = await listenToYarlo(f);
  assert.ok(area instanceof core.TemplatedInstanceArea);
  t.after(() => { if (!area.isDestroyed()) area.leave(f.player, true); });
  // The cinematic is untargetable. This forces the engine's actual death task to cover recovery,
  // rather than claiming a naturally reachable combat death during the lecture.
  const request = { player: f.player, tile: { x: f.player.getLocation().getX(), y: f.player.getLocation().getY(), z: 0 } };
  PM.emitCustomEvent("gravestones:grave-location", request);
  assert.deepEqual(request.tile, { x: 3240, y: 3395, z: 0 });
  const errors = [];
  t.mock.method(console, "error", (...args) => errors.push(args.map(String).join(" ")));
  const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
  core.TaskManager.submit(new PlayerDeathTask(f.player));
  ticks(f, 12);
  assert.deepEqual(errors, [], "death must not fall through its exception recovery");
  assert.equal(area.isDestroyed(), true);
  assert.ok(f.player.getLocation().getX() < 8192, "death cannot strand the player at the instance allocation");
  assert.equal(f.player.getAttribute("daddys-home:lecture-exit"), null);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.isUntargetable(), false);
  assert.equal(quest("daddys_home").getStage(f.player), 3);
  const returned = f.player.getLocation().clone();
  ticks(f, 200);
  assert.ok(f.player.getLocation().equals(returned), "cancelled lecture cannot teleport the player later");
});


// #4403: real NPC inputs for the free repeat service; checkpoint fixtures, not quest traversal.
const GIANT_DWARF_DOCKS = {
  mines: { root: 2432, transformed: 7726, npc: [2842, 10129, 0], start: [2841, 10129, 0], arrival: [2892, 10225, 0], message: "The dwarf ferries you to Keldagrim.", greeting: "Want to go back to Keldagrim?" },
  city: { root: 2433, transformed: 2433, npc: [2888, 10227, 0], start: [2888, 10226, 0], arrival: [2838, 10127, 0], message: "The dwarf ferries you to the Mines.", greeting: "Want me to take you back to the mines?" },
};
const giantDwarfPosition = f => {
  const at = f.player.getLocation();
  return [at.getX(), at.getY(), at.getZ()];
};
function giantDwarfState(f) {
  return {
    stage: quest("giant_dwarf").getStage(f.player),
    packedProgress: f.player.getPacketSender().getVarp(482),
    questPoints: f.player.getPacketSender().getVarp(QuestRuntime.QUEST_POINTS_VARP),
    savedQuestPoints: f.player.getAttribute("quest.points"),
    inventory: f.player.getInventory().getItems().map(item => [item.getId(), item.getAmount()]),
  };
}
function giantDwarfBoatman(t, dock, stage) {
  for (const at of [dock.npc, dock.start, dock.arrival]) core.RegionManager.loadMapFiles(at[0], at[1]);
  const f = actor(t, { start: dock.start });
  const q = quest("giant_dwarf");
  assert.ok(q, "The Giant Dwarf is registered before testing a journey");
  q.setStage(f.player, stage);
  f.player.getInventory().add(new core.Item(I.COINS, 123), false);
  const npc = core.NPC.create(dock.root, new core.Location(...dock.npc));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => core.World.getNpcs().remove(npc));
  ticks(f, 3);
  assert.equal(core.RegionManager.blocked(new core.Location(...dock.start), null), false, "departure is legal active-cache land");
  assert.equal(core.RegionManager.blocked(new core.Location(...dock.arrival), null), false, "arrival is legal active-cache land");
  assert.equal(npc.getContentId(f.player), stage === 0 && dock.root === 2432 ? 7725 : dock.transformed, "actual root transforms for the checkpoint");
  const actions = npc.getCurrentDefinition(f.player).getActions();
  assert.equal(actions[0], "Talk-to");
  if (stage >= 5) assert.equal(actions[2], "Travel", "native option three really is Travel");
  recordSender(f);
  return { f, npc };
}
async function giantDwarfRepeatChoice(f, npc, choice) {
  const dock = GIANT_DWARF_DOCKS[npc.getId() === 2433 ? "city" : "mines"];
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 12 && !f.player.getDialogueManager().isActive(); i++) tick(f);
  const greeting = f.player.getDialogueManager().getCurrent();
  assert.ok(greeting?.getText?.().includes(dock.greeting), "actual outgoing greeting selects this dock's branch");
  await clickThrough(f, () => !!MultiChatboxPrompt.getPending(f.player), 40);
  const pending = MultiChatboxPrompt.getPending(f.player);
  assert.ok(pending, "ordinary Talk-to reaches the return menu");
  assert.equal(pending.options[0], "Yes, please take me.");
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: choice }]);
  tick(f);
}
for (const [name, dock] of Object.entries(GIANT_DWARF_DOCKS)) {
  for (const stage of [5, 50]) {
    for (const route of ["Talk-to Yes", "Travel"]) {
      test(`Giant Dwarf: ${name} ${route} at stage ${stage} makes a free repeat journey without replay`, async t => {
        const { f, npc } = giantDwarfBoatman(t, dock, stage);
        const before = giantDwarfState(f);
        const messages = [], fadeScripts = [], sender = f.player.getPacketSender();
        const send = f.player.sendMessage.bind(f.player), sub = sender.mountSubInterface;
        t.mock.method(f.player, "sendMessage", message => { messages.push(message); return send(message); });
        sender.mountSubInterface = function (...args) {
          if (args[1] === 174) fadeScripts.push(args[3]?.postScripts?.[0]?.args);
          return sub.apply(this, args);
        };
        if (route === "Travel") {
          await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 3 }]);
        } else {
          await giantDwarfRepeatChoice(f, npc, 1);
          assert.deepEqual(giantDwarfPosition(f), dock.start, "choosing Yes shows the player reply before departure");
          await clickThrough(f, () => giantDwarfPosition(f).join() === dock.arrival.join(), 30);
        }
        ticks(f, 10);
        assert.deepEqual(giantDwarfPosition(f), dock.arrival, "ordinary input reaches the opposite dock");
        assert.deepEqual(giantDwarfState(f), before, "free travel preserves stage, all packed quest flags and inventory");
        assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
        assert.equal(f.player.isUntargetable(), false);
        assert.ok(!f.ledger.calls.some(call => /^sendCamera/.test(call.name)), "repeat service never replays opening camera");
        const presentationGroups = new Set([151, 152, 172, 174]);
        const presentationOpens = f.ledger.calls.filter(call => {
          // recordSender records the outer call, so sendSubInterface hides its nested mount.
          if (["sendSubInterface", "mountSubInterface"].includes(call.name)) return presentationGroups.has(call.args[1]);
          if (call.name === "sendInterface") return presentationGroups.has(call.args[0]);
          return false;
        });
        // Live (local 1002261, 1002271, 1001613): the ride fades out and back in through overlay 174, nothing else.
        assert.deepEqual(presentationOpens.map(call => call.args[1]), [174, 174], "repeat service fades out and in, no story/title/crash groups");
        assert.deepEqual(fadeScripts, [[0, 255, 0, 0, 50], [0, 0, 0, 255, 50]]);
        assert.ok(messages.includes(dock.message), `the ride says "${dock.message}"`);
        assert.equal(f.player.getPacketSender().getVarbit(12393), 0, "busy is cleared when the ride ends");
      });
    }
  }
  test(`Giant Dwarf: ${name} death during the ride is not ferried`, async t => {
    const { f, npc } = giantDwarfBoatman(t, dock, 50);
    const messages = [], send = f.player.sendMessage.bind(f.player);
    t.mock.method(f.player, "sendMessage", message => { messages.push(message); return send(message); });
    await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 3 }]);
    tick(f);
    f.player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0, false);
    f.player.appendDeath();
    ticks(f, 10);
    assert.ok(!messages.includes(dock.message), "a death mid-ride takes no ferry");
    assert.notDeepEqual(giantDwarfPosition(f), dock.arrival);
  });
  test(`Giant Dwarf: ${name} declined return stays at its dock`, async t => {
    const { f, npc } = giantDwarfBoatman(t, dock, 5);
    const before = giantDwarfState(f);
    await giantDwarfRepeatChoice(f, npc, 2);
    await clickThrough(f, () => !f.player.getDialogueManager().isActive(), 40);
    ticks(f, 4);
    assert.deepEqual(giantDwarfPosition(f), dock.start);
    assert.deepEqual(giantDwarfState(f), before);
  });
  test(`Giant Dwarf: ${name} movement refusal cannot trigger native Travel`, async t => {
    const { f, npc } = giantDwarfBoatman(t, dock, 5);
    const before = giantDwarfState(f);
    f.player.getMovementQueue().setBlockMovement(true);
    t.after(() => f.player.getMovementQueue().setBlockMovement(false));
    await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 3 }]);
    ticks(f, 8);
    assert.deepEqual(giantDwarfPosition(f), dock.start);
    assert.deepEqual(giantDwarfState(f), before);
  });
}

for (const [name, dock] of Object.entries(GIANT_DWARF_DOCKS)) {
  test(`Giant Dwarf: ${name} modal refusal preserves the return service state`, async t => {
    const { f, npc } = giantDwarfBoatman(t, dock, 5);
    const before = giantDwarfState(f);
    // A world click closes pre-existing interruptible modals before NPC dispatch.
    // Open a real modal at the route event instead, after that close and before
    // the journey callback. This tests the service's own late busy-state refusal.
    let armed = true, modalOpened = false;
    PM.createApi(`GiantDwarfLateModal-${name}`).onNpcRoute(event => {
      if (!armed || event.player !== f.player || event.npc !== npc) return;
      armed = false;
      f.player.getPacketSender().sendInterface(OTHER_GROUP);
      modalOpened = true;
      assert.equal(f.player.busy(), true, "real late modal is a positive refusal precondition");
    });
    t.after(() => { armed = false; f.player.getPacketSender().sendInterfaceRemoval(); });
    await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 3 }]);
    ticks(f, 8);
    assert.equal(modalOpened, true, "ordinary NPC input reaches the real route event");
    assert.deepEqual(giantDwarfPosition(f), dock.start);
    assert.deepEqual(giantDwarfState(f), before);
    assert.equal(f.player.getInterfaceId(), OTHER_GROUP, "rejected Travel cannot remove the modal");
  });
}
test("Giant Dwarf: prequest mine transform has no native repeat Travel service", async t => {
  const dock = GIANT_DWARF_DOCKS.mines;
  const { f, npc } = giantDwarfBoatman(t, dock, 0);
  const before = giantDwarfState(f);
  assert.notEqual(npc.getCurrentDefinition(f.player).getActions()[2], "Travel");
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 3 }]);
  ticks(f, 8);
  assert.deepEqual(giantDwarfPosition(f), dock.start);
  assert.deepEqual(giantDwarfState(f), before, "invalid prequest native option cannot start or award the quest");
});


async function giantDwarfChoose(f, label) {
  await clickThrough(f, () => !!MultiChatboxPrompt.getPending(f.player), 80);
  const prompt = MultiChatboxPrompt.getPending(f.player);
  assert.ok(prompt, `ordinary dialogue reaches ${label}`);
  const index = prompt.options.indexOf(label);
  assert.ok(index >= 0, `actual current menu offers ${label}: ${prompt.options.join(" / ")}`);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }]);
  tick(f);
}
async function giantDwarfInitial(t, valid = true, accept = "Yes.") {
  const { f, npc } = giantDwarfBoatman(t, GIANT_DWARF_DOCKS.mines, 0);
  if (valid) {
    for (const [skill, level] of [[core.Skill.CRAFTING, 12], [core.Skill.FIREMAKING, 16], [core.Skill.MAGIC, 33], [core.Skill.THIEVING, 14]]) {
      f.player.getSkillManager().setMaxLevels(skill, level, false);
      f.player.getSkillManager().setCurrentLevels(skill, level, false);
    }
  }
  f.player.setSpellbook(core.MagicSpellbook.NORMAL);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  await giantDwarfChoose(f, "That's a deal!");
  await giantDwarfChoose(f, accept);
  return { f, npc };
}
test("Giant Dwarf: low skills still allow the initial Skip or Play choice", async t => {
  const { f } = await giantDwarfInitial(t, false);
  await clickThrough(f, () => !!MultiChatboxPrompt.getPending(f.player), 80);
  assert.equal(quest("giant_dwarf").getStage(f.player), 5);
  const options = MultiChatboxPrompt.getPending(f.player).options;
  assert.ok(options.includes("Skip Cutscene") && options.includes("Play Cutscene"));
  assert.deepEqual(giantDwarfPosition(f), GIANT_DWARF_DOCKS.mines.start);
  assert.equal(f.player.getPrivateArea(), null, "the player has not chosen to play the cutscene");
});
test("Giant Dwarf: optional Skip preserves initial acceptance and reaches Veldaban without the played map", async t => {
  const { f, npc } = await giantDwarfInitial(t);
  assert.equal(quest("giant_dwarf").getStage(f.player), 5, "ordinary Yes accepts before the Skip/Play choice");
  assert.equal(npc.getId(), 2432);
  assert.equal(npc.getContentId(f.player), 7726, "physical root now transforms while initial conversation retains its child context");
  await giantDwarfChoose(f, "Skip Cutscene");
  ticks(f, 4);
  assert.deepEqual(giantDwarfPosition(f), [2827, 10214, 0]);
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), "Identify yourself, human!");
  assert.equal(quest("giant_dwarf").getStage(f.player), 5);
  assert.ok(!f.ledger.calls.some(call => ["sendSubInterface", "mountSubInterface"].includes(call.name) && call.args[1] === 172));
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("Giant Dwarf: declining the initial departure leaves quest and dock unchanged", async t => {
  const { f } = await giantDwarfInitial(t, true, "No.");
  await clickThrough(f, () => !f.player.getDialogueManager().isActive(), 30);
  ticks(f, 4);
  assert.equal(quest("giant_dwarf").getStage(f.player), 0);
  assert.deepEqual(giantDwarfPosition(f), GIANT_DWARF_DOCKS.mines.start);
  assert.equal(f.player.getPrivateArea(), null, "refusal/decline cannot enter a private cutscene");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  const presentationGroups = new Set([151, 152, 172, 174]);
  assert.ok(!f.ledger.calls.some(call => (["sendSubInterface", "mountSubInterface"].includes(call.name) && presentationGroups.has(call.args[1]))
    || (call.name === "sendInterface" && presentationGroups.has(call.args[0]))));
});

// The opening as nine recordings play it (rsprox local 1001573 ... 1003143; 1003123 starts at tick 383).
const GD_UID = { atmosphere: (161 << 16) | 1, hud: (161 << 16) | 8, modal: (161 << 16) | 16 };
const GD_BASE = [2816, 10144]; // the copy's first tile on the real map

/** Records what the scene sends, each on its tick from the fade that starts it, tiles as the real map's. */
function giantDwarfRecord(t, f) {
  const sender = f.player.getPacketSender(), log = [];
  let start = null;
  const note = (...entry) => { if (start !== null) log.push([f.tick - start, ...entry]); };
  const tile = (x, y) => {
    const area = f.player.getPrivateArea();
    return [x - area.getBaseX() + GD_BASE[0], y - area.getBaseY() + GD_BASE[1]];
  };
  const spy = (target, name, before) => {
    const original = target[name];
    t.mock.method(target, name, function (...args) { before(...args); return original.apply(this, args); });
  };
  const opened = (uid, group, type, options) => {
    const args = options?.postScripts?.[0]?.args;
    if (group === 174 && start === null) start = f.tick;
    note("open", uid, group, ...(args ? [args.join()] : []));
  };
  spy(sender, "mountSubInterface", opened);
  spy(sender, "closeSubInterfaceMount", mount => note("close", mount?.groupId ?? mount?.group));
  spy(sender, "sendInterfaceDisplayState", (uid, hidden) => note(hidden ? "hide" : "show", uid >>> 16, uid & 0xffff));
  spy(sender, "sendInterfaceAnimation", (uid, seq) => note("anim", uid >>> 16, uid & 0xffff, seq));
  spy(sender, "sendNpcHeadOnInterface", (npc, uid) => note("head", npc, uid >>> 16));
  spy(sender, "sendString", (text, uid) => note("text", uid >>> 16, uid & 0xffff, text));
  spy(sender, "sendSong", (song, fades) => {
    if (song === 147) start ??= f.tick; // silence goes out just before the fade
    note("song", song, ...(fades ? [Object.values(fades).join()] : []));
  });
  spy(sender, "sendSound", sound => note("sound", sound));
  spy(sender, "sendConfig", (varp, value) => [5588, 5589].includes(varp) && note("varp", varp, value));
  spy(sender, "sendVarbit", (varbit, value) => [4606, 18141].includes(varbit) && note("varbit", varbit, value));
  spy(f.player, "setPositionToFace", at => note("face", ...(at ? tile(at.getX(), at.getY()) : [])));
  spy(sender, "sendCameraMoveTo", (x, y, h, r) => note("move", ...tile(x, y), h, r.rate, r.rate2));
  spy(sender, "sendCameraLookAt", (x, y, h, r) => note("look", ...tile(x, y), h, r.rate, r.rate2));
  const of = (...kinds) => log.filter(entry => kinds.includes(entry[1]));
  return { log, of, now: () => (start === null ? null : f.tick - start) };
}

/** Plays the opening up to `until` ticks after its fade began, continuing nothing. */
async function giantDwarfPlay(t, until, valid = true) {
  const { f } = await giantDwarfInitial(t, valid);
  const seen = giantDwarfRecord(t, f);
  t.after(() => { const area = f.player.getPrivateArea(); if (area && !area.isDestroyed()) area.leave(f.player, true); });
  await giantDwarfChoose(f, "Play Cutscene");
  for (let i = 0; seen.now() === null && i < 5; i++) tick(f);
  assert.notEqual(seen.now(), null, "Play starts the scene's fade");
  if (until > seen.now()) ticks(f, until - seen.now());
  return { f, seen, area: f.player.getPrivateArea() };
}

test("Giant Dwarf: the opening's cameras, titles, story and map come on the recorded ticks", async t => {
  const { seen } = await giantDwarfPlay(t, 183);
  assert.deepEqual(seen.of("move", "look"), [
    [6, "move", 2851, 10199, 800, 100, 100], [6, "look", 2879, 10199, 300, 100, 100],
    [80, "look", 2821, 10181, 300, 3, 3], [81, "move", 2851, 10219, 800, 6, 6],
    [86, "move", 2879, 10239, 800, 3, 3], [90, "look", 2879, 10229, 300, 3, 3],
    [103, "look", 2879, 10229, 25, 4, 4], [103, "move", 2879, 10239, 120, 6, 6],
    [105, "look", 2879, 10177, 25, 3, 3], [105, "move", 2879, 10184, 120, 3, 3],
    [107, "look", 2879, 10177, 200, 3, 3], [107, "move", 2879, 10184, 200, 3, 3],
    [126, "move", 2888, 10172, 900, 3, 3], [132, "move", 2874, 10167, 900, 3, 3],
  ]);
  assert.deepEqual(seen.of("open").filter(([, , , group]) => [151, 152, 172, 174].includes(group)), [
    [0, "open", GD_UID.atmosphere, 174, "0,255,0,0,50"],
    [6, "open", GD_UID.atmosphere, 174, "0,0,0,255,50"],
    [9, "open", GD_UID.hud, 152], [23, "open", GD_UID.modal, 151],
    [110, "open", GD_UID.hud, 152], [132, "open", GD_UID.hud, 152],
    [147, "open", GD_UID.atmosphere, 172],
    [183, "open", GD_UID.atmosphere, 174, "0,0,0,0,0"],
  ], "the map covers the whole screen, as the fade does");
  assert.deepEqual(seen.of("show", "hide").filter(([, , group]) => group === 152),
    [[9, "show", 152, 0], [20, "hide", 152, 0], [110, "show", 152, 3], [123, "hide", 152, 3], [132, "show", 152, 6], [147, "hide", 152, 6]]);
  assert.deepEqual(seen.of("show").filter(([, , group]) => group === 151).map(([at, , , line]) => [at, line]),
    [[23, 0], [25, 1], [36, 2], [38, 3], [40, 4], [53, 5], [55, 6], [57, 7], [59, 8]]);
  assert.deepEqual(seen.of("hide").filter(([, , group]) => group === 151).map(([at, , , line]) => [at, line]),
    [[32, 0], [34, 1], [47, 2], [49, 3], [51, 4], [69, 5], [71, 6], [73, 7], [75, 8]]);
  assert.equal(seen.of("text").find(([, , group, child]) => group === 151 && child === 9)[4], "Five hundred years have passed since the rule of King Alvis, ");
});

test("Giant Dwarf: the boat sails under the lines, which nobody has to continue", async t => {
  const { seen, f } = await giantDwarfPlay(t, 178);
  assert.deepEqual(seen.of("anim").filter(([, , group]) => group === 172), [], "the map's own animation is left to run from the tick it opens");
  const lines = seen.of("text").filter(([, , group, child]) => ([231, 217].includes(group) && child === 6) || (group === 60 && child === 7));
  assert.deepEqual(lines.map(([at, , group, , text]) => [at, group, text.replace(/<br>/g, " ")]), [
    [148, 231, "Look, there's the statue of King Alvis, guarding the entrance to Keldagrim!"],
    [155, 217, "Amazing! And we're going to go straight past it?"],
    [162, 231, "That's right!"],
    [166, 231, "Er, hold on! There's something wrong!"],
    [171, 60, "Aaargh!"],
  ]);
  assert.deepEqual(seen.of("head"), [[148, "head", 2432, 231], [162, "head", 2432, 231], [166, "head", 2432, 231], [171, "head", 7725, 60]]);
  assert.deepEqual(seen.of("anim").map(([at, , , , seq]) => [at, seq]), [[148, 568], [155, 567], [162, 567], [166, 588], [171, 571], [171, 571]]);
  assert.deepEqual(seen.of("sound"), [[155, "sound", 1153], [171, "sound", 1154]]);
  assert.deepEqual(seen.of("song"), [[0, "song", 147, "0,50,0,0"], [4, "song", 350, "0,0,0,0"]]);
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 60, "the shout is still up");
});

test("Giant Dwarf: a continue packet does not hurry a line, and Escape does not end the scene", async t => {
  const { seen, f, area } = await giantDwarfPlay(t, 149);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 }]);
  tick(f);
  await f.connection.dispatch([{ type: "interface_close" }]);
  tick(f);
  assert.equal(f.player.getPrivateArea(), area, "still playing");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 231, "the first line stays up");
  ticks(f, 155 - seen.now());
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), 217, "the second comes on its own tick");
});

test("Giant Dwarf: the arrest on the dock, the headquarters and Veldaban follow by themselves", async t => {
  // Pinned so the area's own pick can't happen to be Land of the Dwarves and pass without the scene sending it.
  t.mock.method(Math, "random", () => 0.99);
  const { f, seen, area } = await giantDwarfPlay(t, 10);
  const before = giantDwarfState(f);
  assert.deepEqual([f.player.getLocation().getX() - area.getBaseX() + GD_BASE[0], f.player.getLocation().getY() - area.getBaseY() + GD_BASE[1],
    f.player.getLocation().getZ()], [2866, 10198, 1], "on the palace floor, as recorded");
  const statue = () => area.getObjects().filter(object => [7032, 7041, 7043].includes(object.getId())).length;
  assert.equal(statue(), 3, "the statue stands until the boat has hit it");
  ticks(f, 184 - seen.now());
  assert.equal(statue(), 0);
  const guards = area.entities.filter(npc => npc.isNpc?.() && npc.getId() === core.NpcIdentifiers.BLACK_GUARD_BERSERKER);
  assert.deepEqual(guards.map(npc => [npc.getLocation().getX() - area.getBaseX() + GD_BASE[0], npc.getLocation().getY() - area.getBaseY() + GD_BASE[1]]),
    [[2890, 10226], [2890, 10224]]);
  assert.ok(guards.every(npc => npc.getOwner() === f.player && npc.isOwnerOnly()));
  const shouts = [];
  for (const guard of guards) t.mock.method(guard, "forceChat", text => shouts.push([seen.now(), guards.indexOf(guard), text]));
  ticks(f, 213 - seen.now());
  assert.deepEqual(shouts, [[185, 0, "Halt!"], [186, 1, "Halt!"]]);
  assert.deepEqual(seen.of("move", "look").slice(-2), [[184, "move", 2897, 10220, 650, 32, 232], [184, "look", 2889, 10223, 425, 44, 232]]);
  assert.deepEqual(seen.of("text").filter(([at, , group, child]) => at > 183 && [231, 217].includes(group) && child === 6).map(([at, , , , text]) => [at, text.replace(/<br>/g, " ")]), [
    [187, "Halt! By order of the Black Guard, you are under arrest!"],
    [195, "What?? I didn't do anything! It wasn't me!"],
    [202, "Come with us, human! Commander Veldaban wants a word with you!"],
  ]);
  const [crash, dock] = seen.of("song").slice(2);
  assert.deepEqual(crash, [179, "song", 147, "0,20,0,0"]);
  assert.ok([395, 396].includes(dock[2]), "either of Keldagrim's songs");
  assert.deepEqual([dock[0], dock[3]], [181, "0,0,0,0"]);
  assert.deepEqual(seen.of("face").at(-1), [184, "face", 2890, 10225], "the player looks between the guards");
  tick(f);
  assert.deepEqual(giantDwarfPosition(f), [2827, 10216, 0], "214: the real headquarters");
  assert.equal(area.isDestroyed(), true);
  assert.ok(guards.every(npc => !npc.isRegistered()));
  assert.equal(f.player.getPacketSender().getVarbit(542), 1, "the cutscene comes off two ticks later");
  ticks(f, 2);
  assert.equal(f.player.getPacketSender().getVarbit(542), 0);
  assert.equal(f.player.getPacketSender().getVarbit(6719), 0);
  assert.deepEqual(seen.of("song").slice(4).map((song) => song.slice(0, 3)), [[216, "song", 396]],
    "Land of the Dwarves with the controls, whichever song the dock had (nine recordings)");
  const VIEW = [[4606, 1], [5589, 25], [5588, 1], [18141, 1]];
  assert.deepEqual(seen.of("varbit", "varp"), [
    ...VIEW.map(([id, on]) => [4, id > 5000 && id < 6000 ? "varp" : "varbit", id, on]),
    ...VIEW.map(([id]) => [216, id > 5000 && id < 6000 ? "varp" : "varbit", id, 0]),
  ], "the wider view and the quieter area sounds last as long as the cutscene");
  assert.equal(f.player.isUntargetable(), false);
  assert.notEqual(f.player.getDialogueManager().getCurrent()?.getText?.(), "Identify yourself, human!");
  ticks(f, 219 - seen.now());
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), "Identify yourself, human!", "219: Veldaban speaks");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.getAttribute("music:hold"), false);
  assert.deepEqual(giantDwarfState(f), before, "the scene itself changes nothing of the quest or the pack");
  await giantDwarfChoose(f, "Yes, I will do this.");
  ticks(f, 4);
  assert.equal(quest("giant_dwarf").getStage(f.player), 10);
});

/** Free again at the headquarters (or `at`), with nothing of the scene left and nothing more to come. */
function giantDwarfFree(f, area, before, at = [2827, 10214, 0]) {
  const from = f.ledger.calls.length;
  assert.equal(area.isDestroyed(), true);
  assert.equal(f.player.getPrivateArea(), null);
  if (at) assert.deepEqual(giantDwarfPosition(f), at);
  assert.equal(f.player.getAttribute("giant-dwarf:boat-scene-exit"), null);
  assert.notEqual(f.player.getAttribute("music:hold"), true);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.isUntargetable(), false);
  for (const varbit of [542, 6719, ...(f.player.isRegistered() ? [4606, 18141] : [])]) assert.equal(f.player.getPacketSender().getVarbit(varbit), 0);
  const stands = giantDwarfPosition(f);
  ticks(f, 230);
  assert.deepEqual(giantDwarfPosition(f), stands);
  assert.deepEqual(giantDwarfState(f), before);
  assert.ok(!f.ledger.calls.slice(from).some(call => ["sendSubInterface", "mountSubInterface"].includes(call.name)
    && [151, 152, 172].includes(call.args[1])), "no later step opens anything");
}

const GIANT_DWARF_PHASES = { intro: 12, story: 45, map: 160, dock: 190 };
for (const [phase, at] of Object.entries(GIANT_DWARF_PHASES)) {
  for (const how of ["logout", "forced-exit"]) {
    test(`Giant Dwarf: ${phase} ${how} gives everything back without the offer`, async t => {
      const { f, area } = await giantDwarfPlay(t, at);
      const before = giantDwarfState(f);
      assert.deepEqual(f.player.getAttribute("giant-dwarf:boat-scene-exit"), [2827, 10214, 0]);
      if (how === "logout") f.player.onLogout();
      else f.player.moveTo(area.tile(110, 98, 0)); // outside the copy
      ticks(f, 3);
      giantDwarfFree(f, area, before);
      assert.equal(f.player.getDialogueManager().isActive(), false);
    });
  }
  test(`Giant Dwarf: another feature's chat in the ${phase} ends the scene and stays up`, async t => {
    const { f, area } = await giantDwarfPlay(t, at);
    const before = giantDwarfState(f), sender = f.player.getPacketSender(), owner = Object.freeze({});
    const group = sender.getChatboxGroupId() === 218 ? 231 : 218;
    sender.withChatboxOwner(owner, () => sender.sendChatboxInterface(group));
    ticks(f, 3);
    giantDwarfFree(f, area, before);
    assert.equal(sender.getChatboxGroupId(), group);
    assert.equal(sender.getChatboxOwner(), owner);
  });
}

for (const [phase, at, uid] of [
  ["titles", 12, GD_UID.hud], ["story", 45, GD_UID.modal], ["map", 160, GD_UID.atmosphere], ["dock's fade", 212, GD_UID.atmosphere],
  // Between the scene's own panels, where the next one would open over it.
  ["gap", 22, GD_UID.modal], ["gap before the statue's title", 109, GD_UID.hud], ["gap before the map", 146, GD_UID.atmosphere],
]) {
  test(`Giant Dwarf: another interface over the ${phase} ends the scene and stays open`, async t => {
    const { f, area } = await giantDwarfPlay(t, at);
    const before = giantDwarfState(f), sender = f.player.getPacketSender();
    const other = sender.mountSubInterface(uid, OTHER_GROUP, 1);
    ticks(f, 3);
    assert.ok(sender.getSubInterfaceAt(uid) === other);
    giantDwarfFree(f, area, before);
  });
}

test("Giant Dwarf: a hook that ends the scene as the story opens stops the rest of that tick", async t => {
  const { f, area, seen } = await giantDwarfPlay(t, 22);
  const before = giantDwarfState(f);
  let armed = true;
  t.after(() => { armed = false; });
  PM.createApi("GiantDwarfStoryOpened").onCustomEvent("interface:opened", event => {
    if (!armed || event.player !== f.player || event.groupId !== 151) return;
    armed = false;
    area.leave(f.player, false);
  });
  ticks(f, 2);
  assert.equal(armed, false);
  assert.ok(!seen.of("show").some(([, , group]) => group === 151));
  giantDwarfFree(f, area, before);
});

test("Giant Dwarf: a death in the scene leaves its grave at the headquarters and nothing resumes", async t => {
  const { f, area } = await giantDwarfPlay(t, 160);
  const request = { player: f.player, tile: { x: f.player.getLocation().getX(), y: f.player.getLocation().getY(), z: 0 } };
  PM.emitCustomEvent("gravestones:grave-location", request);
  assert.deepEqual(request.tile, { x: 2827, y: 10214, z: 0 });
  const errors = [];
  t.mock.method(console, "error", (...args) => errors.push(args.map(String).join(" ")));
  const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
  core.TaskManager.submit(new PlayerDeathTask(f.player));
  ticks(f, 12);
  assert.deepEqual(errors, []);
  assert.equal(area.isDestroyed(), true);
  assert.ok(f.player.getLocation().getX() < 8192);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  const stands = giantDwarfPosition(f);
  ticks(f, 230);
  assert.deepEqual(giantDwarfPosition(f), stands);
  assert.equal(quest("giant_dwarf").getStage(f.player), 5);
});

test("Giant Dwarf: a player saved inside the copy comes back at the headquarters", async t => {
  const { f, area } = await giantDwarfPlay(t, 12);
  const saved = f.player.getLocation().clone(), exit = [...f.player.getAttribute("giant-dwarf:boat-scene-exit")];
  f.player.onLogout();
  assert.equal(area.isDestroyed(), true);
  const restored = actor(t, { start: [saved.getX(), saved.getY(), saved.getZ()] });
  quest("giant_dwarf").setStage(restored.player, 5);
  restored.player.setAttribute("giant-dwarf:boat-scene-exit", exit);
  PM.emitPlayerLogin({ player: restored.player, username: restored.player.getUsername() });
  ticks(restored, 4);
  assert.deepEqual(giantDwarfPosition(restored), [2827, 10214, 0]);
  assert.equal(restored.player.getAttribute("giant-dwarf:boat-scene-exit"), null);
});

for (const [when, at] of [["while the screen first fades", 1], ["between the headquarters and Veldaban", 215]]) {
  test(`Giant Dwarf: a full-screen interface opened ${when} stays open and the player is free`, async t => {
    const { f, seen } = await giantDwarfPlay(t, at);
    const sender = f.player.getPacketSender(), other = sender.mountSubInterface(GD_UID.atmosphere, OTHER_GROUP, 1);
    ticks(f, 230);
    assert.ok(sender.getSubInterfaceAt(GD_UID.atmosphere) === other);
    assert.equal(f.player.getPrivateArea(), null);
    assert.equal(f.player.getDialogueManager().isActive(), false, "no offer over it");
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.notEqual(f.player.getAttribute("music:hold"), true);
    assert.equal(sender.getVarbit(542), 0);
    if (at === 1) assert.ok(!seen.of("open").some(([, , , group]) => [151, 152, 172].includes(group)));
  });
}

for (const how of ["logout", "teleport", "chat"]) {
  test(`Giant Dwarf: a ${how} while the screen first fades never opens the scene`, async t => {
    const { f, seen } = await giantDwarfPlay(t, 1);
    const sender = f.player.getPacketSender();
    if (how === "logout") f.player.onLogout();
    else if (how === "teleport") f.player.moveTo(new core.Location(3213, 3424, 0));
    else sender.withChatboxOwner({}, () => sender.sendChatboxInterface(218));
    const at = giantDwarfPosition(f);
    ticks(f, 230);
    assert.equal(f.player.getPrivateArea(), null);
    assert.deepEqual(giantDwarfPosition(f), at);
    assert.notEqual(f.player.getAttribute("music:hold"), true);
    if (how !== "logout") assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.ok(!seen.of("open").some(([, , , group]) => [151, 152, 172].includes(group)));
  });
}

for (const how of ["logout", "teleport"]) {
  test(`Giant Dwarf: a ${how} between the headquarters and Veldaban leaves the player free and unasked`, async t => {
    const { f } = await giantDwarfPlay(t, 215);
    if (how === "logout") f.player.onLogout();
    else f.player.moveTo(new core.Location(3213, 3424, 0));
    ticks(f, 20);
    assert.deepEqual(giantDwarfPosition(f), how === "logout" ? [2827, 10216, 0] : [3213, 3424, 0]);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    assert.notEqual(f.player.getAttribute("music:hold"), true);
    if (how === "teleport") {
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      assert.equal(f.player.getPacketSender().getVarbit(542), 0);
    }
  });
}
