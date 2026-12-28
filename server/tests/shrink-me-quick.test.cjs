// Run after `yarn build`: node --test tests/shrink-me-quick.test.cjs
// Grim Tales' shrink-me-quick: where it is drunk, a cat that follows, and the scene that ends in the mouse hole, tick by tick as
// rsprox.com fa746e61c0834004a78ca44d04ed3a17 (revision 243, normal world 512) has it from the click at tick 11022. A whole
// world: every plugin loaded, real Players, the native client packets both ways and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("shrink-me-quick");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { SERVER_PACKET_LENGTHS } = require("../dist/net/protocol/ServerPackets");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const BarbarianAssault = require("../plugins/minigames/barbarianassault/Match.BarbarianAssault");
const { restoreSideTabs } = require("../plugins/quests/QuestScenes");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

const BESIDE_HOLE = [2903, 3466, 0];
const IN_THE_HOLE = [2276, 5528, 0];
const LUMBRIDGE = [3222, 3218, 0];
const DRINK = "You drink the Shrink-Me-Quick potion.";
const BOX = "You drink the potion.";
const VILE = "It smells absolutely vile. You don't want to drink it unless you're somewhere you can make use of it.";
const CAT = "Being mouse-sized with a cat around may not be such a good idea...";
const UNLOCKED = "You have unlocked a new music track: Mouse Trap";
const AURA = "You sense a strange magical aura around you as you enter this room.";
const WORN_OFF = "The potion appears to have worn off.";
/** Of the quest: not started, just started, asked for the pendant, complete. */
const STAGE = { NONE: 0, STARTED: 1, PENDANT: 4, COMPLETE: 14 };
const INVENTORY_WIDGET = 149 << 16;
/** The buttons of a pack item's five cache options (ItemActionPacketListener.resolveInventoryWidgetAction). */
const PACK_BUTTONS = [2, 3, 4, 6, 7];
/** Ticks after the click: in the hole, and free to move. */
const HOLE = 31, FREE = 33;
const plain = (text) => String([text].flat().join(" ")).replace(/<br>/g, " ").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

// What the client is sent and keeps.
const PACKET = {
  VARP_SMALL: 40, VARP_LARGE: 41, VARBIT: 42, OPEN_SUB: 103, CLOSE_SUB: 104, CLOSE: 101, SET_TEXT: 105, HIDE: 106, RUN_SCRIPT: 110, CHAT: 120,
  SOUND: 131, SONG: 133, CAMERA: 137, HIDE_NPC_OPS: 148, HIDE_OBJ_OPS: 149,
};
const TOPLEVEL = 161 << 16;
const FADE = TOPLEVEL | 1, FADE_SCRIPT = 948;
const HIGHLIGHTING = { 5485: false, 5487: true };
/** The health bar over the screen (hpbar_hud): its bar, and the container that script 2249 (cc_deleteall) empties. */
const HEALTH_BAR = (303 << 16) | 5, HEALTH_CONTAINER = (303 << 16) | 1, EMPTY_SCRIPT = 2249;

const codec = new JsonPlayerPersistence();
let core, POTION, VIAL, PET_CAT, HERON;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  ({ SHRINK_ME_QUICK: POTION, VIAL, PET_CAT, HERON } = core.ItemIdentifiers);
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** The packets of what one `send` wrote, as [opcode, payload]. */
function frames(bytes) {
  const list = [];
  for (let at = 0; at < bytes.length;) {
    const opcode = bytes[at++];
    let size = SERVER_PACKET_LENGTHS[opcode];
    assert.notEqual(size, undefined, `opcode ${opcode}`);
    if (size === -1) size = bytes[at++];
    else if (size === -2) { size = bytes.readUInt16BE(at); at += 2; }
    list.push([opcode, bytes.subarray(at, at += size)]);
  }
  return list;
}

const text = (payload, at = 0) => plain(payload.toString("latin1", at, payload.indexOf(0, at)));

/** The scripts that run once a window is open, each [id, ...int arguments]; the packet has none of the other fields here. */
function postScripts(payload) {
  let at = 7;
  assert.deepEqual([...payload.subarray(at, at + 4)], [0, 0, 0, 0], "no varps, varbits, hidden components or earlier scripts");
  at += 4;
  const scripts = [];
  for (let left = payload[at++]; left > 0; left--) {
    const script = [payload.readInt32BE(at)];
    at += 4;
    for (let args = payload[at++]; args > 0; args--, at += 5) script.push(payload.readInt32BE(at + 1));
    scripts.push(script);
  }
  return scripts;
}

