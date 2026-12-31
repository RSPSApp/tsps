"use strict";

/**
 * Slayer masters: the Assignment option and the masters' Wiki transcripts (played by
 * NpcDialogues). The transcripts' conditions ("If the player already has an assignment:") and
 * stage directions (combat checking, the task tip, Turael's replacement) are answered here;
 * Tasks.Slayer.js does the assigning.
 *
 * A master is recognised by its resolved cache name (Data.masterForNpcName), so multinpc
 * forms (Nieve -> Steve, Duradel -> Kuradal) work without id lists.
 *
 * Mortimer offers a choice of tasks (Choice.Slayer.js) where the others assign: Assignment
 * opens it straight away (as live does), and so does his transcript's "Slayer Task Choice"
 * step. Transcripts can't wait on an interface, so after the pick the rest of that branch is
 * played again from the step after the interface (the line for the task's modifier), then the
 * menu below. While a choice waits, the other masters refuse (Wiki).
 *
 * The first talk ("Who are you?") is for a player no master ever gave a task (varbit slayer_master 0),
 * by Talk-to and by Assignment. It ends in one, "We'll start you off hunting dwarves, you'll need to
 * kill 18 of them.", with an enchanted gem on the same tick, then the menu below (rsprox.com, rev 241,
 * c05ffc94f3a34b7ca9eaeff042f5feac t50-109). From then on the master asks "'Ello, and what are you after
 * then?". Whose first talk it is: FIRST_TALKS.
 *
 * Where content offers a choice of tasks instead of the assignment (Offer.Slayer.js, a league
 * relic), each assignment path (Assignment, the transcript's assignment step, Turael's
 * replacement, a remote assignment) ends the talk and shows that choice.
 *
 * A TzHaar task taken alone with Hot Stuff (Chaeldar, Nieve/Steve and Duradel/Kuradal give it) is not
 * said as a task line: the master offers TzTok-Jad, and TzKal-Zuk once the player has killed him, in its
 * place (rsprox 75, Mazchna in Leagues V; 198, Duradel). Keeping it says the task line; a swap says "Good
 * luck!" and the new task's line. Both go on to the menu below. With the Master or Grandmaster Combat
 * Achievement rewards a swap first asks how many (ours: no recording shows more than 1, so the count is
 * the amount prompt Offer.Slayer.js asks, between the talk's two halves).
 *
 * A new task is followed by the same menu at every master: "Got any tips for me?", "Can I cancel
 * that task? (30 Points)" (100 at Mortimer; only while the player can pay for it) and "Okay,
 * great!" (Konar adds "Where is that area?" and closes with her own line). Talk-to's "I need another assignment." with no task plays that assignment for every
 * master the same way, as the transcripts' own branches differ (some hold only the line, some
 * no menu). There the master first says "Excellent, you're doing great." (not Konar or
 * Krystilia, whose lines have their own form); Assignment gives only the task line.
 */
const Data = require("./Data.Slayer");
const State = require("./State.Slayer");
const Tasks = require("./Tasks.Slayer");
const Choice = require("./Choice.Slayer");
const Offer = require("./Offer.Slayer");
const Rewards = require("./Rewards.Slayer");
const { stillTalking } = require("../../npcs/StillTalking");

/** Set when the player accepts Turael's offer to replace a task he wouldn't give. */
const REPLACE_ATTRIBUTE = "slayer:replace-offered";
const ASSIGNMENT_OPTION = "I need another assignment.";
/** Turael's transcript holds his assignment menu in the variant for later visits. */
const ASSIGNMENT_VARIANT = "standard-dialogue-subsequent-visits-to-turael";
const CHOICE_WAITING = "Hmm... It appears as though Mortimer has provided you with a task choice, you must go to them in order to pick.";
/**
 * The masters with a first talk, and the page that has it. Vannaka and Nieve say Turael's, word for word (rsprox.com:
 * 74b588f8152b434897713ca3aa70e6e3 t14744-14804, 728aadba6aac4523a418204b50b283c2 t5849-5895). In a league where masters
 * overlook the combat level they ask it is the one on Chaeldar's page, also Duradel's (rsprox 237/01104 t18910-18937).
 * No recording or page has one for the others, nor for those two in the main game.
 */
const TURAELS_FIRST_TALK = { page: "Turael", variant: "standard-dialogue-first-time-speaking-to-turael" };
const LEAGUE_FIRST_TALK = { page: "Chaeldar", variant: "leagues" };
const FIRST_TALKS = new Map([
  ["Turael", TURAELS_FIRST_TALK],
  ["Vannaka", TURAELS_FIRST_TALK],
  ["Nieve", TURAELS_FIRST_TALK],
  ["Chaeldar", LEAGUE_FIRST_TALK],
  ["Duradel", LEAGUE_FIRST_TALK],
]);
/** Whose Talk-to has to be led there: Turael's is his page's own first one. */
const FIRST_TALK_CLICKS = [...FIRST_TALKS.keys()].filter((name) => name !== "Turael");
/** Its two openings, the option whose lines end in the first task, and how the line that names it begins. */
const OPENINGS = new Set(["What's a slayer?", "Never heard of you..."]);
const TEACH_OPTION = "Wow, can you teach me?";
const FIRST_TASK_LINE = "We'll start you off hunting ";
/**
 * Said in such a league to a player below the combat level the master asks elsewhere, in the first talk and before each
 * later task (rsprox 237/01104 t18925, t23138, 237/04056 t2355: combat 73, 83 and 96 at Duradel, who asks 100; not by
 * Nieve, who asks 85, to that last player at 94, 98 and 101, nor to players of 124 and more in 18 other recordings).
 */
