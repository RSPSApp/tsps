// Run after `yarn build`: node --test tests/stronghold-of-security.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { Location } = require("../dist/game/model/Location");
const { Skill } = require("../dist/game/model/Skill");
const { Sounds } = require("../dist/game/Sounds");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Item } = require("../dist/game/model/Item");
const { ItemIdentifiers: Ids } = require("../dist/util/ItemIdentifiers");
const Sos = require("../plugins/areas/strongholdofsecurity/StrongholdOfSecurity.plugin");
const Data = require("../plugins/areas/strongholdofsecurity/Data.StrongholdOfSecurity");
const Doors = require("../plugins/areas/strongholdofsecurity/Doors.StrongholdOfSecurity");
const Rewards = require("../plugins/areas/strongholdofsecurity/Rewards.StrongholdOfSecurity");
const Travel = require("../plugins/areas/strongholdofsecurity/Travel.StrongholdOfSecurity");
const Sceptre = require("../plugins/areas/strongholdofsecurity/Sceptre.StrongholdOfSecurity");
// The ladder warning is the WarningScreens plugin's (cws_warning_4).
const WarningScreens = require("../plugins/world/warningscreens/Screens.WarningScreens");

const tasks = [];
const prompts = [];
const events = [];
const sounds = [];
/** Varrock diary tiers the fake diary plugin answers as complete. */
const diaryDone = new Set();
Sounds.sendSound = (_player, sound) => sounds.push(sound.getId?.() ?? sound.id);
const registerSos = () => Sos.register(new Proxy({
  core: PluginManager.getCoreApi(),
  getTaskManager: () => ({ submit: (task) => { task.setRunning(true); tasks.push(task); } }),
  sendMultiChatboxPrompt: (player, title, ...pairs) => prompts.push({ title, pairs }),
  emitCustomEvent: (name, event) => {
    if (name === "diary:is-complete") event.complete = event.diary === "varrock" && diaryDone.has(event.tier);
    else if (name === "warning-screen:show") WarningScreens.show(event);
    else events.push({ name, ...event });
  },
}, { get: (target, key) => target[key] ?? (() => {}) }));

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  // After the cache: the sceptre hooks its items by their cache names.
  registerSos();
  RegionManager.init();
  for (const [x, y] of [[2039, 5244], [2356, 5218]]) RegionManager.loadMapFiles(x, y);
});

function createPlayer({ x = 2040, y = 5244, combat = 3, free = 28 } = {}) {
  const log = [];
  const attributes = new Map();
  const inventory = [];
  const levels = new Map(Skill.values().map((skill) => [skill, 99]));
  let location = new Location(x, y, 0);
  let chain = null;
  const movement = {
    blocked: false,
    reset() { return movement; },
    setBlockMovement(on) { movement.blocked = on; return movement; },
    isMovementBlocked: () => movement.blocked,
    didMovePreviousCycle: () => true,
  };
  let at = 0;
  const sender = {
    sendVarbit: (id, value) => { log.push(`varbit ${id}=${value}`); return sender; },
    sendInterface: (id) => { log.push(`open ${id}`); return sender; },
    sendInterfaceScript: () => sender,
    sendInterfaceDisplayState: () => sender,
    sendInterfaceRemoval: () => { log.push("close"); return sender; },
    sendJingle: (id) => { log.push(`jingle ${id}`); return sender; },
    sendTypedMessage: (type, text) => { log.push(`type ${type} ${text}`); return sender; },
    sendCreationMenu: (menu) => { log.push(`menu ${menu.getTitle?.() ?? menu.title}`); player.menu = menu; return sender; },
  };
  const player = {
    log, inventory, levels,
    getPacketSender: () => sender,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => location,
    moveTo: (to) => { location = to; log.push(`move ${to.getX()},${to.getY()},${to.getZ()}`); },
    sendMessage: (message) => log.push(message),
    performAnimation: (animation) => log.push(`anim ${animation.getId()}`),
    getMovementQueue: () => movement,
    getInventory: () => ({
      adds: (id, amount) => inventory.push([id, amount]),
      getFreeSlots: () => free,
      getAddableAmount: (item) => (free > 0 || inventory.some(([id]) => id === item.getId()) ? item.getAmount() : 0),
    }),
    getSkillManager: () => ({
      getCombatLevel: () => combat,
      getMaxLevel: () => 99,
      getCurrentLevel: (skill) => levels.get(skill),
      setCurrentLevels: (skill, level) => levels.set(skill, level),
    }),
    getHitpoints: () => levels.get(Skill.HITPOINTS),
    setHitpoints: (value) => levels.set(Skill.HITPOINTS, value),
    getDialogueManager: () => manager,
    /** The player clicks continue: the manager advances one entry, as the real one does. */
    next: () => manager.advance(),
  };
  // Like DialogueManager: an entry is shown when reached; an action entry only runs its action.
  const show = () => {
    const entry = chain?.[at];
    if (!entry) return;
    const text = entry.text ?? entry.getText?.() ?? null;
    if (text !== null) log.push(`say ${entry.name ? `${entry.name}|` : ""}${text}`);
    else entry.send(player);
  };
  const manager = {
    startDialogues: (builder) => { chain = [...builder.getDialogues().values()]; at = 0; show(); },
    advance: () => { at++; show(); },
  };
  return player;
}

