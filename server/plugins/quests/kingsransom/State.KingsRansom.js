/**
 * King's Ransom: live's stage values (varbit 3888 kr_quest, varp 1049) and side varbits, as recording local 1003265
 * (revision 243) moves them; each stage's comment names what sets it and the recording tick.
 *
 * The saved completion value is 85, sent as live's 90; the disguised Arthur is stage 80 with DISGUISE set, sent as 85.
 * The court's varbits (3898-3900, 3907, 3911-3916) are the trial's own and are not saved: leaving it starts it over.
 */
const STAGE = Object.freeze({
  NOT_STARTED: 0,
  STARTED: 5, // Gossip's "Start the King's Ransom quest?" Yes. (t174)
  INVESTIGATE: 10, // the mansion guard heard out (t238)
  EVIDENCE_SHOWN: 15, // his talk after the third piece of evidence (t925)
  HISTORY: 20, // Gossip's topics open (t946)
  ANNA_KNOWN: 25, // Gossip on Anna heard out (t971)
  ATTORNEY: 30, // Anna's offer taken (t1190)
  VERDICT: 35, // not guilty (t1796)
  STATUE: 40, // Anna's directions heard out (t1921)
  JAIL: 45, // knocked out by Morgan (t2019)
  PLAN: 50, // Merlin's "What do we do now?" (t2100)
  LIFTING: 55, // the knights lift Merlin (t2182); three ticks long
  MERLIN_OUT: 60, // (t2185)
  CELL_OPEN: 65, // the lock picked (t2552)
  GRAIL: 70, // the eighth box (t3300)
  CROMPERTY: 75, // the wizard heard out (t3388)
  ARTHUR_FREED: 80, // (t3663)
  COMPLETE: 85, // saved value; live's 90 (t3819)
});
/** Live's value once Arthur has his disguise (t3710). */
const DISGUISED_VALUE = 85;
const COMPLETE_VALUE = 90;

const VARP_STAGE = 1049;
const VARBIT = Object.freeze({
  STAGE: 3888, WINDOW: 3889, CLUE_FORM: 3890, CLUE_NOTE: 3891, CLUE_ARMOUR: 3892, CHAT_CHOICE: 3893,
  ANSWER_1: 3894, GOOD: 3898, BAD: 3899, THREAD: 3900, POSITION_1: 3901, TUMBLER: 3905, GUESSES: 3906, WITNESS: 3907,
  JUNK_1: 3917,
});

/** Evidence shown to the guard. */
const EVIDENCE = Object.freeze({ FORM: 1, NOTE: 2, ARMOUR: 4, ALL: 7 });
/** The knights' emptied pockets: saved bit and varbit (kr_knight1_junk ... kr_knight6_junk). */
const POCKETS = Object.freeze({
  lancelot: { bit: 1, varbit: 3922 }, pelleas: { bit: 2, varbit: 3917 }, gawain: { bit: 4, varbit: 3921 },
  tristram: { bit: 8, varbit: 3918 }, kay: { bit: 16, varbit: 3920 }, bedivere: { bit: 32, varbit: 3919 },
});
const ATTRIBUTE = Object.freeze({
  EVIDENCE: "quest.kings_ransom.evidence",
  POCKETS: "quest.kings_ransom.handouts",
  DISGUISE: "quest.kings_ransom.disguise-given",
  WINDOW: "quest.kings_ransom.window", // 1 broken
  RUDE: "quest.kings_ransom.gossip-snubbed", // "Don't tell him."
  SCROLL: "quest.kings_ransom.scroll-given", // kr_chat_choice
});

function createState(api, quest) {
  const stage = (player) => quest().getStage(player);
  const number = (player, key) => Number(player.getAttribute(key)) || 0;
  const varbit = (player, id, value) => player.getPacketSender().sendVarbit(id, value | 0);

  let setting = false;
  /** Only forward: a line heard twice never takes the quest back. */
  function advance(player, to) {
    if (stage(player) >= to) return false;
    setting = true;
    try { quest().setStage(player, to); } finally { setting = false; }
    return true;
  }

  const evidence = (player) => number(player, ATTRIBUTE.EVIDENCE);
  function showEvidence(player, bit) {
    player.setAttribute(ATTRIBUTE.EVIDENCE, evidence(player) | bit);
    syncEvidence(player);
  }

  function syncEvidence(player) {
    const shown = stage(player) >= STAGE.COMPLETE ? 0 : evidence(player);
    varbit(player, VARBIT.CLUE_FORM, shown & EVIDENCE.FORM ? 1 : 0);
    varbit(player, VARBIT.CLUE_NOTE, shown & EVIDENCE.NOTE ? 1 : 0);
    varbit(player, VARBIT.CLUE_ARMOUR, shown & EVIDENCE.ARMOUR ? 1 : 0);
  }

  const emptied = (player, knight) => (number(player, ATTRIBUTE.POCKETS) & POCKETS[knight].bit) !== 0;
  function empty(player, knight) {
    player.setAttribute(ATTRIBUTE.POCKETS, number(player, ATTRIBUTE.POCKETS) | POCKETS[knight].bit);
    varbit(player, POCKETS[knight].varbit, 1);
  }

  const disguised = (player) => player.getAttribute(ATTRIBUTE.DISGUISE) === true;
  function disguise(player) {
    player.setAttribute(ATTRIBUTE.DISGUISE, true);
    varbit(player, VARBIT.STAGE, DISGUISED_VALUE);
  }

  function flag(player, key, id, value = 1) {
    player.setAttribute(key, value);
    if (id) varbit(player, id, value);
  }

  /** Morgan's hold: the gates and doors throw the player back in the cell until Arthur is on his way out. */
  const hunted = (player) => stage(player) >= STAGE.JAIL && stage(player) <= STAGE.ARTHUR_FREED && !disguised(player);

  /** What the player must have done to stand at a stage they did not play to (::quest, a quest pack). */
  function implied(player) {
    const now = stage(player);
    if (now <= STAGE.STARTED) for (const key of Object.values(ATTRIBUTE)) player.setAttribute(key, undefined);
    else if (now >= STAGE.EVIDENCE_SHOWN) player.setAttribute(ATTRIBUTE.EVIDENCE, EVIDENCE.ALL);
    if (now < STAGE.ARTHUR_FREED) player.setAttribute(ATTRIBUTE.DISGUISE, undefined);
  }

  function sync(player) {
    const now = stage(player);
    const done = now >= STAGE.COMPLETE;
    // A logout as the knights lifted Merlin, and the saves from before this stage was told apart.
    if (now === STAGE.LIFTING) advance(player, STAGE.MERLIN_OUT);
    syncEvidence(player);
    varbit(player, VARBIT.CHAT_CHOICE, !done && number(player, ATTRIBUTE.SCROLL) ? 1 : 0);
    varbit(player, VARBIT.WINDOW, done ? 2 : number(player, ATTRIBUTE.WINDOW));
    for (const [knight, { varbit: id }] of Object.entries(POCKETS)) varbit(player, id, !done && emptied(player, knight) ? 1 : 0);
  }

  return {
    stage, advance, varbit, evidence, showEvidence, emptied, empty, disguised, disguise, flag, hunted, implied, sync,
    setting: () => setting, is: (player, key) => number(player, key) !== 0,
  };
}

const varbitValue = (stage, disguised) => stage >= STAGE.COMPLETE ? COMPLETE_VALUE
  : stage === STAGE.ARTHUR_FREED && disguised ? DISGUISED_VALUE : stage;

module.exports = { createState, varbitValue, STAGE, VARBIT, VARP_STAGE, EVIDENCE, POCKETS, ATTRIBUTE };
