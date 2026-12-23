"use strict";

// Master hot/cold (Wiki "Strange device", Transcript:Jorral; messages from live captures,
// rsprox.net). "… a man called Jorral may have a clue." sends a player without the master strange device
// to Jorral, who hands it over. The clue then holds one of the cache's master hot/cold targets: from his
// talk, or from the first Feel of a device the player already has (rsprox 3929 ticks 595-783, 3931 ticks
// 3695-3736 and 3952-3958: two players who already owned one do not go back to him for a new clue). Feeling the device tells the temperature, and hurts; digging inside the target's 9x9 square summons the
// row's fight, and digging again once it is beaten gives the next clue. The device is kept.
const Runtime = require("./Runtime.TreasureTrails");
const Dialogue = require("./Dialogue.TreasureTrails");
const { playDig } = require("./Dig.TreasureTrails");
const League = require("./LeagueAreas.TreasureTrails");
// The beginner device's bands and Feel lines are the master device's too (Wiki "Treasure Trails/Guide/Hot
// Cold", rsprox 236/3931).
const { reading, playFeelSound } = require("../beginner/Runtime.BeginnerTreasureTrails");
const MAKING_HISTORY = "making_history";
const NO_HISTORY = "treasure-trails-master-when-player-has-not-completed-making-history";
// Chathead animations and lines of the recorded talks (rsprox 1034 ticks 2338-2352, 2473-2484, 2640-2655, 2770-2772).
const CHATQUIZ2 = 555, CHATHAP1 = 567, CHATHAP2 = 568, CHATNEU1 = 588, CHATNEU2 = 589, CHATNEU3 = 590, CHATSAD1 = 610;
const ASK_HELP = "Hi Jorral, I have come to ask you to help with something.";
const WHAT_CAN_I_DO = name => `What can I do for you ${name}?`;
const SHOWN = "You show Jorral your clue scroll.";
const REMEMBER_KEY = "Ah! Remember that enchanted key you had to use previously?";
const YES = "Yes, I do.";
const NO = "No, I don't.";
const ABOUT_KEY = "Ah, well the enchanted key can lead you to treasure. The magical nature of the key heats it up or cools it down, depending on your proximity to the treasure.";
const SAME_AS_KEY = "Well this should function much the same, the deeper magic of the key itself is stored within this strange device.";
const FEEL_IT = "You should feel it, and it will guide you to where you need to go.";
const NO_ROOM = "You should make some room for it before I can give you it.";
const BE_CAREFUL = "Be careful with it, the raw magic can damage you unexpectedly when you feel it.";
const ASK_ADVICE = "Hey Jorral, I have one of those clue scrolls again, do you have any advice?";
const ADVICE = "That strange device will guide you in the same way the key did. Feel it, but be careful as it is very powerful. Good luck.";
const HANDED = "Jorral hands you the strange device.";
const HURTS = "The power of the strange device hurts you in the process.";
const COOLS = "The strange device cools as you find your treasure.";
const INACTIVE = "The strange device is inactive.";
// Wiki: "Each location has a 9x9 dig square", and each feel deals 3-8 damage.
const DIG_SQUARE = 4;
const DAMAGE = [3, 8];
let api;
let core;

const pick = (entries, random = Math.random) => entries[Math.floor(random() * entries.length)];
const location = entity => ({ x: entity.getLocation().getX(), y: entity.getLocation().getY(), z: entity.getLocation().getZ() });
const distance = (a, b) => a.z === b.z ? Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) : Infinity;

function device() {
  return core.CacheDefinitions.getObjId("master_device");
}

function holds(player, id) {
  return player.getInventory().getItems().some(item => item && item.getId() === id && item.getAmount() > 0);
}

