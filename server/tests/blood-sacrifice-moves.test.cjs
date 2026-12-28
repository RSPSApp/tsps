// Run after `yarn build`: node --test tests/blood-sacrifice-moves.test.cjs
// The Ancient godsword's Blood Sacrifice on a player who moves before it lands (Wiki, revision 15318997): 25 damage unless they
// are five tiles away, teleported or left an instance. A hop or an Agility shortcut places a player as a teleport does, but is none.
// Every plugin loaded, players who logged in, their clicks as client messages, real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("blood-sacrifice-moves");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

const SACRIFICED = "You have been sacrificed.";
const ESCAPED = "You have escaped the blood sacrifice.";
const DITCH = 23271;
const CREVICE = 53259; // Wilderness Slayer Cave
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.RegionManager.init();
  ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});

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
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

function enter(t, tile) {
  const name = `marked${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  t.after(() => { World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  for (const skill of ["HITPOINTS", "AGILITY"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  }
  const client = { connection, player, told: [] };
  const send = player.sendMessage.bind(player);
  player.sendMessage = (line) => { if (line === SACRIFICED || line === ESCAPED) client.told.push(line); return send(line); };
  place(client, tile);
  ticks(1);
  return client;
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const at = ({ player }) => [player.getLocation().getX(), player.getLocation().getY()];
function place({ player }, [x, y, z = 0]) {
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, z));
  player.needsPlacement = false;
}
/** What a special that hits leaves behind: the mark, eight ticks before it lands. */
function mark(attacker, target) {
  const method = core.CombatSpecial.getById("ancient_godsword").getCombatMethod();
  method.handleAfterHitEffects(new core.PendingHit(attacker.player, target.player, method, { damage: 40, rollAccuracy: false, experience: false }));
}
const cross = ({ connection }, id, [x, y]) => connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const teleport = ({ player }, [x, y]) =>
  core.TeleportHandler.teleport(player, new core.Location(x, y, 0), core.TeleportType.NORMAL, false);

/** The far side of the ditch is y 3523, three tiles from the click at y 3520. */
for (const [away, y, ends] of [[4, 3519, SACRIFICED], [5, 3518, ESCAPED]]) {
  test(`a hop over the Wilderness Ditch that lands ${away} tiles from the attacker: ${ends}`, (t) => {
    const attacker = enter(t, [3087, y]), target = enter(t, [3087, 3520]);
    mark(attacker, target);
    cross(target, DITCH, [3087, 3521]);
    ticks(5);
    assert.deepEqual(at(target), [3087, 3523], "over the ditch");
    assert.equal(attacker.player.calculateDistance(target.player), away);
    ticks(5);
    assert.deepEqual(target.told, [ends]);
    assert.equal(target.player.getHitpoints(), ends === SACRIFICED ? 74 : 99);
  });
}

for (const [tiles, from, crevice, to, beside] of [
  ["four", [3334, 10118], [3334, 10119], [3334, 10122], [3334, 10118]],
  ["six", [3342, 10148], [3342, 10149], [3342, 10154], [3342, 10155]],
]) {
  test(`an Agility shortcut of ${tiles} tiles is no teleport`, (t) => {
    const attacker = enter(t, beside), target = enter(t, from);
    mark(attacker, target);
    cross(target, CREVICE, crevice);
    ticks(6);
    assert.deepEqual(at(target), to, "through the crevice");
    ticks(4);
    assert.deepEqual(target.told, [SACRIFICED]);
    assert.equal(target.player.getHitpoints(), 74);
  });
}

for (const [how, landing] of [["across the map", [3222, 3218]], ["to a tile three away", [3087, 3517]]]) {
  test(`a teleport ${how} ends it, with the attacker beside them again`, (t) => {
    const attacker = enter(t, [3088, 3520]), target = enter(t, [3087, 3520]);
    mark(attacker, target);
    teleport(target, landing);
    ticks(6);
    assert.deepEqual(at(target), landing);
    place(attacker, [landing[0] + 1, landing[1]]);
    ticks(4);
    assert.deepEqual(target.told, [ESCAPED]);
    assert.equal(target.player.getHitpoints(), 99);
  });
}

test("a teleport that lands in the same tick as a hop ends it, with the attacker beside them again", (t) => {
  const attacker = enter(t, [3088, 3520]), target = enter(t, [3087, 3520]);
  const moves = [];
  const moveTo = target.player.moveTo.bind(target.player);
  target.player.moveTo = (tile) => { moves.push([World.getProcessCycle(), tile.getX(), tile.getY()]); return moveTo(tile); };
  mark(attacker, target);
  cross(target, DITCH, [3087, 3521]);
  ticks(1);
  assert.ok(target.player.getForceMovement(), "mid-hop");
  teleport(target, [3222, 3218]);
  ticks(4);
  assert.deepEqual(moves.map(([, ...tile]) => tile), [[3087, 3523], [3222, 3218]], "over the ditch, then away");
  assert.equal(moves[0][0], moves[1][0], "in one tick");
  place(attacker, [3223, 3218]);
  ticks(5);
  assert.deepEqual(target.told, [ESCAPED]);
  assert.equal(target.player.getHitpoints(), 99);
});

test("each of two marks on one player goes by what they did since", (t) => {
  const first = enter(t, [3088, 3520]), second = enter(t, [3086, 3520]), target = enter(t, [3087, 3520]);
  mark(first, target);
  ticks(1);
  place(target, [3222, 3218]);
  place(first, [3223, 3218]);
  place(second, [3221, 3218]);
  mark(second, target);
  ticks(10);
  assert.deepEqual(target.told, [ESCAPED, SACRIFICED], "the teleport came after the first and before the second");
  assert.equal(target.player.getHitpoints(), 74);
});

test("a hop spares nobody from two marks", (t) => {
  const first = enter(t, [3087, 3519]), second = enter(t, [3086, 3520]), target = enter(t, [3087, 3520]);
  mark(first, target);
  mark(second, target);
  cross(target, DITCH, [3087, 3521]);
  ticks(10);
  assert.deepEqual(at(target), [3087, 3523]);
  assert.deepEqual(target.told, [SACRIFICED, SACRIFICED]);
  assert.equal(target.player.getHitpoints(), 49);
});
