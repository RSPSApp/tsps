// Run after `yarn build`: node --test tests/consumable-edge-cases.test.cjs
const assert = require("node:assert/strict");
const path = require("path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { Skill } = require("../dist/game/model/Skill");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");

const Potions = require("../plugins/items/Potions.plugin");
const { Item } = require("../dist/game/model/Item");
const { PluginManager } = require("../dist/plugins/PluginManager");
let combinePotions, emptyVessel, staminaFromHook, drinkPotion, core, staminaEffect;
const persisted = new Map();
before(async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  // Register after the cache is up: the potion plugin resolves its orb components at register.
  Potions.register(new Proxy({}, {
    get: (_, key) => key === "core" ? core : (...args) => {
      if (key === "onItemAction") emptyVessel = args[0];
      if (key === "persistAttribute") persisted.set(args[0], args[1]);
      if (key === "onItemFirstAction") drinkPotion = args[0];
      if (key === "onCustomEvent" && args[0] === "potions:apply-stamina") staminaFromHook = args[1];
      if (key === "emitCustomEvent" && args[0] === "potions:stamina-effect") staminaEffect = { ...args[1] };
      // An area holding boosts (Rogues' Den) answers this.
      if (key === "emitCustomEvent" && args[0] === "stats:boost-decay" && args[1].player.boostsHeld) args[1].allowed = false;
      // The Skillcapes plugin answers this; a worn Prayer cape is all these tests need.
      if (key === "emitCustomEvent" && args[0] === "skillcape:has-perk" && args[1].skill === "PRAYER") {
        args[1].result = args[1].player.getEquipment().contains(ItemIdentifiers.PRAYER_CAPE);
      }
      if (key === "onItemOnItem") {
        combinePotions = args[0];
        assert.deepEqual(args[1], { noted: false });
      }
    },
  }));
});
const {
  applyPrayerRestore, applySanfewRestore, applyAncientBrew, applyDivine, processDivine,
  applyMenaphiteRemedy, processMenaphite, applyPrayerRegeneration, processPrayerRegeneration,
  clearPrayerRegeneration, processBoostDecay, notePreserveActivated, sendBoostDrainTimer, curePoisonAndVenom,
  pauseTimedEffects, resumeTimedEffects,
} = Potions._test;

function vessels(ids) {
  const items = ids.map((id) => new Item(id, 1));
  const sent = { messages: [], sounds: [], refreshes: 0 };
  const inventory = {
    getItems: () => items,
    setItem(slot, item) { items[slot] = item; return this; },
    refreshItems() { sent.refreshes++; return this; },
  };
  const sender = {
    sendSound(id) { sent.sounds.push(id); return sender; },
    sendTypedMessage(type, text) { sent.messages.push(text); return sender; },
  };
  return { items, sent, player: { getInventory: () => inventory, getPacketSender: () => sender, sendMessage() {} } };
}

function pour(sourceId, targetId, sourceSlot = 0, targetSlot = 1, detail = false) {
  const { items, sent, player } = vessels([sourceId, targetId]);
  const event = {
    player, usedItemId: sourceId, usedWithItemId: targetId,
    usedItemSlot: sourceSlot, usedWithItemSlot: targetSlot, handled: false,
  };
  combinePotions(event);
  const result = { ids: items.map((item) => item.getId()), refreshes: sent.refreshes, handled: event.handled };
  return detail ? { ...result, ...sent } : result;
}

test("using matching potions combines doses in either order and leaves a vial", () => {
  const I = ItemIdentifiers;
  assert.deepEqual(pour(I.ENERGY_POTION_1_, I.ENERGY_POTION_3_), {
    ids: [I.VIAL, I.ENERGY_POTION_4_], refreshes: 1, handled: true,
  });
  assert.deepEqual(pour(I.ENERGY_POTION_3_, I.ENERGY_POTION_1_), {
    ids: [I.VIAL, I.ENERGY_POTION_4_], refreshes: 1, handled: true,
  });
  assert.deepEqual(pour(I.PRAYER_POTION_3_, I.PRAYER_POTION_3_), {
    ids: [I.PRAYER_POTION_2_, I.PRAYER_POTION_4_], refreshes: 1, handled: true,
  });
  assert.deepEqual(pour(I.GUTHIX_REST_1_, I.GUTHIX_REST_3_), {
    ids: [I.EMPTY_CUP, I.GUTHIX_REST_4_], refreshes: 1, handled: true,
  });
});

test("combining never mixes potion variants, notes or the same slot", () => {
  const I = ItemIdentifiers;
  for (const [a, b, targetSlot] of [
    [I.ENERGY_POTION_1_, I.PRAYER_POTION_3_, 1],
    [I.SUPER_RESTORE_1_, I.BLIGHTED_SUPER_RESTORE_3_, 1],
    [I.ENERGY_POTION_1__2, I.ENERGY_POTION_3_, 1],
    [I.ENERGY_POTION_3_, I.ENERGY_POTION_3_, 0],
  ]) {
    const result = pour(a, b, 0, targetSlot);
    assert.deepEqual(result.ids, [a, b]);
    assert.equal(result.refreshes, 0);
  }
  const result = pour(I.ENERGY_POTION_1_, I.ENERGY_POTION_4_);
  assert.deepEqual(result.ids, [I.ENERGY_POTION_1_, I.ENERGY_POTION_4_]);
  assert.equal(result.refreshes, 0);
});

test("pouring says how many doses there are now, with the pouring sound", () => {
  const I = ItemIdentifiers;
  const result = pour(I.SUPER_RESTORE_2_, I.SUPER_RESTORE_3_, 0, 1, true);
  assert.deepEqual(result.ids, [I.SUPER_RESTORE_1_, I.SUPER_RESTORE_4_]);
  assert.deepEqual(result.messages, ["You have combined the liquid into four doses."]);
  assert.deepEqual(result.sounds, [2401]);
  assert.deepEqual(pour(I.SUPER_RESTORE_1_, I.SUPER_RESTORE_2_, 0, 1, true).messages, ["You have combined the liquid into three doses."]);
});

test("potions with no drink effect and barbarian mixes combine through the cache's dose enum", () => {
  const obj = (name) => core.CacheDefinitions.getObjId(name);
  assert.deepEqual(pour(obj("1dosegoading"), obj("2dosegoading")).ids, [obj("vial_empty"), obj("3dosegoading")]);
  assert.deepEqual(pour(obj("brutal_1dose1attack"), obj("brutal_1dose1attack")).ids, [obj("vial_empty"), obj("brutal_2dose1attack")]);
});

test("a potion used on an empty vial is shared out, the larger half staying", () => {
  const I = ItemIdentifiers;
  const result = pour(I.SUPER_RESTORE_3_, I.VIAL, 0, 1, true);
  assert.deepEqual(result.ids, [I.SUPER_RESTORE_2_, I.SUPER_RESTORE_1_]);
  assert.deepEqual(result.messages, ["You divide the liquid between the vessels."]);
  assert.deepEqual(pour(I.VIAL, I.SUPER_RESTORE_4_).ids, [I.SUPER_RESTORE_2_, I.SUPER_RESTORE_2_]);
  assert.deepEqual(pour(I.SUPER_RESTORE_1_, I.VIAL).ids, [I.SUPER_RESTORE_1_, I.VIAL]);
});

test("Empty leaves the vial: potions, unfinished potions and a vial of water", () => {
  const obj = (name) => core.CacheDefinitions.getObjId(name);
  for (const name of ["3dose2restore", "ranarrvial", "vial_water", "weapon_poison"]) {
    const { items, sent, player } = vessels([obj(name)]);
    const event = { player, itemId: obj(name), slot: 0, clickType: 4, handled: false };
    emptyVessel(event);
    assert.equal(event.handled, true, name);
    assert.equal(items[0].getId(), obj("vial_empty"), name);
    assert.deepEqual(sent.messages, ["You empty the vial."]);
  }
  const { player } = vessels([obj("3dose2restore")]);
  const drink = { player, itemId: obj("3dose2restore"), slot: 0, clickType: 1, handled: false };
  emptyVessel(drink);
  assert.equal(drink.handled, false, "Drink is not Empty");
});

function createPlayer({ base = 99, current = 1, inventory = [], equipment = [] } = {}) {
  const levels = new Map(Skill.values().map((skill) => [skill, current]));
  const attributes = new Map();
  const varbits = [];
  const heard = []; // [sound id, loops]
  let runEnergy = 0;
  const poisonImmunity = {
    seconds: 0,
    startedAt: 0,
    start(seconds) { this.seconds = seconds; this.startedAt = Date.now(); },
    stop() { this.seconds = 0; },
    secondsRemaining() { return this.seconds > 0 ? Math.max(0, this.seconds - Math.floor((Date.now() - this.startedAt) / 1000)) : 0; },
    finished() { return this.secondsRemaining() === 0; },
  };
  const player = {
    levels,
    heard,
    varbits,
    attributes,
    prayerActive: [],
    poisonImmunity,
    poisonDamage: current,
    venomed: current > 0,
    isVenomed() { return this.venomed && this.poisonDamage > 0; },
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPrayerActive: () => player.prayerActive,
    getInventory: () => ({ contains: (id) => inventory.includes(id) }),
    getEquipment: () => ({ contains: (id) => equipment.includes(id) }),
    getPacketSender: () => ({ sendSound() { return this; }, sendPoisonType() {}, sendRunEnergy() {}, sendTypedMessage() { return this; }, sendVarbit(id, value) { varbits.push([id, value]); return this; }, sendSoundEffect(id, loops) { heard.push([id, loops]); return this; } }),
    getSession: () => ({ sendClientPacket() {} }),
    setHitpoints(value) { levels.set(Skill.HITPOINTS, value); },
    setPoisonDamage(value) { player.poisonDamage = value; },
    setVenomed(value) { player.venomed = value; },
    getRunEnergy: () => runEnergy,
    setRunEnergy(value) { runEnergy = value; },
    sendMessage() {},
    getCombat: () => ({ getPoisonImmunityTimer: () => poisonImmunity }),
    getSkillManager: () => ({
      getMaxLevel: () => base,
      getRestingLevel: () => base,
      getCurrentLevel: (skill) => levels.get(skill),
      setCurrentLevels: (skill, level) => levels.set(skill, level),
      increaseCurrentLevel: (skill, amount, max) => levels.set(skill, Math.min(max, levels.get(skill) + amount)),
      decreaseCurrentLevel: (skill, amount, minimum) => levels.set(skill, Math.max(minimum, levels.get(skill) - amount)),
    }),
  };
  return player;
}

