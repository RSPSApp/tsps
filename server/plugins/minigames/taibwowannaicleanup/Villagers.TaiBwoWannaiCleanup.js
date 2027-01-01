/**
 * Tai Bwo Wannai Cleanup: the ten villagers who turn favour into trading sticks.
 *
 * Each has a multinpc on its chat_ varbit: 0 hides them, 1 shows them holding sticks (due), 2-7
 * without. rsprox 227/01858 and 231/03030: every one is 1 from login, a claim sets it to 7, and it
 * steps down one every 300 ticks (1800 to due again; the Wiki's 15-18 minutes, logged in). A claim
 * is their recorded line, then (once it's continued) the sticks and the item box "You get N
 * trading sticks. You are left with P% favour.", one point spent per stick.
 *
 * They are back in the village once Jungle Potion is complete: every chat_ varbit is 0 until then and turns 1 on the
 * tick it completes (rsprox.com, five recordings: f1b344438d2e40c9aff4ee9d2567d0bd t2589,
 * eccb0e8991794333b2b680e655c7bfc1 t2704, b5c8010aca0e4fc9aa766cdf4cd5d3af t7505, 9e5ba8058b764116bd114d8879690ee4
 * t7001, 04a1ebe93855449b8c2fcc6ad53851e5 t3567).
 *
 * The Wiki's order: Murcaily explains the cleanup (cleanup_progress 1), sticks only come after a
 * fence repair, and the first from Murcaily. The payout grows with favour; the Wiki gives no
 * formula, so it is a fit to the three recorded claims (419 -> 23, 921 -> 71, 1000 -> 79 points ->
 * sticks). Villager clothes (more sticks, Wiki) are not modelled.
 */
const Common = require("./Common.TaiBwoWannaiCleanup");
const { startTranscript } = require("../../quests/QuestRuntime");
const { onNextLine } = require("../../world/NextLine");
const Favour = require("./Favour.TaiBwoWannaiCleanup");

const { ATTR } = Common;
/** The chat_ value that hides a villager. */
const HIDDEN = 0;

/** By player: the villagers whose own 300-tick clock is running. */
const counting = new WeakMap();

function cooldowns(player) {
  const saved = player.getAttribute(ATTR.COOLDOWNS);
  return saved && typeof saved === "object" ? saved : {};
}

/** The villager's chat_ value: 1 (due) unless claimed from in the last 1800 ticks. */
function cooldownOf(player, villager) {
  return Math.max(Common.data.villagerCooldown.ready, Number(cooldowns(player)[villager.name]) || 0);
}

function setCooldown(player, villager, value) {
  player.setAttribute(ATTR.COOLDOWNS, { ...cooldowns(player), [villager.name]: value });
  sendVillager(player, villager);
}

/** The villager's chat_ varbit: hidden until Jungle Potion is complete, then the cooldown. */
function sendVillager(player, villager) {
  Common.varbit(player, villager.varbit, Common.questComplete(player) ? cooldownOf(player, villager) : HIDDEN);
}

/** Jungle Potion moved on (or back, by command): the villagers with it. */
function questStageChanged({ player, key }) {
  if (key !== Common.data.quest) return;
  for (const villager of Common.data.villagers) sendVillager(player, villager);
}

/** Sticks for a claim at `points` favour points: at least one while any favour is left (Wiki). */
function sticksFor(points) {
  const { linear, square } = Common.data.sticks;
  if (points <= 0) return 0;
  return Math.min(points, Math.max(1, Math.round(points * (linear + square * points))));
}

function villagerOf(npcId) {
  const npc = (name) => Common.core.CacheDefinitions.getNpcId(name);
  return Common.data.villagers.find((villager) => npcId === npc(villager.npc) || npcId === npc(`${villager.npc}_nosticks`)) ?? null;
}

/** Whether `villager` gives `player` sticks now. */
function canClaim(player, villager) {
  const { progress } = Common.data;
  const stage = Common.progress(player);
  if (stage < (villager.first ? progress.repaired : progress.claimed)) return false;
  if (cooldownOf(player, villager) !== Common.data.villagerCooldown.ready) return false;
  return sticksFor(Favour.points(player)) > 0;
}

