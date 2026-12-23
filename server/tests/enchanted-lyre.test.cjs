// Run after `yarn build`: node --test tests/enchanted-lyre.test.cjs
// Enchanted lyres: Play and the four places, carried and worn, for a charge each. Real engine: every plugin loaded, a
// real Player, native packets. Charging at Fossegrimen's altar is in fremennik-trials-bard.test.cjs.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const HOME = [3222, 3218, 0];
const WATERBIRTH = [2551, 3755, 0];
const NEITIZNOT = [2336, 3802, 0];
const JATIZSO = [2409, 3809, 0];
const STRUM = { seq: 1320, jingle: 163, ticks: 3 };
const LOCKED = (tier, place) => `You need to complete the ${tier} Fremennik Diary to teleport to ${place}.`;
/** Worn weapon: wornitems:slot3. */
const WORN_WEAPON = { groupId: 387, childId: 18 };
/** The pack's button for an item's first option. */
const PLAY_BUTTON = 2;
/** Player -> the Fremennik Diary tiers they have completed. */
const diaries = new WeakMap();
let core;
let I;
let next = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.emitServerStartup({});
  PM.createApi("EnchantedLyreTest").onCustomEvent("diary:is-complete", (query) => {
    if (query.diary === "fremennik" && diaries.get(query.player)?.includes(query.tier)) query.complete = true;
  });
});
after(() => PM.emitServerShutdown({}));

function actor(t, itemId, { tiers = [], others = 0, worn = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("lyre" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(HOME[0], HOME[1]);
  p.setLocation(new core.Location(...HOME)); p.needsPlacement = false;
  const conn = new ClientConnection(channel); conn.player = p;
  diaries.set(p, tiers);
  t.after(() => { PM.emitPlayerLogout({ player: p, username: p.getUsername() }); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.setRegistered(false); });
  for (let i = 0; i < others; i++) p.getInventory().add(new core.Item(I.SHARK, 1), false);
  if (worn) p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(itemId, 1));
  else p.getInventory().add(new core.Item(itemId, 1), false);
  const f = { p, conn, messages: [], anims: [], jingles: [] };
  const out = p.getPacketSender();
  t.mock.method(out, "sendMessage", (m) => { f.messages.push(m); return out; });
  t.mock.method(out, "sendJingle", (id) => { f.jingles.push(id); return out; });
  const animate = p.performAnimation.bind(p);
  p.performAnimation = (a) => { f.anims.push(a.getId()); return animate(a); };
  return f;
}

function ticks(f, count) {
  for (let i = 0; i < count; i++) { core.World.processCycle++; core.TaskManager.process(); }
}
/** Runs the strum and the teleport out; the player update, which a test has no client for, then places the player. */
function settle(f) {
  ticks(f, 12);
  f.p.needsPlacement = false;
}
const tile = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()];
const slotItem = (f, slot) => f.p.getInventory().getItems()[slot]?.getId();
const wornWeapon = (f) => f.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId();
const inRellekka = (f) => Math.abs(tile(f)[0] - 2662) <= 2 && Math.abs(tile(f)[1] - 3644) <= 2;

async function send(f, packet) {
  await f.conn.dispatch([packet]);
  f.conn.processTurnPackets();
}
/** Play as the client sends it, with a place from its submenu or none. */
function play(f, itemId, place) {
  const slot = f.p.getInventory().getSlotForItemId(itemId);
  if (!place) return send(f, { type: "inventory_action", slot, itemId, widgetId: 149 << 16, option: "Play", optionIndex: 0 });
  const subOpId = core.CacheDefinitions.getItem(itemId).subops[0].indexOf(place) + 1;
  return send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, slot, itemId, buttonNum: PLAY_BUTTON, subOpId });
}
/** The worn lyre's place: its options start at button 2, after Remove. */
function playWorn(f, itemId, place) {
  const index = [451, 452, 453, 454].findIndex((param) => core.CacheDefinitions.getItem(itemId).params.get(param) === place);
  assert.ok(index >= 0, place);
  return send(f, { type: "widget_action", widgetId: (WORN_WEAPON.groupId << 16) | WORN_WEAPON.childId, ...WORN_WEAPON, slot: -1, buttonNum: index + 2 });
}

