/**
 * The Birds and the Wasps: its items and Bea's equipment crate, as the user's capture TheBirdsAndTheWasps (local
 * 1002658, rev 243) has them, with the Wiki for what it did not record.
 *
 * - The bee box: every 35 ticks from the hand-over (336, 371, 406, 441, 476, then 550-690 after a teleport moved the
 *   phase) the box either stings an owner who left it agitated (red line, swarm_buzz_2 12856 and human_hit_2 519 20
 *   cycles late, 1 damage) or may grow agitated (red line, swarm_buzz 12855) and move to another slot (Wiki: the
 *   agitation "also causes the box to move to a random position in the inventory"). Shake calms an agitated box
 *   (green line, baw_bee_box_shake_01 12858, item box) and stings otherwise (12856, 519, item box, 1 damage). The
 *   Wiki: the sting can kill. A quiet cycle can move the box too, with no line and no sound (rsprox.com 40b873ba t2628,
 *   105 ticks after the hand-over at t2523). Ours: the chance of agitation (1 in 2; the capture agitated on 5 of 9
 *   cycles, 40b873ba on 1 of 4) and of a quiet move (1 in 3, the one of its three quiet cycles).
 * - The crate (baw_equipment_crate, Equipment crate from baw 21): Take-from asks "What would you like to take?" and
 *   each pick hands over its item with pick2 (2582) and an item box (853, 861, 863); Take everything hands all three
 *   with a double box of the net and the hat (865). Take-all is that last option without the menu (ours).
 * - Darts: a sting on any feather the Wiki lists makes up to ten in one go (1644-1647; 2110 made six from six
 *   stings), human_fletching_add_dart_feathers_wasp/_killer_wasp (15176/15177), 0.5 Fletching XP a wasp dart and 2.5 a
 *   killer wasp dart (the capture's drops of 5 a ten and 15 for six), "You finish making N darts.". Killer wasp darts
 *   need 15 Fletching (Wiki). Before Bea asks for them the Wiki's "You are not sure how or why you would combine
 *   these two items.".
 * - Inspect on a dart: the transcript's line. Bea's supplies, Open: one roll of the Wiki's loot table (Bea's supplies,
 *   approximate rates) in the sack's place, and the capture's line (1916: "You open the sack and find: 126 x Steel
 *   arrowtips."; 2164: six noted hard leather).
 * Ours: the level refusal's wording, Take everything with fewer than three free slots refused with the crate's
 * full-inventory line, Inspect on a killer wasp dart saying the wasp dart's line.
 */
const AGITATE_TICKS = 35;
const AGITATE_CHANCE = 1 / 2;
const QUIET_MOVE_CHANCE = 1 / 3;
const SOUND = { AGITATE: 12855, STING: 12856, HIT: 519, SHAKE: 12858, PICK: 2582 };
const DART_ANIM = { wasp: 15176, killer: 15177 };