test("prayer potions restore 7 + 25%, or 27% with a holy wrench or worn prayer cape", () => {
  const plain = createPlayer();
  applyPrayerRestore(plain, false);
  assert.equal(plain.levels.get(Skill.PRAYER), 1 + 7 + 24);
  const wrench = createPlayer({ inventory: [ItemIdentifiers.HOLY_WRENCH] });
  applyPrayerRestore(wrench, false);
  assert.equal(wrench.levels.get(Skill.PRAYER), 1 + 7 + 26);
  const cape = createPlayer({ equipment: [ItemIdentifiers.PRAYER_CAPE] });
  applyPrayerRestore(cape, true);
  assert.equal(cape.levels.get(Skill.PRAYER), 1 + 8 + 26);
});

test("prayer-restoring potions play no prayer recharge sound (only the drink sound)", () => {
  const PRAYER_RECHARGE = 2674;
  for (const [name, apply] of [
    ["prayer potion", (player) => applyPrayerRestore(player, false)],
    ["super restore", (player) => applyPrayerRestore(player, true)],
    ["sanfew serum", applySanfewRestore],
    ["ancient brew", (player) => applyAncientBrew(player, 2, 0.05)],
  ]) {
    const player = createPlayer();
    const sounds = [];
    const sender = player.getPacketSender();
    sender.sendSoundEffect = (id) => { sounds.push(id); return sender; };
    player.getPacketSender = () => sender;
    player.getUsername = () => "drinker";
    apply(player);
    assert.ok(!sounds.includes(PRAYER_RECHARGE), `${name} sent ${sounds}`);
  }
});

test("a Sanfew dose restores 4 + 30% (prayer 32% with the bonus)", () => {
  const player = createPlayer({ equipment: [ItemIdentifiers.RING_OF_THE_GODS_I_] });
  applySanfewRestore(player);
  assert.equal(player.levels.get(Skill.ATTACK), 1 + 4 + 29);
  assert.equal(player.levels.get(Skill.PRAYER), 1 + 4 + 31);
});

test("two divine potions keep their own five minutes: the second doesn't drop the first's boost (Wiki)", (t) => {
  const player = createPlayer({ current: 99 });
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  applyDivine(player, (p) => p.levels.set(Skill.ATTACK, 118), [Skill.ATTACK]);
  now += 60_000;
  applyDivine(player, (p) => p.levels.set(Skill.RANGED, 112), [Skill.RANGED]);
  const skills = () => (player.getAttribute("potions:divine:state")?.targets ?? []).map((entry) => entry.skillIndex).sort();
  assert.deepEqual(skills(), [Skill.ATTACK.getIndex(), Skill.RANGED.getIndex()].sort(), "both stay pinned");
  now += 4 * 60_000 + 1; // the first potion's five minutes are over, the second has a minute left
  processDivine(player);
  assert.equal(player.levels.get(Skill.ATTACK), 99, "the first potion's boost ends on its own time");
  assert.equal(player.levels.get(Skill.RANGED), 112, "the second's is still held");
  assert.deepEqual(skills(), [Skill.RANGED.getIndex()]);
  now += 60_000;
  processDivine(player);
  assert.equal(player.levels.get(Skill.RANGED), 99);
  assert.equal(player.getAttribute("potions:divine:state"), null);
});

// rsprox_transcripts/239/04263.txt (a normal world): the warning as the timers reach 30 ticks, the worn-off line at 0,
// one line for a potion's skills together. 234 and 237: a divine ranging potion's own warning. 237/01148.txt and seven
// more: dying clears the timers with no line.
test("divine potions: the warning at 30 ticks left, the worn-off line at the end, and a silent clear on death", (t) => {
  const WARNING = "<col=ff3045>Your divine potion effect is about to expire.</col>";
  const RANGING = "<col=ff3045>Your divine ranging potion is about to expire.</col>";
  const WORN_OFF = "<col=ff3045>The effects of the divine potion have worn off.";
  const TICK = 600;
  let now = 2_000_000;
  t.mock.method(Date, "now", () => now);
  const drink = (skills) => {
    const player = createPlayer({ current: 99 });
    const lines = [];
    player.sendMessage = (text) => lines.push(text);
    applyDivine(player, (p) => { for (const skill of skills) p.levels.set(skill, 112); }, skills);
    return { player, lines };
  };
  const bastion = drink([Skill.RANGED, Skill.DEFENCE]);
  now += 469 * TICK;
  processDivine(bastion.player);
  assert.deepEqual(bastion.lines, [], "31 ticks left: nothing yet");
  now += TICK;
  processDivine(bastion.player);
  processDivine(bastion.player);
  assert.deepEqual(bastion.lines, [WARNING], "30 ticks left: one line for both skills, once");
  assert.deepEqual(bastion.player.heard, [[4195, 3]], "with its sound");
  now += 30 * TICK;
  processDivine(bastion.player);
  assert.deepEqual(bastion.lines, [WARNING, WORN_OFF]);
  assert.deepEqual(bastion.player.heard, [[4195, 3], [2607, 1]]);
  assert.equal(bastion.player.levels.get(Skill.RANGED), 99);

  const ranging = drink([Skill.RANGED]);
  now += 470 * TICK;
  processDivine(ranging.player);
  assert.deepEqual(ranging.lines, [RANGING], "the divine ranging potion names itself");

  const dead = drink([Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]);
  Potions._test.clearDivineOnDeath({ player: dead.player });
  assert.equal(dead.player.getAttribute("potions:divine:state"), null);
  now += 600 * TICK;
  processDivine(dead.player);
  assert.deepEqual([dead.lines, dead.player.heard], [[], []], "no line or sound on death, and none later");
});

/** What a save adds to the player's own attributes, on the player the next login makes of it. */
function saveAndLoad(player) {
  const save = { attributes: {} };
  pauseTimedEffects({ player, save });
  for (const [key, value] of Object.entries(save.attributes)) player.setAttribute(key, value);
}

test("a divine potion's timer pauses while logged out and the state survives a save", () => {
  const player = createPlayer({ current: 99 });
  applyDivine(player, (p) => p.levels.set(Skill.ATTACK, 118), [Skill.ATTACK]);
  const state = player.getAttribute("potions:divine:state");
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state, "the state is JSON so it can be persisted");
  const remaining = state.endsAt - Date.now();
  saveAndLoad(player);
  player.setAttribute("potions:paused-at", player.getAttribute("potions:paused-at") - 60 * 60 * 1000);
  resumeTimedEffects({ player });
  const resumed = player.getAttribute("potions:divine:state");
  assert.ok(resumed.endsAt - Date.now() >= remaining + 60 * 60 * 1000 - 50);
  player.levels.set(Skill.ATTACK, 105);
  processDivine(player);
  assert.equal(player.levels.get(Skill.ATTACK), 105, "the reduced divine level holds after a relog");
  assert.equal(player.getAttribute("potions:divine:state").targets[0].target, 105);
});

const SpellTeleports = require("../plugins/combat/SpellTeleports.plugin");
const teleports = [];
/** Stands in for Construction's "construction:house-tablet" answer. */
let ownsHouse = true;
const HOUSE_PORTAL = new (require("../dist/game/model/Location").Location)(2953, 3224, 0);
function houseTablet(request) {
  if (!ownsHouse) return;
  request.destination = HOUSE_PORTAL;
  request.onArrival = request.option === "outside" ? null : () => "entered";
}
let allowTeleport = true;
let breakTablet;
SpellTeleports.register({
  core: {
    Location: require("../dist/game/model/Location").Location,
    ItemDefinition: { forId: (id) => ({ getName: () => (
      id === ItemIdentifiers.VARROCK_TELEPORT ? "Varrock teleport" :
      id === ItemIdentifiers.RELLEKKA_TELEPORT ? "Rellekka teleport" :
      id === ItemIdentifiers.NARDAH_TELEPORT ? "Nardah teleport" : "Teleport to house"
    ) }) },
    TeleportHandler: {
      checkReqs: () => allowTeleport,
      confirm: (player, destination, go, level, { item } = {}) => go(item),
      teleport: (player, destination, type, warning, onArrival, onMiddle) =>
        teleports.push({ destination, type, onArrival, onMiddle }),
    },
    TeleportType: { TELE_TAB: "TELE_TAB", TELE_SCROLL: "TELE_SCROLL" },
    SpellTeleports: require("../dist/game/content/combat/magic/SpellTeleports").SpellTeleports,
    LunarSpells: { getTeleportDestinations: () => [] },
    ArceuusSpells: { getTeleportDestinations: () => [] },
    MagicSpellbook: require("../dist/game/model/MagicSpellbook").MagicSpellbook,
    RegionManager: { blocked: () => false },
  },
  persistAttribute() {},
  onItemAction: (handler) => { breakTablet = handler; },
  onPlayerLogin() {},
  onSpellCast() {},
  emitCustomEvent: (name, request) => houseTablet(request),
  onCustomEvent() {},
  onInterfaceActionClick() {},
});

