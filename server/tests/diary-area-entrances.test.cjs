// Run after `yarn build`: node --test tests/diary-area-entrances.test.cjs
// Shilo Village's underground gem mine (Medium Karamja Diary) and the Temple of Marimbo Dungeon's locked room (hard
// Western Provinces Diary), used with decoded object, item, follow and move packets on the active map.
// The climb down's ticks, animation, line and tiles are rsprox 3030 (833-837).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { SqlitePlayerPersistence } = require("../plugins/persistence/SqlitePlayerPersistence.plugin");
const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
const { DIARIES } = require("../plugins/achievements/diaries/Data.AchievementDiaries");

/** The save store's own JSON writing and reading, without its database. */
const SAVES = SqlitePlayerPersistence.prototype;
const diaryOf = (key) => DIARIES.find((diary) => diary.key === key);

const LADDER = [23586, 2825, 2998];
const LADDER_UP = [23584, 2838, 9388];
const MINE_LINE = "You are transported to the mine below.";
const DOOR = [14974, 2777, 9195];
const REFUSAL = "You need to complete the hard tier of the Western Provinces achievement diary to use this door.";

let core;
let next = 0;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const [x, y] of [[2825, 2998], [2838, 9388], [2777, 9195]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function visitor(t, x, y) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const name = `diaryway${next++}`;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); });
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.getSession().setPlayer(player);
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets());
  const events = [];
  const record = (target, method, note) => {
    const original = target[method];
    target[method] = function (...args) { const line = note(...args); if (line) events.push(line); return original.apply(this, args); };
  };
  const sender = player.getPacketSender();
  record(sender, "sendMessage", (text) => String(text));
  record(sender, "sendTypedMessage", (type, text) => `${type === core.ChatType.SPAM ? "spam" : type}: ${text}`);
  record(player, "performAnimation", (animation) => `anim ${animation.getId()}`);
  place({ player }, x, y);
  return { player, connection, events };
}

function place({ player }, x, y) {
  player.moveTo(new core.Location(x, y, 0));
  player.setNeedsPlacement(false);
}
const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY()];

async function send(visit, packet, ticks) {
  await visit.connection.dispatch([packet]);
  const trail = [];
  for (let i = 0; i < ticks; i++) { core.World.process(); trail.push(at(visit)); }
  return trail;
}
const walk = (visit, x, y, ticks) => send(visit, { type: "move", worldX: x, worldY: y, modifierFlags: 0, run: true }, ticks);
const click = (visit, [id, x, y], ticks) => send(visit, { type: "object_option", id, x, y, clickType: 1 }, ticks);
const follow = (visit, other, ticks) => send(visit, { type: "player_option", index: other.player.getIndex(), option: 3 }, ticks);

/** Tiers' tasks done through the diary's own progress; `claim` also takes their rewards. */
function finish({ player }, key, tiers, { claim = false } = {}) {
  const diary = diaryOf(key);
  for (const tier of tiers) for (const task of diary.tiers[tier].tasks) Progress.completeTask(player, diary, task.key, { silent: true });
  if (claim) for (const tier of tiers) Progress.claimTier(player, diary, tier);
}

/** The player's own save, written and read as the store does, on a new session that has just come online. */
function comeBack(t, { player }) {
  const record = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(player), SAVES.replacer.bind(SAVES)), SAVES.reviver.bind(SAVES));
  const loaded = visitor(t, 3222, 3218);
  SAVES.hydratePlayerSave(record).applyToPlayer(loaded.player);
  loaded.player.setNeedsPlacement(false);
  PM.emitPlayerLogin({ player: loaded.player, username: loaded.player.getUsername() });
  return loaded;
}

function summonPet(visit) {
  const itemId = core.ItemIdentifiers.BEAVER;
  visit.player.getInventory().add(new core.Item(itemId, 1));
  assert.equal(require("../plugins/npcs/Pets.plugin").__internals.drop(visit.player, itemId, false), true);
  return () => visit.player.getAttribute("pets:current")?.getLocation();
}

