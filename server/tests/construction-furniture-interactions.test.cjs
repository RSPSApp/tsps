// Run after `yarn build`: node --test tests/construction-furniture-interactions.test.cjs
//
// Quest list Read, fireplace Light and beehive Release-bees, through a real house and
// emitObjectInteraction. Evidence is cited on each test.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const QUEST_LIST = 29226;
const QUEST_DISPLAY = 473;
const QUEST_DISPLAY_SCRIPT = 5997;
const LIMESTONE = 6782;
const LIMESTONE_LIT = 6783;
const DECORATED_LIMESTONE = 40774;
const DECORATED_LIMESTONE_LIT = 40775;
const BEEHIVE = 47481;
const BEES = 9504;
const LOGS = 1511;
const TEAK = 6333;
const TINDERBOX = 590;

let core, House, Instance, MultiChatboxPrompt;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  MultiChatboxPrompt = require("../dist/game/model/menu/MultiChatboxPrompt").MultiChatboxPrompt;
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 7200;
function newPlayer(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`${name}${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const seen = { interfaces: [], messages: [], spam: [], scripts: [] };
  const sender = player.getPacketSender();
  const sendInterface = sender.sendInterface.bind(sender);
  sender.sendInterface = (id) => (seen.interfaces.push(id), sendInterface(id));
  const sendClientScript = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (id, ...args) => (seen.scripts.push([id, ...args]), sendClientScript(id, ...args));
  const sendTyped = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, message) => (seen.spam.push(message), sendTyped(type, message));
  player.sendMessage = (message) => seen.messages.push(message);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  return { player, seen };
}

function ownerInHouse(t, rooms, buildingMode = false) {
  const owner = newPlayer(t, "furn");
  const save = Instance.createDefaultHouseSave();
  Object.assign(save, { owned: true, location: 1, style: 0, locked: false });
  for (const [slot, room] of rooms) save.rooms[1][slot[0]][slot[1]] = room;
  owner.player.setAttribute("construction:house", save);
  owner.player.moveTo(new core.Location(2954, 3224, 0));
  owner.player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(owner.player, buildingMode), true);
  const house = House.houseFor(owner.player);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  return { ...owner, house };
}

function drawn(house, id) {
  const object = house.furnitureObjects.find((entry) => entry.getId() === id);
  assert.ok(object, `furniture ${id} is drawn`);
  return object;
}

function click(player, object, option) {
  const at = object.getLocation();
  const clickType = object.getDefinition().getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${object.getId()} offers ${option}`);
  const event = { player, object, objectId: object.getId(), clickType, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event);
  return event;
}

