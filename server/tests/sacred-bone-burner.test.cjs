// Run after `yarn build`: node --test tests/sacred-bone-burner.test.cjs
// Sacred bone burner (Wiki: Sacred Bone Burner, Cursed Altar).
const assert = require("node:assert/strict");
const path = require("path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Animation } = require("../dist/game/model/Animation");
const { Graphic } = require("../dist/game/model/Graphic");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");
const { Skill } = require("../dist/game/model/Skill");
const { ChatType } = require("../dist/net/protocol/ClientProtocol");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");
const { Task } = require("../dist/game/task/Task");

const BONES = require("../plugins/skills/data/bones.json");
const ASHES = require("../plugins/skills/data/ashes.json");
const plugin = require("../plugins/skills/SacredBoneBurner.plugin");

const events = new Map();
const objectActions = new Map();
let itemOnObject = null;
let tasks = [];
let cycle = 1;
let spawned = [];

const bones = new Map();
const ashes = new Map();

const api = {
  core: {
    CacheDefinitions, Animation, Graphic, Item, Location, Skill, ChatType, HitDamage, HitMask, Task,
    World: { getProcessCycle: () => cycle },
    TaskManager: { submit(task) { tasks.push(task); } },
    Sound: { PRAYER_RECHARGE: { id: 2674 } },
    Sounds: { sendSound(player, sound) { player.sounds.push(sound); } },
  },
  persistAttribute() {},
  onPlayerLogin(handler) { events.set("login", handler); },
  onItemOnObject(handler) { itemOnObject = handler; },
  onObjectInteraction(name, actions) { objectActions.set(name, actions); },
  onCustomEvent(name, handler) { events.set(name, handler); },
  emitCustomEvent(name, payload) {
    if (name === "prayer:bone") payload.bone = bones.get(payload.itemId) ?? null;
    if (name === "prayer:ash") payload.ash = ashes.get(payload.itemId) ?? null;
    events.get(name)?.(payload);
  },
  getItemOnGroundManager: () => ({
    registerLocation(player, item, position) { spawned.push({ player, item, position }); return item; },
  }),
};

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  for (const row of BONES.bones) bones.set(CacheDefinitions.getObjId(row.obj), row);
  for (const row of ASHES.ashes) ashes.set(CacheDefinitions.getObjId(row.obj), row);
  plugin.register(api);
});

function player({ prayer = 99, current = 99, items = [], attributes = {} } = {}) {
  const attrs = new Map(Object.entries(attributes));
  const slots = items.map((id) => ({ id, amount: 1 }));
  const messages = [];
  const varbits = [];
  const graphics = [];
  const animations = [];
  const hits = [];
  const xp = [];
  const who = {
    messages, varbits, graphics, animations, hits, xp, sounds: [], slots, attrs,
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    sendMessage: (text) => messages.push(text),
    getHitpoints: () => 99,
    isRegistered: () => true,
    getIndex: () => 1,
    getLocation: () => new Location(1800, 9900, 0),
    getPrivateArea: () => null,
    setPositionToFace() {},
    performAnimation: (animation) => animations.push(animation.getId()),
    setPrayerPointDrain() {},
    addTickHit(hit) { hits.push(hit); },
    decrementHealth(hit) { return hit; },
    getInventory: () => ({
      getSlotForItemId: (id) => slots.findIndex((slot) => slot.id === id && slot.amount > 0),
      deleteAtSlot(slot) { slots[slot].amount -= 1; },
    }),
    getSkillManager: () => ({
      getMaxLevel: () => prayer,
      getCurrentLevel: () => current,
      setCurrentLevel(_skill, level) { current = level; },
      addExperiences(_skill, amount) { xp.push(amount); },
    }),
    getPacketSender: () => ({
      sendVarbit: (id, value) => varbits.push([id, value]),
      sendTypedMessage: (_type, text) => messages.push(text),
      sendSound: () => who.getPacketSender(),
      sendGlobalGraphic: (graphic) => { graphics.push(graphic.getId()); return who.getPacketSender(); },
    }),
  };
  return who;
}

function burner() {
  return {
    getId: () => CacheDefinitions.getLocId("hosdun_bone_burner"),
    getLocation: () => new Location(1835, 9968, 0),
    getFace: () => 0,
    getDefinition: () => ({ name: "Sacred Bone Burner", sizeX: 1, sizeY: 1 }),
  };
}

function offer(who, obj) {
  const event = { player: who, object: burner(), objectId: burner().getId(), itemId: CacheDefinitions.getObjId(obj), handled: false };
  itemOnObject(event);
  return event;
}

