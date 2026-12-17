// Run after `yarn build`: node --test tests/monkey-madness-i-post-quest-travel.test.cjs
// Monkey Madness I (#4101): travel with Waydar and Lumdo after the quest. Real plugin set, real player at stage 9 (complete), real
// NPCs; the dialogue is continued with dialogue_continue packets, as the client sends them.
//  - Lumdo's own post-quest lines ("As you wish.") row the player between Crash Island and Ape Atoll.
//  - Waydar in the hangar offers "Shall we return to Crash Island?" and "Yes, let's go." flies the player there.
//  - Waydar on Crash Island: "I need to return to your kingdom." drops the player at the Stronghold (2395,3500).
// Not verified: retail timing of the moves.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const core = PM.getCoreApi();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { Location } = require("../dist/game/model/Location");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const runtime = require("../plugins/quests/QuestRuntime");

const CRASH = new Location(2893, 2727, 0);
const ATOLL = new Location(2802, 2707, 0);
const HANGAR = new Location(2649, 4516, 0);
const STRONGHOLD = new Location(2395, 3500, 0);
const STAGE_COMPLETE = 9;
const hookErrors = [];
const originalConsoleError = console.error;
let hunterShutdown;
let index = 19500;

before(async () => {
  console.error = (...args) => {
    if (String(args[0]).includes("hook failed")) hookErrors.push(String(args[0]));
    originalConsoleError(...args);
  };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const previousDisableBots = process.env.DISABLE_PLAYER_BOTS;
  try {
    process.env.DISABLE_PLAYER_BOTS = "1";
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  } finally {
    if (previousDisableBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = previousDisableBots;
  }
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const l of [CRASH, ATOLL, HANGAR, STRONGHOLD]) core.RegionManager.loadMapFiles(l.getX(), l.getY());
  // Hunter's Ceto line hook reads its startup-owned core on every dialogue line.
  // Run the actual registered lifecycle pair; unrelated HTTP/world startup is unnecessary.
  const starts = PM.serverStartupHooks.filter(hook => hook.pluginName === "Hunter" && hook.handlerName === "bound start");
  const stops = PM.serverShutdownHooks.filter(hook => hook.pluginName === "Hunter");
  assert.equal(starts.length, 1, "Hunter has one registered startup hook");
  assert.equal(stops.length, 1, "Hunter has one registered shutdown hook");
  hunterShutdown = stops[0].handler;
  starts[0].handler({ timestamp: Date.now() });
});

after(() => {
  try {
    hunterShutdown?.({ timestamp: Date.now() });
  } finally {
    console.error = originalConsoleError;
  }
  assert.deepEqual(hookErrors, [], "the native dialogue path has no plugin hook errors");
});

/** Lets a faded trip run its course. */
function ticks(count) {
  for (let i = 0; i < count; i++) core.TaskManager.process();
}

function traveller(at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel), at.clone());
  p.setIndex(index++);
  p.setUsername(`traveller${index}`);
  p.setRegistered(true);
  p.setNeedsPlacement(false);
  p.setAttribute("bot-skip-persistence", true);
  runtime.getRegisteredQuests().find((q) => q.key === "monkey_madness_i").setStage(p, STAGE_COMPLETE);
  const connection = new ClientConnection(channel);
  connection.player = p;
  const lines = [];
  const sender = p.getPacketSender();
  const original = sender.sendString.bind(sender);
  sender.sendString = (...args) => { lines.push(String(args[0])); return original(...args); };
  const send = async (packet) => { await connection.dispatch([packet]); connection.processTurnPackets(); };
  /** Continues one step; a menu takes option `choose` (1-based). */
  async function step(choose = 1) {
    if (MultiChatboxPrompt.getPending(p)) {
      await send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: choose });
    } else {
      await send({ type: "dialogue_continue", widgetId: (p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
    }
  }
  return { p, lines, step };
}

/** Talks to an NPC next to the player and continues until the player stands on `to` (or 20 steps). */
async function talkUntilMoved(t, at, npcId, to, choose) {
  const { p, lines, step } = traveller(at);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  const npc = PM.spawnNpc({ id: npcId, x: at.getX() + 1, y: at.getY(), z: 0, ownerOnly: true, owner: p }, "travel-test");
  assert.ok(npc, "the NPC spawned");
  t.after(() => npc.setRegistered?.(false));
  PM.emitNpcInteraction({ player: p, npc, npcId, action: "Talk-to", clickType: 1, handled: false });
  for (let i = 0; i < 20 && !p.getLocation().equals(to); i++) {
    await step(choose);
    ticks(9);
  }
  return { p, lines };
}

const at = (p) => `${p.getLocation().getX()},${p.getLocation().getY()}`;

test("Lumdo rows a finished player from Crash Island to Ape Atoll", async (t) => {
  const { p, lines } = await talkUntilMoved(t, CRASH, core.NpcIdentifiers.LUMDO_3, ATOLL, 1);
  assert.ok(lines.includes("Can you take me back to Ape Atoll?"), `his post-quest page plays: ${lines.join(" | ")}`);
  assert.ok(p.getLocation().equals(ATOLL), `rowed to Ape Atoll: at ${at(p)}`);
});

test("Lumdo rows a finished player from Ape Atoll back to Crash Island", async (t) => {
  const { p, lines } = await talkUntilMoved(t, ATOLL, core.NpcIdentifiers.LUMDO_3, CRASH, 1);
  assert.ok(lines.includes("Can you take me back to Crash Island?"), `his post-quest page plays: ${lines.join(" | ")}`);
  assert.ok(p.getLocation().equals(CRASH), `rowed to Crash Island: at ${at(p)}`);
});

test("Waydar in the hangar flies a finished player to Crash Island", async (t) => {
  const { p, lines } = await talkUntilMoved(t, HANGAR, core.NpcIdentifiers.WAYDAR, CRASH, 1);
  assert.ok(lines.includes("Shall we return to Crash Island?"), `he offers the flight: ${lines.join(" | ")}`);
  assert.ok(p.getLocation().equals(CRASH), `flown to Crash Island: at ${at(p)}`);
});

test("Waydar on Crash Island takes a finished player home to the Stronghold", async (t) => {
  const { p, lines } = await talkUntilMoved(t, CRASH, core.NpcIdentifiers.WAYDAR, STRONGHOLD, 2);
  assert.ok(lines.includes("I need to return to your kingdom."), `the return option is taken: ${lines.join(" | ")}`);
  assert.ok(p.getLocation().equals(STRONGHOLD), `dropped at the Stronghold: at ${at(p)}`);
});
