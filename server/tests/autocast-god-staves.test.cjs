// Run after `yarn build`: node --test tests/autocast-god-staves.test.cjs
// The bladed staves open their own autocast list (cache autocast_spellpos: sotd, staff_of_light, staff_of_balance) with
// varp 664 = the staff (live sends 11791 for the Staff of the Dead, rsprox_transcripts/228/02283.txt, 234/00820.txt), and
// enum_1986's god slots are 19 Claws of Guthix, 20 Flames of Zamorak, 52 Saradomin Strike (47 is Iban Blast). A Staff of
// the Dead choosing slot 20 casts Flames (rsprox_transcripts/235/03344.txt). The Blue Moon spear autocasts Ancient Magicks
// (Wiki). Real Players through the selector clicks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Autocasting } = require("../dist/game/content/combat/magic/Autocasting");
const { WeaponInterfaceManager } = require("../dist/game/content/combat/WeaponInterfaceManager");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
});

function wielding(t, weaponId, spellbook = core.MagicSpellbook.NORMAL) {
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket: () => true, write: () => true });
  p.setUsername("godstaff");
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  p.setSpellbook(spellbook);
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weaponId, 1));
  WeaponInterfaceManager.assign(p);
  const varps = [];
  const sendConfig = p.getPacketSender().sendConfig.bind(p.getPacketSender());
  t.mock.method(p.getPacketSender(), "sendConfig", (id, value) => { varps.push([id, value]); return sendConfig(id, value); });
  return { p, list: () => varps.filter(([id]) => id === 664).at(-1)?.[1] };
}

function choose(p, slot) {
  Autocasting.handleWidgetAction(p, 593, 23);
  Autocasting.handleWidgetAction(p, 201, 1, slot);
  return p.getCombat().getAutocastSpell();
}

test("each bladed staff opens its own list and autocasts its god spell from its slot", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  for (const [staff, list, slot, spell] of [
    [I.STAFF_OF_THE_DEAD, I.STAFF_OF_THE_DEAD, 20, S.FLAMES_OF_ZAMORAK],
    [I.TOXIC_STAFF_OF_THE_DEAD, I.STAFF_OF_THE_DEAD, 20, S.FLAMES_OF_ZAMORAK],
    [I.TOXIC_STAFF_DEADMAN_, I.STAFF_OF_THE_DEAD, 20, S.FLAMES_OF_ZAMORAK],
    [I.TOXIC_STAFF_UNCHARGED__3, I.STAFF_OF_THE_DEAD, 20, S.FLAMES_OF_ZAMORAK],
    [I.STAFF_OF_LIGHT, I.STAFF_OF_LIGHT, 52, S.SARADOMIN_STRIKE],
    [I.STAFF_OF_BALANCE, I.STAFF_OF_BALANCE, 19, S.CLAWS_OF_GUTHIX],
  ]) {
    const f = wielding(t, staff);
    assert.equal(choose(f.p, slot), spell, `${staff} slot ${slot}`);
    assert.equal(f.list(), list, `${staff} varp 664`);
  }
});

test("another god's slot is refused, and slot 19 is Claws, not Iban Blast", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  assert.equal(choose(wielding(t, I.STAFF_OF_THE_DEAD).p, 52), null, "the SotD can't pick Saradomin Strike");
  assert.equal(choose(wielding(t, I.STAFF_OF_LIGHT).p, 19), null);
  assert.equal(Autocasting.autocastSpell(19), S.CLAWS_OF_GUTHIX);
  assert.equal(Autocasting.autocastSpell(47), S.IBAN_BLAST);
  assert.equal(choose(wielding(t, I.IBANS_STAFF).p, 47), S.IBAN_BLAST);
});

test("the Blue Moon spear autocasts Ancient Magicks", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  for (const spear of [I.BLUE_MOON_SPEAR, 29849]) {
    const f = wielding(t, spear, core.MagicSpellbook.ANCIENT);
    assert.equal(choose(f.p, 31), S.SMOKE_RUSH, `${spear}`);
  }
});

