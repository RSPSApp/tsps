// Run after `yarn build`: node --test tests/weapon-data.test.cjs
// Every weapon in the cache has a weapon type (scripts/sync-weapon-types.ts), attack speed comes
// from the cache, and a weapon's own attack animation (attackAnim) beats its type's.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { WeaponInterfaces } = require("../dist/game/content/combat/WeaponInterfaces");
const { WeaponProfiles } = require("../dist/game/content/combat/WeaponProfile");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");

const DEFINITIONS = path.resolve(__dirname, "../data/definitions");
const rows = JSON.parse(fs.readFileSync(path.join(DEFINITIONS, "item-gameplay.json"), "utf8"));
const styles = JSON.parse(fs.readFileSync(path.join(DEFINITIONS, "item-combat-styles.json"), "utf8"));
const WEAPON_SLOT = 3;

/** Weapons left without a type on purpose (docs/weapon-data.md). */
const UNTYPED = new Map([
  [494, "Broken axe"], [496, "Broken axe"], [498, "Broken axe"], [500, "Broken axe"],
  [502, "Broken axe"], [504, "Broken axe"], [506, "Broken axe"], [6741, "Broken axe"],
  [10029, "Teasing stick: no Wiki combat style"],
  [30320, "Arrav's axe: quest item, no Wiki combat style"],
]);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
});

function cacheWeapons() {
  const weapons = [];
  for (let id = 0; id < CacheDefinitions.getCounts().items; id++) {
    const item = CacheDefinitions.getItem(id);
    if (!item?.name || item.name.toLowerCase() === "null" || item.wearPos !== WEAPON_SLOT) continue;
    if (item.noteTemplate !== -1 || item.placeholderTemplate !== -1) continue;
    if (item.params?.get(ItemDefinition.ATTACK_SPEED_PARAM) === undefined) continue;
    weapons.push(item);
  }
  return weapons;
}

function wielding(itemId, weaponInterface, fightType = null) {
  const items = [];
  items[Equipment.WEAPON_SLOT] = { getId: () => itemId, getDefinition: () => ItemDefinition.forId(itemId) };
  return { getEquipment: () => ({ getItems: () => items }), getWeapon: () => weaponInterface, getFightType: () => fightType };
}

test("every weapon in the cache has a weapon type, on a row the loader reads", () => {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const missing = [];
  for (const item of cacheWeapons()) {
    if (UNTYPED.has(item.id)) continue;
    const row = byId.get(item.id);
    if (!row || row.name !== item.name || !styles.weaponInterfaces[row.weaponInterface]) missing.push(`${item.name} (${item.id})`);
  }
  assert.deepEqual(missing, [], "run yarn sync:weapon-types");
});

test("every weapon type is a cache weapon category with its styles", () => {
  for (const [name, weapon] of Object.entries(styles.weaponInterfaces)) {
    assert.ok(weapon.fightTypes.length > 0, name);
    for (const key of weapon.fightTypes) assert.ok(styles.fightTypes[key], `${name}: ${key}`);
  }
  assert.equal(styles.weaponInterfaces.ELDER_MAUL.category, styles.weaponInterfaces.WARHAMMER.category, "the Elder maul is blunt");
});

test("a copy of a weapon has its original's type and stance", () => {
  // Granite maul 24225 (a copy) was a warhammer on the human stance, like no Granite maul.
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const id of [24225, 24227, 20557]) {
    assert.equal(byId.get(id).weaponInterface, "GRANITE_MAUL", `${id}`);
    assert.equal(byId.get(id).standAnim, byId.get(4153).standAnim, `${id} stance`);
  }
});

test("a weapon with no same-name relative still gets a two-handed gait", () => {
  // Reported in game: wielding a Gilded 2h sword or a Hill giant club left the player idling,
  // walking and running bare-handed. The server sends these into the appearance packet
  // (net/PlayerSession.ts), so a bare-hand row is what the client shows with a two-hander worn.
  const gait = (row) => ["blockAnim", "standAnim", "walkAnim", "runAnim"].map((field) => row[field]);
  const byId = new Map(rows.map((row) => [row.id, row]));
  // A reskin: the cache gives it the rune 2h sword's own model, so it moves like it.
  assert.deepEqual(gait(ItemDefinition.forId(20155)), gait(byId.get(1319)), "Gilded 2h sword, like the Rune 2h sword");
  // The club has no relative to copy: the blunt two-handers (Tzhaar-ket-om) carry the Dharok
  // two-handed gait, and the warhammer family, which wears in one hand, keeps the bare-handed one.
  // RSProx rev 227+ shows 2065/2064/824 for the Hill giant club (rev 223 still had the staff pose).
  assert.deepEqual(gait(ItemDefinition.forId(20756)), [1666, 2065, 2064, 824], "Hill giant club, like the Tzhaar-ket-om");
  assert.notDeepEqual(gait(ItemDefinition.forId(20756)), gait(byId.get(1347)), "... not like a warhammer");
  assert.deepEqual(gait(byId.get(1347)), [424, 808, 819, 824], "a one-handed warhammer keeps the bare-hand gait");
});

