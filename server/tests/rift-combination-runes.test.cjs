// Run after `yarn build`: node --test tests/rift-combination-runes.test.cjs
//
// Guardians of the Rift: combination and aether runes of guardian essence, and the abyssal lantern's other logs. Real clicks
// (a rune on the altar, Power-up on the Great Guardian) with every plugin loaded, on the altars the map has.
//   Wiki (Guardians of the Rift): "Players can craft combination runes to create polyelemental or polycatalytic guardian
//   stones. The amount of runes crafted and the amount of Runecraft experience gained ... is the same as if the player had used
//   the same amount of rune essence or pure essence. The Raiments of the Eye increase the amount of runes that are crafted, but
//   do not increase the amount of guardian stones created." "The type of cell created and portal talisman obtained when crafting
//   combination runes is determined by the elemental rune altar that is used." Three energy and 5 experience a stone.
//   Wiki (Abyssal lantern): normal logs 10% and maple 20% more portal talismans (Mod Ash: 1/200 with the 20%); oak and redwood
//   "a 5% chance to double your contribution points for an action. Increases point contribution cap by 5%", yew 10%.
//   Wiki (Mist rune and the others, recipes with guardian essence): the stone "Only if successfully crafted a rune."
// I found no recording of a combination rune crafted in the Rift on rsprox.net or rsprox.com.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const priorBots = process.env.DISABLE_PLAYER_BOTS;
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("rift-combination-runes");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const Game = require("../plugins/minigames/guardiansoftherift/Game.GuardiansOfTheRift");
const Shared = require("../plugins/minigames/guardiansoftherift/Shared.GuardiansOfTheRift");
const { ALTARS } = require("../plugins/minigames/guardiansoftherift/Altars.GuardiansOfTheRift");