const near = (location, [x, y]) => Math.max(Math.abs(location.getX() - x), Math.abs(location.getY() - y)) <= 2;

test("the gem mine's ladder: animation, line and landing on the recorded ticks, and back up", async (t) => {
  const visit = visitor(t, 2830, 2998);
  finish(visit, "karamja", ["easy", "medium"], { claim: true });
  await visit.connection.dispatch([{ type: "object_option", id: LADDER[0], x: LADDER[1], y: LADDER[2], clickType: 1 }]);
  visit.events.length = 0;
  const ticks = [];
  for (let i = 0; i < 8; i++) { core.World.process(); ticks.push([...at(visit), ...visit.events.splice(0)]); }
  const arrived = ticks.findIndex(([x]) => x === 2826);
  assert.deepEqual(ticks.slice(arrived, arrived + 5), [
    [2826, 2998],
    [2826, 2998],
    [2826, 2998, "anim 827", `spam: ${MINE_LINE}`],
    [2838, 9387],
    [2838, 9387],
  ]);
  await click(visit, LADDER_UP, 8);
  assert.deepEqual(at(visit), [2826, 2998]);
});

test("the ladder opens with the Medium Karamja Diary's reward, at once and after a later login", async (t) => {
  const visit = visitor(t, 2826, 2998);
  const stays = async () => {
    visit.events.length = 0;
    await click(visit, LADDER, 8);
    assert.ok(near(visit.player.getLocation(), [2825, 2998]), "still on the surface");
    assert.equal(visit.events.some((line) => line.includes(MINE_LINE) || line === "anim 827"), false);
    assert.equal(core.ObjectDefinition.forPlayer(LADDER[0], visit.player) == null, true, "no ladder is shown");
  };
  await stays();
  finish(visit, "karamja", ["easy"], { claim: true });
  await stays();
  finish(visit, "karamja", ["medium"]);
  await stays();

  const waiting = comeBack(t, visit);
  await click(waiting, LADDER, 8);
  assert.notEqual(at(waiting)[1], 9387, "a save without the reward loads without the ladder");

  Progress.claimTier(visit.player, diaryOf("karamja"), "medium");
  await click(visit, LADDER, 8);
  assert.deepEqual(at(visit), [2838, 9387]);

  place(visit, 2826, 2998);
  const back = comeBack(t, visit);
  await click(back, LADDER, 8);
  assert.deepEqual(at(back), [2838, 9387]);
});

test("the way up needs nothing, also for a player who comes back online in the mine", async (t) => {
  const visit = visitor(t, 2840, 9387);
  const back = comeBack(t, visit);
  assert.deepEqual(at(back), [2840, 9387]);
  await click(back, LADDER_UP, 8);
  assert.deepEqual(at(back), [2826, 2998]);
});

test("a pet comes down the ladder; a player following without the reward stays up", async (t) => {
  const visit = visitor(t, 2827, 2998);
  finish(visit, "karamja", ["easy", "medium"], { claim: true });
  const pet = summonPet(visit);
  const other = visitor(t, 2829, 2998);
  await follow(other, visit, 2);
  await click(visit, LADDER, 12);
  assert.deepEqual(at(visit), [2838, 9387]);
  assert.ok(near(pet(), [2838, 9387]), "the pet is beside its owner");
  assert.ok(at(other)[1] < 3100, "the follower is on the surface");
});

test("Karamja gloves' Gem Mine lands in the same mine, by its ladder up", async (t) => {
  const visit = visitor(t, 3222, 3218);
  finish(visit, "karamja", ["easy", "medium", "hard"], { claim: true });
  const itemId = core.ItemIdentifiers.KARAMJA_GLOVES_3;
  visit.player.getInventory().add(new core.Item(itemId, 1));
  const slot = visit.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  await send(visit, { type: "inventory_action", slot, itemId, widgetId: 149 << 16, option: "Gem Mine" }, 12);
  assert.ok(near(visit.player.getLocation(), [2840, 9387]), `${at(visit)} ${visit.events}`);
  await click(visit, LADDER_UP, 10);
  assert.deepEqual(at(visit), [2826, 2998]);
});

