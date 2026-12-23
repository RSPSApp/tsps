// Run after `yarn build`: node --test tests/avas-devices-gathering.test.cjs
//
// Ava's attractor, accumulator and assembler finding metal items while worn, and Commune (Wiki:
// each device's page; the timer and Commune's texts from rsprox recording 3139, rev 232).
// Native fixture: every plugin loaded, a real Player, the client's packets through
// ClientConnection.dispatch, and World's own player-process hook for each tick.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const MetalAttraction = require("../plugins/items/skillcapes/MetalAttraction.SkillCapes");
const CoxRaid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
const { Party } = require("../plugins/minigames/cox/Parties.ChambersOfXeric");

const HOME = [3222, 3218];
const TURN = 350;
/** The worn tab (387): the cape slot. Its first option is Remove, its second the device's Commune. */
const WORN_CAPE = { groupId: 387, childId: 16 };
/** `anma_magnet`, the sound of a find. */
const MAGNET = 3282;
const YES = 1;
const NO = 2;

const GATHERING = "The undead chicken can protect some of your ammunition while you're ranging, and will also gather random metal items for you.";
const NOT_GATHERING = "The undead chicken understands that you currently don't want it to accumulate random metal items while you've got it equipped.";
const STOPPED = "You somehow communicate your message to the undead chicken. Henceforth it will no longer gather up random metal items while you've got it equipped.";
const STARTED = "You somehow communicate your message to the undead chicken. Henceforth it will gather up random metal items while you've got it equipped.";

/** The Wiki's "Collected items" of each device: chances out of 2,000. */
const TABLES = {
  iron: { iron_arrow: 1975, iron_dart: 5, iron_knife: 5, iron_ore: 5, nails_iron: 5, steel_arrow: 1, digsitearrow: 1, iron_arrowheads: 1, iron_med_helm: 1, iron_bar: 1 },
  steel: { steel_arrow: 1975, steel_dart: 5, steel_knife: 5, iron_ore: 5, nails: 5, poh_toy_mouse_unwound: 1, digsitearrow: 1, steel_arrowheads: 1, steel_med_helm: 1, steel_bar: 1 },
  mithril: { mithril_arrow: 1975, mithril_dart: 5, mithril_knife: 5, mithril_ore: 5, nails_mithril: 5, adamant_arrow: 1, digsitearrow: 1, mithril_arrowheads: 1, mithril_med_helm: 1, mithril_bar: 1 },
};

let core;
let I;
let House;
let HouseInstance;
let Kegs;
let next = 7300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  ObjectDefinition.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  HouseInstance = require("../plugins/skills/construction/Instance.Construction");
  Kegs = require("../plugins/areas/warriors-guild/Kegs.WarriorsGuild")._test;
});
after(() => PM.emitServerShutdown({}));

const obj = (name) => core.CacheDefinitions.getObjId(name);

function actor(t, { cape = null, ranged = 99, defence = 99 } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("ava" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  for (const [skill, level] of [["RANGED", ranged], ["DEFENCE", defence]]) {
    p.getSkillManager().setMaxLevels(core.Skill[skill], level, false).setCurrentLevels(core.Skill[skill], level, false);
  }
  const shown = [];
  const messages = [];
  const sounds = [];
  const sender = p.getPacketSender();
  const sendSoundEffect = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (id, ...rest) => {
    sounds.push(id);
    return sendSoundEffect(id, ...rest);
  });
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (message) => {
    messages.push(message);
    return sendMessage(message);
  });
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (...args) => {
    shown.push(...args.filter((arg) => typeof arg === "string"));
    return sendString(...args);
  });
  const c = new ClientConnection(channel);
  c.player = p;
  if (cape !== null) p.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(cape, 1));
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, inv: p.getInventory(), worn: p.getEquipment(), shown, messages, sounds };
}

function ticks(f, count) {
  for (let i = 0; i < count; i++) PM.emitPlayerProcess({ player: f.p });
}

function walk(f, tiles) {
  const here = f.p.getLocation();
  f.p.setLocation(new core.Location(here.getX() + tiles, here.getY(), here.getZ()));
}

/** Walks far enough and waits for the next turn; the timer runs from an earlier `ticks(f, 1)`. */
function find(f) {
  walk(f, 3);
  ticks(f, TURN);
}

/** Makes every roll land on the named item of a table; restored with the test. */
function rolling(t, table, name) {
  let before = 0;
  for (const [entry, weight] of Object.entries(TABLES[table])) {
    if (entry === name) break;
    before += weight;
  }
  t.mock.method(Math, "random", () => (before + 0.5) / 2000);
}

const slot = (f, name) => f.worn.forSlot(core.Equipment[name]);
const carried = (f) => f.inv.getItems().filter((item) => item.getId() > 0).map((item) => [item.getId(), item.getAmount()]);
const floorStack = (f, id) => ItemOnGroundManager.getGroundItem(f.p.getUsername(), id, f.p.getLocation(), f.p.getPrivateArea?.());
const magnets = (f) => f.sounds.filter((id) => id === MAGNET).length;
const onFloor = (f, id) => floorStack(f, id)?.getItem().getAmount() ?? 0;