function tabletHolder(count) {
  const items = new Array(count).fill(ItemIdentifiers.VARROCK_TELEPORT);
  return {
    items,
    getAttribute: () => undefined,
    getInventory: () => ({
      contains: (id) => items.includes(id),
      deleteNumber: (id) => items.splice(items.indexOf(id), 1),
    }),
  };
}

test("breaking a tablet teleports to its spell's destination and uses one tablet", () => {
  teleports.length = 0;
  allowTeleport = true;
  const player = tabletHolder(2);
  const event = { player, itemId: ItemIdentifiers.VARROCK_TELEPORT, option: "Break", handled: false };
  breakTablet(event);
  assert.equal(event.handled, true);
  assert.equal(player.items.length, 2, "the tablet goes as it is absorbed, two ticks in");
  teleports[0].onMiddle();
  assert.equal(player.items.length, 1);
  // Anywhere in the Varrock spell's 5x5 landing square (rsprox captures).
  const { destination } = teleports[0];
  assert.ok(Math.abs(destination.getX() - 3213) <= 2 && Math.abs(destination.getY() - 3424) <= 2, `${destination.getX()},${destination.getY()}`);
  assert.equal(teleports[0].type, "TELE_TAB");
});

test("a redirected Rellekka house tablet goes to the portal outside the Fremennik gates", () => {
  teleports.length = 0;
  allowTeleport = true;
  const player = tabletHolder(1);
  const event = { player, itemId: ItemIdentifiers.RELLEKKA_TELEPORT, option: "Break", handled: false };
  player.items[0] = ItemIdentifiers.RELLEKKA_TELEPORT;
  breakTablet(event);
  assert.equal(event.handled, true);
  assert.equal(teleports.length, 1);
  assert.deepEqual(
    [teleports[0].destination.getX(), teleports[0].destination.getY(), teleports[0].destination.getZ()],
    [2670, 3632, 0]
  );
  assert.equal(teleports[0].type, "TELE_TAB");
});

test("a Nardah scroll uses its Teleport action and is used up on the click", () => {
  teleports.length = 0;
  allowTeleport = true;
  const player = tabletHolder(1);
  player.items[0] = ItemIdentifiers.NARDAH_TELEPORT;
  const event = { player, itemId: ItemIdentifiers.NARDAH_TELEPORT, option: "Teleport", handled: false };
  breakTablet(event);
  assert.equal(event.handled, true);
  assert.equal(teleports.length, 1);
  assert.deepEqual(
    [teleports[0].destination.getX(), teleports[0].destination.getY(), teleports[0].destination.getZ()],
    [3419, 2917, 0], // the Wiki's Nardah teleport map
  );
  assert.equal(teleports[0].type, "TELE_SCROLL");
  assert.equal(player.items.length, 0, "scrolls go on the click (docs/teleport-tablets.md)");
});

test("a refused tablet (teleblock, deep Wilderness, busy) is not used up", () => {
  teleports.length = 0;
  allowTeleport = false;
  const player = tabletHolder(1);
  breakTablet({ player, itemId: ItemIdentifiers.VARROCK_TELEPORT, option: "Break", handled: false });
  assert.equal(player.items.length, 1);
  assert.equal(teleports.length, 0);
});

function houseTabletHolder() {
  const items = [ItemIdentifiers.TELEPORT_TO_HOUSE];
  return {
    items,
    getInventory: () => ({
      contains: (id) => items.includes(id),
      deleteNumber: (id) => items.splice(items.indexOf(id), 1),
    }),
  };
}

test("a house tablet without a house is refused and kept", () => {
  teleports.length = 0;
  allowTeleport = true;
  ownsHouse = false;
  const player = houseTabletHolder();
  const event = { player, itemId: ItemIdentifiers.TELEPORT_TO_HOUSE, option: "Break", handled: false };
  breakTablet(event);
  assert.equal(event.handled, true);
  assert.equal(player.items.length, 1);
  assert.equal(teleports.length, 0);
});

test("a house tablet goes to the house portal and enters unless Outside was chosen", () => {
  teleports.length = 0;
  allowTeleport = true;
  ownsHouse = true;
  for (const option of ["Break", "Inside", "Outside"]) {
    breakTablet({ player: houseTabletHolder(), itemId: ItemIdentifiers.TELEPORT_TO_HOUSE, option, handled: false });
  }
  assert.equal(teleports.length, 3);
  assert.ok(teleports.every(({ destination }) => destination === HOUSE_PORTAL));
  assert.deepEqual(teleports.map(({ onArrival }) => onArrival?.() ?? null), ["entered", "entered", null]);
});

/** The boost cycle runs on the game-tick clock (Potions boostClock): a fixed tick, in milliseconds. */
function tickClock(t, cycle = 10_000) {
  t.mock.method(require("../dist/game/World").World, "getProcessCycle", () => cycle);
  return () => cycle * 600;
}

test("the minute cycle decays boosts one point toward base and leaves drains to the core", (t) => {
  const now = tickClock(t);
  const player = createPlayer({ base: 99, current: 99 });
  player.levels.set(Skill.ATTACK, 110);
  player.levels.set(Skill.STRENGTH, 90);
  player.levels.set(Skill.PRAYER, 110);
  player.levels.set(Skill.HITPOINTS, 110);

  processBoostDecay(player);
  assert.equal(player.levels.get(Skill.ATTACK), 110, "the first process only arms the cycle");
  player.setAttribute("potions:boost-cycle", now() - 1);
  processBoostDecay(player);
  assert.equal(player.levels.get(Skill.ATTACK), 109, "a boost loses a point");
  assert.equal(player.levels.get(Skill.STRENGTH), 90, "drains restore on the core's own timer, not a second time here");
  assert.equal(player.levels.get(Skill.PRAYER), 110, "prayer points do not decay");
  assert.equal(player.levels.get(Skill.HITPOINTS), 110, "hitpoints above base drop on the core's Hitpoints timer");
});

/** A player whose restore timer is sent every 25 ticks from `from`; `run(to)` plays ticks and returns the drains. */
function boostClockPlayer(t, from) {
  let cycle = from;
  t.mock.method(require("../dist/game/World").World, "getProcessCycle", () => cycle);
  const player = createPlayer({ base: 80, current: 80 });
  const sent = [];
  player.getPacketSender = () => ({ sendClientScript: (_id, period, left) => { sent.push([cycle, left, period]); } });
  const run = (to) => {
    const drains = [];
    for (; cycle <= to; cycle++) {
      const was = new Map(player.levels);
      if (cycle % 25 === 0) sendBoostDrainTimer({ player, remaining: ((1050 - cycle) % 100 + 100) % 100 || 100 });
      processBoostDecay(player);
      for (const [skill, level] of player.levels) if (level < was.get(skill)) drains.push([cycle, skill]);
    }
    return drains;
  };
  return { player, sent, run, relogAt: (at) => { saveAndLoad(player); resumeTimedEffects({ player }); cycle = at; } };
}

// Issue 10534. Wiki (Temporary skill boost): "combat skills are on a separate timer to non-combat skills". Live drains
// the others as the "Boosts draining" countdown wraps to a full period (rsprox.net 820, Mining at 3225 and 4325).
test("a boosted skill that is not a combat one drains as the countdown wraps, 75 to 100 ticks after the boost", (t) => {
  const f = boostClockPlayer(t, 900);
  assert.deepEqual(f.run(909), []);
  f.player.levels.set(Skill.MINING, 83);
  assert.deepEqual(f.run(1300), [[1000, Skill.MINING], [1100, Skill.MINING], [1200, Skill.MINING]]);
  assert.deepEqual(f.sent.slice(0, 7).map(([at, left]) => [at, left]), [[900, 100], [925, 75], [950, 50], [975, 25], [1000, 100], [1025, 75], [1050, 50]]);
  assert.deepEqual(f.sent.slice(-5).map(([at, left]) => [at, left]), [[1200, 100], [1225, 100], [1250, 100], [1275, 100], [1300, 100]], "nothing is boosted after 1200");
  f.player.levels.set(Skill.SLAYER, 82);
  assert.deepEqual(f.run(1400), [[1400, Skill.SLAYER]], "a new boost starts the countdown again");
});

test("combat skills keep their own cycle, and another skill's boost joins the countdown they started", (t) => {
  const f = boostClockPlayer(t, 900);
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC]) f.player.levels.set(skill, 85);
  f.run(960); // the countdown started at 900 (75), 925 (50), 950 (25)
  f.player.levels.set(Skill.MINING, 83);
  const drains = f.run(1125);
  assert.deepEqual(drains.filter(([, skill]) => skill === Skill.MINING).map(([at]) => at), [975, 1075]);
  for (const combat of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC]) {
    assert.deepEqual(drains.filter(([, skill]) => skill === combat).map(([at]) => at), [1025, 1125]);
  }
});

const PRESERVE = () => core.PrayerHandler.PRESERVE;
function preserveOn(player) {
  player.prayerActive[PRESERVE()] = true;
  notePreserveActivated({ player, prayerId: PRESERVE() });
}

test("with Preserve on the other skills drain every 150 ticks, and it takes its 50 back as it goes off", (t) => {
  const f = boostClockPlayer(t, 900);
  f.player.levels.set(Skill.MINING, 85);
  preserveOn(f.player);
  assert.deepEqual(f.run(1175), [[1025, Skill.MINING], [1175, Skill.MINING]]);
  f.player.prayerActive[PRESERVE()] = false;
  assert.deepEqual(f.run(1400), [[1275, Skill.MINING], [1375, Skill.MINING]]);
});