/** Pays a claim; whether it paid (no sticks due, or no room for them: nothing, and false). */
function grant(player, villager) {
  if (player.isLeavingWorld?.()) return false;
  // Re-checked once the line is continued: nothing may have changed, but nothing pays twice.
  if (!canClaim(player, villager)) return false;
  const sticks = sticksFor(Favour.points(player));
  const item = Common.objId(Common.data.sticks.item);
  const inventory = player.getInventory();
  // Content may raise the sticks handed over ("minigame:points"); the favour spent is the sticks' own.
  const award = { player, minigame: "tai-bwo-wannai-cleanup", points: sticks };
  Common.api.emitCustomEvent("minigame:points", award);
  if (!Number.isSafeInteger(award.points) || award.points <= 0 || player.isLeavingWorld?.() ||
      !canClaim(player, villager) || sticksFor(Favour.points(player)) !== sticks) return false;
  const reward = new Common.core.Item(item, award.points);
  if (inventory.getAddableAmount(reward) < award.points) {
    player.sendMessage(Common.message("noRoom"));
    return false;
  }
  Favour.spend(player, sticks);
  setCooldown(player, villager, Common.data.villagerCooldown.claimed);
  inventory.add(reward);
  Common.advance(player, Common.data.progress.claimed);
  startCooldown(player, villager);
  const { DialogueChainBuilder, EndDialogue, ItemStatementDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, item, Common.message("claimed", { sticks: award.points, favour: Favour.percentage(player) })),
    new EndDialogue(1),
  ));
  return true;
}

/** The broodoo tribal masks: villagers take a wearer for the beast (Wiki transcripts). */
const TRIBAL_MASKS = new Set([6335, 6337, 6339]);
const wearsTribalMask = (player) => TRIBAL_MASKS.has(player.getEquipment().getItems()[Common.core.Equipment.HEAD_SLOT]?.getId());

/** Their fright at a masked player, ahead of any claim. Gabooty's page has no such talk. */
function frightened(player, villager, npc, npcId) {
  if (!wearsTribalMask(player)) return false;
  const variant = villager.name === "Fanellaman"
    ? "talking-to-him-while-wearing-a-tribal-mask" : "if-the-player-is-wearing-a-tribal-mask";
  return startTranscript(Common.api, player, npcId, villager.name, variant, null, npc) !== false;
}

/** Talk-to: the fright for a masked player; the claim when sticks are due; otherwise the villager's own transcript. */
function talkTo(event) {
  const { player } = event;
  const villager = villagerOf(event.npcId);
  if (villager && frightened(player, villager, event.npc ?? null, event.npcId)) {
    event.handled = true;
    return true;
  }
  if (!villager || !canClaim(player, villager)) return false;
  event.handled = true;
  const { ActionDialogue, DialogueChainBuilder, NpcDialogue } = Common.core;
  const npcId = Common.core.CacheDefinitions.getNpcId(villager.npc);
  const offer = Common.action(player, player);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    villageLine(new NpcDialogue(0, npcId, Common.message(villager.first && Common.progress(player) < Common.data.progress.claimed ? "firstClaim" : "claim")), {}),
    new ActionDialogue(1, { execute: () => !Common.interrupted(player, offer) && grant(player, villager) }),
  ));
  return true;
}

/** Steps `villager` one closer to due every 300 ticks from its claim while logged in. */
function startCooldown(player, villager) {
  const running = counting.get(player) ?? new Set();
  counting.set(player, running);
  if (running.has(villager.name)) return;
  running.add(villager.name);
  const { Task, TaskManager } = Common.core;
  const { ready, stepTicks } = Common.data.villagerCooldown;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(stepTicks, null, false);
    }
    execute() {
      if (player.isRegistered()) {
        const value = cooldownOf(player, villager) - 1;
        if (value >= ready) setCooldown(player, villager, value);
        if (value > ready) return;
      }
      running.delete(villager.name);
      this.stop();
    }
  })());
}

