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
  t.mock.method(sender, "sendMessage", (text, ...rest) => { if (String(text).startsWith(LINE)) sent.push(["line", at(), String(text)]); return message(text, ...rest); });
  const script = sender.sendInterfaceScript.bind(sender);
  t.mock.method(sender, "sendInterfaceScript", (id, args, ...rest) => { if (id === 3343 && args?.[0] === "Collection Log") sent.push(["popup", at(), String(args?.[1] ?? "")]); return script(id, args, ...rest); });
  const sounds = [];
  const sound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (id, ...rest) => { sounds.push(id); return sound(id, ...rest); });
  t.after(() => {
    give = null;
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, sent, sounds };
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
  assert.deepEqual(f.sounds, [], "a new entry has no sound of its own (235/01043 t330, 224/01463 t2140)");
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

/** A no-input task, as the kill's roll runs from the NPC's death task. */
function inTask(f, fn) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, f.p, false); }
    execute() { this.stop(); fn(); }
  })());
}

test("a champion scroll from a kill: the popup on the line's tick (7 of 7 recorded, 242/920224 t350)", async (t) => {
  const f = actor(t);
  const Common = require("../plugins/minigames/championschallenge/Common.ChampionsChallenge");
  const { QUEST_POINTS_ATTRIBUTE } = require("../plugins/quests/QuestRuntime");
  const [scroll] = Common.byScroll.keys();
  f.p.setAttribute(QUEST_POINTS_ATTRIBUTE, 32);
  const npc = PM.spawnNpc({ id: core.NpcIdentifiers.CHICKEN, x: HOME[0] + 1, y: HOME[1], z: 0, wanderRadius: 0 }, "ClogPopupProbe");
  t.after(() => core.World.getNpcs().remove(npc));
  // The kill's roll with the scroll in it, read by the Champions' Challenge gate and then the log.
  const drops = [{ itemId: scroll, amount: 1 }];
  inTask(f, () => api.emitCustomEvent("npc-drops:roll", { player: f.p, npc, drops }));
  for (let i = 0; i < 4; i++) { tick(f); await new Promise(setImmediate); }
  assert.equal(drops.length, 1, "the gate keeps the scroll for an eligible player");
  assert.equal(lines(f).length, 1, "the line once");
  assert.equal(popups(f).length, 1, "the popup once");
  assert.equal(popups(f)[0][1], lines(f)[0], "on the line's tick");
});

test("sorting salvage at a station: the popup a tick after the line (7 of 7 recorded, 242/900184 t875)", async (t) => {
  const f = actor(t);
  const STATION = 60462;
  const SMALL_SALVAGE = 32847;
  const BOAT_BOTTLE = 31989; // Small salvage's first pre-roll, a collection log item
  assert.equal(core.ObjectDefinition.forId(STATION).getName(), "Salvaging station");
  f.p.getSkillManager().addExperience(core.Skill.SAILING, 13034431, true);
  f.p.getInventory().add(new core.Item(SMALL_SALVAGE, 1), true);
  const object = new core.GameObject(STATION, new core.Location(HOME[0] + 2, HOME[1], 0), 10, 0);
  core.ObjectManager.register(object, true);
  t.after(() => core.ObjectManager.deregister(object, true));
  const random = Math.random;
  // The sort's own rolls at 0 (Small salvage's first pre-roll); every other roll as ever.
  Math.random = () => (/\brollLoot\b/.test(new Error().stack) ? 0 : random());
  t.after(() => { Math.random = random; });
  await f.c.dispatch([{ type: "object_option", id: STATION, x: object.getLocation().getX(), y: object.getLocation().getY(), clickType: 1, action: "Sort-salvage" }]);
  const bottlePopup = () => popups(f).some(([, , text]) => text.includes("Boat bottle"));
  for (let i = 0; i < 60 && !bottlePopup(); i++) tick(f);
  Math.random = random;
  assert.equal(f.p.getInventory().getAmount(BOAT_BOTTLE), 1, "the sort found the bottle");
  const name = core.ItemDefinition.forId(BOAT_BOTTLE).getName();
  const line = f.sent.filter(([kind, , text]) => kind === "line" && text.includes(name));
  const popup = popups(f).filter(([, , text]) => text.includes(name));
  assert.equal(line.length, 1, "the bottle's line once");
  assert.equal(popup.length, 1, "the bottle's popup once");
  assert.equal(popup[0][1], line[0][1] + 1, "a tick after the line");
});

