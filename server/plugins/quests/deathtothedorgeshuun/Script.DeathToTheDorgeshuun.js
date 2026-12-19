/**
 * Death to the Dorgeshuun's stages, flags and transcript helpers, shared by its unit files.
 *
 * The words are the "Death to the Dorgeshuun" transcript page's. A conversation is a variant of that page, or a
 * script put together from its steps: `pick(variant, "first words")` is one of its lines, `option(variant, text)`
 * the steps under one of its menu options, and `run(fn)` / `wait(fn)` a step of the quest's own between them.
 */
const PAGE = "Death to the Dorgeshuun";

/** The saved stages. Live's dttd_main (varbit 2258) is sent from them by `wireStage`. */
const STAGE = {
  STARTED: 1, TOURING: 2, TOUR_DONE: 3, INFILTRATING: 4, TRAPDOOR: 5, CAUGHT: 6, JAILED: 7, BODY: 8, TEARS: 9,
  REVIVED: 10, MILL: 11, SIGMUND_DEFEATED: 12, MACHINE_SMASHED: 13, COMPLETE: 14,
};

const BIT = {
  DUKE: 1 << 0, COMMON: 1 << 1, AERECK: 1 << 2, GOBLIN: 1 << 3, SHOP: 1 << 4,
  TALKED_GUARD: 1 << 5, TALKED_JOHANHUS: 1 << 6, TRAPDOOR: 1 << 7, LISTENED: 1 << 8,
  /** Left the hideout by its ladder after the cell ("Zanik? Where are you?"). */
  ESCAPED: 1 << 9,
  BODY_TAKEN: 1 << 10, TEARS_READY: 1 << 11, CRATE: 1 << 12, MET_ZANIK: 1 << 13, HEARD_DEACON: 1 << 14, SUN: 1 << 15,
  /** Zanik waits in the castle cellar instead of following. */
  WAITING: 1 << 16,
  /** Zanik has told the player about the meeting. */
  MEETING: 1 << 17,
  /** The H.A.M. base's hidden trapdoor is unlocked. */
  UNLOCKED: 1 << 18,
  /** The first store-room guard has sent the player away. */
  WARNED: 1 << 19,
  /** Zanik is in the mill cellar: going back down needs no crate. */
  IN_MILL: 1 << 20,
};
const TOUR_BITS = BIT.DUKE | BIT.COMMON | BIT.AERECK | BIT.GOBLIN | BIT.SHOP;

/**
 * dttd_main as live counts it (captured): 1 accepted, 2 met Zanik, 3 she has her robes, 4 the mark told, 5 the
 * trapdoor found, 6 woke in the cell, 7 body laid before Juna, 8 revived, 9 the meeting heard, 10 the mill fight,
 * 11 Sigmund beaten, 12 machine smashed, 13 complete.
 */
const WIRE = [0, 1, 3, 4, 4, 5, 5, 6, 6, 7, 8, 10, 11, 12, 13];
function wireStage(stage, bits) {
  if (stage === STAGE.STARTED && bits & BIT.MET_ZANIK) return 2;
  if (stage === STAGE.REVIVED && bits & BIT.MEETING) return 9;
  return WIRE[stage] ?? stage;
}

const RUN_STEP_ID = "dttd:run";

