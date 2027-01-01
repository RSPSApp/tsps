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

/** The sailing screen's buttons as a recording's clicks name them. */
const SAILING_BUTTONS = { left: 39, right: 38, raise: 11, lower: 12 };
/**
 * Plays `clicks` ([tick, button]) through the connection from `from` to `to`, an update falling due every four ticks after `from`. `bearings`
 * ([tick, steps from north]) puts the barge where the recording's wind had it. Gives the bar's changes and, by tick, script 1993's last
 * bearing, sails and rudder.
 */
async function replay(client, { from, to, clicks, bearings = [] }) {
  const { player } = client, sender = player.getPacketSender(), script = sender.sendInterfaceScript;
  const bars = [], scripts = new Map();
  let tick = from, last = bar(player);
  sender.sendInterfaceScript = function (id, args) { if (id === 1993) scripts.set(tick, [args[1], args[5], args[7]]); return script.apply(this, arguments); };
  while (tick < to) {
    tick++;
    const now = clicks.filter(([at]) => at === tick).map(([, name]) => button(SAILING_BUTTONS[name])).join("");
    if (now) await client.connection.dispatch(decodeClientPackets(Buffer.from(now, "hex")));
    await engine.run();
    if (bar(player) !== last) bars.push([tick, last = bar(player)]);
    const moved = bearings.find(([at]) => at === tick);
    if (moved && player.getArea()?.state) player.getArea().state.bearing = moved[1];
  }
  sender.sendInterfaceScript = script;
  return { bars, scripts };
}

// rsprox.com abbde8cdc9d8490abb20892c39cdb62c, 2402 to 2688: every click on the rudder, on the tick that answers it; the sails stay at half.
const RECORDED_RUDDER = {
  left: [2403, 2434, 2437, 2438, 2440, 2442, 2453, 2455, 2456, 2458, 2493, 2494, 2496, 2498, 2605, 2607, 2608, 2610, 2612, 2614, 2616, 2618, 2620, 2622, 2624,
    2626, 2642, 2644, 2646, 2648, 2650, 2652, 2654, 2656, 2658, 2660, 2662, 2664, 2666],
  right: [2421, 2423, 2424, 2426, 2445, 2447, 2448, 2450, 2468, 2470, 2472, 2502, 2505, 2506, 2508, 2510, 2512, 2514, 2516, 2518, 2520, 2522, 2524, 2526, 2528,
    2530, 2532, 2534, 2536, 2538, 2540, 2542, 2544, 2546, 2548, 2550, 2552, 2554, 2556, 2558, 2560, 2562, 2564, 2566, 2568, 2570, 2572, 2574, 2576, 2578, 2580,
    2582, 2584, 2586, 2588, 2590, 2592, 2594, 2596, 2671, 2673],
};
// Each tick with script 1993: the bearing in steps of 391 from north, and the rudder (0 straight, 1 left, 2 right).
const RECORDED_SCRIPTS = [[2403, 0, 1], [2408, -2, 1], [2416, 11, 1], [2421, 11, 0], [2423, 11, 2], [2424, -1, 2], [2432, -6, 2], [2434, -6, 0], [2437, -6, 1],
  [2440, 7, 1], [2445, 7, 0], [2447, 7, 2], [2448, -6, 2], [2453, -6, 0], [2455, -6, 1], [2456, -1, 1], [2464, 4, 1], [2468, 4, 0], [2470, 4, 2], [2472, -1, 2],
  [2480, 2, 2], [2488, -8, 2], [2493, -8, 0], [2494, -8, 1], [2496, 6, 1], [2502, 6, 0], [2504, 15, 0], [2505, 15, 2], [2512, 18, 2], [2520, 13, 2], [2528, 8, 2],
  [2536, 9, 2], [2544, 4, 2], [2552, 8, 2], [2560, 9, 2], [2568, 12, 2], [2576, 13, 2], [2584, 13, 2], [2592, 2, 2], [2600, -9, 2], [2605, -9, 0], [2607, -9, 1],
  [2608, -12, 1], [2616, -12, 1], [2624, 2, 1], [2632, -2, 1], [2640, -6, 1], [2648, -6, 1], [2656, -9, 1], [2664, 5, 1], [2671, 5, 0], [2672, -2, 0], [2673, -2, 2],
  [2680, 0, 2], [2688, 0, 2]];
