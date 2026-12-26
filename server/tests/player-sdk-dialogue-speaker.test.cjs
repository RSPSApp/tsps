// Run after `yarn build`: node --test tests/player-sdk-dialogue-speaker.test.cjs
//
// readDialogue (sdk.getDialog and the agent MCP's dialogue) named an NPC line's speaker from the chat head's cache
// definition, not from the name the box shows: a line with its own speaker name, on a definition named "null", read "null".
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");

let core;
let next = 2500;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

/** A real player with a client connection, and the MCP tools acting on it. Sent messages run on the next tick. */
function setup({ npcs = [] } = {}) {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("speaker" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(3406, 9890, 0));
  const connection = new ClientConnection(channel);
  connection.player = player;
  const world = Object.create(core.World, { getNpcsNear: { value: () => npcs }, getPlayers: { value: () => [player] } });
  const ctx = createContext({ ...core, World: world }, { registerTool() {} });
  const sent = [];
  const tools = new Map();
  ctx.find = () => player;
  ctx.send = (_player, message) => { sent.push(message); return { sent: message }; };
  ctx.sleepTicks = async () => { await connection.dispatch(sent.slice()); connection.processTurnPackets(); };
  ctx.tool = (name, _description, _schema, handler) => tools.set(name, handler);
  ctx.status(player);
  return { player, ctx, tools, sent };
}
const { track } = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk");
const registerDialogueTools = require("../plugins/agent/mcp/Dialogue.AgentMcp");

const NAMELESS_DREZEL = 9804; // a multi-form NPC's base definition, named "null"

test("the speaker is the name the box shows", async () => {
  const { player, ctx, tools } = setup();
  registerDialogueTools(ctx);
  track(player, core.World);
  assert.equal(core.NpcDefinition.forId(NAMELESS_DREZEL).getName(), "null");
  new core.NpcDialogue(0, NAMELESS_DREZEL, "Hello there.", "Drezel").send(player);
  const dialogue = await tools.get("dialogue")({ player: player.getUsername() });
  assert.deepEqual(dialogue, { kind: "npc", speaker: "Drezel", text: "Hello there." });
});

const CHAT_BOTH = 60; // the box with an NPC's head and the player's, as the Giant Dwarf's boat scene sends it
const DWARVEN_BOATMAN = 7725;

test("a line an NPC and the player say together reads its names and words", async () => {
  const { player, ctx, tools } = setup();
  registerDialogueTools(ctx);
  track(player, core.World);
  const child = (id) => (CHAT_BOTH << 16) | id;
  player.getPacketSender().sendChatboxInterface(CHAT_BOTH)
    .sendNpcHeadOnInterface(DWARVEN_BOATMAN, child(2))
    .sendPlayerHeadOnInterface(child(3))
    .sendString("Boatman and player", child(5))
    .sendString("", child(6))
    .sendString("Look out!", child(7));
  const dialogue = await tools.get("dialogue")({ player: player.getUsername() });
  assert.deepEqual(dialogue, { kind: "npc", speaker: "Boatman and player", text: "Look out!" });
});
