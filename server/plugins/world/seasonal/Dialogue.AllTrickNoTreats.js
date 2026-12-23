"use strict";

// Plays the "2026 Halloween event" transcript (event-dialogues.json). The words are the transcript's; this module only
// decides which variant plays for a player's progress and what each step does.
const Progress = require("./Progress.AllTrickNoTreats");
const Scene = require("./Scene.AllTrickNoTreats");
const Actors = require("./Actors.AllTrickNoTreats");
const Costume = require("./Costume.AllTrickNoTreats");
const Rewards = require("./Rewards.AllTrickNoTreats");
const Cutscene = require("./Cutscene.AllTrickNoTreats");
const { sounds, riddleAnswer } = require("./data/halloween-2026-scene.json");
const PAGE = "2026 Halloween event", DOG_PAGE = "Stray dog (pumpkin costume)";
const SOURCE = require("../../../data/definitions/event-dialogues.json")[PAGE];
const { STAGE, SUGAR, MOLTEN_SUGAR, CANDY_ONION } = Progress;

const BEFORE = "before-starting-the-event-attempting-to-", OFF = "starting-off-", ADULTS = "dealing-with-the-adults", DONE = "finishing-up";
const CHEMIST = ADULTS + "-talking-to-the-chemist";
const CHEMIST_AGAIN = CHEMIST + "-talking-to-the-chemist-again-after-solving-the-riddle";
const SPOOK = OFF + "spooking-the-trick-or-treaters", TREAT = ADULTS + "-handing-out-the-candy-onions";
const LAST_CHILD = OFF + "after-scaring-away-the-last-of-the-children", LAST_ADULT = ADULTS + "-after-getting-rid-of-all-the-adults";
const REWARD = DONE + "-talking-to-them-again";
/** The step this module puts where the transcript has the player type the riddle's answer. */
const ASK_RIDDLE = "riddle-answer";
/** Two messages the Wiki shows as text boxes: no room for the rewards, and none for another onion. */
const NO_ROOM = "7ATN3_", NO_ROOM_FOR_ONIONS = "uiueGj";
// The client's own words for a number box: no source gives this one's.
const NUMBER_PROMPT = "Enter amount:";
const NPCS = Object.freeze({ hw18_boy: "Henja", hw18_girl: "Angel" });
const sessions = new WeakMap(), passthrough = new WeakSet();

function clear({ player }) { sessions.get(player)?.cancel?.(); sessions.delete(player); }
function cancelAll(api) { for (const player of api.core.World.getPlayers()) if (player && sessions.has(player)) clear({ player }); }

function findStep(steps, id) {
  for (const step of steps ?? []) {
    const found = step.id === id ? step : findStep(step.steps, id);
    if (found) return found;
  }
  return null;
}
function stepIn(variant, id) {
  const found = findStep(SOURCE.variants[variant], id);
  if (!found) throw new Error("Missing Halloween 2026 transcript step " + id);
  return found;
}
/** The game message a one-message variant is. */
function say(player, variant) { player.sendMessage(SOURCE.variants[variant][0].text); }

/** Starts one variant; `select` narrows its steps, `npc` is null for a scenery click. */
function start(api, { player, npc = null, variant, page = PAGE, select, ...state }) {
  if (!Scene.active() || !player.isRegistered()) return false;
  const previous = sessions.get(player), session = { ...state, npc, page, variant };
  sessions.set(player, session);
  const request = { player, npc, npcId: npc?.getCurrentDefinition(player)?.getId() ?? null, variant: { page, variant }, exact: true };
  if (select) request.select = select;
  api.emitCustomEvent("npc-dialogue:start", request);
  if (!request.handled) {
    if (previous) sessions.set(player, previous); else sessions.delete(player);
    return false;
  }
  previous?.cancel?.();
  session.cancel = request.cancel;
  return true;
}