// Wiki (Autocast, Accursed sceptre (a), Thammaron's sceptre (a), Dragon hunter wand): the (a) sceptres "can remove the
// ether and still autocast", so their (au) versions too.
test("the autocasting sceptres and the Dragon hunter wand autocast Ancient Magicks and the standard book", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells, B = core.MagicSpellbook;
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  for (const weapon of [I.THAMMARONS_SCEPTRE_A_, I.THAMMARONS_SCEPTRE_AU_, I.ACCURSED_SCEPTRE_A_, I.ACCURSED_SCEPTRE_AU_, I.DRAGON_HUNTER_WAND]) {
    const f = wielding(t, weapon, B.ANCIENT), lines = [];
    t.mock.method(f.p, "sendMessage", (line) => lines.push(line));
    assert.equal(choose(f.p, 46), S.ICE_BARRAGE, `${weapon}`);
    assert.equal(f.list(), I.ANCIENT_STAFF, `${weapon} opens the Ancient list`);
    assert.deepEqual(lines, []);
    assert.equal(Autocasting.isActive(f.p), true);
    assert.equal(CombatFactory.getMethod(f.p), CombatFactory.MAGIC_COMBAT, `${weapon} attacks with it`);
    assert.equal(choose(wielding(t, weapon).p, 16), S.FIRE_WAVE, `${weapon} on the standard book`);
  }
  // The versions that cast their own spell open no list, and a pick sent anyway is not autocast.
  for (const weapon of [I.THAMMARONS_SCEPTRE, I.ACCURSED_SCEPTRE]) {
    const f = wielding(t, weapon, B.ANCIENT);
    t.mock.method(f.p, "sendMessage", () => {});
    choose(f.p, 46);
    assert.equal(f.list(), undefined, `${weapon} opens no list`);
    assert.equal(Autocasting.isActive(f.p), false, `${weapon}`);
  }
});

test("a bladed staff's autocast god spell can be cast with it (Wiki), and a plain god staff can't autocast one", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  const runes = (p) => { for (const id of [554, 556, 565]) p.getInventory().add(new core.Item(id, 100), false); };
  for (const [staff, slot, spell] of [
    [I.STAFF_OF_THE_DEAD, 20, S.FLAMES_OF_ZAMORAK],
    [I.TOXIC_STAFF_OF_THE_DEAD, 20, S.FLAMES_OF_ZAMORAK],
    [I.TOXIC_STAFF_DEADMAN_, 20, S.FLAMES_OF_ZAMORAK],
    [I.TOXIC_STAFF_UNCHARGED__3, 20, S.FLAMES_OF_ZAMORAK],
    [12902, 20, S.FLAMES_OF_ZAMORAK],
    [I.STAFF_OF_LIGHT, 52, S.SARADOMIN_STRIKE],
    [I.STAFF_OF_BALANCE, 19, S.CLAWS_OF_GUTHIX],
  ]) {
    const { p } = wielding(t, staff);
    runes(p);
    assert.equal(choose(p, slot), spell, `${staff} slot ${slot}`);
    assert.equal(p.getCombat().getAutocastSpell().canCast(p, false), true, `${staff} casts its god spell`);
  }
  for (const sceptre of [I.THAMMARONS_SCEPTRE_A_, I.ACCURSED_SCEPTRE_A_, I.THAMMARONS_SCEPTRE_AU_, I.ACCURSED_SCEPTRE_AU_, I.ZAMORAK_STAFF]) {
    const { p } = wielding(t, sceptre);
    runes(p);
    assert.equal(S.FLAMES_OF_ZAMORAK.canCast(p, false), true, `${sceptre} casts Flames of Zamorak`);
  }
  const { p: wrong } = wielding(t, I.STAFF_OF_LIGHT);
  runes(wrong);
  assert.equal(S.FLAMES_OF_ZAMORAK.canCast(wrong, false), false, "the Staff of Light can't cast Flames");
  for (const [staff, slot] of [[I.ZAMORAK_STAFF, 20], [I.SARADOMIN_STAFF, 52], [I.GUTHIX_STAFF, 19]]) {
    assert.equal(choose(wielding(t, staff).p, slot), null, `the plain ${staff} has no god slot`);
  }
});

