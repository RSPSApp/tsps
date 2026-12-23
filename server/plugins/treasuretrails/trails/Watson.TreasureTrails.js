"use strict";

// Watson's master clues (Wiki "Watson", Transcript:Watson; the exchange from live captures,
// rsprox.net): use an easy, a medium, a hard and an elite clue on him, one of each, and he hands
// over a master clue (a scroll box after X Marks the Spot). "Check" says which tiers he still needs.
// He keeps all four while the player can't be given another master clue (Wiki), and hands it over at
// the next Talk-to or Check with room for it.
const Runtime = require("./Runtime.TreasureTrails");
const Dialogue = require("./Dialogue.TreasureTrails");
const LOWER_TIERS = ["easy", "medium", "hard", "elite"];
const GIVEN_ATTRIBUTE = tier => `treasure-trails:watson-${tier}`;
// The first talk turns him from trail_watson_pre_talk into trail_watson_post_talk, the form with "Check".
const SPOKEN_ATTRIBUTE = "treasure-trails:watson-spoken";
const ARTICLE = { easy: "an", medium: "a", hard: "a", elite: "an" };
const HANDED = "You hand over the clue scroll to Watson.";
const HANDED_ALL = "You hand over the clue scrolls to Watson.";
const ALREADY = "You have already given Watson a clue scroll of that tier.";
const NICE_WORK = "Nice work [player name], I've had one of each lower tier clue scroll from you.";
const TOO_MANY = "I have a master scroll box for you, but you already have too many of them! Finish them or discard them, I don't care which.";
// Ours: his transcript has this line for a blueprint and a full inventory, and none for the master clue.
const NO_SPACE = "You don't have enough space for it.";
const NOTHING_NEW = "You need to bring me clue scroll you haven't already given me [player name].";
const STANDARD = "standard-dialogue-subsequent-conversations";
const WHO = "Who are you?";
const SOMETHING = "I have something for you.";
const NOTICEBOARD = "What is that noticeboard for?";
// NPC Contact's list (cache table npc_contact).
const CONTACT_ID = 16;
const MASTER_SHERLOCK = "using-a-clue-scroll-on-watson-master-clue-with-an-active-sherlock-step";
const MASTER_OTHER = "using-a-clue-scroll-on-watson-master-clue-with-any-other-active-step";
let api;
let core;

/** Watson's NPC and the two forms it takes. */
function isWatson(npcId) {
  const base = core.CacheDefinitions.getNpcId("trail_watson");
  return npcId === base || (core.CacheDefinitions.getNpc(base)?.transforms ?? []).includes(npcId);
}

function given(player, tier) {
  return player.getAttribute(GIVEN_ATTRIBUTE(tier)) === true;
}

/** Every tier in: he owes the player a master clue. */
function complete(player) {
  return LOWER_TIERS.every(tier => given(player, tier));
}

/** Whoever has handed him a clue has met him, also on saves from before the first talk was kept. */
function spoken(player) {
  return player.getAttribute(SPOKEN_ATTRIBUTE) === true || LOWER_TIERS.some(tier => given(player, tier));
}

function sync(player) {
  const send = (name, value) => {
    const varbit = core.CacheDefinitions.getVarbitId(name);
    if (varbit != null) player.getPacketSender().sendVarbit(varbit, value ? 1 : 0);
  };
  for (const tier of LOWER_TIERS) send(`trail_watson_${tier}`, given(player, tier));
  send("trail_watson_spoken", spoken(player));
}

/** "I still need an easy clue, a medium clue … from you before I give you a master clue scroll." */
function stillNeeded(player) {
  const missing = LOWER_TIERS.filter(tier => !given(player, tier)).map(tier => `${ARTICLE[tier]} ${tier} clue`);
  const list = missing.length > 1 ? `${missing.slice(0, -1).join(", ")} and ${missing.at(-1)}` : missing[0];
  return `I still need ${list} from you before I give you a master clue scroll.`;
}

