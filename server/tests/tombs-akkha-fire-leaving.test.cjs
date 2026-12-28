// Run after `yarn build`: node --test tests/tombs-akkha-fire-leaving.test.cjs
// Tombs of Amascut, Akkha's fire: it is over for whoever leaves the raid, also while their screen still fades out.
// Real engine: every plugin loaded, real logins, the crystal clicked as the client does, World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("tombs-akkha-fire-leaving");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const Tombs = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
const TombsParties = require("../plugins/minigames/toa/Parties.TombsOfAmascut");
const TombsShared = require("../plugins/minigames/toa/Shared.TombsOfAmascut");

const LOBBY = TombsShared.LOBBY_RETURN;
const FIRE = 3;
const FLAMES = 128;
/** On Akkha's fire quadrant, the tile beside it, and one out of a flame's reach. */
const [HERE, BESIDE, AWAY] = [[3674, 5408], [3675, 5408], [3680, 5408]];
const [HIT, OUT] = ["You have been set alight!", "The fire around you goes out."];
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(LOBBY.x, LOBBY.y, true);
  PM.emitServerStartup({});
  const { bossHit } = TombsShared;
  TombsShared.bossHit = (player, amount) => { player.fireLog?.hits.push(now()); return bossHit(player, amount); };
});

const now = () => World.getProcessCycle();
const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const stand = ({ player }, [x, y]) => player.moveTo(new core.Location(x, y, 1));

/** A raider with 99 Hitpoints. `log` has the ticks of the flames on them and of the raid's hits, and what they say and read. */
async function login() {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {},
  };
  const connection = new ClientConnection(channel);
  const name = `toafire${next++}`;
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.moveTo(new core.Location(LOBBY.x, LOBBY.y, LOBBY.z ?? 0));
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  const log = player.fireLog = { flames: [], hits: [], says: [], lines: [] };
  const tap = (target, method, note) => {
    const original = target[method];
    target[method] = function (...args) { note(...args); return original.apply(this, args); };
  };
  tap(player, "performGraphic", (graphic) => { if (graphic?.getId?.() === FLAMES) log.flames.push(now()); });
  tap(player, "forceChat", (text) => log.says.push([now(), text]));
  tap(player.getPacketSender(), "sendTypedMessage", (type, text) => log.lines.push([now(), text.replace(/@[^@]*@|<[^>]*>/g, "")]));
  return { connection, player, log };
}

/** Two raiders in Akkha's fight, who only stands there: the first burns and has just had flame `flame`, the second is out of its reach. */
async function burning(t, flame) {
  const party = [await login(), await login()];
  ticks(1);
  const [leaver, stayer] = party;
  TombsParties.createParty(leaver.player).addPlayer(stayer.player);
  const raid = Tombs.begin(leaver.player);
  for (const key of ["MAIN_HALL", "HET_BOSS"]) {
    for (const { player } of party) raid.enterRoom(player, key, { leaderOnly: false });
    ticks(8);
  }
  const { room } = raid;
  assert.equal(room.key, "HET_BOSS");
  room.start();
  room.attack = room.runSpecial = () => {};
  t.after(() => {
    for (const { player } of party) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    ticks(3);
    raid.dispose();
  });
  stand(leaver, HERE);
  stand(stayer, AWAY);
  ticks(1);
  room.elementHit(leaver.player, FIRE, "a test");
  ticks(3 * flame - 2);
  assert.equal(leaver.log.flames.length, flame);
  for (const { player } of party) player.setHitpoints(99);
  return { raid, room, leaver, stayer };
}

/** The click on the crystal's Teleport in the inventory. */
async function crystal({ player, connection }) {
  const id = TombsShared.escapeCrystalId();
  player.getInventory().adds(id, 1);
  const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  const option = core.CacheDefinitions.getItem(id).inventoryActions.indexOf("Teleport");
  await connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, slot, itemId: id, buttonNum: [2, 3, 4, 6, 7][option] }]);
}

const abandon = ({ player }, raid) => raid.leave(player, { teleport: true });

const WAYS = [
  ["by escape crystal", crystal],
  ["by abandoning the raid", abandon],
  ["by logging out", ({ player }) => { player.getForcedLogoutTimer().start(0); player.requestLogout(); }],
  ["by dying", ({ player }) => player.setHitpoints(0)],
];

const NOTHING = { flames: [], hits: [], says: [], lines: [] };

/** The first raider leaves, a click or a logout on their next turn, and the second steps beside them. From then on `leaver.log` counts. */
async function out(leave, { raid, leaver, stayer }) {
  await leave(leaver, raid);
  const inFight = () => raid.players.includes(leaver.player) && leaver.player.getHitpoints() > 0;
  if (inFight()) ticks(1);
  assert.ok(!inFight(), "no longer in the fight");
  for (const entries of Object.values(leaver.log)) entries.length = 0;
  stand(stayer, BESIDE);
}

for (const [way, leave] of WAYS) {
  test(`leaving ${way}: the fire is over, and nobody beside them catches it`, async (t) => {
    for (const flame of [2, 5]) { // the next flame comes before the move out, and after the fifth the line that it is out
      const fight = await burning(t, flame);
      const { leaver, stayer } = fight;
      await out(leave, fight);
      ticks(9);
      assert.deepEqual(leaver.log, NOTHING, `the one who left after flame ${flame}`);
      assert.deepEqual(stayer.log, NOTHING, `the one who stays, after flame ${flame}`);
      assert.equal(stayer.player.getHitpoints(), 99);
    }
  });

  test(`leaving ${way}: the fire of the one who stays goes on by itself`, async (t) => {
    const fight = await burning(t, 2);
    const { room, leaver, stayer } = fight;
    const at = now();
    room.applyEffect(stayer.player, FIRE);
    await out(leave, fight);
    ticks(20);
    const flames = [1, 4, 7, 10, 13].map((after) => at + after);
    assert.deepEqual(stayer.log, { flames, hits: flames.map((tick) => tick + 1), says: [[at, "Argh! It burns!"]], lines: [[at, HIT], [at + 15, OUT]] });
    assert.deepEqual(leaver.log, NOTHING);
  });
}

test("a burning orb that goes off on somebody who has just left sets nobody alight", async (t) => {
  const fight = await burning(t, 5);
  const { room, leaver, stayer } = fight;
  ticks(3);
  assert.equal(leaver.log.lines.at(-1)[1], OUT);
  room.spawnTrailOrb(leaver.player.getLocation().clone(), leaver.player);
  ticks(1);
  assert.equal([...room.trailOrbs.values()][0]?.victim, leaver.player, "stepped on");
  await out(abandon, fight);
  ticks(9);
  assert.equal(room.trailOrbs.size, 0, "it went off");
  assert.deepEqual([leaver.log.flames, leaver.log.says, leaver.log.lines], [[], [], []]);
  assert.deepEqual(stayer.log, NOTHING);
});