// Wiki (Claws of Guthix, Void knight mace): the mace casts and autocasts Claws of Guthix; the cache's
// autocast_spellpos gives pest_void_knight_mace its own list (17 Crumble Undead, 19 Claws, waves, surges).
test("the void knight mace opens its own list, autocasts Claws of Guthix and meets its staff requirement", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  const f = wielding(t, I.VOID_KNIGHT_MACE);
  assert.equal(choose(f.p, 19), S.CLAWS_OF_GUTHIX);
  assert.equal(f.list(), I.VOID_KNIGHT_MACE, "varp 664");
  assert.equal(choose(wielding(t, I.VOID_KNIGHT_MACE).p, 17), S.CRUMBLE_UNDEAD);
  assert.equal(choose(wielding(t, I.VOID_KNIGHT_MACE).p, 20), null, "no Flames of Zamorak");
  assert.ok(f.p.getEquipment().containsAllItem(S.CLAWS_OF_GUTHIX.equipmentRequired(f.p)), "it can cast Claws");
});

// rsprox_transcripts/234/03297.txt tick 212 (Lunar), 234/00843.txt tick 465 (Ancient book, a bladed staff);
// none of the 53 recordings that open the selector sends a line (e.g. 236/03914.txt).
test("the selector's recorded refusals, and no line when it opens", (t) => {
  const I = core.ItemIdentifiers, B = core.MagicSpellbook;
  const said = (f) => { const lines = []; t.mock.method(f.p, "sendMessage", (m) => lines.push(m)); return lines; };
  const ancient = wielding(t, I.STAFF_OF_THE_DEAD, B.ANCIENT), ancientLines = said(ancient);
  Autocasting.handleWidgetAction(ancient.p, 593, 23);
  assert.deepEqual(ancientLines, ["You cannot autocast Ancient Magicks with that."]);
  const lunar = wielding(t, I.STAFF_OF_THE_DEAD, B.LUNAR), lunarLines = said(lunar);
  Autocasting.handleWidgetAction(lunar.p, 593, 23);
  assert.deepEqual(lunarLines, ["You cannot autocast Lunar Magicks."]);
  const normal = wielding(t, I.STAFF_OF_THE_DEAD), normalLines = said(normal);
  Autocasting.handleWidgetAction(normal.p, 593, 23);
  assert.equal(normal.list(), I.STAFF_OF_THE_DEAD, "the selector opened");
  assert.deepEqual(normalLines, []);
});

