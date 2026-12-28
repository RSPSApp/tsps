/**
 * The Feud: live's stage values (varbit 334 feud_var, varp 435) and the quest's other varbits, as the user's
 * revision 243 recording 243/930113 moves them; each stage's comment names what sets it and the recording tick.
 *
 * Some varbits only follow the stage (`derived`); the rest are answers and deeds of the player's own, saved in
 * FIELDS with the values live gives them.
 */
const STAGE = Object.freeze({
  NOT_STARTED: 0,
  STARTED: 1, // Ali Morrisane's "Start The Feud quest?" Yes. (t179)
  GANGS_KNOWN: 2, // Drunken Ali's third beer (t1085)
  CAMELS_WANTED: 3, // both gangs heard (t1187)
  RECEIPTS: 4, // the camels paid for (t1316)
  RECEIPTS_GIVEN: 5, // the second receipt handed over (t1457)
  POCKET_JOB: 6, // the Operator's first job (t1877)
  POCKET_ONE: 7, // the first pocket (t1897)
  DISTRACTED: 8, // the urchin keeps a villager busy (t1964)
  POCKET_TWO: 9, // the second pocket (t1979)
  LURED: 10, // a villager lured (243/922339 t4398, 243/923116 t8249); a knock-out without a lure skips it
  KNOCKED_OUT: 11, // a villager knocked out (t2286)
  POCKET_THREE: 12, // the third pocket (t2293)
  BURGLARY: 13, // the Operator's keys (t2333)
  STAKED_OUT: 14, // behind the cactus (t2669)
  JEWELS: 15, // out of the safe (t3154)
  TRAITOR: 16, // the Operator's traitor job (t3290)
  POISON: 17, // Traitorous Ali named (t3444)
  SNAKE_GIVEN: 18, // the hag has her snake (t4220)
  POISON_MADE: 22, // the hag's poison (t4433)
  POISONED: 23, // in the beer (t4488)
  REPORTED: 24, // told the Operator (t4528)
  TOUGH_GUY_DEAD: 25, // (t4657)
  CHAMPION_DEAD: 26, // (t5062)
  MAYOR_TOLD: 27, // (t5398)
  COMPLETE: 28, // (t5925)
});

const VARP_STAGE = 435;
const VARBIT = Object.freeze({
  TALK_GANGS: 315, COMP_GANGS: 316, SAFE: 317, DRINK: 318, URCHIN: 319, MAYORS_DOOR: 320, DRINK_FOUND: 321,
  MENA_BOSS: 322, BANDIT_BOSS: 323, WITCH_BOTHERED: 324, SAFE_DIGIT: 325, SAFE_CORRECT: 326, SAPPED: 327,
  HAG_LIST: 328, CLOSEST_VILLAGER: 329, DISTRACTED: 330, ALI_MONEY: 331, URCHIN_AGAIN: 332, KEBAB_AGAIN: 333,
  STAGE: 334, BOSS_VIS: 335, BOSS_VIS2: 336, USED_SAUCE: 337, BANDIT_BOSS_VIS: 338, GIVEN_JEWELS: 339,
  NPC_MULTI: 340, REPORT_DRINK: 341, FOUND_TRAIT: 342, TALK_VILLAGER: 343, MAYOR_INVIS: 344, MET_WITCH: 345,
  MAYOR_MULTIVAR: 14604,
});

