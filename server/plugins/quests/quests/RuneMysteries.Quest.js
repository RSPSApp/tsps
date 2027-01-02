/**
 * Rune Mysteries.
 *
 * Words come from data/definitions/npc-dialogues.json (page "Rune Mysteries",
 * plus the "Archmage Sedridor" and "Aubury" general pages):
 *   Duke, not started    -> "Rune Mysteries" / "starting-off-talking-to-duke-horacio"
 *   Duke, in progress    -> "Rune Mysteries" / "...-talking-to-duke-horacio-again"
 *   Sedridor, not started-> "Archmage Sedridor" / "standard-dialogue-before-rune-mysteries"
 *   Sedridor, finished   -> "Archmage Sedridor" / "standard-dialogue-after-rune-mysteries"
 *   talisman delivery    -> "Rune Mysteries" / the "delivering-the-talisman-..." variants
 *   package delivery     -> "Rune Mysteries" / the "delivering-the-research-package-..." variants
 *   notes delivery       -> "Rune Mysteries" / "delivering-the-research-notes-talking-to-sedridor"
 *
 * The plugin supplies the variant selector, the condition answers, the start
 * hook, the item hand-ins/recoveries and the quest completion. The Rune Essence
 * teleport is the Runecrafting plugin's.
 *
 * Behaviour follows rsprox captures 105488 and 105577 (whole rev 241 runs),
 * 105338 (rev 240, the "not interested" branch and the post-quest menus) and
 * 105335 (rev 240, the start).
 */
const RUNECRAFT_EXPERIENCE = 500;

function grantRunecraftExperience(api, player, _quest, options = {}) {
  if (options.experience === false) return;
  player.getSkillManager().addExperiences(api.core.Skill.RUNECRAFTING, RUNECRAFT_EXPERIENCE);
}