test("each device's table is its Wiki page's, out of 2,000", () => {
  const { roll, resolve } = MetalAttraction._test;
  const { metalAttraction } = require("../plugins/items/data/skillcapes.json");
  for (const [table, expected] of Object.entries(TABLES)) {
    const found = {};
    const rows = resolve(metalAttraction[table]);
    for (let i = 0; i < 2000; i++) {
      const id = roll(rows, () => i / 2000);
      found[id] = (found[id] ?? 0) + 1;
    }
    assert.deepEqual(found, Object.fromEntries(Object.entries(expected).map(([name, weight]) => [obj(name), weight])), table);
  }
});

test("every form of each device finds that device's arrows", (t) => {
  t.mock.method(Math, "random", () => 0);
  const forms = {
    iron_arrow: [I.AVAS_ATTRACTOR],
    steel_arrow: [I.AVAS_ACCUMULATOR, obj("skillcape_max_anma")],
    mithril_arrow: [
      obj("avas_assembler"), obj("avas_assembler_trouver"), obj("avas_assembler_masori"), obj("avas_assembler_masori_trouver"),
      obj("skillcape_max_assembler"), obj("skillcape_max_assembler_trouver"),
      obj("skillcape_max_assembler_masori"), obj("skillcape_max_assembler_masori_trouver"),
    ],
  };
  for (const [arrow, capes] of Object.entries(forms)) {
    for (const cape of capes) {
      const f = actor(t, { cape });
      ticks(f, 1);
      find(f);
      assert.equal(slot(f, "AMMUNITION_SLOT").getId(), obj(arrow), `${cape} finds ${arrow}`);
      assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 1);
      assert.deepEqual(carried(f), []);
    }
  }
});

test("a broken assembler and an ordinary cape find nothing", (t) => {
  for (const cape of [I.AVAS_ASSEMBLER_BROKEN_, obj("skillcape_attack"), obj("tzhaar_cape_fire")]) {
    const f = actor(t, { cape });
    ticks(f, 1);
    find(f);
    assert.equal(slot(f, "AMMUNITION_SLOT").getId(), -1, `${cape}`);
    assert.deepEqual(carried(f), []);
  }
});

test("the timer goes off every 350 ticks, and a turn without three tiles since the last find is skipped", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, { cape: I.AVAS_ACCUMULATOR });
  const arrows = () => Math.max(0, slot(f, "AMMUNITION_SLOT").getAmount());
  ticks(f, 1);
  walk(f, 2);
  ticks(f, TURN);
  assert.equal(arrows(), 0, "two tiles aren't enough");

  walk(f, 1);
  ticks(f, TURN - 1);
  assert.equal(arrows(), 0, "the third tile waits for the next turn");
  ticks(f, 1);
  assert.equal(arrows(), 1, "found on the turn");

  ticks(f, TURN);
  assert.equal(arrows(), 1, "nothing without moving again");
  walk(f, -3);
  ticks(f, TURN);
  assert.equal(arrows(), 2, "three tiles from the last find, in any direction");
});

test("taking the device off for a while doesn't move the timer, but being without it on a turn ends it", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, { cape: I.AVAS_ACCUMULATOR });
  const takeOff = () => f.worn.setItem(core.Equipment.CAPE_SLOT, new core.Item(-1, 0));
  const putOn = () => f.worn.setItem(core.Equipment.CAPE_SLOT, new core.Item(I.AVAS_ACCUMULATOR, 1));
  ticks(f, 1);
  walk(f, 5);
  ticks(f, 11);
  takeOff();
  ticks(f, 107);
  putOn();
  ticks(f, TURN - 11 - 107);
  assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 1, "found on the first turn from putting it on");

  walk(f, 5);
  takeOff();
  ticks(f, TURN);
  putOn();
  ticks(f, 1);
  walk(f, 5);
  ticks(f, TURN - 1);
  assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 1, "a new timer from putting it on again");
  ticks(f, 1);
  assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 2);
});

