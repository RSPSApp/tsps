// Run after `yarn build`: node --test tests/weapon-charge-order.test.cjs
// The crystal halberd, Arclight and Efaritay's aid pay their charge on the attack's tick, and keep the rule of which hits cost one: a miss doesn't, nor for the weapons a hit that comes to nothing on landing.
// Every plugin loaded, players who logged in, their clicks as client messages, real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("weapon-charge-order");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
const CrystalHalberd = require("../plugins/items/CrystalHalberd.plugin");
const Arclight = require("../plugins/items/Arclight.plugin");
const Firing = require("../plugins/items/dwarfcannon/Firing.DwarfCannon");

const WILDERNESS = [3100, 3580];
const FERAL_VAMPYRE = 3137;
const RING_CHARGES = "efaritays-aid-charges";
const PIECES = {
  "crystal halberd": {
    weapon: I.CRYSTAL_HALBERD, inactive: I.CRYSTAL_HALBERD_INACTIVE_,
    read: (player, item) => CrystalHalberd.charges(item),
    set: (player, item, charges) => item.setMetaValue("crystal-halberd", { charges }),
  },
  Arclight: {
    weapon: I.ARCLIGHT, inactive: I.ARCLIGHT_INACTIVE_,
    read: (player, item) => Arclight.state(item).charges,
    set: (player, item, charges) => item.setMetaValue("arclight", { charges, infusion: 7 }),
  },
  "Efaritay's aid": {
    ring: true, weapon: I.MAGIC_SHORTBOW,
    read: (player) => player.getAttribute(RING_CHARGES),
    set: (player, item, charges) => player.setAttribute(RING_CHARGES, charges),
  },
};
let core, specialOrb;
let next = 0;
const queued = [];
const landed = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.RegionManager.init();
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.CombatPoisonData.init(); // GameBuilder does this at startup
  PM.emitServerStartup({});
  specialOrb = CacheDefinitions.getComponentId("orbs:specbutton");
  const observer = PM.createApi("WeaponChargeOrderObserver");
  observer.onCustomEvent("combat:hit-queued", ({ hit }) => queued.push(hit));
  observer.onCombatHitResolved(({ hit }) => landed.push(hit));
  observer.onCustomEvent("quest:equipment-waived", (query) => { query.waived = true; }); // the halberd's diary
});

function channel() {
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {},
  };
}

function enter(t, [x, y]) {
  const name = `chargeorder${next++}`;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  t.after(() => { World.getPlayers().remove(player); core.TaskManager.cancelTasks(player); });
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.setAttribute("tutorial-island:progress", 1000);
  for (const skill of ["ATTACK", "STRENGTH", "HITPOINTS", "RANGED", "AGILITY"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevels(core.Skill[skill], 99, false);
  }
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, 0));
  player.needsPlacement = false;
  player.setAutoRetaliate(false);
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  return { connection, player };
}

function monster(t, id, x, y) {
  const npc = new core.NPC(id, new core.Location(x, y));
  World.getNpcs().add(npc);
  t.after(() => World.getNpcs().remove(npc));
  return npc;
}

const ticks = (count) => { for (let tick = 0; tick < count; tick++) World.process(); };
const wield = (slot, itemId) => ({ type: "inventory_action", slot, itemId, widgetId: core.Inventory.INTERFACE_ID, option: "Wield" });
const specialClick = () => ({ type: "widget_action", widgetId: specialOrb, groupId: specialOrb >>> 16, childId: specialOrb & 0xffff, buttonNum: 1 });
const wornIn = (player, slot) => player.getEquipment().get(core.Equipment[`${slot}_SLOT`]);

