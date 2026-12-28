const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const diary = require("../plugins/achievements/diaries/ArdougneMagicGuildDiary.AchievementDiaries");
const core = PluginManager.getCoreApi();

const savedAreas = [...AreaManager.areas];
const customHooks = PluginManager.customEventHooks;
const objectHooks = PluginManager.objectHooksByName;
const objectHooksById = PluginManager.objectHooksById;
const objectInteractionHooks = PluginManager.objectInteractionHooks;
const doorIds = new Set([core.ObjectIdentifiers.MAGIC_GUILD_DOOR, core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2]);
const credits = [];
/** Walks past the shut door, for the crossings no door click makes. */
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
let api;
let playerIndex = 26800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2584, 3087);
  PluginManager.customEventHooks = new Map();
  PluginManager.objectHooksByName = new Map();
  PluginManager.objectHooksById = new Map();
  PluginManager.objectInteractionHooks = [];
  api = PluginManager.createApi("ArdougneMagicGuildDiaryTest");
  require("../plugins/objects/Doors.plugin").register({ ...api, onServerStartup() {}, onRegionLoaded() {} });
  diary.register(api);
  api.onCustomEvent("diary:task", (event) => credits.push(event));
});

after(() => {
  AreaManager.areas.splice(0, AreaManager.areas.length, ...savedAreas);
  PluginManager.customEventHooks = customHooks;
  PluginManager.objectHooksByName = objectHooks;
  PluginManager.objectHooksById = objectHooksById;
  PluginManager.objectInteractionHooks = objectInteractionHooks;
});

function actor(x, y, magic = 66, baseMagic = magic) {
  const player = new Player(null, new core.Location(x, y, 0));
  player.setIndex(playerIndex++);
  player.setUsername("ardougne-magic-guild-test");
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.setRunEnergy(100);
  player.setMultiIcon = () => {};
  player.getSession = () => ({ sendClientPacket: () => true, write() {} });
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, baseMagic, false);
  player.getSkillManager().setCurrentLevel(core.Skill.MAGIC, magic, false);
  AreaManager.process(player);
  return player;
}

function moveAlong(player, steps, run = false) {
  const movement = player.getMovementQueue();
  movement.beginCycle();
  player.setRunning(run);
  for (const [x, y] of steps) movement.addSteps(new core.Location(x, y, 0));
  movement.process();
  AreaManager.process(player);
}

function move(player, x, y, run = false) {
  moveAlong(player, [[x, y]], run);
}

function clickDoor(player, id, x, y) {
  const definition = core.ObjectDefinition.forId(id);
  const object = core.MapObjects.get(id, new core.Location(x, y, 0), null);
  assert.ok(object, `cache map has Magic guild door ${id} at ${x},${y}`);
  const event = {
    player,
    object,
    objectId: id,
    definition,
    location: { x, y, z: 0 },
    clickType: 1,
    option: "open",
    handled: false,
  };
  return PluginManager.emitObjectInteraction(event);
}

function toggleRequest(player, id, x, y) {
  const event = {
    player,
    objectId: id,
    definition: core.ObjectDefinition.forId(id),
    location: { x, y, z: 0 },
    handled: false,
  };
  PluginManager.emitCustomEvent("door:toggle", event);
  return event;
}

function isCredited(player) {
  return credits.some((event) => event.player === player && event.task === "enter-the-magic-guild");
}