test("Preserve flicked on for a tick at a time does nothing for the other skills", (t) => {
  for (const every of [100, 25]) {
    const f = boostClockPlayer(t, 900);
    f.player.levels.set(Skill.MINING, 90);
    const drains = f.run(974);
    for (let at = 975; at < 1400; at += every) {
      preserveOn(f.player);
      drains.push(...f.run(at));
      f.player.prayerActive[PRESERVE()] = false;
      drains.push(...f.run(at + every - 1));
    }
    assert.deepEqual(drains.map(([at]) => at), [975, 1075, 1175, 1275, 1375], `on one tick in ${every}`);
  }
});

// rsprox.net: 3353 at 50, 3374 at 50, 3285 at 3400 and 3359 at 2425 for on; 3359 at 5375 and 3285 at 3425 for off.
test("the countdown gains 50 ticks once Preserve has been on for 25, and loses them when it goes off, as recorded", (t) => {
  // Boosted at 900: 75, 50, 25, 100 at 900, 925, 950, 975, and so on.
  for (const [before, last, next] of [[975, 100, 125], [1000, 75, 100], [1025, 50, 75], [1050, 25, 50]]) {
    const f = boostClockPlayer(t, 900);
    f.player.levels.set(Skill.ATTACK, 95);
    f.run(before - 11);
    preserveOn(f.player); // under 25 ticks at the next send, over at the one after
    f.run(before + 25);
    assert.deepEqual(f.sent.slice(-2), [[before, last, 100], [before + 25, next, 150]]);
  }
  for (const [on, off, was, next] of [[999, 1150, 150, 75], [999, 1025, 125, 50], [999, 1050, 100, 25], [999, 1075, 75, 100], [999, 1100, 50, 100], [999, 1125, 25, 100]]) {
    const f = boostClockPlayer(t, 925);
    f.player.levels.set(Skill.ATTACK, 95);
    f.run(on);
    preserveOn(f.player);
    f.run(off);
    const start = f.sent.at(-1);
    f.player.prayerActive[PRESERVE()] = false;
    f.run(off + 25);
    assert.deepEqual([start.slice(1), f.sent.at(-1).slice(1)], [[was, 150], [next, 100]], `${was} left`);
  }
});

// rsprox.net 3353 to 3354 ([150,100], then [100,50]), 3380 to 3381 ([150,50], [100,0], [100,100]) and 3390 to 3391
// ([150,25], nothing at the login, [100,100]).
test("a logout under Preserve comes back without its 50 ticks", (t) => {
  for (const [until, was, sent, drainsAt] of [[950, 75, [[2000, 25, 100], [2025, 100, 100]], 2025], [975, 50, [[2000, 0, 100], [2025, 100, 100]], 2025], [1000, 25, [[2025, 100, 100]], 2025]]) {
    const f = boostClockPlayer(t, 900);
    f.player.levels.set(Skill.MINING, 85);
    preserveOn(f.player);
    f.run(until);
    assert.deepEqual(f.sent.at(-1), [until, was, 150]);
    f.player.prayerActive[PRESERVE()] = false;
    f.sent.length = 0;
    f.relogAt(2000);
    assert.deepEqual(f.run(2025), [[drainsAt, Skill.MINING]]);
    assert.deepEqual(f.sent, sent);
  }
});

// rsprox.com 703 to 704 to 705: the last send before each logout reads 25 and so does the login's; Mining, boosted to
// 64, is 63 at the wrap 25 ticks into 705.
test("a login repeats the countdown's last value and drains nothing itself", (t) => {
  const f = boostClockPlayer(t, 900);
  f.player.levels.set(Skill.MINING, 83);
  assert.deepEqual(f.run(960), []);
  assert.deepEqual(f.sent.at(-1), [950, 25, 100]);
  for (const at of [2000, 3000]) {
    f.relogAt(at);
    assert.deepEqual(f.run(at + 10), []);
    assert.deepEqual(f.sent.at(-1), [at, 25, 100]);
  }
  assert.deepEqual(f.run(3030), [[3025, Skill.MINING]]);
});

test("where an area holds boosts the other skills' countdown waits too", (t) => {
  const f = boostClockPlayer(t, 900);
  f.player.levels.set(Skill.MINING, 83);
  f.run(960);
  f.player.boostsHeld = true;
  assert.deepEqual(f.run(1360), []);
  assert.deepEqual(f.sent.at(-1), [1350, 100, 100]);
  f.player.boostsHeld = false;
  assert.deepEqual(f.run(1380), [[1375, Skill.MINING]]);
});

test("Preserve stretches the boost cycle to 90 seconds once it has been on for 15", (t) => {
  const now = tickClock(t);
  const { PrayerHandler } = core;
  const player = createPlayer({ base: 99, current: 99 });
  player.levels.set(Skill.ATTACK, 110);
  player.prayerActive[PrayerHandler.PRESERVE] = true;
  notePreserveActivated({ player, prayerId: PrayerHandler.PRESERVE });
  player.setAttribute("potions:preserve-since", now() - 15_000);

  const cycleEnd = now() - 1;
  player.setAttribute("potions:boost-cycle", cycleEnd);
  processBoostDecay(player);
  assert.equal(player.levels.get(Skill.ATTACK), 110, "the boost holds when the minute ends");
  assert.equal(player.getAttribute("potions:boost-cycle"), cycleEnd + 30_000, "the cycle runs 30 seconds longer");
  player.setAttribute("potions:boost-cycle", now() - 1);
  processBoostDecay(player);
  assert.equal(player.levels.get(Skill.ATTACK), 109, "then the stretched cycle decays it");

  notePreserveActivated({ player, prayerId: PrayerHandler.PRESERVE });
  // Its last warm moment was over 13 seconds ago, so the turn-off grace below does not apply either.
  player.setAttribute("potions:preserve-warm-at", now() - 14_000);
  player.setAttribute("potions:boost-cycle", now() - 1);
  processBoostDecay(player);
  assert.equal(player.levels.get(Skill.ATTACK), 108, "Preserve switched on under 15 seconds ago does not stretch it");
});

// Wiki (Preserve): "Players can turn off Preserve when there are less than 13 seconds left until the next buff
// drain, and still keep the full effect."
test("Preserve turned off under 13 seconds before the cycle ends still stretches it; earlier does not", (t) => {
  const now = tickClock(t);
  const { PrayerHandler } = core;
  for (const [secondsLeft, stretched] of [[12, true], [14, false]]) {
    const player = createPlayer({ base: 99, current: 99 });
    player.levels.set(Skill.ATTACK, 110);
    player.prayerActive[PrayerHandler.PRESERVE] = true;
    player.setAttribute("potions:preserve-since", now() - 20_000);
    player.setAttribute("potions:boost-cycle", now() + secondsLeft * 1000);
    processBoostDecay(player); // a tick with Preserve on and warm
    player.prayerActive[PrayerHandler.PRESERVE] = false;
    // The cycle ends secondsLeft later: move it to now, keeping the gap since Preserve was warm.
    player.setAttribute("potions:preserve-warm-at", Number(player.getAttribute("potions:preserve-warm-at")) - secondsLeft * 1000);
    const cycleEnd = now() - 1;
    player.setAttribute("potions:boost-cycle", cycleEnd);
    processBoostDecay(player);
    assert.equal(player.levels.get(Skill.ATTACK), stretched ? 110 : 109, `turned off with ${secondsLeft} seconds left`);
    if (stretched) assert.equal(player.getAttribute("potions:boost-cycle"), cycleEnd + 30_000);
  }
});

test("the 13-second Preserve grace is measured to the cycle's end, not to the tick that processes it", (t) => {
  const now = tickClock(t);
  // Turned off 12.8 seconds before the cycle ended, which a tick processes 0.6 seconds late: 13.4 seconds after.
  const player = createPlayer({ base: 99, current: 99 });
  const scripts = [];
  player.getPacketSender = () => ({ sendClientScript: (...args) => { scripts.push(args); } });
  player.levels.set(Skill.ATTACK, 110);
  const cycleEnd = now() - 600;
  player.setAttribute("potions:preserve-warm-at", cycleEnd - 12_800);
  player.setAttribute("potions:boost-cycle", cycleEnd);
  sendBoostDrainTimer({ player });
  assert.deepEqual(scripts.pop(), [4518, 100, 75], "the overlay's countdown drops Preserve's 30 seconds as it goes off");
  processBoostDecay(player);
  assert.equal(player.levels.get(Skill.ATTACK), 110, "the boost holds");
  assert.equal(player.getAttribute("potions:boost-cycle"), cycleEnd + 30_000, "the cycle is stretched");
});

test("the modified stats overlay's boost drain timer shows the ticks left in the boost cycle", (t) => {
  const now = tickClock(t);
  const { PrayerHandler } = core;
  const player = createPlayer({ base: 99, current: 99 });
  const scripts = [];
  player.getPacketSender = () => ({ sendClientScript: (...args) => { scripts.push(args); } });
  player.setAttribute("potions:boost-cycle", now() + 30_000 - 100);
  sendBoostDrainTimer({ player });
  assert.deepEqual(scripts.pop(), [4518, 100, 100], "nothing boosted: a full minute");
  player.levels.set(Skill.ATTACK, 110);
  sendBoostDrainTimer({ player });
  assert.deepEqual(scripts.pop(), [4518, 100, 75], "the first send after a boost reads 25 short of a full period (rsprox 239/04288)");
  player.prayerActive[PrayerHandler.PRESERVE] = true;
  player.setAttribute("potions:preserve-since", now() - 1_000);
  sendBoostDrainTimer({ player });
  assert.deepEqual(scripts.pop(), [4518, 100, 50], "Preserve on for a second: nothing yet");
  player.setAttribute("potions:preserve-since", now() - 15_000);
  sendBoostDrainTimer({ player });
  assert.deepEqual(scripts.pop(), [4518, 150, 75], "on for 15 seconds: 50 more ticks");

  player.prayerActive[PrayerHandler.PRESERVE] = false;
  player.setAttribute("potions:boost-cycle-preserved", true);
  player.setAttribute("potions:boost-cycle", now() + 84_000 - 100);
  sendBoostDrainTimer({ player });
  assert.deepEqual(scripts.pop(), [4518, 100, 100], "off: a minute again, whatever the combat skills' cycle was stretched to");
  player.setAttribute("potions:boost-cycle-preserved", false);
  player.setAttribute("potions:boost-cycle", now() - 1);
  sendBoostDrainTimer({ player });
  assert.deepEqual(scripts.pop(), [4518, 100, 75], "and it goes on");
});