function childrenVariant(state) {
  switch (state.stage) {
    case STAGE.NEW: return OFF + "talking-to-angel-or-henja";
    case STAGE.SMASHING: return OFF + "talking-to-them-again";
    case STAGE.SMASHED: return OFF + "returning-to-angel-and-henja";
    case STAGE.SPOOKING: return OFF + "returning-to-angel-and-henja-talking-to-them-again";
    case STAGE.SPOOKED: return ADULTS;
    case STAGE.ONIONS: return ADULTS + (state.sugared ? "-talking-to-the-children-after-solving-the-riddle" : "-talking-to-them-again");
    case STAGE.SICKENED: return DONE;
    case STAGE.SAVED: return REWARD;
    default: return DONE + "-post-event";
  }
}
/** The Chemist's menu, with the riddle as its Halloween topic until it is solved and more sugar afterwards. */
function chemistMenu(state, [menu]) {
  const [halloween, other] = menu.options;
  const steps = state.sugared ? SOURCE.variants[CHEMIST_AGAIN]
    : halloween.steps.flatMap(step => step.id === "Aeshwp" ? [{ type: "action", id: ASK_RIDDLE, text: "" }, step] : [step]);
  return [{ ...menu, options: [{ ...halloween, steps }, other] }];
}
function spookSteps(player, costumed, last, [shout, child]) {
  if (!costumed) return [shout, ...findStep([child], "_Sdj7u").steps];
  return [shout, ...(last ? SOURCE.variants[LAST_CHILD] : [])];
}
/** One of the things a frightened child shouts, chosen at random as the transcript has it. */
function childShout() {
  const { options } = stepIn(SPOOK, "G0PKlX").steps[0];
  return options[Math.floor(Math.random() * options.length)].steps[0].text;
}

function spookChild(api, player, npc, index) {
  const state = Progress.read(player);
  if (state.stage < STAGE.SPOOKING) return say(player, BEFORE + "spook-a-child-trick-or-treater");
  if (state.stage !== STAGE.SPOOKING) return;
  const costumed = Costume.worn(api, player), last = (state.spooked | (1 << index)) === Progress.all(Progress.TREATERS);
  start(api, { player, npc, variant: SPOOK, child: costumed ? index : undefined, select: spookSteps.bind(null, player, costumed, last) });
}
function spookAdult(api, player, npc) {
  if (Progress.read(player).stage < STAGE.SPOOKING) return say(player, BEFORE + "spook-an-adult-trick-or-treater");
  start(api, { player, npc, variant: SPOOK, select: ([shout]) => [shout, ...stepIn(SPOOK, "2BJnU_").steps] });
}
function giveOnion(api, player, npc, index) {
  const state = Progress.read(player), last = (state.sickened | (1 << index)) === Progress.all(Progress.TREATERS);
  if (state.stage !== STAGE.ONIONS) return;
  start(api, { player, npc, variant: TREAT, adult: index, last, select: steps => [...steps, ...(last ? SOURCE.variants[LAST_ADULT] : [])] });
}