test("Play strums, then takes the player to Rellekka for a charge, down to the uncharged lyre", async (t) => {
  const steps = [I.ENCHANTED_LYRE_5_, I.ENCHANTED_LYRE_4_, I.ENCHANTED_LYRE_3_, I.ENCHANTED_LYRE_2_, I.ENCHANTED_LYRE_1_, I.ENCHANTED_LYRE];
  const f = actor(t, steps[0], { others: 27 });
  for (let i = 0; i < steps.length - 1; i++) {
    f.p.setLocation(new core.Location(...HOME));
    await play(f, steps[i]);
    assert.equal(f.anims.at(-1), STRUM.seq);
    assert.equal(f.jingles.at(-1), STRUM.jingle);
    ticks(f, STRUM.ticks - 1);
    assert.equal(slotItem(f, 27), steps[i], "the charge is kept while strumming");
    ticks(f, 1);
    assert.equal(slotItem(f, 27), steps[i + 1]);
    assert.equal(f.anims.at(-1), 714, "then the standard teleport");
    settle(f);
    assert.ok(inRellekka(f), `${tile(f)} ${f.messages.join(" | ")}`);
  }
  assert.deepEqual(f.messages, []);
  assert.equal(f.p.getInventory().getAmount(I.SHARK), 27);
});

test("the places open with the diary, carried and worn", async (t) => {
  const f = actor(t, I.ENCHANTED_LYRE_5_);
  for (const [place, name, tier] of [["Waterbirth Island", "Waterbirth Island", "hard"], ["Neitiznot", "Neitiznot", "elite"], ["Jatiszo", "Jatizso", "elite"]]) {
    await play(f, I.ENCHANTED_LYRE_5_, place);
    settle(f);
    assert.equal(f.messages.pop(), LOCKED(tier, name));
  }
  assert.deepEqual([tile(f), f.anims, slotItem(f, 0)], [HOME, [], I.ENCHANTED_LYRE_5_], "refused for nothing");

  const hard = actor(t, I.ENCHANTED_LYRE_2_, { tiers: ["hard"] });
  await play(hard, I.ENCHANTED_LYRE_2_, "Waterbirth Island");
  settle(hard);
  assert.deepEqual([tile(hard), slotItem(hard, 0)], [WATERBIRTH, I.ENCHANTED_LYRE_1_]);

  const elite = actor(t, I.ENCHANTED_LYRE_4_, { tiers: ["hard", "elite"], worn: true });
  const left = [I.ENCHANTED_LYRE_3_, I.ENCHANTED_LYRE_2_, I.ENCHANTED_LYRE_1_, I.ENCHANTED_LYRE];
  for (const [index, [place, at]] of [["Neitiznot", NEITIZNOT], ["Jatiszo", JATIZSO], ["Waterbirth Island", WATERBIRTH], ["Rellekka", null]].entries()) {
    await playWorn(elite, wornWeapon(elite), place);
    settle(elite);
    if (at) assert.deepEqual(tile(elite), at, elite.messages.join(" | "));
    else assert.ok(inRellekka(elite));
    assert.equal(wornWeapon(elite), left[index]);
  }
});

test("the imbued lyre never runs out", async (t) => {
  const f = actor(t, I.ENCHANTED_LYRE_I_, { tiers: ["hard", "elite"] });
  for (const place of [undefined, "Jatiszo"]) {
    await play(f, I.ENCHANTED_LYRE_I_, place);
    settle(f);
    assert.equal(slotItem(f, 0), I.ENCHANTED_LYRE_I_);
  }
  assert.deepEqual(tile(f), JATIZSO);
});

