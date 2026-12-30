/** Cook's Assistant: Wiki transcript, with timing and journal text from rsprox 1718, 100656, 105335 and 105381. */
module.exports = function registerCooksAssistantQuest(api) {
  const { Skill, ItemIdentifiers, NpcIdentifiers } = api.core;
  const { registerQuest, refreshQuestList, questStartMessage } = require("../QuestRuntime");

  const COOK_NPC_ID = NpcIdentifiers.COOK_7;

  const VARP_COOKS_ASSISTANT = 29;
  const STAGE_STARTED = 1;
  const STAGE_COMPLETE = 2;

  const REQUIRED_ITEMS = [
    { itemId: ItemIdentifiers.BUCKET_OF_MILK, label: "a bucket of milk", journalFound: "a <col=800000>bucket of milk</col>" },
    { itemId: ItemIdentifiers.EGG, label: "an egg", journalFound: "an <col=800000>egg</col>" },
    { itemId: ItemIdentifiers.POT_OF_FLOUR, label: "a pot of flour", journalFound: "a <col=800000>pot of flour</col>" },
  ];

  /** The "You still need to get" and journal order (rsprox 105381); REQUIRED_ITEMS' order is saved as bits. */
  const MISSING_LIST_ORDER = [ItemIdentifiers.BUCKET_OF_MILK, ItemIdentifiers.POT_OF_FLOUR, ItemIdentifiers.EGG];

  const DELIVERED_INGREDIENTS_ATTRIBUTE = "cooks-assistant:delivered-ingredients";
  const ALL_INGREDIENTS = (1 << REQUIRED_ITEMS.length) - 1;
  const HANDOVER_MESSAGE_ID = "qPWhXs";
  const MISSING_INGREDIENTS_MESSAGE_ID = "UxCH5X";

  /** The Cook transcript's hand-over lines, keyed to the item the player gives. */
  const HANDOVER_LINE_ITEMS = new Map([
    ["Here's a bucket of milk.", ItemIdentifiers.BUCKET_OF_MILK],
    ["Here's a pot of flour.", ItemIdentifiers.POT_OF_FLOUR],
    ["Here's a fresh egg.", ItemIdentifiers.EGG],
  ]);

  /** "Talking to the Cook again"'s opening question, which live only asks an empty-handed player. */
  const RETURN_GREETING = "How are you getting on with finding the ingredients?";

  /** The "Yes." choice on "Start Cook's Assistant?" carries this quest slug. */
  const START_HOOK = "quest:cook-s-assistant:start";

  let quest;
  const pendingStart = new WeakSet();

  /** A bucket of milk, or a bottomless milk bucket holding regular milk (Wiki: one use is spent). */
  function carries(player, itemId) {
    if (player.getInventory().getAmount(itemId) > 0) return true;
    if (itemId !== ItemIdentifiers.BUCKET_OF_MILK) return false;
    const request = { player, type: itemId, holds: false };
    api.emitCustomEvent?.("bottomless-milk:holds", request);
    return request.holds;
  }

  function takeOne(player, itemId) {
    if (player.getInventory().getAmount(itemId) > 0) {
      player.getInventory().deleteNumber(itemId, 1);
      return true;
    }
    if (itemId !== ItemIdentifiers.BUCKET_OF_MILK) return false;
    const use = { player, type: itemId, spent: false };
    api.emitCustomEvent?.("bottomless-milk:spend", use);
    return use.spent;
  }

  const deliveredIngredients = (player) => Number(player.getAttribute(DELIVERED_INGREDIENTS_ATTRIBUTE)) || 0;

  function deliverIngredient(player, itemId) {
    const index = REQUIRED_ITEMS.findIndex((entry) => entry.itemId === itemId);
    const bit = 1 << index;
    if (index < 0 || (deliveredIngredients(player) & bit) !== 0) return;
    if (!takeOne(player, itemId)) return;
    player.setAttribute(DELIVERED_INGREDIENTS_ATTRIBUTE, deliveredIngredients(player) | bit);
  }

  function hasAllIngredients(player) {
    const inventory = player.getInventory();
    return REQUIRED_ITEMS.every((requirement, index) =>
      (deliveredIngredients(player) & (1 << index)) !== 0 || carries(player, requirement.itemId));
  }

  /**
   * "If the player has the ingredients:" is the else of "has not obtained anything
   * yet", so it means at least one - the nested has/has-not-all conditions below it
   * then pick whether to hand in or ask for the rest.
   */
  function hasAnyIngredient(player) {
    const inventory = player.getInventory();
    return REQUIRED_ITEMS.some((requirement, index) =>
      (deliveredIngredients(player) & (1 << index)) === 0 && carries(player, requirement.itemId));
  }

  /** Nothing handed in yet and all three carried: the only return the recordings show. */
  function carriesEveryIngredient(player) {
    return deliveredIngredients(player) === 0
      && REQUIRED_ITEMS.every((requirement) => carries(player, requirement.itemId));
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>It was the Duke of Lumbridge's birthday, but his cook had</str>",
        "<str>forgotten to buy the ingredients he needed to make him a</str>",
        "<str>cake. I brought the cook an egg, some flour and some milk and</str>",
        "<str>the cook made a delicious looking cake with them.</str>",
        "",
        "<str>As a reward he now lets me use his high quality range which</str>",
        "<str>lets me burn things less whenever I wish to cook there.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_STARTED) {
      // Opening and the carried-ingredient lines as rsprox 105381 tick 1492 sends them (all three
      // carried). No capture or Wiki page shows a missing or handed-in ingredient's line, so
      // those keep their plain and struck-through labels.
      const lines = [
        "It's the <col=800000>Duke of Lumbridge's</col> birthday and I have to help his",
        "<col=800000>Cook</col> make him a <col=800000>birthday cake</col>. To do this I need to bring him",
        "the following ingredients:",
      ];
      for (const itemId of MISSING_LIST_ORDER) {
        const index = REQUIRED_ITEMS.findIndex((entry) => entry.itemId === itemId);
        const ingredient = REQUIRED_ITEMS[index];
        if ((deliveredIngredients(player) & (1 << index)) !== 0) {
          lines.push(`<str>${ingredient.label}</str>`);
        } else if (carries(player, ingredient.itemId)) {
          lines.push(`I have found ${ingredient.journalFound} to give to the cook.`);
        } else {
          lines.push(ingredient.label);
        }
      }
      return lines;
    }
    return [
      "I can start this quest by speaking to the",
      "<col=800000>Cook</col> in the kitchen on the ground floor",
      "of <col=800000>Lumbridge Castle</col>.",
      "",
      "There aren't any requirements for this quest.",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.COOKING, 300);
  }

  /** Recipe for Disaster's completion stage (its STAGE_COMPLETE): after the feast the Cook's
   *  after-RfD talk replaces this one, and the RfD selector (registered later) picks it. */
  const RFD_STAGE_COMPLETE = 5;

  function recipeForDisasterComplete(player) {
    const request = { player, key: "recipe_for_disaster", stage: null };
    api.emitCustomEvent("quest:get-stage", request);
    return Number(request.stage) >= RFD_STAGE_COMPLETE;
  }

  /** Which transcript variant the Cook plays, by quest stage. */
  function selectVariant({ npcId, player }) {
    if (npcId !== COOK_NPC_ID) return null;
    if (recipeForDisasterComplete(player)) return null;
    const stage = quest.getStage(player);
    if (stage >= STAGE_COMPLETE) return "standard-dialogue-after-cook-s-assistant";
    if (stage >= STAGE_STARTED) return "talking-to-the-cook-again";
    return "starting-off";
  }

  /** Answer the Cook transcript's prose conditions. */
  function answerCondition({ npcId, player, text }) {
    if (npcId !== COOK_NPC_ID) return null;
    if (recipeForDisasterComplete(player)) return null; // RFD answers the after-feast menu
    const value = String(text).toLowerCase();
    const inventory = player.getInventory();
    const has = (itemId) => inventory.getAmount(itemId) > 0;
    if (value.includes("does not have an empty pot")) return !has(ItemIdentifiers.POT);
    if (value.includes("has an empty pot")) return has(ItemIdentifiers.POT);
    if (value.includes("does not have an empty bucket")) return !has(ItemIdentifiers.BUCKET);
    if (value.includes("has an empty bucket")) return has(ItemIdentifiers.BUCKET);
    if (value.includes("already has the necessary items")) return hasAllIngredients(player);
    if (value.includes("doesn't have the necessary items")) return !hasAllIngredients(player);
    if (value.includes("has not obtained anything yet")) {
      return !hasAnyIngredient(player) && deliveredIngredients(player) !== ALL_INGREDIENTS;
    }
    if (value.includes("hasn't handed in at least one item")) return deliveredIngredients(player) !== ALL_INGREDIENTS;
    if (value.includes("has brought all the ingredients")) return hasAllIngredients(player);
    if (value.includes("has not brought all the ingredients")) return !hasAllIngredients(player);
    if (value.includes("has the ingredients")) return hasAnyIngredient(player) || deliveredIngredients(player) === ALL_INGREDIENTS;
    if (value.includes("free-to-play world")) return !api.core.WorldDefinition.isMembersWorld();
    if (value.includes("members' world")) return api.core.WorldDefinition.isMembersWorld();
    return null;
  }

  /**
   * The transcript always reads all three "Here's a ..." hand-over lines; drop the
   * ones for ingredients the player is not carrying.
   */
  function handleDialogueLine(event) {
    if (event.npcId !== COOK_NPC_ID) return;
    if (event.text === "Yes, I'll help you." && pendingStart.has(event.player)) {
      event.after = () => {
        pendingStart.delete(event.player);
        if (quest.getStage(event.player) !== 0) return;
        quest.setStage(event.player, STAGE_STARTED);
        event.player.sendMessage(questStartMessage(event.player, "Cook's Assistant"));
      };
    }
    // Coming back with all three ingredients, live skips the Cook's question and opens on the first
    // "Here's a ..." line (rsprox 100656 tick 2495, 105335 tick 2452, 105381 tick 1506). No recording
    // shows a partial return, so that keeps the Wiki's question ("Talking to the Cook again").
    if (event.text === RETURN_GREETING && event.playing?.variant === "talking-to-the-cook-again"
      && carriesEveryIngredient(event.player)) {
      event.skip = true;
    }
    const itemId = HANDOVER_LINE_ITEMS.get(event.text);
    if (itemId !== undefined) {
      const bit = 1 << REQUIRED_ITEMS.findIndex((entry) => entry.itemId === itemId);
      if ((deliveredIngredients(event.player) & bit) !== 0 || !carries(event.player, itemId)) {
        event.skip = true;
      } else {
        // Each ingredient leaves the inventory on the tick its line opens (rsprox 105335 ticks
        // 2452/2454/2455, 100656 ticks 2495-2497), not when the player continues past it.
        event.before = () => deliverIngredient(event.player, itemId);
      }
    }
    if (event.text === "Maybe, but I won't be holding my breath.") {
      event.after = () => {
        if (quest.getStage(event.player) === STAGE_STARTED && deliveredIngredients(event.player) === ALL_INGREDIENTS) {
          quest.complete(event.player);
        }
      };
    }
  }

  function handleStartHook({ player, npcId, hook }) {
    if (npcId !== COOK_NPC_ID || hook !== START_HOOK || quest.getStage(player) !== 0) return;
    pendingStart.add(player);
  }

  function handleHandIn(event) {
    const { player, npcId, stepId } = event;
    if (npcId !== COOK_NPC_ID || quest.getStage(player) !== STAGE_STARTED) return;
    if (stepId === HANDOVER_MESSAGE_ID && hasAllIngredients(player)) {
      event.box = { items: [ItemIdentifiers.POT_OF_FLOUR, ItemIdentifiers.BUCKET_OF_MILK] };
      event.after = () => {
        for (const requirement of REQUIRED_ITEMS) deliverIngredient(player, requirement.itemId);
      };
    }
    if (stepId === MISSING_INGREDIENTS_MESSAGE_ID) {
      const missing = MISSING_LIST_ORDER.filter((itemId) => {
        const index = REQUIRED_ITEMS.findIndex((entry) => entry.itemId === itemId);
        return (deliveredIngredients(player) & (1 << index)) === 0;
      });
      event.text = ["You still need to get:", ...missing.map((itemId) => {
        const { label } = REQUIRED_ITEMS.find((entry) => entry.itemId === itemId);
        return label.charAt(0).toUpperCase() + label.slice(1);
      })].join("<br>");
      event.box = { statement: true };
    }
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  quest = registerQuest(api, {
    key: "cooks_assistant",
    name: "Cook's Assistant",
    varpId: VARP_COOKS_ASSISTANT,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    completionJingleId: 152,
    completionJingleLengthMs: 6325,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    questPoints: 1,
    xpRewards: [{ skillId: Skill.COOKING.getIndex(), amount: 300, label: "Cooking" }],
    scrollItemId: ItemIdentifiers.CAKE,
    buildJournal,
    onReward: grantReward,
  });

  api.persistAttribute(DELIVERED_INGREDIENTS_ATTRIBUTE, 0);

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleHandIn);
  api.onPlayerLogin(handleLogin);
};
