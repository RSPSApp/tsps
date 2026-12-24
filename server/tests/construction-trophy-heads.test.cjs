// Run after `yarn build`: node --test tests/construction-trophy-heads.test.cjs
//
// Skill hall head displays (loc 56110 teak, Trophies op). Jagex, Game Jam: POH Improvements
// (26 Feb 2025): in building mode, Trophies opens Mounted Trophies, then a stuffed head in the
// inventory is mounted. Wiki Head trophy space / Teak display (head trophy). Cache: CS2 7851
// copies inventory 93 onto poh_trophy_side:items; 7854 names Mount (op 1) and Examine (op 10).
// The clicks go in as decoded client messages with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const STUFFED_CRAWLING_HAND = 7982;
const TEAK_DISPLAY = 56110;
const CRAWLING_HAND_TEAK = 56113;
const MENU = 912;
const SIDE_ITEMS = (911 << 16) | 0;
const OP1_OP10 = (1 << 1) | (1 << 10);

let core, House, Instance;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 1;
function fixture(t, display = "HEAD_DISPLAY_TEAK", displayId = TEAK_DISPLAY) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`trophy${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player.getIndex());
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  player.getSkillManager()
    .setMaxLevels(core.Skill.CONSTRUCTION, 99, false)
    .setExperiences(core.Skill.CONSTRUCTION, core.SkillManager.getExperienceForLevel(99), false)
    .setCurrentLevel(core.Skill.CONSTRUCTION, 99, false)
    .setMaxLevels(core.Skill.SLAYER, 99, false)
    .setExperiences(core.Skill.SLAYER, core.SkillManager.getExperienceForLevel(99), false)
    .setCurrentLevel(core.Skill.SLAYER, 99, false);
  const save = Instance.createDefaultHouseSave();
  save.location = 6;
  save.rooms[1][4][6] = { roomKey: "SKILL_HALL_UP", rotation: 0, furniture: { HEAD_TROPHY: display } };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2542, 3096, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, true), true);
  const house = House.houseFor(player);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  const object = house.furnitureObjects.find(candidate => candidate.getId() === displayId);
  assert.ok(object, `the head display ${displayId} is drawn`);
  const at = object.getLocation();
  const location = { x: at.getX(), y: at.getY(), z: at.getZ() };
  player.moveTo(new core.Location(location.x, location.y + 1, location.z));
  const messages = [];
  t.mock.method(player, "sendMessage", (text) => { messages.push(text); });
  const flags = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendInterfaceFlagsRange", (uid, from, to, value, ...rest) => {
    flags.push([uid, from, to, value]);
    return sender;
  });
  return { player, connection, house, object, location, messages, flags,
    furniture: house.getFurnitureAt(location, object.getId(), object.getType()) };
}

function drawn(f) {
  return f.house.furnitureObjects.find(object => {
    const at = object.getLocation();
    return at.getX() === f.location.x && at.getY() === f.location.y && at.getZ() === f.location.z;
  })?.getId();
}

async function send(f, packet) {
  f.messages.length = 0;
  f.player.setNeedsPlacement(false);
  await f.connection.dispatch([packet]);
  for (let i = 0; i < 4; i++) {
    core.TaskManager.process();
    f.connection.processTurnPackets();
    const queue = f.player.getMovementQueue();
    queue.beginCycle();
    if (queue.hasPendingWork()) queue.process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.setNeedsPlacement(false);
  }
}

async function clickTrophies(f) {
  const id = drawn(f);
  const clickType = core.ObjectDefinition.forId(id).getInteractions().indexOf("Trophies") + 1;
  assert.ok(clickType > 0, `Trophies on loc ${id}`);
  await send(f, { type: "object_option", id, x: f.location.x, y: f.location.y, clickType });
}

test("Trophies on a teak head display opens Mounted Trophies and enables Mount on the side panel", async (t) => {
  const f = fixture(t);
  assert.equal(drawn(f), TEAK_DISPLAY);
  await clickTrophies(f);
  assert.equal(f.player.getInterfaceId(), MENU, f.messages.join(" | "));
  assert.ok(f.flags.some(([uid, from, to, value]) => uid === SIDE_ITEMS && from === 0 && to === 27 && value === OP1_OP10),
    "Mount and Examine transmit on the stuffed-head slots");
  for (const child of [4, 5, 6]) {
    assert.ok(f.flags.some(([uid, from, to, value]) => uid === ((MENU << 16) | child) && from === 0 && value === OP1_OP10),
      `Display and Examine transmit on menu tier ${child}`);
  }
});

test("Mount on a stuffed crawling hand consumes it and shows the head", async (t) => {
  const f = fixture(t);
  f.player.getInventory().add(new core.Item(STUFFED_CRAWLING_HAND), false);
  const construction = f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
  const slayer = f.player.getSkillManager().getExperience(core.Skill.SLAYER);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: STUFFED_CRAWLING_HAND });
  assert.equal(f.player.getInventory().contains(STUFFED_CRAWLING_HAND), false, f.messages.join(" | "));
  assert.equal(f.furniture.trophy, 0);
  assert.equal(drawn(f), CRAWLING_HAND_TEAK);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION), construction + 31);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.SLAYER), slayer + 261);
});

test("an unstuffed head asks for the taxidermist, and another item cannot be mounted (rsprox.net 2626)", async (t) => {
  const f = fixture(t);
  f.player.getInventory().add(new core.Item(7975), false);
  f.player.getInventory().add(new core.Item(2347), false);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: 7975 });
  assert.deepEqual(f.messages, ["You'll need to get that stuffed by a professional taxidermist before you can mount it."]);
  assert.equal(f.player.getInventory().contains(7975), true);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 1, itemId: 2347 });
  assert.deepEqual(f.messages, ["You can't mount that."]);
});

async function offerHydra(f) {
  f.player.getInventory().add(new core.Item(23079), false);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: 23079 });
  assert.equal(f.player.getInventory().contains(23079), true, f.messages.join(" | "));
  await send(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 });
  const pending = core.MultiChatboxPrompt.getPending(f.player);
  assert.equal(pending?.title, "Accept the combat XP?");
  assert.deepEqual(pending.options, ["Accept XP.", "Decline XP", "Cancel."]);
}

test("stuffed hydra heads mount on a gilded display", async (t) => {
  // Wiki Alchemical hydra heads (mounted): gilded display, level 82, 223 Construction.
  // The combat offer is the one rsprox.net 2626 records for a boss head.
  const f = fixture(t, "HEAD_DISPLAY_GILDED", 56112);
  const construction = f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
  const attack = f.player.getSkillManager().getExperience(core.Skill.ATTACK);
  await offerHydra(f);
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 2 });
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  assert.equal(f.player.getInventory().contains(23079), false, f.messages.join(" | "));
  assert.equal(drawn(f), 56129);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION), construction + 223);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.ATTACK), attack, "Decline XP keeps combat experience unchanged");
});

test("Cancel on the combat offer keeps the stuffed hydra heads and reopens the menu", async (t) => {
  const f = fixture(t, "HEAD_DISPLAY_GILDED", 56112);
  await offerHydra(f);
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 3 });
  assert.equal(f.player.getInventory().contains(23079), true);
  assert.equal(drawn(f), 56112);
  assert.equal(f.player.getInterfaceId(), MENU);
});

test("unstuffed hydra heads ask for the taxidermist, and a teak display asks for gilded", async (t) => {
  const teak = fixture(t);
  teak.player.getInventory().add(new core.Item(23077), false);
  await clickTrophies(teak);
  await send(teak, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: 23077 });
  assert.deepEqual(teak.messages, ["You'll need to get that stuffed by a professional taxidermist before you can mount it."]);
  teak.player.getInventory().delete(23077, 1);
  teak.player.getInventory().add(new core.Item(23079), false);
  await send(teak, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: 23079 });
  assert.deepEqual(teak.messages, ["You'd need a gilded mount to display that head."]);
  assert.equal(teak.player.getInventory().contains(23079), true);
});

test("Examine on Vorkath's head stays available without the item (rsprox.net 2626 tick 8609)", async (t) => {
  const f = fixture(t, "HEAD_DISPLAY_GILDED", 56112);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: (MENU << 16) | 6, groupId: MENU, childId: 6,
    buttonNum: 10, slot: 9, itemId: 21912 });
  assert.deepEqual(f.messages, ["Vorkath's head: Requires level 82 Construction."]);
});

test("a Mount click that names the inventory slot still mounts when the packet has no item id", async (t) => {
  const f = fixture(t);
  f.player.getInventory().add(new core.Item(STUFFED_CRAWLING_HAND), false);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0, buttonNum: 1, slot: 0 });
  assert.equal(f.player.getInventory().contains(STUFFED_CRAWLING_HAND), false, f.messages.join(" | "));
  assert.equal(drawn(f), CRAWLING_HAND_TEAK);
});
