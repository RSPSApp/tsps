// Run after `yarn build`: node --test tests/weapon-switch-combat.test.cjs
// A gear change mid-fight drops the attack (docs/weapon-switching.md): live stops swinging the
// moment a Wield or Wear lands, only a shot already in flight still hits, and the player must click
// the target again to fight on. Taking gear off never drops it, on any screen and whether or not the
// removal succeeds, and neither does a monster taking gear off (the Chaos Elemental's disarm).
// Two real Players in the Wilderness, the real Wield packet through ClientConnection, the real player turn.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
// Server startup registers the areas; keep its admin page off the main checkout's port.
process.env.WORLD_ADMIN_PORT = "0";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { World } = require("../dist/game/World");

let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({ timestamp: Date.now() });
});
after(() => PM.emitServerShutdown({}));

/** A 99-everything player in level-3 Wilderness west of Edgeville, with its own connection. */
function fighter(t, name, x) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(name);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, 3560, 0));
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  p.setHitpoints(9999);
  assert.equal(World.getPlayers().add(p), true);
  p.setRegistered(true);
  p.needsPlacement = false;
  AreaManager.process(p);
  const connection = new ClientConnection(channel);
  connection.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    World.getPlayers().remove(p);
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
    p.getCombat().getHitQueue().clear();
  });
  return { p, connection };
}

function wieldNow(p, gameval, amount = 1) {
  const id = CacheDefinitions.getObjId(gameval);
  p.getInventory().add(new core.Item(id, amount), false);
  EquipPacketListener.equip(p, id, p.getInventory().getSlotForItemId(id), 3214);
  assert.equal(p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(), id, `${gameval} is wielded`);
}

/** The Wield click the client sends for an inventory item, option text from the cache. */
function wieldPacket(p, id, option = "Wield") {
  return { type: "inventory_action", widgetId: 149 << 16, itemId: id, slot: p.getInventory().getSlotForItemId(id),
    option, optionIndex: CacheDefinitions.getItem(id).inventoryActions.indexOf(option) + 1 };
}

/**
 * Plays the fight: the attacker clicks Attack on cycle 1000, `onCycle(cycle)` runs as their clicks at the
 * start of that cycle's turn. Returns each attack the attacker started: the cycle, the weapon and the special.
 */
async function fight(t, attacker, victim, cycles, onCycle) {
  let cycle = 1000;
  t.mock.method(World, "getProcessCycle", () => cycle);
  const attacks = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    if (name === "combat:attack-started" && event.attacker === attacker.p) {
      attacks.push({ cycle, weapon: CacheDefinitions.getItem(attacker.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId())?.name,
        special: attacker.p.isSpecialActivated() });
    }
    return emit(name, event);
  });
  attacker.p.getCombat().attack(victim.p);
  for (let i = 0; i < cycles; i++) {
    cycle++;
    await onCycle(cycle);
    victim.connection.processTurnPackets();
    victim.p.process();
    attacker.connection.processTurnPackets();
    attacker.p.process();
  }
  return attacks;
}

test("dragon knives to a Voidwaker special: the switch ends the fight, the special never swings", async (t) => {
  const attacker = fighter(t, "koknifer", 3100);
  const victim = fighter(t, "kovictim", 3101);
  attacker.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  wieldNow(attacker.p, "dragon_knife", 100);
  const voidwaker = CacheDefinitions.getObjId("voidwaker");
  attacker.p.getInventory().add(new core.Item(voidwaker, 1), false);
  const attacks = await fight(t, attacker, victim, 8, async (cycle) => {
    if (cycle !== 1003) return;
    await attacker.connection.dispatch([wieldPacket(attacker.p, voidwaker)]);
    attacker.connection.processTurnPackets();
    CombatSpecial.activate(attacker.p);
    assert.equal(attacker.p.getCombat().getTarget(), null, "the switch drops the attack on the victim");
  });
  assert.deepEqual(attacks, [
    { cycle: 1001, weapon: "Dragon knife", special: false },
  ], "the knives throw once, and nothing swings after the switch");
});

