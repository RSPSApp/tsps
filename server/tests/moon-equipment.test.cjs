// Run after `yarn build`: node --test tests/moon-equipment.test.cjs
//
// Moon armour never degraded, had no Check, could not break and could not be repaired. Wiki (Moon equipment
// 15363383): 3,000 points, one on entering combat and one per 90 ticks in combat, broken at 0 and repaired for 500
// coins a point. Recorded: rsprox 2600 (the three lines after the Barrows line, chestplate, tassets, helm; Check
// "Your Blood moon helm has 2,996 charges remaining."; Bob's menu "Repair that item: 500 coins.|Repair all items:
// 1,500 coins.|Cancel."; the stand's 758 and 2,577 at Smithing 99), 3926 and 4057 (colour ff3045).
// Real engine: every plugin loaded, real Players, real swings, hits and ticks, the real death drop and drop path.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerDeathTask } = require("../dist/game/task/impl/PlayerDeath");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { DropItemPacketListener } = require("../dist/net/packet/impl/DropItemPacketListener");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

const LUMBRIDGE = [3222, 3218];
const INVENTORY_WIDGET = 3214;
const EQUIPMENT_GROUP = 387;

let core, I, E, Moon, Barrows, House, next = 9900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  E = core.Equipment;
  Moon = require("../plugins/items/MoonEquipment.plugin")._test;
  Barrows = require("../plugins/items/BarrowsEquipment.plugin")._test;
  House = require("../plugins/skills/construction/House.Construction");
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...LUMBRIDGE);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, x = LUMBRIDGE[0], y = LUMBRIDGE[1]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("moon" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, 0)); p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const chains = [];
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (text, ...rest) => { messages.push(String(text)); return sendMessage(text, ...rest); });
  const dialogues = p.getDialogueManager();
  const start = dialogues.startDialogues.bind(dialogues);
  t.mock.method(dialogues, "startDialogues", (chain, ...rest) => { chains.push([...chain.getDialogues().values()]); return start(chain, ...rest); });
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  return { p, c, messages, chains };
}

const piece = (id, charges) => {
  const item = new core.Item(id, 1);
  if (charges != null) Moon.setCharges(item, charges);
  return item;
};
function dress(p, ids) {
  const slots = [E.HEAD_SLOT, E.BODY_SLOT, E.LEG_SLOT];
  ids.forEach((id, i) => { if (id != null) p.getEquipment().setItem(slots[i], typeof id === "number" ? new core.Item(id, 1) : id); });
}
const worn = (p, slot) => p.getEquipment().get(slot);
const moonLines = (f) => f.messages.filter((message) => /^<col=ff3045>/.test(message));

// --- Combat, as barrows-death-durability.test.cjs drives it --------------------------------------------------------

function combatant(t, x, setUp) {
  const f = actor(t, x, 3600);
  const { p } = f;
  p.setRights(core.PlayerRights.NONE);
  for (const skill of [core.Skill.HITPOINTS, core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.MAGIC]) {
    p.getSkillManager().setMaxLevel(skill, 99);
    p.getSkillManager().setCurrentLevel(skill, 99);
  }
  p.setHitpoints(99);
  p.setAutoRetaliate(false);
  setUp?.(p);
  p.getInventory().adds(556, 100);
  p.getInventory().adds(558, 100);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  p.getPacketSender().sendInterfaceRemoval();
  require("../dist/game/model/areas/AreaManager").AreaManager.process(p);
  t.after(() => PM.emitPlayerLogout({ player: p }));
  return f;
}
function combatTicks(players, count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const p of players) p.getCombat().getHitQueue().process(core.World.getProcessCycle());
  }
}
function handCast(caster, target) {
  caster.getCombat().setCastSpell(core.CombatSpells.WIND_STRIKE);
  caster.getCombat().attack(target);
  assert.equal(caster.getCombat().performNewAttack(true), true, "real Wind Strike swing accepted");
}