function attack(t, name, { charges = 100, accurate = true, special = false, landing = () => {} } = {}) {
  const piece = PIECES[name];
  const [x, y] = [WILDERNESS[0], WILDERNESS[1] + 8 * (next % 12)];
  const { player, connection } = enter(t, [x, y]);
  player.getInventory().adds(piece.weapon, 1);
  if (piece.ring) {
    player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.RUNE_ARROW, 50));
    player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(I.EFARITAYS_AID));
  }
  const target = piece.ring ? monster(t, FERAL_VAMPYRE, x + 6, y) : enter(t, [x + 1, y]).player;
  ticks(1);
  connection.dispatch([wield(0, piece.weapon)]);
  ticks(1);
  const item = wornIn(player, "WEAPON");
  assert.equal(item.getId(), piece.weapon, "wielded");
  piece.set(player, item, charges);
  target.setHitpoints(60);
  player.setSpecialPercentage(100);

  queued.length = 0;
  landed.length = 0;
  t.mock.method(Math, "random", () => 0.7);
  if (!accurate) t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
  if (piece.ring) {
    player.getCombat().attack(target);
  } else {
    target.getCombat().holdFullStall(true);
    connection.dispatch([...(special ? [specialClick()] : []), { type: "player_option", index: target.getIndex(), option: 1 }]);
  }
  for (let tick = 0; tick < 6 && queued.length === 0; tick++) World.process();
  const [hit] = queued.filter((entry) => entry.getAttacker() === player);
  assert.ok(hit, "the attack was made");
  assert.equal(landed.length, 0, "and has not landed");
  assert.equal(player.getSpecialPercentage() < 100, special);
  player.getCombat().reset();
  const made = { accurate: hit.isAccurate(), charges: piece.read(player, item), id: item.getId() };
  ticks(1);
  landing(hit);
  if (!piece.ring) target.getCombat().releaseFullStall();
  ticks(5);
  t.mock.restoreAll();
  return { player, item, made, landed: landed.includes(hit), damage: hit.getTotalDamage(), charges: piece.read(player, item) };
}

for (const name of Object.keys(PIECES)) {
  test(`${name}: a hit's charge goes on the attack's tick, once`, (t) => {
    const result = attack(t, name);
    assert.ok(result.landed && result.damage > 0);
    assert.deepEqual([result.made.charges, result.charges], [99, 99]);
  });

  test(`${name}: a miss costs nothing`, (t) => {
    const missed = attack(t, name, { accurate: false });
    assert.deepEqual([missed.made.accurate, missed.made.charges, missed.charges], [false, 100, 100]);
  });
}

for (const name of ["crystal halberd", "Arclight"]) {
  const { weapon, inactive } = PIECES[name];

  test(`${name}: a hit that comes to nothing on landing costs nothing, the last charge included`, (t) => {
    const landing = (hit) => hit.setTotalDamage(0);
    const one = attack(t, name, { landing });
    assert.deepEqual([one.landed, one.made.charges, one.charges], [true, 99, 100]);
    const last = attack(t, name, { charges: 1, landing });
    assert.deepEqual([last.made.charges, last.charges, last.item.getId()], [0, 1, weapon]);
    if (name === "Arclight") assert.equal(Arclight.state(last.item).infusion, 7);
  });

  test(`${name}: the last charge's hit lands, and then the weapon is inactive`, (t) => {
    const last = attack(t, name, { charges: 1 });
    assert.ok(last.landed && last.damage > 0);
    assert.deepEqual([last.made.id, last.item.getId(), last.charges], [weapon, inactive, 0]);
  });
}

test("Arclight: infusion rises with the charge, and Weaken costs none", (t) => {
  assert.equal(Arclight.state(attack(t, "Arclight").item).infusion, 8);
  const weaken = attack(t, "Arclight", { special: true });
  assert.deepEqual([weaken.made.charges, Arclight.state(weaken.item)], [100, { charges: 100, infusion: 7 }]);
});

test("Efaritay's aid: the last charge's attack crumbles the ring", (t) => {
  const last = attack(t, "Efaritay's aid", { charges: 1 });
  assert.ok(wornIn(last.player, "RING").getId() <= 0);
  assert.deepEqual([last.made.charges, last.charges], [200, 200], "the next ring starts full");
});

