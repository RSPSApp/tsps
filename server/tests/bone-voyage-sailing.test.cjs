"use strict";
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("bone-voyage-sailing");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, afterEach, test } = require("node:test");
// Bone Voyage at sea, tick by tick, as rsprox.com abbde8cdc9d8490abb20892c39cdb62c (revision 243, world 409) has it: real clicks
// through the real connection. Run after `yarn build`: node --test tests/bone-voyage-sailing.test.cjs
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameEngine } = require("../dist/game/GameEngine");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

let core, engine;
let next = 0;
const npcs = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  new NpcDefinitionLoader().load();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  engine = new GameEngine();
  engine.scheduleNextRun = () => {}; // ticks are driven by hand
});
afterEach(async () => {
  for (const player of [...World.getPlayers()]) if (player) await leave(player);
  for (const npc of npcs.splice(0)) World.getNpcs().remove(npc);
  await GameConstants.PLAYER_PERSISTENCE.flush();
});

const ticks = async (n) => { for (let i = 0; i < n; i++) await engine.run(); };
async function leave(player) {
  player.getSession().getChannel().close();
  for (let i = 0; i < 200 && player.isRegistered(); i++) { player.getCombat().reset(); await engine.run(); }
  assert.equal(player.isRegistered(), false);
}

function connect(name, save) {
  const listeners = [];
  const connection = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; }, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  });
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  return { name, connection, player: connection.player };
}

const DECK = [3363, 3453, 1];
const VOYAGE = "quest.bone_voyage.voyage";
const ATMOSPHERE = (161 << 16) | 1;
const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "bone_voyage");
const state = (p) => p.getAttribute(VOYAGE);
const open = (p, group) => p.getPacketSender().isSubInterfaceOpen(group);
const bar = (p) => p.getPacketSender().getVarbit(5798);
const at = (p) => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];

/** A player on the canal barge's deck with both protections handed over. `save` logs them in with it instead. */
async function enter(save = null) {
  const client = connect(`voyager${next++}`, save && { applyToPlayer(p) { p.setLocation(new core.Location(...DECK)); save(p); } });
  const { player } = client;
  PM.emitCustomEvent("account:skip-onboarding", { player });
  core.RegionManager.loadMapFiles(DECK[0], DECK[1], true);
  if (!save) {
    player.moveTo(new core.Location(...DECK));
    for (const key of ["charm", "potion"]) player.setAttribute(`quest.bone_voyage.${key}`, 2);
    quest().setStage(player, 9);
  }
  player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  await ticks(2);
  player.getPacketSender().sendInterfaceRemoval();
  // What the client is sent, by tick.
  client.sent = [];
  const sender = player.getPacketSender(), script = sender.sendInterfaceScript;
  sender.sendInterfaceScript = function (id, args) { if (id === 1993) client.sent.push(args[1]); return script.apply(this, arguments); };
  return client;
}

/** Client bytes, then a tick. */
async function click({ connection }, hex) {
  await connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
  await engine.run();
}
const le = (v) => (v & 255).toString(16).padStart(2, "0") + ((v >> 8) & 255).toString(16).padStart(2, "0");
const leAdd = (v) => ((v >> 8) & 255).toString(16).padStart(2, "0") + ((v + 128) & 255).toString(16).padStart(2, "0");
const beAdd = (v) => ((v + 128) & 255).toString(16).padStart(2, "0") + ((v >> 8) & 255).toString(16).padStart(2, "0");
const int = (v) => v.toString(16).padStart(8, "0");
const button = (child) => `17${int((604 << 16) | child)}ffffffff`;
const answer = (n) => `3e${leAdd(n)}${int((219 << 16) | 1)}`;
const proceed = (p) => { const group = p.getPacketSender().getChatboxGroupId(); return `3e${leAdd(0xffff)}${int((group << 16) | (group === 229 ? 4 : 5))}`; };
const chatbox = (p) => p.getPacketSender().getChatboxGroupId();