/** The player's client: what each packet shows, and what stays on the screen. */
function client() {
  const varbit = Object.fromEntries(["cutscene_status", "minimap_state", "gravestone_tli_hide", "fov_clamp", "draw_distance_max_override"]
    .map((name) => [CacheDefinitions.getVarbitId(name), name]));
  varbit[12393] = "busy";
  const varp = Object.fromEntries(["option_areasounds_override", "areasounds_override"].map((name) => [CacheDefinitions.getVarpId(name), name]));
  const c = {
    /** [what, ...] since the last `drain`, in order. */
    events: [], chat: [],
    slots: new Map(), black: false, camera: false, shake: false, npcOps: true, objOps: true, highlighting: true, text: {},
    vars: Object.fromEntries([...Object.values(varbit), ...Object.values(varp)].map((name) => [name, 0])),
    drain: () => c.events.splice(0),
    receive(bytes) {
      for (const [opcode, payload] of frames(Buffer.from(bytes))) read[opcode]?.(payload);
      return true;
    },
    /** All that a scene may leave behind. */
    screen: () => ({
      slots: Object.fromEntries([...c.slots].sort(([a], [b]) => a - b).map(([uid, group]) => [`${uid >> 16}:${uid & 0xffff}`, group])),
      ...c.vars, black: c.black, camera: c.camera, shake: c.shake, npcOps: c.npcOps, objOps: c.objOps, highlighting: c.highlighting,
    }),
  };
  const setVar = (names) => (id, value) => {
    if (!(id in names)) return;
    c.vars[names[id]] = value;
    c.events.push([names[id], value]);
  };
  const setVarbit = setVar(varbit), setVarp = setVar(varp);
  const read = {
    [PACKET.VARP_SMALL]: (p) => setVarp(p.readUInt16BE(0), p[2]),
    [PACKET.VARP_LARGE]: (p) => setVarp(p.readUInt16BE(0), p.readInt32BE(2)),
    [PACKET.VARBIT]: (p) => setVarbit(p.readUInt16BE(0), p.readInt32BE(2)),
    [PACKET.OPEN_SUB](p) {
      const uid = p.readInt32BE(0), group = p.readUInt16BE(4);
      c.slots.set(uid, group);
      if (uid !== FADE) { c.events.push(["open", group]); return; }
      const [script, ...rest] = postScripts(p);
      assert.deepEqual([group, script[0], rest], [174, FADE_SCRIPT, []]);
      // All that 174 can draw is its black 174:2, which the script fades: 174:1 is transparent and the text of 174:4 a space.
      c.black = script[4] === 0; // the transparency it ends with
      c.events.push(["fade", ...script.slice(1)]);
    },
    [PACKET.CLOSE_SUB](p) {
      const uid = p.readInt32BE(0);
      if (!c.slots.has(uid)) return;
      c.events.push(["close", c.slots.get(uid)]);
      c.slots.delete(uid);
      if (uid === FADE) c.black = false;
    },
    [PACKET.CLOSE](p) {
      for (const [uid, group] of c.slots) if (group === p.readUInt16BE(0)) { c.slots.delete(uid); c.events.push(["close", group]); }
    },
    [PACKET.HIDE](p) { if (p.readInt32BE(0) === HEALTH_BAR) c.events.push(["health bar", p[4] === 0]); },
    [PACKET.SET_TEXT](p) { c.text[`${p.readUInt16BE(0)}:${p.readUInt16BE(2)}`] = text(p, 4); },
    [PACKET.RUN_SCRIPT](p) {
      const script = p.readInt32BE(0);
      if (script in HIGHLIGHTING) c.highlighting = HIGHLIGHTING[script];
      if (script in HIGHLIGHTING || script === 6021) c.events.push(["script", script]);
      if (script === EMPTY_SCRIPT && p.readInt32BE(6) === HEALTH_CONTAINER) c.events.push(["health bar emptied"]);
    },
    [PACKET.CHAT](p) { const line = text(p); c.chat.push([p[p.indexOf(0) + 1], line]); c.events.push(["chat", p[p.indexOf(0) + 1], line]); },
    [PACKET.SOUND]: (p) => { c.events.push(["sound", p.readUInt16BE(0)]); },
    [PACKET.SONG]: (p) => { c.events.push(["song", p.readUInt16BE(0)]); },
    [PACKET.HIDE_NPC_OPS]: (p) => { c.npcOps = p[0] === 0; c.events.push(["npc options", c.npcOps]); },
    [PACKET.HIDE_OBJ_OPS]: (p) => { c.objOps = p[0] === 0; c.events.push(["item options", c.objOps]); },
    [PACKET.CAMERA](p) {
      const mode = p[0];
      if (mode === 0) { c.camera = c.shake = false; c.events.push(["camera back"]); return; }
      if (mode === 3) { const amounts = [p.readUInt16BE(2), p.readUInt16BE(4), p.readUInt16BE(6)]; c.shake = amounts.some(Boolean); c.events.push(["shake", p[1], ...amounts]); return; }
      assert.ok(mode === 4 || mode === 5, `camera mode ${mode}`);
      c.camera = true;
      c.events.push([mode === 4 ? "camera" : "camera looks at", p.readUInt16BE(1), p.readUInt16BE(3), p.readInt16BE(5), p[7], p[8]]);
    },
  };
  return c;
}

