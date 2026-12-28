// Run after `yarn build`: node --test tests/agent-mcp-click-results.test.cjs
//
// npc_option, object_option, ground_item_option and inventory_option returned the packet they had sent, before the game
// had acted on it, and clan_chat read the player a tick after asking to join, before the join was answered.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");
const registerWorldTools = require("../plugins/agent/mcp/World.AgentMcp");
const registerSocialTools = require("../plugins/agent/mcp/Social.AgentMcp");
const { FriendsChatManager } = require("../plugins/interface/FriendsChatManager");

let core;
let next = 2400;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

const SHRIMPS = 315;
const NPC_INDEX = 7;

/** A real player and the MCP's waits, in a world whose tick passes each time it is read. */
function setup() {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("clicks" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  const clock = { tick: 0, onTick() {} };
  const npc = {
    getIndex: () => NPC_INDEX,
    getCurrentDefinition: () => ({ getActions: () => ["Talk-to"] }),
    isOptionEnabled: () => true,
  };
  const world = Object.create(core.World, {
    getPlayerByName: { value: () => player },
    getProcessCycle: { value: () => { clock.onTick(++clock.tick); return clock.tick; } },
    getNpcs: { value: () => ({ get: (index) => (index === NPC_INDEX ? npc : null) }) },
  });
  const ctx = createContext({ ...core, World: world }, { registerTool() {} });
  const sent = [];
  const tools = new Map();
  ctx.find = () => player;
  ctx.send = (_player, message) => { sent.push(message); return { sent: message }; };
  ctx.tool = (name, _description, _schema, handler) => tools.set(name, handler);
  ctx.status(player);
  return { player, username: player.getUsername(), ctx, tools, sent, clock };
}

/** The player is held for a few ticks after the click, then the game says `line`. */
function answersLater({ player, clock }, line) {
  player.getMovementQueue().setBlockMovement(true);
  let answered = false;
  clock.onTick = (tick) => {
    if (answered || tick < 8) return;
    answered = true;
    player.getPacketSender().sendMessage(line);
    player.getMovementQueue().setBlockMovement(false);
  };
}

for (const [tool, args, type] of [
  ["npc_option", { index: NPC_INDEX, option: "Talk-to" }, "npc_option"],
  ["object_option", { id: 1276, x: 3222, y: 3219, option: "Chop down" }, "object_option"],
  ["ground_item_option", { itemId: SHRIMPS, x: 3222, y: 3218, option: "Take" }, "ground_item_action"],
  ["inventory_option", { item: "Shrimps", option: "Eat" }, "inventory_action"],
]) {
  test(`${tool} waits for what the click did`, async () => {
    const harness = setup();
    harness.player.getInventory().add(new core.Item(SHRIMPS, 1), false);
    registerWorldTools(harness.ctx);
    answersLater(harness, "The game answers.");

    const result = await harness.tools.get(tool)({ player: harness.username, maxTicks: 20, ...args });

    assert.equal(harness.sent.length, 1);
    assert.equal(result.sent.type, type);
    assert.equal(result.result, "idle");
    assert.ok(result.messages.includes("The game answers."));
  });
}

/** clan_chat against the real friends chat: the tool's ticks are the task queue's. */
function chatting() {
  const harness = setup();
  // As on a server: a sent message is read on the next tick, and what it queued runs a tick later.
  const unread = [];
  harness.ctx.send = (_player, message) => { unread.push(message); return { sent: message }; };
  harness.ctx.sleepTicks = async (ticks) => {
    for (let i = 0; i < ticks; i++) {
      TaskManager.process();
      for (const message of unread.splice(0)) FriendsChatManager.handleAction(harness.player, message.action);
    }
  };
  registerSocialTools(harness.ctx);
  return { ...harness, join: (name) => harness.tools.get("clan_chat")({ player: harness.username, action: "join", name }) };
}

test("clan_chat answers a join once the player is in the channel", async () => {
  FriendsChatManager.registerSystemChannel("clicktest", { channelName: "Clicks", ownerName: "Clicks" });
  try {
    const { join } = chatting();
    const result = await join("clicktest");
    assert.equal(result.clanChat?.name, "Clicks");
    assert.ok(result.messages.some((message) => message.includes("Now talking in chat-channel Clicks")));
  } finally {
    FriendsChatManager.removeSystemChannel("clicktest");
  }
});

test("clan_chat answers a refused join with the game's reason", async () => {
  const { join } = chatting();
  const result = await join("nobody here");
  assert.equal(result.clanChat, null);
  assert.ok(result.messages.includes("The channel you tried to join does not exist."));
});
