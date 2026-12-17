// Run after `yarn build`: node --test tests/rfd-skrach-hunt.test.cjs
// Freeing Skrach Uglogwee's jubbly hunt (Skrach.RecipeForDisaster.js) against the user's live recording
// RFD-SkrachUglogwee: the balloon toad (ticks 1478-1482), the bait and the bird (1527-1631), the bow rule and the
// cooked jubbly's eat prompt. Real engine: every plugin loaded, a real Player and Inventory.
// These replace quest-plugins' tests of the handlers this module took over.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const PROGRESS = "recipe-for-disaster:skrach-progress";
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2630, 2985);
  core.RegionManager.loadMapFiles(2630, 2990);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player(t, index, progress = 110) {
  const p = new Player(null);
  p.setIndex(index);
  p.setUsername(`skrachhunt${index}`);
  p.setLocation(new core.Location(2630, 2985, 0));
  t.mock.method(p, "getSession", () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(p, "isRegistered", () => true);
  t.mock.method(p.getInventory(), "refreshItems", () => p.getInventory());
  const rfd = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "recipe_for_disaster");
  rfd.setStage(p, 4);
  p.setAttribute(PROGRESS, progress);
  TaskManager.process();
  return p;
}
const give = (p, ...ids) => ids.forEach((id) => p.getInventory().add(new core.Item(id, 1)));
const ticks = (n) => { for (let i = 0; i < n; i++) TaskManager.process(); };

test("the balloon toad needs the swamp rock and wool, then takes four ticks and a load of gas", (t) => {
  const I = core.ItemIdentifiers;
  const p = player(t, 9371);
  const messages = [];
  t.mock.method(p, "sendMessage", (text) => messages.push(text));
  give(p, I.OGRE_BELLOWS_3_, I.BLOATED_TOAD);
  const slotOf = (id) => p.getInventory().getItems().findIndex((item) => item?.getId?.() === id);
  const combine = () => PM.emitItemOnItem({ player: p,
    usedItem: new core.Item(I.BLOATED_TOAD, 1), usedItemId: I.BLOATED_TOAD, usedItemSlot: slotOf(I.BLOATED_TOAD),
    usedWithItem: new core.Item(I.OGRE_BELLOWS_3_, 1), usedWithItemId: I.OGRE_BELLOWS_3_,
    usedWithItemSlot: slotOf(I.OGRE_BELLOWS_3_), handled: false });
  assert.equal(combine(), true);
  assert.match(messages.at(-1), /rock and a ball of wool/);
  assert.equal(p.getInventory().getAmount(I.BLOATED_TOAD), 1, "nothing is used without them");

  give(p, I.ROCK_3, I.BALL_OF_WOOL);
  t.mock.method(Math, "random", () => 0.99); // the wool stays (it goes 1 time in 15)
  assert.equal(combine(), true);
  ticks(3);
  assert.equal(p.getInventory().getAmount(I.BALLOON_TOAD), 0, "the toad is still inflating");
  ticks(1);
  assert.equal(p.getInventory().getAmount(I.BALLOON_TOAD), 1);
  assert.equal(p.getInventory().getAmount(I.BLOATED_TOAD), 0);
  assert.equal(p.getInventory().getAmount(I.OGRE_BELLOWS_2_), 1, "a load of gas lighter");
  assert.equal(p.getInventory().getAmount(I.ROCK_3), 0);
  assert.equal(p.getInventory().getAmount(I.BALL_OF_WOOL), 1);
  assert.equal(p.getAttribute(PROGRESS), 120);
});

