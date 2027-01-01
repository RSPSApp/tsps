// Run after `yarn build`: node --test tests/weapon-attack-sounds.test.cjs
// The sound of a player's own swing, shot or throw, weapon by weapon and style by style, as docs/weapon-data.md "Attack
// sounds" lists them with their recordings and Wiki pages. Every plugin loaded; the weapon is wielded, its style clicked on
// the combat tab and the npc attacked with the client's own packets, and the sounds are read from the packets sent back.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const boss = require("./helpers/boss-world.cjs");
const { encodeSound } = require("../dist/net/protocol/ClientProtocol");

const FIELD = [3222, 3218, 0], WILDERNESS = [3100, 3546, 0];
const COMBAT_TAB = 593, STYLE_BUTTONS = [6, 10, 14, 18], SPECIAL_BAR = 57;
const SYNTH = encodeSound(1)[0]; // a private sound's opcode; its id follows the length byte
const ATTACK = 2, ATTACK_PLAYER = 1, BARE_HANDS = "bare hands";
let core;

before(async () => {
  let api;
  ({ core, api } = await boss.start([FIELD, WILDERNESS]));
  api.onCustomEvent("monkey-madness-ii:duke-trained", (request) => { request.complete = true; }); // the heavy ballista
});
after(boss.stop);

/** Wields the weapon, picks the style and attacks a sand crab; returns the sounds of the tick of the first swing, and their delays. */
async function firstSwing(t, weapon, style, ammo, tiles = 1) {
  const it = boss.player(t, FIELD), { ItemIdentifiers: I } = core;
  it.getSkillManager().setMaxLevels(core.Skill.AGILITY, 99, false).setCurrentLevel(core.Skill.AGILITY, 99, false);
  if (ammo) boss.wear(it, ammo);
  if (weapon !== BARE_HANDS) boss.wear(it, weapon);
  if (weapon === "TONALZTICS_OF_RALOS") it.getEquipment().get(core.Equipment.WEAPON_SLOT).setMetaValue("tonalztics-of-ralos:charges", 100);
  assert.equal(it.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), weapon === BARE_HANDS ? -1 : I[weapon], `${weapon} is wielded`);
  await boss.click(it, COMBAT_TAB, STYLE_BUTTONS[style], -1);
  boss.tick();
  assert.equal(it.getFightType().getChildId(), style, `${weapon} has style ${style}`);
  const crab = core.NPC.create(core.NpcIdentifiers.SAND_CRAB, new core.Location(FIELD[0] + tiles, FIELD[1], 0));
  core.World.getNpcs().add(crab);
  const session = it.getSession(), sendFrame = session.sendClientPacket.bind(session), heard = [], delays = [];
  const perform = it.performAnimation.bind(it);
  let swung = false;
  it.performAnimation = (animation) => { swung ||= animation.getId() === it.getAttackAnim(crab); return perform(animation); };
  session.sendClientPacket = (frame) => { if (frame[0] === SYNTH) { heard.push(frame.readUInt16BE(2)); delays.push(frame.readUInt16BE(6)); } return sendFrame(frame); };
  await boss.send(it, { type: "npc_option", index: crab.getIndex(), clickType: ATTACK });
  for (let i = 0; i < 6 && !swung && heard.length === 0; i++) boss.tick();
  assert.ok(swung, `${weapon} swings`);
  core.World.getNpcs().remove(crab); // or it fights the next player
  core.TaskManager.cancelTasks(it);
  core.World.getPlayers().remove(it);
  return { heard, delays };
}