test("Magic Guild entry requires 66 boosted Magic and credits only a live inward door crossing", () => {
  assert.equal(core.ObjectDefinition.forId(core.ObjectIdentifiers.MAGIC_GUILD_DOOR).getName(), "Magic guild door");
  assert.equal(core.ObjectDefinition.forId(core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2).getName(), "Magic guild door");
  for (const [id, x, y] of [
    [core.ObjectIdentifiers.MAGIC_GUILD_DOOR, 2584, 3088],
    [core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2, 2584, 3087],
    [core.ObjectIdentifiers.MAGIC_GUILD_DOOR, 2597, 3087],
    [core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2, 2597, 3088],
  ]) {
    assert.equal(core.MapObjects.get(id, new core.Location(x, y, 0))?.getId(), id,
      `cache map has object ${id} at ${x},${y}`);
  }

  credits.length = 0;
  const lowWest = actor(2584, 3087, 65);
  assert.equal(clickDoor(lowWest, core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2, 2584, 3087), true);
  move(lowWest, 2584, 3087);
  assert.equal(isCredited(lowWest), false, "65 Magic cannot open the west entrance");

  const unboostedEast = actor(2597, 3087, 65);
  assert.equal(clickDoor(unboostedEast, core.ObjectIdentifiers.MAGIC_GUILD_DOOR, 2597, 3087), true);
  move(unboostedEast, 2597, 3087);
  assert.equal(isCredited(unboostedEast), false, "65 Magic cannot open the east entrance");

  for (const [id, x, y, startX] of [
    [core.ObjectIdentifiers.MAGIC_GUILD_DOOR, 2584, 3088, 2584],
    [core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2, 2584, 3087, 2584],
    [core.ObjectIdentifiers.MAGIC_GUILD_DOOR, 2597, 3087, 2597],
    [core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2, 2597, 3088, 2597],
  ]) {
    const thresholdPlayer = actor(startX, y, 1);
    assert.equal(toggleRequest(thresholdPlayer, id, x, y).handled, true,
      `level 1 is denied at threshold ${x},${y}`);
  }

  const boostedWest = actor(2583, 3087, 66, 65);
  assert.equal(clickDoor(boostedWest, core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2, 2584, 3087), true);
  assert.equal(isCredited(boostedWest), false, "opening the west door does not count as entry");
  serverTick(boostedWest);
  serverTick(boostedWest);
  assert.equal(boostedWest.getLocation().getX(), 2584);
  assert.equal(isCredited(boostedWest), false, "reaching the doorway does not count as entry");
  serverTick(boostedWest);
  assert.equal(isCredited(boostedWest), true, "66 boosted Magic can enter from the west");
  assert.equal(credits.filter((event) => event.player === boostedWest).length, 1, "a crossing credits once");
  move(boostedWest, 2584, 3087);
  assert.equal(credits.filter((event) => event.player === boostedWest).length, 1, "leaving does not repeat the credit");

  const follower = actor(2583, 3087, 1);
  const movement = follower.getMovementQueue();
  const guard = diary._test.movementGuards.get(follower);
  assert.ok(guard, "the area installs the follower's movement guard");
  assert.equal(movement.canWalkTo(new core.Location(2585, 3087, 0), new core.Location(2584, 3087, 0)), false,
    "the area blocks the west threshold for the low-level follower");
  move(follower, 2585, 3087);
  move(follower, 2585, 3087);
  assert.equal(follower.getLocation().getX() <= 2584, true,
    "an underlevelled follower stays outside after another player opens the west door");
  assert.equal(isCredited(follower), false);

  const eastFollower = actor(2597, 3088, 1);
  const eastMovement = eastFollower.getMovementQueue();
  assert.equal(eastMovement.canWalkTo(new core.Location(2596, 3088, 0), new core.Location(2597, 3088, 0)), false,
    "the area blocks the east threshold for a low-level follower");

  const boostedEast = actor(2598, 3088, 66, 65);
  assert.equal(clickDoor(boostedEast, core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2, 2597, 3088), true);
  assert.equal(isCredited(boostedEast), false, "opening the east door does not count as entry");
  serverTick(boostedEast);
  serverTick(boostedEast);
  assert.equal(boostedEast.getLocation().getX(), 2597);
  assert.equal(isCredited(boostedEast), false, "reaching the east doorway does not count as entry");
  serverTick(boostedEast);
  assert.equal(isCredited(boostedEast), true, "66 boosted Magic can enter from the east");

  const lowExit = actor(2585, 3088, 1);
  const exitRequest = toggleRequest(lowExit, core.ObjectIdentifiers.MAGIC_GUILD_DOOR, 2584, 3088);
  assert.equal(exitRequest.handled, false, "leaving the guild does not require Magic");
  const closeRequest = toggleRequest(lowExit, core.ObjectIdentifiers.MAGIC_GUILD_DOOR, 2584, 3088);
  closeRequest.option = "close";
  PluginManager.emitCustomEvent("door:toggle", closeRequest);
  assert.equal(closeRequest.handled, false, "closing a door does not require Magic");
  move(lowExit, 2584, 3088);
  assert.equal(isCredited(lowExit), false, "leaving through the doorway does not credit entry");

  credits.length = 0;
  const runner = actor(2583, 3087, 66);
  runner.setFlag(IGNORE_CLIPPING_FLAG, true);
  moveAlong(runner, [[2584, 3087], [2585, 3088]], true);
  assert.equal(isCredited(runner), true, "a diagonal running step through the doorway counts");

  const diagonal = actor(2583, 3086, 66);
  move(diagonal, 2584, 3087);
  assert.equal(isCredited(diagonal), false, "a diagonal step outside the door lane does not count");

  const wrongY = actor(2583, 3089, 66);
  move(wrongY, 2584, 3089);
  assert.equal(isCredited(wrongY), false, "crossing outside the two door tiles does not count");

  const teleported = actor(2583, 3087, 66);
  teleported.moveTo(new core.Location(2584, 3087, 0));
  AreaManager.process(teleported);
  assert.equal(isCredited(teleported), false, "teleporting through a doorway does not count");

  const loggedInside = actor(2584, 3087, 66);
  AreaManager.process(loggedInside);
  assert.equal(isCredited(loggedInside), false, "logging in inside the guild does not count");

  const privateInstance = actor(2583, 3087, 66);
  privateInstance.setFlag(IGNORE_CLIPPING_FLAG, true);
  privateInstance.getPrivateArea = () => ({ id: "magic-guild-diary-test" });
  move(privateInstance, 2584, 3087);
  move(privateInstance, 2585, 3087);
  assert.equal(isCredited(privateInstance), false, "a private instance does not count");

  const dead = actor(2583, 3087, 66);
  dead.setFlag(IGNORE_CLIPPING_FLAG, true);
  dead.getHitpoints = () => 0;
  move(dead, 2584, 3087);
  move(dead, 2585, 3087);
  assert.equal(isCredited(dead), false, "a dead player does not receive credit");
});

