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
function fixture(t) {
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
  save.rooms[1][4][6] = { roomKey: "SKILL_HALL_UP", rotation: 0, furniture: { HEAD_TROPHY: "HEAD_DISPLAY_TEAK" } };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2542, 3096, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, true), true);
  const house = House.houseFor(player);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  const object = house.furnitureObjects.find(candidate => candidate.getId() === TEAK_DISPLAY);
  assert.ok(object, "the teak head display is drawn");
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

test("a Mount click that names the inventory slot still mounts when the packet has no item id", async (t) => {
  const f = fixture(t);
  f.player.getInventory().add(new core.Item(STUFFED_CRAWLING_HAND), false);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0, buttonNum: 1, slot: 0 });
  assert.equal(f.player.getInventory().contains(STUFFED_CRAWLING_HAND), false, f.messages.join(" | "));
  assert.equal(drawn(f), CRAWLING_HAND_TEAK);
});
