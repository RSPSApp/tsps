// Run after `yarn build`: node --test tests/heroes-mansion-grip.test.cjs
// Bug: a player who had not started Heroes' Quest could walk into Scarface Pete's mansion and kill Grip.
// Wiki (Transcript:Heroes' Quest, "Attempting to enter Scarface Pete's mansion from the front", "Infiltration",
// "When trying to attack Grip"): Garv turns away anyone who is not admitted, and only the Phoenix Gang's player
// fights Grip there. Real producers: the object option packet through ObjectActionPacketListener (its walkToObject
// route, the map door 2627 at 2774,3187 and the loaded Doors plugin), the walk click through MovementQueue, and the
// Attack option through NPCOptionPacketListener -> CombatFactory.canAttackPermission.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");

const GANG = "shield-of-arrav.gang", PHOENIX = 1, BLACK_ARM = 2;
const FRONT_DOOR = 2627;
const DOOR_TILE = [2774, 3187];
const OUTSIDE = [2774, 3186];
const INSIDE = [2774, 3188];
const GRIP_TILE = [2774, 3192];
const ARROWSLIT_ROOM = [2790, 3190];
const GARV_OI = "Oi! Where do you think you're going pal?";
let core, next = 9520;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(DOOR_TILE[0], DOOR_TILE[1]);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "heroes_quest");

function player(t, gang, stage, at = OUTSIDE) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("grip" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(at[0], at[1], 0)); p.needsPlacement = false;
  t.after(() => { p.closeInterruptibleInterfaces(); core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  if (gang) p.setAttribute(GANG, gang);
  quest().setStage(p, stage);
  p.messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => { p.messages.push(String(message)); return p.getPacketSender(); });
  // The dialogue packets the real client receives: chatbox, chathead, speaker name and line, plus any door
  // sound or loc update before them.
  p.packets = [];
  for (const name of ["sendChatboxInterface", "sendNpcHeadOnInterface", "sendString", "sendSoundEffect", "sendObject", "sendObjectRemoval"]) {
    const sender = p.getPacketSender();
    const original = sender[name];
    if (typeof original !== "function") continue;
    sender[name] = function (...args) { p.packets.push([name, args]); return original.apply(this, args); };
  }
  AreaManager.process(p);
  return p;
}

function npc(t, npcId, at) {
  const created = core.NPC.create(npcId, new core.Location(at[0], at[1], 0));
  AreaManager.process(created);
  t.after(() => created.setRegistered?.(false));
  return created;
}

function gearing(p) {
  p.getEquipment().set(core.Equipment.HEAD_SLOT, new core.Item(core.ItemIdentifiers.BLACK_FULL_HELM, 1));
  p.getEquipment().set(core.Equipment.BODY_SLOT, new core.Item(core.ItemIdentifiers.BLACK_PLATEBODY, 1));
  p.getEquipment().set(core.Equipment.LEG_SLOT, new core.Item(core.ItemIdentifiers.BLACK_PLATELEGS, 1));
}

/** The real map door (a closed leaf) for a client click and for the Doors plugin's own request. */
function mansionDoor() {
  const object = MapObjects.getObjectsAt(new core.Location(DOOR_TILE[0], DOOR_TILE[1], 0), null).find((o) => o.getId() === FRONT_DOOR);
  assert.ok(object, "the mansion front door is on the map");
  return object;
}

/** The real map door through the real object-interaction dispatch (the path a client click takes). */
function clickDoor(p) {
  const object = mansionDoor();
  const event = {
    player: p, object, objectId: FRONT_DOOR, definition: ObjectDefinition.forId(FRONT_DOOR), clickType: 1,
    location: { x: DOOR_TILE[0], y: DOOR_TILE[1], z: 0 },
    sourceLocation: { x: p.getLocation().getX(), y: p.getLocation().getY(), z: 0 }, handled: false,
  };
  PM.emitObjectInteraction(event);
  return event;
}

/** The Doors plugin's own request: unhandled means the guard let it through and the door opens as any door. */
function doorToggle(p) {
  const request = { player: p, object: mansionDoor(), objectId: FRONT_DOOR, location: { x: DOOR_TILE[0], y: DOOR_TILE[1], z: 0 }, clickType: 1, handled: false };
  PM.emitCustomEvent("door:toggle", request);
  return request;
}