function sendOnLogin({ player }) {
  for (const villager of Common.data.villagers) {
    sendVillager(player, villager);
    if (cooldownOf(player, villager) > Common.data.villagerCooldown.ready) startCooldown(player, villager);
  }
}

// ------------------------------------------------------------------ Murcaily's transcript

/**
 * His "if you're stuck for something to do" is where he explains the cleanup; his "I see that
 * you've been hacking away" is said once. Both count when the page is reached (`before`).
 */
function toldOnLine(event) {
  if (event.definition?.getName?.() !== "Murcaily") return;
  const text = String(event.text ?? "");
  const { player } = event;
  if (text.startsWith(Common.data.murcaily.toldLine)) {
    event.before = () => Common.advance(player, Common.data.progress.told);
  } else if (text.startsWith(Common.data.murcaily.hackedLine)) {
    event.before = () => player.setAttribute(ATTR.HACK_TOLD, true);
  }
}

/**
 * Every villager's "I've been doing some work around the village." splits on whether they give
 * sticks now, worded villager by villager (the Wiki transcripts): the claim side, and the side
 * that says "I've already given you some trading sticks and I don't have any more on me at the
 * moment...". Unanswered, the runtime took the first, the claim, every time: on a villager's
 * cooldown it played their claim line and the Wiki's "You get [amount] trading sticks. You are left
 * with [percentage] favour." as it stands, giving nothing.
 */
const CLAIM_SIDE = [
  /^If the player can claim trading sticks from .+:$/,
  /^If the player is due to receive trading sticks:$/,
  /^If the player has not recently claimed trading sticks from .+:$/,
  /^If he wants to give you trading sticks:$/,
  /^If Murcaily wants to give the player some trading sticks:$/,
];
const REFUSAL_SIDE = [
  /^If the player can't claim trading sticks from .+:$/,
  /^If the player has already received trading sticks:$/,
  /^If the player has recently claimed trading sticks from .+:$/,
  /^If he doesn't want to give you trading sticks:$/,
  /^If Murcaily already gave some trading sticks recently:$/,
];

/** The villager a transcript event is about, by its NPC's name. */
function villagerNamed(event) {
  const name = event.definition?.getName?.();
  return Common.data.villagers.find((villager) => villager.name === name) ?? null;
}

/** A villager's claim conditions: the claim side when they give sticks now, the refusal otherwise. */
function answerClaimCondition(event) {
  const villager = villagerNamed(event);
  if (!villager) return undefined;
  const text = String(event.text ?? "");
  if (CLAIM_SIDE.some((pattern) => pattern.test(text))) return canClaim(event.player, villager);
  if (REFUSAL_SIDE.some((pattern) => pattern.test(text))) return !canClaim(event.player, villager);
  return undefined;
}

/**
 * The claim side's hand-over: its "receive" action, its placeholder box ("You get [amount]...",
 * "[some amount of]") or the step the Wiki marks missing (Jagbakoba, Karaday, Safta Doc) is the
 * real claim: the sticks, the favour spent and the box with their numbers.
 */
const MISSING_CLAIM_STEPS = new Set(["4WXcsG", "XlUgxz", "DyRe-6"]);
function claimStep(event) {
  const villager = villagerNamed(event);
  if (!villager || event.handled) return;
  const text = String(event.text ?? "");
  const handOver = (event.kind === "message" && /trading sticks\. You are left with/.test(text))
    || (event.action === "receive" && /trading sticks/.test(text))
    || (event.step?.type === "missing" && MISSING_CLAIM_STEPS.has(event.stepId));
  if (!handOver) return;
  event.handled = true;
  // A claim that paid starts its own box; one that didn't (no room) ends the branch, so a second
  // hand-over step (Layleen's, Rionasta's) does not refuse again (review).
  // startedOn is the same location snapshot throughout one transcript.
  const offer = offers.get(event.player);
  offers.delete(event.player);
  if (!offer || offer.startedOn !== event.startedOn || Common.interrupted(event.player, offer.action) ||
      !grant(event.player, villager)) event.end = true;
}