/** Why the master clue has to wait, in his words, or null when the player can take it. */
function heldBack(player) {
  const receive = { player, tier: "master", allowed: null };
  api.emitCustomEvent("treasure-trails:can-receive", receive);
  if (receive.allowed === false) return TOO_MANY;
  return player.getInventory().getFreeSlots() < 1 ? NO_SPACE : null;
}

/** How the exchange stands: Check's line, and Astral Contact's. */
function progress(player) {
  return complete(player) ? heldBack(player) ?? NICE_WORK : stillNeeded(player);
}

/** With all four in and room for it, hands over the master clue (or its box). */
function settle(player, npcId) {
  if (!complete(player) || heldBack(player)) return false;
  Dialogue.play(player, npcId, [{ npc: NICE_WORK }], () => {
    if (!complete(player)) return;
    // The room can go while he speaks.
    const refusal = heldBack(player);
    if (refusal) { Dialogue.play(player, npcId, [{ npc: refusal }]); return; }
    const clue = { player, itemId: core.ItemIdentifiers.CLUE_SCROLL_MASTER_, box: false };
    api.emitCustomEvent("treasure-trails:clue-item", clue);
    player.setAttribute(SPOKEN_ATTRIBUTE, true);
    for (const tier of LOWER_TIERS) player.setAttribute(GIVEN_ATTRIBUTE(tier), false);
    sync(player);
    player.getInventory().forceAdd(player, new core.Item(clue.itemId, 1));
    player.getInventory().refreshItems();
    Dialogue.itemBox(player, clue.itemId, `Watson hands you a ${clue.itemId === core.ItemIdentifiers.CLUE_SCROLL_MASTER_ ? "master clue scroll" : "master scroll box"}.`);
  });
  return true;
}

function holdsClue(player) {
  return player.getInventory().getItems().some(item => item && ["beginner", ...LOWER_TIERS].includes(clueTier(item.getId())));
}

/** His menu, after "Hello there …", after `opening`, or, the first time, after his answer to "Who are you?" (Transcript:Watson). */
function converse(player, npc, npcId, { opening = null, first = false } = {}) {
  api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant: STANDARD, exact: true, handled: false, select: steps => {
    const at = steps.findIndex(step => step.type === "choice");
    if (at < 0) return steps;
    // npc-dialogues.json has no words for his answers about the noticeboard, so that question is left out.
    const menu = { ...steps[at], options: steps[at].options.filter(option =>
      option.text !== NOTICEBOARD && (option.text !== SOMETHING || holdsClue(player))) };
    const who = first ? menu.options.find(option => option.text === WHO)?.steps?.filter(step => step.type !== "jump") : null;
    return [...(opening ? [{ npc: opening }] : who ?? steps.slice(0, at)), menu, ...steps.slice(at + 1)];
  } });
}

function talk(player, npc, npcId) {
  const first = !spoken(player);
  if (first) {
    player.setAttribute(SPOKEN_ATTRIBUTE, true);
    sync(player);
  }
  if (!settle(player, npcId)) converse(player, npc, npcId, { first, opening: complete(player) ? heldBack(player) : null });
}

function interact(event) {
  if (event.handled || !isWatson(event.npcId)) return;
  const { player, npc, npcId } = event;
  const definition = event.definition ?? npc.getCurrentDefinition?.(player);
  const option = definition?.getActions?.()[event.clickType - 1];
  if (option === "Talk-to") talk(player, npc, npcId);
  else if (option !== "Check") return;
  else if (!settle(player, npcId)) Dialogue.play(player, npcId, [{ npc: progress(player) }]);
  event.handled = true;
}

/** Astral Contact answers as Check does (rsprox 4045 tick 716). Ours: the master clue itself is handed over in person. */
function contact(event) {
  if (event.handled || event.contactId !== CONTACT_ID) return;
  event.handled = true;
  Dialogue.play(event.player, core.CacheDefinitions.getNpcId("trail_watson_post_talk"), [{ npc: progress(event.player) }]);
}

/** The lower tier of a clue scroll (not a challenge scroll or box), or "master". */
function clueTier(itemId) {
  return /^Clue scroll \((\w+)\)$/.exec(core.ItemDefinition.forId(itemId)?.getName?.() ?? "")?.[1] ?? null;
}