test("the cache gives the used pieces Check, carried and worn, and the broken pieces no options", () => {
  for (const set of ["BLOOD", "BLUE", "ECLIPSE"]) {
    for (const part of ["HELM", "CHESTPLATE", "TASSETS"]) {
      const key = `${set}_MOON_${part}`;
      const used = core.CacheDefinitions.getItem(I[`${key}_4`]);
      assert.deepEqual(used.inventoryActions.filter(Boolean), ["Wear", "Check", "Drop"], key);
      assert.equal(used.params?.get?.(451), "Check", key);
      assert.deepEqual(core.CacheDefinitions.getItem(I[`${key}_BROKEN_`]).inventoryActions.filter(Boolean), ["Drop"], key);
      assert.equal(Moon.pieceOf(I[`${key}_6`]), null, `${key}: the Last Man Standing copy is no piece`);
    }
  }
});

test("the first swing wears every worn piece a point on the next tick, after the Barrows line, chestplate first", (t) => {
  const caster = combatant(t, 3100, (p) => {
    dress(p, [I.BLOOD_MOON_HELM, I.BLOOD_MOON_CHESTPLATE, I.BLOOD_MOON_TASSETS]);
    p.getEquipment().setItem(E.WEAPON_SLOT, new core.Item(I.TORAGS_HAMMERS, 1));
  });
  const target = combatant(t, 3107);
  core.World.processCycle = 100;
  caster.p.getCombat().attack(target.p);
  combatTicks([caster.p, target.p], 2);
  assert.equal(worn(caster.p, E.HEAD_SLOT).getId(), I.BLOOD_MOON_HELM, "picking a target is not combat for the armour");
  handCast(caster.p, target.p);
  assert.equal(worn(caster.p, E.HEAD_SLOT).getId(), I.BLOOD_MOON_HELM, "nothing on the swing's own tick");
  combatTicks([caster.p, target.p]);
  const lines = caster.messages.filter((message) => /degraded slightly/.test(message));
  assert.deepEqual(lines, [
    "<col=ef1020>Torag's weapon has degraded slightly.</col>",
    "<col=ff3045>Your Blood Moon chestplate has degraded slightly.</col>",
    "<col=ff3045>Your Blood Moon tassets has degraded slightly.</col>",
    "<col=ff3045>Your Blood Moon helm has degraded slightly.</col>",
  ]);
  for (const [slot, id] of [[E.HEAD_SLOT, I.BLOOD_MOON_HELM_4], [E.BODY_SLOT, I.BLOOD_MOON_CHESTPLATE_4], [E.LEG_SLOT, I.BLOOD_MOON_TASSETS_4]]) {
    assert.equal(worn(caster.p, slot).getId(), id);
    assert.equal(Moon.charges(worn(caster.p, slot)), 2999);
  }
});

test("an incoming hit alone wears both families' pieces on the tick it lands (rsprox 3926 tick 624)", (t) => {
  const caster = combatant(t, 3100);
  const target = combatant(t, 3107, (p) => dress(p, [I.DHAROKS_HELM, null, I.BLUE_MOON_TASSETS]));
  core.World.processCycle = 300;
  handCast(caster.p, target.p);
  let landed;
  for (let i = 0; i < 10 && landed === undefined; i++) {
    combatTicks([caster.p, target.p]);
    if (!target.p.getCombat().getHitQueue().hasPendingWork()) landed = core.World.getProcessCycle();
    else assert.equal(worn(target.p, E.LEG_SLOT).getId(), I.BLUE_MOON_TASSETS, "not before the impact");
  }
  assert.ok(landed, "the Wind Strike lands");
  assert.equal(worn(target.p, E.LEG_SLOT).getId(), I.BLUE_MOON_TASSETS_4, "on the impact tick");
  assert.equal(Barrows.durability(worn(target.p, E.HEAD_SLOT)), 999, "the Barrows helm on the same tick");
  assert.deepEqual(target.messages.filter((message) => /degraded slightly/.test(message)), [
    "<col=ef1020>Dharok's helmet has degraded slightly.</col>",
    "<col=ff3045>Your Blue Moon tassets has degraded slightly.</col>",
  ]);
});