/** `items`: ids by slot of the pack, 0 for an empty one. `save`: the save they log in with, as JSON. */
function actor(t, at, items = [POTION], { save, dropsShown = true, stage = STAGE.PENDANT } = {}) {
  const screen = client();
  let open = true, dropped;
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => open, send: (bytes) => screen.receive(bytes),
    close() { open = false; }, onData() {}, onError() {}, onClose(callback) { dropped = callback; },
  };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`shrinker${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  p.setLocation(new core.Location(...at));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = p;
  p.getSession().setPlayer(p);
  p.getSession().setTurnPacketProcessor(() => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  const pack = p.getInventory();
  if (save) codec.hydratePlayerSave(JSON.parse(save, codec.reviver.bind(codec))).applyToPlayer(p);
  else {
    items.forEach((id, slot) => { if (id) pack.setItem(slot, new core.Item(id, 1)); });
    getRegisteredQuests().find(({ key }) => key === "grim_tales").setStage(p, stage);
  }
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  restoreSideTabs(p); // the login's own gameframe
  p.setAttribute(core.XPDROPS_ENABLED_ATTRIBUTE, dropsShown);
  if (dropsShown) p.getPacketSender().sendSubInterface(TOPLEVEL | 9, 122, 1);
  // What the others see of the player, which goes out with the player sync.
  const { performAnimation, forceChat, saveLast } = p;
  p.performAnimation = (animation) => { screen.events.push(["animation", animation.getId()]); return performAnimation.call(p, animation); };
  p.forceChat = (line) => { screen.events.push(["says", line]); return forceChat.call(p, line); };
  t.after(() => {
    if (!p.isRegistered()) return;
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  // The save that is made as they leave the world.
  p.saveLast = () => { f.saved = f.save(); return saveLast.call(p); };
  const f = {
    p, screen, ticks,
    /** The connection is lost. */
    drop: () => { open = false; dropped(); },
    save: () => JSON.stringify(PlayerSave.fromPlayer(p), codec.replacer.bind(codec)),
    /** The chat lines since the last call, but for the copy that a page of talk leaves in the chat history (MESBOX, DIALOGUE). */
    heard: () => screen.chat.splice(0).filter(([type]) => ![114, 115].includes(type)).map(([, line]) => line),
    pack: () => pack.getItems().filter((item) => item?.getId() > 0).map((item) => item.getId()),
    slots: (count) => Array.from({ length: count }, (_, slot) => Math.max(0, pack.get(slot)?.getId() ?? 0)),
    where: () => { const { x, y, z } = p.getLocation(); return [x, y, z]; },
    /** The packets, in one tick; then the world runs `count` ticks, and they are read in the player's turn of the first. */
    async send(packets, count = 1) { await connection.dispatch([packets].flat()); ticks(count); },
    click: (itemId, name, slot = pack.getItems().findIndex((item) => item?.getId() === itemId)) => {
      const index = CacheDefinitions.getItem(itemId).inventoryActions.indexOf(name);
      assert.ok(index >= 0, `item ${itemId} has ${name}`);
      return { type: "widget_action", groupId: 149, childId: 0, widgetId: INVENTORY_WIDGET, slot, itemId, buttonNum: PACK_BUTTONS[index] };
    },
    /** The option of the first `itemId` in the pack, or of the one in `slot`. The click's own tick is the first of `count`. */
    option: (itemId, name, count, slot) => f.send(f.click(itemId, name, slot), count),
    drink: (count, slot) => f.option(POTION, "Drink", count, slot),
    pet: () => { const pet = p.getAttribute("pets:current"); return pet?.isRegistered() ? pet : null; },
  };
  actors.add(f);
  t.after(() => actors.delete(f));
  ticks(2); // the windows of the login
  f.arrived = f.heard(); // its chat
  screen.drain();
  return f;
}
const actors = new Set();
function ticks(count = 1) {
  for (let tick = 0; tick < count; tick++) {
    core.World.process();
    for (const { p } of actors) { p.needsPlacement = false; p.getSession().flushPackets(); }
  }
}

// ------------------------------------------------------------------ where it is drunk

test("on every tile of the room with the mouse hole the potion becomes its vial at the click and the player ends in the hole", async (t) => {
  for (const x of [2901, 2902, 2903]) for (const y of [3466, 3467]) {
    const f = actor(t, [x, y, 0]);
    await f.drink();
    assert.deepEqual([f.heard(), f.pack(), f.where()], [[DRINK], [VIAL], [x, y, 0]], `at ${x},${y}`);
    f.ticks(FREE);
    assert.deepEqual([f.heard(), f.pack(), f.where()], [[UNLOCKED], [VIAL], IN_THE_HOLE], `at ${x},${y}`);
  }
});

test("anywhere else it is refused and kept", async (t) => {
  for (const [place, at] of Object.entries({
    "through the room's north door": [2902, 3468, 0], "through its garden door": [2901, 3465, 0], "in the street": [2899, 3466, 0],
    "upstairs": [2903, 3466, 1], "in the cellar": [2907, 9876, 0], "in Lumbridge": LUMBRIDGE,
  })) {
    const f = actor(t, at);
    const screen = f.screen.screen();
    await f.drink(5);
    assert.deepEqual([f.heard(), f.pack(), f.where()], [[VILE], [POTION], at], place);
    assert.deepEqual(f.screen.screen(), screen, place);
  }
});

test("in a game of Barbarian Assault it is kept and the animation of the Wiki's clip plays, without the refusal", async (t) => {
  const f = actor(t, [2534, 3570, 0]);
  const match = BarbarianAssault.createMatch({ core, emitCustomEvent() {} }, new Map([[f.p, "attacker"]]), () => {});
  t.after(() => match.finish(false, ""));
  f.ticks(3);
  assert.ok(f.p.getArea() === match.area, "in the game");
  const before = f.pack();
  f.heard();
  f.screen.drain();
  await f.drink();
  assert.deepEqual(f.screen.drain().filter(([what]) => what === "animation"), [["animation", 6525]]);
  f.ticks(4);
  assert.deepEqual([f.heard().filter((line) => line === VILE), f.pack()], [[], before]);
});

test("a cat that follows keeps the player from drinking it, a cat in the pack doesn't", async (t) => {
  const f = actor(t, BESIDE_HOLE, [POTION, PET_CAT]);
  await f.option(PET_CAT, "Drop", 3);
  assert.deepEqual(f.pack(), [POTION]);
  f.heard();
  await f.drink(5);
  assert.deepEqual([f.heard(), f.pack(), f.where()], [[CAT], [POTION], BESIDE_HOLE]);

  const cat = f.pet();
  cat.moveTo(new core.Location(2902, 3466, 0)); // it may have been put down behind the wall
  await f.send({ type: "npc_option", index: cat.getIndex(), clickType: CacheDefinitions.getNpc(cat.getId()).actions.indexOf("Pick-up") + 1 }, 6);
  assert.deepEqual(f.pack(), [POTION, PET_CAT]);
  await f.drink(1 + FREE);
  assert.deepEqual([f.where(), f.pack()], [IN_THE_HOLE, [VIAL, PET_CAT]]);
});

test("another pet waits outside the scene, called or not, and is with its owner again in the hole", async (t) => {
  const f = actor(t, BESIDE_HOLE, [POTION, HERON]);
  await f.option(HERON, "Drop", 3);
  assert.ok(f.pet(), "it follows");
  const widgetId = CacheDefinitions.getComponentId("wornitems:call_follower");
  await f.drink();
  for (let tick = 1; tick <= FREE; tick++) {
    await f.send({ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 });
    if (tick > 3 && tick < HOLE) assert.ok(!f.pet() || !f.pet().getLocation().isWithinDistance(f.p.getLocation(), 15), `tick ${tick}: not in the scene`);
  }
  f.ticks(3);
  assert.deepEqual([f.where(), f.pack()], [IN_THE_HOLE, [VIAL]]);
  assert.ok(f.pet()?.getLocation().isWithinDistance(f.p.getLocation(), 2), "in the hole");
});

// ------------------------------------------------------------------ the scene

const NO_BAR = [["health bar", false], ["health bar emptied"]];
/** What the client is sent on each tick after the click. Tiles are from the player's own. */
const RECORDED = {
  0: [["chat", 0, DRINK], ["busy", 1], ["fade", 0, 255, 0, 0, 50], ...NO_BAR],
  3: [
    ["fov_clamp", 1], ["cutscene_status", 1], ["npc options", false], ["item options", false], ["minimap_state", 2],
    ["gravestone_tli_hide", 1], ["option_areasounds_override", 25], ["areasounds_override", 1], ["draw_distance_max_override", 1],
    ["chat", 115, BOX], ["shake", 0, 0, 0, 0], ["shake", 1, 0, 0, 0], ["shake", 2, 0, 0, 0], ["shake", 3, 0, 0, 0], ["shake", 4, 0, 0, 0],
    ["close", 122], ["script", 6021], ["script", 5485], ["open", 229],
    ...[593, 320, 629, 149, 387, 541, 218, 116, 216].map((tab) => ["close", tab]),
  ],
  6: [["camera", -6, 0, 750, 30, 30], ["camera looks at", 0, 0, 100, 30, 30]],
  9: [["fade", 0, 0, 0, 255, 50], ...NO_BAR],
  12: [["animation", 6529], ["sound", 3678]],
  16: [["says", "Nnnngh!"]],
  19: [["camera", -2, 1, 125, 4, 4], ["camera looks at", 0, 0, 50, 8, 4]],
  29: [["fade", 0, 255, 0, 0, 50], ...NO_BAR],
  31: [
    ["fov_clamp", 0], ["cutscene_status", 0], ["npc options", true], ["item options", true], ["minimap_state", 0],
    ["gravestone_tli_hide", 0], ["option_areasounds_override", 0], ["areasounds_override", 0], ["draw_distance_max_override", 0],
    ["camera back"], ["open", 122], ["script", 6021], ["script", 5487], ["close", 229], ["fade", 0, 0, 0, 255, 50], ...NO_BAR,
    ...[593, 320, 629, 149, 387, 541, 218, 116, 216].map((tab) => ["open", tab]),
  ],
  33: [["busy", 0], ["close", 174], ["chat", 0, UNLOCKED], ["song", 150]],
};
/** Windows of the server's own: the world's PvP overlay, and the character summary inside the journal tab. */
const OWN_WINDOWS = [90, 712];
const sorted = (events) => events.map((event) => JSON.stringify(event)).sort();

/** This tick's events, with the camera's tiles from the player's own. */
function seen(f) {
  const [x, y] = f.where();
  return f.screen.drain().filter(([what, group]) => what !== "open" || !OWN_WINDOWS.includes(group))
    .map(([what, ...rest]) => (what.startsWith("camera ") || what === "camera" ? [what, rest[0] - x, rest[1] - y, ...rest.slice(2)] : [what, ...rest]))
    .map((event) => (event[0] === "camera back" ? ["camera back"] : event));
}

/** A copy's size and its first and last chunk on the ground floor, each [x, y, plane, rotation] of what it copies. */
const copied = (area) => [area.widthChunks, area.heightChunks, ...[0, 5].map((at) => {
  const { sourceChunkX, sourceChunkY, sourcePlane, rotation } = area.getChunk(0, at, at);
  return [sourceChunkX, sourceChunkY, sourcePlane, rotation];
})];

/** Plays the scene from the click and compares every tick; `each(tick)` runs before a tick and gives more packets for it. */
async function plays(f, each = () => []) {
  const slot = f.slots(28).indexOf(POTION), others = f.pack().filter((_, index) => index !== f.pack().indexOf(POTION));
  const screen = f.screen.screen();
  f.screen.drain();
  for (let tick = 0; tick <= FREE + 2; tick++) {
    await f.send([...(tick === 0 ? [f.click(POTION, "Drink")] : []), ...(tick <= FREE ? await each(tick) : [])]);
    assert.deepEqual(sorted(seen(f)), sorted(RECORDED[tick] ?? []), `tick ${tick}`);
    assert.equal(f.slots(28)[slot], VIAL, `tick ${tick}: the vial in the potion's slot`);
    assert.deepEqual(f.pack().filter((_, index) => index !== f.pack().indexOf(VIAL)), others, `tick ${tick}: the rest of the pack`);
    if (tick < 3) assert.deepEqual(f.where(), BESIDE_HOLE, `tick ${tick}`);
    else if (tick < HOLE) assert.deepEqual(copied(f.p.getPrivateArea()), [6, 6, [361, 432, 0, 0], [366, 437, 0, 0]], `tick ${tick}: in the copy`);
    else assert.deepEqual([f.where(), f.p.getPrivateArea()], [IN_THE_HOLE, null], `tick ${tick}`);
    assert.equal(f.p.isDelayed(), tick < FREE, `tick ${tick}: held`);
    const face = f.p.getPositionToFace(), [x, y] = f.where();
    if (tick >= 3) assert.deepEqual(face && [face.getX() - x, face.getY() - y], tick < 19 ? [-1, 0] : tick < HOLE ? [1, 0] : null, `tick ${tick}: faces`);
    if (tick >= 3 && tick < HOLE) assert.deepEqual([f.screen.text["229:3"], f.screen.text["229:4"]], [BOX, ""], `tick ${tick}: the box, without a continue`);
  }
  assert.deepEqual(f.screen.screen(), screen, "the screen is as it was");
}