const runTicks = (n = 1) => { for (let i = 0; i < n; i++) for (const task of tasks.filter((t) => t.isRunning())) task.tick(); };
const door = (x, y) => (MapObjects.mapObjects.get(MapObjects.getHash(x, y, 0)) ?? []).find((o) => o.getType() === 0);
/** Opens a door as a player already standing at it (no arrive delay). */
const openDoor = (player, object) => {
  player.getMovementQueue().didMovePreviousCycle = () => false;
  return Doors.open({ player, object, definition: { getName: () => CacheDefinitions.getObject(object.getId()).name } });
};

test("the data: every object and boot item as the cache names it, 35 questions with responses", () => {
  const name = (id) => CacheDefinitions.getObject(id).name;
  assert.equal(name(Data.DATA.entrance.object), "Entrance");
  for (const floor of Data.DATA.floors) {
    assert.equal(name(floor.portal), "Portal");
    if (floor.down) assert.ok(["Ladder", "Dripping vine"].includes(name(floor.down)));
    for (const id of floor.up) assert.ok(["Ladder", "Dripping vine", "Bone Chain", "Boney ladder"].includes(name(id)));
    for (const id of floor.ropeUp ?? []) assert.ok(["Spikey chain", "Rope", "Goo covered vine"].includes(name(id)));
  }
  assert.deepEqual(Data.DATA.boots.map((boot) => CacheDefinitions.getItem(boot.item).name), Data.DATA.boots.map((boot) => boot.name));
  assert.equal(Data.DATA.questions.length, 35);
  for (const question of Data.DATA.questions) {
    assert.ok(question.options.length >= 2, question.question);
    for (const option of question.options) assert.ok(option.text && option.response, question.question);
  }
  const pin = Data.DATA.questions.find((question) => question.question === "What is an example of a good bank PIN?");
  assert.deepEqual(pin.options.map((option) => option.text), [
    "Your real life bank PIN.", "Your birthday.", "The birthday of a famous person or event.",
  ], "Wiki: Transcript:Gate of War");
  assert.deepEqual(pin.options.map((option) => option.response.split(/[.!]/)[0]), [
    "This is a bad idea as if someone happens to find out your bank PIN on Old School RuneScape, they then have your real life bank PIN",
    "Not a good idea",
    "Well done",
  ], "each option keeps its own response");
});

