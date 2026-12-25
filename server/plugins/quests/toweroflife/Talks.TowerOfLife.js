/**
 * Tower of Life's talks as live sends them: the words, how many lines one chatbox holds and each chat head's animation
 * (data/tower-of-life-talks.json; the recordings and ticks are in docs/quests/tower-of-life/README.md, "Public
 * recordings"). The transcript page keeps the order, the menus and the steps' ids.
 *
 * The data lists each talk's boxes in order: `[speaker, words, head, wiki]`. `wiki` is there where the page differs: the
 * lines of the page the box stands for, or an empty list for a box the page leaves out, which plays after the one before it.
 */
const TALKS = require("../data/tower-of-life-talks.json");

const PLAYER = "player";
const BREAK = "<br>";

const stepFor = ([speaker, words, head]) => speaker === PLAYER
  ? { player: words, expression: head }
  : { type: "line", speaker, text: words, expression: head };
const lineKey = (speaker, words) => `${speaker}|${words}`;

/** One talk's boxes by the page's lines: { words, head, then } for the first line of a box, null for its other lines. */
function indexTalk(boxes) {
  const lines = new Map();
  let last = null;
  for (const box of boxes) {
    const [speaker, words, head, wiki = [words]] = box;
    if (!wiki.length) {
      last.then.push(stepFor(box));
      continue;
    }
    last = { words, head, then: [] };
    lines.set(lineKey(speaker, wiki[0]), last);
    for (const rest of wiki.slice(1)) lines.set(lineKey(speaker, rest), null);
  }
  return lines;
}

const LINES = new Map(Object.entries(TALKS).map(([variant, boxes]) => [variant, indexTalk(boxes)]));

/** `npc-dialogue:line`: the recorded box for a line of the page; a line no recording shows (`unrecorded`, too) stays as the Wiki has it. */
function speak(request) {
  const { step, playing } = request;
  if (request.unrecorded) return;
  const words = step?.player ?? step?.npc ?? step?.text;
  const speaker = typeof step?.player === "string" ? PLAYER : step?.speaker ?? request.definition?.getName?.();
  const box = LINES.get(playing?.variant)?.get(lineKey(speaker, words));
  if (box === undefined) return;
  if (box === null) {
    request.skip = true;
    return;
  }
  // The handlers before this one may have rewritten the words for the player's own state.
  if (request.text === words) request.text = box.words;
  if (request.text.includes(BREAK)) request.boxes = [request.text];
  request.expression = box.head;
  if (box.then.length) request.steps = [...(request.steps ?? []), ...box.then];
}

module.exports = { speak };