test("every tick of the scene is the recording's", async (t) => {
  await plays(actor(t, BESIDE_HOLE));
});

/** Every click a player could try to get away with, or to get something else done. */
const clicks = (f) => {
  const [x, y] = f.where();
  const packs = [[POTION, "Drink"], [PET_CAT, "Drop"], [core.ItemIdentifiers.VARROCK_TELEPORT, "Break"], [VIAL, "Drop"]];
  return [
    ...packs.filter(([id]) => f.pack().includes(id)).map(([id, name]) => f.click(id, name)),
    { type: "move", worldX: x - 1, worldY: y, modifierFlags: 0, run: false },
    { type: "interface_close" },
    { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 },
    { type: "varp_transmit", varpId: 173, value: 1 },
    { type: "emote", index: 0, loop: false },
    { type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, buttonNum: 1, opId: 1, slot: 0 },
    { type: "object_option", id: 24799, x: 2275, y: 5528, clickType: 1 },
  ];
};

test("no click ends the scene, moves the player or does anything else in it: a second potion, a cat, a teleport tablet, a step", async (t) => {
  const { VARROCK_TELEPORT } = core.ItemIdentifiers;
  const f = actor(t, BESIDE_HOLE, [PET_CAT, 0, POTION, VARROCK_TELEPORT, POTION]);
  await plays(f, (tick) => (tick < FREE ? clicks(f) : []));
  assert.deepEqual(f.slots(5), [PET_CAT, 0, VIAL, VARROCK_TELEPORT, POTION]);
  assert.equal(f.pet(), null);
});

