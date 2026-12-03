/**
 * Sins of the Father: what live writes on a dialogue line (RSProx captures 102, 1637, local 100913,
 * 101499 and 1140). One table drives every such stage or flag: a talk closed before the line leaves
 * it unwritten, and playing the talk again reaches it.
 *
 * A row is a line of the transcript and what it writes:
 * - `by`: PLAYER or the speaker's name; `line`: the transcript text (a string must match exactly).
 * - `stage` with `from`: the stage is set when the player's stage is at least `from` and below it.
 * - `flag` with `from` and `stage` omitted: a named callback of the plugin (a sub-varbit).
 * - `before`: written as the line opens. Otherwise it is written when the line is continued, the
 *   tick live sends the varbit.
 * - `box`: a message row drawn as a mesbox, written on its continue.
 */
const STAGE = require("./Stages.SinsOfTheFather");

const PAGE = "Sins of the Father";
const PLAYER = "player";
const MESSAGE = "message";

const LINES = [
  { by: "Veliaf Hurtz", line: /^We'll split up\./, stage: STAGE.SPLIT_UP, from: STAGE.STARTED },
  { by: PLAYER, line: "Wait... you mean to say you weren't drinking?", stage: STAGE.HAMELN, from: STAGE.STARTED },
  { by: PLAYER, line: /^Part of my work requires me to inspect/, stage: STAGE.CARL_ASKED, from: STAGE.HAMELN },
  { by: MESSAGE, line: /^The barrel is almost empty\./, stage: STAGE.BARREL, from: STAGE.CARL_ASKED, box: true },
  { by: PLAYER, line: "Alright then Carl. Let's see what you're hiding...", stage: STAGE.FOLLOWING, from: STAGE.CARL_ASKED, before: true },
  { by: PLAYER, line: /^The dungeon Carl\? /, stage: STAGE.CARL_DONE, from: STAGE.FOLLOWING },
  { by: PLAYER, line: "Fair enough, so what now?", stage: STAGE.VELIAF_REPORTED, from: STAGE.LAB_DESTROYED },
  // The report's other branch has no "so what now?" of its own (ours).
  { by: PLAYER, line: "Thank you, Veliaf. So, what's our next move?", stage: STAGE.VELIAF_REPORTED, from: STAGE.LAB_DESTROYED },
  { by: "Veliaf Hurtz", line: "Not yet, I thought it best to wait for you.", stage: STAGE.PATERDOMUS, from: STAGE.VELIAF_REPORTED },
  { by: PLAYER, line: "Perfect. Sounds like that's where we should head next then.", stage: STAGE.WOODS_LEAD, from: STAGE.VELIAF_REPORTED },
  { by: "Drezel", line: "That's right. In the Haunted Woods.", stage: STAGE.FIND_IVAN, from: STAGE.VELIAF_REPORTED },
  { by: "Ivan Strom", line: "We? Is Veliaf with you?", stage: STAGE.WOODS_TALK, from: STAGE.FIND_IVAN },
  { by: "Vanescula Drakan", line: "Incidentally, should you fail to attend...", stage: STAGE.VANESCULA_OFFER, from: STAGE.FIND_IVAN },
  { by: PLAYER, line: "What's our plan?", stage: STAGE.ESCORT, from: STAGE.MEETING_DONE },
  { by: PLAYER, line: "I guess we'd better get going then.", stage: STAGE.BOAT_READY, from: STAGE.ESCORT_DONE },
  { by: "Safalaan Hallow", line: /time is in short supply these days\..*Are we ready\?$/, stage: STAGE.MEETING_READY, from: STAGE.GRAVEYARD },
  { by: "Vanescula Drakan", line: /^Very well\. Safalaan, .*if you'll please join me\.$/, stage: STAGE.MEETING_OVER, from: STAGE.GRAVEYARD },
  { by: PLAYER, line: "I bet I can get it open.", stage: STAGE.PUZZLE_READY, from: STAGE.MEETING_OVER },
  { by: "Safalaan Hallow", line: "Now, both of you leave. I need some time alone.", stage: STAGE.CONVINCING, from: STAGE.PUZZLE_DONE, before: true },
  { by: PLAYER, line: "Oh. That was easy. I was expecting you to disagree with him.", flag: "vertidaConvinced" },
  { by: PLAYER, line: /^I can't promise there won't be losses\./, flag: "kaelConvinced" },
  { by: PLAYER, line: /^You make a fair point\. I take it you're happy to work with Vanescula then\?$/, flag: "radigadConvinced" },
  { by: PLAYER, line: "So you don't support the plan?", flag: "polmafiAsked" },
  { by: PLAYER, line: "A pleasant thought. So, are you still against the plan?", flag: "polmafiConvinced" },
  { by: PLAYER, line: /^It seems you're not alone with that sentiment\./, flag: "ivanConvinced" },
  { by: PLAYER, line: "So you won't work with her?", flag: "veliafAsked" },
  { by: PLAYER, line: /^It's in sector six of Meiyerditch/, stage: STAGE.LAB_PLAN, from: STAGE.CONVINCED },
  { by: PLAYER, line: "I guess you're right.", stage: STAGE.LAB_READY, from: STAGE.LAB_PLAN },
  { by: "Safalaan Hallow", line: /^Afraid so\. My poor back simply can't take it\./, stage: STAGE.RESEARCH_HUNT, from: STAGE.BLOODVELD_DEAD },
  { by: PLAYER, line: "Sure. Here you go.", stage: STAGE.BOOK_GIVEN, from: STAGE.BOOK_FOUND },
  { by: "Safalaan Hallow", line: /^That's right\. He and the others have gone back to the Meiyerditch hideout/, stage: STAGE.DISGUISE_BRIEF, from: STAGE.BOOK_GIVEN },
  { by: PLAYER, line: /^I need to look like a vampyre noble\./, stage: STAGE.DISGUISE_ASKED, from: STAGE.DISGUISE_BRIEF },
  { by: "Safalaan Hallow", line: "So we kill Damien and use his blood. Sounds good to me.", stage: STAGE.DISGUISE_READY, from: STAGE.DISGUISE_BRIEF },
  { by: "Veliaf Hurtz", line: /^Looks like it\. I think we can get in through the dungeon\./, stage: STAGE.DAMIEN_READY, from: STAGE.DISGUISE_READY, before: true },
  { by: PLAYER, line: "Looks like it.", stage: STAGE.DARKMEYER_PLAN, from: STAGE.DAMIEN_DONE },
  { by: "Vanescula Drakan", line: /^I expect you to see many things you consider undesirable/, stage: STAGE.DARKMEYER, from: STAGE.DAMIEN_DONE },
  { by: PLAYER, line: "No.", stage: STAGE.DESMODUS_TASK, from: STAGE.DARKMEYER },
  { by: "Mordan Nikazsi", line: /He has a prison north of the Arboretum\./, stage: STAGE.MORDAN_FOUND, from: STAGE.DESMODUS_TASK },
  { by: "Vyrewatch", line: "Well clear off! These are Lord Jovkai's personal tithes.", stage: STAGE.PRISON_SPOTTED, from: STAGE.MORDAN_FOUND },
  { by: "Sarius Guile", line: /^Forgive me for the interruption, but Lady Vanescula has urgent need of you\./, stage: STAGE.SLAVES_RETURNED, from: STAGE.MORDAN_FOUND },
  { by: PLAYER, line: "I can go in the Arboretum now, then?", stage: STAGE.ARBORETUM, from: STAGE.SLAVES_RETURNED },
  { by: "Vanescula Drakan", line: /^I've given your friend Vertida the required information\./, stage: STAGE.LOGS_GIVEN, from: STAGE.TREE_WEAKENED },
  { by: PLAYER, line: "And then I can attach that to my flail?", stage: STAGE.CRAFTING, from: STAGE.VERTIDA_LOGS },
  { by: PLAYER, line: "I'll see if I can find him.", stage: STAGE.SAFALAAN_WALK, from: STAGE.FLAIL, before: true },
  { by: PLAYER, line: "I understand.", stage: STAGE.READY, from: STAGE.SAFALAAN_BACK },
  { by: "Ivan Strom", line: "Now, please. I'd like to be alone.", stage: STAGE.LAST_WORDS, from: STAGE.VANSTROM_DEAD, before: true },
];

const matches = (pattern, text) => typeof pattern === "string" ? pattern === text : pattern.test(text);

/** Only this quest's transcript; an event built without pages (a test's) is taken as ours. */
const ours = (event) => !event.pages || event.pages.some((entry) => String(entry?.page ?? "").endsWith(PAGE));

/** Runs `write` where the line already had a handler of its own, after it. */
function chain(event, key, write) {
  const previous = event[key];
  event[key] = typeof previous === "function" ? () => { previous(); write(); } : write;
}

module.exports = function createSinsStageLines({ stageOf, advance, flags }) {
  function writer(player, row) {
    if (row.flag) {
      const flag = flags[row.flag];
      return () => flag(player);
    }
    if (stageOf(player) >= row.stage) return null;
    return () => {
      const stage = stageOf(player);
      if (stage >= row.from && stage < row.stage) advance(player, row.stage);
    };
  }

  function attach(event, by, text) {
    if (!event.player || !ours(event)) return;
    for (const row of LINES) {
      if (row.by !== by || !matches(row.line, text)) continue;
      const write = writer(event.player, row);
      if (!write) continue;
      if (row.box) event.box = { statement: true };
      chain(event, row.before ? "before" : "after", write);
    }
  }

  /** "npc-dialogue:line": the speech rows. */
  function handleLine(event) {
    const step = event.step;
    if (!step) return;
    const by = typeof step.player === "string" ? PLAYER : step.speaker;
    attach(event, by, String(step.player ?? step.text ?? step.npc ?? ""));
  }

  /** "npc-dialogue:action": the message rows. */
  function handleMessage(event) {
    if (event.kind !== "message") return;
    attach(event, MESSAGE, String(event.step?.text ?? event.text ?? ""));
  }

  return { handleLine, handleMessage };
};
module.exports.LINES = LINES;
module.exports.PLAYER = PLAYER;
module.exports.MESSAGE = MESSAGE;