const INVENTORY = 149;
const EYE = [I.HAT_OF_THE_EYE, I.ROBE_TOP_OF_THE_EYE, I.ROBE_BOTTOMS_OF_THE_EYE, I.BOOTS_OF_THE_EYE];
const RUNE = { air: I.AIR_RUNE, water: I.WATER_RUNE, earth: I.EARTH_RUNE, fire: I.FIRE_RUNE };
/** altar: [rune used, rune made, level, experience a rune]: the Wiki's Recipe boxes. */
const RECIPES = {
  air: [["water", I.MIST_RUNE, 6, 8], ["earth", I.DUST_RUNE, 10, 8.3], ["fire", I.SMOKE_RUNE, 15, 8.5]],
  water: [["air", I.MIST_RUNE, 6, 8.5], ["earth", I.MUD_RUNE, 13, 9.3], ["fire", I.STEAM_RUNE, 19, 9.3]],
  earth: [["water", I.MUD_RUNE, 13, 9.5], ["air", I.DUST_RUNE, 10, 9], ["fire", I.LAVA_RUNE, 23, 10]],
  fire: [["water", I.STEAM_RUNE, 19, 10], ["air", I.SMOKE_RUNE, 15, 9.5], ["earth", I.LAVA_RUNE, 23, 10.5]],
};
const MAPS = { air: [2844, 4834], water: [2716, 4836], earth: [2658, 4841], fire: [2585, 4838], cosmic: [2142, 4833] };
let core, started = false, next = 2700;
const placed = new Map();
const item = (name) => core.CacheDefinitions.getObjId(name);

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3615, 9500);
  for (const [key, [x, y]] of Object.entries(MAPS)) {
    core.RegionManager.loadMapFiles(x, y);
    const id = core.CacheDefinitions.getLocId(`${key}_altar`);
    for (let dx = -12; dx <= 12 && !placed.has(key); dx++) {
      for (let dy = -12; dy <= 12 && !placed.has(key); dy++) {
        const object = core.MapObjects.get(id, new core.Location(x + dx, y + dy, 0), null);
        if (object) placed.set(key, { id, at: [object.getLocation().getX(), object.getLocation().getY()] });
      }
    }
    assert.ok(placed.has(key), `the ${key} altar is on the map`);
  }
  started = true;
  PM.emitServerStartup({});
  assert.ok(PM.spawnNpc({ id: Shared.npc(Shared.NPC.GREAT_GUARDIAN), x: 3613, y: 9501, z: 0, wanderRadius: 0 }, "RiftCombinationRunesTest"));
});
after(() => {
  try { if (started) PM.emitServerShutdown({}); }
  finally {
    if (priorBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = priorBots;
  }
});

/** A player in a running game, on a trip to `altar` unless it is null (then beside the Great Guardian). */
function actor(t, { altar = "air", level = 99, items = [], worn = [], playing = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("riftcombo" + p.getIndex());
  p.setRegistered(true);
  const [x, y] = altar ? [placed.get(altar).at[0] - 1, placed.get(altar).at[1]] : [3615, 9500];
  p.setLocation(new core.Location(x, y, 0));
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevel(core.Skill.RUNECRAFTING, level, false).setCurrentLevel(core.Skill.RUNECRAFTING, level, false);
  for (const id of worn) p.getEquipment().setItem(core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new core.Item(id, 1));
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [], graphics = [];
  const sender = p.getPacketSender(), typed = sender.sendTypedMessage.bind(sender), perform = p.performGraphic.bind(p);
  t.mock.method(sender, "sendMessage", (text) => { messages.push(text); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => { messages.push(text); return typed(type, text, ...rest); });
  t.mock.method(p, "performGraphic", (graphic) => { graphics.push(graphic.getId()); return perform(graphic); });
  if (playing) {
    Object.assign(Game._game, {
      phase: Game.PHASE.ATTACK, elapsed: 0, power: 0,
      altars: { elemental: 1, catalytic: 1, changesIn: 1000 }, portal: { direction: 0, closesIn: 0, opensIn: 1000 }, // the game's own lines stay out
    });
    if (altar) p.__gotrTrip = ALTARS.find(({ key }) => key === altar);
    Game.join(p);
  }
  for (const [id, amount] of items) p.getInventory().add(new core.Item(id, amount), false);
  t.after(() => {
    Game.leave(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, messages, graphics, altar, has: (id) => p.getInventory().getAmount(id), xp: () => p.getSkillManager().skills.experience[core.Skill.RUNECRAFTING.getIndex()] };
}
async function send(f, packet, ticks = 8) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  for (let i = 0; i < ticks; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
}
function use(f, itemId) {
  const { id, at } = placed.get(f.altar);
  return send(f, { type: "item_on_object", widgetId: INVENTORY << 16, objectId: id, itemId, slot: f.p.getInventory().getSlotForItemId(itemId), x: at[0], y: at[1] });
}
function craft(f) {
  const { id, at } = placed.get(f.altar);
  return send(f, { type: "object_option", id, x: at[0], y: at[1], action: "Craft-rune" });
}
function powerUp(f) {
  const npc = Game.greatGuardian();
  const options = core.CacheDefinitions.getNpc(npc.getId()).actions;
  return send(f, { type: "npc_option", index: npc.getIndex(), clickType: options.indexOf("Power-up") + 1 });
}
const imbue = (f) => f.p.setAttribute("lunar:magic-imbue-until", core.World.getProcessCycle() + 1000);
function chance(t, values) { let i = 0; return t.mock.method(Math, "random", () => values[i++ % values.length]); }
const near = (actual, expected, why) => assert.ok(Math.abs(actual - expected) < 0.01, `${why}: ${actual}, not ${expected}`);
const essence = (n) => [item(Shared.ITEM.ESSENCE), n];
const POLY = { elemental: () => item(Shared.ITEM.POLYELEMENTAL_STONE), catalytic: () => item(Shared.ITEM.POLYCATALYTIC_STONE) };
const cells = (f) => [1, 2, 3, 4].map((tier) => f.has(item(Shared.ITEM.CELLS[tier - 1])));

for (const [altar, recipes] of Object.entries(RECIPES)) {
  for (const [used, made, level, xp] of recipes) {
    test(`${used} runes on the ${altar} altar: a polyelemental stone an essence, and the ${altar} altar's cell`, async (t) => {
      const f = actor(t, { altar, level, items: [essence(4), [RUNE[used], 10], [item(Shared.ITEM.UNCHARGED_CELL), 2]], worn: [I.BINDING_NECKLACE] });
      imbue(f);
      const before = f.xp();
      chance(t, [0.99]);
      await use(f, RUNE[used]);
      assert.deepEqual([f.has(made), f.has(POLY.elemental()), f.has(item(Shared.ITEM.ESSENCE)), f.has(RUNE[used])], [4, 4, 0, 6]);
      assert.deepEqual([f.has(item(Shared.ITEM.ELEMENTAL_STONE)), f.has(item(Shared.ITEM.UNCHARGED_CELL))], [0, 1]);
      const { tier } = ALTARS.find(({ key }) => key === altar);
      assert.deepEqual(cells(f), [1, 2, 3, 4].map((each) => (each === tier ? 1 : 0)));
      near(f.xp() - before, 4 * xp, "experience");
      assert.match(f.messages.at(-1), /^Your cell absorbs a \w+ amount of excess energy\.$/, "after the binding's own line");
      assert.equal(f.messages.at(-2), `You bind the temple's power into ${core.ItemDefinition.forId(made).getName()}.`);
      assert.ok(Game.isPlaying(f.p));
    });
  }
}

test("soul runes on the cosmic altar: aether runes and polycatalytic stones", async (t) => {
  const f = actor(t, { altar: "cosmic", level: 90, items: [essence(5), [I.SOUL_RUNE, 20], [I.AETHER_CATALYST, 20], [item(Shared.ITEM.UNCHARGED_CELL), 1]], worn: [I.BINDING_NECKLACE] });
  imbue(f);
  const before = f.xp();
  chance(t, [0.99]);
  await use(f, I.SOUL_RUNE);
  assert.deepEqual([f.has(I.AETHER_RUNE), f.has(POLY.catalytic()), f.has(POLY.elemental()), f.has(I.AETHER_CATALYST)], [5, 5, 0, 15]);
  assert.deepEqual(cells(f), [0, 1, 0, 0]);
  near(f.xp() - before, 100, "experience");
});

test("without a necklace only the essence that binds gives a stone, and a use that binds nothing charges no cell", async (t) => {
  const f = actor(t, { altar: "fire", items: [essence(6), [I.EARTH_RUNE, 20], [item(Shared.ITEM.UNCHARGED_CELL), 1]] });
  imbue(f);
  chance(t, [0.1, 0.9, 0.9]);
  await use(f, I.EARTH_RUNE);
  assert.deepEqual([f.has(I.LAVA_RUNE), f.has(POLY.elemental()), f.has(item(Shared.ITEM.ESSENCE)), f.has(I.EARTH_RUNE)], [2, 2, 0, 14]);
  const g = actor(t, { altar: "fire", items: [essence(6), [I.EARTH_RUNE, 20], [item(Shared.ITEM.UNCHARGED_CELL), 1]] });
  imbue(g);
  chance(t, [0.99]);
  await use(g, I.EARTH_RUNE);
  assert.deepEqual([g.has(I.LAVA_RUNE), g.has(POLY.elemental()), g.has(item(Shared.ITEM.ESSENCE)), g.has(item(Shared.ITEM.UNCHARGED_CELL))], [0, 0, 0, 1]);
});

test("the Raiments of the Eye and a magic lantern add runes, not stones", async (t) => {
  const f = actor(t, { altar: "air", items: [essence(20), [I.FIRE_RUNE, 20]], worn: [...EYE, I.BINDING_NECKLACE, item("abyssal_lantern_magic")] });
  imbue(f);
  chance(t, [0.99]);
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.SMOKE_RUNE), f.has(POLY.elemental())], [20 + 12 + 2, 20]);
});

test("the talisman spent is the rune's own, and the one found is the altar's", async (t) => {
  const f = actor(t, { altar: "earth", items: [essence(3), [I.FIRE_RUNE, 10], [I.FIRE_TALISMAN, 1]], worn: [I.BINDING_NECKLACE] });
  chance(t, [0]);
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.LAVA_RUNE), f.has(I.FIRE_TALISMAN), f.has(item("gotr_portal_talisman_earth")), f.has(item("gotr_portal_talisman_fire"))], [3, 0, 1, 0]);
});

