// Run after `yarn build`: node --test tests/preset-items-pvp-off.test.cjs
// A world that turns PvP mode off (the shipped world.json does) keeps what its players have from it:
// saved presets survive a save round trip, and a preset's free copy still can't be banked.
// Real engine: every plugin loaded with PvpMode off, real Players, PlayerSave.fromPlayer / applyToPlayer.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { Bank } = require("../dist/game/model/container/impl/Bank");
const { Item } = require("../dist/game/model/Item");

const ABYSSAL_WHIP = 4151;
const CUSTOM_PRESETS = "pvp:custom-presets";
const OPEN_ON_DEATH = "pvp:open-presets-on-death";
const CUSTOM_SLOT = "pvp:selected-custom-preset-slot";

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const WorldDefinition = require("../dist/game/definition/WorldDefinition");
  const read = WorldDefinition.readWorldConfig;
  WorldDefinition.readWorldConfig = (...args) => {
    const world = read(...args) ?? {};
    return { ...world, disabledPlugins: undefined, plugins: { ...(world.plugins ?? {}), PvpMode: false } };
  };
  try {
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  } finally {
    WorldDefinition.readWorldConfig = read;
  }
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 9760;
function player(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("presetkeeper");
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  return p;
}

test("PvP mode is off on this world", () => {
  assert.equal(require("../plugins/modes/pvp/Presets.PvpMode").isEnabled(), false);
});

test("saved presets and the preset choices survive a save round trip", (t) => {
  const presets = [{ name: "Mine", inventory: [{ id: ABYSSAL_WHIP, amount: 1 }], equipment: [] }];
  const first = player(t);
  const saved = PlayerSave.fromPlayer(first);
  saved.attributes[CUSTOM_PRESETS] = presets;
  saved.attributes[OPEN_ON_DEATH] = false;
  saved.attributes[CUSTOM_SLOT] = 2;

  const loaded = player(t);
  saved.applyToPlayer(loaded);
  assert.deepEqual(loaded.getAttribute(CUSTOM_PRESETS), presets, "the save's presets load");
  assert.equal(loaded.getAttribute(OPEN_ON_DEATH), false);
  assert.equal(loaded.getAttribute(CUSTOM_SLOT), 2);

  const again = PlayerSave.fromPlayer(loaded);
  assert.deepEqual(again.attributes[CUSTOM_PRESETS], presets, "and are written back");
  assert.equal(again.attributes[OPEN_ON_DEATH], false);
  assert.equal(again.attributes[CUSTOM_SLOT], 2);
});

test("a preset's free copy still can't be banked; a plain item can", (t) => {
  const p = player(t);
  const messages = [];
  p.sendMessage = (text) => messages.push(text);
  const copy = new Item(ABYSSAL_WHIP, 1);
  copy.setMetaValue(Item.UNTRADEABLE_META, true);
  copy.setMetaValue(Item.UNBANKABLE_META, true);
  copy.setMetaValue(Item.PRESET_META, true);
  p.getInventory().setItem(0, copy);
  Bank.deposit(p, ABYSSAL_WHIP, 0, 1, true);
  assert.equal(p.getInventory().getAmount(ABYSSAL_WHIP), 1, "the copy stays in the inventory");
  assert.equal(p.getBank(0).getAmount(ABYSSAL_WHIP), 0);
  assert.deepEqual(messages, ["Preset items cannot be banked."]);

  p.getInventory().setItem(0, new Item(ABYSSAL_WHIP, 1));
  Bank.deposit(p, ABYSSAL_WHIP, 0, 1, true);
  assert.equal(p.getBank(0).getAmount(ABYSSAL_WHIP), 1, "a whip of the player's own banks");
});
