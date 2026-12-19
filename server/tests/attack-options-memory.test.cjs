// Run after `yarn build`: node --test tests/attack-options-memory.test.cjs
// The combat tab's attack options, as live: a weapon category keeps the style last chosen for it
// (Wiki, Combat Options: "Weapons that share a category (daggers, swords, bows etc.) will now remember
// the combat style that was used."), through a weapon switch and a relog, and the autocast spell set
// on a staff stays set when another weapon comes and the staff returns.
// Real engine: every plugin loaded, real Players, the save through PlayerSave.fromPlayer / applyToPlayer.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");
const { COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE } = require("../dist/game/content/combat/FightType");
const { Autocasting } = require("../dist/game/content/combat/magic/Autocasting");
const { CombatSpells } = require("../dist/game/content/combat/magic/CombatSpells");
const { FightStyle } = require("../dist/game/content/combat/FightStyle");
const Stash = require("../plugins/minigames/duelarena/Stash.DuelArena");

/** Varp 43, com_mode: the style slot the client shows, or 4 while a spell is autocast. */
const COM_MODE_VARP = 43;
/** Autocast set (275) and the autocast spell index (276). */
const AUTOCAST_SET_VARBIT = 275;

let core, I;
/** Whether the key is known before any save of this process: the login path restores only registered keys. */
let REGISTERED_AT_LOAD;
const STAFF = () => I.STAFF_OF_FIRE;
const BOW = () => I.SHORTBOW;
const SCIMITAR = () => I.IRON_SCIMITAR;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  REGISTERED_AT_LOAD = PlayerSave.persistentAttributeKeys.has(COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE);
});
after(() => PM.emitServerShutdown({}));

let next = 9930;

function newPlayer(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername(`attackopts${p.getIndex()}`);
  p.setRegistered(true);
  p.setNeedsPlacement(false);
  p.setAttribute("bot-skip-persistence", true);
  for (const skill of Object.values(core.Skill).filter((value) => typeof value?.getIndex === "function")) {
    p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  p.setLocation(new core.Location(3200, 3200, 0));
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  return p;
}

/** Equips an item the way a Wield/Wear click does, so resetWeapon and assign run. */
function equip(p, itemId) {
  const inventory = p.getInventory();
  const slot = inventory.getEmptySlot();
  assert.ok(slot >= 0, "a free inventory slot");
  inventory.setItem(slot, new core.Item(itemId, 1));
  EquipPacketListener.equip(p, itemId, slot, core.Inventory.INTERFACE_ID);
}

/** Equips a weapon, and checks it actually went on. */
function wield(p, itemId) {
  equip(p, itemId);
  assert.equal(p.getEquipment().getWeapon().getId(), itemId, `wielding ${itemId}`);
}

/** The style slot the client's com_mode is on. */
function shownSlot(p) {
  return p.getPacketSender().getVarp(COM_MODE_VARP);
}

/** The combat tab's category: the weapon interface's own id (staff 18, bow 3, slash sword 9). */
function categoryOf(itemId) {
  return core.ItemDefinition.forId(itemId).getWeaponInterface().getCategory();
}

function remembered(p) {
  return p.getAttribute(COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE);
}

test("each weapon category keeps its own style through a weapon switch", (t) => {
  const p = newPlayer(t);
  wield(p, SCIMITAR());
  assert.ok(WeaponInterfaceManager.changeCombatStyle(p, 3), "scimitar's block is slot 3");
  assert.equal(shownSlot(p), 3);

  wield(p, BOW());
  assert.equal(shownSlot(p), 0, "a category never chosen starts on its first style");
  assert.ok(WeaponInterfaceManager.changeCombatStyle(p, 3), "the bow's longrange is slot 3");

  wield(p, STAFF());
  assert.ok(WeaponInterfaceManager.changeCombatStyle(p, 1), "the staff's pound is slot 1");

  wield(p, SCIMITAR());
  assert.equal(shownSlot(p), 3, "the scimitar's block comes back");
  wield(p, BOW());
  assert.equal(shownSlot(p), 3, "the bow's longrange comes back");
  wield(p, STAFF());
  assert.equal(shownSlot(p), 1, "the staff's pound comes back");
});

test("the categories' styles come back at login", (t) => {
  const p = newPlayer(t);
  wield(p, SCIMITAR());
  WeaponInterfaceManager.changeCombatStyle(p, 3);
  wield(p, BOW());
  WeaponInterfaceManager.changeCombatStyle(p, 3);
  wield(p, STAFF());
  WeaponInterfaceManager.changeCombatStyle(p, 1);
  assert.deepEqual(remembered(p), {
    [categoryOf(SCIMITAR())]: 3, [categoryOf(BOW())]: 3, [categoryOf(STAFF())]: 1,
  }, "each category holds its own style");

  const saved = PlayerSave.fromPlayer(p);
  const relogged = newPlayer(t);
  saved.applyToPlayer(relogged);
  relogged.onLogin();

  assert.equal(relogged.getEquipment().getWeapon().getId(), STAFF());
  assert.equal(shownSlot(relogged), 1, "the staff logs in on its pound");
  wield(relogged, SCIMITAR());
  assert.equal(shownSlot(relogged), 3, "and the scimitar on its block");
  wield(relogged, BOW());
  assert.equal(shownSlot(relogged), 3, "and the bow on its longrange");
});

test("an autocast set on a staff survives a switch to a bow and back", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  Autocasting.setAutocast(p, CombatSpells.FIRE_WAVE.getSpell());
  assert.equal(Autocasting.isActive(p), true);
  assert.equal(p.getPacketSender().getVarbit(AUTOCAST_SET_VARBIT), 1);
  assert.equal(shownSlot(p), 4, "com_mode 4 while a spell is autocast");

  wield(p, BOW());
  assert.equal(Autocasting.isActive(p), false, "the bow casts nothing");
  assert.equal(p.getPacketSender().getVarbit(AUTOCAST_SET_VARBIT), 0);
  assert.equal(shownSlot(p), 0, "the bow's own style");

  wield(p, STAFF());
  assert.equal(p.getCombat().getAutocastSpell(), CombatSpells.FIRE_WAVE.getSpell(),
    "the staff still has its spell");
  assert.equal(Autocasting.isActive(p), true);
  assert.equal(p.getPacketSender().getVarbit(AUTOCAST_SET_VARBIT), 1);
  assert.equal(shownSlot(p), 4);
});

