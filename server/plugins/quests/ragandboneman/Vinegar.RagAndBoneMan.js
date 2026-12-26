/**
 * Rag and Bone Man: vinegar into pots, bones into the vinegar, and polishing them on a fire or range, for the bones of
 * both quests. From the same two rev 243 recordings (I and II are their ticks):
 *
 * - Products go in the first free slot once what they are made of is gone, but the empty jug stays in its jug's slot (I
 *   t1092, t1110, t1146-t1153; II t5123, t5340-t5360).
 * - A jug of vinegar on a pot gives a pot of vinegar and an empty jug, with
 *   synth 1737 and a spam message on the click. With more than one to fill, skillmulti mode 38 asks how many first,
 *   opening on the most; then one a tick, the first on the choice's tick (I t1103-t1110).
 * - A raw bone on a pot of vinegar: every raw bone carried goes in, one a tick from the click, the used one first and
 *   the rest by slot, each with the first pot of vinegar, with synth 1741 (II t5467-t5476). On an empty pot: "You'll need
 *   to fill the pot with vinegar first." (I t885).
 * - A potted bone on a fire: human_firecooking and synth 2577 two ticks after the last step up to it (rsprox.com 856ff56a
 *   ticks 1171-1173, 6d7bb68c 18948-18950), at once when already there (2f5a2889 1543, 2b821256 1693), the polished bone and then the
 *   empty pot three ticks later, the next bone's animation a tick after that; the used one first, the
 *   rest by slot (II t5279-t5302). No Cooking experience.
 *
 * Ours: a range animates as it does for cooking (both recordings used fires); with no free slot the empty pot drops to
 * the floor; walking off, another action, a teleport, a forced move, or a window, box or prompt that opens stops the pouring,
 * the adding and the polishing, one still waiting to begin too (every recording stands still to the end).
 * The potted bone's Empty option isn't implemented.
 */
const Cookers = require("../../skills/cooking/Cookers.Cooking");
const { afterArrival, isDelayed } = require("../../objects/ArriveDelay");
const { CHAT_MODAL, CREATION_MENU, isWindow, serialOf, stillHere } = require("./Hold.RagAndBoneMan");

const POUR_SOUND = 1737; // rag_pour_vinegar
const ADD_SOUND = 1741; // rag_put_in_pot
const POLISH_SOUND = 2577; // fry
const POUR_MENU_MODE = 38;
const POLISH_TICKS = 3;

