/**
 * What One Small Favour teaches and pays, and the world it needs:
 *   Guthix rest (t3196-3208): an empty cup on a bowl of hot water gives a cup of hot water (two ticks on, sound
 *     2401); a herb on the cup of hot water with two guam leaves, a harralander and a marrentill held makes the
 *     three-dose tea at once: "You make some Guthix Rest Tea.", anim 10097, sound 2134, 59 Herblore XP (the Wiki's
 *     14 + 14.5 + 15 + 15.5). Sanfew's recipe (stage 80) is what lets a player make and drink it.
 *   The airtight pot (t7397): a pot lid on an empty pot, "You slide the lid onto the pot." a tick later.
 *   The finish (t8486): continuing Yanni's lamp box gives the key ring and two lamps, sets 280 and shows the scroll
 *     (the mahogany log, "2 Quest Points", "2 Antique Lamps", "A Steel Key Ring", "Access to the", "Feldip Hills
 *     Glider"). Each lamp (t8520-8529) is 10,000 XP in a skill of level 30 or more; reward_lamps_used (varbit 257)
 *     counts them and the second sets 285.
 */
module.exports = function attachRewards(api, osf) {
  const { STAGE, BIT, ITEM, NPC, state, has, add, take, amount } = osf;
  const { Item, Location, Animation, Skill, ObjectDefinition } = api.core;
  const { giveReward } = require("../QuestRuntime");

  const BREW_ANIMATION = 10097; // human_grind
  const BREW_SOUND = 2134; // pub_pourliquid
  const POUR_SOUND = 2401; // liquid
  const BREW_XP = 59;
  const LAMP_XP = 10000;
  const LAMP_MIN_LEVEL = 30;
  const LAMP_SOUND = 2655;
  /** Wiki (Bowl of hot water; Cup of hot water): heated "on a stove, a range, or a fire". */
  const HEAT_SOURCES = new Set(["Cooking range", "Range", "Fire", "Stove", "Oven", "Clay oven", "Small oven", "Large oven"]);
  const PIGEON_CAGE_TILES = [2615, 2616, 2617, 2618, 2619].map((x) => new Location(x, 3321, 0));
  const TASSIE_POT_TILE = new Location(3086, 3408, 0);
  /** Ours: no capture drinks or brews the tea before Sanfew's recipe. */
  const LOCKED_MESSAGE = "You need to learn how to make Guthix rest from Sanfew during One Small Favour first.";
  const REQUIRED_HERBS = [[ITEM.GUAM_LEAF, 2], [ITEM.HARRALANDER, 1], [ITEM.MARRENTILL, 1]];

  const pendingLamp = new WeakMap();

  /** Sanfew's recipe is told at stage 80; every later stage has passed it. */
  const knowsGuthixRest = (player) => state.getStage(player) >= STAGE.SANFEW;
  const hasGuthixRest = (player) => ITEM.GUTHIX_REST.some((id) => has(player, id));
  function takeGuthixRest(player) {
    for (const id of [ITEM.GUTHIX_REST_3, ...ITEM.GUTHIX_REST]) {
      if (take(player, id, 1)) return true; // the cup goes with the tea: t3297 empties the slot and gives nothing back
    }
    return false;
  }

  function brew(player) {
    if (!knowsGuthixRest(player)) {
      // Wiki (Guthix rest, Trivia): "You have no idea what effect this would have." before the quest; once started, Ours.
      player.sendMessage(state.getStage(player) === STAGE.NOT_STARTED ? "You have no idea what effect this would have." : LOCKED_MESSAGE);
      return;
    }
    if (player.getSkillManager().getCurrentLevel(Skill.HERBLORE) < 18) {
      player.sendMessage("You need 18 Herblore to make Guthix rest."); // Ours: no capture or Wiki text
      return;
    }
    if (!REQUIRED_HERBS.every(([id, count]) => has(player, id, count))) {
      // Ours: the Wiki's step-by-step herb tea mixes are not implemented; a part-held set makes nothing.
      player.sendMessage("You need two guam leaves, a harralander and a marrentill to make Guthix Rest Tea.");
      return;
    }
    for (const [id, count] of REQUIRED_HERBS) take(player, id, count);
    take(player, ITEM.CUP_OF_HOT_WATER, 1);
    add(player, ITEM.GUTHIX_REST_3);
    player.getSkillManager().addExperience(Skill.HERBLORE, BREW_XP);
    player.performAnimation(new Animation(BREW_ANIMATION));
    player.getPacketSender().sendSound(BREW_SOUND, 255, 0);
    player.sendMessage("You make some Guthix Rest Tea.");
    api.emitCustomEvent("skills:produced", { player, skill: Skill.HERBLORE, itemId: ITEM.GUTHIX_REST_3, amount: 1, xp: BREW_XP, kind: "mix" });
    state.advance(player, STAGE.SANFEW, STAGE.TEA_MADE); // t3208
  }

  function onItemOnItem(event) {
    const { player, usedItemId, usedWithItemId } = event;
    const pair = new Set([usedItemId, usedWithItemId]);
    if (pair.has(ITEM.POT_LID) && pair.has(ITEM.POT)) {
      event.handled = true;
      osf.later(player, 1, () => {
        if (!has(player, ITEM.POT_LID) || !has(player, ITEM.POT)) return;
        take(player, ITEM.POT_LID, 1);
        take(player, ITEM.POT, 1);
        add(player, ITEM.AIRTIGHT_POT);
        player.sendMessage("You slide the lid onto the pot.");
      });
      return;
    }
    if (pair.has(ITEM.BOWL_OF_HOT_WATER) && pair.has(ITEM.EMPTY_CUP)) {
      event.handled = true;
      osf.later(player, 2, () => {
        if (!has(player, ITEM.BOWL_OF_HOT_WATER) || !has(player, ITEM.EMPTY_CUP)) return;
        take(player, ITEM.BOWL_OF_HOT_WATER, 1);
        take(player, ITEM.EMPTY_CUP, 1);
        add(player, ITEM.EMPTY_BOWL);
        add(player, ITEM.CUP_OF_HOT_WATER);
        player.getPacketSender().sendSound(POUR_SOUND, 255, 0);
      });
      return;
    }
    if (pair.has(ITEM.CUP_OF_HOT_WATER) && REQUIRED_HERBS.some(([id]) => pair.has(id))) {
      event.handled = true;
      brew(player);
    }
  }

  /** Water heated on a range or fire (Wiki); the message is Ours, no capture heats it. */
  function onItemOnObject(event) {
    const { player, itemId } = event;
    const heated = itemId === ITEM.BOWL_OF_WATER ? ITEM.BOWL_OF_HOT_WATER : itemId === ITEM.CUP_OF_WATER ? ITEM.CUP_OF_HOT_WATER : null;
    if (!heated) return false;
    const name = ObjectDefinition.forId(event.objectId)?.getName?.();
    if (!HEAT_SOURCES.has(name)) return false;
    event.handled = true;
    take(player, itemId, 1);
    add(player, heated);
    player.sendMessage(itemId === ITEM.BOWL_OF_WATER ? "You heat the bowl of water." : "You heat the cup of water.");
    return true;
  }

  function validateDrink(event) {
    if (!ITEM.GUTHIX_REST.includes(event.itemId) || knowsGuthixRest(event.player)) return;
    event.allowed = false;
    event.message = LOCKED_MESSAGE;
  }

  // --------------------------------------------------------------------------
  // The finish and the lamps
  // --------------------------------------------------------------------------

  function reward(player) {
    if (state.getStage(player) !== STAGE.MAHOGANY) return;
    take(player, ITEM.RED_MAHOGANY_LOG, 1);
    const lampsUsed = state.field(player, BIT.LAMPS_USED, 2);
    osf.quest.complete(player);
    // complete() writes the end state, and with it the "both lamps used" bits an end state implies; the finish is 280
    // (t8486) with no lamp used yet, and the lamps move it on (t8529).
    state.setStage(player, STAGE.REWARDED);
    state.setField(player, BIT.LAMPS_USED, 2, lampsUsed);
  }

  /** Lamps still owed: two, less those used and those held. */
  /** Lamps the player still owns: carried or banked. */
  function lampsOwned(player) {
    const banked = (player.getBanks?.() ?? []).reduce((sum, bank) => sum + (Number(bank?.getAmount?.(ITEM.ANTIQUE_LAMP)) || 0), 0);
    return amount(player, ITEM.ANTIQUE_LAMP) + banked;
  }

  function lampsOwed(player) {
    if (state.getStage(player) !== STAGE.REWARDED) return 0;
    const used = state.field(player, BIT.LAMPS_USED, 2);
    return Math.max(0, 2 - used - lampsOwned(player));
  }

  /**
   * The Wiki: "Dropping the lamps will require the player to recover them from Yanni and use them before the sequel
   * quests can be started." How live words it is unrecorded (Ours): the finish's lamp box, given on Talk-to.
   */
  function returnLamps(player) {
    const owed = lampsOwed(player);
    if (owed <= 0) return false;
    if (player.getInventory().getFreeSlots() < owed) {
      player.sendMessage("You don't have enough inventory space."); // Ours
      return true;
    }
    add(player, ITEM.ANTIQUE_LAMP, owed);
    osf.boxes(player, [{ text: owed === 2 ? "Yanni offers you two unusual looking lamps." : "Yanni offers you an unusual looking lamp.",
      items: owed === 2 ? [ITEM.ANTIQUE_LAMP, ITEM.ANTIQUE_LAMP] : [ITEM.ANTIQUE_LAMP] }]);
    return true;
  }

  function grantReward(player) {
    // t8462 only shows the ring; it lands with the lamps at t8486. The ring plugin keeps the receipt for replacements.
    if (!has(player, ITEM.STEEL_KEY_RING)) {
      giveReward(player, ITEM.STEEL_KEY_RING, 1);
      if (has(player, ITEM.STEEL_KEY_RING)) api.emitCustomEvent("steel-key-ring:received", { player });
    }
    giveReward(player, ITEM.ANTIQUE_LAMP, 1); // the runtime's rewardItemId gives the other one
  }

  function rubLamp(event) {
    if (event.itemId !== ITEM.ANTIQUE_LAMP) return false;
    const { player, item, slot } = event;
    if (state.field(player, BIT.LAMPS_USED, 2) >= 2) {
      player.sendMessage("You have already used both of the lamps this quest gives."); // Ours: only two lamps pay
      return true;
    }
    pendingLamp.set(player, { item, slot });
    api.emitCustomEvent("xpreward:open", {
      player, minLevel: LAMP_MIN_LEVEL, title: "Choose the stat you wish to be advanced!",
      onConfirm: (skill, name) => confirmLamp(player, item, slot, skill, name),
    });
    return true;
  }

  function confirmLamp(player, item, slot, skill, name) {
    if (pendingLamp.get(player)?.item !== item) return null;
    pendingLamp.delete(player);
    const inventory = player.getInventory();
    if (!item || inventory.get(slot) !== item || item.getId?.() !== ITEM.ANTIQUE_LAMP) return null;
    // The quest gives two lamps: once both are used, a lamp got back from Yanni (and the dropped one picked up again)
    // pays nothing and stays where it is.
    if (state.field(player, BIT.LAMPS_USED, 2) >= 2) return null;
    const manager = player.getSkillManager();
    const before = manager.getExperience(skill);
    manager.addExperience(skill, LAMP_XP, true);
    if (manager.getExperience(skill) === before) return null;
    inventory.deleteAtSlot(slot, 1);
    const used = Math.min(3, state.field(player, BIT.LAMPS_USED, 2) + 1);
    state.setField(player, BIT.LAMPS_USED, 2, used);
    if (used >= 2) state.advance(player, STAGE.REWARDED, STAGE.COMPLETE); // t8529
    void LAMP_SOUND; // XpReward plays the reward sound (2655) with the box
    return `Your wish has been granted!<br>You have been awarded ${LAMP_XP.toLocaleString("en-GB")} experience in ${name ?? skill.getName()}!`;
  }

  // --------------------------------------------------------------------------
  // World spawns and ground items
  // --------------------------------------------------------------------------

  /** The pigeon cages behind Horvik's (stage 245) and a pot at Tassie's (stage 235), for the player alone. */
  function syncGroundItems(player) {
    if (!player || player.isPlayerBot?.() === true) return;
    const manager = api.getItemOnGroundManager();
    if (!manager?.registerLocation || !manager?.getGroundItem) return;
    const stage = state.getStage(player);
    const privateArea = player.getPrivateArea?.() ?? null;
    if (stage >= STAGE.MEDICINE && stage < STAGE.CHICKEN_CAGES) {
      for (const tile of PIGEON_CAGE_TILES) {
        if (manager.getGroundItem(player.getUsername(), ITEM.PIGEON_CAGE, tile, privateArea)) continue;
        manager.registerLocation(player, new Item(ITEM.PIGEON_CAGE, 1), tile);
      }
    }
    if (stage >= STAGE.POT_LIDS && stage < STAGE.MEDICINE && !has(player, ITEM.POT) && !has(player, ITEM.AIRTIGHT_POT)
        && !manager.getGroundItem(player.getUsername(), ITEM.POT, TASSIE_POT_TILE, privateArea)) {
      manager.registerLocation(player, new Item(ITEM.POT, 1), TASSIE_POT_TILE);
    }
  }

  api.onItemOnItem(onItemOnItem);
  api.onCustomEvent("potions:validate-drink", validateDrink);
  api.onItemAction("Antique lamp", { Rub: rubLamp });

  Object.assign(osf, { lampsOwed, returnLamps, knowsGuthixRest, hasGuthixRest, takeGuthixRest, reward, grantReward, syncGroundItems,
    confirmLamp, brew, amountOf: amount });
  osf.chain("onItemOnObject", onItemOnObject);
};