const OVERLOOKED_LINE = "Normally I wouldn't consider you experienced enough to be taught by me, however during these strange times I will overlook your lack of experience in combat.";
/** That line's place in the talk, played by action() (not a transcript action). */
const FIRST_TASK_ACTION = "slayer_first_task";
const PRAISE = "Excellent, you're doing great.";
const TIPS_OPTION = "Got any tips for me?";
const OKAY_OPTION = "Okay, great!";
const GOOD_LUCK = "Good luck! Don't forget to come back when you need a new assignment.";
/** Konar's menu also asks where the area is, and she closes with her own line (Wiki transcript). */
const AREA_OPTION = "Where is that area?";
const KONAR_GOOD_LUCK = "Once the balance has been served, return to me.";
const TASK_CANCELLED = "Your task has been cancelled.";
/** Krystilia's tip ends with this (Wiki transcript). */
const WILDERNESS_TIP = "You've got to do the task in the Wilderness.";
/** The options that turn the masters' combat check off (false) and on (true), set as they are picked: Mortimer's page has no stage direction for it. */
const COMBAT_CHECK_OPTIONS = new Map([
  ["Stop checking my combat level - I can take anything!", false],
  ["In future, please don't give anything too tough.", true],
]);
/** Spria's line about a task in Morytania without Priest in Peril, and what she says before her quest to anybody else (554f05c8cb2a47e583ba6ae4fca47675 t471). */
const MORYTANIA_CANCELLED = "Oh, you have returned. I have cancelled your current assignment";
const STILL_UNPACKING = "I've only recently moved in and I'm still getting unpacked. Could you come back later?";
/** The menu's cancel option, played by action() (not a transcript action). */
const CANCEL_ACTION = "slayer_cancel_task";
/** Hot Stuff's offer in place of a TzHaar task's line (rsprox 75, 198), "TzTok-Jad" or "TzTok-Jad or TzKal-Zuk". */
const TZHAAR_OFFER = "Ah... Tzhaar... as you are undertaking this task alone, for an extra reward you could choose to slay {bosses} instead of the TzHaar.";
const KEEP_TZHAAR = "Keep current Tzhaar task.";
/** After a swap, before the new task's line (rsprox 75, 198). */
const SWAPPED = "Good luck!";
/** A swap option's action, played by action(); its target is the task's name. */
const SWAP_ACTION = "slayer_tzhaar_swap";
/**
 * The tips for the two tasks: TzKal-Zuk's is recorded (rsprox 198); no recording asks for TzTok-Jad's, so
 * his is ours, on the same lines.
 */
const BOSS_TIPS = new Map([
  [Tasks.TZKAL_ZUK_TASK_ID, "You must complete the entire Inferno, including TzKal-Zuk. Beware, only those skilled in combat should attempt this and death will cancel your task."],
  [Tasks.TZTOK_JAD_TASK_ID, "You must complete the entire Fight Cave, including TzTok-Jad. Beware, only those skilled in combat should attempt this and death will cancel your task."],
]);
const { MORTIMER, MODIFIER } = Data;
/** Konar's master id (slayer-masters.json). */
const KONAR = 8;

let api = null;
let core = null;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function masterFor(definition) {
  const name = definition?.getName?.();
  return name ? Data.masterForNpcName(name) : null;
}

/**
 * Whether the current task is on this master's list (Turael's replacement offer). A Krystilia task never
 * is: it is to kill them in the Wilderness, which Turael/Aya don't ask. A user capture (rev 243, #8216) has
 * Aya replace Krystilia's 85 skeletons, a monster on her own list, with 19 cows. The Wiki's Turael says
 * such a request "will not work"; the recording wins.
 */
function onMastersList(master, task) {
  if (Data.get().masters.get(task.masterId)?.wilderness === true) return false;
  return master.tasks.some((entry) => entry.task.id === task.taskId);
}

/** The line a master says to "I need another assignment." (or the Assignment option). */
function assignmentLine(player, master) {
  const task = Tasks.current(player);
  if (task) return Tasks.stillHunting(player, task);
  if (waitingElsewhere(player, master)) return CHOICE_WAITING;
  if (!Tasks.meetsMaster(player, master)) return tooWeak(player, master);
  const result = Tasks.assign(player, master);
  return result.line ?? result.refused;
}

/** Ours: the Wiki has no line for a player below a master's requirements. */
function tooWeak(player, master) {
  const needs = [];
  const combat = Tasks.combatNeeded(player, master);
  if (combat > 0) needs.push(`a combat level of ${combat}`);
  if (master.slayer > 1) needs.push(`a Slayer level of ${master.slayer}`);
  return `You're not yet experienced enough for my tasks. Come back when you have ${needs.join(" and ")}.`;
}

/** Whether another master's choice of tasks is waiting for the player. */
function waitingElsewhere(player, master) {
  return Choice.pending(player) && State.varbit(player, "slayer_choose_rolled_master") !== master.id;
}

/**
 * Whether content offers this player a choice of tasks from this master now: no task, no other
 * master's choice waiting, the master's levels met (Offer.Slayer.js).
 */
function offersChoice(player, master) {
  if (Tasks.current(player) || waitingElsewhere(player, master) || !Tasks.meetsMaster(player, master)) return false;
  // Ours: a partnered player gets the shared assignment instead; content's choice of tasks is one player's.
  if (Tasks.partnered(player)) return false;
  return Offer.offerFor(player, master) != null;
}

/** Opens something once the talk has closed (closing it closes every interface), unless the player has died or the two have parted. */
function afterTalk(player, npc, open) {
  queueMicrotask(() => {
    if (stillTalking(player, npc ?? null)) open();
  });
}

/** Shows that choice after the talk; `given` as Offer.open has it. */
function offerLater(player, master, npcId, npc, given = null) {
  afterTalk(player, npc, () => Offer.open(player, master, npcId, npc ?? null, given));
}

/** Mortimer's task choice, or his line when he has none to offer. */
function offerChoice(player, master, definition, npcId, npc) {
  if (!Tasks.meetsMaster(player, master)) {
    say(player, definition, tooWeak(player, master));
    return;
  }
  // A new roll waits while a partner who would share it still has a task (Partner.Slayer.js).
  const refused = Choice.pending(player) ? null : Tasks.partnerFor(player, master).refused;
  if (refused) {
    say(player, definition, refused);
    return;
  }
  if (!Choice.open(player, master, npcId, npc ?? null)) {
    say(player, definition, `${master.names[0]} was unable to give you a Slayer task. Please try again later.`);
  }
}