test("the boost drain timer counts Preserve on a cycle ending before the decay has run", (t) => {
  const now = tickClock(t);
  const { PrayerHandler } = core;
  const ticksTo = (at) => Math.ceil((at - now()) / 600);
  for (const [preserved, ticks, label] of [
    [false, 50, "Preserve stretches the ending cycle by 30 seconds"],
    [true, 150, "the next cycle starts, and Preserve will stretch it too"],
  ]) {
    // The timer reads 25 short of the drain, as live's does (rsprox 239/04288).
    const shown = 125; // the first send after the boost: 25 short of Preserve's period
    const player = createPlayer({ base: 99, current: 99 });
    const scripts = [];
    player.getPacketSender = () => ({ sendClientScript: (...args) => { scripts.push(args); } });
    player.levels.set(Skill.ATTACK, 110);
    player.prayerActive[PrayerHandler.PRESERVE] = true;
    player.setAttribute("potions:preserve-since", now() - 120_000);
    player.setAttribute("potions:boost-cycle-preserved", preserved);
    player.setAttribute("potions:boost-cycle", now() - 1);
    sendBoostDrainTimer({ player });
    assert.deepEqual(scripts.pop(), [4518, 150, shown], label);
    processBoostDecay(player);
    if (preserved) {
      // The cycle that just started ends in 100 ticks, when Preserve stretches it.
      assert.equal(ticksTo(player.getAttribute("potions:boost-cycle")), 100);
      player.setAttribute("potions:boost-cycle", now() - 1);
      processBoostDecay(player);
      assert.equal(player.levels.get(Skill.ATTACK), 109, "one drain for the cycle that ended");
      assert.equal(ticksTo(player.getAttribute("potions:boost-cycle")), 50, "then 50 more ticks: 150 in all");
    } else {
      assert.equal(ticksTo(player.getAttribute("potions:boost-cycle")), ticks, "where the decay puts it");
    }
  }
});

test("the boost drain timer shows a full period where an area holds boosts", (t) => {
  const now = tickClock(t);
  const player = createPlayer({ base: 99, current: 99 });
  const scripts = [];
  player.getPacketSender = () => ({ sendClientScript: (...args) => { scripts.push(args); } });
  player.levels.set(Skill.ATTACK, 110);
  player.setAttribute("potions:boost-cycle", now() + 30_000 - 100);
  player.boostsHeld = true;
  sendBoostDrainTimer({ player });
  assert.deepEqual(scripts.pop(), [4518, 100, 100]);
});

test("a divine-timed skill is pinned and only decays after the divine state ends", (t) => {
  const now = tickClock(t);
  const player = createPlayer({ base: 99, current: 99 });
  applyDivine(player, (p) => p.levels.set(Skill.ATTACK, 118), [Skill.ATTACK]);
  processDivine(player);
  player.setAttribute("potions:boost-cycle", now() - 1);
  processBoostDecay(player);
  assert.equal(player.levels.get(Skill.ATTACK), 118, "the divine boost holds through a decay cycle");
  player.setAttribute("potions:divine:state", null);
  player.setAttribute("potions:boost-cycle", now() - 1);
  processBoostDecay(player);
  assert.equal(player.levels.get(Skill.ATTACK), 117, "once unpinned it decays normally");
});

// rsprox_transcripts/239/04288.txt: the restore timer reads 50 at 900; a super combat potion at 914;
// boosts drain at 925 and 1025, and 4518 reads [100,75] 925, [100,50] 950, [100,25] 975, [100,100] 1000.
test("the boost cycle drains on the restore timer's grid, 25 ticks before its restore, as recorded", (t) => {
  let cycle = 900;
  t.mock.method(require("../dist/game/World").World, "getProcessCycle", () => cycle);
  const player = createPlayer({ base: 99, current: 99 });
  const scripts = [];
  player.getPacketSender = () => ({ sendClientScript: (...args) => { scripts.push(args); } });
  const restoreLeft = (at) => ((1050 - at) % 100) || 100; // restores at 950, 1050
  const sends = [];
  for (; cycle <= 1025; cycle++) {
    if (cycle === 914) player.levels.set(Skill.ATTACK, 118);
    if (cycle % 25 === 0) {
      sendBoostDrainTimer({ player, remaining: restoreLeft(cycle) });
      sends.push([cycle, scripts.pop()[2]]);
    }
    const before = player.levels.get(Skill.ATTACK);
    processBoostDecay(player);
    if (player.levels.get(Skill.ATTACK) < before) sends.push([cycle, "drain"]);
  }
  assert.deepEqual(sends, [
    [900, 100], [925, 75], [925, "drain"], [950, 50], [975, 25], [1000, 100], [1025, 75], [1025, "drain"],
  ]);
});

// Wiki (Temporary skill boost): four 15-second segments; logging out 13 seconds into the cycle
// leaves 60 seconds after logging in, the interrupted segment starting again.
test("a logout keeps the boost cycle in 15-second segments and a login resumes it on the new clock", (t) => {
  let cycle = 5_000;
  t.mock.method(require("../dist/game/World").World, "getProcessCycle", () => cycle);
  const player = createPlayer({ base: 99, current: 99 });
  player.setAttribute("potions:boost-cycle", cycle * 600 + 47_000);
  saveAndLoad(player);
  assert.equal(player.getAttribute("potions:boost-cycle-left"), 60_000, "13 seconds in: 60 seconds left (12-second segments would leave 48)");
  cycle = 200; // a server restart: the tick clock starts again
  player.setAttribute("potions:boost-cycle", 1_700_000_000_000); // an older save's wall-clock value
  resumeTimedEffects({ player });
  assert.equal(player.getAttribute("potions:boost-cycle"), null, "it waits for the restore timer's first send");
  cycle = 201;
  const scripts = [];
  player.getPacketSender = () => ({ sendClientScript: (...args) => { scripts.push(args); } });
  player.levels.set(Skill.ATTACK, 110);
  sendBoostDrainTimer({ player, remaining: 75 });
  assert.equal(player.getAttribute("potions:boost-cycle"), 201 * 600 + 60_000, "60 seconds from that send");
  assert.equal(player.getAttribute("potions:boost-cycle-left"), 0);
  assert.deepEqual(scripts.pop(), [4518, 100, 75]);
});

// rsprox_transcripts/239/04288.txt: restores at 8350 and 8450 (so drains at 8325 and 8425), Attack
// boosted to 118 at 8330: 4518 reads 75 at 8350, 50, 25, then 100 on the 8425 drain tick.
test("the drain timer runs on its own phase from the boost's start, not the drain's", (t) => {
  let cycle = 8300;
  t.mock.method(require("../dist/game/World").World, "getProcessCycle", () => cycle);
  const player = createPlayer({ base: 99, current: 99 });
  const scripts = [];
  player.getPacketSender = () => ({ sendClientScript: (...args) => { scripts.push(args); } });
  const restoreLeft = (at) => ((8450 - at) % 100) || 100;
  const sent = [];
  for (; cycle <= 8425; cycle++) {
    if (cycle === 8330) player.levels.set(Skill.ATTACK, 118);
    if (cycle % 25 === 0) {
      sendBoostDrainTimer({ player, remaining: restoreLeft(cycle) });
      sent.push([cycle, scripts.pop()[2]]);
    }
    processBoostDecay(player);
  }
  assert.deepEqual(sent, [[8300, 100], [8325, 100], [8350, 75], [8375, 50], [8400, 25], [8425, 100]]);
  assert.equal(player.levels.get(Skill.ATTACK), 117, "drained once, at 8425");
});

// Live keeps the drain timer's phase over a relog: boosted logins send 25, 50 or 75 at login
// (rsprox_transcripts/233/00461.txt [100,75], 232/03154.txt [100,50], 230/00340.txt [100,25]).
test("a relog mid-countdown keeps the drain timer's phase, and the phase is saved", (t) => {
  let cycle = 900;
  t.mock.method(require("../dist/game/World").World, "getProcessCycle", () => cycle);
  const player = createPlayer({ base: 99, current: 99 });
  const scripts = [];
  player.getPacketSender = () => ({ sendClientScript: (...args) => { scripts.push(args); } });
  player.levels.set(Skill.ATTACK, 118);
  const sent = [];
  for (const [at, remaining] of [[900, 100], [925, 75]]) {
    cycle = at;
    sendBoostDrainTimer({ player, remaining });
    sent.push(scripts.pop()[2]);
  }
  assert.deepEqual(sent, [75, 50]);
  assert.ok(persisted.has("potions:drain-timer"), "the phase is a saved attribute");
  assert.equal(persisted.get("potions:drain-timer"), null, "with null as its starting value");
  saveAndLoad(player);
  resumeTimedEffects({ player });
  cycle = 200;
  sendBoostDrainTimer({ player, remaining: 50 });
  assert.deepEqual(scripts.pop(), [4518, 100, 50], "the login repeats the 50, not a fresh 75 (rsprox.com 197 to 203)");
  cycle = 225;
  sendBoostDrainTimer({ player, remaining: 25 });
  assert.deepEqual(scripts.pop(), [4518, 100, 25], "and goes on from it");
});