test("the bait draws a jubbly that only an ogre bow with ogre arrows may shoot", (t) => {
  const I = core.ItemIdentifiers;
  const p = player(t, 9372);
  give(p, I.BALLOON_TOAD);
  t.mock.method(Math, "random", () => 0); // the first roll draws the bird
  const slot = p.getInventory().getItems().findIndex((item) => item?.getId?.() === I.BALLOON_TOAD);
  // The cache's Drop on the balloon toad (the click the client sends).
  PM.emitItemAction({ player: p, itemId: I.BALLOON_TOAD, item: p.getInventory().getItems()[slot], slot,
    clickType: 1, option: "Drop", interfaceId: core.Inventory.INTERFACE_ID, handled: false });
  assert.equal(p.getInventory().getAmount(I.BALLOON_TOAD), 0);
  assert.equal(p.getAttribute(PROGRESS), 130);
  const birds = () => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === core.NpcIdentifiers.JUBBLY_BIRD
    && npc.isRegistered());
  ticks(24 + 5);
  const bird = birds().at(-1);
  assert.ok(bird, "the jubbly comes down five ticks after the toad floats off");
  assert.equal(p.getAttribute(PROGRESS), 140);

  const equip = (weapon, arrows) => {
    const equipment = p.getEquipment();
    equipment.setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon ?? -1, weapon ? 1 : 0));
    equipment.setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(arrows ?? -1, arrows ? 100 : 0));
  };
  equip(I.OGRE_BOW, null);
  const refused = PM.emitCanAttackDecision(p, bird, "ranged");
  assert.equal(refused.allow, false, "no ogre arrows");
  assert.match(refused.message, /ogre bow and ogre arrows/);
  equip(I.MAGIC_SHORTBOW, I.OGRE_ARROW);
  assert.equal(PM.emitCanAttackDecision(p, bird, "ranged").allow, false, "not an ogre bow");
  equip(I.OGRE_BOW, I.OGRE_ARROW);
  assert.notEqual(PM.emitCanAttackDecision(p, bird, "ranged").allow, false, "the ogre bow with ogre arrows may shoot");
  core.World.getNpcs().remove?.(bird);
});

test("Eat on a cooked jubbly asks first, at any stage", (t) => {
  const p = player(t, 9373, 0);
  const request = { player: p, itemId: core.ItemIdentifiers.COOKED_JUBBLY, slot: 0, held: false, eat: () => { request.eaten = true; } };
  PM.emitCustomEvent("food:confirm", request);
  assert.equal(request.held, true);
  const pending = core.MultiChatboxPrompt.getPending(p);
  assert.ok(pending, "the Yes/No menu is up");
  assert.equal(request.eaten, undefined);
  const other = { player: p, itemId: core.ItemIdentifiers.COOKED_CHOMPY, slot: 0, held: false, eat() {} };
  PM.emitCustomEvent("food:confirm", other);
  assert.equal(other.held, false, "other food is not asked about");
});

test("a logout while the jubbly is on the spit gives the raw jubbly back", (t) => {
  const I = core.ItemIdentifiers;
  const p = player(t, 9374, 150);
  p.setLocation(new core.Location(2630, 2989, 0));
  give(p, I.RAW_JUBBLY);
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const object = MapObjects.get(6895, new core.Location(2630, 2990, 0), null);
  assert.ok(object, "Rantz's spit-roast (the multiloc)");
  assert.equal(PM.emitItemOnObject({ player: p, object, objectId: 6895, itemId: I.RAW_JUBBLY, itemSlot: 0,
    item: new core.Item(I.RAW_JUBBLY, 1), location: { x: 2630, y: 2990, z: 0 }, handled: false }), true);
  assert.equal(p.getInventory().getAmount(I.RAW_JUBBLY), 0, "on the spit");
  ticks(2);
  PM.emitPlayerLogout({ player: p, username: p.getUsername() });
  assert.equal(p.getInventory().getAmount(I.RAW_JUBBLY), 1);
  ticks(5);
  assert.equal(p.getInventory().getAmount(I.COOKED_JUBBLY), 0, "the roast does not finish after the logout");
  assert.equal(p.getInventory().getAmount(I.RAW_JUBBLY), 1);
});

test("Inspect again mid-rescue: Aris's own line, named and headed as the recording shows her", () => {
  // RFD-SkrachUglogwee ticks 88 and 1856: "Aris", head 4847. The Wiki's transcript names the speaker "Fortuneteller".
  // A second copy of the module on an api whose hooks do nothing, so nothing is registered twice.
  const skrach = require("../plugins/quests/quests/Skrach.RecipeForDisaster")(new Proxy({}, {
    get: (target, key) => key === "core" ? core : (target[key] ?? (() => {})),
  }), {});
  const steps = skrach.arisAgainSteps([{ player: "What should I do now to help Skrach?" },
    { type: "line", speaker: "Fortuneteller", text: "Skrach needs Jubbly chompy in order to be unfrozen." }]);
  assert.equal(steps[1].speaker, "Aris");
  assert.deepEqual(steps[1].speaker_ids, [4847]);
  assert.equal(steps[0].player, "What should I do now to help Skrach?");
});
