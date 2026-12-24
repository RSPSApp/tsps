"use strict";

// Plays the "2026 Christmas event" transcript (event-dialogues.json). The words are the transcript's; this module only
// decides which variant plays for a player's progress and what each step does.
const Progress = require("./Progress.ChangeOfClaus");
const Scene = require("./Scene.ChangeOfClaus");
const Actors = require("./Actors.ChangeOfClaus");
const Rewards = require("./Rewards.ChangeOfClaus");
const Cutscene = require("./Cutscene.ChangeOfClaus");
const Pause = require("./Pause.ChangeOfClaus");
const EventEnding = require("./EventEnding");
const { rewards: EVENT, dust: DUSTING } = require("./data/christmas-2026-scene.json");
const PAGE = "2026 Christmas event";
const SOURCE = require("../../../data/definitions/event-dialogues.json")[PAGE];
const { STAGE, CHILDREN, MINION_ROLES, LETTER, DUST } = Progress;

const START = "starting-out-", BOX = "the-box-of-presents-", INVASION = "invasion-of-varrock-";
const CONVERSATION = INVASION + "talking-to-the-icefiend-or-anti-santa-in-the-town-square";
const ALL_DELIVERED = BOX + "after-delivering-all-three-presents";
const ALL_DUSTED = INVASION + "after-all-three-minions-are-teleported";
const ANTI_SANTA_ROLES = new Set(["start", "decorating", "presentsBox", "house", "square"]);
const NAMES = Object.freeze({ felix: "Felix", madeline: "Madeline", roland: "Roland", icefiend: "Icefiend", spider: "Spider Minion", crab: "Crab Minion" });
const HEADS = Object.freeze({
  Felix: "xmas26_child_1", Madeline: "xmas26_child_2", Roland: "xmas26_child_3",
  Icefiend: "xmas26_minion_icefiend", "Spider Minion": "xmas26_minion_spider", "Crab Minion": "xmas26_minion_crab",
});
const DUST_VARIANTS = Object.freeze({ icefiend: "icefiend", spider: "spider-minion", crab: "crab-minion" });
// The boxes the transcript marks as a plain text box; WNIdVs and tS5P_W show Angela's toy.
const STATEMENTS = new Set(["9TJq-A", "r_KyMT", "9YbIQd", "o9nxty", "VZnZpr", "XYAIWn", "-vv5Mu", "muqz1b", "vv7YA_"]);
const TOY_CAT = "kittenobject_brown";
const sessions = new WeakMap();

function clear({ player }) { sessions.get(player)?.cancel?.(); sessions.delete(player); }
function cancelAll(api) { for (const player of api.core.World.getPlayers()) if (player && sessions.has(player)) clear({ player }); }

function findStep(steps, id) {
  for (const step of steps ?? []) {
    const found = step.id === id ? step : findStep(step.steps, id);
    if (found) return found;
  }
  return null;
}
function step(id) {
  for (const steps of Object.values(SOURCE.variants)) {
    const found = findStep(steps, id);
    if (found) return found;
  }
  throw new Error("Missing Christmas 2026 transcript step " + id);
}
/** A transcript message sent to chat outside a conversation. */
function messageText(id) { return step(id).text; }

