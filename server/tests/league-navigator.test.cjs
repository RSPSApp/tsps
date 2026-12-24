// Run after `yarn build`: node --test tests/league-navigator.test.cjs
//
// The League Navigator: Travel and the Talk-to transcript's "Yes." both take the player across, and he is
// spawned on Raging Echoes and Demonic Pacts worlds only.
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
  gorge: { stand: [1486, 3234], to: [1194, 3452], line: /to the Stranglewood\?/ },
  Stranglewood: { stand: [1198, 3450], to: [1486, 3232], line: /to Varlamore's mainland\?/ },
};
const NAVIGATOR = 14145;
const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];

for (const [name, end] of Object.entries(ENDS)) {
  test(`Travel from the ${name} end takes the player to the other`, (t) => {
    const player = actor(t);
    const npc = core.NPC.create(NAVIGATOR, new core.Location(...end.stand, 0));
    const clickType = npc.getDefinition().getActions().indexOf("Travel") + 1;
    assert.ok(clickType > 0);
    PluginManager.emitNpcInteraction({ player, npc, npcId: NAVIGATOR, definition: npc.getDefinition(), clickType, handled: false });
    assert.deepEqual(at(player), end.to);
  });

  for (const [option, label] of [[1, "Yes."], [2, "No."]]) {
    test(`Talk-to and "${label}" at the ${name} end`, (t) => {
      const player = actor(t);
      player.setLocation(new core.Location(...end.stand, 0));
      const before = at(player);
      const lines = talk(player, NAVIGATOR, new core.Location(...end.stand, 0));
      assert.match(lines.join(" "), end.line);
      assert.ok(pending(player), "the travel question");
      answer(player, option);
      spoken(player);
      assert.deepEqual(at(player), option === 1 ? end.to : before);
    });
  }
}

/** Where the plugin spawns him on a world running `league`. */
function spawnsOn(league) {
  const spawned = [];
  let startup;
  require("../plugins/areas/LeagueNavigator.plugin").register({
    core,
    onServerStartup: (handler) => { startup = handler; },
    onNpcInteraction() {}, onNpcDialogueVariant() {}, onCustomEvent() {},
    getPluginConfig: (key, fallback) => (key === "league:type" ? league : fallback),
    spawnNpc: ({ id, x, y }) => spawned.push([id, x, y]),
  });
  startup();
  return spawned;
}

test("he stands at both ends on Raging Echoes and Demonic Pacts worlds, and on no other", () => {
  const both = Object.values(ENDS).map((end) => [NAVIGATOR, ...end.stand]);
  for (const league of [5, 6]) assert.deepEqual(spawnsOn(league), both);
  for (const league of [0, 1, 2, 3, 4]) assert.deepEqual(spawnsOn(league), []);
});