for (const [gap, pressCycle, presses, homes] of [[1, 1006, 1, true], [1, 1007, 1, false], [3, 1003, 1, false], [1, 1003, 2, false]]) {
  test(`Quick Smash after a knife throw: gap ${gap}, ${presses} bar click(s) at +${pressCycle - 1001}`, async (t) => {
    const attacker = fighter(t, "maulknifer", 3100);
    const victim = fighter(t, "maulvictim", 3100 + gap);
    wieldNow(attacker.p, "dragon_knife", 100);
    const maul = CacheDefinitions.getObjId("granite_maul");
    attacker.p.getInventory().add(new core.Item(maul, 1), false);
    attacker.p.setSpecialPercentage(100);
    const attacks = await fight(t, attacker, victim, pressCycle - 1000, async (cycle) => {
      if (cycle === 1002) await attacker.connection.dispatch([wieldPacket(attacker.p, maul)]);
      if (cycle === pressCycle) {
        const bar = { type: "widget_action", groupId: 593, childId: 57, widgetId: (593 << 16) | 57, buttonNum: 1 };
        await attacker.connection.dispatch(Array(presses).fill(bar));
      }
    });
    assert.deepEqual(attacks, [
      { cycle: 1001, weapon: "Dragon knife", special: false },
      ...(homes ? [{ cycle: pressCycle, weapon: "Granite maul", special: true }] : []),
    ]);
    assert.equal(attacker.p.getSpecialPercentage(), homes ? 40 : 100);
    assert.equal(attacker.p.getCombat().getTarget() === victim.p, homes);
  });
}

test("a maple shortbow to dragon claws at range: the claws never swing after the switch", async (t) => {
  const attacker = fighter(t, "kobowman", 3110);
  const victim = fighter(t, "kotarget", 3114);
  wieldNow(attacker.p, "maple_shortbow");
  attacker.p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(CacheDefinitions.getObjId("adamant_arrow"), 500));
  EquipPacketListener.resetWeapon(attacker.p, true);
  const claws = CacheDefinitions.getObjId("dragon_claws");
  attacker.p.getInventory().add(new core.Item(claws, 1), false);
  const attacks = await fight(t, attacker, victim, 8, async (cycle) => {
    if (cycle !== 1002) return;
    await attacker.connection.dispatch([wieldPacket(attacker.p, claws)]);
    attacker.connection.processTurnPackets();
    CombatSpecial.activate(attacker.p);
    assert.equal(attacker.p.getCombat().getTarget(), null, "the switch drops the attack");
  });
  assert.equal(attacks[0]?.weapon, "Maple shortbow");
  assert.equal(attacks[0]?.cycle, 1001);
  assert.equal(attacks.length, 1, "the bow shoots once, and the claws never swing");
});

test("a refused Wield ends the fight too, and so does any other inventory action", async (t) => {
  const attacker = fighter(t, "kowielder", 3120);
  const victim = fighter(t, "kodummy", 3121);
  const dagger = CacheDefinitions.getObjId("dragon_dagger");
  const bones = CacheDefinitions.getObjId("bones");
  attacker.p.getInventory().add(new core.Item(dagger, 1), false);
  attacker.p.getInventory().add(new core.Item(bones, 1), false);
  const targets = {};
  await fight(t, attacker, victim, 6, async (cycle) => {
    if (cycle === 1002) {
      await attacker.connection.dispatch([wieldPacket(attacker.p, dagger)]);
      attacker.connection.processTurnPackets();
      targets.refused = attacker.p.getCombat().getTarget();
    }
    if (cycle === 1004) {
      await attacker.connection.dispatch([wieldPacket(attacker.p, bones, "Drop")]);
      attacker.connection.processTurnPackets();
      targets.dropped = attacker.p.getCombat().getTarget();
    }
  });
  assert.equal(attacker.p.getInventory().getAmount(dagger), 1, "the dragon dagger needs Lost City");
  // Live (rev 243.1 recording): a Wield refused for a missing level drops the fight the same way.
  assert.equal(targets.refused, null, "a refused Wield has already dropped the fight");
  assert.equal(attacker.p.getInventory().getAmount(bones), 0, "the bones were dropped");
  assert.equal(targets.dropped, null, "a Drop is still a hard interruption");
});