test("taking the staff off keeps the spell for when it comes back", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  Autocasting.setAutocast(p, CombatSpells.FIRE_WAVE.getSpell());
  assert.equal(EquipPacketListener.unequip(p, core.Equipment.WEAPON_SLOT), true);
  assert.equal(p.getCombat().getAutocastSpell(), CombatSpells.FIRE_WAVE.getSpell());
  wield(p, STAFF());
  assert.equal(Autocasting.isActive(p), true);
});

test("the autocast set on a staff comes back at login", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  Autocasting.setAutocast(p, CombatSpells.FIRE_WAVE.getSpell());

  const relogged = newPlayer(t);
  PlayerSave.fromPlayer(p).applyToPlayer(relogged);
  relogged.onLogin();
  assert.equal(relogged.getCombat().getAutocastSpell(), CombatSpells.FIRE_WAVE.getSpell());
  assert.equal(Autocasting.isActive(relogged), true);
  assert.equal(relogged.getPacketSender().getVarbit(AUTOCAST_SET_VARBIT), 1);
});

// Two departures from live that this change leaves open. The suite stays green while they are, and each becomes a
// plain test once its fix lands.

// Wiki (Autocast): "The autocast setting is remembered, unless you equip a staff that cannot autocast the
// chosen spell"; the 21 February 2019 update adds "Magical weapons which share the same spell selections will
// now remember previously chosen spells for autocasting". So the staff that could cast the spell keeps its
// choice while another staff is wielded. One recording of the scenario settles it.
test("a staff that cannot autocast the chosen spell keeps the first staff's choice", { todo: true }, (t) => {
  const p = newPlayer(t);
  p.setSpellbook(core.MagicSpellbook.ANCIENT);
  wield(p, I.MASTER_WAND);
  Autocasting.setAutocast(p, CombatSpells.ICE_BARRAGE.getSpell());
  assert.equal(Autocasting.isActive(p), true);

  wield(p, STAFF());
  assert.equal(Autocasting.isActive(p), false, "the staff of fire casts no Ancient Magicks");

  wield(p, I.MASTER_WAND);
  assert.equal(p.getCombat().getAutocastSpell(), CombatSpells.ICE_BARRAGE.getSpell(),
    "the master wand remembers Ice Barrage");
  assert.equal(Autocasting.isActive(p), true);
});

