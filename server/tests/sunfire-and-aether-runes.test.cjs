// Run after `yarn build`: node --test tests/sunfire-and-aether-runes.test.cjs
//
// Making sunfire and aether runes, clicked through ClientConnection.dispatch on the altars the map has.
//   Sunfire rune (Wiki): a fire rune, a sunfire splinter and a pure or daeyalt essence at a Shrine of Ralos, Runecraft 33,
//   9 experience an essence; two an essence at 49, three at 98. "Any bonuses that increase sunfire rune output do not
//   increase the input cost." With a twisted extract for each of the level's runes, 122 or 183 an essence.
//   Aether rune (Wiki): soul runes on the Cosmic Altar with Magic Imbue, Runecraft 90, 20 experience, an aether catalyst for
//   every rune made; each binds on a 50% chance (all with a Binding necklace), and a rune that fails keeps its catalyst.
// Ours, no recording has either craft: the refusals, and what a short stack of catalysts goes to.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const priorBots = process.env.DISABLE_PLAYER_BOTS;
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("sunfire-and-aether-runes");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const INVENTORY = 149;
/** Every Shrine of Ralos on the map, and a tile beside it. */
const SHRINES = [[1701, 3085], [1569, 3166], [1449, 3171], [1734, 2927], [1681, 3031]];
const SHRINE = { id: 52405, at: SHRINES[0] };
const COSMIC = { id: 34766, at: [2141, 4832] };
const SOUL_ALTAR = { id: 27980, at: [1813, 3853] };
const EYE = [I.HAT_OF_THE_EYE, I.ROBE_TOP_OF_THE_EYE, I.ROBE_BOTTOMS_OF_THE_EYE, I.BOOTS_OF_THE_EYE];
let core, started = false, next = 2300, receipts = [];

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const at of [...SHRINES, COSMIC.at, SOUL_ALTAR.at]) core.RegionManager.loadMapFiles(...at);
  PM.createApi("SunfireAndAetherRunesTest").onCustomEvent("runecrafting:success", (event) => receipts.push(event));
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

function actor(t, { level = 99, altar = SHRINE, items = [], worn = [] } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("ralos" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(altar.at[0] - 1, altar.at[1], 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevel(core.Skill.RUNECRAFTING, level, false).setCurrentLevel(core.Skill.RUNECRAFTING, level, false);
  for (const [id, amount] of items) p.getInventory().add(new core.Item(id, amount), false);
  for (const id of worn) p.getEquipment().setItem(core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new core.Item(id, 1));
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const sender = p.getPacketSender(), typed = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendMessage", (text) => { messages.push(text); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => { messages.push(text); return typed(type, text, ...rest); });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  receipts = [];
  return { p, c, messages, altar, has: (id) => p.getInventory().getAmount(id), xp: () => p.getSkillManager().skills.experience[core.Skill.RUNECRAFTING.getIndex()] };
}
async function settle(f) {
  for (let i = 0; i < 12; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
}
async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  await settle(f);
}
const use = (f, itemId, altar = f.altar) => send(f, {
  type: "item_on_object", widgetId: INVENTORY << 16, objectId: altar.id, itemId,
  slot: f.p.getInventory().getSlotForItemId(itemId), x: altar.at[0], y: altar.at[1],
});
const imbue = (f) => f.p.setAttribute("lunar:magic-imbue-until", core.World.getProcessCycle() + 100);
function chance(t, values) { let i = 0; t.mock.method(Math, "random", () => values[i++ % values.length]); }
const near = (actual, expected, why) => assert.ok(Math.abs(actual - expected) < 0.01, `${why}: ${actual}, not ${expected}`);
const sunfire = (n) => [[I.PURE_ESSENCE, n], [I.FIRE_RUNE, 100], [I.SUNFIRE_SPLINTERS, 100]];
const aether = (n, catalysts = 1000) => [[I.PURE_ESSENCE, n], [I.SOUL_RUNE, 100], [I.AETHER_CATALYST, catalysts]];

test("the map has all five shrines, and every one of them binds", async (t) => {
  for (const at of SHRINES) {
    const f = actor(t, { level: 33, altar: { id: SHRINE.id, at }, items: sunfire(2) });
    await use(f, I.FIRE_RUNE);
    assert.equal(f.has(I.SUNFIRE_RUNE), 2, at.join(","));
  }
});

for (const [level, each] of [[33, 1], [48, 1], [49, 2], [97, 2], [98, 3]]) {
  test(`Runecraft ${level} makes ${each} an essence, for 9 experience and one of each ingredient`, async (t) => {
    const f = actor(t, { level, items: sunfire(4) });
    const before = f.xp();
    await use(f, I.FIRE_RUNE);
    assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.PURE_ESSENCE), f.has(I.FIRE_RUNE), f.has(I.SUNFIRE_SPLINTERS)], [4 * each, 0, 96, 96]);
    near(f.xp() - before, 36, "experience");
    assert.deepEqual(f.messages, [], "no chat line, as at the other altars");
    assert.equal(receipts.length, 1);
    assert.deepEqual([receipts[0].rolls, receipts[0].amountPerEssence, receipts[0].runeAmount], [4, each, 4 * each]);
  });
}

