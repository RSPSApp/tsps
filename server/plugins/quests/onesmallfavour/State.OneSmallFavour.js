/**
 * One Small Favour: the live stage values (varp 416 "onesmallfavour") and the quest's other varp, 417
 * "onesmallfavourmulti", as the user's revision 243 capture (OneSmallFavour.bin, ticks 246-8529) moves them.
 *
 * Varp 417's varbits (cache varbit definitions, gamevals from the capture):
 *   bit 0       osf_bought1topaz (6224)       first replacement red topaz bought from Gnormadium
 *   bits 1-8    the eight lights' gems taken (6225-6232; 244 spans them): jade, red topaz, opal and sapphire
 *               light 1 (the north row, y 2974), then the same four lights 2 (the south row, y 2969)
 *   bits 9-16   the same eight lights fixed (6233-6240; 6241 spans them)
 *   bit 17      osf_bought2topaz (6242)
 *   bit 18      petracameraview (259)         the Goblin Cave camera has played (t3797)
 *   bits 17, 19 again: the pillar and the directionals mended on an anvil (c5626bac t673, t696)
 *   bits 20-22  the pillar, directionals and ornament fixed into the vane (253, 254, 255)
 *   bits 23-24  osf_boughtopals (6243)        opals bought, 0-2 (t4629, t4649)
 *   bit 25      all_lights_fixed (256)        set with stage 130 (t4973)
 *   bit 26      weathervanefixed (258)        set with stage 185 (t6168)
 *   bits 27-28  osf_boughtjades (6244)
 *   bits 29-30  the antique lamps used, 0-2 (257)
 * The whole varp is kept in one attribute and sent as a varp, so a relog restores every bit at once.
 */
const STAGE = Object.freeze({
  NOT_STARTED: 0,
  STARTED: 5, // Yanni's "Yes." (t246)
  AXE: 10, // the forester's blunt axe box (t456)
  SHANKS: 15, // Wiki and Quest Helper: Captain Shanks asked; not recorded (the capture went straight to Brian)
  BRIAN: 20, // "Ok, ok, I'll do it! I'll go and see Aggie." (t925)
  AGGIE: 25, // "Oh, okay, I'll see if I can find Jimmy." (t1170)
  JOHANHUS: 45, // "Ok, Jimmy has to be worth more than a few scrawny chickens!" (t1416)
  FRED: 50, // on Fred's "Well, do you know someone..." (t1703)
  SETH: 55, // "Oh, ok! I guess it's not that much further to Varrock!" (t1867)
  HORVIK: 60, // "Ok, I guess one good turn deserves another." (t2053)
  TINCTURE: 62, // the herbal tincture box (t2136)
  POT_SMASHED: 63, // the Apothecary's "Oh blimey...I've dropped the pot" (t2161)
  APOTHECARY: 65, // "I guess I can go to the Barbarian Village." (t2222)
  TASSIE: 70, // "Ok, I'll deal with Hammerspike!" (t2429)
  HAMMERSPIKE: 75, // "Ok, another favour...I think I can manage that." (t2805)
  SANFEW: 80, // "Yep, it's a deal..." (t3164)
  TEA_MADE: 84, // the Guthix rest made (t3208)
  TEA_GIVEN: 86, // the tea box at Bleemadge (t3297)
  BLEEMADGE: 88, // "Ok, I'll go and get you some T.R.A.S.H." (t3385)
  ARHEIN: 90, // "Yes, Ok, I'll do it!" (t3533)
  FARSIGHT: 95, // "Yes, Ok, I'll do it." (t3710)
  SCULPTURE: 100, // the sculpture searched (t3815)
  CROMPERTY: 105, // "Oh! Ok, one more 'small favour'..." (t3940)
  TINDEL: 110, // the stodgy mattress box (t4097)
  RANTZ: 115, // "Ok, I'll see what I can do." (t4359)
  LIGHTS: 120, // "Yes, I'll take a look at them." (t4466)
  LIGHTS_FIXED: 125, // the eighth light's box continued (t4963)
  LIGHTS_ON: 130, // on Gnormadium's "...let's flick the switch here..." (t4973)
  COMFY_MATTRESS: 135, // Rantz's box (t5085)
  IRON_OXIDE: 140, // Tindel's box (t5183)
  SCROLL: 145, // Cromperty's second box continued (t5284)
  FIRST_CAST: 150, // the misfire (t5449)
  SLAGILITH_KILLED: 152, // the Slagilith's death (t5524)
  SECOND_CAST: 155, // the second cast (t5552)
  PETRA_FREED: 160, // on Petra's last line (t5582)
  RUN_THROUGH: 165, // "I'll run you through..." (t5708)
  COMPLICATED: 170, // on Phantuwti's "Well, it's complicated..." (t5765)
  SHOW_VANE: 175, // on "Just show me it!" (t5820)
  VANE_SEARCHED: 176, // the vane searched (t5903)
  VANE_LOOSENED: 177, // the hammer's box continued (t5918)
  VANE_PARTS: 180, // the third part's box continued (t5929)
  VANE_FIXED: 185, // the last part fixed in (t6168)
  REPORT: 190, // Phantuwti's report box continued (t6206)
  REPORT_SHOWN: 195, // Arhein's box continued (t6323)
  TRASH_INSTALLED: 200, // "Hey there, did you get your T.R.A.S.H?..." (t6454)
  SANFEW_AGREED: 205, // on Sanfew's "What's that? He's agreed to take me..." (t6576)
  GANG: 210, // on Hammerspike's "Ha, ha ha ha!..." (t6777)
  GANG_ONE: 215, // a gang member killed (t6909)
  GANG_TWO: 220, // (t7142)
  GANG_THREE: 225, // (t7174)
  HAMMERSPIKE_YIELDS: 230, // on Hammerspike's "Ok then, fair enough..." (t7193)
  POT_LIDS: 235, // Tassie's clay box (t7366)
  SALTS: 240, // the breathing salts (t7496)
  MEDICINE: 245, // on Horvik's "Great! Let's have a look at them then!" (t7571)
  CHICKEN_CAGES: 250, // Horvik's cage action (t7582)
  CAGES_DELIVERED: 255, // Seth's box continued (t7703)
  JIMMY_FREED: 260, // on "Good...I have things to do..." (t7943)
  WITNESS: 265, // "Good news! Jimmy has been released!..." (t8033)
  SHARP_AXE: 270, // Brian's box continued (t8141)
  MAHOGANY: 275, // the forester's box continued (t8281)
  REWARDED: 280, // Yanni's lamps box continued: the quest's message and jingle (t8486)
  COMPLETE: 285, // both lamps rubbed (t8529); the cache quest row's endstate
});