test("held-weapon stances are the game's own families", () => {
  const byId = new Map(rows.map((row) => [row.id, row]));
  // RSProx rev 239 captures: the appearance packet's ready/walk/run with each weapon worn.
  const expected = [
    [1381, [813, 1205, 1210], "staff ready, halberd gait"],
    [9185, [4591, 4226, 4228], "crossbow ready/walk/run"],
    [1311, [2561, 2562, 2563], "two-handed sword ready/walk/run"],
    [3194, [813, 1205, 1210], "halberd ready, halberd gait"],
    [1249, [813, 1205, 1210], "spear ready, halberd gait"],
    [4153, [1662, 1663, 1664], "granite maul ready/walk/run"],
    [6528, [2065, 2064, 11466], "Tzhaar-ket-om uses the Dharok two-handed gait"],
    [12926, [813, 1205, 1210], "blowpipe ready, halberd gait"],
    [13263, [1652, 3293, 2847], "abyssal bludgeon ready/walk/run"],
    [21006, [813, 1205, 1210], "staff ready, halberd gait"],
    [23626, [813, 1205, 1210], "copy: staff ready, halberd gait"],
  ];
  for (const [id, want, label] of expected) {
    const row = byId.get(id);
    assert.deepEqual([row.standAnim, row.walkAnim, row.runAnim], want, `${row.name}: ${label}`);
  }
  // 8980 is human_spellcast_degrim, not a weapon stance; the old export had it on every spear.
  assert.deepEqual(rows.filter((row) => row.standAnim === 8980).map((row) => row.name), []);
});

test("a clan vexillum uses the two-handed vexillum gait, and the noted copy does not", () => {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const gait = (row) => [row.standAnim, row.walkAnim, row.runAnim, row.standTurnAnim, row.turn180Anim, row.turn90CWAnim, row.turn90CCWAnim, row.blockAnim];
  // Cache seqs dh_vex_ready/walk/run and the Kourend protester NPCs that hold the same two-handed vexillum:
  // idle 9018, walk 9017, walk back 9017, walk left 9021, walk right 9020. No dedicated turn seq, so stand turn is ready.
  const vexillum = [9018, 9017, 9019, 9018, 9017, 9021, 9020, 1429];
  for (const id of [25721, 25723, 25724, 25725, 25726, 25727, 25728, 25729]) {
    assert.deepEqual(gait(byId.get(id)), vexillum, `${id} vexillum gait`);
  }
  assert.deepEqual(gait(byId.get(4037)), [1421, 1422, 1427, 1426, 1423, 1424, 1425, 1429], "Castle Wars banners keep the banner gait");
  assert.deepEqual(gait(byId.get(25722)), [808, 819, 824, 823, 820, 821, 821, 424], "noted vexillum keeps the human gait");
});

function appearanceAnims(payload) {
  let i = 0;
  const u16 = () => {
    const value = (payload[i] << 8) | payload[i + 1];
    i += 2;
    return value;
  };
  i += 3; // gender, skull, prayer
  for (let copy = 0; copy < 2; copy++) {
    for (let slot = 0; slot < 12; slot++) {
      if (payload[i] === 0) i += 1;
      else i += 2;
    }
  }
  i += 5; // colours
  return Array.from({ length: 7 }, u16);
}

