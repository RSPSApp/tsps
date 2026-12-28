// Run after `yarn build`: node --test tests/quest-floor-items-once.test.cjs
// A quest that lays a lost item on the floor again never lays a second one beside it.
// Royal Trouble's heavy box (rsprox 227/910409 t7121, 227/910508): one, for its owner only, 500 ticks. Coming back to
// the snake's room or logging in brings back a box that is gone. The Lost Tribe's brooch and Alan's bones: at login.
// Every plugin, real logins and saves, the crevice and the box clicked as client messages, real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("quest-floor-items-once");
const assert = require("node:assert/strict");
const path = require("node:path");
const { afterEach, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const SNAKE = 1101, CREVICE_IN = 15196, CREVICE_OUT = 15197, BOX_TILE = [2613, 10278];
const LIFETIME = 500;
let core, I, questNamed, next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  ObjectDefinition.init();
  new NpcDefinitionLoader().load();
  PM.emitServerStartup({});
  core.RegionManager.loadMapFiles(2613, 10278, true);
  ({ questNamed } = require("../plugins/quests/QuestRuntime"));
});
afterEach(async () => {
  await leave();
  for (const ground of [...World.getItems()]) if (!ground.isStaticSpawn()) core.ItemOnGroundManager.deregister(ground);
});

const ticks = (count) => { for (let i = 0; i < count; i++) World.process(); };
function until(done, what, limit = 60) {
  for (let i = 0; i < limit && !done(); i++) World.process();
  assert.ok(done(), what);
}

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send: () => true, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      setImmediate(() => { for (const listener of listeners) listener(1006, ""); });
    },
    disconnect() { this.close(); },
  };
}

async function enter(name) {
  const connection = new ClientConnection(channel());
  connection.inject([{ type: "login", username: name, password: "pw", revision: CachePipeline.getActive().revision, flags: 0 }]);
  await connection.idle();
  connection.enterWorld(0, 0);
  const { player } = connection;
  PM.emitCustomEvent("account:skip-onboarding", { player }); // no game mode to choose, on a world without the tutorial
  return { connection, player };
}

/** Everyone logs out, and their saves are written. */
async function leave() {
  for (const player of [...World.getPlayers()]) player.getSession().getChannel().close();
  await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < 30 && World.getPlayers().sizeReturn() > 0; i++) World.process();
  assert.equal(World.getPlayers().sizeReturn(), 0);
  await GameConstants.PLAYER_PERSISTENCE.flush();
}

const lying = (itemId) => World.getItems().filter((ground) => ground.getItem().getId() === itemId && !ground.isPendingRemoval());
const boxes = () => lying(I.HEAVY_BOX);

async function click(f, packet) {
  await f.connection.dispatch([packet]);
}
async function squeeze(f, inwards) {
  await click(f, { type: "object_option", id: inwards ? CREVICE_IN : CREVICE_OUT, x: 2617, y: inwards ? 10272 : 10273, clickType: 1 });
  // Out, the crack lands on 2617,10271 a tick after the squeeze starts (rsprox 91 t21893-t21894).
  until(() => f.player.getLocation().getY() === (inwards ? 10275 : 10271), `through the crevice, from ${f.player.getLocation()}`);
  ticks(2);
}
async function returns(f) {
  await squeeze(f, false);
  await squeeze(f, true);
}

/** A level 99 who has read the diary and met the teenagers, and has just killed the snake. */
async function killer() {
  const name = `heavybox${next++}`;
  const f = await enter(name);
  const { player } = f;
  player.setAttribute("tutorial-island:progress", 1000);
  for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "HITPOINTS", "AGILITY", "SLAYER"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  }
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  player.getInventory().adds(I.ABYSSAL_WHIP, 1);
  core.EquipPacketListener.equip(player, I.ABYSSAL_WHIP, 0, core.Inventory.INTERFACE_ID);
  questNamed("Royal Trouble").setStage(player, 20);
  player.setAttribute("royal-trouble:royal-misc", 110);
  player.moveTo(new core.Location(2617, 10270, 0));
  player.needsPlacement = false;
  ticks(2);
  await squeeze(f, true);
  const snake = [...World.getNpcs()].find((npc) => npc?.getId() === SNAKE && npc.getOwner() === player);
  assert.ok(snake, "the snake is there");
  snake.setHitpoints(1);
  player.getCombat().attack(snake);
  until(() => boxes().length > 0, "the snake leaves the box", 100);
  player.getCombat().reset();
  ticks(3);
  return Object.assign(f, { name });
}

