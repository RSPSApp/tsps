"use strict";

/**
 * Hat stands (Wiki: Hat stand). A head-slot item used on one: the player pulls a lever (`macro_lever_switch_down`),
 * a tick later the hat leaves the pack, lands on the floor with synth 2739, and a tick after that the message box
 * "Oops - it fell off the hatstand!" opens and `hat-stand:used` { player, itemId } is emitted (RSProx 227/70 ticks
 * 2218-2221, 227/1000152, 227/1000359; the box is the chat line, there is no separate game message). The `busy`
 * varbit is set from the animation, and the player is held (and a second use refused) until the box opens. An item with a Destroy option (an Ironman or Hornwood helm) stays, with the
 * game message "It'll probably fall off if you do that." (RSProx 227/1718 ticks 8210-8274, 227/1000148); the
 * progress hat is the Wiki's exception. A ram skull helm says "That is too valuable to use here. What if it fell
 * off?" and stays; any other item says "You can't put that on a hatstand." (no recording shows these two; one game message each).
 */
const NAMES = ["Hat stand"];
const FELL = "Oops - it fell off the hatstand!";
const WOULD_FALL = "It'll probably fall off if you do that.";
const TOO_VALUABLE = "That is too valuable to use here. What if it fell off?";
const NOT_A_HAT = "You can't put that on a hatstand.";
const SOUND = 2739;
const PROGRESS_HAT = "Progress hat"; // Destroy in the cache (6885-6887), yet the Wiki says it can be dropped here

let core;
let api;
let HatStandUse;
const using = new WeakSet();

function say(player, text) {
  const { DialogueChainBuilder, StatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
}

const setBusy = (player, value) => player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("busy"), value);

/** The hat falls: the item leaves the pack (the slot checked again) and lands at the player's feet. */
function drop(player, itemId, slot) {
  const inventory = player.getInventory();
  const item = inventory.getItems()[slot];
  if (item?.getId() !== itemId) return false;
  inventory.setItem(slot, new core.Item(-1, 0));
  inventory.refreshItems();
  core.ItemOnGroundManager.registerLocation(player, new core.Item(itemId, item.getAmount(), item.getMeta()), player.getLocation().clone());
  player.getPacketSender().sendSound(SOUND, 1, 0);
  return true;
}

/**
 * The three ticks of a use, owned by the player (Player.onLogout cancels it): the animation, the fall, then the
 * box and the task. The player cannot walk meanwhile, and a second use is refused. Built in register, once core
 * (and its Task) is known.
 */
const hatStandUseClass = (Task) => class HatStandUse extends Task {
  constructor(player, itemId, slot) {
    super(1, player, false);
    this.player = player;
    this.itemId = itemId;
    this.slot = slot;
    this.stage = 0;
    this.fell = false;
    using.add(player);
    const queue = player.getMovementQueue();
    queue.reset().setBlockMovement(true);
    this.hold = queue.getBlockMovementGeneration();
    setBusy(player, 1);
    player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId("macro_lever_switch_down")));
  }

  execute() {
    const { player } = this;
    if (!player.isRegistered()) return this.stop();
    if (this.stage++ === 0) {
      this.fell = drop(player, this.itemId, this.slot);
      if (!this.fell) this.stop();
      return;
    }
    this.stop();
    say(player, FELL);
  }

  stop() {
    super.stop();
    if (this.hold === null) return;
    const queue = this.player.getMovementQueue();
    if (queue.getBlockMovementGeneration() === this.hold) queue.setBlockMovement(false);
    this.hold = null;
    using.delete(this.player);
    setBusy(this.player, 0);
    // Also when a logout cuts the use short after the hat fell: the sweep runs before the save, so the task is kept.
    if (this.fell) api.emitCustomEvent("hat-stand:used", { player: this.player, itemId: this.itemId });
  }
};

function itemOnHatStand({ player, itemId, itemSlot, slot }) {
  if (using.has(player)) return;
  itemSlot = itemSlot ?? slot ?? player.getInventory().getSlotForItemId(itemId);
  const definition = core.ItemDefinition.forId(itemId);
  if (definition?.getEquipmentType?.().getSlot?.() !== core.Equipment.HEAD_SLOT) return player.sendMessage(NOT_A_HAT);
  if (definition.getName() === "Ram skull helm") return player.sendMessage(TOO_VALUABLE);
  const actions = core.CacheDefinitions.getItem(itemId)?.inventoryActions ?? [];
  if (definition.getName() !== PROGRESS_HAT && actions.includes("Destroy")) return player.sendMessage(WOULD_FALL);
  if (player.getInventory().getItems()[itemSlot]?.getId() !== itemId) return;
  core.TaskManager.submit(new HatStandUse(player, itemId, itemSlot));
}

function onHatStand(event) {
  const name = event.definition?.getName?.() ?? core.ObjectDefinition?.forId?.(event.objectId)?.getName?.();
  if (!NAMES.includes(name)) return;
  itemOnHatStand(event);
  event.handled = true;
}

module.exports = {
  name: "HatStand",
  description: "Hat stands: a hat used on one falls off onto the floor; other items cannot be put on it.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    HatStandUse = hatStandUseClass(core.Task);
    pluginApi.onItemOnObject(onHatStand);
  },
};