// The variants of the staves with their own lists: Iban's staff (o) and (u) (o) (Wiki: the (o) autocasts the standard
// book "including Iban Blast"), the Void knight mace (l), Thammaron's/accursed sceptre (a) and (au) (cache autocast_spellpos
// wild_cave_*_recol: the standard list and Flames; live sends 664 = 27679, rsprox_transcripts/232/03126.txt) and Last
// Man Standing's br_sotd, a copy of the Staff of the Dead.
test("staff variants open their own list and autocast and cast its special spell", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  const common = require("../plugins/minigames/lms/Common.LastManStanding");
  common.init({ core });
  require("../plugins/minigames/lms/Items.LastManStanding").registerAliases();
  const runes = (p) => { for (const id of [554, 556, 560, 565]) p.getInventory().add(new core.Item(id, 100), false); };
  for (const [staff, list, slot, spell] of [
    [I.IBANS_STAFF_O_, I.IBANS_STAFF, 47, S.IBAN_BLAST],
    [I.IBANS_STAFF_U_O_, I.IBANS_STAFF, 47, S.IBAN_BLAST],
    [I.VOID_KNIGHT_MACE_L_, I.VOID_KNIGHT_MACE, 19, S.CLAWS_OF_GUTHIX],
    [I.THAMMARONS_SCEPTRE_A_, I.THAMMARONS_SCEPTRE_A_, 20, S.FLAMES_OF_ZAMORAK],
    [I.ACCURSED_SCEPTRE_A_, I.ACCURSED_SCEPTRE_A_, 20, S.FLAMES_OF_ZAMORAK],
    [I.THAMMARONS_SCEPTRE_AU_, I.THAMMARONS_SCEPTRE_AU_, 20, S.FLAMES_OF_ZAMORAK],
    [I.ACCURSED_SCEPTRE_AU_, I.ACCURSED_SCEPTRE_AU_, 20, S.FLAMES_OF_ZAMORAK],
    [core.CacheDefinitions.getObjId("br_sotd"), I.STAFF_OF_THE_DEAD, 20, S.FLAMES_OF_ZAMORAK],
  ]) {
    const f = wielding(t, staff);
    runes(f.p);
    assert.equal(choose(f.p, slot), spell, `${staff} slot ${slot}`);
    assert.equal(f.list(), list, `${staff} varp 664`);
    assert.equal(f.p.getCombat().getAutocastSpell().canCast(f.p, false), true, `${staff} casts it`);
  }
});

// rsprox_transcripts/234/00821.txt tick 1323: wielding an Ancient staff restores Water Wave on it (autocast_set 1).
test("the Ancient staff and its Last Man Standing copy autocast standard spells too (Wiki: Autocast)", (t) => {
  require("../plugins/minigames/lms/Common.LastManStanding").init({ core });
  require("../plugins/minigames/lms/Items.LastManStanding").registerAliases();
  for (const staff of [core.ItemIdentifiers.ANCIENT_STAFF, core.CacheDefinitions.getObjId("br_ancient_staff")]) {
    const f = wielding(t, staff);
    assert.equal(choose(f.p, 16), core.CombatSpells.FIRE_WAVE, `${staff}`);
    assert.equal(f.list(), -1, `${staff} varp 664`);
  }
});
// rsprox_transcripts/234/00843.txt tick 465: Water Wave autocast on a bladed staff, then the defensive autocast
// button on the Ancient book: the refusal line, autocast_set, autocast_defmode and autocast_spell go to 0, and
// com_mode returns to the style chosen before autocasting (4 -> 3 -> 1; also 237/01108.txt tick 6692).
test("the Ancient refusal turns an existing autocast off and restores the earlier style", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  const f = wielding(t, I.STAFF_OF_THE_DEAD);
  assert.equal(WeaponInterfaceManager.changeCombatStyle(f.p, 1), true);
  Autocasting.handleWidgetAction(f.p, 593, 23);
  Autocasting.handleWidgetAction(f.p, 201, 1, 14);
  assert.equal(f.p.getCombat().getAutocastSpell(), S.WATER_WAVE);
  const comMode = () => f.p.getPacketSender().getVarp(43);
  assert.equal(comMode(), 4);
  // rsprox_transcripts/231/00390.txt: autocast_spell_obj holds the spell's obj (enum_1986), -1 when cleared.
  const spellObj = () => f.p.getPacketSender().getVarp(core.CacheDefinitions.getVarpId("autocast_spell_obj"));
  assert.equal(spellObj(), core.CacheDefinitions.getObjId("65_water_wave"));
  const messages = [], varbits = [];
  t.mock.method(f.p, "sendMessage", (line) => messages.push(line));
  const sendVarbit = f.p.getPacketSender().sendVarbit.bind(f.p.getPacketSender());
  t.mock.method(f.p.getPacketSender(), "sendVarbit", (id, value) => { varbits.push([id, value]); return sendVarbit(id, value); });
  f.p.setSpellbook(core.MagicSpellbook.ANCIENT);
  Autocasting.handleWidgetAction(f.p, 593, 23);
  assert.deepEqual(messages, ["You cannot autocast Ancient Magicks with that."]);
  assert.equal(f.p.getCombat().getAutocastSpell(), null);
  assert.deepEqual(varbits.slice(0, 3), [[275, 0], [276, 0], [2668, 0]]);
  assert.ok(varbits.every(([, value]) => value === 0), "only clears");
  assert.equal(comMode(), 1, "com_mode back to the earlier style");
  assert.equal(spellObj(), -1, "autocast_spell_obj cleared");
  assert.equal(f.p.getFightType().getChildId(), 1, "the server fight type too");
});