test("Royal Trouble: one box lies on the ledge, however often its owner comes back", async () => {
  const f = await killer();
  assert.equal(boxes().length, 1);
  const [box] = boxes();
  assert.deepEqual([box.getPosition().getX(), box.getPosition().getY()], BOX_TILE);
  for (let i = 0; i < 3; i++) await returns(f);
  assert.equal(boxes().length, 1);
  assert.equal(box.getgoesGlobal(), false, "nobody else ever sees it");
  assert.equal(box.getDespawnDelay(), LIFETIME);
});

test("Royal Trouble: a login brings no second box", async () => {
  const f = await killer();
  await leave();
  assert.equal(boxes().length, 1, "it stays on the floor");
  const again = await enter(f.name);
  assert.equal(again.player.getAttribute("royal-trouble:royal-misc"), 120, "the kill was saved");
  ticks(3);
  assert.equal(boxes().length, 1);
  await returns(again);
  assert.equal(boxes().length, 1);
});

test("Royal Trouble: the box taken up is the only one", async () => {
  const f = await killer();
  await click(f, { type: "ground_item_action", itemId: I.HEAVY_BOX, x: BOX_TILE[0], y: BOX_TILE[1], option: "Take" });
  until(() => f.player.getInventory().getAmount(I.HEAVY_BOX) === 1, "the box is taken");
  await returns(f);
  assert.equal(boxes().length, 0);
});

test("Royal Trouble: a box in its owner's grave is not lost either", async () => {
  const f = await killer();
  await click(f, { type: "ground_item_action", itemId: I.HEAVY_BOX, x: BOX_TILE[0], y: BOX_TILE[1], option: "Take" });
  until(() => f.player.getInventory().getAmount(I.HEAVY_BOX) === 1, "the box is taken");
  f.player.getInventory().adds(I.DRAGON_PLATELEGS, 3); // what is kept on death
  f.player.appendDeath();
  const grave = () => {
    const state = { player: f.player, grave: null, office: [] };
    PM.emitCustomEvent("gravestones:state", state);
    return state.grave?.items ?? [];
  };
  until(() => grave().some((entry) => entry.id === I.HEAVY_BOX), "the box is in the grave");
  ticks(10);
  f.player.moveTo(new core.Location(2617, 10270, 0));
  ticks(2);
  await squeeze(f, true);
  assert.equal(boxes().length, 0);
});

test("Royal Trouble: a box that has gone from the floor lies there again on the next visit", async () => {
  const f = await killer();
  await squeeze(f, false);
  // The snake may have poisoned them, and the poison must not kill them on the way.
  until(() => { f.player.setHitpoints(99); return boxes().length === 0; }, "the box goes in time", LIFETIME + 5);
  await squeeze(f, true);
  assert.equal(boxes().length, 1);
});
test("The Lost Tribe: a login brings no second brooch", async () => {
  const name = `brooch${next++}`;
  const { player } = await enter(name);
  questNamed("The Lost Tribe").setStage(player, 4); // through the rubble, the brooch still to find
  for (let i = 0; i < 2; i++) {
    await leave();
    await enter(name);
    assert.equal(lying(I.BROOCH).length, 1);
  }
});

test("Scrambled!: a login after the ending lays no second set of Alan's bones", async () => {
  const name = `bones${next++}`;
  const { player } = await enter(name);
  const scrambled = questNamed("Scrambled!");
  scrambled.setStage(player, 28); // the ending has played, its scroll has not
  await leave();
  core.ItemOnGroundManager.registerLocation(player, new core.Item(I.ALANS_BONES, 1), new core.Location(1247, 3156, 0));
  const again = await enter(name);
  assert.equal(scrambled.isComplete(again.player), true);
  assert.equal(lying(I.ALANS_BONES).length, 1);
});

/** Another player's lies there long enough for everyone's list of the floor to have it. */
const REVEALED = 150;

test("The Lost Tribe: another player's brooch in the tunnel doesn't stand in for the player's own", async () => {
  const [first, second] = [`brooch${next++}`, `brooch${next++}`];
  for (const name of [first, second]) questNamed("The Lost Tribe").setStage((await enter(name)).player, 4);
  await leave();
  await enter(first);
  ticks(REVEALED);
  const { player } = await enter(second);
  const own = lying(I.BROOCH).filter((ground) => core.ItemOnGroundManager.ownedBy(player.getUsername()).includes(ground));
  assert.equal(own.length, 1);
});

