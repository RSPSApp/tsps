// Run after `yarn build`: node --test tests/house-guest-drop-warning.test.cjs
// An item a guest drops in someone else's house asks first (rsprox.net 2529 and 2530, rev 229): the owner's name in a
// message box, then "Put it down." or "Don't put it down.". A yes holds for that house until the guest's next login. The
// owner's own drops, and any drop outside, ask nothing. Real engine: every plugin loaded, real Players, the client's own
// Drop and answers.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const INVENTORY = 3214;
const DROP_ITEM = 2739; // Sound.DROP_ITEM
const MESBOX = 115;
const MESSAGE_BOX = 229;
const OPTION_BOX = 219;
const KICK = 7; // the owner's Kick on a guest
const CHOICES = 58; // the client script that fills it
const ANGLERFISH = 13441; // what 2529 drops
// The owner's name here is made up, of about the recorded one's width, so the box breaks where the recorded one does.
const TEXT = "Are you sure you want to put that down in Host's house? If you are expelled you will not be able to recover it.";
const BOX = "Are you sure you want to put that down in Host's house? If you<br>are expelled you will not be able to recover it.";
const PORTAL = [2954, 3224, 0]; // Rimmington's house portal

let core, House, Instance;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
});
after(() => PM.emitServerShutdown({}));

let next = 9700;
function actor(t, name = "guest" + next++) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(name);
  p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute("construction:house", Instance.createDefaultHouseSave());
  p.setLocation(new core.Location(...PORTAL));
  p.setNeedsPlacement(false);
  assert.equal(core.World.getPlayers().add(p), true);
  p.setRegistered(true);
  t.after(() => {
    const taskIndex = p.getIndex();
    try { PM.emitPlayerLogout({ player: p, username: name }); }
    finally {
      try { House.releaseHouse(p, true); } finally { core.World.getPlayers().remove(p); }
      core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(taskIndex);
    }
  });
  const f = { t, p, c: new ClientConnection(channel), typed: [], strings: [], scripts: [], sounds: [], floor: [] };
  f.c.player = p;
  const sender = p.getPacketSender();
  const watch = (method, log) => {
    const original = sender[method].bind(sender);
    t.mock.method(sender, method, (...args) => { log(...args); return original(...args); });
  };
  watch("sendTypedMessage", (type, text) => f.typed.push([type, text]));
  watch("sendString", (text) => f.strings.push(text));
  watch("sendClientScript", (...args) => f.scripts.push(args));
  watch("sendSoundEffect", (id) => f.sounds.push(id));
  const register = core.ItemOnGroundManager.registerLocation;
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, ...rest) => {
    if (owner === p) f.floor.push([item.getId(), item.getAmount()]);
    return register.call(core.ItemOnGroundManager, owner, item, ...rest);
  });
  return f;
}

/** A host at home, and a guest who has come in. */
function visit(t, { owner = actor(t, "Host"), guest = actor(t) } = {}) {
  assert.equal(House.enterHouse(owner.p, false), true);
  enter(guest, owner);
  return { owner, guest };
}
function enter(guest, owner) {
  House.visitHouse(guest.p, owner.p.getUsername(), null);
  assert.equal(House.houseFor(guest.p), House.houseFor(owner.p), "the guest is in");
  guest.p.setNeedsPlacement(false);
}
function leave(guest) {
  PM.emitCustomEvent("construction:exit-house", { player: guest.p, to: new core.Location(...PORTAL) });
  guest.p.setNeedsPlacement(false);
  assert.equal(House.houseFor(guest.p), null, "the guest is out");
}

/** The client's Drop on a fresh `id` in slot 0. */
function drop(f, id = ANGLERFISH, amount = 1) {
  for (const log of [f.typed, f.strings, f.scripts, f.sounds, f.floor]) log.length = 0;
  f.p.getInventory().setItem(0, new core.Item(id, amount));
  f.c.inventoryAction({ type: "inventory_action", widgetId: INVENTORY, slot: 0, itemId: id, option: "Drop" });
}
const slot0 = (f) => f.p.getInventory().getItems()[0]?.getId() ?? -1;
const box = (f) => f.p.getPacketSender().chatboxGroupId;

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  core.TaskManager.process();
}
const continueBox = (f) => send(f, { type: "dialogue_continue", widgetId: (MESSAGE_BOX << 16) | 4, childIndex: -1 });
const choose = (f, option) => send(f, { type: "dialogue_continue", widgetId: (OPTION_BOX << 16) | 1, childIndex: option });

function asked(f, id = ANGLERFISH) {
  assert.equal(box(f), MESSAGE_BOX, "the message box is open");
  assert.equal(slot0(f), id, "the item stays in its slot");
  assert.deepEqual(f.floor, [], "nothing on the ground");
  assert.ok(!f.sounds.includes(DROP_ITEM), "no drop sound");
}
function landed(f, id = ANGLERFISH, amount = 1) {
  assert.deepEqual(f.floor, [[id, amount]], "on the ground once");
  assert.equal(slot0(f), -1, "the slot is empty");
  assert.ok(f.sounds.includes(DROP_ITEM), "the drop sound");
}
function unasked(f, id = ANGLERFISH) {
  drop(f, id);
  assert.ok(!f.typed.some(([, text]) => /Are you sure/.test(text)), JSON.stringify(f.typed));
  landed(f, id);
}

