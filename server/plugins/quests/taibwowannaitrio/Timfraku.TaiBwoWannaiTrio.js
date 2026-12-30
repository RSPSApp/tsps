/**
 * Timfraku: the start, the "welcome back" talks and the reward, as RSProx captures local 1001562
 * (revision 241, ticks 5471-5561 and 8073-8105), 75 (revision 227, ticks 3068-3106 and 5043-5066) and
 * JunglePotion (revision 242.1, ticks 534-575 and 1429-1469) play him:
 * - tbwt_main 0 -> 1 as the player continues past "Well then <title>, you would do better to...". Until
 *   Jungle Potion is complete (the transcript's condition; the captures show it before, JunglePotion t544, and
 *   at varp 175 13) the menu after it is only "Why should I leave?" and "Right, I'm going then.", and the next
 *   talk is "You again! Only a fool would ignore my instructions.". A met player opens with "Trufitus sent me.".
 * - "Timfraku appears to concentrate very deeply." as "Then it must be true." is continued; the chatbox
 *   closes and "I cannot thank you enough..." follows 4 ticks later.
 * - 1 -> 2 as the start prompt opens; 2 -> 3 and the start message on "Yes.". A refused start replays the
 *   prompt behind "Are you ready to help me?".
 * - The reward: 4 -> 5 and the 2,000 coins at "Timfraku hands you a big stack of gold coins." (an item box
 *   of coins_1000), 5 -> 6 with the completion as it is continued. Once the scroll is closed: "You should go
 *   and see my sons..." and the village menu.
 */