function useItem(player, object, itemId) {
  const at = object.getLocation();
  const event = { player, object, objectId: object.getId(), itemId, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitItemOnObject(event);
  return event;
}

function ticks(n) {
  for (let i = 0; i < n; i++) core.TaskManager.process();
}

test("Read on the achievement gallery quest list opens the owner's questdisplay", (t) => {
  // rsprox.net 2914 ticks 15-19, rev 230.1, world 367: Read on poh_quest_list (29226) opens
  // questdisplay (473) and runs script 5997 with the owner's name, quest points as a coord,
  // and one state digit per quest id (1 not started, 0 started, 2 completed).
  const { player, seen, house } = ownerInHouse(t, [
    [[4, 6], { roomKey: "ACHIEVEMENT_GALLERY", rotation: 0, furniture: { QUEST_LIST: "QUEST_LIST" } }],
  ]);
  player.setDisplayName?.(player.getUsername());
  player.setAttribute("quest.points", 3);
  player.setAttribute("quest.cooks_assistant.stage", 2);
  const event = click(player, drawn(house, QUEST_LIST), "Read");
  assert.equal(event.handled, true);
  assert.equal(player.getInterfaceId(), QUEST_DISPLAY);
  assert.equal(seen.interfaces.at(-1), QUEST_DISPLAY);
  const script = seen.scripts.find(([id]) => id === QUEST_DISPLAY_SCRIPT);
  assert.ok(script, "questdisplay script 5997 is sent");
  assert.equal(script[1], player.getDisplayName());
  const packed = script[2];
  assert.equal(packed >> 14, 3, "coord x is the owner's quest points");
  assert.ok((packed & 0x3fff) > 0, "coord z is the quest-point total");
  const digits = script[3];
  assert.match(digits, /^[012]+$/);
  const cooks = [...core.CacheDefinitions.getDbTableRows(0)].find(row => row.column(core.CacheDefinitions.getDbColumn(0, "displayname"))?.[0] === "Cook's Assistant");
  const cooksId = cooks.column(core.CacheDefinitions.getDbColumn(0, "id"))[0];
  assert.equal(digits[cooksId - 1], "2", "a completed quest is digit 2");
  assert.equal(digits.includes("1"), true, "quests not started stay digit 1");
});

test("a guest reading the quest list sees the owner's progress", (t) => {
  const { player, house } = ownerInHouse(t, [
    [[4, 6], { roomKey: "ACHIEVEMENT_GALLERY", rotation: 0, furniture: { QUEST_LIST: "QUEST_LIST" } }],
  ]);
  player.setAttribute("quest.points", 4);
  player.setAttribute("quest.cooks_assistant.stage", 2);
  const guest = newPlayer(t, "questguest");
  guest.player.moveTo(new core.Location(2954, 3224, 0));
  guest.player.setNeedsPlacement(false);
  assert.equal(House.canVisitHouse(guest.player, house), true);
  House.visitHouse(guest.player, player.getUsername(), 1);
  assert.equal(House.houseFor(guest.player), house);
  const list = drawn(house, QUEST_LIST);
  const at = list.getLocation();
  guest.player.moveTo(new core.Location(at.getX(), at.getY() + 1, at.getZ()));
  const event = click(guest.player, list, "Read");
  assert.equal(event.handled, true);
  const script = guest.seen.scripts.find(([id]) => id === QUEST_DISPLAY_SCRIPT);
  assert.ok(script, "the guest is sent the owner's questdisplay");
  assert.equal(script[1], player.getDisplayName());
  assert.equal(script[2] >> 14, 4);
  const cooks = [...core.CacheDefinitions.getDbTableRows(0)].find(row => row.column(core.CacheDefinitions.getDbColumn(0, "displayname"))?.[0] === "Cook's Assistant");
  const cooksId = cooks.column(core.CacheDefinitions.getDbColumn(0, "id"))[0];
  assert.equal(script[3][cooksId - 1], "2", "the guest sees the owner's completed quest, not their own");
});

test("Light on a limestone fireplace consumes ordinary logs, gives 80 Firemaking and draws the lit loc (rsprox 262 ticks 151-158)", (t) => {
  const { player, seen, house } = ownerInHouse(t, [
    [[5, 5], { roomKey: "PARLOUR", rotation: 0, furniture: { FIREPLACE: "STONE_FIREPLACE" } }],
  ]);
  player.getSkillManager().setMaxLevels(core.Skill.FIREMAKING, 99, false)
    .setExperiences(core.Skill.FIREMAKING, core.SkillManager.getExperienceForLevel(99), false)
    .setCurrentLevel(core.Skill.FIREMAKING, 99, false);
  player.getInventory().add(new core.Item(LOGS, 1), true);
  player.getInventory().add(new core.Item(TINDERBOX, 1), true);
  const before = player.getSkillManager().getExperience(core.Skill.FIREMAKING);
  click(player, drawn(house, LIMESTONE), "Light");
  ticks(8);
  assert.equal(player.getInventory().getAmount(LOGS), 0);
  assert.equal(player.getInventory().getAmount(TINDERBOX), 1);
  assert.equal(player.getSkillManager().getExperience(core.Skill.FIREMAKING) - before, 80);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === LIMESTONE_LIT));
  assert.ok(seen.spam.includes("You light the fireplace.") || seen.messages.includes("You light the fireplace."));
});

test("Light in building mode is refused (rsprox 261 tick 86, 262 tick 1 of the later building-mode click)", (t) => {
  const { player, seen, house } = ownerInHouse(t, [
    [[5, 5], { roomKey: "PARLOUR", rotation: 0, furniture: { FIREPLACE: "STONE_FIREPLACE" } }],
  ], true);
  player.getInventory().add(new core.Item(LOGS, 1), true);
  player.getInventory().add(new core.Item(TINDERBOX, 1), true);
  click(player, drawn(house, LIMESTONE), "Light");
  assert.deepEqual(seen.messages, ["You can't light the fire in building mode."]);
  assert.equal(player.getInventory().getAmount(LOGS), 1);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === LIMESTONE));
});