test("a guest's drop asks with the recorded box and options, and \"Put it down.\" drops it: rsprox.net 2529, t2696-2700", async (t) => {
  const { guest } = visit(t);
  drop(guest);
  asked(guest);
  assert.deepEqual(guest.typed, [[MESBOX, TEXT]]);
  assert.ok(guest.strings.includes(BOX), JSON.stringify(guest.strings));
  await continueBox(guest);
  assert.equal(box(guest), OPTION_BOX);
  assert.deepEqual(guest.scripts.filter(([script]) => script === CHOICES), [[CHOICES, "Select an option", "Put it down.|Don't put it down."]]);
  assert.deepEqual(guest.floor, [], "not before the answer");
  await choose(guest, 1);
  landed(guest);
  assert.notEqual(box(guest), OPTION_BOX, "the box closes");
});

test("\"Don't put it down.\" keeps the item, and the next drop asks again", async (t) => {
  const { guest } = visit(t);
  drop(guest);
  await continueBox(guest);
  await choose(guest, 2);
  assert.equal(slot0(guest), ANGLERFISH);
  assert.deepEqual(guest.floor, []);
  assert.notEqual(box(guest), OPTION_BOX, "the box closes");
  drop(guest);
  asked(guest);
});

test("walking away from the box keeps the item, and the next drop asks again: rsprox.net 2530, t936 and t1828", async (t) => {
  const { guest } = visit(t);
  drop(guest);
  asked(guest);
  guest.p.getPacketSender().sendInterfaceRemoval();
  assert.equal(slot0(guest), ANGLERFISH);
  assert.deepEqual(guest.floor, []);
  drop(guest);
  asked(guest);
});

test("after a yes that house doesn't ask again, nor on the next visit: rsprox.net 2529, t2718 and t2838", async (t) => {
  const { owner, guest } = visit(t);
  drop(guest);
  await continueBox(guest);
  await choose(guest, 1);
  unasked(guest);
  leave(guest);
  enter(guest, owner);
  unasked(guest);
});

test("a new login asks again, and so does another owner's house", async (t) => {
  const { owner, guest } = visit(t);
  drop(guest);
  await continueBox(guest);
  await choose(guest, 1);
  leave(guest);
  const other = actor(t, "Other owner");
  assert.equal(House.enterHouse(other.p, false), true);
  enter(guest, other);
  drop(guest);
  asked(guest);
  assert.match(guest.typed[0][1], /^Are you sure you want to put that down in Other owner's house\?/i);
  leave(guest);
  PM.emitPlayerLogin({ player: guest.p, username: guest.p.getUsername() });
  enter(guest, owner);
  drop(guest);
  asked(guest);
});

test("the owner's own drops, and a guest's outside the house, ask nothing", async (t) => {
  const { owner, guest } = visit(t);
  unasked(owner);
  leave(guest);
  unasked(guest);
});

test("a guest expelled with the box open keeps the item", async (t) => {
  const { owner, guest } = visit(t);
  drop(guest);
  await continueBox(guest);
  PM.emitCustomEvent("player:option-route", { player: owner.p, target: guest.p, option: KICK, handled: false });
  assert.equal(House.houseFor(guest.p), null, "expelled");
  assert.notEqual(box(guest), OPTION_BOX, "the box closes");
  await choose(guest, 1);
  assert.equal(slot0(guest), ANGLERFISH);
  assert.deepEqual(guest.floor, []);
});

test("a valuable item asks its own question too, each once", async (t) => {
  const { guest } = visit(t);
  const WHIP = core.ItemIdentifiers.ABYSSAL_WHIP;
  guest.p.getPacketSender().sendVarbit(5411, 1);
  guest.p.getPacketSender().sendVarbit(5412, 1);
  drop(guest, WHIP);
  const seen = [];
  for (let step = 0; step < 6 && slot0(guest) === WHIP; step++) {
    seen.push(box(guest));
    if (box(guest) === OPTION_BOX) await choose(guest, 1);
    else await send(guest, { type: "dialogue_continue", widgetId: box(guest) << 16, childIndex: -1 });
  }
  landed(guest, WHIP);
  assert.equal(guest.typed.filter(([, text]) => text === TEXT).length, 1);
  assert.equal(guest.typed.filter(([, text]) => /considered <col=7f0000>valuable/.test(text)).length, 1, JSON.stringify([seen, guest.typed]));
});

test("what reaches the floor without Drop asks nothing: a full pack's overflow", (t) => {
  const { guest } = visit(t);
  for (let slot = 0; slot < 28; slot++) guest.p.getInventory().setItem(slot, new core.Item(ANGLERFISH, 1));
  guest.typed.length = 0; guest.floor.length = 0;
  guest.p.getInventory().forceAdd(guest.p, new core.Item(ANGLERFISH, 1));
  assert.deepEqual(guest.floor, [[ANGLERFISH, 1]]);
  assert.deepEqual(guest.typed, []);
});