test("removing the weapon from the equipment tab keeps the attack", async (t) => {
  const attacker = fighter(t, "kounequipper", 3130);
  const victim = fighter(t, "kobowdummy", 3131);
  const bow = CacheDefinitions.getObjId("maple_shortbow");
  wieldNow(attacker.p, "maple_shortbow");
  attacker.p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(CacheDefinitions.getObjId("adamant_arrow"), 500));
  assert.equal(EquipPacketListener.resolveEquipmentSlot(387, 18), core.Equipment.WEAPON_SLOT, "the equipment tab's weapon child");
  const attacks = await fight(t, attacker, victim, 8, async (cycle) => {
    if (cycle !== 1002) return;
    assert.equal(attacker.p.getCombat().getTarget(), victim.p, "the fight is running before the Remove");
    await attacker.connection.dispatch([{
      type: "widget_action", widgetId: (387 << 16) | 18,
      groupId: 387, childId: 18, buttonNum: 1, itemId: bow, slot: -1,
    }]);
    attacker.connection.processTurnPackets();
    assert.equal(attacker.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(), -1, "the bow came off");
    assert.equal(attacker.p.getInventory().getAmount(bow), 1, "the bow is in the inventory");
    assert.equal(attacker.p.getCombat().getTarget(), victim.p, "a successful Remove keeps the attack");
  });
  assert.equal(attacks.length >= 2, true, "the player keeps attacking, bare-handed, after the Remove");
  assert.equal(attacker.p.getCombat().getTarget(), victim.p, "the fight never dropped");
});

test("a Remove that fails for lack of space keeps the attack", async (t) => {
  const attacker = fighter(t, "konospace", 3134);
  const victim = fighter(t, "konospacedummy", 3135);
  const bow = CacheDefinitions.getObjId("maple_shortbow");
  wieldNow(attacker.p, "maple_shortbow");
  attacker.p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(CacheDefinitions.getObjId("adamant_arrow"), 500));
  const bones = CacheDefinitions.getObjId("bones");
  for (let i = 0; i < attacker.p.getInventory().capacity(); i++) {
    attacker.p.getInventory().add(new core.Item(bones, 1), false);
  }
  assert.equal(attacker.p.getInventory().getFreeSlots(), 0, "the inventory is full");
  const attacks = await fight(t, attacker, victim, 8, async (cycle) => {
    if (cycle !== 1002) return;
    await attacker.connection.dispatch([{
      type: "widget_action", widgetId: (387 << 16) | 18,
      groupId: 387, childId: 18, buttonNum: 1, itemId: bow, slot: -1,
    }]);
    attacker.connection.processTurnPackets();
    assert.equal(attacker.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(), bow, "the bow stayed worn");
    // Live (rev 243.1 recording, and 235 rec 03368 for a Remove that succeeds): the fight goes on.
    assert.equal(attacker.p.getCombat().getTarget(), victim.p, "a refused Remove keeps the attack");
  });
  assert.equal(attacks.length >= 2, true, "the player keeps attacking with the bow");
  assert.equal(attacker.p.getCombat().getTarget(), victim.p, "the fight never dropped");
});

test("a monster taking the weapon off does not end the attack", async (t) => {
  const attacker = fighter(t, "kostripped", 3132);
  const victim = fighter(t, "kodisarmdummy", 3133);
  wieldNow(attacker.p, "maple_shortbow");
  attacker.p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(CacheDefinitions.getObjId("adamant_arrow"), 500));
  const attacks = await fight(t, attacker, victim, 8, async (cycle) => {
    if (cycle !== 1002) return;
    assert.equal(attacker.p.getCombat().getTarget(), victim.p, "the fight is running before the strip");
    // The Chaos Elemental's disarm (ChaosElemental.plugin.js) takes worn items off a
    // player mid-fight: a server-side unequip must leave their attack alone, so only
    // the player's own gear clicks drop it.
    assert.equal(EquipPacketListener.unequip(attacker.p, core.Equipment.WEAPON_SLOT), true, "the weapon comes off");
    assert.equal(attacker.p.getCombat().getTarget(), victim.p, "the strip keeps the attack");
  });
  assert.equal(attacks.length >= 2, true, "the player keeps attacking after the strip");
  assert.equal(attacks[0]?.weapon, "Maple shortbow");
  assert.equal(attacker.p.getCombat().getTarget(), victim.p, "the fight never dropped");
});

test("the current weapon's special bar fires on the next swing without another attack click", async (t) => {
  const attacker = fighter(t, "kosameweapon", 3100);
  const victim = fighter(t, "kosametarget", 3101);
  wieldNow(attacker.p, "voidwaker");
  attacker.p.setAutoRetaliate(true);

  const attacks = await fight(t, attacker, victim, 6, async (cycle) => {
    if (cycle !== 1002) return;
    await attacker.connection.dispatch([{
      type: "widget_action", widgetId: (593 << 16) | 57,
      groupId: 593, childId: 57, buttonNum: 1, itemId: -1, slot: -1,
    }]);
  });

  assert.deepEqual(attacks, [
    { cycle: 1001, weapon: "Voidwaker", special: false },
    { cycle: 1005, weapon: "Voidwaker", special: true },
  ]);
  assert.equal(attacker.p.getSpecialPercentage(), 50);
});
