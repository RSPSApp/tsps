// Run after yarn build: node --test tests/cooking-stack-burn-room.test.cjs
// Raw karambwanji (Tai Bwo Wannai Trio) stack, so cooking one frees no slot. With a full inventory a burn used up
// the raw and the ashes were lost ("You couldn't hold all those items.", issue 773); the raw now goes back, as it
// already did for a success with no room.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Item } = require("../dist/game/model/Item");
const CookingCommon = require("../plugins/skills/cooking/Common.Cooking");
const Cooking = require("../plugins/skills/cooking/Cookers.Cooking");

const core = PluginManager.getCoreApi();
let burn = false;
let KARAMBWANJI, COOKED_KARAMBWANJI, ASHES;

before(async () => {
  await CachePipeline.initialize(process.cwd());
  KARAMBWANJI = core.CacheDefinitions.getObjId("tbwt_raw_karambwanji");
  COOKED_KARAMBWANJI = core.CacheDefinitions.getObjId("tbwt_quest_cooked_karambwanji");
  ASHES = core.CacheDefinitions.getObjId("ashes");
  CookingCommon.init({ core, emitCustomEvent(name, payload) {
    if (name === "cooking:burn") payload.burn = burn;
  } });
});

/** One cook of a 5-stack of raw karambwanji, with `free` slots left after the stack and the filler. */
function cook({ free, burnt }) {
  const player = new Player(null);
  player.getSession = () => ({ sendClientPacket() {}, write() {} });
  const messages = [];
  player.sendMessage = (message) => messages.push(message);
  player.getPacketSender().sendTypedMessage = (_type, message) => messages.push(message);
  player.getSkillManager().setMaxLevel(core.Skill.COOKING, 1, false).setCurrentLevel(core.Skill.COOKING, 1, false);
  const inventory = player.getInventory();
  inventory.resetItems();
  inventory.add(new Item(KARAMBWANJI, 5), false);
  while (inventory.getFreeSlots() > free) inventory.add(new Item(core.ItemIdentifiers.RAKE, 1), false);
  const cookable = Cooking._test.cookableFor(KARAMBWANJI);
  assert.ok(cookable, "raw karambwanji is a cookable");
  assert.ok(inventory.getItems().find((item) => item.getId() === KARAMBWANJI).getDefinition().isStackable(),
    "raw karambwanji stack (cache)");
  burn = burnt;
  const xp = player.getSkillManager().getExperience(core.Skill.COOKING);
  Cooking._test.cookOne(player, { cookable, objectId: -1, cooker: "fire", location: new core.Location(3222, 3218, 0) });
  return { inventory, messages, gained: player.getSkillManager().getExperience(core.Skill.COOKING) - xp };
}

test("a burn from a stack with a full inventory puts the raw back instead of losing the ashes", () => {
  const f = cook({ free: 0, burnt: true });
  assert.equal(f.inventory.getAmount(KARAMBWANJI), 5, "the raw is back on its stack");
  assert.equal(f.inventory.getAmount(ASHES), 0);
  assert.equal(f.inventory.getFreeSlots(), 0);
  assert.deepEqual(f.messages, [], "no burn line and no \"You couldn't hold all those items.\"");
  assert.equal(f.gained, 0);
});

test("with a free slot the same burn leaves ashes and the burn line", () => {
  const f = cook({ free: 1, burnt: true });
  assert.equal(f.inventory.getAmount(KARAMBWANJI), 4);
  assert.equal(f.inventory.getAmount(ASHES), 1);
  assert.deepEqual(f.messages, ["You accidentally burn the karambwanji to ashes."]);
});

test("a success from a stack with a full inventory still puts the raw back, as before", () => {
  const f = cook({ free: 0, burnt: false });
  assert.equal(f.inventory.getAmount(KARAMBWANJI), 5);
  assert.equal(f.inventory.getAmount(COOKED_KARAMBWANJI), 0);
  assert.deepEqual(f.messages, []);
  assert.equal(f.gained, 0);
});
