// Run after `yarn build`: node --test tests/wintertodt-torch-swap.test.cjs
// Swap on the bruma torch, in the pack and worn. A whole world: every plugin loaded, a real Player, the native client
// packets and World.process ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("wintertodt-torch-swap");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");

const HOME = [3222, 3218, 0];
const PACK = 149 << 16;
const WORN = (387 << 16) | 15;
const COAL = 453;

let core, TORCH, OFF_HAND, NONE;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  TORCH = core.ItemIdentifiers.BRUMA_TORCH;
  OFF_HAND = core.ItemIdentifiers.BRUMA_TORCH_OFF_HAND_;
  NONE = -1;
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** IF_BUTTON4: Swap, both in the pack and on the equipment tab. */
function button(widget, slot = 0xffff, itemId = 0xffff) {
  const bytes = Buffer.alloc(9);
  bytes[0] = ClientPacketId.IF_BUTTON4;
  bytes.writeInt32BE(widget, 1);
  bytes.writeUInt16BE(slot, 5);
  bytes.writeUInt16BE(itemId, 7);
  return bytes;
}

function actor(t, { pack = [], weapon, shield, x = HOME[0] } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(`torch${actor.count = (actor.count ?? 0) + 1}`);
  p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(x, HOME[1]);
  p.setLocation(new core.Location(x, HOME[1], HOME[2]));
  assert.ok(core.World.getPlayers().add(p), "in the world");
  p.needsPlacement = false;
  p.setRegistered(true);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  const { WEAPON_SLOT, SHIELD_SLOT } = core.Equipment;
  pack.forEach((id, slot) => p.getInventory().setItem(slot, new core.Item(id)));
  if (weapon) p.getEquipment().setItem(WEAPON_SLOT, new core.Item(weapon));
  if (shield) p.getEquipment().setItem(SHIELD_SLOT, new core.Item(shield));
  core.EquipPacketListener.resetWeapon(p, true);
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
    p.setRegistered(false);
  });
  const id = (container, slot) => container.getItems()[slot].getId();
  return {
    p,
    pack: () => p.getInventory().getItems().map((item) => item.getId()).filter((item) => item > 0),
    hands: () => [id(p.getEquipment(), WEAPON_SLOT), id(p.getEquipment(), SHIELD_SLOT)],
    inPack: (slot) => button(PACK, slot, id(p.getInventory(), slot)),
    send: async (...clicks) => {
      await c.dispatch(decodeClientPackets(Buffer.concat(clicks)));
      c.processTurnPackets();
      core.World.process();
    },
  };
}
// The equipment tab's fourth and sixth places are the weapon and the shield.
const weaponHand = () => button(WORN + 3);
const shieldHand = () => button(WORN + 5);

test("Swap in the pack turns the torch into the other form and back, in its own slot", async (t) => {
  const f = actor(t, { pack: [COAL, TORCH, COAL] });
  await f.send(f.inPack(1));
  assert.deepEqual(f.pack(), [COAL, OFF_HAND, COAL]);
  await f.send(f.inPack(1));
  assert.deepEqual(f.pack(), [COAL, TORCH, COAL]);
});

test("Swap in a full pack, for each of two torches in one tick", async (t) => {
  const coal = Array(26).fill(COAL);
  const f = actor(t, { pack: [TORCH, ...coal, OFF_HAND] });
  await f.send(f.inPack(0), f.inPack(27));
  assert.deepEqual(f.pack(), [OFF_HAND, ...coal, TORCH]);
});

test("a second Swap click in the same tick names the form that is gone, and does nothing", async (t) => {
  const f = actor(t, { pack: [TORCH] });
  await f.send(f.inPack(0), f.inPack(0));
  assert.deepEqual(f.pack(), [OFF_HAND]);
});

