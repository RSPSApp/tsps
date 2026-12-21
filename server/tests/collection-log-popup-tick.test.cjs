// Run after `yarn build`: node --test tests/collection-log-popup-tick.test.cjs
//
// When the collection log popup opens (docs/collection-log.md). Live sends the popup (660, script 3343) a tick after
// the "New item added" line for an item that comes from a loc or NPC option (33 of 34 recorded: 227/00086 t13092, a
// Barrows chest's oploc), and on the line's tick after an interface click (35 of 49: 227/00091 t20343, a casket).
// Real Players, the engine's own object_option, npc_option and widget_action packets, and the loaded plugins; a
// probe handler stands in for content that hands an item over from the click.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const HOME = [3222, 3218];
/** Three collection log items (Zulrah's tanzanite fang, magic fang, serpentine visage). */
const ITEMS = [12922, 12932, 12927];
const LINE = "New item added to your collection log";
const PROBE_LOC = 33086;
const PROBE_BUTTON = (387 << 16) | 99;
let core, api, next = 5600;
let give = null;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
  api = PM.createApi("ClogPopupProbe");
  // Content that hands items over in the click's own handler.
  api.onObjectInteraction((event) => {
    if (event.objectId !== PROBE_LOC || !give) return;
    give(event.player);
    event.handled = true;
  });
  api.onNpcInteraction((event) => {
    if (event.npc?.getId?.() !== core.NpcIdentifiers.HANS || !give) return;
    give(event.player);
    event.handled = true;
  });
  api.onInterfaceActionButton(PROBE_BUTTON, (event) => {
    if (!give) return false;
    give(event.player);
    return true;
  });
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("clogpopup" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("ironman:initial-setup-pending", false);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const sent = [];
  const sender = p.getPacketSender();
  const at = () => core.World.getProcessCycle();
  const message = sender.sendMessage.bind(sender);
  t.mock.method(sender, "sendMessage", (text, ...rest) => { if (String(text).startsWith(LINE)) sent.push(["line", at()]); return message(text, ...rest); });
  const script = sender.sendInterfaceScript.bind(sender);
  t.mock.method(sender, "sendInterfaceScript", (id, args, ...rest) => { if (id === 3343) sent.push(["popup", at(), String(args?.[1] ?? "")]); return script(id, args, ...rest); });
  t.after(() => {
    give = null;
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, sent };
}

/** One tick in World.process's order: the task manager first, then the player's turn (input, walk-to, movement). */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.c.processTurnPackets();
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
  }
}

const obtainAll = (ids) => (player) => {
  for (const itemId of ids) api.emitCustomEvent("collection-log:obtain", { player, itemId, amount: 1 });
};

function probeLoc(t) {
  const object = new core.GameObject(PROBE_LOC, new core.Location(HOME[0] + 1, HOME[1], 0), 10, 0);
  core.ObjectManager.register(object, true);
  t.after(() => core.ObjectManager.deregister(object, true));
  return object;
}

const lines = (f) => f.sent.filter(([kind]) => kind === "line").map(([, at]) => at);
const popups = (f) => f.sent.filter(([kind]) => kind === "popup");

test("an item from a loc option: the line on its tick, the popup a tick later", async (t) => {
  const f = actor(t);
  const object = probeLoc(t);
  give = obtainAll([ITEMS[0]]);
  await f.c.dispatch([{ type: "object_option", id: PROBE_LOC, x: object.getLocation().getX(), y: object.getLocation().getY(), clickType: 1, action: "Open" }]);
  tick(f, 12);
  assert.equal(lines(f).length, 1, "the line once");
  assert.equal(popups(f).length, 1, "the popup once");
  assert.equal(popups(f)[0][1], lines(f)[0] + 1, "a tick after the line (227/00086 t13092)");
});

test("an item from an NPC option: the popup a tick after the line", async (t) => {
  const f = actor(t);
  const npc = PM.spawnNpc({ id: core.NpcIdentifiers.HANS, x: HOME[0] + 1, y: HOME[1], z: 0, wanderRadius: 0 }, "ClogPopupProbe");
  t.after(() => core.World.getNpcs().remove(npc));
  give = obtainAll([ITEMS[0]]);
  await f.c.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  tick(f, 4);
  assert.equal(lines(f).length, 1, "the line once");
  assert.equal(popups(f).length, 1, "the popup once");
  assert.equal(popups(f)[0][1], lines(f)[0] + 1, "a tick after the line");
});

