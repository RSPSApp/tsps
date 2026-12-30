// Akrisae's Ice Mountain teleport choice after the Dark Squall development cutscene.
const assert = require("node:assert/strict");
const { test } = require("node:test");

function core() {
  class Area { enter() {} leave() {} postLeave() {} }
  class PrivateArea extends Area {}
  class Boundary {}
  class Location {
    constructor(x, y, z) { this.x = x; this.y = y; this.z = z; }
    getX() { return this.x; } getY() { return this.y; } getZ() { return this.z; }
    clone() { return new Location(this.x, this.y, this.z); }
    equals(o) { return !!o && this.x === o.x && this.y === o.y && this.z === o.z; }
  }
  class Dummy {}
  return {
    Area, PrivateArea, Boundary, Location,
    Item: Dummy, ItemOnGroundManager: {}, Skill: {}, MagicSpellbook: {}, CombatType: {},
    Animation: Dummy, Graphic: Dummy, HitDamage: Dummy, HitMask: {}, PrayerHandler: {},
    RegionManager: {}, World: { getNpcs: () => new Map() }, CombatSpells: {},
    ActionDialogue: Dummy, CountdownTask: Dummy, DialogueChainBuilder: Dummy, GameObject: Dummy,
    MultiChatboxPrompt: Dummy, StatementDialogue: Dummy, TaskManager: {}, TemplatedInstanceArea: Dummy,
  };
}

test("Akrisae's teleport refuses an unrelated despawn during the talk", () => {
  const events = new Map();
  const c = core();
  const api = {
    core: c,
    registerArea() {},
    emitCustomEvent() {},
    onCustomEvent(name, fn) { if (!events.has(name)) events.set(name, []); events.get(name).push(fn); },
    onNpcInteraction() {}, onObjectInteraction() {}, onObjectRoute() {}, onItemAction() {},
    onItemOnNpc() {}, onItemOnObject() {}, onSpellOnObject() {}, onNpcDeath() {},
    onNpcHitModify() {}, onNpcDialogueCondition() {}, onPlayerLogin() {},
    onPlayerMapSquareChange() {}, onPlayerLogout() {},
  };
  let progress = 400;
  require("../plugins/quests/wgs/DarkSquall.WhileGuthixSleeps")({
    api, stage: () => progress, advance() {}, held: () => false, give() {},
    val: (p, key) => Number(p.getAttribute(key)) || 0, play() {}, ATTRIBUTES: [],
  });
  const attributes = new Map();
  let position = null, resets = 0;
  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage() {},
    busy: () => false,
    getLocation: () => new c.Location(2987, 3343, 0),
    getCombat: () => ({ reset: () => resets++ }),
    getMovementQueue: () => ({ getMobilityIgnoringFreeze: () => ({ canMove: () => true, sendMessage() {} }) }),
    moveTo(location) { position = [location.getX(), location.getY(), location.getZ()]; },
  };
  // This NPC disappeared without the development scene moving the dialogue.
  const gone = { isRegistered: () => false, getLocation: () => new c.Location(2989, 3342, 0), getSize: () => 1 };
  const choice = events.get("npc-dialogue:choice").at(-1);
  const event = { player, npc: gone, npcId: 13543, stepId: "wgs-ice-mountain", startedOn: new c.Location(2989, 3341, 0) };
  choice(event);
  assert.equal(event.end, true);
  assert.equal(position, null);
  assert.equal(attributes.has("while-guthix-sleeps:ice-mountain-teleport"), false);
  assert.equal(resets, 0);
});
