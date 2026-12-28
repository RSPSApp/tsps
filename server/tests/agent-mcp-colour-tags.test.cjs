// Run after `yarn build`: node --test tests/agent-mcp-colour-tags.test.cjs
//
// Some NPC and object names carry colour tags, such as NPC 4543 "<col=00ffff>Boulder</col>". The agent MCP's
// interact and use_item only matched a target with the tags typed out.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { createContext } = require("../plugins/agent/mcp/Context.AgentMcp");
const registerWorldTools = require("../plugins/agent/mcp/World.AgentMcp");

const BOULDER = 4543; // NPC, "Push"
const ZUL_ANDRA_TELEPORT = 11701; // object "<col=ff9040>Zul-Andra teleport</col>", "Read"
const TINDERBOX = 590;

let core;
let next = 100;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.ObjectDefinition.init();
});

/** A real player and the MCP world tools acting on it; what a tool sends is collected instead of dispatched. */
function setup() {
  const channel = { kind: "test", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("tags" + next).setIndex(next++);
  player.setRegistered(true);
  player.setLocation(new core.Location(2160, 4570, 0));
  player.getInventory().setItem(0, new core.Item(TINDERBOX, 1));
  const npcs = [];
  let cycle = 0;
  const world = Object.create(core.World, {
    getPlayerByName: { value: () => player },
    getPlayers: { value: () => [player] },
    getNpcsNear: { value: () => npcs },
    getNpcs: { value: () => ({ get: (index) => npcs.find((npc) => npc.getIndex() === index) }) },
    getProcessCycle: { value: () => ++cycle },
  });
  const sent = [];
  const tools = new Map();
  const ctx = createContext({
    ...core,
    World: world,
    GameConstants: { GAME_ENGINE_PROCESSING_CYCLE_RATE: 12 },
    dispatchClientMessages: (_player, messages) => { sent.push(...messages); return true; },
  }, { registerTool: (name, _definition, handler) => tools.set(name, handler) });
  registerWorldTools(ctx);
  const call = async (name, args) => {
    const result = await tools.get(name)({ player: player.getUsername(), radius: 15, maxTicks: 1, ...args });
    assert.ok(!result.isError, result.content[0].text);
  };
  return { npcs, sent, call };
}

test("interact and use_item reach a tagged NPC by the name the player sees", async () => {
  const { npcs, sent, call } = setup();
  const boulder = core.NPC.create(BOULDER, new core.Location(2162, 4570, 0));
  npcs.push(boulder);
  assert.match(core.NpcDefinition.forId(BOULDER).getName(), /^<col=[0-9a-f]+>Boulder<\/col>$/i);

  await call("interact", { target: "Boulder", option: "Push" });
  assert.equal(sent.at(-1).type, "npc_option");
  assert.equal(sent.at(-1).index, boulder.getIndex());

  await call("use_item", { item: "Tinderbox", target: "boulder" });
  assert.equal(sent.at(-1).type, "inventory_use_on");
  assert.deepEqual(sent.at(-1).target, { kind: "npc", id: boulder.getIndex() });
});

test("interact and use_item reach a tagged object by the name the player sees", async () => {
  const { sent, call } = setup();
  const tagged = core.ObjectDefinition.forId(ZUL_ANDRA_TELEPORT).getName();
  assert.match(tagged, /^<col=/);
  const target = tagged.replace(/<[^>]*>/g, "");
  const object = new core.GameObject(ZUL_ANDRA_TELEPORT, new core.Location(2161, 4571, 0), 10, 0, null);
  core.MapObjects.add(object);
  try {
    await call("interact", { target, option: "Read" });
    assert.equal(sent.at(-1).type, "object_option");
    assert.equal(sent.at(-1).id, ZUL_ANDRA_TELEPORT);

    await call("use_item", { item: "Tinderbox", target });
    assert.equal(sent.at(-1).target.kind, "loc");
    assert.equal(sent.at(-1).target.id, ZUL_ANDRA_TELEPORT);
  } finally {
    core.MapObjects.remove(object);
  }
});