function createItems(api, common) {
  const { Animation, ChatType, DialogueChainBuilder, HitDamage, HitMask, ItemStatementDialogue, DoubleItemStatementDialogue, Task, TaskManager, Skill, ItemIdentifiers: I } = api.core;
  const { startTranscript, loadTranscripts, giveReward } = require("../QuestRuntime");
  const { PAGE, STAGE, ITEM, NPC, VARBITS, has } = common;
  const FEATHERS = new Set([I.FEATHER, I.YELLOW_FEATHER, I.ORANGE_FEATHER, I.RED_FEATHER, I.BLUE_FEATHER, I.STRIPY_FEATHER,
    I.GRYPHON_FEATHER, I.STYMPHIKE_FEATHER, ITEM.BROWN_FEATHER, ITEM.BLACK_FEATHER]);
  const DARTS = {
    [ITEM.STING]: { dart: ITEM.DART, level: 1, xp: 0.5, anim: DART_ANIM.wasp },
    [ITEM.KILLER_STING]: { dart: ITEM.KILLER_DART, level: 15, xp: 2.5, anim: DART_ANIM.killer },
  };
  // Wiki, Bea's supplies (approximate rates out of 60): [item, low, high, weight, noted].
  const SUPPLIES = [
    [I.HEADLESS_ARROW, 60, 140, 16], [I.COINS, 150, 300, 8], [I.BRONZE_ARROWTIPS, 60, 140, 8], [I.BRONZE_DART, 30, 70, 8],
    [I.LEATHER, 2, 6, 5, true], [I.IRON_ARROWTIPS, 60, 140, 5], [I.IRON_DART, 30, 70, 5], [I.HARD_LEATHER, 2, 6, 3, true],
    [I.STEEL_ARROWTIPS, 60, 140, 1], [I.STEEL_DART, 30, 70, 1],
  ];
  const boxes = new Map();

  const sender = (player) => player.getPacketSender();
  const line = (player, text) => sender(player).sendTypedMessage(ChatType.GAME, text);
  const sting = (player) => player.getCombat().getHitQueue().addPendingDamage([new HitDamage(1, HitMask.RED)]);
  function itemBox(player, itemId, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)));
  }
  function doubleBox(player, first, second, text) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new DoubleItemStatementDialogue(0, first, second, text)));
  }
  const words = (variant) => loadTranscripts(api)?.[PAGE]?.variants?.[variant]?.find((step) => step.type === "message")?.text;

  // ---------------------------------------------------------------------------
  // The bee box
  // ---------------------------------------------------------------------------

  function moveBox(player) {
    const inventory = player.getInventory();
    const slot = inventory.getSlotForItemId(ITEM.BEE_BOX);
    const to = Math.floor(Math.random() * inventory.capacity());
    if (slot < 0 || to === slot) return;
    inventory.swap(slot, to);
    inventory.refreshItems();
  }

  function cycle(player, state) {
    if (!player.isRegistered?.()) return false;
    // A box banked or dropped at stage 15 may come back: the clock keeps running and skips the cycles without it.
    if (!has(player, ITEM.BEE_BOX)) {
      state.agitated = false;
      return common.stage(player) === STAGE.BOX;
    }
    if (state.agitated) {
      state.agitated = false;
      line(player, `<col=ef1020>${words("getting-the-bees-if-the-bees-are-agitated-too-long")}</col>`);
      sender(player).sendSound(SOUND.STING, 1, 0).sendSound(SOUND.HIT, 1, 20);
      sting(player);
    } else if (Math.random() < AGITATE_CHANCE) {
      state.agitated = true;
      line(player, `<col=ef1020>${words("getting-the-bees-when-the-bees-get-agitated")}</col>`);
      sender(player).sendSound(SOUND.AGITATE, 1, 0);
      moveBox(player);
    } else if (Math.random() < QUIET_MOVE_CHANCE) {
      moveBox(player);
    }
    return true;
  }

  /** Starts the box's 35-tick clock for a player who has it and has none running. */
  function track(player) {
    if (boxes.has(player) || !has(player, ITEM.BEE_BOX)) return;
    const state = { agitated: false };
    // Not keyed to the player: a walk click must not stop the insects.
    state.task = new (class extends Task {
      execute() {
        if (boxes.get(player) !== state) return this.stop();
        if (!cycle(player, state)) {
          boxes.delete(player);
          this.stop();
        }
      }
    })(AGITATE_TICKS, false);
    boxes.set(player, state);
    TaskManager.submit(state.task);
  }

  function forget({ player }) {
    const state = boxes.get(player);
    if (!state) return;
    boxes.delete(player);
    state.task.stop();
  }

  function shake({ player }) {
    track(player);
    const state = boxes.get(player);
    if (state?.agitated) {
      state.agitated = false;
      const text = words("getting-the-bees-shaking-the-box-if-the-bees-are-agitated");
      line(player, `<col=0dc10d>${text}</col>`);
      sender(player).sendSound(SOUND.SHAKE, 1, 0);
      itemBox(player, ITEM.BEE_BOX, text);
      return;
    }
    sender(player).sendSound(SOUND.STING, 1, 0).sendSound(SOUND.HIT, 1, 20);
    itemBox(player, ITEM.BEE_BOX, words("getting-the-bees-shaking-the-box-if-the-bees-are-not-agitated"));
    sting(player);
  }

  // ---------------------------------------------------------------------------
  // The crate
  // ---------------------------------------------------------------------------

  const CRATE_ITEMS = [
    ["You take an insect net from the crate.", ITEM.NET],
    ["You take a bee hunter's hat from the crate.", ITEM.HAT],
    ["You take some insect repellent from the crate.", ITEM.REPELLENT],
  ];
  const FULL_SET = "You take a full set of equipment from the crate.";
  const fullLine = () => words("gearing-up-searching-the-crate-with-a-full-inventory");

  /** The crate's hand-outs, as its menu's message steps (Talk passes them on). */
  function crateMessage(event) {
    const { player } = event;
    const one = CRATE_ITEMS.find(([text]) => text === event.text);
    if (one) {
      if (player.getInventory().getFreeSlots() < 1) {
        event.text = fullLine();
        event.box = { statement: true };
        return true;
      }
      player.getInventory().adds(one[1], 1);
      sender(player).sendSound(SOUND.PICK, 1, 0);
      event.box = { items: [one[1]] };
      return true;
    }
    if (event.text !== FULL_SET) return false;
    if (player.getInventory().getFreeSlots() < CRATE_ITEMS.length) {
      event.text = fullLine();
      event.box = { statement: true };
      return true;
    }
    takeEverything(player);
    event.box = { items: [ITEM.NET, ITEM.HAT] };
    return true;
  }

  function takeEverything(player) {
    for (const [, itemId] of CRATE_ITEMS) player.getInventory().adds(itemId, 1);
    sender(player).sendSound(SOUND.PICK, 1, 0);
  }

  function crate(event, takeAll = false) {
    const { player } = event;
    if (common.stage(player) < STAGE.WASPS) return false;
    event.handled = true;
    const full = player.getInventory().getFreeSlots() === 0;
    if (takeAll && !full) {
      if (player.getInventory().getFreeSlots() < CRATE_ITEMS.length) {
        line(player, fullLine());
        return true;
      }
      takeEverything(player);
      player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new api.core.DoubleItemStatementDialogue(0, ITEM.NET, ITEM.HAT, FULL_SET)));
      return true;
    }
    if (full) {
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new api.core.StatementDialogue(0, fullLine())));
      return true;
    }
    startTranscript(api, player, NPC.BEA, PAGE, "gearing-up-searching-the-crate");
    return true;
  }

  // ---------------------------------------------------------------------------
  // Darts
  // ---------------------------------------------------------------------------

  /** Asked to by Bea (baw_spoken_about_darts), or past the quest. */
  const asked = (player) => common.stage(player) >= STAGE.COMPLETE || common.getVar(player, VARBITS.SPOKEN_DARTS) > 0;

  function itemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const stingId = DARTS[usedItemId] ? usedItemId : DARTS[usedWithItemId] ? usedWithItemId : null;
    const featherId = stingId === usedItemId ? usedWithItemId : usedItemId;
    // A feather on a made dart is no recipe: live's generic answer (2106).
    const made = [ITEM.DART, ITEM.KILLER_DART];
    if (made.includes(usedItemId) && FEATHERS.has(usedWithItemId) || made.includes(usedWithItemId) && FEATHERS.has(usedItemId)) {
      event.handled = true;
      player.sendMessage("Nothing interesting happens.");
      return;
    }
    if (stingId === null || !FEATHERS.has(featherId)) return;
    event.handled = true;
    if (!asked(player)) {
      // The transcript's box shows the brown feather and the wasp sting.
      doubleBox(player, ITEM.BROWN_FEATHER, ITEM.STING, words("hunting-the-birds-attempting-to-make-wasp-darts-before-being-asked-to"));
      return;
    }
    const recipe = DARTS[stingId];
    if (common.level(player, Skill.FLETCHING) < recipe.level) {
      line(player, `You need a Fletching level of ${recipe.level} to make these darts.`);
      return;
    }
    const inventory = player.getInventory();
    const count = Math.min(10, inventory.getAmount(stingId), inventory.getAmount(featherId));
    if (count < 1) return;
    if (inventory.getAmount(recipe.dart) === 0 && inventory.getFreeSlots() === 0
      && count < inventory.getAmount(stingId) && count < inventory.getAmount(featherId)) {
      sender(player).sendTypedMessage(ChatType.GAME, "You don't have enough inventory space.");
      return;
    }
    inventory.deleteNumber(stingId, count);
    inventory.deleteNumber(featherId, count);
    inventory.adds(recipe.dart, count);
    player.performAnimation(new Animation(recipe.anim));
    player.getSkillManager().addExperiences(Skill.FLETCHING, recipe.xp * count);
    sender(player).sendTypedMessage(ChatType.SPAM, words("hunting-the-birds-crafting-the-darts").replace("[quantity]", String(count)));
  }

  function inspect({ player }) {
    itemBox(player, ITEM.DART, words("hunting-the-birds-inspecting-the-darts"));
  }

  // ---------------------------------------------------------------------------
  // Bea's supplies
  // ---------------------------------------------------------------------------

  const between = (low, high) => low + Math.floor(Math.random() * (high - low + 1));
  function rollSupplies() {
    const total = SUPPLIES.reduce((sum, row) => sum + row[3], 0);
    let pick = Math.random() * total;
    for (const row of SUPPLIES) {
      pick -= row[3];
      if (pick < 0) return row;
    }
    return SUPPLIES[0];
  }

  function openSupplies({ player }) {
    const inventory = player.getInventory();
    const [itemId, low, high, , noted] = rollSupplies();
    const amount = between(low, high);
    const definition = api.core.ItemDefinition.forId(itemId);
    const given = noted && definition.getNoteId() >= 0 ? definition.getNoteId() : itemId;
    inventory.deleteNumber(ITEM.SUPPLIES, 1);
    giveReward(player, given, amount);
    const name = definition.getName();
    line(player, `You open the sack and find: ${amount} x ${name}.`);
  }

  return { track, forget, shake, crate, crateMessage, itemOnItem, inspect, openSupplies, rollSupplies, SUPPLIES, FEATHERS, AGITATE_TICKS };
}

module.exports = { createItems };