test("a find goes on if it can be worn, else into the pack, else onto the ground", async (t) => {
  await t.test("onto the same worn arrows", (t) => {
    rolling(t, "iron", "iron_arrow");
    const f = actor(t, { cape: I.AVAS_ATTRACTOR });
    f.worn.setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(obj("iron_arrow"), 40));
    ticks(f, 1);
    find(f);
    assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 41);
    assert.deepEqual(carried(f), []);
  });

  await t.test("into the pack past other ammunition, or a preset's own arrows", (t) => {
    rolling(t, "iron", "iron_arrow");
    const f = actor(t, { cape: I.AVAS_ATTRACTOR });
    f.worn.setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(obj("rune_arrow"), 40));
    ticks(f, 1);
    find(f);
    assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 40);
    assert.deepEqual(carried(f), [[obj("iron_arrow"), 1]]);

    const preset = new core.Item(obj("iron_arrow"), 40);
    preset.setMetaValue(core.Item.PRESET_META, true);
    f.worn.setItem(core.Equipment.AMMUNITION_SLOT, preset);
    find(f);
    assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 40);
    assert.deepEqual(carried(f), [[obj("iron_arrow"), 2]]);
  });

  await t.test("a helmet onto a bare head, the next one into the pack", (t) => {
    rolling(t, "mithril", "mithril_med_helm");
    const f = actor(t, { cape: I.AVAS_ASSEMBLER });
    ticks(f, 1);
    find(f);
    assert.equal(slot(f, "HEAD_SLOT").getId(), obj("mithril_med_helm"));
    find(f);
    assert.equal(slot(f, "HEAD_SLOT").getAmount(), 1);
    assert.deepEqual(carried(f), [[obj("mithril_med_helm"), 1]]);
  });

  await t.test("darts into an empty hand, which then holds a thrown weapon, beside a shield", (t) => {
    rolling(t, "steel", "steel_dart");
    const f = actor(t, { cape: I.AVAS_ACCUMULATOR });
    f.worn.setItem(core.Equipment.SHIELD_SLOT, new core.Item(I.WOODEN_SHIELD, 1));
    ticks(f, 1);
    find(f);
    assert.equal(slot(f, "WEAPON_SLOT").getId(), obj("steel_dart"));
    assert.equal(f.p.getWeapon(), core.WeaponInterfaces.DART);
    assert.equal(slot(f, "SHIELD_SLOT").getId(), I.WOODEN_SHIELD);
  });

  await t.test("an item with no slot, or above the base level, into the pack", (t) => {
    rolling(t, "steel", "steel_bar");
    const bar = actor(t, { cape: I.AVAS_ACCUMULATOR });
    ticks(bar, 1);
    find(bar);
    assert.deepEqual(carried(bar), [[obj("steel_bar"), 1]]);

    rolling(t, "mithril", "mithril_med_helm");
    const low = actor(t, { cape: I.AVAS_ASSEMBLER, defence: 19 });
    low.p.getSkillManager().setCurrentLevels(core.Skill.DEFENCE, 40, false);
    ticks(low, 1);
    find(low);
    assert.equal(slot(low, "HEAD_SLOT").getId(), -1, "a boosted level doesn't count");
    assert.deepEqual(carried(low), [[obj("mithril_med_helm"), 1]]);

    const drained = actor(t, { cape: I.AVAS_ASSEMBLER, defence: 20 });
    drained.p.getSkillManager().setCurrentLevels(core.Skill.DEFENCE, 1, false);
    ticks(drained, 1);
    find(drained);
    assert.equal(slot(drained, "HEAD_SLOT").getId(), obj("mithril_med_helm"), "nor does a drained one");
  });

  await t.test("into the pack where a rule forbids equipping it, without the rule's penalty", (t) => {
    rolling(t, "iron", "iron_dart");
    const f = actor(t, { cape: I.AVAS_ATTRACTOR });
    const kegRoom = new core.Location(2870, 3540, 1);
    f.p.setLocation(kegRoom.transform(3, 0));
    ticks(f, 1);
    f.p.setLocation(kegRoom);
    ticks(f, TURN - 1);
    // The Warriors' Guild's own rule: a weapon put on while balancing kegs brings them down.
    Kegs.balancing.set(f.p, { kegs: 1, ticks: 1, taken: [] });
    t.after(() => Kegs.balancing.delete(f.p));
    const hitpoints = f.p.getHitpoints();
    f.messages.length = 0;
    ticks(f, 1);
    assert.equal(slot(f, "WEAPON_SLOT").getId(), -1);
    assert.deepEqual(carried(f), [[obj("iron_dart"), 1]]);
    assert.equal(Kegs.balancing.has(f.p), true, "the kegs stay up");
    assert.equal(f.p.getHitpoints(), hitpoints);
    assert.deepEqual(f.messages, []);

    assert.equal(PM.emitCanEquip(f.p, core.Equipment.WEAPON_SLOT, new core.Item(obj("iron_dart"), 1)), null);
    assert.equal(Kegs.balancing.has(f.p), false, "control: a dart the player puts on brings them down");
  });

  await t.test("onto the ground from a full pack, unless it joins a stack there", (t) => {
    rolling(t, "iron", "iron_arrow");
    const f = actor(t, { cape: I.AVAS_ATTRACTOR });
    f.worn.setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(obj("rune_arrow"), 40));
    while (f.inv.getFreeSlots() > 0) f.inv.add(new core.Item(I.RAKE, 1), false);
    ticks(f, 1);
    find(f);
    assert.equal(f.inv.getAmount(obj("iron_arrow")), 0);
    assert.equal(onFloor(f, obj("iron_arrow")), 1);

    f.inv.setItem(0, new core.Item(obj("iron_arrow"), 7));
    find(f);
    assert.equal(f.inv.getAmount(obj("iron_arrow")), 8);
    assert.equal(onFloor(f, obj("iron_arrow")), 0);

    const preset = new core.Item(obj("iron_arrow"), 40);
    preset.setMetaValue(core.Item.PRESET_META, true);
    f.inv.setItem(0, preset);
    f.messages.length = 0;
    find(f);
    assert.equal(f.inv.getAmount(obj("iron_arrow")), 40, "never a preset's stack");
    assert.equal(onFloor(f, obj("iron_arrow")), 1);
    assert.deepEqual(f.messages, []);
  });
});