test("a watcher is sent the worn vexillum gait, including the stored turns", () => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { Item } = require("../dist/game/model/Item");
  const { Location } = require("../dist/game/model/Location");
  const { PlayerSession, createPlayerSyncState } = (() => {
    const session = require("../dist/net/PlayerSession");
    const protocol = require("../dist/net/protocol/ClientProtocol");
    return { PlayerSession: session.PlayerSession, createPlayerSyncState: protocol.createPlayerSyncState };
  })();
  const observerSession = new PlayerSession(null);
  const watcher = new Player(observerSession, new Location(3200, 3200, 0));
  watcher.setIndex(1);
  observerSession.setPlayer(watcher);
  observerSession.playerSyncState = createPlayerSyncState(1, { x: 3200, y: 3200, level: 0 });
  const wear = (id) => {
    const actor = new Player(null, new Location(3201, 3200, 0));
    actor.setIndex(2);
    actor.setUsername("vexholder");
    if (id) actor.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(id, 1));
    actor.resetUpdating();
    return appearanceAnims(observerSession.createPlayerView(actor, true).appearance);
  };
  // Packet order: stand, stand turn, walk, walk back, walk left, walk right, run.
  assert.deepEqual(wear(25721), [9018, 9018, 9017, 9017, 9021, 9020, 9019], "clan vexillum");
  assert.deepEqual(wear(4037), [1421, 1426, 1422, 1423, 1424, 1425, 1427], "Castle Wars banner");
  assert.deepEqual(wear(0), [808, 823, 819, 820, 821, 822, 824], "unarmed");
});

test("issue #795: worn Barrows weapons block as recorded, degraded or not", () => {
  // RSProx: the sequences players played while the appearance packet showed each weapon worn.
  const expected = [
    [[4755, 4982, 4983, 4984, 4985, 27189], 2063, "barrow_guthan_defend"],
    [[4726, 4910, 4911, 4912, 4913], 430, "human_spear_block"],
    [[4718, 4886, 4887, 4888, 4889, 25516], 424, "human_unarmedblock"],
  ];
  for (const [ids, want, label] of expected)
    for (const id of ids) {
      const item = ItemDefinition.forId(id);
      assert.equal(item.getBlockAnim(), want, `${item.getName()} (${id}): ${label}`);
    }
  // The degraded flails also walked like a rubber chicken and ran with an ice giant's attack.
  for (const id of [4982, 4983, 4984, 4985]) {
    const item = ItemDefinition.forId(id);
    assert.deepEqual([item.standAnim, item.walkAnim, item.runAnim], [2061, 2060, 824], `${item.getName()} stance`);
  }
});

test("attack speed is the cache's for the item, ahead of its weapon type's", () => {
  // Scythe of Vitur: 5 (cache and Wiki), not the scythe type's 4; the plain Scythe: 7.
  assert.equal(WeaponProfiles.attackSpeed(wielding(22325, WeaponInterfaces.SCYTHE), 4), 5);
  assert.equal(WeaponProfiles.attackSpeed(wielding(1419, WeaponInterfaces.SCYTHE), 4), 7);
  assert.equal(WeaponProfiles.attackSpeed(wielding(-1, WeaponInterfaces.UNARMED), 4), 4, "unarmed keeps the fallback");
});

test("a weapon's own attack animation beats its type's", () => {
  const scythe = rows.find((row) => row.id === 22325);
  assert.equal(scythe.attackAnim, 8056, "scythe_of_vitur_attack");
  assert.equal(WeaponProfiles.attackAnimation(wielding(22325, WeaponInterfaces.SCYTHE), 414), 8056);
  assert.equal(WeaponProfiles.attackAnimation(wielding(1419, WeaponInterfaces.SCYTHE), 414), 414, "no attackAnim: the style's");
  // Soulreaper axe: ancient_axe_slash for slash styles, ancient_axe_crush for crush.
  const { FightType } = require("../dist/game/content/combat/FightType");
  assert.equal(WeaponProfiles.attackAnimation(wielding(28338, WeaponInterfaces.BATTLEAXE, FightType.BATTLEAXE_HACK), 395), 10171);
  assert.equal(WeaponProfiles.attackAnimation(wielding(28338, WeaponInterfaces.BATTLEAXE, FightType.BATTLEAXE_SMASH), 401), 10172);
});

