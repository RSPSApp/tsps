/**
 * Druidic Ritual (members).
 *
 * The words come from the "Druidic Ritual" transcript page and drive both NPCs:
 *   Kaqemeex (5045): starting-the-quest -> ...-again -> finishing-up (complete)
 *   Sanfew   (5044): talking-to-sanfew -> gathering-the-ingredients
 *
 * This plugin supplies the variant selector, the prose-condition answers, the
 * quest start (on Kaqemeex's reply, not the "Yes." hook, which fires early), the Cauldron of Thunder meat-dipping and the completion action.
 * Timings follow six live captures (105680, 105683, 105968, 105974, 106093,
 * 106163; revs 241-242), which all agree:
 *   - varp 80 = 1 and "You've started a new quest" arrive as Kaqemeex's
 *     "Excellent. Go to the village..." line shows (after "Okay, I will try and help.");
 *   - varp 80 = 2 is sent right after Sanfew's "Each meat has to be dipped..."
 *     line, before the "Where can I find this cauldron?" menu, so either answer
 *     leaves the player on the gathering stage;
 *   - the four enchanted meats leave the inventory together with varp 80 = 3, on
 *     Sanfew's "Now go and talk to Kaqemeex..." line (not when the branch opens);
 *   - each dip is instant, with no animation or sound, and says
 *     "You dip the raw <meat> in the cauldron." (as the transcript's dipping page);
 *   - Sanfew's second option reads "Ok, I'll do that then." (the transcript's
 *     label says "Ok, I'll go do that then."), corrected through npc-dialogue:menu;
 *   - the completion scroll shows a marrentill (obj 251) at (78, 128) and lists
 *     "Access to the Herblore Skill" before "250 Herblore XP".
 *
 * Post-quest Kaqemeex uses the "after-druidic-ritual" variant. Sanfew between
 * the hand-in and completion uses the same variant, unless another Sanfew owner
 * needs him (Eadgar's Ruse and One Small Favour have their own selectors). The
 * raw meats are assumed to be obtainable elsewhere (ordinary food items, not
 * spawned by this plugin).
 */
