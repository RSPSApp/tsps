/**
 * How King's Ransom writes a conversation: the words come from the Wiki's transcript page (npc-dialogues.json) or, where
 * it has none, from recording local 1003265; the quest's own work stands between the lines.
 *
 * - `run(fn)` does something before the next step; `pick(fn)` plays the steps fn returns, judged when it is reached;
 *   `wait(fn)` holds the chat until fn's resume is called; `box`/`boxes`/`statement` are live's item and plain boxes.
 * - A line's `onShow` runs as it comes up and its `onContinue` as the player goes past it.
 */
const { startTranscript, loadTranscripts } = require("../QuestRuntime");

const PAGE = "King's Ransom";
const HOST_VARIANT = "strange-things-are-afoot-talking-to-gossip-again";
const RUN_ID = "kings-ransom:run";
const BOX_ID = "kings-ransom:box";

const END = Object.freeze({ type: "end" });
const npcSays = (text, more) => ({ npc: text, ...more });
const playerSays = (text, more) => ({ player: text, ...more });
/** A line by somebody else than the one spoken to: live's head and name. */
const says = (speaker, head, text, more) => ({ type: "line", speaker, head, text, ...more });
const menu = (options, prompt) => ({ type: "choice", ...(prompt ? { prompt } : {}), options });
const run = (fn) => ({ type: "action", id: RUN_ID, text: "", run: fn });
const pick = (fn) => ({ type: "action", id: RUN_ID, text: "", pick: fn });
const wait = (fn) => ({ type: "action", id: RUN_ID, text: "", wait: fn });
const statement = (text, after) => ({ type: "message", id: BOX_ID, text, box: { statement: true }, after });
const box = (item, text, after) => ({ type: "message", id: BOX_ID, text, box: { items: [item] }, after });
const boxes = (first, second, text, after) => ({ type: "message", id: BOX_ID, text, box: { items: [first, second] }, after });


const textOf = (step) => String(step?.text ?? step?.player ?? step?.npc ?? "");

/** Every step again (options too) as `fn` returns it: a step, a list, or undefined to keep it. */
function mapSteps(steps, fn) {
  return (steps ?? []).flatMap((step) => {
    if (!step || typeof step !== "object") return [step];
    const copy = { ...step };
    if (Array.isArray(copy.steps)) copy.steps = mapSteps(copy.steps, fn);
    if (Array.isArray(copy.options)) copy.options = copy.options.map((option) => ({ ...option, steps: mapSteps(option.steps, fn) }));
    return fn(copy) ?? [copy];
  });
}

/** The steps under the first option called `text`, wherever its menu stands. */
function optionOf(steps, text) {
  for (const step of steps ?? []) {
    for (const option of step?.options ?? []) if (option.text === text) return option.steps ?? [];
    for (const option of step?.options ?? []) {
      const found = optionOf(option.steps, text);
      if (found) return found;
    }
  }
  return null;
}

const isLine = (step) => typeof step?.player === "string" || typeof step?.npc === "string" || (step?.type === "line" && typeof step.text === "string");
/** Only the spoken lines standing at the top of `steps`. */
const linesOf = (steps) => steps.filter(isLine);

module.exports = function createScript(api) {
  const variant = (name, page = PAGE) => {
    const steps = loadTranscripts(api)?.[page]?.variants?.[name];
    if (!Array.isArray(steps)) throw new Error(`King's Ransom: no transcript ${page}#${name}`);
    return steps;
  };
  /** An option's own lines, without the page's jumps back. */
  const option = (name, text) => {
    const steps = optionOf(variant(name), text);
    if (!steps) throw new Error(`King's Ransom: no option "${text}" in ${name}`);
    return linesOf(steps);
  };

  /**
   * Plays `steps`. The talked-to NPC's lines get the name it has for this player and, as live sends it (if_setnpchead),
   * the head of its spawned (multi) id, unless `head` names another.
   */
  function play({ player, npc = null, npcId, head }, steps) {
    const contentId = npc?.getContentId?.(player) ?? npcId;
    const name = api.core.NpcDefinition.forId(contentId)?.getName?.() ?? "";
    const own = head ?? npc?.getId?.() ?? npcId;
    const dress = (list) => mapSteps(list, (step) => {
      if (step.pick) return { ...step, pick: (who, action) => dress(step.pick(who, action) ?? []) };
      if (step.presentation === "overhead") return undefined;
      const said = textOf(step);
      if (typeof step.npc === "string") return { ...step, npc: undefined, type: "line", speaker: name, text: said, head: own };
      if (step.type === "line" && step.speaker && step.head === undefined) return { ...step, speaker: name, text: said, head: own };
      return undefined;
    });
    return startTranscript(api, player, contentId, PAGE, HOST_VARIANT, () => dress(steps), npc);
  }

  /** A whole transcript page as the Wiki has it, with its own menus and jumps. */
  const page = ({ player, npc = null, npcId }, name, from = PAGE) => startTranscript(api, player, npcId, from, name, null, npc);

  /** Boxes and player lines with nobody spoken to. */
  const alone = (player, npcId, steps) => play({ player, npcId }, steps);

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
    const { step, player } = request;
    if (Number.isInteger(step?.head)) request.speakerId = step.head;
    if (step?.onShow) request.before = () => step.onShow(player);
    if (step?.onContinue) request.after = () => step.onContinue(player);
  }

  return { variant, option, play, page, alone, handleAction, handleLine };
};
Object.assign(module.exports, {
  PAGE, RUN_ID, BOX_ID, END, npcSays, playerSays, says, menu, run, pick, wait, statement, box, boxes, mapSteps, linesOf, isLine, textOf,
});