// rsprox_transcripts/239/04288.txt [7725]: the last boosted point drains and 4518 reads [100,100].
test("the drain timer reads a full period on the tick the last boosted point drains", (t) => {
  let cycle = 7700;
  t.mock.method(require("../dist/game/World").World, "getProcessCycle", () => cycle);
  const player = createPlayer({ base: 99, current: 99 });
  const scripts = [];
  player.getPacketSender = () => ({ sendClientScript: (...args) => { scripts.push(args); } });
  player.levels.set(Skill.ATTACK, 100);
  player.setAttribute("potions:boost-cycle", 7725 * 600);
  sendBoostDrainTimer({ player, remaining: 50 });
  assert.deepEqual(scripts.pop(), [4518, 100, 75]);
  cycle = 7725;
  sendBoostDrainTimer({ player, remaining: 25 });
  assert.deepEqual(scripts.pop(), [4518, 100, 100], "nothing stays boosted after this tick's drain");
  processBoostDecay(player);
  assert.equal(player.levels.get(Skill.ATTACK), 99);
  player.levels.set(Skill.ATTACK, 105);
  cycle = 7750;
  sendBoostDrainTimer({ player, remaining: 100 });
  assert.deepEqual(scripts.pop(), [4518, 100, 75], "a new boost starts the phase again");
});

test("ancient and forgotten brew boost Magic, over-restore prayer and drain melee stats", () => {
  const player = createPlayer({ base: 99, current: 99 });
  applyAncientBrew(player, 2, 0.05);
  assert.equal(player.levels.get(Skill.MAGIC), 99 + 2 + 4, "floor(99 * 0.05) + 2");
  assert.equal(player.levels.get(Skill.PRAYER), 103, "floor(99 * 0.10) + 2, capped at +5% over base");
  assert.equal(player.levels.get(Skill.ATTACK), 99 - (2 + 9), "floor(99 * 0.10) + 2 drain");

  const forgotten = createPlayer({ base: 99, current: 99 });
  applyAncientBrew(forgotten, 3, 0.08);
  assert.equal(forgotten.levels.get(Skill.MAGIC), 99 + 3 + 7, "floor(99 * 0.08) + 3");
});

test("Menaphite remedy restores combat stats every 15s and dispels divine boosts", () => {
  const player = createPlayer({ base: 99, current: 1 });
  applyDivine(player, () => {}, [Skill.ATTACK]);
  applyMenaphiteRemedy(player);
  assert.equal(player.getAttribute("potions:divine:state"), null, "divine state is dispelled");
  assert.equal(player.levels.get(Skill.PRAYER), 1, "prayer is not restored");
  assert.equal(player.levels.get(Skill.ATTACK), 1 + 15 + 6, "floor(99 * 0.16) + 6");
  player.getAttribute("potions:menaphite:state").nextRestoreAt = Date.now() - 1;
  processMenaphite(player);
  assert.equal(player.levels.get(Skill.ATTACK), 1 + 2 * (15 + 6), "the 15s restore repeats");
  player.setAttribute("potions:menaphite:state", { endsAt: Date.now() - 1, nextRestoreAt: Date.now() - 1 });
  processMenaphite(player);
  assert.equal(player.getAttribute("potions:menaphite:state"), null, "the state expires after 5 minutes");
});

test("alcohol registrations load and apply their Wiki boosts", () => {
  for (const id of [ItemIdentifiers.WIZARDS_MIND_BOMB, ItemIdentifiers.DWARVEN_STOUT, ItemIdentifiers.AXEMANS_FOLLY, ItemIdentifiers.BANDITS_BREW]) {
    const entry = Potions._test.findPotionEntry(id);
    assert.ok(entry, `registered ${id}`);
  }
  const player = createPlayer({ base: 99, current: 99 });
  Potions._test.findPotionEntry(ItemIdentifiers.WIZARDS_MIND_BOMB).potion.effect(player);
  assert.equal(player.levels.get(Skill.MAGIC), 102);
  assert.equal(player.levels.get(Skill.ATTACK), 99 - (1 + 4));
  const stout = createPlayer({ base: 99, current: 99 });
  Potions._test.findPotionEntry(ItemIdentifiers.DWARVEN_STOUT).potion.effect(stout);
  assert.equal(stout.levels.get(Skill.MINING), 100);
  assert.equal(stout.levels.get(Skill.SMITHING), 100);
});

test("Vampyrium supplies use the shared potion registry and their documented effects", () => {
  const I = ItemIdentifiers;
  const rank = Potions._test.findPotionEntry(I.RANK_FROTHY_POTION_4_);
  const foul = Potions._test.findPotionEntry(I.FOUL_CHUNKY_POTION_4_);
  const rancid = Potions._test.findPotionEntry(I.RANCID_SLIMY_POTION_4_);
  const jar = Potions._test.findPotionEntry(I.JAR_OF_CONGEALED_BLOOD);
  for (const entry of [rank, foul, rancid, jar]) {
    assert.ok(entry, "each cache item is a registered consumable");
    assert.equal(entry.potion.area, "vampyrium", "the supplies are limited to Vampyrium");
  }
  assert.equal(rank.replacementId, I.RANK_FROTHY_POTION_3_);
  assert.equal(foul.replacementId, I.FOUL_CHUNKY_POTION_3_);
  assert.equal(rancid.replacementId, I.RANCID_SLIMY_POTION_3_);
  assert.equal(jar.replacementId, -1, "the one-use jar leaves no vial");

  const boosted = createPlayer({ base: 99, current: 99 });
  rank.potion.effect(boosted);
  assert.deepEqual([Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE].map((skill) => boosted.levels.get(skill)), [118, 118, 118]);

  const restored = createPlayer({ base: 99, current: 50 });
  restored.levels.set(Skill.ATTACK, 80);
  restored.levels.set(Skill.PRAYER, 1);
  const hpBefore = restored.levels.get(Skill.HITPOINTS);
  foul.potion.effect(restored);
  assert.equal(restored.levels.get(Skill.ATTACK), 99, "foul chunky restores lowered stats");
  assert.equal(restored.levels.get(Skill.PRAYER), 33, "it restores prayer like a super restore");
  assert.equal(restored.levels.get(Skill.HITPOINTS), hpBefore, "it does not heal Hitpoints");
  assert.ok(restored.getAttribute("potions:prayer-regen:state"), "it starts prayer regeneration");

  const brew = createPlayer({ base: 99, current: 99 });
  rancid.potion.effect(brew);
  assert.equal(brew.levels.get(Skill.HITPOINTS), 115, "rancid slimy overheals by 15% + 2");
  assert.equal(brew.levels.get(Skill.DEFENCE), 120, "it boosts Defence by 20% + 2");
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.MAGIC, Skill.RANGED]) {
    assert.equal(brew.levels.get(skill), 98, "it drains each offensive stat by only one level");
  }

  const wounded = createPlayer({ base: 99, current: 59 });
  rancid.potion.effect(wounded);
  assert.equal(wounded.levels.get(Skill.HITPOINTS), 75, "a wounded player heals by 15% + 2 instead of jumping to the boosted cap");

  const healed = createPlayer({ base: 99, current: 1 });
  jar.potion.effect(healed);
  assert.equal(healed.levels.get(Skill.HITPOINTS), 99);
  assert.equal(healed.levels.get(Skill.PRAYER), 99);
  assert.equal(healed.getRunEnergy(), 100, "the edible jar also restores run energy");
});

test("curing poison also clears the sticky venom flag", () => {
  const player = createPlayer({ current: 99 });
  player.setPoisonDamage(20);
  player.setVenomed(true);
  curePoisonAndVenom(player);
  assert.equal(player.poisonDamage, 0);
  assert.equal(player.venomed, false);
});

test("an antipoison mix heals its extra 3 Hitpoints and cures poison in one drink", () => {
  const player = createPlayer({ base: 99, current: 50 });
  player.setPoisonDamage(20);
  player.setVenomed(false);
  Potions._test.findPotionEntry(ItemIdentifiers.ANTIPOISON_MIX_2_).potion.effect(player);
  assert.equal(player.levels.get(Skill.HITPOINTS), 53, "the mix adds 3 Hitpoints");
  assert.equal(player.poisonDamage, 0);
  assert.equal(player.venomed, false);
  assert.equal(player.poisonImmunity.seconds, 90);
});

test("a ranging mix drinks as a ranging potion and heals 6; an attack mix heals 3", () => {
  const ranger = createPlayer({ base: 99, current: 50 });
  const entry = Potions._test.findPotionEntry(ItemIdentifiers.RANGING_MIX_2_);
  assert.equal(entry.replacementId, ItemIdentifiers.RANGING_MIX_1_);
  assert.equal(Potions._test.findPotionEntry(ItemIdentifiers.RANGING_MIX_1_).doses, 1);
  entry.potion.effect(ranger);
  // A drained stat gains the boost from where it stands (rsprox 226/01702: super combat at 97/99 gives 116).
  assert.equal(ranger.levels.get(Skill.RANGED), 50 + 13, "Wiki: +4 + 10%, 13 at 99, added to the current 50");
  assert.equal(ranger.levels.get(Skill.HITPOINTS), 56);
  const rested = createPlayer({ base: 99, current: 99 });
  entry.potion.effect(rested);
  assert.equal(rested.levels.get(Skill.RANGED), 99 + 13, "from base: the full boost");
  entry.potion.effect(rested);
  assert.equal(rested.levels.get(Skill.RANGED), 99 + 13, "and never past base + boost");
  const fighter = createPlayer({ base: 99, current: 50 });
  Potions._test.findPotionEntry(ItemIdentifiers.ATTACK_MIX_2_).potion.effect(fighter);
  assert.equal(fighter.levels.get(Skill.HITPOINTS), 53);
});