function questComplete(player, key) {
  const request = { player, key, complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete !== false;
}

/** A transcript's spoken lines. */
function said(steps) {
  return (steps ?? []).filter(step => typeof step.npc === "string" || typeof step.player === "string")
    .map(step => typeof step.npc === "string" ? { npc: step.npc } : { player: step.player });
}

/**
 * Plays { npc | player, expression }, { itemId, text } boxes and { run } steps in order. A `run` that opens no
 * chat of its own has to move on (`endChat`): an action step never does, and the last line would stay up.
 */
function converse(player, npcId, steps) {
  const chain = new core.DialogueChainBuilder();
  steps.forEach((step, index) => {
    if (step.run) chain.add(new core.ActionDialogue(index, { execute: step.run }));
    else if (step.itemId) chain.add(new core.ItemStatementDialogue(index, step.itemId, step.text));
    else if (step.player) chain.add(new core.PlayerDialogue(index, step.player, step.expression));
    else chain.add(new core.NpcDialogue(index, npcId, step.npc, undefined, step.expression));
  });
  chain.add(new core.EndDialogue(steps.length));
  player.getDialogueManager().startDialogues(chain);
}

/** On from an action step to the chat's end, which closes it on the same Continue (rsprox 1034 tick 2772). */
function endChat(player) {
  player.getDialogueManager().advance();
}

/** Master trails holding a hot/cold target, or about to (the Jorral step). */
function masterTrails(player) {
  return Runtime.trails(player).filter(trail => Runtime.data(trail.tier).oneItem);
}

/** The clue now points at a random master hot/cold target; it keeps one it already has. */
function aim(player, trail, random = Math.random) {
  const current = Runtime.stillHeld(player, trail);
  if (!current || current.state.hotcold) return;
  // The target is in an area the player has unlocked (the same league rule as every step).
  const target = pick(League.openSteps(player, Runtime.data(current.tier).hotcold), random);
  current.item.setMetaValue(Runtime.metaKey(current.tier), { ...current.state, hotcold: target.row, previous: null });
  player.getInventory().refreshItems();
}

function talk(event) {
  if (event.handled) return;
  const { player, npcId, npc } = event;
  const definition = event.definition ?? npc.getCurrentDefinition?.(player);
  if (definition?.getActions?.()[event.clickType - 1] !== "Talk-to") return;
  const trail = Runtime.startedTrails(player).find(entry => Runtime.MASTER_PARTS.hotColdStarters.includes(entry.step.key) && entry.step.npcIds.includes(npcId));
  if (!trail) return;
  event.handled = true;
  if (!questComplete(player, MAKING_HISTORY)) {
    Dialogue.play(player, npcId, said(Dialogue.transcript(player, npc, npcId, NO_HISTORY)));
    return;
  }
  if (holds(player, device())) {
    converse(player, npcId, [{ player: ASK_ADVICE, expression: CHATHAP2 }, { npc: ADVICE, expression: CHATNEU3 },
      { run: () => { aim(player, trail); endChat(player); } }]);
    return;
  }
  converse(player, npcId, [{ player: ASK_HELP, expression: CHATQUIZ2 }, { npc: WHAT_CAN_I_DO(player.getDisplayName()), expression: CHATNEU1 },
    { itemId: trail.item.getId(), text: SHOWN }, { npc: REMEMBER_KEY, expression: CHATHAP2 },
    { run: () => api.sendMultiChatboxPrompt(player, "Select an option",
      YES, () => explain(player, npcId, trail, [{ player: YES, expression: CHATHAP1 }]),
      NO, () => explain(player, npcId, trail, [{ player: NO, expression: CHATSAD1 }, { npc: ABOUT_KEY, expression: CHATNEU3 }])) }]);
}

/** After his question: what the device does, then the device itself, or his word that there is no room for it. */
function explain(player, npcId, trail, answer) {
  converse(player, npcId, [...answer, { npc: SAME_AS_KEY, expression: CHATNEU3 }, { npc: FEEL_IT, expression: CHATNEU2 },
    { run: () => handOver(player, npcId, trail) }]);
}

function handOver(player, npcId, trail) {
  if (!Runtime.stillHeld(player, trail) || holds(player, device())) { endChat(player); return; }
  if (player.getInventory().getFreeSlots() < 1) {
    converse(player, npcId, [{ npc: NO_ROOM, expression: CHATNEU2 }]);
    return;
  }
  player.getInventory().forceAdd(player, new core.Item(device(), 1));
  player.getInventory().refreshItems();
  aim(player, trail);
  converse(player, npcId, [{ itemId: device(), text: HANDED }, { npc: BE_CAREFUL, expression: CHATNEU2 }]);
}

/** The hot/cold trail the device answers to: one with a target, else Jorral's clue, which gets its target now. */
function activeTrail(player) {
  const aimed = masterTrails(player).find(entry => entry.state.hotcold != null);
  if (aimed) return aimed;
  const starter = masterTrails(player).find(entry => Runtime.MASTER_PARTS.hotColdStarters.includes(entry.step.key));
  if (!starter) return null;
  aim(player, starter);
  return masterTrails(player).find(entry => entry.state.hotcold != null) ?? null;
}

function feel(event, random = Math.random) {
  const { player } = event;
  if (event.itemId !== device()) return false;
  const trail = activeTrail(player);
  // Live shows it as an item box with the device when there is no master clue (rsprox 1042 ticks 31 and 131); with one on another step is an inference.
  if (!trail) { Dialogue.itemBox(player, device(), INACTIVE); return true; }
  const target = Runtime.data(trail.tier).byRow.get(trail.state.hotcold);
  const current = distance(location(player), target.location);
  player.sendMessage(reading(current, trail.state.previous));
  playFeelSound(core, player, current);
  trail.item.setMetaValue(Runtime.metaKey(trail.tier), { ...trail.state, previous: current });
  player.getInventory().refreshItems();
  const damage = DAMAGE[0] + Math.floor(random() * (DAMAGE[1] - DAMAGE[0] + 1));
  player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED)]);
  player.sendMessage(HURTS);
  return true;
}

function dig(event) {
  const I = core.ItemIdentifiers;
  if (event.allow === false || !/\bdig\b/i.test(String(event.option)) || ![I.SPADE, I.EASTFLOOR_SPADE].includes(event.itemId)) return;
  const { player } = event;
  const trail = masterTrails(player).find(entry => {
    const target = entry.state.hotcold != null && Runtime.data(entry.tier).byRow.get(entry.state.hotcold);
    return target && distance(location(player), target.location) <= DIG_SQUARE;
  });
  if (!trail) return;
  event.allow = false;
  playDig(core, player);
  const target = Runtime.data(trail.tier).byRow.get(trail.state.hotcold);
  // Wiki: the dig summons the target's fight; dig again once it is beaten.
  if (target.encounter && trail.state.defeated !== true) {
    const fight = { ...trail, step: target };
    if (!Runtime.liveEncounter(player, fight)) Runtime.summon(player, fight);
    return;
  }
  player.sendMessage(COOLS);
  Runtime.advance(player, trail);
}

module.exports = function attachHotCold(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.onBeforeNpcInteraction(talk);
  api.onItemAction("Strange device", { Feel: feel });
  api.onCanUseItem(dig);
};

Object.assign(module.exports, { talk, feel, dig, DIG_SQUARE, INACTIVE, HURTS, COOLS });
