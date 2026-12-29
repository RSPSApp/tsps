/**
 * Vampyre Slayer.
 *
 * Words come from npc-dialogues.json. The "Vampyre Slayer" page mixes the quest
 * NPCs, so each branch is selected by the speaker's cache id:
 *   Morgan 3479, Dr Harlow 3480, Count Draynor 3481.
 *   stage 0     -> Morgan "starting-off" (hook starts quest)
 *   stage 1     -> Morgan "starting-off-talking-to-morgan-again", Harlow "dr-harlow"
 *   stage 2     -> Morgan "dr-harlow-returning-to-morgan" (until garlic held)
 *                  Harlow "dr-harlow-talking-to-him-again" (no beer given),
 *                  "dr-harlow-after-giving-the-beer", or
 *                  "...-after-getting-the-stake"
 *   complete    -> Morgan page "Morgan" first/subsequent; Harlow page "Dr Harlow", the
 *                  talk about the Count once, then generic
 *
 * Progress within stage 2 lives in the second quest varp 5662 (vampire_secondary),
 * as rsprox 105341 and 105381 set it.
 *
 * Count Draynor's coffin, fight, garlic and the crypt's candles are in
 * bosses/CountDraynor.plugin.js.
 */
module.exports = function registerVampyreSlayerQuest(api) {
  const { Skill, Animation, ItemIdentifiers, NpcIdentifiers, ObjectIdentifiers, ObjectManager, GameObject } = api.core;
  const { registerQuest, questStartMessage } = require("../QuestRuntime");
  const LocRevert = require("../../objects/LocRevert");

  // Rev 241 moved Morgan's and Harlow's names into NPC transforms: the world spawns the
  // nameless parents 3479/3480, and interactions resolve to these variants. Content is
  // handed the resolved id, so accept every variant.
  const MORGAN_NPC_IDS = new Set([
    NpcIdentifiers.MORGAN,
    NpcIdentifiers.MORGAN_2,
    NpcIdentifiers.MORGAN_3,
  ]);
  const HARLOW_NPC_IDS = new Set([NpcIdentifiers.DR_HARLOW, NpcIdentifiers.DR_HARLOW_2]);
  // COUNT_DRAYNOR_4 is the cache's "count_draynor_done", worn from the stake to his removal.
  const COUNT_NPC_IDS = new Set([NpcIdentifiers.COUNT_DRAYNOR, NpcIdentifiers.COUNT_DRAYNOR_4]);

  const VARP_VAMPYRE_SLAYER = 178;
  const STAGE_STARTED = 1;
  const STAGE_HARLOW = 2;
  const STAGE_COMPLETE = 3;

  // Cache varbits of vampire_secondary (5662).
  const VARBIT_MORGAN_EXTRA_DIALOGUE = 15608;
  const VARBIT_HARLOW_GIVEN_BEER = 15609;
  const VARBIT_HARLOW_GIVEN_STAKE = 15610;
  const VARBIT_MORGAN_POSTQUEST_DIALOGUE = 15611;

  const STAKE_ITEM_ID = ItemIdentifiers.STAKE;
  const GARLIC_ITEM_ID = ItemIdentifiers.GARLIC;
  const BEER_ITEM_ID = ItemIdentifiers.BEER;
  const HAMMER_ITEM_ID = ItemIdentifiers.HAMMER;

  /** Morgan's garlic cupboard, closed and open; the cache places it nowhere else. */
  const GARLIC_CUPBOARD_IDS = [ObjectIdentifiers.CUPBOARD_18, ObjectIdentifiers.CUPBOARD_19];
  // rsprox 105381: Open says its message, animates a tick later and swaps the loc the tick after.
  const CUPBOARD_OPEN_ANIMATION = 536;
  const CUPBOARD_OPEN_SOUND = 58;
  const GARLIC_SEARCH_SOUND = 2582;
  const FIRST_CLOVE_MESSAGE = "The cupboard contains garlic. You take a clove.";
  const NEXT_CLOVE_MESSAGE = "You take a clove of garlic from the cupboard.";
  const NEXT_CLOVE_MESSAGE_AFTER_QUEST = "You take a clove of garlic.";

  const MORGAN_GREET_ATTR = "vampyre-slayer:morgan-greeted";
  const HARLOW_GREET_ATTR = "vampyre-slayer:harlow-greeted";
  const MORGAN_LEGENDS_ATTRIBUTE = "vampyre-slayer:legends-heard";
  const BEER_GIVEN_ATTRIBUTE = "vampyre-slayer:beer-given";
  const STAKE_RECEIVED_ATTRIBUTE = "vampyre-slayer:stake-received";

  const QUEST_START_HOOK = "quest:vampyre-slayer:start";
  /** "You give a beer to Dr Harlow." on page "Vampyre Slayer". */
  const HARLOW_BEER_MESSAGE_ID = "BokFvm";
  /** "Dr Harlow hands you a stake." (both the beer and lost-stake branches). */
  const HARLOW_STAKE_MESSAGE_IDS = new Set(["jJK9QV", "Za1uIb"]);
  const AFTER_BEER_VARIANT = "dr-harlow-after-giving-the-beer";
  const USE_BEER_VARIANT = "dr-harlow-using-a-beer-on-him";
  const LAST_LEGENDS_LINE = "Even if the people here don't realise it, we will never be at peace until we know he's dead!";

  const REGENERATE_HITPOINTS = 20;
  const HEAL_HITSPLAT = 6;
  // rsprox 105381, 105341, counted from the last hit: the hammering and the Count's "done" form
  // a tick later, his death animation and sound the tick after, completion on the fifth tick.
  const STAKE_ANIMATION = 806;
  const COUNT_DEATH_SOUND = 882;
  const STAKE_MESSAGE = "<col=ff3045>You hammer the stake into the vampyre's chest!";
  /** Counts whose killing blow already has its stake. */
  const stakedCounts = new WeakSet();

  let quest;

  function later(ticks, action) {
    const { TaskManager, CountdownTask } = api.core;
    TaskManager.submit(new CountdownTask(null, ticks, action));
  }

  const hasItem = (player, itemId) => player.getInventory().getAmount(itemId) > 0;
  const flag = (player, attribute) => player.getAttribute(attribute) === true;

  const ownsStake = (player) => hasItem(player, STAKE_ITEM_ID) ||
    (player.getBanks?.() ?? []).some((bank) => bank?.getAmount?.(STAKE_ITEM_ID) > 0);

  // The journal as live sends it, line breaks and colour tags included (rsprox 105381). Only
  // the lost-stake lines are wrapped by hand, from the Wiki journal.
  const NAVY = "<col=000080>";
  const RED = "<col=800000>";
  const MORGAN_LINES = [
    `${NAVY}I spoke to ${RED}Morgan${NAVY} at his home in ${RED}Draynor Village${NAVY}. He told me`,
    `${NAVY}about ${RED}Count Draynor${NAVY}, a vampyre living in ${RED}Draynor Manor${NAVY} north`,
    `${NAVY}of the village. At his request, I agreed to try and kill ${RED}Count`,
    `${RED}Draynor${NAVY}. ${RED}Morgan${NAVY} suggested I begin by seeking out ${RED}Dr Harlow${NAVY},`,
    `${NAVY}a retired vampyre hunter, at the ${RED}Blue Moon Inn${NAVY} in ${RED}Varrock${NAVY}.`,
  ];
  const FOUND_HARLOW = `${NAVY}I travelled to the ${RED}Blue Moon Inn${NAVY} in ${RED}Varrock${NAVY} and found ${RED}Dr`;
  const NEEDS_BEER_LINES = [
    FOUND_HARLOW,
    `${RED}Harlow${NAVY}. However, he doesn't seem willing to talk to me unless I`,
    `${NAVY}buy him a ${RED}Beer${NAVY} first.`,
  ];
  const GAVE_BEER_LINES = [
    FOUND_HARLOW,
    `${RED}Harlow${NAVY}. I should see what he can tell me about killing`,
    `${NAVY}vampyres.`,
  ];
  const STAKE_LINES = [
    FOUND_HARLOW,
    `${RED}Harlow${NAVY}. He told me that vampyres are hard to kill due to their`,
    `${NAVY}ability to regenerate. However, he gave me a ${RED}Stake${NAVY} and told`,
    `${NAVY}me I could use it to prevent the regeneration. I'll now need to`,
    `${NAVY}head to ${RED}Draynor Manor${NAVY}, find ${RED}Count Draynor${NAVY} and kill him. I`,
  ];
  const WITH_STAKE_LINES = [
    `${NAVY}should make sure to take the ${RED}Stake${NAVY} with me, along with a`,
    `${NAVY}${RED}Hammer${NAVY}. Most ${RED}General Stores${NAVY} should stock a ${RED}Hammer${NAVY}. ${RED}Dr`,
    `${RED}Harlow${NAVY} also suggested I carry some ${RED}Garlic${NAVY} on me. ${RED}Morgan${NAVY}`,
    `${NAVY}might have some.`,
  ];
  const LOST_STAKE_LINES = [
    `${NAVY}should make sure to take the ${RED}Stake${NAVY} with me. If I lose it, I'll`,
    `${NAVY}need to ask ${RED}Dr Harlow${NAVY} for another. I'll also need a ${RED}Hammer${NAVY}.`,
    `${NAVY}Most ${RED}General Stores${NAVY} should stock one. ${RED}Dr Harlow${NAVY} also`,
    `${NAVY}suggested I carry some ${RED}Garlic${NAVY} on me. ${RED}Morgan${NAVY} might have some.`,
  ];
  const HUNT_LINES = [
    "I travelled to the Blue Moon Inn in Varrock and found Dr",
    "Harlow. He told me that vampyres are hard to kill due to their",
    "ability to regenerate. However, he gave me a Stake and told",
    "me I could use it to prevent the regeneration.",
    "I entered Draynor Manor and found Count Draynor in the",
    "basement. However, I was able to use the Stake that Dr Harlow",
    "gave me to kill him for good.",
  ];

  const struck = (lines) => lines.map((line) => `<str>${line.replace(/<[^>]*>/g, "")}`);
  const beerGiven = (player, stage) => stage >= STAGE_COMPLETE ||
    flag(player, BEER_GIVEN_ATTRIBUTE) || flag(player, STAKE_RECEIVED_ATTRIBUTE);

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [...struck(MORGAN_LINES), ...struck(HUNT_LINES), "", "<col=ff0000>QUEST COMPLETE!"];
    }
    if (stage >= STAGE_HARLOW) {
      let harlow = beerGiven(player, stage) ? GAVE_BEER_LINES : NEEDS_BEER_LINES;
      if (flag(player, STAKE_RECEIVED_ATTRIBUTE)) {
        harlow = [...STAKE_LINES, ...(ownsStake(player) ? WITH_STAKE_LINES : LOST_STAKE_LINES)];
      }
      return [...struck(MORGAN_LINES), ...harlow];
    }
    if (stage >= STAGE_STARTED) return MORGAN_LINES;
    return [
      `${NAVY}I can start this quest by talking to ${RED}Morgan${NAVY} at his home in`,
      `${RED}Draynor Village${NAVY}.`,
    ];
  }

  /** vampire_secondary's quest bits, from what is saved on the player. */
  function syncVarbits(player) {
    const stage = quest.getStage(player);
    const packet = player.getPacketSender();
    const bit = (varbit, set) => packet.sendVarbit?.(varbit, set ? 1 : 0);
    bit(VARBIT_MORGAN_EXTRA_DIALOGUE, flag(player, MORGAN_LEGENDS_ATTRIBUTE));
    bit(VARBIT_HARLOW_GIVEN_BEER, beerGiven(player, stage));
    bit(VARBIT_HARLOW_GIVEN_STAKE, stage >= STAGE_COMPLETE || flag(player, STAKE_RECEIVED_ATTRIBUTE));
    // Morgan's multi-npc shows his relieved form (16275) once he has been told.
    bit(VARBIT_MORGAN_POSTQUEST_DIALOGUE, flag(player, MORGAN_GREET_ATTR));
  }

  function remember(player, attribute) {
    if (flag(player, attribute)) return;
    player.setAttribute(attribute, true);
    syncVarbits(player);
  }

  function restoreVarbits({ player }) {
    syncVarbits(player);
  }

  function reward(player) {
    player.getSkillManager().addExperiences(Skill.ATTACK, 4825);
  }

  /** His own page: after The Blood Moon Rises he has moved to Myreque's Rest in Burgh de Rott and says why. */
  function harlowStandard(player) {
    const request = { player, key: "the_blood_moon_rises", complete: null };
    api.emitCustomEvent("quest:is-complete", request);
    const moved = request.complete === true;
    return { page: "Dr Harlow", variant: moved ? "standard-dialogue-after-the-blood-moon-rises" : "standard-dialogue" };
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);

    if (MORGAN_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_COMPLETE) {
        const greeted = flag(player, MORGAN_GREET_ATTR);
        if (!greeted) remember(player, MORGAN_GREET_ATTR);
        return {
          page: "Morgan",
          variant: greeted
            ? "after-vampyre-slayer-subsequent-times"
            : "after-vampyre-slayer-first-time",
        };
      }
      if (stage >= STAGE_HARLOW && !hasItem(player, GARLIC_ITEM_ID)) {
        return { page: "Vampyre Slayer", variant: "dr-harlow-returning-to-morgan" };
      }
      if (stage >= STAGE_STARTED) {
        return { page: "Vampyre Slayer", variant: "starting-off-talking-to-morgan-again" };
      }
      return { page: "Vampyre Slayer", variant: "starting-off" };
    }

    if (HARLOW_NPC_IDS.has(npcId)) {
      if (stage >= STAGE_COMPLETE) {
        // His talk about the Count plays once, in Varrock (Transcript:Dr Harlow 15432423).
        const talk = harlowStandard(player);
        if (talk.variant !== "standard-dialogue" || flag(player, HARLOW_GREET_ATTR)) return talk;
        remember(player, HARLOW_GREET_ATTR);
        return { page: "Dr Harlow", variant: "single-time-dialogue-after-vampyre-slayer" };
      }
      if (stage >= STAGE_HARLOW) {
        if (ownsStake(player)) remember(player, STAKE_RECEIVED_ATTRIBUTE);
        let variant = beerGiven(player, stage) ? AFTER_BEER_VARIANT : "dr-harlow-talking-to-him-again";
        if (flag(player, STAKE_RECEIVED_ATTRIBUTE)) {
          variant = "dr-harlow-talking-to-dr-harlow-after-getting-the-stake";
        }
        return { page: "Vampyre Slayer", variant };
      }
      if (stage >= STAGE_STARTED) {
        return {
          page: "Vampyre Slayer",
          variant: "dr-harlow",
        };
      }
      return harlowStandard(player);
    }

    return null;
  }

  function answerCondition({ npcId, player, text }) {
    if (!MORGAN_NPC_IDS.has(npcId) && !HARLOW_NPC_IDS.has(npcId)) return null;
    const value = String(text).toLowerCase();
    // The start menu shows this as a box (warnBeforeStart), so the transcript's line is skipped.
    if (value.includes("combat level less than 20")) return false;
    if (value.includes("lost the stake")) return !ownsStake(player);
    if (value.includes("has the stake")) return ownsStake(player);
    if (value.includes("does not have a beer")) return !hasItem(player, BEER_ITEM_ID);
    if (value.includes("has a beer")) return hasItem(player, BEER_ITEM_ID);
    return null;
  }

  function handleStartHook({ player, npcId, hook }) {
    if (!MORGAN_NPC_IDS.has(npcId) || hook !== QUEST_START_HOOK) return;
    if (quest.getStage(player) >= STAGE_STARTED) return;
    quest.setStage(player, STAGE_STARTED);
    player.sendMessage(questStartMessage(player, "Vampyre Slayer"));
  }

  /** rsprox 1718: below combat 20 a blocking box comes before "Start the Vampyre Slayer quest?". */
  function warnBeforeStart(event) {
    if (String(event.prompt).includes("Start the Vampyre Slayer quest") &&
        (event.player.getSkillManager().getCombatLevel?.() ?? 20) < 20) {
      event.warning = "Before starting this quest, be aware that your combat level is lower than the recommended level of 20.";
    }
  }

  function handleDialogueAction(event) {
    if (!HARLOW_NPC_IDS.has(event.npcId)) return;
    const { player, stepId } = event;

    if (stepId === HARLOW_BEER_MESSAGE_ID) {
      if (!hasItem(player, BEER_ITEM_ID) || quest.getStage(player) !== STAGE_HARLOW) {
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().deleteNumber(BEER_ITEM_ID, 1);
      remember(player, BEER_GIVEN_ATTRIBUTE);
      event.box = { items: [BEER_ITEM_ID] };
      return;
    }

    if (HARLOW_STAKE_MESSAGE_IDS.has(stepId)) {
      if (ownsStake(player) || quest.getStage(player) !== STAGE_HARLOW) { event.handled = true; return; }
      if (player.getInventory().isFull()) {
        player.sendMessage("You need a free inventory slot for the stake.");
        event.handled = true;
        event.end = true;
        return;
      }
      player.getInventory().adds(STAKE_ITEM_ID, 1);
      remember(player, STAKE_RECEIVED_ATTRIBUTE);
      event.box = { items: [STAKE_ITEM_ID] };
    }
  }

  function handleDialogueLine(event) {
    const { player, npcId, text } = event;
    if (MORGAN_NPC_IDS.has(npcId) && text === LAST_LEGENDS_LINE) remember(player, MORGAN_LEGENDS_ATTRIBUTE);
    if (!HARLOW_NPC_IDS.has(npcId) || quest.getStage(player) !== STAGE_STARTED) return;
    if (text === "Huh? No, I don't think ssho. Now, buy ush a beer.") {
      event.after = () => quest.setStage(player, STAGE_HARLOW);
    }
  }

  /** rsprox 105341: a beer used on Dr Harlow once he has asked for one is handed straight over. */
  function useBeerOnHarlow(event) {
    const { player, npcId, itemId, target } = event;
    if (itemId !== BEER_ITEM_ID || !HARLOW_NPC_IDS.has(npcId)) return;
    if (quest.getStage(player) !== STAGE_HARLOW || beerGiven(player, STAGE_HARLOW)) return;
    api.emitCustomEvent("npc-dialogue:start", {
      player, npc: target, npcId, variant: { page: "Vampyre Slayer", variant: USE_BEER_VARIANT }, exact: true,
    });
    event.handled = true;
  }

  function itemBox(player, itemId, text) {
    const { DialogueChainBuilder, ItemStatementDialogue, EndDialogue } = api.core;
    player.getDialogueManager().startDialogues(
      new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId, text)).add(new EndDialogue(1)));
  }

  /** Open and Close each last 299 ticks, then the map's cupboard is back (rsprox 3202 t15159-15458). */
  function swapCupboard(object, id) {
    const next = new GameObject(id, object.getLocation().clone(), object.getType(), object.getFace(), object.getPrivateArea());
    ObjectManager.deregister(object, true);
    ObjectManager.register(next, true);
    LocRevert.swapped(api.core, object, next);
  }

  function openCupboard(player, object) {
    player.sendMessage("You open the cupboard.");
    later(1, () => {
      player.performAnimation(new Animation(CUPBOARD_OPEN_ANIMATION));
      player.getPacketSender().sendSoundEffect(CUPBOARD_OPEN_SOUND, 1, 0, 0);
    });
    later(2, () => swapCupboard(object, ObjectIdentifiers.CUPBOARD_19));
  }

  function searchCupboard(player) {
    if (player.getInventory().isFull()) {
      // rsprox 3202 t15295: mesbox 229, no game message of its own.
      const { DialogueChainBuilder, StatementDialogue, EndDialogue } = api.core;
      player.getDialogueManager().startDialogues(new DialogueChainBuilder()
        .add(new StatementDialogue(0, "The cupboard contains garlic, but you don't<br>have room to hold it at the moment."))
        .add(new EndDialogue(1)));
      return;
    }
    // The two recordings are from different quest states, so live differs by stage:
    // in-quest (rsprox 105381, a fresh-account playthrough recorded after the 2026-06-30
    // rewrite) the clove comes in an item box with synth 2582; after the quest (rsprox
    // 3202, rev 232, 2025-08-28, its player post-quest at varp 178 = 3) it is a game
    // message with no box and no sound (t14960/t14962). Not yet started follows the
    // post-quest form (ours: no recording of stage 0 searching).
    const inQuest = quest.getStage(player) === STAGE_STARTED || quest.getStage(player) === STAGE_HARLOW;
    const first = !hasItem(player, GARLIC_ITEM_ID);
    player.getInventory().adds(GARLIC_ITEM_ID, 1);
    if (inQuest) {
      player.getPacketSender().sendSoundEffect(GARLIC_SEARCH_SOUND, 1, 0, 0);
      itemBox(player, GARLIC_ITEM_ID, first ? FIRST_CLOVE_MESSAGE : NEXT_CLOVE_MESSAGE);
    } else {
      player.sendMessage(first ? FIRST_CLOVE_MESSAGE : NEXT_CLOVE_MESSAGE_AFTER_QUEST);
    }
  }

  function useGarlicCupboard(event) {
    if (!GARLIC_CUPBOARD_IDS.includes(event.objectId)) return false;
    const { object, player } = event;
    const action = object.getDefinition().getInteractions()[event.clickType - 1];
    if (action === "Search") searchCupboard(player);
    else if (action === "Open") openCupboard(player, object);
    else if (action === "Close") swapCupboard(object, ObjectIdentifiers.CUPBOARD_18);
    event.handled = true;
    return true;
  }

  function finishWithStake(npc, killer) {
    if (npc.isRegistered?.() === false || killer.isRegistered?.() === false) return;
    killer.sendMessage(STAKE_MESSAGE);
    killer.performAnimation(new Animation(STAKE_ANIMATION));
    npc.setNpcTransformationId(NpcIdentifiers.COUNT_DRAYNOR_4);
    npc.appendDeath();
    later(1, () => killer.getPacketSender().sendSoundEffect(COUNT_DEATH_SOUND, 1, 0, 0));
  }

  // Without a stake (or a hammer to drive it in) the vampyre regenerates. With both, his death
  // waits a tick for the hammering.
  function handleNpcBeforeDeath(event) {
    const npc = event.npc;
    if (!COUNT_NPC_IDS.has(npc?.getId?.()) || stakedCounts.has(npc)) return;
    const killer = npc.getCombat?.().getKiller?.(false);
    if (!killer || typeof killer.getInventory !== "function") return;
    const stage = quest.getStage(killer);
    if (stage < STAGE_STARTED || stage >= STAGE_COMPLETE) return;
    const hasStake = hasItem(killer, STAKE_ITEM_ID);
    event.preventDeath = true;
    if (hasStake && hasItem(killer, HAMMER_ITEM_ID)) {
      stakedCounts.add(npc);
      later(1, () => finishWithStake(npc, killer));
      return;
    }
    if (hasStake) killer.sendMessage("<col=ff3045>You're unable to push the stake far enough in!");
    killer.sendMessage("<col=ff3045>The vampyre seems to regenerate!");
    // rsprox 1710 (125231): a heal hitsplat of 20, not a full heal.
    const healed = Math.min(REGENERATE_HITPOINTS, npc.getMaxHitpoints?.() ?? npc.getDefinition().getHitpoints());
    npc.setHitpoints(healed);
    npc.showHitsplat?.(healed, { mine: HEAL_HITSPLAT, others: HEAL_HITSPLAT });
  }

  function completeQuest(killer) {
    const stage = quest.getStage(killer);
    if (stage < STAGE_STARTED || stage >= STAGE_COMPLETE) return;
    if (hasItem(killer, STAKE_ITEM_ID)) killer.getInventory().deleteNumber(STAKE_ITEM_ID, 1);
    quest.complete(killer);
    syncVarbits(killer);
  }

  // The staked Count's death frees the village a tick after he is gone.
  function handleNpcDeath({ killer, npc }) {
    if (!npc || !stakedCounts.has(npc)) return;
    if (!killer || typeof killer.getInventory !== "function") return;
    later(1, () => completeQuest(killer));
  }

  quest = registerQuest(api, {
    key: "vampyre_slayer",
    name: "Vampyre Slayer",
    varpId: VARP_VAMPYRE_SLAYER,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 3,
    xpRewards: [{ skillId: Skill.ATTACK.getIndex(), amount: 4825, label: "Attack" }],
    scrollItemId: STAKE_ITEM_ID,
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128],
    journalAsSent: true,
    buildJournal,
    onReward: reward,
  });
  api.persistAttribute(MORGAN_GREET_ATTR, false);
  api.persistAttribute(HARLOW_GREET_ATTR, false);
  api.persistAttribute(MORGAN_LEGENDS_ATTRIBUTE, false);
  api.persistAttribute(BEER_GIVEN_ATTRIBUTE, false);
  api.persistAttribute(STAKE_RECEIVED_ATTRIBUTE, false);

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:menu", warnBeforeStart);
  api.onCustomEvent("npc-dialogue:action", handleDialogueAction);
  api.onCustomEvent("npc-dialogue:line", handleDialogueLine);
  api.onPlayerLogin(restoreVarbits);
  api.onCustomEvent("player:bootstrap-complete", restoreVarbits);
  api.onItemOnNpc(useBeerOnHarlow);
  api.onObjectInteraction(useGarlicCupboard);
  api.onNpcBeforeDeath(handleNpcBeforeDeath);
  api.onNpcDeath(handleNpcDeath);
};