function leadNavigator() {
  const npc = core.NPC.create(core.NpcIdentifiers.LEAD_NAVIGATOR, new core.Location(3363, 3454, 1));
  World.getNpcs().add(npc);
  npcs.push(npc);
  return npc;
}

/** From the Lead Navigator to "I'm ready, let's go." on the screen. */
async function askToSail(client) {
  const npc = leadNavigator();
  await ticks(1);
  await click(client, `4c00${leAdd(npc.getIndex())}`);
  for (let i = 0; i < 40 && chatbox(client.player) !== 219; i++) {
    if (chatbox(client.player) >= 0) await click(client, proceed(client.player)); else await ticks(1);
  }
  assert.equal(chatbox(client.player), 219, "the Lead Navigator asks");
}

/** At sea from a save, the controls opened by a click on them. */
async function atSea(voyage) {
  const client = await enter((p) => {
    for (const key of ["charm", "potion"]) p.setAttribute(`quest.bone_voyage.${key}`, 2);
    p.setAttribute("quest.bone_voyage.stage", 10);
    p.setAttribute(VOYAGE, { phase: "sailing", progress: 0, points: 0, bearing: 0, throttle: 1, lastThrottle: 1, steer: 0, ticks: 0, offCourse: 0, prevailing: 4, ...voyage });
  });
  const tile = client.player.getArea().sourceTile(1818, 4760, 1);
  await click(client, `60${beAdd(tile.getX())}${le(tile.getY())}00${leAdd(30569)}`);
  for (let i = 0; i < 6 && !open(client.player, 604); i++) await ticks(1);
  assert.ok(open(client.player, 604) && open(client.player, 603), "the controls are open");
  client.player.getArea().state.ticks = 0; // the next update is four ticks away
  return client;
}
/** No gust and no change of the wind. */
async function steadyWind(run) {
  const random = Math.random;
  Math.random = () => 0.5;
  try { await run(); } finally { Math.random = random; }
}
/** How many ticks until this is so. */
async function after(done, max = 30) {
  for (let i = 1; i <= max; i++) { await ticks(1); if (done()) return i; }
  assert.fail(`not within ${max} ticks: ${done}`);
}

test("the crew's boxes: the first with the barge at sea, three ticks after the answer; the Junior Navigator two after the second (t2331-2345)", async () => {
  const client = await enter();
  const { player } = client;
  await askToSail(client);
  await click(client, answer(1));
  assert.ok(open(player, 174), "the screen fades out");
  assert.equal(chatbox(player), -1, "over an empty chatbox");
  assert.equal(await after(() => chatbox(player) === 229), 3);
  assert.ok(player.getArea()?.sourceTile, "the box opens on the barge at sea");
  await click(client, proceed(player));
  assert.equal(chatbox(player), 229);
  await click(client, proceed(player));
  assert.equal(chatbox(player), -1, "the fade in plays over an empty chatbox");
  assert.equal(await after(() => chatbox(player) === 231), 2);
  assert.equal(state(player).phase, "briefing");
  for (let i = 0; i < 60 && !open(player, 604); i++) if (chatbox(player) >= 0) await click(client, proceed(player)); else await ticks(1);
  assert.ok(open(player, 604), "the briefing ends with the controls");
  assert.equal(open(player, 174), false, "the fade is gone");
});

const controls = (p) => { const tile = p.getArea().sourceTile(1818, 4760, 1); return `60${beAdd(tile.getX())}${le(tile.getY())}00${leAdd(30569)}`; };
const step = (p) => `10${leAdd(at(p)[1] + 1)}00${leAdd(at(p)[0])}${beAdd(0)}`;

test("a click on the world in the waits before the crew's first box and the Junior Navigator's first line does nothing (t2344)", async () => {
  const client = await enter();
  const { player } = client;
  await askToSail(client);
  await click(client, answer(1));
  const deck = at(player);
  for (let i = 0; i < 2; i++) {
    await click(client, step(player));
    assert.deepEqual(at(player), deck);
  }
  await click(client, step(player)); // sent before the box is seen
  assert.equal(chatbox(player), 229, "the first box still comes");
  await click(client, proceed(player));
  await click(client, proceed(player));
  assert.equal(chatbox(player), -1);
  const barge = at(player);
  await click(client, controls(player));
  assert.equal(open(player, 604), false);
  assert.deepEqual(at(player), barge);
  await click(client, step(player));
  assert.equal(chatbox(player), 231, "the Junior Navigator still speaks");
  assert.equal(state(player).phase, "briefing");
  await click(client, controls(player));
  assert.ok(open(player, 604), "over an open box the click counts");
});