/** The locs standing on a door tile and the tile inside it, as [id, x, y, face]. */
function locsAt(...xs) {
  const { World } = require("../dist/game/World");
  const placed = [...World.getObjects()].filter((object) => object.getPrivateArea() == null);
  return placed.map((object) => [object.getId(), object.getLocation().getX(), object.getLocation().getY(), object.getFace()])
    .filter(([, x, y]) => xs.includes(x) && DOOR_ROWS.includes(y))
    .sort((a, b) => a[1] - b[1] || a[2] - b[2]);
}
const DOOR_ROWS = [3087, 3088];

function serverTick(player) {
  move(player, player.getLocation().getX(), player.getLocation().getY());
  core.TaskManager.process();
}

test("the guild's doors let the opener walk through and shut two ticks later (rsprox 3139, 911601)", () => {
  const { MAGIC_GUILD_DOOR: LEFT, MAGIC_GUILD_DOOR_2: RIGHT } = core.ObjectIdentifiers;
  const id = (name) => core.CacheDefinitions.getLocId(name);
  for (let i = 0; i < 4; i++) core.TaskManager.process(); // the doors the test above opened
  for (const { start, click, across, open } of [
    { start: [2584, 3088], click: [LEFT, 2584, 3088], across: [2585, 3088], open: [
      [38848, 2584, 3087, 2], [38848, 2584, 3088, 2],
      [id("inaccastledoubledoorr"), 2585, 3087, 3], [id("inaccastledoubledoorl"), 2585, 3088, 1]] },
    { start: [2596, 3087], click: [LEFT, 2597, 3087], across: [2597, 3087], open: [
      [id("inaccastledoubledoorl"), 2596, 3087, 3], [id("inaccastledoubledoorr"), 2596, 3088, 1],
      [38848, 2597, 3087, 0], [38848, 2597, 3088, 0]] },
  ]) {
    const player = actor(...start);
    const [doorId, x, y] = click;
    const columns = [2584, 2585, 2596, 2597].filter((column) => Math.abs(column - x) <= 1);
    assert.equal(clickDoor(player, doorId, x, y), true);
    assert.deepEqual(locsAt(...columns), open, "both leaves open inwards, with a blocker in the doorway");
    serverTick(player);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], across, "the opener is walked through");
    for (let i = 0; i < 2; i++) serverTick(player);
    for (const row of DOOR_ROWS) {
      const closed = core.MapObjects.get((row === y) === (doorId === LEFT) ? LEFT : RIGHT, new core.Location(x, row, 0), null);
      assert.ok(closed, `the leaf at ${x},${row} is shut again`);
    }
    assert.equal(locsAt(...columns).some(([loc]) => loc !== LEFT && loc !== RIGHT), false, "nothing of the open door is left");
  }
});

test("an opener beside the clicked leaf steps onto its row before the door opens (rsprox 911601 ticks 327-329)", () => {
  const player = actor(2584, 3088);
  assert.equal(clickDoor(player, core.ObjectIdentifiers.MAGIC_GUILD_DOOR_2, 2584, 3087), true);
  const track = [];
  for (let i = 0; i < 6; i++) {
    serverTick(player);
    track.push(`${player.getLocation().getX()},${player.getLocation().getY()}`);
  }
  assert.deepEqual(track.filter((at, i) => at !== track[i - 1]), ["2584,3088", "2584,3087", "2585,3087"]);
});
