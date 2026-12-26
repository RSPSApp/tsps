// Run after `yarn build`: node --test tests/boss-room-ground-lifetimes.test.cjs
// Live gives what a kill leaves in these rooms 18,000 ticks, tradeable or not: Vorkath (rsprox_transcripts/234/00787.txt:
// 209 of the 213 stacks in the room; the other four are yew shortbows with under 300 ticks left), Zulrah (234/00820.txt),
// the Phantom Muspah (234/03282.txt), Vardorvis (235/03344.txt) and Amoxliatl (237/01140.txt, a Leagues world).
// A scroll box has 200 with Zulrah (234/00820 t10668, 237/01161 t17089) and the Phantom Muspah (235/03329 t3033, t3602)
// and 18,000 in the other three. What a player drops by hand has 300 with Zulrah (234/00820 t12029) and Amoxliatl
// (237/01140 t8579) and 18,000 with the Phantom Muspah (235/03329 t2394) and Vardorvis (234/03285 t19398).
// The room's time applies in the room: a stack moved out of it takes the ordinary time. Real room classes, real NpcDrops
// placing, the real drop path.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { DropItemPacketListener } = require("../dist/net/packet/impl/DropItemPacketListener");
const { Wilderness } = require("../dist/game/content/wilderness/Wilderness");
const { Sounds } = require("../dist/game/Sounds");

const BONES = 526;            // tradeable
const ECUMENICAL_KEY = 11942; // untradeable
const INVENTORY = 3214;
let core, SCROLL_BOX;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  SCROLL_BOX = core.ItemIdentifiers.SCROLL_BOX_BEGINNER_;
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
const SCROLL_BOX_200 = new Set(["Zulrah", "the Phantom Muspah"]);
const HAND_DROP_300 = new Set(["Vorkath", "Zulrah", "Amoxliatl"]);
const TILE = () => new core.Location(3229, 3297, 0);

function playerIn(name, room) {
  const player = new Player(null);
  player.setUsername(`room-${name.replace(/\W/g, "")}`);
  player.getPrivateArea = () => room;
  return player;
}

function placed(player, id) {
  PM.emitCustomEvent("npc-drops:place", { player, drops: [{ itemId: id, amount: 1 }], location: TILE() });
  return World.getItems().find((item) => item.getItem().getId() === id && item.getOwner() === player.getUsername() && !item.isPendingRemoval());
}

/** The real drop path: a player's drop from the first inventory slot, with the loaded plugins' drop policies. */
function dropByHand(t, name, room, id) {
  const slots = [new Item(id, 1), ...Array(27).fill(null)];
  const sender = new Proxy({}, { get: (_, key) => key === "getVarbit" ? () => 0 : () => sender });
  const inventory = { capacity: () => 28, getItems: () => slots, refreshItems() { return inventory; },
    setItem(slot, item) { slots[slot] = item?.getId() === -1 ? null : item; return inventory; } };
  const attributes = new Map();
  const player = { getUsername: () => `hand-${name.replace(/\W/g, "")}`, getIndex: () => 7, isPlayerBot: () => false, isPlayer: () => true,
    getLocation: () => TILE(), getPrivateArea: () => room, getInventory: () => inventory, getPacketSender: () => sender,
    getHitpoints: () => 99, busy: () => false, getRights: () => null, getSkillManager: () => ({ stopSkillable() {} }),
    sendMessage() {}, getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value) };
  t.mock.method(Wilderness, "isIn", () => false);
  t.mock.method(Sounds, "sendSound", () => {});
  t.mock.method(PM, "emitCustomEvent", () => {});
  DropItemPacketListener.drop(player, id, INVENTORY, 0);
  return World.getItems().find((item) => item.getItem().getId() === id && item.getOwner() === player.getUsername() && !item.isPendingRemoval());
}

for (const [name, make] of Object.entries(rooms)) {
  test(`${name}: what a kill leaves on the room's floor lasts 18,000 ticks, tradeable or not`, () => {
    const room = make();
    assert.equal(room.groundItemDespawnDelay(BONES), 18000);
    const player = playerIn(name, room);
    PM.emitCustomEvent("npc-drops:place", { player, drops: [{ itemId: BONES, amount: 1 }, { itemId: ECUMENICAL_KEY, amount: 1 }], location: TILE() });
    const lasts = [BONES, ECUMENICAL_KEY].map((id) => World.getItems().find((item) => item.getItem().getId() === id)?.getDespawnDelay());
    assert.deepEqual(lasts, [18000, 18000]);
  });

  test(`${name}: a scroll box lasts ${SCROLL_BOX_200.has(name) ? 200 : 18000} ticks`, () => {
    const room = make();
    const box = placed(playerIn(name, room), SCROLL_BOX);
    assert.equal(box.getDespawnDelay(), SCROLL_BOX_200.has(name) ? 200 : 18000);
  });

  test(`${name}: what a player drops by hand lasts ${HAND_DROP_300.has(name) ? 300 : 18000} ticks`, (t) => {
    const room = make();
    const stack = dropByHand(t, name, room, BONES);
    assert.ok(stack, "the drop lands");
    assert.equal(stack.getDespawnDelay(), HAND_DROP_300.has(name) ? 300 : 18000);
  });

  test(`${name}: what a kill left and a hand drop take the ordinary time outside, their age starting again`, (t) => {
    const room = make();
    const kill = placed(playerIn(name, room), BONES);
    kill.setTick(60);
    const outsideKill = ItemOnGroundManager.relocate(kill, TILE(), null);
    assert.equal(outsideKill.getDespawnDelay(), 200);
    assert.ok(outsideKill.getTick() <= 1, "its age starts again");
    // A hand drop whose time is the room's own (Phantom Muspah, Vardorvis) gets the ordinary 300 and starts again;
    // one that has 300 in the room (Vorkath, Zulrah, Amoxliatl) is not the room's time and goes on as it was.
    const hand = dropByHand(t, name, room, ECUMENICAL_KEY);
    hand.setTick(60);
    const outsideHand = ItemOnGroundManager.relocate(hand, TILE(), null);
    assert.equal(outsideHand.getDespawnDelay(), 300);
    assert.equal(outsideHand.getTick(), HAND_DROP_300.has(name) ? 60 : outsideHand.getTick());
    if (!HAND_DROP_300.has(name)) assert.ok(outsideHand.getTick() <= 1);
  });
}

test("a stack moved between ordinary places keeps its time and its age", () => {
  const player = new Player(null);
  player.setUsername("room-ordinary");
  const stack = ItemOnGroundManager.registerLocation(player, new Item(BONES, 1), TILE(), null, { despawnDelay: 200 });
  stack.setTick(60);
  const moved = ItemOnGroundManager.relocate(stack, TILE(), null);
  assert.equal(moved.getDespawnDelay(), 200);
  assert.equal(moved.getTick(), 60);
});