test("a talisman found with combination runes shows the lantern's graphic after the altar's", async (t) => {
  const f = actor(t, { altar: "earth", items: [essence(1), [I.FIRE_RUNE, 1], [item("abyssal_lantern_maple"), 1]], worn: [I.BINDING_NECKLACE] });
  imbue(f);
  chance(t, [0]);
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.LAVA_RUNE), f.has(item("gotr_portal_talisman_earth")), f.graphics], [1, 1, [RUNECRAFTING, 2105]]);
});

test("a full pack loses no cell and no talisman: neither is given without room for it", async (t) => {
  const cell = item(Shared.ITEM.UNCHARGED_CELL), talisman = item("gotr_portal_talisman_air");
  for (const [cells_, left, charged] of [[2, 2, 0], [1, 0, 1]]) {
    // The two essence's slots go to the runes and the stones. The last uncharged cell makes room for the charged one.
    const f = actor(t, { altar: "air", items: [essence(2), [I.FIRE_RUNE, 20], [cell, cells_], [I.BRONZE_DAGGER, 24]], worn: [I.BINDING_NECKLACE] });
    assert.equal(f.p.getInventory().getFreeSlots(), 0);
    imbue(f);
    chance(t, [0]); // finds a talisman if it is rolled
    await use(f, I.FIRE_RUNE);
    assert.deepEqual([f.has(I.SMOKE_RUNE), f.has(POLY.elemental()), f.has(cell), cells(f)[0], f.has(talisman)], [2, 2, left, charged, 0]);
    assert.ok(!f.messages.some((line) => /couldn't hold|strange talisman/.test(line)), f.messages.join(" | "));
  }
  // The altar's own rune, and Craft-rune with only a cell to charge.
  const g = actor(t, { altar: "air", items: [essence(2), [cell, 2], [I.BRONZE_DAGGER, 25]] });
  await craft(g);
  assert.deepEqual([g.has(I.AIR_RUNE) > 0, g.has(item(Shared.ITEM.ELEMENTAL_STONE)), g.has(cell), cells(g)[0], g.has(talisman)], [true, 2, 2, 0, 0]);
  await craft(g);
  assert.deepEqual([g.has(cell), cells(g)[0]], [2, 0]);
  g.p.getInventory().delete(I.BRONZE_DAGGER, 1);
  await craft(g);
  assert.deepEqual([g.has(cell), cells(g)[0]], [1, 1], "with a free slot it charges");
});

test("guardian essence binds before pure essence and alone, and only in a game", async (t) => {
  const f = actor(t, { altar: "air", items: [essence(3), [I.PURE_ESSENCE, 4], [I.FIRE_RUNE, 20]], worn: [I.BINDING_NECKLACE] });
  imbue(f);
  chance(t, [0.99]);
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.SMOKE_RUNE), f.has(I.PURE_ESSENCE), f.has(POLY.elemental())], [3, 4, 3]);
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.SMOKE_RUNE), f.has(I.PURE_ESSENCE), f.has(POLY.elemental())], [7, 0, 3], "pure essence as anywhere else");
  const g = actor(t, { altar: "air", playing: false, items: [essence(3), [I.FIRE_RUNE, 20]], worn: [I.BINDING_NECKLACE] });
  imbue(g);
  await use(g, I.FIRE_RUNE);
  assert.deepEqual([g.has(I.SMOKE_RUNE), g.has(item(Shared.ITEM.ESSENCE)), g.has(POLY.elemental())], [0, 3, 0]);
});

