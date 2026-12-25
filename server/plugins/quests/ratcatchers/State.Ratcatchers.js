/**
 * Ratcatchers' stages, what is saved beside them, and the varbits the client reads.
 *
 * The durable stages are the plugin's own (saved accounts hold them). Live's `ratcatch_var` (varbit 1404) moves in
 * smaller steps: `WIRE` gives each stage's value and `mark` holds a value between two stages, saved, so a relog shows
 * the same one. Every value and the line or action it moves on is from the user's two revision 243 recordings (local
 * 1003249 and 1003250): 5 10 15 20 25 30 35 (40) 45 50 55 57 60 65 70 75 80 85 90 95 100 105 110 115 120 125 127.
 * 40 is only in 1003250, which left the mansion by its trellis; 1003249 teleported away and went from 35 to 45.
 */
const VARP = 607;
const VARBIT = Object.freeze({
  STAGE: 1404, // ratcatch_var
  WITHDRAW: 1403, // ratcatch_withdrawfrom_kingrat
  HOLES: 1405, // ratcatch_ratholes, a bit a hole
  HOLE: [1406, 1407, 1408, 1409], // ratcatch_rathole_1..4
  CAT_KNOWS_DRILL: 1410,
  CAT_AIRED: 1422, // ratcatch_cathas_expressed
  OMETER: 1423, // ratcatch_ometer: rats caught in the task under way
  PARTY_RAT_OFF: [1424, 1425, 1426, 1427, 1428, 1429], // vc_raton_off1..6, each hides its rat's multinpc
  CAUGHT: 14605, // ratcatch_guards_caught
  BUSY: 12393,
});

const STAGE = Object.freeze({
  STARTED: 1, SISTERS_TASK: 2, RATS_CAUGHT: 3, JIMMY_TASK: 4, AT_MANOR: 5, MANOR_CLEARED: 6, JIMMY_TOLD: 7, JACK_TASK: 8,
  HOLES_POISONED: 9, POX_POISONED: 10, HAS_ANTIPOISON: 11, JACK_TOLD: 12, KING_RAT_KILLED: 13, JACK_TOLD_2: 14, JOE_TASK: 15,
  RATS_SMOKED: 16, JOE_TOLD: 17, FELKRASH_TASK: 18, STORY_HEARD: 19, HAS_CHARM: 20, RATS_CHARMED: 21, COMPLETE: 22,
});
/** `ratcatch_var` at each stage, by index. */
const WIRE = Object.freeze([0, 5, 10, 20, 25, 30, 35, 45, 50, 55, 60, 70, 80, 85, 90, 95, 100, 105, 110, 115, 120, 125, 127]);

const ATTRIBUTE = Object.freeze({
  RATS: "quest.ratcatchers.rats",
  PARTY_RATS: "ratcatchers:upper-floor-rat-flags",
  HOLES: "quest.ratcatchers.holes",
  SMOKE: "quest.ratcatchers.smoke",
  MARK: "quest.ratcatchers.mark",
  CHECKPOINT: "quest.ratcatchers.checkpoint",
  CURED: "quest.ratcatchers.antipoison-made",
  FIGHTING_CAT: "quest.ratcatchers.fighting-cat",
});
const RATS_TO_CATCH = 8;
const PARTY_RATS = 6;
/** The saved smoke bits: the cat has seen the smoke, and has offered its help. */
const SMOKE = Object.freeze({ SEEN: 1, OFFERED: 2 });

const bits = (mask) => { let count = 0; for (let rest = mask; rest; rest &= rest - 1) count++; return count; };

module.exports = function createState(api) {
  let quest = null;
  const number = (player, key) => Number(player.getAttribute(key)) || 0;
  const varbit = (player, id, value) => player.getPacketSender().sendVarbit(id, value);

  const stage = (player) => quest?.getStage(player) ?? 0;
  const ratsCaught = (player) => number(player, ATTRIBUTE.RATS);
  const partyRats = (player) => number(player, ATTRIBUTE.PARTY_RATS);
  const holes = (player) => number(player, ATTRIBUTE.HOLES);
  const smoke = (player) => number(player, ATTRIBUTE.SMOKE);

  /** The wire value of a stage: a saved mark counts only between its stage's value and the next. */
  function wire(value, player) {
    const base = WIRE[value] ?? 0;
    if (!player || value <= 0) return base;
    const mark = value === STAGE.SISTERS_TASK && ratsCaught(player) >= RATS_TO_CATCH ? 15 : number(player, ATTRIBUTE.MARK);
    return mark > base && mark < (WIRE[value + 1] ?? base) ? mark : base;
  }
  const progress = (player) => wire(stage(player), player);

  function mark(player, value) {
    player.setAttribute(ATTRIBUTE.MARK, value);
    varbit(player, VARBIT.STAGE, progress(player));
  }

  /** What a task counts starts afresh with it. */
  const RESETS = {
    [STAGE.STARTED]: [ATTRIBUTE.RATS, ATTRIBUTE.PARTY_RATS, ATTRIBUTE.HOLES, ATTRIBUTE.SMOKE, ATTRIBUTE.MARK, ATTRIBUTE.CHECKPOINT, ATTRIBUTE.CURED],
    [STAGE.SISTERS_TASK]: [ATTRIBUTE.RATS],
    [STAGE.JIMMY_TASK]: [ATTRIBUTE.PARTY_RATS, ATTRIBUTE.CHECKPOINT],
    [STAGE.JACK_TASK]: [ATTRIBUTE.HOLES],
    [STAGE.JOE_TASK]: [ATTRIBUTE.SMOKE],
  };

  function setStage(player, value) {
    for (const key of RESETS[value || STAGE.STARTED] ?? []) player.setAttribute(key, 0);
    quest.setStage(player, value);
    syncTask(player);
  }

  /** Moves on only from `from`: a conversation replayed or overtaken changes nothing. */
  function advance(player, from, to) {
    if (stage(player) !== from) return false;
    setStage(player, to);
    return true;
  }

  function ometer(player) {
    const at = stage(player);
    if (at === STAGE.SISTERS_TASK && ratsCaught(player) < RATS_TO_CATCH) return ratsCaught(player);
    return at === STAGE.JIMMY_TASK || at === STAGE.AT_MANOR ? bits(partyRats(player)) : 0;
  }

  function syncTask(player) {
    varbit(player, VARBIT.OMETER, ometer(player));
    const caught = partyRats(player);
    VARBIT.PARTY_RAT_OFF.forEach((id, index) => varbit(player, id, (caught >> index) & 1));
    const poisoned = holes(player);
    varbit(player, VARBIT.HOLES, poisoned);
    VARBIT.HOLE.forEach((id, index) => varbit(player, id, (poisoned >> index) & 1));
    varbit(player, VARBIT.CAT_KNOWS_DRILL, smoke(player) & SMOKE.SEEN ? 1 : 0);
    varbit(player, VARBIT.CAT_AIRED, smoke(player) & SMOKE.OFFERED ? 1 : 0);
  }

  for (const key of Object.values(ATTRIBUTE)) api.persistAttribute(key, 0);

  return {
    attach: (handle) => { quest = handle; },
    quest: () => quest,
    stage, progress, wire, mark, setStage, advance, ratsCaught, partyRats, holes, smoke, ometer, syncTask, varbit,
  };
};

Object.assign(module.exports, { VARP, VARBIT, STAGE, WIRE, ATTRIBUTE, RATS_TO_CATCH, PARTY_RATS, SMOKE });