test("teak logs used on a fireplace get the normal-logs refusal; a tinderbox keeps the recorded line", (t) => {
  const { player, seen, house } = ownerInHouse(t, [
    [[5, 5], { roomKey: "PARLOUR", rotation: 0, furniture: { FIREPLACE: "STONE_FIREPLACE" } }],
  ]);
  const fireplace = drawn(house, LIMESTONE);
  player.getInventory().add(new core.Item(TEAK, 1), true);
  useItem(player, fireplace, TEAK);
  player.getInventory().add(new core.Item(TINDERBOX, 1), true);
  useItem(player, fireplace, TINDERBOX);
  assert.deepEqual(seen.messages, [
    "You don't have any normal logs to light a fire with.",
    "Only ordinary logs can be used to light the fireplace.",
  ]);
});

test("Light without normal logs or without a tinderbox says the live refusal and consumes nothing", (t) => {
  const { player, seen, house } = ownerInHouse(t, [
    [[5, 5], { roomKey: "PARLOUR", rotation: 0, furniture: { FIREPLACE: "STONE_FIREPLACE" } }],
  ]);
  const fireplace = drawn(house, LIMESTONE);
  click(player, fireplace, "Light");
  assert.deepEqual(seen.messages, ["You don't have any normal logs to light a fire with."]);
  player.getInventory().add(new core.Item(TEAK, 1), true);
  player.getInventory().add(new core.Item(TINDERBOX, 1), true);
  click(player, fireplace, "Light");
  assert.equal(seen.messages.at(-1), "You don't have any normal logs to light a fire with.");
  assert.equal(player.getInventory().getAmount(TEAK), 1);
  player.getInventory().delete(TEAK, 1);
  player.getInventory().delete(TINDERBOX, 1);
  player.getInventory().add(new core.Item(LOGS, 1), true);
  click(player, fireplace, "Light");
  assert.equal(seen.messages.at(-1), "You need a tinderbox to light the fire.");
  assert.equal(player.getInventory().getAmount(LOGS), 1);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === LIMESTONE));
});

test("a decorated limestone fireplace lights to its lit Christmas loc (rsprox 261 ticks 386-391)", (t) => {
  const { player, house } = ownerInHouse(t, [
    [[5, 5], { roomKey: "PARLOUR", rotation: 0, furniture: { FIREPLACE: "STONE_FIREPLACE" } }],
  ]);
  const furniture = house.furnitureEntries().find((entry) => entry.furniture.buildableKey === "STONE_FIREPLACE").furniture;
  furniture.displayObjectId = DECORATED_LIMESTONE;
  house.redrawFurniture();
  player.getInventory().add(new core.Item(LOGS, 1), true);
  player.getInventory().add(new core.Item(TINDERBOX, 1), true);
  click(player, drawn(house, DECORATED_LIMESTONE), "Light");
  ticks(8);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === DECORATED_LIMESTONE_LIT));
});

test("Release-bees spawns agitated bees and says so (rsprox 2822 tick 459)", (t) => {
  const { player, seen, house } = ownerInHouse(t, [
    [[4, 4], { roomKey: "GARDEN", rotation: 0, furniture: { CENTERPIECE: "EXIT_PORTAL", BIG_PLANT_1: "BEEHIVE_STYLE_1" } }],
  ]);
  click(player, drawn(house, BEEHIVE), "Release-bees");
  assert.ok(seen.messages.includes("You release the bees..."));
  const spawned = [...core.World.getNpcs()].filter((npc) => npc.getId() === BEES && npc.isRegistered());
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].getPrivateArea(), house);
  // rsprox.net 2822: one-tile crawls stayed within 4 tiles of the room spawn.
  assert.equal(spawned[0].getMovementCoordinator().getRadius(), 4);
});

const LESSER_BALANCE = 13395;

function balanceNpc(house) {
  return [...core.World.getNpcs()].find((npc) => npc.isRegistered() && npc.getPrivateArea() === house
    && /^Elemental balance$/i.test(npc.getDefinition?.()?.getName?.() ?? npc.getCurrentDefinition?.()?.getName?.() ?? ""));
}

test("Activate plays sound 975 and Banish asks before sound 974 (rsprox 2745 ticks 2427 and 2444-2448)", (t) => {
  const { player, house } = ownerInHouse(t, [
    [[5, 5], { roomKey: "GAMES_ROOM", rotation: 0, furniture: { ELEMENTAL_BALANCE: "LESSER_MAGICAL_BALANCE" } }],
  ]);
  const sounds = [];
  const sender = player.getPacketSender();
  const area = sender.sendAreaSound.bind(sender);
  sender.sendAreaSound = (id, ...rest) => { sounds.push(id); return area(id, ...rest); };
  click(player, drawn(house, LESSER_BALANCE), "Activate");
  assert.deepEqual(sounds, [975]);
  assert.equal(house.furnitureObjects.some((object) => object.getId() === LESSER_BALANCE), false, "the furniture is hidden while the orb is out");
  const npc = balanceNpc(house);
  assert.ok(npc, "the orb is spawned on Activate");
  const at = npc.getLocation();
  PM.emitNpcInteraction({ player, npc, npcId: npc.getId(), npcIndex: npc.getIndex(), clickType: 2, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, childId: 1, action: 0, slot: 1,
  }), true);
  assert.deepEqual(sounds, [975, 974]);
  assert.ok(npc.isRegistered(), "the orb stays for the close animation");
  ticks(3);
  assert.equal(npc.isRegistered(), false);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === LESSER_BALANCE));
});