function say(player, definition, text) {
  const { DialogueChainBuilder, NpcDialogue, EndDialogue } = core;
  const chain = new DialogueChainBuilder().add(new NpcDialogue(0, definition.getId(), text), new EndDialogue(1));
  player.getDialogueManager().startDialogues(chain);
}

/**
 * The Assignment option (op3). Caught by click slot, so forms whose definition drops the label
 * still work; a labelled slot must say "Assignment".
 */
function assignmentClick(event) {
  if (event.clickType !== 3) return;
  const label = event.definition?.getActions?.()?.[event.clickType - 1];
  if (label && label !== "Assignment") return;
  const master = masterFor(event.definition);
  if (!master) return;
  event.handled = true;
  spokeTo(event.player, master);
  if (master.id === MORTIMER && !Tasks.current(event.player)) {
    offerChoice(event.player, master, event.definition, event.definition.getId(), event.npc);
    return;
  }
  if (firstTalk(event)) return;
  if (!assignmentTalk(event.player, master) && offersChoice(event.player, master)) {
    Offer.open(event.player, master, event.definition.getId(), event.npc);
    return;
  }
  if (assignmentTalk(event.player, master) && playAssignmentBranch(event)) return;
  if (!Tasks.current(event.player) && playSteps(event.player, master, event.npc, event.definition.getId(), () => overlookedSteps(event.player, master, "") ?? assignmentSteps(event.player, master, false))) return;
  say(event.player, event.definition, assignmentLine(event.player, master));
}

/** The first talk this master (by NPC name) has for the player now, or null: one who can get a task and never had one. */
function firstTalkFor(player, name) {
  const master = Data.masterForNpcName(name);
  if (!master || !FIRST_TALKS.has(name) || State.varbit(player, "slayer_master") !== 0) return null;
  if (Tasks.current(player) || waitingElsewhere(player, master) || !Tasks.meetsMaster(player, master)) return null;
  if (capeOverlooked(player, master)) return null;
  if (overlooksCombat(player, master)) return LEAGUE_FIRST_TALK;
  return FIRST_TALKS.get(name) === LEAGUE_FIRST_TALK ? null : FIRST_TALKS.get(name);
}

/** Whether the player is in a league where this master takes players below the combat level they ask elsewhere. */
function overlooksCombat(player, master) {
  return Tasks.combatNeeded(player, master) < master.combat;
}

/** The line about that before a later task, then the task as the talk gets there; null for a player who hears no such line. */
function overlookedSteps(player, master, text) {
  if (!overlooksCombat(player, master) || player.getSkillManager().getCombatLevel() >= master.combat) return null;
  if (waitingElsewhere(player, master) || !Tasks.meetsMaster(player, master) || offersChoice(player, master)) return null;
  return [{ npc: OVERLOOKED_LINE }, { type: "action", action: "slayer_assignment", target: master.names[0], text, overlooked: true }];
}