/** The closed leaf at 2774,3187, or the open leaf one tile north (the door keeps its id and moves). */
function doorLeafAt(y) {
  return MapObjects.getObjectsAt(new core.Location(DOOR_TILE[0], y, 0), null).find((o) => o.getId() === FRONT_DOOR) ?? null;
}

/** Advance the real movement/task ticks the packet listener's walkToObject needs. */
function ticks(p, count) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    p.getMovementQueue().process();
    core.TaskManager.processRemainingWalkTo();
    p.resetUpdating();
  }
}

/** A real object option packet: ObjectActionPacketListener -> walkToObject -> Doors -> door:toggle -> the guard. */
function realDoorClick(p, x = DOOR_TILE[0], y = DOOR_TILE[1]) {
  new ObjectActionPacketListener().executeAction(p, FRONT_DOOR, x, y, 1);
  ticks(p, 6);
}

const sentString = (p, text) => p.packets.some(([name, args]) => name === "sendString" && String(args[0]) === text);
const doorSoundSent = (p) => p.packets.some(([name]) => name === "sendSoundEffect");
const sentObjectAt = (p, y) => p.packets.some(([name, args]) =>
  name === "sendObject" && args[0]?.getId?.() === FRONT_DOOR && args[0]?.getLocation?.().getY() === y);

/** Garv has the chatbox: interface 231, his chathead, his name and his line. */
function assertGarvInterrupts(t, p) {
  const manager = p.getDialogueManager();
  assert.equal(manager.isActive(), true, "a conversation is open");
  assert.equal(manager.getCurrent()?.getNpcId?.(), core.NpcIdentifiers.GARV, "the speaker is Garv");
  assert.equal(manager.getCurrent()?.getText?.(), GARV_OI);
  assert.ok(p.packets.some(([name, args]) => name === "sendChatboxInterface" && args[0] === 231), "NPC chatbox 231 opened");
  assert.ok(p.packets.some(([name, args]) => name === "sendNpcHeadOnInterface" && args[0] === core.NpcIdentifiers.GARV), "Garv's chathead sent");
  assert.ok(sentString(p, "Garv"), "the name line says Garv");
  assert.ok(sentString(p, GARV_OI), "the line is sent to the chatbox");
  manager.reset();
  p.closeInterruptibleInterfaces();
}

/** Read the whole conversation a door click started, and the lines that were shown. */
function readConversation(p) {
  const manager = p.getDialogueManager();
  const lines = [];
  for (let i = 0; i < 120 && manager.isActive(); i++) {
    const text = manager.getCurrent()?.getText?.();
    if (text) lines.push(String(text));
    manager.advance();
  }
  manager.reset();
  p.closeInterruptibleInterfaces();
  return lines;
}

/** The real attack policy the server runs before a fight starts (the agent MCP `can_attack` check). */
function permission(p, target) {
  AreaManager.process(p);
  AreaManager.process(target);
  return core.CombatFactory.canAttackPermission(p, target, true);
}

/** A live, registered NPC (the real Attack packet looks it up by index). */
function worldNpc(t, npcId, at) {
  const created = npc(t, npcId, at);
  assert.equal(core.World.getNpcs().add(created), true, `${npcId} joins the world`);
  created.setNeedsPlacement?.(false);
  AreaManager.process(created);
  t.after(() => { if (created.isRegistered?.()) core.World.getNpcs().remove(created); });
  return created;
}

/** A real Attack option: NPCOptionPacketListener -> Combat.attack, as a client click sends it. */
function attackNpc(p, target) {
  const option = target.getCurrentDefinition(p).getActions()
    .findIndex((action) => action?.toLowerCase() === "attack") + 1;
  assert.ok(option > 0, `${target.getId()} offers Attack`);
  new NPCOptionPacketListener().executeOption(p, target.getIndex(), option);
}

/** Advance the real combat ticks the attack policy needs to land or be refused. */
function combatTicks(p, target, count) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    p.getCombat().preMovementProcess();
    p.getMovementQueue().process();
    p.getCombat().postMovementProcess();
    target.getCombat().getHitQueue().process(core.World.getProcessCycle());
    p.resetUpdating();
  }
}

test("an outsider is turned away from the mansion door and cannot enter", (t) => {
  const p = player(t, 0, 0);
  const event = clickDoor(p);
  assert.equal(event.handled, true, "the door click is refused");
  const lines = readConversation(p);
  assert.ok(lines.some((line) => line.includes(GARV_OI)), lines.join(" | "));
  assert.equal(doorToggle(p).handled, true, "the door stays shut for the outsider");
});