test("a splinter or the essence used on the shrine binds as the fire rune does", async (t) => {
  for (const id of [I.SUNFIRE_SPLINTERS, I.PURE_ESSENCE]) {
    const f = actor(t, { level: 33, items: sunfire(2) });
    await use(f, id);
    assert.equal(f.has(I.SUNFIRE_RUNE), 2, core.ItemDefinition.forId(id).getName());
  }
});

test("daeyalt essence binds first, for half as much experience again", async (t) => {
  const f = actor(t, { level: 33, items: [...sunfire(3), [I.DAEYALT_ESSENCE, 4]] });
  let before = f.xp();
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.DAEYALT_ESSENCE), f.has(I.PURE_ESSENCE)], [4, 0, 3]);
  near(f.xp() - before, 4 * 13.5, "daeyalt");
  before = f.xp();
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.PURE_ESSENCE)], [7, 0]);
  near(f.xp() - before, 27, "pure");
});

test("the scarcest ingredient sets the amount, and nothing goes when one is missing or the level is short", async (t) => {
  const f = actor(t, { items: [[I.PURE_ESSENCE, 6], [I.FIRE_RUNE, 100], [I.SUNFIRE_SPLINTERS, 2]], level: 33 });
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.PURE_ESSENCE), f.has(I.SUNFIRE_SPLINTERS)], [2, 4, 0]);
  await use(f, I.FIRE_RUNE);
  assert.deepEqual(f.messages, ["You do not have any sunfire splinters to bind."]);
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.PURE_ESSENCE), f.has(I.FIRE_RUNE)], [2, 4, 98]);
  const low = actor(t, { items: sunfire(3), level: 32 });
  await use(low, I.FIRE_RUNE);
  assert.deepEqual(low.messages, ["You need a Runecrafting level of at least 33 to craft this."]);
  assert.deepEqual([low.has(I.SUNFIRE_RUNE), low.has(I.PURE_ESSENCE)], [0, 3]);
});

test("a boosted level counts, for the 33 and for the runes an essence", async (t) => {
  const f = actor(t, { items: sunfire(3), level: 44 });
  f.p.getSkillManager().setCurrentLevel(core.Skill.RUNECRAFTING, 49, false);
  await use(f, I.FIRE_RUNE);
  assert.equal(f.has(I.SUNFIRE_RUNE), 6);
});

for (const [level, each] of [[33, 61], [49, 122], [98, 183]]) {
  test(`with twisted extracts an essence makes ${each} at Runecraft ${level}`, async (t) => {
    const f = actor(t, { level, items: [...sunfire(2), [I.TWISTED_EXTRACT, 10]] });
    const before = f.xp();
    await use(f, I.FIRE_RUNE);
    const spent = 2 * (each / 61);
    assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.TWISTED_EXTRACT), f.has(I.SUNFIRE_SPLINTERS)], [2 * each, 10 - spent, 98]);
    near(f.xp() - before, 18, "an extract pays nothing");
    assert.equal(receipts[0].extractRunes, spent * 60);
  });
}

