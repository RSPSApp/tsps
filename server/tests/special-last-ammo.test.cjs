// Run after `yarn build`: node --test tests/special-last-ammo.test.cjs
// A shooting special is paid like an ordinary shot: on its firing tick, but after its hits are rolled. The last two
// dragon knives, or the last bolt, arrow or javelin, roll as they do from a full stack, keep their poison, and fall
// under the target when the hit lands. A shot from Dizana's quiver is paid the same way, and so is the special of the
// Eye of Ayak and of Zorya's tome, from their charges.
// Every plugin loaded, two players who logged in, their clicks as client messages, real World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("special-last-ammo");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const Zorya = require("../plugins/items/ZoryasTome.plugin");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const WILDERNESS = [3100, 3580];
let core, I, specialOrb;
let next = 0;
const queued = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.CombatPoisonData.init(); // GameBuilder does this at startup
  PM.emitServerStartup({});
  specialOrb = CacheDefinitions.getComponentId("orbs:specbutton");
  PM.createApi("SpecialLastAmmoObserver").onCustomEvent("combat:hit-queued", ({ hit }) => queued.push(hit));
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send: () => true, onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

function enter(t, [x, y]) {
  const name = `lastammo${next++}`;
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
  for (const skill of ["ATTACK", "STRENGTH", "HITPOINTS", "RANGED"]) {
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

const worn = (player, slot) => { const item = player.getEquipment().get(slot); return item.getId() > 0 ? item.getAmount() : 0; };

/** One special: the weapon and ammo wielded, the orb, an Attack click, and ticks until its hits have landed. */
function special(t, { weapon, ammo, amount, cape = null, roll = 0.5, landingRoll = roll }) {
  const [x, y] = [WILDERNESS[0], WILDERNESS[1] + 8 * (next / 2)];
  const thrower = enter(t, [x, y]);
  const victim = enter(t, [x + 3, y]);
  const { player } = thrower;
  const thrown = ammo == null;
  const ammoId = thrown ? weapon : ammo;
  const slot = thrown ? core.Equipment.WEAPON_SLOT : core.Equipment.AMMUNITION_SLOT;
  // Set as worn, then the weapon is wielded with a click, so the interface and special are the real ones.
  if (!thrown) player.getEquipment().setItem(slot, new core.Item(ammoId, amount));
  if (cape) player.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(cape));
  player.getInventory().adds(weapon, thrown ? amount : 1);
  World.process();
  thrower.connection.dispatch([{ type: "inventory_action", slot: 0, itemId: weapon, widgetId: core.Inventory.INTERFACE_ID, option: "Wield" }]);
  World.process();
  assert.equal(worn(player, slot), amount, "the ammunition is worn");
  victim.player.setHitpoints(99);
  player.setSpecialPercentage(100);

  queued.length = 0;
  const poisoned = [];
  const poison = core.CombatFactory.poisonEntity;
  t.mock.method(core.CombatFactory, "poisonEntity", function (...args) { poisoned.push(args[1]); return poison.apply(this, args); });
  const floor = () => World.getItems().filter((item) => item.getItem().getId() === ammoId && !item.isPendingRemoval()
    && item.getPosition().equals(victim.player.getLocation())).reduce((sum, item) => sum + item.getItem().getAmount(), 0);
  const random = t.mock.method(Math, "random", () => roll);
  thrower.connection.dispatch([
    { type: "widget_action", widgetId: specialOrb, groupId: specialOrb >>> 16, childId: specialOrb & 0xffff, buttonNum: 1 },
    { type: "player_option", index: victim.player.getIndex(), option: 1 },
  ]);
  for (let tick = 0; tick < 5 && queued.length === 0; tick++) World.process();
  const hits = queued.filter((hit) => hit.getAttacker() === player);
  const energy = player.getSpecialPercentage();
  const result = {
    energy, damage: hits.map((hit) => hit.getTotalDamage()), accurate: hits.map((hit) => hit.isAccurate()),
    fired: hits.map((hit) => hit.getFiredRangedShot()?.projectile?.getId() ?? -1),
    left: worn(player, slot), floorAtLaunch: floor(), ammoId,
  };
  player.getCombat().reset();
  random.mock.mockImplementation(() => landingRoll);
  for (let tick = 0; tick < 8; tick++) World.process();
  t.mock.restoreAll();
  return { ...result, floor: floor(), poisoned: poisoned.length };
}

const SPECIALS = [
  ["dragon knife", "DRAGON_KNIFE", null, 2],
  ["poisoned dragon knife", "DRAGON_KNIFE_P_PLUS_PLUS_", null, 2],
  ["magic shortbow", "MAGIC_SHORTBOW", "RUNE_ARROW", 2],
  ["magic longbow", "MAGIC_LONGBOW", "RUNE_ARROW", 1],
  ["dark bow", "DARK_BOW", "DRAGON_ARROW", 2],
  ["Armadyl crossbow", "ARMADYL_CROSSBOW", "DRAGONSTONE_BOLTS_E_", 1],
  ["Zaryte crossbow", "ZARYTE_CROSSBOW", "RUBY_BOLTS_E_", 1],
  ["light ballista", "LIGHT_BALLISTA", "DRAGON_JAVELIN", 1],
  ["rune thrownaxe", "RUNE_THROWNAXE", null, 1],
  ["Morrigan's javelin", "MORRIGANS_JAVELIN", null, 1],
];

for (const [label, weapon, ammo, cost] of SPECIALS) {
  test(`${label}: the last ${cost} fired roll as from a full stack, and land under the target`, (t) => {
    const shot = { weapon: I[weapon], ammo: ammo && I[ammo] };
    const full = special(t, { ...shot, amount: 100 });
    const last = special(t, { ...shot, amount: cost });
    assert.ok(full.energy < 100 && last.energy === full.energy, "both were the special");
    assert.ok(full.damage.some((damage) => damage > 0), "a hit to compare");
    assert.deepEqual([last.damage, last.accurate], [full.damage, full.accurate]);
    assert.deepEqual(last.fired, last.fired.map(() => last.ammoId), "each hit carries what it fired");
    assert.deepEqual([full.left, last.left], [100 - cost, 0], "paid on the firing tick");
    assert.deepEqual([last.floorAtLaunch, last.floor], [0, cost], "on the floor once the hit has landed");
  });
}

test("the last two poisoned dragon knives still poison", (t) => {
  assert.ok(special(t, { weapon: I.DRAGON_KNIFE_P_PLUS_PLUS_, amount: 2, landingRoll: 0 }).poisoned > 0);
});

test("Ava's device still keeps the last bolts and knives of a special", (t) => {
  for (const [weapon, ammo, amount] of [[I.ZARYTE_CROSSBOW, I.RUBY_BOLTS_E_, 1], [I.DRAGON_KNIFE, null, 2]]) {
    const kept = special(t, { weapon, ammo, amount, cape: I.AVAS_ACCUMULATOR, roll: 0.9 });
    assert.deepEqual([kept.left, kept.floor], [amount, 0]);
  }
});

test("one dragon knife or one arrow is not enough for a special that fires two", (t) => {
  for (const [weapon, ammo] of [[I.DRAGON_KNIFE, null], [I.MAGIC_SHORTBOW, I.RUNE_ARROW], [I.DARK_BOW, I.DRAGON_ARROW]]) {
    assert.equal(special(t, { weapon, ammo, amount: 1 }).energy, 100);
  }
});

// The quiver's ammunition is taken when the shot is fired, like worn ammunition; only the floor drop waits for the hit.
const SLOT_WIDGET = (childId, buttonNum) => ({ type: "widget_action", widgetId: (387 << 16) | childId, groupId: 387, childId, buttonNum });
const QUIVER_AMMO = "dizanas-quiver";
const inQuiver = (player) => player.getAttribute(QUIVER_AMMO)?.amount ?? 0;
const onFloor = (id) => World.getItems().filter((item) => item.getItem().getId() === id && !item.isPendingRemoval())
  .reduce((sum, item) => sum + item.getItem().getAmount(), 0);
const held = (player, id) => player.getInventory().getAmount(id)
  + player.getEquipment().getItems().filter((item) => item.getId() === id).reduce((sum, item) => sum + item.getAmount(), 0)
  + (player.getAttribute(QUIVER_AMMO)?.id === id ? inQuiver(player) : 0);

/** A shot from the quiver, `change` while it flies, and the ticks until it has landed. */
function quiverShot(t, { weapon, ammo, amount = 5, distance = 7, special: isSpecial = false, roll = 0.5, saving = 0, change = () => {} }) {
  const [x, y] = WILDERNESS;
  World.getItems().length = 0;
  const thrower = enter(t, [x, y]);
  const victim = enter(t, [x + distance, y]);
  const { player, connection } = thrower;
  const quiver = new core.Item(I.DIZANAS_QUIVER);
  quiver.setMetaValue("dizanas-quiver:charges", 100);
  player.setAttribute("dizanas-quiver:ava-recovery", saving);
  player.getEquipment().setItem(core.Equipment.CAPE_SLOT, quiver);
  player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ammo, amount));
  player.getInventory().adds(weapon, 1);
  World.process();
  connection.dispatch([
    { type: "inventory_action", slot: 0, itemId: weapon, widgetId: core.Inventory.INTERFACE_ID, option: "Wield" },
    SLOT_WIDGET(28, 2), // Fill
  ]);
  World.process();
  assert.deepEqual([inQuiver(player), worn(player, core.Equipment.AMMUNITION_SLOT)], [amount, 0], "the quiver holds it");
  victim.player.setHitpoints(99);
  player.setSpecialPercentage(100);
  const floorBefore = onFloor(ammo);

  queued.length = 0;
  t.mock.method(Math, "random", () => roll);
  connection.dispatch([
    ...(isSpecial ? [{ type: "widget_action", widgetId: specialOrb, groupId: specialOrb >>> 16, childId: specialOrb & 0xffff, buttonNum: 1 }] : []),
    { type: "player_option", index: victim.player.getIndex(), option: 1 },
  ]);
  for (let tick = 0; tick < 5 && queued.length === 0; tick++) World.process();
  assert.ok(queued.some((hit) => hit.getAttacker() === player), "the shot was fired");
  assert.equal(player.getSpecialPercentage() < 100, isSpecial);
  player.getCombat().reset();
  const fired = { held: held(player, ammo), floor: onFloor(ammo) - floorBefore, charges: quiver.getMetaValue("dizanas-quiver:charges"), quiver };
  change({ player, connection, ammo, quiver });
  for (let tick = 0; tick < 9; tick++) World.process();
  t.mock.restoreAll();
  return { player, quiver, fired, held: held(player, ammo), floor: onFloor(ammo) - floorBefore };
}