test("no room for the runes and the stones: refused with nothing spent", async (t) => {
  // One essence frees one slot, for the runes; the stones have none.
  const f = actor(t, { altar: "air", items: [essence(1), [I.FIRE_RUNE, 20], [I.BRONZE_DAGGER, 26]], worn: [I.BINDING_NECKLACE] });
  imbue(f);
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.SMOKE_RUNE), f.has(item(Shared.ITEM.ESSENCE)), f.has(I.FIRE_RUNE), f.has(POLY.elemental())], [0, 1, 20, 0]);
  f.p.getInventory().delete(I.BRONZE_DAGGER, 1);
  await use(f, I.FIRE_RUNE);
  assert.deepEqual([f.has(I.SMOKE_RUNE), f.has(POLY.elemental())], [1, 1]);
});

test("Craft-rune without room for both the runes and the stones: refused with nothing spent", async (t) => {
  const ESSENCE = item(Shared.ITEM.ESSENCE), CELL = item(Shared.ITEM.UNCHARGED_CELL);
  for (const [altar, rune, stone, tier] of [["air", I.AIR_RUNE, Shared.ITEM.ELEMENTAL_STONE, 1], ["cosmic", I.COSMIC_RUNE, Shared.ITEM.CATALYTIC_STONE, 2]]) {
    // One essence frees one slot, for the runes; the stone has none. The low roll would give the lantern's extra rune and a talisman.
    const f = actor(t, { altar, items: [essence(1), [CELL, 1], [I.ABYSSAL_LANTERN_MAGIC_LOGS_, 1], [I.BRONZE_DAGGER, 25]] });
    const held = () => [f.has(rune), f.has(item(stone)), f.has(ESSENCE), f.has(CELL), cells(f)[tier - 1]];
    const before = f.xp();
    chance(t, [0]);
    await craft(f);
    assert.deepEqual(held(), [0, 0, 1, 1, 0], altar);
    assert.deepEqual([f.messages, f.graphics, f.xp()], [["Not enough space in your inventory."], [], before]);
    f.p.getInventory().delete(I.BRONZE_DAGGER, 1);
    await craft(f);
    assert.deepEqual([f.has(rune) > 0, ...held().slice(1)], [true, 1, 0, 0, 1], `${altar}, with a free slot`);
  }
});