/** Starts one variant; `select` narrows its steps, `npc` is null for a scenery click. */
function start(api, { player, npc = null, variant, select, ...state }) {
  if (!Scene.active() || !player.isRegistered()) return false;
  const previous = sessions.get(player), session = { ...state, npc, variant };
  sessions.set(player, session);
  const request = { player, npc, npcId: npc?.getCurrentDefinition(player)?.getId() ?? null, variant: { page: PAGE, variant }, exact: true };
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

function antiSantaVariant(api, player, state) {
  switch (state.stage) {
    case STAGE.NEW: return START + "speaking-to-anti-santa";
    case STAGE.DECORATING: return START + (state.decorations ? "speaking-to-anti-santa-after-interacting-with-at-least-one-decoration-box" : "speaking-to-anti-santa-again");
    case STAGE.DECORATED: return START + "speaking-to-anti-santa-after-interacting-with-all-decoration-boxes";
    case STAGE.LETTER: return START + (Progress.holds(api, player, LETTER) ? "talking-to-anti-santa-after-receiving-the-letter" : "reclaiming-the-letter-after-losing-it");
    case STAGE.PRESENTS: return BOX + "talking-to-anti-santa-after-opening-the-box";
    case STAGE.DELIVERED: return BOX + "talking-to-anti-santa-in-angela-s-house-after-delivering-the-three-presents";
    case STAGE.INVASION:
      if (!state.briefed) return CONVERSATION;
      return INVASION + (Progress.holds(api, player, DUST) ? "talking-to-anti-santa-again-after-getting-the-magic-dust" : "talking-to-anti-santa-again-without-the-magic-dust");
    case STAGE.RETREAT: return INVASION + "talking-to-anti-santa-after-teleporting-all-three-minions";
    default: return INVASION + "talking-to-anti-santa-after-finishing-the-event";
  }
}
/** Live splits Anti-Santa's failsafe speech over two boxes mid-sentence; as one line it wraps where this client does. */
function joinFailsafe(steps) {
  const index = steps.findIndex(row => row.text?.startsWith("Thankfully no boss"));
  const [first, second] = steps.slice(index, index + 2);
  return [...steps.slice(0, index), { ...first, text: first.text + " " + second.text }, ...steps.slice(index + 2)];
}
/** After the event, the tradeable rewards still owed: handed over, short of space, or not played long enough. */
function finishedSteps(api, player, steps) {
  const lines = steps.filter(row => row.id !== "NvD2E5");
  if (!Rewards.tradeablesOwed(player)) return lines;
  if (!Rewards.eligibleForTradeables(api, player)) return [...lines, step("vv7YA_")];
  if (Rewards.missingSlots(api, player, Rewards.due(api, player)) > 0) return [...lines, step("muqz1b")];
  return [...lines, ...step("NvD2E5").steps];
}
function talkToAntiSanta(api, player, npc) {
  const state = Progress.read(player), variant = antiSantaVariant(api, player, state);
  const select = variant === CONVERSATION ? joinFailsafe : state.stage === STAGE.COMPLETE ? finishedSteps.bind(null, api, player) : undefined;
  return start(api, { player, npc, variant, select });
}
function talkToChild(api, player, npc, role) {
  const state = Progress.read(player), index = CHILDREN.indexOf(role), name = NAMES[role];
  if (Progress.has(state.delivered, index)) return start(api, { player, npc, variant: BOX + "talking-to-" + role + "-again" });
  if (state.stage !== STAGE.PRESENTS || !Progress.holds(api, player, Progress.present(index))) {
    player.sendMessage(messageText("YmSWRy").replace("[Roland/Felix/Madeline]", name));
    return true;
  }
  const last = (state.delivered | (1 << index)) === Progress.all(Progress.PRESENTS);
  return start(api, { player, npc, variant: BOX + "talking-to-roland-felix-madeline", child: index, name,
    select: steps => [...steps.filter(row => row.id !== "7v1QSk"), ...(last ? SOURCE.variants[ALL_DELIVERED] : [])] });
}
function talkToMinion(api, player, npc, role) {
  if (role === "icefiend" && !Progress.read(player).briefed) return start(api, { player, npc, variant: CONVERSATION, select: joinFailsafe });
  return start(api, { player, npc, variant: INVASION + "talking-to-the-spider-minion-crab-minion-or-icefiend", name: NAMES[role] });
}
function talk(api, player, npc, role) {
  if (ANTI_SANTA_ROLES.has(role)) return talkToAntiSanta(api, player, npc);
  if (role === "angela") return start(api, { player, npc, variant: BOX + "talking-to-angela-before-delivering-the-presents" });
  if (role === "angelaMoo") return start(api, { player, npc, variant: BOX + "talking-to-angela-after-delivering-the-three-presents" });
  return CHILDREN.includes(role) ? talkToChild(api, player, npc, role) : talkToMinion(api, player, npc, role);
}
function free(player) { return player.isRegistered() && player.getHitpoints() > 0 && !player.busy() && !Pause.active(player); }

/** onBeforeNpcInteraction: Talk-to on an event NPC. One the player's varbits hide is not there to talk to. */
function interact(api, event) {
  const { player, npc } = event, role = Actors.role(npc);
  if (!role) return;
  const definition = npc.getCurrentDefinition(player);
  if (!definition) { event.handled = true; return; }
  if (definition.getActions()?.[event.clickType - 1] !== "Talk-to") return;
  event.handled = true;
  if (free(player)) talk(api, player, npc, role);
}
/** onItemOnNpc: a present for a child, or the magic dust on a minion. */
function itemOnNpc(api, event) {
  const { player } = event, role = Actors.role(event.target);
  if (!role || !event.target.getCurrentDefinition(player)) return;
  const child = CHILDREN.indexOf(role), minion = MINION_ROLES.indexOf(role);
  if (child >= 0 && event.itemId === Progress.itemId(api, Progress.present(child))) {
    event.handled = true;
    if (free(player)) talkToChild(api, player, event.target, role);
  } else if (minion >= 0 && event.itemId === Progress.itemId(api, DUST)) {
    const state = Progress.read(player);
    // Wiki: the dust does nothing until Anti-Santa has finished explaining it.
    if (state.stage !== STAGE.INVASION || !state.briefed) return;
    event.handled = true;
    if (free(player)) dustMinion(api, player, event.target, role, minion, state);
  }
}
function dustMinion(api, player, npc, role, index, state) {
  const last = (state.dusted | (1 << index)) === Progress.all(Progress.MINIONS);
  start(api, { player, npc, variant: INVASION + "using-the-magic-dust-on-the-" + DUST_VARIANTS[role], minion: index,
    select: steps => [...steps, ...(last ? SOURCE.variants[ALL_DUSTED] : [])] });
}

/** A decoration box: sets it up, behind a fade, while the event asks for it. */
function decorate(api, player, index) {
  const state = Progress.read(player);
  if (state.stage === STAGE.NEW) return start(api, { player, variant: START + "interacting-with-a-decoration-box-before-starting-the-event" });
  if (state.stage !== STAGE.DECORATING || Progress.has(state.decorations, index)) return false;
  return Pause.fade(player, { blackMinimap: true, step: () => Progress.decorate(api, player, index), after: () => decorated(api, player) });
}
function decorated(api, player) {
  const last = Progress.read(player).stage === STAGE.DECORATED;
  start(api, { player, variant: START + "interacting-with-a-decoration-box", select: () => last ? step("qHI1hH").steps : [step("9TJq-A")] });
}
/** The opened box of presents: every present still to deliver that the player does not carry. */
function takePresents(api, player) {
  const state = Progress.read(player);
  if (state.stage > STAGE.PRESENTS) return start(api, { player, variant: BOX + "searching-the-box-of-presents-after-delivering-all-the-gifts" });
  const wanted = CHILDREN.map((_, index) => index)
    .filter(index => !Progress.has(state.delivered, index) && !Progress.holds(api, player, Progress.present(index)));
  if (!wanted.length) return start(api, { player, variant: BOX + "interacting-with-the-box-of-presents-after-already-opening-it" });
  const given = wanted.filter(index => Progress.give(api, player, Progress.present(index)));
  return start(api, { player, variant: BOX + (given.length === wanted.length ? "entering-the-correct-code" : "without-enough-inventory-space") });
}

function session(event) {
  const current = sessions.get(event.player);
  return current && event.pages?.some(row => row.page === PAGE) ? current : null;
}
function condition(api, event) {
  const current = session(event);
  if (!current) return undefined;
  const { player } = event;
  switch (event.stepId) {
    // Nothing on this server records having met Anti-Santa in an earlier year.
    case "XYQV5T": return true;
    case "pwaHxm": return false;
    case "Kt-bNP": case "Aw3W0t": return current.noRoom === true;
    case "gCFKMs": return Progress.fits(api, player, LETTER);
    case "Gyy_Ra": return !Progress.fits(api, player, LETTER);
    case "tPGGQi": return Progress.fits(api, player, DUST);
    case "5u1x-H": return !Progress.fits(api, player, DUST);
    case "wowddI": return Progress.read(player).stage === STAGE.RETREAT;
    case "v0L5AR": return Rewards.tradeablesOwed(player);
    // Every other condition on this page is settled before its variant starts.
    default: return false;
  }
}

/** The chat head: these NPCs exist only in the event's archive, so the transcript's own ids do not name them here. */
function speaker(api, event, current) {
  let name = event.step?.speaker;
  if (!name) return;
  if (name.includes("/")) event.speakerName = name = current.name;
  let symbol = HEADS[name];
  if (name === "Angela") symbol = Progress.read(event.player).stage < STAGE.DELIVERED ? "xmas26_child_not_moo" : "xmas26_child_moo";
  if (name === "Anti-Santa") symbol = Progress.read(event.player).stage < STAGE.PRESENTS ? "xmas26_anti_santa_coal_sack" : "xmas26_anti_santa_presents_sack";
  const id = symbol ? Scene.archivedId(api, "npc", symbol) : null;
  if (id !== null) event.speakerId = id;
}
/** What a line does as it shows (`before`) or once it is read (`after`). */
function effect(api, event, current) {
  const { player } = event, text = String(event.text), said = event.step?.speaker;
  if (current.variant === START + "speaking-to-anti-santa" && text.startsWith("Great! Let's get started then")) {
    return { after: () => { if (Progress.advance(api, player, STAGE.NEW, STAGE.DECORATING)) EventEnding.started(player, EVENT); } };
  }
  if (text.startsWith("I have it right here.") && Progress.fits(api, player, LETTER)) return { before: () => Progress.give(api, player, LETTER) };
  if (text.startsWith("Huh, that's probably not the best thing")) return { before: () => Progress.give(api, player, DUST) };
  if (current.child !== undefined && text.startsWith("Yay!")) {
    return { before: () => { if (Progress.take(api, player, Progress.present(current.child))) Progress.deliver(api, player, current.child); else clear({ player }); } };
  }
  if (current.variant === CONVERSATION && text.startsWith("Thankfully no boss")) {
    return {
      before: () => { current.noRoom = !Progress.holds(api, player, DUST) && !Progress.give(api, player, DUST); },
      after: () => Progress.update(api, player, state => state.stage === STAGE.INVASION && !state.briefed && (state.briefed = true)),
    };
  }
  if (current.minion !== undefined && !current.dusted && said) {
    current.dusted = true;
    return { after: () => sprinkle(api, player, current) };
  }
  if (current.variant.endsWith("after-teleporting-all-three-minions") && text.startsWith("Hmm... I'm not so sure")) {
    return { after: () => { if (Rewards.claim(api, player)) afterChat(api, player, () => Rewards.show(api, player)); } };
  }
  if (text === "Here, take these...") return { before: () => Rewards.claimTradeables(api, player) };
  return {};
}
/**
 * The player sprinkles the dust over the minion, which goes down among the stars and is gone two ticks later. The stars and
 * the fall are this player's only, as it is still there for everyone else. The last minion takes the rest of the dust along.
 */
function sprinkle(api, player, { npc, minion }) {
  const { Animation, CacheDefinitions, Graphic } = api.core;
  player.performAnimation(new Animation(CacheDefinitions.getSeqId(DUSTING.gesture)));
  if (npc?.isRegistered()) {
    player.getPacketSender().sendNpcSpotAnimationSpecific(npc, new Graphic(CacheDefinitions.getSpotanimId(DUSTING.sparkle)))
      .sendNpcAnimationSpecific(npc, new Animation(CacheDefinitions.getSeqId(DUSTING.going[MINION_ROLES[minion]])));
  }
  Pause.wait(player, { step: () => {
    Progress.dust(api, player, minion);
    if (Progress.read(player).stage === STAGE.RETREAT) Progress.takeAll(api, player, DUST);
  } });
}
function line(api, event) {
  const current = session(event);
  if (!current) return;
  speaker(api, event, current);
  Object.assign(event, effect(api, event, current));
}

function action(api, event) {
  const current = session(event);
  if (!current) return;
  const { player, stepId } = event, item = symbol => ({ items: [Progress.itemId(api, symbol)] });
  if (STATEMENTS.has(stepId)) event.box = { statement: true };
  switch (stepId) {
    case "Ml0sHE": // The letter falls from the sky; Anti-Santa keeps one that does not fit.
      if (Progress.advance(api, player, STAGE.DECORATED, STAGE.LETTER)) current.noRoom = !Progress.holds(api, player, LETTER) && !Progress.give(api, player, LETTER);
      event.box = item(LETTER);
      return;
    case "-vv5Mu": // The shouting comes as the last minion goes.
      event.box.delayTicks = Pause.STEP_TICKS;
      return;
    case "WNIdVs": case "tS5P_W":
      event.box = item(TOY_CAT);
      return;
    case "muqz1b": {
      const missing = Rewards.missingSlots(api, player, Rewards.due(api, player));
      event.text = event.step.styled.replace("[X]", missing);
      if (missing === 1) event.text = event.text.replace("slots", "slot");
      return;
    }
    case "vv7YA_": {
      const hours = Rewards.hoursLeft(api, player);
      event.text = event.text.replace("[X]", hours);
      if (hours === 1) event.text = event.text.replace("hours", "hour");
      return;
    }
    case "xO3js3": // The minions march in; the event moves on once the scene has played.
      if (Progress.read(player).stage !== STAGE.DELIVERED) { event.handled = true; return; }
      event.wait = resume => {
        const played = Cutscene.start(api, player, () => { Progress.advance(api, player, STAGE.DELIVERED, STAGE.INVASION); resume(); });
        if (!played) clear({ player });
      };
      return;
    default:
  }
}

/** Runs once this conversation has closed: its last step removes any open interface. */
function afterChat(api, player, run) {
  const { Task, TaskManager } = api.core;
  let waited = 0;
  TaskManager.submit(new (class AfterChristmasChat extends Task {
    constructor() { super(1, player, false); }
    execute() {
      if (player.isRegistered() && player.getDialogueManager().getCurrent()) {
        // A new conversation took over, or the last box is still up: wait for it, but not for ever.
        if (++waited >= AFTER_CHAT_TICKS) this.stop();
        return;
      }
      this.stop();
      if (player.isRegistered()) run();
    }
  })());
}
/** A minute for the player to read the last box. */
const AFTER_CHAT_TICKS = 100;

module.exports = { PAGE, clear, cancelAll, messageText, start, interact, itemOnNpc, decorate, takePresents, condition, line, action };
