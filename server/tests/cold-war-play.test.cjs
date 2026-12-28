// Run after `yarn build`: node --test tests/cold-war-play.test.cjs
// Cold War played by real Players with every plugin loaded: what a scene commits when a logout cuts it short, the
// bird hide's materials, the Icelords' pen, the suit's slots and the Penguin Agility Course's icicles and sounds.
// Sounds and lines: the user's revision 243.1 capture (ColdWar.bin) and recordings 1858 and 2598.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const STAGE = "quest.cold_war.stage";
const KGP = "cold-war:kgp";
const HIDE = "cold-war:hide";
const SCENE = "cold-war:scene-exit";
const SUIT = 10595;
const PENGUIN = 846;
const PEN = [2645, 10424, 0];
let core, I;
let nextIndex = 2510;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function character(t, { stage, at, suit = false, attributes = {} }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(`coldwar${player.getIndex()}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setRegistered(true);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.setAttribute("cold-war:save-version", 2);
  player.setAttribute(STAGE, stage);
  for (const [key, value] of Object.entries(attributes)) player.setAttribute(key, value);
  if (suit) player.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(SUIT, 1));
  const messages = [];
  const sounds = [];
  const sender = player.getPacketSender();
  t.mock.method(player, "sendMessage", (line) => { messages.push(line); });
  const sendSoundEffect = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (id, loops, delay = 0, ...rest) => (sounds.push([id, delay]), sendSoundEffect(id, loops, delay, ...rest)));
  const login = () => PM.emitPlayerLogin({ player, username: player.getUsername() });
  const logout = () => {
    // As Player.onLogout does: out of the area, then the hooks.
    const area = player.getArea();
    if (area) PM.callArea(area, "leave", player, true);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
  };
  login();
  t.after(() => {
    logout();
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  const turn = (count = 1) => {
    for (let n = 0; n < count; n++) {
      player.resetUpdating();
      core.World.processCycle = (core.World.processCycle + 1) & 0x7fffffff;
      core.TaskManager.process();
      connection.processTurnPackets();
      const queue = player.getMovementQueue();
      queue.beginCycle();
      if (queue.hasPendingWork()) queue.process();
      core.TaskManager.processWalkTo(player.getIndex());
    }
  };
  /** Queues a client packet for the player's next turn. */
  const queue = (packet) => connection.dispatch([packet]);
  const send = async (packet) => { await connection.dispatch([packet]); turn(); };
  const next = () => {
    const group = sender.getChatboxGroupId();
    return send({ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 });
  };
  /** Continues lines and passes scene waits until `done()`. */
  const until = async (done, what) => {
    for (let n = 0; n < 120; n++) {
      if (done()) return;
      if (MultiChatboxPrompt.getPending(player) || !player.getDialogueManager().isActive()) turn();
      else await next();
    }
    assert.fail(`never reached: ${what}`);
  };
  const choose = async (text) => {
    await until(() => MultiChatboxPrompt.getPending(player) || player.getDialogueManager().getCurrent()?.getOptions, `a menu with ${text}`);
    const options = MultiChatboxPrompt.getPending(player)?.options ?? player.getDialogueManager().getCurrent().getOptions();
    const index = options.findIndex((option) => (option.text ?? option) === text);
    assert.ok(index >= 0, `${text} in ${JSON.stringify(options)}`);
    await send({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: index + 1 });
  };
  const talk = (npcId) => {
    const npc = core.NPC.create(npcId, player.getLocation().clone());
    const event = { player, npc, definition: npc.getCurrentDefinition(player), npcId, npcIndex: npc.getIndex(), clickType: 1, option: "Talk-to", handled: false };
    PM.emitNpcInteraction(event);
    assert.equal(event.handled, true, `npc ${npcId} answers`);
  };
  const object = (id, x, y, z = 1) => {
    const event = { player, objectId: id, option: "Cross", clickType: 1, location: { x, y, z }, handled: false,
      object: { getId: () => id, getDefinition: () => undefined, getLocation: () => new core.Location(x, y, z) } };
    PM.emitObjectInteraction(event);
    return event.handled;
  };
  const where = () => { const l = player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
  const place = (x, y, z) => {
    player.moveTo(new core.Location(x, y, z)); // runs the location change hooks
    player.needsPlacement = false;
  };
  const worn = (slot) => player.getEquipment().getItems()[slot]?.getId() ?? -1;
  const give = (id, amount = 1) => player.getInventory().adds(id, amount);
  const carried = (id) => player.getInventory().getAmount(id);
  const attr = (key) => player.getAttribute(key);
  return { player, messages, sounds, login, logout, turn, queue, until, choose, talk, object, where, place, worn, give, carried, attr };
}

test("a logout during the bards' song leaves the booth unguarded", async (t) => {
  const f = character(t, { stage: 115, at: [2667, 10397, 0], suit: true, attributes: { [KGP]: 1 } });
  f.give(I.COWBELLS);
  f.give(I.PENGUIN_BONGOS);
  f.talk(core.NpcIdentifiers.PING_3);
  await f.choose("Yes.");
  await f.until(() => f.attr(SCENE), "the bards' scene");
  assert.equal(f.attr(STAGE), 120);
  assert.equal(f.attr(KGP), 1, "he leaves as the scene ends");
  f.logout();
  f.login();
  assert.equal(f.attr(KGP), 2);
  assert.deepEqual(f.where(), [2662, 10396, 0]);
});

// Cold War's Larry hook is by name and now takes only its own Larrys (827, 828, 829, 1980); Falador's Larry
// (10418) falls through to Mahogany Homes (mahogany-homes-contract-work.test.cjs covers his line).
test("Talk-to on the zoo Larry still opens Cold War's conversation", async (t) => {
  const f = character(t, { stage: 0, at: [2597, 3266, 0] });
  f.talk(core.NpcIdentifiers.LARRY);
  await f.until(() => MultiChatboxPrompt.getPending(f.player) || f.player.getDialogueManager().getCurrent(), "Larry's conversation");
});

test("Larry at the Rellekka boat talks of My Arm to a player who has asked My Arm along, not before or after", async (t) => {
  const FRIENDS = "quest.making_friends_with_my_arm.stage";
  const asked = async (stage) => {
    const f = character(t, { stage: 135, at: [2707, 3733, 0], attributes: { [FRIENDS]: stage } });
    f.talk(core.NpcIdentifiers.LARRY_2);
    await f.until(() => MultiChatboxPrompt.getPending(f.player) || f.player.getDialogueManager().getCurrent()?.getOptions, "Larry's menu");
    const options = MultiChatboxPrompt.getPending(f.player)?.options ?? f.player.getDialogueManager().getCurrent().getOptions();
    return options.some((option) => (option.text ?? option) === "Can I transport My Arm in your boat?");
  };
  assert.deepEqual([await asked(5), await asked(10), await asked(20), await asked(200)], [false, true, true, false]);
});

test("whatever the player says about the patrol, Larry goes on to his plan", async (t) => {
  // State.ColdWar.js: OBSERVED 15, PLAN 20. "That's crazy!" is the answer Quest Helper gives.
  for (const answer of ["That's crazy!", "It did seem rather suspicious."]) {
    const f = character(t, { stage: 15, at: [2665, 3986, 1] });
    f.talk(core.NpcIdentifiers.LARRY_3);
    await f.choose(answer);
    await f.until(() => !MultiChatboxPrompt.getPending(f.player) && !f.player.getDialogueManager().isActive(), "the end of the talk");
    assert.equal(f.attr(STAGE), 20, answer);
  }
});

test("a save stranded at the booth before this fix is freed at login", (t) => {
  assert.equal(character(t, { stage: 120, at: [2662, 10396, 0], attributes: { [KGP]: 1 } }).attr(KGP), 2);
  assert.equal(character(t, { stage: 115, at: [2662, 10396, 0], attributes: { [KGP]: 1 } }).attr(KGP), 1);
  assert.equal(character(t, { stage: 135, at: [2662, 10396, 0], attributes: { [KGP]: 0 } }).attr(KGP), 0);
});

test("a logout during Pax's scene counts as caught: in the pen at 125, without the suit", async (t) => {
  for (const when of ["as it opens", "once the suit is taken"]) {
    const f = character(t, { stage: 120, at: [2671, 10418, 0], suit: true, attributes: { [KGP]: 2 } });
    assert.equal(f.player.getNpcTransformationId(), PENGUIN);
    f.place(2673, 10418, 0);
    assert.ok(f.messages.includes("You are caught."));
    await f.until(() => f.attr(SCENE), "Pax's scene");
    if (when !== "as it opens") await f.until(() => f.player.getNpcTransformationId() !== PENGUIN, "the suit taken");
    assert.equal(f.attr(STAGE), 120, when);
    f.logout();
    f.login();
    assert.equal(f.attr(STAGE), 125, when);
    assert.deepEqual(f.where(), PEN, when);
    assert.equal(f.worn(core.Equipment.CAPE_SLOT), -1, when);
    assert.equal(f.carried(SUIT), 0, when);
    assert.notEqual(f.player.getNpcTransformationId(), PENGUIN, when);
  }
});

test("a save made inside Pax's scene (a crash) is also caught at login", (t) => {
  const f = character(t, { stage: 120, at: [8650, 1609, 0], suit: true, attributes: { [KGP]: 2, [SCENE]: PEN } });
  assert.equal(f.attr(STAGE), 125);
  assert.deepEqual(f.where(), PEN);
  assert.equal(f.worn(core.Equipment.CAPE_SLOT), -1);
  assert.equal(f.carried(SUIT), 0);
});

test("Pax's scene played through ends in the pen at 125", async (t) => {
  const f = character(t, { stage: 120, at: [2671, 10418, 0], suit: true, attributes: { [KGP]: 2 } });
  f.place(2673, 10418, 0);
  await f.until(() => f.attr(SCENE), "Pax's scene");
  await f.until(() => f.attr(STAGE) === 125, "stage 125");
  assert.deepEqual(f.where(), PEN);
  assert.equal(f.carried(SUIT), 0);
});

test("whoever leaves the pen before an Icelord is dead is sent back on the iceberg", (t) => {
  const f = character(t, { stage: 125, at: [2706, 3735, 0] });
  f.place(2660, 3989, 1);
  assert.deepEqual(f.where(), PEN);
  const free = character(t, { stage: 130, at: [2706, 3735, 0] });
  free.place(2660, 3989, 1);
  assert.deepEqual(free.where(), [2660, 3989, 1]);
});

test("the bird hide needs its materials when it is built, not only when it is clicked", (t) => {
  const build = (f) => PM.emitItemOnObject({ player: f.player, itemId: I.OAK_PLANK, item: new core.Item(I.OAK_PLANK, 1), slot: 0, objectId: 21179,
    location: { x: 2669, y: 3991, z: 1 }, object: { getId: () => 21179, getDefinition: () => core.ObjectDefinition.forId(21179), getLocation: () => new core.Location(2669, 3991, 1) }, handled: false });
  const f = character(t, { stage: 5, at: [2668, 3991, 1] });
  f.give(I.OAK_PLANK, 10); f.give(I.STEEL_NAILS, 10); f.give(I.HAMMER);
  build(f);
  f.turn();
  f.player.getInventory().deleteNumber(I.OAK_PLANK, 10);
  f.turn(6);
  assert.ok(!f.attr(HIDE), "no planks, no hide");
  assert.equal(f.carried(I.STEEL_NAILS), 10);
  f.give(I.OAK_PLANK, 10);
  build(f);
  f.turn(6);
  assert.equal(f.attr(HIDE), 1);
  assert.equal(f.carried(I.OAK_PLANK), 0);
  assert.equal(f.carried(I.STEEL_NAILS), 0);
});

test("the bongos need an unboosted 30 Crafting", (t) => {
  const f = character(t, { stage: 115, at: [2660, 3989, 1] });
  const skills = f.player.getSkillManager();
  const make = () => PM.emitItemOnItem({ player: f.player, usedItem: new core.Item(I.LEATHER, 1), usedItemId: I.LEATHER, usedItemSlot: 0,
    usedWithItem: new core.Item(I.MAHOGANY_PLANK, 1), usedWithItemId: I.MAHOGANY_PLANK, usedWithItemSlot: 1, handled: false });
  f.give(I.LEATHER); f.give(I.MAHOGANY_PLANK);
  skills.setMaxLevel(core.Skill.CRAFTING, 29);
  skills.setCurrentLevels(core.Skill.CRAFTING, 34);
  make();
  assert.equal(f.carried(I.PENGUIN_BONGOS), 0);
  assert.equal(f.carried(I.LEATHER), 1);
  assert.match(f.messages.at(-1), /Crafting level of 30/);
  skills.setMaxLevel(core.Skill.CRAFTING, 30);
  make();
  assert.equal(f.carried(I.PENGUIN_BONGOS), 0, "not on the click's own tick");
  f.turn();
  assert.equal(f.carried(I.PENGUIN_BONGOS), 1);
});

// Normal-world 243/930053: the click at t3254; the bongos, the line and +25 Crafting XP at t3255.
test("the bongos are made the tick after the click, for 25 Crafting XP", (t) => {
  const f = character(t, { stage: 115, at: [2660, 3989, 1] });
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.CRAFTING, 30);
  skills.setCurrentLevels(core.Skill.CRAFTING, 30);
  const make = () => PM.emitItemOnItem({ player: f.player, usedItem: new core.Item(I.MAHOGANY_PLANK, 1), usedItemId: I.MAHOGANY_PLANK, usedItemSlot: 0,
    usedWithItem: new core.Item(I.LEATHER, 1), usedWithItemId: I.LEATHER, usedWithItemSlot: 1, handled: false });
  const line = "You use the leather and plank to create penguin bongos.";
  f.give(I.MAHOGANY_PLANK); f.give(I.LEATHER);
  const before = skills.getExperience(core.Skill.CRAFTING);
  make();
  assert.equal(f.carried(I.PENGUIN_BONGOS), 0);
  assert.equal(f.carried(I.LEATHER), 1);
  assert.equal(skills.getExperience(core.Skill.CRAFTING), before);
  assert.ok(!f.messages.includes(line));
  f.turn();
  assert.equal(f.carried(I.PENGUIN_BONGOS), 1);
  assert.equal(f.carried(I.LEATHER), 0);
  assert.equal(f.carried(I.MAHOGANY_PLANK), 0);
  assert.equal(skills.getExperience(core.Skill.CRAFTING) - before, 25);
  assert.equal(f.messages.at(-1), line);
  // The leather gone before the tick comes: nothing is made.
  f.give(I.MAHOGANY_PLANK); f.give(I.LEATHER);
  make();
  f.player.getInventory().deleteNumber(I.LEATHER, 1);
  f.turn();
  assert.equal(f.carried(I.PENGUIN_BONGOS), 1);
  assert.equal(f.carried(I.MAHOGANY_PLANK), 1);
  assert.equal(skills.getExperience(core.Skill.CRAFTING) - before, 25);
});

test("nothing goes in the hands or over the suit", (t) => {
  const f = character(t, { stage: 105, at: [2650, 4039, 1], suit: true });
  const { CAPE_SLOT, WEAPON_SLOT, SHIELD_SLOT } = core.Equipment;
  const wield = (id) => {
    f.give(id);
    EquipPacketListener.equip(f.player, id, f.player.getInventory().getSlotForItemId(id), core.Inventory.INTERFACE_ID);
  };
  wield(I.BRONZE_SCIMITAR);
  assert.equal(f.messages.at(-1), "You can't hold anything in your hands in the penguin suit.");
  wield(I.WOODEN_SHIELD);
  wield(I.RED_CAPE);
  assert.deepEqual([WEAPON_SLOT, SHIELD_SLOT, CAPE_SLOT].map(f.worn), [-1, -1, SUIT]);
  assert.equal(f.player.getNpcTransformationId(), PENGUIN);
});

test("a full inventory never costs the suit", (t) => {
  const { CAPE_SLOT } = core.Equipment;
  const fill = (f) => { while (f.player.getInventory().getFreeSlots() > 0) f.give(I.BRONZE_SCIMITAR); };
  const takeOff = (f) => PM.emitCanUnequip(f.player, CAPE_SLOT, f.player.getEquipment().getItems()[CAPE_SLOT]);
  const carried = (f) => f.player.getInventory().getAmount(SUIT);

  // Taken off by hand: refused, still a penguin; with room it comes off.
  const course = character(t, { stage: 105, at: [2650, 4039, 1], suit: true });
  fill(course);
  takeOff(course);
  course.turn(6);
  assert.equal(course.messages.at(-1), "You don't have enough inventory space.");
  assert.deepEqual([course.worn(CAPE_SLOT), carried(course), course.player.getNpcTransformationId()], [SUIT, 0, PENGUIN]);
  course.player.getInventory().deleteNumber(I.BRONZE_SCIMITAR, 1);
  takeOff(course);
  course.turn(6);
  assert.deepEqual([course.worn(CAPE_SLOT), carried(course), course.player.getNpcTransformationId()], [-1, 1, -1]);

  // Out of Larry's reach, or dead: human again, the suit still worn.
  const ends = {
    reach: (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
    death: (f) => PM.emitPlayerDeath({ player: f.player }),
  };
  for (const [how, end] of Object.entries(ends)) {
    const f = character(t, { stage: 105, at: [2650, 4039, 1], suit: true });
    fill(f);
    end(f);
    f.turn(2);
    assert.deepEqual([f.worn(CAPE_SLOT), carried(f), f.player.getNpcTransformationId()], [SUIT, 0, -1], how);
  }

  // A login away from the iceberg: the same, and it comes off as any cape once there is room.
  const zoo = character(t, { stage: 40, at: [2596, 3266, 0] });
  fill(zoo);
  zoo.player.getEquipment().setItem(CAPE_SLOT, new core.Item(SUIT, 1));
  zoo.login();
  assert.deepEqual([zoo.worn(CAPE_SLOT), carried(zoo)], [SUIT, 0]);
  assert.equal(takeOff(zoo), null);
});

const noFalls = (t, value = 0.99) => t.mock.method(Math, "random", () => value);

test("each icicle pillar is crossed on either of its tiles, along the clicked row", (t) => {
  noFalls(t);
  const f = character(t, { stage: 105, at: [2643, 4083, 1], suit: true });
  for (const [x, rows] of [[2644, [4083, 4084]], [2652, [4079, 4080]], [2658, [4082, 4083]], [2662, [4082, 4083]]]) {
    for (const y of rows) {
      f.place(x - 1, y, 1);
      f.sounds.length = 0;
      const before = f.player.getSkillManager().getExperience(core.Skill.AGILITY);
      assert.equal(f.object(21134, x, y), true, `${x},${y}`);
      f.turn(6);
      assert.deepEqual(f.where(), [x + 1, y, 1]);
      assert.ok(f.player.getSkillManager().getExperience(core.Skill.AGILITY) > before);
      assert.deepEqual(f.sounds, [[3357, 5]]);
    }
  }
});

test("the course's jumps, falls, slips and slide make the capture's sounds", (t) => {
  const random = noFalls(t);
  const f = character(t, { stage: 105, at: [2630, 4057, 1], suit: true });
  const heard = () => f.sounds.splice(0);
  const hurt = ([id, delay]) => id >= 518 && id <= 521 && delay === 20;
  f.object(21126, 2631, 4057);
  f.turn(5);
  assert.deepEqual(heard(), [[2461, 10]]);
  f.place(2664, 4070, 1);
  heard();
  f.object(21156, 2664, 4069);
  f.turn(45);
  assert.deepEqual(f.where(), [2657, 4038, 1]);
  assert.deepEqual(heard(), [[3370, 10], [3369, 0], [3370, 10], [3369, 0], [3370, 10], [3369, 0]]);
  random.mock.mockImplementation(() => 0);
  f.place(2643, 4084, 1);
  f.object(21134, 2644, 4084);
  f.turn(8);
  const impaled = heard();
  assert.deepEqual(impaled[0], [3377, 10]);
  assert.ok(impaled.slice(1).some(hurt));
  assert.deepEqual(f.where(), [2643, 4084, 1]);
  f.place(2665, 4077, 1);
  f.object(21149, 2665, 4076);
  f.turn(8);
  const slipped = heard();
  assert.deepEqual(slipped[0], [3371, 2]);
  assert.ok(slipped.slice(1).some(hurt));
});

test("Larry offers another clockwork book only to a player with none in any bank tab", async (t) => {
  const LOST = "I've lost the clockwork book, could I have another?";
  const offered = async (tab) => {
    const f = character(t, { stage: 135, at: [2595, 3268, 0] });
    if (tab !== null) f.player.getBank(tab).setItem(0, new core.Item(I.CLOCKWORK_BOOK, 1));
    f.talk(core.NpcIdentifiers.LARRY);
    await f.until(() => MultiChatboxPrompt.getPending(f.player), "Larry's menu");
    return MultiChatboxPrompt.getPending(f.player).options.some((option) => (option.text ?? option) === LOST);
  };
  assert.deepEqual([await offered(null), await offered(0), await offered(3)], [true, false, false]);
});

test("the KGP's breach: the player who lay dead on the iceberg gets up as they are let go", (t) => {
  const f = character(t, { stage: 130, at: [2638, 4011, 1] });
  assert.equal(f.object(21158, 2638, 4012, 1), true);
  assert.ok(f.messages.includes("The KGP thinks you are a threat."), JSON.stringify(f.messages));
  f.turn(14);
  assert.ok(f.player.heldPose, "knocked out");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  f.turn(1);
  assert.equal(f.player.heldPose, null);
});

// RSProx 1858 t15632-15649: entering the course teleports to (2643,4033,1) and one tick on
// the camera sits at (2655,4052,500) looking at (2644,4042,300) (move 1/90, look 90/90),
// resetting 16 ticks later while the player runs on.
test("entering the agility course plays the captured entry shot and releases it", (t) => {
  const f = character(t, { stage: 105, at: [2658, 10368, 0] });
  const cam = [], sender = f.player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset"]) {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { cam.push([name, ...args]); return original(...args); };
  }
  assert.equal(f.object(21169, 2658, 10371, 0), true);
  f.turn(4);
  assert.deepEqual(f.where(), [2643, 4033, 1]);
  assert.deepEqual(cam, [
    ["sendCameraMoveTo", 2655, 4052, 500, { rate: 1, rate2: 90 }],
    ["sendCameraLookAt", 2644, 4042, 300, { rate: 90, rate2: 90 }],
  ]);
  f.turn(16);
  assert.deepEqual(cam.at(-1), ["sendCameraReset"]);
});

test("logging out during the course entry shot resets the camera", (t) => {
  const f = character(t, { stage: 105, at: [2658, 10368, 0] });
  const cam = [], sender = f.player.getPacketSender();
  const reset = sender.sendCameraReset.bind(sender);
  sender.sendCameraReset = (...args) => { cam.push(args); return reset(...args); };
  assert.equal(f.object(21169, 2658, 10371, 0), true);
  f.turn(4);
  f.logout();
  assert.ok(cam.length >= 1, "camera released on logout");
});
const COWBELL_PENGUIN = 836; // peng_ping_instrument
const BONGO_PENGUIN = 838; // peng_pong_instrument
const PLAY_REFUSAL = "You must be wearing the penguin suit to play these.";

/** In the suit on the iceberg with both instruments; `sent` has the busy varbit and the jingles, by turn. */
async function musician(t, { suit = true, at = [2660, 3989, 1] } = {}) {
  const f = character(t, { stage: 115, at, suit });
  f.turn(3);
  assert.equal(f.player.getNpcTransformationId(), suit ? PENGUIN : -1);
  f.give(I.COWBELLS); f.give(I.PENGUIN_BONGOS);
  const sent = [];
  let now = 0;
  const sender = f.player.getPacketSender();
  const varbit = sender.sendVarbit.bind(sender), jingle = sender.sendJingle.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => (id === 12393 && sent.push([now, "busy", value]), varbit(id, value)));
  t.mock.method(sender, "sendJingle", (id, ...rest) => (sent.push([now, "jingle", id]), jingle(id, ...rest)));
  const tick = (count = 1) => { for (let n = 0; n < count; n++) { now++; f.turn(); } };
  const play = (itemId) => {
    const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
    return f.queue({ type: "inventory_action", slot, itemId, widgetId: 3214, option: "Play" });
  };
  const walk = (x, y) => f.queue({ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false });
  const form = () => f.player.getNpcTransformationId();
  /** What others are sent of the player's stance: stand, turn, walk, back, left, right, run (-1 none). */
  const stance = () => {
    const payload = f.player.getSession().createPlayerView(f.player, true).appearance;
    const start = payload.indexOf(Buffer.from(f.player.getDisplayName(), "latin1")) - 14;
    assert.ok(start > 0, "the appearance names the player");
    return Array.from({ length: 7 }, (_, n) => payload.readInt16BE(start + n * 2));
  };
  return { ...f, sent, tick, play, walk, form, stance };
}

// ColdWar.bin t2210-2214 (cowbells) and t3350-3355 (bongos): busy, the playing form and the jingle; four ticks on, free again.
test("Play in the suit turns the player into the playing penguin for four ticks, with the instrument's jingle", async (t) => {
  for (const [itemId, playing, jingle, seq] of [[I.COWBELLS, COWBELL_PENGUIN, 241, 5673], [I.PENGUIN_BONGOS, BONGO_PENGUIN, 240, 5674]]) {
    const f = await musician(t);
    const plain = f.stance();
    assert.equal(plain[0], 5668, "peng_gentoo_ready");
    await f.play(itemId);
    f.tick();
    assert.equal(f.form(), playing, "on the click's own tick, for one who stood still");
    assert.deepEqual(f.sent.map((entry) => entry.join(" ")).sort(), ["1 busy 1", `1 jingle ${jingle}`]);
    assert.deepEqual(f.stance(), [seq, -1, -1, -1, -1, -1, -1]);
    f.tick(3);
    assert.equal(f.form(), playing);
    assert.equal(f.stance()[0], seq);
    f.tick();
    assert.equal(f.form(), PENGUIN);
    assert.deepEqual(f.stance(), plain);
    assert.deepEqual(f.sent.at(-1), [5, "busy", 0]);
    assert.equal(f.sent.length, 3);
    assert.ok(!f.messages.includes(PLAY_REFUSAL));
  }
});

// t3349-3351: a step, the click a tick later, the tune the tick after that.
test("a player who stepped the tick before Play starts a tick later", async (t) => {
  const f = await musician(t);
  const [x, y] = f.where();
  await f.walk(x - 1, y);
  f.tick(1);
  assert.deepEqual(f.where().slice(0, 2), [x - 1, y]);
  await f.play(I.PENGUIN_BONGOS);
  f.tick();
  assert.equal(f.form(), PENGUIN);
  assert.deepEqual(f.sent, []);
  f.tick();
  assert.equal(f.form(), BONGO_PENGUIN);
  f.tick(4);
  assert.equal(f.form(), PENGUIN);
});

test("Play while still walking ends the walk and plays there", async (t) => {
  const f = await musician(t);
  const [x, y] = f.where();
  await f.walk(x - 4, y);
  f.tick(2);
  const stopped = f.where();
  assert.ok(stopped[0] > x - 4 && stopped[0] < x, "on the way");
  await f.play(I.COWBELLS);
  f.tick(2);
  assert.equal(f.form(), COWBELL_PENGUIN);
  f.tick(6);
  assert.equal(f.form(), PENGUIN);
  assert.deepEqual(f.where(), stopped);
});

// t3355: the door clicked on the tick the player is let go did not open; t3357: it did.
test("clicks while playing do nothing, the one on the last tick included", async (t) => {
  const f = await musician(t);
  const start = f.where();
  const emotes = t.mock.method(f.player, "performAnimation");
  await f.play(I.COWBELLS);
  f.tick();
  for (let n = 0; n < 4; n++) {
    await f.walk(start[0] - 1, start[1]);
    await f.play(I.PENGUIN_BONGOS);
    PM.emitInterfaceActionClick({ player: f.player, buttonId: (223 << 16) | 1, action: 0, opId: 1, handled: false }); // a penguin emote
    await f.queue({ type: "widget_action", widgetId: (387 << 16) | 16, groupId: 387, childId: 16, buttonNum: 1, option: "Remove" });
    f.tick();
  }
  f.tick(3);
  assert.equal(emotes.mock.callCount(), 0);
  assert.deepEqual(f.where(), start);
  assert.equal(f.form(), PENGUIN);
  assert.equal(f.worn(core.Equipment.CAPE_SLOT), SUIT);
  assert.equal(f.sent.filter(([, kind]) => kind === "jingle").length, 1);
  await f.walk(start[0] - 1, start[1]);
  f.tick(2);
  assert.equal(f.where()[0], start[0] - 1, "free again");
});

test("a death, a teleport or a logout while playing leaves nobody in the playing form or held", async (t) => {
  const ends = {
    teleport: (f) => f.place(2662, 3989, 1),
    death: (f) => PM.emitPlayerDeath({ player: f.player }),
    logout: (f) => { f.logout(); f.login(); f.turn(); },
  };
  for (const [how, end] of Object.entries(ends)) {
    const f = await musician(t);
    await f.play(I.PENGUIN_BONGOS);
    f.tick(2);
    assert.equal(f.form(), BONGO_PENGUIN, how);
    assert.equal(f.stance()[0], 5674, how);
    end(f);
    if (how === "death") assert.equal(f.stance()[0], 808, "a human stands as one at once");
    f.tick(5);
    assert.equal(f.form(), how === "death" ? -1 : PENGUIN, how);
    assert.equal(f.stance()[0], how === "death" ? 808 : 5668, how);
    assert.equal(f.player.getRenderAnimations(), null, how);
    assert.equal(f.sent.filter(([, kind]) => kind === "busy").at(-1)[2], 0, how); // a login clears it more than once
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, how);
    assert.equal(f.player.getCombat().isHeldStall(), false, how);
  }
});

test("a tune in the crusher pool gives the swim back, and leaves a stance set meanwhile alone", async (t) => {
  const swim = [5688, 5689, 5689, 5689, 5689, 5689, 5689], shoved = [5690, -1, -1, -1, -1, -1, -1];
  for (const other of [null, shoved]) {
    const f = await musician(t, { at: [2632, 4055, 0] });
    f.player.setRenderAnimations(swim);
    await f.play(I.COWBELLS);
    f.tick(2);
    assert.equal(f.stance()[0], 5673);
    if (other) f.player.setRenderAnimations(other);
    f.tick(5);
    assert.deepEqual(f.player.getRenderAnimations(), other ?? swim);
    assert.deepEqual(f.stance(), other ?? swim);
    f.logout();
    assert.equal(f.player.getRenderAnimations(), null, "the course takes the swim off at a logout");
    f.login();
  }
});

test("a player taken out of the crusher pool leaves the swim there", async (t) => {
  const ways = {
    teleport: (f) => f.place(2662, 3989, 1),
    "teleport out of the suit's reach": (f) => f.place(3222, 3218, 0),
    death: (f) => { PM.emitPlayerDeath({ player: f.player }); f.place(3222, 3218, 0); },
    "teleport during a tune": async (f) => { await f.play(I.COWBELLS); f.tick(2); f.place(2662, 3989, 1); f.tick(5); },
  };
  for (const [how, leave] of Object.entries(ways)) {
    const f = await musician(t, { at: [2638, 4053, 1] });
    f.place(2637, 4053, 1);
    assert.deepEqual(f.where(), [2635, 4055, 0], "off the ledge into the pool");
    assert.equal(f.stance()[0], 5688, "swimming");
    f.place(2634, 4055, 0);
    assert.equal(f.stance()[0], 5688, "and still a tile on");
    await leave(f);
    f.tick(1);
    assert.equal(f.player.getRenderAnimations(), null, how);
  }
});

test("no tune without the suit, while climbing out of it, or while something else holds the player", async (t) => {
  const human = await musician(t, { suit: false });
  await human.play(I.COWBELLS);
  human.tick(2);
  assert.equal(human.messages.at(-1), PLAY_REFUSAL);
  assert.equal(human.form(), -1);
  assert.deepEqual(human.sent, []);

  const leaving = await musician(t);
  assert.equal(PM.emitCanUnequip(leaving.player, core.Equipment.CAPE_SLOT, new core.Item(SUIT, 1)), false, "the spell takes it off");
  await leaving.play(I.COWBELLS);
  leaving.tick(1);
  assert.deepEqual(leaving.sent, []);

  const held = await musician(t);
  held.player.getMovementQueue().setBlockMovement(true);
  await held.play(I.COWBELLS);
  held.tick(6);
  assert.deepEqual(held.sent, []);
  assert.equal(held.player.getMovementQueue().isMovementBlocked(), true, "the hold is still the other one's");
});