test("the Dragon hunter lance and the hastae swing one-handed in each style (#12000)", () => {
  // Dragon hunter lance: human_dhunter_lance_attack / _slash / _crush, the cache's own set for it.
  // Hastae: human_dspear_stab, human_scythe_sweep and human_stafforb_pummel, as RuneLite plugins record them in the live game.
  const { FightType } = require("../dist/game/content/combat/FightType");
  const styleKeys = ["SPEAR_LUNGE", "SPEAR_SWIPE", "SPEAR_POUND", "SPEAR_BLOCK"];
  const swings = (id) => styleKeys.map((key) =>
    WeaponProfiles.attackAnimation(wielding(id, WeaponInterfaces.SPEAR, FightType[key]), FightType[key].getAnimation()));
  assert.deepEqual(swings(22978), [8288, 8289, 8290, 8288], "Dragon hunter lance");
  const hastae = rows.filter((row) => / hasta(\(|$)/.test(row.name) && row.weaponInterface === "SPEAR");
  assert.equal(hastae.length, 37);
  for (const { id, name } of hastae) assert.deepEqual(swings(id), [381, 440, 419, 381], `${name} (${id})`);
  // The two-handed spears keep their type's swings.
  for (const id of [1249, 11824]) assert.deepEqual(swings(id), [2080, 2081, 2082, 2080], `${id}`);
});

test("the Tzhaar-ket-om swings the maul animation on every style", () => {
  // RSProx 1102 (revision 237, Leagues VI) attacks with 2661 at ticks 19930 and 20038 while
  // wearing 6528 (ready 2065, walk 2064, run 11466). The WARHAMMER type alone would give its
  // one-handed 401. The item keeps the type's Wiki styles and overrides only the swing; the
  // ornamented (t) copy follows the plain maul.
  const { FightType } = require("../dist/game/content/combat/FightType");
  const ketOmStyles = [FightType.WARHAMMER_POUND, FightType.WARHAMMER_PUMMEL, FightType.WARHAMMER_BLOCK];
  for (const id of [6528, 23235]) {
    assert.equal(rows.find((row) => row.id === id).attackAnim, 2661, `${id} attackAnim`);
    for (const style of ketOmStyles) {
      assert.equal(
        WeaponProfiles.attackAnimation(wielding(id, WeaponInterfaces.WARHAMMER, style), style.getAnimation()),
        2661,
        `${id} style ${style.getChildId()}`,
      );
    }
  }
  assert.equal(styles.fightTypes.WARHAMMER_POUND.animation, 401, "an ordinary warhammer keeps the warhammer swing");
});

test("the Bone mace swings barrow_guthan_crush on every style", () => {
  // Local RSProx capture 20261220T070125 (revision 243, Scurrius): 2062 on all 32 swings, in all four styles.
  const { FightType } = require("../dist/game/content/combat/FightType");
  for (const style of [FightType.MACE_POUND, FightType.MACE_PUMMEL, FightType.MACE_SPIKE, FightType.MACE_BLOCK]) {
    assert.equal(WeaponProfiles.attackAnimation(wielding(28792, WeaponInterfaces.MACE, style), style.getAnimation()), 2062);
  }
});

test("crossbows, ballistas and chinchompas use the cache's separate animation against NPCs", () => {
  const { FightType } = require("../dist/game/content/combat/FightType");
  const rune = wielding(9185, WeaponInterfaces.CROSSBOW, FightType.CROSSBOW_RAPID);
  assert.equal(WeaponProfiles.attackAnimation(rune, 4230, false), 4230, "xbows_human_fire_and_reload on players");
  assert.equal(WeaponProfiles.attackAnimation(rune, 4230, true), 7552, "..._pvn on NPCs");
  assert.equal(FightType.BALLISTA_RAPID.getAnimationAgainst(true), 7555);
  assert.equal(FightType.CHINCHOMPA_SHORT_FUSE.getAnimationAgainst(false), 2779);
  assert.equal(FightType.CHINCHOMPA_SHORT_FUSE.getAnimationAgainst(true), 7618);
  assert.equal(FightType.DAGGER_STAB.getAnimation(), 386, "human_sword_stab, not a mace's spike");
});

test("one arrow drawn on a bow, two on the dark bow (the cache's launch graphics)", () => {
  const { Ammunition } = require("../dist/game/content/combat/ranged/RangedData");
  // dragon_arrow_launch, as live OSRS sends with the twisted bow; double_dragon_arrow_launch.
  assert.equal(Ammunition.DRAGON_ARROW.getStartGraphic().getId(), 1116);
  assert.equal(Ammunition.DRAGON_ARROW.getDoubleStartGraphic().getId(), 1111);
  assert.equal(Ammunition.RUNE_ARROW.getDoubleStartGraphic().getId(), 1109, "double_rune_arrow_launch");
  assert.equal(WeaponProfiles.get(wielding(11235, WeaponInterfaces.DARK_BOW)).doubleStartGraphic, true);
  assert.notEqual(WeaponProfiles.get(wielding(20997, WeaponInterfaces.SHORTBOW))?.doubleStartGraphic, true, "the twisted bow");
});

test("issue #461: scimitars stab on Lunge, and the Colossal blade has the giant weapon stance", () => {
  // Seen in game: Lunge is human_sword_stab (386), as the swords' stab, not the slash.
  assert.equal(styles.fightTypes.SCIMITAR_LUNGE.animation, 386);
  assert.equal(styles.fightTypes.SCIMITAR_LUNGE.attackType, "STAB");
  const blade = rows.find((row) => row.id === 27021);
  // human_weapon_giant01_ready / _walk / _run, released with the blade (Giants' Foundry).
  assert.deepEqual([blade.standAnim, blade.walkAnim, blade.runAnim], [9460, 9461, 9459]);
});

test("Tumeken's shadow is held two-handed, all four variants", () => {
  // The wiki's equipped image holds the staff in both hands; the cache's TOA_SOT_READY
  // sits with its cast anims (TOA_SOT_CAST_A/B). RSProx shows the shadow walking and
  // running with the Zamorakian spear's gait (1703/1707), not the staff's.
  for (const id of [27275, 27277, 28547, 28549]) {
    const shadow = rows.find((row) => row.id === id);
    assert.equal(shadow.standAnim, 9494, `${id} toa_sot_ready`);
    assert.equal(shadow.walkAnim, 1703, `${id} walk`);
    assert.equal(shadow.runAnim, 1707, `${id} run`);
    assert.equal(ItemDefinition.forId(id).isDoubleHanded(), true, `${id} two-handed`);
  }
});

test("a weapon is two-handed when the cache also wears it in the shield slot", () => {
  for (let id = 0; id < CacheDefinitions.getCounts().items; id++) {
    const cached = CacheDefinitions.getItem(id);
    if (cached.wearPos !== WEAPON_SLOT) continue;
    assert.equal(ItemDefinition.forId(id).isDoubleHanded(), cached.wearPos2 === Equipment.SHIELD_SLOT, `${id} ${cached.name}`);
  }
  // Reported in-game: the Soulreaper axe and a Noxious halberd were worn with an Avernic defender.
  for (const id of [25484, 28338, 33335, 29796, 33178]) {
    assert.equal(ItemDefinition.forId(id).isDoubleHanded(), true, `${id} ${ItemDefinition.forId(id).getName()}`);
  }
  // The Keris partisans are one-handed (Wiki), though the old export had them two-handed.
  for (const id of [27287, 27291, 22322]) {
    assert.equal(ItemDefinition.forId(id).isDoubleHanded(), false, `${id} ${ItemDefinition.forId(id).getName()}`);
  }
});

// The combat tab draws each style's icon from cache dbtable 78's fourth column. Those ids are
// sprites, not animations, but the partisan, banner and polestaff rows had them copied into
// `animation`: a Keris partisan attacked with rat_attack (240), a mjolnir with
// skeleton_trans_block (266). See docs/audits/weapons.md.
const COMBAT_STYLE_ICON_IDS = new Set([128, 233, 234, 235, 236, 237, 238, 239, 240, 241, 242, 243, 244, 245, 246,
  247, 248, 249, 250, 251, 252, 253, 254, 255, 256, 258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270,
  271, 272, 273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291]);

test("no weapon type attacks with a combat-tab icon id", () => {
  for (const [name, weapon] of Object.entries(styles.weaponInterfaces)) {
    for (const key of weapon.fightTypes) {
      const animation = styles.fightTypes[key].animation;
      assert.ok(!COMBAT_STYLE_ICON_IDS.has(animation),
        `${name}.${key}: ${animation} is a style icon, not an animation`);
    }
  }
});

test("the audited weapon families animate with their own family", () => {
  // The Keris partisan's live animations: Stab, Lunge and Block 381, Pound 419.
  assert.deepEqual(styles.weaponInterfaces.PARTISAN.fightTypes.map((key) => styles.fightTypes[key].animation),
    [381, 381, 419, 381], "human_spear_lunge / human_spear_pound (rsprox_transcripts/227/01757.txt, 227/01788.txt, 227/01864.txt)");
  // The banners' own animations, human_banner_spike 1428 and human_banner_block 1429.
  assert.deepEqual(styles.weaponInterfaces.BANNER.fightTypes.map((key) => styles.fightTypes[key].animation),
    [1428, 1428, 1428, 1429]);
  // The abyssal bludgeon's abyssal_bludgeon_crush, not the godsword's smash.
  assert.deepEqual(styles.weaponInterfaces.ABYSSAL_BLUDGEON.fightTypes.map((key) => styles.fightTypes[key].animation),
    [3298, 3298, 3298]);
  // Claws play 393 on every normal attack (rsprox_transcripts/237/04008.txt, 235/03327.txt, 227/01839.txt, 227/01845.txt).
  assert.deepEqual(styles.weaponInterfaces.CLAWS.fightTypes.map((key) => styles.fightTypes[key].animation),
    [393, 393, 393, 393]);
  // The plain scythe (the Scythe of Vitur carries its own 8056): human_scythe_sweep.
  assert.deepEqual(styles.weaponInterfaces.SCYTHE.fightTypes.map((key) => styles.fightTypes[key].animation),
    [440, 440, 440, 440]);
  // The polestaff family has no animation of its own: the blunt pound, as the mace and warhammer.
  assert.deepEqual(styles.weaponInterfaces.POLESTAFF.fightTypes.map((key) => styles.fightTypes[key].animation),
    [401, 401, 401]);
});

test("the Dragon cane, partisans and salamanders play their recorded animations (#794)", () => {
  // rsprox 1854: a player holding the Dragon cane attacks twice with human_axe_chop 393.
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { Item } = require("../dist/game/model/Item");
  for (const style of WeaponInterfaces.POLESTAFF.getFightType()) {
    assert.equal(WeaponProfiles.attackAnimation(wielding(12373, WeaponInterfaces.POLESTAFF, style), style.getAnimation()), 393);
    assert.equal(WeaponProfiles.attackAnimation(wielding(6760, WeaponInterfaces.POLESTAFF, style), style.getAnimation()), 401,
      "no recording of another polestaff: the type's");
  }
  const blocks = (id) => {
    const player = new Player(null);
    player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(id, 1));
    return player.getBlockAnim();
  };
  // human_dspear_block: rsprox 1757, 1852 (25979), 1864 (25981, 27291), 1788, 1845 (27287).
  for (const id of [25979, 25981, 27287, 27291, 30891]) assert.equal(blocks(id), 383, `partisan ${id}`);
  // human_sword_def: rsprox 1607 (10147), 105513 (10149).
  for (const id of [10146, 10147, 10148, 10149, 28834]) assert.equal(blocks(id), 388, `salamander ${id}`);
});