const IN_FLIGHT = {
  "left alone": undefined,
  "ammunition removed": ({ connection }) => connection.dispatch([SLOT_WIDGET(28, 1)]),
  "ammunition swapped": ({ player, connection }) => {
    player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.BRONZE_ARROW, 7));
    connection.dispatch([SLOT_WIDGET(28, 2)]);
  },
  "quiver taken off": ({ player, connection }) => {
    connection.dispatch([{ ...SLOT_WIDGET(16, 1), slot: -1, itemId: I.DIZANAS_QUIVER }]);
    World.process();
    assert.equal(worn(player, core.Equipment.CAPE_SLOT), 0, "taken off");
  },
  "logged out": ({ player, connection }) => {
    connection.channel.close();
    const saved = PlayerSave.fromPlayer(player);
    const back = enter({ after() {} }, [WILDERNESS[0], WILDERNESS[1] - 20]).player;
    saved.applyToPlayer(back);
    assert.equal(inQuiver(back), inQuiver(player), "saved as it is after the shot");
    World.getPlayers().remove(back);
  },
};
// These bows shoot from further out, for a longer flight.
const LONG_RANGE = new Set(["MAGIC_LONGBOW", "DARK_BOW"]);
const QUIVER_SHOTS = [
  ["an ordinary bow shot", "MAGIC_LONGBOW", "RUNE_ARROW", 1, false],
  ["an ordinary crossbow shot", "RUNE_CROSSBOW", "RUBY_BOLTS_E_", 1, false],
  ["an ordinary dark bow shot", "DARK_BOW", "DRAGON_ARROW", 2, false],
  ["a magic shortbow special", "MAGIC_SHORTBOW", "RUNE_ARROW", 2, true],
  ["a magic longbow special", "MAGIC_LONGBOW", "RUNE_ARROW", 1, true],
  ["a dark bow special", "DARK_BOW", "DRAGON_ARROW", 2, true],
  ["an Armadyl crossbow special", "ARMADYL_CROSSBOW", "DRAGONSTONE_BOLTS_E_", 1, true],
  ["a Zaryte crossbow special", "ZARYTE_CROSSBOW", "RUBY_BOLTS_E_", 1, true],
];
for (const [label, weapon, ammo, cost, isSpecial] of QUIVER_SHOTS) {
  for (const [state, change] of Object.entries(IN_FLIGHT)) {
    test(`${label} from the quiver is taken when fired: ${state}`, (t) => {
      const shot = quiverShot(t, { weapon: I[weapon], ammo: I[ammo], distance: LONG_RANGE.has(weapon) ? 10 : 7, special: isSpecial, change });
      assert.deepEqual([shot.fired.held, shot.fired.floor], [5 - cost, 0], "taken on the firing tick, nothing on the floor yet");
      assert.deepEqual([shot.held, shot.floor], [5 - cost, cost], "once only, and on the floor with the hit");
    });
  }
}