test("the first 100 faith points pay nothing, then offerings pay three times", () => {
  const dragon = CacheDefinitions.getObjId("dragon_bones");
  const who = player({ items: Array(101).fill(dragon) });
  for (let i = 0; i < 100; i += 1) {
    cycle += 1;
    offer(who, "dragon_bones");
  }
  assert.equal(who.xp.length, 0, "the first 100 points pay no Prayer experience");
  assert.equal(who.getAttribute("sacred-bone-burner:faith"), 100);
  assert.equal(who.messages.at(-1), "The shrine is smooth to the touch. You faintly sense Ralos' power.");
  cycle += 1;
  offer(who, "dragon_bones");
  assert.deepEqual(who.xp, [72 * 3]);
  assert.equal(who.slots.filter((slot) => slot.amount > 0).length, 0);
});

test("lava and superior bones are worth 2 and 3, and 200 points leaves the temple key", () => {
  spawned = [];
  const who = player({
    items: [
      CacheDefinitions.getObjId("lava_dragon_bones"),
      CacheDefinitions.getObjId("dragon_bones_superior"),
    ],
    attributes: { "sacred-bone-burner:faith": 195 },
  });
  cycle += 1;
  offer(who, "lava_dragon_bones");
  assert.equal(who.getAttribute("sacred-bone-burner:faith"), 197);
  assert.equal(spawned.length, 0, "not yet 200");
  cycle += 1;
  offer(who, "dragon_bones_superior");
  assert.equal(who.getAttribute("sacred-bone-burner:faith"), 200);
  assert.equal(who.messages.at(-1), "The shrine is hot to the touch as it swells with Ralos' power.");
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].item.getId(), CacheDefinitions.getObjId("hosdun_temple_key"));
  assert.equal(who.getAttribute("sacred-bone-burner:key-spawned"), true);
});

test("a cursed altar pays nothing until 200 points, including the offering that lifts it", () => {
  const who = player({ items: [CacheDefinitions.getObjId("dragon_bones")], attributes: { "sacred-bone-burner:faith": 199, "sacred-bone-burner:cursed": true } });
  cycle += 1;
  offer(who, "dragon_bones");
  assert.equal(who.xp.length, 0);
  assert.equal(who.getAttribute("sacred-bone-burner:cursed"), false);
  assert.ok(who.messages.includes("You sense the dark presence from the cursed altar vanish. You will now gain prayer xp from the Bone Burner."));
});

test("ashes pay three times scattering once faith is high enough, and do not raise faith", () => {
  const who = player({ items: [CacheDefinitions.getObjId("vile_ashes")], attributes: { "sacred-bone-burner:faith": 100 } });
  cycle += 1;
  offer(who, "vile_ashes");
  assert.deepEqual(who.xp, [25 * 3]);
  assert.equal(who.getAttribute("sacred-bone-burner:faith"), 100);
  assert.equal(who.messages.length, 0, "ashes are not a faith offering");
});

test("superior dragon bones below 70 Prayer are refused", () => {
  const who = player({ prayer: 69, items: [CacheDefinitions.getObjId("dragon_bones_superior")] });
  cycle += 1;
  const event = offer(who, "dragon_bones_superior");
  assert.equal(event.handled, true);
  assert.deepEqual(who.messages, ["You need a Prayer level of 70 to offer these bones."]);
  assert.equal(who.slots[0].amount, 1);
  assert.equal(who.xp.length, 0);
});

test("Check-Faith reads the current band", () => {
  const who = player({ attributes: { "sacred-bone-burner:faith": 50 } });
  objectActions.get("Sacred Bone Burner")["Check-Faith"]({ player: who });
  assert.deepEqual(who.messages, ["The shrine is cold to the touch, you do not sense any divine presence."]);
});

test("praying at the cursed altar drains Prayer and hits for the points lost, between 5 and 30", () => {
  const who = player({ current: 12, attributes: { "sacred-bone-burner:cursed": true } });
  objectActions.get("Cursed Altar")["Pray-at"]({ player: who });
  assert.equal(who.getSkillManager().getCurrentLevel(), 0);
  assert.equal(who.hits[0].getDamage(), 12);
  const full = player({ current: 80, attributes: { "sacred-bone-burner:cursed": true } });
  objectActions.get("Cursed Altar")["Pray-at"]({ player: full });
  assert.equal(full.hits[0].getDamage(), 30);
  const empty = player({ current: 0, attributes: { "sacred-bone-burner:cursed": true } });
  objectActions.get("Cursed Altar")["Pray-at"]({ player: empty });
  assert.equal(empty.hits[0].getDamage(), 5);
});

test("fighting Olbertus starts faith at 1, and the dragonstones start it at 100", () => {
  const fought = player();
  events.get("sacred-bone-burner:cursed")({ player: fought });
  assert.equal(fought.getAttribute("sacred-bone-burner:faith"), 1);
  assert.equal(fought.getAttribute("sacred-bone-burner:cursed"), true);
  const paid = player();
  events.get("sacred-bone-burner:bribed")({ player: paid });
  assert.equal(paid.getAttribute("sacred-bone-burner:faith"), 100);
  assert.equal(paid.getAttribute("sacred-bone-burner:cursed"), false);
  assert.deepEqual(paid.varbits, [[CacheDefinitions.getVarbitId("hosdun_ralos_favour"), 100]]);
});