function free(player) { return player.isRegistered() && player.getHitpoints() > 0 && !player.busy(); }
/** Whether this player still sees the trick-or-treater: the cache hides one they have dealt with. */
function there(player, { role, index }) {
  const state = Progress.read(player);
  return !Progress.has(role === "child" ? state.spooked : state.sickened, index);
}
/** onBeforeNpcInteraction: Spook, Pet, and Talk-to on Angel, Henja and the Chemist. */
function interact(api, event) {
  const { player, npc } = event;
  if (!Scene.active() || passthrough.has(player)) return;
  const definition = npc.getCurrentDefinition(player), option = definition?.getActions()?.[event.clickType - 1], part = Actors.part(npc);
  if (part) {
    event.handled = true;
    if (!free(player)) return;
    if (part.role === "dog") {
      if (option === "Pet") start(api, { player, npc, page: DOG_PAGE, variant: "petting-the-dog" });
    } else if (option === "Spook" && there(player, part)) {
      if (part.role === "child") spookChild(api, player, npc, part.index);
      else spookAdult(api, player, npc);
    }
    return;
  }
  if (option !== "Talk-to" || npc.getOwner?.() || npc.getPrivateArea?.() || !free(player)) return;
  const id = definition.getId(), cache = api.core.CacheDefinitions;
  const name = Object.keys(NPCS).find(symbol => cache.getNpcId(symbol) === id);
  if (name) event.handled = talkToChildren(api, player, npc, NPCS[name]);
  else if (id === cache.getNpcId("chemist") && Progress.read(player).stage === STAGE.ONIONS) {
    event.handled = start(api, { player, npc, variant: CHEMIST, event, select: steps => chemistMenu(Progress.read(player), steps) });
  }
}
function talkToChildren(api, player, npc, name) {
  const state = Progress.read(player);
  // No line covers the late tradeables: they are handed over with the ordinary one, or the box for no room follows it.
  const late = state.stage === STAGE.COMPLETE, room = !late || Rewards.missingSlots(api, player) === 0;
  if (late && room) Rewards.claimTradeables(api, player);
  return start(api, { player, npc, variant: childrenVariant(state), name, select: room ? undefined : steps => [...steps, stepIn(REWARD, NO_ROOM)] });
}
/** The transcript's box, whose colour tag was left as Wiki markup around "[x]". */
function noRoom(missing) {
  const text = stepIn(REWARD, NO_ROOM).text.replace(/\{\{colour\|#([0-9a-f]{6})\[x\]\}\}/, `<col=$1>${missing}</col>`);
  return missing === 1 ? text.replace("slots", "slot") : text;
}
/** onItemOnNpc: a candy onion for an adult, or any onion for the dog. */
function itemOnNpc(api, event) {
  const { player, target: npc } = event, part = Scene.active() ? Actors.part(npc) : null;
  if (!part) return;
  const candy = event.itemId === Progress.itemId(api, CANDY_ONION);
  if (part.role === "dog" && (candy || Costume.isOnion(api, event.itemId))) {
    event.handled = true;
    if (free(player)) start(api, { player, npc, page: DOG_PAGE, variant: "using-an-onion-or-candy-onion-on-the-dog" });
  } else if (part.role === "adult" && candy && there(player, part)) {
    event.handled = true;
    if (free(player)) giveOnion(api, player, npc, part.index);
  }
}
/** npc-dialogue:choice: "Something else." gives the click back to the Chemist's own conversation. */
function choice(api, event) {
  const current = session(event);
  if (current?.variant !== CHEMIST || current.entered) return;
  current.entered = true;
  if (event.option !== "Something else.") return;
  event.end = true;
  sessions.delete(event.player);
  passthrough.add(event.player);
  api.core.PluginManager.emitNpcInteraction({ ...current.event, handled: false });
  passthrough.delete(event.player);
}

/** The conversation this event belongs to, if it is ours: the Chemist has transcripts of his own besides this event's. */
function session(event) {
  const current = sessions.get(event.player), { playing } = event;
  return current && playing?.page === current.page && playing.variant === current.variant ? current : null;
}
function condition(api, event) {
  const current = session(event);
  if (!current) return undefined;
  const { player } = event, solved = current.answer === riddleAnswer, room = Progress.fits(api, player, SUGAR);
  switch (event.stepId) {
    case "Aeshwp": return !solved;
    case "hElLzr": return solved && room;
    case "rZPC0y": return solved && !room;
    case "tAJgUZ": return hasSugar(api, player);
    case "DA8r8x": return !hasSugar(api, player) && room;
    case "psEcBJ": return !hasSugar(api, player) && !room;
    case "vwdeea": return Progress.read(player).stage === STAGE.SAVED;
    case "IXY8tn": return true; // The dog's page: "In 2026:".
    // Every other condition on these pages is settled before its variant starts.
    default: return false;
  }
}
function hasSugar(api, player) { return Progress.owns(api, player, SUGAR) || Progress.owns(api, player, MOLTEN_SUGAR); }

/** What a line does once it is read. */
function effect(api, player, current, text) {
  if (current.child !== undefined) {
    const child = current.child;
    delete current.child;
    return () => { if (Progress.spook(api, player, child)) Actors.runAway(api, player, current.npc, child, childShout()); };
  }
  if (current.variant === OFF + "talking-to-angel-or-henja" && text === "I'll see what I can do.") {
    return () => Progress.advance(api, player, STAGE.NEW, STAGE.SMASHING);
  }
  if (text.startsWith("This feels a little mean-spirited")) {
    return () => { if (Progress.advance(api, player, STAGE.SMASHED, STAGE.SPOOKING)) Rewards.unlockPrevious(api, player); };
  }
  if (text === "Alright, just this once.") return () => Progress.advance(api, player, STAGE.SPOOKED, STAGE.ONIONS);
  if (current.variant === REWARD) {
    return () => { if (Rewards.claim(api, player)) afterChat(api, player, () => Rewards.show(api, player)); };
  }
  return undefined;
}
function line(api, event) {
  const current = session(event);
  if (!current) return;
  if (event.step?.speaker === "Henja/Angel") {
    event.speakerName = current.name;
    event.speakerId = current.npc.getCurrentDefinition(event.player)?.getId();
  }
  const after = effect(api, event.player, current, String(event.text));
  if (after) event.after = after;
}

function action(api, event) {
  const current = session(event);
  if (!current) return;
  const { player, stepId } = event;
  switch (stepId) {
    case ASK_RIDDLE:
      event.wait = resume => askNumber(player, answer => { current.answer = answer; resume(); });
      return;
    case "mItk8L": case "0hDvA6":
      if (!Progress.give(api, player, SUGAR)) return;
      player.getPacketSender().sendSound(sounds.sugar, 1, 0);
      Progress.update(api, player, state => !state.sugared && (state.sugared = true));
      return;
    case "nVu8Is": // The adult eats the onion; what is said about the last one waits until they have gone.
      event.wait = resume => {
        if (!Progress.holds(api, player, CANDY_ONION) || !Progress.sicken(api, player, current.adult)) return clear({ player });
        Progress.take(api, player, CANDY_ONION);
        Actors.beSick(api, player, current.npc, current.adult, current.last ? () => whenFree(api, player, resume) : () => {});
        if (!current.last) resume();
      };
      return;
    case "X-ThUD":
      if (Progress.read(player).stage !== STAGE.SICKENED) return;
      event.wait = resume => {
        const played = Cutscene.start(player, () => { Progress.advance(api, player, STAGE.SICKENED, STAGE.SAVED); resume(); });
        if (!played) clear({ player });
      };
      return;
    case NO_ROOM:
      event.text = noRoom(Rewards.missingSlots(api, player));
      event.box = { statement: true };
      return;
    case NO_ROOM_FOR_ONIONS:
      event.box = { statement: true };
      return;
    default:
  }
}
function askNumber(player, answered) {
  player.setEnteredAmountAction({ acceptsZero: true, execute: value => answered(Math.floor(Number(value) || 0)) });
  player.getPacketSender().sendEnterAmountPrompt(NUMBER_PROMPT);
}

/** Runs `run` on the first tick the player is not `waiting`, or not at all if that takes too long. */
function later(api, player, waiting, run) {
  const { Task, TaskManager } = api.core;
  let waited = 0;
  TaskManager.submit(new (class HalloweenLater extends Task {
    constructor() { super(1, player, false); }
    execute() {
      if (player.isRegistered() && waiting()) {
        if (++waited >= LATER_TICKS) this.stop();
        return;
      }
      this.stop();
      if (player.isRegistered()) run();
    }
  })());
}
const LATER_TICKS = 10;
/** Runs once this conversation has closed: its last step removes any open interface. */
function afterChat(api, player, run) {
  later(api, player, () => Boolean(player.getDialogueManager().getCurrent()) || player.busy(), run);
}
/** Whether the player has a window, a conversation, a menu or an input box open. */
function occupied(player) {
  const sender = player.getPacketSender();
  return player.busy() || sender.getChatboxGroupId() >= 0 || sender.hasInputPrompt();
}
/** A line that waited for a scene: not on top of anything the player opened meanwhile. */
function whenFree(api, player, run) {
  if (occupied(player)) later(api, player, () => occupied(player), run);
  else run();
}

module.exports = { PAGE, SOURCE, clear, cancelAll, say, start, interact, itemOnNpc, choice, condition, line, action };