test("the quiver's ammunition removed and dropped mid-flight is what the shot left", (t) => {
  const shot = quiverShot(t, { weapon: I.DARK_BOW, ammo: I.DRAGON_ARROW, distance: 10, roll: 0.1, change: ({ player, connection, ammo }) => {
    connection.dispatch([SLOT_WIDGET(28, 1)]);
    World.process();
    connection.dispatch([{ type: "inventory_action", slot: player.getInventory().getSlotForItemId(ammo), itemId: ammo, widgetId: core.Inventory.INTERFACE_ID, option: "Drop" }]);
  } });
  assert.equal(shot.fired.held, 3, "two broke");
  assert.deepEqual([shot.held, shot.floor], [0, 3]);
});

test("a death mid-flight drops what the shot left in the quiver", (t) => {
  const shot = quiverShot(t, { weapon: I.DARK_BOW, ammo: I.DRAGON_ARROW, distance: 10, roll: 0.1, change: ({ player }) => player.setHitpoints(0) });
  assert.equal(shot.fired.held, 3);
  assert.deepEqual([shot.held, shot.floor], [0, 3]);
});

test("an applied Ava's device keeps the quiver's shot, and a broken one leaves nothing on the floor", (t) => {
  const shot = { weapon: I.MAGIC_SHORTBOW, ammo: I.RUNE_ARROW, special: true, saving: 80 };
  for (const [roll, left] of [[0.95, 5], [0.1, 3]]) {
    const { fired, held: after, floor } = quiverShot(t, { ...shot, roll });
    assert.deepEqual([fired.held, after, floor], [left, left, 0]);
  }
});
test("the last arrow from the quiver spends its charge roll too, on the firing tick", (t) => {
  for (const [amount, change] of [[5, undefined], [1, undefined], [5, IN_FLIGHT["quiver taken off"]]]) {
    const shot = quiverShot(t, { weapon: I.MAGIC_SHORTBOW, ammo: I.RUNE_ARROW, amount, roll: 0, change });
    const left = [shot.quiver, ...shot.player.getInventory().getItems()].find((item) => item.getId() === I.DIZANAS_QUIVER).getMetaValue("dizanas-quiver:charges");
    assert.deepEqual([shot.fired.charges, left], [99, 99]);
  }
});