test("a find on the ground stays its finder's, for 200 ticks", (t) => {
  const f = nowhereButTheGround(t);
  ticks(f, 1);
  find(f);
  const stack = floorStack(f, obj("iron_arrow"));
  assert.equal(stack.getItem().getAmount(), 1);
  const age = (count) => { for (let i = 0; i < count; i++) stack.process(); };
  const passerBy = actor(t).p;
  passerBy.setLocation(f.p.getLocation().clone());
  age(199 - stack.getTick());
  assert.equal(ItemOnGroundManager.canSee(f.p, stack), true);
  assert.equal(ItemOnGroundManager.canSee(passerBy, stack), false, "never shown to anyone else");
  assert.equal(stack.isPendingRemoval(), false);
  age(1);
  assert.equal(stack.isPendingRemoval(), true);

  // Control: what the same player drops by hand does turn public.
  const dropped = ItemOnGroundManager.registers(f.p, new core.Item(obj("iron_arrow"), 1));
  assert.notEqual(dropped, stack);
  for (let i = dropped.getTick(); i < 100; i++) dropped.process();
  assert.equal(ItemOnGroundManager.canSee(passerBy, dropped), true);
  ItemOnGroundManager.deregister(dropped);
});

test("a find on the ground keeps an instance's own floor lifetime", (t) => {
  const f = nowhereButTheGround(t);
  const instance = new (class extends PrivateArea { groundItemDespawnDelay() { return 3000; } })([]);
  f.p.setArea(instance);
  t.after(() => f.p.setArea(null));
  ticks(f, 1);
  find(f);
  assert.equal(floorStack(f, obj("iron_arrow")).getDespawnDelay(), 3000);
});

test("a device's find plays the magnet's sound in the pack and on the ground, not when it is worn", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, { cape: I.AVAS_ACCUMULATOR });
  ticks(f, 1);
  find(f);
  assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 1);
  assert.equal(magnets(f), 0, "worn");

  f.worn.setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(obj("rune_arrow"), 40));
  find(f);
  assert.deepEqual(carried(f), [[obj("steel_arrow"), 1]]);
  assert.equal(magnets(f), 1, "carried");

  f.inv.setItem(0, new core.Item(-1, 0));
  while (f.inv.getFreeSlots() > 0) f.inv.add(new core.Item(I.RAKE, 1), false);
  find(f);
  assert.equal(onFloor(f, obj("steel_arrow")), 1);
  assert.equal(magnets(f), 2, "on the ground");
});

/** A full pack, other ammunition worn, and the device's next item an iron arrow: only the ground is left. */
function nowhereButTheGround(t) {
  rolling(t, "iron", "iron_arrow");
  const f = actor(t, { cape: I.AVAS_ATTRACTOR });
  f.p.setAttribute("bot-skip-persistence", true);
  f.worn.setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(obj("rune_arrow"), 40));
  while (f.inv.getFreeSlots() > 0) f.inv.add(new core.Item(I.RAKE, 1), false);
  return f;
}

/** The next turn at `place`, reached from three tiles away. */
function findAt(f, place) {
  const from = place.clone();
  from.setX(place.getX() + 3);
  f.p.setLocation(from);
  ticks(f, 1);
  f.p.setLocation(place);
  f.messages.length = 0;
  ticks(f, TURN);
}

const BURP = "Ava's contraption makes an odd burping sound.";

function burpsAt(f, place, what) {
  findAt(f, place);
  assert.deepEqual(f.messages, [BURP], what);
  assert.equal(onFloor(f, obj("iron_arrow")), 0, `${what}: nothing on the ground`);
  assert.equal(f.inv.getAmount(obj("iron_arrow")), 0, `${what}: nothing in the pack`);
  assert.equal(magnets(f), 0, `${what}: no magnet either`);
}

