// Run after `yarn build`: node --test tests/construction-treasure-chest.test.cjs
// A guest at a POH treasure chest in challenge mode, from the user's rsprox capture (local rec
// 1001168, rev 230): refusals at ticks 58 and 116; the take at tick 281 (message, human_lockedchest,
// synth 2419 and the open loc on the click, "<name> has reached the treasure: Coins x N" the next
// tick); the open crate back to closed 9 ticks later (290, 300); Open/Search on an empty chest at
// ticks 291-296 ("The prize chest is empty." with emote_cry on the next tick). The lever's
// "Challenge mode is on." / "Treasure: Coins x N" / "Challenge mode has ended." at ticks 115, 209, 242.
// Real engine: every plugin, real Players, a real house instance with a treasure room and real packets.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, C, House, Instance, Dungeon, Data;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Dungeon = require("../plugins/skills/construction/Dungeon.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 7311;
function player(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.getSession().setPlayer?.(p);
  p.setUsername(`${name}${nextIndex++}`);
  p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  t.after(() => { core.TaskManager.cancelTasks(p); core.World.getPlayers().remove(p); });
  const sent = [];
  const sender = p.getPacketSender();
  const through = (method, record) => {
    const real = sender[method].bind(sender);
    t.mock.method(sender, method, (...args) => { sent.push(record(...args)); return real(...args); });
  };
  through("sendMessage", (text) => ({ message: text }));
  through("sendSound", (id) => ({ sound: id }));
  through("sendObject", (object) => ({ loc: object.getId() }));
  t.mock.method(p, "performAnimation", (animation) => { sent.push({ seq: animation.getId() }); });
  return { p, sent };
}

/** An owner in their house (not building) with a treasure room holding `piece`, and a guest beside the chest. */
function treasureRoom(t, piece = "WOODEN_CRATE", coins = 5000, { guardian = null } = {}) {
  const owner = player(t, "chestowner");
  const save = Instance.createDefaultHouseSave();
  save.rooms[0][4][6] = { roomKey: "TREASURE_ROOM", rotation: 0, furniture: { TREASURE: piece, ...(guardian ? { TREASURE_BOSS: guardian } : {}) } };
  save.rooms[1][4][6] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: { LEVER: "OAK_LEVER" } };
  save.treasure = { coins, addedAt: 0 };
  owner.p.setAttribute("construction:house", save);
  owner.p.moveTo(new core.Location(2954, 3224, 0));
  owner.p.setNeedsPlacement(false);
  t.after(() => House.releaseHouse(owner.p, true));
  assert.equal(House.enterHouse(owner.p, false), true);
  const house = House.houseFor(owner.p);
  t.mock.method(House, "saveHouse", () => {});
  const drawn = (key) => house.furnitureObjects.find((object) => Data.BUILDABLE_BY_KEY.get(key).objectIds.includes(object.getId()));
  const chest = drawn(piece);
  assert.ok(chest, `${piece} is drawn`);
  const lever = drawn("OAK_LEVER");
  assert.ok(lever, "the lever is drawn");
  const guest = player(t, "chestguest");
  house.enter(guest.p);
  const at = chest.getLocation();
  guest.p.moveTo(new core.Location(at.getX(), at.getY() - 1, at.getZ()));
  guest.p.setNeedsPlacement(false);
  return { owner, guest, house, chest, lever };
}

function click(who, object, clickType = 1) {
  const at = object.getLocation();
  const event = { player: who.p, object, objectId: object.getId(), clickType, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event);
  return event;
}

function ticks(count) {
  for (let i = 0; i < count; i++) { core.World.processCycle++; core.TaskManager.process(); }
}

const OPEN_CRATE = () => C.getLocId("poh_treasure_openwoodencrate");
const LOCKED_CHEST = () => C.getSeqId("human_lockedchest");
const CRY = () => C.getSeqId("emote_cry");
const drawnAt = (house, at) => [...house.furnitureObjects, ...house.extraObjects]
  .filter((object) => object.getLocation().getX() === at.getX() && object.getLocation().getY() === at.getY() && object.getLocation().getZ() === at.getZ())
  .map((object) => object.getId());
const messages = (who) => who.sent.filter((entry) => entry.message !== undefined).map((entry) => entry.message);