test("Craft-rune in a full pack that holds the runes or the stones goes through, and loses neither", async (t) => {
  const STONE = item(Shared.ITEM.ELEMENTAL_STONE);
  for (const held of [I.AIR_RUNE, STONE]) {
    const f = actor(t, { altar: "air", items: [essence(1), [held, 5], [I.BRONZE_DAGGER, 26]] });
    chance(t, [0.99]);
    await craft(f);
    assert.deepEqual([f.has(I.AIR_RUNE), f.has(STONE), f.has(item(Shared.ITEM.ESSENCE))], held === STONE ? [10, 6, 0] : [15, 1, 0]);
  }
});

test("a stack with no room for all of the runes, the lantern's with them: nothing is spent or announced", async (t) => {
  // 30 runes for 3 essence, and the magic logs' 3 more.
  const most = 2147483647, STONE = item(Shared.ITEM.ELEMENTAL_STONE);
  for (const [lit, room, goes] of [[false, 29, false], [false, 30, true], [true, 32, false], [true, 33, true]]) {
    const f = actor(t, { altar: "air", items: [essence(3), [I.AIR_RUNE, most - room], ...(lit ? [[I.ABYSSAL_LANTERN_MAGIC_LOGS_, 1]] : [])] });
    chance(t, [0.99]);
    await craft(f);
    assert.deepEqual([f.has(I.AIR_RUNE), f.has(STONE), f.has(item(Shared.ITEM.ESSENCE))], goes ? [most, 3, 0] : [most - room, 0, 3], `room for ${room}`);
  }
  // At level 1 an essence gives one rune, and the low roll the lantern's one more, with its line.
  const line = "Your lantern gets you a bonus rune.";
  for (const [room, messages] of [[1, ["Not enough space in your inventory."]], [2, [line]]]) {
    const f = actor(t, { altar: "air", level: 1, items: [essence(1), [I.AIR_RUNE, most - room], [I.ABYSSAL_LANTERN_MAGIC_LOGS_, 1]] });
    chance(t, [0]);
    await craft(f);
    assert.deepEqual([f.has(I.AIR_RUNE), f.has(STONE)], room === 2 ? [most, 1] : [most - 1, 0]);
    assert.deepEqual(f.messages.filter((text) => !/strange talisman/.test(text)), messages);
  }
});