const RECORDED_BAR = [[2408, 10], [2416, 20], [2424, 15], [2432, 25], [2440, 35], [2448, 30], [2456, 40], [2464, 50], [2472, 60], [2480, 70], [2488, 80], [2496, 75],
  [2504, 85], [2512, 80], [2520, 75], [2528, 70], [2536, 65], [2544, 60], [2552, 70], [2560, 65], [2568, 60], [2576, 55], [2584, 50], [2592, 45], [2600, 55],
  [2608, 50], [2616, 45], [2624, 40], [2632, 50], [2640, 60], [2648, 70], [2656, 80], [2664, 75], [2672, 85], [2680, 95], [2688, 100]];

test("the recorded voyage replayed click by click: each change of the bar and each script 1993 on its own tick (t2402-2699)", async () => {
  const client = await atSea({}), { player } = client;
  const clicks = Object.entries(RECORDED_RUDDER).flatMap(([name, at]) => at.map((tick) => [tick, name]));
  assert.equal(clicks.length, 100);
  const { bars, scripts } = await replay(client, { from: 2400, to: 2688, clicks, bearings: RECORDED_SCRIPTS });
  assert.deepEqual(bars, RECORDED_BAR);
  assert.deepEqual([...scripts].map(([tick, [, sails, rudder]]) => [tick, sails, rudder]), RECORDED_SCRIPTS.map(([tick, , rudder]) => [tick, 1, rudder]));
  assert.equal(await after(() => !open(player, 604)), 2696 - 2688);
  assert.equal(await after(() => at(player).join() === "3723,3784,1"), 2699 - 2696);
});

// The sail clicks of the first capture (docs/quests/bone-voyage/README.md), as the review of this change lists them with the steps around them.
for (const [name, { voyage, from, to, clicks, steps, silent = [] }] of Object.entries({
  "half at 396, lowered at 399": { voyage: {}, from: 388, to: 413, clicks: [[399, "lower"], [405, "right"]], steps: [396, 404], silent: [406, 407, 408, 409, 410, 411, 412] },
  "lowered at 675 and 676, raised at 682 and 683": {
    voyage: { throttle: 2, lastThrottle: 2 }, from: 674, to: 690, clicks: [[675, "lower"], [676, "lower"], [682, "raise"], [683, "raise"]],
    steps: [678, 690], silent: [679, 680, 681, 684, 685, 686, 687, 688, 689],
  },
  "half at 482, raised at 485": { voyage: {}, from: 474, to: 494, clicks: [[485, "raise"]], steps: [482, 490, 494] },
})) test(`the first capture's sails, ${name}: steps at ${steps.join(", ")}`, () => steadyWind(async () => {
  const client = await atSea(voyage);
  const { bars, scripts } = await replay(client, { from, to, clicks, bearings: Array.from({ length: to - from }, (_, i) => [from + i + 1, 0]) });
  assert.deepEqual(bars.map(([tick]) => tick), steps);
  assert.deepEqual(silent.filter((tick) => scripts.has(tick)), [], "nothing is sent between the steps but the answers to clicks");
}));

test("a change of the sails counts from the next step on: full, lowered on 5 and 6, full again on 12 and 13", () => steadyWind(async () => {
  const client = await atSea({ throttle: 2, lastThrottle: 2 });
  const { bars } = await replay(client, {
    from: 0, to: 24, clicks: [[5, "lower"], [6, "lower"], [12, "raise"], [13, "raise"], [13, "raise"]], bearings: Array.from({ length: 24 }, (_, i) => [i + 1, 0]),
  });
  assert.deepEqual(bars.map(([tick]) => tick), [4, 8, 20, 24]);
}));