test("as captured: a door speaks with its floor's door NPC as the head, door_chathead, under its name", () => {
  const { DoorChatDialogue } = require("../plugins/areas/strongholdofsecurity/Dialogues.StrongholdOfSecurity");
  const calls = [];
  const sender = new Proxy({}, { get: (_t, method) => (...args) => { calls.push([method, ...args]); return sender; } });
  new DoorChatDialogue(0, 2495, "Rickety Door", "Correct!").send({ getPacketSender: () => sender });
  assert.deepEqual(calls.slice(0, 5), [
    ["sendTypedMessage", 114, "Rickety Door|Correct!"],
    ["sendChatboxInterface", 231],
    ["sendNpcHeadOnInterface", 2495, (231 << 16) | 2],
    ["sendInterfaceAnimation", (231 << 16) | 2, 4281],
    ["sendString", "Rickety Door", (231 << 16) | 4],
  ]);
  const npc = (id) => CacheDefinitions.getNpc(id).name;
  assert.deepEqual(Data.DATA.floors.map((floor) => npc(floor.doorHead)), ["Gate of War", "Ricketty door", "Oozing barrier", "Portal of Death"]);
});

test("as captured: entering the gap is free - busy, drag, sound; the move a tick later; then appear", () => {
  const player = createPlayer({ x: 2040, y: 5244 });
  tasks.length = 0;
  sounds.length = 0;
  openDoor(player, door(2039, 5244));
  assert.deepEqual(player.log, ["varbit 12393=1", "anim 4282"]);
  assert.deepEqual(sounds, [2858]);
  player.log.length = 0;
  runTicks();
  assert.deepEqual(player.log, ["move 2039,5244,0"]);
  player.log.length = 0;
  runTicks();
  assert.deepEqual(player.log, ["varbit 12393=0", "anim 4283"]);
});

test("as captured: leaving the gap asks; any answer gives its response and opens the door; that door may ask again", (t) => {
  let roll = 0.5;
  t.mock.method(Math, "random", () => roll);
  const player = createPlayer({ x: 2039, y: 5244 });
  tasks.length = 0;
  prompts.length = 0;
  openDoor(player, door(2039, 5244));
  assert.match(player.log[0], /^say Rickety Door\|To pass you must answer me this: /);
  while (!prompts.length) player.next();
  const { pairs } = prompts.at(-1);
  const wrong = pairs.findIndex((entry, index) => index % 2 === 0 && !/^Correct/.test(Data.DATA.questions.find((q) => q.options.some((o) => o.text === entry))?.options.find((o) => o.text === entry)?.response ?? ""));
  pairs[(wrong >= 0 ? wrong : 0) + 1]();
  assert.match(player.log.at(-1), /^say Rickety Door\|/);
  player.log.length = 0;
  player.next();
  assert.deepEqual(player.log, ["close", "varbit 12393=1", "anim 4282"], "even a wrong answer passes");
  player.log.length = 0;
  runTicks();
  assert.deepEqual(player.log, ["move 2040,5244,0"], "a tick later (rsprox 911377, ticks 2730-2731)");
  player.log.length = 0;
  runTicks();
  assert.deepEqual(player.log, ["varbit 12393=0", "anim 4283"]);
  // Back in and out again through the door just answered: each way out rolls again.
  const inAndOut = () => {
    openDoor(player, door(2039, 5244));
    runTicks(2);
    player.log.length = 0;
    openDoor(player, door(2039, 5244));
    return player.log.some((line) => line.startsWith("say "));
  };
  assert.equal(inAndOut(), true, "asks, though it was just answered");
  roll = 0.29;
  player.moveTo(new Location(2040, 5244, 0));
  assert.equal(inAndOut(), false, "a free pass");
});

test("a door may give one of its two tips before the question (Wiki, Transcript:Gate of War)", (t) => {
  const rolls = [];
  t.mock.method(Math, "random", () => rolls.shift() ?? 0.5);
  const leave = (...next) => {
    rolls.push(...next);
    prompts.length = 0;
    const player = createPlayer({ x: 2039, y: 5244 });
    openDoor(player, door(2039, 5244));
    return player;
  };
  for (const [roll, tip] of [
    [0, "Why not upgrade to a Jagex Account for the latest two-factor authentication options?"],
    [0.99, "Don't forget to set up two-factor authentication options for your account!"],
  ]) {
    const player = leave(0.5, 0, roll); // asks, with a tip: this one
    assert.deepEqual(player.log, [`say Rickety Door|${tip}`]);
    player.next();
    assert.match(player.log.at(-1), /^say Rickety Door\|To pass you must answer me this: /);
    while (!prompts.length) player.next();
    assert.ok(prompts.at(-1).pairs.length > 0, "the question's own options");
  }
  assert.match(leave(0.5, 0.02).log[0], /^say Rickety Door\|To pass/, "mostly there is no tip");
  tasks.length = 0;
});