test("gem machetes swing at the cache's 4 ticks, and the twisted bow at its 6", () => {
  // The machete/sickle/cane override put the gem machetes a tick slow (5) against the cache and
  // the Wiki (both 4); the twisted bow's override was 5 against the cache and the Wiki (both 6).
  for (const id of [6313, 6315, 6317]) {
    assert.equal(WeaponProfiles.attackSpeed(wielding(id, WeaponInterfaces.SCIMITAR), 4), 4, `${id}`);
  }
  assert.equal(WeaponProfiles.attackSpeed(wielding(20997, WeaponInterfaces.SHORTBOW), 4), 6);
});

test("the mjolnirs attack at the Wiki's 6 ticks, the one approved per-item override of the cache's 5", () => {
  // Wiki (Guthix, Saradomin and Zamorak mjolnir, Combat Styles): 6 ticks. The cache's param 14 says 5.
  for (const id of [6760, 6762, 6764]) {
    assert.equal(ItemDefinition.forId(id).getAttackSpeed(), 5, `${id}: the cache's speed`);
    assert.equal(WeaponProfiles.attackSpeed(wielding(id, WeaponInterfaces.POLESTAFF), 4), 6, `${id}`);
  }
  // A real Player's combat speed (Player.getBaseAttackSpeed, what melee waits between swings).
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { Item } = require("../dist/game/model/Item");
  const player = new Player(null);
  player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(6760, 1));
  player.setWeapon(WeaponInterfaces.POLESTAFF);
  assert.equal(player.getBaseAttackSpeed(), 6);
});