test("a guest outside challenge mode, or with the guardian alive, gets the captured refusals", (t) => {
  const { guest, house, chest } = treasureRoom(t, "WOODEN_CRATE", 5000, { guardian: "DEMON" });
  click(guest, chest);
  assert.deepEqual(messages(guest), ["Guests can only open the chest when the house is in challenge mode."]);
  Dungeon.setChallengeMode(house, true);
  guest.sent.length = 0;
  click(guest, chest);
  assert.deepEqual(messages(guest), ["You must defeat the guardian before you can open the chest."]);
  assert.equal(guest.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 0);
  assert.equal(house.save.treasure.coins, 5000);
});

test("a guest's Open takes the treasure: message, seq, sound and the open crate, then the broadcast", (t) => {
  const { owner, guest, house, chest } = treasureRoom(t);
  Dungeon.setChallengeMode(house, true);
  const at = chest.getLocation();
  assert.equal(core.RegionManager.blocked(at, house), true, "the closed chest is solid");
  click(guest, chest);
  assert.equal(core.RegionManager.blocked(at, house), true, "the open chest is as solid");
  assert.equal(guest.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 5000);
  assert.equal(house.save.treasure.coins, 0);
  assert.deepEqual(guest.sent.filter((e) => e.loc === undefined), [
    { message: "In the chest you find 5,000 coins!" }, { seq: LOCKED_CHEST() }, { sound: 2419 },
  ]);
  assert.ok(guest.sent.some((e) => e.loc === OPEN_CRATE()), "the open crate is sent");
  assert.deepEqual(drawnAt(house, at), [OPEN_CRATE()]);
  const name = guest.p.getDisplayName();
  assert.ok(!messages(owner).some((m) => m.includes("reached the treasure")), "not before the next tick");
  ticks(1);
  for (const who of [guest, owner]) assert.ok(messages(who).includes(`${name} has reached the treasure: Coins x 5,000`));
  ticks(7);
  assert.deepEqual(drawnAt(house, at), [OPEN_CRATE()], "still open 8 ticks on");
  ticks(1);
  assert.deepEqual(drawnAt(house, at), [chest.getId()], "closed again 9 ticks after opening");
  assert.equal(core.RegionManager.blocked(at, house), true, "and still solid");
});

test("the looter logging out on the take tick still leaves the broadcast for the house", (t) => {
  const { owner, guest, house, chest } = treasureRoom(t);
  Dungeon.setChallengeMode(house, true);
  click(guest, chest);
  const name = guest.p.getDisplayName();
  core.TaskManager.cancelTasks(guest.p);
  ticks(1);
  assert.ok(messages(owner).includes(`${name} has reached the treasure: Coins x 5,000`));
});

test("the owner's Open outside challenge mode says the amount and opens the chest for 9 ticks; not in challenge mode", (t) => {
  const { owner, house, chest } = treasureRoom(t, "WOODEN_CRATE", 2500);
  const at = chest.getLocation();
  click(owner, chest);
  assert.deepEqual(drawnAt(house, at), [OPEN_CRATE()], "recs 2902 tick 937, 2904 tick 60");
  assert.equal(house.save.treasure.coins, 2500, "nothing taken");
  const open = house.extraObjects.find((object) => object.getId() === OPEN_CRATE());
  owner.sent.length = 0;
  click(owner, open);
  assert.equal(owner.sent.filter((e) => e.seq !== undefined || e.sound !== undefined).length, 0, "the owner's Search only says the amount");
  ticks(9);
  assert.deepEqual(drawnAt(house, at), [chest.getId()]);
  Dungeon.setChallengeMode(house, true);
  owner.sent.length = 0;
  click(owner, chest);
  assert.deepEqual(messages(owner), ["Only guests can open the chest when the house is in challenge mode."]);
  assert.deepEqual(drawnAt(house, at), [chest.getId()], "rec 2904 tick 2315: no loc change");
});