module.exports = function attachTimfraku(api, t) {
  const { STAGE, NPC, ITEM, KEY } = t;
  const { questStartMessage, afterCompletionScroll } = require("../QuestRuntime");
  const { aboard } = require("../../world/Landing");

  const TRIBAL_MASKS = new Set([6335, 6337, 6339]);
  const START_HOOK = "quest:tai-bwo-wannai-trio:start";
  const START_PROMPT = "Start the Tai Bwo Wannai Trio quest?";
  const NEWS_OPTION = "Trufitus sent me.";
  const JUNGLE_POTION_CONDITIONS = new Set(["vLy_sA", "eM-kRy"]); // "Trufitus sent me." / "Ask about Village."
  const TITLE_CONDITIONS = new Map([
    ["PXhiff", 0], ["LXM1RA", 1], ["Vp-0SW", 2], ["OdM3bk", 3], // "Welcome back, <title>."
    ["BHbgk3", 0], ["Qp2RwD", 1], ["GBsa41", 2], ["EmmfT_", 3], // "<Title>, please accept my eternal gratitude!"
  ]);
  /** Tai Bwo Wannai Cleanup's progress isn't this quest's: its villager question answers "not been doing". */
  const CLEANUP_IDLE = new Set(["0vRZC4", "zn1npS", "fFb-gR"]);
  const CLEANUP_DONE = new Set(["xNYAnZ", "rR-Pf3", "z6UDqv"]);
  const VILLAGE_MENU_ACTION = "NtsPyC"; // "Shows previous village questions."
  const SONS_MENU_ACTIONS = new Set(["m_7AEH", "lSMZb3", "JjaeFj"]); // "Shows initial brother queries"
  const SAME_MENU = { type: "jump", reference: "same" };
  const REFUSED_PROMPT_ACTION = "8xLhN9"; // "Shows quest start confirmation"
  const COIN_BOXES = new Set(["kQApU7", "GjYkNQ", "a_818f", "eFbd8R"]);
  const COIN_ACTIONS = new Set(["wbjEas", "ETkhWv", "DplpFj", "NortHx"]);
  const COMPLETE_MESSAGE = "SUa3hN";
  const CONCENTRATE_MESSAGE = "dgX3n1";
  const SENT_AWAY = /^Well then \w+, you would do better to/;
  const TITLES = [/roving adventurer/i, /travelling explorer/i, /wandering wayfarer/i, /nobody/i];
  /** The same four in his "Ah, [adventurer/wayfarer/Nobody], welcome back to Tai Bwo Wannai." after the quest. */
  const TITLE_GAP = "[adventurer/wayfarer/Nobody]";
  const TITLE_NAMES = ["adventurer", "explorer", "wayfarer", "Nobody"];
  /**
   * The transcript's "Roving adventurer, please accept my eternal gratitude!": live says only "Adventurer," (RSProx
   * 911547 tick 8077, 923991 tick 3158) and "Wayfarer," (971032 tick 22285). "Explorer," is on no recording: ours, as the others.
   */
  const THANKS = /^(?:Roving|Travelling|Wandering) (\w)(?=\w+, please accept my eternal gratitude!)/;
  /**
   * The same in his welcome while the quest runs: the transcript has "Welcome back, roving adventurer."; live says "Welcome back,
   * adventurer." (Leagues recordings 910220 and 1102; the first word is dropped for every title, "Nobody" has none).
   */
  const WELCOME = /^(Welcome back, )(?:roving|travelling|wandering) (?=\w+\.$)/;

  const VARIANT = {
    MASKED: "if-the-player-is-wearing-a-tribal-mask",
    START: "starting-off-talking-to-timfraku",
    AGAIN: "starting-off-talking-to-timfraku-again-before-jungle-potion",
    REFUSED: "starting-off-if-the-player-refused-to-start-the-quest-and-talks-to-timfraku-again",
    STARTED: "starting-off-talking-to-timfraku-after-starting-the-quest",
    REWARD: "making-the-burnt-marinated-jogre-bones-talking-to-timfraku-after-getting-all-three-sons-home",
    AFTER: "after-tai-bwo-wannai-trio",
  };

  /** A worn broodoo tribal mask (Wiki: Transcript:Timfraku). */
  const masked = (player) => TRIBAL_MASKS.has(player.getEquipment().getItems()[api.core.Equipment.HEAD_SLOT]?.getId());

  function variant({ player, npcId }) {
    if (npcId !== NPC.TIMFRAKU) return null;
    if (masked(player)) return VARIANT.MASKED;
    const stage = t.stage(player);
    if (stage >= STAGE.COMPLETE) return VARIANT.AFTER;
    if (stage >= STAGE.BROTHERS_DONE) return VARIANT.REWARD;
    if (stage >= STAGE.STARTED) return VARIANT.STARTED;
    if (stage === STAGE.PROMPTED) return VARIANT.REFUSED;
    if (stage === STAGE.MET && !t.junglePotionDone(player)) return VARIANT.AGAIN;
    return VARIANT.START;
  }

  /** Talk-to for a met player with the news: straight into "Trufitus sent me." (JunglePotion tick 1429). */
  function talk({ player, npc }) {
    if (masked(player) || t.stage(player) !== STAGE.MET || !t.junglePotionDone(player)) return false;
    const news = t.findStep((step) => step?.text === NEWS_OPTION && Array.isArray(step.steps));
    if (!news) return false;
    return t.play(player, NPC.TIMFRAKU, VARIANT.START, () => news.steps, npc);
  }

  function condition({ player, stepId }) {
    if (JUNGLE_POTION_CONDITIONS.has(stepId)) return t.junglePotionDone(player);
    if (TITLE_CONDITIONS.has(stepId)) return t.state(player, KEY.TITLE) === TITLE_CONDITIONS.get(stepId);
    if (CLEANUP_IDLE.has(stepId)) return true;
    if (CLEANUP_DONE.has(stepId)) return false;
    return null;
  }

  function choice({ player, npcId, option }) {
    if (npcId !== NPC.TIMFRAKU || t.stage(player) > STAGE.NOT_STARTED) return;
    const title = TITLES.findIndex((pattern) => pattern.test(String(option)));
    if (title >= 0) t.setState(player, KEY.TITLE, title);
  }

  function line(event) {
    const { player, npcId, text } = event;
    if (npcId !== NPC.TIMFRAKU) return;
    if (String(text).includes(TITLE_GAP)) event.text = String(text).replace(TITLE_GAP, TITLE_NAMES[t.state(player, KEY.TITLE)] ?? TITLE_NAMES[0]);
    if (!t.isPage(event)) return;
    event.text = String(event.text).replace(THANKS, (_, first) => first.toUpperCase()).replace(WELCOME, "$1");
    if (t.stage(player) !== STAGE.NOT_STARTED || !SENT_AWAY.test(String(text))) return;
    event.after = () => {
      if (t.stage(player) === STAGE.NOT_STARTED) t.quest.setStage(player, STAGE.MET);
    };
  }

  /** The start prompt opening is 1 -> 2 (local 1001562 tick 5544, JunglePotion 1458). */
  function menu({ player, npcId, prompt }) {
    if (npcId !== NPC.TIMFRAKU || prompt !== START_PROMPT) return;
    if (t.stage(player) === STAGE.MET) t.quest.setStage(player, STAGE.PROMPTED);
  }

  function start({ player, npcId, hook }) {
    if (npcId !== NPC.TIMFRAKU || hook !== START_HOOK) return;
    if (t.stage(player) >= STAGE.STARTED || !t.junglePotionDone(player)) return;
    t.quest.setStage(player, STAGE.STARTED);
    // Before "Ok, I'll do it." (local 1001562 tick 5547).
    player.sendMessage(questStartMessage(player, t.PAGE));
  }

  /** The village menu asked from the talk about his sons: its answers' "initial options" are its own, not that talk's. */
  function comingBack(step) {
    if (step?.type === "jump" && step.reference === "initial") return SAME_MENU;
    const copy = { ...step };
    if (step?.steps) copy.steps = step.steps.map(comingBack);
    if (step?.options) copy.options = step.options.map(comingBack);
    return copy;
  }

  function action(event) {
    const { player, stepId } = event;
    if (!player || !stepId) return;
    if (stepId === REFUSED_PROMPT_ACTION) {
      // The first talk's own prompt, Yes and No as there (JunglePotion ticks 1462-1469).
      const prompt = t.findStep((step) => step?.type === "choice" && step.prompt === START_PROMPT);
      if (!prompt) return;
      event.handled = true;
      event.steps = [prompt];
      return;
    }
    if (stepId === VILLAGE_MENU_ACTION) {
      const village = t.findStep((step) => step?.type === "choice" && step.options?.some((option) => option?.text === "What do you do here?"));
      if (!village) return;
      event.handled = true;
      event.steps = [comingBack(village)];
      return;
    }
    if (SONS_MENU_ACTIONS.has(stepId)) {
      event.handled = true;
      event.steps = [SAME_MENU];
      return;
    }
    if (stepId === CONCENTRATE_MESSAGE) {
      event.handled = true; // sent by the pause after "Then it must be true."
      return;
    }
    if (COIN_BOXES.has(stepId)) {
      if (t.stage(player) < STAGE.BROTHERS_DONE || t.quest.isComplete(player)) return;
      if (t.stage(player) < STAGE.REWARDED) {
        t.setState(player, KEY.REWARD_PENDING, 1);
        t.quest.setStage(player, STAGE.REWARDED);
        t.give(player, ITEM.COINS, 2000);
      }
      event.box = { items: [ITEM.COINS_STACK] };
      event.after = () => {
        if (!t.quest.isComplete(player)) t.quest.complete(player);
        t.setState(player, KEY.REWARD_PENDING, 0);
      };
      return;
    }
    if (COIN_ACTIONS.has(stepId)) {
      // The coins came with the box; the rest of the talk waits for the completion scroll.
      event.handled = true;
      event.end = true;
      afterScroll(player, event.npc);
      return;
    }
    if (stepId === COMPLETE_MESSAGE) {
      event.handled = true;
      event.end = true;
    }
  }

  /**
   * As the player closes the completion scroll (its button, the rating's or Escape): "You should go and see my sons..." and
   * the village menu (tick 8103), for one still standing there. One who walks off, teleports, dies or opens something else
   * instead has left the talk.
   */
  function afterScroll(player, npc) {
    const stillThere = aboard(player);
    afterCompletionScroll(player, () => {
      // Another dialogue, or a box or a menu on its own, may have come as the scroll closed: it keeps the chat.
      if (player.getDialogueManager().isActive() || player.getPacketSender().getChatboxGroupId() >= 0) return;
      if (stillThere() && !t.leaving(player)) t.play(player, NPC.TIMFRAKU, VARIANT.REWARD, rewardTail, npc);
    });
  }

  function rewardTail(steps) {
    const menuAt = steps.findIndex((step) => step?.type === "choice");
    return steps.slice(menuAt + 1).filter((step) => step?.id !== COMPLETE_MESSAGE);
  }

  t.pauseAfter("Timfraku", "Then it must be true.", 4, ({ player }) => {
    player.sendMessage("Timfraku appears to concentrate very deeply.");
  });

  api.onNpcDialogueVariant(variant);
  api.onNpcDialogueCondition(condition);
  api.onNpcInteraction("Timfraku", { "Talk-to": t.talkTo(variant, talk) });
  t.onTalk("npc-dialogue:choice", choice);
  t.onTalk("npc-dialogue:line", line);
  t.onTalk("npc-dialogue:menu", menu);
  t.onTalk("npc-dialogue:hook", start);
  t.onTalk("npc-dialogue:action", action);
  return { VARIANT };
};