test("a guest logout during the close still restores the elemental balance after three ticks", (t) => {
  const { player, house } = ownerInHouse(t, [
    [[5, 5], { roomKey: "GAMES_ROOM", rotation: 0, furniture: { ELEMENTAL_BALANCE: "LESSER_MAGICAL_BALANCE" } }],
  ]);
  click(player, drawn(house, LESSER_BALANCE), "Activate");
  const guest = newPlayer(t, "guest");
  guest.player.moveTo(player.getLocation().clone());
  guest.player.setNeedsPlacement(false);
  House.visitHouse(guest.player, player.getUsername(), null);
  assert.equal(House.houseFor(guest.player), house);
  const npc = balanceNpc(house);
  const at = npc.getLocation();
  PM.emitNpcInteraction({ player: guest.player, npc, npcId: npc.getId(), npcIndex: npc.getIndex(), clickType: 2, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player: guest.player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, childId: 1, action: 0, slot: 1,
  }), true);
  assert.ok(npc.isRegistered());
  core.TaskManager.cancelTasks(guest.player);
  ticks(3);
  assert.equal(npc.isRegistered(), false);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === LESSER_BALANCE));
});

test("a prize answer from a finished balance round does not suppress the next offer", (t) => {
  const { player, house } = ownerInHouse(t, [
    [[5, 5], { roomKey: "GAMES_ROOM", rotation: 0, furniture: { ELEMENTAL_BALANCE: "LESSER_MAGICAL_BALANCE", PRIZE_CHEST: "OAK_PRIZE_CHEST" } }],
  ]);
  house.save.prize = 1000;
  const Core = require("../plugins/skills/construction/Core.Construction");
  const prompts = [];
  const realPrompt = Core.api.sendMultiChatboxPrompt.bind(Core.api);
  t.mock.method(Core.api, "sendMultiChatboxPrompt", (who, title, ...pairs) => {
    prompts.push({ title, yes: pairs[1] });
    return realPrompt(who, title, ...pairs);
  });
  click(player, drawn(house, LESSER_BALANCE), "Activate");
  assert.equal(prompts.at(-1).title, "Offer the prize for this game?");
  const staleYes = prompts.at(-1).yes;
  const npc = balanceNpc(house);
  const at = npc.getLocation();
  PM.emitNpcInteraction({ player, npc, npcId: npc.getId(), npcIndex: npc.getIndex(), clickType: 2, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, childId: 1, action: 0, slot: 1,
  });
  ticks(3);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === LESSER_BALANCE));
  staleYes(player);
  prompts.length = 0;
  click(player, drawn(house, LESSER_BALANCE), "Activate");
  assert.equal(prompts.at(-1)?.title, "Offer the prize for this game?");
});

test("world recipes check wall mounts without a room and award both skills only for paid builds", t => {
  const { player } = newPlayer(t, "builder");
  const { BUILDABLE_BY_KEY } = require("../plugins/skills/construction/Data.Construction");
  const { CONSTRUCTION, SMITHING } = core.Skill;
  const skills = player.getSkillManager();
  for (const skill of [CONSTRUCTION, SMITHING]) {
    skills.setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  }
  const inventory = player.getInventory();
  for (const id of [core.ItemIdentifiers.HAMMER, core.ItemIdentifiers.SAW]) inventory.add(new core.Item(id, 1), false);
  for (const key of ["MOUNTED_XERICS_TALISMAN", "MITHRIL_ARMOUR"]) {
    for (const { itemId, amount } of BUILDABLE_BY_KEY.get(key).materials) {
      if (itemId != null) inventory.add(new core.Item(itemId, amount), false);
    }
    const request = { player, key };
    PM.emitCustomEvent("construction:world-check", request);
    assert.equal(request.problem, null, key);
  }
  const gains = t.mock.method(skills, "addExperiences", () => {});
  const build = () => {
    const request = { player, key: "MITHRIL_ARMOUR", install: () => true };
    PM.emitCustomEvent("construction:world-build", request);
    assert.equal(request.built, true);
  };
  build();
  assert.deepEqual(gains.mock.calls.map(call => call.arguments), [[CONSTRUCTION, 135], [SMITHING, 25]]);
  player.setAttribute("construction:creative", true);
  build();
  assert.equal(gains.mock.callCount(), 2);
});