test("a Phoenix member trying the front door is turned away (their way in is the side entrance)", (t) => {
  const p = player(t, PHOENIX, 5);
  const event = clickDoor(p);
  assert.equal(event.handled, true);
  assert.ok(readConversation(p).some((line) => line.includes(GARV_OI)));
  assert.equal(doorToggle(p).handled, true);
});

test("a Black Arm member who has not started Heroes' Quest is turned away", (t) => {
  const p = player(t, BLACK_ARM, 0);
  assert.equal(clickDoor(p).handled, true);
  assert.ok(readConversation(p).some((line) => line.includes(GARV_OI)));
  assert.equal(doorToggle(p).handled, true);
});

test("a Black Arm member before Trobert's papers is turned away", (t) => {
  const p = player(t, BLACK_ARM, 8); // STAGE_BLACK_HQ: no ID papers yet
  assert.equal(clickDoor(p).handled, true);
  assert.ok(readConversation(p).some((line) => line.includes(GARV_OI)));
  assert.equal(doorToggle(p).handled, true);
});

test("a Black Arm member on the mansion stage walks in through his own door view", (t) => {
  const p = player(t, BLACK_ARM, 10); // STAGE_BLACK_MANSION
  assert.equal(doorToggle(p).handled, true, "the walk-through takes the click");
  assert.equal(p.getDialogueManager().isActive(), false, "no refusal conversation");
  ticks(p, 6);
  assert.equal(p.getLocation().getY(), DOOR_TILE[1] + 1, "walked one tile in");
  assert.ok(doorLeafAt(DOOR_TILE[1]), "the shared door stays closed");
  assert.equal(doorLeafAt(DOOR_TILE[1] + 1), null);
  assert.ok(sentObjectAt(p, DOOR_TILE[1] + 1), "only this client sees the open leaf");
});

test("a Black Arm member who completed Heroes' Quest may still enter to help", (t) => {
  const p = player(t, BLACK_ARM, 15);
  assert.equal(doorToggle(p).handled, true);
  assert.equal(p.getDialogueManager().isActive(), false);
  ticks(p, 6);
  assert.equal(p.getLocation().getY(), DOOR_TILE[1] + 1);
  assert.ok(doorLeafAt(DOOR_TILE[1]));
});

test("inside the mansion the door always lets the player out", (t) => {
  const p = player(t, BLACK_ARM, 8, INSIDE);
  assert.equal(doorToggle(p).handled, true);
  assert.equal(p.getDialogueManager().isActive(), false);
  ticks(p, 6);
  assert.equal(p.getLocation().getY(), DOOR_TILE[1], "walked out to the doorway");
  assert.ok(doorLeafAt(DOOR_TILE[1]), "the shared door stays closed");
  assert.equal(doorLeafAt(DOOR_TILE[1] + 1), null);
});

for (const [label, gang, stage] of [
  ["an outsider", 0, 0],
  ["a Phoenix member", PHOENIX, 5],
  ["a Black Arm member before the papers", BLACK_ARM, 8],
  ["a Black Arm member at stage 9", BLACK_ARM, 9],
]) {
  test(`real door click: ${label} is stopped by Garv and the door stays shut`, (t) => {
    const p = player(t, gang, stage);
    assert.ok(doorLeafAt(DOOR_TILE[1]), "the door starts closed");
    realDoorClick(p);
    assertGarvInterrupts(t, p);
    assert.ok(doorLeafAt(DOOR_TILE[1]), "the closed leaf is still on the doorway");
    assert.equal(Boolean(doorLeafAt(DOOR_TILE[1] + 1)), false, "the door did not swing open");
    assert.equal(doorSoundSent(p), false, "no door sound before Garv spoke");
    assert.deepEqual(p.messages, [], "no plain chat message instead of the dialogue");
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2774, 3186], "stopped on the outside approach tile");
  });
}