/** A Doom run with its first delve beaten and Mokhaiotl cloth in the loot, the screen open, no popup showing. */
async function doomAtHole(t, f, { cloth = true } = {}) {
  const Run = require("../plugins/bosses/doom/Run.DoomOfMokhaiotl");
  const Rewards = require("../plugins/bosses/doom/Rewards.DoomOfMokhaiotl");
  const Loot = require("../plugins/bosses/doom/Loot.DoomOfMokhaiotl");
  core.RegionManager.loadMapFiles(1311, 9559);
  const run = Run.start(f.p, { random: () => 0.99 });
  t.after(() => { if (Run.runOf(f.p)) run.end("exit"); });
  f.p.setLocation(new core.Location(1311, 9561, 0));
  tick(f, 3);
  assert.ok(run.boss, "the Doom surfaced");
  run.attacks.active = false;
  run.hazards.nextLarvaAt = Infinity;
  const roll = Loot.roll;
  t.mock.method(Loot, "roll", (...args) => {
    const rolled = roll(...args);
    rolled.items = rolled.items.filter((item) => !Loot.UNIQUES.some(([id]) => id === item.id));
    if (cloth) rolled.items.push({ id: Loot.ITEM.MOKHAIOTL_CLOTH, amount: 1 });
    return rolled;
  });
  run.defeated();
  tick(f, 6); await new Promise(setImmediate);
  // The delve's own popups (Combat Achievements) close first, as in 235/03340 before its claim.
  const queue = () => require("../plugins/interface/Notifications.plugin")._test.queues.get(f.p);
  for (let i = 0; i < 80 && queue()?.showing; i++) tick(f);
  assert.ok(!queue()?.showing, "no popup showing before the claim");
  Rewards.openHole(run);
  const scripts = [];
  const sender = f.p.getPacketSender();
  const script = sender.sendClientScript.bind(sender);
  t.mock.method(sender, "sendClientScript", (id, ...args) => { scripts.push([id, ...args]); return script(id, ...args); });
  const click = (component) => f.c.dispatch([{ type: "widget_action", widgetId: (Rewards.INTERFACE << 16) | component, groupId: Rewards.INTERFACE, childId: component, buttonNum: 1 }]);
  const answer = (amount) => f.c.dispatch([{ type: "dialogue_amount", amount }]);
  return { run, Rewards, Loot, scripts, click, answer };
}

const popupText = (scripts) => scripts.filter(([id]) => id === 4212).map(([, text]) => text);

test("the Doom of Mokhaiotl: Claim asks first; Cancel keeps the screen, Confirm claims and logs, the popup on the line's tick (235/03340 t3322, t3695)", async (t) => {
  const f = actor(t);
  const { run, Rewards, scripts, click, answer } = await doomAtHole(t, f);
  assert.equal(lines(f).length, 0, "nothing is logged on the kill");
  await click(Rewards.COMPONENT.CLAIM);
  tick(f);
  assert.deepEqual(popupText(scripts), ["Are you sure you want to claim your loot?|Claiming your loot early will <col=ffff00>forfeit your run</col>, not allowing you to proceed any further.|Cancel|Confirm"]);
  assert.equal(scripts.find(([id]) => id === 4212)[2], (Rewards.INTERFACE << 16) | 4, "drawn into 919:4");
  assert.equal(run.stage, "hole", "nothing claimed yet");
  await answer(0);
  tick(f, 2);
  assert.equal(run.stage, "hole", "Cancel claims nothing");
  assert.equal(f.p.getInterfaceId(), Rewards.INTERFACE, "the screen stays open");
  assert.equal(lines(f).length, 0, "nothing logged on Cancel");
  await click(Rewards.COMPONENT.CLAIM);
  tick(f);
  await answer(1);
  tick(f, 3); await new Promise(setImmediate);
  assert.equal(run.stage, "claimed");
  assert.ok(scripts.some(([id, screen]) => id === 7928 && screen === 1), "the claiming screen (script 7928 [1])");
  assert.ok(lines(f).length >= 1, "the loot is logged on the confirm");
  const claimed = f.sent.find(([kind]) => kind === "line");
  const popup = popups(f).find(([, , text]) => text.includes(claimed[2].replace(/^.*<col=ff0000>|<\/col>$/g, "")));
  assert.ok(popup, "its popup came");
  assert.equal(popup[1], claimed[1], "the popup on the line's tick");
});