const VARP_STAGE = 416;
const VARP_MULTI = 417;
const MULTI_ATTRIBUTE = "one-small-favour:multi";
/**
 * 2: live stage values. Saves without it hold the stages 1-42 this plugin used before (one-time migration).
 * 3: version 2's migration counted a finished save's lamps as both used, rubbed or not; a version 2 save gets them back.
 */
const SAVE_VERSION_ATTRIBUTE = "one-small-favour:save-version";
const SAVE_VERSION = 3;
const LIVE_STAGES_SAVE_VERSION = 2;

const BIT = Object.freeze({
  BOUGHT_TOPAZ_1: 0,
  TAKEN: 1, // + light index 0-7
  FIXED: 9, // + light index 0-7
  BOUGHT_TOPAZ_2: 17,
  PETRA_CAMERA: 18,
  // Live sets these two as the pillar and the directionals are mended on an anvil; the ornament sets none (c5626bac t673, t696).
  // 17 is the bit of the second topaz bought too, its lights long done by then.
  PILLAR_REPAIRED: 17,
  DIRECTIONALS_REPAIRED: 19,
  VANE_PILLAR: 20,
  VANE_DIRECTIONALS: 21,
  VANE_ORNAMENT: 22,
  BOUGHT_OPALS: 23, // 2 bits
  ALL_LIGHTS: 25,
  VANE_FIXED: 26,
  BOUGHT_JADES: 27, // 2 bits
  LAMPS_USED: 29, // 2 bits
});

/**
 * The lights in varp 417's order, by tile (cache locs 5820-5823 are the four gems' multilocs; the capture's searches
 * at t4494-4599 and fixes at t4554-4961 name the varbit each tile sets).
 */
const GEMS = ["jade", "red topaz", "opal", "sapphire"];
const GEM_X = { jade: 2554, "red topaz": 2551, opal: 2548, sapphire: 2545 };
const LIGHT_ROWS = [2974, 2969];
const LIGHTS = LIGHT_ROWS.flatMap((y, row) => GEMS.map((gem, column) => ({ index: row * 4 + column, gem, x: GEM_X[gem], y })));

