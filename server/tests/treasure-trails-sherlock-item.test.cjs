// Run after `yarn build`: node --test tests/treasure-trails-sherlock-item.test.cjs
// Using a non-clue item on Sherlock: his dismissal line, chatquiz1 (rsprox 1036 rev235
// tick 1060: a spade used on him at 2735,3412). Clue scrolls are shown by talking to
// him, so they are not refused here. Real dispatch: every plugin loaded, a real
// player and a real Sherlock spawn, emitItemOnNpc through the PluginManager.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("treasure-trails-sherlock-item");
process.env.TSPS_CLANS_FILE = path.join(helperDir, "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, next = 9980;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fixture(itemId) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("sherlock" + next);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(2734, 3412, 0));
  player.needsPlacement = false;
  core.World.getPlayers().add(player);
  player.getInventory().add(new core.Item(itemId, 1));
  const npc = PM.spawnNpc({ id: 6586, x: 2735, y: 3412, z: 0, wanderRadius: 0 }, "SherlockItemTest");
  return {
    player, npc,
    useItem() {
      const items = player.getInventory().getItems();
      const slot = items.findIndex(i => i && i.getId() === itemId);
      const event = { player, target: npc, npc, item: items[slot], itemId, slot, handled: false };
      const handled = PM.emitItemOnNpc(event);
      for (let i = 0; i < 4; i++) core.TaskManager.process();
      return { event, handled };
    },
    close() {
      try { player.getDialogueManager().reset(); } catch {}
      player.setRegistered(false);
      core.World.getPlayers().remove(player);
      try { core.TaskManager.cancelTasks(player); } catch {}
      try { core.World.getRemoveNPCQueue().push(npc); } catch {}
    },
  };
}

test("a spade on Sherlock gets the recorded dismissal (rsprox 1036 tick 1060)", () => {
  const f = fixture(core.CacheDefinitions.getObjId("spade"));
  try {
    const { event, handled } = f.useItem();
    assert.equal(handled, true);
    assert.equal(event.handled, true);
    assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), "That's nice, but.... I don't really need one of those.");
  } finally { f.close(); }
});

test("a clue puzzle box on Sherlock gets the dismissal (it is not a clue scroll)", () => {
  const Runtime = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
  const { TIERS } = require("../plugins/treasuretrails/trails/Tiers.TreasureTrails");
  const boxId = TIERS.flatMap(t => Runtime.data(t).steps).find(s => s.puzzle?.itemIds?.[0] != null || s.puzzle?.itemId != null)?.puzzle;
  assert.ok(boxId, "a puzzle box item resolves");
  const f = fixture(boxId.itemIds?.[0] ?? boxId.itemId);
  try {
    const { event, handled } = f.useItem();
    assert.equal(handled, true);
    assert.equal(event.handled, true);
    assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.(), "That's nice, but.... I don't really need one of those.");
  } finally { f.close(); }
});

test("a clue scroll on Sherlock is not refused (unchanged from main)", () => {
  const f = fixture(core.ItemIdentifiers.CLUE_SCROLL_EASY_);
  try {
    const { event, handled } = f.useItem();
    assert.equal(handled, false);
    assert.equal(event.handled, false);
    assert.equal(f.player.getDialogueManager().getCurrent() ?? null, null);
  } finally { f.close(); }
});
