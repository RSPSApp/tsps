/**
 * How The Feud writes a conversation: the words come from the Wiki's transcript pages (npc-dialogues.json), cut into
 * steps here, with the quest's own work between the lines.
 *
 * - `run(fn)` does something before the next step; `pick(fn)` plays the steps fn returns, judged when it is reached;
 *   `wait(fn)` holds the chat until fn's resume is called; `box`/`statement` are live's item and plain boxes.
 * - `rejoin` replaces the pages' "same as above" jumps with the menu live shows there.
 * - PATCHES holds the lines recording 243/930113 words differently from the Wiki.
 */
const { loadTranscripts } = require("../QuestRuntime");
/** Apart from chathead-animations.json: its "player" lines are every quest's, and a few of these common ones differ here. */
const CHATHEADS = require("../data/the-feud-chatheads.json");

const PAGE = "The Feud";
const RUN_ID = "the-feud:run";
const BOX_ID = "the-feud:box";

const END = Object.freeze({ type: "end" });
const npcSays = (text) => ({ npc: text });
const playerSays = (text) => ({ player: text });
const menu = (options, prompt) => ({ type: "choice", ...(prompt ? { prompt } : {}), options });
const run = (fn) => ({ type: "action", id: RUN_ID, text: "", run: fn });
const pick = (fn) => ({ type: "action", id: RUN_ID, text: "", pick: fn });
const wait = (fn) => ({ type: "action", id: RUN_ID, text: "", wait: fn });
const statement = (text, after) => ({ type: "message", id: BOX_ID, text, box: { statement: true }, after });
const box = (item, text, after) => ({ type: "message", id: BOX_ID, text, box: { items: [item] }, after });
const openShop = (target) => ({ type: "action", action: "open_shop", target });

/** The recording's words where the transcript page has older or other ones, with the tick. */
const PATCHES = new Map([
  // 1861: the join offer no longer calls the player a man
  ["You seem to be a man of action. We could do with more people like you to sort those despicable bandits out.",
    "You seem to know how to take action. We could do with more people like you to sort those despicable bandits out."],
  // 3274
  ["Now, your final task is one of the upmost importance. It has come to my attention that there is a traitor in our midst.",
    "Now, your final task is one of the utmost importance. It has come to my attention that there is a traitor in our midst."],
  // 4833
  ["What do you mean by fix the mess I created?", "What do you mean by 'fix the mess I created'?"],
  ["Ok I'll get to it.", "Okay, I'll get to it."], // 4831
]);
const patched = (text) => PATCHES.get(text) ?? text;

const textOf = (step) => String(step?.text ?? step?.player ?? step?.npc ?? "");

/** Every step again (options and conditions too) as `fn` returns it: a step, a list, or undefined to keep it. */
function mapSteps(steps, fn) {
  return (steps ?? []).flatMap((step, index, all) => {
    if (!step || typeof step !== "object") return [step];
    const copy = { ...step };
    if (Array.isArray(copy.steps)) copy.steps = mapSteps(copy.steps, fn);
    if (Array.isArray(copy.options)) copy.options = copy.options.map((option) => ({ ...option, steps: mapSteps(option.steps, fn) }));
    return fn(copy, all[index - 1]) ?? [copy];
  });
}

/** The steps with step `id` replaced by `table[id]` (a step, a list or a function of the step). */
function replace(steps, table) {
  return mapSteps(steps, (step) => {
    if (!Object.hasOwn(table, step.id ?? "")) return undefined;
    const by = table[step.id];
    return typeof by === "function" ? by(step) : by;
  });
}

/** The steps of condition `id`, wherever it stands. */
function branchOf(steps, id) {
  for (const step of steps ?? []) {
    if (step?.type === "condition" && step.id === id) return step.steps ?? [];
    const found = branchOf(step?.steps, id) ?? (step?.options ?? []).map((option) => branchOf(option.steps, id)).find(Boolean);
    if (found) return found;
  }
  return null;
}

/** The steps under the first option called `text`, wherever its menu stands. */
function optionOf(steps, text) {
  for (const step of steps ?? []) {
    for (const option of step?.options ?? []) if (option.text === text) return option.steps ?? [];
    const found = optionOf(step?.steps, text) ?? (step?.options ?? []).map((option) => optionOf(option.steps, text)).find(Boolean);
    if (found) return found;
  }
  return null;
}

const at = (steps, start) => {
  const index = steps.findIndex((step) => textOf(step).startsWith(start));
  if (index < 0) throw new Error(`The Feud: no line "${start}"`);
  return index;
};
/** From the first top-level line starting with `start`; `before` is what stands ahead of it. */
const from = (steps, start) => steps.slice(at(steps, start));
const before = (steps, start) => steps.slice(0, at(steps, start));