function createVinegar(api, common) {
  const { ChatType, CreationMenu, Item, ItemIdentifiers, Task, TaskManager } = api.core;
  const { giveReward } = require("../QuestRuntime");
  const { byRaw, byPotted } = common;
  const JUG_OF_VINEGAR = ItemIdentifiers.JUG_OF_VINEGAR;
  const POT_OF_VINEGAR = ItemIdentifiers.POT_OF_VINEGAR;
  const POT = ItemIdentifiers.POT;
  const running = new WeakMap(); // player -> { task, windows } of the batch being worked through, or about to be

  function stop({ player }) {
    running.get(player)?.task.stop();
    running.delete(player);
  }

  /** The windows, boxes and prompts opened so far, to tell whether another has: a lone box and a prompt open without an event. */
  function openings(player) {
    const sender = player.getPacketSender(), prompted = sender.hasInputPrompt();
    let opens = sender.getInterruptibleInterfaceOpens();
    return {
      more: () => sender.getInterruptibleInterfaceOpens() !== opens || (!prompted && sender.hasInputPrompt()),
      pass: () => void opens++,
    };
  }

  /** "interface:opened": a window stops the batch, even one closed again before the next tick; a panel that is none doesn't. */
  function windowOpened(event) {
    const batch = running.get(event.player);
    if (!batch) return;
    if (isWindow(api, event)) stop(event);
    else if (event.type === 0 || event.type === 3) batch.windows.pass();
  }

  /**
   * Runs `step` as `begin` calls back (at once, or a tick on for an arrive delay) and then every tick until it returns
   * false. The task has the player's key, so a walk, or a use or click on anything else, ends it, before it began too; so
   * does a window, box or prompt.
   */
  function batch(player, step, begin = (go) => go()) {
    stop({ player });
    const serial = serialOf(player), windows = openings(player);
    let begun = false;
    let waited = 0;
    const go = () => {
      if (!player.isRegistered() || !stillHere(player, serial) || windows.more() || step() === false) task.stop();
    };
    const task = new (class extends Task {
      constructor() { super(1, player.getIndex()); }
      execute() {
        if (begun) go();
        else if (++waited > 1) this.stop(); // the arrive delay let the op go
      }
    })();
    running.set(player, { task, windows });
    TaskManager.submit(task);
    begin(() => {
      if (!task.isRunning()) return;
      begun = true;
      go();
    });
  }

  /** Takes one of each of `from` and puts `to` in the first slot free after that. */
  function make(player, from, to) {
    const inventory = player.getInventory();
    for (const itemId of from) inventory.setItem(inventory.getSlotForItemId(itemId), new Item(-1, 0));
    inventory.setItem(inventory.getItems().findIndex((item) => !item || item.getId() < 0), new Item(to, 1));
  }

  function spam(player, message, sound) {
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, message);
    player.getPacketSender().sendSound(sound, 1, 0);
  }

  const amount = (player, itemId) => player.getInventory().getAmount(itemId);
  const fillable = (player) => Math.min(amount(player, JUG_OF_VINEGAR), amount(player, POT));

  function pour(player, count) {
    let left = count;
    batch(player, () => {
      if (left <= 0 || fillable(player) <= 0) return false;
      const inventory = player.getInventory();
      inventory.setItem(inventory.getSlotForItemId(JUG_OF_VINEGAR), new Item(ItemIdentifiers.JUG, 1));
      make(player, [POT], POT_OF_VINEGAR);
      player.getInventory().refreshItems();
      spam(player, "You pour some vinegar into the pot.", POUR_SOUND);
      return --left > 0;
    });
  }

  /** Its items are only offered while its own mount is up: whatever has come in its place leaves nothing to choose. */
  class PourMenu extends CreationMenu {
    shown({ sender, mount }) {
      this.sender = sender;
      this.mount = mount;
    }
    getItems() {
      return this.sender && this.sender.getSubInterfaceAt(CHAT_MODAL) !== this.mount ? [] : super.getItems();
    }
  }

  function offerPour(player) {
    const most = fillable(player);
    if (most <= 1) {
      pour(player, most);
      return;
    }
    const serial = serialOf(player), sender = player.getPacketSender();
    let windows = null;
    const menu = new PourMenu("How many pots would you like to fill?", [POT_OF_VINEGAR],
      { execute: (_itemId, count) => stillHere(player, serial) && !windows.more() && pour(player, count) },
      { mode: POUR_MENU_MODE, labels: ["Pot of vinegar"], maxAmount: most, lastAmount: most });
    sender.sendCreationMenu(menu);
    const mount = sender.getSubInterfaceAt(CHAT_MODAL);
    menu.shown({ sender, mount: mount?.groupId === CREATION_MENU ? mount : null });
    windows = openings(player);
  }

  /** The next bone of `known`: the used one while it is still there, then by slot. */
  function picker(player, known, used) {
    let first = used;
    return () => {
      const items = player.getInventory().getItems();
      const at = first === null ? null : items.find((item) => item?.getId() === first);
      first = null;
      return known.get((at ?? items.find((item) => item && known.has(item.getId())))?.getId()) ?? null;
    };
  }

  function addBones(player, used) {
    const next = picker(player, byRaw, used);
    batch(player, () => {
      const bone = amount(player, POT_OF_VINEGAR) > 0 ? next() : null;
      if (!bone) return false;
      make(player, [bone.raw, POT_OF_VINEGAR], bone.potted);
      player.getInventory().refreshItems();
      const name = api.core.ItemDefinition.forId(bone.raw).getName().toLowerCase();
      spam(player, `You add the ${name} to the pot of vinegar.`, ADD_SOUND);
      return amount(player, POT_OF_VINEGAR) > 0 && player.getInventory().getItems().some((item) => item && byRaw.has(item.getId()));
    });
  }

  function itemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = (a, b) => (usedItemId === a && usedWithItemId === b) || (usedItemId === b && usedWithItemId === a);
    if (pair(JUG_OF_VINEGAR, POT)) {
      event.handled = true;
      offerPour(player);
      return;
    }
    const bone = byRaw.get(usedItemId) ?? byRaw.get(usedWithItemId);
    if (!bone) return;
    if (pair(bone.raw, POT)) {
      event.handled = true;
      player.sendMessage("You'll need to fill the pot with vinegar first.");
    } else if (pair(bone.raw, POT_OF_VINEGAR)) {
      event.handled = true;
      addBones(player, bone.raw);
    }
  }

  function itemOnObject(event) {
    const { player, object, itemId } = event;
    const definition = event.definition ?? object?.getDefinition?.();
    if (!byPotted.has(itemId) || !definition || !Cookers.isCooker(definition)) return;
    event.handled = true;
    if (isDelayed(api.core, player)) return;
    player.interactionCleared("item"); // cooking keeps no task key of the player's: end it as any new action does
    const cooker = {
      objectId: object.getId(), location: object.getLocation().clone(), privateArea: object.getPrivateArea(),
      objectType: object.getType(), objectFace: object.getFace(),
    };
    const animation = Cookers.cookAnimationFor(definition);
    const next = picker(player, byPotted, itemId);
    let bone = null;
    let wait = 0;
    batch(player, () => {
      if (!Cookers.atCooker(player, cooker)) return false;
      if (!bone) {
        bone = next();
        if (!bone) return false;
        player.performAnimation(animation);
        player.getPacketSender().sendSound(POLISH_SOUND, 1, 0);
        wait = POLISH_TICKS;
        return true;
      }
      if (--wait > 0) return true;
      if (amount(player, bone.potted) > 0) {
        make(player, [bone.potted], bone.polished);
        player.getInventory().refreshItems();
        giveReward(player, POT, 1);
        player.sendMessage(`You heat the pot and obtain a polished ${bone.polishedName} bone.`);
      }
      bone = null;
      return player.getInventory().getItems().some((item) => item && byPotted.has(item.getId()));
    }, (go) => afterArrival(api.core, player, go));
  }

  return { itemOnItem, itemOnObject, stop, windowOpened };
}

module.exports = { createVinegar };
