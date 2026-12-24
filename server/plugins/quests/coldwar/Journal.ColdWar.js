/**
 * Cold War's journal. Live builds it from the stage and the player's answers, so it is composed here from the
 * blocks in data/journal.json: `sections.history` (each block's lines show, struck through, once the stage passes the
 * block's `from`), then the current task (`sections.current`). The capture's snapshots (`recorded`, varbit 3293 is the
 * key) are what each block is cut from; the blocks marked `ours` are written where no capture opened the journal.
 * Live colours its text with the client macros @qj_normal@ (navy) and @qj_highlight@ (dark red); they are sent as
 * the colours they stand for.
 */
const DATA = require("./data/journal.json");
const { STAGE } = require("./State.ColdWar");

const NAVY = "<col=000080>";
const DARK_RED = "<col=800000>";
const SECTIONS = DATA.sections;

/** The plain start sentence QuestRuntime's quest-list overview reads (ours: the old journal's). */
const NOT_STARTED = [
  `I can start this quest by talking to ${DARK_RED}Larry</col> at the`,
  `${DARK_RED}Ardougne Zoo</col>.`,
];

/** The greeting's journal words for an emote button (the capture's "cheer, then bow and shiver" at 5,4,1). */
const EMOTE_WORDS = [null, "shiver", "spin", "clap", "bow", "cheer", "wave", "preen", "flap"];

function colours(line) {
  return String(line).replace(/@qj_normal@/g, NAVY).replace(/@qj_highlight@/g, DARK_RED);
}

function strike(line) {
  if (line.startsWith("<str>")) return line;
  return `<str>${String(line).replace(/@qj_[a-z]+@/g, "").replace(/<col=[0-9a-f]+>/gi, "")}`;
}

function greetingWords(moves) {
  if (!moves) return "do the greeting";
  const [a, b, c] = moves.map((id) => EMOTE_WORDS[id] ?? "move");
  return `${a}, then ${b} and ${c}`;
}

/**
 * The block's lines, or none: `flight` needs that bit of the zoo penguin's flights, `farmer` that answer about Fred.
 */
function blockLines(block, facts) {
  if (block.flight && (facts.flights & block.flight) === 0) return [];
  if (block.farmer && facts.farmer !== block.farmer) return [];
  return block.lines.map((line) => line.replace("{greeting}", greetingWords(facts.greeting)));
}

/** Stage 5: the materials, struck once carried (live's unheld style is unknown; ours, highlighted). */
function materials(facts) {
  const lines = [SECTIONS.materials.header];
  for (const [text, key, amount] of SECTIONS.materials.items) {
    const held = (facts.carried?.(facts.items?.[key]) ?? 0) >= amount;
    lines.push(held ? `<str>${text}` : `${SECTIONS.materials.missingPrefix}${text}`);
  }
  return lines;
}

/** `facts`: { greeting, flights, farmer, carried(itemId), items: { OAK_PLANK: id, ... } }. */
function buildJournal(stage, facts = {}) {
  if (stage <= STAGE.NOT_STARTED) return NOT_STARTED;
  const lines = [...SECTIONS.intro];
  if (stage < STAGE.HIDE_BUILT) {
    lines.push(...materials(facts), ...SECTIONS.road5);
    return lines.map(colours);
  }
  for (const block of SECTIONS.history) {
    if (stage >= block.from) lines.push(...blockLines(block, facts).map(strike));
  }
  if (stage >= STAGE.COMPLETE) return [...lines, "", "<col=ff0000>QUEST COMPLETE!"];
  const current = currentFor(stage);
  return [...lines, ...(current?.lines ?? [])].map(colours);
}

function currentFor(stage) {
  let found = null;
  for (const key of Object.keys(SECTIONS.current).map(Number).sort((a, b) => a - b)) {
    if (key <= stage) found = SECTIONS.current[String(key)];
  }
  return found;
}

module.exports = { buildJournal, greetingWords, NOT_STARTED };