/** The saved answers and deeds: attribute and varbit. */
const FIELDS = Object.freeze({
  talkGangs: { attribute: "the-feud:talk-gangs", varbit: VARBIT.TALK_GANGS }, // GANG bits heard out at stage 2
  compGangs: { attribute: "the-feud:comp-gangs", varbit: VARBIT.COMP_GANGS }, // GANG bits given a receipt
  drink: { attribute: "the-feud:drink", varbit: VARBIT.DRINK }, // Drunken Ali's beers, 0-3
  urchin: { attribute: "the-feud:urchin", varbit: VARBIT.URCHIN }, // 1 paid, 2 refused
  urchinAgain: { attribute: "the-feud:urchin-again", varbit: VARBIT.URCHIN_AGAIN }, // asked to distract somebody, until he has failed once
  closestVillager: { attribute: "the-feud:closest-villager", varbit: VARBIT.CLOSEST_VILLAGER }, // which of the three villagers the urchin went for
  mayorsDoor: { attribute: "the-feud:mayors-door", varbit: VARBIT.MAYORS_DOOR }, // unlocked
  drinkFound: { attribute: "the-feud:drink-found", varbit: VARBIT.DRINK_FOUND }, // the barman told where his beer is
  menaBoss: { attribute: "the-feud:mena-boss", varbit: VARBIT.MENA_BOSS }, // the leader has called his guard
  banditBoss: { attribute: "the-feud:bandit-boss", varbit: VARBIT.BANDIT_BOSS }, // ... and his champion
  witchBothered: { attribute: "the-feud:witch-bothered", varbit: VARBIT.WITCH_BOTHERED }, // post-quest hag talk had
  hagList: { attribute: "the-feud:hag-list", varbit: VARBIT.HAG_LIST }, // 1 wants a snake, 2 the dung
  aliMoney: { attribute: "the-feud:ali-money", varbit: VARBIT.ALI_MONEY }, // the 500 coins paid
  usedSauce: { attribute: "the-feud:used-sauce", varbit: VARBIT.USED_SAUCE }, // hot sauce in the trough
  givenJewels: { attribute: "the-feud:given-jewels", varbit: VARBIT.GIVEN_JEWELS },
  reportDrink: { attribute: "the-feud:report-drink", varbit: VARBIT.REPORT_DRINK }, // 1 may warn the barman, 2 did
  foundTrait: { attribute: "the-feud:found-trait", varbit: VARBIT.FOUND_TRAIT }, // a thug named Traitorous Ali
  talkVillager: { attribute: "the-feud:talk-villager", varbit: VARBIT.TALK_VILLAGER }, // 1 after the leader, 2 the champion
  metWitch: { attribute: "the-feud:met-witch", varbit: VARBIT.MET_WITCH },
});
const SAVE_VERSION_ATTRIBUTE = "the-feud:save-version";
/** 2: live stage values. Saves without it hold the plugin's own stages (one-time migration). */
const SAVE_VERSION = 2;

/** talk_gangs and comp_gangs: the recording's 0, 2, 3 with the Menaphites first. */
const GANG = Object.freeze({ BANDITS: 1, MENAPHITES: 2, BOTH: 3 });
const URCHIN = Object.freeze({ UNPAID: 0, PAID: 1, REFUSED: 2 });

/** The plugin's stages before version 2 whose live value differs. */
const LEGACY_STAGES = Object.freeze({
  8: STAGE.POCKET_TWO, 10: STAGE.KNOCKED_OUT, 11: STAGE.POCKET_THREE, 12: STAGE.BURGLARY, 13: STAGE.STAKED_OUT,
  17: STAGE.TRAITOR, 18: STAGE.POISON, 19: STAGE.SNAKE_GIVEN, 20: STAGE.POISON_MADE, 22: STAGE.POISONED,
  23: STAGE.REPORTED, 24: STAGE.TOUGH_GUY_DEAD, 25: STAGE.CHAMPION_DEAD,
});
const LEGACY = Object.freeze({
  BEERS: "quest.the_feud.beers",
  GANGS: "quest.the_feud.gangs", // 1 Menaphites, 2 bandits
  RECEIPTS: "quest.the_feud.receipts",
  FLAGS: "quest.the_feud.flags",
});
const LEGACY_FLAG = Object.freeze({ TOUGH_DEAD: 1 << 1, CHAMPION_DEAD: 1 << 3, URCHIN_PAID: 1 << 4, URCHIN_DENIED: 1 << 5, HAG_ASKED: 1 << 9 });

/** The varbits that only follow the stage and the villagers' talks. */
function derived(stage, talkVillager) {
  const mayorAway = stage === STAGE.CHAMPION_DEAD && talkVillager < 2;
  return [
    [VARBIT.NPC_MULTI, stage >= STAGE.POCKET_TWO ? 2 : stage >= STAGE.POCKET_ONE ? 1 : 0],
    [VARBIT.BOSS_VIS, stage === STAGE.POISONED || stage === STAGE.REPORTED ? 1 : 0],
    [VARBIT.BANDIT_BOSS_VIS, (stage === STAGE.TOUGH_GUY_DEAD || stage === STAGE.CHAMPION_DEAD) && talkVillager >= 1 ? 1 : 0],
    [VARBIT.MAYOR_INVIS, mayorAway ? 1 : 0],
    [VARBIT.MAYOR_MULTIVAR, stage >= STAGE.COMPLETE ? 1 : mayorAway ? 2 : 0],
  ];
}