test("two potions clicked in the same tick: one is drunk", async (t) => {
  for (const slots of [[1, 2], [2, 1], [1, 1]]) {
    const f = actor(t, BESIDE_HOLE, [0, POTION, POTION]);
    await f.send(slots.map((slot) => f.click(POTION, "Drink", slot)), 1 + FREE);
    assert.deepEqual([f.slots(3)[slots[0]], f.pack(), f.where()], [VIAL, slots[0] === 1 ? [VIAL, POTION] : [POTION, VIAL], IN_THE_HOLE], slots.join());
    assert.deepEqual(f.heard(), [DRINK, UNLOCKED]);
  }
});

test("a walk or a follow under way ends at the click", async (t) => {
  const starts = {
    "a walk to the door": () => ({ type: "object_option", id: 24686, x: 2902, y: 3474, clickType: 1 }),
    "following": (g) => ({ type: "player_option", index: g.p.getIndex(), option: 3 }),
  };
  for (const [what, start] of Object.entries(starts)) {
    const f = actor(t, [2901, 3466, 0]), g = actor(t, [2903, 3467, 0]);
    await f.send(start(g));
    await f.drink();
    const at = f.where();
    assert.notDeepEqual(at, [2901, 3466, 0], `${what}: under way`);
    g.p.moveTo(new core.Location(2902, 3470, 0));
    f.ticks(2);
    assert.deepEqual(f.where(), at, what);
    f.ticks(FREE + 5);
    assert.deepEqual([f.where(), f.pack(), f.heard()], [IN_THE_HOLE, [VIAL], [DRINK, UNLOCKED]], what);
  }
});

test("a player beside them sees none of it on their own screen and can drink too, a tick later", async (t) => {
  const f = actor(t, BESIDE_HOLE), g = actor(t, [2902, 3466, 0]);
  await f.drink();
  assert.deepEqual(seen(g), []);
  await g.drink();
  assert.deepEqual(sorted(seen(g)), sorted(RECORDED[0]));
  f.screen.drain();
  for (let tick = 1; tick <= FREE; tick++) {
    f.ticks();
    assert.deepEqual(sorted(seen(g)), sorted(RECORDED[tick] ?? []), `the second player's tick ${tick}`);
    if (tick >= 3 && tick < HOLE - 1) assert.ok(!f.p.getLocalPlayers().includes(g.p) && !g.p.getLocalPlayers().includes(f.p), `tick ${tick}: each in their own copy`);
  }
  assert.deepEqual([f.where(), g.where()], [IN_THE_HOLE, IN_THE_HOLE]);
});

test("a trade opened after the click closes as the scene begins", async (t) => {
  const f = actor(t, BESIDE_HOLE), g = actor(t, [2902, 3466, 0], [VIAL]);
  await f.drink();
  g.p.getTrading().requestTrade(f.p);
  f.p.getTrading().requestTrade(g.p);
  f.ticks(2);
  assert.notEqual(f.p.getTrading().getState(), 0, "trading");
  f.ticks();
  assert.deepEqual([f.p.getTrading().getState(), g.p.getTrading().getState()], [0, 0]);
  f.ticks(FREE - 3);
  assert.deepEqual([f.where(), f.pack(), g.pack()], [IN_THE_HOLE, [VIAL], [VIAL]]);
});

test("without the experience drops on, they stay off", async (t) => {
  const f = actor(t, BESIDE_HOLE, [POTION], { dropsShown: false }), screen = f.screen.screen();
  await f.drink(1 + FREE);
  assert.deepEqual(f.screen.screen(), screen);
});

// ------------------------------------------------------------------ ways out, on each tick

/** A vial of their own, the potion that is drunk, and another. */
const pack = () => [VIAL, 0, POTION, 0, 0, POTION];
const used = () => [VIAL, 0, VIAL, 0, 0, POTION], kept = pack;
const inTheHole = (f) => f.p.getLocation().getX() >= 2240 && f.p.getLocation().getX() < 2304 && f.p.getLocation().getY() >= 5504 && f.p.getLocation().getY() < 5568;

/** One player for each tick of the scene, all drinking at once; `out(player, tick, screen)` happens to each on their tick, in the
 * time between two; `screen` is what their client showed before. */
async function onEachTick(t, out, after = 20) {
  const all = [];
  for (let tick = 0; tick <= FREE; tick++) all.push(actor(t, BESIDE_HOLE, pack()));
  const screen = all[0].screen.screen();
  await Promise.all(all.map((f) => f.send(f.click(POTION, "Drink", 2), 0)));
  for (let tick = 0; tick <= FREE; tick++) {
    ticks();
    await out(all[tick], tick, screen);
  }
  ticks(after);
  return { all, screen };
}