test("Scrambled!: another player's bones don't stand in for the player's own", async () => {
  const [first, second] = [`bones${next++}`, `bones${next++}`];
  for (const name of [first, second]) questNamed("Scrambled!").setStage((await enter(name)).player, 28);
  await leave();
  await enter(first);
  ticks(REVEALED);
  const { player } = await enter(second);
  const own = lying(I.ALANS_BONES).filter((ground) => core.ItemOnGroundManager.ownedBy(player.getUsername()).includes(ground));
  assert.equal(own.length, 1);
});

/** Stands on the tile with an otherwise empty inventory and clicks "Take". */
async function takeFrom(f, itemId, [x, y], filler = 0) {
  f.player.setAttribute("tutorial-island:progress", 1000);
  core.RegionManager.loadMapFiles(x, y, true);
  f.player.moveTo(new core.Location(x, y, 0));
  f.player.needsPlacement = false;
  f.player.getInventory().resetItems();
  if (filler) f.player.getInventory().adds(I.BONES, filler);
  ticks(2);
  await click(f, { type: "ground_item_action", itemId, x, y, option: "Take" });
  ticks(4);
}

test("The Lost Tribe: a brooch there is no room for is still to be found", async () => {
  const name = `brooch${next++}`;
  const quest = questNamed("The Lost Tribe");
  quest.setStage((await enter(name)).player, 4);
  await leave();
  const f = await enter(name);
  await takeFrom(f, I.BROOCH, [3230, 9610], 28);
  assert.equal(f.player.getInventory().getAmount(I.BROOCH), 0);
  assert.equal(quest.getStage(f.player), 4);
  f.player.moveTo(new core.Location(3222, 3218, 0)); // the insects of the dark tunnel would kill who waits there
  until(() => lying(I.BROOCH).length === 0, "the brooch goes in time", LIFETIME);
  await leave();
  const again = await enter(name);
  assert.equal(lying(I.BROOCH).length, 1, "a login lays it again");
  await takeFrom(again, I.BROOCH, [3230, 9610]);
  assert.equal(again.player.getInventory().getAmount(I.BROOCH), 1);
  assert.equal(quest.getStage(again.player), 5);
});

test("The Lost Tribe: a login in Death's Office lays the brooch in the tunnel", async () => {
  const name = `brooch${next++}`;
  const quest = questNamed("The Lost Tribe");
  const first = await enter(name);
  first.player.setAttribute("tutorial-island:progress", 1000);
  quest.setStage(first.player, 4);
  first.player.getInventory().resetItems();
  first.player.getInventory().adds(I.BONES, 28); // the first death that loses items goes there
  first.player.setHitpoints(0);
  first.player.appendDeath();
  until(() => first.player.getPrivateArea(), "a first death leads to Death's Office");
  await leave();
  const again = await enter(name);
  assert.ok(again.player.getPrivateArea(), "still in the office");
  assert.equal(lying(I.BROOCH).length, 1);
  assert.equal(lying(I.BROOCH)[0].getPrivateArea() === null, true, "not in the office's copy");
  await takeFrom(again, I.BROOCH, [3230, 9610]);
  assert.equal(again.player.getInventory().getAmount(I.BROOCH), 1);
  assert.equal(quest.getStage(again.player), 5);
});

test("Scrambled!: a login lays Alan's bones only for a player who has none", async () => {
  const name = `bones${next++}`;
  const f = await enter(name);
  questNamed("Scrambled!").setStage(f.player, 28);
  core.ItemOnGroundManager.registerLocation(f.player, new core.Item(I.ALANS_BONES, 1), new core.Location(1247, 3156, 0));
  await takeFrom(f, I.ALANS_BONES, [1247, 3156]);
  assert.equal(f.player.getInventory().getAmount(I.ALANS_BONES), 1);
  await leave();
  const again = await enter(name);
  assert.equal(questNamed("Scrambled!").isComplete(again.player), true);
  assert.equal(again.player.getInventory().getAmount(I.ALANS_BONES), 1);
  assert.equal(lying(I.ALANS_BONES).length, 0);
});