test("the Raiments of the Eye add 60% to the shrine's runes, not to an extract's, and take no more ingredients", async (t) => {
  const f = actor(t, { level: 98, items: [...sunfire(10), [I.TWISTED_EXTRACT, 1]], worn: EYE });
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.PURE_ESSENCE), f.has(I.FIRE_RUNE), f.has(I.SUNFIRE_SPLINTERS)], [30 + 18 + 60, 0, 90, 90]);
});

test("an inventory with no room for the runes keeps everything", async (t) => {
  const f = actor(t, { level: 33, items: [[I.FIRE_RUNE, 100], [I.SUNFIRE_SPLINTERS, 100], [I.PURE_ESSENCE, 1]] });
  const before = f.xp();
  // The essence's own slot is the room, so a single essence binds from a full inventory; a preset copy's slot stays.
  while (f.p.getInventory().getFreeSlots() > 0) f.p.getInventory().add(new core.Item(I.LOBSTER, 1), false);
  await use(f, I.FIRE_RUNE);
  assert.equal(f.has(I.SUNFIRE_RUNE), 1, "the essence's slot");
  const MAX = 0x7fffffff, full = actor(t, { level: 33, items: [...sunfire(2), [I.SUNFIRE_RUNE, MAX - 1]] });
  await use(full, I.FIRE_RUNE);
  assert.deepEqual([full.has(I.SUNFIRE_RUNE), full.has(I.PURE_ESSENCE), full.has(I.FIRE_RUNE), full.has(I.SUNFIRE_SPLINTERS)], [MAX - 1, 2, 100, 100]);
  near(f.xp() - before, 9, "one essence");
});

test("a preset loadout's ingredients never bind", async (t) => {
  for (const preset of [I.PURE_ESSENCE, I.FIRE_RUNE, I.SUNFIRE_SPLINTERS]) {
    const f = actor(t, { level: 33, items: sunfire(1) });
    for (const item of f.p.getInventory().getItems()) if (item?.getId() === preset) item.setMetaValue(core.Item.PRESET_META, true);
    await use(f, I.FIRE_RUNE);
    assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.PURE_ESSENCE), f.has(I.FIRE_RUNE), f.has(I.SUNFIRE_SPLINTERS)], [0, 1, 100, 100],
      core.ItemDefinition.forId(preset).getName());
  }
});

test("a free world refuses both runes", async (t) => {
  const members = core.WorldDefinition.isMembersWorld;
  core.WorldDefinition.isMembersWorld = () => false;
  try {
    const f = actor(t, { items: sunfire(1) });
    await use(f, I.FIRE_RUNE);
    const g = actor(t, { altar: COSMIC, items: aether(1) });
    imbue(g);
    await use(g, I.SOUL_RUNE);
    assert.deepEqual([f.has(I.SUNFIRE_RUNE), f.has(I.PURE_ESSENCE), g.has(I.AETHER_RUNE), g.has(I.PURE_ESSENCE)], [0, 1, 0, 1]);
  } finally { core.WorldDefinition.isMembersWorld = members; }
});

test("soul runes on the Cosmic Altar bind into aether runes: 20 experience and a catalyst for each that binds", async (t) => {
  const f = actor(t, { level: 90, altar: COSMIC, items: aether(6) });
  imbue(f);
  chance(t, [0.1, 0.9, 0.9, 0.1, 0.9, 0.9]);
  const before = f.xp();
  await use(f, I.SOUL_RUNE);
  assert.deepEqual([f.has(I.AETHER_RUNE), f.has(I.PURE_ESSENCE), f.has(I.SOUL_RUNE), f.has(I.AETHER_CATALYST)], [2, 0, 94, 998]);
  near(f.xp() - before, 40, "experience");
  assert.deepEqual(f.messages, ["You partially succeed to bind the temple's power into Aether rune."]);
  assert.deepEqual([receipts[0].combination, receipts[0].bound, receipts[0].rolls, receipts[0].runeAmount], [true, 2, 6, 2]);
});

