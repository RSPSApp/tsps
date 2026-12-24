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
  core.RegionManager.loadMapFiles(2754, 3080);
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
  equip(I.OGRE_BOW, I.RUNE_BRUTAL);
  assert.equal(PM.emitCanAttackDecision(p, bird, "ranged").allow, false, "brutal arrows need the comp ogre bow");
  equip(I.COMP_OGRE_BOW, I.RUNE_BRUTAL);
  assert.notEqual(PM.emitCanAttackDecision(p, bird, "ranged").allow, false, "brutal arrows with the comp ogre bow (Wiki)");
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
  // RFD-SkrachUglogwee ticks 88 and 1856: "Aris", head 4847. The export names her Aris (osrsreboxed-db#214), and
  // 11890 among her ids is the form tsps draws for live's head 4847 (FROZEN_ARIS in RecipeForDisaster.Quest.js).
  const dialogues = require("../data/definitions/npc-dialogues.json");
  const [ask, aris] = dialogues["Recipe for Disaster/Freeing Skrach Uglogwee"].variants["starting-off-inspecting-skrach-uglogwee-again"];
  assert.deepEqual(ask, { player: "What should I do now to help Skrach?" });
  assert.equal(aris.speaker, "Aris");
  assert.ok(aris.speaker_ids.includes(11890), JSON.stringify(aris.speaker_ids));
  assert.match(aris.text, /^Skrach needs Jubbly chompy in order to be unfrozen/);
});

// ---- Review of f6fb17b3e: saves at 90, the holds, the boat trips and the boat scene -------------------------------

const BEACH = [2760, 3080];
const onBeach = (t, index, progress) => {
  const p = player(t, index, progress);
  p.setLocation(new core.Location(BEACH[0], BEACH[1], 0));
  return p;
};
const xy = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const sceneBoat = (p) => [...core.World.getNpcs()].find((npc) => npc?.getId?.() === core.NpcIdentifiers.OGRE_BOAT_2 && npc.getOwner?.() === p);
const cooked = (p) => PM.emitCustomEvent("cooking:success", { player: p, itemId: core.ItemIdentifiers.COOKED_CHOMPY });

test("a save left at 90 (made during the boat's lead-in) plays the boat again from a cooked chompy", (t) => {
  const p = onBeach(t, 9375, 90);
  cooked(p);
  ticks(30);
  assert.equal(p.getAttribute(PROGRESS), 100);
  assert.equal(p.getMovementQueue().isMovementBlocked?.() ?? false, true, "Bugs's last line still holds the player");
  p.getPacketSender().sendInterfaceRemoval(true);
  assert.equal(p.getMovementQueue().isMovementBlocked?.() ?? false, false, "closing the box any way releases");
});

test("main's old 'chompy cooked' saves read as the boat having come", (t) => {
  const p = player(t, 9376, 0);
  p.setAttribute("recipe-for-disaster:skrach-stage", 80);
  p.setAttribute("recipe-for-disaster:skrach-state", 1 | 2 | 4 | 16);
  p.setAttribute(PROGRESS, 0);
  // Read back through the varbit the quest sends: 1904 is 100 and 1908 (the boat) is on.
  const sent = new Map();
  t.mock.method(p.getPacketSender(), "sendVarbit", function (id, value) { sent.set(id, value); return this; });
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
  assert.equal(sent.get(1904), 100);
  assert.equal(sent.get(1908), 1);
});

test("the boat scene: 90 at +2, 100 at +20 (ticks 1011-1031), once only, and a logout in the lead-in still brings it", (t) => {
  const p = onBeach(t, 9377, 80);
  let commotions = 0;
  const ps = p.getPacketSender();
  const jingle = ps.sendJingle.bind(ps);
  t.mock.method(ps, "sendJingle", (id, delay) => { if (id === 115) commotions++; return jingle(id, delay); });
  cooked(p);
  ticks(1);
  assert.equal(p.getAttribute(PROGRESS), 80);
  cooked(p); // a second chompy during the lead-in
  ticks(1);
  assert.equal(p.getAttribute(PROGRESS), 90);
  ticks(17);
  assert.equal(p.getAttribute(PROGRESS), 90, "still on the way");
  ticks(1);
  assert.equal(p.getAttribute(PROGRESS), 100);
  ticks(10);
  assert.equal(commotions, 1, "the scene ran once");

  const q = onBeach(t, 9378, 80);
  cooked(q);
  ticks(1);
  PM.emitPlayerLogout({ player: q, username: q.getUsername() });
  assert.equal(q.getAttribute(PROGRESS), 100);
});