function createState(api, quest, { lampsOwned = () => 0 } = {}) {
  const getStage = (player) => quest().getStage(player);

  function multi(player) {
    return Number(player.getAttribute(MULTI_ATTRIBUTE)) | 0;
  }

  function setMulti(player, value) {
    player.setAttribute(MULTI_ATTRIBUTE, value | 0);
    player.getPacketSender().sendConfig(VARP_MULTI, value | 0);
  }

  function bit(player, index) {
    return (multi(player) >>> index) & 1;
  }

  function setBit(player, index, on = true) {
    const value = on ? multi(player) | (1 << index) : multi(player) & ~(1 << index);
    setMulti(player, value);
  }

  function field(player, index, width) {
    return (multi(player) >>> index) & ((1 << width) - 1);
  }

  function setField(player, index, width, value) {
    const mask = ((1 << width) - 1) << index;
    setMulti(player, (multi(player) & ~mask) | ((value << index) & mask));
  }

  function setStage(player, value) {
    if (getStage(player) !== value) quest().setStage(player, value);
  }

  /** Only forward: a handler that fires again on a replayed line never takes the quest back. */
  function advance(player, from, to) {
    const stage = getStage(player);
    if (stage >= from && stage < to) setStage(player, to);
  }

  function sync(player) {
    player.getPacketSender().sendConfig(VARP_MULTI, multi(player));
  }

  /**
   * What varp 417 holds by a stage reached without playing it (::quest, a quest pack): every light fixed from 130,
   * the vane from 185, the camera from 100. Keeps what the player did themselves.
   */
  function impliedMulti(stage, current) {
    let value = current | 0;
    if (stage >= STAGE.SCULPTURE) value |= 1 << BIT.PETRA_CAMERA;
    if (stage >= STAGE.LIGHTS_ON) value |= (0xff << BIT.TAKEN) | (0xff << BIT.FIXED) | (1 << BIT.ALL_LIGHTS);
    if (stage >= STAGE.VANE_FIXED) {
      value |= (1 << BIT.VANE_PILLAR) | (1 << BIT.VANE_DIRECTIONALS) | (1 << BIT.VANE_ORNAMENT) | (1 << BIT.VANE_FIXED)
        | (1 << BIT.PILLAR_REPAIRED) | (1 << BIT.DIRECTIONALS_REPAIRED);
    }
    if (stage >= STAGE.COMPLETE) value = (value & ~(3 << BIT.LAMPS_USED)) | (2 << BIT.LAMPS_USED);
    return value;
  }

  /** The old plugin's stages (1-42 and 285) and attributes, mapped to the live values. */
  const LEGACY = Object.freeze({
    LIGHTS_SEARCHED: "quest.one_small_favour.lights-searched",
    LIGHTS_FIXED: "quest.one_small_favour.lights-fixed",
    VANE_SEARCHED: "quest.one_small_favour.vane-searched",
    VANE_LOOSENED: "quest.one_small_favour.vane-loosened",
    VANE_PARTS_TAKEN: "quest.one_small_favour.vane-parts-taken",
    VANE_INSTALLED: "quest.one_small_favour.vane-installed",
    SLAGILITH_KILLED: "quest.one_small_favour.slagilith-killed",
    GANG_KILLS: "quest.one_small_favour.gang-kills",
    GUTHIX_REST_LEARNED: "one-small-favour:guthix-rest-learned",
  });
  /** The old LIGHTS order: sapphire, opal, red topaz, jade; each south (y 2969) then north (y 2974). */
  const LEGACY_LIGHT_TILES = [[2545, 2969], [2545, 2974], [2548, 2969], [2548, 2974],
    [2551, 2969], [2551, 2974], [2554, 2969], [2554, 2974]];
  const LEGACY_STAGES = [0, STAGE.STARTED, STAGE.AXE, STAGE.BRIAN, STAGE.AGGIE, STAGE.JOHANHUS, STAGE.FRED, STAGE.SETH,
    STAGE.HORVIK, STAGE.APOTHECARY, STAGE.TASSIE, STAGE.HAMMERSPIKE, STAGE.TEA_GIVEN, STAGE.ARHEIN, STAGE.FARSIGHT,
    STAGE.SCULPTURE, STAGE.CROMPERTY, STAGE.TINDEL, STAGE.RANTZ, STAGE.LIGHTS, STAGE.LIGHTS_ON, STAGE.COMFY_MATTRESS,
    STAGE.IRON_OXIDE, STAGE.SCROLL, STAGE.FIRST_CAST, STAGE.PETRA_FREED, STAGE.SHOW_VANE, STAGE.VANE_FIXED, STAGE.REPORT,
    STAGE.REPORT_SHOWN, STAGE.TRASH_INSTALLED, STAGE.SANFEW_AGREED, STAGE.GANG, STAGE.HAMMERSPIKE_YIELDS, STAGE.POT_LIDS,
    STAGE.SALTS, STAGE.MEDICINE, STAGE.CHICKEN_CAGES, STAGE.CAGES_DELIVERED, STAGE.JIMMY_FREED, STAGE.WITNESS,
    STAGE.SHARP_AXE, STAGE.MAHOGANY];

  function legacyLights(bits) {
    let value = 0;
    LEGACY_LIGHT_TILES.forEach(([x, y], index) => {
      if (!(bits & (1 << index))) return;
      value |= 1 << LIGHTS.find((light) => light.x === x && light.y === y).index;
    });
    return value;
  }

  /**
   * The lamps a save that finished on the old plugin (285) has used. It gave both lamps at 285 and a rubbed lamp was
   * used up, so the lamps the save still owns (carried or banked) are the ones not yet rubbed.
   */
  function legacyLampsUsed(player) {
    return 2 - Math.min(2, Math.max(0, Number(lampsOwned(player)) || 0));
  }

  const withLampsUsed = (value, used) => (value & ~(3 << BIT.LAMPS_USED)) | (used << BIT.LAMPS_USED);

  /**
   * Once per save: a save from before the live values holds the old stage; map it and the old attributes
   * (searched and fixed lights, vane progress, the Slagilith and gang kills, the finished quest's unrubbed lamps) to
   * the live stage and varp 417.
   */
  function migrate(player) {
    const version = Number(player.getAttribute(SAVE_VERSION_ATTRIBUTE)) || 0;
    if (version >= SAVE_VERSION) return false;
    player.setAttribute(SAVE_VERSION_ATTRIBUTE, SAVE_VERSION);
    if (version === LIVE_STAGES_SAVE_VERSION) return repairLamps(player);
    const old = getStage(player);
    if (old <= 0) return false;
    let stage = old >= STAGE.COMPLETE ? STAGE.COMPLETE : LEGACY_STAGES[old] ?? STAGE.STARTED;
    const attribute = (key) => player.getAttribute(key);
    let value = multi(player);
    const searched = legacyLights(Number(attribute(LEGACY.LIGHTS_SEARCHED)) | 0);
    const fixed = legacyLights(Number(attribute(LEGACY.LIGHTS_FIXED)) | 0);
    value |= (searched | fixed) << BIT.TAKEN;
    value |= fixed << BIT.FIXED;
    if (old === 11 && attribute(LEGACY.GUTHIX_REST_LEARNED) === true) stage = STAGE.SANFEW;
    if (old === 19 && fixed === 0xff) stage = STAGE.LIGHTS_FIXED;
    if (old === 24 && attribute(LEGACY.SLAGILITH_KILLED) === true) stage = STAGE.SLAGILITH_KILLED;
    if (old === 26) {
      if (attribute(LEGACY.VANE_PARTS_TAKEN)) stage = STAGE.VANE_PARTS;
      else if (attribute(LEGACY.VANE_LOOSENED) === true) stage = STAGE.VANE_LOOSENED;
      else if (attribute(LEGACY.VANE_SEARCHED) === true) stage = STAGE.VANE_SEARCHED;
      const installed = Number(attribute(LEGACY.VANE_INSTALLED)) | 0;
      // The old bits: ornament 1, directionals 2, pillar 4.
      if (installed & 1) value |= 1 << BIT.VANE_ORNAMENT;
      if (installed & 2) value |= 1 << BIT.VANE_DIRECTIONALS;
      if (installed & 4) value |= 1 << BIT.VANE_PILLAR;
    }
    if (old === 32) {
      const kills = Math.min(3, Number(attribute(LEGACY.GANG_KILLS)) || 0);
      stage = [STAGE.GANG, STAGE.GANG_ONE, STAGE.GANG_TWO, STAGE.GANG_THREE][kills];
    }
    for (const key of Object.values(LEGACY)) player.setAttribute(key, undefined);
    let migrated = impliedMulti(stage, value);
    if (stage >= STAGE.COMPLETE) migrated = withLampsUsed(migrated, legacyLampsUsed(player));
    player.setAttribute(MULTI_ATTRIBUTE, migrated);
    // Straight to the attribute: the migration is not a quest event (no stage-changed listeners).
    player.setAttribute(`quest.${quest().key}.stage`, stage);
    player.getPacketSender().sendConfig(VARP_STAGE, stage);
    sync(player);
    return true;
  }

  /**
   * A save version 2 already moved: a finished save holds "both lamps used" whatever it owns. Its unrubbed lamps can't
   * be told from a lamp picked up again after both were rubbed (dropped at 280, given back by Yanni), so every lamp it
   * owns counts as unrubbed; lamps it no longer owns (dropped, or stored outside the inventory and banks) stay used.
   */
  function repairLamps(player) {
    if (getStage(player) < STAGE.COMPLETE || field(player, BIT.LAMPS_USED, 2) < 2) return false;
    const used = legacyLampsUsed(player);
    if (used >= 2) return false;
    player.setAttribute(MULTI_ATTRIBUTE, withLampsUsed(multi(player), used));
    sync(player);
    return true;
  }

  return { getStage, setStage, advance, multi, setMulti, bit, setBit, field, setField, sync, impliedMulti, migrate, LEGACY };
}

module.exports = {
  createState, STAGE, BIT, LIGHTS, GEMS, VARP_STAGE, VARP_MULTI, MULTI_ATTRIBUTE, SAVE_VERSION_ATTRIBUTE, SAVE_VERSION,
};