test("the reported weapon families use their primary/cache-sourced holding stances for every wearable variant", () => {
  const nightmareReady = CacheDefinitions.getSeqId("human_nightmare_staff_ready");
  const kistenReady = CacheDefinitions.getSeqId("human_weapons_crimson_kisten_ready01");
  const kistenWalk = CacheDefinitions.getSeqId("human_weapons_crimson_kisten_walk_f");
  const kistenRun = CacheDefinitions.getSeqId("human_weapons_crimson_kisten_run_f");
  const kistenDefend = CacheDefinitions.getSeqId("human_weapons_crimson_kisten_def");
  assert.ok([nightmareReady, kistenReady, kistenWalk, kistenRun, kistenDefend].every(id => Number.isInteger(id) && id >= 0));
  let checked = 0;
  for (const item of cacheWeapons()) {
    const definition = ItemDefinition.forId(item.id);
    if (/nightmare staff/i.test(item.name)) {
      assert.equal(definition.getStandAnim(), nightmareReady, item.name + " " + item.id);
    } else if (/^Osmumten's fang/.test(item.name)) {
      // Official rsprox1779 tick3674: Fang(or)27246, appearance BAS809/823/819/820/821/822/824.
      assert.equal(definition.getStandAnim(), 809, item.name + " " + item.id);
    } else if (item.name === "Crimson kisten") {
      assert.deepEqual([definition.getStandAnim(), definition.getWalkAnim(), definition.getRunAnim(), definition.getBlockAnim()],
        [kistenReady, kistenWalk, kistenRun, kistenDefend]);
    } else continue;
    checked++;
  }
  assert.equal(checked, 11, "the cache's current seven staff, three fang and one kisten variants are covered");
});