test("Craft-rune in a full pack with Rune-picking on: the runes go into the pouch, and the slot to the stone", async (t) => {
  const Pouch = require("../plugins/items/runepouch/Common.RunePouch"), STONE = item(Shared.ITEM.CATALYTIC_STONE);
  // One essence gives two runes. [picking on, what the pouch holds, whether the craft goes through]
  for (const [on, held, goes] of [[true, 100, true], [false, 100, false], [true, 0, false], [true, Pouch.MAX_AMOUNT - 1, false]]) {
    const f = actor(t, { altar: "cosmic", items: [essence(1), [I.RUNE_POUCH, 1], [I.BRONZE_DAGGER, 26]] });
    f.p.setAttribute(Pouch.RUNES_ATTRIBUTE, [held ? [I.COSMIC_RUNE, held] : null, null, null]);
    f.p.getPacketSender().sendVarbit(Pouch.varbit("take_runes_toggle"), on ? 1 : 0);
    chance(t, [0.99]);
    await craft(f);
    assert.deepEqual([Pouch.amountOf(f.p, I.COSMIC_RUNE), f.has(I.COSMIC_RUNE), f.has(STONE), f.has(item(Shared.ITEM.ESSENCE))], goes ? [held + 2, 0, 1, 0] : [held, 0, 0, 1], `picking ${on}, ${held} held`);
    assert.equal(f.messages.includes("Not enough space in your inventory."), !goes);
  }
});

test("combination runes in a full pack with Rune-picking on: the runes go into the pouch, and the slot to the stone", async (t) => {
  const Pouch = require("../plugins/items/runepouch/Common.RunePouch"), ESSENCE = item(Shared.ITEM.ESSENCE);
  // [picking on, what the pouch holds, whether the craft goes through]
  for (const [on, held, goes] of [
    [true, 100, true], [false, 100, false], [true, 0, false], [true, Pouch.MAX_AMOUNT - 1, true], [true, Pouch.MAX_AMOUNT, false],
  ]) {
    const why = `picking ${on}, ${held} held`;
    const f = actor(t, { altar: "air", items: [essence(1), [I.FIRE_RUNE, 20], [I.RUNE_POUCH, 1], [I.BRONZE_DAGGER, 25]], worn: [I.BINDING_NECKLACE] });
    assert.equal(f.p.getInventory().getFreeSlots(), 0);
    f.p.setAttribute(Pouch.RUNES_ATTRIBUTE, [held ? [I.SMOKE_RUNE, held] : null, null, null]);
    f.p.getPacketSender().sendVarbit(Pouch.varbit("take_runes_toggle"), on ? 1 : 0);
    imbue(f);
    const before = f.xp();
    chance(t, [0.99]);
    await use(f, I.FIRE_RUNE);
    const after = [Pouch.amountOf(f.p, I.SMOKE_RUNE), f.has(I.SMOKE_RUNE), f.has(POLY.elemental()), f.has(ESSENCE), f.has(I.FIRE_RUNE)];
    assert.deepEqual(after, goes ? [held + 1, 0, 1, 0, 19] : [held, 0, 0, 1, 20], why);
    assert.equal(f.messages.includes("Not enough space in your inventory."), !goes, why);
    near(f.xp() - before, goes ? 8.5 : 0, why);
  }
});