test("real door click: a dressed Hartigen at stage 9 is talked in and walked through the door", (t) => {
  const p = player(t, BLACK_ARM, 9);
  gearing(p);
  p.getInventory().adds(core.ItemIdentifiers.ID_PAPERS, 1);
  realDoorClick(p);
  const lines = readConversation(p);
  assert.ok(lines.some((line) => line.includes(GARV_OI)), lines.join(" | "));
  assert.ok(lines.some((line) => line.includes("You'd better come in then. Grip will want to talk to you.")), lines.join(" | "));
  assert.equal(quest().getStage(p), 10, "the conversation moves the player on");
  ticks(p, 6);
  assert.equal(p.getLocation().getY(), DOOR_TILE[1] + 1, "the line walks the player in");
  assert.ok(doorLeafAt(DOOR_TILE[1]), "the shared door stays closed");
  assert.equal(doorLeafAt(DOOR_TILE[1] + 1), null);
});

for (const [label, at] of [
  ["two tiles back", [2774, 3185]],
  ["diagonally south-west", [2773, 3186]],
  ["diagonally south-east", [2775, 3186]],
  ["along the wall", [2772, 3187]],
]) {
  test(`real door click from ${label} still stops outside with Garv's line`, (t) => {
    const p = player(t, 0, 0, at);
    realDoorClick(p);
    assertGarvInterrupts(t, p);
    assert.ok(doorLeafAt(DOOR_TILE[1]) && !doorLeafAt(DOOR_TILE[1] + 1));
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [2774, 3186]);
  });
}

test("an admitted Black Arm player's real door click walks them in without Garv", (t) => {
  const p = player(t, BLACK_ARM, 10);
  realDoorClick(p);
  assert.equal(p.getDialogueManager().isActive(), false);
  assert.equal(p.getLocation().getY(), DOOR_TILE[1] + 1, "walked one tile in");
  assert.ok(doorLeafAt(DOOR_TILE[1]), "the shared door stays closed");
  assert.equal(doorLeafAt(DOOR_TILE[1] + 1), null);
  assert.ok(sentObjectAt(p, DOOR_TILE[1] + 1), "only this client sees the open leaf");
  assert.ok(doorSoundSent(p), "the door's own opening sound");
});

for (const [label, at] of [
  ["five tiles south", [2774, 3181]],
  ["four tiles east", [2778, 3186]],
  ["four tiles west", [2770, 3186]],
  ["the approach", [2774, 3186]],
]) {
  test(`an outsider at ${label} cannot walk through an admitted player's door`, (t) => {
    const admitted = player(t, BLACK_ARM, 10);
    realDoorClick(admitted);
    assert.ok(doorLeafAt(DOOR_TILE[1]), "the shared door is still closed");
    const outsider = player(t, 0, 0, at);
    outsider.getMovementQueue().requestWalk(new core.Location(2774, 3190, 0), false);
    ticks(outsider, 20);
    const [x, y] = [outsider.getLocation().getX(), outsider.getLocation().getY()];
    assert.ok(y <= DOOR_TILE[1], `stopped outside, reached ${x},${y}`);
  });
}

test("an outsider cannot use Grip's Talk-to route to walk through the front door", (t) => {
  const admitted = player(t, BLACK_ARM, 10);
  realDoorClick(admitted);
  const outsider = player(t, 0, 0);
  const grip = worldNpc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  new NPCOptionPacketListener().executeOption(outsider, grip.getIndex(), 1);
  ticks(outsider, 12);
  const [x, y] = [outsider.getLocation().getX(), outsider.getLocation().getY()];
  assert.ok(y <= DOOR_TILE[1], `stopped outside, reached ${x},${y}`);
});

test("leaving through the real door walks the player out without Garv", (t) => {
  const p = player(t, BLACK_ARM, 8, INSIDE);
  realDoorClick(p);
  assert.equal(p.getDialogueManager().isActive(), false);
  assert.equal(p.getLocation().getY(), DOOR_TILE[1], "walked out to the doorway");
  assert.ok(doorLeafAt(DOOR_TILE[1]), "the shared door stays closed");
  assert.equal(doorLeafAt(DOOR_TILE[1] + 1), null);
});

test("using an item on the door does not open it and does not start Garv", (t) => {
  const p = player(t, 0, 0);
  p.getInventory().setItem(0, new core.Item(core.ItemIdentifiers.COINS, 1));
  UseItemPacketListener.itemOnObject(p, 3214, FRONT_DOOR, core.ItemIdentifiers.COINS, 0, DOOR_TILE[0], DOOR_TILE[1]);
  ticks(p, 6);
  assert.equal(p.getDialogueManager().isActive(), false);
  assert.ok(doorLeafAt(DOOR_TILE[1]) && !doorLeafAt(DOOR_TILE[1] + 1), "the item use left the door shut");
});

