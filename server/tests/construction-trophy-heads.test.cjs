// Run after `yarn build`: node --test tests/construction-trophy-heads.test.cjs
//
// Skill hall head displays (loc 56110 teak, Trophies op). Jagex, Game Jam: POH Improvements
// (26 Feb 2025): in building mode, Trophies opens Mounted Trophies, then a stuffed head in the
// inventory is mounted. Wiki Head trophy space / Teak display (head trophy). Cache: CS2 7851
// copies inventory 93 onto poh_trophy_side:items; 7854 names Mount (op 1) and Examine (op 10).
// The clicks go in as decoded client messages with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const STUFFED_CRAWLING_HAND = 7982;
const TEAK_DISPLAY = 56110;
const CRAWLING_HAND_TEAK = 56113;
const MENU = 912;
const SIDE_ITEMS = (911 << 16) | 0;
const OP1_OP10 = (1 << 1) | (1 << 10);

let core, House, Instance;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  TrophyTalk = require("../plugins/skills/construction/TrophyTalk.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 1;
function fixture(t, display = "HEAD_DISPLAY_TEAK", displayId = TEAK_DISPLAY, level = 99) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`trophy${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player.getIndex());
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  player.getSkillManager()
    .setMaxLevels(core.Skill.CONSTRUCTION, level, false)
    .setExperiences(core.Skill.CONSTRUCTION, core.SkillManager.getExperienceForLevel(level), false)
    .setCurrentLevel(core.Skill.CONSTRUCTION, level, false)
    .setMaxLevels(core.Skill.SLAYER, 99, false)
    .setExperiences(core.Skill.SLAYER, core.SkillManager.getExperienceForLevel(99), false)
    .setCurrentLevel(core.Skill.SLAYER, 99, false);
  const save = Instance.createDefaultHouseSave();
  save.location = 6;
  save.rooms[1][4][6] = { roomKey: "SKILL_HALL_UP", rotation: 0, furniture: { HEAD_TROPHY: display } };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2542, 3096, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, true), true);
  const house = House.houseFor(player);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  const object = house.furnitureObjects.find(candidate => candidate.getId() === displayId);
  assert.ok(object, `the head display ${displayId} is drawn`);
  const at = object.getLocation();
  const location = { x: at.getX(), y: at.getY(), z: at.getZ() };
  player.moveTo(new core.Location(location.x, location.y + 1, location.z));
  const messages = [];
  t.mock.method(player, "sendMessage", (text) => { messages.push(text); });
  const flags = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendInterfaceFlagsRange", (uid, from, to, value, ...rest) => {
    flags.push([uid, from, to, value]);
    return sender;
  });
  return { player, connection, house, object, location, messages, flags,
    furniture: house.getFurnitureAt(location, object.getId(), object.getType()) };
}

function drawn(f) {
  return f.house.furnitureObjects.find(object => {
    const at = object.getLocation();
    return at.getX() === f.location.x && at.getY() === f.location.y && at.getZ() === f.location.z;
  })?.getId();
}

async function send(f, packet) {
  f.messages.length = 0;
  f.player.setNeedsPlacement(false);
  await f.connection.dispatch([packet]);
  for (let i = 0; i < 4; i++) {
    core.TaskManager.process();
    f.connection.processTurnPackets();
    const queue = f.player.getMovementQueue();
    queue.beginCycle();
    if (queue.hasPendingWork()) queue.process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.setNeedsPlacement(false);
  }
}

async function clickTrophies(f) {
  const id = drawn(f);
  const clickType = core.ObjectDefinition.forId(id).getInteractions().indexOf("Trophies") + 1;
  assert.ok(clickType > 0, `Trophies on loc ${id}`);
  await send(f, { type: "object_option", id, x: f.location.x, y: f.location.y, clickType });
}

test("Trophies on a teak head display opens Mounted Trophies and enables Mount on the side panel", async (t) => {
  const f = fixture(t);
  assert.equal(drawn(f), TEAK_DISPLAY);
  await clickTrophies(f);
  assert.equal(f.player.getInterfaceId(), MENU, f.messages.join(" | "));
  assert.ok(f.flags.some(([uid, from, to, value]) => uid === SIDE_ITEMS && from === 0 && to === 27 && value === OP1_OP10),
    "Mount and Examine transmit on the stuffed-head slots");
  for (const child of [4, 5, 6]) {
    assert.ok(f.flags.some(([uid, from, to, value]) => uid === ((MENU << 16) | child) && from === 0 && value === OP1_OP10),
      `Display and Examine transmit on menu tier ${child}`);
  }
});

test("opening Trophies recovers an owner's displayed trophy missing from the mounted list", async t => {
  const f = fixture(t);
  const { MOUNTED_ATTRIBUTE } = require("../plugins/skills/construction/Trophies.Construction");
  showHead(f, 0, CRAWLING_HAND_TEAK);
  f.player.setAttribute(MOUNTED_ATTRIBUTE, [1]);
  await clickTrophies(f);
  assert.deepEqual(f.player.getAttribute(MOUNTED_ATTRIBUTE), [1, 0]);
});

test("Mount on a stuffed crawling hand consumes it and shows the head", async (t) => {
  const f = fixture(t);
  f.player.getInventory().add(new core.Item(STUFFED_CRAWLING_HAND), false);
  const construction = f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
  const slayer = f.player.getSkillManager().getExperience(core.Skill.SLAYER);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: STUFFED_CRAWLING_HAND });
  assert.equal(f.player.getInventory().contains(STUFFED_CRAWLING_HAND), false, f.messages.join(" | "));
  assert.equal(f.furniture.trophy, 0);
  assert.equal(drawn(f), CRAWLING_HAND_TEAK);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION), construction + 31);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.SLAYER), slayer + 261);
});

// Decision approved 2026-11-15: trophy rows are furniture costing planks and nails (a saw-and-hammer build), so the
// crystal saw's +3 counts for mounting too, and a charge goes only when the boost was needed.
test("the crystal saw's +3 mounts a stuffed head, spending a charge only when the boost was needed", async (t) => {
  const I = core.ItemIdentifiers;
  const { chargesLeft } = require("../plugins/items/CrystalSaw.plugin")._test;
  const { level } = require("../plugins/skills/construction/Trophies.Construction")._test.byKey.get(0);
  const mountAt = async (constructionLevel, saw) => {
    const f = fixture(t, undefined, undefined, constructionLevel);
    for (const id of [I.HAMMER, saw, STUFFED_CRAWLING_HAND]) f.player.getInventory().add(new core.Item(id), false);
    await clickTrophies(f);
    await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
      buttonNum: 1, slot: 2, itemId: STUFFED_CRAWLING_HAND });
    return { ...f, mounted: drawn(f) === CRAWLING_HAND_TEAK, kept: f.player.getInventory().contains(STUFFED_CRAWLING_HAND) };
  };
  const refusal = [`You need a Construction level of ${level} to mount that.`];

  const plain = await mountAt(level - 3, I.SAW);
  assert.deepEqual([plain.mounted, plain.kept, plain.messages], [false, true, refusal]);

  const boosted = await mountAt(level - 3, I.CRYSTAL_SAW);
  assert.deepEqual([boosted.mounted, boosted.kept], [true, false], "mounted with the boost");
  assert.equal(chargesLeft(boosted.player), 27, "the boost was needed: one charge");

  const enough = await mountAt(level, I.CRYSTAL_SAW);
  assert.deepEqual([enough.mounted, enough.kept], [true, false]);
  assert.equal(chargesLeft(enough.player), 28, "the level already met it: no charge");

  const short = await mountAt(level - 4, I.CRYSTAL_SAW);
  assert.deepEqual([short.mounted, short.kept, short.messages], [false, true, refusal], "+3 only");
  assert.equal(chargesLeft(short.player), 28);
});

test("an unstuffed head asks for the taxidermist, and another item cannot be mounted (rsprox.net 2626)", async (t) => {
  const f = fixture(t);
  f.player.getInventory().add(new core.Item(7975), false);
  f.player.getInventory().add(new core.Item(2347), false);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: 7975 });
  assert.deepEqual(f.messages, ["You'll need to get that stuffed by a professional taxidermist before you can mount it."]);
  assert.equal(f.player.getInventory().contains(7975), true);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 1, itemId: 2347 });
  assert.deepEqual(f.messages, ["You can't mount that."]);
});

async function offerHydra(f) {
  f.player.getInventory().add(new core.Item(23079), false);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: 23079 });
  assert.equal(f.player.getInventory().contains(23079), true, f.messages.join(" | "));
  await send(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 });
  const pending = core.MultiChatboxPrompt.getPending(f.player);
  assert.equal(pending?.title, "Accept the combat XP?");
  assert.deepEqual(pending.options, ["Accept XP.", "Decline XP", "Cancel."]);
}

test("stuffed hydra heads mount on a gilded display", async (t) => {
  // Wiki Alchemical hydra heads (mounted): gilded display, level 82, 223 Construction.
  // The combat offer is the one rsprox.net 2626 records for a boss head.
  const f = fixture(t, "HEAD_DISPLAY_GILDED", 56112);
  const construction = f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
  const attack = f.player.getSkillManager().getExperience(core.Skill.ATTACK);
  await offerHydra(f);
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 2 });
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  assert.equal(f.player.getInventory().contains(23079), false, f.messages.join(" | "));
  assert.equal(drawn(f), 56129);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION), construction + 223);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.ATTACK), attack, "Decline XP keeps combat experience unchanged");
});

test("Cancel on the combat offer keeps the stuffed hydra heads and reopens the menu", async (t) => {
  const f = fixture(t, "HEAD_DISPLAY_GILDED", 56112);
  await offerHydra(f);
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 3 });
  assert.equal(f.player.getInventory().contains(23079), true);
  assert.equal(drawn(f), 56112);
  assert.equal(f.player.getInterfaceId(), MENU);
});

test("unstuffed hydra heads ask for the taxidermist, and a teak display asks for gilded", async (t) => {
  const teak = fixture(t);
  teak.player.getInventory().add(new core.Item(23077), false);
  await clickTrophies(teak);
  await send(teak, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: 23077 });
  assert.deepEqual(teak.messages, ["You'll need to get that stuffed by a professional taxidermist before you can mount it."]);
  teak.player.getInventory().delete(23077, 1);
  teak.player.getInventory().add(new core.Item(23079), false);
  await send(teak, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: 23079 });
  assert.deepEqual(teak.messages, ["You'd need a gilded mount to display that head."]);
  assert.equal(teak.player.getInventory().contains(23079), true);
});

test("Examine on Vorkath's head stays available without the item (rsprox.net 2626 tick 8609)", async (t) => {
  const f = fixture(t, "HEAD_DISPLAY_GILDED", 56112);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: (MENU << 16) | 6, groupId: MENU, childId: 6,
    buttonNum: 10, slot: 9, itemId: 21912 });
  assert.deepEqual(f.messages, ["Vorkath's head: Requires level 82 Construction."]);
});

test("a Mount click that names the inventory slot still mounts when the packet has no item id", async (t) => {
  const f = fixture(t);
  f.player.getInventory().add(new core.Item(STUFFED_CRAWLING_HAND), false);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0, buttonNum: 1, slot: 0 });
  assert.equal(f.player.getInventory().contains(STUFFED_CRAWLING_HAND), false, f.messages.join(" | "));
  assert.equal(drawn(f), CRAWLING_HAND_TEAK);
});

const { NpcDialogue } = require("../dist/game/model/dialogues/entries/impl/NpcDialogue");
const { PlayerDialogue } = require("../dist/game/model/dialogues/entries/impl/PlayerDialogue");
let TrophyTalk;

function showHead(f, key, loc) {
  f.furniture.trophy = key;
  f.furniture.displayObjectId = loc;
  f.house.redrawFurniture();
  f.object = f.house.furnitureObjects.find(object => {
    const at = object.getLocation();
    return at.getX() === f.location.x && at.getY() === f.location.y && at.getZ() === f.location.z;
  });
}

async function talkToHead(f) {
  const id = drawn(f);
  const clickType = core.ObjectDefinition.forId(id).getInteractions().indexOf("Talk-to") + 1;
  assert.ok(clickType > 0, `Talk-to on loc ${id}`);
  await send(f, { type: "object_option", id, x: f.location.x, y: f.location.y, clickType });
}

function continueDialogue(player) {
  const current = player.getDialogueManager().getCurrent();
  const group = current instanceof PlayerDialogue ? 217 : current instanceof NpcDialogue ? 231 : 229;
  assert.equal(player.getDialogueManager().handleResume((group << 16) | 5, 0), true, current?.getText?.());
}

test("Talk-to on a mounted crawling hand starts the owner's joke with the teak chathead", async (t) => {
  const f = fixture(t);
  f.player.getInventory().add(new core.Item(STUFFED_CRAWLING_HAND), false);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: STUFFED_CRAWLING_HAND });
  t.mock.method(Math, "random", () => 0);
  await talkToHead(f);
  const current = f.player.getDialogueManager().getCurrent();
  assert.ok(current instanceof PlayerDialogue, String(current?.getText?.()));
  assert.equal(current.getText(), "Hey, I was going to make some furniture, do you think you could lend a HAND?");
  continueDialogue(f.player);
  const reply = f.player.getDialogueManager().getCurrent();
  assert.ok(reply instanceof NpcDialogue);
  assert.equal(reply.getNpcId(), core.CacheDefinitions.getNpcId("poh_mounted_crawlinghand_teak"));
  assert.equal(reply.getText(), "Very funny.");
});

test("Talk-to on mounted Vorkath starts the captured line and uses the mounted chathead (rsprox.net 4065 tick 256)", async (t) => {
  const f = fixture(t, "HEAD_DISPLAY_GILDED", 56112);
  showHead(f, 7, 56128);
  await talkToHead(f);
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText(), "A defeated dragon is a good dragon.");
  continueDialogue(f.player);
  const reply = f.player.getDialogueManager().getCurrent();
  assert.ok(reply instanceof NpcDialogue);
  assert.equal(reply.getNpcId(), core.CacheDefinitions.getNpcId("poh_mounted_vorkath"));
  assert.equal(reply.getText(), "With the power of my 3 legs, I will get my revenge.");
});

test("every mounted head answers Talk-to with its mounted chathead NPC", async (t) => {
  const heads = [
    [0, 56113, "HEAD_DISPLAY_TEAK", 56110, "poh_mounted_crawlinghand_teak"],
    [1, 56116, "HEAD_DISPLAY_TEAK", 56110, "poh_mounted_cockatrice_teak"],
    [2, 56119, "HEAD_DISPLAY_TEAK", 56110, "poh_mounted_basilisk_teak"],
    [3, 56122, "HEAD_DISPLAY_MAHOGANY", 56111, "poh_mounted_kurask_mahogany"],
    [4, 56124, "HEAD_DISPLAY_MAHOGANY", 56111, "poh_mounted_abyssaldemon_mahogany"],
    [5, 56126, "HEAD_DISPLAY_GILDED", 56112, "poh_mounted_kbd_middle"],
    [6, 56127, "HEAD_DISPLAY_GILDED", 56112, "poh_mounted_kq"],
    [7, 56128, "HEAD_DISPLAY_GILDED", 56112, "poh_mounted_vorkath"],
    [8, 56129, "HEAD_DISPLAY_GILDED", 56112, "poh_mounted_hydra"],
  ];
  for (const [key, loc, display, displayId, npc] of heads) {
    const f = fixture(t, display, displayId);
    showHead(f, key, loc);
    assert.equal(TrophyTalk.chathead({ key }, { tier: displayId === 56110 ? 1 : displayId === 56111 ? 2 : 3 }),
      core.CacheDefinitions.getNpcId(npc), npc);
    await talkToHead(f);
    assert.ok(f.player.getDialogueManager().getCurrent(), `Talk-to starts dialogue for trophy ${key}`);
    f.player.getDialogueManager().reset?.();
  }
});

test("a guest talking to the mounted crawling hand hears the owner's name", async (t) => {
  const f = fixture(t);
  showHead(f, 0, CRAWLING_HAND_TEAK);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const guest = new Player(new (require("../dist/net/PlayerSession").PlayerSession)(channel));
  guest.getSession().setPlayer?.(guest);
  guest.setUsername("trophyguest");
  guest.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(guest), true);
  guest.setRegistered(true);
  t.after(() => {
    core.TaskManager.cancelTasks(guest);
    core.World.getPlayers().remove(guest);
  });
  TrophyTalk.talk(guest, { house: f.house, display: { tier: 1 } }, { key: 0, display: "head" });
  assert.equal(guest.getDialogueManager().getCurrent()?.getText(), "Hey, a crawling hand!");
  continueDialogue(guest);
  continueDialogue(guest);
  assert.equal(guest.getDialogueManager().getCurrent()?.getText(), `${f.player.getDisplayName()} must be pretty handy to have slayed that!`);
});

async function clickRemove(f) {
  const id = drawn(f);
  const clickType = core.ObjectDefinition.forId(id).getInteractions().indexOf("Remove") + 1;
  assert.ok(clickType > 0, `Remove on loc ${id}`);
  await send(f, { type: "object_option", id, x: f.location.x, y: f.location.y, clickType });
}

async function choose(f, label) {
  const pending = core.MultiChatboxPrompt.getPending(f.player);
  assert.ok(pending, `a menu is pending for ${label}`);
  const index = pending.options.indexOf(label);
  assert.notEqual(index, -1, `${label} in ${pending.options.join("|")}`);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }]);
  f.connection.processTurnPackets();
}

const UPGRADE_BOX = "You could upgrade that display rather than removing it.<br>Alternatively, view the Trophies menu to browse your mounted<br>trophies, and to mount more items.";
const TOP_TIER_BOX = "Rather than removing the display, you could view the Trophies menu<br>to browse your mounted trophies, and to mount more items.";
const CONFIRM_BOX = "Your trophy collection will remain safe when you remove the display,<br>but you won't be able to see it again until you build another display.";

test("Remove in building mode: box, the upgradable menu, then Cancel keeps the display (rsprox 2622 tick 344)", async (t) => {
  const f = fixture(t);
  f.house.buildingMode = true;
  await clickRemove(f);
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText(), UPGRADE_BOX);
  continueDialogue(f.player);
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.player)?.options,
    ["Remove the display", "Upgrade the display", "View trophies", "Cancel"]);
  await choose(f, "Cancel");
  assert.equal(drawn(f), TEAK_DISPLAY, "the display stays");
});

test("Remove in building mode: the top-tier menu has no Upgrade (rsprox 2622 tick 18)", async (t) => {
  const f = fixture(t, "HEAD_DISPLAY_GILDED", 56112);
  f.house.buildingMode = true;
  await clickRemove(f);
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText(), TOP_TIER_BOX);
  continueDialogue(f.player);
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.player)?.options,
    ["Remove the display", "View trophies", "Cancel"]);
  await choose(f, "Cancel");
  assert.equal(drawn(f), 56112, "the display stays");
});

test("Remove, then View trophies opens the Trophies menu", async (t) => {
  const f = fixture(t);
  f.house.buildingMode = true;
  await clickRemove(f);
  continueDialogue(f.player);
  await choose(f, "View trophies");
  assert.equal(f.player.getInterfaceId(), MENU);
});

test("Remove the display, Proceed takes it out and the mounted trophy stays collected (rsprox 2622 ticks 52-61)", async (t) => {
  const f = fixture(t);
  f.player.getInventory().add(new core.Item(STUFFED_CRAWLING_HAND), false);
  await clickTrophies(f);
  await send(f, { type: "widget_action", widgetId: SIDE_ITEMS, groupId: 911, childId: 0,
    buttonNum: 1, slot: 0, itemId: STUFFED_CRAWLING_HAND });
  assert.equal(drawn(f), CRAWLING_HAND_TEAK);
  assert.deepEqual(f.player.getAttribute("construction:trophies"), [0]);
  f.house.buildingMode = true;
  const animations = [];
  t.mock.method(f.player, "performAnimation", (animation) => { animations.push(animation.getId()); });
  await clickRemove(f);
  continueDialogue(f.player);
  await choose(f, "Remove the display");
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText(), CONFIRM_BOX);
  continueDialogue(f.player);
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.player)?.options, ["Proceed", "Cancel"]);
  await choose(f, "Proceed");
  assert.ok(animations.includes(3685), `human_throw_away played: ${animations}`);
  assert.equal(f.house.getFurnitureAt(f.location, CRAWLING_HAND_TEAK, 10), null, "the hotspot is empty");
  assert.notEqual(drawn(f), CRAWLING_HAND_TEAK, "the mounted head is gone from the display");
  assert.deepEqual(f.player.getAttribute("construction:trophies"), [0], "the trophy stays collected");
});

test("Remove the display, Cancel at Proceed keeps the display", async (t) => {
  const f = fixture(t);
  f.house.buildingMode = true;
  await clickRemove(f);
  continueDialogue(f.player);
  await choose(f, "Remove the display");
  continueDialogue(f.player);
  await choose(f, "Cancel");
  assert.equal(drawn(f), TEAK_DISPLAY, "the display stays");
});

test("Remove outside building mode is unchanged from main: nothing opens", async (t) => {
  const f = fixture(t);
  f.house.buildingMode = false;
  await clickRemove(f);
  assert.equal(f.player.getDialogueManager().getCurrent(), undefined);
  assert.equal(core.MultiChatboxPrompt.getPending(f.player), null);
  assert.equal(drawn(f), TEAK_DISPLAY, "the display stays");
});

test("Remove by a guest is unchanged from main: nothing opens", async (t) => {
  const f = fixture(t);
  f.house.buildingMode = true;
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const guest = new Player(new PlayerSession(channel));
  guest.getSession().setPlayer?.(guest);
  guest.setUsername("trophyguest2");
  guest.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(guest), true);
  guest.setRegistered(true);
  guest.setNeedsPlacement(false);
  guest.moveTo(new core.Location(f.location.x, f.location.y + 1, f.location.z));
  t.after(() => {
    core.TaskManager.cancelTasks(guest);
    core.World.getPlayers().remove(guest);
  });
  const id = drawn(f);
  const clickType = core.ObjectDefinition.forId(id).getInteractions().indexOf("Remove") + 1;
  const object = f.house.furnitureObjects.find((candidate) => candidate.getId() === id);
  const handled = PM.emitObjectInteraction({ player: guest, object, objectId: id,
    definition: core.ObjectDefinition.forId(id), clickType,
    location: { x: f.location.x, y: f.location.y, z: f.location.z }, handled: false });
  assert.equal(handled, false, "a guest's Remove is not taken over");
  assert.equal(guest.getDialogueManager().getCurrent(), undefined);
  assert.equal(core.MultiChatboxPrompt.getPending(guest), null);
  assert.equal(drawn(f), TEAK_DISPLAY, "the display stays");
});
