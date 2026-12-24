// Run after `yarn build`: node --test tests/ardougne-max-cape-teleports.test.cjs
// The Ardougne max cape has Ardougne cloak 4's two teleports, carried and worn, without a daily limit
// (https://oldschool.runescape.wiki/w/Ardougne_max_cape). A whole world: every plugin loaded, a real Player, the native
// inventory_action and widget_action packets, and World.process ticks until the player lands. docs/diary-rewards.md.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Rewards = require("../plugins/items/diaryrewards/Common.DiaryRewards");

const START = [3222, 3218, 0];
const INVENTORY = 149 << 16;
/** wornitems:slot1, the cape slot. */
const WORN_CAPE = { groupId: 387, childId: 16, widgetId: (387 << 16) | 16 };

let core, MAX_CAPE, CLOAK_4;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  MAX_CAPE = CacheDefinitions.getObjId("skillcape_max_ardy");
  CLOAK_4 = CacheDefinitions.getObjId("ardy_cape_elite");
});
after(() => PM.emitServerShutdown({}));

function owner(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`ardymax${owner.count = (owner.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...START));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  /** Clicks the option from Lumbridge and gives the destination it lands at, or null. */
  const click = async (packet) => {
    p.setLocation(new core.Location(...START));
    await c.dispatch([packet]);
    c.processTurnPackets();
    for (let i = 0; i < 8; i++) {
      core.World.process();
      p.needsPlacement = false;
    }
    const at = p.getLocation();
    return Object.keys(Rewards.DATA.destinations).find((key) => {
      const { tile: [x, y, z], radius = 0 } = Rewards.DATA.destinations[key];
      return at.getZ() === z && Math.abs(at.getX() - x) <= radius && Math.abs(at.getY() - y) <= radius;
    }) ?? null;
  };
  return { p, click };
}

/** The options as the cache gives them: the inventory's by index, the worn ones from params 451 on (op 2 on). */
const inventoryOp = (id, option) => CacheDefinitions.getItem(id).inventoryActions.indexOf(option) + 1;
const wornOp = (id, option) => [0, 1, 2, 3].find((i) => CacheDefinitions.getItem(id).params.get(451 + i) === option) + 2;

for (const [name, item] of [["Ardougne max cape", () => MAX_CAPE], ["Ardougne cloak 4", () => CLOAK_4]]) {
  test(`${name}: both teleports work carried and worn, the farm's more than five times a day`, async (t) => {
    const { p, click } = owner(t);
    const id = item();
    p.getInventory().setItem(0, new core.Item(id, 1));
    const carried = (option) => click({ type: "inventory_action", slot: 0, itemId: id, widgetId: INVENTORY, option, optionIndex: inventoryOp(id, option) });
    assert.equal(await carried("Monastery Teleport"), "kandarin-monastery");
    for (let i = 0; i < 6; i++) assert.equal(await carried("Farm Teleport"), "ardougne-farm", `farm teleport ${i + 1}`);

    p.getInventory().setItem(0, new core.Item(-1, 0));
    p.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(id, 1));
    const worn = (option) => click({ type: "widget_action", ...WORN_CAPE, option, buttonNum: wornOp(id, option) });
    assert.equal(await worn("Kandarin Monastery"), "kandarin-monastery");
    assert.equal(await worn("Ardougne Farm"), "ardougne-farm");
    assert.equal(p.getEquipment().getItems()[core.Equipment.CAPE_SLOT].getId(), id, "it stays on");
  });
}