module.exports = function registerDruidicRitualQuest(api) {
  const { Skill, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers } = api.core;
  const { registerQuest, refreshQuestList, getRegisteredQuests, questStartMessage } = require("../QuestRuntime");

  const PAGE = "Druidic Ritual";
  const KAQEMEEX_NPC_ID = NpcIdentifiers.KAQEMEEX; // 5045
  const SANFEW_NPC_ID = NpcIdentifiers.SANFEW; // 5044

  const VARP_DRUIDIC_RITUAL = 80;
  const STAGE_STARTED = 1;
  const STAGE_GATHERING_MEATS = 2;
  const STAGE_RETURN_TO_KAQEMEEX = 3;
  const STAGE_COMPLETE = 4;

  const CAULDRON_OF_THUNDER_LOC_ID = ObjectIdentifiers.CAULDRON_OF_THUNDER; // 2142

  const RAW_TO_ENCHANTED = new Map([
    [ItemIdentifiers.RAW_BEEF, ItemIdentifiers.ENCHANTED_BEEF],
    [ItemIdentifiers.RAW_RAT_MEAT, ItemIdentifiers.ENCHANTED_RAT],
    [ItemIdentifiers.RAW_BEAR_MEAT, ItemIdentifiers.ENCHANTED_BEAR],
    [ItemIdentifiers.RAW_CHICKEN, ItemIdentifiers.ENCHANTED_CHICKEN],
  ]);
  const ENCHANTED_MEAT_IDS = [
    ItemIdentifiers.ENCHANTED_BEEF,
    ItemIdentifiers.ENCHANTED_RAT,
    ItemIdentifiers.ENCHANTED_BEAR,
    ItemIdentifiers.ENCHANTED_CHICKEN,
  ];

  const COMPLETE_ACTION_ID = "0QWHJ-";
  /** Live sends varp 80 = 1 and the start message as this line shows. */
  const START_LINE = "Excellent. Go to the village south of this place and speak to my fellow druid, Sanfew, who is working on the purification ritual. He knows what is required to complete it.";
  /** Live sends varp 80 = 2 as this line closes, before the cauldron menu. */
  const GATHERING_LINE = "Each meat has to be dipped individually into the Cauldron of Thunder for it to work correctly.";
  /** Live takes the meats and sends varp 80 = 3 on this line. */
  const HAND_IN_LINE = "Now go and talk to Kaqemeex and he will introduce you to the wonderful world of herblore and potion making!";
  /** The transcript's option label, and the label live draws in the menu. */
  const WIKI_OK_OPTION = "Ok, I'll go do that then.";
  const LIVE_OK_OPTION = "Ok, I'll do that then.";
  const MEAT_NAMES = new Map([
    [ItemIdentifiers.RAW_BEEF, "raw beef"],
    [ItemIdentifiers.RAW_RAT_MEAT, "raw rat meat"],
    [ItemIdentifiers.RAW_BEAR_MEAT, "raw bear meat"],
    [ItemIdentifiers.RAW_CHICKEN, "raw chicken"],
  ]);
  /** The marrentill live shows on the completion scroll. */
  const SCROLL_ITEM_ID = 251;

  let quest;

  const held = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const hasAllMeats = (player) => ENCHANTED_MEAT_IDS.every((itemId) => held(player, itemId));

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        "<str>I helped the druids purify their stone circle.</str>",
        "<str>Kaqemeex taught me the Herblore skill.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_RETURN_TO_KAQEMEEX) {
      return [
        "<str>I took the enchanted meats to Sanfew.</str>",
        "I should return to <col=800000>Kaqemeex</col> at the",
        "stone circle in <col=800000>Taverley</col>.",
      ];
    }
    if (stage >= STAGE_GATHERING_MEATS) {
      const labels = ["Enchanted beef", "Enchanted rat meat", "Enchanted bear meat", "Enchanted chicken"];
      const lines = [
        "Sanfew needs four raw meats dipped in the",
        "<col=800000>Cauldron of Thunder</col> beneath Taverley:",
        "",
      ];
      ENCHANTED_MEAT_IDS.forEach((itemId, index) => {
        lines.push(held(player, itemId) ? `<str>${labels[index]}</str>` : labels[index]);
      });
      return lines;
    }
    if (stage >= STAGE_STARTED) {
      return [
        "Kaqemeex asked me to help purify the druids'",
        "stone circle. I should speak to <col=800000>Sanfew</col>",
        "upstairs in the Taverley herb shop.",
      ];
    }
    return [
      "I can start this quest by speaking to",
      "<col=800000>Kaqemeex</col> at the stone circle north of",
      "<col=800000>Taverley</col>.",
      "",
      "There aren't any requirements for this quest.",
    ];
  }

  function grantReward(player) {
    player.getSkillManager().addExperiences(Skill.HERBLORE, 250);
  }

  /** One Small Favour asks Sanfew at stages 10, 11 and 30; leave him to its selector then. */
  function oneSmallFavourNeedsSanfew(player) {
    const osf = getRegisteredQuests().find((entry) => entry.key === "one_small_favour");
    if (!osf || !osf.isStarted(player) || osf.isComplete(player)) return false;
    const stage = osf.getStage(player);
    return stage === 10 || stage === 11 || stage === 30;
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (npcId === KAQEMEEX_NPC_ID) {
      if (stage >= STAGE_COMPLETE) return "after-druidic-ritual";
      if (stage >= STAGE_RETURN_TO_KAQEMEEX) return "finishing-up";
      if (stage >= STAGE_STARTED) return "starting-the-quest-talking-to-kaqemeex-again";
      return "starting-the-quest";
    }
    if (npcId === SANFEW_NPC_ID) {
      if (stage === STAGE_STARTED) {
        return "talking-to-sanfew";
      }
      if (stage === STAGE_GATHERING_MEATS) {
        return "gathering-the-ingredients";
      }
      // After the hand-in there is no Druidic-specific Sanfew variant; the
      // post-quest one is canonical once the player owns it back from other quests.
      if (stage >= STAGE_COMPLETE) return null;
      if (stage === STAGE_RETURN_TO_KAQEMEEX && !oneSmallFavourNeedsSanfew(player)) {
        return "after-druidic-ritual";
      }
      return null;
    }
    return null;
  }

  function answerCondition({ npcId, player, text }) {
    if (npcId !== SANFEW_NPC_ID) return null;
    const value = String(text).toLowerCase();
    if (value.includes("doesn't have all four meats")) return !hasAllMeats(player);
    if (value.includes("does have all four meats")) return hasAllMeats(player);
    if (value.includes("raw chicken")) return held(player, ItemIdentifiers.RAW_CHICKEN);
    if (value.includes("raw beef")) return held(player, ItemIdentifiers.RAW_BEEF);
    if (value.includes("raw rat meat")) return held(player, ItemIdentifiers.RAW_RAT_MEAT);
    if (value.includes("raw bear meat")) return held(player, ItemIdentifiers.RAW_BEAR_MEAT);
    return null;
  }

  function startQuest(player) {
    if (quest.getStage(player) >= STAGE_STARTED) return;
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, quest.name));
  }

  /**
   * Line events fire as the chain is built, so the stage changes go in the line's
   * own callbacks: `after` once the player continues past it, `before` as it shows.
   */
  function handleLine(request) {
    const { npcId, text, pages } = request;
    if (npcId === KAQEMEEX_NPC_ID && text === START_LINE && pages?.some((page) => page.page === PAGE)) {
      request.before = () => startQuest(request.player);
      return;
    }
    if (npcId !== SANFEW_NPC_ID) return;
    if (!pages?.some((page) => page.page === PAGE)) return;
    if (text === GATHERING_LINE) {
      request.after = () => {
        if (quest.getStage(request.player) === STAGE_STARTED) quest.setStage(request.player, STAGE_GATHERING_MEATS);
      };
      return;
    }
    if (text === HAND_IN_LINE) {
      request.before = () => {
        const player = request.player;
        if (quest.getStage(player) !== STAGE_GATHERING_MEATS || !hasAllMeats(player)) return;
        for (const itemId of ENCHANTED_MEAT_IDS) player.getInventory().deleteNumber(itemId, 1);
        quest.setStage(player, STAGE_RETURN_TO_KAQEMEEX);
      };
    }
  }

  /** Draw Sanfew's "Ok, I'll do that then." as live labels it. */
  function handleMenu(notice) {
    if (notice.npcId !== SANFEW_NPC_ID || !Array.isArray(notice.options)) return;
    if (!notice.options.some((option) => option?.text === WIKI_OK_OPTION)) return;
    notice.options = notice.options.map((option) => (option?.text === WIKI_OK_OPTION
      ? { ...option, text: LIVE_OK_OPTION }
      : option));
  }

  function handleAction({ player, npcId, stepId }) {
    if (npcId !== KAQEMEEX_NPC_ID || stepId !== COMPLETE_ACTION_ID) return;
    if (quest.getStage(player) >= STAGE_RETURN_TO_KAQEMEEX && !quest.isComplete(player)) {
      quest.complete(player);
    }
  }

  /**
   * Dipping a raw meat in the Cauldron of Thunder enchants it, instantly and
   * silently. The Wiki says the meats cannot be made outside the quest step and
   * gives no message for that; the engine's default refusal is used.
   */
  function handleItemOnCauldron(event) {
    if (event.objectId !== CAULDRON_OF_THUNDER_LOC_ID) return;
    const enchanted = RAW_TO_ENCHANTED.get(event.itemId);
    if (enchanted === undefined) return;
    if (quest.getStage(event.player) !== STAGE_GATHERING_MEATS) {
      event.player.sendMessage("Nothing interesting happens.");
      event.handled = true;
      return;
    }
    event.player.sendMessage(`You dip the ${MEAT_NAMES.get(event.itemId)} in the cauldron.`);
    event.player.getInventory().deleteNumber(event.itemId, 1);
    event.player.getInventory().adds(enchanted, 1);
    event.handled = true;
  }

  function handleLogin({ player }) {
    refreshQuestList(player);
  }

  quest = registerQuest(api, {
    key: "druidic_ritual",
    name: "Druidic Ritual",
    varpId: VARP_DRUIDIC_RITUAL,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 4,
    xpRewards: [{ skillId: Skill.HERBLORE.getIndex(), amount: 250, label: "Herblore" }],
    otherRewards: ["Access to the Herblore Skill"],
    rewardText: ["4 Quest Points", "Access to the Herblore Skill", "250 Herblore XP"],
    scrollItemId: SCROLL_ITEM_ID,
    scrollItemPosition: [78, 128],
    buildJournal,
    onReward: grantReward,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onItemOnObject(handleItemOnCauldron, { noted: false });
  api.onPlayerLogin(handleLogin);

  return { _test: { selectVariant, answerCondition, handleLine, handleMenu, handleItemOnCauldron, handleAction } };
};
