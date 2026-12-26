// Run after `yarn build`: node --test tests/boss-room-ground-lifetimes.test.cjs
// Live gives every drop in these rooms 18,000 ticks, tradeable or not: Vorkath (rsprox_transcripts/234/00787.txt: 209 of
// 214 in the room), Zulrah (234/00820.txt), the Phantom Muspah (234/03282.txt), Vardorvis (235/03344.txt) and Amoxliatl
// (237/01140.txt, a Leagues world). Real room classes, real NpcDrops placing.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { World } = require("../dist/game/World");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

const BONES = 526;            // tradeable
const ECUMENICAL_KEY = 11942; // untradeable
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { for (const item of [...World.getItems()]) ItemOnGroundManager.deregister(item); });

const rooms = {
  Vorkath: () => new (require("../plugins/bosses/vorkath/Area.Vorkath")._test.getAreaClass())("probe"),
  Zulrah: () => new (require("../plugins/bosses/zulrah/Fight.Zulrah")._test.arenaClass())(),
  "the Phantom Muspah": () => new (require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah")._test.areaClass())(),
  Vardorvis: () => new (require("../plugins/bosses/vardorvis/Site.Vardorvis")._test.areaClass())(),
  Amoxliatl: () => new (require("../plugins/bosses/amoxliatl/Chamber.Amoxliatl")._test.AreaClass)(),
};

for (const [name, make] of Object.entries(rooms)) {
  test(`${name}: everything that lands on the room's floor lasts 18,000 ticks, tradeable or not`, () => {
    const room = make();
    assert.equal(room.groundItemDespawnDelay(), 18000);
    const player = new Player(null);
    player.setUsername(`room-${name.replace(/\W/g, "")}`);
    player.getPrivateArea = () => room;
    PM.emitCustomEvent("npc-drops:place", { player, drops: [{ itemId: BONES, amount: 1 }, { itemId: ECUMENICAL_KEY, amount: 1 }], location: new core.Location(3229, 3297, 0) });
    const lasts = [BONES, ECUMENICAL_KEY].map((id) => World.getItems().find((item) => item.getItem().getId() === id)?.getDespawnDelay());
    assert.deepEqual(lasts, [18000, 18000]);
  });
}