test("the device burps instead in the places the Wiki lists", async (t) => {
  await t.test("the sea floor off Fossil Island and the Fishing Trawler's wreck", (t) => {
    const { underwater } = require("../plugins/areas/data/fossil-island-underwater.json");
    const { wreck } = require("../plugins/minigames/data/fishing-trawler.json");
    burpsAt(nowhereButTheGround(t), new core.Location(underwater.box[0] + 60, underwater.box[2] + 60, underwater.plane), "underwater");
    burpsAt(nowhereButTheGround(t), new core.Location(wreck.bounds[0] + 10, wreck.bounds[2] + 10, 0), "the wreck");
    const ashore = nowhereButTheGround(t);
    findAt(ashore, new core.Location(HOME[0], HOME[1], 0));
    assert.deepEqual(ashore.messages, [], "control: the ground takes it elsewhere");
    assert.equal(onFloor(ashore, obj("iron_arrow")), 1);
  });

  await t.test("a pack with room, or the worn stack, still takes the item there", (t) => {
    const { underwater } = require("../plugins/areas/data/fossil-island-underwater.json");
    const f = nowhereButTheGround(t);
    f.inv.setItem(0, new core.Item(-1, 0));
    findAt(f, new core.Location(underwater.box[0] + 60, underwater.box[2] + 60, underwater.plane));
    assert.deepEqual(f.messages, []);
    assert.equal(f.inv.getAmount(obj("iron_arrow")), 1);

    f.inv.setItem(0, new core.Item(I.RAKE, 1));
    f.worn.setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(obj("iron_arrow"), 5));
    find(f);
    assert.deepEqual(f.messages, []);
    assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 6);
  });

  await t.test("the Chambers of Xeric lobby, until the raid starts", (t) => {
    const f = nowhereButTheGround(t);
    const raid = new CoxRaid.Raid(new Party(f.p, { key: f.p.getUsername() }));
    t.after(() => raid.destroy());
    raid.map = { contains: () => true, isDestroyed: () => true };
    f.p.setAttribute("cox:raid", raid);
    const here = f.p.getLocation().clone();
    burpsAt(f, here, "the lobby");
    raid.stage = CoxRaid.STAGE.STARTED;
    f.messages.length = 0;
    walk(f, 3);
    ticks(f, TURN);
    assert.deepEqual(f.messages, []);
    assert.equal(onFloor(f, obj("iron_arrow")), 1, "dropped once the raid has begun");
  });

  await t.test("a house in building mode or on a seat, not otherwise", (t) => {
    const inHouse = (buildingMode) => {
      const f = nowhereButTheGround(t);
      f.p.setAttribute("construction:house", HouseInstance.createDefaultHouseSave());
      f.p.getAttribute("construction:house").rooms[1][4][5].furniture.CHAIR_1 = "OAK_CHAIR";
      f.p.setLocation(new core.Location(2954, 3224, 0));
      assert.equal(House.enterHouse(f.p, buildingMode), true);
      t.after(() => House.releaseHouse(f.p, true));
      return f;
    };
    const building = inHouse(true);
    assert.equal(House.isBuildingMode(building.p), true);
    burpsAt(building, building.p.getLocation().clone(), "building mode");

    const home = inHouse(false);
    findAt(home, home.p.getLocation().clone());
    assert.deepEqual(home.messages, []);
    assert.equal(onFloor(home, obj("iron_arrow")), 1, "the floor of the house takes it");

    const seated = inHouse(false);
    const house = House.houseFor(seated.p);
    const chair = house.furnitureObjects.find((object) => {
      const at = object.getLocation();
      return house.getFurnitureAt({ x: at.getX(), y: at.getY(), z: at.getZ() }, object.getId(), object.getType())?.buildableKey === "OAK_CHAIR";
    });
    const at = chair.getLocation();
    // Parlour chairs sit from the cardinal front (rsprox.net 257 ticks 526 and 114).
    const [dx, dy] = [[0, -1], [-1, 0], [0, 1], [1, 0]][chair.getFace() & 3];
    const front = at.transform(dx, dy);
    const definition = ObjectDefinition.forPlayer(chair.getId(), seated.p) ?? ObjectDefinition.forId(chair.getId());
    const option = definition.getInteractions().findIndex((name) => name?.toLowerCase() === "sit-on");
    ticks(seated, 1);
    walk(seated, 40);
    ticks(seated, TURN - 1);
    seated.p.setLocation(front);
    PM.emitObjectInteraction({ player: seated.p, object: chair, objectId: chair.getId(), definition, clickType: option + 1,
      location: { x: at.getX(), y: at.getY(), z: at.getZ() }, sourceLocation: front, handled: false });
    seated.messages.length = 0;
    ticks(seated, 1);
    assert.deepEqual(seated.messages, [BURP], "on a chair");
    assert.equal(onFloor(seated, obj("iron_arrow")), 0);
  });
});

test("a metal torso stops the device, and the next turn without it finds again", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, { cape: I.AVAS_ACCUMULATOR });
  f.worn.setItem(core.Equipment.BODY_SLOT, new core.Item(obj("rune_platebody"), 1));
  ticks(f, 1);
  find(f);
  assert.equal(slot(f, "AMMUNITION_SLOT").getId(), -1);
  f.worn.setItem(core.Equipment.BODY_SLOT, new core.Item(-1, 0));
  ticks(f, TURN);
  assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 1);
});