test("the Great Guardian takes them for 3 energy of the altar's kind and 5 experience a stone", async (t) => {
  for (const kind of ["elemental", "catalytic"]) {
    const f = actor(t, { altar: null, items: [[POLY[kind](), 10]] });
    const before = f.xp();
    await powerUp(f);
    const { elemental, catalytic } = Game.stateOf(f.p);
    assert.deepEqual({ elemental, catalytic }, { elemental: 0, catalytic: 0, [kind]: 30 });
    near(f.xp() - before, 50, "experience");
    assert.equal(f.has(POLY[kind]()), 0);
  }
});

/** The dice 1/oneIn stands for: found at odds of `better` and not at `worse`. */
const between = (better, worse) => 2 / (better + worse);
const RUNECRAFTING = 186;
for (const [lantern, oneIn, worse, graphic] of [
  [null, 250, 300], ["abyssal_lantern_yew", 250, 300], ["abyssal_lantern_maple", 200, 225, 2105],
  ...["", "_blue", "_red", "_white", "_purple", "_green"].map((colour, i) => [`abyssal_lantern_normal${colour}`, 225, 250, 2097 + i]),
]) {
  test(`${lantern ?? "no lantern"}: a portal talisman one essence in ${oneIn}`, async (t) => {
    const altar = placed.get("air");
    for (const [roll, found] of [[between(oneIn, worse), 1], [between(oneIn, oneIn - 20), 0]]) {
      const f = actor(t, { altar: "air", items: [essence(1), ...(lantern ? [[item(lantern), 1]] : [])] });
      chance(t, [roll]);
      await send(f, { type: "object_option", id: altar.id, x: altar.at[0], y: altar.at[1], action: "Craft-rune" });
      assert.equal(f.has(item("gotr_portal_talisman_air")), found, `a roll of 1/${Math.round(1 / roll)}`);
      assert.deepEqual(f.graphics, [RUNECRAFTING, ...(found && graphic ? [graphic] : [])], "the lantern's graphic, last, when it helped");
    }
  });
}

for (const [lantern, percent, graphic] of [["oak", 5, 2103], ["yew", 10, 2106], ["redwood", 5, 2109]]) {
  test(`${lantern} logs: a ${percent}% chance to double a gain, and ${percent}% more energy a game`, async (t) => {
    for (const worn of [true, false]) {
      const id = item(`abyssal_lantern_${lantern}`);
      const f = actor(t, { altar: null, items: [[item(Shared.ITEM.CATALYTIC_STONE), 10], ...(worn ? [] : [[id, 1]])], worn: worn ? [id] : [] });
      let dice = chance(t, [percent / 100 - 0.001]);
      await powerUp(f);
      assert.equal(Game.stateOf(f.p).catalytic, 40, worn ? "worn" : "carried");
      assert.equal(f.graphics.filter((shown) => shown === graphic).length, 1, "its own graphic");
      dice.mock.restore();
      f.p.getInventory().add(new core.Item(item(Shared.ITEM.CATALYTIC_STONE), 10), false);
      dice = chance(t, [percent / 100]);
      await powerUp(f);
      assert.equal(Game.stateOf(f.p).catalytic, 60);
      assert.equal(f.graphics.filter((shown) => shown === graphic).length, 1, "none for a plain gain");
      Game.addEnergy(f.p, "catalytic", 5000);
      Game.addEnergy(f.p, "elemental", 5000);
      assert.deepEqual([Game.stateOf(f.p).catalytic, Game.stateOf(f.p).elemental], [1000, 200 + 12 * percent]);
      dice.mock.restore();
    }
  });
}

test("no lantern, and one with other logs: nothing doubles and a game's most stays 1,200", async (t) => {
  for (const worn of [[], [item("abyssal_lantern_magic")]]) {
    const f = actor(t, { altar: null, items: [[item(Shared.ITEM.ELEMENTAL_STONE), 10]], worn });
    chance(t, [0]);
    await powerUp(f);
    assert.equal(Game.stateOf(f.p).elemental, 20);
    Game.addEnergy(f.p, "elemental", 5000);
    Game.addEnergy(f.p, "catalytic", 5000);
    assert.deepEqual([Game.stateOf(f.p).elemental, Game.stateOf(f.p).catalytic], [1000, 200]);
  }
});