for (const [sails, throttle, wait] of [["full", 2, 4], ["half", 1, 8], ["lowered", 0, 12]]) {
  test(`with ${sails} sails the bearing moves every ${wait} ticks, on the step and not between`, () => steadyWind(async () => {
    const client = await atSea({ throttle, lastThrottle: throttle, steer: 1 });
    const moved = [];
    for (let i = 1, last = 0; i <= 24; i++) {
      await ticks(1);
      const now = state(client.player).bearing;
      if (now !== last) moved.push(i);
      last = now;
    }
    assert.deepEqual(moved, Array.from({ length: 24 / wait }, (_, i) => (i + 1) * wait));
  }));
}

/** Logs out, and in again from what the disk holds. */
async function relog(client) {
  await leave(client.player);
  await GameConstants.PLAYER_PERSISTENCE.flush();
  return loginFrom(client.name, GameConstants.PLAYER_PERSISTENCE.load(client.name));
}
/** What a server stop writes for this player. The stop is called off after the saves, so the test's world goes on. */
async function savedByStop({ name }) {
  const error = console.error;
  console.error = (...args) => { if (args[1]?.message !== "called off") error(...args); };
  try { await Server.gracefulShutdown("test", "exit", { afterPersist() { throw new Error("called off"); } }); } finally { console.error = error; }
  return GameConstants.PLAYER_PERSISTENCE.load(name);
}
async function loginFrom(name, save) {
  assert.ok(save, "the save is on the disk");
  const again = connect(name, save);
  again.player.needsPlacement = false;
  await new Promise((resolve) => setImmediate(resolve));
  await ticks(2);
  return again.player;
}

for (const [sails, throttle, wait] of [["full", 2, 4], ["half", 1, 8], ["lowered", 0, 12]]) {
  test(`who dies as the barge comes in with ${sails} sails and logs in again from the disk stays where they came back, whenever they died`, async () => {
    // Later deaths come back to a completed quest.
    for (let died = 0; died <= wait - 2; died++) {
      const client = await atSea({ progress: 90, throttle, lastThrottle: throttle });
      await after(() => bar(client.player) === 100);
      await ticks(died);
      client.player.setHitpoints(0);
      client.player.appendDeath();
      await after(() => at(client.player)[1] < 3300 && at(client.player)[0] < 3300, 12);
      const spot = at(client.player);
      assert.equal(quest().getStage(client.player), 10, `died ${died} ticks after the bar filled: the quest is still to complete`);
      const player = await relog(client);
      assert.deepEqual(at(player), spot, `died ${died} ticks after the bar filled`);
      assert.equal(quest().getStage(player), 11);
    }
  });
}

for (const [sails, throttle, wait] of [["full", 2, 4], ["half", 1, 8], ["lowered", 0, 12]]) {
  test(`a server stop while somebody dies as the barge comes in with ${sails} sails saves them where they respawn, with the quest to complete once`, async () => {
    for (let died = 0; died <= wait + 3; died++) for (const dying of [1, 3, 5]) {
      const when = `died ${died} ticks after the bar filled, the stop ${dying} later`;
      const client = await atSea({ progress: 90, throttle, lastThrottle: throttle });
      await after(() => bar(client.player) === 100);
      await ticks(died);
      client.player.setHitpoints(0);
      client.player.appendDeath();
      await ticks(dying);
      const save = await savedByStop(client);
      await leave(client.player);
      const player = await loginFrom(client.name, save);
      const [x, y, z] = at(player);
      assert.ok(x < 3300 && y < 3300 && z === 0, `${when}: at ${x},${y},${z}`);
      assert.equal(quest().getStage(player), 11, when);
      assert.equal(player.getAttribute("quest.points"), 1, when);
      await leave(player);
    }
  });
}

