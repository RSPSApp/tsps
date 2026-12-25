// Run after `yarn build`: node --test tests/construction-garden-themes.test.cjs
//
// The superior garden's themes, topiary bush and natural teleports, built through the real menu by a real player in
// their own house.
// Wiki (Theme space): "A watering can with at least 1 dose is required", and no other tool; Zen 474 experience in
// Construction and Farming, Otherworldly 316 and Volcanic 4,464 in Construction. Recording 2884 (rev 230): the Zen theme
// (tick 7435), the Otherworldly theme (8336) and the topiary bush (9928) give that experience, take one charge from the
// can and play human_poh_build with synth 938, not the watering. So do recording 2879's (rev 230) fairy ring (4736, 535
// Construction) and spirit tree (8194, 350 in each), and 1851's (rev 227) tree and ring. No recording builds Volcanic.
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
/** A player in building mode in a house with an empty superior garden, carrying a piece's materials and `can`. */
function builder(t, key, can) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`themer${nextIndex++}`);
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
  save.rooms[0][4][6] = { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: {} };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, true), true);
  const house = House.houseFor(player);
  assert.equal(house.buildingMode, true);

  const inventory = player.getInventory();
  for (const { itemId, amount } of Data.BUILDABLE_BY_KEY.get(key).materials) inventory.add(new core.Item(itemId, amount), false);
  inventory.add(new core.Item(Farming.itemId(can)), false);
  const sent = { animations: [], graphics: [], sounds: [], messages: [] };
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendSound", (id) => { sent.sounds.push(id); return sender; });
  t.mock.method(player, "sendMessage", (text) => { sent.messages.push(text); });
  t.mock.method(player, "performAnimation", (animation) => { sent.animations.push(animation.getId()); });
  t.mock.method(player, "performGraphic", (graphic) => { sent.graphics.push(graphic.getId()); });
  return { player, house, inventory, sent };
}

const buildOption = (id) => (core.ObjectDefinition.forId(id).getInteractions() ?? []).indexOf("Build") + 1;

/** The loc that offers Build for `hotspotKey` as it stands in the garden: its id and tile. */
function spaceIn(house, hotspotKey) {
  const { baseX, baseY } = house.allocation;
  for (const id of Data.HOTSPOT_BY_KEY.get(hotspotKey).objectIds.filter(buildOption)) {
    for (let x = baseX; x < baseX + 104; x++) {
      for (let y = baseY; y < baseY + 104; y++) {
        for (const z of [0, 1]) if (house.getFurnitureTarget({ x, y, z }, id)?.hotspotKey === hotspotKey) return { id, x, y, z };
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

const builtIn = (house) => [...new Set(house.furnitureEntries().filter((entry) => entry.room.roomKey === "SUPERIOR_GARDEN").map((entry) => entry.furniture.buildableKey))];
const xp = (player, skill) => player.getSkillManager().getExperience(skill);

for (const [hotspot, key, construction, farming] of [
  ["THEME_SPACE", "ZEN_THEME", 474, 474],
  ["THEME_SPACE", "OTHERWORLDLY_THEME", 316, 0],
  ["THEME_SPACE", "VOLCANIC_THEME", 4464, 0],
  ["TOPIARY_SPACE", "TOPIARY_BUSH", 141, 141],
  ["TELEPORT_SPACE", "SPIRIT_TREE", 350, 350],
  ["TELEPORT_SPACE", "FAIRY_RING", 535, 0],
  ["TELEPORT_SPACE", "SPIRIT_TREE_AND_FAIRY_RING", 885, 885],
]) {
  test(`${key} takes a watering can alone and one charge: ${construction} Construction, ${farming} Farming, hammered in`, (t) => {
    const f = builder(t, key, "Watering can(8)");
    const before = [xp(f.player, core.Skill.CONSTRUCTION), xp(f.player, core.Skill.FARMING)];
    build(f, hotspot, key);
    assert.deepEqual(f.sent.messages, []);
    assert.deepEqual(builtIn(f.house), [key]);
    assert.deepEqual([xp(f.player, core.Skill.CONSTRUCTION) - before[0], xp(f.player, core.Skill.FARMING) - before[1]], [construction, farming]);
    assert.deepEqual(f.sent.animations, [C.getSeqId("human_poh_build")]);
    assert.deepEqual(f.sent.sounds, [938]);
    assert.deepEqual(f.sent.graphics, []);
    assert.deepEqual(f.inventory.getItems().filter((item) => item?.getId() > 0).map((item) => item.getId()),
      [Farming.itemId("Watering can(7)")], "the materials and one charge go");
  });

  test(`${key} is refused with an empty watering can`, (t) => {
    const f = builder(t, key, "Watering can");
    for (const id of [core.ItemIdentifiers.HAMMER, core.ItemIdentifiers.SAW]) f.inventory.add(new core.Item(id), false);
    build(f, hotspot, key);
    assert.deepEqual(f.sent.messages, [NO_WATER]);
    assert.deepEqual(builtIn(f.house), []);
  });
}

// Wiki (Menagerie, and each habitat's page). No recording builds one.
test("the menagerie habitats give the Wiki's experience", () => {
  assert.deepEqual(["GRASSLAND_HABITAT", "FOREST_HABITAT", "DESERT_HABITAT", "POLAR_HABITAT", "VOLCANIC_HABITAT"]
    .map((key) => Data.BUILDABLE_BY_KEY.get(key).experience), [37, 51, 181, 271, 46]);
});
