// Run after `yarn build`: node --test tests/heroes-mansion-grip.test.cjs
// Bug: a player who had not started Heroes' Quest could walk into Scarface Pete's mansion and kill Grip.
// Wiki (Transcript:Heroes' Quest, "Attempting to enter Scarface Pete's mansion from the front", "Infiltration",
// "When trying to attack Grip"): Garv turns away anyone who is not admitted, and only the Phoenix Gang's player
// fights Grip there. Real engine: every plugin loaded, the real map door 2627 at 2774,3187 through
// PluginManager.emitObjectInteraction, and the real attack policy through CombatFactory.canAttackPermission.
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

test("a Black Arm member on the mansion stage walks in as any door", (t) => {
  const p = player(t, BLACK_ARM, 10); // STAGE_BLACK_MANSION
  assert.equal(doorToggle(p).handled, false, "left to the Doors plugin");
  assert.equal(p.getDialogueManager().isActive(), false, "no refusal conversation");
});

test("a Black Arm member who completed Heroes' Quest may still enter to help", (t) => {
  const p = player(t, BLACK_ARM, 15);
  assert.equal(doorToggle(p).handled, false);
  assert.equal(p.getDialogueManager().isActive(), false);
});

test("inside the mansion the door always lets the player out", (t) => {
  const p = player(t, BLACK_ARM, 8, INSIDE);
  assert.equal(doorToggle(p).handled, false);
  assert.equal(p.getDialogueManager().isActive(), false);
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

test("with Trobert's papers the door click runs Garv's infiltration and lets a dressed Hartigen in", (t) => {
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
  // "You'd better come in then" opens the door itself (door:open), so the doorway no longer holds its closed leaf.
  const state = { objects: MapObjects.getObjectsAt(new core.Location(DOOR_TILE[0], DOOR_TILE[1], 0), null) };
  PM.emitCustomEvent("door:state", state);
  const ids = state.objects.map((object) => object.getId());
  assert.equal(ids.includes(FRONT_DOOR), false, `the closed door leaf is gone: ${ids.join(",")}`);
});

test("an outsider cannot attack Grip, and hears the Wiki's refusal", (t) => {
  const p = player(t, 0, 0, INSIDE);
  const grip = npc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  assert.equal(permission(p, grip), core.CanAttackResponse.CANT_ATTACK_IN_AREA);
  const lines = readConversation(p);
  assert.ok(lines.some((line) => line.includes("I can't attack the head guard here!")), lines.join(" | "));
  assert.ok(p.messages.some((message) => message.includes("Perhaps you need another player's help")), p.messages.join(" | "));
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

test("the documented solo route: the Black Arm player kills Grip for the keyring at stage 11", (t) => {
  const p = player(t, BLACK_ARM, 11); // STAGE_BLACK_GRIP
  const grip = npc(t, core.NpcIdentifiers.GRIP, GRIP_TILE);
  assert.equal(permission(p, grip), core.CanAttackResponse.CAN_ATTACK);
});
