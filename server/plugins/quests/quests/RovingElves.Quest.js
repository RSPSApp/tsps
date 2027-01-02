/**
 * Roving Elves (members).
 *
 * The words come from the "Roving Elves" transcript page; this plugin supplies the
 * variant selector for Islwyn and Eluned, the prose-condition answers, the start
 * hook, the tomb's way out, the seed pickup and Eluned's enchant hand-over, and the
 * seed planting by the Chalice of Eternity. The consecration seed drop itself
 * comes from npc-drops.json (4205 with the Roving Elves requirement).
 *
 * Stages (varp 402 "roving_elves_quest"; the cache quest table row 122 gives
 * endstate 6, and quest script 4024 reads varp 402 for quest 122):
 *   0 not started, 1 started (Islwyn), 2 as Islwyn sends the player to Eluned (rsprox 970670,
 *   970874), 3 as Eluned answers the player who takes her task (970670, 970879), 4 seed enchanted,
 *   5 seed planted, 6 complete. The recovered seed has no stage of its own.
 *
 * Requirements (cache quest table row 122 requirement_quests): Regicide (119)
 * and Waterfall Quest (158); the start hook gates on Regicide through the
 * quest:is-complete custom event, as instructed. The pebble itself only exists
 * if Waterfall Quest has been played.
 *
 * NPCs: Islwyn 7780/8675, Eluned 5304/8766/8767, Ilfeen 8676/8769. They are world spawns, the
 * multinpc parents live has (890, 1116 and 4003): see docs/npc-spawns.md, "Roving Elves".
 *
 * Rewards (OSRS Wiki + cache row 122): 1 Quest point, 10,000 Strength XP and a
 * used crystal bow or crystal shield with 500 charges, chosen in the transcript.
 *
 * Glarial's Tomb and the Waterfall Dungeon are the Waterfall Quest plugin's, for
 * this quest as for any player with the pebble: the pebble on the tombstone
 * refuses anyone carrying or wearing a restricted item ("You place the pebble in
 * the gravestone's small indent but nothing happens.", Wiki Transcript:Waterfall
 * Quest), and the raft, ropes, ledge door, key and doors lead to the Chalice of
 * Eternity's raised room, where the seed is planted.
 *
 * Recorded to the scroll (rsprox.com, normal worlds, revision 243): 16239b636be34ded8f45b7264502c931 (A), from the start, and
 * 8b0b189ed5934cf3a6957801b7901680 (B), from stage 3. The talks' heads and words are Talk.RovingElves.js's, the planting Planting.RovingElves.js's.
 *  - Eluned's "You hand the crystal seed to Eluned." takes nothing: the enchanted seed comes in the old one's slot, with
 *    stage 4 (A t5804-5815, B t2159-2170).
 *  - Completion closes the chat for the scroll and the rating box. Islwyn's last line comes as the player closes them (A
 *    t6627-6630, B t3093-3095). roving_bowyer (9051) goes to 1 with stage 6: Islwyn in the forest is then the one with
 *    "Trade", as cc85f8366cbe4ddb8112c87238eb0a09 t1728 has him. After Song of the Elves live has 2 there and for Eluned and
 *    Ilfeen (9050, 9052), Elven Scouts in their place (rsprox.net 2968 and 2972, revision 230): not built.
 *
 * Gaps:
 *  - Ilfeen's chant price follows the Wiki table, shared by bows and shields:
 *    bow 900,000 then 180,000 less each time, shield 750,000 then 150,000 less,
 *    both floored at the fifth chant. The transcript only has the first-time
 *    quote, so a later chant does not repeat that sentence. Islwyn's post-quest
 *    sale stays 900,000 for a bow and 750,000 for a shield.
 *    Her post-quest first conversation plays from this page, and later ones
 *    continue on the "Ilfeen" page.
 *  - A player who has not completed Regicide hears the first talk, but the quest does not start.
 */