test("an energy potion and an energy mix restore 15% run energy a dose; the mix also heals 3", () => {
  for (const [id, heals] of [[ItemIdentifiers.ENERGY_POTION_4_, 0], [ItemIdentifiers.ENERGY_MIX_2_, 3]]) {
    const runner = createPlayer({ base: 99, current: 50 });
    const effect = Potions._test.findPotionEntry(id).potion.effect;
    effect(runner);
    assert.equal(runner.getRunEnergy(), 15, "Wiki: 15% a dose from 0%");
    runner.setRunEnergy(50);
    effect(runner);
    assert.equal(runner.getRunEnergy(), 65, "and from 50%");
    assert.equal(runner.levels.get(Skill.HITPOINTS), 50 + heals * 2);
  }
});

test("a Zamorak mix deals floor((HP - 1) / 8) then heals 6, keeping the brew's boosts and Prayer", () => {
  for (const [hp, after] of [[50, 50], [99, 93], [1, 7]]) {
    const player = createPlayer({ base: 99, current: 99 });
    player.levels.set(Skill.HITPOINTS, hp);
    Potions._test.findPotionEntry(ItemIdentifiers.ZAMORAK_MIX_2_).potion.effect(player);
    assert.equal(player.levels.get(Skill.HITPOINTS), after, `Wiki, at ${hp} Hitpoints`);
  }
  const mixed = createPlayer({ base: 99, current: 99 });
  const brewed = createPlayer({ base: 99, current: 99 });
  Potions._test.findPotionEntry(ItemIdentifiers.ZAMORAK_MIX_2_).potion.effect(mixed);
  Potions._test.findPotionEntry(ItemIdentifiers.ZAMORAK_BREW_4_).potion.effect(brewed);
  for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.PRAYER]) {
    assert.equal(mixed.levels.get(skill), brewed.levels.get(skill), "the stat changes are the brew's");
  }
});

// Wiki (Zamorak brew): "current Hitpoints by 12%, rounded down, though it will not lower a player's Hitpoints below
// the minimum of 1"; its table: 9-16 Hitpoints lose 1, 34-41 lose 4, 59-66 lose 7, 92-99 lose 11, and 1-8 lose none.
test("a Zamorak brew takes 12% of current Hitpoints, rounded down, with no flat part", () => {
  for (const [hp, lost] of [[99, 11], [60, 7], [50, 6], [40, 4], [10, 1], [8, 0], [1, 0]]) {
    const player = createPlayer({ base: 99, current: 99 });
    player.levels.set(Skill.HITPOINTS, hp);
    Potions._test.findPotionEntry(ItemIdentifiers.ZAMORAK_BREW_4_).potion.effect(player);
    assert.equal(player.levels.get(Skill.HITPOINTS), hp - lost, `at ${hp} Hitpoints`);
  }
});

// Wiki (Zamorak brew): Defence drops by 2 + 10% of the current level. rsprox 234/00831 (base Defence 99): 116 -> 103,
// 103 -> 91; rsprox 237/04060 (base Prayer 99): Prayer 71 -> 80 and 79 -> 88, so the Prayer gain is 10% of the base level.
test("a Zamorak brew drains Defence from the current level and restores Prayer from the base level", (t) => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const player = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  t.mock.method(player, "getPacketSender", () => sender);
  const skills = player.getSkillManager();
  for (const skill of [Skill.DEFENCE, Skill.PRAYER, Skill.HITPOINTS]) skills.setMaxLevel(skill, 99);
  skills.setCurrentLevel(Skill.HITPOINTS, 99, false);
  skills.setCurrentLevel(Skill.DEFENCE, 116, false);
  skills.setCurrentLevel(Skill.PRAYER, 71, false);
  const brew = Potions._test.findPotionEntry(ItemIdentifiers.ZAMORAK_BREW_4_).potion.effect;
  brew(player);
  assert.equal(skills.getCurrentLevel(Skill.DEFENCE), 103, "116 loses 2 + 11");
  assert.equal(skills.getCurrentLevel(Skill.PRAYER), 80, "71 gains 9 (10% of 99)");
  brew(player);
  assert.equal(skills.getCurrentLevel(Skill.DEFENCE), 91, "103 loses 2 + 10");
  skills.setCurrentLevel(Skill.DEFENCE, 1, false);
  brew(player);
  assert.equal(skills.getCurrentLevel(Skill.DEFENCE), 0, "a drained Defence still loses the flat 2, floored at 0");
});

test("a weaker antipoison never shortens an active poison immunity", () => {
  const player = createPlayer({ base: 99, current: 99 });
  Potions._test.findPotionEntry(ItemIdentifiers.ANTI_VENOM_4_).potion.effect(player);
  assert.equal(player.poisonImmunity.seconds, 738, "anti-venom gives the published41-step tier");
  Potions._test.findPotionEntry(ItemIdentifiers.ANTIPOISON_4_).potion.effect(player);
  assert.equal(player.poisonImmunity.seconds, 738, "the weaker dose does not decrease it");
  player.poisonImmunity.seconds = 0;
  Potions._test.findPotionEntry(ItemIdentifiers.ANTIDOTE_4_).potion.effect(player);
  assert.equal(player.poisonImmunity.seconds, 540, "Antidote+ gives 9 minutes");
  player.poisonImmunity.seconds = 0;
  Potions._test.findPotionEntry(ItemIdentifiers.ANTI_VENOM_4__3).potion.effect(player);
  assert.equal(player.poisonImmunity.seconds, 900, "Anti-venom+ gives 15 minutes");
});

test("prayer regeneration restores a point every 12 ticks, never above max, and clears on death", () => {
  const entry = Potions._test.findPotionEntry(ItemIdentifiers.PRAYER_REGENERATION_POTION_4_);
  assert.ok(entry, "the potion is registered");
  assert.equal(entry.replacementId, ItemIdentifiers.PRAYER_REGENERATION_POTION_3_, "doses chain");
  assert.equal(entry.potion.shareable, false, "it cannot be shared by Stat Restore Pot Share");

  const player = createPlayer({ base: 99, current: 1 });
  applyPrayerRegeneration(player);
  assert.equal(player.levels.get(Skill.PRAYER), 1, "nothing is restored instantly");
  processPrayerRegeneration(player);
  assert.equal(player.levels.get(Skill.PRAYER), 1, "the first point waits for the 12-tick interval");

  const state = player.getAttribute("potions:prayer-regen:state");
  state.nextRestoreAt = Date.now() - 1;
  processPrayerRegeneration(player);
  assert.equal(player.levels.get(Skill.PRAYER), 2, "one point per interval");

  player.levels.set(Skill.PRAYER, 99);
  state.nextRestoreAt = Date.now() - 1;
  processPrayerRegeneration(player);
  assert.equal(player.levels.get(Skill.PRAYER), 99, "prayer never exceeds max");

  player.setAttribute("potions:prayer-regen:state", { endsAt: Date.now() - 1, nextRestoreAt: Date.now() - 1 });
  processPrayerRegeneration(player);
  assert.equal(player.getAttribute("potions:prayer-regen:state"), null, "the state expires after 8 minutes");

  applyPrayerRegeneration(player);
  clearPrayerRegeneration({ player });
  assert.equal(player.getAttribute("potions:prayer-regen:state"), null, "death clears the effect");
});

// rsprox_transcripts/239/04269.txt, 239/04288.txt and 231/02990.txt (normal worlds): the timer steps 66 down to 0 every
// 12 ticks; "...has almost run out!" at 3 left, "...have worn off." at 0, and the worn-off line on death too (239/04272).
// The client's timer, as recorded: prayer_regeneration_potion_timer (11361) 0 -> 66 on a drink (231/02990.txt:8541), a
// step down every 12 ticks, 57 -> 66 on a re-drink (239/04272.txt:13136), -> 0 on expiry or death (239/04272:65174).
test("prayer regeneration sends its timer varbit: 66 on a drink, each step, 0 at the end, and again on login", () => {
  const TIMER = 11361;
  const { resumePrayerRegenerationTimer } = Potions._test;
  const player = createPlayer({ base: 99, current: 1 });
  const values = () => player.varbits.filter(([id]) => id === TIMER).map(([, value]) => value);
  const step = () => { player.getAttribute("potions:prayer-regen:state").nextRestoreAt = Date.now() - 1; processPrayerRegeneration(player); };
  applyPrayerRegeneration(player);
  assert.deepEqual(values(), [66], "a drink");
  step(); step(); step();
  assert.deepEqual(values(), [66, 65, 64, 63], "a step each interval");
  applyPrayerRegeneration(player);
  assert.equal(values().at(-1), 66, "a re-drink starts it again");
  player.varbits.length = 0;
  resumePrayerRegenerationTimer({ player });
  assert.deepEqual(values(), [66], "login shows a running potion's steps");
  clearPrayerRegeneration({ player });
  assert.equal(values().at(-1), 0, "death zeroes it");
  player.varbits.length = 0;
  resumePrayerRegenerationTimer({ player });
  assert.deepEqual(values(), [], "nothing to show with no potion running");

  const expiring = createPlayer({ base: 99, current: 1 });
  const lines = [];
  expiring.sendMessage = (text) => lines.push(`line`);
  applyPrayerRegeneration(expiring);
  expiring.getAttribute("potions:prayer-regen:state").left = 1;
  expiring.varbits.length = 0;
  expiring.getAttribute("potions:prayer-regen:state").nextRestoreAt = Date.now() - 1;
  processPrayerRegeneration(expiring);
  assert.deepEqual(expiring.varbits, [[TIMER, 0]], "the last step sends 0");
  assert.equal(lines.length, 1, "with the worn-off line");
});

