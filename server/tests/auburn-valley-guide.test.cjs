// Run after `yarn build`: node --test tests/auburn-valley-guide.test.cjs
//
// The Auburn Valley Mountain Guide: Follow and the Talk-to transcript's "Yes." both walk the player across.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDialogue } = require("../dist/game/model/dialogues/entries/impl/NpcDialogue");
const { PlayerDialogue } = require("../dist/game/model/dialogues/entries/impl/PlayerDialogue");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");

let core;
let next = 6300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PluginManager.emitServerStartup({});
  core = PluginManager.getCoreApi();
});

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("guide" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(3113, 3261, 0));
  player.needsPlacement = false;
  t.mock.method(player.getPacketSender(), "sendMessage", () => player.getPacketSender());
  return player;
}

const pending = (player) => core.MultiChatboxPrompt.getPending(player);
function answer(player, number) {
  return core.MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: number, action: number,
  });
}

/** Lines said, from the real dialogue chain, stopping at a choice. */
function spoken(player) {
  const lines = [];
  const manager = player.getDialogueManager();
  for (let i = 0; i < 40 && manager.isActive(); i++) {
    const current = manager.getCurrent();
    if (current instanceof NpcDialogue || current instanceof PlayerDialogue) {
      lines.push(current.getText().replace(/\s+/g, " ").trim());
    }
    if (current instanceof OptionDialogue) break;
    manager.advance();
  }
  return lines;
}

function talk(player, npcId, location) {
  player.getDialogueManager().reset();
  const npc = core.NPC.create(npcId, location);
  npc.setRegistered(true);
  const clickType = npc.getDefinition().getActions().indexOf("Talk-to") + 1;
  assert.ok(clickType > 0, `${npc.getDefinition().getName()} has Talk-to`);
  PluginManager.emitNpcInteraction({ player, npc, npcId, definition: npc.getDefinition(), clickType, handled: false });
  return spoken(player);
}

const ENDS = {
  nemus: { stand: [1360, 3309], to: [1486, 3232], line: /to Quetzacalli Gorge\./ },
  gorge: { stand: [1488, 3232], to: [1361, 3309], line: /to Nemus Retreat/ },
};
const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];
const guide = (end) => core.NPC.create(14529, new core.Location(...end.stand, 0));

for (const [name, end] of Object.entries(ENDS)) {
  test(`Follow from the ${name} end walks the player to the other`, (t) => {
    const player = actor(t);
    const npc = guide(end);
    const clickType = npc.getDefinition().getActions().indexOf("Follow") + 1;
    assert.ok(clickType > 0);
    PluginManager.emitNpcInteraction({ player, npc, npcId: 14529, definition: npc.getDefinition(), clickType, handled: false });
    assert.deepEqual(at(player), end.to);
  });

  test(`Talk-to and "Yes." at the ${name} end does too`, (t) => {
    const player = actor(t);
    player.setLocation(new core.Location(...end.stand, 0));
    talk(player, 14529, new core.Location(...end.stand, 0));
    assert.ok(pending(player), "Follow the guide?");
    answer(player, 1);
    spoken(player);
    assert.deepEqual(at(player), end.to);
  });
}

test("one guide stands at each end (rsprox 237/01098, 01105, 01108, 01140)", () => {
  const spawns = require("../data/definitions/npc-spawns.json").filter((spawn) => spawn.id === 14529);
  assert.deepEqual(spawns.map(({ x, y }) => [x, y]), [[1360, 3309], [1487, 3231]]);
});