test("Fycie and Bugs swim the boat in: teleports without the jump flag, to 16 rounds of the swimming sound", (t) => {
  const p = onBeach(t, 9381, 80);
  const sounds = [];
  t.mock.method(p.getPacketSender(), "sendSoundEffect", function (...args) { sounds.push(args); return this; });
  cooked(p);
  ticks(4);
  const boat = sceneBoat(p);
  assert.ok(boat, "the boat out at sea (tick 1015)");
  assert.deepEqual(xy(boat), [2744, 3084]);
  // The boat's own two steps east (ticks 1016-1017) are the movement queue's, which no World tick runs here.
  const moves = [];
  for (let at = 1016; at <= 1030; at++) {
    const from = xy(boat);
    boat.resetUpdating();
    ticks(1);
    if (String(xy(boat)) === String(from)) continue;
    moves.push([at, ...xy(boat)]);
    // With the jump flag, or as a plain moveTo, clients snap it there instead of swimming it over (#8310).
    assert.equal(boat.isTelejumping(), true, `tick ${at}: it stays in view`);
    assert.equal(boat.isTeleportingWithoutJump(), true, `tick ${at}: no jump flag`);
  }
  assert.deepEqual(moves, [[1021, 2748, 3084], [1023, 2750, 3084], [1025, 2752, 3084], [1027, 2754, 3082], [1029, 2754, 3080]]);
  assert.deepEqual(sounds.filter(([id]) => id === 998), [[998, 16, 0, 255]]);
  ticks(1); // 1031, Bugs's line
  const back = [];
  for (let at = 1031; at <= 1035; at++) {
    if (at > 1031) ticks(1);
    // NPCs move after the tick's tasks, as in World.process.
    boat.setNeedsPlacement(false);
    boat.getMovementQueue().process();
    back.push([at, ...xy(boat)]);
  }
  assert.deepEqual(back, [[1031, 2754, 3080], [1032, 2753, 3080], [1033, 2752, 3080], [1034, 2751, 3081], [1035, 2750, 3082]], "along the shore, then out to sea, over the beach's collision");
  ticks(12);
});

test("the axe's box holds the player until it is gone, however it closes", (t) => {
  const I = core.ItemIdentifiers;
  const p = player(t, 9379, 50);
  p.setLocation(new core.Location(2653, 2964, 0));
  give(p, I.BRONZE_AXE);
  const tree = new core.GameObject(12549, new core.Location(2653, 2963, 0), 10, 0, null);
  const useAxe = () => PM.emitItemOnObject({ player: p, object: tree, objectId: 12549, itemId: I.BRONZE_AXE, itemSlot: 0,
    item: new core.Item(I.BRONZE_AXE, 1), location: { x: 2653, y: 2963, z: 0 }, handled: false });
  assert.equal(useAxe(), true);
  ticks(4);
  assert.equal(p.getAttribute(PROGRESS), 60);
  assert.equal(p.getMovementQueue().isMovementBlocked(), true, "held while the box is up, as live (ticks 692-698)");
  p.getPacketSender().sendInterfaceRemoval(true); // what a drop does
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  assert.equal(useAxe(), true);
  ticks(4);
  assert.equal(p.getAttribute(PROGRESS), 70, "the next axe use hollows the boat");
  PM.emitPlayerLogout({ player: p, username: p.getUsername() });
  assert.equal(p.getMovementQueue().isMovementBlocked(), false, "a logout releases too");
});

test("the paid ogre boat: two chompies to Karamja, two herbs back, as ship journeys with the arrival message", (t) => {
  const I = core.ItemIdentifiers;
  const cond = (p, npcId, stepId, text) => PM.emitNpcDialogueCondition({ player: p, npcId, stepId, text, pages: ["Ogre boat"] });
  const act = (p, npcId, stepId, text) => PM.emitCustomEvent("npc-dialogue:action", { player: p, startedOn: p.getLocation().clone(), npcId, stepId, text, handled: false });

  const p = player(t, 9380, 100);
  p.setLocation(new core.Location(2652, 2966, 0));
  const messages = [];
  t.mock.method(p, "sendMessage", (text) => messages.push(text));
  give(p, I.RAW_CHOMPY, I.RAW_CHOMPY, I.RAW_CHOMPY);
  assert.equal(cond(p, 6260, "n8xiFU", "If the player does not have two chompies:"), false);
  assert.equal(cond(p, 6260, "7ke2SD", "If the player has sufficient payment:"), true);
  act(p, 6260, "f2OXgM");
  assert.equal(p.getInventory().getAmount(I.RAW_CHOMPY), 1, "two taken");
  ticks(14);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2758, 3085]);
  assert.ok(messages.includes("The barely sea-worthy log arrives at Karamja beach."), JSON.stringify(messages));

  ticks(8);
  p.needsPlacement = false; // the client's update after the landing
  assert.equal(p.busy(), false, "the crossing has let go");
  give(p, I.SNAKE_WEED, I.ROGUES_PURSE);
  assert.equal(cond(p, 6261, "jx9b44", "If the player does not have two snake weed or two Rogue's purse:"), false);
  assert.equal(cond(p, 6261, "SN91cd", "If the player has sufficient payment:"), true);
  const herbs = "You hand over two herbs and accept a ride from Fycie and Bugs on the makeshift boat.";
  act(p, 6261, "w1q9SW", herbs);
  assert.ok(messages.includes(herbs));
  assert.equal(p.getInventory().getAmount(I.SNAKE_WEED) + p.getInventory().getAmount(I.ROGUES_PURSE), 0);
  ticks(14);
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2652, 2966]);
  assert.ok(messages.includes("The barely sea-worthy log arrives at the Feldip Hills."));
});