/** Nothing holds the player or their screen any more. */
async function free(f, screen, label) {
  assert.deepEqual(f.screen.screen(), screen, `${label}: the screen`);
  assert.deepEqual([f.p.isUntargetable(), f.p.isDelayed(), f.p.getMovementQueue().isMovementBlocked(), f.p.getPrivateArea(), f.p.getAttribute("music:hold") ?? null],
    [false, false, false, null, null], `${label}: held`);
  const [x, y, z] = f.where();
  await f.send({ type: "move", worldX: x + 1, worldY: y, modifierFlags: 0, run: false }, 2);
  assert.deepEqual(f.where(), [x + 1, y, z], `${label}: walks`);
}

test("a logout and a lost connection on any tick are saved in the hole, with the vial", async (t) => {
  for (const [way, out] of Object.entries({ logout: (f) => f.send({ type: "logout" }, 0), "lost connection": async (f) => f.drop() })) {
    const { all } = await onEachTick(t, out);
    for (const [tick, f] of all.entries()) {
      const { position: { x, y, z }, attributes } = JSON.parse(f.saved);
      assert.deepEqual([[x, y, z], f.slots(6)], [IN_THE_HOLE, used()], `${way} at ${tick}`);
      assert.ok(!attributes["grim-tales:shrinking"], `${way} at ${tick}: settled`);
      const g = actor(t, BESIDE_HOLE, [], { save: f.saved });
      assert.deepEqual([g.where(), g.slots(6)], [IN_THE_HOLE, used()], `${way} at ${tick}, back`);
    }
  }
});

test("a save made on any tick, by a server that went down without a word, logs in in the hole with the vial", async (t) => {
  const saves = [];
  await onEachTick(t, (f) => { saves.push(f.save()); });
  for (const [tick, save] of saves.entries()) {
    assert.equal(JSON.parse(save).attributes["grim-tales:shrinking"] === true, tick < HOLE, `at ${tick}: marked until the hole`);
    const f = actor(t, BESIDE_HOLE, [], { save }), screen = f.screen.screen();
    assert.deepEqual([f.where(), f.slots(6)], [IN_THE_HOLE, used()], `at ${tick}`);
    if (tick % 8 === 0) await free(f, screen, `at ${tick}`);
  }
});

test("a save that was moved elsewhere gets the potion back, and a damaged mark does nothing", async (t) => {
  const f = actor(t, BESIDE_HOLE, pack());
  await f.drink(2, 2);
  const early = f.save(), moved = JSON.parse(early);
  assert.equal(moved.attributes["grim-tales:shrinking"], true);
  Object.assign(moved.position, { x: LUMBRIDGE[0], y: LUMBRIDGE[1], z: 0 });
  const g = actor(t, BESIDE_HOLE, [], { save: JSON.stringify(moved) });
  assert.deepEqual([g.where(), [...g.pack()].sort()], [LUMBRIDGE, [VIAL, POTION, POTION].sort()]);
  assert.ok(!JSON.parse(g.save()).attributes["grim-tales:shrinking"]);
  for (const mark of ["true", 1, {}, [], null, 0]) {
    const damaged = JSON.parse(early);
    damaged.attributes["grim-tales:shrinking"] = mark;
    const h = actor(t, BESIDE_HOLE, [], { save: JSON.stringify(damaged) });
    assert.deepEqual([h.where(), h.slots(6)], [BESIDE_HOLE, used()], JSON.stringify(mark));
    assert.ok(!JSON.parse(h.save()).attributes["grim-tales:shrinking"], JSON.stringify(mark));
    await h.drink(1 + FREE, 5);
    assert.deepEqual(h.where(), IN_THE_HOLE, JSON.stringify(mark));
  }
});

test("a move by anything else ends the scene and gives the potion back, until the hole; a move into the hole doesn't", async (t) => {
  const places = { Lumbridge: LUMBRIDGE, "a tile further": [2902, 3466, 0], "the hole": [2277, 5528, 0] };
  for (const [place, to] of Object.entries(places)) {
    const { all, screen } = await onEachTick(t, (f, tick, screen) => {
      if (place === "a tile further" && tick >= 3) f.p.moveTo(f.p.getLocation().clone().add(-1, 0));
      else f.p.moveTo(new core.Location(...to));
      f.p.getSession().flushPackets();
      assert.deepEqual([f.screen.screen(), f.p.getMovementQueue().isMovementBlocked()], [screen, false], `${place} at ${tick}: at once`);
    });
    for (const [tick, f] of all.entries()) {
      const label = `${place} at ${tick}`;
      assert.deepEqual(f.slots(6), tick >= HOLE || place === "the hole" ? used() : kept(), label);
      if (place === "Lumbridge" || place === "the hole") assert.deepEqual(f.where(), to, label);
      else assert.equal(inTheHole(f), tick >= HOLE, label);
      if (place !== "a tile further") await free(f, screen, label);
      else assert.deepEqual(f.screen.screen(), screen, label);
    }
  }
});

test("a push that isn't a teleport ends it too", async (t) => {
  const { all, screen } = await onEachTick(t, (f) => { f.p.setLocation(new core.Location(...LUMBRIDGE)); });
  for (const [tick, f] of all.entries()) {
    assert.deepEqual([f.where(), f.slots(6)], [LUMBRIDGE, tick >= HOLE ? used() : kept()], `at ${tick}`);
    await free(f, screen, `at ${tick}`);
  }
});