/** The Eye of Ayak's Soul Rend at a monster, from a staff with this many charges. */
function soulRend(t, charges) {
  const [x, y] = [WILDERNESS[0], WILDERNESS[1] + 8 * (next / 2)];
  const { player, connection } = enter(t, [x, y]);
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevels(core.Skill.MAGIC, 99, false);
  const npc = core.NPC.create(core.NpcIdentifiers.HILL_GIANT, new core.Location(x + 4, y, 0));
  npc.setHitpoints(500);
  World.getNpcs().add(npc);
  t.after(() => World.getNpcs().remove(npc));
  const staff = new core.Item(I.EYE_OF_AYAK, 1);
  staff.setMetaValue("eye-of-ayak-charges", charges);
  player.getInventory().setItem(0, staff);
  connection.dispatch([{ type: "inventory_action", slot: 0, itemId: I.EYE_OF_AYAK, widgetId: core.Inventory.INTERFACE_ID, option: "Wield" }]);
  World.process();
  player.setSpecialPercentage(100);

  queued.length = 0;
  const attacks = [], maxima = [];
  PM.createApi(`SoulRendRolls${next}`).onCustomEvent("combat:accuracy-rolled", (roll) => { if (roll.attacker === player) attacks.push(roll.attack); });
  const bounds = core.DamageFormulas.sourceHitBounds;
  t.mock.method(core.DamageFormulas, "sourceHitBounds", function (...args) {
    const result = bounds.apply(this, args);
    if (args[0] === player) maxima.push(result.maximum);
    return result;
  });
  t.mock.method(Math, "random", () => 0.5);
  connection.dispatch([
    { type: "widget_action", widgetId: specialOrb, groupId: specialOrb >>> 16, childId: specialOrb & 0xffff, buttonNum: 1 },
    { type: "npc_option", index: npc.getIndex(), clickType: 2 },
  ]);
  for (let tick = 0; tick < 5 && queued.length === 0; tick++) World.process();
  t.mock.restoreAll();
  const hits = queued.filter((hit) => hit.getAttacker() === player), weapon = player.getEquipment().get(core.Equipment.WEAPON_SLOT);
  return {
    roll: { attacks, maxima, special: hits.map((hit) => hit.isSpecialAttack()), damage: hits.map((hit) => hit.getTotalDamage()), energy: player.getSpecialPercentage() },
    left: [weapon.getId(), Number(weapon.getMetaValue("eye-of-ayak-charges")) || 0],
  };
}