test("the Ranging and Max capes keep the recorded turns: rsprox 3139, ticks 10349-13149", (t) => {
  t.mock.method(Math, "random", () => 0);
  const START = 10349;
  /** The player's tile on each turn, and whether an arrow came. */
  const turns = [
    [10699, [2737, 3344], 1], [11049, [2737, 3344], 0], [11399, [2737, 3344], 0], [11749, [2726, 3331], 1],
    [12099, [2726, 3331], 0], [12449, [2734, 3338], 1], [12799, [2738, 3338], 1], [13149, [2738, 3338], 0],
  ];
  for (const cape of [obj("skillcape_max_worn"), obj("skillcape_ranging"), obj("skillcape_ranging_trimmed")]) {
    const f = actor(t, { cape });
    f.p.setAttribute("skillcapes:vorkath-head-upgrade", true);
    f.p.setAttribute("skillcapes:accumulator-junk-off", true);
    f.p.setLocation(new core.Location(2730, 3347, 0));
    const wearing = (id) => f.worn.setItem(core.Equipment.CAPE_SLOT, new core.Item(id, id > 0 ? 1 : 0));
    let found = 0;
    let turn = 0;
    for (let tick = START; tick <= 13149; tick++) {
      if (tick === 10360 || tick === 10619) wearing(-1);
      if (tick === 10467 || tick === 10621) wearing(cape);
      if (tick === 10464) f.p.setAttribute("skillcapes:accumulator-junk-off", false);
      const [at, tile, comes] = turns[turn];
      if (tick === at) f.p.setLocation(new core.Location(...tile, 0));
      ticks(f, 1);
      if (tick === at) {
        found += comes;
        turn++;
      }
      assert.equal(f.inv.getAmount(obj("mithril_arrow")), found, `${cape}: tick ${tick}`);
      assert.equal(magnets(f), found, `${cape}: the magnet's sound with each find, tick ${tick}`);
    }
    assert.equal(found, 4);
    assert.equal(slot(f, "AMMUNITION_SLOT").getId(), -1, "into the pack, never worn");
  }
});

test("a cape's turn with a full pack passes, and nothing is dropped", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, { cape: obj("skillcape_ranging") });
  while (f.inv.getFreeSlots() > 0) f.inv.add(new core.Item(I.RAKE, 1), false);
  ticks(f, 1);
  find(f);
  assert.equal(onFloor(f, obj("steel_arrow")), 0);
  assert.equal(magnets(f), 0);
  f.inv.setItem(0, new core.Item(-1, 0));
  ticks(f, TURN - 1);
  assert.equal(f.inv.getAmount(obj("steel_arrow")), 0, "room made after the turn waits for the next one");
  ticks(f, 1);
  assert.equal(f.inv.getAmount(obj("steel_arrow")), 1);
});

test("a cape's turn with Commune off finds nothing, and the next one with it on does", (t) => {
  t.mock.method(Math, "random", () => 0);
  for (const cape of [obj("skillcape_ranging"), obj("skillcape_max_worn")]) {
    const f = actor(t, { cape });
    ticks(f, 1);
    f.p.setAttribute("skillcapes:accumulator-junk-off", true);
    find(f);
    assert.deepEqual(carried(f), [], `${cape}`);
    f.p.setAttribute("skillcapes:accumulator-junk-off", false);
    ticks(f, TURN);
    assert.deepEqual(carried(f), [[obj("steel_arrow"), 1]], `${cape}`);
  }
});

test("a cape's turn in a metal torso passes, and the next one without it finds again", (t) => {
  t.mock.method(Math, "random", () => 0);
  const metal = Object.values(require("../plugins/items/data/avas-metallic-interference.json").interferes).flat().map(obj);
  const wearing = (f, id) => f.worn.setItem(core.Equipment.BODY_SLOT, new core.Item(id, id > 0 ? 1 : 0));
  for (const cape of ["skillcape_ranging", "skillcape_ranging_trimmed", "skillcape_max_worn"].map(obj)) {
    for (const [upgraded, arrow] of [[false, "steel_arrow"], [true, "mithril_arrow"]]) {
      const f = actor(t, { cape });
      f.p.setAttribute("skillcapes:vorkath-head-upgrade", upgraded);
      ticks(f, 1);
      for (const torso of metal) {
        wearing(f, torso);
        find(f);
        assert.deepEqual(carried(f), [], `cape ${cape} with torso ${torso}`);
      }
      assert.equal(magnets(f), 0);
      assert.deepEqual(f.messages, [], "nothing is said about it");
      wearing(f, metal[0]);
      ticks(f, TURN - 1);
      wearing(f, -1);
      ticks(f, 1);
      assert.deepEqual(carried(f), [[obj(arrow), 1]], `cape ${cape}: only the torso worn on the turn counts, and the timer kept running`);
    }
  }
});