test("an item from an interface click: the popup on the line's tick, as before", async (t) => {
  const f = actor(t);
  give = obtainAll([ITEMS[0]]);
  await f.c.dispatch([{ type: "widget_action", widgetId: PROBE_BUTTON, groupId: 387, childId: 99, buttonNum: 1 }]);
  tick(f, 2);
  assert.equal(lines(f).length, 1, "the line once");
  assert.equal(popups(f).length, 1, "the popup once");
  assert.equal(popups(f)[0][1], lines(f)[0], "on the line's tick (227/00091 t20343)");
});

test("several items from one loc option: every line on the tick, the popups queue from the next", async (t) => {
  const f = actor(t);
  const object = probeLoc(t);
  give = obtainAll(ITEMS);
  await f.c.dispatch([{ type: "object_option", id: PROBE_LOC, x: object.getLocation().getX(), y: object.getLocation().getY(), clickType: 1, action: "Open" }]);
  tick(f, 40);
  const at = lines(f);
  assert.equal(at.length, 3, "three lines");
  assert.ok(at.every((tickAt) => tickAt === at[0]), "all on the click's tick");
  const shown = popups(f);
  assert.equal(shown.length, 3, "three popups, one at a time");
  assert.equal(shown[0][1], at[0] + 1, "the first a tick after the lines");
  assert.ok(shown[1][1] > shown[0][1] && shown[2][1] > shown[1][1], "the rest behind it, in order");
  assert.deepEqual(shown.map(([, , text]) => text.replace(/<[^>]*>/g, "")),
    ITEMS.map((id) => `New item:${core.ItemDefinition.forId(id).getName()}`), "in the order obtained");
});

test("a player who leaves the world in that tick gets no popup, and the item is logged once", async (t) => {
  const f = actor(t);
  const object = probeLoc(t);
  give = obtainAll([ITEMS[0]]);
  await f.c.dispatch([{ type: "object_option", id: PROBE_LOC, x: object.getLocation().getX(), y: object.getLocation().getY(), clickType: 1, action: "Open" }]);
  let tickOfLine = -1;
  for (let i = 0; i < 12 && tickOfLine < 0; i++) { tick(f); if (lines(f).length) tickOfLine = lines(f)[0]; }
  assert.ok(tickOfLine >= 0, "the line came");
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
  f.p.setRegistered(false);
  tick(f, 3);
  assert.equal(popups(f).length, 0, "no popup after leaving");
  assert.equal(lines(f).length, 1, "the line once");
  const logged = f.p.getAttribute("clog.items") ?? {};
  assert.equal(Number(logged[ITEMS[0]]), 1, "the item logged once");
});

test("an item from a kill's drop: the popup a tick after the line (349 of 382 recorded)", async (t) => {
  const f = actor(t);
  const npc = PM.spawnNpc({ id: core.NpcIdentifiers.CHICKEN, x: HOME[0] + 1, y: HOME[1], z: 0, wanderRadius: 0 }, "ClogPopupProbe");
  t.after(() => core.World.getNpcs().remove(npc));
  // The drop table's own roll, with a logged item put in as content edits a roll.
  const roll = (event) => { if (event.npc === npc && event.player === f.p) event.drops.push({ itemId: ITEMS[0], amount: 1 }); };
  api.onCustomEvent("npc-drops:roll", roll);
  // A killing blow from the player: the damage credited to them, the hit queued on the NPC.
  npc.getCombat().addDamage(f.p, npc.getHitpoints());
  npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(npc.getHitpoints(), core.HitMask.RED).setSource(f.p)]);
  for (let i = 0; i < 12 && popups(f).length === 0; i++) { tick(f); npc.process(); await new Promise(setImmediate); }
  tick(f, 2); await new Promise(setImmediate);
  assert.equal(lines(f).length, 1, "the line once");
  assert.equal(popups(f).length, 1, "the popup once");
  assert.equal(popups(f)[0][1], lines(f)[0] + 1, "a tick after the line");
});

test("an item with no client input (a skilling roll, a timer): the popup on the line's tick", async (t) => {
  const f = actor(t);
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, f.p, false); }
    execute() { this.stop(); obtainAll([ITEMS[0]])(f.p); }
  })());
  tick(f, 3);
  assert.equal(lines(f).length, 1, "the line once");
  assert.equal(popups(f).length, 1, "the popup once");
  assert.equal(popups(f)[0][1], lines(f)[0], "on the line's tick (Hespori seed, pets, marks of grace)");
});