test("the Eye of Ayak's special from its last charge rolls as from a full staff", (t) => {
  const full = soulRend(t, 100), last = soulRend(t, 1);
  assert.deepEqual([full.roll.special, full.roll.energy], [[true], 50]);
  assert.ok(full.roll.attacks.length > 0 && full.roll.maxima.length > 0);
  assert.deepEqual(last.roll, full.roll);
  assert.deepEqual([full.left, last.left], [[I.EYE_OF_AYAK, 99], [I.EYE_OF_AYAK_UNCHARGED_, 0]], "one charge each, on the firing tick");
});

/** A cast of Zorya's tome at a monster, from a tome with this many charges, with its special armed or not. */
function tomeCast(t, charges, armed) {
  const [x, y] = [WILDERNESS[0], WILDERNESS[1] + 8 * (next / 2)];
  const { player, connection } = enter(t, [x, y]);
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevels(core.Skill.MAGIC, 99, false);
  const npc = core.NPC.create(core.NpcIdentifiers.HILL_GIANT, new core.Location(x + 4, y, 0));
  npc.setHitpoints(500);
  World.getNpcs().add(npc);
  t.after(() => World.getNpcs().remove(npc));
  const tome = new core.Item(I.ZORYAS_TOME, 1);
  tome.setMetaValue("zoryas-tome-charges", charges);
  player.getInventory().setItem(0, tome);
  connection.dispatch([{ type: "inventory_action", slot: 0, itemId: I.ZORYAS_TOME, widgetId: core.Inventory.INTERFACE_ID, option: "Wield" }]);
  World.process();
  player.setSpecialPercentage(100);

  queued.length = 0;
  const attacks = [], maxima = [];
  PM.createApi(`TomeRolls${next}`).onCustomEvent("combat:accuracy-rolled", (roll) => { if (roll.attacker === player) attacks.push(roll.attack); });
  const bounds = core.DamageFormulas.sourceHitBounds;
  t.mock.method(core.DamageFormulas, "sourceHitBounds", function (...args) {
    const result = bounds.apply(this, args);
    if (args[0] === player) maxima.push(result.maximum);
    return result;
  });
  t.mock.method(Math, "random", () => 0.5);
  const clicks = [{ type: "npc_option", index: npc.getIndex(), clickType: 2 }];
  if (armed) clicks.unshift({ type: "widget_action", widgetId: specialOrb, groupId: specialOrb >>> 16, childId: specialOrb & 0xffff, buttonNum: 1 });
  connection.dispatch(clicks);
  for (let tick = 0; tick < 5 && queued.length === 0; tick++) World.process();
  const hits = queued.filter((hit) => hit.getAttacker() === player), weapon = player.getEquipment().get(core.Equipment.WEAPON_SLOT);
  const cast = {
    roll: { attack: attacks[0], maximum: maxima[0], special: hits.map((hit) => hit.isSpecialAttack()), energy: player.getSpecialPercentage() },
    left: [weapon.getId(), Number(weapon.getMetaValue("zoryas-tome-charges")) || 0],
  };
  // The buff a landed special starts is read as the hit lands; the later ticks only let it.
  let buff = 0;
  for (let tick = 0; tick < 8; tick++) { World.process(); buff = Math.max(buff, Zorya._test.buffAttacks(player)); }
  t.mock.restoreAll();
  return { ...cast, buff };
}