/** His transcript's cleanup conditions, from the progress (the first claim itself is talkTo). */
function answerCondition(event) {
  const claim = answerClaimCondition(event);
  if (claim !== undefined) return claim;
  if (event.definition?.getName?.() !== "Murcaily") return undefined;
  const { conditions } = Common.data.murcaily;
  const { player } = event;
  const stage = Common.progress(player);
  const { progress } = Common.data;
  switch (event.text) {
    // His welcome back, until he has told the player about the cleanup.
    case conditions.afterJunglePotion: return stage < progress.told;
    case conditions.hackedNotRepaired: return stage === progress.hacked && player.getAttribute(ATTR.HACK_TOLD) !== true;
    case conditions.repaired: return false;
    case conditions.notHacked: return stage < progress.hacked;
    case conditions.hacked: return stage >= progress.hacked;
    default: return undefined;
  }
}

// Native chatboxes bypass interface:opened. Remember every page when it is
// sent, even if another dialogue replaces it before its first reply arrives.
const CHATBOX = (162 << 16) | 568;
/** Mount -> the talk it is a line of. Most of these talks have no owner. */
const mounts = new WeakMap();
const menuMounts = new WeakSet();
const offers = new WeakMap();

function villageLine(dialogue, talk) {
  const send = dialogue.send.bind(dialogue);
  dialogue.send = player => {
    send(player);
    const mount = player.getPacketSender().getSubInterfaceAt(CHATBOX);
    if (mount) mounts.set(mount, talk);
  };
  return dialogue;
}

function trackLine(event) {
  if (!villagerNamed(event)) return;
  // One object throughout one transcript.
  event.onPage = dialogue => villageLine(dialogue, event.startedOn ?? {});
  const before = event.before;
  event.before = () => {
    before?.();
    offers.set(event.player, { startedOn: event.startedOn, action: Common.action(event.player, event.player) });
  };
}

function trackMenu(event) {
  if (!villagerNamed(event)) return;
  const previous = event.onPresented;
  event.onPresented = mount => {
    if (mount) menuMounts.add(mount);
    previous?.(mount);
  };
}

// Core checks live prompts first. A native option clears the pending prompt,
// so a queued choice from our old menu could otherwise answer it.
function staleMenuReply(event) {
  const { player, groupId, clickedMount } = event;
  if (groupId !== 219 || !menuMounts.has(clickedMount) || Common.core.MultiChatboxPrompt.getPending(player)) return;
  if (clickedMount === player.getPacketSender().getSubInterfaceAt(CHATBOX)) return;
  event.handled = true;
  return true;
}

function checkContinue(input) {
  const { player, packet, clickedMount } = input;
  const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
    : packet.type === "widget_action" ? packet.groupId : -1;
  if (group !== 231 && group !== 217 && group !== 229) return;
  const mount = player.getPacketSender().getSubInterfaceAt(CHATBOX);
  const next = onNextLine(input, mounts.get(mount));
  if (!next && clickedMount !== undefined && clickedMount !== mount && (mounts.has(clickedMount) || mounts.has(mount))) {
    input.handled = true;
  } else if (mounts.has(mount) && player.isLeavingWorld?.()) {
    input.handled = true;
  }
}

function attachVillagers(api) {
  api.persistAttribute(ATTR.COOLDOWNS, {});
  api.persistAttribute(ATTR.HACK_TOLD, false);
  api.onPlayerLogin(sendOnLogin);
  api.onCustomEvent("quest:stage-changed", questStageChanged);
  for (const villager of Common.data.villagers) api.onNpcInteraction(villager.name, { "Talk-to": talkTo });
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", toldOnLine);
  api.onCustomEvent("npc-dialogue:line", trackLine);
  api.onCustomEvent("npc-dialogue:menu", trackMenu);
  api.onInterfaceActionClick(staleMenuReply);
  api.onCustomEvent("player:input", checkContinue);
  api.onCustomEvent("npc-dialogue:action", claimStep);
}

module.exports = { attachVillagers, villageLine, talkTo, canClaim, sticksFor, cooldownOf, villagerOf, answerCondition, claimStep, toldOnLine };