test("a refusal with no autocast set sends no autocast varbits", (t) => {
  const f = wielding(t, core.ItemIdentifiers.STAFF_OF_THE_DEAD, core.MagicSpellbook.ANCIENT);
  const varbits = [];
  t.mock.method(f.p, "sendMessage", () => {});
  t.mock.method(f.p.getPacketSender(), "sendVarbit", (id, value) => { varbits.push([id, value]); return f.p.getPacketSender(); });
  Autocasting.handleWidgetAction(f.p, 593, 28);
  assert.deepEqual(varbits, []);
});

// Cache scripts 243 (autocast_spellpos) and 4512/its Ancient and Arceuus forms: each selector list places only its own
// slots, so a click on any other slot (a modified client) sets nothing.
test("a selector click outside the weapon's list sets no autocast", (t) => {
  const I = core.ItemIdentifiers, B = core.MagicSpellbook;
  for (const [weapon, book, slot] of [
    [I.STAFF_OF_FIRE, B.NORMAL, 17], // Crumble Undead: not in the standard list
    [I.STAFF_OF_FIRE, B.NORMAL, 18], // Magic Dart
    [I.SLAYERS_STAFF, B.NORMAL, 1], // Wind Strike: the slayer's staff lists waves, surges, Crumble Undead and Magic Dart
    [I.VOID_KNIGHT_MACE, B.NORMAL, 18],
    [I.STAFF_OF_FIRE, B.NORMAL, 31], // an Ancient slot on the standard book
    [I.STAFF_OF_FIRE, B.NORMAL, 53], // an Arceuus slot
  ]) {
    assert.equal(choose(wielding(t, weapon, book).p, slot), null, `${weapon} book ${book} slot ${slot}`);
  }
  assert.equal(choose(wielding(t, I.SLAYERS_STAFF).p, 17), core.CombatSpells.CRUMBLE_UNDEAD);
  assert.equal(choose(wielding(t, I.SLAYERS_STAFF).p, 18), core.CombatSpells.MAGIC_DART);
  assert.equal(choose(wielding(t, I.STAFF_OF_FIRE).p, 16), core.CombatSpells.FIRE_WAVE);
});

// A forged autocast click on the Ancient book with a standard staff: the selector refuses to open, and a slot click
// for a standard spell must not set it either (the list for the Ancient book is the Ancient one).
test("a forged standard slot on the Ancient book sets no autocast", (t) => {
  const I = core.ItemIdentifiers;
  for (const weapon of [I.STAFF_OF_FIRE, I.STAFF_OF_THE_DEAD]) {
    const f = wielding(t, weapon, core.MagicSpellbook.ANCIENT);
    t.mock.method(f.p, "sendMessage", () => {});
    Autocasting.handleWidgetAction(f.p, 201, 1, 16);
    assert.equal(f.p.getCombat().getAutocastSpell(), null, `${weapon}`);
  }
});

test("the corrupted volatile staff picks Ice Barrage (Wiki: Corrupted Volatile Nightmare staff)", (t) => {
  const f = wielding(t, 29602, core.MagicSpellbook.ANCIENT);
  assert.equal(choose(f.p, 46), core.CombatSpells.ICE_BARRAGE);
  assert.equal(f.list(), core.ItemIdentifiers.ANCIENT_STAFF, "varp 664");
});