/** Plays the first talk; false when it isn't time for one. Talk-to at Turael needs no help: it is his page's first (dialogueVariant). */
function firstTalk({ player, npc, definition }) {
  const variant = firstTalkFor(player, definition.getName());
  if (!variant) return false;
  const request = { player, npc, npcId: definition.getId(), variant, exact: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

/** Talk-to at the masters whose first talk is on another page or isn't their page's first. Only the forms with Assignment are the masters. */
function firstTalkClick(event) {
  return event.definition.getActions().includes("Assignment") && firstTalk(event);
}

/**
 * The master's answer to an assignment asked for with no task held, as transcript steps: the
 * task line and the menu after it, or the refusal. `first`, the first talk's lines from the one that
 * names the task, are said in the line's place, and the gem comes with the task. Null when content
 * offers a choice of tasks instead (the caller shows it once the talk has closed).
 */
function assignmentSteps(player, master, praise, first = null) {
  const end = { type: "end" };
  if (waitingElsewhere(player, master)) return [{ npc: CHOICE_WAITING }, end];
  if (!Tasks.meetsMaster(player, master)) return [{ npc: tooWeak(player, master) }, end];
  if (offersChoice(player, master)) return null;
  const result = Tasks.assign(player, master);
  if (!result.line) return [{ npc: result.refused }, end];
  if (!first) return tzhaarOfferSteps(player, master, [{ npc: result.line }]) ?? [{ npc: praise ? `${PRAISE} ${result.line}` : result.line }, afterTaskMenu(player, master)];
  giveGem(player);
  const [named, ...lines] = first;
  const { count, task } = Tasks.current(player);
  // Turael's page has blanks for both, Chaeldar's the writer's own "cows".
  const said = [{ npc: named.npc.replace(/hunting .+?, you'll need to kill \S+ /, `hunting ${Tasks.taskName(task)}, you'll need to kill ${count} `) }, ...lines];
  return tzhaarOfferSteps(player, master, said, lines) ?? [...said, afterTaskMenu(player, master)];
}

/** The gem a first task comes with. Recorded with a free slot; that a full pack has it dropped is ours, as for a quest's reward. */
function giveGem(player) {
  player.getInventory().forceAdd(player, new core.Item(core.ItemIdentifiers.ENCHANTED_GEM, 1));
}

/** The first task, `lines` being the transcript's from the one that names it. */
function firstTaskSteps(player, master, lines) {
  // A Slayer partner's assignment can give the player one during the talk: then the later talk's line for a held task.
  const held = Tasks.current(player);
  if (held) return [{ npc: `You're still hunting ${Tasks.taskName(held.task)}, you have ${held.count} to go.` }, { type: "end" }];
  return assignmentSteps(player, master, false, lines);
}

/**
 * Hot Stuff's offer for the TzHaar task just set (Tasks.tzhaarOffer), in place of its line (`said`): the master's
 * line and the menu (rsprox 198: "Switch task to TzKal-Zuk.", "Switch task to TzTok-Jad.", "Keep current
 * Tzhaar task."). The task is already TzHaar's, so leaving the talk keeps it. Null when there is no offer.
 * Ours: Talk-to's praise is left out, as the recordings' Assignment says the line alone; `lines`, those about
 * a first task's gem, follow either answer.
 */
function tzhaarOfferSteps(player, master, said, lines = []) {
  const offered = Tasks.tzhaarOffer(player);
  if (offered.length === 0) return null;
  const names = offered.map((taskId) => Data.get().taskById.get(taskId)?.displayName ?? "");
  const options = names.map((name) => ({
    text: `Switch task to ${name}.`,
    steps: [{ type: "action", action: SWAP_ACTION, target: name, lines }],
  }));
  options.push({ text: KEEP_TZHAAR, steps: [...said, afterTaskMenu(player, master)] });
  return [{ npc: TZHAAR_OFFER.replace("{bosses}", [...names].reverse().join(" or ")) }, { type: "choice", options }];
}

/**
 * A swap option: with one kill the most a task may be, the swap and the rest of the talk; with more, the
 * talk ends for the amount prompt and the rest plays once the player has typed a count (swapCount).
 */
function swapAction(request, master) {
  const { player } = request;
  const taskId = Tasks.tzhaarOffer(player).find((id) => Data.get().taskById.get(id)?.displayName === request.target);
  request.handled = true;
  if (taskId == null) {
    request.steps = [{ type: "end" }];
    return;
  }
  const max = Tasks.tzhaarBossMax(player);
  if (max <= 1) {
    request.steps = swappedSteps(player, master, Tasks.takeTzhaarOffer(player, taskId, 1), request.step.lines);
    return;
  }
  request.end = true;
  const npcId = request.npcId ?? request.definition.getId();
  const npc = request.npc ?? null;
  const { lines } = request.step;
  afterTalk(player, npc, () => {
    // acceptsZero/acceptsNegative: 0 or less is out of range and says so, as Offer.Slayer.js's count does.
    player.setEnteredAmountAction({ acceptsZero: true, acceptsNegative: true, execute: (count) => swapCount(player, master, taskId, npcId, npc, lines, count) });
    player.getPacketSender().sendEnterAmountPrompt(`How many would you like to slay? (1-${max})`);
  });
}

/** The count typed for a swap: out of range says so and keeps the TzHaar task; else the swap and the talk's rest. */
function swapCount(player, master, taskId, npcId, npc, lines, count) {
  if (!stillTalking(player, npc)) return;
  const max = Tasks.tzhaarBossMax(player);
  const amount = Math.floor(Number(count));
  if (!Number.isInteger(amount) || amount < 1 || amount > max) {
    player.sendMessage(`You must choose an amount between 1 and ${max}.`);
    return;
  }
  const line = Tasks.takeTzhaarOffer(player, taskId, amount);
  if (!line) return;
  if (playSteps(player, master, npc, npcId, () => swappedSteps(player, master, line, lines))) return;
  const definition = core.NpcDefinition.forId(npcId);
  if (definition) say(player, definition, line);
  else player.sendMessage(line);
}

/** "Good luck!", the new task's line, `lines` and the menu; just the end when the swap did not happen. */
function swappedSteps(player, master, line, lines) {
  if (!line) return [{ type: "end" }];
  return [{ npc: SWAPPED }, { npc: line }, ...lines, afterTaskMenu(player, master)];
}

/** Whether this master's Talk-to assignment starts with the praise (Konar and Krystilia word theirs apart). */
function praises(master) {
  return !master.locations && master.wilderness !== true;
}

/** "Okay, great!" and the master's closing line. */
function okaySteps(master) {
  return [{ player: OKAY_OPTION }, { npc: master.locations ? KONAR_GOOD_LUCK : GOOD_LUCK }, { type: "end" }];
}

/** The menu after a new task; cancelling is offered only while the player can pay for it. */
function afterTaskMenu(player, master) {
  const tip = { type: "action", action: "slayer_task_tip", target: master.names[0] };
  const tips = [
    { player: TIPS_OPTION },
    tip,
    ...(master.wilderness === true ? [{ npc: WILDERNESS_TIP }] : []),
    { player: "Great, thanks!" },
    { type: "end" },
  ];
  const options = [{ text: TIPS_OPTION, steps: tips }];
  const price = Rewards.cancelPrice(player);
  if (State.varbit(player, "slayer_points") >= price) {
    // Konar's transcript has the player ask; at the other masters the master answers the option.
    const ask = master.locations ? [{ player: "Can I cancel that task?" }] : [];
    options.push({ text: `Can I cancel that task? (${price} Points)`, steps: [...ask, { type: "action", action: CANCEL_ACTION, target: master.names[0] }] });
  }
  if (master.locations) options.push({ text: AREA_OPTION, steps: [{ player: AREA_OPTION }, tip, ...okaySteps(master)] });
  options.push({ text: OKAY_OPTION, steps: okaySteps(master) });
  return { type: "choice", options };
}

/**
 * Plays steps through the dialogue engine as this master's talk (menus and stage directions
 * work as in the transcripts). `build` runs only once the talk can start; when it gives null,
 * the offered choice of tasks shows instead.
 */
function playSteps(player, master, npc, npcId, build) {
  let offered = false;
  const select = () => {
    const steps = build();
    if (!steps) offered = true;
    return steps;
  };
  // Without an NPC, by NPC Contact say, the talk and its task end with a player who dies or leaves.
  const request = { player, npc, npcId, select, whileTalking: !npc, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  if (offered) {
    Offer.open(player, master, npcId, npc ?? null);
    return true;
  }
  return request.handled === true;
}

/**
 * Where Assignment says more than the task line, as the transcript's "I need another
 * assignment." branch does (rsprox captures): Turael and Aya on a task, with their short
 * "You're still hunting ..., you have N to go." and the offer to replace a task they wouldn't
 * give (1445, 2965), and Krystilia's warning before the first Wilderness task (3279, 3434).
 */
function assignmentTalk(player, master) {
  const task = Tasks.current(player);
  if (task) return master.replacesTasks === true;
  return master.wilderness === true && neverHadWildernessTask(player)
    && !waitingElsewhere(player, master) && Tasks.meetsMaster(player, master);
}

/**
 * "If the player has not received a Wilderness assignment before" (Transcript:Krystilia): her first task sets
 * wilderness_master_warning (Tasks.setTask), so skipping one at Turael no longer brings the warning back (#8215).
 * A Wilderness streak also counts, for accounts from before that varbit was set.
 */
function neverHadWildernessTask(player) {
  return State.varbit(player, "wilderness_master_warning") === 0
    && State.varbit(player, "slayer_wilderness_tasks_completed") === 0;
}

/** Plays that branch of the master's transcript, without the player asking. */
function playAssignmentBranch(event) {
  const request = {
    player: event.player,
    npc: event.npc,
    npcId: event.definition.getId(),
    variant: ASSIGNMENT_VARIANT,
    select: (steps) => findOption(steps, ASSIGNMENT_OPTION)?.steps?.filter((step, index) => index > 0 || !step.player),
    handled: false,
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

/** "slayer:assignment": the transcript's assignment step; fills in the master's line. */
function assignmentEvent(request) {
  const master = Data.masterForNpcName(request.npcName) ?? Data.masterForNpcName(request.master);
  if (!master) return;
  const task = Tasks.current(request.player);
  if (task) return;
  if (waitingElsewhere(request.player, master)) {
    request.line = CHOICE_WAITING;
    return;
  }
  if (!Tasks.meetsMaster(request.player, master)) {
    request.line = tooWeak(request.player, master);
    return;
  }
  // A remote assignment or a quest's: no line, the choice follows.
  if (offersChoice(request.player, master)) {
    offerLater(request.player, master, request.npcId ?? request.definitionId ?? null, request.npc);
    return;
  }
  const result = Tasks.assign(request.player, master);
  request.line = result.line ?? result.refused;
}

/** "slayer:task-tip": where to find the task (Konar: the area's hint). */
function taskTipEvent(request) {
  const task = Tasks.current(request.player);
  if (!task) return;
  if (task.area?.hint) {
    request.line = task.area.hint;
    return;
  }
  if (BOSS_TIPS.has(task.taskId)) {
    request.line = BOSS_TIPS.get(task.taskId);
    return;
  }
  const area = task.task ? firstAreaHint(task.taskId) : null;
  request.line = area ?? `You'll find ${Tasks.taskName(task.task)} in many places; your enchanted gem can tell you how many are left.`;
}

/** The first area hint any master gives for this task (only Konar's rows have areas). */
function firstAreaHint(taskId) {
  for (const master of Data.get().masters.values()) {
    for (const entry of master.tasks) {
      if (entry.task.id !== taskId || entry.areaRows.length === 0) continue;
      const area = Data.get().areas.get(entry.areaRows[0]);
      if (area?.hint) return area.hint;
    }
  }
  return null;
}

// --- Transcript conditions and stage directions

const CONDITIONS = [
  [/^If the player doesn't have an assignment yet:/, ({ task }) => task == null],
  [/^If the player already has an assignment:/, ({ task }) => task != null],
  [/^If the player already has an assignment, and they have become ineligible/, () => false],
  [/^If the player has a high combat level:/, () => false],
  // Spria's re-fetched bands of that line (20-39, 40-69, 70+): still off, as the old line was; no recording shows them.
  [/^If the player has a combat level of (?:20-39|40-69|70\+):/, () => false],
  [/^If the player has disabled combat checking:/, ({ player }) => State.varbit(player, "combat_level_reqs_disabled") === 1],
  [/^If the player has enabled combat checking:/, ({ player }) => State.varbit(player, "combat_level_reqs_disabled") !== 1],
  [/^If the assignment isn't on \w+'s task list:/, ({ task, master }) => task != null && !onMastersList(master, task)],
  [/^If the assignment is on \w+'s task list:/, ({ task, master }) => task != null && onMastersList(master, task)],
  [/^If the player already has an assignment from Krystilia:/, ({ task, master }) => task != null && task.masterId === master.id],
  [/^If the player already has an assignment from another slayer master:/, ({ task, master }) => task != null && task.masterId !== master.id],
  [/^If the player has not received a Wilderness assignment before and does not have a current assignment:/,
    ({ player, task }) => task == null && neverHadWildernessTask(player)],
  // Mortimer: his introduction, the modifier of the task just picked, his task count.
  [/^If this is the first time talking to Mortimer:/, ({ player }) => State.varbit(player, "mortimer_introduction") === 0],
  [/^If the player has talked to Mortimer before:/, ({ player }) => State.varbit(player, "mortimer_introduction") === 1],
  [/^If the task selected has a quantity modifier:/, ({ task }) => task?.modifier?.id === MODIFIER.QUANTITY],
  [/^If the task selected has a Slayer Point modifier:/, ({ task }) => task?.modifier?.id === MODIFIER.POINTS],
  [/^If the task selected has a clue scroll modifier:/, ({ task }) => task?.modifier?.id === MODIFIER.CLUES],
  [/^If the task selected has a superior unique chance modifier:/, ({ task }) => task?.modifier?.id === MODIFIER.SUPERIOR_UNIQUES],
  [/^If the task selected has a Slayer experience modifier:/, ({ task }) => task?.modifier?.id === MODIFIER.XP],
  [/^Less than 50 tasks completed:/, ({ player }) => mortimerTasks(player) < 50],
  [/^50\+ tasks completed:/, ({ player }) => mortimerTasks(player) >= 50],
];

function mortimerTasks(player) {
  return State.varp(player, "slayer_mortimer_tasks_completed");
}

function answerCondition(event) {
  const master = masterFor(event.definition);
  if (!master) return null;
  const context = { player: event.player, master, task: Tasks.current(event.player) };
  for (const [pattern, answer] of CONDITIONS) {
    if (pattern.test(event.text)) return answer(context);
  }
  return null;
}

/**
 * Turael/Aya's offer for a Krystilia task, which the transcript doesn't have: a user capture (rev 243,
 * #8216) has Aya say these three lines for revenants, green dragons, chaos druids, hill giants and
 * skeletons alike, in place of the offer's usual three.
 */
function wildernessOfferLine(player, master, task, text) {
  if (master.replacesTasks !== true) return null;
  const from = Data.get().masters.get(task.masterId);
  if (from?.wilderness !== true) return null;
  if (/^You're still hunting \[(task monster|monster)\], (you have|with) \[amount\] to go\.$/.test(text)) {
    return `You're still hunting ${Tasks.taskName(task.task)} in the Wilderness on assignment from ${from.names[0]}, with ${task.count} to go.`;
  }
  if (/^Although, it's not an assignment that I'd normally give/.test(text)) {
    return "Slaying in the Wilderness is hard - I could give you a new assignment, if you'd like.";
  }
  if (/^If you do get a new one, you will reset your standard task streak/.test(text)) {
    return `If I replace your assignment, you will reset your current Wilderness task streak of ${State.varbit(player, "slayer_wilderness_tasks_completed")}. `
      + `Is that okay? It won't affect your standard task streak of ${State.varbit(player, "slayer_tasks_completed")}.`;
  }
  return null;
}

/** Fills the transcripts' blanks ("[amount]", "[task monster]", "[task streak amount]", Mortimer's "[X]"). */
function fillLine(request) {
  const master = masterFor(request.definition);
  if (!master) return;
  const task = Tasks.current(request.player);
  if (request.text?.startsWith(MORYTANIA_CANCELLED)) {
    if (Tasks.needsMorytania(request.player, task)) api.emitCustomEvent("slayer:cancel-task", { player: request.player, quiet: true, free: true });
    else request.text = STILL_UNPACKING;
    return;
  }
  const offer = task && wildernessOfferLine(request.player, master, task, request.text ?? "");
  if (offer) {
    request.text = offer;
    return;
  }
  if (!/\[(amount|number|task monster|monster|task streak amount|X|area)\]/.test(request.text ?? "")) return;
  const streak = State.varbit(request.player, "slayer_tasks_completed");
  // Turael's offer names both streaks (rsprox: "standard task streak of 1 ... Wilderness task streak of 13").
  const wildernessStreak = State.varbit(request.player, "slayer_wilderness_tasks_completed");
  request.text = request.text
    .replace(/Wilderness task streak of \[task streak amount\]/g, `Wilderness task streak of ${wildernessStreak}`)
    .replace(/\[task streak amount\]/g, String(streak))
    .replace(/\[X\]/g, String(mortimerTasks(request.player)))
    // Konar's contact line carries two [amount] blanks; the second is the tally, which is the
    // player's points, not the task's count. Filled here, before the generic blank takes it.
    .replace(/reward point tally is \[amount\]/g, `reward point tally is ${State.varbit(request.player, "slayer_points")}`)
    .replace(/\[(amount|number)\]/g, String(task?.count ?? 0))
    .replace(/\[(task monster|monster)\]/g, Tasks.taskName(task?.task))
    // The item contact's Konar line reads "in [area]" and every area text already carries its own
    // preposition ("in the Crypt of Tonali"), so the transcript's " in" goes with the blank. A task
    // with no area (another master's) drops it.
    .replace(/ in \[area\]/g, task?.area?.text ? ` ${task.area.text}` : "");
}

/**
 * Mortimer's line for the task just picked: "[number]" is the modifier's value and the monster
 * keeps its capital letters (rsprox captures: "Your new task is to kill 183 Aberrant Spectres.").
 */
function chosenLine(task, text) {
  return text
    .replace(/\[amount\]/g, String(task.count))
    .replace(/\[number\]/g, String(task.modifier?.value ?? 0))
    .replace(/\[task monster\]/g, task.task?.displayName ?? "");
}

/** The stage directions that give or take a task, or open the shop or the Rewards window. */
const ACTIONS_BESIDE = new Set(["slayer_assignment", FIRST_TASK_ACTION, SWAP_ACTION, CANCEL_ACTION, "open_shop"]);

/** Plays the assignment's steps in the action's place; without any, the talk ends in content's choice of tasks (`given` as Offer.open has it). */
function giveTask(request, master, steps, given = null) {
  request.handled = true;
  if (steps) {
    request.steps = steps;
    return;
  }
  request.end = true;
  offerLater(request.player, master, request.npcId ?? request.definition.getId(), request.npc, given);
}

function action(request) {
  const master = masterFor(request.definition);
  if (!master) return;
  const { player, step } = request;
  const text = String(request.text ?? "");
  const replacing = step?.type === "missing" && player.getAttribute(REPLACE_ATTRIBUTE) === master.id;
  // The chatbox stays open for a player who has died or been moved off, and when the master has left.
  if ((replacing || ACTIONS_BESIDE.has(request.action)) && !stillTalking(player, request.npc ?? null)) {
    request.handled = true;
    request.end = true;
    return;
  }
  if (master.id === MORTIMER && mortimerAction(request, master)) return;
  if (request.action === "slayer_assignment" && !Tasks.current(player)) {
    giveTask(request, master, (step?.overlooked ? null : overlookedSteps(player, master, text)) ?? assignmentSteps(player, master, praises(master) && text.startsWith(PRAISE)));
    return;
  }
  if (request.action === FIRST_TASK_ACTION) {
    giveTask(request, master, firstTaskSteps(player, master, step.lines), () => {
      giveGem(player);
      return step.lines.slice(1);
    });
    return;
  }
  if (request.action === SWAP_ACTION) {
    swapAction(request, master);
    return;
  }
  if (request.action === CANCEL_ACTION) {
    const cancel = { player, quiet: true, cancelled: false };
    api.emitCustomEvent("slayer:cancel-task", cancel);
    request.handled = true;
    request.steps = cancel.cancelled ? [{ npc: TASK_CANCELLED }, ...okaySteps(master)] : [{ type: "end" }];
    return;
  }
  if (request.action === "open_shop" && request.target === "Slayer Rewards") {
    request.handled = true;
    request.end = true;
    afterTalk(player, request.npc, () => api.emitCustomEvent("slayer:open-rewards", { player, master: master.id }));
    return;
  }
  if (/provides the correspond\w* (Slayer )?(area|task tip)|provides the correspoding area/.test(text)) {
    const tip = { player, master: master.id, line: null };
    taskTipEvent(tip);
    request.handled = true;
    request.steps = tip.line ? [{ npc: tip.line }] : [];
    return;
  }
  // Turael's "Yes, please." to replacing a task he wouldn't give (the Wiki has no text after it).
  if (replacing) {
    player.setAttribute(REPLACE_ATTRIBUTE, null);
    request.handled = true;
    // Asked before the held task goes, so a partner refusal (or the warning), or too few tasks both
    // partners can do, leaves it and the streak in place (review of PR #7111, finding 1).
    const gate = Tasks.partnerFor(player, master);
    const refused = gate.refused ?? (gate.partner ? Tasks.partnerShortfall(player, master, gate.partner) : null);
    if (refused) {
      request.steps = [{ npc: refused }];
      return;
    }
    const line = replaceTask(player, master, gate);
    if (line) request.steps = Tasks.current(player) ? [{ npc: line }, afterTaskMenu(player, master)] : [{ npc: line }];
    else {
      request.end = true;
      offerLater(player, master, request.npcId ?? request.definition.getId(), request.npc);
    }
  }
}

/** Mortimer's stage directions: the task choice (ends the talk; the pick plays the rest) and the line for the picked task. */
function mortimerAction(request, master) {
  const { player } = request;
  if (request.action === "open_interface" && request.target === "Slayer Task Choice") {
    request.handled = true;
    request.end = true;
    const npcId = request.npcId ?? request.definition.getId();
    afterTalk(player, request.npc, () => offerChoice(player, master, request.definition, npcId, request.npc));
    return true;
  }
  const task = Tasks.current(player);
  if (request.action === "slayer_assignment" && task) {
    request.handled = true;
    request.steps = [{ npc: chosenLine(task, String(request.text ?? "")) }];
    return true;
  }
  return false;
}

/**
 * After a pick (Choice.Slayer.js): Mortimer's transcript from the step after the task choice,
 * or just the task's line if the transcript can't be played.
 */
function taskChosen({ player, master, npcId, npc }) {
  const definition = npcId != null ? core.NpcDefinition.forId(npcId) : null;
  const select = (steps) => afterTaskChoice(steps, player, Data.get().masters.get(master));
  const request = { player, npc, npcId, variant: "standard-dialogue", select, whileTalking: true, handled: false };
  if (definition) api.emitCustomEvent("npc-dialogue:start", request);
  if (request.handled) return;
  const task = Tasks.current(player);
  if (task) player.sendMessage(`Your new task is to kill ${task.count} ${task.task?.displayName ?? ""}.`);
}

/**
 * The steps after "Slayer Task Choice" in the "I need another assignment." branch. Their
 * "continue" jumps lead to the rewards menu in the Wiki's export, while live goes on to the
 * tips/cancel menu, so they are left out. That menu is afterTaskMenu's: the transcript's own only
 * says that the task is cancelled, and offers it to a player who can't pay for it too.
 */
function afterTaskChoice(steps, player, master) {
  const option = findOption(steps, "I need another assignment.");
  const branch = option?.steps?.find((step) => step.type === "condition" && /doesn't have an assignment yet/.test(step.text));
  const at = branch?.steps?.findIndex((step) => step.action === "open_interface") ?? -1;
  if (at < 0) return null;
  const lines = branch.steps.slice(at + 1).filter((step) => step.type !== "choice").map((step) => (step.type === "condition"
    ? { ...step, steps: (step.steps ?? []).filter((inner) => inner.type !== "jump") }
    : step));
  return [...lines, afterTaskMenu(player, master)];
}

function findOption(steps, text) {
  for (const step of steps ?? []) {
    for (const option of step.options ?? []) {
      if (option.text === text) return option;
      const deeper = findOption(option.steps, text);
      if (deeper) return deeper;
    }
    const nested = findOption(step.steps, text);
    if (nested) return nested;
  }
  return null;
}

/**
 * Turael/Aya replace a task from another master's list; the held task's streak resets (Wiki, Slayer
 * reward point: changing a Krystilia task "will only reset your Wilderness Slayer task streak").
 */
function replaceTask(player, master, gate = Tasks.partnerFor(player, master)) {
  // A partner refusal or too few shared tasks: said before anything is cleared, so the held task and
  // streak stay (review of PR #7111, finding 1).
  const refused = gate.refused ?? (gate.partner ? Tasks.partnerShortfall(player, master, gate.partner) : null);
  if (refused) return refused;
  const held = Tasks.current(player);
  const wilderness = held != null && Data.get().masters.get(held.masterId)?.wilderness === true;
  Tasks.clear(player);
  State.setVarbit(player, wilderness ? "slayer_wilderness_tasks_completed" : "slayer_tasks_completed", 0);
  // Null when content offers a choice instead (the caller shows it).
  if (offersChoice(player, master)) return null;
  const result = Tasks.assign(player, master, Math.random, gate);
  return result.line ?? result.refused;
}

/** Ours (no capture sets it): having spoken to Konar unlocks her NPC Contact entry (cs2 9733 reads konar_spoken). */
function spokeTo(player, master) {
  if (master?.id === KONAR && State.varbit(player, "konar_spoken") === 0) State.setVarbit(player, "konar_spoken", 1);
}

function choice(event) {
  const master = masterFor(event.definition);
  spokeTo(event.player, master);
  if (master && COMBAT_CHECK_OPTIONS.has(event.option)) {
    State.setVarbit(event.player, "combat_level_reqs_disabled", COMBAT_CHECK_OPTIONS.get(event.option) ? 0 : 1);
  }
  if (master?.id === MORTIMER) {
    // His introduction ends at the first menu; the next talk is the short greeting.
    if (State.varbit(event.player, "mortimer_introduction") === 0) State.setVarbit(event.player, "mortimer_introduction", 1);
    return;
  }
  if (master && event.option === ASSIGNMENT_OPTION && talkToAssignment(event, master)) return;
  if (!master?.replacesTasks) return;
  const offered = event.option === "Yes, please." && Tasks.current(event.player) != null;
  event.player.setAttribute(REPLACE_ATTRIBUTE, offered ? master.id : null);
}

/**
 * The first talk. Both openings end in the menu one of them has written out, where the page has the other jump there, over a
 * line too many at Turael ("my foe never lives to tell of me" after "What's a slayer?"; live leaves it out, rsprox.com
 * 387b0757f46c45e29ae209dbb689dc90 t1276-1277). "Wow, can you teach me?" keeps its lines up to the one that names the task,
 * where action() plays the assignment as the talk gets there. (The engine works out a run of plain lines as the first of
 * them shows.)
 */
function menu(event) {
  const master = masterFor(event.definition);
  if (!master) return;
  const written = event.options.filter((option) => OPENINGS.has(option.text)).flatMap((option) => option.steps).find((step) => step.options?.some(teaches));
  event.options = event.options.map((option) => {
    if (written && OPENINGS.has(option.text)) {
      return { ...option, steps: [...option.steps.filter((step) => step.type !== "jump" && step.type !== "choice"), written] };
    }
    if (!teaches(option)) return option;
    const at = option.steps.findIndex(namesFirstTask);
    const experienced = event.player.getSkillManager().getCombatLevel() >= master.combat;
    const before = option.steps.slice(0, at).filter((step) => !(experienced && step.npc === OVERLOOKED_LINE));
    const lines = option.steps.slice(at).filter((step) => typeof step.npc === "string");
    return { ...option, steps: [...before, { type: "action", action: FIRST_TASK_ACTION, target: master.names[0], lines }] };
  });
}

const namesFirstTask = (step) => step.npc?.startsWith(FIRST_TASK_LINE) === true;
const teaches = (option) => option.text === TEACH_OPTION && option.steps.some(namesFirstTask);

/**
 * Talk-to's "I need another assignment." with no task: the player's line, then the assignment
 * (action() answers its step). Krystilia's warning before a first Wilderness task stays her
 * transcript's.
 */
function talkToAssignment(event, master) {
  const { player } = event;
  if (Tasks.current(player)) return false;
  if (master.wilderness === true && neverHadWildernessTask(player)) return false;
  const steps = [
    { player: ASSIGNMENT_OPTION },
    { type: "action", action: "slayer_assignment", target: master.names[0], text: praises(master) ? PRAISE : "" },
  ];
  if (!playSteps(player, master, event.npc, event.npcId ?? event.definition.getId(), () => steps)) return false;
  event.end = true;
  return true;
}

/** Steve's Slayer-master form plays his master's talk; the wyvern-cave Steve keeps his own. */
const STEVE_MASTER_VARIANT = "standard-dialogue-slayer-master";

/** A worn Slayer (or max) cape overlooks the combat level a master asks (the dump's bypass variant). */
const CAPE_BYPASS_VARIANT = "getting-a-task-bypassing-the-combat-level-requirement-with-a-slayer-cape";

function dialogueVariant({ player, npcId, definition }) {
  const id = definition?.getId?.() ?? npcId;
  if (id != null && id === core.CacheDefinitions.getNpcId("slayer_master_steve")) return STEVE_MASTER_VARIANT;
  if (!player || api == null) return null;
  const master = masterFor(definition);
  // Turael's page lists his first talk first; Aya's has no such talk.
  if (master && definition.getName() === "Turael" && !firstTalkFor(player, "Turael")) return ASSIGNMENT_VARIANT;
  return master && !Tasks.current(player) && capeOverlooked(player, master) ? CAPE_BYPASS_VARIANT : null;
}

/** Whether the player is too weak for the master and wears the cape that makes up for it. */
function capeOverlooked(player, master) {
  if (player.getSkillManager().getCombatLevel() >= Tasks.combatNeeded(player, master)) return false;
  const request = { player, skill: "SLAYER", inventory: false, result: false };
  api.emitCustomEvent("skillcape:has-perk", request);
  return request.result === true;
}

/** "Slayer Equipment (shop)": matched by id, which the importer preserves across regenerations. */
const EQUIPMENT_SHOP_ID = 1324;

/** Trade (op4): the equipment shop, for forms the shops.json binding misses (Nieve 1455). */
function trade(event) {
  if (!masterFor(event.definition)) return false;
  const shop = core.ShopDefinition.all().find((definition) => definition.getId() === EQUIPMENT_SHOP_ID);
  if (!shop) return false;
  core.ShopManager.open(event.player, shop.getId(), true);
  return true;
}

/** Rewards (op5): the rewards interface (Rewards.Slayer.js). */
function rewards(event) {
  const master = masterFor(event.definition);
  if (!master) return false;
  api.emitCustomEvent("slayer:open-rewards", { player: event.player, master: master.id });
  return true;
}

function attach(pluginApi) {
  pluginApi.onAnyNpcInteraction({ Trade: trade, Rewards: rewards });
  pluginApi.onNpcInteraction(assignmentClick);
  pluginApi.onNpcsInteraction(FIRST_TALK_CLICKS, { "Talk-to": firstTalkClick });
  pluginApi.onNpcDialogueCondition(answerCondition);
  pluginApi.onNpcDialogueVariant?.(dialogueVariant);
  pluginApi.onCustomEvent("slayer:assignment", assignmentEvent);
  pluginApi.onCustomEvent("slayer:task-tip", taskTipEvent);
  pluginApi.onCustomEvent("npc-dialogue:line", fillLine);
  pluginApi.onCustomEvent("npc-dialogue:action", action);
  pluginApi.onCustomEvent("npc-dialogue:choice", choice);
  pluginApi.onCustomEvent("npc-dialogue:menu", menu);
  pluginApi.onCustomEvent("slayer:task-chosen", taskChosen);
}

module.exports = {
  init,
  attach,
  assignmentLine,
  answerCondition,
  fillLine,
  dialogueVariant,
  replaceTask,
};
