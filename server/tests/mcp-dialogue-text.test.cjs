// Run after `yarn build`: node --test tests/mcp-dialogue-text.test.cjs
//
// The agent MCP's dialogue tools: an options box's question is `text`, as every other box's words
// are, and the errors for an options box name the question with its options.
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
const { track } = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk");
const registerDialogueTools = require("../plugins/agent/mcp/Dialogue.AgentMcp");

let core;
let next = 2600;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

/** A real player whose client is sent the dialogue, and the dialogue tools acting on it. */
function setup() {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("dialogue" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(3222, 3218, 0));
  const connection = new ClientConnection(channel);
  connection.player = player;
  const world = Object.create(core.World, { getNpcsNear: { value: () => [] }, getPlayers: { value: () => [player] } });
  const ctx = createContext({ ...core, World: world }, { registerTool() {} });
  const sent = [];
  const tools = new Map();
  ctx.find = () => player;
  ctx.send = (_player, message) => { sent.push(message); return { sent: message }; };
  ctx.sleepTicks = async () => {};
  ctx.tool = (name, _description, _schema, handler) => tools.set(name, handler);
  ctx.status(player);
  registerDialogueTools(ctx);
  track(player, core.World);
  const call = (name, args = {}) => tools.get(name)({ player: player.getUsername(), ...args });
  return { player, call, sent };
}

test("a prompt's question is the options box's text, as for other boxes, and title stays", () => {
  const { player, call } = setup();
  assert.equal(core.MultiChatboxPrompt.showPrompt("mcp-dialogue-text", player, "Start the Cook's Assistant quest?",
    ["Yes.", () => {}, "No.", () => {}]), true);
  assert.deepEqual(call("dialogue"), {
    kind: "options", text: "Start the Cook's Assistant quest?", title: "Start the Cook's Assistant quest?", options: ["Yes.", "No."],
  });
});

test("a dialogue's options box carries its question as text too", () => {
  const { player, call } = setup();
  core.OptionDialogue.send(player, "Start the Sheep Shearer quest?", ["Yes.", "No."]);
  assert.equal(call("dialogue").text, "Start the Sheep Shearer quest?");
});

test("an options box without a question reads as the client shows it", () => {
  const { player, call } = setup();
  core.OptionDialogue.send(player, "", ["Well, that's friendly.", "Father Aereck sent me to talk to you."]);
  const box = call("dialogue");
  assert.equal(box.text, "Select an Option");
  assert.ok(!("title" in box) || box.title === undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(box)), {
    kind: "options", text: "Select an Option", options: ["Well, that's friendly.", "Father Aereck sent me to talk to you."],
  });
});

test("continuing or choosing wrongly names the question with the options, and sends nothing", async () => {
  const { player, call, sent } = setup();
  core.MultiChatboxPrompt.showPrompt("mcp-dialogue-text", player, "Start the Cook's Assistant quest?",
    ["Yes.", () => {}, "No.", () => {}]);
  await assert.rejects(call("dialogue_continue"),
    { message: `This box asks you to choose; pick an option with dialogue_choose: "Start the Cook's Assistant quest?" Yes. | No.` });
  await assert.rejects(call("dialogue_choose", { option: "Maybe" }),
    { message: `No option "Maybe"; options: "Start the Cook's Assistant quest?" Yes. | No.` });
  assert.deepEqual(sent, [], "nothing was clicked");

  const other = setup();
  core.OptionDialogue.send(other.player, "", ["A", "B"]);
  await assert.rejects(other.call("dialogue_continue"),
    { message: "This box asks you to choose; pick an option with dialogue_choose: A | B" });
  assert.deepEqual(other.sent, [], "nothing was clicked");
});

test("the dialogue description says where the question is", () => {
  const { tools } = (() => {
    const registered = {};
    const ctx = createContext(core, { registerTool() {} });
    ctx.tool = (name, description) => { registered[name] = description; };
    registerDialogueTools(ctx);
    return { tools: registered };
  })();
  assert.match(tools.dialogue, /text \(for options, the question the box asks\)/);
});