test("without black armour the same door click still refuses entry", (t) => {
  const p = player(t, BLACK_ARM, 9);
  p.getInventory().adds(core.ItemIdentifiers.ID_PAPERS, 1);
  assert.equal(clickDoor(p).handled, true);
  const lines = readConversation(p);
  assert.ok(lines.some((line) => line.includes("Hartigen the Black Knight? I don't think so.")), lines.join(" | "));
  assert.equal(quest().getStage(p), 9, "no stage movement");
  assert.equal(doorToggle(p).handled, true);
});

test("with Trobert's papers the door click runs Garv's infiltration and walks a dressed Hartigen in", (t) => {
  const p = player(t, BLACK_ARM, 9); // STAGE_BLACK_PAPERS
  gearing(p);
  p.getInventory().adds(core.ItemIdentifiers.ID_PAPERS, 1);
  const event = clickDoor(p);
  assert.equal(event.handled, true, "the click talks instead of opening the door");
  const lines = readConversation(p);
  assert.ok(lines.some((line) => line.includes(GARV_OI)), lines.join(" | "));
  assert.ok(lines.some((line) => line.includes("I assume you have your I.D. papers then?")), lines.join(" | "));
  assert.ok(lines.some((line) => line.includes("You'd better come in then. Grip will want to talk to you.")), lines.join(" | "));
  assert.equal(quest().getStage(p), 10, "the conversation moves the player onto the mansion stage");
  ticks(p, 6);
  assert.equal(p.getLocation().getY(), DOOR_TILE[1] + 1, "the line walks the player in");
  assert.ok(doorLeafAt(DOOR_TILE[1]), "the shared door stays closed");
  assert.equal(doorLeafAt(DOOR_TILE[1] + 1), null);
});

test("a cancelled door conversation cannot open the door from a later Talk-to", (t) => {
  const p = player(t, BLACK_ARM, 9);
  gearing(p);
  p.getInventory().adds(core.ItemIdentifiers.ID_PAPERS, 1);
  const garv = worldNpc(t, core.NpcIdentifiers.GARV, [2775, 3186]);
  realDoorClick(p);
  assert.equal(p.getDialogueManager().isActive(), true, "the click opens Garv's conversation");
  p.getDialogueManager().reset();
  p.closeInterruptibleInterfaces();
  assert.ok(doorLeafAt(DOOR_TILE[1]), "cancelling leaves the door shut");
  assert.equal(PM.emitNpcInteraction({
    player: p, npc: garv, npcId: core.NpcIdentifiers.GARV, action: "Talk-to", clickType: 1, handled: false,
  }), true, "Garv answers a later Talk-to");
  const lines = readConversation(p);
  assert.ok(lines.some((line) => line.includes("You'd better come in then.")), lines.join(" | "));
  assert.equal(quest().getStage(p), 10, "the later conversation still moves the player on");
  assert.ok(doorLeafAt(DOOR_TILE[1]), "the cancelled click's door is not reopened");
});

test("an outsider cannot attack Grip, and hears the Wiki's refusal", (t) => {
  const p = player(t, 0, 0, INSIDE);
  const grip = worldNpc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  const hitpoints = grip.getHitpoints();
  attackNpc(p, grip);
  assert.equal(p.getCombat().getTarget(), grip, "the click targets Grip");
  combatTicks(p, grip, 6);
  assert.equal(p.getCombat().getTarget(), null, "the fight is refused");
  assert.equal(grip.getHitpoints(), hitpoints, "no hit lands");
  const lines = readConversation(p);
  assert.ok(lines.some((line) => line.includes("I can't attack the head guard here!")), lines.join(" | "));
  // The transcript's message step is a statement box, as every Heroes' Quest message step the captures show.
  assert.ok(lines.some((line) => line.includes("Perhaps you need another player's help")), lines.join(" | "));
});

