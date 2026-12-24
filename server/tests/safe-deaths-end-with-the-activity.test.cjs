// Run after `yarn build`: node --test tests/safe-deaths-end-with-the-activity.test.cjs
// A death inside Death on the Isle's fight with Adala, a Last Man Standing game or a Soul Wars game is safe, and the first
// one outside it is an ordinary one again. Real logins, clicks, world ticks and deaths, with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("safe-deaths-end");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");

const LUMBRIDGE = [3222, 3218, 0], VILLA = [1444, 2935, 0];
const ISLE = "Death on the Isle", ADALA_UPSTAIRS = 14071 /* npc-spawns.json */, ADALA_FIGHTING = 13824;
const STAIRS_DOWN = 54714;
const plugin = (file) => require(`../plugins/${file}`);
let core, I;
let next = 0;
const deaths = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
  for (const [x, y] of [LUMBRIDGE, VILLA]) core.RegionManager.loadMapFiles(x, y, true);
  PM.createApi("SafeDeathsEndTest").onCustomEvent("player:died", (event) => deaths.push(event));
});

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const until = (check, what, most = 400) => { for (let i = 0; i < most && !check(); i++) World.process(); assert.ok(check(), what); };
const LOAD = () => [I.ABYSSAL_WHIP, I.BARROWS_GLOVES];
const carried = (player) => player.getInventory().getValidItems().map((item) => item.getId()).filter((id) => LOAD().includes(id));
const zOf = (player) => player.getLocation().getZ();

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; }, send: () => true, onData() {}, onError() {},
    onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** A skulled player there who keeps nothing on an ordinary death. */
async function enter(t, at) {
  const name = `safeend${next++}`;
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile: "main", passwordHash: "x",
    save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.connection = connection;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  await new Promise((resolve) => setImmediate(resolve));
  player.getPacketSender().sendInterfaceRemoval();
  go(player, at);
  load(player);
  t.after(() => { socket.close(); ticks(1); });
  return player;
}

function go(player, at) {
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  ticks(1);
}

function load(player) {
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const id of LOAD()) player.getInventory().add(new core.Item(id, 1), false);
  player.setSkullType(core.SkullType.WHITE_SKULL);
  player.setSkullTimer(5000);
}

/** A blow that would kill, through the player's own hit queue. */
function fell(player) {
  deaths.length = 0;
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(player.getHitpoints(), core.HitMask.RED)]);
}

/** In Lumbridge, with everything on them: the death runs, and it takes it all. */
function assertOrdinaryDeath(player) {
  go(player, LUMBRIDGE);
  load(player);
  fell(player);
  ticks(15);
  assert.equal(deaths.length, 1, "the death ran");
  assert.equal(deaths[0].itemsLost, true, "and was not a safe one");
  assert.deepEqual(carried(player), []);
  assert.ok(player.getHitpoints() > 0, "up again");
  const [x, y] = [player.getLocation().getX(), player.getLocation().getY()];
  assert.ok(Math.abs(x - LUMBRIDGE[0]) < 15 && Math.abs(y - LUMBRIDGE[1]) < 15, `at the ordinary respawn point: ${player.getLocation()}`);
}

const click = async (player, packet) => { player.connection.inject([packet]); await player.connection.idle(); };

/** A step of a conversation that does something, its fade included. */
function act(player, stepId) {
  const event = { player, stepId, pages: [{ page: ISLE }], handled: false };
  PM.emitCustomEvent("npc-dialogue:action", event);
  event.wait?.(() => {});
  ticks(6);
}
const npcs = (test) => [...World.getNpcs()].filter((npc) => npc?.isRegistered?.() && test(npc));
const fighters = (player) => npcs((npc) => npc.getId() === ADALA_FIGHTING && npc.getOwner?.() === player);
const isle = () => plugin("quests/QuestRuntime").getRegisteredQuests().findLast((quest) => quest.key === "death_on_the_isle");

async function accusing(t) {
  const player = await enter(t, VILLA);
  isle().setStage(player, 27);
  act(player, "saoG_F"); // everyone gathers upstairs
  assert.equal(zOf(player), 2);
  act(player, "fAjuOG"); // Adala attacks
  assert.equal(fighters(player).length, 1);
  return player;
}
async function downstairs(player) {
  const stairs = [];
  for (let x = 1428; x <= 1461; x++) for (let y = 2920; y <= 2947; y++) {
    if (core.MapObjects.get(STAIRS_DOWN, new core.Location(x, y, 2))) stairs.push([x, y]);
  }
  assert.ok(stairs.length, "the stairs");
  const [x, y] = stairs[0];
  await click(player, { type: "object_option", id: STAIRS_DOWN, x, y, clickType: 1 });
  until(() => zOf(player) < 2, "down the stairs", 30);
  ticks(2);
}