// Wiki (Autocast): the other exception is equipping a staff "within 12 seconds after attacking a player in a
// PVP area" - a weapon switch there, with no fight running, leaves the setting alone.
test("a weapon switch in the Wilderness leaves an autocast alone", { todo: true }, (t) => {
  const p = newPlayer(t);
  p.setLocation(new core.Location(3100, 3550, 0)); // level 20 Wilderness
  wield(p, STAFF());
  Autocasting.setAutocast(p, CombatSpells.FIRE_WAVE.getSpell());
  assert.equal(Autocasting.isActive(p), true);

  wield(p, BOW());
  assert.equal(p.getPacketSender().getVarbit(AUTOCAST_SET_VARBIT), 0, "the bow shows no autocast");

  wield(p, STAFF());
  assert.equal(Autocasting.isActive(p), true, "the staff still autocasts Fire Wave");
  assert.equal(p.getPacketSender().getVarbit(AUTOCAST_SET_VARBIT), 1);
});

// The key used to be registered by persistAttribute(), which only runs while a save is written: a server that had
// not saved anything since it started did not know the key, applyToPlayer's loop over the registered keys skipped it,
// and every category but the one worn at logout started on its first style (through assign()'s fallback to the legacy
// fightType field). It is now registered with the class, so the first login of a fresh process restores the map.
test("every category's style survives the first login after a server start", (t) => {
  assert.equal(REGISTERED_AT_LOAD, true, "registered before any save runs");

  const p = newPlayer(t);
  wield(p, BOW());
  WeaponInterfaceManager.changeCombatStyle(p, 3); // longrange, and not the weapon worn at logout
  wield(p, STAFF());
  WeaponInterfaceManager.changeCombatStyle(p, 1); // pound
  const saved = PlayerSave.fromPlayer(p);
  const memory = { [categoryOf(BOW())]: 3, [categoryOf(STAFF())]: 1 };
  assert.deepEqual(saved.attributes[COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE], memory, "the save carries both");

  const relogged = newPlayer(t);
  saved.applyToPlayer(relogged);
  relogged.onLogin();
  assert.equal(shownSlot(relogged), 1, "the worn staff keeps its pound");
  wield(relogged, BOW());
  assert.equal(shownSlot(relogged), 3, "and the bow its longrange");
  assert.deepEqual(PlayerSave.fromPlayer(relogged).attributes[COMBAT_STYLE_BY_CATEGORY_ATTRIBUTE], memory,
    "the next save keeps both");
});

// A revision 242 capture of the Inferno: rapid picked on the blowpipe, then rapid on the bow, and the staff's Ice
// Barrage was gone when the staff came back (the Kodai at the end of the run showed its melee style and Ice Barrage
// was re-set by hand). changeCombatStyle() calls Autocasting.clearForStyle() whatever the wielded weapon is; a style
// click with a bow in hand must leave the staff's setting alone (Wiki, Autocast: the setting is remembered through
// any weapon that is not a staff that cannot cast it).
test("a style click on a bow leaves the staff's autocast alone", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  Autocasting.setAutocast(p, CombatSpells.FIRE_WAVE.getSpell());
  wield(p, BOW());
  assert.ok(WeaponInterfaceManager.changeCombatStyle(p, 1), "the bow's rapid is slot 1");
  wield(p, STAFF());
  assert.equal(Autocasting.isActive(p), true, "the staff still autocasts Fire Wave");
});

// The same capture: every gear change writes com_mode 0 (the staff's melee style) and then 4 (autocast), up to four
// times over for one equip. All the writes of a tick reach the client in order, so it is told the staff is on Pound
// before it is told about the spell. Live keeps com_mode on 4 while a spell is autocast.
test("a gear change sends only the autocast, never the staff's melee style", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  Autocasting.setAutocast(p, CombatSpells.FIRE_WAVE.getSpell());
  const sender = p.getPacketSender();
  const sendConfig = sender.sendConfig.bind(sender);
  const writes = [];
  sender.sendConfig = (id, value) => {
    if (id === COM_MODE_VARP) writes.push(value);
    return sendConfig(id, value);
  };
  t.after(() => { sender.sendConfig = sendConfig; });
  equip(p, I.ANCESTRAL_ROBE_TOP);
  assert.deepEqual(writes.filter((value) => value !== 4), [], `com_mode writes: ${writes.join(",")}`);
  assert.equal(shownSlot(p), 4, "the tab still shows the spell");
});

