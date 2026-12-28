/**
 * A quest's talks boxed as live boxes them. Some NPCs speak in bits that build up in one chatbox: "Want..." over two
 * blank rows, then "Want... / no, need...", then all three (rsprox.com abe1d53a86db4e51a35670b2036b509b ticks
 * 2356-2358). The Wiki writes most of those bits as lines of their own.
 *
 * `chats` is { speaker: { words: chat-head animation } }: the speaker as the transcript names them, "player", or
 * "message" for message boxes (null: they have no head). "<br>" parts the bits; a player's box is shown whole. A bit in
 * braces is one live says that the transcript leaves out ("{No, not yet...}<br>Kovac think we need to set up a mould."):
 * it is shown in its place, and the transcript's own bits find the box.
 */
const PLAYER = "player", MESSAGE = "message", NAME = "[player name]";
const BREAK = "<br>", BLANK_ROW = "<br> ";
/** The question and calm heads for one row; the next ones are for two, three and four. */
const QUESTION_HEAD = 554, CALM_HEAD = 588, HEADS_BY_ROWS = 4;

const rowsOf = (text) => text.split(BREAK).length;
const LIVE_ONLY = /^\{(.*)\}$/;
/** The words the transcript has for a recorded box: its bits without the live-only ones. */
const transcriptWords = (recorded) => recorded.split(BREAK).filter((bit) => !LIVE_ONLY.test(bit)).join(BREAK);
/** The bits a recorded box shows, each { bit, live } (live: not in the transcript). */
const bitsOf = (recorded) => recorded.split(BREAK).map((bit) => ({ bit: bit.replace(LIVE_ONLY, "$1"), live: LIVE_ONLY.test(bit) }));
const wordsOf = (step) => step?.player ?? step?.npc ?? (step?.type === "line" || step?.type === MESSAGE ? step.text : undefined);
const speakerOf = (step, npcName) => typeof step.player === "string" ? PLAYER : step.type === MESSAGE ? MESSAGE : step.speaker ?? npcName;

module.exports = function recordedChats(chats, ChatTextLayout) {
  /** The chatboxes that `bits` build up to, each padded with blank rows to the height of the last. */
  function buildUp(bits) {
    const rows = bits.map((bit) => ChatTextLayout.wrap(bit).join(BREAK));
    const total = rowsOf(rows.join(BREAK));
    return rows.map((_, i) => {
      const shown = rows.slice(0, i + 1).join(BREAK);
      return shown + BLANK_ROW.repeat(total - rowsOf(shown));
    });
  }

  /** Each recorded box by its words in one line, as the transcript writes some ("Woah... What is this place?"). */
  const lines = Object.fromEntries(Object.entries(chats).map(([speaker, recorded]) =>
    [speaker, new Map(Object.entries(recorded).map(([words, head]) => [words.replaceAll(BREAK, " "), { words, head }]))]));

  /** Each speaker's recorded boxes by the transcript's words for them. */
  const byTranscript = Object.fromEntries(Object.entries(chats).map(([speaker, recorded]) =>
    [speaker, new Map(Object.entries(recorded).map(([words, head]) => [transcriptWords(words), { words, head }]))]));

  /**
   * The longest recorded box that `steps` fill from `at` on, one bit a step: { steps, recorded, head }. One step is a
   * box of its own only where live adds bits to it.
   */
  function boxAt(steps, at) {
    const speaker = wordsOf(steps[at]) === undefined ? undefined : speakerOf(steps[at]);
    const recorded = byTranscript[speaker] ?? new Map();
    let words = wordsOf(steps[at]), found = null;
    for (let i = at; i < steps.length && wordsOf(steps[i]) !== undefined && speakerOf(steps[i]) === speaker; i++) {
      if (i > at) words += BREAK + wordsOf(steps[i]);
      const box = recorded.get(words);
      if (box && (i > at || box.words !== words)) found = { steps: i - at + 1, recorded: box.words, head: box.head };
    }
    return found;
  }

  /** A copy of the steps (menus and nested steps too), each bit of a built-up box with the chatbox it shows, `box`. */
  function boxed(steps) {
    const result = steps.map((step) => ({
      ...step,
      ...(step.steps && { steps: boxed(step.steps) }),
      ...(step.options && { options: step.options.map((option) => option.steps ? { ...option, steps: boxed(option.steps) } : option) }),
    }));
    for (let at = 0; at < result.length; at++) {
      const box = boxAt(result, at);
      if (!box) continue;
      // The live-only bits become steps of their own, spoken as the box's first transcript step is.
      const own = result.slice(at, at + box.steps);
      let next = 0;
      const steps = bitsOf(box.recorded).map(({ bit, live }) => {
        if (!live) return own[next++];
        const { id, styled, ...like } = own[0];
        return like.player !== undefined ? { ...like, player: bit } : like.npc !== undefined ? { ...like, npc: bit } : { ...like, text: bit };
      });
      buildUp(steps.map((step) => step.styled ?? wordsOf(step))).forEach((text, i) => { steps[i].box = { text, head: box.head }; });
      result.splice(at, box.steps, ...steps);
      at += steps.length - 1;
    }
    return result;
  }

  /** Gives a spoken line (npc-dialogue:line) its recorded chatboxes and head. */
  function speak(request) {
    const { step, player } = request, words = wordsOf(step);
    if (step?.box) {
      request.boxes = [step.box.text];
      request.expression = step.box.head;
      return;
    }
    if (words === undefined) return;
    const speaker = speakerOf(step, request.definition?.getName?.()), line = lines[speaker]?.get(words);
    if (!line) return;
    request.expression = line.head;
    const said = line.words.replaceAll(NAME, () => player.getDisplayName());
    if (line.words !== words) request.boxes = speaker === PLAYER ? [said] : buildUp(said.split(BREAK));
    // A name can take the line to another row than the recorded player's did.
    if (words.includes(NAME)) {
      const first = line.head < QUESTION_HEAD + HEADS_BY_ROWS ? QUESTION_HEAD : CALM_HEAD;
      const rows = request.boxes ? rowsOf(request.boxes.at(-1)) : ChatTextLayout.wrap(said).length;
      request.expression = first + Math.min(rows, HEADS_BY_ROWS) - 1;
    }
  }

  /** Gives a message box (npc-dialogue:action, `kind: "message"`) its recorded text. */
  function show(action) {
    if (action.step?.box) action.text = action.step.box.text;
  }

  /** The head the player says these words with, where a recording has them. */
  const playerHead = (words) => chats.player?.[words];

  return { boxed, speak, show, playerHead };
};