test("a use that binds none keeps every catalyst and extract, and still spends the soul runes and essence", async (t) => {
  const f = actor(t, { level: 90, altar: COSMIC, items: [...aether(3, 50), [I.SCARRED_EXTRACT, 5]] });
  imbue(f);
  chance(t, [0.9]);
  const before = f.xp();
  await use(f, I.SOUL_RUNE);
  assert.deepEqual([f.has(I.AETHER_RUNE), f.has(I.AETHER_CATALYST), f.has(I.SCARRED_EXTRACT), f.has(I.SOUL_RUNE), f.has(I.PURE_ESSENCE)], [0, 50, 5, 97, 0]);
  assert.equal(f.xp(), before);
  assert.equal(receipts.length, 0);
});

test("a Binding necklace binds them all, at 90 and not at 89", async (t) => {
  const f = actor(t, { level: 90, altar: COSMIC, items: aether(8), worn: [I.BINDING_NECKLACE] });
  imbue(f);
  chance(t, [0.99]);
  await use(f, I.SOUL_RUNE);
  assert.deepEqual([f.has(I.AETHER_RUNE), f.has(I.AETHER_CATALYST)], [8, 992]);
  assert.equal(f.p.getAttribute("runecrafting:binding-necklace"), 15);
  const low = actor(t, { level: 89, altar: COSMIC, items: aether(8), worn: [I.BINDING_NECKLACE] });
  imbue(low);
  await use(low, I.SOUL_RUNE);
  assert.deepEqual(low.messages, ["You need a Runecrafting level of at least 90 to craft this."]);
  assert.deepEqual([low.has(I.AETHER_RUNE), low.has(I.PURE_ESSENCE), low.has(I.AETHER_CATALYST)], [0, 8, 1000]);
});

test("without Magic Imbue, catalysts or soul runes nothing is spent, whichever is used on the altar", async (t) => {
  for (const [items, used, imbued, line] of [
    [aether(2), I.SOUL_RUNE, false, "You need the Magic Imbue spell to combine these runes."],
    [[[I.PURE_ESSENCE, 2], [I.SOUL_RUNE, 5]], I.SOUL_RUNE, true, "You do not have any aether catalysts to bind."],
    [[[I.PURE_ESSENCE, 2], [I.AETHER_CATALYST, 5]], I.AETHER_CATALYST, true, "You do not have any soul runes to bind."],
    [[[I.RUNE_ESSENCE, 2], [I.SOUL_RUNE, 5], [I.AETHER_CATALYST, 5]], I.SOUL_RUNE, true, "You do not have any pure essence to bind."],
  ]) {
    const f = actor(t, { altar: COSMIC, items, worn: [I.BINDING_NECKLACE] });
    if (imbued) imbue(f);
    await use(f, used);
    assert.deepEqual(f.messages, [line]);
    for (const [id, amount] of items) assert.equal(f.has(id), amount, line);
  }
  const f = actor(t, { altar: COSMIC, items: aether(2), worn: [I.BINDING_NECKLACE] });
  imbue(f);
  await use(f, I.AETHER_CATALYST);
  assert.equal(f.has(I.AETHER_RUNE), 2, "the catalyst used on the altar");
});

test("the raiments' and a scarred extract's runes each take a catalyst: 61 an extract", async (t) => {
  const f = actor(t, { altar: COSMIC, items: [...aether(1), [I.SCARRED_EXTRACT, 3]], worn: [I.BINDING_NECKLACE] });
  imbue(f);
  await use(f, I.SOUL_RUNE);
  assert.deepEqual([f.has(I.AETHER_RUNE), f.has(I.AETHER_CATALYST), f.has(I.SCARRED_EXTRACT)], [61, 939, 2]);
  const g = actor(t, { altar: COSMIC, items: aether(10), worn: [I.BINDING_NECKLACE, ...EYE] });
  imbue(g);
  await use(g, I.SOUL_RUNE);
  assert.deepEqual([g.has(I.AETHER_RUNE), g.has(I.AETHER_CATALYST)], [16, 984]);
});