const BREAD = 2309;
const INVENTORY = (149 << 16);
/** Every kind of packet `player:world-input` carries (NetworkBuilder.ts, WORLD_INTERACTIONS and a spell on the inventory), as it is decoded. */
const WORLD_INPUT = (player, slot) => {
  const [x, y, level] = at(player), on = { x, y: y + 1 };
  const item = { slot, itemId: BREAD, widgetId: INVENTORY }, spell = { spellWidget: 218, spellChild: 20, spellItemId: -1 };
  return {
    world: [
      { type: "move", worldX: x, worldY: y + 1, modifierFlags: 0 }, { type: "pathfind", id: 1, fromX: x, fromY: y, level, toX: x, toY: y + 1, size: 1 },
      { type: "teleport", ...on, level }, { type: "world_map_click", ...on, level },
      { type: "npc_option", index: 1, clickType: 1 }, { type: "object_option", id: 30569, ...on, clickType: 1 }, { type: "world_entity_option", index: 1, clickType: 1 },
      { type: "player_option", index: 2, option: 3 }, { type: "ground_item_action", itemId: BREAD, ...on, optionIndex: 3 },
      { type: "item_on_player", targetIndex: 2, ...item }, { type: "item_on_npc", targetIndex: 1, ...item }, { type: "item_on_object", objectId: 30569, ...on, ...item },
      { type: "item_on_ground", groundItemId: BREAD, ...on, ...item },
      { type: "spell_on_npc", targetIndex: 1, ...spell }, { type: "spell_on_player", targetIndex: 2, ...spell }, { type: "spell_on_object", objectId: 30569, ...on, ...spell },
      { type: "spell_on_ground", groundItemId: BREAD, ...on, ...spell },
      ...["npc", "loc", "ground", "player"].map((kind) => ({ type: "inventory_use_on", slot, itemId: BREAD, target: { kind, id: 1, ...on, level } })),
    ],
    inventory: [
      { type: "inventory_action", slot, itemId: BREAD, widgetId: INVENTORY, option: "Eat" },
      { type: "inventory_use_on", slot, itemId: BREAD, target: { kind: "inventory", slot: slot + 1, itemId: BREAD } },
      { type: "widget_target", targetWidgetId: INVENTORY, targetSlot: slot, targetItemId: BREAD, sourceWidgetId: (218 << 16) | 20, sourceSlot: -1, sourceItemId: -1 },
    ],
  };
};
const breadSlot = (player) => player.getInventory().getItems().findIndex((item) => item?.getId() === BREAD);
/** From the answer into the first wait or, two boxes on, the second. */
async function inWait(second) {
  const client = await enter(), { player } = client;
  player.getInventory().add(new core.Item(BREAD, 2), false);
  await askToSail(client);
  await click(client, answer(1));
  if (second) {
    await after(() => chatbox(player) === 229);
    await click(client, proceed(player));
    await click(client, proceed(player));
  }
  assert.equal(chatbox(player), -1);
  assert.ok(player.getDialogueManager().isActive(), "the talk waits");
  return client;
}
for (const second of [false, true]) {
  const where = second ? "before the Junior Navigator's first line" : "before the crew's first box";
  test(`every click on the world in the wait ${where} is dropped and the talk goes on`, async () => {
    const client = await inWait(second), { player } = client, spot = at(player);
    await client.connection.dispatch(WORLD_INPUT(player, breadSlot(player)).world);
    await ticks(1);
    assert.deepEqual(at(player), spot);
    assert.equal(player.getInventory().getAmount(BREAD), 2);
    assert.ok(await after(() => chatbox(player) === (second ? 231 : 229), 3));
    assert.equal(state(player).phase, "briefing");
  });
  test(`a click in the inventory in the wait ${where} works and ends the briefing; the controls can be operated`, async () => {
    for (let kind = 0; kind < 4; kind++) {
      const client = await inWait(second), { player } = client, slot = breadSlot(player);
      // The game client's own bytes for Eat, then the packets that `player:world-input` carries.
      const packets = kind ? [WORLD_INPUT(player, slot).inventory[kind - 1]]
        : decodeClientPackets(Buffer.from(`19${int(INVENTORY)}${slot.toString(16).padStart(4, "0")}${BREAD.toString(16).padStart(4, "0")}`, "hex"));
      await client.connection.dispatch(packets);
      await ticks(1);
      assert.equal(player.getDialogueManager().isActive(), false, `${packets[0].type} ends the talk`);
      if (packets[0].type === "inventory_action") assert.equal(player.getInventory().getAmount(BREAD), 1, "the bread is eaten");
      await after(() => state(player).phase === "sailing", 6);
      await click(client, controls(player));
      assert.ok(open(player, 604));
    }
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