test('recorded scimitar Lunge and Dharok Smash keep their own synth through cache regeneration', () => {
  const { FightType } = require('../dist/game/content/combat/FightType');
  assert.equal(FightType.SCIMITAR_LUNGE.getAttackSound().getId(),2501,'raw3151 local1714 seq386 at282/286');
  assert.equal(FightType.SCIMITAR_SLASH.getAttackSound().getId(),2500);
  assert.equal(FightType.GREATAXE_SMASH.getAttackSound().getId(),1316,'raw1885 local2 seq2066 at20915/20921');
  assert.equal(FightType.GREATAXE_CHOP.getAttackSound().getId(),1321);
  const { spawnSync } = require('node:child_process');
  const original=fs.readFileSync(path.join(DEFINITIONS,'item-combat-styles.json'));
  const check=spawnSync(process.execPath,['-r','ts-node/register','scripts/dump-item-combat-styles.ts','--check'],
    {cwd:path.resolve(__dirname,'..'),encoding:'utf8',env:{...process.env,TS_NODE_COMPILER_OPTIONS:JSON.stringify({target:'es2020'})}});
  assert.equal(check.status,0,check.stdout+check.stderr);
  assert.deepEqual(fs.readFileSync(path.join(DEFINITIONS,'item-combat-styles.json')),original,'check mode preserves canonical metadata without rewriting the file');
});

test('dragon and burning claws and partisans swing with their recorded attack sounds', () => {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const { Item } = require('../dist/game/model/Item');
  const { ItemIdentifiers } = require('../dist/util/ItemIdentifiers');
  const sounds = (itemId, weaponInterface) => {
    const player = new Player(null);
    player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(itemId, 1));
    player.setWeapon(weaponInterface);
    return weaponInterface.getFightType().map((fightType) => {
      player.setFightType(fightType);
      return player.getAttackSound()?.getId();
    });
  };
  // Wiki "Sound effects": dragonclaws_normal 4139 (rsprox_transcripts/235/03327.txt, 237/04008.txt).
  for (const id of [ItemIdentifiers.DRAGON_CLAWS, ItemIdentifiers.DRAGON_CLAWS_OR_, ItemIdentifiers.DRAGON_CLAWS_CR_, ItemIdentifiers.BURNING_CLAWS]) {
    assert.deepEqual(sounds(id, WeaponInterfaces.CLAWS), [4139, 4139, 4139, 4139], `${id}`);
  }
  assert.deepEqual(sounds(ItemIdentifiers.RUNE_CLAWS, WeaponInterfaces.CLAWS), [2548, 2548, 2549, 2548], 'other claws have the style sounds (Wiki, Rune claws)');
  // staff_stab 2562 on Stab, Lunge and Block; newstaff 2555 on Pound (227/01788.txt, 227/01864.txt).
  assert.deepEqual(sounds(ItemIdentifiers.KERIS_PARTISAN, WeaponInterfaces.PARTISAN), [2562, 2562, 2555, 2562]);
});
