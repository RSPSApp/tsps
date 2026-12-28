// Run after `yarn build`: node --test tests/temple-trekking-full-bag.test.cjs
// Skinning a swamp snake with too little inventory space keeps every hide: what doesn't fit lands on the floor.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const priorBots = process.env.DISABLE_PLAYER_BOTS;
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Common = require("../plugins/minigames/templetrekking/Common.TempleTrekking");
const Trek = require("../plugins/minigames/templetrekking/Trek.TempleTrekking");
const Combat = require("../plugins/minigames/templetrekking/Combat.TempleTrekking");

const HOME = [3222, 3218];
let core, started = false;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  started = true;
  PM.emitServerStartup({});
});
after(() => {
  try { if (started) PM.emitServerShutdown({}); }
  finally {
    if (priorBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = priorBots;
  }
});

function skin(t, freeSlots) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("trekker" + freeSlots);
  player.setLocation(new core.Location(HOME[0], HOME[1], 0));
  const { items } = Common.data;
  const inventory = player.getInventory();
  inventory.adds(items.knife, 1);
  while (inventory.getFreeSlots() > freeSlots) inventory.adds(items.knife, 1);

  let skinSnake;
  const api = new Proxy({}, { get: (_, name) => (name === "onNpcInteraction" ? (_npc, options) => (skinSnake = options.Skin) : () => {}) });
  Combat.attachCombat(api);
  const trek = { despawn() {} };
  t.mock.method(Trek, "trekOf", () => trek);
  let dropped = 0;
  t.mock.method(Common.api.getItemOnGroundManager(), "registerLocation", (owner, item) => {
    assert.equal(owner, player);
    assert.equal(item.getId(), items.templetrek_swamp_snake_hide);
    dropped += item.getAmount();
  });
  t.mock.method(Common, "randomInt", () => 5);
  skinSnake({ player, npc: { getId: () => 5618, __templeTrek: trek } });
  return { kept: inventory.getAmount(items.templetrek_swamp_snake_hide), dropped };
}

test("a full inventory: all five hides land on the floor", (t) => {
  assert.deepEqual(skin(t, 0), { kept: 0, dropped: 5 });
});

test("two free slots: two hides are kept and three land on the floor", (t) => {
  assert.deepEqual(skin(t, 2), { kept: 2, dropped: 3 });
});

test("enough room: all five hides are kept", (t) => {
  assert.deepEqual(skin(t, 10), { kept: 5, dropped: 0 });
});