test("three in ten ways out pass without a question; no way in asks (estimate from recordings)", (t) => {
  let seed = 1;
  t.mock.method(Math, "random", () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646);
  const asks = (x) => {
    const player = createPlayer({ x, y: 5244 });
    openDoor(player, door(2039, 5244));
    return player.log.some((line) => line.startsWith("say "));
  };
  let asked = 0;
  for (let i = 0; i < 2000; i++) asked += asks(2039);
  assert.ok(asked > 1330 && asked < 1470, `${asked} of 2000 asked`);
  for (let i = 0; i < 100; i++) assert.equal(asks(2040), false, "the way in");
  tasks.length = 0;
});

test("nothing asks once the Stronghold is complete (Wiki)", (t) => {
  t.mock.method(Math, "random", () => 0.99);
  const player = createPlayer({ x: 2037, y: 5244 });
  openDoor(player, door(2037, 5244));
  assert.match(player.log[0], /^say Rickety Door\|To pass/);
  const most = createPlayer({ x: 2037, y: 5244 });
  most.setAttribute(Data.CLAIMED_ATTRIBUTE, [0, 1, 2]);
  openDoor(most, door(2037, 5244));
  assert.ok(most.log.some((line) => line.startsWith("say ")), "three rewards are not enough");
  const done = createPlayer({ x: 2037, y: 5244 });
  done.setAttribute(Data.CLAIMED_ATTRIBUTE, [0, 1, 2, 3]);
  openDoor(done, door(2037, 5244));
  assert.ok(!done.log.some((line) => line.startsWith("say ")));
  assert.equal(Doors.partnerOf(door(2356, 5218), "Portal of Death").getLocation().getY(), 5221, "the death floor's pairs too");
});

test("as captured: a chest speaks, then the emote, coins and jingle; once only; Box of Health restores", () => {
  const player = createPlayer();
  player.levels.set(Skill.ATTACK, 10);
  sounds.length = 0;
  Rewards.open({ player, definition: { getName: () => "Box of Health" } });
  assert.deepEqual(sounds, [1247]);
  assert.equal(player.log[0], "say The box hinges creak and appear to be forming audible words....");
  player.log.length = 0;
  player.next(); // one click: the reward, then straight on to the congratulations
  assert.deepEqual(player.log, [
    "varbit 2311=1",
    "You feel refreshed and renewed.",
    "jingle 177",
    "say ...congratulations adventurer, you have been deemed worthy of this reward. You have also unlocked the Idea emote!",
  ]);
  assert.deepEqual(player.inventory, [[995, 5000]]);
  assert.equal(player.levels.get(Skill.ATTACK), 99);
  player.log.length = 0;
  Rewards.open({ player, definition: { getName: () => "Box of Health" } });
  assert.deepEqual(player.log, ["say You have already claimed your reward from this level."]);
});

test("as captured: the Cradle of Life speaks, shows the boots, offers all three; the first pair unlocks Stamp Foot", () => {
  const player = createPlayer();
  Rewards.open({ player, definition: { getName: () => "Cradle of Life" } });
  for (let i = 0; i < 4; i++) player.next();
  assert.ok(player.log.includes("menu Select the boots you want."));
  assert.equal(player.menu.getOptions().mode, 23, "the recorded boots menu mode (script 2046 mode 23)");
  assert.deepEqual(player.menu.getItems?.() ?? player.menu.items, [9005, 9006, 28672]);
  player.log.length = 0;
  player.menu.execute(28672, 1);
  assert.deepEqual(player.log.slice(0, 2), ["varbit 2312=1", "jingle 158"]);
  assert.equal(player.log.at(-1), "say You claim your prize: Fancier boots<br>You have unlocked the 'Stamp Foot' emote.");
  player.log.length = 0;
  Rewards.claimBoots(player, Data.FLOORS[3], 9005);
  assert.equal(player.log.at(-1), "say You claim your prize: Fancy boots", "more boots any time");
  assert.deepEqual(player.inventory, [[28672, 1], [9005, 1]]);
});