test("teleports are refused on every tick; one that starts anyway takes the player there, with the potion", async (t) => {
  const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
  const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
  const far = () => new core.Location(...LUMBRIDGE);
  const leaving = actor(t, BESIDE_HOLE);
  TeleportHandler.teleport(leaving.p, far(), TeleportType.NORMAL, false);
  await leaving.drink(10);
  assert.deepEqual([leaving.where(), leaving.pack(), leaving.heard().includes(DRINK)], [LUMBRIDGE, [POTION], false], "one under way at the click");
  const refused = await onEachTick(t, (f, tick) => { assert.equal(TeleportHandler.checkReqs(f.p, far(), 20), tick === FREE, `at ${tick}`); });
  for (const f of refused.all) assert.deepEqual(f.where(), IN_THE_HOLE);
  const { all, screen } = await onEachTick(t, (f) => { TeleportHandler.teleport(f.p, far(), TeleportType.NORMAL, false); });
  for (const [tick, f] of all.entries()) {
    assert.deepEqual([f.where(), f.slots(6)], [LUMBRIDGE, tick >= HOLE ? used() : kept()], `at ${tick}`);
    const heard = f.heard();
    assert.deepEqual([heard.includes(AURA), heard.includes(WORN_OFF)], [false, tick >= HOLE], `at ${tick}: lines`);
    await free(f, screen, `at ${tick}`);
  }
});

test("a teleport that ends the scene keeps its own hold on the player", async (t) => {
  const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
  const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");
  for (const tick of [1, 15, 32]) {
    const f = actor(t, BESIDE_HOLE);
    await f.drink(1 + tick);
    TeleportHandler.teleport(f.p, new core.Location(...LUMBRIDGE), TeleportType.NORMAL, false);
    f.ticks();
    assert.deepEqual([f.p.getMovementQueue().isMovementBlocked(), f.p.isUntargetable()], [true, true], `at ${tick}`);
  }
});

test("hits that come in meanwhile land once the player is free", async (t) => {
  const f = actor(t, BESIDE_HOLE), full = f.p.getHitpoints();
  const hit = () => f.p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(2, core.HitMask.RED), new core.HitDamage(2, core.HitMask.RED)]);
  await f.drink();
  hit();
  f.ticks(20);
  hit();
  f.ticks(FREE - 21);
  assert.equal(f.p.getHitpoints(), full);
  f.ticks(2);
  assert.deepEqual([f.p.getHitpoints(), f.where()], [full - 8, IN_THE_HOLE]);
});

test("hits that came in land at once when the scene ends early", async (t) => {
  for (const tick of [1, 15, 30]) {
    const f = actor(t, BESIDE_HOLE), full = f.p.getHitpoints();
    await f.drink();
    f.p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(2, core.HitMask.RED)]);
    f.ticks(tick);
    assert.equal(f.p.getHitpoints(), full, `at ${tick}: held`);
    f.p.moveTo(new core.Location(...LUMBRIDGE));
    f.ticks(2);
    assert.equal(f.p.getHitpoints(), full - 2, `at ${tick}`);
  }
});

test("a death ends the scene at once and gives the potion back before the death takes the items, until the hole", async (t) => {
  const { all, screen } = await onEachTick(t, (f) => { f.p.setHitpoints(0); f.p.appendDeath(); });
  for (const [tick, f] of all.entries()) {
    assert.ok(!inTheHole(f) && !f.p.getPrivateArea(), `at ${tick}: respawned`);
    assert.deepEqual([...f.pack()].sort(), (tick >= HOLE ? used() : kept()).filter(Boolean).sort(), `at ${tick}`);
    const heard = f.heard();
    assert.deepEqual([heard.includes(AURA), heard.includes(WORN_OFF)], [false, false], `at ${tick}: lines`);
    await free(f, screen, `at ${tick}`);
  }
});

test("a death's grave stands in the room, and the screen is clear while they die", async (t) => {
  for (const tick of [0, 1, 2, 3, 15, 30]) {
    const f = actor(t, BESIDE_HOLE, [POTION, ...Array(8).fill(core.ItemIdentifiers.RUNE_PLATEBODY)]), screen = f.screen.screen();
    await f.drink(1 + tick);
    f.p.setHitpoints(0);
    f.p.appendDeath();
    f.ticks(3);
    assert.deepEqual(f.screen.screen(), screen, `at ${tick}: while they die`);
    f.ticks(20);
    const markers = { player: f.p };
    PM.emitCustomEvent("world-map:markers", markers);
    assert.deepEqual(markers.grave && [markers.grave.x, markers.grave.y, markers.grave.z], BESIDE_HOLE, `at ${tick}`);
  }
});

test("a server that stops in the tick of a death gives the potion back, and the death goes on", async (t) => {
  for (const tick of [0, 1, 2, 15, 30]) {
    const f = actor(t, BESIDE_HOLE), screen = f.screen.screen();
    await f.drink(1 + tick);
    f.p.setHitpoints(0);
    f.p.appendDeath();
    PM.emitServerShutdown({ timestamp: Date.now() });
    f.p.getSession().flushPackets();
    assert.deepEqual([f.pack(), inTheHole(f), f.p.getPrivateArea(), f.screen.screen()], [[POTION], false, null, screen], `at ${tick}`);
    f.ticks(25);
    assert.ok(!inTheHole(f) && f.p.getHitpoints() > 0, `at ${tick}: respawned`);
    assert.deepEqual(f.pack(), [POTION], `at ${tick}: respawned`);
    await free(f, screen, `at ${tick}`);
  }
});

test("with every place for a copy taken the player still ends in the hole, and the camera is left alone", async (t) => {
  const f = actor(t, BESIDE_HOLE, pack()), screen = f.screen.screen(), places = [];
  const logged = t.mock.method(console, "error", () => {});
  try {
    assert.throws(() => { for (;;) places.push(new core.TemplatedInstanceArea(1, 1)); }, /No templated instance allocation/);
    await f.drink(1 + FREE, 2);
  } finally {
    for (const place of places) place.destroy();
  }
  assert.equal(logged.mock.callCount(), 1, "the scene without a copy is logged once");
  logged.mock.restore();
  assert.deepEqual(f.screen.drain().filter(([what]) => what.startsWith("camera")), []);
  assert.deepEqual([f.where(), f.slots(6), f.heard()], [IN_THE_HOLE, used(), [DRINK, UNLOCKED]]);
  await free(f, screen, "in the hole");
});