test("a cape finds in the torsos the Wiki marks compatible, two of them recorded: rsprox 3329, t1853 and t2209", (t) => {
  t.mock.method(Math, "random", () => 0);
  // 26243 is the Virtus robe top and 28256 the Sanguine Torva platebody.
  for (const torso of [26243, 28256, obj("bronze_platebody"), obj("bandos_chestplate")]) {
    for (const cape of ["skillcape_ranging", "skillcape_max_worn"].map(obj)) {
      const f = actor(t, { cape });
      f.worn.setItem(core.Equipment.BODY_SLOT, new core.Item(torso, 1));
      ticks(f, 1);
      find(f);
      assert.deepEqual(carried(f), [[obj("steel_arrow"), 1]], `cape ${cape} with torso ${torso}`);
    }
  }
});

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  core.TaskManager.process();
}

test("the timer starts on the tick a player puts the device on", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.AVAS_ACCUMULATOR, 1));
  ticks(f, 5);
  await send(f, { type: "inventory_action", slot: 0, itemId: I.AVAS_ACCUMULATOR, widgetId: 3214, option: "Wear" });
  assert.equal(slot(f, "CAPE_SLOT").getId(), I.AVAS_ACCUMULATOR);
  ticks(f, 1);
  walk(f, 3);
  ticks(f, TURN - 1);
  assert.equal(slot(f, "AMMUNITION_SLOT").getId(), -1);
  ticks(f, 1);
  assert.equal(slot(f, "AMMUNITION_SLOT").getId(), obj("steel_arrow"));
});

test("a turn on a dying player finds nothing", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, { cape: I.AVAS_ACCUMULATOR });
  ticks(f, 1);
  const hitpoints = t.mock.method(f.p, "getHitpoints", () => 0);
  find(f);
  assert.equal(slot(f, "AMMUNITION_SLOT").getId(), -1);
  hitpoints.mock.restore();
  ticks(f, TURN);
  assert.equal(slot(f, "AMMUNITION_SLOT").getAmount(), 1, "control: the next turn finds");
});

const closeWindow = (f) => send(f, { type: "interface_close" });

test("a turn waits for an open window to close, and the next is counted from there: rsprox 243/923070, t14447", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, { cape: I.AVAS_ACCUMULATOR });
  const arrows = () => Math.max(0, slot(f, "AMMUNITION_SLOT").getAmount());
  ticks(f, 1);
  find(f);
  assert.equal(arrows(), 1);

  walk(f, 3);
  ticks(f, 340);
  f.p.getBank(0).open();
  assert.equal(f.p.hasBlockingInterface(), true, "the bank is open");
  ticks(f, 31);
  assert.equal(arrows(), 1, "nothing while it is");
  await closeWindow(f);
  ticks(f, 1);
  assert.equal(arrows(), 2, "found as it closes, 372 ticks after the last");

  walk(f, 3);
  ticks(f, TURN - 1);
  assert.equal(arrows(), 2);
  ticks(f, 1);
  assert.equal(arrows(), 3, "350 ticks after that");

  f.p.getBank(0).open();
  walk(f, 3);
  ticks(f, 100);
  await closeWindow(f);
  ticks(f, TURN - 101);
  assert.equal(arrows(), 3);
  ticks(f, 1);
  assert.equal(arrows(), 4, "a window closed before the turn doesn't move it");
});

test("a turn waits for a conversation, and for a delayed player", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, { cape: I.AVAS_ACCUMULATOR });
  const arrows = () => Math.max(0, slot(f, "AMMUNITION_SLOT").getAmount());
  ticks(f, 1);
  walk(f, 3);
  ticks(f, TURN - 1);
  await communeWorn(f);
  assert.equal(f.p.getDialogueManager().isActive(), true, "the chicken is speaking");
  ticks(f, 50);
  assert.equal(arrows(), 0);
  await closeWindow(f);
  ticks(f, 1);
  assert.equal(arrows(), 1, "found as the conversation ends");

  walk(f, 3);
  ticks(f, TURN - 1);
  f.p.delayFor(1);
  ticks(f, 1);
  assert.equal(arrows(), 1, "not while delayed");
  f.p.endDelay();
  ticks(f, 1);
  assert.equal(arrows(), 2);
});

test("a max cape's turn waits for the bank to close: rsprox 3329, ticks 1503-2209", async (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = actor(t, { cape: obj("skillcape_max_worn") });
  for (let tick = 1503; tick <= 2209; tick++) {
    if (tick === 1853 || tick === 2203) walk(f, 3);
    if (tick === 2197) f.p.getBank(0).open();
    if (tick === 2209) await closeWindow(f);
    ticks(f, 1);
    assert.equal(f.inv.getAmount(obj("steel_arrow")), tick < 1853 ? 0 : tick < 2209 ? 1 : 2, `tick ${tick}`);
  }
});

// --- Commune -------------------------------------------------------------------------------