const ARROWS = "RUNE_ARROW", SILENT = null, CHOP = 0, SLASH = 1, THIRD = 2, BLOCK = 3;
/** Weapon, style button, sound, ammunition. */
const SOUNDS = {
  "bare hands and items that are no weapon": [
    [BARE_HANDS, 0, 2566], [BARE_HANDS, SLASH, 2566], ["HOLY_HANDEGG", SLASH, 2566], ["CRYSTAL_GRAIL", 0, 2566], ["CRYSTAL_GRAIL", SLASH, 2566],
  ],
  banners: [["SARADOMIN_BANNER", 0, SILENT], ["SARADOMIN_BANNER", SLASH, SILENT], ["SARADOMIN_BANNER", THIRD, 2566]],
  "daggers and stab swords": [
    ["DRAGON_DAGGER", 0, 2549], ["DRAGON_DAGGER", THIRD, 2548], ["BRONZE_DAGGER", BLOCK, 2549], ["WOLFBANE", 0, 2549],
    ["OSMUMTENS_FANG", 0, 2549], ["OSMUMTENS_FANG", THIRD, 2548], ["GHRAZI_RAPIER", 0, 2549], ["GHRAZI_RAPIER", THIRD, 2548],
    ["RUNE_CLAWS", CHOP, 2548], ["RUNE_CLAWS", THIRD, 2549],
  ],
  "slash swords": [
    ["RUNE_SCIMITAR", CHOP, 2500], ["RUNE_SCIMITAR", THIRD, 2501], ["RUNE_LONGSWORD", SLASH, 2500], ["RUNE_LONGSWORD", THIRD, 2501],
    ["BRINE_SABRE", CHOP, 3551], ["BRINE_SABRE", THIRD, 3552], ["SULPHUR_BLADES", SLASH, 8895], ["THUNDER_KHOPESH", BLOCK, 2526],
    ["SILVER_SICKLE_B_", CHOP, 2526], ["IRON_SICKLE", BLOCK, 2526], ["BLISTERWOOD_SICKLE_E_", SLASH, 2526], ["RED_TOPAZ_MACHETE", CHOP, 2500],
  ],
  "axes and pickaxes": [
    ["DRAGON_AXE", CHOP, 2498], ["DRAGON_AXE", THIRD, 2497], ["DRAGON_PICKAXE", 0, 2498], ["DRAGON_PICKAXE", THIRD, 2497],
    ["SOULREAPER_AXE", CHOP, 1321], ["SOULREAPER_AXE", THIRD, 1316],
  ],
  "spears, halberds and scythes": [
    ["MERFOLK_TRIDENT", 0, 2562], ["MERFOLK_TRIDENT", SLASH, 2556], ["MERFOLK_TRIDENT", THIRD, 2555], ["MERFOLK_TRIDENT", BLOCK, 2562],
    ["LEAF_BLADED_SPEAR", 0, 2562], ["LEAF_BLADED_SPEAR", SLASH, 2556], ["LEAF_BLADED_SPEAR", THIRD, 2555], ["GUTHANS_WARSPEAR", BLOCK, 2562], ["SUNLIGHT_SPEAR", 0, 10043],
    ["DRAGON_HALBERD", 0, 2562], ["DRAGON_HALBERD", SLASH, 2524], ["CRYSTAL_HALBERD_PERFECTED_", SLASH, 2524],
    ["SCYTHE_OF_VITUR_UNCHARGED_", 0, 2524], ["SCYTHE_OF_VITUR_UNCHARGED_", SLASH, 2524], ["SCYTHE_OF_VITUR_UNCHARGED_", THIRD, 2522],
    ["KERIS_PARTISAN", 0, 2562], ["KERIS_PARTISAN", THIRD, 2555],
  ],
  "two-handed swords": [
    ["ARMADYL_GODSWORD", CHOP, 3847], ["ARMADYL_GODSWORD", THIRD, 3846], ["RUNE_2H_SWORD", CHOP, 2503],
    ["COLOSSAL_BLADE", CHOP, 3454], ["THE_DOGSWORD", CHOP, 3847],
  ],
  "staves, wands and flails": [
    ["STAFF_OF_FIRE", 0, 2555], ["DRAMEN_STAFF", 0, 2555], ["BEGINNER_WAND", 0, 2566], ["KODAI_WAND", 0, 2566], ["KODAI_WAND", SLASH, 2566], ["IVANDIS_FLAIL", 0, 1713], ["BLISTERWOOD_FLAIL", SLASH, 1713],
  ],
  "blunt weapons": [
    ["RUNE_WARHAMMER", 0, 2567], ["RUNE_MACE", 0, 2508], ["GRANITE_MAUL", 0, 2714], ["ELDER_MAUL", 0, 3454], ["BARRELCHEST_ANCHOR", 0, 3454],
    ["ABYSSAL_BLUDGEON", 0, 1309], ["BONE_CLUB", 0, 1309], ["TORAGS_HAMMERS", 0, 1332], ["TORAGS_HAMMERS_25", 0, 1332],
    ["GLACIAL_TEMOTLI", 0, 1332], ["WILLOW_BLACKJACK", 0, 2512], ["CRYSTAL_SCEPTRE", 0, 2512], ["CORRUPTED_SCEPTRE", 0, 2512],
    ["MIXED_FLOWERS", 0, 2518], ["TROLLWEISS", 0, 2518], ["GOLDEN_TENCH", 0, 2518],
    ["PROP_SWORD_3", 0, 2500], ["PROP_SWORD_3", SLASH, 2500], ["HAND_FAN", 0, 2524], ["HAND_FAN", SLASH, 2524], ["HAND_FAN", BLOCK, 2524], ["SKIS", 0, 1115], ["SKIS", SLASH, 1115],
  ],
  bows: [
    ["MAGIC_SHORTBOW", 0, 2693, ARROWS], ["MAGIC_SHORTBOW", SLASH, 2693, ARROWS], ["WILLOW_SHORTBOW", 0, 2700, "BRONZE_ARROW"],
    ["MAGIC_LONGBOW", 0, 2700, ARROWS], ["TWISTED_BOW", SLASH, 2700, ARROWS], ["SCORCHING_BOW", SLASH, 2700, ARROWS],
    ["CRYSTAL_BOW", 0, 1352], ["BOW_OF_FAERDHINEN", 0, 1352], ["BOW_OF_FAERDHINEN_C_", SLASH, 1352],
    ["CRYSTAL_BOW_PERFECTED_", 0, 1352], ["CORRUPTED_BOW_PERFECTED_", 0, 1352],
    ["VENATOR_BOW_UNCHARGED_", 0, 6797, ARROWS],
  ],
  "crossbows and ballistae": [
    ["RUNE_CROSSBOW", 0, 2695, "BRONZE_BOLTS"], ["DORGESHUUN_CROSSBOW", 0, 1081, "BRONZE_BOLTS"],
    ["LIGHT_BALLISTA", 0, 2699, "BRONZE_JAVELIN"], ["HEAVY_BALLISTA", 0, 2699, "BRONZE_JAVELIN"],
    ["SILVTHRILL_BALLISTA", 0, 11985, "SILVTHRILL_JAVELIN"],
  ],
  "thrown weapons": [
    ["RUNE_DART", 0, 2696], ["RUNE_KNIFE", SLASH, 2707], ["RUNE_THROWNAXE", 0, 2706], ["TOKTZ_XIL_UL", SLASH, 2706],
    ["CHINCHOMPA_2", 0, 2706], ["RED_CHINCHOMPA_2", SLASH, 2706], ["BLACK_CHINCHOMPA", 0, 2706],
    ["BLISTERWOOD_STAKE", 0, 2707], ["MORRIGANS_THROWING_AXE", 0, 2706],
    ["TONALZTICS_OF_RALOS_UNCHARGED_", 0, 7940], ["MORRIGANS_JAVELIN", 0, 2699], ["ECLIPSE_ATLATL", 0, 2699, "ATLATL_DART"],
  ],
  // As they were, for the families beside the changed ones.
  "weapons with their own sound already": [["ABYSSAL_WHIP", 0, 2720], ["DRAGON_CLAWS", 0, 4139], ["DHAROKS_GREATAXE", CHOP, 1321], ["VERACS_FLAIL", 0, 1335]],
};