function useClue(event) {
  const { player, target: npc, npcId, itemId, slot } = event;
  if (event.handled || !isWatson(npcId)) return;
  const tier = clueTier(itemId);
  if (!tier || tier === "beginner") return;
  event.handled = true;
  if (tier === "master") {
    // His transcript: a joke about Sherlock, or the scroll is "for you, not me".
    const trail = Runtime.trails(player).find(entry => entry.slot === slot);
    const sherlock = trail?.step.family === "skillchallenge" && trail.step.target === "npc";
    Dialogue.play(player, npcId, Dialogue.lines(Dialogue.transcript(player, npc, npcId, sherlock ? MASTER_SHERLOCK : MASTER_OTHER)));
    return;
  }
  if (given(player, tier)) { player.sendMessage(ALREADY); return; }
  api.sendMultiChatboxPrompt(player, "Select an option", `Hand over ${tier} clue.`, () => handOver(player, npc, npcId, [{ tier, slot }]), "Cancel.", () => {});
}

/** The first clue scroll carried of each lower tier. */
function carriedClues(player) {
  const items = player.getInventory().getItems();
  return LOWER_TIERS.map(tier => ({ tier, slot: items.findIndex(item => item && clueTier(item.getId()) === tier) })).filter(({ slot }) => slot >= 0);
}

/** "I have something for you." (Transcript:Watson; rsprox 3931): the carried tiers he hasn't had yet, one by one or all together. */
function offer(player, npc, npcId) {
  const clues = carriedClues(player).filter(({ tier }) => !given(player, tier));
  if (!clues.length) { Dialogue.play(player, npcId, [{ npc: NOTHING_NEW }]); return; }
  const options = clues.flatMap(clue => [`Hand over ${clue.tier} clue.`, () => handOver(player, npc, npcId, [clue])]);
  if (clues.length > 1) options.push("Hand over all.", () => handOver(player, npc, npcId, clues));
  else options.push("Cancel.", () => {});
  api.sendMultiChatboxPrompt(player, "Select an option", ...options);
}

// The clue item can change while the prompt is open (a generic clue is rolled into its step's
// item on use), so the slot need only still hold a clue of that tier.
function handOver(player, npc, npcId, clues) {
  const inventory = player.getInventory();
  const taken = clues.filter(({ tier, slot }) => {
    const item = inventory.getItems()[slot];
    return item && clueTier(item.getId()) === tier && !given(player, tier);
  });
  if (!taken.length) return;
  for (const { tier, slot } of taken) {
    inventory.deleteAtSlot(slot, 1);
    player.setAttribute(GIVEN_ATTRIBUTE(tier), true);
  }
  sync(player);
  // The last clue's box comes before "Nice work ..." (rsprox 3929 ticks 123-160; 3931, all at once).
  Dialogue.mesbox(player, taken.length > 1 ? HANDED_ALL : HANDED, complete(player) ? () => {
    if (!settle(player, npcId)) converse(player, npc, npcId, { opening: heldBack(player) });
  } : null);
}

/** His menu's hand-over option opens the menu above rather than the transcript's, which takes nothing. */
function choose(event) {
  if (event.option !== SOMETHING || !isWatson(event.npcId)) return;
  event.end = true;
  offer(event.player, event.npc, event.npcId);
}

function login({ player }) {
  sync(player);
}

module.exports = function attachWatson(pluginApi) {
  api = pluginApi;
  core = api.core;
  for (const tier of LOWER_TIERS) api.persistAttribute(GIVEN_ATTRIBUTE(tier), false);
  api.persistAttribute(SPOKEN_ATTRIBUTE, false);
  api.onBeforeNpcInteraction(interact);
  api.onItemOnNpc(useClue);
  api.onCustomEvent("npc-dialogue:choice", choose);
  api.onCustomEvent("magic:npc-contact-selected", contact);
  api.onPlayerLogin(login);
};

Object.assign(module.exports, { interact, useClue, handOver, stillNeeded, settle, GIVEN_ATTRIBUTE, SPOKEN_ATTRIBUTE, LOWER_TIERS });