test("Swap in the pack works the same with a bank, a shop or a trade open", async (t) => {
  for (const open of [
    ({ p }) => p.getBank(0).open(),
    ({ p }) => ShopManager.open(p, [...ShopManager.shopsById.keys()][0]),
    ({ p }) => {
      const other = actor(t, { x: HOME[0] + 1 }).p;
      p.getTrading().requestTrade(other);
      other.getTrading().requestTrade(p);
      assert.equal(p.getStatus(), core.PlayerStatus.TRADING);
    },
  ]) {
    const f = actor(t, { pack: [TORCH] });
    open(f);
    await f.send(f.inPack(0));
    assert.deepEqual(f.pack(), [OFF_HAND]);
  }
});

test("Swap on a worn torch moves it to the other hand and back", async (t) => {
  const f = actor(t, { weapon: TORCH, pack: [COAL] });
  await f.send(weaponHand());
  assert.deepEqual([f.hands(), f.pack()], [[NONE, OFF_HAND], [COAL]]);
  await f.send(shieldHand());
  assert.deepEqual([f.hands(), f.pack()], [[TORCH, NONE], [COAL]]);
});

test("both clicks in one tick bring the worn torch back; the same click twice moves it once", async (t) => {
  const f = actor(t, { weapon: TORCH });
  await f.send(weaponHand(), shieldHand());
  assert.deepEqual(f.hands(), [TORCH, NONE]);
  await f.send(weaponHand(), weaponHand());
  assert.deepEqual(f.hands(), [NONE, OFF_HAND]);
});

test("what the other hand holds goes to the first free slot of the pack, with its own sound (233/03263 tick 106)", async (t) => {
  const { DRAGON_AXE, WOODEN_SHIELD } = core.ItemIdentifiers;
  const sounds = t.mock.method(core.Sounds, "sendSound", () => {});
  const f = actor(t, { weapon: DRAGON_AXE, shield: OFF_HAND, pack: [COAL, COAL, NONE, COAL] });
  await f.send(shieldHand());
  assert.deepEqual([f.hands(), f.pack()], [[TORCH, NONE], [COAL, COAL, DRAGON_AXE, COAL]]);
  assert.deepEqual(sounds.mock.calls.map(({ arguments: [, sound] }) => sound.getId()), [2229]);
  const g = actor(t, { weapon: TORCH, shield: WOODEN_SHIELD });
  await g.send(weaponHand(), weaponHand());
  assert.deepEqual([g.hands(), g.pack()], [[NONE, OFF_HAND], [WOODEN_SHIELD]], "a second click in the same tick finds no torch there");
  const both = actor(t, { weapon: TORCH, shield: OFF_HAND });
  await both.send(weaponHand());
  assert.deepEqual([both.hands(), both.pack()], [[NONE, OFF_HAND], [OFF_HAND]]);
});

test("a pack without room for it refuses the swap; a worn stack joins its own", async (t) => {
  const { BRONZE_KNIFE, WOODEN_SHIELD } = core.ItemIdentifiers;
  const full = Array(28).fill(COAL);
  const f = actor(t, { weapon: TORCH, shield: WOODEN_SHIELD, pack: full });
  const said = t.mock.method(f.p, "sendMessage");
  await f.send(weaponHand());
  assert.deepEqual([f.hands(), f.pack()], [[TORCH, WOODEN_SHIELD], full]);
  assert.deepEqual(said.mock.calls.map((call) => call.arguments[0]), ["You don't have enough free inventory space to do that."]);
  const g = actor(t, { weapon: BRONZE_KNIFE, shield: OFF_HAND, pack: [...full.slice(1), BRONZE_KNIFE] });
  g.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].setAmount(40);
  await g.send(shieldHand());
  assert.deepEqual([g.hands(), g.p.getInventory().getAmount(BRONZE_KNIFE)], [[TORCH, NONE], 41]);
});

test("during a teleport a worn torch stays in its hand", async (t) => {
  const f = actor(t, { weapon: TORCH });
  f.p.setTeleporting(true);
  await f.send(weaponHand());
  assert.deepEqual(f.hands(), [TORCH, NONE]);
});