module.exports = function registerRuneMysteriesQuest(api) {
  const { Animation, ItemIdentifiers, NpcIdentifiers } = api.core;
  const { registerQuest, startTranscript, questStartMessage, loadTranscripts } = require("../QuestRuntime");
  /** Chat heads of the player's lines here, kept apart so they don't change other talks' heads. */
  const PLAYER_CHATHEADS = require("../data/rune-mysteries-chatheads.json").player;

  // NpcIdentifiers has no generated member for these legacy cache ids.
  const SEDRIDOR_CACHE_NPC_ID = 5034;
  const AUBURY_CACHE_NPC_ID = 2886;

  const DUKE_HORACIO_NPC_ID = NpcIdentifiers.DUKE_HORACIO;
  const SEDRIDOR_NPC_IDS = new Set([
    SEDRIDOR_CACHE_NPC_ID,
    NpcIdentifiers.ARCHMAGE_SEDRIDOR,
    NpcIdentifiers.ARCHMAGE_SEDRIDOR_2,
  ]);
  const AUBURY_NPC_IDS = new Set([
    AUBURY_CACHE_NPC_ID,
    NpcIdentifiers.AUBURY_2,
    NpcIdentifiers.AUBURY_3,
  ]);

  const AIR_TALISMAN_ITEM_ID = ItemIdentifiers.AIR_TALISMAN;
  const RESEARCH_PACKAGE_ITEM_ID = ItemIdentifiers.RESEARCH_PACKAGE;
  const RESEARCH_NOTES_ITEM_ID = ItemIdentifiers.RESEARCH_NOTES_4;
  /** The elemental gems Sedridor can look at, the one he is shown first when several are carried (Transcript:Archmage Sedridor). */
  const ELEMENTAL_GEM_ITEM_IDS = [
    ItemIdentifiers.AIR_DIAMOND,
    ItemIdentifiers.WATER_SAPPHIRE,
    ItemIdentifiers.FIRE_RUBY,
    ItemIdentifiers.EARTH_EMERALD,
  ];

  const VARP_RUNE_MYSTERIES = 63;
  const STAGE_NOT_STARTED = 0;
  const STAGE_STARTED = 1;
  const STAGE_GIVEN_TALISMAN = 2;
  const STAGE_RECEIVED_PACKAGE = 3;
  const STAGE_GIVEN_PACKAGE = 4;
  const STAGE_RECEIVED_NOTES = 5;
  const STAGE_COMPLETE = 6;

  /** Temple of the Eye's stage attribute. Its tower/portal stages (6-25) give
   * Sedridor dialogue of their own, so Rune Mysteries must not shadow him there. */
  const TEMPLE_OF_THE_EYE_STAGE_ATTRIBUTE = "quest.temple_of_the_eye.stage";
  const TOTE_TOWER_STAGE = 60;
  const TOTE_COMPLETE_STAGE = 130;

  // Progress varbits on varp 3404, by cache name (runemysteries_*, tower_burning_sara_story).
  const TALISMAN_VARBIT = 13720;
  const TALISMAN_GIVE_VARBIT = 13721;
  const BACKSTORY_VARBIT = 13722;
  const PACKAGE_VARBIT = 13723;
  const KNOW_NAME_VARBIT = 13724;
  const NOTES_VARBIT = 13725;
  const NOTES_GIVEN_VARBIT = 13726;
  const KNOW_OTHERS_VARBIT = 13728;
  const TOWER_STORY_VARBIT = 13735;

  const TALISMAN_ATTRIBUTE = "rune-mysteries:talisman-received";
  const DOUBTED_ATTRIBUTE = "rune-mysteries:doubted-sedridor";
  const PACKAGE_ATTRIBUTE = "rune-mysteries:package-issued";
  const NOTES_ATTRIBUTE = "rune-mysteries:notes-issued";
  const DELIVERED_ATTRIBUTE = "rune-mysteries:notes-delivered";
  /** The varbits a spoken line sets, which no stage or item can give back at login. */
  const HEARD_ATTRIBUTE = "rune-mysteries:heard";
  const MET_WITHOUT_TALISMAN_ATTRIBUTE = "rune-mysteries:met-without-talisman";
  const pendingStart = new WeakSet();
  /** Players whose completion scroll still has Sedridor's menu to follow, with who they spoke to. */
  const menuAfterScroll = new WeakMap();
  const lastLine = new WeakMap();

  const QUEST_SCROLL_INTERFACE_ID = 153;
  const TEA_ANIMATION = 829;
  const TEA_SOUND = 2401;
  const TEA_LINE = "Aaah, nothing like a nice cuppa tea!";
  const PACKAGE_OPTION = "I've been sent here with a package for you.";
  const TELEPORT_OPTION = "Can you teleport me to the Rune Essence Mine?";
  const WHO_ELSE_OPTION = "Who else knows the teleport to the Rune Essence Mine?";
  const TOWER_OPTION = "Could you tell me about the old Wizards' Tower?";
  const DUKE_QUESTS_OPTION = "Have you any quests for me?";
  const DUKE_AGAIN_OPTION = "What did you want me to do again?";
  /** The Duke's answers once the talisman is delivered and once the quest is done (Transcript:Duke Horacio). */
  const DUKE_DELIVERED_LINE = "The only job I had was the delivery of that talisman, so I'm afraid not.";
  const DUKE_NOTHING_LINE = "No, all is well for me.";
  const thanksOption = {
    text: "Thanks for the information.",
    steps: [{ player: "Thanks for the information." }, { npc: "My pleasure." }],
  };
  /** Lines Transcript:Rune Mysteries writes twice over: before a condition and again inside it. */
  const REPEATED_LINES = new Set([
    "What did you want me to do again?",
    "Welcome back, adventurer. Do you have that talisman now?",
  ]);
  /** Sedridor's lines that set a progress varbit as they show, by how they open. */
  const HEARD_LINES = [
    ["It would have been taken to the essence mine", TOWER_STORY_VARBIT],
    ["Of course, one secret I am no longer looking for", TOWER_STORY_VARBIT],
    ["Would you be willing to visit him for me?", BACKSTORY_VARBIT],
    ["Really now? I am the Archmage", KNOW_NAME_VARBIT],
    ["Apart from myself, there's also Aubury", KNOW_OTHERS_VARBIT],
  ];

  /** Transcript step ids (npc-dialogues.json action slugs). */
  const STEP_REPLACE_TALISMAN = "iRfiOS";
  const STEP_HAND_TALISMAN = new Set(["DvfTKd", "5_dl0N"]);
  const STEP_GIVE_PACKAGE = new Set(["-N0E2K", "UDdwCx", "786vQx"]);
  const STEP_HAND_PACKAGE = "44bs50";
  const STEP_GIVE_NOTES = new Set(["INsogy", "3o9zfG", "5g64gx"]);
  const STEP_TAKE_NOTES = "3-8qg3";
  /** The item box missing from the import (an "unavailable" step) and the step played in its place. */
  const STEP_GEM_BOX_MISSING = "E5HmBD";
  const STEP_SHOW_GEM = "rune-mysteries:show-gem";

  /** Dialogue page names. */
  const PAGE_RUNE_MYSTERIES = "Rune Mysteries";
  const PAGE_ARCHMAGE_SEDRIDOR = "Archmage Sedridor";
  const PAGE_AUBURY = "Aubury";

  /** Dialogue variant names. */
  const VARIANT_DUKE_STARTING = "starting-off-talking-to-duke-horacio";
  const VARIANT_DUKE_AGAIN =
    "starting-off-talking-to-duke-horacio-talking-to-duke-horacio-again";
  const VARIANT_SEDRIDOR_BEFORE = "standard-dialogue-before-rune-mysteries";
  const VARIANT_SEDRIDOR_AFTER = "standard-dialogue-after-rune-mysteries";
  const VARIANT_TALISMAN_DELIVER = "delivering-the-talisman-talking-to-archmage-sedridor";
  const VARIANT_TALISMAN_RETURN =
    "delivering-the-talisman-talking-to-archmage-sedridor-talking-to-sedridor-again-after-not-having-the-talisman-when-first-going-through-the-dialogue";
  const VARIANT_TALISMAN_BEFORE_PACKAGE =
    "delivering-the-talisman-talking-to-archmage-sedridor-talking-to-sedridor-after-agreeing-to-go-see-aubury-but-before-receiving-the-package";
  const VARIANT_SEDRIDOR_AGAIN =
    "delivering-the-talisman-talking-to-archmage-sedridor-talking-to-sedridor-again";
  const VARIANT_NOTES_DELIVER = "delivering-the-research-notes-talking-to-sedridor";
  const VARIANT_PACKAGE_DELIVER = "delivering-the-research-package-talking-to-aubury";
  const VARIANT_PACKAGE_AFTER =
    "delivering-the-research-package-talking-to-aubury-talking-to-aubury-after-he-looked-through-the-package-but-before-he-hands-you-the-research-notes";
  const VARIANT_AUBURY_AGAIN =
    "delivering-the-research-package-talking-to-aubury-talking-to-aubury-again";
  const VARIANT_AUBURY_DEFAULT =
    "standard-dialogue-if-the-player-isn-t-carrying-a-combat-path-voucher-or-is-carrying-a-combat-path-voucher-and-has-received-all-possible-rewards-already";

  /** Condition text substrings (lowercased). */
  const CONDITION_LOST_TALISMAN = "lost the talisman";
  const CONDITION_NO_TALISMAN = "does not have the talisman";
  const CONDITION_NO_TALISMAN_APOS = "doesn't have the talisman";
  const CONDITION_DOES_HAVE_TALISMAN = "does have the talisman";
  const CONDITION_HAS_TALISMAN = "has the talisman";
  const CONDITION_LOST_PACKAGE = "lost the package";
  const CONDITION_NO_PACKAGE = "does not have the package";
  const CONDITION_HAS_PACKAGE = "has the package";
  const CONDITION_LOST_NOTES = "lost the notes";
  const CONDITION_NO_NOTES = "does not have the notes";
  const CONDITION_HAS_NOTES = "has the notes";
  const CONDITION_WITHOUT_DOUBTING = "without doubting";
  const CONDITION_WHILE_DOUBTING = "while doubting";
  // Sedridor's post-quest menu: later quests' options, hidden until they apply (rsprox 105338).
  const CONDITION_PERSTEN_NEWS = "but not yet informed sedridor about persten";
  const CONDITION_TEMPLE_COMPLETE = "has completed temple of the eye:";
  const CONDITION_ELEMENTAL_GEM = "any of the elemental gems in their inventory";
  const INFORMED_PERSTEN_ATTRIBUTE = "rune-mysteries:informed-persten";
  const PERSTEN_INFORMED_LINE = "I'd better share this news with the others.";

  const dukeLines = [
    "<str>I spoke to Duke Horacio and he showed me a strange</str>",
    "<str>talisman found by one of his subjects.</str>",
    "<str>I agreed to take it to the Wizards' Tower.</str>",
  ];

  const sedridorLines = [
    "<str>I gave the talisman to Archmage Sedridor and</str>",
    "<str>agreed to help with his research into rune stones.</str>",
  ];

  const auburyLines = [
    "<str>I took Sedridor's research package to Aubury</str>",
    "<str>in Varrock.</str>",
  ];

  let quest;

  function hasItem(player, itemId) {
    return player.getInventory().getAmount(itemId) > 0;
  }

  function isQuestNpc(npcId) {
    return (
      npcId === DUKE_HORACIO_NPC_ID || SEDRIDOR_NPC_IDS.has(npcId) || AUBURY_NPC_IDS.has(npcId)
    );
  }

  function buildJournal(player, questHandle) {
    const stage = questHandle.getStage(player);
    if (stage >= STAGE_COMPLETE) {
      return [
        ...dukeLines,
        "",
        ...sedridorLines,
        "",
        ...auburyLines,
        "<str>I delivered Aubury's notes to Sedridor and learned</str>",
        "<str>the secret of the Rune Essence.</str>",
        "",
        "<col=ff0000>QUEST COMPLETE!</col>",
      ];
    }
    if (stage >= STAGE_RECEIVED_NOTES) {
      return [
        ...dukeLines,
        "",
        ...sedridorLines,
        "",
        ...auburyLines,
        hasItem(player, RESEARCH_NOTES_ITEM_ID)
          ? "I should take <col=800000>Aubury's notes</col> to <col=800000>Sedridor</col>."
          : "I should ask <col=800000>Aubury</col> for another copy of his notes.",
      ];
    }
    if (stage >= STAGE_GIVEN_PACKAGE) {
      return [
        ...dukeLines,
        "",
        ...sedridorLines,
        "",
        ...auburyLines,
        "I should speak to <col=800000>Aubury</col> again after he",
        "has examined the research package.",
      ];
    }
    if (stage >= STAGE_RECEIVED_PACKAGE) {
      return [
        ...dukeLines,
        "",
        ...sedridorLines,
        "",
        hasItem(player, RESEARCH_PACKAGE_ITEM_ID)
          ? "I should take the <col=800000>research package</col> to <col=800000>Aubury</col>"
          : "I should ask <col=800000>Sedridor</col> to recover the lost package.",
        "Aubury owns the rune shop in <col=800000>Varrock</col>.",
      ];
    }
    if (stage >= STAGE_GIVEN_TALISMAN) {
      return [
        ...dukeLines,
        "",
        "<str>I gave the talisman to Archmage Sedridor.</str>",
        "I should speak to <col=800000>Sedridor</col> again and offer",
        "to help with his research.",
      ];
    }
    if (stage >= STAGE_STARTED) {
      // As live sends it (rsprox 105338 ticks 76 and 1056).
      return [
        "<col=000080>I spoke to <col=800000>Duke Horacio<col=000080> in <col=800000>Lumbridge Castle<col=000080>. He told me that",
        "<col=000080>he'd found a <col=800000>Strange Talisman<col=000080> in the <col=800000>Castle<col=000080> which might be of",
        "<col=000080>use to the <col=800000>Order of Wizards<col=000080> at the <col=800000>Wizards' Tower<col=000080>. He asked",
        "<col=000080>me to take it there and give it to a wizard called <col=800000>Sedridor<col=000080>. I can",
        "<col=000080>find the <col=800000>Wizards' Tower<col=000080> south west of <col=800000>Lumbridge<col=000080>, across the",
        "<col=000080>bridge from <col=800000>Draynor Village<col=000080>.",
      ];
    }
    return [
      "I can start this quest by speaking to",
      "<col=800000>Duke Horacio</col>, upstairs in",
      "<col=800000>Lumbridge Castle</col>.",
      "",
      "There aren't any requirements for this quest.",
    ];
  }

  /** True while Temple of the Eye is in progress at the stages where it owns
   * Sedridor's dialogue (its tower and portal stages, 6-25). */
  function templeOfTheEyeUsesSedridor(player) {
    const stage = Number(player.getAttribute(TEMPLE_OF_THE_EYE_STAGE_ATTRIBUTE)) || 0;
    return stage >= TOTE_TOWER_STAGE && stage < TOTE_COMPLETE_STAGE;
  }

  function selectVariant({ npcId, player }) {
    const stage = quest.getStage(player);
    if (isQuestNpc(npcId)) lastLine.delete(player);

    if (npcId === DUKE_HORACIO_NPC_ID) {
      // The Duke is shared with Dragon Slayer I and other quests. Rune Mysteries
      // only owns his dialogue before/at the talisman handover; after that its
      // "again" page has no valid branch (both guards are stage-1 only). Defer
      // to another active quest, otherwise the shared flat Duke page, which
      // carries the real mid-quest/talisman-recovery/shield lines.
      if (stage >= STAGE_COMPLETE) return null;
      if (stage === STAGE_NOT_STARTED) {
        return { page: PAGE_RUNE_MYSTERIES, variant: VARIANT_DUKE_STARTING };
      }
      if (stage >= STAGE_GIVEN_TALISMAN) return null;
      return { page: PAGE_RUNE_MYSTERIES, variant: VARIANT_DUKE_AGAIN };
    }

    if (SEDRIDOR_NPC_IDS.has(npcId)) {
      if (stage === STAGE_NOT_STARTED) {
        return { page: PAGE_ARCHMAGE_SEDRIDOR, variant: VARIANT_SEDRIDOR_BEFORE };
      }
      if (stage >= STAGE_COMPLETE) {
        // Temple of the Eye is still using Sedridor; let its variants play.
        if (templeOfTheEyeUsesSedridor(player)) return null;
        return { page: PAGE_ARCHMAGE_SEDRIDOR, variant: VARIANT_SEDRIDOR_AFTER };
      }
      // Both variants ask for the talisman themselves; "Welcome back" is for a player who
      // already went through the first one without it.
      if (stage === STAGE_STARTED) {
        return player.getAttribute(MET_WITHOUT_TALISMAN_ATTRIBUTE)
          ? { page: PAGE_RUNE_MYSTERIES, variant: VARIANT_TALISMAN_RETURN }
          : { page: PAGE_RUNE_MYSTERIES, variant: VARIANT_TALISMAN_DELIVER };
      }
      if (stage === STAGE_GIVEN_TALISMAN) {
        return { page: PAGE_RUNE_MYSTERIES, variant: "delivering-the-talisman-talking-to-archmage-sedridor-talking-to-sedridor-after-giving-him-the-talisman-but-before-agreeing-to-go-see-aubury" };
      }
      if (stage === STAGE_RECEIVED_PACKAGE && !player.getAttribute(PACKAGE_ATTRIBUTE) && !hasItem(player, RESEARCH_PACKAGE_ITEM_ID)) {
        return { page: PAGE_RUNE_MYSTERIES, variant: VARIANT_TALISMAN_BEFORE_PACKAGE };
      }
      if (stage === STAGE_RECEIVED_PACKAGE || stage === STAGE_GIVEN_PACKAGE) {
        return { page: PAGE_RUNE_MYSTERIES, variant: VARIANT_SEDRIDOR_AGAIN };
      }
      // Receiving the notes and handing them over completes the quest.
      return { page: PAGE_RUNE_MYSTERIES, variant: VARIANT_NOTES_DELIVER };
    }

    if (AUBURY_NPC_IDS.has(npcId)) {
      if (stage === STAGE_RECEIVED_PACKAGE) {
        return { page: PAGE_RUNE_MYSTERIES, variant: VARIANT_PACKAGE_DELIVER };
      }
      if (stage === STAGE_GIVEN_PACKAGE) {
        return { page: PAGE_RUNE_MYSTERIES, variant: "delivering-the-research-package-talking-to-aubury-talking-to-aubury-after-giving-him-the-package-but-before-he-goes-through-it" };
      }
      if (stage === STAGE_RECEIVED_NOTES && !player.getAttribute(NOTES_ATTRIBUTE) && !hasItem(player, RESEARCH_NOTES_ITEM_ID)) {
        return { page: PAGE_RUNE_MYSTERIES, variant: VARIANT_PACKAGE_AFTER };
      }
      if (stage === STAGE_RECEIVED_NOTES) {
        return { page: PAGE_RUNE_MYSTERIES, variant: VARIANT_AUBURY_AGAIN };
      }
      return { page: PAGE_AUBURY, variant: VARIANT_AUBURY_DEFAULT };
    }

    return null;
  }

  function questComplete(player, key) {
    const request = { player, key };
    api.emitCustomEvent("quest:is-complete", request);
    return request.complete === true;
  }

  function elementalGem(player) {
    return ELEMENTAL_GEM_ITEM_IDS.find((id) => hasItem(player, id));
  }

  function answerCondition({ npcId, player, text }) {
    if (!isQuestNpc(npcId)) return null;
    const stage = quest.getStage(player);
    const value = String(text).toLowerCase();
    const inDelivery = stage === STAGE_STARTED;

    // Aubury's teleport option is guarded by this; the quest owns it, not whichever event shares his page.
    if (value.includes("not completed rune mysteries")) return stage < STAGE_COMPLETE;
    if (value.includes("completed rune mysteries")) return stage >= STAGE_COMPLETE;
    const talisman = hasItem(player, AIR_TALISMAN_ITEM_ID);
    const pkg = hasItem(player, RESEARCH_PACKAGE_ITEM_ID);
    const notes = hasItem(player, RESEARCH_NOTES_ITEM_ID) || Boolean(player.getAttribute(DELIVERED_ATTRIBUTE));

    if (value.includes(CONDITION_LOST_TALISMAN)) return inDelivery && !talisman;
    if (value.includes(CONDITION_NO_TALISMAN) || value.includes(CONDITION_NO_TALISMAN_APOS)) {
      return inDelivery && !talisman;
    }
    if (value.includes(CONDITION_DOES_HAVE_TALISMAN)) return inDelivery && talisman;
    if (value.includes(CONDITION_HAS_TALISMAN)) return inDelivery && talisman;

    if (value.includes(CONDITION_LOST_PACKAGE)) return stage === STAGE_RECEIVED_PACKAGE && !pkg;
    if (value.includes(CONDITION_NO_PACKAGE)) return stage === STAGE_RECEIVED_PACKAGE && !pkg;
    if (value.includes(CONDITION_HAS_PACKAGE)) return stage === STAGE_RECEIVED_PACKAGE && pkg;

    if (value.includes(CONDITION_LOST_NOTES)) return stage === STAGE_RECEIVED_NOTES && !notes;
    if (value.includes(CONDITION_NO_NOTES)) return stage === STAGE_RECEIVED_NOTES && !notes;
    if (value.includes(CONDITION_HAS_NOTES)) return stage === STAGE_RECEIVED_NOTES && notes;

    if (value.includes(CONDITION_PERSTEN_NEWS)) {
      return questComplete(player, "desert_treasure_ii") && !player.getAttribute(INFORMED_PERSTEN_ATTRIBUTE);
    }
    if (value.includes(CONDITION_ELEMENTAL_GEM)) return elementalGem(player) !== undefined;
    if (value.includes(CONDITION_TEMPLE_COMPLETE)) return questComplete(player, "temple_of_the_eye");

    // Prefer the clean "end" branch over the dangling "call" continuation.
    if (value.includes(CONDITION_WITHOUT_DOUBTING)) return !player.getAttribute(DOUBTED_ATTRIBUTE);
    if (value.includes(CONDITION_WHILE_DOUBTING)) return Boolean(player.getAttribute(DOUBTED_ATTRIBUTE));

    return null;
  }

  // "Yes." on "Start the Rune Mysteries quest?" carries this slug.
  function handleStartHook({ player, npcId, hook }) {
    if (npcId === DUKE_HORACIO_NPC_ID && hook === "quest:rune-mysteries:start" && quest.getStage(player) === 0) pendingStart.add(player);
  }

  function handleChoice({ player, npcId, option }) {
    if (!SEDRIDOR_NPC_IDS.has(npcId)) return;
    if (String(option).startsWith("No,") && String(option).includes("Sedridor")) player.setAttribute(DOUBTED_ATTRIBUTE, 1);
    if (option === "Okay, here you are." && quest.getStage(player) === STAGE_STARTED && hasItem(player, AIR_TALISMAN_ITEM_ID)) {
      markHeard(player, TALISMAN_GIVE_VARBIT);
    }
  }

  function markHeard(player, varbitId) {
    const heard = player.getAttribute(HEARD_ATTRIBUTE) || [];
    if (!heard.includes(varbitId)) player.setAttribute(HEARD_ATTRIBUTE, [...heard, varbitId]);
    player.getPacketSender().sendVarbit(varbitId, 1);
  }

  /** "I'd love a cup of tea.": Aubury's tea fills the run energy (rsprox 105338 tick 1995; Wiki). */
  function drinkTea(player) {
    player.sendMessage("Aubury hands you a cup of tea.");
    player.performAnimation(new Animation(TEA_ANIMATION));
    player.forceChat(TEA_LINE);
    player.getPacketSender().sendSoundEffect(TEA_SOUND, 1, 0);
    player.setRunEnergy(100);
    player.getPacketSender().sendRunEnergy();
  }

  function handleLine(event) {
    const { player, npcId, text, step } = event;
    if (!isQuestNpc(npcId)) return;
    // drinkTea says it overhead on the same tick as the rest of the tea.
    if ((AUBURY_NPC_IDS.has(npcId) && text === TEA_LINE) || (REPEATED_LINES.has(text) && lastLine.get(player) === text)) {
      event.skip = true;
      return;
    }
    lastLine.set(player, text);
    if (typeof step?.player === "string" && PLAYER_CHATHEADS[text] !== undefined) event.expression = PLAYER_CHATHEADS[text];

    if (npcId === DUKE_HORACIO_NPC_ID && text === "Sure, no problem." && pendingStart.has(player)) {
      event.after = () => {
        pendingStart.delete(player);
        if (quest.isStarted(player)) return;
        quest.setStage(player, STAGE_STARTED);
        player.sendMessage(questStartMessage(player, "Rune Mysteries"));
      };
    }
    if (SEDRIDOR_NPC_IDS.has(npcId)) {
      if (text === "Yes, certainly.") {
        event.after = () => { if (quest.getStage(player) === STAGE_GIVEN_TALISMAN) quest.setStage(player, STAGE_RECEIVED_PACKAGE); };
      }
      if (text === "I don't seem to have it with me." && quest.getStage(player) === STAGE_STARTED && !hasItem(player, AIR_TALISMAN_ITEM_ID)) {
        event.before = () => player.setAttribute(MET_WITHOUT_TALISMAN_ATTRIBUTE, 1);
      }
      if (text.startsWith(PERSTEN_INFORMED_LINE)) event.before = () => player.setAttribute(INFORMED_PERSTEN_ATTRIBUTE, 1);
      const heard = HEARD_LINES.find(([opening]) => text.startsWith(opening));
      if (heard) event.before = () => markHeard(player, heard[1]);
    }
    if (AUBURY_NPC_IDS.has(npcId) && text.startsWith("Here, take these notes back to Sedridor.")) {
      event.before = () => { if (quest.getStage(player) === STAGE_GIVEN_PACKAGE) quest.setStage(player, STAGE_RECEIVED_NOTES); };
    }
    if (AUBURY_NPC_IDS.has(npcId) && text === "I'd love a cup of tea.") event.after = () => drinkTea(player);
  }

  function handleMenu(notice) {
    if (notice.npcId === DUKE_HORACIO_NPC_ID) answerDukeQuests(notice);
    if (AUBURY_NPC_IDS.has(notice.npcId)) offerPackageFirst(notice);
    if (SEDRIDOR_NPC_IDS.has(notice.npcId) && notice.chosen === TOWER_OPTION) offerAfterTowerStory(notice);
  }

  /**
   * While another quest owns the Duke's conversation (Dragon Slayer I for as long as no anti-dragon shield is carried,
   * The Lost Tribe), its page and his own hold an older copy of this quest's offer, with no start and no hand-over, which
   * played at every stage. His answer comes from this quest's own steps and stage instead.
   */
  function answerDukeQuests(notice) {
    if (notice.playing?.page === PAGE_RUNE_MYSTERIES) return;
    const asked = notice.options?.find((option) => option.text === DUKE_QUESTS_OPTION);
    const answer = asked && dukeQuestsOption(quest.getStage(notice.player));
    if (answer) notice.options = notice.options.map((option) => (option === asked ? answer : option));
  }

  function dukeQuestsOption(stage) {
    if (stage >= STAGE_GIVEN_TALISMAN) {
      const line = stage >= STAGE_COMPLETE ? DUKE_NOTHING_LINE : DUKE_DELIVERED_LINE;
      return { text: DUKE_QUESTS_OPTION, steps: [{ player: DUKE_QUESTS_OPTION }, { npc: line }, { type: "end" }] };
    }
    const [variant, text] = stage === STAGE_NOT_STARTED
      ? [VARIANT_DUKE_STARTING, DUKE_QUESTS_OPTION]
      : [VARIANT_DUKE_AGAIN, DUKE_AGAIN_OPTION];
    const menu = loadTranscripts(api)?.[PAGE_RUNE_MYSTERIES]?.variants?.[variant]?.find((step) => step.type === "choice");
    return menu?.options.find((option) => option.text === text);
  }

  /** Live offers the package above the shop (rsprox 105338, 105488, 105577); the Wiki lists it second. */
  function offerPackageFirst(notice) {
    const parcel = notice.options?.find((option) => option.text === PACKAGE_OPTION);
    if (parcel) notice.options = [parcel, ...notice.options.filter((option) => option !== parcel)];
  }

  /**
   * After the tower story live offers the teleport, who else knows it and "Thanks for the
   * information." (rsprox 105338 tick 3645). The Wiki only writes "other options" there, which
   * would offer the story again.
   */
  function offerAfterTowerStory(notice) {
    const shown = [...(notice.options ?? []), ...(notice.history ?? []).flatMap((menu) => menu.step?.options ?? [])];
    const [teleport, whoElse] = [TELEPORT_OPTION, WHO_ELSE_OPTION].map((text) => shown.find((option) => option.text === text));
    if (teleport && whoElse) notice.options = [teleport, whoElse, thanksOption];
  }

  /** Sedridor's teleport menu follows the completion scroll (rsprox 105488 tick 825, 105577 tick 1119). */
  function showMenuAfterScroll({ player, interfaceId }) {
    if (interfaceId !== QUEST_SCROLL_INTERFACE_ID || !menuAfterScroll.has(player)) return;
    const { npc, npcId } = menuAfterScroll.get(player);
    menuAfterScroll.delete(player);
    startTranscript(api, player, npcId, PAGE_RUNE_MYSTERIES, VARIANT_NOTES_DELIVER,
      (steps) => tailAfter(steps, STEP_TAKE_NOTES), npc);
  }

  // Resume the actual imported conversation after interrupted handovers.
  function tailAfter(steps, id) {
    for (let i = 0; i < steps.length; i++) {
      if (steps[i].id === id) return [...(steps[i].steps ?? []), ...steps.slice(i + 1)];
      for (const nested of [steps[i].steps, ...(steps[i].options ?? []).map(o => o.steps)]) {
        const found = nested && tailAfter(nested, id); if (found) return found;
      }
    }
    return null;
  }

  function handleAction(event) {
    if (!isQuestNpc(event.npcId)) return;
    const { player, stepId } = event;
    const stage = quest.getStage(player);

    if (stepId === STEP_GEM_BOX_MISSING && SEDRIDOR_NPC_IDS.has(event.npcId)) {
      event.steps = [{ type: "message", text: "You show Archmage Sedridor the gem.", id: STEP_SHOW_GEM }];
      return;
    }
    if (stepId === STEP_SHOW_GEM) {
      const gem = elementalGem(player);
      if (gem === undefined) event.end = true;
      else event.box = { items: [gem] };
      return;
    }
    if (stepId === "3lxHRr") { event.box = { items: [AIR_TALISMAN_ITEM_ID] }; return; }
    if (stepId === "EpfUcz" || stepId === "134Rji" || stepId === "5g64gx") {
      const variant = stepId === "EpfUcz" ? VARIANT_TALISMAN_DELIVER : VARIANT_PACKAGE_DELIVER;
      const anchor = stepId === "EpfUcz" ? "DvfTKd" : stepId === "134Rji" ? "44bs50" : "INsogy";
      startTranscript(api, player, event.npcId, PAGE_RUNE_MYSTERIES, variant,
        steps => stepId === "5g64gx" ? [{ type: "message", text: "Aubury hands you some research notes.", id: "INsogy" }] : tailAfter(steps, anchor));
      event.handled = true; return;
    }
    if (stepId === "G8M8tV") {
      event.handled = true;
      if (stage !== STAGE_STARTED || hasItem(player, AIR_TALISMAN_ITEM_ID)) return;
      if (player.getInventory().isFull()) { player.sendMessage("You need a free inventory space for the talisman."); event.end = true; return; }
      player.getInventory().adds(AIR_TALISMAN_ITEM_ID, 1);
      player.setAttribute(TALISMAN_ATTRIBUTE, 1);
      player.setAttribute(MET_WITHOUT_TALISMAN_ATTRIBUTE, 0);
      player.getPacketSender().sendVarbit(TALISMAN_VARBIT, 1);
      event.box = { items: [AIR_TALISMAN_ITEM_ID] }; return;
    }
    // Duke replaces a lost talisman. Without room the talk ends, so no box claims a hand-over.
    if (stepId === STEP_REPLACE_TALISMAN) {
      event.box = { items: [AIR_TALISMAN_ITEM_ID] };
      if (stage === STAGE_STARTED && !hasItem(player, AIR_TALISMAN_ITEM_ID)) {
        if (player.getInventory().isFull()) {
          player.sendMessage("Make some room and I will replace the talisman for you.");
          event.end = true;
        } else {
          player.getInventory().adds(AIR_TALISMAN_ITEM_ID, 1);
        }
      }
      return;
    }

    // Handing the talisman to Sedridor.
    if (STEP_HAND_TALISMAN.has(stepId)) {
      event.box = { items: [AIR_TALISMAN_ITEM_ID] };
      if (stage === STAGE_STARTED && hasItem(player, AIR_TALISMAN_ITEM_ID)) {
        player.getInventory().deleteNumber(AIR_TALISMAN_ITEM_ID, 1);
        quest.setStage(player, STAGE_GIVEN_TALISMAN);
      }
      return;
    }

    if (stepId === "Lq9FZ3" || stepId === "K0zo47") {
      event.box = { items: [AIR_TALISMAN_ITEM_ID] };
      player.getPacketSender().sendSoundEffect(142, 1, 0); return;
    }
    if (stepId === "FAcf6y") { event.box = { items: [RESEARCH_PACKAGE_ITEM_ID] }; return; }
    // Sedridor hands over (or recovers) the research package.
    if (STEP_GIVE_PACKAGE.has(stepId)) {
      if (stage < STAGE_GIVEN_TALISMAN || stage > STAGE_RECEIVED_PACKAGE) return;
      event.box = { items: [RESEARCH_PACKAGE_ITEM_ID] };
      if (!hasItem(player, RESEARCH_PACKAGE_ITEM_ID)) {
        if (player.getInventory().isFull()) {
          player.sendMessage("Make some room in your inventory and speak to me again for the package.");
          event.end = true;
        } else {
          player.getInventory().adds(RESEARCH_PACKAGE_ITEM_ID, 1);
          player.setAttribute(PACKAGE_ATTRIBUTE, 1);
          player.getPacketSender().sendVarbit(PACKAGE_VARBIT, 1);
          if (stage < STAGE_RECEIVED_PACKAGE) quest.setStage(player, STAGE_RECEIVED_PACKAGE);
        }
      }
      return;
    }

    // Handing the package to Aubury.
    if (stepId === STEP_HAND_PACKAGE) {
      event.box = { items: [RESEARCH_PACKAGE_ITEM_ID] };
      if (stage === STAGE_RECEIVED_PACKAGE && hasItem(player, RESEARCH_PACKAGE_ITEM_ID)) {
        player.getInventory().deleteNumber(RESEARCH_PACKAGE_ITEM_ID, 1);
        quest.setStage(player, STAGE_GIVEN_PACKAGE);
      }
      return;
    }

    // Aubury hands over (or recovers) his research notes.
    if (STEP_GIVE_NOTES.has(stepId)) {
      if (stage < STAGE_GIVEN_PACKAGE || stage > STAGE_RECEIVED_NOTES || player.getAttribute(DELIVERED_ATTRIBUTE)) return;
      event.box = { items: [RESEARCH_NOTES_ITEM_ID] };
      if (!hasItem(player, RESEARCH_NOTES_ITEM_ID)) {
        if (player.getInventory().isFull()) {
          player.sendMessage("Make some room in your inventory and speak to me again for the notes.");
          event.end = true;
        } else {
          player.getInventory().adds(RESEARCH_NOTES_ITEM_ID, 1);
          player.setAttribute(NOTES_ATTRIBUTE, 1);
          player.getPacketSender().sendVarbit(NOTES_VARBIT, 1);
          if (stage < STAGE_RECEIVED_NOTES) quest.setStage(player, STAGE_RECEIVED_NOTES);
        }
      }
      return;
    }

    if (stepId === "XMgO9a") {
      event.box = { items: [RESEARCH_NOTES_ITEM_ID] };
      if (stage === STAGE_RECEIVED_NOTES && hasItem(player, RESEARCH_NOTES_ITEM_ID) && !player.getAttribute(DELIVERED_ATTRIBUTE)) {
        player.getInventory().deleteNumber(RESEARCH_NOTES_ITEM_ID, 1);
        player.setAttribute(DELIVERED_ATTRIBUTE, 1);
        player.getPacketSender().sendVarbit(NOTES_GIVEN_VARBIT, 1);
      }
      return;
    }
    // Completion follows the entire explanation, after the notes handover. The chatbox
    // closes for the scroll; the teleport menu comes back when the scroll is closed.
    if (stepId === STEP_TAKE_NOTES) {
      event.handled = true;
      event.end = true;
      if (stage === STAGE_RECEIVED_NOTES && player.getAttribute(DELIVERED_ATTRIBUTE)) {
        menuAfterScroll.set(player, { npc: event.npc, npcId: event.npcId });
        quest.complete(player);
      }
      return;
    }
  }

  function restoreProgressVarbits({ player }) {
    const stage = quest.getStage(player);
    const complete = stage >= STAGE_COMPLETE;
    const heard = player.getAttribute(HEARD_ATTRIBUTE) || [];
    const set = new Map([
      [TALISMAN_VARBIT, quest.isStarted(player) || player.getAttribute(TALISMAN_ATTRIBUTE)],
      [TALISMAN_GIVE_VARBIT, stage >= STAGE_GIVEN_TALISMAN],
      [BACKSTORY_VARBIT, stage >= STAGE_RECEIVED_PACKAGE],
      [PACKAGE_VARBIT, stage >= STAGE_GIVEN_PACKAGE || player.getAttribute(PACKAGE_ATTRIBUTE)],
      [KNOW_NAME_VARBIT, false],
      [NOTES_VARBIT, complete || player.getAttribute(NOTES_ATTRIBUTE)],
      [NOTES_GIVEN_VARBIT, complete || player.getAttribute(DELIVERED_ATTRIBUTE)],
      [KNOW_OTHERS_VARBIT, false],
      [TOWER_STORY_VARBIT, false],
    ]);
    for (const [varbitId, value] of set) {
      player.getPacketSender().sendVarbit(varbitId, Number(Boolean(value) || heard.includes(varbitId)));
    }
  }

  quest = registerQuest(api, {
    key: "rune_mysteries",
    name: "Rune Mysteries",
    varpId: VARP_RUNE_MYSTERIES,
    startedValue: STAGE_STARTED,
    completionValue: STAGE_COMPLETE,
    questPoints: 1,
    xpRewards: [{ amount: RUNECRAFT_EXPERIENCE, label: "Runecraft" }],
    onReward: grantRunecraftExperience.bind(null, api),
    completionJingleId: 154,
    completionJingleLengthMs: 5869,
    scrollItemZoom: 400,
    scrollItemPosition: [78, 128], // rsprox 105488 tick 814 if_setposition
    rewardItemId: AIR_TALISMAN_ITEM_ID,
    rewardItemLabel: "An Air Talisman",
    otherRewards: ["Rune Essence Mine Access"],
    buildJournal,
  });

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:hook", handleStartHook);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("interface:closed", showMenuAfterScroll);
  api.onPlayerLogin(restoreProgressVarbits);
  api.persistAttribute(HEARD_ATTRIBUTE, []);
  api.persistAttribute(INFORMED_PERSTEN_ATTRIBUTE, 0);
  api.persistAttribute(MET_WITHOUT_TALISMAN_ATTRIBUTE, 0);
  api.persistAttribute(TALISMAN_ATTRIBUTE, 0);
  api.persistAttribute(DOUBTED_ATTRIBUTE, 0);
  api.persistAttribute(PACKAGE_ATTRIBUTE, 0);
  api.persistAttribute(NOTES_ATTRIBUTE, 0);
  api.persistAttribute(DELIVERED_ATTRIBUTE, 0);
};