test("portable furniture uses only the matching plugin's action", t => {
  const { BUILDABLE_BY_KEY } = require("../plugins/skills/construction/Data.Construction");
  const other = PM.createApi("Unrelated furniture handler");
  const intercepted = t.mock.fn(() => false);
  other.onBeforeObjectInteraction(intercepted);
  for (const [key, option] of [["GILDED_ALTAR", "Pray"], ["ORNATE_REJUVENATION_POOL", "Drink"],
    ["OBELISK", "Activate"], ["STASH_CHART", "View"], ["FANCY_RANGE", "Cook"]]) {
    const { player } = newPlayer(t, "portable");
    const objectId = BUILDABLE_BY_KEY.get(key).objectIds[0];
    const location = player.getLocation();
    const object = new core.GameObject(objectId, location, 10, 0, null);
    const definition = object.getDefinition();
    const clickType = definition.getInteractions().findIndex(action => action?.toLowerCase() === option.toLowerCase()) + 1;
    const event = { player, object, objectId, definition, location, option, clickType, handled: false };
    PM.emitCustomEvent("construction:portable-furniture-action", event);
    assert.equal(event.handled, true, key);
  }
  assert.equal(intercepted.mock.callCount(), 0);
});

test("a forced crossing restores the door and releases it after cancellation and completion", t => {
  const { player } = newPlayer(t, "crossing");
  const from = new core.Location(3209, 3415, 0);
  const to = from.transform(-1, 0);
  core.RegionManager.loadMapFiles(from.x, from.y);
  const closed = () => core.MapObjects.get(11775, from, null);
  const object = closed();
  assert.ok(object);
  player.setLocation(from.clone());
  const results = [];
  const cross = () => {
    const event = { player, object, to, onFinish: ok => results.push(ok) };
    PM.emitCustomEvent("door:cross", event);
    assert.equal(event.handled, true);
    assert.equal(closed(), null);
  };
  cross();
  cross();
  assert.deepEqual(results, [false], "a second request cannot take over the leaf");
  core.TaskManager.cancelTasks(player);
  assert.equal(closed(), object);
  assert.deepEqual(results, [false, false]);
  cross();
  ticks(3);
  assert.deepEqual(results, [false, false, true]);
  assert.equal(closed(), object);
  assert.ok(player.getLocation().equals(to));
});

test("ladders:resolve gives the opposite end and its walkable landing", () => {
  const { UP } = require("../plugins/objects/ClimbLinks");
  core.RegionManager.loadMapFiles(3156, 3435);
  const object = core.MapObjects.get(11797, new core.Location(3156, 3435, 0), null);
  const event = { object, direction: UP, sourceHint: new core.Location(3159, 3436, 0) };
  PM.emitCustomEvent("ladders:resolve", event);
  assert.equal(event.target.getId(), 11799);
  assert.equal(event.destination.getX(), 3155);
  assert.equal(event.destination.getZ(), 1);
});

test("the house fairy ring sends the chosen favourite slot to the travel network", t => {
  const { player } = ownerInHouse(t, [[[4, 6], { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: {} }]]);
  const rings = require("../plugins/world/FairyRings.plugin")._test;
  const { BUILDABLE_BY_KEY } = require("../plugins/skills/construction/Data.Construction");
  const objectId = BUILDABLE_BY_KEY.get("FAIRY_RING").objectIds[0];
  const location = player.getLocation();
  const object = new core.GameObject(objectId, location, 10, 0, player.getPrivateArea());
  player.setAttribute(rings.FAVOURITES_ATTRIBUTE, "BJS,,AJR");
  player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.DRAMEN_STAFF, 1));
  PM.createApi("Ring test").onCustomEvent("fairy-rings:access", event => { event.allowed = true; });
  const travel = t.mock.method(core.TeleportHandler, "checkReqs", () => false);
  PM.emitObjectInteraction({ player, object, objectId, location, clickType: 4, subOpId: 3 }, "Construction");
  assert.equal(travel.mock.callCount(), 1);
  assert.ok(travel.mock.calls[0].arguments[1].equals(rings.rings().get("AJR").destination));
});