test("the owner can add coins on the chest their own Open left standing open", (t) => {
  const { owner, house, chest } = treasureRoom(t, "WOODEN_CRATE", 1000);
  const at = chest.getLocation();
  click(owner, chest);
  const open = house.extraObjects.find((object) => object.getId() === OPEN_CRATE());
  assert.ok(open, "the owner's Open opened the crate");
  owner.p.getInventory().adds(core.ItemIdentifiers.COINS, 3000);
  owner.sent.length = 0;
  const event = { player: owner.p, object: open, objectId: open.getId(), itemId: core.ItemIdentifiers.COINS, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitItemOnObject(event);
  assert.equal(event.handled, true);
  assert.equal(house.save.treasure.coins, 4000);
  assert.deepEqual(messages(owner), ["You add 3,000 coins to your treasure."]);
});

test("Open and Search on an empty chest: seq and sound, then the empty line and a cry; Search doesn't extend it", (t) => {
  const { guest, house, chest } = treasureRoom(t, "WOODEN_CRATE", 0);
  Dungeon.setChallengeMode(house, true);
  const at = chest.getLocation();
  click(guest, chest);
  assert.deepEqual(guest.sent.filter((e) => e.loc === undefined), [{ seq: LOCKED_CHEST() }, { sound: 2419 }]);
  ticks(1);
  assert.deepEqual(guest.sent.filter((e) => e.loc === undefined).slice(2), [{ message: "The prize chest is empty." }, { seq: CRY() }]);
  ticks(1);
  const open = house.extraObjects.find((object) => object.getId() === OPEN_CRATE());
  assert.ok(open, "the open crate stands");
  guest.sent.length = 0;
  const search = click(guest, open);
  assert.equal(search.handled === true || guest.sent.length > 0, true, "Search is handled");
  assert.deepEqual(guest.sent, [{ seq: LOCKED_CHEST() }, { sound: 2419 }]);
  ticks(1);
  assert.deepEqual(guest.sent.slice(2), [{ message: "The prize chest is empty." }, { seq: CRY() }]);
  // Rec 1001168 tick 296: a Search on the tick the empty line arrives is dropped.
  click(guest, open);
  assert.equal(guest.sent.length, 4, "no second seq or synth");
  ticks(1);
  assert.equal(guest.sent.length, 4, "no second empty line");
  ticks(4); // 8 ticks since the Open
  assert.deepEqual(drawnAt(house, at), [OPEN_CRATE()]);
  ticks(1);
  assert.deepEqual(drawnAt(house, at), [chest.getId()], "the first open's 9 ticks still end it");
});

test("treasure the owner adds while the crate stands open comes out of a Search", (t) => {
  const { guest, house, chest } = treasureRoom(t, "OAK_CHEST", 0);
  Dungeon.setChallengeMode(house, true);
  click(guest, chest);
  const open = house.extraObjects.find((object) => object.getId() === C.getLocId("poh_treasure_oak_openchest"));
  assert.ok(open, "the oak chest's own open loc");
  house.save.treasure.coins = 1200;
  ticks(2); // past the empty line's tick, as the rec's Search at 293 after the Open at 291
  guest.sent.length = 0;
  click(guest, open);
  assert.equal(guest.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1200);
  assert.deepEqual(messages(guest), ["In the chest you find 1,200 coins!"]);
});

test("the lever's challenge mode lines name the treasure", (t) => {
  const { owner, guest, lever } = treasureRoom(t, "WOODEN_CRATE", 5000);
  const prompts = [];
  t.mock.method(require("../plugins/skills/construction/Core.Construction").api, "sendMultiChatboxPrompt",
    (player, title, ...pairs) => { prompts.push({ title, pairs }); });
  click(owner, lever, 2);
  assert.equal(prompts[0].title, "Select an option");
  assert.deepEqual(prompts[0].pairs.filter((_, i) => i % 2 === 0), ["Challenge mode", "PvP challenge mode"]);
  prompts[0].pairs[1]();
  for (const who of [owner, guest]) assert.deepEqual(messages(who).slice(-2), ["Challenge mode is on.", "Treasure: Coins x 5,000"]);
  click(owner, lever, 2);
  for (const who of [owner, guest]) assert.deepEqual(messages(who).slice(-1), ["Challenge mode has ended."]);
});

test("a building-mode rebuild shuts an open chest, so a removed room leaves no open loc behind", (t) => {
  const { owner, house, chest } = treasureRoom(t, "WOODEN_CRATE", 100);
  click(owner, chest);
  assert.ok(house.extraObjects.some((object) => object.getId() === OPEN_CRATE()));
  const at = chest.getLocation();
  house.buildingMode = true;
  t.after(() => { house.buildingMode = false; });
  house.rebuild(owner.p, true);
  assert.ok(!house.extraObjects.some((object) => object.getId() === OPEN_CRATE()));
  assert.deepEqual(drawnAt(house, at), [chest.getId()]);
  assert.equal(core.RegionManager.blocked(at, house), true);
});