for (const [family, rows] of Object.entries(SOUNDS)) {
  test(`${family} make their recorded sound, once a swing`, async (t) => {
    const wrong = [];
    for (const [weapon, style, sound, ammo] of rows) {
      const { heard } = await firstSwing(t, weapon, style, ammo);
      if (heard.join() !== (sound === SILENT ? "" : String(sound))) wrong.push(`${weapon} style ${style}: ${heard} instead of ${sound}`);
    }
    assert.deepEqual(wrong, []);
  });
}

test("a charged Tonalztics of Ralos also sounds as it reaches the target, later the further it flies", async (t) => {
  for (const [tiles, delay] of [[1, 42], [5, 50]]) {
    const { heard, delays } = await firstSwing(t, "TONALZTICS_OF_RALOS", SLASH, undefined, tiles);
    assert.deepEqual(heard, [2706, 7945], `${tiles} tiles away`);
    assert.deepEqual(delays, [0, delay], `${tiles} tiles away`);
  }
});

/** Specials heard like a throw: weapon and sound. */
const THROWN_SPECIALS = [["DRAGON_THROWNAXE", 2528], ["MORRIGANS_JAVELIN", 2699]];

test("a thrown special is heard by the thrower alone on an npc, and by everybody near on a player", async (t) => {
  for (const [weapon, sound] of THROWN_SPECIALS) {
    for (const onPlayer of [false, true]) {
      const [it, foe, watcher] = [boss.player(t, WILDERNESS), boss.player(t, [WILDERNESS[0] + 1, WILDERNESS[1], 0]), boss.player(t, [WILDERNESS[0], WILDERNESS[1] + 2, 0])];
      const crab = core.NPC.create(core.NpcIdentifiers.SAND_CRAB, new core.Location(WILDERNESS[0] + 1, WILDERNESS[1], 0));
      if (!onPlayer) core.World.getNpcs().add(crab);
      boss.wear(it, weapon);
      it.setSpecialPercentage(100);
      boss.tick(3);
      const sent = new Map();
      for (const player of [it, foe, watcher]) {
        const heard = [], session = player.getSession(), sendFrame = session.sendClientPacket.bind(session);
        session.sendClientPacket = (frame) => { if (frame[0] === SYNTH) heard.push(frame.readUInt16BE(2)); return sendFrame(frame); };
        sent.set(player, heard);
      }
      await boss.click(it, COMBAT_TAB, SPECIAL_BAR, -1);
      await boss.send(it, onPlayer ? { type: "player_option", index: foe.getIndex(), option: ATTACK_PLAYER } : { type: "npc_option", index: crab.getIndex(), clickType: ATTACK });
      for (let i = 0; i < 6 && it.getSpecialPercentage() === 100; i++) boss.tick();
      assert.ok(it.getSpecialPercentage() < 100, `${weapon}: the special is used on ${onPlayer ? "a player" : "an npc"}`);
      const heard = [it, foe, watcher].map((player) => sent.get(player).filter((id) => id === sound).length);
      assert.deepEqual(heard, onPlayer ? [1, 1, 1] : [1, 0, 0], `${weapon} on ${onPlayer ? "a player" : "an npc"}: the thrower, the player beside the thrower, a bystander`);
      if (!onPlayer) core.World.getNpcs().remove(crab);
      for (const player of [it, foe, watcher]) { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
    }
  }
});