test("in combat a point every 90 ticks with no line; out of combat none; the Last Man Standing copy never wears", (t) => {
  const caster = combatant(t, 3100, (p) => dress(p, [I.ECLIPSE_MOON_HELM, I.ECLIPSE_MOON_CHESTPLATE_6]));
  const target = combatant(t, 3101);
  core.World.processCycle = 500;
  target.p.getCombat().attack(caster.p);
  assert.equal(target.p.getCombat().performNewAttack(true), true);
  let entry;
  for (let i = 0; i < 8 && entry === undefined; i++) {
    combatTicks([caster.p, target.p]);
    if (Moon.charges(worn(caster.p, E.HEAD_SLOT)) === 2999) entry = core.World.getProcessCycle();
  }
  assert.ok(entry, "the incoming hit starts the fight");
  combatTicks([caster.p, target.p], entry + 89 - core.World.getProcessCycle());
  assert.equal(Moon.charges(worn(caster.p, E.HEAD_SLOT)), 2999);
  combatTicks([caster.p, target.p]);
  assert.equal(Moon.charges(worn(caster.p, E.HEAD_SLOT)), 2998, "the next point 90 ticks after entry");
  assert.equal(moonLines(caster).length, 1, "only the first point has a line");
  assert.equal(worn(caster.p, E.BODY_SLOT).getId(), I.ECLIPSE_MOON_CHESTPLATE_6);

  const idle = combatant(t, 3110, (p) => dress(p, [piece(I.ECLIPSE_MOON_HELM_4, 1500)]));
  combatTicks([idle.p], 200);
  assert.equal(Moon.charges(worn(idle.p, E.HEAD_SLOT)), 1500, "no fight, no wear");
});

test("the last point breaks the piece: it stays worn with its line, and cannot be put on again", (t) => {
  const f = combatant(t, 3100, (p) => dress(p, [piece(I.BLOOD_MOON_HELM_4, 1)]));
  const target = combatant(t, 3107);
  core.BonusManager.update(f.p);
  assert.ok(f.p.getBonusManager().getDefenceBonus().some((bonus) => bonus > 0), "the used helm has its stats");
  core.World.processCycle = 700;
  handCast(f.p, target.p);
  // The client is told on that first swing: the worn container and the appearance (rsprox 4057 tick 11763 sends both).
  const refreshes = t.mock.method(f.p.getEquipment(), "refreshItems");
  const flags = t.mock.method(f.p.getUpdateFlag(), "flag");
  combatTicks([f.p, target.p]);
  assert.ok(refreshes.mock.callCount() > 0, "the worn container is sent");
  assert.ok(flags.mock.calls.some((call) => call.arguments[0] === core.Flag.APPEARANCE), "the appearance is flagged");
  assert.equal(worn(f.p, E.HEAD_SLOT).getId(), I.BLOOD_MOON_HELM_BROKEN_);
  assert.equal(worn(f.p, E.HEAD_SLOT).getMetaValue(Moon.META_KEY), undefined);
  assert.deepEqual(moonLines(f), ["<col=ff3045>Your Blood Moon helm has fully degraded.</col>"]);
  assert.deepEqual(f.p.getBonusManager().getDefenceBonus(), [0, 0, 0, 0, 0], "the broken helm has no stats");
  handCast(f.p, target.p);
  combatTicks([f.p, target.p], 8);
  assert.equal(moonLines(f).length, 1, "a broken piece wears no further");

  const g = actor(t);
  for (const skill of [core.Skill.DEFENCE, core.Skill.STRENGTH, core.Skill.ATTACK]) g.p.getSkillManager().setMaxLevel(skill, 99).setCurrentLevel(skill, 99);
  g.p.getInventory().setItem(0, new core.Item(I.BLOOD_MOON_HELM_BROKEN_, 1));
  EquipPacketListener.equip(g.p, I.BLOOD_MOON_HELM_BROKEN_, 0, core.Inventory.INTERFACE_ID);
  assert.equal(worn(g.p, E.HEAD_SLOT)?.getId?.() ?? -1, -1);
  assert.equal(g.p.getInventory().getItems()[0].getId(), I.BLOOD_MOON_HELM_BROKEN_);
  assert.equal(g.messages.at(-1), "This Moon equipment is broken and must be repaired before you can wear it.");
});