test("the landing in Rellekka is never the tree stump in its square", async (t) => {
  const f = actor(t, I.ENCHANTED_LYRE_I_);
  const offsets = [0, -2, 1, 1]; // the stump at 2662,3642, then a free tile
  t.mock.method(core.Misc, "randomInclusive", () => offsets.shift());
  await play(f, I.ENCHANTED_LYRE_I_);
  settle(f);
  assert.deepEqual(tile(f), [2663, 3645, 0]);
});

test("walking off or dying during the strum keeps the charge, and the lyre plays again", async (t) => {
  const f = actor(t, I.ENCHANTED_LYRE_3_);
  await play(f, I.ENCHANTED_LYRE_3_);
  f.p.setLocation(new core.Location(HOME[0] + 1, HOME[1], 0));
  settle(f);
  assert.deepEqual([tile(f), slotItem(f, 0)], [[HOME[0] + 1, HOME[1], 0], I.ENCHANTED_LYRE_3_]);
  await play(f, I.ENCHANTED_LYRE_3_);
  const dead = t.mock.method(f.p, "getHitpoints", () => 0);
  settle(f);
  assert.equal(slotItem(f, 0), I.ENCHANTED_LYRE_3_);
  dead.mock.restore();
  await play(f, I.ENCHANTED_LYRE_3_);
  core.TaskManager.cancelTasks(f.p);
  ticks(f, STRUM.ticks + 1);
  await play(f, I.ENCHANTED_LYRE_3_);
  settle(f);
  assert.ok(inRellekka(f), "a cancelled strum doesn't lock the lyre");
  assert.equal(slotItem(f, 0), I.ENCHANTED_LYRE_2_);
});

test("a second Play during the strum or the teleport costs no second charge", async (t) => {
  const f = actor(t, I.ENCHANTED_LYRE_4_);
  await play(f, I.ENCHANTED_LYRE_4_);
  await play(f, I.ENCHANTED_LYRE_4_);
  ticks(f, STRUM.ticks);
  await play(f, I.ENCHANTED_LYRE_3_);
  settle(f);
  assert.equal(slotItem(f, 0), I.ENCHANTED_LYRE_3_);
  assert.ok(inRellekka(f));
});

test("a lyre dropped or worn during the strum: no free teleport, and the worn one pays", async (t) => {
  const gone = actor(t, I.ENCHANTED_LYRE_2_);
  await play(gone, I.ENCHANTED_LYRE_2_);
  gone.p.getInventory().deleteNumber(I.ENCHANTED_LYRE_2_, 1);
  settle(gone);
  assert.deepEqual(tile(gone), HOME);

  const f = actor(t, I.ENCHANTED_LYRE_2_);
  await play(f, I.ENCHANTED_LYRE_2_);
  f.p.getInventory().deleteNumber(I.ENCHANTED_LYRE_2_, 1);
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.ENCHANTED_LYRE_2_, 1));
  settle(f);
  assert.ok(inRellekka(f));
  assert.equal(wornWeapon(f), I.ENCHANTED_LYRE_1_);
});

test("above level 20 Wilderness and under Tele Block the lyre is refused before the strum", async (t) => {
  const f = actor(t, I.ENCHANTED_LYRE_2_);
  f.p.setLocation(new core.Location(3093, 3740, 0));
  AreaManager.process(f.p);
  f.p.setWildernessLevel(28);
  await play(f, I.ENCHANTED_LYRE_2_);
  settle(f);
  assert.deepEqual([f.anims, slotItem(f, 0)], [[], I.ENCHANTED_LYRE_2_]);
  f.p.setLocation(new core.Location(3093, 3530, 0));
  AreaManager.process(f.p);
  f.p.getCombat().getTeleblockTimer().start(100);
  await play(f, I.ENCHANTED_LYRE_2_);
  settle(f);
  assert.deepEqual([f.anims, slotItem(f, 0)], [[], I.ENCHANTED_LYRE_2_]);
  assert.equal(f.messages.length, 2);
});