function createState(api, quest) {
  const getStage = (player) => quest().getStage(player);
  const get = (player, field) => Number(player.getAttribute(FIELDS[field].attribute)) || 0;

  function varbit(player, id, value) {
    player.getPacketSender().sendVarbit(id, value | 0);
  }

  function set(player, field, value) {
    player.setAttribute(FIELDS[field].attribute, value | 0);
    varbit(player, FIELDS[field].varbit, value);
  }

  let setting = false;
  function setStage(player, value) {
    if (getStage(player) !== value) {
      setting = true;
      try { quest().setStage(player, value); } finally { setting = false; }
    }
    syncDerived(player);
  }

  /** Only forward: a line heard twice never takes the quest back. */
  function advance(player, from, to) {
    const stage = getStage(player);
    if (stage < from || stage >= to) return false;
    setStage(player, to);
    return true;
  }

  function syncDerived(player) {
    for (const [id, value] of derived(getStage(player), get(player, "talkVillager"))) varbit(player, id, value);
  }

  function sync(player) {
    for (const [field, { varbit: id }] of Object.entries(FIELDS)) varbit(player, id, get(player, field));
    syncDerived(player);
  }

  /** What the player must have done to stand at a stage they did not play to (::quest, a quest pack, an old save). */
  function implied(player, stage) {
    const least = (field, value) => { if (get(player, field) < value) player.setAttribute(FIELDS[field].attribute, value); };
    const reset = (field) => player.setAttribute(FIELDS[field].attribute, 0);
    if (stage <= STAGE.STARTED) for (const field of Object.keys(FIELDS)) reset(field);
    if (stage >= STAGE.GANGS_KNOWN) least("drink", 3);
    if (stage >= STAGE.CAMELS_WANTED) least("talkGangs", GANG.BOTH);
    if (stage >= STAGE.RECEIPTS_GIVEN) least("compGangs", GANG.BOTH);
    if (stage >= STAGE.JEWELS) least("mayorsDoor", 1);
    if (stage >= STAGE.TRAITOR) least("givenJewels", 1);
    if (stage >= STAGE.POISON) least("foundTrait", 1);
    if (stage >= STAGE.SNAKE_GIVEN) { least("metWitch", 1); least("hagList", 2); }
    if (stage >= STAGE.POISONED) least("drinkFound", 1);
    if (stage >= STAGE.TOUGH_GUY_DEAD) least("menaBoss", 1);
    if (stage >= STAGE.CHAMPION_DEAD) { least("talkVillager", 1); least("banditBoss", 1); }
    if (stage >= STAGE.MAYOR_TOLD) least("talkVillager", 2);
  }

  /** Once per save: the plugin's old stages and attributes to live's. */
  function migrate(player) {
    if ((Number(player.getAttribute(SAVE_VERSION_ATTRIBUTE)) || 0) >= SAVE_VERSION) return false;
    player.setAttribute(SAVE_VERSION_ATTRIBUTE, SAVE_VERSION);
    const legacy = (key) => Number(player.getAttribute(key)) || 0;
    const [beers, gangs, receipts, flags] = [LEGACY.BEERS, LEGACY.GANGS, LEGACY.RECEIPTS, LEGACY.FLAGS].map(legacy);
    const clear = () => { for (const key of Object.values(LEGACY)) player.setAttribute(key, undefined); };
    const old = getStage(player);
    if (old <= 0) {
      clear();
      return false;
    }
    let stage = LEGACY_STAGES[old] ?? old;
    // The old stages 24 and 25 began each fight; its dead flag says whether it was won.
    if (old === 24 && (flags & LEGACY_FLAG.TOUGH_DEAD) === 0) stage = STAGE.REPORTED;
    if (old === 25 && (flags & LEGACY_FLAG.CHAMPION_DEAD) === 0) stage = STAGE.TOUGH_GUY_DEAD;
    const swap = (bits) => ((bits & 1) << 1) | ((bits & 2) >> 1);
    const write = (field, value) => player.setAttribute(FIELDS[field].attribute, value | 0);
    write("drink", Math.min(3, beers));
    write("talkGangs", swap(gangs));
    write("compGangs", swap(receipts));
    write("urchin", flags & LEGACY_FLAG.URCHIN_PAID ? URCHIN.PAID : flags & LEGACY_FLAG.URCHIN_DENIED ? URCHIN.REFUSED : URCHIN.UNPAID);
    if (old === 14) write("mayorsDoor", 1);
    if (old === 17) write("foundTrait", 1);
    if (stage >= STAGE.POISON && (old >= 19 || flags & LEGACY_FLAG.HAG_ASKED)) { write("metWitch", 1); write("hagList", 1); }
    clear();
    // Straight to the attribute: the migration is not a quest event (no stage-changed listeners).
    player.setAttribute(`quest.${quest().key}.stage`, stage);
    varbit(player, VARBIT.STAGE, stage);
    if (stage > STAGE.STARTED) implied(player, stage);
    if (stage >= STAGE.COMPLETE) write("aliMoney", 1); // paid with the old reward
    return true;
  }

  return { getStage, setStage, setting: () => setting, advance, get, set, varbit, sync, syncDerived, implied, migrate };
}

module.exports = {
  createState, derived, STAGE, VARP_STAGE, VARBIT, FIELDS, GANG, URCHIN, SAVE_VERSION_ATTRIBUTE, SAVE_VERSION, LEGACY, LEGACY_STAGES,
};