test("a permission probe denies Grip silently", (t) => {
  const p = player(t, 0, 0, INSIDE);
  const grip = npc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  assert.equal(permission(p, grip), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(p.getDialogueManager().isActive(), false, "no chatbox from a target scan");
  assert.deepEqual(p.messages, [], "and no chat line");
});

test("a Black Arm member on the mansion stage cannot attack Grip", (t) => {
  const p = player(t, BLACK_ARM, 10, INSIDE);
  const grip = npc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  assert.equal(permission(p, grip), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
});

test("a Phoenix member can attack Grip, from the mansion and from the arrowslit room", (t) => {
  const grip = npc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  const phoenix = player(t, PHOENIX, 5, INSIDE);
  assert.equal(permission(phoenix, grip), core.CanAttackResponse.CAN_ATTACK);
  const shooter = player(t, PHOENIX, 5, ARROWSLIT_ROOM);
  assert.equal(permission(shooter, grip), core.CanAttackResponse.CAN_ATTACK);
});

test("a Phoenix member without Charlie's route cannot attack Grip", (t) => {
  const grip = npc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  for (const stage of [0, 1, 2, 3]) {
    const p = player(t, PHOENIX, stage, INSIDE);
    assert.equal(permission(p, grip), core.CanAttackResponse.CANT_ATTACK_IN_AREA, `stage ${stage}`);
  }
});

test("a Phoenix member who finished the quest can still help against Grip", (t) => {
  const grip = npc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  const helper = player(t, PHOENIX, 15, ARROWSLIT_ROOM);
  assert.equal(permission(helper, grip), core.CanAttackResponse.CAN_ATTACK);
});

test("the policy follows Grip's tile, so a ranged attacker outside the mansion is refused too", (t) => {
  const p = player(t, 0, 0, [2774, 3170]);
  const grip = npc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  assert.equal(permission(p, grip), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
});

test("a bystander NPC in the mansion is unaffected", (t) => {
  const p = player(t, 0, 0, INSIDE);
  const guard = npc(t, core.NpcIdentifiers.PIRATE_GUARD, [2772, 3190]);
  assert.equal(permission(p, guard), core.CanAttackResponse.CAN_ATTACK);
  assert.equal(p.getDialogueManager().isActive(), false, "and no refusal conversation");
});

test("one player's refusal leaves another's attack alone", (t) => {
  const grip = npc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  const outsider = player(t, 0, 0, INSIDE);
  const phoenix = player(t, PHOENIX, 5, INSIDE);
  assert.equal(permission(outsider, grip), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  assert.equal(permission(phoenix, grip), core.CanAttackResponse.CAN_ATTACK);
  assert.equal(permission(outsider, grip), core.CanAttackResponse.CANT_ATTACK_IN_AREA, "still refused");
});

// Stage 12 too: a player who lost the keyring and both candlesticks has no other way back into the treasure room.
for (const stage of [11, 12]) test(`the documented solo route, stage ${stage}: the Black Arm player kills Grip, whose keyring falls on his tile`, (t) => {
  const p = player(t, BLACK_ARM, stage, [2774, 3191]); // inside, next to Grip
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH]) {
    p.getSkillManager().setCurrentLevel(skill, 99, false).setMaxLevels(skill, 99, false);
  }
  const grip = worldNpc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  grip.setHitpoints(1);
  attackNpc(p, grip);
  assert.equal(p.getCombat().getTarget(), grip, "the solo route may attack Grip");
  const keyring = core.ItemIdentifiers.GRIPS_KEYRING;
  const dropped = () => core.ItemOnGroundManager.ownedBy(p.getUsername()).find((item) => item.getItem().getId() === keyring);
  for (let i = 0; i < 90 && !dropped(); i++) combatTicks(p, grip, 1);
  assert.equal(grip.getHitpoints(), 0, "Grip takes the fatal hit");
  const item = dropped();
  assert.ok(item, "and drops his keyring for the killer");
  // HeroesQuest-PhoenixGangPt2 tick 189: on the ground where Grip died, not in the bag.
  assert.equal(p.getInventory().getAmount(keyring), 0, "not into the inventory");
  t.after(() => core.ItemOnGroundManager.deregister(item));
});

// Issue 7029 item 2. Wiki (Heroes' Quest): searching Grip's cupboard, "Grip will then come into the room". rsprox
// 930071 ticks 276-282: Grip shouts "Stay out of my drinks cabinet!" and walks from 2773,3191 to beside the Black Arm
// player at the cabinet (2775,3196). Real producers: the Open and Search object packets, the transcript's choice menu.
const CABINET_SHUT = 2635, CABINET_OPEN = 2636, CABINET_TILE = [2775, 3196];
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

function cabinetAt() {
  return MapObjects.getObjectsAt(new core.Location(CABINET_TILE[0], CABINET_TILE[1], 0), null)
    .find((o) => o.getId() === CABINET_SHUT || o.getId() === CABINET_OPEN)?.getId() ?? null;
}

/** Real ticks for the player and the NPCs given: tasks (the overhead's countdown), then each one's walk. */
function worldTicks(p, npcs, count) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    p.getMovementQueue().process();
    for (const n of npcs) n.getMovementQueue().process();
    core.TaskManager.processRemainingWalkTo();
    p.resetUpdating();
  }
}

