// Run after `yarn build`: node --test tests/sailing-death.test.cjs
// Dying aboard a boat (docs/sailing.md; Wiki, Sailing, Death & Capsizing), through the real death task
// and Gravestones plugin: where the items go, and what becomes of the boat.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, beforeEach, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { GameConstants } = require("../dist/game/GameConstants");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");
const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
const { World } = require("../dist/game/World");
const { content } = require("../plugins/skills/sailing/SailingContent.Sailing");

const PORTS = Object.values(require("../plugins/skills/sailing/data/sailing-ports.json")).flat().filter((port) => port?.id);
const SHARK = 385;
const WHIP = 4151;
const GANGPLANK = "the_pandemonium";

let ironman = null;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  content();
  const api = PluginManager.createApi("SailingDeathTest");
  require("../plugins/world/Gravestones.plugin").register({ ...api, getPluginConfig: (_key, fallback) => fallback });
  require("../plugins/skills/sailing/Death.Sailing").register(api);
  api.onCustomEvent("ironman:mode", (query) => { query.mode = ironman ?? query.mode; });
  // As Ultimate.Ironman.js: nothing is kept, untradeables included.
  api.onShouldKeepItemOnDeath((event) => { if (ironman === "ultimate") event.keep = false; });
});
beforeEach((t) => {
  ironman = null;
  t.mock.method(RegionManager, "isWater", () => true);
  t.mock.method(RegionManager, "getClipping", () => 0);
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, "requestSave", () => {});
});

let nextIndex = 1200;
function sailor({ guest = false } = {}) {
  const player = new Player(null);
  const index = nextIndex++;
  player.setUsername(`sailor${index}`);
  player.getIndex = () => index;
  player.setRights(PlayerRights.NONE);
  const varbits = new Map();
  const sender = new Proxy({}, { get: (_t, key) => (...args) => {
    if (key === "getVarbit" || key === "getVarp") return varbits.get(args[0]) ?? 0;
    if (key === "sendVarbit") varbits.set(args[0], args[1]);
    return key === "isSubInterfaceOpen" ? false : sender;
  } });
  player.getPacketSender = () => sender;
  player.messages = [];
  player.sendMessage = (text) => { player.messages.push(text); };
  const players = World.getPlayers();
  players.get = ((get) => (i) => (i === index ? player : get(i)))(players.get.bind(players));
  player.setLocation(new Location(3060, 2980, 0));
  if (!guest) {
    Sailing.giveBoat(player, "skiff", GANGPLANK);
    assert.equal(Sailing.board(player, GANGPLANK), null);
  }
  player.getInventory().addItem(new Item(WHIP, 1));
  for (let i = 0; i < 5; i++) player.getInventory().addItem(new Item(SHARK, 1));
  player.setSkullTimer(100); // nothing kept
  return player;
}

/** A death, start to finish, and what it dropped. */
function die(t, player) {
  const dropped = [];
  const register = t.mock.method(ItemOnGroundManager, "registerLocation", (owner, item, at, area = owner.getPrivateArea()) => {
    dropped.push({ id: item.getId(), x: at.getX(), y: at.getY(), area: area ?? null });
    return {};
  });
  const task = new PlayerDeathTask(player);
  task.setRunning(true);
  for (let tick = 0; tick < 5; tick++) task.execute();
  register.mock.restore();
  return dropped;
}

const graveOf = (player) => player.getAttribute("gravestones:grave");
const landing = (id) => Sailing.getDock(id).landing;

test("dying aboard: everything, food included, is in a grave by the gangplank, and the boat is lost (Wiki)", (t) => {
  const player = sailor();
  const boat = Sailing.activeBoat(player);
  assert.deepEqual(die(t, player), [], "no supplies or bones left on a deck that's gone");
  const grave = graveOf(player);
  assert.equal(grave.items.filter(({ id }) => id === SHARK).reduce((sum, { amount }) => sum + amount, 0), 5);
  assert.ok(grave.items.some(({ id }) => id === WHIP));
  const { x, y } = landing(GANGPLANK);
  assert.deepEqual([grave.x, grave.y], [x, y]);
  assert.equal(boat.location.kind, "sunk");
  assert.equal(Sailing.instanceFor(player), undefined, "no boat left out at sea");
});

test("the gangplank, not an island's mooring point since (Wiki)", (t) => {
  const player = sailor();
  const island = PORTS.find((port) => port.mooringPoint && Sailing.getDock(port.id));
  player.getSailing().returnPoint = { ...landing(island.id) };
  player.getSailing().lastDock = island.id;
  die(t, player);
  const { x, y } = landing(GANGPLANK);
  assert.deepEqual([graveOf(player).x, graveOf(player).y], [x, y]);
});

test("an Ultimate Ironman's items lie by the gangplank, in the open world", (t) => {
  const player = sailor();
  ironman = "ultimate";
  const dropped = die(t, player);
  const { x, y } = landing(GANGPLANK);
  assert.equal(dropped.length, 6);
  for (const drop of dropped) assert.deepEqual([drop.x, drop.y, drop.area], [x, y, null]);
  assert.equal(graveOf(player), undefined);
});

test("a guest's death: their grave by the gangplank, the host sailing on (ours)", (t) => {
  const host = sailor();
  const guest = sailor({ guest: true });
  assert.equal(Sailing.boardAsGuest(guest, host, GANGPLANK, 5), null);
  const boat = Sailing.instanceAboard(host);
  assert.equal(Sailing.guestBoat(guest), boat);
  assert.deepEqual(die(t, guest), []);
  const { x, y } = landing(GANGPLANK);
  assert.deepEqual([graveOf(guest).x, graveOf(guest).y], [x, y]);
  assert.equal(Sailing.guestBoat(guest), undefined);
  assert.equal(Sailing.instanceAboard(host), boat, "still aboard");
  assert.equal(host.getInventory().getValidItems().length, 6);
  Sailing.escape(host);
});

test("a death ashore is as it was", (t) => {
  const player = sailor();
  Sailing.escape(player);
  player.setLocation(new Location(3222, 3218, 0));
  const dropped = die(t, player);
  assert.ok(dropped.length >= 2 && dropped.every(({ x, y }) => x === 3222 && y === 3218), "bones and supplies where they died");
});