test("a skull sceptre (i) autocasts only Crumble Undead on the standard book, the plain one nothing there", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells, B = core.MagicSpellbook;
  const imbued = wielding(t, I.SKULL_SCEPTRE_I_);
  assert.equal(choose(imbued.p, 16), null, "Fire Wave");
  assert.equal(choose(imbued.p, 17), S.CRUMBLE_UNDEAD);
  assert.equal(imbued.list(), I.SKULL_SCEPTRE_I_);
  const plain = wielding(t, I.SKULL_SCEPTRE);
  const messages = [];
  t.mock.method(plain.p, "sendMessage", (line) => messages.push(line));
  assert.equal(choose(plain.p, 1), null);
  assert.equal(plain.list(), undefined);
  assert.deepEqual(messages, ["You cannot autocast standard spells with that."]);
  for (const sceptre of [I.SKULL_SCEPTRE, I.SKULL_SCEPTRE_I_]) {
    assert.equal(choose(wielding(t, sceptre, B.ARCEUUS).p, 56), S.GHOSTLY_GRASP, `${sceptre}`);
  }
});

test("Echo Ahrim's staff autocasts Arceuus spells", (t) => {
  assert.equal(choose(wielding(t, 30568, core.MagicSpellbook.ARCEUUS).p, 56), core.CombatSpells.GHOSTLY_GRASP);
});

const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
const { Inventory } = require("../dist/game/model/container/impl/Inventory");

/** Autocasts `slot` from `first` through the selector, then wields `second` from the pack. */
function switched(t, first, second, slot, book = core.MagicSpellbook.NORMAL) {
  const { p } = wielding(t, first, book);
  assert.ok(choose(p, slot), `${first} picks slot ${slot}`);
  p.getInventory().setItem(0, new core.Item(second, 1));
  EquipPacketListener.equip(p, second, 0, Inventory.INTERFACE_ID);
  assert.equal(p.getEquipment().getWeapon().getId(), second);
  return p;
}

test("a staff whose list lacks the chosen spell drops it and keeps its own style (Wiki: Autocast)", (t) => {
  const I = core.ItemIdentifiers;
  for (const [label, first, second, slot, book] of [
    ["Fire Strike to a Slayer's staff", I.STAFF_OF_AIR, I.SLAYERS_STAFF, 4],
    ["Iban Blast to a staff of air", I.IBANS_STAFF, I.STAFF_OF_AIR, 47],
    ["Crumble Undead to a staff of air", I.SLAYERS_STAFF, I.STAFF_OF_AIR, 17],
    ["Ice Barrage to a Staff of the Dead", I.ANCIENT_STAFF, I.STAFF_OF_THE_DEAD, 46, core.MagicSpellbook.ANCIENT],
  ]) {
    const p = switched(t, first, second, slot, book);
    assert.equal(p.getCombat().getAutocastSpell(), null, label);
    assert.equal(p.getPacketSender().getVarp(43), p.getFightType().getChildId(), `${label}: com_mode is the new weapon's style`);
  }
});

test("a spell both lists hold carries over", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  assert.equal(switched(t, I.SLAYERS_STAFF, I.STAFF_OF_THE_DEAD, 17).getCombat().getAutocastSpell(), S.CRUMBLE_UNDEAD);
  assert.equal(switched(t, I.THAMMARONS_SCEPTRE_A_, I.ACCURSED_SCEPTRE_A_, 20).getCombat().getAutocastSpell(), S.FLAMES_OF_ZAMORAK);
  assert.equal(switched(t, I.STAFF_OF_AIR, I.ANCIENT_STAFF, 16).getCombat().getAutocastSpell(), S.FIRE_WAVE);
});

