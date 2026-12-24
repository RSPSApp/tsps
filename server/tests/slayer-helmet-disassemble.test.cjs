// Run after `yarn build`: node --test tests/slayer-helmet-disassemble.test.cjs
// Disassemble takes the clicked Slayer helmet apart and leaves any other in the pack where it is. Every plugin loaded, a
// real Player, the native inventory_action packet.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("slayer-helmet-disassemble");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const SlayerHelmet = require("../plugins/items/SlayerHelmet.plugin");

const INVENTORY = 149 << 16;
const PARTS = ["EARMUFFS", "FACEMASK", "NOSE_PEG", "SPINY_HELMET", "ENCHANTED_GEM"];
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function owner(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`helmets${owner.count = (owner.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0));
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
  const items = () => p.getInventory().getItems();
  return {
    items,
    /** A pack with `ids` in these slots and nothing else. */
    fill(ids) {
      for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(ids[slot] ?? -1, ids[slot] ? 1 : 0));
      return items().slice();
    },
    ids: () => items().map(item => item.getId()).filter(id => id > 0),
    async disassemble(slot, itemId = items()[slot].getId()) {
      await c.dispatch([{ type: "inventory_action", slot, itemId, widgetId: INVENTORY, option: "Disassemble",
        optionIndex: CacheDefinitions.getItem(itemId).inventoryActions.indexOf("Disassemble") + 1 }]);
      c.processTurnPackets();
    },
  };
}

/** Every Slayer helmet with Disassemble that the plugin takes apart, and what it gives. */
function helmets() {
  const { FORMS, RECOLOURS } = SlayerHelmet._test, parts = PARTS.map(name => core.ItemIdentifiers[name]);
  return FORMS.flatMap(form => [null, ...RECOLOURS.filter(colour => colour.disassemble !== false)].map(colour => ({
    id: CacheDefinitions.getObjId(colour ? colour.item(form.helm) : form.helm),
    gives: [form.mask ? CacheDefinitions.getObjId(form.mask) : core.ItemIdentifiers.BLACK_MASK, ...parts,
      ...(colour?.head ? [CacheDefinitions.getObjId(colour.head)] : [])],
  })));
}
const sorted = ids => [...ids].sort((a, b) => a - b);

test("each of three alike helmets is the one taken apart when it is clicked", async t => {
  const f = owner(t), all = helmets();
  assert.ok(all.length > 20, `${all.length} helmets`);
  for (const { id, gives } of all) for (const slot of [0, 3, 9]) {
    const before = f.fill({ 0: id, 3: id, 9: id });
    await f.disassemble(slot);
    assert.notEqual(f.items()[slot].getId(), id, `helmet ${id}: the one in slot ${slot} is clicked`);
    for (const other of [0, 3, 9]) if (other !== slot) {
      assert.equal(f.items()[other], before[other], `helmet ${id}, clicked ${slot}: slot ${other} stays`);
      assert.equal(f.items()[other].getId(), id, `helmet ${id}, clicked ${slot}: slot ${other} stays`);
    }
    assert.deepEqual(sorted(f.ids()), sorted([id, id, ...gives]), `helmet ${id}`);
  }
});

test("a click on a slot that no longer holds the helmet, or without room, takes nothing apart", async t => {
  const f = owner(t), id = core.ItemIdentifiers.SLAYER_HELMET;
  f.fill({ 0: id, 3: core.ItemIdentifiers.EARMUFFS });
  await f.disassemble(3, id);
  assert.deepEqual(f.ids(), [id, core.ItemIdentifiers.EARMUFFS]);
  const packed = f.fill([id, id, ...Array(22).fill(core.ItemIdentifiers.EARMUFFS)]);
  await f.disassemble(1);
  assert.deepEqual(f.items(), packed, "four free slots are too few");
});
