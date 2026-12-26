"use strict";

const { Stage, PAGE } = require("./Stages.TouristTrap");
const { onTalk } = require("./Talks.TouristTrap");

/**
 * The Mercenary Captain at the camp's gate: his talk, the fight and the metal key.
 *
 * Recorded (rsprox.com c4d5249a, rev 243): the talk at ticks 14595-14674, his first blow two ticks after it closes, and
 * his death at 14732, where the line, the quest's stage and the key all come as he starts to fall. The key's lines are
 * the same after the quest (rsprox.net 3792, rev 235, tick 14948).
 *
 * Wiki (The Tourist Trap): "The captain may also be killed entirely with rings of recoil, and the key will still drop."
 */
const CAPTAIN_NPC_ID = 4635;

const APPROACH_MESSAGE = "ez5_D0";
const ATTACK_ACTION = "elFnbt";
const LATER_ATTACK_ACTION = "LjKJIg";
/** The Wiki writes "all of"; live says "all off". */
const BANDITS_LINE = /finishing them all of\./;
const TALK_VARIANT = /^getting-into-the-camp-(?:talking|returning)-to-the-mercenary-captain/;

const KILLED_LINE = "You kill the captain!";
const KEY_LINE = "The mercenary captain drops a metal key on the floor. You quickly grab the key and add it to your inventory.";
const KEY_BOX = "The mercenary captain drops a metal key on the floor.<br>You quickly grab the key and add it to your inventory.";
const BANKED_LINE = "After killing the captain, you remember that you stored a mining gate key in your bank.";
const NO_SPACE_LINE = "The mercenary captain drops a metal key on the floor, you try to add it to your inventory, but it won't fit in. You drop the key on the floor.";

function createCaptain(api, { stageOf, advance }) {
  const { ItemIdentifiers: Item, DialogueChainBuilder, ItemStatementDialogue, ItemOnGroundManager } = api.core;
  /** The captain -> whose ring or vengeance last hurt him: such damage earns nobody the kill, but the key still drops. */
  const reflectors = new WeakMap();
  /** The dying captain -> who gets the kill. The credit is cleared before his death animation starts. */
  const killers = new WeakMap();
  /** Dying captains whose key was dealt with here, so the drop table leaves no second one. */
  const keySettled = new WeakSet();

  const holds = (player) => player.getInventory().getAmount(Item.METAL_KEY) > 0;
  const banked = (player) => player.getBanks().some((bank) => bank?.getAmount(Item.METAL_KEY) > 0);
  const inTalk = (event) => event.npcId === CAPTAIN_NPC_ID && event.playing?.page === PAGE && TALK_VARIANT.test(event.playing.variant);

  function followLine(event) {
    if (inTalk(event)) event.text = event.text.replace(BANDITS_LINE, "finishing them all off.");
  }

  function followAction(event) {
    if (!inTalk(event)) return;
    const { player, npc, stepId } = event;
    if (event.kind === "message") {
      // Four of his talk's stage directions are recorded, each in a box of its own; the others are taken to be alike.
      event.box = { statement: true };
      if (stepId === APPROACH_MESSAGE) event.after = () => { if (stageOf(player) >= Stage.STARTED) advance(player, Stage.APPROACHED_CAPTAIN); };
      return;
    }
    if (stepId !== ATTACK_ACTION && stepId !== LATER_ATTACK_ACTION) return;
    if (stageOf(player) < Stage.STARTED || !npc?.isRegistered?.()) return;
    event.handled = true;
    event.end = true;
    player.getPacketSender().sendInterfaceRemoval();
    if (npc.getHitpoints() > 0) npc.getCombat().attack(player);
  }

  function noteReflection({ target, hit }) {
    if (target.isNpc?.() && target.getId() === CAPTAIN_NPC_ID && hit.isReflected() && hit.getSource()?.isPlayer()) reflectors.set(target, hit.getSource());
  }

  function noteKiller({ npc, preventDeath }) {
    if (npc.getId() !== CAPTAIN_NPC_ID || preventDeath) return;
    killers.set(npc, npc.getCombat().getKiller(false));
    keySettled.delete(npc);
  }

  function fall({ npc, npcId }) {
    if (npcId !== CAPTAIN_NPC_ID) return;
    // The blow that kills him is noted only after his death has begun, so a reflection is looked up here.
    const player = killers.get(npc) ?? reflectors.get(npc);
    killers.delete(npc);
    reflectors.delete(npc);
    if (!player?.isRegistered() || stageOf(player) < Stage.STARTED) return;
    player.sendMessage(KILLED_LINE);
    keySettled.add(npc);
    giveKey(player, npc);
    advance(player, Stage.METAL_KEY);
  }

  function giveKey(player, npc) {
    if (holds(player)) return;
    if (banked(player)) {
      player.sendMessage(BANKED_LINE);
    } else if (player.getInventory().isFull()) {
      player.sendMessage(NO_SPACE_LINE);
      ItemOnGroundManager.registerLocation(player, new api.core.Item(Item.METAL_KEY, 1), npc.getLocation().clone(), npc.getPrivateArea());
    } else {
      player.getInventory().adds(Item.METAL_KEY, 1);
      player.sendMessage(KEY_LINE);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, Item.METAL_KEY, KEY_BOX)));
    }
  }

  /** The shared drop table's own key. */
  function settleDrop({ npc, npcId, context }) {
    if (npcId === CAPTAIN_NPC_ID && keySettled.has(npc)) context?.handledItemIds?.add(Item.METAL_KEY);
  }

  function attach() {
    onTalk(api, "line", followLine);
    onTalk(api, "action", followAction);
    api.onCustomEvent("combat:damage-applied", noteReflection);
    api.onNpcBeforeDeath(noteKiller);
    api.onNpcDeathAnimation(fall);
    api.onCustomEvent("npc-drops:context", settleDrop);
  }

  return { attach };
}

module.exports = { createCaptain };