test("cancelling the player's tasks on any tick changes nothing", async (t) => {
  const { all, screen } = await onEachTick(t, (f) => { core.TaskManager.cancelTasks(f.p); core.TaskManager.cancelTasks(f.p.getIndex()); });
  for (const [tick, f] of all.entries()) {
    assert.deepEqual([f.where(), f.slots(6)], [IN_THE_HOLE, used()], `at ${tick}`);
    await free(f, screen, `at ${tick}`);
  }
});

test("a stopping server ends it in the hole on any tick, and a stop that is called off leaves nothing behind", async (t) => {
  const all = [];
  let screen;
  for (let tick = FREE; tick >= 0; tick--) {
    const f = actor(t, BESIDE_HOLE, pack());
    screen ??= f.screen.screen();
    all.unshift(f);
  }
  // The first one is FREE ticks in as the last one clicks.
  for (let tick = FREE; tick >= 0; tick--) await all[tick].send(all[tick].click(POTION, "Drink", 2));
  PM.emitServerShutdown({ timestamp: Date.now() });
  for (const [tick, f] of all.entries()) {
    assert.deepEqual([f.where(), f.slots(6)], [IN_THE_HOLE, used()], `at ${tick}`);
    if (tick % 4 === 0) {
      const g = actor(t, BESIDE_HOLE, [], { save: f.save() });
      assert.deepEqual([g.where(), g.slots(6)], [IN_THE_HOLE, used()], `at ${tick}, back`);
    }
  }
  ticks(5);
  for (const [tick, f] of all.entries()) await free(f, screen, `at ${tick}`);
});

// ------------------------------------------------------------------ the room's line, and the potion wearing off

const inTheRoom = (f) => { const [x, y, z] = f.where(); return x >= 2901 && x <= 2903 && y >= 3466 && y <= 3467 && z === 0; };

/** Sends each packet of `way` in a tick of its own (null: none). Returns the ticks after a step into the room, and those with its line. */
async function entries(f, way) {
  const due = [], came = [];
  let inside = inTheRoom(f);
  for (const [tick, packet] of way.entries()) {
    if (typeof packet === "function") packet();
    await f.send(packet && typeof packet === "object" ? packet : []);
    if (inTheRoom(f) && !inside) due.push(tick + 1);
    inside = inTheRoom(f);
    const lines = f.screen.chat.splice(0).filter(([, line]) => line === AURA);
    assert.ok(lines.every(([type]) => type === 0) && lines.length < 2, "one game message");
    if (lines.length) came.push(tick);
  }
  return { due, came };
}

test("the room with the mouse hole gives its line a tick after each step in, once, from the quest's start on and after it", async (t) => {
  const move = (worldX, worldY) => ({ type: "move", worldX, worldY, modifierFlags: 0, run: false });
  const door = { type: "object_option", id: 24686, x: 2902, y: 3467, clickType: 1 };
  const wait = (count) => Array(count).fill(null);
  for (const stage of [STAGE.NONE, STAGE.STARTED, STAGE.PENDANT, STAGE.COMPLETE]) {
    const f = actor(t, [2902, 3469, 0], [], { stage });
    const { due, came } = await entries(f, [
      door, ...wait(4), move(2903, 3466), ...wait(40), move(2902, 3469), ...wait(4), move(2901, 3466), ...wait(5),
      ...[[2901, 3465, 0], [2901, 3466, 1], [2901, 3465, 0], [2901, 3466, 0]].flatMap((to) => [() => f.p.moveTo(new core.Location(...to)), ...wait(3)]),
    ]);
    assert.equal(due.length, 3, `stage ${stage}: in through the door twice and from the garden`);
    assert.deepEqual(came, stage === STAGE.NONE ? [] : due, `stage ${stage}`);
  }
});

test("logging in in the room gives its line once", async (t) => {
  const f = actor(t, [2903, 3467, 0], []), g = actor(t, BESIDE_HOLE, [], { save: f.save() });
  assert.deepEqual(g.arrived.filter((line) => line === AURA), [AURA]);
  assert.deepEqual(g.screen.drain(), []);
  g.ticks(10);
  assert.deepEqual(g.heard(), []);
});

test("a teleport out of the hole says that the potion has worn off as the player lands, after the necklace's own line", async (t) => {
  const NECKLACE = core.ItemIdentifiers.GAMES_NECKLACE_4_;
  const rub = (f) => ({ ...f.click(NECKLACE, "Rub"), subOpId: 1 });
  const f = actor(t, BESIDE_HOLE, [POTION, NECKLACE]);
  await f.drink(1 + FREE);
  f.screen.chat.splice(0);
  await f.send(rub(f), 0);
  for (let tick = 0; tick < 10 && inTheHole(f); tick++) {
    assert.ok(!f.heard().includes(WORN_OFF), `not ${tick} ticks after the click`);
    f.ticks();
  }
  assert.ok(f.p.getLocation().isWithinDistance(new core.Location(2897, 3551, 0), 3), "in Burthorpe");
  const landing = f.screen.chat.splice(0); // and then the tracks that the new place unlocks
  assert.deepEqual(landing.slice(0, 2), [[0, "Your games necklace has three uses left."], [0, WORN_OFF]]);
  f.ticks(2);
  await f.send(rub(f), 10);
  assert.ok(!f.heard().includes(WORN_OFF), "a teleport from elsewhere");
});

test("the hole's own way out and a death in it give no line", async (t) => {
  const f = actor(t, IN_THE_HOLE, []), g = actor(t, IN_THE_HOLE, []);
  await f.send({ type: "object_option", id: 24799, x: 2275, y: 5528, clickType: 1 }, 5);
  g.p.setHitpoints(0);
  g.p.appendDeath();
  g.ticks(20);
  assert.deepEqual([f.where(), inTheHole(g)], [[2907, 9876, 0], false]);
  for (const { heard } of [f, g]) assert.ok(!heard().includes(WORN_OFF));
});