test("as captured: the boots menu's amount is the free inventory space, starting at 1", () => {
  const player = new Player(null);
  player.getSession = () => ({ sendClientPacket: () => true, write: () => true });
  for (let slot = 0; slot < 17; slot++) player.getInventory().setItem(slot, new Item(Ids.BRONZE_DAGGER, 1));
  const scripts = [];
  const sender = player.getPacketSender();
  const sendInterfaceScript = sender.sendInterfaceScript.bind(sender);
  sender.sendInterfaceScript = (id, args) => { scripts.push([id, args]); return sendInterfaceScript(id, args); };
  Rewards.searchCradle(player, Data.FLOORS[3]);
  for (let i = 0; i < 4; i++) player.getDialogueManager().advance();
  const menu = scripts.find(([id]) => id === 2046)?.[1];
  assert.ok(menu, "the boots menu opened");
  // rsprox_transcripts/234/03275.txt: 17 items held, values [23, ..., 11, boots..., 1].
  assert.equal(menu[0], 23);
  assert.equal(menu[2], 11, "maxAmount: 11 free slots");
  assert.equal(menu.at(-1), 1, "lastAmount");
});

test("as captured: the ladder down warns, then climbs; floor 2 completes the Varrock diary task", () => {
  const player = createPlayer();
  tasks.length = 0;
  events.length = 0;
  Travel.climbDown({ player, object: { getId: () => 20785 } });
  assert.deepEqual(player.log, ["varbit 3854=1", "open 579"]);
  player.log.length = 0;
  WarningScreens.click({ player, buttonId: (579 << 16) | 17 });
  assert.deepEqual(player.log, ["close", "anim 828"]);
  player.log.length = 0;
  runTicks();
  assert.deepEqual(player.log, ["type 105 You climb down the ladder to the next level.", "move 2042,5245,0"], "a spam line (rsprox 1723, 3211)");
  assert.deepEqual(events.map((e) => [e.name, e.diary, e.task]), [["diary:task", "varrock", "enter-the-second-level-of-the-stronghold-of-secu"]]);
  // "Don't ask me this again", offered once it has been shown six times.
  player.setAttribute("warning-screens:warning-4", 6);
  WarningScreens.click({ player, buttonId: (579 << 16) | 20 });
  player.log.length = 0;
  Travel.climbDown({ player, object: { getId: () => 19004 } });
  assert.deepEqual(player.log, ["anim 828"]);
});