test("Zorya's flow from the last charge rolls, pays and buffs as from a full tome", (t) => {
  const full = tomeCast(t, 100, true), last = tomeCast(t, 1, true);
  assert.deepEqual([full.roll.special, full.roll.energy], [[true], 50]);
  assert.ok(full.roll.attack > 0 && full.roll.maximum > 0);
  assert.deepEqual(last.roll, full.roll);
  assert.deepEqual([full.left, last.left], [[I.ZORYAS_TOME, 99], [I.ZORYAS_TOME_UNCHARGED_, 0]], "one charge each, on the firing tick");
  // The full tome goes on casting and uses some of its buff before it is read; the emptied one keeps all of it.
  assert.ok(full.buff > 0, "a landed special buffs the next attacks");
  assert.deepEqual(last.buff, Zorya._test.BUFF_ATTACKS);
});

test("an ordinary cast from the last charge is the same as from a full tome, and takes the charge on its tick", (t) => {
  const full = tomeCast(t, 100, false), last = tomeCast(t, 1, false);
  assert.deepEqual([full.roll.special, full.roll.energy], [[false], 100]);
  assert.deepEqual(last.roll, full.roll);
  assert.deepEqual([full.left, last.left], [[I.ZORYAS_TOME, 99], [I.ZORYAS_TOME_UNCHARGED_, 0]]);
});