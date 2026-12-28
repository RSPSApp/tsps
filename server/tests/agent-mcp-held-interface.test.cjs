// Run after `yarn build`: node --test tests/agent-mcp-held-interface.test.cjs
//
// A conversation held on an interface it opened: an action.wait dialogue closes the chatbox, starts
// an idle ActionDialogue holding the chain, and opens a main interface (a letter, a designer). The
// MCP reports that interface instead of a dialogue, and the dialogue tools say to close it when
// done. An input box over the hold is still answered first.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const z = require("zod");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");
const registerDialogueTools = require("../plugins/agent/mcp/Dialogue.AgentMcp");

let core;
let next = 2620;
const SCROLL = 625;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
});

function setup() {
  const p = new Player(new PlayerSession({ kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} }));
  p.setUsername(`heldif${next}`).setIndex(next++);
  p.setRegistered(true);
  p.setDisplayName(p.getUsername());
  p.setLocation(new core.Location(2577, 3290, 0));
  const ctx = createContext(core, { registerTool() {} });
  ctx.status(p);
  const tools = {};
  registerDialogueTools({ ...ctx, find: () => p, z, player: z.string(), sleepTicks: async () => {},
    tool: (name, description, _schema, handler) => { tools[name] = { description, handler }; } });
  return { p, ctx, tools };
}

// As NpcDialogues builds it for action.wait: an idle, self-advancing entry holds the chain.
function holdTalk(p) {
  const idle = new core.DialogueChainBuilder();
  idle.add(new core.ActionDialogue(0, { execute: () => {} }, true));
  p.getDialogueManager().startDialogues(idle);
}

test("a talk held on the interface it opened reads as that interface, and the dialogue tools say to close it", async () => {
  const { p, ctx, tools } = setup();
  holdTalk(p);
  p.getPacketSender().sendInterface(SCROLL);
  assert.equal(ctx.waitingOn(p), "interface");
  const status = ctx.status(p);
  assert.equal(status.open, "interface");
  const read = tools.dialogue.handler({ player: "x" });
  assert.equal(read.kind, "interface");
  const name = ctx.heldOnInterface(p);
  assert.ok(name, "the held talk is seen");
  assert.equal(status.heldOn, name);
  assert.equal(read.interface, name);
  assert.equal(read.text, `The conversation is held on the ${name} interface it opened. Use it, then close it with close_interface when you are done.`);
  await assert.rejects(tools.dialogue_continue.handler({ player: "x" }), (error) => /close_interface/.test(error.message)
    && !/wait_ticks/.test(error.message));
  await assert.rejects(tools.dialogue_choose.handler({ player: "x", option: "Yes." }), (error) => /close_interface/.test(error.message));
});

test("the same hold with no interface up (a pause, a timer) is not reported as a held interface", async () => {
  const { p, ctx, tools } = setup();
  holdTalk(p);
  assert.equal(ctx.heldOnInterface(p), null);
  assert.equal(ctx.waitingOn(p), "dialogue");
  assert.equal(ctx.status(p).heldOn, undefined);
  assert.notEqual(tools.dialogue.handler({ player: "x" })?.kind, "interface");
  await assert.rejects(tools.dialogue_continue.handler({ player: "x" }),
    (error) => !/close_interface/.test(error.message));
});

test("an input box over a held interface is answered before the hold", async () => {
  const { p, ctx, tools } = setup();
  holdTalk(p);
  p.getPacketSender().sendInterface(SCROLL);
  p.getPacketSender().sendEnterAmountPrompt("How many?");
  p.setEnteredAmountAction({ execute() {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(ctx.waitingOn(p), "input");
  assert.equal(ctx.status(p).heldOn, undefined);
  const box = tools.dialogue.handler({ player: "x" });
  assert.equal(box.kind, "amount");
  assert.match(box.text, /dialogue_amount/);
  await assert.rejects(tools.dialogue_continue.handler({ player: "x" }), /dialogue_amount/);
});

test("an ordinary line with an interface also up is still the dialogue, and an interface alone is the interface", () => {
  const { p, ctx } = setup();
  const chain = new core.DialogueChainBuilder();
  chain.add(new core.NpcDialogue(0, core.NpcIdentifiers.ARIANWYN, "Hello there."));
  p.getDialogueManager().startDialogues(chain);
  p.getPacketSender().sendInterface(SCROLL);
  assert.equal(ctx.heldOnInterface(p), null);
  assert.equal(ctx.waitingOn(p), "dialogue");
  p.getDialogueManager().reset();
  assert.equal(ctx.waitingOn(p), "interface");
  assert.equal(ctx.status(p).heldOn, undefined);
});