/** Whether the closed door is on the map for `visit`. */
const doorShut = (visit) => core.World.findCacheObject(visit.player, DOOR[0], new core.Location(DOOR[1], DOOR[2], 0)) != null;

test("the bamboo door takes a player with the hard Western Provinces Diary in and out, and shuts behind them", async (t) => {
  const visit = visitor(t, 2780, 9195);
  finish(visit, "western", ["hard"]);
  await click(visit, DOOR, 8);
  assert.deepEqual(at(visit), [2776, 9195]);
  assert.ok(doorShut(visit), "shut again");
  await walk(visit, 2770, 9195, 6);
  assert.deepEqual(at(visit), [2770, 9195], "free to walk on inside");
  await walk(visit, 2780, 9195, 8);
  assert.ok(at(visit)[0] <= 2776, "the shut door is a wall");
  await click(visit, DOOR, 10);
  assert.deepEqual(at(visit), [2777, 9195]);
  assert.equal(visit.events.includes(REFUSAL), false);
});

test("without the hard diary the door stays shut, and opens as soon as it is complete", async (t) => {
  const visit = visitor(t, 2780, 9195);
  finish(visit, "western", ["easy", "medium", "elite"], { claim: true });
  await click(visit, DOOR, 6);
  assert.deepEqual(at(visit), [2777, 9195]);
  assert.equal(visit.events.filter((line) => line === REFUSAL).length, 1);
  assert.ok(doorShut(visit));
  finish(visit, "western", ["hard"]);
  await click(visit, DOOR, 6);
  assert.deepEqual(at(visit), [2776, 9195]);
});

test("a player who comes back online in the room without the diary can leave, and not go back in", async (t) => {
  const visit = visitor(t, 2769, 9200);
  const back = comeBack(t, visit);
  assert.deepEqual(at(back), [2769, 9200]);
  await click(back, DOOR, 14);
  assert.deepEqual(at(back), [2777, 9195]);
  assert.equal(back.events.includes(REFUSAL), false);
  await click(back, DOOR, 6);
  assert.deepEqual(at(back), [2777, 9195]);
  assert.ok(back.events.includes(REFUSAL));
});

test("while the door stands open only its opener goes through; their pet comes too", async (t) => {
  const visit = visitor(t, 2777, 9195);
  finish(visit, "western", ["hard"]);
  const pet = summonPet(visit);
  const follower = visitor(t, 2779, 9195);
  const clicker = visitor(t, 2777, 9195);
  await follow(follower, visit, 1);
  await visit.connection.dispatch([{ type: "object_option", id: DOOR[0], x: DOOR[1], y: DOOR[2], clickType: 1 }]);
  for (let i = 0; i < 4; i++) await click(clicker, DOOR, 1);
  await walk(visit, 2768, 9195, 14);
  assert.deepEqual(at(visit), [2768, 9195]);
  assert.ok(near(pet(), [2768, 9195]), "the pet is beside its owner");
  assert.ok(at(follower)[0] >= 2777, "the follower is outside");
  assert.ok(at(clicker)[0] >= 2777, "the other player is outside");
});

test("the way from the door leads to the monkey skull, with the monkey zombies in the room", async (t) => {
  const inRoom = ({ x, y }) => x >= 2756 && x <= 2776 && y >= 9181 && y <= 9211;
  const spawns = require("../data/definitions/npc-spawns.json").filter((spawn) => inRoom(spawn.position ?? spawn));
  for (const id of [5281, 5283]) assert.ok(spawns.some((spawn) => spawn.id === id), `monkey zombie ${id}`);
  const skull = require("../data/definitions/ground-items.json").find((item) => item.id === core.ItemIdentifiers.MONKEY_SKULL && inRoom(item.location));
  assert.ok(skull);
  const visit = visitor(t, 2777, 9195);
  finish(visit, "western", ["hard"]);
  await click(visit, DOOR, 5);
  await walk(visit, skull.location.x, skull.location.y, 20);
  assert.deepEqual(at(visit), [skull.location.x, skull.location.y]);
});