/** A player wielding the weapon with that many charges, next to a large monster. */
function besideGiant(t, name, charges) {
  const [x, y] = [WILDERNESS[0], WILDERNESS[1] + 8 * (next % 12)];
  const { player, connection } = enter(t, [x, y]);
  const giant = monster(t, core.NpcIdentifiers.HILL_GIANT, x + 1, y);
  assert.ok(giant.getSize() > 1);
  player.getInventory().adds(PIECES[name].weapon, 1);
  ticks(1);
  connection.dispatch([wield(0, PIECES[name].weapon)]);
  ticks(1);
  const item = wornIn(player, "WEAPON");
  PIECES[name].set(player, item, charges);
  giant.setHitpoints(200);
  return { player, connection, giant, item };
}

/** A Sweep at a large monster: its second hit is rolled after the first is queued. */
function sweep(t, charges, landing = () => {}) {
  const { player, connection, giant, item: halberd } = besideGiant(t, "crystal halberd", charges);
  player.setSpecialPercentage(100);
  queued.length = 0;
  t.mock.method(Math, "random", () => 0.5);
  connection.dispatch([specialClick()]);
  ticks(1);
  player.getCombat().attack(giant);
  for (let tick = 0; tick < 6 && queued.length === 0; tick++) World.process();
  const hits = queued.filter((hit) => hit.getAttacker() === player);
  const damage = hits.map((hit) => hit.getTotalDamage());
  player.getCombat().reset();
  landing(hits);
  ticks(3);
  t.mock.restoreAll();
  return { damage, energy: player.getSpecialPercentage(), charges: CrystalHalberd.charges(halberd), id: halberd.getId() };
}

test("crystal halberd: a Sweep's two hits cost one charge, and the last charge's roll the same", (t) => {
  const full = sweep(t, 100);
  assert.equal(full.damage.length, 2);
  assert.ok(full.damage.every((damage) => damage > 0) && full.energy < 100);
  assert.equal(full.charges, 99);
  assert.deepEqual(sweep(t, 1), { ...full, charges: 0, id: I.CRYSTAL_HALBERD_INACTIVE_ });
});

test("crystal halberd: a Sweep costs its charge while any of its hits deals damage", (t) => {
  assert.equal(sweep(t, 100, ([first]) => first.setTotalDamage(0)).charges, 99);
  assert.equal(sweep(t, 100, ([, second]) => second.setTotalDamage(0)).charges, 99);
  assert.equal(sweep(t, 100, (hits) => hits.forEach((hit) => hit.setTotalDamage(0))).charges, 100);
});

test("Arclight: the last charge's hit puts one of Skotizo's awake altars out", (t) => {
  const { player, giant, item } = besideGiant(t, "Arclight", 1);
  const altar = { awake: true };
  giant.__skotizoLair = { fight: { altarOf: () => altar, sleep: (put) => { put.awake = false; } } };
  t.mock.method(Math, "random", () => 0.5);
  player.getCombat().attack(giant);
  for (let tick = 0; tick < 6 && altar.awake; tick++) World.process();
  player.getCombat().reset();
  assert.equal(altar.awake, false);
  assert.equal(item.getId(), I.ARCLIGHT_INACTIVE_);
});

test("crystal halberd: a cannonball costs it no charge", (t) => {
  const { player, giant, item } = besideGiant(t, "crystal halberd", 1);
  queued.length = 0;
  landed.length = 0;
  t.mock.method(Math, "random", () => 0.5);
  Firing.shoot({ steel: 1, granite: 0, centre: player.getLocation() }, player, giant);
  ticks(3);
  assert.ok(queued.length === 1 && landed.length === 1 && landed[0].getTotalDamage() > 0);
  assert.deepEqual([CrystalHalberd.charges(item), item.getId()], [1, I.CRYSTAL_HALBERD]);
});

for (const name of ["crystal halberd", "Arclight"]) {
  test(`${name}: emptied by a hit whose target died before it landed, it is inactive for the next attack`, (t) => {
    const { player, giant, item } = besideGiant(t, name, 0);
    queued.length = 0;
    t.mock.method(Math, "random", () => 0.5);
    player.getCombat().attack(giant);
    for (let tick = 0; tick < 6 && queued.length === 0; tick++) World.process();
    player.getCombat().reset();
    assert.equal(queued.length, 1);
    assert.equal(item.getId(), PIECES[name].inactive);
  });
}