test("portals need the floor done (or the Wiki's combat level); entrance, up-ladders and the bone chain", () => {
  // Wiki: floors 1-3 let a high enough combat level take the portal even before the reward is
  // claimed (floor 1 from 26, floor 2 from 51, floor 3 from 76). That is the "first portal right
  // away" in issue #1811, not a bug; below the level it is refused.
  for (const floor of Data.FLOORS.slice(0, 3)) {
    const below = createPlayer({ combat: floor.portalCombat - 1 });
    Travel.usePortal({ player: below, object: { getId: () => floor.portal } });
    assert.deepEqual(below.log, ["You are not of sufficient experience to take the shortcut through this level."], `floor ${floor.name} below ${floor.portalCombat}`);
    const at = createPlayer({ combat: floor.portalCombat });
    Travel.usePortal({ player: at, object: { getId: () => floor.portal } });
    assert.deepEqual(at.log, [
      "type 105 You enter the portal to be whisked through to the treasure room.",
      `move ${floor.treasure.join(",")}`,
    ], `floor ${floor.name} at ${floor.portalCombat}`);
  }
  const death = createPlayer({ combat: 126 });
  Travel.usePortal({ player: death, object: { getId: () => 23922 } });
  assert.deepEqual(death.log, ["You must have completed this level to take this shortcut."], "floor 4: only once done");

  const player = createPlayer();
  Travel.enter({ player, object: { getId: () => 20790 } });
  assert.deepEqual(player.log, ["move 1859,5243,0", "say You squeeze through the hole and find a ladder a few feet down leading into the Stronghold of Security."]);
  assert.equal(Travel.enter({ player, object: { getId: () => 1 } }), false, "other entrances are not ours");
  events.length = 0;
  Travel.climbUp({ player, object: { getId: () => 19003 } });
  assert.equal(events[0].name, "ladders:climbUp");
  assert.equal(`${events[0].destination.getX()},${events[0].destination.getY()}`, "1859,5243", "floor 2's ladder lands at the start of floor 1");
  events.length = 0;
  Travel.climbUp({ player, object: { getId: () => 23705 } });
  assert.equal(`${events[0].destination.getX()},${events[0].destination.getY()}`, "2042,5245",
    "Wiki: the Dripping vine climbs back to the start of the Catacomb of Famine");
  player.log.length = 0;
  tasks.length = 0;
  assert.equal(Travel.climbUp({ player, object: { getId: () => 23732 } }), true);
  assert.deepEqual(player.log, [], "after the arrive delay");
  const seen = [];
  for (let i = 0; i < 4; i++) {
    runTicks();
    seen.push(player.log.splice(0).join(" + "));
  }
  assert.deepEqual(seen, [
    "anim 828",
    "type 105 You shin up the rope, squeeze through a passage then climb a ladder.",
    "type 105 You climb up the ladder which seems to twist and wind in all directions. + move 3081,3421,0",
    "",
  ], "as captured (1723): the animation, then a spam line each tick, the second with the move");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "the hold ends with the climb");
  events.length = 0;
  Travel.climbUp({ player, object: { getId: () => 23921 } });
  assert.equal(`${events[0].destination.getX()},${events[0].destination.getY()},${events[0].destination.getZ()}`, "2123,5252,0",
    "floor 4's Boney ladder lands at the start of floor 3");
  assert.equal(Travel.climbDown({ player, object: { getId: () => 1 } }), false, "other ladders fall through");
});

/** A container holding [id, amount] slots, with the methods the sceptre uses. */
function fakeContainer(contents = []) {
  const slots = contents.map(([id, amount = 1]) => ({ id, amount }));
  const wrap = (slot) => slot && { getId: () => slot.id, setId: (id) => { slot.id = id; } };
  return {
    slots,
    ids: () => slots.filter(Boolean).map((slot) => slot.amount > 1 ? `${slot.id}x${slot.amount}` : `${slot.id}`),
    get: (index) => wrap(slots[index]),
    getItems: () => slots.map(wrap),
    getSlotForItemId: (id) => slots.findIndex((slot) => slot?.id === id),
    contains: (id) => slots.some((slot) => slot?.id === id),
    getAmount: (id) => slots.filter((slot) => slot?.id === id).reduce((sum, slot) => sum + slot.amount, 0),
    deleteAtSlot: (index) => { slots[index] = null; },
    delete: (id, amount) => {
      const slot = slots.find((entry) => entry?.id === id);
      slot.amount -= amount;
      if (slot.amount <= 0) slots[slots.indexOf(slot)] = null;
    },
    adds: (id, amount) => {
      const stack = slots.find((slot) => slot?.id === id && id === Ids.BONE_FRAGMENTS);
      if (stack) stack.amount += amount;
      else slots.push({ id, amount });
    },
    refreshItems: () => {},
  };
}

function sceptrePlayer(inventory = [], { bank = [] } = {}) {
  const player = createPlayer();
  const inv = fakeContainer(inventory);
  const worn = fakeContainer();
  const banks = [fakeContainer(bank)];
  Object.assign(player, { inv, worn, getInventory: () => inv, getEquipment: () => worn, getBanks: () => banks });
  return player;
}