test("searching Grip's drinks cabinet with a guard about draws Grip to the searcher (7029)", (t) => {
  const p = player(t, BLACK_ARM, 11, [2776, 3197]);
  // From his second recorded step (930071 tick 277): earlier tests leave 2774,3192 (GRIP_TILE) occupied.
  const grip = worldNpc(t, core.NpcIdentifiers.GRIP, [2775, 3193]);
  const guard = worldNpc(t, core.NpcIdentifiers.PIRATE_GUARD, [2777, 3199]);
  // The client scene the overhead is said in: Grip is one of the player's local NPCs.
  p.getLocalNpcs().push(grip);
  const shouts = [];
  const forceChat = grip.forceChat;
  grip.forceChat = function (text) { shouts.push(String(text)); return forceChat.apply(this, arguments); };
  if (cabinetAt() === CABINET_SHUT) {
    new ObjectActionPacketListener().executeAction(p, CABINET_SHUT, CABINET_TILE[0], CABINET_TILE[1], 1);
    worldTicks(p, [], 6);
  }
  assert.equal(cabinetAt(), CABINET_OPEN, "Open swaps in Grip's open cabinet");
  new ObjectActionPacketListener().executeAction(p, CABINET_OPEN, CABINET_TILE[0], CABINET_TILE[1], 1);
  worldTicks(p, [], 3);
  const manager = p.getDialogueManager();
  const lines = [];
  let chose = false;
  for (let i = 0; i < 40 && !chose; i++) {
    const shown = MultiChatboxPrompt.getPending(p);
    if (shown) {
      const index = shown.options.findIndex((o) => String(o).startsWith("He won't notice me"));
      assert.ok(index >= 0, "the transcript's choice is offered");
      MultiChatboxPrompt.handleInterfaceActionClick({ player: p, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, childId: 1, slot: index + 1, action: index + 1, handled: false });
      chose = true;
      break;
    }
    assert.equal(manager.isActive(), true, "the cabinet scene is open");
    const text = manager.getCurrent()?.getText?.();
    if (text) lines.push(String(text));
    manager.advance();
  }
  assert.ok(lines.some((line) => line.startsWith("I don't think Mr Grip will like you opening that.")), "the guard warns first");
  assert.ok(chose, "the menu was answered");
  for (let i = 0; i < 6 && !shouts.length; i++) {
    if (manager.isActive() && !manager.getCurrent()?.getOptions && manager.getCurrent()?.getText?.()) manager.advance();
    worldTicks(p, [grip], 1);
  }
  assert.deepEqual(shouts, ["Stay out of my drinks cabinet!"], "Grip shouts over his head");
  worldTicks(p, [grip, guard], 12);
  const at = grip.getLocation();
  assert.ok(Math.max(Math.abs(at.getX() - 2776), Math.abs(at.getY() - 3197)) <= 1, `Grip came to the searcher, at ${at}`);
  manager.reset(); p.closeInterruptibleInterfaces();
});

test("with nobody to stop them the searcher finds Grip's whisky (7029)", (t) => {
  const p = player(t, BLACK_ARM, 11, [2776, 3197]);
  if (cabinetAt() === CABINET_SHUT) {
    new ObjectActionPacketListener().executeAction(p, CABINET_SHUT, CABINET_TILE[0], CABINET_TILE[1], 1);
    worldTicks(p, [], 6);
  }
  new ObjectActionPacketListener().executeAction(p, CABINET_OPEN, CABINET_TILE[0], CABINET_TILE[1], 1);
  worldTicks(p, [], 3);
  assert.equal(p.getDialogueManager().isActive(), true, "the cabinet scene is open");
  assert.equal(p.getDialogueManager().getCurrent()?.getText?.(), "You find a bottle of whiskey in the cupboard.", "the transcript's box");
  readConversation(p);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.WHISKY), 1, "the whisky is received");
});