test("the Doom of Mokhaiotl: Descend with a unique in the loot asks with the risk popup; Cancel stays, Descend jumps (235/03342 t243-t246)", async (t) => {
  const f = actor(t);
  const { run, Rewards, scripts, click, answer } = await doomAtHole(t, f);
  await click(Rewards.COMPONENT.DESCEND);
  tick(f);
  assert.deepEqual(popupText(scripts), ["Are you sure you want to risk your loot?|Your loot contains <col=ffff00>Mokhaiotl cloth</col>! Are you sure you want to descend further?|Cancel|Descend"]);
  assert.equal(run.stage, "hole");
  await answer(0);
  tick(f);
  assert.equal(run.stage, "hole", "Cancel keeps the player at the hole");
  assert.equal(f.p.getInterfaceId(), Rewards.INTERFACE, "the screen stays open");
  await click(Rewards.COMPONENT.DESCEND);
  tick(f);
  await answer(1);
  tick(f);
  assert.notEqual(run.stage, "hole", "Descend jumps further into the burrow");
});

test("the Doom of Mokhaiotl: Descend with no unique in the loot goes straight down, no popup", async (t) => {
  const f = actor(t);
  const { run, Rewards, scripts, click } = await doomAtHole(t, f, { cloth: false });
  await click(Rewards.COMPONENT.DESCEND);
  tick(f);
  assert.deepEqual(popupText(scripts), []);
  assert.notEqual(run.stage, "hole");
});

test("the Gauntlet's Reward Chest: opened on the click's tick, the loot and its log line a tick later (126 of 126 recorded, 237/01158 t6313-t6314)", async (t) => {
  const f = actor(t);
  const Rewards = require("../plugins/minigames/gauntlet/Rewards.Gauntlet");
  const CHEST = 37341;
  const object = new core.GameObject(CHEST, new core.Location(HOME[0] + 2, HOME[1], 0), 10, 0);
  core.ObjectManager.register(object, true);
  t.after(() => core.ObjectManager.deregister(object, true));
  Rewards.setReward(f.p, "corrupted", "completed");
  // The chest's own rolls at 0, so a collection log item (a crystal seed) comes; every other roll as ever.
  const random = Math.random;
  t.mock.method(Math, "random", () => (/\brollReward\b/.test(new Error().stack) ? 0 : random()));
  const said = [];
  const sender = f.p.getPacketSender();
  const message = sender.sendMessage;
  t.mock.method(sender, "sendMessage", function (text, ...rest) { said.push([String(text), core.World.getProcessCycle()]); return message.call(this, text, ...rest); });
  const rolls = [];
  api.onCustomEvent("npc-drops:roll", ({ player }) => { if (player === f.p) rolls.push(core.World.getProcessCycle()); });
  await f.c.dispatch([{ type: "object_option", id: CHEST, x: object.getLocation().getX(), y: object.getLocation().getY(), clickType: 1, action: "Open" }]);
  for (let i = 0; i < 12 && rolls.length === 0; i++) tick(f);
  tick(f);
  const opened = said.find(([text]) => text === "You open the chest.");
  const treasure = said.find(([text]) => text === "You find some treasure in the chest!");
  assert.ok(opened && treasure, "both lines");
  assert.equal(rolls.length, 1, "one roll");
  assert.equal(rolls[0], opened[1] + 1, "the loot a tick after the open");
  assert.equal(treasure[1], opened[1] + 1, "the treasure line with it");
  const logged = lines(f);
  assert.ok(logged.length >= 1, "the cape is a new log item");
  assert.equal(logged[0], opened[1] + 1, "its log line a tick after the open");
});