test("a short stack of catalysts: no more essence than catalysts, then the raiments' runes, then whole extracts", async (t) => {
  for (const [catalysts, runes, essence, extracts] of [[4, 4, 6, 5], [13, 13, 0, 5], [75, 16, 0, 5], [76, 76, 0, 4], [140, 136, 0, 3]]) {
    const f = actor(t, { altar: COSMIC, items: [...aether(10, catalysts), [I.SCARRED_EXTRACT, 5]], worn: [I.BINDING_NECKLACE, ...EYE] });
    imbue(f);
    await use(f, I.SOUL_RUNE);
    assert.deepEqual([f.has(I.AETHER_RUNE), f.has(I.AETHER_CATALYST), f.has(I.PURE_ESSENCE), f.has(I.SCARRED_EXTRACT)],
      [runes, catalysts - runes, essence, extracts], `${catalysts} catalysts`);
  }
});

test("the lantern's line comes only when its one more rune gets a catalyst", async (t) => {
  const LINE = "Your lantern gets you a bonus rune.";
  // 15 runes on a low roll: 12 more for the raiments, one for the lantern's 10%, and the one more it announces.
  for (const [essence, worn, catalysts, runes, line] of [[1, [], 1, 1, 0], [1, [], 2, 2, 1], [15, EYE, 15, 15, 0], [15, EYE, 28, 28, 0], [15, EYE, 29, 29, 1]]) {
    const f = actor(t, { altar: COSMIC, items: [...aether(essence, catalysts), [I.ABYSSAL_LANTERN_MAGIC_LOGS_, 1]], worn: [I.BINDING_NECKLACE, ...worn] });
    imbue(f);
    chance(t, [0.01]);
    await use(f, I.SOUL_RUNE);
    assert.deepEqual([f.has(I.AETHER_RUNE), f.has(I.AETHER_CATALYST), receipts[0].bonusRunes, f.messages.filter((text) => text === LINE).length],
      [runes, catalysts - runes, runes - essence, line], `${essence} essence, ${catalysts} catalysts`);
  }
});

test("the Raiments of the Eye add to the other combination runes too, not to their experience", async (t) => {
  const FIRE_ALTAR = { id: 34764, at: [2585, 4838] };
  core.RegionManager.loadMapFiles(...FIRE_ALTAR.at);
  const f = actor(t, { altar: FIRE_ALTAR, items: [[I.PURE_ESSENCE, 10], [I.EARTH_RUNE, 10], [I.EARTH_TALISMAN, 1]], worn: [I.BINDING_NECKLACE, ...EYE] });
  const at = [], [x, y] = FIRE_ALTAR.at;
  for (let dx = -6; dx <= 6; dx++) for (let dy = -6; dy <= 6; dy++) if (core.MapObjects.get(FIRE_ALTAR.id, new core.Location(x + dx, y + dy, 0), null)) at.push([x + dx, y + dy]);
  assert.equal(at.length, 1, "the Fire Altar");
  f.p.setLocation(new core.Location(at[0][0] - 1, at[0][1], 0));
  const before = f.xp();
  await use(f, I.EARTH_RUNE, { id: FIRE_ALTAR.id, at: at[0] });
  assert.equal(f.has(I.LAVA_RUNE), 16);
  near(f.xp() - before, 105, "experience");
  assert.deepEqual([receipts[0].bound, receipts[0].bonusRunes, receipts[0].runeAmount], [10, 6, 16]);
});

test("the Soul Altar answers a cosmic rune and a catalyst (Wiki: Aether rune, Trivia)", async (t) => {
  const f = actor(t, { altar: SOUL_ALTAR, items: aether(2).concat([[I.COSMIC_RUNE, 5]]) });
  await use(f, I.COSMIC_RUNE);
  await use(f, I.AETHER_CATALYST);
  assert.deepEqual(f.messages, ["There is a faint resonance, but nothing interesting happens.",
    "The catalyst doesn't react. Maybe it needs some place a bit more out there..."]);
  assert.deepEqual([f.has(I.COSMIC_RUNE), f.has(I.AETHER_CATALYST)], [5, 1000]);
});