function createScript(api) {
  const { startTranscript, loadTranscripts } = require("../QuestRuntime");
  const N = api.core.NpcIdentifiers;

  /** The page's speakers the dialogue index does not tie to this quest's own NPCs. */
  const HEADS = {
    Zanik: N.ZANIK_7, Sigmund: N.SIGMUND, "Johanhus Ulsbrecht": N.JOHANHUS_ULSBRECHT_2, "HAM member": N.HAM_MEMBER,
    "H.A.M. Deacon": N.H_A_M_DEACON_2, "Ur-tag": N.UR_TAG_3, Juna: N.JUNA, Guard: N.GUARD_65, Dwarf: N.DWARF_16,
    "Cave goblin guard": N.CAVE_GOBLIN_GUARD, All: N.SIGMUND_6,
  };

  function variant(name) {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[name];
    if (!Array.isArray(steps)) throw new Error(`${PAGE}: no variant ${name}`);
    return steps;
  }

  function branch(id) {
    const steps = loadTranscripts(api)?.[PAGE]?.branches?.[id];
    if (!Array.isArray(steps)) throw new Error(`${PAGE}: no branch ${id}`);
    return steps;
  }

  const words = (step) => step?.player ?? step?.npc ?? step?.text ?? "";

  function find(steps, test) {
    for (const step of steps ?? []) {
      if (!step || typeof step !== "object") continue;
      if (test(step)) return step;
      const inside = find(step.steps, test) ?? find(step.options, test);
      if (inside) return inside;
    }
    return null;
  }

  /** The one line, box or action of `name` whose words start with `prefix`. */
  function pick(name, prefix) {
    const step = find(variant(name), (entry) => !entry.options && !Array.isArray(entry.steps) && words(entry).startsWith(prefix))
      ?? find(variant(name), (entry) => entry.type !== undefined && !entry.options && words(entry).startsWith(prefix));
    if (!step) throw new Error(`${PAGE}: ${name} has no line "${prefix}"`);
    return step;
  }

  /** The menu option `text` of `name`, with its steps. */
  function option(name, text) {
    const found = find(variant(name), (entry) => entry.text === text && Array.isArray(entry.steps) && entry.type === undefined);
    if (!found) throw new Error(`${PAGE}: ${name} has no option "${text}"`);
    return found;
  }

  /** Where a variant stops at a menu's ordinary options: the NPC's own page, which has their answers. */
  const ORDINARY = {
    "a-tour-of-lumbridge-cook": ["Cook (Lumbridge)", "standard-dialogue-after-cook-s-assistant"],
    "a-tour-of-lumbridge-mistag": ["Mistag", "standard-dialogue"],
    "a-tour-of-lumbridge-kazgar": ["Kazgar"],
    "ham-infiltrators-talking-to-ham-guard-near-the-door": ["H.A.M. Guard"],
  };
  const plain = (text) => String(text).toLowerCase().replace(/[^a-z ]/g, "").trim();

  /** `steps` of the variant `name`, with the answers its bare options have on the NPC's own page. */
  function answered(name, steps) {
    const [page, own] = ORDINARY[name] ?? [];
    const source = loadTranscripts(api)?.[page];
    const ordinary = own ? source?.variants?.[own] : source?.steps;
    if (!ordinary) return steps;
    const answer = (option) => {
      if (option.steps?.length) return option;
      const found = find(ordinary, (entry) => entry.steps?.length > 0 && entry.type === undefined && plain(entry.text) === plain(option.text));
      if (found) return { ...option, steps: found.steps };
      // Kazgar asks the question himself here: "Yes please." gets the answer to the player's.
      if (page !== "Kazgar" || option.text !== "Yes please.") return option;
      const guide = find(ordinary, (entry) => entry.type === "message" && entry.text?.startsWith("Kazgar shows you"));
      return { ...option, steps: [{ player: option.text }, guide] };
    };
    return steps.map((step) => (step.options ? { ...step, options: step.options.map(answer) } : step));
  }

  /** A copy of `steps` with `added` after its line starting with `prefix` (a line only the recordings have). */
  function withLine(steps, prefix, added) {
    return steps.flatMap((step) => {
      if (!step || typeof step !== "object") return [step];
      const copy = { ...step };
      if (Array.isArray(step.steps)) copy.steps = withLine(step.steps, prefix, added);
      if (Array.isArray(step.options)) copy.options = withLine(step.options, prefix, added);
      return !step.options && words(step).startsWith(prefix) ? [copy, added] : [copy];
    });
  }

  /** `fn` between two lines: as the one before is continued and before the next shows. */
  const run = (fn) => ({ type: "action", id: RUN_STEP_ID, text: "", run: fn });
  /** As `run`, and the conversation holds until `fn` calls its argument. */
  const wait = (fn) => ({ type: "action", id: RUN_STEP_ID, text: "", wait: fn });
  const say = (speaker, text) => ({ type: "line", speaker, text });
  const menu = (...options) => ({ type: "choice", options });
  const END = { type: "end" };

  /** Plays `steps` (the page's own, or a script of them) with `npcId`'s head for its speaker. */
  function play(player, npcId, steps, npc = null) {
    return startTranscript(api, player, npcId, PAGE, "out-of-the-dark-talking-to-mistag", () => steps, npc);
  }

  /** Plays a whole variant, or what `select` keeps of it. */
  function talk(player, npcId, name, select, npc = null) {
    return startTranscript(api, player, npcId, PAGE, name, ORDINARY[name] ? (steps) => answered(name, select ? select(steps) : steps) : select, npc);
  }

  const onPage = (event) => event.playing?.page === PAGE || event.pages?.some?.((entry) => entry?.page === PAGE) === true;

  function handleAction(event) {
    const { step } = event;
    if (step?.id !== RUN_STEP_ID) return;
    event.handled = true;
    if (typeof step.run === "function") step.run(event.player);
    else if (typeof step.wait === "function") event.wait = step.wait;
  }

  /** Heads, and the words the transcript page has broken. */
  function handleLine(request) {
    if (!onPage(request)) return;
    const { step } = request;
    if (request.speakerId === undefined && step?.type === "line" && HEADS[step.speaker] !== undefined
      && request.definition?.getName?.() !== step.speaker) request.speakerId = HEADS[step.speaker];
    // A hyphen split over its line end, and the player's name written "Player".
    if (typeof request.text === "string") request.text = request.text.replace("Dorgesh- Kaan", "Dorgesh-Kaan");
    if (typeof request.text === "string" && /(^Curse you|on the surface), Player\b/.test(request.text)) {
      request.text = request.text.replace(/, Player\b/, ", [player name]");
    }
  }

  /** Whether the player still has a chatbox up (a line or a menu). */
  function chatOpen(player) {
    return player.getDialogueManager?.()?.isActive?.() === true || !!api.core.MultiChatboxPrompt?.getPending?.(player);
  }

  return { variant, branch, pick, option, withLine, run, wait, say, menu, END, play, talk, onPage, handleAction, handleLine, answered, chatOpen };
}

module.exports = { PAGE, STAGE, BIT, TOUR_BITS, wireStage, createScript };