const pending = (f) => core.MultiChatboxPrompt.getPending(f.p);
const answer = (f, option) => send(f, {
  type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option,
});
const continueChat = (f) => send(f, { type: "dialogue_continue", widgetId: f.p.getPacketSender().chatboxGroupId << 16, childIndex: -1 });
/** An option of the worn cape, by its number and, in a submenu, its entry's. */
const clickWorn = (f, buttonNum, subOpId) => send(f, {
  type: "widget_action", widgetId: (WORN_CAPE.groupId << 16) | WORN_CAPE.childId, ...WORN_CAPE, slot: -1, buttonNum, subOpId,
});
const communeWorn = (f) => clickWorn(f, 2);
const communeCarried = (f, id) => send(f, { type: "inventory_action", slot: f.inv.getSlotForItemId(id), itemId: id, widgetId: 3214, option: "Commune" });
const said = (f, text) => f.shown.some((line) => line.replace(/<br>|\n/g, " ") === text);

/** Commune's whole conversation, from its first box to the answer's. */
async function communing(f, open, { first, question, option, reply }) {
  f.shown.length = 0;
  await open(f);
  assert.ok(said(f, first), `the first box: ${f.shown.join(" | ")}`);
  await continueChat(f);
  assert.equal(pending(f)?.title, question);
  f.shown.length = 0;
  await answer(f, option);
  if (reply) {
    assert.ok(said(f, reply), `the answer's box: ${f.shown.join(" | ")}`);
    await continueChat(f);
  } else {
    assert.ok(!f.p.getDialogueManager().isActive(), "No says nothing more");
  }
  assert.ok(!pending(f) && !f.p.getDialogueManager().isActive(), "the chatbox is closed");
}

test("Commune stops and starts each device, and its answer has the recorded box, worn and carried", async (t) => {
  t.mock.method(Math, "random", () => 0);
  for (const name of ["anma_30_reward", "anma_50_reward", "avas_assembler", "avas_assembler_trouver", "avas_assembler_masori", "avas_assembler_masori_trouver",
    "skillcape_max_anma", "skillcape_max_assembler", "skillcape_max_assembler_trouver", "skillcape_max_assembler_masori", "skillcape_max_assembler_masori_trouver"]) {
    const id = obj(name);
    const f = actor(t, { cape: id });
    const arrows = () => Math.max(0, slot(f, "AMMUNITION_SLOT").getAmount());
    f.inv.setItem(0, new core.Item(id, 1));
    ticks(f, 1);

    await communing(f, communeWorn, { first: GATHERING, question: "Ask it to stop gathering junk?", option: NO });
    find(f);
    assert.equal(arrows(), 1, `${name}: No changes nothing`);

    await communing(f, communeWorn, { first: GATHERING, question: "Ask it to stop gathering junk?", option: YES, reply: STOPPED });
    find(f);
    assert.equal(arrows(), 1, `${name}: stopped from the worn tab`);

    await communing(f, (actor) => communeCarried(actor, id), { first: NOT_GATHERING, question: "Ask it to start gathering junk?", option: YES, reply: STARTED });
    find(f);
    assert.equal(arrows(), 2, `${name}: started again from the pack`);

    await communing(f, (actor) => communeCarried(actor, id), { first: GATHERING, question: "Ask it to stop gathering junk?", option: YES, reply: STOPPED });
    find(f);
    assert.equal(arrows(), 2, `${name}: and stopped from the pack`);
  }
});

test("Commune on the Ranging and Max capes ends with the recorded box too, worn and carried", async (t) => {
  const Capes = require("../plugins/items/skillcapes/Common.SkillCapes");
  const rangingWorn = (f) => clickWorn(f, 3);
  // The Max cape has it under Features: op 8 worn, op 6 carried (op 5 is Use).
  const maxWorn = (f) => clickWorn(f, 8, Capes.wornSubOptions(core.CacheDefinitions.getItem(obj("skillcape_max_worn")), 6).indexOf("Commune") + 1);
  const maxCarried = (f, id) => send(f, {
    type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, slot: f.inv.getSlotForItemId(id), itemId: id, buttonNum: 6,
    subOpId: core.CacheDefinitions.getItem(id).subops[3].indexOf("Commune") + 1,
  });
  for (const [cape, item, fromWorn, fromPack] of [
    ["skillcape_ranging", "skillcape_ranging", rangingWorn, communeCarried],
    ["skillcape_ranging_trimmed", "skillcape_ranging_trimmed", rangingWorn, communeCarried],
    ["skillcape_max_worn", "skillcape_max", maxWorn, maxCarried],
  ]) {
    const f = actor(t, { cape: obj(cape) });
    f.inv.setItem(0, new core.Item(obj(item), 1));
    const off = () => f.p.getAttribute("skillcapes:accumulator-junk-off") === true;
    await communing(f, fromWorn, { first: GATHERING, question: "Ask it to stop gathering junk?", option: NO });
    assert.equal(off(), false, cape);
    await communing(f, fromWorn, { first: GATHERING, question: "Ask it to stop gathering junk?", option: YES, reply: STOPPED });
    assert.equal(off(), true, cape);
    await communing(f, (actor) => fromPack(actor, obj(item)), { first: NOT_GATHERING, question: "Ask it to start gathering junk?", option: YES, reply: STARTED });
    assert.equal(off(), false, cape);
  }
});
