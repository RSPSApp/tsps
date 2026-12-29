// Run after `yarn build`: node --test tests/construction-garden-pieces.test.cjs
//
// The garden's magical pumpkin, Greenman statue and Annihilation exit portal, built through the real menu by a real
// player in their own house, and the pumpkin's candy.
// Recording 2856 (rev 230, ticks 1404 and 2330): the pumpkin waters in, sends the seeds line, takes one charge, gives 1
// Construction experience and stays in the inventory. Recording 3950 (rev 236): the Annihilation exit portal is built
// and removed (ticks 9454-9479), then the statue leaves the inventory at tick 9490, with human_poh_build and synth 938.
// Recording 245 (rev 229, ticks 41-475): the candy. Wiki (Greenman statue
// (Construction)): no experience, a hammer and a saw, and the statue comes back when it is removed.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, C, House, Instance, Data, Farming, NO_WATER, MENU;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
  Farming = require("../plugins/skills/farming/Data.Farming");
  ({ NO_WATER } = require("../plugins/skills/construction/GardenPlants.Construction"));
  MENU = require("../plugins/skills/construction/Ids.Construction").iface("poh_furniture_creation");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 1;
/** A player in building mode in a house with an empty `room`, carrying a piece's materials, `can` and `tools`. */
function builder(t, key, can, { room = "GARDEN", tools = [] } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`gardener${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  // A high level, so no level-up joins the build.
  for (const skill of [core.Skill.CONSTRUCTION, core.Skill.FARMING]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setExperiences(skill, 13034431, false).setCurrentLevel(skill, 99, false);
  }
  const save = Instance.createDefaultHouseSave();
  save.rooms[0][4][6] = { roomKey: room, rotation: 0, furniture: {} };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, true), true);
  const house = House.houseFor(player);
  assert.equal(house.buildingMode, true);

  const inventory = player.getInventory();
  for (const { itemId, amount } of Data.BUILDABLE_BY_KEY.get(key).materials) inventory.add(new core.Item(itemId, amount), false);
  if (can) inventory.add(new core.Item(Farming.itemId(can)), false);
  for (const id of tools) inventory.add(new core.Item(id), false);
  const sent = { animations: [], graphics: [], sounds: [], messages: [] };
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendSound", (id) => { sent.sounds.push(id); return sender; });
  t.mock.method(player, "sendMessage", (text) => { sent.messages.push(text); });
  t.mock.method(sender, "sendTypedMessage", (_type, text) => { sent.messages.push(text); return sender; });
  t.mock.method(player, "performAnimation", (animation) => { sent.animations.push(animation.getId()); });
  t.mock.method(player, "performGraphic", (graphic) => { sent.graphics.push(graphic.getId()); });
  return { player, house, inventory, sent };
}

const buildOption = (id) => (core.ObjectDefinition.forId(id).getInteractions() ?? []).indexOf("Build") + 1;

/** The loc that offers Build for an empty `hotspotKey` (the starting garden's centrepiece holds the exit portal): its id and tile. */
function spaceIn(house, hotspotKey) {
  const { baseX, baseY } = house.allocation;
  for (const id of Data.HOTSPOT_BY_KEY.get(hotspotKey).objectIds.filter(buildOption)) {
    for (let x = baseX; x < baseX + 104; x++) {
      for (let y = baseY; y < baseY + 104; y++) {
        for (const z of [0, 1]) {
          const target = house.getFurnitureTarget({ x, y, z }, id);
          if (target?.hotspotKey === hotspotKey && !house.getFurnitureAtTarget(target)) return { id, x, y, z };
        }
      }
    }
  }
  return assert.fail(`the garden has a ${hotspotKey}`);
}

/** Clicks Build on `hotspotKey`'s space in the garden and picks `key` from the menu that opens. */
function build({ player, house }, hotspotKey, key) {
  const { id, x, y, z } = spaceIn(house, hotspotKey);
  const object = new core.GameObject(id, new core.Location(x, y, z), 10, 0, player.getPrivateArea());
  PM.emitObjectInteraction({ player, object, definition: object.getDefinition(), objectId: id, clickType: buildOption(id), location: { x, y, z }, handled: false });
  const slot = Data.HOTSPOT_BY_KEY.get(hotspotKey).buildables.indexOf(key) + 1;
  const pick = { player, groupId: MENU, childId: 2, slot, action: slot, buttonId: (MENU << 16) | 2, handled: false };
  PM.emitInterfaceActionClick(pick);
  assert.equal(pick.handled, true, "the menu takes the pick");
}

/** The tile a built loc stands on. */
function pieceAt(house, id) {
  const { baseX, baseY } = house.allocation;
  for (let x = baseX; x < baseX + 104; x++) {
    for (let y = baseY; y < baseY + 104; y++) for (const z of [0, 1]) if (house.getFurnitureAt({ x, y, z }, id, 10)) return { x, y, z };
  }
  return assert.fail(`the garden has loc ${id}`);
}

/** Clicks Remove on a piece; returns its prompt's Yes. */
function remove(t, { player, house }, id, location) {
  let yes;
  t.mock.method(require("../plugins/skills/construction/Core.Construction").api, "sendMultiChatboxPrompt",
    (_player, question, _yes, onYes) => { assert.equal(question, "Really remove it?"); yes = onYes; });
  assert.equal(House.removeFurniturePrompt(player, house, location, id, 10), true);
  return yes;
}

const held = (inventory) => inventory.getItems().filter((item) => item?.getId() > 0).map((item) => item.getId());
const xp = (player, skill) => player.getSkillManager().getExperience(skill);
/** The locs drawn on a space, without the starting garden's exit portal. */
const drawn = (house, hotspotKey) => [...new Set(house.furnitureEntries().filter(({ furniture }) => furniture.hotspotKey === hotspotKey && furniture.buildableKey !== "EXIT_PORTAL")
  .map((entry) => house.furnitureObjectId(entry.room, entry.furniture)))].map((id) => [...C.getLocNames()].find(([loc]) => loc === id)?.[1]);
const tools = () => [core.ItemIdentifiers.HAMMER, core.ItemIdentifiers.SAW];

for (const [room, hotspot, loc] of [
  ["GARDEN", "BIG_PLANT_1", "hw20_poh_pumpkin_build2"],
  ["GARDEN", "BIG_PLANT_2", "hw20_poh_pumpkin_build3"],
  ["FORMAL_GARDEN", "FORMAL_BIG_PLANT", "hw20_poh_pumpkin_small"],
  ["FORMAL_GARDEN", "FORMAL_BIG_PLANT_2", "hw20_poh_pumpkin_small"],
]) {
  test(`the pumpkin on ${hotspot} waters in as ${loc}, for 1 experience, and is kept`, (t) => {
    const f = builder(t, "PUMPKIN", "Watering can(8)", { room });
    const before = [xp(f.player, core.Skill.CONSTRUCTION), xp(f.player, core.Skill.FARMING)];
    build(f, hotspot, "PUMPKIN");
    assert.deepEqual(f.sent.messages, ["You take some seeds from the pumpkin and plant it in the ground. It grows fast and the produce is sweet!"]);
    assert.deepEqual(drawn(f.house, hotspot), [loc]);
    assert.deepEqual([xp(f.player, core.Skill.CONSTRUCTION) - before[0], xp(f.player, core.Skill.FARMING) - before[1]], [1, 0]);
    assert.deepEqual(f.sent.animations, [C.getSeqId("farming_watering")]);
    assert.deepEqual(f.sent.sounds, [2446]);
    assert.deepEqual(held(f.inventory), [C.getObjId("hw20_poh_pumpkin"), Farming.itemId("Watering can(7)")]);
  });
}

test("the pumpkin is refused with an empty watering can", (t) => {
  const f = builder(t, "PUMPKIN", "Watering can", { tools: tools() });
  build(f, "BIG_PLANT_1", "PUMPKIN");
  assert.deepEqual(f.sent.messages, [NO_WATER]);
  assert.deepEqual(drawn(f.house, "BIG_PLANT_1"), []);
});

for (const [room, hotspot, loc] of [
  ["GARDEN", "CENTERPIECE", "poh_greenman_statue_rot0"],
  ["GARDEN", "BIG_PLANT_1", "poh_greenman_statue_rot2"],
  ["GARDEN", "BIG_PLANT_2", "poh_greenman_statue_rot3"],
  ["FORMAL_GARDEN", "FORMAL_GARDEN_CENTERPIECE", "poh_greenman_statue_rot0"],
]) {
  test(`the Greenman statue on ${hotspot} is hammered in as ${loc}, and comes back when removed`, (t) => {
    const f = builder(t, "GREENMAN_STATUE", null, { room, tools: tools() });
    const before = xp(f.player, core.Skill.CONSTRUCTION);
    build(f, hotspot, "GREENMAN_STATUE");
    assert.deepEqual(f.sent.messages, []);
    assert.deepEqual(drawn(f.house, hotspot), [loc]);
    assert.equal(xp(f.player, core.Skill.CONSTRUCTION), before);
    assert.deepEqual(f.sent.animations, [C.getSeqId("human_poh_build")]);
    assert.deepEqual(f.sent.sounds, [938]);
    assert.deepEqual(held(f.inventory), tools());

    const id = C.getLocId(loc);
    const yes = remove(t, f, id, pieceAt(f.house, id));
    // A full inventory leaves the statue standing.
    f.inventory.add(new core.Item(core.ItemIdentifiers.LOBSTER, f.inventory.getFreeSlots()), false);
    yes();
    assert.deepEqual(f.sent.messages, ["You don't have enough inventory space."]);
    assert.deepEqual(drawn(f.house, hotspot), [loc]);
    f.inventory.delete(core.ItemIdentifiers.LOBSTER, 2);
    yes();
    yes();
    assert.deepEqual(drawn(f.house, hotspot), []);
    assert.equal(f.inventory.getAmount(C.getObjId("greenman_statue")), 1, "one statue back, once");
  });
}

test("the Greenman statue needs a hammer and a saw", (t) => {
  const f = builder(t, "GREENMAN_STATUE", "Watering can(8)");
  build(f, "BIG_PLANT_1", "GREENMAN_STATUE");
  assert.deepEqual(f.sent.messages, ["You need a saw and a hammer in order to make furniture."]);
  assert.deepEqual(drawn(f.house, "BIG_PLANT_1"), []);
});

// Recordings 2822 (rev 230) and 1579 (rev 225) show the first style's loc for the garden's first space and the formal garden.
test("a beehive is drawn as its space's loc", (t) => {
  for (const [room, hotspot, loc] of [["GARDEN", "BIG_PLANT_1", "rot2"], ["GARDEN", "BIG_PLANT_2", "rot3"], ["FORMAL_GARDEN", "FORMAL_BIG_PLANT_2", "small"]]) {
    for (const style of [1, 2]) {
      const f = builder(t, `BEEHIVE_STYLE_${style}`, null, { room, tools: tools() });
      build(f, hotspot, `BEEHIVE_STYLE_${style}`);
      assert.deepEqual(drawn(f.house, hotspot), [`forestry_poh_beehive0${style}_${loc}`]);
    }
  }
});

test("Take-candy hands over a candy a tick later, one at a time, and needs a free slot", (t) => {
  const f = builder(t, "PUMPKIN", "Watering can(8)");
  build(f, "BIG_PLANT_1", "PUMPKIN");
  core.TaskManager.process();
  core.TaskManager.process();
  const id = C.getLocId("hw20_poh_pumpkin_build2");
  const location = pieceAt(f.house, id);
  const object = new core.GameObject(id, new core.Location(location.x, location.y, location.z), 10, 0, f.player.getPrivateArea());
  const take = () => PM.emitObjectInteraction({ player: f.player, object, definition: object.getDefinition(), objectId: id, clickType: 1, location, handled: false });
  const candies = () => held(f.inventory).filter((item) => /candy$/.test(C.getItem(item).name)).length;
  for (const list of Object.values(f.sent)) list.length = 0;
  take();
  take();
  assert.deepEqual(f.sent, { animations: [C.getSeqId("human_pickuptable")], graphics: [], sounds: [2581], messages: [] });
  assert.equal(candies(), 0);
  core.TaskManager.process();
  assert.deepEqual(f.sent.messages, ["You grab a candy from the pumpkin."]);
  assert.equal(candies(), 1);
  f.inventory.add(new core.Item(core.ItemIdentifiers.LOBSTER, f.inventory.getFreeSlots()), false);
  t.mock.method(core.World, "getProcessCycle", () => 1e9);
  take();
  assert.equal(f.sent.messages.at(-1), "You don't have space for any candy.");
  assert.equal(f.sent.animations.length, 1);
});

// Wiki (Pumpkin (Construction)): 15% each of six colours, 9.8% green, 0.1% white and 0.1% black.
test("the candies' chances are the Wiki's", () => {
  const { rollCandy } = require("../plugins/skills/construction/Pumpkin.Construction");
  const count = {};
  for (let i = 0; i < 1000; i++) {
    const name = C.getItem(rollCandy(() => (i + 0.5) / 1000)).name;
    count[name] = (count[name] ?? 0) + 1;
  }
  assert.deepEqual(count, { "Brown candy": 150, "Red candy": 150, "Blue candy": 150, "Pink candy": 150, "Purple candy": 150,
    "Orange candy": 150, "Green candy": 98, "White candy": 1, "Black candy": 1 });
});

// A piece that cost nothing gives nothing back, by how it was built and not by the mode it is removed in.
const STATUE = () => C.getObjId("greenman_statue");
const LOC = "poh_greenman_statue_rot2";
function creativeStatue(t, { room = "GARDEN", hotspot = "BIG_PLANT_1" } = {}) {
  const f = builder(t, "GREENMAN_STATUE", null, { room });
  f.inventory.delete(STATUE(), 1); // no statue, no tools: nothing to spend
  f.player.setAttribute("construction:creative", true);
  build(f, hotspot, "GREENMAN_STATUE");
  assert.deepEqual(drawn(f.house, hotspot), [LOC]);
  assert.deepEqual(held(f.inventory), [], "building in creative mode took nothing");
  return f;
}

for (const [built, removed] of [["creative", "creative"], ["creative", "normal"]]) {
  test(`a statue built in creative mode gives nothing back when removed in ${removed} mode`, (t) => {
    const f = creativeStatue(t);
    f.player.setAttribute("construction:creative", removed === "creative");
    const id = C.getLocId(LOC);
    remove(t, f, id, pieceAt(f.house, id))();
    assert.deepEqual(drawn(f.house, "BIG_PLANT_1"), []);
    assert.equal(f.inventory.getAmount(STATUE()), 0, "nothing for a piece that cost nothing");
  });
}

test("a statue built in creative mode still gives nothing after a relog", (t) => {
  const f = creativeStatue(t);
  f.player.setAttribute("construction:creative", false);
  f.player.setAttribute("construction:house", JSON.parse(JSON.stringify(f.house.save)));
  House.releaseHouse(f.player, true);
  assert.equal(House.enterHouse(f.player, true), true);
  const house = House.houseFor(f.player);
  const id = C.getLocId(LOC);
  remove(t, { player: f.player, house }, id, pieceAt(house, id))();
  assert.equal(f.inventory.getAmount(STATUE()), 0);
});

test("a statue built normally comes back when removed in creative mode, and one built again after a creative one does too", (t) => {
  const f = builder(t, "GREENMAN_STATUE", null, { tools: tools() });
  build(f, "BIG_PLANT_1", "GREENMAN_STATUE");
  f.player.setAttribute("construction:creative", true);
  const id = C.getLocId(LOC);
  remove(t, f, id, pieceAt(f.house, id))();
  assert.equal(f.inventory.getAmount(STATUE()), 1, "it cost one, it gives one");
  // Creative again on the same space, removed, then built normally: the first one's mark is not carried over.
  f.inventory.delete(STATUE(), 1);
  build(f, "BIG_PLANT_1", "GREENMAN_STATUE");
  remove(t, f, id, pieceAt(f.house, id))();
  assert.equal(f.inventory.getAmount(STATUE()), 0, "creative build, creative removal: nothing");
  f.player.setAttribute("construction:creative", false);
  f.inventory.add(new core.Item(STATUE(), 1), false);
  for (const tool of tools()) f.inventory.add(new core.Item(tool), false);
  build(f, "BIG_PLANT_1", "GREENMAN_STATUE");
  remove(t, f, id, pieceAt(f.house, id))();
  assert.equal(f.inventory.getAmount(STATUE()), 1, "a normal build over the free one's space gives one back");
});

// The Annihilation exit portal: cache furniture row 9654, loc poh_exit_portal_wilderness 60789.
// Wiki: Exit portal, Annihilation exit portal blueprints, Garden. Recording 3950 (rev 236, world 367):
// the garden menu lists row 9654 last (tick 9454); the pick plays human_poh_build and takes the bars
// and blueprints (tick 9457); loc 60789 stands there (tick 9458); Remove asks "Really remove it?"
// (tick 9475) and leaves the space empty with no blueprints returned (tick 9479). One live house load
// also places the loc (rsprox.com 5b9207d6c0634e9f9c5525b89a48e311 tick 23, rev 242, world 330).
const ANNIHILATION_PORTAL = "ANNIHILATION_EXIT_PORTAL";
const WILDERNESS_PORTAL = () => C.getLocId("poh_exit_portal_wilderness");
const BLUEPRINTS = () => C.getObjId("poh_exit_portal_wilderness_theme");
const IRON_BAR = () => C.getObjId("iron_bar");

test("both centrepieces offer the Annihilation exit portal after the Greenman statue", () => {
  for (const hotspot of ["CENTERPIECE", "FORMAL_GARDEN_CENTERPIECE"]) {
    const keys = House.hotspotChoices(hotspot).map((piece) => piece.key);
    assert.equal(keys.at(-1), ANNIHILATION_PORTAL, hotspot);
    assert.equal(keys.at(-2), "GREENMAN_STATUE", hotspot);
  }
  const piece = Data.BUILDABLE_BY_KEY.get(ANNIHILATION_PORTAL);
  assert.equal(piece.menuRowId, 9654);
  assert.equal(piece.name, "Exit portal (Annihilation unlock)");
  assert.equal(piece.level, 1);
  assert.equal(piece.experience, 100);
  assert.deepEqual(piece.objectIds, [WILDERNESS_PORTAL()]);
  assert.deepEqual(piece.materials, [{ itemId: IRON_BAR(), amount: 10 }, { itemId: BLUEPRINTS(), amount: 1 }]);
});

for (const [room, hotspot] of [["GARDEN", "CENTERPIECE"], ["FORMAL_GARDEN", "FORMAL_GARDEN_CENTERPIECE"]]) {
  test(`the Annihilation exit portal builds on an empty ${hotspot}, and Enter leaves the house`, (t) => {
    const f = builder(t, ANNIHILATION_PORTAL, null, { room, tools: tools() });
    const before = xp(f.player, core.Skill.CONSTRUCTION);
    build(f, hotspot, ANNIHILATION_PORTAL);
    assert.deepEqual(f.sent.messages, []);
    assert.equal(xp(f.player, core.Skill.CONSTRUCTION) - before, 100);
    assert.deepEqual(f.sent.animations, [C.getSeqId("human_poh_build")]);
    assert.equal(f.inventory.getAmount(IRON_BAR()), 0);
    assert.equal(f.inventory.getAmount(BLUEPRINTS()), 0, "the blueprints are used up");
    const id = WILDERNESS_PORTAL();
    const location = pieceAt(f.house, id);
    const object = new core.GameObject(id, new core.Location(location.x, location.y, location.z), 10, 0, f.player.getPrivateArea());
    const click = (clickType) => PM.emitObjectInteraction({
      player: f.player, object, definition: object.getDefinition(), objectId: id, clickType, location, handled: false,
    });
    click(2);
    assert.equal(f.house.save.locked, true, "Lock works on the Annihilation portal");
    click(2);
    assert.equal(f.house.save.locked, false);
    click(3);
    assert.equal(f.sent.messages.at(-1), "You are not currently advertising your house.");
    click(1);
    assert.equal(House.houseFor(f.player), null, "Enter leaves the house");
  });
}

test("the Annihilation exit portal needs the blueprints, and cannot replace a portal that is still there", (t) => {
  const f = builder(t, ANNIHILATION_PORTAL, null, { tools: tools() });
  f.inventory.delete(BLUEPRINTS(), 1);
  build(f, "CENTERPIECE", ANNIHILATION_PORTAL);
  assert.equal(f.house.furnitureEntries().some(({ furniture }) => furniture.buildableKey === ANNIHILATION_PORTAL), false);
  f.inventory.add(new core.Item(BLUEPRINTS(), 1), false);
  const occupied = pieceAt(f.house, C.getLocId("poh_exit_portal"));
  const standing = f.house.getFurnitureAt(occupied, C.getLocId("poh_exit_portal"), 10);
  const target = { position: f.house.getRoomPositionAt(occupied), hotspotKey: standing.hotspotKey, localX: standing.localX, localY: standing.localY, type: standing.type };
  assert.equal(f.house.getFurnitureAtTarget(target)?.buildableKey, "EXIT_PORTAL");
  assert.equal(
    House.getBuildMaterials(f.player, f.house, target, Data.BUILDABLE_BY_KEY.get(ANNIHILATION_PORTAL)),
    "That can only be built if the hotspot is empty.",
  );
});

test("the last exit portal cannot be removed when it is the Annihilation one", (t) => {
  const f = builder(t, ANNIHILATION_PORTAL, null, { tools: tools() });
  build(f, "CENTERPIECE", ANNIHILATION_PORTAL);
  const regular = C.getLocId("poh_exit_portal");
  const regularAt = pieceAt(f.house, regular);
  remove(t, f, regular, regularAt)();
  assert.equal(f.house.getExitPortalCount(), 1);
  const id = WILDERNESS_PORTAL();
  const location = pieceAt(f.house, id);
  assert.deepEqual(f.house.canRemoveFurniture(location, id, 10), { messageBox: "Your house must have at least one exit portal." });
  assert.deepEqual(f.house.canRemoveRoom(f.house.getRoomPositionAt(location)), { messageBox: "Your house must have at least one exit portal." });
});