test("Check counts a used piece's charges, carried and worn; an unsaved used piece has 2,999; 1 is singular", async (t) => {
  const f = actor(t);
  f.p.getInventory().setItem(0, piece(I.BLOOD_MOON_HELM_4, 2996));
  await f.c.dispatch([{ type: "inventory_action", slot: 0, itemId: I.BLOOD_MOON_HELM_4, widgetId: INVENTORY_WIDGET, option: "Check" }]);
  f.c.processTurnPackets();
  assert.equal(f.messages.at(-1), "Your Blood Moon helm has 2,996 charges remaining.");

  dress(f.p, [null, null, new core.Item(I.BLOOD_MOON_TASSETS_4, 1)]);
  let childId = 0;
  while (EquipPacketListener.resolveEquipmentSlot(EQUIPMENT_GROUP, childId) !== E.LEG_SLOT) assert.ok(++childId < 64);
  await f.c.dispatch([{ type: "widget_action", widgetId: (EQUIPMENT_GROUP << 16) | childId, groupId: EQUIPMENT_GROUP, childId, buttonNum: 2 }]);
  f.c.processTurnPackets();
  assert.equal(f.messages.at(-1), "Your Blood Moon tassets has 2,999 charges remaining.");

  // Ours: the singular at exactly one point.
  f.p.getInventory().setItem(1, piece(I.BLUE_MOON_HELM_4, 1));
  await f.c.dispatch([{ type: "inventory_action", slot: 1, itemId: I.BLUE_MOON_HELM_4, widgetId: INVENTORY_WIDGET, option: "Check" }]);
  f.c.processTurnPackets();
  assert.equal(f.messages.at(-1), "Your Blue Moon helm has 1 charge remaining.");
});

test("Bob repairs used and broken pieces at 500 coins a point; the stand shares the Barrows menu", async (t) => {
  const f = actor(t);
  for (const [slot, id] of [[0, I.BLOOD_MOON_HELM_4], [1, I.BLOOD_MOON_CHESTPLATE_4], [2, I.BLOOD_MOON_TASSETS_4]]) {
    f.p.getInventory().setItem(slot, piece(id, 2999));
  }
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 2000));
  const bob = core.NPC.create(core.NpcIdentifiers.BOB_15, new core.Location(LUMBRIDGE[0], LUMBRIDGE[1] + 1, 0));
  PM.emitNpcInteraction({ player: f.p, npc: bob, npcId: core.NpcIdentifiers.BOB_15, clickType: 4, handled: false });
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.p), { title: "What would you like to do?",
    options: ["Repair that item: 500 coins.", "Repair all items: 1,500 coins.", "Cancel."] });
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 2 }]);
  f.c.processTurnPackets();
  assert.deepEqual(f.p.getInventory().getItems().slice(0, 3).map((item) => item.getId()),
    [I.BLOOD_MOON_HELM, I.BLOOD_MOON_CHESTPLATE, I.BLOOD_MOON_TASSETS]);
  assert.equal(f.p.getInventory().getItems()[0].getMetaValue(Moon.META_KEY), undefined);
  assert.equal(f.p.getInventory().getAmount(I.COINS), 500);

  const g = actor(t);
  g.p.getInventory().setItem(0, new core.Item(I.BLUE_MOON_HELM_BROKEN_, 1));
  PM.emitNpcInteraction({ player: g.p, npc: bob, npcId: core.NpcIdentifiers.BOB_15, clickType: 4, handled: false });
  assert.equal(g.chains.length, 1);
  assert.equal(g.chains[0][0].getText(), "I'll need 1,500,000 coins to repair that.", "a broken piece is 3,000 points");

  // rsprox 2600 tick 224: a Barrows piece one point down and three Moon pieces, Smithing 99, the chestplate used.
  const h = actor(t);
  t.mock.method(House, "houseFor", () => ({}));
  h.p.getSkillManager().setMaxLevel(core.Skill.SMITHING, 99);
  h.p.getSkillManager().setCurrentLevel(core.Skill.SMITHING, 99);
  const hammers = new core.Item(I.TORAGS_HAMMERS, 1);
  Barrows.setDurability(hammers, 999);
  const chest = piece(I.BLOOD_MOON_CHESTPLATE_4, 2997);
  [hammers, piece(I.BLOOD_MOON_HELM_4, 2996), chest, piece(I.BLOOD_MOON_TASSETS_4, 2997)]
    .forEach((item, slot) => h.p.getInventory().setItem(slot, item));
  h.p.getInventory().setItem(5, new core.Item(I.COINS, 5000));
  const stand = { getId: () => core.ObjectIdentifiers.ARMOUR_REPAIR_STAND,
    getDefinition: () => core.ObjectDefinition.forId(core.ObjectIdentifiers.ARMOUR_REPAIR_STAND) };
  PM.emitItemOnObject({ player: h.p, object: stand, objectId: core.ObjectIdentifiers.ARMOUR_REPAIR_STAND, item: chest,
    itemId: chest.getId(), itemSlot: 2, interfaceType: INVENTORY_WIDGET, location: { x: 0, y: 0, z: 0 }, handled: false });
  assert.deepEqual(core.MultiChatboxPrompt.getPending(h.p).options,
    ["Repair that item: 758 coins.", "Repair all items: 2,577 coins.", "Cancel."]);
});

