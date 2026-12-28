// Run after `yarn build`: node --test tests/crystal-crown-recolour.test.cjs
// A clan crystal turns a crystal crown of any colour into its own (https://oldschool.runescape.wiki/w/Crystal_crown).
// Each of the eight crowns is a clan's; there is no plain one. Real engine: every plugin loaded, a real Player, and the
// native inventory_use_on and dialogue packets. The other crystal equipment is in crystal-recolour.test.cjs.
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

const CLANS = ["ithell", "iorwerth", "trahaearn", "cadarn", "crwys", "meilyr", "hefin", "amlodd"];
const YES = 1, NO = 2;

let core;
let next = 9930;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const crown = (clan) => CacheDefinitions.getObjId(`crystal_crown_${clan}`);
const crystal = (clan) => CacheDefinitions.getObjId(`prif_clan_crystal_${clan}`);

function owner(t, ...items) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("crown" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3200, 3200, 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  const inv = p.getInventory();
  items.forEach((id, slot) => inv.setItem(slot, new core.Item(id, 1)));
  const send = async (packet) => { await c.dispatch([packet]); c.processTurnPackets(); };
  return {
    p,
    held: () => inv.getItems().map((item) => item?.getId() ?? -1).filter((id) => id > 0),
    use: (slot, on) => send({ type: "inventory_use_on", slot, itemId: inv.getItems()[slot].getId(),
      target: { kind: "inventory", slot: on, itemId: inv.getItems()[on].getId() } }),
    answer: (child) => send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: child }),
    asked: () => core.MultiChatboxPrompt.getPending(p) != null,
  };
}

test("the crystals turn a crown into each clan's colour, from any other colour and used either way round", async (t) => {
  for (const [i, clan] of CLANS.entries()) {
    const from = CLANS[(i + 1) % CLANS.length];
    for (const [slot, on] of [[0, 1], [1, 0]]) {
      const f = owner(t, crown(from), crystal(clan));
      await f.use(slot, on);
      assert.ok(f.asked(), `${clan} on ${from}: it asks first`);
      assert.deepEqual(f.held(), [crown(from), crystal(clan)], "nothing changes before the answer");
      await f.answer(YES);
      assert.deepEqual(f.held(), [crown(clan)], `${clan} on ${from}: the crown changes and the crystal is used up`);
    }
  }
});

test("No keeps the crown and the crystal", async (t) => {
  const f = owner(t, crown("ithell"), crystal("amlodd"));
  await f.use(1, 0);
  assert.ok(f.asked());
  await f.answer(NO);
  assert.deepEqual(f.held(), [crown("ithell"), crystal("amlodd")]);
});

test("a crystal of the crown's own colour isn't spent", async (t) => {
  for (const clan of CLANS) {
    const f = owner(t, crown(clan), crystal(clan));
    await f.use(1, 0);
    assert.equal(f.asked(), false, clan);
    assert.deepEqual(f.held(), [crown(clan), crystal(clan)]);
  }
});