// The shield button (593:23) picks the defensive variant, the plain one (593:28) the normal one; the variant belongs
// to the setting, so it comes back with the staff. It is also what pays Defence XP: a magic hit's skills are the
// fight style's (PendingHit.getSkills), and only the defensive style splits Magic and Defence.
test("a defensive autocast comes back defensive", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  assert.ok(Autocasting.handleWidgetAction(p, 593, 23), "the shield button opens the selector");
  assert.ok(Autocasting.handleWidgetAction(p, 201, 1, 16), "Fire Wave from the standard list");
  assert.equal(Autocasting.isActive(p), true);
  assert.equal(p.getPacketSender().getVarbit(2668), 1, "autocast_defmode is on");
  assert.equal(p.getFightType().getStyle(), FightStyle.DEFENSIVE, "casting defensively");

  wield(p, BOW());
  wield(p, STAFF());
  assert.equal(Autocasting.isActive(p), true, "the spell is back");
  assert.equal(p.getPacketSender().getVarbit(2668), 1, "still defensive");
  assert.equal(p.getFightType().getStyle(), FightStyle.DEFENSIVE, "and the hit pays Defence XP");
});

test("a defensive autocast comes back defensive at login", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  assert.ok(Autocasting.handleWidgetAction(p, 593, 23));
  assert.ok(Autocasting.handleWidgetAction(p, 201, 1, 16));
  assert.equal(PlayerSave.fromPlayer(p).autocastDefensive, true, "the save carries the variant");

  const relogged = newPlayer(t);
  PlayerSave.fromPlayer(p).applyToPlayer(relogged);
  relogged.onLogin();
  assert.equal(Autocasting.isActive(relogged), true);
  assert.equal(relogged.getPacketSender().getVarbit(2668), 1, "still defensive");
  assert.equal(relogged.getFightType().getStyle(), FightStyle.DEFENSIVE);
});

// A style click that stops autocasting ends the setting whole: the variant was chosen with the spell, so neither
// outlives it, and a staff picked up afterwards starts on its category's melee style.
test("a style click that stops autocasting forgets the variant too", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  assert.ok(Autocasting.handleWidgetAction(p, 593, 23), "the shield button opens the selector");
  assert.ok(Autocasting.handleWidgetAction(p, 201, 1, 16));
  assert.equal(p.getCombat().isAutocastDefensive(), true);

  assert.ok(WeaponInterfaceManager.changeCombatStyle(p, 1), "the staff's own style stops the autocast");
  const saved = PlayerSave.fromPlayer(p);
  assert.equal(Autocasting.isActive(p), false);
  assert.equal(p.getCombat().isAutocastDefensive(), false, "nothing casts defensively any more");
  assert.equal(saved.autocastSpellId, -1, "no spell");
  assert.equal(saved.autocastDefensive, false, "and no variant beside it");
});

// The Emir's Arena puts the player's own character aside for a fight (Stash.DuelArena): the autocast goes with it,
// variant included, or the staff comes back out casting normally. A save taken mid-fight writes the stashed
// character, so it carries the player's own variant rather than the arena's.
test("a duel stash puts the spell aside with its variant", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  assert.ok(Autocasting.handleWidgetAction(p, 593, 23));
  assert.ok(Autocasting.handleWidgetAction(p, 201, 1, 16));

  assert.equal(Stash.save(p), true, "the fight starts and the character is put aside");
  const stash = Stash.stashed(p);
  assert.equal(stash.autocast?.spellId?.(), CombatSpells.FIRE_WAVE.getSpell().spellId());
  assert.equal(stash.autocastDefensive, true, "the variant goes with the spell");

  // The fight's own state: the arena's gear is on and nothing autocasts.
  Autocasting.setAutocast(p, null);
  const midFight = PlayerSave.fromPlayer(p);
  assert.equal(midFight.autocastSpellId, CombatSpells.FIRE_WAVE.getSpell().spellId(),
    "the mid-fight save keeps the player's own spell");
  assert.equal(midFight.autocastDefensive, true, "and the player's own variant");

  assert.equal(Stash.restore(p), true, "the fight ends");
  assert.equal(Autocasting.isActive(p), true, "the spell is back");
  assert.equal(p.getCombat().isAutocastDefensive(), true, "casting defensively again");
});

