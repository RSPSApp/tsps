/**
 * In Aid of the Myreque: helpers every unit shares (dialogue pages, boxes, menus, timing).
 *
 * Boxes are the chatbox kinds live sends: `mesbox` (messagebox), `itemBox` (objectbox 193 with one
 * item model), `doubleBox` (objectbox_double 11 with two). A box's `then` runs when the player
 * continues. `chain` plays several in a row, with the callback as the chain's last entry (an
 * ActionDialogue mid-chain stalls the client).
 */
const { staying, onSpot, createTalkGuard } = require("./Talk.InAidOfTheMyreque");

const PAGE = "In Aid of the Myreque";
const DROP_TICKS = 200;
/** burgh_villager and the rest, 4444 Elisabeta to 4471 Cornelius the banker; 4478 is Sorin once more. */
const TOWNSPEOPLE = [4444, 4471], SECOND_SORIN = 4478;

function createCommon(api, state) {
  const {
    DialogueChainBuilder, StatementDialogue, ItemStatementDialogue, DoubleItemStatementDialogue, NpcDialogue,
    PlayerDialogue, ActionDialogue, TaskManager, CountdownTask, Animation, Graphic,
  } = api.core;
  const { ownsAnywhere } = require("../OwnedItems.Quests");

  const Talk = createTalkGuard(api, new Set([PAGE, "Aurel"]));

  /** Plays a variant of the quest's transcript page (or `page`), with an owner of its own. */
  const play = (player, npcId, variant, select, page = PAGE, npc = null) => Talk.play(player, npcId, page, variant, select, npc);

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;

  function freeSlots(player) {
    const inventory = player.getInventory();
    return typeof inventory.getFreeSlots === "function" ? inventory.getFreeSlots() : inventory.isFull() ? 0 : 28;
  }

  /** On the floor under the player as live leaves a quest's item: theirs alone, for 200 ticks (rsprox.net 365 and 3060). */
  function dropOwnerOnly(player, itemId, amount = 1) {
    api.core.ItemOnGroundManager.registerLocation(player, new api.core.Item(itemId, amount), player.getLocation().clone(),
      player.getPrivateArea?.() ?? null, { goesGlobal: false, despawnDelay: DROP_TICKS });
  }

  /** Into the pack while there is room, or on the floor. */
  function give(player, itemId, amount = 1) {
    const inventory = player.getInventory();
    const stackable = api.core.ItemDefinition.forId(itemId)?.isStackable?.() === true;
    if ((stackable && inventory.getAmount(itemId) > 0) || freeSlots(player) > 0) inventory.add(new api.core.Item(itemId, amount));
    else dropOwnerOnly(player, itemId, amount);
  }

  /**
   * One of Burgh de Rott's own people: names of theirs are also borne elsewhere (Victor in Civitas illa Fortis, Helena in
   * Camdozaal). Cornelius' world NPC shows the one or the other of his.
   */
  function townsperson({ npcId, npc, definition }) {
    return [npcId, npc?.getId?.(), definition?.getId?.()].some((id) => (id >= TOWNSPEOPLE[0] && id <= TOWNSPEOPLE[1]) || id === SECOND_SORIN);
  }

  /** Swaps an item in its own slot (live keeps the slot for a rod or a bucket that changes). */
  function replaceInSlot(player, fromId, toId) {
    const inventory = player.getInventory();
    const items = inventory.getItems();
    const slot = items.findIndex((item) => item && item.getId() === fromId);
    if (slot < 0) return false;
    inventory.set(slot, new api.core.Item(toId, items[slot].getAmount?.() ?? 1));
    inventory.refreshItems();
    return true;
  }

  /**
   * Plays chatbox entries in order: `{ text }` messagebox, `{ item, text }` objectbox,
   * `{ items: [a, b], text }` objectbox_double, `{ npc, text, expression }`, `{ player: text, expression }`.
   */
  function chain(player, entries, then) {
    const box = (entry) => {
      if (entry.items) return new DoubleItemStatementDialogue(0, entry.items[0], entry.items[1], entry.text);
      if (entry.item !== undefined) return new ItemStatementDialogue(0, entry.item, entry.text);
      if (entry.npc !== undefined) return new NpcDialogue(0, entry.npc, entry.text, entry.expression);
      if (entry.player !== undefined) return new PlayerDialogue(0, entry.player, entry.expression);
      return new StatementDialogue(0, entry.text);
    };
    // One at a time, so each continue asks first whether the player is still there for it.
    Talk.own(player, (talk) => {
      const show = (index) => {
        const builder = new DialogueChainBuilder().add(box(entries[index]));
        builder.add(new ActionDialogue(1, { execute: () => {
          if (Talk.over(talk)) return Talk.end(talk);
          if (index + 1 < entries.length) return show(index + 1);
          then?.(player);
          Talk.end(talk);
        } }));
        player.getDialogueManager().startDialogues(builder, talk.owner);
      };
      show(0);
    });
  }

  const mesbox = (player, text, then) => chain(player, [{ text }], then);
  const itemBox = (player, item, text, then) => chain(player, [{ item, text }], then);
  const doubleBox = (player, items, text, then) => chain(player, [{ items, text }], then);

  /** A titled option menu: `options` is `[[text, (player) => {}], ...]`; an option without an action only closes it. */
  function menu(player, title, options) {
    Talk.own(player, (talk) => {
      const pairs = options.flatMap(([text, action]) => [text, () => { if (!talk.over && talk.still()) action?.(player); }]);
      player.getPacketSender().withChatboxOwner(talk.owner, () => api.sendMultiChatboxPrompt(player, title, ...pairs));
    });
  }

  /** Live's yes/no prompts ("Fix the roof?" with "Yes.|No.", capture t1323). */
  const confirm = (player, title, onYes) => menu(player, title, [["Yes.", onYes], ["No."]]);

  /**
   * Runs `fn` `ticks` ticks from now if `check` (made now) still holds then: the player is in the world, alive and not
   * moved by anything but their own feet. Otherwise `lost` runs, but never for a player who has logged out.
   */
  function later(player, ticks, fn, lost = null, check = staying(player)) {
    if (ticks <= 0) return fn(player);
    TaskManager.submit(new CountdownTask({ player, unit: "in-aid-of-the-myreque" }, ticks, () => {
      if (player.isRegistered?.() === false) return;
      if (check()) fn(player);
      else lost?.(player);
    }));
  }

  /** The same for work at one spot: the player must still be on the tile they started from. */
  const atSpot = (player, ticks, fn, lost = null) => later(player, ticks, fn, lost, onSpot(player));

  /** Whether a quest item is still the player's anywhere, so a lost one is never given twice. */
  const owns = (player, itemId) => ownsAnywhere(api, player, itemId);

  const anim = (mobile, id) => mobile.performAnimation(new Animation(id));
  // Graphic(id, delay, height) reads heights 0-2 as a Priority, so a ground-level one passes no height.
  const gfx = (mobile, id, height = 0, delay = 0) =>
    mobile.performGraphic(height > 2 ? new Graphic(id, delay, height) : new Graphic(id, delay));
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 255, delay);
  const message = (player, text) => player.sendMessage(text);

  /**
   * One of the quest's fighters with the hitpoints and levels of its cache definition (the stats dump has 85 hitpoints and
   * other levels for the store's 4487: its bar in f46dc501 t5597-5608 is one of 65), and what only recordings show of it.
   */
  function fighter(npc, { maxHit, attackSpeed } = {}) {
    if (!npc) return npc;
    const cached = api.core.CacheDefinitions.getNpc(npc.getId());
    const stats = [...npc.getDefinition().getStats()];
    [cached.attackLevel, cached.strengthLevel, cached.defenceLevel, cached.rangedLevel, cached.magicLevel]
      .forEach((level, skill) => { if (level >= 0) stats[skill] = level; });
    npc.setCombatOverride({ stats, maxHit, attackSpeed });
    if (cached.hitpoints > 0) npc.setMaxHitpoints(cached.hitpoints).setHitpoints(cached.hitpoints);
    return npc;
  }

  /** Live's quest camera packets (cam_moveto_v3 / cam_lookat_v3 rates as captured). */
  function camera(player, [mx, my, mh], [lx, ly, lh], { rate = 100, rate2 = 100 } = {}) {
    const sender = player.getPacketSender();
    sender.sendCameraMoveTo(mx, my, mh, { rate, rate2 });
    sender.sendCameraLookAt(lx, ly, lh, { rate, rate2 });
  }
  const cameraReset = (player) => player.getPacketSender().sendCameraReset();

  return {
    PAGE, play, held, freeSlots, give, townsperson, replaceInSlot, chain, mesbox, itemBox, doubleBox, menu, confirm, later, atSpot, owns, Talk,
    anim, gfx, sound, message, camera, cameraReset, fighter, state,
  };
}

module.exports = { createCommon, PAGE };
