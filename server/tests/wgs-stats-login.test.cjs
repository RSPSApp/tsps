// The Stone of Jas demon-fight boost must not survive a server stop.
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

function load() {
  let login = null;
  const api = {
    core: core(), spawnNpc() { return {}; }, removeNpc() {}, persistAttribute() {},
    onCustomEvent() {}, onObjectInteraction() {}, onNpcInteraction() {}, onNpcHitModify() {},
    onNpcDeath() {}, onPlayerDeathItemDrop() {}, onPlayerLogin(fn) { login = fn; },
    onPlayerLogout() {}, onPlayerBeforeDeath() {},
  };
  let progress = 850;
  const f = require("../plugins/quests/wgs/Stone.WhileGuthixSleeps")({
    api, quest: {}, stage: () => progress,
    advance: (_p, next) => { progress = next; }, play() {}, replace() {}, strike() {}, ATTRIBUTES: [],
  });
  return { login, setStage: (s) => { progress = s; }, f };
}

function player(coreApi, current) {
  const attributes = new Map();
  return {
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => new coreApi.Location(3000, 3000, 0), moveTo() {},
    getSkillManager: () => ({
      getCurrentLevel: (s) => current[s],
      getMaxLevel: () => 99,
      setCurrentLevel: (s, v) => { current[s] = v; },
    }),
  };
}

test("a save carrying the demon fight's boost is brought back down at login, and no other boost is", () => {
  const { login, setStage } = load();
  const skills = [0, 1, 2, 3, 4, 5, 6];
  const levels = (value) => Object.fromEntries(skills.map((s) => [s, value]));
  for (const stage of [850, 880]) {
    setStage(stage);
    // Interrupted fight: the save holds the marker with the boost.
    const current = levels(255);
    const p = player(core(), current);
    p.setAttribute("while-guthix-sleeps:stone-boost", true);
    login({ player: p });
    assert.deepEqual(skills.map((s) => current[s]), skills.map(() => 99), `stage ${stage}`);
    assert.ok(!p.getAttribute("while-guthix-sleeps:stone-boost"), "recovered once");
    // An ordinary boost at the same stage stays.
    const potion = levels(110);
    login({ player: player(core(), potion) });
    assert.deepEqual(skills.map((s) => potion[s]), skills.map(() => 110), `stage ${stage}, ordinary boost`);
  }
});