// The spell is cleared on Combat directly by the LMS and Emir's Arena loadouts, which never go through
// Autocasting: the variant has to go with it there too, or a save holds a defensive setting with no spell and the
// next setting (a PvP preset) starts out defensive unasked.
test("a spell cleared on Combat takes the variant with it", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  assert.ok(Autocasting.handleWidgetAction(p, 593, 23));
  assert.ok(Autocasting.handleWidgetAction(p, 201, 1, 16));
  assert.equal(p.getCombat().isAutocastDefensive(), true);

  p.getCombat().setAutocastSpell(null); // Loadouts.LastManStanding / Stash.DuelArena clear it here
  assert.equal(p.getCombat().isAutocastDefensive(), false, "the variant goes with the spell");
  const saved = PlayerSave.fromPlayer(p);
  assert.equal(saved.autocastSpellId, -1, "no spell");
  assert.equal(saved.autocastDefensive, false, "and no variant beside it");

  // Nothing claims defensive casting until a shield-button pick asks for it.
  Autocasting.setAutocast(p, CombatSpells.FIRE_WAVE.getSpell());
  assert.equal(p.getPacketSender().getVarbit(2668), 0, "the tab does not show defensive casting");
});

// The variant is the button that opened the selector, not the weapon's current style: an item equipped between the
// two rewrites that style to the setting's own variant (WeaponInterfaceManager.assign), so reading it back at the
// pick would take the variant the player is replacing.
test("the button that opened the selector decides the variant", (t) => {
  const p = newPlayer(t);
  wield(p, STAFF());
  assert.ok(Autocasting.handleWidgetAction(p, 593, 23), "the shield button opens the selector");
  assert.ok(Autocasting.handleWidgetAction(p, 201, 1, 16));
  assert.equal(p.getCombat().isAutocastDefensive(), true);

  assert.ok(Autocasting.handleWidgetAction(p, 593, 28), "the plain button opens the selector");
  equip(p, I.ANCESTRAL_ROBE_TOP); // an equip between the button and the pick
  assert.ok(Autocasting.handleWidgetAction(p, 201, 1, 16));
  assert.equal(p.getCombat().isAutocastDefensive(), false, "normal casting, as the plain button asked");
  assert.equal(p.getPacketSender().getVarbit(2668), 0);
  assert.equal(p.getFightType().getStyle(), FightStyle.AGGRESSIVE, "and the hit pays Magic alone");

  assert.ok(Autocasting.handleWidgetAction(p, 593, 23));
  equip(p, I.ANCESTRAL_ROBE_BOTTOM);
  assert.ok(Autocasting.handleWidgetAction(p, 201, 1, 16));
  assert.equal(p.getCombat().isAutocastDefensive(), true, "defensive casting, as the shield button asked");
  assert.equal(p.getPacketSender().getVarbit(2668), 1);
  assert.equal(p.getFightType().getStyle(), FightStyle.DEFENSIVE, "and the hit pays Defence XP");
});

// A pick that lands after the staff left the weapon slot casts nothing, so it must not put the weapon that is there
// now on the button's style: nothing sends com_mode for it, and the tab still shows the category's own slot, which is
// what the hit's skills have to follow.
test("a pick after the staff left leaves the weapon on the style its tab shows", (t) => {
  const p = newPlayer(t);
  wield(p, SCIMITAR());
  assert.ok(WeaponInterfaceManager.changeCombatStyle(p, 0), "the scimitar's chop is slot 0");
  wield(p, STAFF());
  assert.ok(Autocasting.handleWidgetAction(p, 593, 28), "the plain button opens the selector");
  wield(p, SCIMITAR()); // the staff is gone before the pick lands
  assert.ok(Autocasting.handleWidgetAction(p, 201, 1, 16));
  assert.equal(Autocasting.isActive(p), false, "a scimitar casts nothing");
  assert.equal(p.getFightType().getChildId(), shownSlot(p), "the style is the one the tab shows");

  const q = newPlayer(t);
  wield(q, STAFF());
  assert.ok(Autocasting.handleWidgetAction(q, 593, 23), "the shield button opens the selector");
  assert.equal(EquipPacketListener.unequip(q, core.Equipment.WEAPON_SLOT), true);
  assert.ok(Autocasting.handleWidgetAction(q, 201, 1, 16));
  assert.equal(Autocasting.isActive(q), false, "there is no staff");
  assert.equal(q.getFightType().getChildId(), shownSlot(q), "and the unarmed tab keeps its own slot");
});