const use = (player, used, usedWith) => ({
  player,
  usedItemId: used, usedItemSlot: player.inv.getSlotForItemId(used),
  usedWithItemId: usedWith, usedWithItemSlot: player.inv.getSlotForItemId(usedWith),
});

test("as captured: the pieces combine with their item boxes; the sceptre starts full (Wiki: 10)", () => {
  const player = sceptrePlayer([[Ids.LEFT_SKULL_HALF], [Ids.RIGHT_SKULL_HALF], [Ids.TOP_OF_SCEPTRE], [Ids.BOTTOM_OF_SCEPTRE]]);
  player.setAttribute(Sceptre.SPENT_ATTRIBUTE, 7);
  Sceptre.combine(use(player, Ids.LEFT_SKULL_HALF, Ids.RIGHT_SKULL_HALF));
  Sceptre.combine(use(player, Ids.TOP_OF_SCEPTRE, Ids.BOTTOM_OF_SCEPTRE));
  Sceptre.combine(use(player, Ids.RUNED_SCEPTRE, Ids.STRANGE_SKULL));
  assert.deepEqual(player.inv.ids(), [`${Ids.SKULL_SCEPTRE}`]);
  assert.deepEqual(player.log.filter((line) => line.startsWith("say")), [
    "say The two halves of the skull fit perfectly, they appear to have a fixing point, perhaps they are to be mounted on something?",
    "say The two halves of the sceptre fit perfectly. It appears to be designed to have something on top.",
    "say The skull fits perfectly atop the sceptre. You feel there is great magical power at work here, and that the sceptre has 10 charges.",
  ]);
  assert.equal(Sceptre.combine(use(player, Ids.SKULL_SCEPTRE, Ids.SKULL_SCEPTRE)), false, "not a combine");
});

test("Wiki: each Varrock diary tier adds 4 charges, and 1 to every piece", () => {
  const player = sceptrePlayer();
  assert.equal(Sceptre.maxCharges(player), 10);
  assert.deepEqual(["LEFT_SKULL_HALF", "RIGHT_SKULL_HALF", "STRANGE_SKULL", "RUNED_SCEPTRE", "SKULL_SCEPTRE"].map((name) => Sceptre.pieceValue(player, name)), [5, 3, 8, 6, 14]);
  diaryDone.add("easy").add("medium");
  try {
    assert.equal(Sceptre.maxCharges(player), 18);
    assert.equal(Sceptre.charges(player), 18, "charges are kept as charges spent");
    assert.deepEqual(["LEFT_SKULL_HALF", "STRANGE_SKULL", "SKULL_SCEPTRE"].map((name) => Sceptre.pieceValue(player, name)), [7, 12, 22]);
  } finally {
    diaryDone.clear();
  }
});

test("Wiki: only an imbued sceptre takes pieces and fragments, up to its maximum; a chisel makes fragments", () => {
  const player = sceptrePlayer([[Ids.SKULL_SCEPTRE_I_], [Ids.LEFT_SKULL_HALF], [Ids.TOP_OF_SCEPTRE], [Ids.BONE_FRAGMENTS, 20], [Ids.CHISEL], [Ids.RUNED_SCEPTRE]]);
  player.setAttribute(Sceptre.SPENT_ATTRIBUTE, 9);
  Sceptre.rechargeWithPiece(use(player, Ids.LEFT_SKULL_HALF, Ids.SKULL_SCEPTRE_I_));
  assert.equal(Sceptre.charges(player), 6);
  assert.equal(player.log.at(-1), "<col=7f00ff>Your Skull Sceptre has 6 charges left.</col>");
  Sceptre.rechargeWithFragments(use(player, Ids.BONE_FRAGMENTS, Ids.SKULL_SCEPTRE_I_));
  assert.equal(Sceptre.charges(player), 10);
  assert.equal(player.inv.getAmount(Ids.BONE_FRAGMENTS), 16, "only the fragments needed are used");
  Sceptre.rechargeWithPiece(use(player, Ids.TOP_OF_SCEPTRE, Ids.SKULL_SCEPTRE_I_));
  assert.ok(player.inv.contains(Ids.TOP_OF_SCEPTRE), "a full sceptre takes nothing");
  Sceptre.chisel(use(player, Ids.CHISEL, Ids.RUNED_SCEPTRE));
  assert.equal(player.inv.getAmount(Ids.BONE_FRAGMENTS), 22);
  assert.equal(player.inv.contains(Ids.RUNED_SCEPTRE), false);
  assert.equal(Sceptre.chisel(use(player, Ids.CHISEL, Ids.SKULL_SCEPTRE_I_)), false, "the imbued sceptre is not chiselled");
});

