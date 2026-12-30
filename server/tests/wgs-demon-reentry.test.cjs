// Entering the Stone chamber again after the tormented demons are dead.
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
  const Skill = { ATTACK: 0, STRENGTH: 1, DEFENCE: 2, RANGED: 3, MAGIC: 4, HITPOINTS: 5, PRAYER: 6 };
  return {
    Area, PrivateArea, Boundary, Location, Skill,
    Item: Dummy, ItemOnGroundManager: {}, MagicSpellbook: {}, CombatType: {},
    Animation: Dummy, Graphic: Dummy, HitDamage: Dummy, HitMask: {}, PrayerHandler: {},
    RegionManager: {}, World: { getNpcs: () => new Map() },
    CombatSpells: { INFERIOR_DEMONBANE: 1, SUPERIOR_DEMONBANE: 2, DARK_DEMONBANE: 3 },
    ActionDialogue: Dummy, CountdownTask: Dummy, DialogueChainBuilder: Dummy, GameObject: Dummy,
    MultiChatboxPrompt: Dummy, StatementDialogue: Dummy, TaskManager: {}, TemplatedInstanceArea: Dummy,
  };
}

test("entering the Stone chamber at stage 880 does not restart the demon fight", () => {
  const spawned = [], advances = [];
  const api = {
    core: core(),
    spawnNpc(spec) {
      const n = {
        id: spec.id, owner: spec.owner,
        setMaxHitpoints() { return n; }, setHitpoints() { return n; }, setScriptedMovement() { return n; },
        performGraphic() {}, setHeadIcon() {}, performAnimation() {}, forceChat() {},
        getMovementQueue() { return { setBlockMovement() {} }; }, getIndex() { return spawned.length; },
        getLocation: () => new core().Location(spec.x, spec.y, spec.z),
      };
      spawned.push(n);
      return n;
    },
    removeNpc() {}, persistAttribute() {},
    onCustomEvent() {}, onObjectInteraction() {}, onNpcInteraction() {}, onNpcHitModify() {},
    onNpcDeath() {}, onPlayerDeathItemDrop() {}, onPlayerLogin() {}, onPlayerLogout() {},
    onPlayerBeforeDeath() {},
  };
  let progress = 880;
  const f = require("../plugins/quests/wgs/Stone.WhileGuthixSleeps")({
    api, quest: {}, stage: () => progress,
    advance: (_p, next) => { progress = next; advances.push(next); },
    play() {}, replace() {}, strike() {}, ATTRIBUTES: [],
  });
  const attributes = new Map();
  const player = {
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => new core().Location(4134, 4380, 0), moveTo() {},
    sendMessage() {}, getMovementQueue: () => ({ setBlockMovement() {} }),
    getSkillManager: () => ({ setCurrentLevel() {}, getCurrentLevel: () => 99, getMaxLevel: () => 99 }),
  };
  f.enter({ player });
  assert.equal(progress, 880, "the fight is not restarted at 850");
  assert.deepEqual(advances, []);
  assert.ok(spawned.some((n) => n.id === 13582), "Idria is there to speak to");
  assert.ok(!spawned.some((n) => [13601, 13602].includes(n.id)), "no tormented demons respawn");
});
