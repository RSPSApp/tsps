/**
 * Rag and Bone Man I and II: their journals and the Wish-list (loc 14010), as the two rev 243 recordings show them (I
 * t1236; II t382 before the list is read, t414 after, t5321 with bones handed in). @qj_normal@ and @qj_highlight@ are
 * sent as the colours they stand for.
 *
 * Ours: a finished quest's journal, which neither recording opened, is the last one struck through with the usual
 * closing line. The Wish-list shows quest II's bones from quest I's end on (Wiki, Transcript:Wish-list); the scroll was
 * recorded in quest II only, and quest I's names are laid out the same way.
 */
const { ATTRIBUTE, STAGE_COMPLETE, STAGE_STARTED, VARBIT } = require("./Common.RagAndBoneMan");

const NAVY = "<col=000080>";
const DARK_RED = "<col=800000>";
const H = (text) => `@qj_highlight@${text}@qj_normal@`;
const colours = (line) => line.replace(/@qj_normal@/g, NAVY).replace(/@qj_highlight@/g, DARK_RED);
const strike = (line) => (line === "" || line.startsWith("<str>") ? line : `<str>${line.replace(/@qj_[a-z]+@/g, "")}`);

const FIRST = [
  "<str>I spoke with an Odd Old Man living in Silvarea. He told me he",
  "<str>was collecting Bones and asked for my help in doing so.",
  `@qj_normal@I need to bring the ${H("Odd Old Man")} the ${H("Bones")} of various`,
  "@qj_normal@creatures. However, I will first need to polish them. To do so, I",
  `@qj_normal@need to get an ${H("Empty Pot")}, fill it with ${H("Vinegar")}, add the ${H("Bone")},`,
  `@qj_normal@and then boil it on a ${H("Range")} or ${H("Fire")}. Apparently, ${H("Fortunato")} in`,
  `${H("Draynor Village")} can sort me out with some ${H("Vinegar")}.`,
];
const SECOND_INTRO = [
  `@qj_normal@I spoke with the ${H("Odd Old Man")} living in ${H("Silvarea")}, and he told me`,
  `@qj_normal@he had more ${H("Bones")} he wanted collecting. I will once again need`,
];
const SECOND_UNREAD = [
  ...SECOND_INTRO,
  `@qj_normal@to bring him the ${H("Bones")} of various creatures. I should check`,
  `@qj_normal@the ${H("List")} on the wall of his hut to see what he needs.`,
];
const SECOND = [
  ...SECOND_INTRO,
  `@qj_normal@to bring him the ${H("Bones")} of various creatures. However, I will`,
  `@qj_normal@first need to polish them. To do so, I need to get an ${H("Empty Pot")},`,
  `@qj_normal@fill it with ${H("Vinegar")}, add the ${H("Bone")}, and then boil it on a ${H("Range")} or`,
  `@qj_normal@${H("Fire")}. ${H("Fortunato")} in ${H("Draynor Village")} can sort me out with some`,
  `${H("Vinegar")}.`,
];
const OWED = ["", `@qj_normal@I still need to deliver ${H("Polished Bones")} from the`, "@qj_normal@following creatures:"];

function createJournal(common) {
  const { openLongScroll } = require("../QuestRuntime");
  const { first, second, flag, setFlag } = common;

  function build(player, collection, intro, notStarted) {
    const stage = collection.stage(player);
    if (stage < STAGE_STARTED) return notStarted;
    if (stage >= STAGE_COMPLETE) {
      return [...intro.map(strike), "", ...collection.bones.map((bone) => strike(bone.label)), "", "<col=ff0000>QUEST COMPLETE!"];
    }
    return [...intro, ...OWED, ...collection.names(player, H)].map(colours);
  }

  function buildFirst(player) {
    return build(player, first, FIRST, [
      `I can start this quest by speaking to the ${DARK_RED}Odd Old Man</col> in`,
      `${DARK_RED}Silvarea</col>, north-east of ${DARK_RED}Varrock</col>.`,
    ]);
  }

  function buildSecond(player) {
    if (second.active(player) && !flag(player, ATTRIBUTE.CHECKED_LIST)) return SECOND_UNREAD.map(colours);
    return build(player, second, SECOND, [
      `I can start this quest by speaking to the ${DARK_RED}Odd Old Man</col> in`,
      `${DARK_RED}Silvarea</col> after completing ${DARK_RED}Rag and Bone Man I</col>.`,
    ]);
  }

  function readWishList({ player }) {
    if (second.active(player)) setFlag(player, ATTRIBUTE.CHECKED_LIST, VARBIT.CHECKED_LIST);
    openLongScroll(player, "", (first.complete(player) ? second : first).names(player));
  }

  return { buildFirst, buildSecond, readWishList };
}

module.exports = { createJournal };