const ANYTHING_ELSE = /anything else|any other information|any information then/i;
const isJump = (step) => step?.type === "jump" || step?.type === "call";
const isAgainMenu = (step) => step?.type === "choice" && /^(Well,? yes|Yes,? actually|Yes,? I'd like to|No thanks, I'm ok|Yes tell me about)/.test(step.options?.[0]?.text ?? "")
  && step.options.length === 2;

/**
 * The page's jumps, and its written-out "anything else?" menus, become `again`'s steps after a line asking that, and
 * `direct`'s anywhere else.
 */
function rejoin(steps, again, direct = again) {
  return mapSteps(steps, (step, previous) => {
    if (isAgainMenu(step)) return again();
    if (!isJump(step)) return undefined;
    return ANYTHING_ELSE.test(textOf(previous)) ? again() : direct();
  });
}

/** An option whose words the player says first (live always does; the pages sometimes leave the line out). */
function spoken(text, steps, said = text) {
  const first = steps?.[0];
  return { text, steps: typeof first?.player === "string" ? steps : [playerSays(said), ...(steps ?? [])] };
}

module.exports = function createScript(api, stay) {
  const variant = (name, page = PAGE) => {
    const record = loadTranscripts(api)?.[page];
    const steps = record?.variants?.[name] ?? (name === "steps" ? record?.steps : undefined); // a page of one talk
    if (!Array.isArray(steps)) throw new Error(`The Feud: no transcript ${page}#${name}`);
    return steps;
  };
  const branches = (name, page = PAGE) => loadTranscripts(api)[page].branches?.[name] ?? [];

  /**
   * Plays `steps`: the NPC's own lines get the name it has for this player and, as live sends it (if_setnpchead), the
   * head of its spawned (multi) id.
   */
  function play(event, steps) {
    const { player, npc } = event;
    event.handled = true;
    const baseId = npc?.getId?.() ?? event.npcId;
    const contentId = npc?.getContentId?.(player) ?? event.npcId;
    const name = api.core.NpcDefinition.forId(contentId)?.getName?.() ?? "";
    const own = (step) => {
      if (step.presentation === "overhead") return undefined;
      const spokenByNpc = typeof step.npc === "string" || (step.type === "line" && typeof step.speaker === "string");
      const said = patched(textOf(step));
      if (spokenByNpc) return { type: "line", speaker: name, text: said, head: baseId };
      if (typeof step.player === "string") return { ...step, player: said };
      if (step.type === "choice") return { ...step, options: step.options.map((option) => ({ ...option, text: patched(option.text) })) };
      return undefined;
    };
    const dress = (list) => mapSteps(list, (step) => own(step) ?? (step.pick
      ? { ...step, pick: (who, action) => dress(step.pick(who, action) ?? []) } : undefined));
    return stay.begin({ player, npc: npc ?? null, npcId: contentId, variant: { page: PAGE, variant: "getting-started" }, select: () => dress(steps) });
  }

  /** Plays a page's variant as it stands. */
  const asWritten = ({ player, npc, npcId }, name) => stay.begin({ player, npc: npc ?? null, npcId, variant: { page: PAGE, variant: name } });

  /** Boxes and player lines with nobody spoken to (searching the house, the money pot). */
  const alone = (player, npcId, steps) => stay.begin({ player, npc: null, npcId, variant: { page: PAGE, variant: "getting-started" }, select: () => steps });

  /** "npc-dialogue:action": this file's own steps. */
  function handleAction(event) {
    const { step, player } = event;
    if (step?.id === BOX_ID && event.kind === "message") {
      event.handled = true;
      event.box = step.box;
      event.after = step.after ? () => step.after(player) : undefined;
      return;
    }
    if (step?.id !== RUN_ID) return;
    event.handled = true;
    if (step.run) step.run(player, event);
    else if (step.pick) event.steps = step.pick(player, event);
    else if (step.wait) event.wait = (resume) => step.wait(player, resume, event);
  }

  function handleLine(request) {
    const { step, playing } = request;
    if (Number.isInteger(step?.head)) request.speakerId = step.head;
    if (playing?.page !== PAGE) return;
    const text = textOf(step).replace(/\s+/g, " ").trim();
    const animation = typeof step.player === "string"
      ? CHATHEADS[`player to ${request.definition?.getName?.()}`]?.[text] ?? CHATHEADS.player[text]
      : CHATHEADS[step.speaker]?.[text];
    if (animation !== undefined) request.expression = animation;
  }

  return { variant, branches, play, asWritten, alone, handleAction, handleLine };
};
Object.assign(module.exports, {
  PAGE, RUN_ID, BOX_ID, PATCHES, END, npcSays, playerSays, menu, run, pick, wait, statement, box, openShop, mapSteps, replace,
  branchOf, optionOf, from, before, rejoin, spoken, textOf,
});
