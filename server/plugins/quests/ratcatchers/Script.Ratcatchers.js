/**
 * Plays the "Ratcatchers" transcript page: a whole variant, or a script of its steps. `run(fn)` is a step of the
 * quest's own between two lines (as the one before is continued) and `wait(fn)` one that holds the conversation until
 * `fn` calls its argument.
 */
const PAGE = "Ratcatchers";
const RUN_STEP_ID = "ratcatchers:run";

module.exports = function createScript(api) {
  const { startTranscript, loadTranscripts } = require("../QuestRuntime");

  function variant(name) {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[name];
    if (!Array.isArray(steps)) throw new Error(`${PAGE}: no variant ${name}`);
    return steps;
  }

  /** A variant of someone's own page. */
  const pageSteps = (page, name) => loadTranscripts(api)?.[page]?.variants?.[name] ?? [];

  /** Every step id on the quest's page. */
  function stepIds() {
    const ids = new Set();
    const collect = (node) => {
      if (Array.isArray(node)) return node.forEach(collect);
      if (!node || typeof node !== "object") return;
      if (typeof node.id === "string") ids.add(node.id);
      collect(node.steps);
      collect(node.options);
    };
    collect(Object.values(loadTranscripts(api)?.[PAGE]?.variants ?? {}).flat());
    return ids;
  }

  const words = (step) => step?.player ?? step?.text ?? "";

  function find(steps, test) {
    for (const step of steps ?? []) {
      if (!step || typeof step !== "object") continue;
      if (test(step)) return step;
      const inside = find(step.steps, test) ?? find(step.options, test);
      if (inside) return inside;
    }
    return null;
  }

  /** The one line or box of `name` whose words start with `prefix`. */
  function pick(name, prefix) {
    const step = find(variant(name), (entry) => !entry.options && !Array.isArray(entry.steps) && words(entry).startsWith(prefix));
    if (!step) throw new Error(`${PAGE}: ${name} has no line "${prefix}"`);
    return step;
  }

  /** The steps of the option `text` of `name`. */
  const chosen = (name, text) => find(variant(name), (entry) => entry.text === text && Array.isArray(entry.steps))?.steps ?? [];

  /** The steps of the prose condition `id` of `name`. */
  function under(name, id) {
    const step = find(variant(name), (entry) => entry.id === id);
    if (!Array.isArray(step?.steps)) throw new Error(`${PAGE}: ${name} has no condition ${id}`);
    return step.steps;
  }

  const run = (fn) => ({ type: "action", id: RUN_STEP_ID, text: "", run: fn });
  const wait = (fn) => ({ type: "action", id: RUN_STEP_ID, text: "", wait: fn });
  const say = (text) => ({ type: "line", player: text });
  const box = (text) => ({ type: "message", text });

  /** Plays `steps` with `npcId`'s head for its speaker. */
  function play(player, npcId, steps, npc = null) {
    return startTranscript(api, player, npcId, PAGE, "talking-to-gertrude", () => steps, npc);
  }

  /** Plays a whole variant, or what `select` makes of it. */
  function talk(player, npcId, name, select, npc = null) {
    return startTranscript(api, player, npcId, PAGE, name, select, npc);
  }

  /** One spoken line of the player's own. */
  const speak = (player, npcId, name, prefix) => play(player, npcId, [pick(name, prefix)]);

  function handleAction(event) {
    const { step } = event;
    if (step?.id !== RUN_STEP_ID) return;
    event.handled = true;
    if (typeof step.run === "function") step.run(event.player);
    else event.wait = step.wait;
  }
  api.onCustomEvent("npc-dialogue:action", handleAction);

  return { variant, pageSteps, stepIds, pick, under, chosen, run, wait, say, box, play, talk, speak, words };
};
module.exports.PAGE = PAGE;