for (const [sails, throttle, step] of [["half", 1, 8], ["lowered", 0, 12]]) {
  for (const relog of [false, true]) {
    test(`who dies as the barge comes in with ${sails} sails stays where they came back${relog ? ", also after a relog" : ""}; the quest completes`, async () => {
      const { player } = await atSea({ progress: 90, throttle, lastThrottle: throttle });
      await after(() => bar(player) === 100);
      player.setHitpoints(0);
      player.appendDeath();
      const back = await after(() => at(player)[0] < 6000, step);
      const spot = at(player);
      assert.deepEqual([open(player, 604), open(player, 603), player.getPacketSender().getVarbit(6719)], [false, false, 0], "the panel, its overlay and the dark minimap are gone");
      if (relog) {
        const voyage = { ...state(player) };
        await leave(player);
        const again = await enter((p) => {
          p.setLocation(new core.Location(...spot));
          p.setAttribute("quest.bone_voyage.stage", 10);
          p.setAttribute(VOYAGE, voyage);
        });
        assert.deepEqual(at(again.player), spot);
        assert.equal(quest().getStage(again.player), 11);
        return;
      }
      for (let i = back; i < step + 8; i++) {
        await ticks(1);
        assert.deepEqual(at(player), spot);
        assert.equal(open(player, 174), false, "no fade ashore");
      }
      assert.equal(quest().getStage(player), 11);
    });
  }
}

test("half sails: bar and bearing step every eight ticks, the bearing sent each time (t2408-2688)", () => steadyWind(async () => {
  const client = await atSea({});
  const { player } = client;
  const seen = [];
  client.sent.length = 0;
  for (let i = 1; i <= 24; i++) {
    await ticks(1);
    const now = [bar(player), client.sent.length];
    if (now.join() !== (seen.at(-1)?.slice(1) ?? [0, 0]).join()) seen.push([i, ...now]);
    player.getArea().state.bearing = 0;
  }
  assert.deepEqual(seen, [[8, 10, 1], [16, 20, 2], [24, 30, 3]]);
}));

test("a half-sail step moves the bearing by both of its updates (up to 14 steps of 391 on live, t2416 and t2504)", () => steadyWind(async () => {
  const client = await atSea({ steer: 1 });
  await ticks(7);
  assert.equal(state(client.player).bearing, 0);
  await ticks(1);
  assert.equal(state(client.player).bearing, 14, "twice the wind's 3 and the rudder's 4");
}));

for (const [sails, throttle, step] of [["full", 2, 4], ["half", 1, 8], ["lowered", 0, 12]]) {
  test(`with ${sails} sails the barge lands a step after the bar fills: the fade ${step} ticks on, the deck three later, the scroll three after that`, async () => {
    const { player } = await atSea({ progress: 90, throttle, lastThrottle: throttle });
    assert.equal(await after(() => bar(player) === 100), step);
    assert.equal(await after(() => !open(player, 604)), step);
    assert.equal(open(player, 603), false);
    assert.ok(open(player, 174));
    assert.equal(await after(() => at(player).join() === "3723,3784,1"), 3);
    assert.equal(await after(() => quest().getStage(player) === 11), 3);
  });
}

test("a bank, All Settings and a movement hold leave a voyage under way as they found it", async () => {
  const client = await atSea({ progress: 90 });
  const { player } = client;
  await after(() => bar(player) === 100);
  await click(client, "1700740020ffffffff"); // All Settings
  player.getBank(0).open();
  player.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
  await after(() => quest().getStage(player) === 11);
  assert.deepEqual(at(player), [3723, 3784, 1]);
});