test("'that item' is the first damaged piece in the pack, whichever family it is (Ours)", async (t) => {
  const f = actor(t);
  f.p.getInventory().setItem(0, piece(I.BLOOD_MOON_HELM_4, 2999));
  const helm = new core.Item(I.DHAROKS_HELM, 1);
  Barrows.setDurability(helm, 990);
  f.p.getInventory().setItem(1, helm);
  f.p.getInventory().setItem(5, new core.Item(I.COINS, 2000));
  const bob = core.NPC.create(core.NpcIdentifiers.BOB_15, new core.Location(LUMBRIDGE[0], LUMBRIDGE[1] + 1, 0));
  PM.emitNpcInteraction({ player: f.p, npc: bob, npcId: core.NpcIdentifiers.BOB_15, clickType: 4, handled: false });
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.p).options,
    ["Repair that item: 500 coins.", "Repair all items: 1,100 coins.", "Cancel."]);
});

test("a loot-key kill puts the broken pieces in the killer's key and nothing on the floor", (t) => {
  const keys = require("../plugins/items/LootKeys.plugin");
  const killer = actor(t, 3100, 3600), victim = actor(t, 3100, 3600);
  keys.setLootKeysEnabled(killer.p, true);
  core.CombatFactory.skull(victim.p, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const used = piece(I.BLOOD_MOON_HELM_4, 2000);
  const fresh = new core.Item(I.BLOOD_MOON_TASSETS, 1);
  dress(victim.p, [used, null, fresh]);
  const floor = [];
  const register = core.ItemOnGroundManager.registerLocation;
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (owner, item, ...rest) => {
    floor.push(item.getId());
    return register.call(core.ItemOnGroundManager, owner, item, ...rest);
  });
  assert.deepEqual(PlayerDeathTask.dropItems(victim.p, killer.p, victim.p.getLocation()), [], "skulled: nothing kept");
  PM.emitPlayerDefeated(killer.p, victim.p);
  const key = killer.p.getInventory().getValidItems().find(keys.isLootKey);
  assert.ok(key, "the killer gets a loot key");
  assert.deepEqual(keys.keyItems(key).map(({ id }) => id).sort(), [I.BLOOD_MOON_HELM_BROKEN_, I.BLOOD_MOON_TASSETS_BROKEN_].sort());
  assert.deepEqual(floor, []);
});

