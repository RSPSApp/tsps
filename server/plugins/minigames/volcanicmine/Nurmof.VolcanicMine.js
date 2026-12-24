/**
 * Nurmof repairs the broken dragon pickaxe an ore pack can hold, for 2,500,000 coins carried in
 * the inventory (Wiki: Dragon pickaxe (broken), Transcript:Nurmof). Talking to him with the
 * broken pickaxe in the pack plays the transcript's "with a dragon pickaxe (broken) in inventory"
 * conversation; this unit answers its coin conditions and makes the swap at the box "Nurmof hands
 * you the repaired dragon pickaxe.", in the broken pickaxe's slot. The two boxes before it show as
 * the Wiki's statement boxes.
 * Ours: no sound or Nurmof leaving the room for the "hidden room" boxes (no capture).
 */
const Common = require("./Common.VolcanicMine");

const PAGE = "Nurmof";
const VARIANT = "with-a-dragon-pickaxe-broken-in-inventory";
const YES = "Yes, let's do it.";
const AGAIN = "Okay then, let's do it.";
const REPAIR_COST = 2500000;
/** Transcript step ids (npc-dialogues.json, page "Nurmof"). */
const AFFORDS = "vMnAyg";
const SHORT = "D6SF2P";
const STATEMENTS = new Set(["G6FpKN", "xwiMnf"]);
const HANDED = "rs9Nzt";

function ids() {
  const { ItemIdentifiers: I, NpcIdentifiers: N } = Common.core;
  return { nurmof: N.NURMOF, broken: I.DRAGON_PICKAXE_BROKEN_, repaired: I.DRAGON_PICKAXE, coins: I.COINS };
}

const isNurmof = npcId => npcId === ids().nurmof;
const carriesBroken = player => player.getInventory().contains(ids().broken);
const affords = player => player.getInventory().getAmount(ids().coins) >= REPAIR_COST;

function selectVariant({ player, npcId }) {
  return isNurmof(npcId) && carriesBroken(player) ? VARIANT : null;
}

function answerCondition({ player, npcId, stepId }) {
  if (!isNurmof(npcId)) return null;
  if (stepId === AFFORDS) return affords(player);
  if (stepId === SHORT) return !affords(player);
  return null;
}

/** Takes the coins and turns the broken pickaxe into a dragon pickaxe where it lay. */
function repair(event) {
  const { player } = event;
  const { broken, repaired, coins } = ids();
  const inventory = player.getInventory();
  const slot = inventory.getItems().findIndex(item => item?.getId() === broken);
  if (slot < 0 || !affords(player)) {
    event.handled = true;
    event.end = true;
    return;
  }
  inventory.deleteNumber(coins, REPAIR_COST);
  inventory.setItem(slot, new Common.core.Item(repaired, 1));
  inventory.refreshItems();
  event.box = { items: [repaired] };
}

function dialogueAction(event) {
  if (event.kind !== "message" || !isNurmof(event.npcId)) return;
  if (STATEMENTS.has(event.stepId)) event.box = { statement: true };
  else if (event.stepId === HANDED) repair(event);
}

/** The transcript's "Yes, let's do it." option body, from the dialogue data (cached by require). */
function yesBranch() {
  const variant = require("../../../data/definitions/npc-dialogues.json")[PAGE].variants[VARIANT];
  return variant.find(step => step.type === "choice").options.find(option => option.text === YES).steps;
}

/**
 * The Wiki writes "Okay then, let's do it." (under "That's rather expensive...") as {{tact|above}}:
 * it carries on as "Yes, let's do it." does. That option sits in the menu around this one, which
 * the generic "above" jump doesn't reach, so the branch is played here: the player's own line, then
 * the Yes branch after its line.
 */
function choose(choice) {
  if (!isNurmof(choice.npcId) || choice.option !== AGAIN) return;
  const [, ...after] = yesBranch();
  choice.steps = [{ player: AGAIN }, ...after];
}

function attachNurmof(api) {
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
  api.onCustomEvent("npc-dialogue:choice", choose);
}

module.exports = { attachNurmof, REPAIR_COST };