// Wiki (Skull sceptre): Solztun imbues it with the boots "(equipped or in your inventory)".
test("Solztun offers the imbue with the boots worn, not only carried", () => {
  const player = sceptrePlayer([[Ids.SKULL_SCEPTRE]]);
  player.worn.slots.push({ id: Ids.FIGHTING_BOOTS, amount: 1 });
  const definition = { getName: () => "Solztun" };
  const ask = (stepId) => Sceptre.solztunCondition({ player, definition, stepId });
  assert.equal(ask("KfXhQ0"), true, "the imbue option shows with worn boots");
  assert.equal(ask("eL1jmV"), true);
  assert.equal(ask("DM2B8U"), true);
});

test("Solztun: banked fancy or fighting boots count, a boots placeholder in a real bank does not", () => {
  const player = new Player(null);
  const definition = { getName: () => "Solztun" };
  const ask = (stepId) => Sceptre.solztunCondition({ player, definition, stepId });
  const bank = player.getBank(0);
  bank.setItem(0, new (PluginManager.getCoreApi().Item)(Ids.FIGHTING_BOOTS, 0));
  assert.equal(bank.contains(Ids.FIGHTING_BOOTS), true, "the real bank keeps the amount-0 placeholder");
  assert.deepEqual(["UHYEnR", "gvVmMn"].map(ask), [false, true], "a placeholder is no boots");
  bank.setItem(0, new (PluginManager.getCoreApi().Item)(Ids.FIGHTING_BOOTS, 1));
  assert.deepEqual(["UHYEnR", "gvVmMn"].map(ask), [true, false], "banked boots count");
  // The transcript's own condition names Fancier boots too ("Fancy boots, Fighting boots, or Fancier boots").
  bank.setItem(0, new (PluginManager.getCoreApi().Item)(Ids.FANCIER_BOOTS, 1));
  assert.deepEqual(["UHYEnR", "gvVmMn"].map(ask), [true, false], "banked fancier boots count");
});

test("transcript: Solztun's imbue needs the sceptre and boots, and imbues every sceptre the player has", () => {
  const player = sceptrePlayer([[Ids.SKULL_SCEPTRE], [Ids.FIGHTING_BOOTS]], { bank: [[Ids.SKULL_SCEPTRE]] });
  const definition = { getName: () => "Solztun" };
  const ask = (stepId) => Sceptre.solztunCondition({ player, definition, stepId });
  assert.deepEqual(["KfXhQ0", "DM2B8U", "kXhUXq", "Z90S7u", "VjwWD6"].map(ask), [true, true, false, true, false]);
  assert.equal(Sceptre.solztunCondition({ player, definition: { getName: () => "Bob" }, stepId: "KfXhQ0" }), null);
  const action = { player, definition, stepId: "ZHlxEk", handled: false };
  Sceptre.solztunAction(action);
  assert.equal(action.handled, true);
  assert.deepEqual(player.inv.ids(), [`${Ids.SKULL_SCEPTRE_I_}`, `${Ids.FIGHTING_BOOTS}`]);
  assert.deepEqual(player.getBanks()[0].ids(), [`${Ids.SKULL_SCEPTRE_I_}`]);
  assert.ok(player.log.includes("varbit 5638=1"));
  assert.equal(ask("KfXhQ0"), false, "nothing left to imbue");
});