/** Up again, to the Adala who stands there for everyone, and on to the end of the talk with her. */
async function accuseAgain(player) {
  go(player, [1445, 2933, 2]);
  const adala = core.NPC.create(ADALA_UPSTAIRS, new core.Location(1446, 2933, 2));
  World.getNpcs().add(adala);
  await click(player, { type: "npc_option", index: adala.getIndex(), clickType: 1 });
  until(() => player.getDialogueManager().isActive(), "she can be accused", 20);
  World.getNpcs().remove(adala);
  player.getPacketSender().sendInterfaceRemoval();
  act(player, "fAjuOG");
  assert.equal(fighters(player).length, 1, "she fights again");
}

test("Adala's fight: a death in it is safe, and the next one elsewhere is not", async (t) => {
  const player = await accusing(t);
  fell(player);
  ticks(3);
  assert.equal(deaths.length, 0, "she stops short of killing");
  assert.deepEqual(carried(player), LOAD());
  assert.equal(isle().getStage(player), 32, "the fight is over");
  assertOrdinaryDeath(player);
});

test("Adala's fight ends with its scene", async (t) => {
  const player = await accusing(t);
  await downstairs(player);
  assert.equal(fighters(player).length, 0, "she is gone");
  assert.equal(isle().getStage(player), 28, "nothing is won or lost");
  assertOrdinaryDeath(player);
});

test("Adala can be fought again, in a scene of its own", async (t) => {
  const player = await accusing(t);
  await downstairs(player);
  await accuseAgain(player);
  await downstairs(player);
  assertOrdinaryDeath(player);

  await accuseAgain(player);
  fell(player);
  ticks(3);
  assert.equal(deaths.length, 0, "safe in there still");
  assert.equal(isle().getStage(player), 32);
});

const pair = async (t, at) => [await enter(t, at), await enter(t, [at[0] + 1, at[1], at[2]])];
const GAMES = {
  async "Last Man Standing"(t) {
    const both = await pair(t, [3140, 3640, 0]);
    const Match = plugin("minigames/lms/Match.LastManStanding");
    const game = new Match.Game(both);
    game.start();
    until(() => game.begun, "the game is on");
    return { player: both[0], playing: (player) => Match.gameOf(player) === game, leave: () => game.forfeit(both[0]) };
  },
  async "Soul Wars"(t) {
    const Match = plugin("minigames/soulwars/Match.SoulWars");
    const both = await pair(t, [2210, 2857, 0]);
    const game = new Match.Game(both);
    game.start();
    t.after(() => Match.reset?.());
    ticks(2);
    both[0].moveTo(game.area.at([2208, 2925, 0]));
    ticks(20);
    return { player: both[0], playing: (player) => Match.gameOf(player) === game, leave: () => game.finish(null) };
  },
};

/** Raging Echoes, the eighth tier's third relic: Last Stand. */
function takeLastStand(player) {
  player.setProfile("league");
  player.setAttribute("league:type", 5);
  player.setAttribute("league:relics", { 7: 3 });
}

for (const [name, stage] of Object.entries(GAMES)) {
  test(`${name}: a death in it is safe, and the next one elsewhere is not`, async (t) => {
    const { player, playing, leave } = await stage(t);
    fell(player);
    ticks(15);
    assert.equal(deaths.length, 1, "the death ran");
    assert.equal(deaths[0].itemsLost, false);
    if (playing(player)) leave();
    ticks(3);
    assert.deepEqual(carried(player), LOAD());
    assertOrdinaryDeath(player);
  });

  test(`${name}: a death outside it is judged on its own`, async (t) => {
    const { player, playing, leave } = await stage(t);
    takeLastStand(player);
    fell(player);
    ticks(20);
    assert.equal(deaths.length, 0, "the relic saved them");
    assert.ok(playing(player), "still in the game");
    leave();
    ticks(3);
    assert.equal(playing(player), false);
    assert.deepEqual(carried(player), LOAD());
    assertOrdinaryDeath(player);
  });

  test(`${name}: a second death in the same game is still safe`, async (t) => {
    const { player, playing, leave } = await stage(t);
    takeLastStand(player);
    fell(player);
    ticks(20);
    assert.equal(deaths.length, 0, "the relic saved them");
    fell(player);
    ticks(15);
    assert.equal(deaths.length, 1, "the second one ran");
    assert.equal(deaths[0].itemsLost, false);
    if (playing(player)) leave();
    ticks(3);
    assert.deepEqual(carried(player), LOAD());
  });
}