module.exports = function registerRovingElvesQuest(api) {
  const {
    Item,
    ItemIdentifiers,
    Location,
    NpcIdentifiers,
    ObjectIdentifiers,
    Skill,
  } = api.core;
  const {
    registerQuest,
    refreshQuestList,
    startTranscript,
    afterCompletionScroll,
  } = require("../QuestRuntime");
  const { aboard, taken } = require("../../world/Landing");
  const { speakAsRecorded } = require("../rovingelves/Talk.RovingElves");
  const { createPlanting, isPlanting } = require("../rovingelves/Planting.RovingElves");
  const plant = createPlanting(api.core);

  const PAGE = "Roving Elves";

  const ELUNED_NPC_ID = NpcIdentifiers.ELUNED; // 8766, also the plant chathead
  const ISLWYN_NPC_IDS = new Set([NpcIdentifiers.ISLWYN, NpcIdentifiers.ISLWYN_2]); // 7780, 8675
  const ELUNED_NPC_IDS = new Set([
    NpcIdentifiers.ELUNED, // 8766
    NpcIdentifiers.ELUNED_2, // 5304
    NpcIdentifiers.ELUNED_3, // 8767
  ]);
  const ILFEEN_NPC_IDS = new Set([NpcIdentifiers.ILFEEN, NpcIdentifiers.ILFEEN_2]); // 8676, 8769
  /** Islwyn in Prifddinas, with his own page's talk; the crystal equipment he sells there is this quest page's. */
  const CITY_ISLWYN_NPC_IDS = new Set([NpcIdentifiers.ISLWYN_4, NpcIdentifiers.ISLWYN_8]); // 8819, 9146
  for (const id of CITY_ISLWYN_NPC_IDS) ISLWYN_NPC_IDS.add(id);
  const OWNED_NPC_IDS = new Set([...ISLWYN_NPC_IDS, ...ELUNED_NPC_IDS, ...ILFEEN_NPC_IDS]);

  const VARP_ROVING_ELVES = 402; // "roving_elves_quest"
  const STAGE_STARTED = 1;
  const STAGE_SENT_TO_ELUNED = 2;
  const STAGE_SPOKEN_ELUNED = 3;
  const STAGE_ENCHANTED = 4;
  const STAGE_PLANTED = 5;
  const STAGE_COMPLETE = 6;

  const OLD_SEED_ITEM_ID = ItemIdentifiers.CONSECRATION_SEED; // 4205, no Plant option
  const ENCHANTED_SEED_ITEM_ID = ItemIdentifiers.CONSECRATION_SEED_2; // 4206, Plant option
  const SPADE_ITEM_ID = ItemIdentifiers.SPADE; // 952
  // Today's bow and shield (Wiki, Crystal bow (historical): the New items were removed in 2019). These are
  // the 2,500-charge forms Islwyn sells and Ilfeen sings; the quest's own is partly used, 500 charges.
  const CRYSTAL_BOW_ITEM_ID = ItemIdentifiers.CRYSTAL_BOW_3;
  const CRYSTAL_SHIELD_ITEM_ID = ItemIdentifiers.CRYSTAL_SHIELD_3;
  const REWARD_CHARGES = 500;
  const CRYSTAL_WEAPON_SEED_ITEM_ID = ItemIdentifiers.CRYSTAL_WEAPON_SEED; // 4207
  const SHIELD_CHANT_COINS = 750000;
  const BOW_CHANT_COINS = 900000;
  /** Wiki (Ilfeen): one count for every seed she chants, bow or shield. */
  const SHIELD_CHANT_PRICES = [750000, 600000, 450000, 300000, 150000];
  const BOW_CHANT_PRICES = [900000, 720000, 540000, 360000, 180000];
  const ILFEEN_CHANTS_ATTRIBUTE = "quest.roving_elves.ilfeen-chants";
  const FIRST_SHIELD_LINE = "As this is the first one I've made for you it will be 750,000 coins. The cost should get cheaper as I get to know your resonance.";
  const FIRST_BOW_LINE = "As this is the first one I've made for you it will be 900,000 coins. The cost should get cheaper as I get to know your resonance.";
  const ILFEEN_SHIELD_MESSAGE_ID = "ZOi9-g";
  const ILFEEN_BOW_MESSAGE_ID = "znTePM";
  const ISLWYN_BOW_SHORT_ID = "O6VKT9";
  const ISLWYN_BOW_ENOUGH_ID = "NUMf7_";
  const ISLWYN_SHIELD_SHORT_ID = "ez50aD";
  const ISLWYN_SHIELD_ENOUGH_ID = "aAnbWx";
  const ISLWYN_BOW_MESSAGE_ID = "A7lh6M";
  const ISLWYN_SHIELD_MESSAGE_ID = "KfYNb9";
  const STRENGTH_XP = 10000; // cache row 122 stat_xp_awarded [2, 100000]

  const TOMB_LADDER_OBJECT_ID = ObjectIdentifiers.LADDER_218; // 17387, generic id shared by many ladders
  const TOMB_LADDER_TILE = { x: 2556, y: 9844, z: 0 }; // cache placement inside Glarial's Tomb
  const TOMB_EXIT_TILE = { x: 2557, y: 3445, z: 0 };
  // quest-helper's throne room zone around the Chalice (2603,9910).
  const CHALICE_CAVERN_ZONE = { minX: 2599, maxX: 2608, minY: 9901, maxY: 9916, levels: [0] };

  const START_HOOK = "quest:roving-elves:start";

  const HAND_SEED_MESSAGE_ID = "MCntL9";
  const RECEIVE_ENCHANTED_MESSAGE_ID = "Bt02mM";
  const RECEIVE_REPLACEMENT_MESSAGE_ID = "yqMnm8";
  const SHOW_REWARDS_MESSAGE_ID = "Buz-6D";
  const COMPLETE_ACTION_ID = "xMZIqj";
  const REWARD_VARIANT = "rest-in-peace-talking-to-islwyn";
  /** roving_bowyer: which Islwyn stands in the forest. 1, with "Trade", once the quest is done (see the header). */
  const ISLWYN_FORM_VARBIT = 9051;
  const ISLWYN_TALKS_ONLY = 0;
  const ISLWYN_TRADES = 1;

  const NO_SPADE_VARIANT = "rest-in-peace-planting-the-seed-trying-to-plant-the-seed-without-a-spade";
  const WRONG_PLACE_VARIANT = "rest-in-peace-planting-the-seed-trying-to-plant-the-seed-at-an-incorrect-location";

  const ILFEEN_MET_ATTRIBUTE = "quest.roving_elves.ilfeen-met";
  const chantCount = (player) => Math.max(0, Number(player.getAttribute(ILFEEN_CHANTS_ATTRIBUTE)) || 0);
  const chantPrice = (player, shield) => {
    const table = shield ? SHIELD_CHANT_PRICES : BOW_CHANT_PRICES;
    return table[Math.min(chantCount(player), table.length - 1)];
  };
  const REWARD_CHOICE_ATTRIBUTE = "quest.roving_elves.reward-choice";
  const REWARD_CHOICE_BOW = 1;
  const REWARD_CHOICE_SHIELD = 2;

  let quest;

  const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const give = (player, itemId, amount = 1) => player.getInventory().adds(itemId, amount);
  // The seed is the quest's only way on: what does not fit lands under the player, as a quest reward does.
  const giveSeed = (player) => player.getInventory().forceAdd(player, new Item(ENCHANTED_SEED_ITEM_ID, 1));
  const take = (player, itemId, amount = 1) => player.getInventory().deleteNumber(itemId, amount);
  const hasOldSeed = (player) => held(player, OLD_SEED_ITEM_ID);
  /** Carried, or the player's own on the ground, where a full inventory puts it: it is not lost yet. */
  const hasEnchantedSeed = (player) => held(player, ENCHANTED_SEED_ITEM_ID)
    || api.getItemOnGroundManager().ownedBy(player.getUsername())
      .some((item) => item.getItem().getId() === ENCHANTED_SEED_ITEM_ID);

  function questComplete(player, key) {
    const request = { player, key, complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function isInsideZone(zone, location) {
    const x = location.getX();
    const y = location.getY();
    const z = location.getZ();
    return (
      x >= zone.minX && x <= zone.maxX &&
      y >= zone.minY && y <= zone.maxY &&
      (!zone.levels || zone.levels.includes(z))
    );
  }

  // ==========================================================================
  // Journal
  // ==========================================================================

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I helped Islwyn consecrate Glarial's new resting place in</str>",
        "<str>the Waterfall Dungeon, and he rewarded me with crystal equipment.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_PLANTED) {
      return [
        "I planted the enchanted crystal seed close to Glarial's remains",
        "in the Chalice of Eternity cavern.",
        "I should tell <col=800000>Islwyn</col> the ritual is done.",
      ];
    }
    if (stage >= STAGE_ENCHANTED) {
      return hasEnchantedSeed(player)
        ? ["Eluned enchanted the consecration seed. I should plant it close",
           "to Glarial's remains in the Waterfall Dungeon.",
           "",
           "I will need a <col=800000>spade</col>."]
        : ["I lost the enchanted seed. <col=800000>Eluned</col> can make another."];
    }
    if (stage >= STAGE_STARTED && hasOldSeed(player)) {
      return [
        "I recovered the consecration seed from Glarial's old tomb.",
        "I should take it to <col=800000>Eluned</col> so she can enchant it.",
      ];
    }
    if (stage >= STAGE_SPOKEN_ELUNED) {
      return [
        "<col=800000>Eluned</col> told me to retrieve the consecration seed",
        "from Glarial's old tomb, south-east of Baxtorian Falls.",
        "A Moss Guardian in the tomb protects it.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      return [
        "Islwyn wants Glarial's new resting place consecrated before",
        "he will take me to Arianwyn.",
        "I should speak to <col=800000>Eluned</col> about the ritual.",
      ];
    }
    return [
      "I can start this quest by speaking to <col=800000>Islwyn</col>",
      "in the elven woods of Isafdar.",
      "",
      "This quest has the following requirements:",
      "Regicide",
      "Waterfall Quest",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.STRENGTH, STRENGTH_XP);
    const itemId = chosenRewardItemId(player);
    const shield = itemId === ItemIdentifiers.CRYSTAL_SHIELD;
    // The partly used form and its saved count, as CrystalBowAndShield.plugin.js keeps them.
    const reward = new Item(itemId, 1);
    reward.setMetaValue(shield ? "crystal-shield" : "crystal-bow", { charges: REWARD_CHARGES });
    // What does not fit lands under the player, as every quest reward does (QuestRuntime.giveReward).
    player.getInventory().forceAdd(player, reward);
  }

  function chosenRewardItemId(player) {
    const choice = Number(player.getAttribute(REWARD_CHOICE_ATTRIBUTE));
    if (choice === REWARD_CHOICE_SHIELD) return ItemIdentifiers.CRYSTAL_SHIELD;
    if (choice === REWARD_CHOICE_BOW) return ItemIdentifiers.CRYSTAL_BOW;
    const bankedShield = (player.getBanks?.() ?? []).some((bank) => bank?.contains?.(CRYSTAL_SHIELD_ITEM_ID)
      || (bank?.getAmount?.(CRYSTAL_SHIELD_ITEM_ID) ?? 0) > 0);
    return held(player, CRYSTAL_SHIELD_ITEM_ID) || bankedShield
      ? ItemIdentifiers.CRYSTAL_SHIELD
      : ItemIdentifiers.CRYSTAL_BOW;
  }

  // ==========================================================================
  // Dialogue variants and conditions
  // ==========================================================================

  function islwynVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "post-quest-talking-to-islwyn";
    if (stage >= STAGE_PLANTED) return REWARD_VARIANT;
    if (stage >= STAGE_ENCHANTED) return "enchanting-the-seed-talking-to-islwyn-after-enchanting-the-crystal-seed";
    if (stage >= STAGE_STARTED && hasOldSeed(player)) return "enchanting-the-seed-talking-to-islwyn-with-the-crystal-seed";
    if (stage >= STAGE_SPOKEN_ELUNED) return "consecrating-the-tomb-talking-to-islwyn-again";
    if (stage >= STAGE_STARTED) return "roving-elves-talking-to-islwyn-again";
    return "roving-elves-talking-to-islwyn-or-eluned";
  }

  function elunedVariant(player) {
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "post-quest-talking-to-eluned";
    if (stage >= STAGE_PLANTED) return "rest-in-peace-talking-to-eluned";
    if (stage >= STAGE_ENCHANTED) {
      return hasEnchantedSeed(player)
        ? "enchanting-the-seed-talking-to-eluned-with-the-enchanted-seed"
        : "enchanting-the-seed-talking-to-eluned-after-losing-the-enchanted-seed";
    }
    // Quest Helper checks the seed in the inventory/bank before its stage-3
    // conditional, so a player who entered the tomb before speaking to Eluned
    // still hands the seed straight over.
    if (stage >= STAGE_STARTED && hasOldSeed(player)) {
      if (stage < STAGE_SPOKEN_ELUNED) quest.setStage(player, STAGE_SPOKEN_ELUNED);
      return "enchanting-the-seed-talking-to-eluned-with-the-crystal-seed";
    }
    if (stage >= STAGE_SPOKEN_ELUNED) return "consecrating-the-tomb-talking-to-eluned-again";
    if (stage >= STAGE_STARTED) return "consecrating-the-tomb-talking-to-eluned";
    return "roving-elves-talking-to-islwyn-or-eluned";
  }

  function ilfeenVariant(player) {
    if (quest.getStage(player) < STAGE_COMPLETE) return "roving-elves-talking-to-ilfeen";
    if (Number(player.getAttribute(ILFEEN_MET_ATTRIBUTE)) !== 1) {
      player.setAttribute(ILFEEN_MET_ATTRIBUTE, 1);
      return "post-quest-talking-to-ilfeen-for-the-first-time-after-the-quest";
    }
    return { page: "Ilfeen", variant: "after-roving-elves-after-the-first-time" };
  }

  function selectVariant({ npcId, player }) {
    if (!player) return null;
    if (CITY_ISLWYN_NPC_IDS.has(npcId)) return questComplete(player, "song_of_the_elves") ? CITY_ISLWYN_TALK : null;
    if (ISLWYN_NPC_IDS.has(npcId)) return islwynVariant(player);
    if (ELUNED_NPC_IDS.has(npcId)) return elunedVariant(player);
    if (ILFEEN_NPC_IDS.has(npcId)) return ilfeenVariant(player);
    return null;
  }

  const CITY_ISLWYN_TALK = { page: "Islwyn", variant: "after-song-of-the-elves" };
  const BUSY_ISLWYN = { page: "Islwyn", variant: "during-regicide" };
  const SALES = { page: "Roving Elves", variant: "post-quest-talking-to-islwyn" };
  const SALES_QUESTION = "Actually, I wanted to talk about crystal equipment.";
  const CITY_SALES = ["I'd like to buy a bow.", "I'd like to buy a shield."];
  const HALBERD_OPTION = "I'd like to buy a halberd.";

  const optionSteps = (steps, text) => steps?.find((step) => step.type === "choice")?.options.find((option) => option.text === text)?.steps;

  function islwynTalk({ player, npc, npcId }, variant, select) {
    const request = { player, npc, npcId, variant, exact: true, select };
    api.emitCustomEvent("npc-dialogue:start", request);
    return request.handled === true;
  }

  /** Islwyn's "Trade" (Wiki: "a right-click trade option for purchasing crystal equipment"): his talk's menu of it. */
  function tradeWithIslwyn(event) {
    if (!ISLWYN_NPC_IDS.has(event.npcId)) return false;
    if (!quest.isComplete(event.player)) return islwynTalk(event, BUSY_ISLWYN);
    const menuOnly = (steps) => steps?.filter((step) => step.type === "choice");
    // In Prifddinas his own page's menu: the quest page's answers send the player to the forest and to Arianwyn.
    if (CITY_ISLWYN_NPC_IDS.has(event.npcId)) return islwynTalk(event, CITY_ISLWYN_TALK, menuOnly);
    return islwynTalk(event, SALES, (steps) => menuOnly(optionSteps(steps, SALES_QUESTION)));
  }

  /** His city page only has the answers for a player without the coins; the quest page's option has both. */
  function handleCityPurchase(event) {
    if (!CITY_ISLWYN_NPC_IDS.has(event.npcId) || event.playing?.page !== CITY_ISLWYN_TALK.page) return;
    if (!quest.isComplete(event.player) || !CITY_SALES.includes(event.option)) return;
    event.end = islwynTalk(event, SALES, (steps) => optionSteps(optionSteps(steps, SALES_QUESTION), event.option));
  }

  /** Ours: he doesn't offer the halberd yet. The Wiki sells it after the hard Western Provinces diary; his talk only has the refusal. */
  function hideHalberd(notice) {
    if (CITY_ISLWYN_NPC_IDS.has(notice.npcId)) notice.options = notice.options.filter((option) => option.text !== HALBERD_OPTION);
  }

  /** Prose conditions on the Roving Elves/Ilfeen pages this plugin owns. */
  function answerCondition({ npcId, player, text, stepId }) {
    if (!player || !OWNED_NPC_IDS.has(npcId)) return null;
    const value = String(text).toLowerCase();
    if (value.includes("inventory space")) return player.getInventory().isFull();
    if (value.includes("eyes of glouphrie")) return questComplete(player, "the_eyes_of_glouphrie");
    if (ILFEEN_NPC_IDS.has(npcId) && (value.includes("with a crystal seed") || value.includes("has crystal seeds"))) {
      return held(player, CRYSTAL_WEAPON_SEED_ITEM_ID);
    }
    if (ISLWYN_NPC_IDS.has(npcId)) {
      if (stepId === ISLWYN_BOW_SHORT_ID) return !held(player, ItemIdentifiers.COINS, BOW_CHANT_COINS);
      if (stepId === ISLWYN_BOW_ENOUGH_ID) return held(player, ItemIdentifiers.COINS, BOW_CHANT_COINS);
      if (stepId === ISLWYN_SHIELD_SHORT_ID) return !held(player, ItemIdentifiers.COINS, SHIELD_CHANT_COINS);
      if (stepId === ISLWYN_SHIELD_ENOUGH_ID) return held(player, ItemIdentifiers.COINS, SHIELD_CHANT_COINS);
    }
    const mourningStart = canProceedToMourningsEnd(player);
    if (value.includes("without the requirements for mourning")) return !mourningStart;
    if (value.includes("with the requirements for mourning")) return mourningStart;
    return null;
  }

  function canProceedToMourningsEnd(player) {
    if (!quest.isComplete(player)) return false;
    const request = { player, started: false, meetsRequirements: false };
    api.emitCustomEvent("mournings-end-part-i:start-requirements", request);
    return request.started === true || request.meetsRequirements === true;
  }

  function handleStartHook({ player, npcId, hook }) {
    if (!player || hook !== START_HOOK) return;
    if (!ISLWYN_NPC_IDS.has(npcId) && !ELUNED_NPC_IDS.has(npcId)) return;
    if (!questComplete(player, "regicide")) return;
    if (!questComplete(player, "waterfall_quest")) {
      player.sendMessage("You must complete Waterfall Quest to start this quest.");
      return;
    }
    if (quest.getStage(player) < STAGE_STARTED) quest.setStage(player, STAGE_STARTED);
  }

  /** The enchanted seed in the old one's slot, and the stage with it. False for a player who no longer has the old one. */
  function enchantSeed(player) {
    const inventory = player.getInventory();
    const slot = inventory.getSlotForItemId(OLD_SEED_ITEM_ID);
    if (slot < 0) return false;
    inventory.setItem(slot, new Item(ENCHANTED_SEED_ITEM_ID, 1));
    inventory.refreshItems();
    if (quest.getStage(player) < STAGE_ENCHANTED) quest.setStage(player, STAGE_ENCHANTED);
    return true;
  }

  /** Islwyn's last line and its menu, as the player closes the completion scroll beside him. */
  function talkOnAfterScroll(event) {
    const { player } = event, stillThere = aboard(player);
    afterCompletionScroll(player, () => {
      // Another chat may have come as the scroll closed: it keeps the chatbox.
      if (player.getDialogueManager().isActive() || player.getPacketSender().getChatboxGroupId() >= 0) return;
      if (!stillThere() || taken(player)) return;
      islwynTalk(event, REWARD_VARIANT, (steps) => steps.slice(steps.findIndex((step) => step.id === COMPLETE_ACTION_ID) + 1));
    });
  }

  /** The wiki's hand-over and completion messages carry the item state. */
  function handleAction(event) {
    const { player, npcId, stepId } = event;
    if (!player || !stepId || !OWNED_NPC_IDS.has(npcId)) return;
    // Only shown: the seed stays in the pack until the enchanted one takes its place.
    if (stepId === HAND_SEED_MESSAGE_ID) {
      event.box = { items: [OLD_SEED_ITEM_ID] };
      return;
    }
    if (stepId === RECEIVE_ENCHANTED_MESSAGE_ID) {
      if (!enchantSeed(player)) {
        event.end = true;
        return;
      }
      event.box = { items: [ENCHANTED_SEED_ITEM_ID] };
      return;
    }
    if (stepId === RECEIVE_REPLACEMENT_MESSAGE_ID) {
      if (!hasEnchantedSeed(player)) giveSeed(player);
      event.box = { items: [ENCHANTED_SEED_ITEM_ID] }; // as the Wiki's transcript pictures it
      return;
    }
    if (stepId === SHOW_REWARDS_MESSAGE_ID) {
      event.box = { items: [ItemIdentifiers.CRYSTAL_BOW, ItemIdentifiers.CRYSTAL_SHIELD] };
      return;
    }
    if (stepId === ISLWYN_BOW_MESSAGE_ID || stepId === ISLWYN_SHIELD_MESSAGE_ID) {
      if (!ISLWYN_NPC_IDS.has(npcId)) return;
      const coins = stepId === ISLWYN_BOW_MESSAGE_ID ? BOW_CHANT_COINS : SHIELD_CHANT_COINS;
      const reward = stepId === ISLWYN_BOW_MESSAGE_ID ? CRYSTAL_BOW_ITEM_ID : CRYSTAL_SHIELD_ITEM_ID;
      if (player.getInventory().isFull() || !held(player, ItemIdentifiers.COINS, coins)) {
        event.end = true;
        return;
      }
      take(player, ItemIdentifiers.COINS, coins);
      give(player, reward, 1);
      return;
    }
    if (stepId === ILFEEN_SHIELD_MESSAGE_ID || stepId === ILFEEN_BOW_MESSAGE_ID) {
      if (!ILFEEN_NPC_IDS.has(npcId)) return;
      const shield = stepId === ILFEEN_SHIELD_MESSAGE_ID;
      const coins = chantPrice(player, shield);
      const reward = shield ? CRYSTAL_SHIELD_ITEM_ID : CRYSTAL_BOW_ITEM_ID;
      if (!held(player, CRYSTAL_WEAPON_SEED_ITEM_ID) || !held(player, ItemIdentifiers.COINS, coins)) {
        event.end = true;
        return;
      }
      take(player, ItemIdentifiers.COINS, coins);
      take(player, CRYSTAL_WEAPON_SEED_ITEM_ID, 1);
      give(player, reward, 1);
      player.setAttribute(ILFEEN_CHANTS_ATTRIBUTE, chantCount(player) + 1);
      return;
    }
    if (stepId === COMPLETE_ACTION_ID) {
      // The transcript's full-bag branch says Islwyn has no room to hand over
      // the crystal creation. Keep the quest at the planted stage so the player
      // can free a slot and talk to him again instead of losing the reward.
      event.handled = true;
      if (quest.isComplete(player) || player.getInventory().isFull()) return;
      talkOnAfterScroll(event);
      quest.complete(player);
      event.end = true; // the chat closes for the scroll
    }
  }

  /** The elves' lines the stage moves on, as they show. Islwyn says his again to a player who left before it. */
  const STAGE_LINES = new Map([
    ["I don't know the consecration process myself. You should speak to Eluned. She is wise in the ways of the ritual.", STAGE_SENT_TO_ELUNED],
    ["Excellent. Now, the tomb's guardians will be protecting the seed, you'll need to defeat one of them to get it. Once you have it, return to me and I will re-enchant it.", STAGE_SPOKEN_ELUNED],
  ]);

  function handleStageLine(event) {
    const target = STAGE_LINES.get(event?.text);
    if (!event?.player || !target || !OWNED_NPC_IDS.has(event.npcId)) return;
    const previous = event.before;
    event.before = () => {
      previous?.();
      const stage = quest.getStage(event.player);
      if (stage >= STAGE_STARTED && stage < target) quest.setStage(event.player, target);
    };
  }

  /** The transcript's only price line is the first chant. Later chants still name the price; the sentence below is ours. */
  function handleChantQuote(event) {
    if (!event?.player || !ILFEEN_NPC_IDS.has(event.npcId)) return;
    if (event.text !== FIRST_SHIELD_LINE && event.text !== FIRST_BOW_LINE) return;
    if (chantCount(event.player) <= 0) return;
    const price = chantPrice(event.player, event.text === FIRST_SHIELD_LINE);
    // Ours: the wiki transcript has no later-chant sentence.
    event.text = `That will be ${price.toLocaleString("en-US")} coins.`;
  }

  /** Which crystal creation Islwyn is handing over at the end. */
  function handleRewardChoice({ player, npcId, option }) {
    if (!player || !ISLWYN_NPC_IDS.has(npcId)) return;
    const value = String(option ?? "").toLowerCase();
    if (value.includes("bow")) player.setAttribute(REWARD_CHOICE_ATTRIBUTE, REWARD_CHOICE_BOW);
    else if (value.includes("shield")) player.setAttribute(REWARD_CHOICE_ATTRIBUTE, REWARD_CHOICE_SHIELD);
  }

  // ==========================================================================
  // Tomb entry / seed planting / Moss Guardian
  // ==========================================================================

  // The pebble on the tombstone is the Waterfall Quest's, restrictions and all.

  /** The tomb ladder climbs back up beside the tombstone (no map link exists). */
  function claimTombLadder(request) {
    if (!request || request.objectId !== TOMB_LADDER_OBJECT_ID) return;
    const at = request.object?.getLocation?.();
    if (!at || at.getX() !== TOMB_LADDER_TILE.x || at.getY() !== TOMB_LADDER_TILE.y
      || at.getZ() !== TOMB_LADDER_TILE.z) return;
    request.handled = true;
    request.player.moveTo(new Location(TOMB_EXIT_TILE.x, TOMB_EXIT_TILE.y, TOMB_EXIT_TILE.z));
  }

  /** The enchanted seed's Plant option replays the wiki plant messages. */
  function handleItemAction(event) {
    const { player, itemId } = event;
    if (!player || itemId !== ENCHANTED_SEED_ITEM_ID) return;
    if (!String(event.option ?? "").toLowerCase().includes("plant")) return;
    const stage = quest.getStage(player);
    if (stage < STAGE_ENCHANTED || stage >= STAGE_PLANTED) return;
    event.handled = true;
    if (isPlanting(player)) return;
    if (!held(player, SPADE_ITEM_ID)) {
      startTranscript(api, player, ELUNED_NPC_ID, PAGE, NO_SPADE_VARIANT);
      return;
    }
    if (!isInsideZone(CHALICE_CAVERN_ZONE, player.getLocation())) {
      startTranscript(api, player, ELUNED_NPC_ID, PAGE, WRONG_PLACE_VARIANT);
      return;
    }
    plant(player, () => {
      if (!held(player, ENCHANTED_SEED_ITEM_ID)) return false;
      take(player, ENCHANTED_SEED_ITEM_ID, 1);
      quest.setStage(player, STAGE_PLANTED);
      return true;
    });
  }

  function sendIslwynForm(player) {
    player.getPacketSender().sendVarbit(ISLWYN_FORM_VARBIT, quest.isComplete(player) ? ISLWYN_TRADES : ISLWYN_TALKS_ONLY);
  }

  function handleStageChanged({ player, key }) {
    if (key === quest.key) sendIslwynForm(player);
  }

  function handleLogin({ player }) {
    if (!player) return;
    refreshQuestList(player);
    sendIslwynForm(player);
  }

  /** The recorded words and heads, after the listeners that know a line by the transcript's words. */
  function handleRecordedLine(event) {
    if (!event?.player || event.playing?.page !== PAGE) return;
    if (ISLWYN_NPC_IDS.has(event.npcId)) speakAsRecorded(event, "Islwyn");
    else if (ELUNED_NPC_IDS.has(event.npcId)) speakAsRecorded(event, "Eluned");
  }

  api.persistAttribute(ILFEEN_MET_ATTRIBUTE, 0);
  api.persistAttribute(ILFEEN_CHANTS_ATTRIBUTE, 0);
  api.persistAttribute(REWARD_CHOICE_ATTRIBUTE, 0);

  quest = registerQuest(api, {
    key: "roving_elves",
    name: "Roving Elves",
    varpId: VARP_ROVING_ELVES,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ skillId: Skill.STRENGTH.getIndex(), amount: STRENGTH_XP, label: "Strength" }],
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemId: chosenRewardItemId,
    scrollItemZoom: 400,
    scrollItemPosition: [77, 127],
    otherRewards: ["Access to Crystal Equipment"],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcInteraction("Islwyn", { Trade: tradeWithIslwyn });
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleStageLine);
  api.onCustomEvent("npc-dialogue:line", handleChantQuote);
  api.onCustomEvent("npc-dialogue:line", handleRecordedLine);
  api.onCustomEvent("quest:stage-changed", handleStageChanged);
  api.onCustomEvent("npc-dialogue:choice", handleRewardChoice);
  api.onCustomEvent("npc-dialogue:choice", handleCityPurchase);
  api.onCustomEvent("npc-dialogue:menu", hideHalberd);
  api.onCustomEvent("ladders:climb", claimTombLadder);
  api.onItemAction(handleItemAction);
  api.onPlayerLogin(handleLogin);
};