test("prayer regeneration: 66 steps, the warning at 3 left, the worn-off line at the end and on death", () => {
  const WARNING = "<col=ff3045>Your Prayer Regeneration potion has almost run out!";
  const WORN_OFF = "<col=ff3045>The effects of your Prayer Regeneration potion have worn off.";
  const player = createPlayer({ base: 99, current: 1 });
  const lines = [];
  player.sendMessage = (text) => lines.push(text);
  applyPrayerRegeneration(player);
  const step = () => { player.getAttribute("potions:prayer-regen:state").nextRestoreAt = Date.now() - 1; processPrayerRegeneration(player); };
  for (let i = 0; i < 62; i++) step();
  assert.deepEqual(lines, [], "nothing said for the first 62 steps");
  step();
  assert.deepEqual(lines, [WARNING], "3 steps left");
  step(); step();
  assert.deepEqual(lines, [WARNING]);
  step();
  assert.deepEqual(lines, [WARNING, WORN_OFF], "the 66th step ends it");
  assert.equal(player.getAttribute("potions:prayer-regen:state"), null);
  assert.equal(player.levels.get(Skill.PRAYER), 1 + 66, "a point each step");

  lines.length = 0;
  applyPrayerRegeneration(player);
  for (let i = 0; i < 10; i++) step();
  applyPrayerRegeneration(player);
  assert.equal(player.getAttribute("potions:prayer-regen:state").left, 66, "a drink while it runs starts it again");
  clearPrayerRegeneration({ player });
  assert.deepEqual(lines, [WORN_OFF], "dying ends it with the worn-off line");
  assert.deepEqual(player.heard, [[2607, 1], [2607, 1]], "its sound at the end, and on death");
  clearPrayerRegeneration({ player });
  assert.deepEqual(lines, [WORN_OFF], "and says nothing with no potion running");
});

// rsprox_transcripts/226/01702.txt:105119-105678 (a normal world): Attack, Strength and Defence at 97/99, a super
// combat potion, then 116 each: the boost (19) added to the current level. 226/01696.txt: 96 -> 115 and 98 -> 117.
test("a boost adds to the current level, capped at base + boost (super combat, as recorded)", () => {
  const superCombat = Potions._test.findPotionEntry(ItemIdentifiers.SUPER_COMBAT_POTION_4_);
  assert.ok(superCombat, "the potion is registered");
  for (const [current, after] of [[97, 116], [96, 115], [98, 117], [99, 118], [110, 118]]) {
    const player = createPlayer({ base: 99, current });
    superCombat.potion.effect(player);
    for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE]) assert.equal(player.levels.get(skill), after, `${current} -> ${after}`);
  }
});

test("the Drunken Dwarf's beer is drinkable and leaves a beer glass", () => {
  const entry = Potions._test.findPotionEntry(ItemIdentifiers.BEER);
  assert.equal(entry.replacementId, ItemIdentifiers.BEER_GLASS);
  assert.equal(entry.potion.shareable, false);
  assert.equal(Potions._test.findPotionEntry(ItemIdentifiers.BEER_2), null, "noted beer cannot be drunk");
  const player = createPlayer({ base: 99, current: 50 });
  entry.potion.effect(player);
  assert.equal(player.levels.get(Skill.HITPOINTS), 51);
  assert.equal(player.levels.get(Skill.STRENGTH), 52, "+2 on the current 50");
  assert.equal(player.levels.get(Skill.ATTACK), 46);
  entry.potion.effect(player);
  assert.equal(player.levels.get(Skill.STRENGTH), 54, "a drained stat gains the boost again");
  const rested = createPlayer({ base: 99, current: 99 });
  entry.potion.effect(rested);
  entry.potion.effect(rested);
  assert.equal(rested.levels.get(Skill.STRENGTH), 101, "from base the boost does not stack");
  assert.equal(player.levels.get(Skill.ATTACK), 43, "the drain uses the current level");
});

test("drinking beer sends its captured feedback instead of potion completion text", t => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const player = new Player(null);
  const messages = [];
  // The beer lines are spam, as live sends them (rsprox: type=spam).
  const sender = new Proxy({}, { get: (_target, key) => key === "sendTypedMessage"
    ? (type, message) => { if (type === core.ChatType.SPAM) messages.push(message); return sender; }
    : () => sender });
  t.mock.method(player, "getPacketSender", () => sender);
  t.mock.method(player, "sendMessage", message => messages.push(`game: ${message}`));
  const beer = core.CacheDefinitions.getObjId("beer");
  const glass = core.CacheDefinitions.getObjId("beer_glass");
  assert.equal(beer, ItemIdentifiers.BEER);
  assert.equal(glass, ItemIdentifiers.BEER_GLASS);
  assert.equal(core.CacheDefinitions.getItem(beer).inventoryActions[0], "Drink");
  player.getInventory().setItem(0, new Item(beer, 1));

  assert.equal(drinkPotion({ player, itemId: beer, slot: 0 }), true);
  assert.equal(player.getInventory().getItems()[0].getId(), glass);
  assert.deepEqual(messages, [
    "You drink the beer. You feel slightly reinvigorated...",
    "...and slightly dizzy too.",
  ]);

  // A blocked repeat must neither consume another beer nor repeat success feedback.
  player.getInventory().setItem(1, new Item(beer, 1));
  drinkPotion({ player, itemId: beer, slot: 1 });
  assert.equal(player.getInventory().getItems()[1].getId(), beer);
  assert.equal(messages.length, 2);
});

test("Moonlight mead and Slayer's respite match the Wiki", () => {
  const mead = createPlayer({ base: 99, current: 50 });
  Potions._test.findPotionEntry(ItemIdentifiers.MOONLIGHT_MEAD).potion.effect(mead);
  assert.equal(mead.levels.get(Skill.HITPOINTS), 54, "moonlight mead heals 4");
  const matureMead = createPlayer({ base: 99, current: 50 });
  Potions._test.findPotionEntry(ItemIdentifiers.MOONLIGHT_MEAD_M_).potion.effect(matureMead);
  assert.equal(matureMead.levels.get(Skill.HITPOINTS), 56, "mature moonlight mead heals 6");

  const respite = createPlayer({ base: 99, current: 99 });
  Potions._test.findPotionEntry(ItemIdentifiers.SLAYERS_RESPITE).potion.effect(respite);
  assert.equal(respite.levels.get(Skill.SLAYER), 101, "+2 Slayer");
  assert.equal(respite.levels.get(Skill.ATTACK), 99 - (2 + Math.floor(99 * 0.02)));
  const matureRespite = createPlayer({ base: 99, current: 99 });
  Potions._test.findPotionEntry(ItemIdentifiers.SLAYERS_RESPITE_M_).potion.effect(matureRespite);
  assert.equal(matureRespite.levels.get(Skill.SLAYER), 103, "+4 Slayer");
});

// Nightmare Zone's overload (and its 51 Hitpoints) is tested in nightmare-zone.test.cjs.
test("a Saradomin brew may over-heal", () => {
  const brewed = createPlayer({ base: 99, current: 50 });
  Potions._test.findPotionEntry(ItemIdentifiers.SARADOMIN_BREW_4_).potion.effect(brewed);
  assert.equal(brewed.levels.get(Skill.HITPOINTS), 50 + Math.floor(2 + 99 * 0.15), "the brew may heal over max");
  assert.equal(brewed.levels.get(Skill.ATTACK), 50 - (2 + Math.floor(50 * 0.1)));
});


test("shared stamina requests support timed restorative food without consuming a potion",()=>{
 const attrs=new Map();let energy=10;const player={getRunEnergy:()=>energy,setRunEnergy:n=>energy=n,getPacketSender:()=>({sendRunEnergy(){}}),setAttribute:(k,v)=>attrs.set(k,v)};
 const now=Date.now();staminaFromHook({player,energy:20,durationMs:60000});
 assert.equal(energy,30);assert.equal(attrs.get("potions:stamina:acc"),0);
 assert.ok(attrs.get("potions:stamina:end")>=now+60000&&attrs.get("potions:stamina:end")<=Date.now()+60000);
});

test("extended stamina potions restore 40% run energy with a 4-minute drain cut and cost a ring two charges", () => {
  const I = ItemIdentifiers;
  const chain = [I.EXTENDED_STAMINA_POTION_4_, I.EXTENDED_STAMINA_POTION_3_, I.EXTENDED_STAMINA_POTION_2_, I.EXTENDED_STAMINA_POTION_1_];
  chain.forEach((id, index) => {
    const entry = Potions._test.findPotionEntry(id);
    assert.ok(entry, `dose ${4 - index} is a potion`);
    assert.equal(entry.doses, 4 - index);
  });
  const player = createPlayer();
  const now = Date.now();
  Potions._test.findPotionEntry(I.EXTENDED_STAMINA_POTION_4_).potion.effect(player);
  assert.equal(player.getRunEnergy(), 40);
  assert.deepEqual([staminaEffect.energy, staminaEffect.durationMs, staminaEffect.charges], [40, 240000, 2]);
  const end = player.getAttribute("potions:stamina:end");
  assert.ok(end >= now + 240000 && end <= Date.now() + 240000);
  // An ordinary dose stays at 20% for 2 minutes and one charge.
  Potions._test.findPotionEntry(I.STAMINA_POTION_4_).potion.effect(createPlayer());
  assert.deepEqual([staminaEffect.energy, staminaEffect.durationMs, staminaEffect.charges], [20, 120000, 1]);
});