test("a saved spell the staff's list lacks is dropped at login, with the staff on its own style", (t) => {
  const { p } = wielding(t, core.ItemIdentifiers.SLAYERS_STAFF);
  p.getCombat().setAutocastSpell(core.CombatSpells.FIRE_STRIKE);
  p.onLogin();
  assert.equal(p.getCombat().getAutocastSpell(), null);
  assert.equal(p.getPacketSender().getVarp(43), p.getFightType().getChildId());
});

// rsprox_transcripts/235/03344.txt ticks 5678 and 5691: Flames of Zamorak stays autocast on a Saradomin staff until it
// is tried; the line then turns it off and com_mode goes back to the weapon's style.
test("a god spell stays over a switch and login, and goes off when the cast is refused", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  for (const [label, second] of [["a Saradomin staff", I.SARADOMIN_STAFF], ["a Zamorak staff", I.ZAMORAK_STAFF], ["a staff of air", I.STAFF_OF_AIR]]) {
    const p = switched(t, I.STAFF_OF_THE_DEAD, second, 20);
    assert.equal(p.getCombat().getAutocastSpell(), S.FLAMES_OF_ZAMORAK, `${label}: kept at the switch`);
    assert.equal(p.getPacketSender().getVarp(43), 4, `${label}: com_mode`);
    p.onLogin();
    assert.equal(p.getCombat().getAutocastSpell(), S.FLAMES_OF_ZAMORAK, `${label}: kept at login`);
  }

  const p = switched(t, I.STAFF_OF_THE_DEAD, I.SARADOMIN_STAFF, 20);
  for (const id of [554, 556, 565]) p.getInventory().add(new core.Item(id, 100), false);
  const messages = [];
  t.mock.method(p, "sendMessage", (line) => messages.push(line));
  assert.equal(p.getCombat().getAutocastSpell().canCast(p, false), false);
  assert.deepEqual(messages, ["You must be wielding the Staff of Zamorak, Staff of the Dead, Thammaron's Sceptre, or the Accursed Sceptre to cast this spell."]);
  assert.equal(p.getCombat().getAutocastSpell(), null, "autocast off");
  assert.equal(p.getPacketSender().getVarp(43), p.getFightType().getChildId(), "com_mode back to the style");
});

test("the refused autocast goes back to the style the staff had before (rsprox 235/03344: com_mode 4 -> 1)", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  const { p } = wielding(t, I.SARADOMIN_STAFF);
  assert.equal(WeaponInterfaceManager.changeCombatStyle(p, 1), true);
  for (const id of [I.STAFF_OF_THE_DEAD, I.SARADOMIN_STAFF]) {
    p.getInventory().setItem(0, new core.Item(id, 1));
    EquipPacketListener.equip(p, id, 0, Inventory.INTERFACE_ID);
    if (id === I.STAFF_OF_THE_DEAD) assert.equal(choose(p, 20), S.FLAMES_OF_ZAMORAK);
  }
  assert.equal(p.getPacketSender().getVarp(43), 4);
  t.mock.method(p, "sendMessage", () => {});
  for (const rune of [554, 556, 565]) p.getInventory().add(new core.Item(rune, 100), false);
  assert.equal(S.FLAMES_OF_ZAMORAK.canCast(p, false), false);
  assert.equal(p.getPacketSender().getVarp(43), 1);
  assert.equal(p.getFightType().getChildId(), 1);
});
test("a refused manual cast of another god spell leaves the autocast on", (t) => {
  const I = core.ItemIdentifiers, S = core.CombatSpells;
  const { p } = wielding(t, I.STAFF_OF_THE_DEAD);
  for (const id of [554, 556, 565]) p.getInventory().add(new core.Item(id, 100), false);
  assert.equal(choose(p, 20), S.FLAMES_OF_ZAMORAK);
  t.mock.method(p, "sendMessage", () => {});
  assert.equal(S.SARADOMIN_STRIKE.canCast(p, false), false);
  assert.equal(p.getCombat().getAutocastSpell(), S.FLAMES_OF_ZAMORAK);
});