test("a skulled death in the Wilderness with no player killer breaks nothing", (t) => {
  const victim = actor(t, 3100, 3600);
  core.CombatFactory.skull(victim.p, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const fresh = new core.Item(I.BLOOD_MOON_HELM, 1);
  const used = piece(I.BLOOD_MOON_CHESTPLATE_4, 2000);
  dress(victim.p, [fresh, used]);
  PlayerDeathTask.dropItems(victim.p, null, victim.p.getLocation());
  assert.deepEqual([fresh.getId(), used.getId()], [I.BLOOD_MOON_HELM, I.BLOOD_MOON_CHESTPLATE_4]);
});

/** The Items Kept on Death screen's last item snapshot (as ring-of-wealth-death.test.cjs reads it). */
function preview(t, player, { pvp = false, wilderness = false } = {}) {
  const sender = player.getPacketSender(), snapshots = [];
  const send = sender.sendInterfaceScript;
  t.mock.method(sender, "sendInterfaceScript", function (...args) {
    if (args[0] === 972) snapshots.push({ args: args[1], inventories: args[4] });
    return send.apply(this, args);
  });
  assert.equal(PM.emitInterfaceActionClick({ player, buttonId: (387 << 16) | 5, action: 0 }), true);
  for (const action of [...(pvp ? [2] : []), ...(wilderness ? [3] : [])]) {
    assert.equal(PM.emitInterfaceActionClick({ player, buttonId: (4 << 16) | 12, action }), true);
  }
  return snapshots.at(-1);
}

test("the Items Kept on Death Wilderness preview shows an unkept used piece lost, as the death breaks it", (t) => {
  const f = actor(t, 3100, 3600);
  f.p.setSkullTimer(1000);
  f.p.getInventory().setItem(0, piece(I.BLOOD_MOON_HELM_4, 2000));
  const { inventories } = preview(t, f.p, { pvp: true, wilderness: true });
  assert.deepEqual(inventories[584].slots.map(({ itemId }) => itemId), [I.BLOOD_MOON_HELM_4]);
  assert.deepEqual(inventories[468].slots.map(({ itemId }) => itemId), [1991], "lost, not kept (323)");
  // PvP outside the Wilderness: a player kill there breaks nothing, so the piece goes to the grave as untradeables do.
  const outside = preview(t, f.p, { pvp: true });
  assert.deepEqual(outside.inventories[468].slots.map(({ itemId }) => itemId), [367]);
});

test("a death that keeps everything (a developer's) breaks nothing, in the Wilderness too", (t) => {
  const killer = actor(t, 3100, 3600), victim = actor(t, 3100, 3600);
  victim.p.setRights(core.PlayerRights.DEVELOPER);
  core.CombatFactory.skull(victim.p, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  const used = piece(I.BLUE_MOON_HELM_4, 2000);
  const fresh = new core.Item(I.BLUE_MOON_TASSETS, 1);
  dress(victim.p, [used, null, fresh]);
  PlayerDeathTask.dropItems(victim.p, killer.p, victim.p.getLocation());
  assert.deepEqual([used.getId(), fresh.getId()], [I.BLUE_MOON_HELM_4, I.BLUE_MOON_TASSETS]);
});

test("a PvM death breaks nothing; a player kill in the Wilderness breaks the unkept new or used pieces", (t) => {
  const dressed = (p) => {
    const helm = piece(I.ECLIPSE_MOON_HELM_4, 2500);
    const chest = piece(I.ECLIPSE_MOON_CHESTPLATE_4, 2500);
    dress(p, [helm, chest]);
    p.getInventory().setItem(0, new core.Item(I.ARMADYL_GODSWORD, 1));
    p.getInventory().setItem(1, new core.Item(I.DRAGON_CLAWS, 1));
    return [helm, chest];
  };
  const victim = actor(t);
  const pieces = dressed(victim.p);
  PlayerDeathTask.dropItems(victim.p, null, victim.p.getLocation());
  for (const item of pieces) assert.equal(Moon.isUsed(item.getId()), true, "PvM: nothing breaks");

  const killer = actor(t, 3100, 3600);
  const victimInWild = actor(t, 3100, 3600);
  const lost = dressed(victimInWild.p);
  const kept = PlayerDeathTask.dropItems(victimInWild.p, killer.p, victimInWild.p.getLocation());
  assert.equal(lost.filter((item) => kept.includes(item)).length, 1, "three kept: the two weapons and one piece");
  for (const item of lost) {
    assert.equal(Moon.isBroken(item.getId()), !kept.includes(item), kept.includes(item) ? "kept as it is" : "lost broken");
  }

  // A new piece breaks too (Wiki: an undamaged item is subject to the degradeable items rule): five items, three kept.
  const newInWild = actor(t, 3100, 3600);
  const fresh = new core.Item(I.BLUE_MOON_TASSETS, 1);
  dressed(newInWild.p);
  newInWild.p.getEquipment().setItem(E.LEG_SLOT, fresh);
  newInWild.p.getInventory().setItem(2, new core.Item(I.TWISTED_BOW, 1));
  const keptNew = PlayerDeathTask.dropItems(newInWild.p, killer.p, newInWild.p.getLocation());
  assert.equal(keptNew.includes(fresh), false, "the new tassets are not kept");
  assert.equal(fresh.getId(), I.BLUE_MOON_TASSETS_BROKEN_);

  // A player kill outside the Wilderness breaks nothing.
  const outside = actor(t);
  const safe = dressed(outside.p);
  const fresh2 = new core.Item(I.BLUE_MOON_TASSETS, 1);
  outside.p.getEquipment().setItem(E.LEG_SLOT, fresh2);
  PlayerDeathTask.dropItems(outside.p, actor(t).p, outside.p.getLocation());
  for (const item of safe) assert.equal(Moon.isUsed(item.getId()), true, "Lumbridge: nothing breaks");
  assert.equal(fresh2.getId(), I.BLUE_MOON_TASSETS);
});

test("dropping a used piece warns and breaks it only once confirmed; a new piece drops whole", (t) => {
  const landed = [];
  t.mock.method(ItemOnGroundManager, "registers", (_p, item) => landed.push(item.getId()));
  const f = actor(t);
  f.p.getInventory().setItem(0, piece(I.BLOOD_MOON_HELM_4, 2000));
  DropItemPacketListener.drop(f.p, I.BLOOD_MOON_HELM_4, INVENTORY_WIDGET, 0);
  const [box, options] = f.chains.at(-1);
  assert.equal(box.getText(), Moon.DROP_WARNING_TEXT);
  assert.equal(options.getTitle(), "Blood Moon helm: Really drop it?");
  options.execute(2);
  assert.equal(f.p.getInventory().getItems()[0].getId(), I.BLOOD_MOON_HELM_4, "No keeps it whole");
  options.execute(1);
  // The valuable item warning may ask next; the piece is still whole until it lands.
  for (let i = 0; i < 3 && landed.length === 0; i++) f.chains.at(-1).at(-1).execute(1);
  assert.deepEqual(landed, [I.BLOOD_MOON_HELM_BROKEN_]);

  const g = actor(t);
  g.p.getInventory().setItem(0, new core.Item(I.BLOOD_MOON_HELM, 1));
  DropItemPacketListener.drop(g.p, I.BLOOD_MOON_HELM, INVENTORY_WIDGET, 0);
  for (let i = 0; i < 3 && landed.length === 1; i++) {
    const options = g.chains.at(-1)?.at(-1);
    assert.notEqual(options?.getTitle?.(), "Blood Moon helm: Really drop it?", "no break warning for a new piece");
    options?.execute(1);
  }
  assert.deepEqual(landed.slice(1), [I.BLOOD_MOON_HELM]);
});

test("the charges survive serialisation", () => {
  const item = piece(I.BLUE_MOON_CHESTPLATE_4, 1234);
  const saved = JSON.parse(JSON.stringify(item));
  assert.equal(Moon.charges(new core.Item(saved.id, saved.amount, saved.meta)), 1234);
});
